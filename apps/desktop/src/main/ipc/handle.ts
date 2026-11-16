import { app, ipcMain } from 'electron'
import { ipcContract, type IpcChannel, type IpcInput, type IpcOutput } from '@job-ai/core'
import { isTrustedRendererUrl } from '../sender-trust'

export type Handle = <C extends IpcChannel>(
  channel: C,
  handler: (input: IpcInput<C>) => Promise<IpcOutput<C>> | IpcOutput<C>
) => void

/**
 * Wraps every handler with the three checks that must never be skipped:
 * sender trust, input parsing against the contract, and output parsing.
 * `registered` lets the caller prove at startup that no channel is missing.
 */
export function createHandle(registered: Set<IpcChannel>): Handle {
  // A packaged app only trusts its own app:// renderer. Otherwise an injected
  // ELECTRON_RENDERER_URL would turn any local server into a privileged page.
  const devServerUrl = app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL']

  return <C extends IpcChannel>(
    channel: C,
    handler: (input: IpcInput<C>) => Promise<IpcOutput<C>> | IpcOutput<C>
  ): void => {
    const contract = ipcContract[channel]

    ipcMain.handle(channel, async (event, raw: unknown) => {
      if (!isTrustedRendererUrl(event.senderFrame?.url, devServerUrl)) {
        throw new Error(`Refused ${channel}: untrusted sender`)
      }

      const parsed = contract.input.safeParse(raw)
      if (!parsed.success) {
        const detail = parsed.error.issues[0]
        throw new Error(
          `Invalid payload for ${channel}: ${detail?.path.join('.') ?? ''} ${detail?.message ?? 'rejected'}`
        )
      }

      const output = await handler(parsed.data as IpcInput<C>)

      const checked = contract.output.safeParse(output)
      if (!checked.success) {
        throw new Error(`Handler for ${channel} produced an invalid payload`)
      }

      return checked.data
    })

    registered.add(channel)
  }
}
