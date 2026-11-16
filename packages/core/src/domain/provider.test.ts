import { describe, expect, it } from 'vitest'
import { assertProviderUrl, modelsDeclareInput, normalizeModelIds, providerDraft } from './provider'

describe('normalizeModelIds', () => {
  it('trims, drops blanks and removes duplicates', () => {
    expect(normalizeModelIds([' model-a ', '', 'model-b', 'model-a', '  '])).toEqual([
      'model-a',
      'model-b'
    ])
  })

  it('preserves model ids that contain slashes and colons', () => {
    expect(normalizeModelIds(['meta-llama/Llama-3.1-8B', 'vendor:model'])).toEqual([
      'meta-llama/Llama-3.1-8B',
      'vendor:model'
    ])
  })
})

describe('model declaration input', () => {
  it('accepts one to fifty model ids', () => {
    expect(modelsDeclareInput.parse({ providerId: 'lm-studio', modelIds: ['model-a'] })).toEqual({
      providerId: 'lm-studio',
      modelIds: ['model-a']
    })
  })

  it('rejects an empty list', () => {
    expect(() => modelsDeclareInput.parse({ providerId: 'lm-studio', modelIds: [] })).toThrow()
  })

  it('rejects more than fifty ids', () => {
    const modelIds = Array.from({ length: 51 }, (_, index) => `model-${index}`)
    expect(() => modelsDeclareInput.parse({ providerId: 'lm-studio', modelIds })).toThrow()
  })
})

describe('custom provider drafts', () => {
  const draft = {
    id: 'lm-studio',
    label: 'LM Studio',
    baseUrl: 'http://127.0.0.1:1234/v1',
    authStyle: 'none' as const,
    headerName: null,
    modelsPath: '/models',
    discovery: 'static' as const
  }

  it('accepts a local static provider', () => {
    expect(providerDraft.parse(draft)).toEqual(draft)
  })

  it('rejects header auth without a header name', () => {
    expect(() => providerDraft.parse({ ...draft, authStyle: 'header' })).toThrow()
  })

  it('rejects credentials inside the URL', () => {
    expect(() => assertProviderUrl('https://user:pass@example.com/v1')).toThrow()
  })

  it('allows plain http only for a loopback host', () => {
    expect(() => assertProviderUrl('http://127.0.0.1:1234/v1')).not.toThrow()
    expect(() => assertProviderUrl('http://example.com/v1')).toThrow()
  })
})
