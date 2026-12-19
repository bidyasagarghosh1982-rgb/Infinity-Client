import { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../lib/app-context';
import { call } from '../lib/api';
import type { HealthIssue, HealthReport, HealthSeverity, InstanceHealth } from '../lib/types';
import { Icon } from '../components/Icons';
import { Spinner } from '../components/Modal';

type Filter = 'all' | HealthSeverity;

const SEVERITY_LABEL: Record<HealthSeverity, string> = {
  error: 'Error',
  warn: 'Warning',
  info: 'Note'
};

function scoreTone(score: number): string {
  if (score >= 90) return 'ok';
  if (score >= 75) return 'accent';
  if (score >= 55) return 'warn';
  return 'bad';
}

function ScoreRing({ score, size = 132 }: { score: number; size?: number }) {
  const radius = size / 2 - 9;
  const circumference = 2 * Math.PI * radius;
  const filled = (Math.max(0, Math.min(100, score)) / 100) * circumference;

  return (
    <div className={`health-ring ${scoreTone(score)}`} style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`Health score ${score} of 100`}>
        <circle className="health-ring-track" cx={size / 2} cy={size / 2} r={radius} />
        <circle
          className="health-ring-fill"
          cx={size / 2}
          cy={size / 2}
          r={radius}
          strokeDasharray={`${filled} ${circumference}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <div className="health-ring-label">
        <strong>{score}</strong>
        <span>/ 100</span>
      </div>
    </div>
  );
}

export function HealthView() {
  const { setPage, notify } = useApp();
  const [report, setReport] = useState<HealthReport | null>(null);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<Filter>('all');

  const scan = useCallback(async () => {
    setScanning(true);
    setError('');
    try {
      setReport(await call<HealthReport>('health:scan'));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setScanning(false);
    }
  }, []);

  useEffect(() => {
    void scan();
  }, [scan]);

  const act = useCallback(
    (issue: HealthIssue, instanceId?: string) => {
      if (!issue.action) return;
      switch (issue.action.kind) {
        case 'instances':
          setPage('instances');
          return;
        case 'settings':
          setPage('settings');
          return;
        case 'accounts':
          setPage('accounts');
          return;
        case 'optimizer':
          setPage('optimizer');
          return;
        case 'folder':
          if (!instanceId) return;
          call('instances:open-folder', instanceId).catch((err) =>
            notify('error', (err as Error).message)
          );
          return;
      }
    },
    [notify, setPage]
  );

  const counts = useMemo(() => {
    const from = report?.instances.flatMap((entry) => entry.issues) || [];
    const all = [...(report?.global || []), ...from];
    return {
      error: all.filter((issue) => issue.severity === 'error').length,
      warn: all.filter((issue) => issue.severity === 'warn').length,
      info: all.filter((issue) => issue.severity === 'info').length
    };
  }, [report]);

  const filtered = (issues: HealthIssue[]) =>
    filter === 'all' ? issues : issues.filter((issue) => issue.severity === filter);

  const globalIssues = filtered(report?.global || []);
  const instanceRows: InstanceHealth[] = (report?.instances || [])
    .map((entry) => ({ ...entry, issues: filtered(entry.issues) }))
    .filter((entry) => filter === 'all' || entry.issues.length > 0);
  const visible = globalIssues.length + instanceRows.reduce((sum, entry) => sum + entry.issues.length, 0);

  return (
    <div className="page health-page">
      <div className="page-head">
        <div>
          <h1>Infinity Health Score</h1>
          <p className="muted">
            Installation health, missing files, outdated components and compatibility issues — measured on
            this PC, never guessed.
          </p>
        </div>
        <div className="page-head-actions">
          <button className="ghost" disabled={scanning} onClick={() => void scan()}>
            {scanning ? <Spinner size={14} /> : <Icon.Refresh size={14} />} Rescan
          </button>
          <button className="primary" onClick={() => setPage('instances')}>
            <Icon.Layers size={14} /> Manage instances
          </button>
        </div>
      </div>

      {error && (
        <div className="inline-error">
          <Icon.Close size={14} /> {error}
        </div>
      )}

      <section className="panel health-hero">
        {report ? (
          <>
            <ScoreRing score={report.score} />
            <div className="health-hero-copy">
              <span className="health-grade">{report.grade}</span>
              <h2>
                {counts.error === 0 && counts.warn === 0
                  ? 'This installation is ready to play'
                  : `${counts.error + counts.warn} thing${counts.error + counts.warn === 1 ? '' : 's'} worth fixing`}
              </h2>
              <p className="muted">
                {report.instances.length} instance{report.instances.length === 1 ? '' : 's'} checked at{' '}
                {new Date(report.checkedAt).toLocaleTimeString()} ·{' '}
                <span className="mono">{report.gameDir}</span>
              </p>
              <div className="health-chip-row">
                <span className="health-chip bad">
                  <Icon.Close size={12} /> {counts.error} error{counts.error === 1 ? '' : 's'}
                </span>
                <span className="health-chip warn">
                  <Icon.Bolt size={12} /> {counts.warn} warning{counts.warn === 1 ? '' : 's'}
                </span>
                <span className="health-chip info">
                  <Icon.Eye size={12} /> {counts.info} note{counts.info === 1 ? '' : 's'}
                </span>
              </div>
            </div>
          </>
        ) : (
          <div className="health-hero-loading">
            <Spinner size={20} /> Reading instance folders…
          </div>
        )}
      </section>

      <div className="health-filter-row">
        {(['all', 'error', 'warn', 'info'] as Filter[]).map((entry) => (
          <button
            key={entry}
            className={`health-filter ${filter === entry ? 'active' : ''}`}
            onClick={() => setFilter(entry)}
          >
            {entry === 'all' ? 'Everything' : SEVERITY_LABEL[entry] + 's'}
            <span className="health-filter-count">
              {entry === 'all' ? counts.error + counts.warn + counts.info : counts[entry]}
            </span>
          </button>
        ))}
        <span className="spacer" />
        <span className="muted small-text">{visible} shown</span>
      </div>

      {globalIssues.length > 0 && (
        <section className="panel health-block">
          <div className="panel-head">
            <h3>
              <Icon.Globe size={15} /> Launcher-wide
            </h3>
          </div>
          <div className="health-issues">
            {globalIssues.map((issue) => (
              <div key={issue.id} className={`health-issue ${issue.severity}`}>
                <span className={`health-dot ${issue.severity}`} />
                <div className="health-issue-body">
                  <strong>{issue.title}</strong>
                  <span>{issue.detail}</span>
                </div>
                {issue.action && (
                  <button className="ghost small" onClick={() => act(issue)}>
                    {issue.action.label}
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {report && report.instances.length === 0 && (
        <div className="big-empty wide">
          <Icon.Layers size={30} />
          <strong>No instances to score yet</strong>
          <p>Create an instance and the health check will start watching its files and mods.</p>
          <button className="primary" onClick={() => setPage('instances')}>
            <Icon.Plus size={14} /> New instance
          </button>
        </div>
      )}

      {instanceRows.map((entry) => (
        <section key={entry.id} className="panel health-block">
          <div className="panel-head">
            <h3>
              <Icon.Cube size={15} /> {entry.name}
            </h3>
            <div className="health-instance-meta">
              <span className="pill">
                {entry.mcVersion} · {entry.loader}
              </span>
              <span className={`health-score-pill ${scoreTone(entry.score)}`}>{entry.score}/100</span>
            </div>
          </div>

          <div className="health-counts">
            <span>{entry.counts.mods} mods</span>
            <i>•</i>
            <span>{entry.counts.worlds} worlds</span>
            <i>•</i>
            <span>{entry.counts.resourcepacks} resource packs</span>
            <i>•</i>
            <span>{entry.counts.shaderpacks} shader packs</span>
            {entry.counts.disabled > 0 && (
              <>
                <i>•</i>
                <span className="warn-text">{entry.counts.disabled} disabled</span>
              </>
            )}
          </div>

          {entry.issues.length === 0 ? (
            <div className="health-clear">
              <Icon.Check size={14} /> Nothing to fix — files, mods and memory all look right.
            </div>
          ) : (
            <div className="health-issues">
              {entry.issues.map((issue) => (
                <div key={issue.id} className={`health-issue ${issue.severity}`}>
                  <span className={`health-dot ${issue.severity}`} />
                  <div className="health-issue-body">
                    <strong>{issue.title}</strong>
                    <span>{issue.detail}</span>
                  </div>
                  {issue.action && (
                    <button className="ghost small" onClick={() => act(issue, entry.id)}>
                      {issue.action.label}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      ))}

      {report && report.instances.length > 0 && visible === 0 && filter !== 'all' && (
        <div className="big-empty wide">
          <Icon.Check size={28} />
          <strong>No {SEVERITY_LABEL[filter as HealthSeverity].toLowerCase()}s</strong>
          <p>Switch back to Everything to see the notes the scan found.</p>
        </div>
      )}

      <p className="health-disclaimer">
        The scan only reads: instance folders, <span className="mono">mods</span>,{' '}
        <span className="mono">saves</span>, <span className="mono">shaderpacks</span>, the installed
        version manifest, the configured Java path and this PC's memory. It never downloads, edits or
        launches anything.
      </p>
    </div>
  );
}
