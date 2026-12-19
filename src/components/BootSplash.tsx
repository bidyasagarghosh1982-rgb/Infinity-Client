import { useEffect, useState } from 'react';
import bootHero from '../assets/boot-hero.webp';
import bootSplash from '../assets/boot-splash.webp';

/**
 * Launch sequence: the hero art, then the INFINITY LAUNCHER splash, then the app.
 *
 * Both frames are static images cross-faded with CSS, so the whole sequence costs two image
 * decodes and one compositor animation — nothing per frame in JS.
 */
export function BootSplash({ ready, onDone }: { ready: boolean; onDone: () => void }) {
  const [splash, setSplash] = useState(false);
  const [leaving, setLeaving] = useState(false);

  // A fixed beat on the hero art, so it is readable even when the state loads instantly.
  useEffect(() => {
    const timer = setTimeout(() => setSplash(true), 20);
    return () => clearTimeout(timer);
  }, []);

  // Leave as soon as the launcher state is in and the splash has had its own beat.
  useEffect(() => {
    if (!ready || !splash) return;
    const fade = setTimeout(() => setLeaving(true), 40);
    const done = setTimeout(onDone, 80);
    return () => {
      clearTimeout(fade);
      clearTimeout(done);
    };
  }, [ready, splash, onDone]);

  return (
    <div className={`bootscreen ${leaving ? 'leaving' : ''}`}>
      <div className={`boot-layer boot-hero ${splash ? 'behind' : ''}`}>
        <img src={bootHero} alt="" draggable={false} />
      </div>
      <div className={`boot-layer boot-splash ${splash ? 'front' : ''}`}>
        <img src={bootSplash} alt="" draggable={false} />
      </div>
      <div className="boot-bar">
        <span />
      </div>
    </div>
  );
}
