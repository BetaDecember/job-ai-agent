import { app, BrowserWindow, session, shell } from 'electron'
import { chmodSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { safeExternalUrl } from '@job-ai/core'
import { databaseFilePath, initDatabase, shutdownDatabase } from './db'
import { registerIpcHandlers } from './ipc'
import { closeApplicationViews } from './application-view'
import { applyDevCsp, denyPermissions, registerAppScheme, serveRenderer } from './security'

// Every file the app creates, including the database, WAL and resume copies,
// is private to the current user unless a library explicitly widens it.
process.umask(0o077)

const devServerUrl = app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL']
const isDev = Boolean(devServerUrl)

registerAppScheme()
app.setName('Job AI Agent')

const userDataOverride = !app.isPackaged ? process.env['JOB_AI_USER_DATA'] : undefined
if (userDataOverride) app.setPath('userData', resolve(userDataOverride))

let mainWindow: BrowserWindow | null = null

function sameOrigin(current: string, next: string): boolean {
  try {
    return new URL(current).origin === new URL(next).origin
  } catch {
    return false
  }
}

/** The app owns these directories; nobody else needs to read them. */
function hardenStorage(): void {
  const userData = app.getPath('userData')
  for (const directory of [userData, join(userData, 'resumes')]) {
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    try {
      chmodSync(directory, 0o700)
    } catch {
      // Best effort: a read-only or managed directory may refuse chmod.
    }
  }
}

function createWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 1024,
    minHeight: 700,
    show: false,
    backgroundColor: '#09090b',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 18 },
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
      safeDialogs: true,
      safeDialogsMessage: 'This page tried to open a dialog. Job AI Agent keeps them closed.',
      webviewTag: false,
      devTools: !app.isPackaged
    }
  })

  window.once('ready-to-show', () => window.show())

  window.on('closed', () => closeApplicationViews())

  window.webContents.on('did-finish-load', () => {
    console.log('[startup] renderer loaded')
  })

  if (!app.isPackaged) {
    window.webContents.on('console-message', (event) => {
      if (event.level === 'error' || event.level === 'warning') {
        console.log(`[renderer:${event.level}] ${event.message}`)
      }
    })
  }

  window.webContents.setWindowOpenHandler(({ url }) => {
    const external = safeExternalUrl(url)
    if (external) void shell.openExternal(external)
    return { action: 'deny' }
  })

  window.webContents.on('will-navigate', (event, url) => {
    if (!sameOrigin(window.webContents.getURL(), url)) {
      event.preventDefault()
      const external = safeExternalUrl(url)
      if (external) void shell.openExternal(external)
    }
  })

  // Server-side redirects are a second navigation path and need the same gate.
  window.webContents.on('will-redirect', (event, url) => {
    if (!sameOrigin(window.webContents.getURL(), url)) {
      event.preventDefault()
      const external = safeExternalUrl(url)
      if (external) void shell.openExternal(external)
    }
  })

  window.webContents.on('will-attach-webview', (event) => {
    event.preventDefault()
  })

  if (devServerUrl) {
    void window.loadURL(devServerUrl)
  } else {
    void window.loadURL('app://bundle/index.html')
  }

  return window
}

const hasLock = app.requestSingleInstanceLock()

if (!hasLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  })

  app.whenReady().then(() => {
    hardenStorage()
    const started = initDatabase()
    console.log(`[startup] database ready at ${started.path} (${started.migrations} migrations)`)

    if (isDev) applyDevCsp(session.defaultSession)
    denyPermissions(session.defaultSession)
    if (!devServerUrl) serveRenderer(join(__dirname, '../renderer'))

    registerIpcHandlers()

    mainWindow = createWindow()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) mainWindow = createWindow()
    })
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })

  app.on('before-quit', () => {
    closeApplicationViews()
    console.log(`[shutdown] closing database at ${databaseFilePath()}`)
    shutdownDatabase()
  })
}
