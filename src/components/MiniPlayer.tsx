import { useEffect, useState } from 'react';
import { Icon } from './Icons';
import { useApp } from '../lib/app-context';
import { useMusicPlayer } from '../lib/music-player';

/**
 * Optional floating mini-player. It is off unless "Enable Floating Mini-player" is switched on in
 * Launcher Settings, and it only appears once a track is loaded.
 */
export function MiniPlayer() {
  const { state } = useApp();
  const player = useMusicPlayer();
  const [collapsed, setCollapsed] = useState(false);
  const [closed, setClosed] = useState(false);
  const enabled = !!state.settings.musicMiniPlayer;

  // Starting another track brings a dismissed player back.
  useEffect(() => {
    setClosed(false);
    setCollapsed(false);
  }, [player.currentId]);

  if (!enabled || !player.current || closed) return null;

  if (collapsed) {
    return (
      <button
        className="mini-player-pill"
        title="Show the mini-player"
        onClick={() => setCollapsed(false)}
      >
        <Icon.Music size={15} />
        <span>{player.playing ? 'Playing' : 'Paused'}</span>
      </button>
    );
  }

  return (
    <aside className="mini-player" aria-label="Mini music player">
      <div className={`mini-art${player.playing ? ' playing' : ''}`}>
        {player.current.artwork ? (
          <img src={player.current.artwork} alt="" loading="lazy" />
        ) : (
          <Icon.Music size={18} />
        )}
      </div>
      <div className="mini-meta">
        <strong title={player.current.title}>{player.current.title}</strong>
        <span>{player.current.artist || 'Unknown artist'}</span>
      </div>
      <div className="mini-actions">
        <button className="icon-only" title={player.playing ? 'Pause' : 'Play'} onClick={player.toggle}>
          {player.playing ? <Icon.Pause size={14} /> : <Icon.Play size={14} />}
        </button>
        <button className="icon-only mini-next" title="Next track" disabled={!player.queue.length} onClick={player.next}>
          <Icon.Chevron size={14} />
        </button>
        <button className="icon-only" title="Hide the mini-player" onClick={() => setCollapsed(true)}>
          <Icon.Minus size={14} />
        </button>
        <button className="icon-only" title="Close the mini-player" onClick={() => setClosed(true)}>
          <Icon.Close size={14} />
        </button>
      </div>
    </aside>
  );
}
