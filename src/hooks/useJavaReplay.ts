// Hook for the Java Replay Viewer.
import { useCallback, useEffect, useRef, useState } from 'react';
import { call, type Bridge } from '../lib/api';

// This project's call() does not accept a type argument (it is (channel, ...args) => Promise<any>).
// Keep the hook readable without generics: cast at the call site.
function invoke<T>(bridge: Bridge, channel: string, ...args: unknown[]): Promise<T> {
  return bridge.invoke(channel, ...args) as Promise<T>;
}
import type { JavaReplayMeta, JavaReplayFrame, LoadedReplay, ReplaySummary } from '../lib/types';

export interface ReplayViewerState {
  library: ReplaySummary[];
  libraryError: string | null;
  loaded: LoadedReplay | null;
  loadError: string | null;
  loading: boolean;
  playing: boolean;
  paused: boolean;
  currentTick: number;
  playbackSpeed: number;
  volume: number;
  loop: boolean;
  sortKey: keyof ReplaySummary;
  sortDir: 'asc' | 'desc';
  search: string;
}

export interface ReplayViewerActions {
  loadLibrary: () => Promise<void>;
  loadReplay: (id: string) => Promise<void>;
  loadReplayByFile: (file: string) => Promise<void>;
  setPlaying: (playing: boolean) => void;
  togglePause: () => void;
  seekTick: (tick: number) => void;
  seekPercent: (percent: number) => void;
  setPlaybackSpeed: (speed: number) => void;
  setVolume: (volume: number) => void;
  setLoop: (loop: boolean) => void;
  setSort: (key: keyof ReplaySummary, dir?: 'asc' | 'desc') => void;
  setSearch: (search: string) => void;
  renameReplay: (id: string, name: string) => Promise<boolean>;
  deleteReplay: (id: string) => Promise<boolean>;
  openReplayFolder: () => Promise<{ path: string; opened: boolean }>;
  refresh: () => Promise<void>;
}

