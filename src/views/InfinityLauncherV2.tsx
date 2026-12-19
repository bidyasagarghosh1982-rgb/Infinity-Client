import React, { useEffect, useState } from "react";
import {
  Home, Play, Bell, Music, Puzzle, Folder, Sparkles, Globe, Users, Plus,
  Gamepad2, Bot, Video, Settings, Search, Download, Monitor, Clock,
  ShieldCheck, Palette, ChevronRight, Activity, Minus, Square, X, Terminal,
  Layers, Shirt, Wind, Smile, PersonStanding, Crosshair, Gamepad, Sliders,
  Gauge, Rocket, Boxes, Wrench, History, AlertTriangle, Map, BarChart3, Sprout,
  Archive, Share2, FileSearch, Stethoscope, Network, BookOpen, Trophy,
  Clapperboard, Repeat, Cpu, Smartphone, UserCog, Save, type LucideIcon
} from "lucide-react";
import type { Page } from "../lib/app-context";
import { useApp } from "../lib/app-context";
import { call, isDesktop, loaderLabel, windowControls } from "../lib/api";
import type { Progress } from "../lib/types";
import { SkinHead } from "../components/SkinRender";
import { SessionSummaryCard } from "../components/SessionSummary";
import "../styles-infinity-v2.css";

type NavIcon = LucideIcon;

interface NavItem {
  page: Page;
  label: string;
  icon: NavIcon;
}

/** Every page of the app, in groups. A group folds away, so the list stays short. */
const NAV_GROUPS: { title: string; items: NavItem[] }[] = [
  {
    title: "Play",
    items: [
      { page: "home", label: "Home", icon: Home },
      { page: "instances", label: "Play", icon: Play },
      { page: "editions", label: "Editions", icon: Layers },
      { page: "browse", label: "Browse Content", icon: Search },
      { page: "mods", label: "Mods", icon: Puzzle },
      { page: "resourcepacks", label: "Resource Packs", icon: Folder },
      { page: "shaders", label: "Shaders", icon: Sparkles },
      { page: "modpacks", label: "Modpacks", icon: Boxes },
      { page: "plugins", label: "Plugins", icon: Network },
      { page: "datapacks", label: "Data Packs", icon: Archive },
      { page: "servers", label: "Servers", icon: Globe },
      { page: "serverbrowser", label: "Server Browser", icon: Network },
      { page: "packs", label: "Create Pack", icon: Plus },
      { page: "music", label: "Music", icon: Music }
    ]
  },
  {
    title: "Character",
    items: [
      { page: "skins", label: "Skins", icon: Palette },
      { page: "capes", label: "Capes", icon: Shirt },
      { page: "elytras", label: "Elytras", icon: Wind },
      { page: "cosmetics", label: "Cosmetics", icon: Sparkles },
      { page: "emotes", label: "Emotes", icon: Smile },
      { page: "animations", label: "Animations", icon: PersonStanding },
      { page: "crosshair", label: "Crosshair", icon: Crosshair },
      { page: "controls", label: "Controls", icon: Gamepad },
      { page: "visualpresets", label: "Visual Presets", icon: Sliders }
    ]
  },
  {
    title: "Performance",
    items: [
      { page: "performance", label: "Performance Lab", icon: Gauge },
      { page: "optimizer", label: "Optimizer", icon: Rocket },
      { page: "fsr", label: "FSR Upscaler", icon: Sparkles },
      { page: "safelaunch", label: "Safe Launch", icon: ShieldCheck },
      { page: "launcherplugins", label: "Launcher Plugins", icon: Puzzle },
      { page: "sandbox", label: "Mod Sandbox", icon: Boxes },
      { page: "health", label: "Server Doctor", icon: Stethoscope },
      { page: "compare", label: "Compare", icon: Trophy }
    ]
  },
  {
    title: "Tools",
    items: [
      { page: "modupdates", label: "Mod Updates", icon: Activity },
      { page: "modhistory", label: "Mod History", icon: History },
      { page: "packconflicts", label: "Pack Conflicts", icon: AlertTriangle },
      { page: "worldpreviewer", label: "World Previewer", icon: Map },
      { page: "worldstats", label: "World Stats", icon: BarChart3 },
      { page: "seedexplorer", label: "Seed Explorer", icon: Sprout },
      { page: "instancetools", label: "Instance Tools", icon: Wrench },
      { page: "backups", label: "Backups", icon: Archive },
      { page: "sharecodes", label: "Share Codes", icon: Share2 },
      { page: "fileopener", label: "File Opener", icon: FileSearch },
      { page: "diagnostics", label: "Diagnostics", icon: Stethoscope }
    ]
  },
  {
    title: "Studio",
    items: [
      { page: "ai", label: "AI Studio", icon: Bot },
      { page: "studio", label: "Video Studio", icon: Video },
      { page: "recordingmonitor", label: "Recording Studio", icon: Clapperboard },
      { page: "replay", label: "Replays", icon: Repeat }
    ]
  },
  {
    title: "Client & Social",
    items: [
      { page: "clienthub", label: "Infinity Client", icon: Gamepad2 },
      { page: "clients", label: "Clients", icon: Cpu },
      { page: "bedrock", label: "Bedrock", icon: Smartphone },
      { page: "bedrockworkspace", label: "Bedrock Workspace", icon: Wrench },
      { page: "bedrockaddons", label: "Bedrock Add-ons", icon: Plus },
      { page: "bedrockclient", label: "Bedrock Client", icon: Gamepad },
      { page: "social", label: "Friends", icon: Users },
      { page: "community", label: "Community", icon: BookOpen },
      { page: "news", label: "News", icon: Bell },
      { page: "arcade", label: "Arcade", icon: Gamepad }
    ]
  },
  {
    title: "You",
    items: [
      { page: "accounts", label: "Accounts", icon: UserCog },
      { page: "profiles", label: "Profiles", icon: UserCog },
      { page: "themes", label: "Themes", icon: Palette },
      { page: "setupbackup", label: "Setup Backup", icon: Save },
      { page: "settings", label: "Settings", icon: Settings }
    ]
  }
];

