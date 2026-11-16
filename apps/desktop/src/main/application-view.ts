import { app, session, WebContentsView } from 'electron'
import type { BrowserWindow } from 'electron'
import type { ApplicationAuditAction, ApplicationFormField } from '@job-ai/core'
import {
  fillApplicationField,
  readApplicationForm,
  type FillOutcome,
  type FillTarget
} from './application-ax'
import {
  APPLICATION_PARTITION,
  clampApplicationBounds,
  isAllowedApplicationUrl
} from './application-policy'
import { denyPermissions } from './security'

export type ApplicationAuditSink = (
  action: ApplicationAuditAction,
  detail: Record<string, unknown>
) => void

interface ActiveView {
  sessionId: string
  window: BrowserWindow
  view: WebContentsView
  audit: ApplicationAuditSink
  pageTitle: string | null
  cleanup: () => void
}

export interface OpenedPage {
  url: string
  title: string | null
}

const LOAD_TIMEOUT_MS = 45_000

export class ApplicationViewManager {
  private active: ActiveView | null = null

  isActive(sessionId: string): boolean {
    return this.active?.sessionId === sessionId && !this.active.view.webContents.isDestroyed()
  }

  activeSessionId(): string | null {
    if (!this.active || this.active.view.webContents.isDestroyed()) return null
    return this.active.sessionId
  }

  pageInfo(): OpenedPage | null {
    if (!this.active) return null
    return {
      url: this.active.view.webContents.getURL(),
      title: this.active.pageTitle
    }
  }

  async open(
    window: BrowserWindow,
    sessionId: string,
    url: string,
    audit: ApplicationAuditSink
  ): Promise<OpenedPage> {
    if (!isAllowedApplicationUrl(url, { allowLoopbackHttp: !app.isPackaged })) {
      throw new Error('Application pages must use a public https address')
    }

    this.close()

    const partition = session.fromPartition(APPLICATION_PARTITION)
    denyPermissions(partition)

    const view = new WebContentsView({
      webPreferences: {
        session: partition,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        spellcheck: false,
        disableDialogs: true,
        webviewTag: false,
        devTools: !app.isPackaged
      }
    })

    view.setBackgroundColor('#ffffff')
    view.setVisible(false)
    view.setBounds({ x: 0, y: 0, width: 0, height: 0 })
    window.contentView.addChildView(view)

    const cleanupHandlers: (() => void)[] = []
    const active: ActiveView = {
      sessionId,
      window,
      view,
      audit,
      pageTitle: null,
      cleanup: () => {
        for (const remove of cleanupHandlers) remove()
        cleanupHandlers.length = 0
      }
    }
    this.active = active

    const contents = view.webContents
    const sender = contents

    contents.setWindowOpenHandler(({ url: target }) => {
      audit('window_blocked', { url: target })
      return { action: 'deny' }
    })

    const guard = (event: Electron.Event, target: string): void => {
      if (isAllowedApplicationUrl(target, { allowLoopbackHttp: !app.isPackaged })) return
      event.preventDefault()
      audit('navigation_blocked', { url: target })
    }

    const onWillNavigate = (event: Electron.Event, target: string): void => {
      guard(event, target)
    }
    const onWillRedirect = (event: Electron.Event, target: string): void => {
      guard(event, target)
    }
    const onAttachWebview = (event: Electron.Event): void => {
      event.preventDefault()
      audit('navigation_blocked', { reason: 'webview attachment blocked' })
    }
    const onNavigate = (_event: Electron.Event, target: string): void => {
      active.pageTitle = sender.getTitle() || active.pageTitle
      audit('navigation', { url: target })
    }
    const onTitle = (_event: Electron.Event, title: string): void => {
      active.pageTitle = title
    }
    const onDownload = (event: Electron.Event): void => {
      event.preventDefault()
      audit('download_blocked', { reason: 'Downloads are disabled inside Application Assist' })
    }

    sender.on('will-navigate', onWillNavigate)
    sender.on('will-redirect', onWillRedirect)
    sender.on('will-attach-webview', onAttachWebview)
    sender.on('did-navigate', onNavigate)
    sender.on('did-navigate-in-page', onNavigate)
    sender.on('page-title-updated', onTitle)
    partition.on('will-download', onDownload)
    cleanupHandlers.push(() => {
      if (!sender.isDestroyed()) {
        sender.removeListener('will-navigate', onWillNavigate)
        sender.removeListener('will-redirect', onWillRedirect)
        sender.removeListener('will-attach-webview', onAttachWebview)
        sender.removeListener('did-navigate', onNavigate)
        sender.removeListener('did-navigate-in-page', onNavigate)
        sender.removeListener('page-title-updated', onTitle)
      }
      partition.removeListener('will-download', onDownload)
    })

    try {
      contents.debugger.attach('1.3')
    } catch {
      this.close()
      throw new Error('Could not attach the accessibility inspector to the application page')
    }

    try {
      await this.load(contents, url)
    } catch (cause) {
      this.close()
      throw cause
    }

    active.pageTitle = contents.getTitle() || null
    return { url: contents.getURL(), title: active.pageTitle }
  }

