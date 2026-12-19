import { USER_AGENT } from '../http';
import { getState, type Settings } from '../store';

/**
 * One chat call for every provider.
 *
 * Ollama runs on this PC and needs no key; Gemini, DeepSeek and OpenRouter are HTTPS APIs. There is
 * no SDK on purpose — the app talks plain fetch so nothing extra is parsed at startup. Keys only
 * ever exist in the main process: they are read from settings, never sent to the renderer by this
 * module, and scrubbed out of any error text before it can reach a log or a toast.
 */
export type AiProvider = 'ollama' | 'gemini' | 'deepseek' | 'openrouter';

export interface AiMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface AiConfig {
  provider: AiProvider;
  model: string;
  ollamaUrl: string;
  apiKey: string;
}

export interface ProviderInfo {
  id: AiProvider;
  label: string;
  needsKey: boolean;
  defaultModel: string;
  where: string;
}

export const PROVIDER_INFO: ProviderInfo[] = [
  {
    id: 'ollama',
    label: 'Ollama (local)',
    needsKey: false,
    defaultModel: 'llama3.1',
    where: 'Runs on this PC at http://127.0.0.1:11434 — no key, nothing leaves the machine'
  },
  {
    id: 'gemini',
    label: 'Gemini',
    needsKey: true,
    defaultModel: 'gemini-2.0-flash',
    where: 'Key from aistudio.google.com/apikey'
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    needsKey: true,
    defaultModel: 'deepseek-chat',
    where: 'Key from platform.deepseek.com'
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    needsKey: true,
    defaultModel: 'meta-llama/llama-3.3-70b-instruct',
    where: 'Key from openrouter.ai/keys — gives access to many models'
  }
];

const TIMEOUT_MS = 45_000;

export function isProvider(value: unknown): value is AiProvider {
  return PROVIDER_INFO.some((provider) => provider.id === value);
}

export function providerLabels(): Record<AiProvider, string> {
  return PROVIDER_INFO.reduce((acc, provider) => ({ ...acc, [provider.id]: provider.label }), {} as Record<AiProvider, string>);
}

export function defaultModel(provider: AiProvider): string {
  return PROVIDER_INFO.find((info) => info.id === provider)?.defaultModel || 'llama3.1';
}

function keyFor(settings: Settings, provider: AiProvider): string {
  const anySettings = settings as unknown as Record<string, unknown>;
  const field = provider === 'gemini' ? 'geminiKey' : provider === 'deepseek' ? 'deepseekKey' : provider === 'openrouter' ? 'openrouterKey' : '';
  const value = field ? anySettings[field] : '';
  return typeof value === 'string' ? value.trim() : '';
}

export function currentConfig(): AiConfig {
  const settings = getState().settings;
  const provider = isProvider(settings.aiProvider) ? settings.aiProvider : 'ollama';
  const model = String(settings.aiModel || '').trim() || defaultModel(provider);
  return {
    provider,
    model,
    ollamaUrl: String(settings.ollamaUrl || 'http://127.0.0.1:11434'),
    apiKey: keyFor(settings, provider)
  };
}

/** Whether the current provider can actually answer right now. */
export function ready(): { provider: AiProvider; label: string; model: string; ok: boolean; reason?: string } {
  const config = currentConfig();
  const info = PROVIDER_INFO.find((entry) => entry.id === config.provider)!;
  if (info.needsKey && !config.apiKey) {
    return { provider: config.provider, label: info.label, model: config.model, ok: false, reason: `${info.label} needs an API key in Settings → AI` };
  }
  return { provider: config.provider, label: info.label, model: config.model, ok: true };
}

function label(provider: AiProvider): string {
  return PROVIDER_INFO.find((info) => info.id === provider)?.label || provider;
}

function redact(text: string, key: string): string {
  const clean = key ? text.split(key).join('***') : text;
  return clean.length > 400 ? `${clean.slice(0, 400)}…` : clean;
}

