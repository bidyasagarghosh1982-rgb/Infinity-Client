// Hook keeping the Bedrock telemetry panel in sync.
//
// Telemetry is gathered by the overlay host (native/infinity-overlay) watching the game's
// foreground window and the keyboard. It is an estimate from the launcher side; it does not read
// the Bedrock engine, and it is clearly labelled as estimated in the HUD and the panel.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Bridge } from '../lib/api';

export interface BedrockTelemetryPanelState {
  telemetry: string;
  telemetryStatus: string;
  telemetryValid: boolean;
  hotkey: string;
  recording: boolean;
  recordingStarted: number | null;
  playtimeMs: number;
  recordingMs: number;
  telemetryFolder: string | null;
  telemetryFolderOpened: boolean;
}

export function useBedrockTelemetry(bridge: Bridge) {
  const [state, setState] = useState<BedrockTelemetryPanelState>({
    telemetry: '',
    telemetryStatus: 'estimating',
    telemetryValid: false,
    hotkey: '',
    recording: false,
    recordingStarted: null,
    playtimeMs: 0,
    recordingMs: 0,
    telemetryFolder: null,
    telemetryFolderOpened: false
  });
  const mountedRef = useRef(true);

  const refresh = useCallback(() => {
    bridge.invoke('bedrock:telemetry-state').then((s: any) => {
      if (!mountedRef.current || !s) return;
      setState((prev) => ({
        ...prev,
        telemetry: s.telemetry ?? '',
        telemetryStatus: s.telemetryStatus ?? prev.telemetryStatus,
        telemetryValid: !!s.telemetryValid,
        hotkey: s.hotkey ?? prev.hotkey,
        recording: !!s.recording,
        recordingStarted: s.recordingStarted ?? null,
        playtimeMs: Number(s.playtimeMs) || prev.playtimeMs,
        recordingMs: Number(s.recordingMs) || prev.recordingMs
      }));
    }).catch(() => {});
  }, [bridge]);

  const refreshFolder = useCallback(() => {
    bridge.invoke('bedrock:telemetry-folder').then((p: string | null) => {
      if (!mountedRef.current) return;
      setState((prev) => ({ ...prev, telemetryFolder: p }));
    }).catch(() => {});
  }, [bridge]);

  useEffect(() => {
    mountedRef.current = true;
    refresh();
    refreshFolder();
    const id = setInterval(refresh, 500);
    return () => {
      mountedRef.current = false;
      clearInterval(id);
    };
  }, [refresh, refreshFolder]);

  const start = useCallback(() => {
    bridge.invoke('bedrock:telemetry-start').then(refresh).catch(() => {});
  }, [bridge, refresh]);

  const stop = useCallback(() => {
    bridge.invoke('bedrock:telemetry-stop').then(refresh).catch(() => {});
  }, [bridge, refresh]);

  const openFolder = useCallback(() => {
    bridge.invoke('bedrock:telemetry-open-folder').then((res: any) => {
      if (!mountedRef.current) return;
      setState((prev) => ({
        ...prev,
        telemetryFolder: res?.path ?? prev.telemetryFolder,
        telemetryFolderOpened: !!res?.opened
      }));
    }).catch(() => {});
    refreshFolder();
  }, [bridge, refreshFolder]);

  const pushTelemetry = useCallback(
    (values: { valid?: number; fps?: number; cps?: number; keys?: number; frames?: number; frameTicks?: number; status?: string }) => {
      // The host reads telemetry lines from stdin. For now the launcher does not inject
      // telemetry into the host's stdin; this path is reserved for future deterministic inputs.
      return Promise.resolve({ ok: false, reason: 'telemetry push is reserved for the host' });
    },
    []
  );

  return {
    ...state,
    start,
    stop,
    openFolder,
    pushTelemetry,
    refresh
  };
}