const GROUP_FOR_PAGE: Record<string, string> = Object.fromEntries(
  NAV_GROUPS.flatMap((group) => group.items.map((item) => [item.page, group.title]))
);
const OPEN_BY_DEFAULT = ["Play", "Character"];

const QUICK_ACTIONS: { label: string; icon: NavIcon; page: Page }[] = [
  { label: "Create Server", icon: Globe, page: "servers" },
  { label: "Export Modpack", icon: Folder, page: "packs" },
  { label: "Manage Mods", icon: Puzzle, page: "mods" },
  { label: "Skins", icon: Palette, page: "skins" },
  { label: "Server Doctor", icon: ShieldCheck, page: "health" },
  { label: "Browse Content", icon: Search, page: "browse" }
];

const MODPACKS: { name: string; description: string; art: string }[] = [
  { name: "Survival", description: "Adventure and exploration", art: "SURVIVAL" },
  { name: "ALL THE MODS", description: "Technology and magic", art: "ALL THE MODS" },
  { name: "CREATE", description: "Build something amazing", art: "CREATE" },
  { name: "Better Minecraft", description: "Enhanced survival", art: "BETTER MC" }
];

const NEWS: { emoji: string; title: string; body: string; date: string }[] = [
  { emoji: "🚀", title: "Infinity Launcher Update", body: "Discover the latest features.", date: "December 2026" },
  { emoji: "🎮", title: "New Minecraft Updates", body: "Explore what's new.", date: "December 2026" },
  { emoji: "✨", title: "Infinity Client Update", body: "New improvements are coming.", date: "December 2026" }
];

interface HomeFriend {
  uuid: string;
  name: string;
  online: boolean;
}

function SectionTitle({
  children,
  action = "View all",
  onAction
}: {
  children: React.ReactNode;
  action?: string;
  onAction?: () => void;
}) {
  return (
    <div className="section-title">
      <h3>{children}</h3>
      <button onClick={onAction}>
        {action} <ChevronRight size={13} />
      </button>
    </div>
  );
}

export interface InfinityLauncherV2Props {
  children?: React.ReactNode;
  progress?: Progress | null;
  onSearch?: (query: string) => void;
  onOpenDownloads?: () => void;
  onOpenConsole?: () => void;
  online?: boolean | null;
}

