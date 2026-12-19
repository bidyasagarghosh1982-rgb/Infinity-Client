// InfinityClient Discord server setup.
// Usage:
//   DISCORD_TOKEN=... DISCORD_GUILD_ID=1583505755271864482 node setup.mjs
// Optional: SERVER_ICON=../../build/icon.png node setup.mjs
// Needs a bot in the server with the Administrator permission.
// The script is safe to run more than once. It skips roles and channels that already exist.

import fs from 'node:fs';
import path from 'node:path';

const TOKEN = process.env.DISCORD_TOKEN;
const GUILD_ID = process.env.DISCORD_GUILD_ID || '1583505755271864482';
const API = 'https://discord.com/api/v10';

if (!TOKEN) {
  console.error('Set DISCORD_TOKEN to your bot token first.');
  process.exit(1);
}

async function api(method, route, body) {
  const res = await fetch(API + route, {
    method,
    headers: {
      Authorization: 'Bot ' + TOKEN,
      'Content-Type': 'application/json'
    },
    body: body ? JSON.stringify(body) : undefined
  });
  if (res.status === 204) return null;
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    throw new Error(`${method} ${route} failed (${res.status}): ${typeof data === 'string' ? data : JSON.stringify(data)}`);
  }
  return data;
}

const bit = (n) => (1n << BigInt(n)).toString();
const VIEW_CHANNEL = bit(10);
const SEND_MESSAGES = bit(11);
const ADD_REACTIONS = bit(6);
const READ_HISTORY = bit(16);
const CONNECT = bit(20);
const SPEAK = bit(21);

const ROLE_COLORS = {
  Admin: 0x6d3ff0,
  Moderator: 0xe05bff,
  Tester: 0x3fd0ff,
  Booster: 0xff7ad9,
  Member: 0xb9b6d3,
  Bot: 0x8a8a8a
};

const WELCOME = `# Welcome to Infinity Client

A Minecraft launcher for Windows, Linux, macOS and Android with Java, Bedrock and Rust editions.

**Download**
- Website: https://infinity-client.freebuff.site
- GitHub: https://github.com/bidyasagarghosh1982-rgb/Infinity-Client/releases/latest

**Get help**
- Questions: <#HELP>
- Report bugs: <#BUGS>
- Suggest ideas: <#SUGGESTIONS>
- Show your builds: <#SCREENSHOTS>`;

const RULES = `**1. Be kind.** No insults, harassment or slurs.
**2. Keep it on topic.** Use the right channel.
**3. No spam, ads or self-promotion.**
**4. No piracy, cracked accounts or leaked builds.**
**5. No personal data.** Do not post yours or anyone else's.
**6. Follow the Discord Terms of Service and Community Guidelines.**
**7. Staff decisions are final.** Ask in <#HELP> if you need clarity.`;

const DOWNLOADS = `# Download Infinity Launcher

**All platforms**
https://infinity-client.freebuff.site

**Direct files (always latest release)**
- Windows installer: https://github.com/bidyasagarghosh1982-rgb/Infinity-Client/releases/latest
- Android APK: https://github.com/bidyasagarghosh1982-rgb/Infinity-Client/releases/latest/download/Infinity-Launcher-android.apk
- Linux AppImage (x86_64): https://github.com/bidyasagarghosh1982-rgb/Infinity-Client/releases/latest/download/Infinity-Launcher-linux-x86_64.AppImage
- macOS Intel: https://github.com/bidyasagarghosh1982-rgb/Infinity-Client/releases/latest/download/Infinity-Launcher-macos-x64.dmg
- macOS Apple chip: https://github.com/bidyasagarghosh1982-rgb/Infinity-Client/releases/latest/download/Infinity-Launcher-macos-arm64.dmg

**Notes**
- Android needs Android 8.0 or newer.
- Linux: run \`chmod +x Infinity-Launcher-linux-x86_64.AppImage\`, then open it.
- macOS builds are not signed. Allow the app in System Settings after the first open.
- iOS is in planning. There is no iOS app yet.`;

