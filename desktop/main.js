import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, nativeImage, nativeTheme, Notification, powerMonitor, safeStorage, screen, session, shell, systemPreferences, Tray } from 'electron'
import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { hostname, release } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import QRCode from 'qrcode'
import { cleanItem, endSession, markSession, MINUTE, newSession, observe, sessionItems } from '../core/session.js'
import { edit, expire, merge, outgoing, remove, visible } from '../core/marks.js'
import { linkText, makeSyncHandler, newKey } from '../core/link.js'
import { keyFrom, MIN_PASSWORD, openBackup, restoreMarks, sealBackup } from '../core/backup.js'
import { cloudFolders } from './places.js'
import { isIgnored, isRunnable } from '../core/util.js'
import { startCapture } from './capture/index.js'
import { localAddresses, PHONE_PORT, startBrowserServer, startPhoneServer } from './servers.js'
import { Store } from './store.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const isMac = process.platform === 'darwin'
const isWindows = process.platform === 'win32'
// Windows 11 22H2 and later can draw the desktop's material behind the window.
const material = isMac || (isWindows && Number(release().split('.')[2]) >= 22621)
const page = join(root, 'dist', 'ui', 'index.html')

const defaults = {
  started: false, paused: false, gapMinutes: 30, keepDays: 30, greet: true, openAtLogin: true, theme: 'system',
  shortcut: 'CommandOrControl+Alt+L',
  ignoreSites: ['bank', 'bkash.com', 'nagad.com.bd', 'paypal.com', 'accounts.google.com', 'login.', 'signin.'],
  ignorePaths: ['1password', 'bitwarden', 'keepass'],
  resumedAt: 0
}

let store, data, win, quick, tray, stopCapture, phoneServer, browserProblem = false, shortcutProblem = false, saveProblem = false, lastRemoved = null, quitting = false
const tabsByClient = new Map()

app.setAppUserModelId('com.atikbinmasud.leftmark')
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => showWindow())
  app.whenReady().then(begin)
}

async function begin() {
  store = new Store(app.getPath('userData'), safeStorage)
  // No spelling dictionaries: Electron would download them.
  session.defaultSession.setSpellCheckerLanguages([])
  session.defaultSession.setSpellCheckerEnabled(false)
  if (process.platform === 'linux') safeStorage.setUsePlainTextEncryption(true) // Development only.
  let loaded
  try { loaded = await store.load() } catch {
    dialog.showErrorBox('Leftmark cannot open its data', `${isMac ? 'The Keychain' : 'Windows'} did not provide the key that protects it. Nothing was changed. Open Leftmark again, and allow access if you are asked.`)
    return app.exit(1)
  }
  data = {
    device: loaded?.device || hostname().replace(/\.local$/, '').slice(0, 40) + '#' + randomBytes(3).toString('hex'),
    marks: loaded?.marks || [], session: loaded?.session || null, clients: loaded?.clients || [],
    linkKey: loaded?.linkKey || null, lastSync: loaded?.lastSync || 0, backup: loaded?.backup || null,
    settings: { ...defaults, ...loaded?.settings }
  }
  data.marks = expire(data.marks, Date.now(), data.settings.keepDays)
  nativeTheme.themeSource = data.settings.theme

  app.setAboutPanelOptions({ applicationName: 'Leftmark', copyright: 'Designed and made by Atik Bin Masud\n© 2026 Atik Bin Masud' })
  buildMenu()
  makeTray()
  makeWindow()
  ipcMain.handle('leftmark', (event, name, ...args) => {
    const from = event.senderFrame
    if (!from || from.parent || !from.url.startsWith(pathToFileURL(page).href) || !Object.hasOwn(actions, name)) throw new Error('Not allowed')
    return actions[name](...args)
  })
  if (!process.argv.includes('--hidden') || !data.settings.started) win.once('ready-to-show', () => win.show())

  try {
    await startBrowserServer({
      getClients: () => data.clients,
      addClient: client => { data.clients.push(client); save(); changed() },
      approve: approveBrowser,
      onTabs: (client, tabs) => {
        const isNew = !tabsByClient.has(client.hash)
        tabsByClient.set(client.hash, { tabs, at: Date.now() })
        if (isNew) changed()
      }
    })
  } catch { browserProblem = true }
  if (data.linkKey) await openPhoneServer().catch(() => {})
  if (data.settings.started) run()
}

