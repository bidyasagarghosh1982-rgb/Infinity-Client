# InfinityClient Discord server setup

This guide improves the **InfinityClient** Discord server (ID `1583505755271864482`).
The connected Discord tools can only read server data. Use the bot script below, or apply these steps in the Discord app as server owner.

## Quick setup with the bot script

`docs/discord-setup-bot/setup.mjs` creates the roles, categories, channels, permission overwrites, welcome text, rules, download links and install guide in one run. It uses only Node.js (version 18 or newer) and needs no packages. It is safe to run again: it skips items that already exist.

1. Open https://discord.com/developers/applications and create an application (for example **Infinity Setup**).
2. Open **Bot**, then click **Reset Token** and copy the token.
3. Open **OAuth2 > URL Generator**. Pick scope `bot` and permission `Administrator`. Open the link and add the bot to the InfinityClient server.
4. In a terminal in this repository folder, run:

```bash
cd docs/discord-setup-bot
DISCORD_TOKEN="your-bot-token" node setup.mjs
```

On Windows PowerShell:

```powershell
cd docs\discord-setup-bot
$env:DISCORD_TOKEN="your-bot-token"; node setup.mjs
```

The script also sets the server icon from `build/icon.png` and updates the rules channel, announcement channel and verification level. Remove the bot after setup if you do not want to keep it.

## Manual setup

### 1. Server profile

- **Name:** Infinity Client
- **Icon:** use `build/icon.png` (512x512 launcher icon).
- **Description:** `Minecraft launcher for Windows, Linux, macOS and Android. Java, Bedrock and Rust editions. Downloads, support and updates.`
- Enable **Community** (Server Settings > Enable Community). This unlocks rules screening, the welcome screen and announcements.

### 2. Roles (Server Settings > Roles)

| Role | Color | Purpose |
| --- | --- | --- |
| `Owner` | `#9d6bff` | You. Highest role. |
| `Admin` | `#6d3ff0` | Trusted staff with full control. |
| `Moderator` | `#e05bff` | Manage messages and members. |
| `Tester` | `#3fd0ff` | Gets test builds before release. |
| `Booster` | `#ff7ad9` | Auto role for server boosters. |
| `Member` | `#b9b6d3` | Default role for new members. |
| `Bot` | `#8a8a8a` | Role for bots only. |

Set `Member` as the default role in Onboarding.

### 3. Channels

**INFORMATION** (read-only for members)
- `#welcome` - short intro and links
- `#announcements` - news, releases and downtime
- `#rules` - server rules
- `#downloads` - Windows, Android, Linux and macOS links

**COMMUNITY**
- `#general` - main chat
- `#launcher-chat` - launcher help and tips
- `#screenshots` - images and clips
- `#suggestions` (forum) - tags: `Accepted`, `Planned`, `Not planned`
- `#bug-reports` (forum) - tags: `Open`, `Confirmed`, `Fixed`

**SUPPORT**
- `#help` - ask questions here
- `#install-guide` - install steps for Windows, Android, Linux and macOS

**DEVELOPMENT**
- `#dev-log` - progress notes
- `#github-feed` - announcements channel. In Discord: `Follow` -> `Infinity-Client` repo -> this channel.

**VOICE**
- `General`
- `Testing`

**STAFF** (private, visible only to Owner/Admin/Moderator)
- `#staff-chat`
- `#staff-logs`

### 4. Rules text for `#rules`

```md
1. Be kind. No insults, harassment or slurs.
2. Keep it on topic. Use the right channel.
3. No spam, advertising or self-promotion.
4. No piracy, cracked accounts or leaked builds.
5. Do not post personal data about yourself or others.
6. Follow Discord Terms of Service and Community Guidelines.
7. Staff decisions are final. Ask in #help if you need clarity.
```

### 5. Downloads text for `#downloads`

```md
Website: https://infinity-client.freebuff.site

Windows installer: https://github.com/bidyasagarghosh1982-rgb/Infinity-Client/releases/latest
Android APK: https://github.com/bidyasagarghosh1982-rgb/Infinity-Client/releases/latest/download/Infinity-Launcher-android.apk
Linux AppImage: https://github.com/bidyasagarghosh1982-rgb/Infinity-Client/releases/latest/download/Infinity-Launcher-linux-x86_64.AppImage
macOS Intel: https://github.com/bidyasagarghosh1982-rgb/Infinity-Client/releases/latest/download/Infinity-Launcher-macos-x64.dmg
macOS Apple chip: https://github.com/bidyasagarghosh1982-rgb/Infinity-Client/releases/latest/download/Infinity-Launcher-macos-arm64.dmg
```

### 6. Safety and automation

- **Membership Screening:** enable and add rules screening (Server Settings > Safety Setup).
- **Verification:** set Verification Level to `Medium` (verified email).
- **Auto Mod:** enable AutoMod rules for blocked words, mention spam and links.
- **Release feed:** the GitHub `Follow` channel in `#github-feed` shows every new release.
- **Reaction roles:** add Carl-bot or MEE6 if you want reaction roles in `#rules` and `#downloads`.

### 7. Invite

Create a permanent invite to `#welcome` (Invite -> Expire after: Never -> Max uses: No limit) and put it on the website.
