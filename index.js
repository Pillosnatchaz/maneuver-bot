const { Client, GatewayIntentBits, Events, REST, Routes, SlashCommandBuilder } = require('discord.js');

// IMPORTANTE: Replace with the exact battleType, e.g., 99 for Maneuvers, 1 for Random Battles
const ALLOWED_BATTLE_TYPE = 20; 

// 1. Initialize Bot Intents
const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent, 
    ]
});

// A helper function to deeply search the complex WoT JSON structure
function findKey(obj, key) {
    if (typeof obj !== 'object' || obj === null) return undefined;
    if (key in obj) return obj[key];
    for (const k in obj) {
        const res = findKey(obj[k], key);
        if (res !== undefined) return res;
    }
    return undefined;
}

// 2. Register Slash Command and Start Bot
client.once(Events.ClientReady, async (readyClient) => {
    console.log(`Ready! Logged in as ${readyClient.user.tag}`);

    // Define the /create command
    const commands = [
        new SlashCommandBuilder()
            .setName('create')
            .setDescription('Create a team session to calculate winrate and avg time')
            .addStringOption(option =>
                option.setName('team-name')
                    .setDescription('The name of your team')
                    .setRequired(true)
            )
    ].map(command => command.toJSON());

    // Register the command globally
    const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);
    try {
        console.log('Registering /create slash command...');
        await rest.put(
            Routes.applicationCommands(readyClient.user.id),
            { body: commands },
        );
        console.log('Command registered successfully!');
    } catch (error) {
        console.error('Failed to register commands:', error);
    }
});

// 3. Handle the /create command and file collection
client.on(Events.InteractionCreate, async (interaction) => {
    if (!interaction.isChatInputCommand()) return;

    if (interaction.commandName === 'create') {
        const teamName = interaction.options.getString('team-name');

        await interaction.reply({ 
            content: `**Team - ${teamName}** session started!\n📥 Please upload your \`.wotreplay\` files in this channel.\n✏️ Type \`done\` when you are finished.` 
        });

        // Create a message collector that listens to the user for 10 minutes
        const filter = m => m.author.id === interaction.user.id;
        const collector = interaction.channel.createMessageCollector({ filter, time: 10 * 60 * 1000 });

        let replaysData = [];

      collector.on('collect', async (message) => {
          // 1. If user types 'done', delete the 'done' message and stop
          if (message.content.toLowerCase() === 'done') {
              await message.delete().catch(() => {}); // Silently delete
              collector.stop('user_finished');
              return;
          }

          // 2. Process attachments if they exist
          if (message.attachments.size > 0) {
              let validFilesFound = false; // Track if we found .wotreplays

              for (const [id, attachment] of message.attachments) {
                  if (attachment.name.endsWith('.wotreplay')) {
                      validFilesFound = true;
                      try {
                          const response = await fetch(attachment.url);
                          const arrayBuffer = await response.arrayBuffer();

                          const dataView = new DataView(arrayBuffer);
                          const blockCount = dataView.getUint32(4, true);

                          let offset = 8;
                          let blocks = [];
                          for(let i = 0; i < blockCount; i++) {
                              if (offset + 4 > arrayBuffer.byteLength) break;
                              const blockSize = dataView.getUint32(offset, true);
                              offset += 4;
                              const blockBuffer = arrayBuffer.slice(offset, offset + blockSize);
                              const blockText = Buffer.from(blockBuffer).toString('utf8');
                              try { blocks.push(JSON.parse(blockText)); } catch(e) {}
                              offset += blockSize;
                          }

                          replaysData.push(blocks);

                      } catch (error) {
                          console.error("File parse error:", error);
                          const errorMsg = await message.channel.send(`<@${message.author.id}>, there was an error reading a file!`);
                          setTimeout(() => errorMsg.delete().catch(() => {}), 5000);
                      }
                  }
              }

              // Delete the message ONLY AFTER all files are safely downloaded
              if (validFilesFound) {
                  await message.delete().catch(err => {
                      console.error("Could not delete message:", err);
                  });

                // Send a temporary progress update ---
                const progressMsg = await message.channel.send(`*🇰🇵 Received ${message.attachments.size} files... (Total so far:     ${replaysData.length})*`);

                // Delete the progress message after 10 seconds to keep chat clean
                setTimeout(() => progressMsg.delete().catch(() => {}), 10000);
              }
          }
      });

        collector.on('end', async (collected, reason) => {
          
            await interaction.deleteReply().catch(err => {
                console.error("Could not delete initial reply:", err);
            });
          
            if (replaysData.length === 0) {
                return interaction.followUp("Session ended. No valid `.wotreplay` files were processed.");
            }

            // --- VALIDATION: Check Battle Types ---
            let invalidBattleTypeFound = false;

            for (const blocks of replaysData) {
                const battleType = findKey(blocks, 'battleType');

                // If the file has a battleType and it is not the allowed one
                if (battleType !== undefined && battleType !== ALLOWED_BATTLE_TYPE) {
                    invalidBattleTypeFound = true;
                    break; 
                }
            }

            if (invalidBattleTypeFound) {
                return interaction.followUp("❌ **Upload Maneuvers battles only!** Please re-upload your replays.");
            }

            // --- CALCULATIONS ---
            let wins = 0;
            let losses = 0;
            let totalSeconds = 0;
            let validTimeMatches = 0;
  
            for (const blocks of replaysData) {
                // CHANGE 1: Look for playerName instead of playerID
                const playerName = findKey(blocks, 'playerName'); 
                const vehicles = findKey(blocks, 'vehicles');
                const winnerTeam = findKey(blocks, 'winnerTeam');
                const duration = findKey(blocks, 'duration');
  
                // Determine Uploader's Team
                let uploaderTeam = null;
                if (vehicles && playerName) {
                    for (const vId in vehicles) {
                        // CHANGE 2: Match using the string name
                        if (vehicles[vId].name === playerName) {
                            uploaderTeam = vehicles[vId].team;
                            break;
                        }
                    }
                }
  
                // Tally Wins/Losses
                // (Only count if we successfully found both the winner and the uploader's team)
                if (winnerTeam !== undefined && uploaderTeam !== null) {
                    if (winnerTeam === uploaderTeam) {
                        wins++;
                    } else if (winnerTeam !== 0) { 
                        // Excludes draws (0) from the total pool
                        losses++;
                    }
                }
  
                // Tally Duration
                if (duration) {
                    totalSeconds += duration;
                    validTimeMatches++;
                }
            }

            // Math Formats
            const totalMatches = wins + losses;
            const winrate = totalMatches > 0 ? ((wins / totalMatches) * 100).toFixed(0) : 0;

            let avgTimeStr = "00:00";
            if (validTimeMatches > 0) {
                const avgSec = Math.floor(totalSeconds / validTimeMatches);
                const m = Math.floor(avgSec / 60).toString().padStart(2, '0');
                const s = (avgSec % 60).toString().padStart(2, '0');
                avgTimeStr = `${m}:${s}`;
            }

            const dateStr = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });

            // 5. Send Final Output
            const finalMessage = 
                `Team - **${teamName}**
                ${dateStr} -- **${winrate}%** (total count: ${wins} win, ${losses} lose)
                avg battle time: **${avgTimeStr}**`;

            await interaction.followUp(finalMessage);
        });
    }
});

// Optional: Keep-alive for Replit
const http = require('http');
http.createServer((req, res) => {
    res.write("Bot is running!");
    res.end();
}).listen(3000);

// Start the bot
client.login(process.env.DISCORD_TOKEN);