/* ---------- Remembering ---------- */

let latest = []
let chosenBackup = ''

function run() {
  registerShortcut()
  if (stopCapture || data.settings.paused) return
  latest = []
  stopCapture = startCapture({
    // Includes documents opened just before Leftmark did, but nothing from a pause.
    since: Math.max(Date.now() - 30 * MINUTE, data.settings.resumedAt),
    onItems: items => {
      latest = items
      tick()
    }
  })
  tick()
}

function pause() {
  stopCapture?.()
  stopCapture = null
  latest = []
}

function tick() {
  if (!data.settings.started || data.settings.paused) return
  const now = Date.now()
  // Only time spent at the computer counts.
  if (powerMonitor.getSystemIdleTime() > 60 && data.session) return
  const gap = data.settings.gapMinutes * MINUTE
  if (data.session && now - data.session.lastActive > gap) finishSession()
  data.session ||= newSession(now)
  const items = [...latest]
  for (const { tabs, at } of tabsByClient.values()) if (now - at < 3 * MINUTE) items.push(...tabs.map(tab => ({ ...tab, at })))
  observe(data.session, items, now, ignoring())
  save()
  changed()
}
setInterval(() => { if (data) { tick(); if (data.backup && Date.now() - data.backup.tried > 60 * MINUTE) backUp() } }, 15_000).unref()

function finishSession() {
  const mark = endSession(data.session, data.device)
  if (mark) data.marks.push(mark)
  data.session = null
  data.marks = expire(data.marks, Date.now(), data.settings.keepDays)
  const last = visible(data.marks).find(m => !m.done)
  if (last) greet(last)
}

function greet(mark) {
  if (!data.settings.greet || !Notification.isSupported()) return
  const note = new Notification({ title: 'Pick up where you left off', body: mark.note ? `${mark.title}\nNext: ${mark.note}` : mark.title, silent: true })
  note.on('click', () => showWindow({ select: mark.id }))
  note.show()
}

const ignoring = () => ({ sites: data.settings.ignoreSites, paths: data.settings.ignorePaths })

function save() {
  try { store.save({ version: 1, ...data }); saveProblem = false } catch { saveProblem = true }
}
function changed() { win?.webContents.send('changed') }

/* ---------- What the window can ask for ---------- */

