import { PROVIDER_INFO, currentConfig, ready, testConnection, type AiProvider, type ProviderInfo } from './ai';

/**
 * Provider catalogue for the Settings → AI panel and for the AI Studio header. Kept separate from
 * the transport in ai.ts so the renderer can show what exists without loading any request code.
 */
export interface AiProfile extends ProviderInfo {
  /** Model suggestions the panel offers as a datalist. */
  models: string[];
}

const MODELS: Record<AiProvider, string[]> = {
  ollama: ['llama3.1', 'llama3.2', 'qwen2.5:7b', 'mistral', 'phi3'],
  gemini: ['gemini-2.0-flash', 'gemini-1.5-flash', 'gemini-1.5-pro'],
  deepseek: ['deepseek-chat', 'deepseek-reasoner'],
  openrouter: [
    'meta-llama/llama-3.3-70b-instruct',
    'anthropic/claude-3.5-sonnet',
    'google/gemini-flash-1.5',
    'deepseek/deepseek-chat'
  ]
};

export function profiles(): AiProfile[] {
  return PROVIDER_INFO.map((info) => ({ ...info, models: MODELS[info.id] || [] }));
}

/** What the AI panel needs: the catalogue, plus whether the current choice is usable. */
export function configSummary() {
  const config = currentConfig();
  return {
    provider: config.provider,
    model: config.model,
    ollamaUrl: config.ollamaUrl,
    hasKey: !!config.apiKey,
    status: ready(),
    profiles: profiles()
  };
}

export { testConnection };
