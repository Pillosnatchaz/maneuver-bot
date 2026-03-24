# Discord Bot

A Node.js Discord bot built with [discord.js v14](https://discord.js.org/).

---

## Table of Contents

- [Prerequisites](#prerequisites)
- [Setup](#setup)
- [Running the Bot](#running-the-bot)
- [Project Structure](#project-structure)
- [Basic Usage Examples](#basic-usage-examples)
  - [Listening to Messages](#listening-to-messages)
  - [Slash Commands](#slash-commands)
  - [Sending Embeds](#sending-embeds)
- [Intents — What They Are and Why They Matter](#intents--what-they-are-and-why-they-matter)
- [Things to Watch Out For](#things-to-watch-out-for)
- [Useful Links](#useful-links)

---

## Prerequisites

- **Node.js v18 or higher** — discord.js v14 requires it.
- A **Discord application and bot token** from the [Discord Developer Portal](https://discord.com/developers/applications).
- The bot must be **invited to your server** with the correct permissions.

---

## Setup

### 1. Create a Bot on Discord

1. Go to [https://discord.com/developers/applications](https://discord.com/developers/applications)
2. Click **New Application**, give it a name.
3. Go to the **Bot** tab → click **Add Bot**.
4. Under **Token**, click **Reset Token** and copy it — you'll need this.
5. Enable the **Privileged Gateway Intents** you need (see [Intents](#intents--what-they-are-and-why-they-matter) below).

### 2. Invite the Bot to Your Server

1. Go to the **OAuth2 → URL Generator** tab.
2. Under **Scopes**, check `bot` and `applications.commands`.
3. Under **Bot Permissions**, check what your bot needs (e.g. `Send Messages`, `Read Message History`).
4. Copy the generated URL and open it in your browser to invite the bot.

### 3. Set Your Bot Token

**Never hardcode your token in `index.js`.** Store it safely:

Create a `.env` file in the `discord-bot/` folder:

```
TOKEN=your-bot-token-here
```

Then install `dotenv` to load it:

```bash
npm install dotenv
```

And add this at the very top of `index.js`:

```js
require('dotenv').config();
const token = process.env.TOKEN;
```

Make sure `.env` is listed in your `.gitignore` so it is never committed to version control.

---

## Running the Bot

```bash
cd discord-bot
npm start
```

Or directly:

```bash
node index.js
```

---

## Project Structure

```
discord-bot/
├── index.js          ← Your bot code goes here
├── package.json      ← Project config and dependencies
├── node_modules/     ← Installed packages (do not edit)
└── .env              ← Your secret token (never commit this)
```

---

## Basic Usage Examples

### Listening to Messages

```js
require('dotenv').config();
const { Client, GatewayIntentBits } = require('discord.js');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent, // Requires privileged intent
  ],
});

client.once('ready', () => {
  console.log(`Logged in as ${client.user.tag}`);
});

client.on('messageCreate', (message) => {
  if (message.author.bot) return; // Ignore other bots

  if (message.content === '!ping') {
    message.reply('Pong!');
  }
});

client.login(process.env.TOKEN);
```

---

### Slash Commands

Slash commands must be **registered** before they appear in Discord. You register them once, then handle them in your `interactionCreate` event.

```js
const { REST, Routes, SlashCommandBuilder } = require('discord.js');

// Register the command (run this once, or on startup)
const commands = [
  new SlashCommandBuilder()
    .setName('hello')
    .setDescription('Says hello back'),
].map(cmd => cmd.toJSON());

const rest = new REST({ version: '10' }).setToken(process.env.TOKEN);

rest.put(
  Routes.applicationCommands('YOUR_CLIENT_ID'),
  { body: commands }
).then(() => console.log('Commands registered'));

// Handle the command
client.on('interactionCreate', async (interaction) => {
  if (!interaction.isChatInputCommand()) return;

  if (interaction.commandName === 'hello') {
    await interaction.reply('Hello there!');
  }
});
```

Replace `YOUR_CLIENT_ID` with the **Application ID** from the Discord Developer Portal.

---

### Sending Embeds

```js
const { EmbedBuilder } = require('discord.js');

const embed = new EmbedBuilder()
  .setTitle('My Embed')
  .setDescription('This is an embed message.')
  .setColor(0x5865F2)
  .setTimestamp();

message.channel.send({ embeds: [embed] });
```

---

## Intents — What They Are and Why They Matter

Intents tell Discord which events your bot wants to receive. Without the right intents, your event listeners simply won't fire.

| Intent | What it enables |
|--------|----------------|
| `Guilds` | Server join/leave, channel updates |
| `GuildMessages` | Receiving messages in servers |
| `MessageContent` | Reading the actual text of messages (**privileged**) |
| `GuildMembers` | Member join/leave events (**privileged**) |
| `GuildPresences` | Online status updates (**privileged**) |
| `DirectMessages` | DMs sent to the bot |

**Privileged intents** must be enabled manually in the Discord Developer Portal under **Bot → Privileged Gateway Intents**, and for bots in 100+ servers they require approval from Discord.

---

## Things to Watch Out For

### Token Security
- **Never share your bot token.** Anyone with it has full control of your bot.
- **Never commit it to Git.** Use `.env` and `.gitignore`.
- If your token is ever exposed, go to the Developer Portal and regenerate it immediately.

### Rate Limits
- Discord enforces rate limits on API calls. discord.js handles most of this automatically, but avoid sending messages in tight loops — you can get your bot temporarily blocked.
- Use `await` properly with async functions to avoid firing many requests at once.

### Handling Errors
- Wrap async operations in `try/catch` blocks, especially `interaction.reply()` — if you reply twice or reply after the interaction expires (3-second window), it will throw.
- For interactions, if you need more than 3 seconds to respond, use `interaction.deferReply()` first.

### Avoiding Infinite Loops
- Always check `if (message.author.bot) return;` at the top of your `messageCreate` handler, or your bot may respond to itself and loop endlessly.

### Partials
- Some events (like reactions on old messages or DMs) require enabling **Partials** in your client options, otherwise the data will be incomplete or missing.

```js
const { Client, GatewayIntentBits, Partials } = require('discord.js');

const client = new Client({
  intents: [...],
  partials: [Partials.Message, Partials.Channel, Partials.Reaction],
});
```

### Bot Permissions
- Even with the right intents, the bot also needs the correct **server permissions** (e.g. `Send Messages`, `Embed Links`) in the specific channels it operates in.

### discord.js Version
- This project uses **discord.js v14**. Code from older tutorials (v12 or v13) will not work without changes — the API changed significantly. Always check the [v14 docs](https://discord.js.org/).

---

## Useful Links

- [discord.js Documentation](https://discord.js.org/)
- [discord.js Guide](https://discordjs.guide/)
- [Discord Developer Portal](https://discord.com/developers/applications)
- [Discord API Docs](https://discord.com/developers/docs/intro)
- [Discord.js GitHub](https://github.com/discordjs/discord.js)
