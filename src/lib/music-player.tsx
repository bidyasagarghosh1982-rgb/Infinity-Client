import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { call } from './api';
import { useApp } from './app-context';

export interface PlayerTrack {
  id: string;
  title: string;
  artist: string;
  album?: string;
  artwork: string | null;
}

export type RepeatMode = 'off' | 'all' | 'one';

interface MusicPlayerValue {
  currentId: string | null;
  current: PlayerTrack | null;
  queue: string[];
  queueIndex: number;
  playing: boolean;
  time: number;
  duration: number;
  volume: number;
  shuffle: boolean;
  repeat: RepeatMode;
  error: string | null;
  /** Increments once per track that really started playing. Used to refresh history. */
  playCount: number;
  analyser: AnalyserNode | null;
  /** Graph is running, so a visualizer can draw real samples. */
  visualizerReady: boolean;
  /** Keeps title/artist/artwork for tracks in the queue, so Next and Previous show the right ones. */
  rememberTracks: (tracks: PlayerTrack[]) => void;
  playQueue: (ids: string[], index: number, track: PlayerTrack) => void;
  toggle: () => void;
  next: () => void;
  prev: () => void;
  seek: (seconds: number) => void;
  setVolume: (value: number) => void;
  setShuffle: (value: boolean) => void;
  setRepeat: (mode: RepeatMode) => void;
  dismissError: () => void;
  stop: () => void;
}

const MusicPlayerContext = createContext<MusicPlayerValue | null>(null);

export function useMusicPlayer(): MusicPlayerValue {
  const value = useContext(MusicPlayerContext);
  if (!value) throw new Error('useMusicPlayer must be used inside MusicPlayerProvider');
  return value;
}

/**
 * One audio element for the whole launcher. Keeping it here (not inside the Music page) is what
 * lets a track keep playing while you open another page, and what makes the mini-player possible.
 * The Web Audio analyser is only built when the visualizer is switched on.
 */
