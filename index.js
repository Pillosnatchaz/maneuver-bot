require('dotenv').config();
const { Client, GatewayIntentBits, Events, REST, Routes, SlashCommandBuilder } = require('discord.js');
const http = require('http');

// ⚠️ IMPORTANT: Replace with the exact battleType ID for Maneuvers
const ALLOWED_BATTLE_TYPE = 20;

class ReplayAnalyzer {
    // A helper function to deeply search the complex WoT JSON structure
    static findKey(obj, key) {
        if (typeof obj !== 'object' || obj === null) return undefined;
        if (key in obj) return obj[key];
        for (const k in obj) {
            const res = this.findKey(obj[k], key);
            if (res !== undefined) return res;
        }
        return undefined;
    }

    static findAllClans(obj, clans = new Set()) {
        if (typeof obj !== 'object' || obj === null) return clans;
        if (obj.clanAbbrev && typeof obj.clanAbbrev === 'string') {
            clans.add(obj.clanAbbrev);
        }
        for (const k in obj) {
            this.findAllClans(obj[k], clans);
        }
        return clans;
    }

    static async parseReplay(url) {
        try {
            const response = await fetch(url);
            const arrayBuffer = await response.arrayBuffer();
            const dataView = new DataView(arrayBuffer);
            const blockCount = dataView.getUint32(4, true);

            let offset = 8;
            let blocks = [];
            for (let i = 0; i < blockCount; i++) {
                if (offset + 4 > arrayBuffer.byteLength) break;
                const blockSize = dataView.getUint32(offset, true);
                offset += 4;
                const blockBuffer = arrayBuffer.slice(offset, offset + blockSize);
                const blockText = Buffer.from(blockBuffer).toString('utf8');
                try {
                    blocks.push(JSON.parse(blockText));
                } catch (e) {}
                offset += blockSize;
            }
            return blocks;
        } catch (error) {
            console.error("File fetch/parse error:", error);
            throw error;
        }
    }

    static extractBattleData(blocks) {
        const battleType = this.findKey(blocks, 'battleType');
        const playerName = this.findKey(blocks, 'playerName');
        const playerID = this.findKey(blocks, 'playerID');
        const winnerTeam = this.findKey(blocks, 'winnerTeam');
        const duration = this.findKey(blocks, 'duration');
        const mapName = this.findKey(blocks, 'mapDisplayName') || this.findKey(blocks, 'mapName') || 'Unknown Map';

        let uploaderClan = null;
        let enemyClan = 'Unknown';
        let uploaderTeam = null;

        // 1. Get Uploader's Clan
        const roster = this.findKey(blocks, 'vehicles');
        if (roster && playerName) {
            for (const vId in roster) {
                if (roster[vId].name === playerName) {
                    uploaderClan = roster[vId].clanAbbrev;
                    break;
                }
            }
        }

        // 2. Vacuum up all clans to find the Enemy
        const allClans = this.findAllClans(blocks);
        allClans.delete(uploaderClan); // Remove our clan
        allClans.delete("");           // Remove empty strings
        allClans.delete(null);
        allClans.delete(undefined);

        // Whatever is left in the Set is the enemy clan(s)
        if (allClans.size > 0) {
            enemyClan = Array.from(allClans)[0]; 
        }

        // 3. Find Team Number
        if (playerID) {
            const pData = this.findKey(blocks, String(playerID));
            if (pData && pData.team) uploaderTeam = pData.team;
        }

        // 4. Calculate Match Result (Working perfectly based on logs!)
        let result = 'DRAW';
        if (winnerTeam !== undefined && uploaderTeam !== null) {
            if (winnerTeam === uploaderTeam) {
                result = 'WIN';
            } else if (winnerTeam !== 0) {
                result = 'LOSE';
            }
        } else if (winnerTeam === undefined || uploaderTeam === null) {
            result = 'INCOMPLETE';
        }

        return {
            battleType,
            result,
            duration,
            mapName,
            enemyClan: enemyClan,
            isValidType: battleType === ALLOWED_BATTLE_TYPE
        };
    }

    static getIncompleteCount(results) {
        return results.filter(r => r.result === 'INCOMPLETE').length;
    }

    static sortByFileName(results) {
        return results.sort((a, b) => a.fileName.localeCompare(b.fileName));
    }
}

