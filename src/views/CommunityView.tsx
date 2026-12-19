import { useState } from 'react';
import { useApp } from '../lib/app-context';

export function CommunityView() {
  const { notify } = useApp();
  const [poll, setPoll] = useState<{ q: string; votes: number[] }>({ q: 'Favourite loader?', votes: [0, 0, 0] });
  const options = ['Fabric', 'NeoForge', 'Vanilla'];

  return (
    <div className="page community">
      <div className="page-head">
        <div>
          <h1>Community</h1>
          <p>Ideas, polls and leaderboards. Stored locally until a backend is connected.</p>
        </div>
      </div>
      <section className="panel">
        <div className="panel-head"><h3>Poll: {poll.q}</h3></div>
        <div className="poll-options">
          {options.map((o, i) => (
            <button key={o} className="ghost" onClick={() => setPoll((p) => ({ ...p, votes: p.votes.map((v, j) => (j === i ? v + 1 : v)) }))}>
              {o} — {poll.votes[i]} votes
            </button>
          ))}
        </div>
      </section>
      <section className="panel">
        <div className="panel-head"><h3>Leaderboard</h3></div>
        <p className="muted">Local playtime leaderboard placeholder. Cross-user leaderboards need a backend.</p>
        <ol className="leaderboard">
          <li>Survival Optimized — 12h 30m</li>
          <li>Tech & Magic — 8h 10m</li>
          <li>Vanilla Snapshot — 2h 05m</li>
        </ol>
      </section>
    </div>
  );
}