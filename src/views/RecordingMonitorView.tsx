import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../lib/app-context';
import { call } from '../lib/api';
import { Icon } from '../components/Icons';

interface RecordingState {
  open: boolean;
  edition: string;
  instanceName: string;
  sessionStarted: number | null;
  recording: boolean;
  recordingStarted: number | null;
  hotkey: string;
  playtimeMs: number;
  recordingMs: number;
}

const EMPTY: RecordingState = {
  open: false,
  edition: 'Bedrock',
  instanceName: '',
  sessionStarted: null,
  recording: false,
  recordingStarted: null,
  hotkey: 'Alt+Shift',
  playtimeMs: 0,
  recordingMs: 0
};

function formatMs(ms: number): string {
  if (!ms) return '0:00';
  const total = Math.floor(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function RecordingMonitorView() {
  const { setPage } = useApp();
  const [state, setState] = useState<RecordingState>(EMPTY);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const next = await call<RecordingState>('recording-monitor:state');
    if (next) setState(next);
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  const start = useCallback(async () => {
    setBusy(true);
    try {
      const next = await call<RecordingState>('recording-monitor:start');
      setState(next ?? EMPTY);
    } finally {
      setBusy(false);
    }
  }, []);

  const stop = useCallback(async () => {
    setBusy(true);
    try {
      const next = await call<RecordingState>('recording-monitor:stop');
      setState(next ?? EMPTY);
    } finally {
      setBusy(false);
    }
  }, []);

  const pause = useCallback(async () => {
    setBusy(true);
    try {
      const next = await call<RecordingState>('recording-monitor:pause');
      setState(next ?? EMPTY);
    } finally {
      setBusy(false);
    }
  }, []);

  const resume = useCallback(async () => {
    setBusy(true);
    try {
      const next = await call<RecordingState>('recording-monitor:resume');
      setState(next ?? EMPTY);
    } finally {
      setBusy(false);
    }
  }, []);

  const openOverlay = useCallback(async () => {
    await call('bedrock:overlay-start', 'Recording monitor');
    refresh();
  }, [refresh]);

  const sessionLabel = state.open
    ? state.instanceName || `${state.edition} session`
    : 'No session';

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Client-side Recording</h1>
          <p className="muted">
            Watch and control the active client-side capture for the current session. The monitor
            reads the same overlay state the launcher already keeps — start, stop, pause and resume
            are reflected here with a live duration.
          </p>
        </div>
        <button className="ghost small" disabled={busy} onClick={refresh}>
          <Icon.Refresh size={13} /> Refresh
        </button>
      </div>

      <div className="recording-card">
        <div className="recording-stage">
          <div className={`recording-dot ${state.recording ? 'live' : ''}`} />
          <div className="recording-meta">
            <strong>{sessionLabel}</strong>
            <span className="muted">{state.edition} · {state.hotkey}</span>
          </div>
          <div className="recording-time">
            <span className="recording-label">Session</span>
            <span className="recording-value">{formatMs(state.playtimeMs)}</span>
          </div>
          <div className="recording-time">
            <span className="recording-label">Captured</span>
            <span className={`recording-value ${state.recording ? 'live' : ''}`}>
              {formatMs(state.recordingMs)}
            </span>
          </div>
        </div>

        <div className="recording-controls">
          {!state.open ? (
            <button className="primary" disabled={busy} onClick={openOverlay}>
              <Icon.Studio size={14} /> Open overlay
            </button>
          ) : state.recording ? (
            <>
              <button className="ghost" disabled={busy} onClick={pause}>
                <Icon.Close size={14} /> Pause
              </button>
              <button className="primary" disabled={busy} onClick={stop}>
                <Icon.Stop size={14} /> Stop
              </button>
            </>
          ) : (
            <>
              <button className="primary" disabled={busy} onClick={resume}>
                <Icon.Play size={14} /> Resume
              </button>
              <button className="ghost" disabled={busy} onClick={stop}>
                <Icon.Close size={14} /> Stop
              </button>
            </>
          )}
          <button className="ghost small" disabled={busy} onClick={() => setPage('bedrock')}>
            <Icon.Block size={13} /> Bedrock session
          </button>
        </div>
      </div>

      <section className="panel">
        <div className="panel-head"><h3>What this monitor shows</h3></div>
        <div className="panel-body">
          <p>
            This page is a client-side recording monitor, not a studio timeline. It reflects the
            capture the launcher already has for the current overlay session — whether it is running,
            paused or stopped — and shows the captured duration as it grows.
          </p>
          <p>
            Start and stop are mirrored through the same overlay path the Bedrock session uses, so the
            timeline under Record Studio and this monitor stay consistent. The desktop app records the
            actual frames; this page only shows the state and duration.
          </p>
        </div>
      </section>

      {!state.open && (
        <div className="loading-block">
          <Icon.Studio size={16} />
          <span>No active session — open the overlay to begin.</span>
        </div>
      )}
    </div>
  );
}