export function useJavaReplay(bridge: Bridge): ReplayViewerState & ReplayViewerActions {
  const [state, setState] = useState<ReplayViewerState>({
    library: [],
    libraryError: null,
    loaded: null,
    loadError: null,
    loading: false,
    playing: false,
    paused: false,
    currentTick: 0,
    playbackSpeed: 1,
    volume: 0,
    loop: false,
    sortKey: 'modified',
    sortDir: 'desc',
    search: ''
  });

  const rafRef = useRef<number | null>(null);
  const lastRef = useRef(0);

  const refresh = useCallback(async () => {
    setState((prev) => ({ ...prev, loading: true, libraryError: null, loadError: null, loaded: null }));
    try {
      const list = await invoke<ReplaySummary[]>(bridge, 'replay:list');
      setState((prev) => ({
        ...prev,
        library: Array.isArray(list) ? list : [],
        loading: false
      }));
    } catch (err) {
      setState((prev) => ({
        ...prev,
        library: [],
        libraryError: (err as Error).message,
        loading: false
      }));
    }
  }, [bridge]);

  const loadReplay = useCallback(async (id: string) => {
    setState((prev) => ({ ...prev, loading: true, loadError: null, playing: false, paused: false, currentTick: 0, raf: null }));
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    try {
      const loaded = await invoke<LoadedReplay | null>(bridge, 'replay:load', id);
      if (!loaded) throw new Error('Replay not found');
      setState((prev) => ({
        ...prev,
        loaded,
        loading: false,
        currentTick: 0,
        playing: false,
        paused: false
      }));
    } catch (err) {
      setState((prev) => ({
        ...prev,
        loadError: (err as Error).message,
        loading: false
      }));
    }
  }, [bridge]);

  const loadReplayByFile = useCallback(async (file: string) => {
    setState((prev) => ({ ...prev, loading: true, loadError: null, playing: false, paused: false, currentTick: 0 }));
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    try {
      const loaded = await invoke<LoadedReplay | null>(bridge, 'replay:read', file);
      if (!loaded) throw new Error('Could not read replay file');
      setState((prev) => ({
        ...prev,
        loaded,
        loading: false,
        currentTick: 0,
        playing: false,
        paused: false
      }));
    } catch (err) {
      setState((prev) => ({
        ...prev,
        loadError: (err as Error).message,
        loading: false
      }));
    }
  }, [bridge]);

  const setPlaying = useCallback((playing: boolean) => {
    setState((prev) => ({ ...prev, playing, paused: false }));
  }, []);

  const togglePause = useCallback(() => {
    setState((prev) => ({ ...prev, paused: !prev.paused }));
  }, []);

  const seekTick = useCallback((tick: number) => {
    setState((prev) => {
      const ticks = prev.loaded ? prev.loaded.meta.ticks : 0;
      const max = ticks > 0 ? ticks - 1 : 0;
      return { ...prev, currentTick: Math.max(0, Math.min(max, Math.floor(tick))) };
    });
  }, []);

  const seekPercent = useCallback((percent: number) => {
    setState((prev) => {
      const ticks = prev.loaded ? prev.loaded.meta.ticks : 0;
      const max = ticks > 0 ? ticks - 1 : 0;
      const t = Math.max(0, Math.min(max, Math.floor((percent / 100) * ticks)));
      return { ...prev, currentTick: t };
    });
  }, []);

  const setPlaybackSpeed = useCallback((speed: number) => {
    setState((prev) => ({ ...prev, playbackSpeed: Math.max(0.25, Math.min(4, speed)) }));
  }, []);

  const setVolume = useCallback((volume: number) => {
    setState((prev) => ({ ...prev, volume: Math.max(0, Math.min(1, volume)) }));
  }, []);

  const setLoop = useCallback((loop: boolean) => {
    setState((prev) => ({ ...prev, loop }));
  }, []);

  const setSort = useCallback((key: keyof ReplaySummary, dir?: 'asc' | 'desc') => {
    setState((prev) => ({
      ...prev,
      sortKey: key,
      sortDir: dir || (prev.sortKey === key ? (prev.sortDir === 'asc' ? 'desc' : 'asc') : 'desc')
    }));
  }, []);

  const setSearch = useCallback((search: string) => {
    setState((prev) => ({ ...prev, search }));
  }, []);

  const renameReplay = useCallback(async (id: string, name: string) => {
    try {
      const result = await invoke<{ ok: boolean; error?: string }>(bridge, 'replay:rename', id, name);
      if (!result.ok) throw new Error(result.error || 'Rename failed');
      await refresh();
      return true;
    } catch {
      return false;
    }
  }, [bridge, refresh]);

  const deleteReplay = useCallback(async (id: string) => {
    try {
      const result = await invoke<{ ok: boolean; error?: string }>(bridge, 'replay:delete', id);
      if (!result.ok) throw new Error(result.error || 'Delete failed');
      await refresh();
      if (state.loaded && state.loaded.meta.id === id) {
        setState((prev) => ({ ...prev, loaded: null, loadError: null, playing: false, paused: false, currentTick: 0 }));
        if (rafRef.current) {
          cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
      }
      return true;
    } catch {
      return false;
    }
  }, [bridge, refresh, state.loaded]);

  const openReplayFolder = useCallback(async () => {
    try {
      const result = await invoke<{ path: string; opened: boolean }>(bridge, 'replay:open-folder');
      return result;
    } catch {
      return { path: '', opened: false };
    }
  }, [bridge]);

  // Playback loop driven by requestAnimationFrame.
  useEffect(() => {
    if (!state.loaded || !state.playing || state.paused) {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      return;
    }

    const meta = state.loaded.meta;
    const frames = state.loaded.frames;
    const ticks = meta.ticks || frames.length;
    if (ticks === 0) {
      setState((prev) => ({ ...prev, playing: false }));
      return;
    }

    let last = 0;
    let tick = state.currentTick;

    const step = (now: number) => {
      if (!state.playing || state.paused) {
        rafRef.current = null;
        return;
      }

      if (last === 0) last = now;
      const delta = (now - last) / 1000;
      last = now;

      tick += delta * TICK_RATE * state.playbackSpeed;
      if (tick >= ticks) {
        if (state.loop) {
          tick = tick % ticks;
        } else {
          tick = ticks - 1;
          setState((prev) => ({ ...prev, playing: false, currentTick: tick }));
          rafRef.current = null;
          return;
        }
      }

      setState((prev) => ({ ...prev, currentTick: Math.floor(tick) }));
      rafRef.current = requestAnimationFrame(step);
    };

    rafRef.current = requestAnimationFrame(step);
    return () => {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [state.loaded, state.playing, state.paused, state.currentTick, state.playbackSpeed, state.loop]);

  const loadLibrary = refresh;

  return {
    ...state,
    loadLibrary,
    loadReplay,
    loadReplayByFile,
    setPlaying,
    togglePause,
    seekTick,
    seekPercent,
    setPlaybackSpeed,
    setVolume,
    setLoop,
    setSort,
    setSearch,
    renameReplay,
    deleteReplay,
    openReplayFolder,
    refresh
  };
}

const TICK_RATE = 20;
