import { IPC_CHANNELS, type IpcChannel } from '@job-ai/core'
import { registerApplicationHandlers } from '../applications-ipc'
import { registerTailoringHandlers } from '../tailoring-ipc'
import { createHandle } from './handle'
import { registerProfileHandlers } from './profile'
import { registerProviderHandlers } from './providers'
import { registerSearchHandlers } from './search'
import { registerWorkspaceHandlers } from './workspace'

/**
 * One place wires the domains together and proves completeness. Each domain
 * module only knows how to register its own channels.
 */
export function registerIpcHandlers(): void {
  const registered = new Set<IpcChannel>()
  const handle = createHandle(registered)

  registerWorkspaceHandlers(handle)
  registerProviderHandlers(handle)
  registerProfileHandlers(handle)
  registerSearchHandlers(handle)
  registerTailoringHandlers(handle)
  registerApplicationHandlers(handle)

  for (const channel of IPC_CHANNELS) {
    if (!registered.has(channel)) {
      throw new Error(`IPC channel "${channel}" has no handler`)
    }
  }
}
