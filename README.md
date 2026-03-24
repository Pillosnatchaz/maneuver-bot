# WoT Replay Analyzer Discord Bot

A Node.js Discord bot that calculates winrates and average battle times from World of Tanks `.wotreplay` files. Specifically designed for tracking performance during Maneuvers.

---

## Features

- **Session-based Tracking**: Start a session for a specific team.
- **Batch Processing**: Upload multiple `.wotreplay` files at once.
- **Automatic Analysis**: Extracts result (Win/Loss/Draw), map name, enemy clan, and battle duration.
- **Reports**: Generates a summary or detailed report including winrate and average battle time.

---

## Prerequisites

- **Node.js v18 or higher**
- A **Discord bot token** from the [Discord Developer Portal](https://discord.com/developers/applications).
- **Message Content Intent** enabled in the Developer Portal.

---

## Setup

### 1. Environment Variables

Create a `.env` file in the root directory:

```env
DISCORD_TOKEN=your-bot-token-here
```

### 2. Installation

```bash
npm install
```

### 3. Running the Bot

```bash
npm start
```

---

## Usage

### Commands

- `/create maneuver-team [team-name]`  
  Starts a session and provides a summary report at the end.
- `/create maneuver-team-detailed [team-name]`  
  Starts a session and provides a detailed report including a list of matches (Enemy Clan, Map, Result).

### Workflow

1. Use one of the `/create` commands to start a session.
2. Drag and drop your `.wotreplay` files into the channel.
3. The bot will acknowledge the files received.
4. Type `done` to end the session and receive the report.

---

## Project Structure

- `index.js`: Main bot logic, replay parsing, and Discord event handling.
- `package.json`: Project configuration and dependencies (`discord.js`, `dotenv`).
- `.env`: Environment variables (not committed).
- `.env.example`: Template for environment variables.

---

## Technical Details

- **Discord.js v14**: Uses slash commands and message collectors.
- **Custom Replay Parser**: Extracts JSON blocks from the binary `.wotreplay` format to find battle results and metadata.
- **Maneuvers Only**: Currently filtered to only process battles with `battleType: 20` (Maneuvers).