async function postJson(
  url: string,
  body: unknown,
  headers: Record<string, string>,
  apiKey: string,
  provider: AiProvider
): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const name = label(provider);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': USER_AGENT, ...headers },
      body: JSON.stringify(body),
      signal: controller.signal
    });
    const text = await res.text();
    if (!res.ok) {
      const hint = res.status === 401 || res.status === 403 ? ' — check the API key' : '';
      throw new Error(`${name} returned HTTP ${res.status}${hint}${text ? `: ${redact(text, apiKey)}` : ''}`);
    }
    try {
      return JSON.parse(text);
    } catch {
      throw new Error(`${name} sent a reply that is not JSON`);
    }
  } catch (err) {
    if ((err as Error).name === 'AbortError') {
      throw new Error(`${name} did not answer within ${Math.round(TIMEOUT_MS / 1000)} s`);
    }
    if (provider === 'ollama' && /fetch failed|ECONNREFUSED/i.test((err as Error).message)) {
      throw new Error(`${name} is not running — start it, or pick another provider in Settings → AI`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/** Sends the conversation and returns the assistant's text. */
export async function chat(messages: AiMessage[], opts: { json?: boolean } = {}): Promise<string> {
  const config = currentConfig();
  const info = PROVIDER_INFO.find((entry) => entry.id === config.provider)!;
  if (info.needsKey && !config.apiKey) {
    throw new Error(`${info.label} needs an API key — add it in Settings → AI`);
  }
  const model = config.model;

  if (config.provider === 'ollama') {
    const base = (config.ollamaUrl || 'http://127.0.0.1:11434').replace(/\/+$/, '');
    const data = await postJson(
      `${base}/api/chat`,
      { model, messages, stream: false, ...(opts.json ? { format: 'json' } : {}), options: { temperature: 0.2 } },
      {},
      '',
      'ollama'
    );
    const content = data?.message?.content;
    if (typeof content !== 'string' || !content.trim()) throw new Error('Ollama returned an empty reply');
    return content;
  }

  if (config.provider === 'gemini') {
    const system = messages
      .filter((message) => message.role === 'system')
      .map((message) => message.content)
      .join('\n\n');
    const contents = messages
      .filter((message) => message.role !== 'system')
      .map((message) => ({
        role: message.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: message.content }]
      }));
    const data = await postJson(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        contents,
        ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
        generationConfig: { temperature: 0.2, ...(opts.json ? { responseMimeType: 'application/json' } : {}) }
      },
      { 'x-goog-api-key': config.apiKey },
      config.apiKey,
      'gemini'
    );
    const text = data?.candidates?.[0]?.content?.parts
      ?.map((part: { text?: string }) => part.text || '')
      .join('')
      .trim();
    if (!text) throw new Error('Gemini returned an empty reply');
    return text;
  }

  const url =
    config.provider === 'deepseek'
      ? 'https://api.deepseek.com/chat/completions'
      : 'https://openrouter.ai/api/v1/chat/completions';
  const data = await postJson(
    url,
    {
      model,
      messages,
      temperature: 0.2,
      ...(opts.json ? { response_format: { type: 'json_object' } } : {})
    },
    {
      Authorization: `Bearer ${config.apiKey}`,
      ...(config.provider === 'openrouter'
        ? { 'HTTP-Referer': 'https://infinitylauncher.app', 'X-Title': 'Infinity Launcher' }
        : {})
    },
    config.apiKey,
    config.provider
  );
  const text = data?.choices?.[0]?.message?.content;
  if (typeof text !== 'string' || !text.trim()) throw new Error(`${label(config.provider)} returned an empty reply`);
  return text;
}

/**
 * Reads JSON out of a reply that may be wrapped in prose or a ```json fence — local models do this
 * constantly even when told not to.
 */
export function extractJson(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const candidates = [fenced ? fenced[1] : text, text];
  for (const candidate of candidates) {
    const trimmed = candidate.trim();
    try {
      return JSON.parse(trimmed);
    } catch {
      // fall through to brace scanning
    }
    const start = trimmed.search(/[[{]/);
    if (start < 0) continue;
    const end = Math.max(trimmed.lastIndexOf('}'), trimmed.lastIndexOf(']'));
    if (end <= start) continue;
    try {
      return JSON.parse(trimmed.slice(start, end + 1));
    } catch {
      // try the next candidate
    }
  }
  throw new Error('The AI reply did not contain JSON');
}

/**
 * Asks for JSON and converts it with the caller's validator, which should throw when the shape is
 * wrong. One retry, and only for a bad shape — auth and network errors surface immediately.
 */
export async function aiJson<T>(messages: AiMessage[], convert: (value: unknown) => T): Promise<T> {
  const first = await chat(messages, { json: true });
  let firstError = '';
  try {
    return convert(extractJson(first));
  } catch (err) {
    firstError = (err as Error).message;
  }
  const second = await chat(
    [
      ...messages,
      { role: 'assistant', content: first.slice(0, 2000) },
      {
        role: 'user',
        content: `That reply could not be used (${firstError}). Reply again with ONLY valid JSON matching the requested shape.`
      }
    ],
    { json: true }
  );
  return convert(extractJson(second));
}

/** Round-trip check for the Settings panel; never throws. */
export async function testConnection(): Promise<{ ok: boolean; provider: AiProvider; label: string; model: string; detail: string }> {
  const config = currentConfig();
  const name = label(config.provider);
  try {
    const raw = await chat([{ role: 'user', content: 'Reply with exactly {"ok":true} and nothing else.' }], { json: true });
    const value = extractJson(raw) as { ok?: unknown } | null;
    const ok = !!value && (value as any).ok === true;
    return {
      ok,
      provider: config.provider,
      label: name,
      model: config.model,
      detail: ok ? `${name} · ${config.model} answered` : `${name} answered, but not with the expected JSON: ${raw.slice(0, 120)}`
    };
  } catch (err) {
    return { ok: false, provider: config.provider, label: name, model: config.model, detail: (err as Error).message };
  }
}
