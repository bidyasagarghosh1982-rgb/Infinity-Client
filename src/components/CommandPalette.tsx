import { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../lib/app-context';

const COMMANDS: { id: string; label: string; page: any }[] = [
  { id: 'home', label: 'Home', page: 'home' },
  { id: 'instances', label: 'Instances', page: 'instances' },
  { id: 'instancetools', label: 'Instance Tools', page: 'instancetools' },
  { id: 'packs', label: 'Infinity Packs', page: 'packs' },
  { id: 'backups', label: 'Backups', page: 'backups' },
  { id: 'clients', label: 'Clients', page: 'clients' },
  { id: 'browse', label: 'Browse', page: 'browse' },
  { id: 'servers', label: 'Servers', page: 'servers' },
  { id: 'serverbrowser', label: 'Server Browser', page: 'serverbrowser' },
  { id: 'skins', label: 'Skins', page: 'skins' },
  { id: 'capes', label: 'Capes', page: 'capes' },
  { id: 'elytras', label: 'Elytras', page: 'elytras' },
  { id: 'cosmetics', label: 'Cosmetics', page: 'cosmetics' },
  { id: 'music', label: 'Music', page: 'music' },
  { id: 'accounts', label: 'Accounts', page: 'accounts' },
  { id: 'editions', label: 'Editions', page: 'editions' },
  { id: 'optimizer', label: 'Optimizer', page: 'optimizer' },
  { id: 'performance', label: 'Performance Lab', page: 'performance' },
  { id: 'studio', label: 'Record Studio', page: 'studio' },
  { id: 'replay', label: 'Replay', page: 'replay' },
  { id: 'ai', label: 'AI Studio', page: 'ai' },
  { id: 'diagnostics', label: 'Diagnostics', page: 'diagnostics' },
  { id: 'themes', label: 'Appearance Studio', page: 'themes' },
  { id: 'plugins', label: 'Plugins', page: 'plugins' },
  { id: 'social', label: 'Social', page: 'social' },
  { id: 'community', label: 'Community', page: 'community' },
  { id: 'bedrock', label: 'Bedrock', page: 'bedrock' },
  { id: 'settings', label: 'Settings', page: 'settings' }
];

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { setPage } = useApp();
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!open) setQuery('');
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return COMMANDS;
    return COMMANDS.filter((c) => c.label.toLowerCase().includes(q));
  }, [query]);

  const go = useCallback((page: any) => {
    setPage(page);
    onClose();
  }, [setPage, onClose]);

  if (!open) return null;
  return (
    <div className="cmd-overlay" onClick={onClose}>
      <div className="cmd-panel" onClick={(e) => e.stopPropagation()}>
        <input
          className="cmd-input"
          autoFocus
          placeholder="Type a command or page name…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose();
            if (e.key === 'Enter' && filtered[0]) go(filtered[0].page);
          }}
        />
        <div className="cmd-list">
          {filtered.map((c) => (
            <button key={c.id} className="cmd-item" onClick={() => go(c.page)}>
              {c.label}
            </button>
          ))}
          {filtered.length === 0 && <p className="muted">No matches.</p>}
        </div>
      </div>
    </div>
  );
}