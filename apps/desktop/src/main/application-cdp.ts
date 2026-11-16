export interface CdpClient {
  sendCommand(method: string, params?: Record<string, unknown>): Promise<unknown>
}

export interface AxValue {
  value?: unknown
}

export interface AxProperty {
  name: string
  value?: AxValue
}

export interface AxNode {
  nodeId: string
  parentId?: string
  ignored?: boolean
  role?: AxValue
  name?: AxValue
  properties?: AxProperty[]
  backendDOMNodeId?: number
}

interface AxTree {
  nodes?: AxNode[]
}

export interface FrameTree {
  frame?: { id?: string; url?: string }
  childFrames?: FrameTree[]
}

export interface AxFrame {
  frameId: string | null
  nodes: AxNode[]
}

export function collectFrameIds(tree: FrameTree | undefined, into: string[] = []): string[] {
  const id = tree?.frame?.id
  if (id) into.push(id)
  for (const child of tree?.childFrames ?? []) collectFrameIds(child, into)
  return into
}

/**
 * A form is not always in the top document. Read the AX tree of every frame
 * Page.getFrameTree reports, falling back to the main frame when the frame
 * list is unavailable. Frames that cannot be inspected are counted so the
 * user hears about it only when nothing else produced fields.
 */
export async function readFrameTrees(
  client: CdpClient
): Promise<{ frames: AxFrame[]; unreadableFrames: number }> {
  let frameIds: string[]
  try {
    const result = (await client.sendCommand('Page.getFrameTree', {})) as {
      frameTree?: FrameTree
    }
    frameIds = collectFrameIds(result.frameTree)
  } catch {
    frameIds = []
  }

  if (frameIds.length === 0) {
    const tree = (await client.sendCommand('Accessibility.getFullAXTree', {})) as AxTree
    return { frames: [{ frameId: null, nodes: tree.nodes ?? [] }], unreadableFrames: 0 }
  }

  const frames: AxFrame[] = []
  let unreadableFrames = 0
  for (const frameId of frameIds) {
    try {
      const tree = (await client.sendCommand('Accessibility.getFullAXTree', {
        frameId
      })) as AxTree
      frames.push({ frameId, nodes: tree.nodes ?? [] })
    } catch {
      unreadableFrames += 1
    }
  }

  return { frames, unreadableFrames }
}