  private load(contents: Electron.WebContents, url: string): Promise<void> {
    return new Promise((resolve, reject) => {
      let settled = false
      const finish = (error?: Error): void => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        contents.removeListener('did-finish-load', onFinish)
        contents.removeListener('did-fail-load', onFail)
        contents.removeListener('render-process-gone', onGone)
        if (error) reject(error)
        else resolve()
      }
      const onFinish = (): void => finish()
      const onFail = (
        _event: Electron.Event,
        code: number,
        description: string,
        validatedUrl: string,
        isMainFrame: boolean
      ): void => {
        if (!isMainFrame || code === -3) return
        finish(new Error(`The application page failed to load: ${description} (${validatedUrl})`))
      }
      const onGone = (): void => finish(new Error('The application page crashed'))
      const timer = setTimeout(
        () => finish(new Error('The application page did not finish loading in time')),
        LOAD_TIMEOUT_MS
      )

      contents.once('did-finish-load', onFinish)
      contents.on('did-fail-load', onFail)
      contents.on('render-process-gone', onGone)
      void contents.loadURL(url).catch((cause: unknown) => {
        finish(cause instanceof Error ? cause : new Error(String(cause)))
      })
    })
  }

  setBounds(
    sessionId: string,
    bounds: { x: number; y: number; width: number; height: number } | null
  ): boolean {
    const active = this.active
    if (!active || active.sessionId !== sessionId || active.view.webContents.isDestroyed()) {
      return false
    }
    if (!bounds) {
      active.view.setVisible(false)
      return false
    }

    const content = active.window.getContentBounds()
    const clamped = clampApplicationBounds(bounds, {
      width: content.width,
      height: content.height
    })
    if (!clamped) {
      active.view.setVisible(false)
      return false
    }

    active.view.setBounds(clamped)
    active.view.setVisible(true)
    return true
  }

  hide(sessionId: string): void {
    if (this.active?.sessionId !== sessionId) return
    this.active.view.setVisible(false)
  }

  async snapshot(sessionId: string): Promise<{
    fields: ApplicationFormField[]
    warnings: string[]
    url: string
    title: string | null
  }> {
    const active = this.requireActive(sessionId)
    const snapshot = await readApplicationForm(active.view.webContents.debugger)
    active.pageTitle = active.view.webContents.getTitle() || active.pageTitle
    return {
      fields: snapshot.fields,
      warnings: snapshot.warnings,
      url: active.view.webContents.getURL(),
      title: active.pageTitle
    }
  }

  async fill(sessionId: string, targets: readonly FillTarget[]): Promise<FillOutcome[]> {
    const active = this.requireActive(sessionId)
    const results: FillOutcome[] = []
    for (const target of targets) {
      results.push(await fillApplicationField(active.view.webContents.debugger, target))
    }
    return results
  }

  close(): void {
    const active = this.active
    if (!active) return
    this.active = null
    active.cleanup()
    try {
      if (!active.view.webContents.isDestroyed()) {
        if (active.view.webContents.debugger.isAttached()) {
          active.view.webContents.debugger.detach()
        }
        active.window.contentView.removeChildView(active.view)
        active.view.webContents.close()
      }
    } catch {
      // The window may already be tearing down.
    }
  }

  private requireActive(sessionId: string): ActiveView {
    const active = this.active
    if (!active || active.sessionId !== sessionId) {
      throw new Error('This application page is no longer open. Open the form again from Jobs.')
    }
    if (active.view.webContents.isDestroyed()) {
      throw new Error('The application page has closed')
    }
    return active
  }
}

let manager: ApplicationViewManager | null = null

export function applicationViews(): ApplicationViewManager {
  manager ??= new ApplicationViewManager()
  return manager
}

export function closeApplicationViews(): void {
  manager?.close()
}
