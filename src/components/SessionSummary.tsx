import { useEffect, useState } from "react";
import { Clock3 } from "lucide-react";
import { call, onEvent, relativeTime } from "../lib/api";

interface SessionDay {
  date: string;
  label: string;
  seconds: number;
  launches: number;
}

interface SessionChange {
  instance: string;
  at: number;
  added: number;
  removed: number;
  updated: number;
}

interface SessionSummary {
  todaySeconds: number;
  todayLaunches: number;
  weekSeconds: number;
  weekLaunches: number;
  totalLaunches: number;
  running: { name: string; started: number; seconds: number } | null;
  lastLaunch: { name: string; started: number; seconds: number } | null;
  days: SessionDay[];
  changes?: SessionChange[];
}

function duration(totalSeconds: number): string {
  const total = Math.max(0, Math.round(totalSeconds));
  if (total < 60) return `${total}s`;
  const minutes = Math.floor(total / 60);
  const hours = Math.floor(minutes / 60);
  const restMinutes = minutes % 60;
  if (!hours) return `${minutes} min`;
  return restMinutes ? `${hours} h ${restMinutes} min` : `${hours} h`;
}

function changeLine(change: SessionChange): string {
  const parts: string[] = [];
  if (change.added) parts.push(`${change.added} added`);
  if (change.removed) parts.push(`${change.removed} removed`);
  if (change.updated) parts.push(`${change.updated} updated`);
  return `${parts.join(", ")} in ${change.instance}`;
}

export function SessionSummaryCard() {
  const [data, setData] = useState<SessionSummary | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    const load = () => {
      call<SessionSummary>("sessions:summary")
        .then((next) => {
          if (!live) return;
          setData(next);
          setError("");
        })
        .catch((err) => {
          if (live) setError(String((err as Error)?.message || err));
        });
    };
    load();
    // A launch that starts or ends changes the numbers, so reload on that event.
    const off = onEvent((event) => {
      if (event.type === "game:state") load();
    });
    return () => {
      live = false;
      off();
    };
  }, []);

  if (error) {
    return (
      <section className="session-card">
        <div className="session-head">
          <span className="session-kicker">
            <Clock3 size={13} /> Session summary
          </span>
        </div>
        <p className="session-empty">{error}</p>
      </section>
    );
  }

  if (!data) {
    return (
      <section className="session-card">
        <div className="session-head">
          <span className="session-kicker">
            <Clock3 size={13} /> Session summary
          </span>
        </div>
        <p className="session-empty">Loading…</p>
      </section>
    );
  }

  const peak = Math.max(60, ...data.days.map((day) => day.seconds));
  const changes = (data.changes || []).slice(0, 3);

  return (
    <section className="session-card">
      <div className="session-head">
        <span className="session-kicker">
          <Clock3 size={13} /> Session summary
        </span>
        <small className="session-source">Measured on this PC</small>
      </div>

      <div className="session-body">
        <div className="session-numbers">
          <div className="session-figure">
            <small>Play time today</small>
            <strong>{duration(data.todaySeconds)}</strong>
            <span>
              {data.todayLaunches === 1 ? "1 launch" : `${data.todayLaunches} launches`} today
            </span>
          </div>
          <div className="session-figure">
            <small>Last 7 days</small>
            <strong>{duration(data.weekSeconds)}</strong>
            <span>
              {data.weekLaunches === 1 ? "1 launch" : `${data.weekLaunches} launches`} this week
            </span>
          </div>
          <div className="session-figure">
            <small>{data.running ? "Running now" : "Last launch"}</small>
            <strong className="session-name">
              {data.running ? data.running.name : data.lastLaunch ? data.lastLaunch.name : "No launch yet"}
            </strong>
            <span>
              {data.running
                ? `${duration(data.running.seconds)} so far`
                : data.lastLaunch
                  ? `${relativeTime(data.lastLaunch.started)} · ${duration(data.lastLaunch.seconds)}`
                  : "Press Play to start"}
            </span>
          </div>
        </div>

        <div className="session-chart" aria-label="Play time for the last 7 days">
          {data.days.map((day) => (
            <div className="session-bar" key={day.date} title={`${day.label} · ${duration(day.seconds)}`}>
              <div className="session-bar-track">
                <span style={{ height: `${Math.max(day.seconds ? 6 : 0, Math.round((day.seconds / peak) * 100))}%` }} />
              </div>
              <small>{day.label}</small>
            </div>
          ))}
        </div>
      </div>

      <div className="session-foot">
        {changes.length ? (
          changes.map((change) => (
            <span className="session-change" key={`${change.instance}-${change.at}`}>
              {changeLine(change)} · {relativeTime(change.at)}
            </span>
          ))
        ) : (
          <span className="session-change muted">No mod changes in the last 7 days.</span>
        )}
      </div>
    </section>
  );
}
