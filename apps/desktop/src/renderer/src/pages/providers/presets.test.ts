import { describe, expect, it } from 'vitest'
import { assertProviderUrl, providerDraft, providerId } from '@job-ai/core'
import { BLANK_FORM, PRESETS, parseModelIds, presetForm } from './presets'

const endpointPresets = PRESETS.filter((preset) => preset.key !== 'custom')

describe('provider presets', () => {
  it('uses unique keys and provider ids', () => {
    expect(new Set(PRESETS.map((preset) => preset.key)).size).toBe(PRESETS.length)
    expect(new Set(endpointPresets.map((preset) => preset.id)).size).toBe(endpointPresets.length)
  })

  it('produces a valid provider draft for every endpoint preset', () => {
    for (const preset of endpointPresets) {
      expect(providerId.parse(preset.id)).toBe(preset.id)
      expect(() => assertProviderUrl(preset.baseUrl)).not.toThrow()
      expect(() =>
        providerDraft.parse({
          id: preset.id,
          label: preset.label,
          baseUrl: preset.baseUrl,
          authStyle: preset.authStyle,
          headerName: preset.authStyle === 'header' ? 'x-api-key' : null,
          modelsPath: preset.modelsPath,
          discovery: preset.discovery
        })
      ).not.toThrow()
    }
  })

  it('keeps every endpoint preset usable', () => {
    for (const preset of endpointPresets) {
      expect(preset.label.trim()).not.toBe('')
      expect(preset.baseUrl.trim()).not.toBe('')
      expect(preset.modelsPath.startsWith('/')).toBe(true)
    }
  })

  it('starts the custom preset from a blank form', () => {
    const custom = PRESETS.find((preset) => preset.key === 'custom')
    expect(custom).toBeDefined()
    expect(presetForm(custom!)).toEqual({ ...BLANK_FORM, authStyle: 'bearer' })
  })
})

describe('parseModelIds', () => {
  it('accepts comma, semicolon and newline separated ids', () => {
    expect(parseModelIds('model-a, model-b\nmodel-c; model-a')).toEqual([
      'model-a',
      'model-b',
      'model-c'
    ])
  })

  it('returns an empty list for blank input', () => {
    expect(parseModelIds('  \n , ; ')).toEqual([])
  })
})
