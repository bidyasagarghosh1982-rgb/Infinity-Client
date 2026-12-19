// Hook for the Bedrock native plugin status.
//
// The launcher loads native DLL plugins only inside the launcher process and never injects them into
// Minecraft. This hook only surfaces the sanitized plugin status the launcher exposes.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Bridge } from '../lib/api';

export interface PluginStatus {
  path: string | null;
  name: string | null;
  version: string | null;
  capabilities: PluginCapabilities;
  loaded: boolean;
  initOk: boolean;
  enabled: boolean;
  lastError: string;
  approved: boolean;
}

export interface PluginCapabilities {
  none: boolean;
  hud: boolean;
  telemetry: boolean;
  system: boolean;
  plugin: boolean;
  io: boolean;
  experimental: boolean;
}

export function useBedrockPlugins(bridge: Bridge) {
  const [status, setStatus] = useState<PluginStatus | null>(null);
  const mountedRef = useRef(true);

  const refresh = useCallback(() => {
    bridge.invoke('bedrock:plugin-status').then((s: any) => {
      if (!mountedRef.current) return;
      setStatus(s);
    }).catch(() => {});
  }, [bridge]);

  useEffect(() => {
    mountedRef.current = true;
    refresh();
    const id = setInterval(refresh, 2000);
    return () => {
      mountedRef.current = false;
      clearInterval(id);
    };
  }, [refresh]);

  const approve = useCallback(
    (filePath: string) => {
      return bridge.invoke('bedrock:plugin-approve', filePath).then((s: any) => {
        if (!mountedRef.current) return s;
        setStatus(s);
        return s;
      }).catch(() => null);
    },
    [bridge]
  );

  const clear = useCallback(() => {
    return bridge.invoke('bedrock:plugin-clear').then((s: any) => {
      if (!mountedRef.current) return s;
      setStatus(s);
      return s;
    }).catch(() => null);
  }, [bridge]);

  const dataDir = useCallback(() => {
    return bridge.invoke('bedrock:plugin-data-dir').then((p: any) => String(p || '')).catch(() => '');
  }, [bridge]);

  return {
    status,
    approve,
    clear,
    dataDir,
    refresh
  };
}
