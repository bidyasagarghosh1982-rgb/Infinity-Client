# InfinityClient Discord server setup

This guide improves the **InfinityClient** Discord server (ID `1583505755271864482`). Apply these steps in the Discord app as server owner.

## 1. Server profile

- **Name:** Infinity Client
- **Icon:** use the launcher icon (`site/assets/android-icon.svg` or a 512x512 PNG of it).
- **Description:** `Minecraft launcher for Windows and Android. Java, Bedrock and Rust editions. Downloads, support and updates.`
- Enable **Community** (Server Settings > Enable Community). This unlocks rules screening, welcome screen and announcements.

## 2. Roles (Server Settings > Roles)

| Role | Color | Purpose |
| --- | --- | --- |
| `Owner` | `#9d6bff` | Highest role. |
| `Admin` | `#6d3ff0` | Trusted staff with full control. |
| `Moderator` | `#e05bff` | Manage messages and members. |
| `Tester` | `#3fd0ff` | Gets test builds first. |
| `Booster` | `#ff7ad9` | Auto role for server boosters. |
| `Member` | `#b9b6d3` | Default role for new members. |
| `Bot` | `#8a8a8a` | Role for bots only. |

Set `Member` as the default role in Onboarding.

## 3. Channels

### INFORMATION (read-only for members)
- `#welcome`
- `#announcements`
- `#rules`
- `#downloads`

### COMMUNITY
- `#general`
- `#launcher-chat`
- `#screenshots`
- `#suggestions` (forum, tags: Accepted, Planned, Not planned)
- `#bug-reports` (forum, tags: Open, Confirmed, Fixed)

### SUPPORT
- `#help`
- `#install-guide` (Windows and Android steps)

### DEVELOPMENT
- `#dev-log`
- `#github-feed` (use Follow -> Infinity-Client, so commits and releases post here)

### VOICE
- `General`
- `Testing`

### STAFF (private: Owner, Admin, Moderator)
- `#staff-chat`
- `#staff-logs`

## 4. Welcome text for `#welcome`

```md
# Infinity Client

A Minecraft launcher for Windows and Android with Java, Bedrock and Rust editions.

- Download: https://github.com/bidyasagarghosh1982-rgb/Infinity-Client/releases/latest
- Questions: #help
- Suggest ideas: #suggestions
- Report bugs: #bug-reports
```

## 5. Rules text for `#rules`

```md
1. Be kind. No insults, harassment or slurs.
2. Keep it on topic. Use the right channel.
3. No spam, advertising or self-promotion.
4. No piracy, cracked accounts or leaked builds.
5. Do not post personal data about yourself or others.
6. Follow Discord Terms of Service and Community Guidelines.
7. Staff decisions are final. Ask in #help if you need clarity.
```

## 6. Safety and automation

- Enable **Membership Screening** and add rules screening.
- Set Verification Level to `Medium` (verified email).
- Enable **AutoMod** rules for blocked words, mention spam and links.
- Add **Carl-bot** or **MEE6** for reaction roles and welcome messages.
- The `#github-feed` Follow channel shows each new APK release.

## 7. Invite

Create a permanent invite to `#welcome` (Expire after: Never, Max uses: No limit) and put it on the website.
