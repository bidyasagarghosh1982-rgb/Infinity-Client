import { useCallback, useEffect, useRef, useState } from 'react';
import { call } from '../lib/api';
import { Icon } from '../components/Icons';

/** Mirror of the descriptor `recording:play` returns from electron/services/videorecording.ts. */
export interface RecordingPlayback {
  ok: boolean;
  url: string | null;
  mime: string;
  name: string;
  file: string;
  supported: boolean;
  error: string | null;
}

function clock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hours > 0 ? `${hours}:${pad(mins)}:${pad(secs)}` : `${mins}:${pad(secs)}`;
}

/**
 * Plays a saved Studio recording inside the launcher. The file is streamed from the recordings
 * folder through `infinity-recording://`, so it is only ever read: playback never renames, moves
 * or rewrites the original.
 *
 * Containers Chromium cannot decode (MKV, and MOV files that are not MP4-compatible) and files
 * that fail to decode fall back to the Windows player instead of pretending to work.
 */
export function RecordingPlayer({ playback, onClose }: { playback: RecordingPlayback; onClose: () => void }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const shellRef = useRef<HTMLDivElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [failure, setFailure] = useState('');
  const [note, setNote] = useState('');

  const inline = playback.ok && !!playback.url && playback.supported && !failure;
  const max = Number.isFinite(duration) && duration > 0 ? duration : 0;

  useEffect(() => {
    setPlaying(false);
    setTime(0);
    setDuration(0);
    setFailure('');
    setNote('');
  }, [playback.file]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
        return;
      }
      if (event.key === ' ' && !failure) {
        const video = videoRef.current;
        if (!video) return;
        event.preventDefault();
        if (video.paused) void video.play().catch(() => setFailure('Could not start playback.'));
        else video.pause();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [failure, onClose]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = volume;
    video.muted = muted;
  }, [volume, muted]);

  const toggle = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      const started = video.play();
      if (started && typeof started.catch === 'function') {
        started.catch((err: Error) => setFailure(`Windows could not play this file: ${err.message}`));
      }
    } else {
      video.pause();
    }
  }, []);

  const seek = (value: number) => {
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = value;
    setTime(value);
  };

  const fullscreen = () => {
    const target = shellRef.current;
    const request = target?.requestFullscreen?.bind(target);
    if (!request) {
      setNote('Fullscreen is not available in this window.');
      return;
    }
    setNote('');
    request().catch(() => setNote('Windows would not switch this video to fullscreen.'));
  };

  const openExternal = async () => {
    setNote('');
    try {
      const result = await call<{ ok: boolean; error?: string | null }>('recording:open-external', playback.file);
      if (!result?.ok) setNote(result?.error || 'Windows could not open that file.');
    } catch (err) {
      setNote((err as Error).message);
    }
  };

  const reveal = () => call('recording:reveal', playback.file).catch(() => setNote('Could not show that file.'));

  return (
    <div className="vs-modal-backdrop" onClick={onClose}>
      <div className="vs-modal vs-player" onClick={(event) => event.stopPropagation()} ref={shellRef}>
        <div className="vs-modal-head">
          <Icon.Play size={14} />
          <span title={playback.file}>{playback.name || 'Recording'}</span>
          <button className="vs-mini" onClick={onClose} title="Close player">
            <Icon.Close size={12} />
          </button>
        </div>

        {inline ? (
          <video
            ref={videoRef}
            className="vs-player-video"
            src={playback.url || undefined}
            preload="metadata"
            autoPlay
            onClick={toggle}
            onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)}
            onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
            onError={() => {
              setPlaying(false);
              setFailure(
                'This recording could not be decoded — its codec is not supported here, or the file is still being written.'
              );
            }}
          />
        ) : (
          <div className="vs-player-fallback">
            <Icon.Play size={22} />
            <strong>
              {failure
                ? 'Cannot play this file here'
                : playback.ok
                  ? 'Not playable inside Infinity'
                  : 'Recording unavailable'}
            </strong>
            <p>
              {failure ||
                playback.error ||
                `${playback.name} is ${playback.mime || 'an unknown format'}. Infinity plays MP4 and WebM recordings in the app; other containers open in Windows.`}
            </p>
            <div className="vs-player-fallback-actions">
              <button className="primary small" onClick={openExternal}>
                <Icon.Play size={12} /> Open in Windows player
              </button>
              <button className="ghost small" onClick={reveal}>
                <Icon.Folder size={12} /> Show in folder
              </button>
            </div>
            {note && <p className="vs-note-inline">{note}</p>}
          </div>
        )}

        {inline && (
          <div className="vs-player-controls">
            <button className="primary small" onClick={toggle} title={playing ? 'Pause' : 'Play'}>
              <Icon.Play size={12} /> {playing ? 'Pause' : 'Play'}
            </button>
            <span className="vs-player-time mono">
              {clock(time)} / {max > 0 ? clock(max) : '—'}
            </span>
            <input
              className="vs-player-seek"
              type="range"
              min={0}
              max={max}
              step={0.1}
              value={Math.min(time, max)}
              disabled={max === 0}
              onChange={(event) => seek(Number(event.target.value))}
              aria-label="Seek"
            />
            <button className="ghost small" onClick={() => setMuted((value) => !value)} title={muted ? 'Unmute' : 'Mute'}>
              <Icon.Volume size={12} /> {muted ? 'Muted' : 'Mute'}
            </button>
            <input
              className="vs-player-volume"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={volume}
              onChange={(event) => setVolume(Number(event.target.value))}
              aria-label="Volume"
            />
            <button className="ghost small" onClick={fullscreen}>
              Fullscreen
            </button>
            <button className="ghost small" onClick={openExternal} title="Open with the Windows video player">
              Windows player
            </button>
            {note && <span className="vs-note-inline">{note}</span>}
          </div>
        )}
      </div>
    </div>
  );
}
