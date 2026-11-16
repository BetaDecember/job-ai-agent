import { describe, expect, it } from 'vitest'
import { collectFrameIds, readFrameTrees } from './application-cdp'

describe('collectFrameIds', () => {
  it('collects the main frame and every nested child frame', () => {
    expect(
      collectFrameIds({
        frame: { id: 'main' },
        childFrames: [
          { frame: { id: 'embed' }, childFrames: [{ frame: { id: 'nested' } }] },
          { frame: { id: 'second' } }
        ]
      })
    ).toEqual(['main', 'embed', 'nested', 'second'])
  })

  it('returns an empty list when no frame id is available', () => {
    expect(collectFrameIds(undefined)).toEqual([])
    expect(collectFrameIds({ frame: {}, childFrames: [{ frame: {} }] })).toEqual([])
  })
})

describe('readFrameTrees', () => {
  it('reads each frame and counts the ones that fail', async () => {
    const client = {
      async sendCommand(method: string, params?: Record<string, unknown>) {
        if (method === 'Page.getFrameTree') {
          return { frameTree: { frame: { id: 'main' }, childFrames: [{ frame: { id: 'embed' } }] } }
        }
        if (method === 'Accessibility.getFullAXTree') {
          if (params?.frameId === 'embed') throw new Error('frame detached')
          return { nodes: [{ nodeId: '1', role: { value: 'textbox' } }] }
        }
        throw new Error(`unexpected ${method}`)
      }
    }

    const result = await readFrameTrees(client)
    expect(result.frames).toEqual([
      { frameId: 'main', nodes: [{ nodeId: '1', role: { value: 'textbox' } }] }
    ])
    expect(result.unreadableFrames).toBe(1)
  })

  it('falls back to the top-level AX tree when the frame list is unavailable', async () => {
    const client = {
      async sendCommand(method: string) {
        if (method === 'Page.getFrameTree') throw new Error('unsupported')
        return { nodes: [{ nodeId: '1' }] }
      }
    }

    const result = await readFrameTrees(client)
    expect(result.frames).toEqual([{ frameId: null, nodes: [{ nodeId: '1' }] }])
    expect(result.unreadableFrames).toBe(0)
  })
})