export function InfinityLauncherV2View({
  children,
  progress,
  onSearch,
  onOpenDownloads,
  onOpenConsole,
  online
}: InfinityLauncherV2Props) {
  const { state, page, setPage, run, notify, busy } = useApp();
  const [query, setQuery] = useState("");

  const account = state.accounts.find((a) => a.id === state.activeAccountId) || null;
  const instances = state.instances;
  const selected = instances.find((i) => i.id === state.selectedInstanceId) || instances[0] || null;
  const downloads = state.downloads || [];
  // Real friends from the Social session. There is no sample list: an empty account shows
  // "You don't have friends yet" instead of names that belong to nobody.
  const [friends, setFriends] = useState<HomeFriend[] | null>(null);
  useEffect(() => {
    if (page !== "home") return;
    let alive = true;
    call<any>("social:snapshot")
      .then((snapshot) => {
        if (!alive) return;
        setFriends(Array.isArray(snapshot?.friends) ? (snapshot.friends as HomeFriend[]) : []);
      })
      .catch(() => {
        if (alive) setFriends([]);
      });
    return () => {
      alive = false;
    };
  }, [page]);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(OPEN_BY_DEFAULT.map((title) => [title, true]))
  );

  // The page you are on always shows in the sidebar, even after a restore or a command palette jump.
  useEffect(() => {
    const group = GROUP_FOR_PAGE[page];
    if (group) setOpenGroups((prev) => (prev[group] ? prev : { ...prev, [group]: true }));
  }, [page]);

  const toggleGroup = (title: string) =>
    setOpenGroups((prev) => ({ ...prev, [title]: !prev[title] }));

  const go = (target: Page) => setPage(target);

  const submitSearch = (event: React.FormEvent) => {
    event.preventDefault();
    const text = query.trim();
    if (!text) return;
    if (onSearch) onSearch(text);
    else go("browse");
  };

  const playSelected = async () => {
    if (!selected) {
      go("instances");
      return;
    }
    if (!account) {
      notify("error", "Create an offline account or sign in first");
      go("accounts");
      return;
    }
    const res = await run(`Launching ${selected.name}`, () => call("instances:play", selected.id));
    if (res) notify("success", `${selected.name} is starting — check the console`);
  };

  const modCount = downloads.filter((d) => d.kind === "mod").length;
  const stats: { icon: NavIcon; title: string; value: string; sub: string }[] = [
    { icon: Monitor, title: "Total Mods", value: String(modCount), sub: "Installed mods" },
    { icon: Folder, title: "Instances", value: String(instances.length), sub: "Saved instances" },
    { icon: Users, title: "Servers", value: String(state.servers.length), sub: "Saved servers" },
    {
      icon: Clock,
      title: "Version",
      value: selected?.mcVersion || "—",
      sub: selected ? loaderLabel(selected.loader) : "No instance selected"
    }
  ];

  const pct = progress && progress.total > 0 ? Math.min(100, Math.round((progress.current / progress.total) * 100)) : 0;
  const showDownload = !!progress && progress.total > 0;

  return (
    <div className={`app-shell${page === "home" ? "" : " no-panel"}`}>
      {/* SIDEBAR */}
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon">∞</div>
          <div>
            <strong>INFINITY</strong>
            <small>LAUNCHER</small>
          </div>
        </div>

        <nav className="nav-groups">
          {NAV_GROUPS.map((group) => {
            const open = !!openGroups[group.title];
            const active = group.items.some((item) => item.page === page);
            return (
              <div className={`nav-group${open ? " open" : ""}${active ? " current" : ""}`} key={group.title}>
                <button
                  className="nav-group-head"
                  onClick={() => toggleGroup(group.title)}
                  aria-expanded={open}
                >
                  <span>{group.title}</span>
                  <ChevronRight size={12} className="nav-group-chevron" />
                </button>
                {open &&
                  group.items.map(({ page: target, label, icon: NavItemIcon }) => (
                    <button
                      className={`nav-item ${page === target ? "active" : ""}`}
                      key={`${group.title}-${label}`}
                      onClick={() => go(target)}
                      title={label}
                    >
                      <NavItemIcon size={15} />
                      <span>{label}</span>
                    </button>
                  ))}
              </div>
            );
          })}
        </nav>

        <button className="sidebar-user" onClick={() => go("accounts")} title="Accounts">
          {account ? (
            account.localSkin ? (
              <SkinHead src={account.localSkin} size={31} className="avatar" />
            ) : (
              <img className="avatar" src={`https://mc-heads.net/avatar/${account.uuid.replace(/-/g, "")}/64`} alt="" />
            )
          ) : (
            <div className="avatar">?</div>
          )}
          <div>
            <strong>{account ? account.name : "Sign in"}</strong>
            <small>
              {account
                ? account.type === "microsoft"
                  ? "Microsoft Account"
                  : account.type === "infinity"
                    ? "Infinity Account"
                    : "Offline Account"
                : "No account"}
            </small>
          </div>
        </button>
      </aside>

      {/* MAIN AREA */}
      <main className="main-area">
        <header className="topbar">
          <form className="search" onSubmit={submitSearch}>
            <Search size={14} />
            <input
              placeholder="Search mods, instances, settings..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </form>

          <div className="top-actions">
            {online === false && (
              <span className="offline-pill" title="No internet connection — local features keep working">
                Offline
              </span>
            )}
            <button onClick={() => go("social")} title="Friends">
              <Users size={14} /> Friends
            </button>
            <button onClick={onOpenDownloads} title="Downloads">
              <Download size={14} /> Downloads
              {downloads.length > 0 && <span className="count">{downloads.length > 99 ? "99+" : downloads.length}</span>}
            </button>
            <button onClick={onOpenConsole} title="Console">
              <Terminal size={14} /> Console
            </button>
            <button onClick={() => go("settings")} title="Settings">
              <Settings size={14} /> Settings
            </button>
            <button className="icon-button" onClick={() => go("news")} title="News">
              <Bell size={15} />
            </button>
            {isDesktop && (
              <div className="window-controls">
                <button onClick={() => windowControls.minimize()} aria-label="Minimize">
                  <Minus size={14} />
                </button>
                <button onClick={() => windowControls.maximize()} aria-label="Maximize">
                  <Square size={13} />
                </button>
                <button className="close" onClick={() => windowControls.close()} aria-label="Close">
                  <X size={14} />
                </button>
              </div>
            )}
          </div>
        </header>

        <div className="dashboard">
          {page === "home" ? (
            <>
              {/* HERO */}
              <section className="hero">
                <div className="hero-content">
                  <span className="welcome">WELCOME BACK, {(account?.name || "PLAYER").toUpperCase()}! 👋</span>
                  <h1>
                    INFINITY <span>LAUNCHER</span>
                  </h1>
                  <p>Play Beyond Limits</p>
                  <small>Your Minecraft experience, upgraded.</small>

                  <div className="hero-buttons">
                    <button className="primary" onClick={playSelected} disabled={!!state.running || !!busy}>
                      <Play size={14} /> {busy ? "Working…" : "Play Minecraft"}
                    </button>
                    <button className="secondary" onClick={() => go("studio")}>
                      <Folder size={14} /> Open Studio
                    </button>
                  </div>
                </div>

                <div className="hero-version">
                  <span>Minecraft</span>
                  <strong>{selected?.mcVersion || "1.21.x"}</strong>
                  <small>{selected ? loaderLabel(selected.loader) : "Ready to play"}</small>
                </div>
              </section>

              {/* QUICK ACTIONS */}
              <SectionTitle action="Customize" onAction={() => go("themes")}>
                ⚡ Quick Actions
              </SectionTitle>

              <section className="actions-grid">
                {QUICK_ACTIONS.map(({ label, icon: ActionIcon, page: target }) => (
                  <button className="action-card" key={label} onClick={() => go(target)}>
                    <ActionIcon size={17} />
                    <span>{label}</span>
                  </button>
                ))}
              </section>

              {/* STATISTICS */}
              <section className="stats-grid">
                {stats.map(({ icon: StatIcon, title, value, sub }) => (
                  <div className="stat-card" key={title}>
                    <div className="stat-icon">
                      <StatIcon size={17} />
                    </div>
                    <div>
                      <small>{title}</small>
                      <strong>{value}</strong>
                      <span>{sub}</span>
                    </div>
                  </div>
                ))}
              </section>

              {/* SESSION SUMMARY */}
              <SessionSummaryCard />

              {/* MODPACKS AND NEWS */}
              <div className="content-grid">
                <section>
                  <SectionTitle onAction={() => go("modpacks")}>🎮 Featured Modpacks</SectionTitle>

                  <div className="modpack-grid">
                    {MODPACKS.map(({ name, description, art }, index) => (
                      <article className="modpack-card" key={name}>
                        <div className={`modpack-image image-${index}`}>{art}</div>
                        <strong>{name}</strong>
                        <small>{description}</small>
                        <button onClick={() => go("modpacks")}>
                          Explore <ChevronRight size={12} />
                        </button>
                      </article>
                    ))}
                  </div>
                </section>

                <section>
                  <SectionTitle onAction={() => go("news")}>📰 Latest News</SectionTitle>

                  <div className="news-list">
                    {NEWS.map((item) => (
                      <article key={item.title} onClick={() => go("news")} style={{ cursor: "pointer" }}>
                        <div className="news-thumb">{item.emoji}</div>
                        <div>
                          <strong>{item.title}</strong>
                          <small>{item.body}</small>
                          <span>{item.date}</span>
                        </div>
                      </article>
                    ))}
                  </div>
                </section>
              </div>

              {/* FEATURE BANNER */}
              <section className="feature-banner">
                <div>
                  <small>DISCOVER SOMETHING NEW</small>
                  <h2>A Better Minecraft Experience</h2>
                  <p>Explore, create and play without limits.</p>
                </div>
                <button className="primary" onClick={() => go("browse")}>
                  Explore Now <ChevronRight size={14} />
                </button>
              </section>
            </>
          ) : (
            <div className="page-host">{children}</div>
          )}

          <footer>Made with ♥ for the Minecraft Community</footer>
        </div>
      </main>

      {/* RIGHT PANEL */}
      {page === "home" && (
        <aside className="right-panel">
          <section className="panel-section">
            <SectionTitle onAction={() => go("social")}>👥 Friends</SectionTitle>
            {friends === null ? (
              <div className="friend-empty">
                <small>Loading friends…</small>
              </div>
            ) : friends.length === 0 ? (
              <div className="friend-empty">
                <strong>You don't have friends yet</strong>
                <span>Open Friends and add someone by Minecraft name.</span>
                <button className="ghost small" onClick={() => go("social")}>
                  Open Friends
                </button>
              </div>
            ) : (
              friends.map((friend) => (
                <div className="friend" key={friend.uuid}>
                  <div className="friend-avatar">{friend.name.slice(0, 1).toUpperCase()}</div>
                  <div>
                    <strong>{friend.name}</strong>
                    <small>{friend.online ? "Online" : "Offline"}</small>
                  </div>
                  <span className={`online-dot ${friend.online ? "" : "off"}`} />
                </div>
              ))
            )}
          </section>

          <section className="assistant-card">
            <div className="assistant-heading">
              <Sparkles size={15} />
              <strong>Infinity Assistant</strong>
              <span>AI</span>
            </div>

            <div className="assistant-orb">∞</div>
            <h4>Need help?</h4>
            <p>I'm here to assist you with your Minecraft experience.</p>
            <button className="assistant-button" onClick={() => go("ai")}>
              Ask Infinity AI <ChevronRight size={13} />
            </button>
          </section>

          <section className="panel-section competitors">
            <SectionTitle onAction={() => go("compare")}>🏆 Competitor Showcase</SectionTitle>
            <div className="competitor">
              <span>🟣</span>
              <div>
                <strong>Flarial</strong>
                <small>Client</small>
              </div>
              <b>9.8/10</b>
            </div>
            <div className="competitor">
              <span>🔵</span>
              <div>
                <strong>Zero Launcher</strong>
                <small>Launcher</small>
              </div>
              <b>9.5/10</b>
            </div>
            <div className="competitor">
              <span>🟢</span>
              <div>
                <strong>Polar Client</strong>
                <small>Client</small>
              </div>
              <b>9.2/10</b>
            </div>
          </section>
        </aside>
      )}

      {/* DOWNLOAD BAR */}
      {showDownload && (
        <div className="download-bar">
          <div className="download-info">
            <div className="download-icon">
              <Download size={16} />
            </div>
            <div>
              <strong>{busy || "Downloading"}</strong>
              <small>
                {progress!.current} / {progress!.total} files
              </small>
            </div>
          </div>
          <div className="progress-track">
            <div style={{ width: `${pct}%` }} />
          </div>
          <span>{pct}%</span>
          <button onClick={() => go("instances")} title="Open instances">
            <Play size={15} />
          </button>
        </div>
      )}
    </div>
  );
}

export default InfinityLauncherV2View;