class WoTBot {
    constructor() {
        this.client = new Client({
            intents: [
                GatewayIntentBits.Guilds,
                GatewayIntentBits.GuildMessages,
                GatewayIntentBits.MessageContent,
            ]
        });

        this.sessions = new Map(); // Track active collectors: userId -> collector
        this.setupEvents();
    }

    setupEvents() {
        this.client.once(Events.ClientReady, (readyClient) => {
            console.log(`Ready! Logged in as ${readyClient.user.tag}`);
            this.registerCommands(readyClient.user.id);
        });

        this.client.on(Events.InteractionCreate, (interaction) => this.handleInteraction(interaction));
    }

    async registerCommands(clientId) {
        const commands = [
            new SlashCommandBuilder()
                .setName('create')
                .setDescription('Create a team session to calculate winrate and avg time')
                .addSubcommand(sub =>
                    sub.setName('maneuver-team')
                        .setDescription('Summary report for maneuvers')
                        .addStringOption(opt => opt.setName('team-name').setDescription('The name of your team').setRequired(true))
                )
                .addSubcommand(sub =>
                    sub.setName('maneuver-team-detailed')
                        .setDescription('Detailed report for maneuvers including match list')
                        .addStringOption(opt => opt.setName('team-name').setDescription('The name of your team').setRequired(true))
                ),
            new SlashCommandBuilder()
                .setName('cancel')
                .setDescription('Cancel your active replay session')
        ].map(command => command.toJSON());

        const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);
        try {
            console.log('Registering slash commands...');
            await rest.put(Routes.applicationCommands(clientId), { body: commands });
            console.log('Commands registered successfully!');
        } catch (error) {
            console.error('Failed to register commands:', error);
        }
    }

    async handleInteraction(interaction) {
        if (!interaction.isChatInputCommand()) return;

        if (interaction.commandName === 'create') {
            // Check if user already has an active session
            if (this.sessions.has(interaction.user.id)) {
                return interaction.reply({ content: "❌ You already have an active session. Type `done` or use `/cancel` before starting a new one.", ephemeral: true });
            }

            const subcommand = interaction.options.getSubcommand();
            const teamName = interaction.options.getString('team-name');
            const isDetailed = subcommand === 'maneuver-team-detailed';

            console.log(`[Session] Started: "${teamName}" by ${interaction.user.tag} (${interaction.user.id})`);

            await interaction.reply({
                content: `**Team - ${teamName}** session started!\n📥 Please upload your \`.wotreplay\` files in this channel.\n✏️ Type \`done\` when you are finished, or use \`/cancel\` to abort.`
            });

            this.startCollector(interaction, teamName, isDetailed);
        }

        if (interaction.commandName === 'cancel') {
            const collector = this.sessions.get(interaction.user.id);
            if (collector) {
                console.log(`[Session] Cancelled by user: ${interaction.user.tag} (${interaction.user.id})`);
                collector.stop('user_cancelled');
                this.sessions.delete(interaction.user.id);
                return interaction.reply("🚫 Session cancelled. All uploaded data for this session has been discarded.");
            } else {
                return interaction.reply({ content: "❌ You don't have an active session to cancel.", ephemeral: true });
            }
        }
    }

    startCollector(interaction, teamName, isDetailed) {
        const filter = m => m.author.id === interaction.user.id;
        const collector = interaction.channel.createMessageCollector({ filter, time: 10 * 60 * 1000 });

        // Store the collector in our active sessions
        this.sessions.set(interaction.user.id, collector);

        let sessionResults = [];

        collector.on('collect', async (message) => {
            if (message.content.toLowerCase() === 'done') {
                await message.delete().catch(() => { });
                collector.stop('user_finished');
                return;
            }

            if (message.attachments.size > 0) {
                let validFilesFound = false;

                // 🚀 THE PARALLEL UPGRADE: Map attachments to an array of background tasks
                const downloadTasks = Array.from(message.attachments.values())
                    .filter(attachment => attachment.name.endsWith('.wotreplay'))
                    .map(async (attachment) => {
                        try {
                            const blocks = await ReplayAnalyzer.parseReplay(attachment.url);
                            const battleData = ReplayAnalyzer.extractBattleData(blocks);
                            return { ...battleData, fileName: attachment.name }; // Keep fileName for sorting
                        } catch (error) {
                            console.error(`Failed to parse ${attachment.name}:`, error);
                            // Notify channel of specific file failure
                            const errorMsg = await message.channel.send(`<@${message.author.id}>, error reading ${attachment.name}!`);
                            setTimeout(() => errorMsg.delete().catch(() => { }), 5000);
                            return null;
                        }
                    });

                // Execute all downloads simultaneously and wait for them all to finish
                if (downloadTasks.length > 0) {
                    const results = await Promise.all(downloadTasks);
                    
                    // Filter out any that failed and add the successful ones to our main array
                    const validResults = results.filter(r => r !== null);
                    if (validResults.length > 0) {
                        validFilesFound = true;
                        sessionResults.push(...validResults);
                    }
                }

                // Delete the message only AFTER all files are safely downloaded
                if (validFilesFound) {
                    await message.delete().catch(() => { });
                    const progressMsg = await message.channel.send(`*📥 Received files... (Total so far: ${sessionResults.length})*`);
                    setTimeout(() => progressMsg.delete().catch(() => { }), 5000);
                }
            }
        });

        collector.on('end', async (collected, reason) => {
            // Always remove the session from our map when it ends
            this.sessions.delete(interaction.user.id);

            if (reason === 'user_cancelled') return; // Feedback already sent in handleInteraction

            if (reason === 'time') {
                console.log(`[Session] Timed out: "${teamName}" by ${interaction.user.tag}`);
            } else {
                console.log(`[Session] Completed: "${teamName}" by ${interaction.user.tag} with ${sessionResults.length} files.`);
            }

            await interaction.deleteReply().catch(() => { });

            if (sessionResults.length === 0) {
                if (reason === 'time') {
                    return interaction.followUp("❌ Session timed out due to inactivity (10 minutes).");
                }
                return interaction.followUp("❌ Session ended. No valid `.wotreplay` files were processed.");
            }

            // Check if any invalid battle types were uploaded
            if (sessionResults.some(r => !r.isValidType)) {
                return interaction.followUp("❌ **Upload Maneuvers battles only!** Please re-upload your replays.");
            }

            // 1. Sort results by filename (chronological order)
            ReplayAnalyzer.sortByFileName(sessionResults);

            // 2. Calculate Totals
            const wins = sessionResults.filter(r => r.result === 'WIN').length;
            const losses = sessionResults.filter(r => r.result === 'LOSE').length;
            const incompletes = ReplayAnalyzer.getIncompleteCount(sessionResults);
            const totalBattles = sessionResults.length;
            
            // Winrate is calculated based on completed matches only
            const completedMatches = wins + losses;
            const winrate = completedMatches > 0 ? ((wins / completedMatches) * 100).toFixed(0) : 0;

            const totalSeconds = sessionResults.reduce((acc, r) => acc + (r.duration || 0), 0);
            const validTimeMatches = sessionResults.filter(r => r.duration).length;

            let avgTimeStr = "00:00";
            if (validTimeMatches > 0) {
                const avgSec = Math.floor(totalSeconds / validTimeMatches);
                const m = Math.floor(avgSec / 60).toString().padStart(2, '0');
                const s = (avgSec % 60).toString().padStart(2, '0');
                avgTimeStr = `${m}:${s}`;
            }

            const dateStr = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });

            // 3. Build the Final Message
            let finalMessage = `Team - **${teamName}**\n\n`;

            if (isDetailed) {
                const detailedList = sessionResults.map((r, i) => 
                    `${i + 1}. [${r.enemyClan}], ${r.mapName}, ${r.result}`
                ).join('\n');

                finalMessage += `${detailedList}\n\n`;
            }

            const totalCountStr = `${totalBattles} battles, ${wins} win, ${losses} lose${incompletes > 0 ? `, ${incompletes} incomplete` : ''}`;
            finalMessage += `${dateStr} -- **${winrate}%** (total count: ${totalCountStr})\n`;
            finalMessage += `avg battle time: ${avgTimeStr}`;

            if (incompletes > 0) {
                finalMessage += `\n\n⚠️ **Note:** Some replays were incomplete. Results for these matches could not be fully determined, and they are excluded from the winrate calculation.`;
            }

            // Discord has a 2000 char limit. Simple check:
            if (finalMessage.length > 2000) {
                await interaction.followUp(finalMessage.substring(0, 1990) + "...");
            } else {
                await interaction.followUp(finalMessage);
            }
        });
    }

    login(token) {
        this.client.login(token);
    }
}

// Keep-alive for environments like Replit
http.createServer((req, res) => {
    res.write("Bot is running!");
    res.end();
}).listen(3000);

// Initialize and Start the Bot
const bot = new WoTBot();
bot.login(process.env.DISCORD_TOKEN);