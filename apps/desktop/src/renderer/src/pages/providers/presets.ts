import { normalizeModelIds, type IpcInput } from '@job-ai/core'

export type ProviderDraft = IpcInput<'providers:save'>
export type AuthStyle = ProviderDraft['authStyle']
export type Discovery = ProviderDraft['discovery']

export interface ProviderFormState {
  id: string
  label: string
  baseUrl: string
  authStyle: AuthStyle
  headerName: string
  modelsPath: string
  discovery: Discovery
  modelIds: string
}

export interface ProviderPreset {
  key: string
  label: string
  hint: string
  id: string
  baseUrl: string
  authStyle: AuthStyle
  headerName: string
  modelsPath: string
  discovery: Discovery
}

export const BLANK_FORM: ProviderFormState = {
  id: '',
  label: '',
  baseUrl: '',
  authStyle: 'bearer',
  headerName: '',
  modelsPath: '/models',
  discovery: 'discover',
  modelIds: ''
}

/**
 * Presets only fill endpoint metadata. Model ids always come from the provider
 * or from the user's manual declaration, never from this list.
 */
export const PRESETS: ProviderPreset[] = [
  {
    key: 'openai',
    label: 'OpenAI',
    hint: 'api.openai.com',
    id: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    authStyle: 'bearer',
    headerName: '',
    modelsPath: '/models',
    discovery: 'discover'
  },
  {
    key: 'groq',
    label: 'Groq',
    hint: 'api.groq.com',
    id: 'groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    authStyle: 'bearer',
    headerName: '',
    modelsPath: '/models',
    discovery: 'discover'
  },
  {
    key: 'together',
    label: 'Together',
    hint: 'api.together.xyz',
    id: 'together',
    baseUrl: 'https://api.together.xyz/v1',
    authStyle: 'bearer',
    headerName: '',
    modelsPath: '/models',
    discovery: 'discover'
  },
  {
    key: 'fireworks',
    label: 'Fireworks',
    hint: 'api.fireworks.ai',
    id: 'fireworks',
    baseUrl: 'https://api.fireworks.ai/inference/v1',
    authStyle: 'bearer',
    headerName: '',
    modelsPath: '/models',
    discovery: 'discover'
  },
  {
    key: 'deepseek',
    label: 'DeepSeek',
    hint: 'api.deepseek.com',
    id: 'deepseek',
    baseUrl: 'https://api.deepseek.com/v1',
    authStyle: 'bearer',
    headerName: '',
    modelsPath: '/models',
    discovery: 'discover'
  },
  {
    key: 'mistral',
    label: 'Mistral',
    hint: 'api.mistral.ai',
    id: 'mistral',
    baseUrl: 'https://api.mistral.ai/v1',
    authStyle: 'bearer',
    headerName: '',
    modelsPath: '/models',
    discovery: 'discover'
  },
  {
    key: 'xai',
    label: 'xAI',
    hint: 'api.x.ai',
    id: 'xai',
    baseUrl: 'https://api.x.ai/v1',
    authStyle: 'bearer',
    headerName: '',
    modelsPath: '/models',
    discovery: 'discover'
  },
  {
    key: 'gemini',
    label: 'Gemini',
    hint: 'OpenAI compatibility',
    id: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    authStyle: 'bearer',
    headerName: '',
    modelsPath: '/models',
    discovery: 'discover'
  },
  {
    key: 'ollama',
    label: 'Ollama',
    hint: '127.0.0.1:11434',
    id: 'ollama',
    baseUrl: 'http://127.0.0.1:11434/v1',
    authStyle: 'none',
    headerName: '',
    modelsPath: '/models',
    discovery: 'discover'
  },
  {
    key: 'lm-studio',
    label: 'LM Studio',
    hint: '127.0.0.1:1234',
    id: 'lm-studio',
    baseUrl: 'http://127.0.0.1:1234/v1',
    authStyle: 'none',
    headerName: '',
    modelsPath: '/models',
    discovery: 'discover'
  },
  {
    key: 'vllm',
    label: 'vLLM',
    hint: '127.0.0.1:8000',
    id: 'vllm',
    baseUrl: 'http://127.0.0.1:8000/v1',
    authStyle: 'none',
    headerName: '',
    modelsPath: '/models',
    discovery: 'discover'
  },
  {
    key: 'llama-cpp',
    label: 'llama.cpp',
    hint: '127.0.0.1:8080',
    id: 'llama-cpp',
    baseUrl: 'http://127.0.0.1:8080/v1',
    authStyle: 'none',
    headerName: '',
    modelsPath: '/models',
    discovery: 'discover'
  },
  {
    key: 'custom',
    label: 'Custom',
    hint: 'Any compatible endpoint',
    id: '',
    baseUrl: '',
    authStyle: 'bearer',
    headerName: '',
    modelsPath: '/models',
    discovery: 'discover'
  }
]

export function presetForm(preset: ProviderPreset): ProviderFormState {
  return {
    id: preset.id,
    label: preset.key === 'custom' ? '' : preset.label,
    baseUrl: preset.baseUrl,
    authStyle: preset.authStyle,
    headerName: preset.headerName,
    modelsPath: preset.modelsPath,
    discovery: preset.discovery,
    modelIds: ''
  }
}

export function parseModelIds(raw: string): string[] {
  return normalizeModelIds(raw.split(/[\n,;]+/))
}