const INSTALL = `# Install guide

**Windows 10 or 11**
1. Download the installer from the website or GitHub.
2. Run the installer and open Infinity Launcher.
3. Add your account on the Accounts page.
4. Make an instance, pick a version and loader, then press Play.

**Android 8.0 or newer**
1. Download the APK from the website or GitHub.
2. Allow install from this source when Android asks.
3. Open the app, pick your edition, version and memory, then tap Start.

**Linux x86_64**
1. Download the AppImage.
2. Run \`chmod +x Infinity-Launcher-linux-x86_64.AppImage\`.
3. Open the file.

**macOS (Intel or Apple chip)**
1. Download the DMG for your chip.
2. Open the DMG and drag the app to Applications.
3. Open the app. If macOS blocks it, allow it in System Settings > Privacy & Security.

Online play needs a Minecraft licence from Microsoft.`;

const CHANNELS = [
  { name: 'INFORMATION', type: 4, children: [
    { name: 'welcome', type: 0, readOnly: true, message: WELCOME },
    { name: 'announcements', type: 0, readOnly: true },
    { name: 'rules', type: 0, readOnly: true, message: RULES },
    { name: 'downloads', type: 0, readOnly: true, message: DOWNLOADS }
  ] },
  { name: 'COMMUNITY', type: 4, children: [
    { name: 'general', type: 0 },
    { name: 'launcher-chat', type: 0 },
    { name: 'screenshots', type: 0 },
    { name: 'suggestions', type: 15, forum: true, tags: ['Accepted', 'Planned', 'Not planned'] },
    { name: 'bug-reports', type: 15, forum: true, tags: ['Open', 'Confirmed', 'Fixed'] }
  ] },
  { name: 'SUPPORT', type: 4, children: [
    { name: 'help', type: 0 },
    { name: 'install-guide', type: 0, readOnly: true, message: INSTALL }
  ] },
  { name: 'DEVELOPMENT', type: 4, children: [
    { name: 'dev-log', type: 0 },
    { name: 'github-feed', type: 0, readOnly: true }
  ] },
  { name: 'VOICE', type: 4, children: [
    { name: 'General', type: 2 },
    { name: 'Testing', type: 2 }
  ] },
  { name: 'STAFF', type: 4, private: true, children: [
    { name: 'staff-chat', type: 0, staff: true },
    { name: 'staff-logs', type: 0, staff: true }
  ] }
];

function mergeOverwrites(list) {
  const map = new Map();
  for (const item of list) {
    map.set(`${item.type}:${item.id}`, item);
  }
  return [...map.values()];
}

