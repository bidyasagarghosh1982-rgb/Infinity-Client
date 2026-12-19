// Hook for Bedrock add-on / resource pack placement and compatibility errors.
//
// Bedrock Editions are a different platform from Java. Bedrock cannot use Java mods (.jar) at all —
// it uses add-ons (manifest + .mcpack/.mcworld) and resource packs placed into the real com.mojang
// folders. This hook returns clear compatibility errors so the UI can show them.

import { useCallback, useRef, useState } from 'react';
import type { Bridge } from '../lib/api';
import type { InstalledAddOn, PlaceResult, BedrockInstallInfo, PackInfo } from '../lib/types';

export function useBedrockAddOns(bridge: Bridge) {
  const [info, setInfo] = useState<BedrockInstallInfo>({ installed: false, mango: null, error: null });
  const [classify, setClassify] = useState<{ isBedrock: boolean; reason: string; kind: 'add-on' | 'resource-pack' | 'unknown' | 'incompatible' } | null>(null);
  const [placing, setPlacing] = useState(false);
  const [placeResult, setPlaceResult] = useState<PlaceResult | null>(null);
  const [installed, setInstalled] = useState<InstalledAddOn[]>([]);
  const [scanning, setScanning] = useState(false);
  const mountedRef = useRef(true);

  const refreshInfo = useCallback(() => {
    bridge.invoke('bedrock:addon-info').then((i: BedrockInstallInfo) => {
      if (!mountedRef.current || !i) return;
      setInfo(i);
    }).catch(() => {});
  }, [bridge]);

  const refreshList = useCallback(async (profile?: string | null) => {
    setScanning(true);
    try {
      const list = await bridge.invoke('bedrockaddons:list', profile ?? undefined) as InstalledAddOn[];
      if (mountedRef.current) setInstalled(list);
    } catch {
      if (mountedRef.current) setInstalled([]);
    } finally {
      setScanning(false);
    }
  }, [bridge]);

  const refreshClassify = useCallback(
    (source: string) => {
      bridge.invoke('bedrock:addon-classify', source).then((r) => {
        if (!mountedRef.current) return;
        setClassify(r);
      }).catch(() => setClassify(null));
    },
    [bridge]
  );

  const place = useCallback(
    (target: { type: 'add-on' | 'resource-pack' | 'client_data'; source: string; name: string; folder?: boolean; profile?: string }) => {
      setPlacing(true);
      setPlaceResult(null);
      bridge
        .invoke('bedrock:addon-place', target)
        .then((r: PlaceResult) => {
          if (!mountedRef.current) return;
          setPlaceResult(r);
        })
        .catch(() => {
          if (!mountedRef.current) return;
          setPlaceResult({ ok: false, alreadyExists: false, copiedTo: null, error: 'Placement failed.' });
        })
        .finally(() => setPlacing(false));
    },
    [bridge]
  );

  const importPath = useCallback(
    (source: string, type: 'add-on' | 'resource-pack' | 'client_data', profile?: string | null) => {
      setPlacing(true);
      setPlaceResult(null);
      bridge
        .invoke('bedrockaddons:import', { source, type, profile })
        .then((r: PlaceResult) => {
          if (!mountedRef.current) return;
          setPlaceResult(r);
        })
        .catch(() => {
          if (!mountedRef.current) return;
          setPlaceResult({ ok: false, alreadyExists: false, copiedTo: null, error: 'Import failed.' });
        })
        .finally(() => setPlacing(false));
    },
    [bridge]
  );

  const remove = useCallback(
    (id: string, profile?: string | null) => {
      setPlacing(true);
      setPlaceResult(null);
      bridge
        .invoke('bedrockaddons:remove', id)
        .then(() => {
          if (!mountedRef.current) return;
          setPlaceResult({ ok: true, alreadyExists: false, copiedTo: null, error: null });
          // Refresh the list after a removal so the UI reflects the new state.
          return refreshList(profile);
        })
        .catch(() => {
          if (!mountedRef.current) return;
          setPlaceResult({ ok: false, alreadyExists: false, copiedTo: null, error: 'Could not remove that pack.' });
        })
        .finally(() => setPlacing(false));
    },
    [bridge, refreshList]
  );

  const reveal = useCallback(
    (id: string) => {
      bridge.invoke('bedrockaddons:reveal', id).then(() => {
        if (!mountedRef.current) return;
        setPlaceResult({ ok: true, alreadyExists: false, copiedTo: null, error: null });
      }).catch(() => {
        if (!mountedRef.current) return;
        setPlaceResult({ ok: false, alreadyExists: false, copiedTo: null, error: 'That pack folder is no longer on disk.' });
      });
    },
    [bridge]
  );

  const pick = useCallback(async () => {
    try {
      return (await bridge.invoke('bedrock:addon-pick')) as string | null;
    } catch {
      return null;
    }
  }, [bridge]);

  return {
    info,
    classify,
    installing: placing,
    placing,
    pick,
    placeResult,
    refreshInfo,
    refreshList,
    refreshClassify,
    place,
    importPath,
    remove,
    reveal,
    installed,
    scanning
  };
}
