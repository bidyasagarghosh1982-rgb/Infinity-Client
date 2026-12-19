import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Box, Bot, FolderKanban, Plus, Sparkles, MessageSquareText, Hammer, Eye,
  ChevronRight, Paperclip, Send, Minus, Square, X, Server, Wrench, Download, FileText, ChevronDown, Check, Zap
} from 'lucide-react';
import { useApp } from '../lib/app-context';
import { call, isDesktop, windowControls } from '../lib/api';
import { Icon } from '../components/Icons';
import { Spinner } from '../components/Modal';
import type { ProjectKind, ProjectResult } from '../lib/ai-studio-defaults';
import { PROJECT_KINDS, SUPPORTED_VERSIONS } from '../lib/ai-studio-defaults';

type Panel = 'chat' | 'bots' | 'projects';
type ReplyMode = 'normal' | 'detailed';

interface AiConfig {
  provider: string;
  model: string;
  status?: { ok: boolean; label: string; model: string; reason?: string };
  profiles?: { id: string; label: string; needsKey: boolean; defaultModel: string; where?: string; models: string[] }[];
}
interface Draft { dir: string; name: string; kind: string; at: number; files: number }
interface DoctorIssue { severity: string; title: string; detail: string; fix: string }
interface DoctorReport { source: string; summary: string; issues: DoctorIssue[]; facts: string[]; provider: string; notes: string[] }
interface Target { kind: string; id: string; name: string; mcVersion?: string; software?: string }

/** The four hero cards. Each one opens the create dialog with its kind preset. */
const ACTIONS: { icon: typeof Sparkles; title: string; description: string; kind?: ProjectKind }[] = [
  { icon: MessageSquareText, title: 'Suggest', description: 'Get ideas and recommendations' },
  { icon: Sparkles, title: 'Create', description: 'Generate content like code', kind: 'datapack' },
  { icon: Hammer, title: 'Build', description: 'Create complete projects', kind: 'modpack' },
  { icon: Eye, title: 'Preview', description: 'See the result before saving' }
];

const CUBE_FACES = ['front', 'back', 'right', 'left', 'top', 'bottom'];