async function main() {
  const me = await api('GET', '/users/@me');
  console.log(`Bot: ${me.username} (${me.id})`);

  const guild = await api('GET', `/guilds/${GUILD_ID}`);
  console.log(`Server: ${guild.name} (${GUILD_ID})`);

  // 1. Roles
  const existingRoles = await api('GET', `/guilds/${GUILD_ID}/roles`);
  const roleByName = new Map(existingRoles.map((r) => [r.name.toLowerCase(), r]));
  const roles = {};
  for (const [name, color] of Object.entries(ROLE_COLORS)) {
    let role = roleByName.get(name.toLowerCase());
    if (!role) {
      role = await api('POST', `/guilds/${GUILD_ID}/roles`, {
        name,
        color,
        mentionable: name === 'Tester' || name === 'Booster',
        permissions: '0'
      });
      console.log(`Created role: ${name}`);
    } else {
      console.log(`Role exists: ${name}`);
    }
    roles[name] = role.id;
  }

  // 2. Server icon
  const iconPath = process.env.SERVER_ICON || path.resolve('../../build/icon.png');
  if (fs.existsSync(iconPath)) {
    const dataUri = 'data:image/png;base64,' + fs.readFileSync(iconPath).toString('base64');
    await api('PATCH', `/guilds/${GUILD_ID}`, { icon: dataUri });
    console.log('Updated server icon.');
  }

  // 3. Channels
  const existingChannels = await api('GET', `/guilds/${GUILD_ID}/channels`);
  const findChannel = (name, type, parentId) =>
    existingChannels.find((c) => c.name.toLowerCase() === name.toLowerCase() && c.type === type && (!parentId || c.parent_id === parentId));

  const created = new Map();
  const allChannels = {};

  for (const category of CHANNELS) {
    let cat = findChannel(category.name, 4);
    const catOverwrites = [];
    if (category.private) {
      catOverwrites.push({ id: GUILD_ID, type: 0, allow: '0', deny: VIEW_CHANNEL });
      catOverwrites.push({ id: roles.Admin, type: 0, allow: VIEW_CHANNEL, deny: '0' });
      catOverwrites.push({ id: roles.Moderator, type: 0, allow: VIEW_CHANNEL, deny: '0' });
    }
    if (!cat) {
      cat = await api('POST', `/guilds/${GUILD_ID}/channels`, {
        name: category.name,
        type: 4,
        permission_overwrites: catOverwrites
      });
      console.log(`Created category: ${category.name}`);
    } else {
      console.log(`Category exists: ${category.name}`);
    }
    allChannels[category.name] = cat.id;

    for (const ch of category.children) {
      let channel = findChannel(ch.name, ch.type, cat.id);
      const overwrites = [];
      if (ch.readOnly || ch.staff) {
        overwrites.push({ id: GUILD_ID, type: 0, allow: VIEW_CHANNEL + READ_HISTORY, deny: SEND_MESSAGES + ADD_REACTIONS });
      }
      if (ch.staff) {
        overwrites.push({ id: roles.Admin, type: 0, allow: VIEW_CHANNEL + SEND_MESSAGES + READ_HISTORY, deny: '0' });
        overwrites.push({ id: roles.Moderator, type: 0, allow: VIEW_CHANNEL + SEND_MESSAGES + READ_HISTORY, deny: '0' });
      }
      if (ch.type === 2) {
        overwrites.push({ id: GUILD_ID, type: 0, allow: VIEW_CHANNEL + CONNECT + SPEAK, deny: '0' });
      }

      const body = { name: ch.name, type: ch.type, parent_id: cat.id };
      if (overwrites.length) body.permission_overwrites = mergeOverwrites(overwrites);
      if (ch.forum) {
        body.available_tags = (ch.tags || []).map((name) => ({ name, moderated: false }));
        body.default_sort_order = 0;
      }

      if (!channel) {
        channel = await api('POST', `/guilds/${GUILD_ID}/channels`, body);
        console.log(`Created channel: ${category.name} / ${ch.name}`);
        created.set(ch.name, channel.id);
      } else {
        console.log(`Channel exists: ${category.name} / ${ch.name}`);
      }
      allChannels[ch.name] = channel.id;
    }
  }

  // 4. First messages
  const replace = (text) => text
    .replaceAll('<#HELP>', `<#${allChannels.help}>`)
    .replaceAll('<#BUGS>', `<#${allChannels['bug-reports']}>`)
    .replaceAll('<#SUGGESTIONS>', `<#${allChannels.suggestions}>`)
    .replaceAll('<#SCREENSHOTS>', `<#${allChannels.screenshots}>`);

  for (const category of CHANNELS) {
    for (const ch of category.children) {
      if (ch.message && created.has(ch.name)) {
        await api('POST', `/channels/${created.get(ch.name)}/messages`, { content: replace(ch.message) });
        console.log(`Posted first message in #${ch.name}`);
      }
    }
  }

  // 5. Rules and announcement channels
  await api('PATCH', `/guilds/${GUILD_ID}`, {
    rules_channel_id: allChannels.rules,
    public_updates_channel_id: allChannels.announcements,
    verification_level: 2,
    explicit_content_filter: 2
  });
  console.log('Set rules channel, announcement channel and verification level.');

  console.log('\nDone. Next manual steps in Discord:');
  console.log('- Server Settings > Onboarding: set Member as the default role.');
  console.log('- Server Settings > Safety Setup > AutoMod: add rules for blocked words, mention spam and links.');
  console.log('- Channel #github-feed: Follow -> Infinity-Client repo.');
  console.log('- Make a never-expiring invite to #welcome and put it on the website.');
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