const actions = {
  getState() {
    const now = Date.now()
    return {
      platform: process.platform, material, version: app.getVersion(), device: data.device,
      marks: visible(data.marks),
      live: data.session ? { startedAt: data.session.startedAt, items: sessionItems(data.session) } : { startedAt: now, items: [] },
      settings: data.settings,
      status: {
        browsers: data.clients.map(client => ({ name: client.name, active: now - (tabsByClient.get(client.hash)?.at || 0) < 3 * MINUTE })),
        browserProblem, shortcutProblem, saveProblem,
        needsAccess: isMac && !systemPreferences.isTrustedAccessibilityClient(false),
        phoneLink: !!data.linkKey, phoneLinkOpen: !!phoneServer, lastSync: data.lastSync,
        backup: data.backup && { place: data.backup.place, folder: data.backup.folder, savedAt: data.backup.savedAt, problem: data.backup.problem }
      }
    }
  },
  markNow({ title, note } = {}) {
    tick()
    data.session ||= newSession(Date.now())
    const mark = markSession(data.session, { title: String(title || ''), note: String(note || ''), now: Date.now(), device: data.device })
    data.marks.push(mark)
    save(); changed()
    return mark.id
  },
  dropLive(itemId) {
    for (const [key, item] of Object.entries(data.session?.items || {})) if (item.id === itemId) delete data.session.items[key]
    save(); changed()
  },
  edit(id, patch) {
    edit(data.marks, id, patch || {}, Date.now())
    save(); changed()
  },
  remove(id) {
    lastRemoved = structuredClone(data.marks.find(mark => mark.id === id))
    remove(data.marks, id, Date.now())
    save(); changed()
  },
  restore() {
    const index = data.marks.findIndex(mark => mark.id === lastRemoved?.id)
    if (index < 0) return
    data.marks[index] = { ...lastRemoved, updatedAt: Date.now() + 1 }
    lastRemoved = null
    save(); changed()
  },
  async pickUp(id, itemIds) {
    const mark = data.marks.find(m => m.id === id && !m.deleted)
    if (!mark) return { opened: 0, failed: [] }
    const failed = []
    let opened = 0
    for (const item of mark.items.filter(i => itemIds.includes(i.id))) {
      const problem = await open(item)
      if (problem) failed.push({ id: item.id, title: item.title, problem })
      else opened++
      await new Promise(resolve => setTimeout(resolve, 150))
    }
    return { opened, failed }
  },
  setSettings(patch) {
    const settings = data.settings
    const number = (value, low, high) => Number.isFinite(value) && value >= low && value <= high
    if (number(patch.gapMinutes, 5, 240)) settings.gapMinutes = patch.gapMinutes
    if (number(patch.keepDays, 1, 3650)) settings.keepDays = patch.keepDays
    if (typeof patch.greet === 'boolean') settings.greet = patch.greet
    if (['system', 'light', 'dark'].includes(patch.theme)) nativeTheme.themeSource = settings.theme = patch.theme
    for (const name of ['ignoreSites', 'ignorePaths']) if (Array.isArray(patch[name])) {
      settings[name] = patch[name].map(word => String(word).trim().slice(0, 80)).filter(word => word.length > 1).slice(0, 200)
      // Applies to the current session straight away.
      for (const [key, item] of Object.entries(data.session?.items || {})) if (isIgnored(item, ignoring())) delete data.session.items[key]
    }
    if (typeof patch.openAtLogin === 'boolean') { settings.openAtLogin = patch.openAtLogin; applyLogin() }
    if (typeof patch.paused === 'boolean' && patch.paused !== settings.paused) {
      settings.paused = patch.paused
      if (patch.paused) pause()
      else { settings.resumedAt = Date.now(); run() }
      updateTray()
    }
    save(); changed()
  },
  start({ openAtLogin }) {
    Object.assign(data.settings, { started: true, openAtLogin: !!openAtLogin, resumedAt: Date.now() })
    applyLogin(); save(); run(); updateTray(); changed()
  },
  askAccess() { if (isMac) systemPreferences.isTrustedAccessibilityClient(true) },
  showExtension() { return shell.openPath(app.isPackaged ? join(process.resourcesPath, 'extension') : join(root, 'extension')) },
  forgetBrowsers() { data.clients = []; tabsByClient.clear(); save(); changed() },
  async phoneLink(on) {
    if (on === false) {
      data.linkKey = null
      phoneServer?.close(); phoneServer?.closeAllConnections(); phoneServer = null
      save(); changed()
      return null
    }
    data.linkKey ||= newKey()
    save()
    await openPhoneServer()
    const hosts = localAddresses()
    changed()
    if (!hosts.length) return { error: 'This computer is not on a home network. Connect it to Wi-Fi and try again.' }
    const text = linkText({ hosts, port: PHONE_PORT, key: data.linkKey, name: data.device.split('#')[0] })
    return { text, svg: await QRCode.toString(text, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' }) }
  },
  cloudFolders,
  async setBackup(place, password) {
    if (!place) { data.backup = null; save(); changed(); return '' }
    if (String(password).length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters.`
    let folder = (await cloudFolders())[place]
    if (place === 'folder') folder = (await dialog.showOpenDialog(win, { title: 'Choose where to keep the backup', properties: ['openDirectory', 'createDirectory'] })).filePaths[0]
    if (!folder) return place === 'folder' ? 'No folder was chosen.' : 'The folder is not available right now.'
    data.backup = { place, folder: join(folder, 'Leftmark'), ...await keyFrom(String(password)), savedAt: 0, tried: 0, problem: false }
    await backUp()
    return data.backup.problem ? 'The backup could not be written there.' : ''
  },
  backUpNow: () => backUp(),
  async chooseBackup() {
    const { filePaths } = await dialog.showOpenDialog(win, {
      title: 'Choose a Leftmark backup', defaultPath: data.backup?.folder, properties: ['openFile'], filters: [{ name: 'Leftmark backup', extensions: ['leftmark'] }]
    })
    if (!filePaths[0]) return ''
    try { chosenBackup = statSync(filePaths[0]).size < 200_000_000 ? readFileSync(filePaths[0], 'utf8') : '' } catch { chosenBackup = '' }
    return basename(filePaths[0])
  },
  async restoreBackup(password) {
    try {
      const saved = await openBackup(chosenBackup, String(password))
      const { marks, restored } = restoreMarks(data.marks, saved.marks, Date.now())
      // The same computer after a fresh install: its files are its own again.
      if (saved.device?.split('#')[0] === data.device.split('#')[0] && saved.device !== data.device) {
        for (const mark of marks) if (mark.device === data.device) mark.device = saved.device
        data.device = saved.device
      }
      data.marks = marks
      for (const name of ['ignoreSites', 'ignorePaths']) data.settings[name] = [...new Set([...data.settings[name], ...(saved.settings?.[name] || []).map(String)])].slice(0, 200)
      chosenBackup = ''
      save(); changed()
      return { restored }
    } catch (error) { return { problem: error.message === 'wrong-password' ? 'That password does not open this backup.' : 'This file is not a Leftmark backup.' } }
  },
  async eraseAll() {
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning', buttons: ['Cancel', 'Erase everything'], defaultId: 0, cancelId: 0,
      message: 'Erase everything Leftmark remembers?', detail: 'All marks, settings and links on this computer are deleted. Backups you saved elsewhere stay. This cannot be undone.'
    })
    if (response !== 1) return
    pause()
    await actions.phoneLink(false)
    globalShortcut.unregisterAll()
    await store.erase()
    Object.assign(data, { marks: [], session: null, clients: [], linkKey: null, lastSync: 0, backup: null, settings: { ...defaults } })
    tabsByClient.clear()
    app.setLoginItemSettings({ openAtLogin: false })
    updateTray(); changed()
  },
  openAuthor: () => shell.openExternal('https://github.com/atikbinmasud'),
  closeQuick() { quick?.hide() }
}

/** Writes the sealed backup next to the old one first, so a good copy always exists. */
async function backUp() {
  const backup = data.backup
  if (!backup) return
  backup.tried = Date.now()
  try {
    const text = await sealBackup(backup, { device: data.device, marks: data.marks, settings: data.settings, now: Date.now() })
    mkdirSync(backup.folder, { recursive: true })
    const file = join(backup.folder, `${data.device.replace(/[^\p{L}\p{N} _-]/gu, '-')}.leftmark`)
    writeFileSync(file + '.new', text)
    renameSync(file + '.new', file)
    Object.assign(backup, { savedAt: Date.now(), problem: false })
  } catch { backup.problem = true }
  save(); changed()
}

/** Opens one remembered thing. Returns what went wrong, if anything did. */
async function open(item) {
  if (!cleanItem(item)) return 'This cannot be opened safely.'
  if (item.kind === 'tab') {
    try { await shell.openExternal(item.target); return '' } catch { return 'Your browser did not open it.' }
  }
  if (item.device && item.device !== data.device) return `This is on ${item.device.split('#')[0]}.`
  let found
  try { found = statSync(item.target) } catch { return 'It was moved, renamed or deleted.' }
  const right = item.kind === 'file' ? found.isFile() && !isRunnable(item.target)
    : item.kind === 'folder' ? found.isDirectory() && !/\.app$/i.test(item.target)
      : isMac ? /\.app$/i.test(item.target) : /\.exe$/i.test(item.target)
  if (!right) return 'This cannot be opened safely.'
  return await shell.openPath(item.target) ? 'No app could open it.' : ''
}

async function approveBrowser({ code, browser }) {
  showWindow()
  const { response } = await dialog.showMessageBox(win, {
    type: 'question', buttons: ['Do not connect', 'Connect'], defaultId: 0, cancelId: 0,
    message: `Connect ${browser}?`,
    detail: `Leftmark will remember which tabs are open, never private ones.\n\nConnect only if the extension shows this code: ${code}`
  })
  return response === 1
}

async function openPhoneServer() {
  phoneServer ||= await startPhoneServer(makeSyncHandler(() => data.linkKey, request => {
    const now = Date.now()
    const joined = merge(data.marks, request.marks, now, data.device)
    data.marks = joined.marks
    data.lastSync = now
    save(); changed()
    return { marks: outgoing(data.marks), device: data.device }
  }))
}

/* ---------- Windows, tray and shortcut ---------- */

function secure(window) {
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', event => event.preventDefault())
  window.webContents.session.setPermissionRequestHandler((_contents, _permission, done) => done(false))
}
const webPreferences = { preload: join(root, 'desktop', 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false }

function overlay() {
  return { color: '#00000000', symbolColor: nativeTheme.shouldUseDarkColors ? '#f2f3f5' : '#1b1e23', height: 46 }
}

function makeWindow() {
  win = new BrowserWindow({
    width: 1120, height: 760, minWidth: 720, minHeight: 520, show: false, title: 'Leftmark',
    icon: join(root, 'assets', 'icon.png'),
    titleBarStyle: isMac ? 'hiddenInset' : 'hidden',
    ...(isMac ? { trafficLightPosition: { x: 22, y: 22 }, vibrancy: 'sidebar', visualEffectState: 'followWindow' } : { titleBarOverlay: overlay() }),
    ...(isWindows && material ? { backgroundMaterial: 'mica' } : {}),
    backgroundColor: material ? '#00000000' : nativeTheme.shouldUseDarkColors ? '#1a1c20' : '#e9ebef',
    webPreferences
  })
  secure(win)
  win.loadFile(page)
  win.on('close', event => {
    if (quitting || !data.settings.started) return
    event.preventDefault()
    win.hide()
  })
  win.on('closed', () => { win = null; if (!quitting && !data.settings.started) app.quit() })
  nativeTheme.on('updated', () => { if (!isMac && win) win.setTitleBarOverlay(overlay()) })
}

function showWindow(command) {
  if (!win) makeWindow()
  if (win.isMinimized()) win.restore()
  win.show(); win.focus()
  if (command) win.webContents.send('command', command)
}

/** The small bar that appears over whatever you are doing. */
function showQuick() {
  if (!data.settings.started) return showWindow()
  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
  const width = Math.min(620, area.width - 40), height = 132
  if (!quick) {
    quick = new BrowserWindow({
      width, height, show: false, frame: false, transparent: true, resizable: false, maximizable: false, fullscreenable: false,
      skipTaskbar: true, alwaysOnTop: true, hasShadow: false, webPreferences
    })
    secure(quick)
    quick.loadFile(page, { query: { quick: '1' } })
    quick.on('blur', () => quick?.hide())
    quick.on('closed', () => { quick = null })
  }
  quick.setBounds({ x: Math.round(area.x + (area.width - width) / 2), y: area.y + area.height - height - 24, width, height })
  const reveal = () => { quick.show(); quick.focus(); quick.webContents.send('command', { quick: true }) }
  quick.webContents.isLoading() ? quick.webContents.once('did-finish-load', reveal) : reveal()
}

function registerShortcut() {
  globalShortcut.unregisterAll()
  shortcutProblem = !globalShortcut.register(data.settings.shortcut, () => quick?.isVisible() ? quick.hide() : showQuick())
}

function applyLogin() {
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: data.settings.openAtLogin, args: ['--hidden'] })
}

function makeTray() {
  const image = nativeImage.createFromPath(join(root, 'assets', isMac ? 'trayTemplate.png' : 'tray.png'))
  tray = new Tray(image)
  tray.setToolTip('Leftmark')
  if (!isMac) tray.on('click', () => showWindow())
  updateTray()
}

function updateTray() {
  const { started, paused } = data.settings
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Leftmark', click: () => showWindow() },
    { label: 'Mark my place', enabled: started, click: () => showQuick() },
    { label: 'Pause remembering', type: 'checkbox', checked: paused, enabled: started, click: () => actions.setSettings({ paused: !paused }) },
    { type: 'separator' },
    { label: 'Quit Leftmark', click: () => app.quit() }
  ]))
}

function buildMenu() {
  Menu.setApplicationMenu(isMac ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]) : null)
}

app.on('activate', () => showWindow())
app.on('before-quit', () => { quitting = true; stopCapture?.(); if (data) save() })
app.on('will-quit', () => globalShortcut.unregisterAll())
app.on('window-all-closed', () => {})