export function MusicPlayerProvider({ children }: { children: ReactNode }) {
  const { state } = useApp();
  const settings = state.settings;

  const [queue, setQueue] = useState<string[]>([]);
  const [queueIndex, setQueueIndex] = useState(-1);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [current, setCurrent] = useState<PlayerTrack | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(0.7);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState<RepeatMode>('off');
  const [error, setError] = useState<string | null>(null);
  const [playCount, setPlayCount] = useState(0);
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const recordedRef = useRef<string | null>(null);
  const failedRef = useRef<Set<string>>(new Set());
  const registry = useRef(new Map<string, PlayerTrack>());
  const queueRef = useRef<string[]>([]);
  const indexRef = useRef(-1);
  const shuffleRef = useRef(false);
  const repeatRef = useRef<RepeatMode>('off');

  queueRef.current = queue;
  indexRef.current = queueIndex;
  shuffleRef.current = shuffle;
  repeatRef.current = repeat;

  const mountAudio = useCallback((node: HTMLAudioElement | null) => {
    audioRef.current = node;
    if (node) node.volume = volume;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The saved library volume wins on start-up.
  useEffect(() => {
    void call<{ volume: number }>('music:library')
      .then((library) => {
        if (library && Number.isFinite(library.volume)) {
          setVolumeState(library.volume);
          if (audioRef.current) audioRef.current.volume = library.volume;
        }
      })
      .catch(() => {});
  }, []);

  const ensureAnalyser = useCallback(() => {
    if (analyserRef.current) return;
    const audio = audioRef.current;
    if (!audio) return;
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new Ctx();
      const source = ctx.createMediaElementSource(audio);
      const node = ctx.createAnalyser();
      node.fftSize = 256;
      node.smoothingTimeConstant = 0.8;
      source.connect(node);
      node.connect(ctx.destination);
      audioCtxRef.current = ctx;
      analyserRef.current = node;
      setAnalyser(node);
      void ctx.resume();
    } catch {
      // Playback stays on the plain element when a graph cannot be built.
      analyserRef.current = null;
    }
  }, []);

  // Turning the visualizer off must release the graph completely.
  useEffect(() => {
    if (settings.musicVisualizer && settings.musicVisualizer !== 'off') ensureAnalyser();
  }, [settings.musicVisualizer, ensureAnalyser]);

  const rememberTracks = useCallback((tracks: PlayerTrack[]) => {
    for (const track of tracks) registry.current.set(track.id, track);
  }, []);

  const step = useCallback((delta: number) => {
    const ids = queueRef.current;
    if (!ids.length) return;
    const index = indexRef.current;
    const go = (next: number) => {
      setQueueIndex(next);
      indexRef.current = next;
      const track = registry.current.get(ids[next]);
      if (track) setCurrent(track);
      setCurrentId(ids[next]);
      setPlaying(true);
    };
    if (shuffleRef.current && delta > 0) {
      let next = index;
      for (let attempt = 0; attempt < ids.length; attempt += 1) {
        next = Math.floor(Math.random() * ids.length);
        if (next !== index) break;
      }
      go(next);
      return;
    }
    let next = index + delta;
    if (next >= ids.length) {
      if (repeatRef.current === 'all') next = 0;
      else {
        setPlaying(false);
        return;
      }
    }
    if (next < 0) {
      if (repeatRef.current === 'all') next = ids.length - 1;
      else return;
    }
    go(next);
  }, []);

  const playQueue = useCallback((ids: string[], index: number, track: PlayerTrack) => {
    if (!ids.length) return;
    ensureAnalyser();
    setQueue(ids);
    queueRef.current = ids;
    const safe = Math.max(0, Math.min(ids.length - 1, index));
    setQueueIndex(safe);
    indexRef.current = safe;
    setCurrent(track);
    setCurrentId(ids[safe]);
    setPlaying(true);
    setError(null);
  }, [ensureAnalyser]);

  // Startup music is opt-in: resume the most recent track when the launcher opens.
  const startupDone = useRef(false);
  useEffect(() => {
    if (!settings.musicStartup || startupDone.current) return;
    startupDone.current = true;
    void call<{ recent?: PlayerTrack[] }>('music:library')
      .then((library) => {
        const track = library?.recent?.[0];
        if (!track) return;
        playQueue([track.id], 0, track);
      })
      .catch(() => {});
  }, [settings.musicStartup, playQueue]);

  const toggle = useCallback(() => {
    if (!currentId) return;
    ensureAnalyser();
    setPlaying((value) => !value);
  }, [currentId, ensureAnalyser]);

  const seek = useCallback((seconds: number) => {
    if (audioRef.current) {
      audioRef.current.currentTime = seconds;
      setTime(seconds);
    }
  }, []);

  const setVolume = useCallback((value: number) => {
    const next = Math.max(0, Math.min(1, value));
    setVolumeState(next);
    if (audioRef.current) audioRef.current.volume = next;
    void call('music:volume', next).catch(() => {});
  }, []);

  const stop = useCallback(() => {
    setPlaying(false);
    setCurrentId(null);
    setCurrent(null);
    setQueue([]);
    setQueueIndex(-1);
    setTime(0);
    setDuration(0);
  }, []);

  // Load a new source only when the track actually changes.
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !currentId) return;
    if (audio.getAttribute('data-track') !== currentId) {
      audio.setAttribute('data-track', currentId);
      audio.src = `infinity-music://track/${currentId}`;
      audio.load();
      setTime(0);
      setDuration(0);
    }
  }, [currentId]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !currentId) return;
    audio.volume = volume;
    if (playing) audio.play().catch(() => setPlaying(false));
    else audio.pause();
  }, [playing, volume, currentId]);

  const handleError = useCallback(() => {
    const audio = audioRef.current;
    const title = current?.title || 'that track';
    setPlaying(false);
    setError(`Could not play ${title}. The file may be missing, empty or in a format Windows cannot decode.`);
    const code = audio?.error?.code;
    // A decode error will never succeed; a missing file is equally final. Skip once, then stop,
    // so one bad file cannot loop the queue forever.
    if (!currentId || failedRef.current.has(currentId)) return;
    failedRef.current.add(currentId);
    if (queueRef.current.length > 1 && code && [3, 4].includes(code)) {
      window.setTimeout(() => step(1), 400);
    }
  }, [current?.title, currentId, step]);

  const value = useMemo<MusicPlayerValue>(
    () => ({
      currentId,
      current,
      queue,
      queueIndex,
      playing,
      time,
      duration,
      volume,
      shuffle,
      repeat,
      error,
      playCount,
      analyser,
      visualizerReady: !!analyser,
      rememberTracks,
      playQueue,
      toggle,
      next: () => step(1),
      prev: () => {
        if (audioRef.current && audioRef.current.currentTime > 3) {
          seek(0);
          return;
        }
        step(-1);
      },
      seek,
      setVolume,
      setShuffle,
      setRepeat,
      dismissError: () => setError(null),
      stop
    }),
    [currentId, current, queue, queueIndex, playing, time, duration, volume, shuffle, repeat, error, playCount, analyser, rememberTracks, playQueue, toggle, step, seek, setVolume, stop]
  );

  return (
    <MusicPlayerContext.Provider value={value}>
      {children}
      <audio
        ref={mountAudio}
        preload="metadata"
        onTimeUpdate={(event) => {
          const audio = event.currentTarget as HTMLAudioElement;
          setTime(audio.currentTime);
          // A play is only real after a second of decoded audio. A file that fails to decode
          // never gets here, so it cannot enter Recently Played.
          if (currentId && audio.currentTime > 1 && audio.readyState >= 2 && recordedRef.current !== currentId) {
            recordedRef.current = currentId;
            setPlayCount((count) => count + 1);
            void call('music:record-play', currentId).catch(() => {});
          }
        }}
        onLoadedMetadata={(event) => setDuration((event.currentTarget as HTMLAudioElement).duration)}
        onEnded={() => {
          if (repeatRef.current === 'one' && audioRef.current) {
            audioRef.current.currentTime = 0;
            void audioRef.current.play();
            return;
          }
          step(1);
        }}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onError={handleError}
        hidden
      />
    </MusicPlayerContext.Provider>
  );
}