export function AIStudioView() {
  const { state, notify, setPage } = useApp();
  const [panel, setPanel] = useState<Panel>('chat');
  const [replyMode, setReplyMode] = useState<ReplyMode>('normal');
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [config, setConfig] = useState<AiConfig | null>(null);
  const [provider, setProvider] = useState('');
  const [model, setModel] = useState('');
  const [prompt, setPrompt] = useState('');
  const [creating, setCreating] = useState(false);
  const [kind, setKind] = useState<ProjectKind>('datapack');
  const [mcVersion, setMcVersion] = useState(state.instances[0]?.mcVersion || '1.21.4');
  const [projectName, setProjectName] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [draftBusy, setDraftBusy] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<ProjectResult | null>(null);
  const [targets, setTargets] = useState<Target[]>([]);
  const [doctorTarget, setDoctorTarget] = useState('');
  const [doctor, setDoctor] = useState<DoctorReport | null>(null);
  const [doctorBusy, setDoctorBusy] = useState(false);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [chatMessages, setChatMessages] = useState<{ role: 'user' | 'assistant'; content: string }[]>([]);
  const [sending, setSending] = useState(false);
  const [improving, setImproving] = useState(false);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const promptInputRef = useRef<HTMLTextAreaElement | null>(null);
  const briefRef = useRef<HTMLTextAreaElement | null>(null);

  const loadDrafts = useCallback(async () => {
    try {
      const list = await call<Draft[]>('aiprojects:list');
      setDrafts(Array.isArray(list) ? list : []);
    } catch { setDrafts([]); }
  }, []);

  useEffect(() => {
    let alive = true;
    loadDrafts();
    call<AiConfig>('ai:config')
      .then((cfg) => {
        if (!alive || !cfg) return;
        setConfig(cfg);
        setProvider(cfg.provider || '');
        setModel(cfg.model || '');
      })
      .catch(() => { if (alive) setConfig(null); });
    call<Target[]>('ai:targets')
      .then((list) => { if (alive && Array.isArray(list)) { setTargets(list); setDoctorTarget(list[0]?.id || ''); } })
      .catch(() => {});
    return () => { alive = false; };
  }, [loadDrafts]);

  const profiles = config?.profiles || [];
  const activeProfile = profiles.find((p) => p.id === provider);
  const modelOptions = activeProfile?.models?.length ? activeProfile.models : model ? [model] : [];
  const status = config?.status;

  const openCreate = (nextKind?: ProjectKind) => {
    if (nextKind) setKind(nextKind);
    setCreateOpen(true);
    requestAnimationFrame(() => briefRef.current?.focus());
  };

  const createProject = async () => {
    const brief = prompt.trim() || briefRef.current?.value?.trim() || '';
    if (!brief) { notify('info', 'Describe what you want to build first'); return; }
    if (kind === 'modpack' && !state.instances.length) {
      notify('info', 'Create an instance first, or keep the modpack in the studio');
      return;
    }
    setCreating(true);
    try {
      const result = await call<ProjectResult>('aiprojects:generate', {
        kind, brief, mcVersion, name: projectName || brief
      });
      setLastResult(result);
      setCreateOpen(false);
      setPrompt('');
      setProjectName('');
      setPanel('projects');
      notify('success', `Generated ${result.name} - ${result.summary}`);
      await loadDrafts();
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setCreating(false);
    }
  };

  const installDraft = async (dir: string, draftKind: string, name: string) => {
    if (!state.instances.length) { notify('info', 'Create an instance first'); return; }
    if (draftKind === 'mod' || draftKind === 'plugin') {
      notify('info', 'That project is source code. Build it first, then drop the jar in manually.');
      return;
    }
    setDraftBusy(dir);
    try {
      if (draftKind === 'modpack') await call('aiprojects:install-modpack', dir, state.instances[0]?.id);
      else await call('aiprojects:install', dir, state.instances[0]?.id);
      notify('success', `Installed ${name}`);
      if (lastResult?.dir === dir) setLastResult(null);
      await loadDrafts();
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setDraftBusy(null);
    }
  };

  const runDoctor = async () => {
    const target = targets.find((t) => t.id === doctorTarget);
    if (!target) { notify('info', 'Pick a server or instance first'); return; }
    setDoctorBusy(true);
    setDoctor(null);
    try {
      const report = target.kind === 'server'
        ? await call<DoctorReport>('ai:doctor', target.id)
        : await call<DoctorReport>('ai:advice', target.id);
      setDoctor(report);
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setDoctorBusy(false);
    }
  };

  const onModelChange = async (nextModel: string) => {
    setModel(nextModel);
    try {
      const saved = await call<AiConfig>('ai:save', { provider, model: nextModel });
      if (saved) setConfig(saved);
    } catch (err) { notify('error', (err as Error).message); }
  };

  const onProviderChange = async (nextProvider: string) => {
    const profile = profiles.find((p) => p.id === nextProvider);
    const nextModel = profile?.defaultModel || model;
    setProvider(nextProvider);
    setModel(nextModel);
    try {
      const saved = await call<AiConfig>('ai:save', { provider: nextProvider, model: nextModel });
      if (saved) setConfig(saved);
    } catch (err) { notify('error', (err as Error).message); }
  };

  const selectAction = (action: (typeof ACTIONS)[number]) => {
    if (action.title === 'Suggest') {
      setPrompt('Suggest ideas for a light 1.21.4 survival setup');
      setPanel('chat');
      return;
    }
    if (action.title === 'Preview') {
      setPanel('projects');
      return;
    }
    openCreate(action.kind);
  };

  const sendMessage = useCallback(async () => {
    const text = prompt.trim();
    if (!text || sending) return;
    const history = [...chatMessages, { role: 'user' as const, content: text }];
    setChatMessages(history);
    setPrompt('');
    setSending(true);
    try {
      const reply = await call<{ text: string; provider: string }>('ai:ask', history, replyMode);
      setChatMessages((current) => [...current, { role: 'assistant', content: reply.text }]);
    } catch (err) {
      setChatMessages((current) => [...current, { role: 'assistant', content: `I could not get a reply. ${(err as Error).message}` }]);
    } finally {
      setSending(false);
      requestAnimationFrame(() => promptInputRef.current?.focus());
    }
  }, [chatMessages, prompt, sending, replyMode]);

  const submitPrompt = (event: React.FormEvent) => {
    event.preventDefault();
    void sendMessage();
  };

  /** Rewrites the typed prompt with the configured model. The text stays editable. */
  const improvePrompt = async () => {
    const text = prompt.trim();
    if (!text || improving) return;
    setImproving(true);
    try {
      const reply = await call<{ text: string }>('ai:ask', [
        {
          role: 'user',
          content: `Rewrite this request so it is clearer and more specific for a Minecraft helper. Reply with the rewritten request only, no preamble.\n\n${text}`
        }
      ], 'normal');
      setPrompt(reply.text.trim().slice(0, 2000));
      requestAnimationFrame(() => promptInputRef.current?.focus());
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setImproving(false);
    }
  };

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ block: 'nearest' });
  }, [chatMessages, sending]);

  return (
    <div className="page ai-studio-page">
      <header className="studio-topbar">
        <nav className="studio-navigation" aria-label="AI Studio">
          <button
            className={`nav-item ${panel === 'bots' ? 'active' : ''}`}
            onClick={() => setPanel(panel === 'bots' ? 'chat' : 'bots')}
          >
            <Bot size={15} strokeWidth={2.2} />
            Bot
          </button>
          <button
            className={`nav-item ${panel === 'projects' ? 'active' : ''}`}
            onClick={() => setPanel(panel === 'projects' ? 'chat' : 'projects')}
          >
            <FolderKanban size={15} strokeWidth={2.2} />
            Projects
          </button>
          <button
            className="new-chat"
            onClick={() => { setPrompt(''); setLastResult(null); setDoctor(null); setChatMessages([]); setPanel('chat'); }}
          >
            <Plus size={15} />
            New Chat
          </button>
        </nav>
        <span className={`pill studio-status ${status?.ok ? 'ok' : ''}`} title={status?.reason || ''}>
          {status?.ok ? `${status.label} - ${status.model}` : status?.reason || 'No AI provider - built-in designs'}
        </span>
        {isDesktop && (
          <div className="window-controls">
            <button onClick={() => windowControls.minimize()} aria-label="Minimize"><Minus size={14} /></button>
            <button onClick={() => windowControls.maximize()} aria-label="Maximize"><Square size={12} /></button>
            <button onClick={() => windowControls.close()} aria-label="Close"><X size={14} /></button>
          </div>
        )}
      </header>

      <section className="studio-hero">
        <div className="hero-glow" aria-hidden />
        <div className="hero-cube" aria-hidden>
          <div className="cube">
            {CUBE_FACES.map((face) => <span key={face} className={`cube-face ${face}`} />)}
          </div>
        </div>
        <div className="hero-content">
          <div className="infinity-symbol"><Sparkles size={55} strokeWidth={1.5} /></div>
          <h1>Infinity <span>AI</span> Studio</h1>
          <p className="hero-subtitle">Create &middot; Build &middot; Explore</p>
          <div className="action-grid">
            {ACTIONS.map(({ icon: ActionIcon, ...action }) => (
              <button className="action-card" key={action.title} onClick={() => selectAction({ icon: ActionIcon, ...action })}>
                <span className="action-icon"><ActionIcon size={19} strokeWidth={2} /></span>
                <span className="action-copy">
                  <strong>{action.title}</strong>
                  <small>{action.description}</small>
                </span>
                <ChevronRight className="action-arrow" size={17} />
              </button>
            ))}
          </div>
        </div>
      </section>

      {panel === 'bots' && (
        <section className="panel studio-panel">
          <div className="panel-head">
            <h3><Bot size={15} /> Bots</h3>
            <span className="muted small">Server Doctor reads real data</span>
          </div>
          <p className="content-empty">
            Server Doctor reads the last lines of the console, the content folders and the live TPS, then explains what is actually wrong.
          </p>
          <div className="field grid-2">
            <label>Check this server or instance
              <select value={doctorTarget} onChange={(e) => setDoctorTarget(e.target.value)}>
                {!targets.length && <option value="">No servers or instances yet</option>}
                {targets.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.kind})</option>)}
              </select>
            </label>
            <label>Run
              <button className="primary" onClick={runDoctor} disabled={doctorBusy || !targets.length}>
                {doctorBusy ? <Spinner size={14} /> : <Wrench size={14} />}
                {doctorBusy ? 'Checking...' : 'Check with Server Doctor'}
              </button>
            </label>
          </div>
          {doctor && (
            <div className="doctor-report">
              <p><strong>{doctor.summary}</strong> <span className="muted small">({doctor.source} - {doctor.provider})</span></p>
              <ul className="mu-list">
                {doctor.issues.map((issue, i) => (
                  <li key={`${issue.title}-${i}`}>
                    <div className="mu-title">
                      <strong>{issue.title}</strong>
                      <span className="muted small">{issue.severity} - {issue.detail}</span>
                    </div>
                    <p className="muted small">Fix: {issue.fix}</p>
                  </li>
                ))}
              </ul>
              {doctor.notes.map((note) => <p key={note} className="muted small">{note}</p>)}
            </div>
          )}
        </section>
      )}

      {panel === 'projects' && (
        <>
          {lastResult && (
            <section className="panel studio-panel">
              <div className="panel-head">
                <h3><FileText size={15} /> Created</h3>
                <span className={`pill ${lastResult.installable ? 'ok' : ''}`}>
                  {lastResult.installable ? 'ready to install' : 'source only - build it first'}
                </span>
              </div>
              <p className="muted small">{lastResult.summary}</p>
              <ul className="mu-list">
                <li>
                  <div className="mu-title">
                    <strong>{lastResult.name}</strong>
                    <span className="muted small">{lastResult.kind} - {lastResult.files.length} files - {lastResult.source === 'ai' ? 'written by the AI' : 'built-in design'}</span>
                  </div>
                  <button
                    className="ghost small"
                    disabled={!lastResult.installable || !state.instances.length || draftBusy === lastResult.dir}
                    onClick={() => installDraft(lastResult.dir, lastResult.kind, lastResult.name)}
                  >
                    <Download size={13} /> {draftBusy === lastResult.dir ? 'Installing...' : 'Install'}
                  </button>
                </li>
              </ul>
              <details className="muted small">
                <summary>Files</summary>
                <ul className="ai-projects">
                  {lastResult.files.map((file) => <li key={file.path}><span>{file.path}</span></li>)}
                </ul>
              </details>
              {lastResult.installHint && <p className="muted small">{lastResult.installHint}</p>}
              {lastResult.notes.map((note) => <p key={note} className="muted small">{note}</p>)}
            </section>
          )}

          <section className="panel studio-panel">
            <div className="panel-head">
              <h3><FolderKanban size={15} /> Drafts</h3>
              <span className="muted">{drafts.length} saved</span>
            </div>
            {!drafts.length && <p className="content-empty">No saved projects yet. Use Create or the prompt bar below and the studio writes a real project here.</p>}
            <ul className="mu-list">
              {drafts.map((draft) => (
                <li key={draft.dir}>
                  <div className="mu-title">
                    <strong>{draft.name}</strong>
                    <span className="muted small">{draft.kind} - {draft.files} files - {new Date(draft.at).toLocaleString()}</span>
                  </div>
                  <button
                    className="ghost small"
                    disabled={draftBusy === draft.dir || !state.instances.length}
                    onClick={() => installDraft(draft.dir, draft.kind, draft.name)}
                  >
                    <Download size={13} /> {draftBusy === draft.dir ? 'Installing...' : 'Install'}
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <section className="panel studio-panel">
            <div className="panel-head">
              <h3><Server size={15} /> Server Doctor</h3>
              <span className="muted">Console, folders and live stats</span>
            </div>
            <p className="content-empty">
              Reads the last lines of the console, the content folders and the live TPS, then explains what is actually wrong.
            </p>
            <button className="ghost small" onClick={() => setPanel('bots')}>Open the Bot tab to run a check</button>
          </section>
        </>
      )}

      {chatMessages.length > 0 && (
        <section className="panel studio-panel chat-panel" aria-label="Chat">
          <div className="panel-head">
            <h3><MessageSquareText size={15} /> Chat</h3>
            <span className="muted small">{provider ? `${profiles.find((p) => p.id === provider)?.label || provider} - ${model}` : 'No provider'}</span>
          </div>
          <div className="chat-list">
            {chatMessages.map((message, index) => (
              <div key={index} className={`chat-row ${message.role}`}>
                <span className="chat-who">{message.role === 'user' ? 'You' : 'Infinity AI'}</span>
                <p className="chat-text">{message.content}</p>
              </div>
            ))}
            {sending && (
              <div className="chat-row assistant">
                <span className="chat-who">Infinity AI</span>
                <p className="chat-text chat-waiting"><Spinner size={13} /> Thinking...</p>
              </div>
            )}
            <div ref={chatEndRef} />
          </div>
        </section>
      )}

      <form className="prompt-bar" onSubmit={submitPrompt}>
        <textarea
          ref={promptInputRef}
          className="prompt-input"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void sendMessage();
            } else if (e.key === 'Enter' && e.shiftKey) {
              e.preventDefault();
              const target = e.currentTarget;
              const start = target.selectionStart ?? target.value.length;
              const end = target.selectionEnd ?? start;
              const next = target.value.slice(0, start) + '\n' + target.value.slice(end);
              setPrompt(next);
              requestAnimationFrame(() => {
                target.focus();
                target.setSelectionRange(start + 1, start + 1);
              });
            }
          }}
          placeholder="Ask Infinity AI anything..."
          aria-label="Ask Infinity AI anything"
          rows={1}
          disabled={sending}
        />
        <div className="prompt-tools">
          <button
            type="button"
            className="attachment-button"
            aria-label="Attach a brief file"
            title="Attach a brief file"
            onClick={() => {
              const input = document.createElement('input');
              input.type = 'file';
              input.accept = '.txt,.md,.json';
              input.onchange = async () => {
                const file = input.files?.[0];
                if (!file) return;
                try {
                  const text = await file.text();
                  setPrompt(text.slice(0, 2000));
                  notify('success', `Attached ${file.name}`);
                } catch (err) {
                  notify('error', (err as Error).message);
                }
              };
              input.click();
            }}
          >
            <Paperclip size={18} />
          </button>

          <div className="mode-switcher">
            <button
              type="button"
              className={`chip-button ${modeMenuOpen ? 'open' : ''}`}
              aria-haspopup="menu"
              aria-expanded={modeMenuOpen}
              title="Reply length"
              onClick={() => setModeMenuOpen((open) => !open)}
            >
              <Zap size={14} className="chip-icon" />
              <span>{replyMode === 'detailed' ? 'Detailed' : 'Normal'}</span>
              <ChevronDown size={13} className="chip-chevron" />
            </button>
            {modeMenuOpen && (
              <>
                <div className="model-menu-backdrop" onClick={() => setModeMenuOpen(false)} />
                <div className="model-menu mode-menu" role="menu" aria-label="Reply length">
                  <p className="model-menu-title">Reply length</p>
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={replyMode === 'normal'}
                    className={`model-menu-item ${replyMode === 'normal' ? 'selected' : ''}`}
                    onClick={() => { setReplyMode('normal'); setModeMenuOpen(false); }}
                  >
                    <span>Normal</span>
                    {replyMode === 'normal' && <Check size={14} />}
                  </button>
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={replyMode === 'detailed'}
                    className={`model-menu-item ${replyMode === 'detailed' ? 'selected' : ''}`}
                    onClick={() => { setReplyMode('detailed'); setModeMenuOpen(false); }}
                  >
                    <span>Detailed</span>
                    {replyMode === 'detailed' && <Check size={14} />}
                  </button>
                </div>
              </>
            )}
          </div>

          <div className="model-switcher">
            <button
              type="button"
              className={`chip-button model-button ${modelMenuOpen ? 'open' : ''}`}
              aria-haspopup="listbox"
              aria-expanded={modelMenuOpen}
              title="Switch model"
              disabled={!modelOptions.length}
              onClick={() => setModelMenuOpen((open) => !open)}
            >
              <Box className="chip-icon" size={14} />
              <span className="model-name">{model || 'No model'}</span>
              <ChevronDown size={13} className="chip-chevron" />
            </button>
            {modelMenuOpen && (
              <>
                <div className="model-menu-backdrop" onClick={() => setModelMenuOpen(false)} />
                <div className="model-menu" role="listbox" aria-label="Models">
                  <p className="model-menu-title">Switch model</p>
                  {profiles.map((profile) => (
                    <div key={profile.id} className="model-menu-group">
                      <p className="model-menu-provider">{profile.label}</p>
                      {(profile.models || []).map((m) => {
                        const selected = profile.id === provider && m === model;
                        return (
                          <button
                            key={m}
                            type="button"
                            role="option"
                            aria-selected={selected}
                            className={`model-menu-item ${selected ? 'selected' : ''}`}
                            onClick={async () => {
                              setModelMenuOpen(false);
                              if (profile.id === provider) await onModelChange(m);
                              else await onProviderChange(profile.id);
                            }}
                          >
                            <span>{m}</span>
                            {selected && <Check size={14} />}
                          </button>
                        );
                      })}
                    </div>
                  ))}
                  {!profiles.length && <p className="model-menu-empty">No models yet</p>}
                  <button
                    type="button"
                    className="model-menu-settings"
                    onClick={() => { setModelMenuOpen(false); setPage('settings'); }}
                  >
                    <Icon.Gear size={13} /> AI settings
                  </button>
                </div>
              </>
            )}
          </div>

          <div className="prompt-actions">
            <button
              type="button"
              className="prompt-icon"
              title="Improve the prompt with the model"
              aria-label="Improve the prompt"
              disabled={improving || !prompt.trim() || sending}
              onClick={improvePrompt}
            >
              {improving ? <Spinner size={15} /> : <Sparkles size={17} />}
            </button>
            <button
              type="button"
              className="prompt-icon"
              title="AI settings"
              aria-label="AI settings"
              onClick={() => setPage('settings')}
            >
              <Icon.Gear size={17} />
            </button>
            <span className="prompt-divider" aria-hidden />
            <button className="send-button" type="submit" aria-label="Send" disabled={sending || !prompt.trim()}>
              {sending ? <Spinner size={16} /> : <Send size={17} />}
            </button>
          </div>
        </div>
      </form>

      {createOpen && (
        <div className="modal-backdrop" onClick={() => setCreateOpen(false)}>
          <div className="modal ai-create-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div>
                <h3><Icon.Bolt size={16} /> Create project</h3>
                <p className="muted small-text">Nothing installs until you approve it</p>
              </div>
              <button className="icon-btn" onClick={() => setCreateOpen(false)} aria-label="Close">
                <Icon.Close size={16} />
              </button>
            </div>
            <div className="modal-body">
              <div className="ai-categories">
                {PROJECT_KINDS.map((entry) => (
                  <button
                    key={entry.id}
                    className={`ai-category ${kind === entry.id ? 'active' : ''}`}
                    onClick={() => setKind(entry.id)}
                  >
                    <span className="ai-category-icon">
                      {entry.id === 'modpack' && <Icon.Package size={20} />}
                      {entry.id === 'resourcepack' && <Icon.Palette size={20} />}
                      {entry.id === 'datapack' && <Icon.Database size={20} />}
                      {entry.id === 'mod' && <Icon.Code size={20} />}
                      {entry.id === 'plugin' && <Icon.Plug size={20} />}
                    </span>
                    <span className="ai-category-label">
                      <strong>{entry.label}</strong>
                      <small>{entry.blurb} - {entry.output.replace(/Mods$/, 'mods')}</small>
                    </span>
                  </button>
                ))}
              </div>
              <label className="field">
                <span>Describe what you want - a goal, style, or specific feature</span>
                <textarea
                  ref={briefRef}
                  rows={4}
                  defaultValue={prompt}
                  placeholder="A healing field that runs every 30 seconds near players"
                  onChange={(e) => setPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                      e.preventDefault();
                      createProject();
                    }
                  }}
                />
                <small className="muted">Press Ctrl+Enter to create. The studio writes a real project on your disk - not just a list of links.</small>
              </label>
              <div className="field grid-2">
                <label>Project name (optional)
                  <input value={projectName} onChange={(e) => setProjectName(e.target.value)} />
                </label>
                <label>Minecraft version
                  <select value={mcVersion} onChange={(e) => setMcVersion(e.target.value)}>
                    {SUPPORTED_VERSIONS.map((v) => <option key={v} value={v}>{v}</option>)}
                  </select>
                </label>
              </div>
            </div>
            <div className="modal-foot">
              <button className="ghost" onClick={() => setCreateOpen(false)}>Cancel</button>
              <button className="primary" onClick={createProject} disabled={creating}>
                {creating ? <Spinner size={14} /> : <Icon.Download size={14} />}
                {creating ? 'Creating...' : 'Create project'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
