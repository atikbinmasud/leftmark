import { search } from '../core/search.js'
import { extension, host } from '../core/util.js'
import { h, icon, ribbon } from './dom.js'
import { ago, dayName, span } from './when.js'

const api = window.leftmark
const root = document.getElementById('app')
const toastBox = document.getElementById('toast')
const isQuick = new URLSearchParams(location.search).has('quick')

let state = null
let view = null            // 'live', 'settings' or the id of a mark
let query = ''
let draft = ''             // the next step being written in the bar
let link = null            // what the QR code shows
const choices = new Map()  // mark id -> Map(item id -> picked by hand)
let phone = false
let clouds = null         // which cloud folders this computer has
let asking = null         // the password form under Backup

const NAMES = { tab: ['tab', 'tabs'], file: ['file', 'files'], folder: ['folder', 'folders'], app: ['app', 'apps'] }
const count = (number, [one, many]) => `${number} ${number === 1 ? one : many}`
const deviceName = device => (device || '').split('#')[0]

function summary(items, isMark) {
  if (isMark && !items.length) return 'Just a note'
  const parts = Object.keys(NAMES).map(kind => [items.filter(i => i.kind === kind && !i.closed).length, NAMES[kind]])
    .filter(([number, name]) => number && !(name[0] === 'app' && items.some(i => i.kind !== 'app' && !i.closed)))
    .map(([number, name]) => count(number, name))
  return parts.join(', ') || 'Nothing open'
}

/* ---------- Refreshing without disturbing what is being typed ---------- */

let waiting = false
async function refresh(force = false) {
  state = await api.getState()
  phone = state.platform === 'android'
  document.body.className = [state.platform, phone ? 'phone' : '', state.material && !isQuick ? 'material' : '', isQuick ? 'quick' : ''].join(' ').trim()
  document.documentElement.style.colorScheme = state.settings.theme === 'system' ? 'light dark' : state.settings.theme
  if (view === null && !phone) {
    const last = state.marks.find(mark => !mark.done)
    // Coming back after a break shows the last mark; otherwise, what is open now.
    view = last && !state.live.items.length ? last.id : 'live'
  }
  if (view && view !== 'live' && view !== 'settings' && !state.marks.some(mark => mark.id === view)) view = phone ? null : 'live'
  const typing = document.activeElement?.matches?.('textarea, input:not([type=checkbox])')
  if (typing && !force) { waiting = true; drawList(); return }
  draw()
}
document.addEventListener('focusout', () => { if (waiting) setTimeout(() => { if (!document.activeElement?.matches?.('textarea, input:not([type=checkbox])')) draw() }) })

function draw() {
  waiting = false
  if (isQuick) return drawQuick()
  if (!state.settings.started) return root.replaceChildren(firstRun())
  const scroll = root.querySelector('.scroll')
  const keep = scroll && scroll.dataset.view === String(view) ? scroll.scrollTop : 0
  const listTop = root.querySelector('.list')?.scrollTop || 0
  const wide = !phone
  root.replaceChildren(h('div.frame', side(), (wide || view) && h('main.sheet', wide && h('div.grip.drag'), page(), phone && backButton()), phone && !view && composer()))
  const next = root.querySelector('.scroll')
  if (next) { next.dataset.view = view; next.scrollTop = keep }
  const list = root.querySelector('.list')
  if (list) list.scrollTop = listTop
}

function go(to) {
  // Only phones stack pages, so that the system's back gesture works.
  if (phone && to && !view) history.pushState({}, '')
  view = to
  link = asking = null
  if (to === 'settings' && !phone) api.cloudFolders().then(found => { clouds = found; if (view === 'settings') refresh() })
  draw()
}
window.addEventListener('popstate', () => { if (phone && view) { view = null; link = null; draw() } })
const backButton = () => h('button.back.icon.glass', { type: 'button', 'aria-label': 'Close', onclick: () => history.back() }, icon('close'))

/* ---------- Sidebar ---------- */

function side() {
  return h('nav.side.drag', { 'aria-label': 'Marks', inert: phone && !!view },
    phone && h('h1', 'Leftmark', h('button.icon', { type: 'button', 'aria-label': 'Settings', onclick: () => go('settings') }, icon('settings', 24))),
    h('label.search', icon('search', 17), h('input', {
      type: 'search', value: query, placeholder: 'Search, or “last Wednesday”', 'aria-label': 'Search your marks', id: 'search',
      oninput: event => { query = event.target.value; drawList() }
    })),
    h('div.list', rows()),
    !phone && h('div.foot',
      h('button', { type: 'button', 'aria-current': view === 'settings', onclick: () => go('settings') }, icon('settings', 18), 'Settings'),
      h('button.icon', {
        type: 'button', title: state.settings.paused ? 'Start remembering again' : 'Pause remembering', 'aria-label': state.settings.paused ? 'Start remembering again' : 'Pause remembering',
        onclick: () => api.setSettings({ paused: !state.settings.paused })
      }, icon(state.settings.paused ? 'play' : 'pause', 18))))
}
function drawList() { root.querySelector('.list')?.replaceChildren(...rows()) }

function rows() {
  const out = []
  if (!query.trim()) {
    const { items } = state.live
    if (!phone || items.length) out.push(h('button.row.live', { type: 'button', 'aria-current': view === 'live', onclick: () => go('live') },
      h('b', phone ? 'Not marked yet' : state.settings.paused ? 'Paused' : 'Right now'), h('span', state.settings.paused && !phone ? 'Nothing is being remembered' : phone ? count(items.length, ['link', 'links']) : summary(items))))
  }
  const found = search(state.marks, query, Date.now())
  let day = ''
  for (const mark of found) {
    const name = query.trim() ? '' : dayName(mark.at)
    if (name && name !== day) out.push(h('h2', day = name))
    out.push(h('button.row', { type: 'button', class: [mark.done ? 'done' : '', !mark.auto && !mark.done ? 'kept' : ''].join(' '), 'aria-current': view === mark.id, onclick: () => go(mark.id) },
      h('b', mark.title), h('span', query.trim() ? `${dayName(mark.at)}, ${summary(mark.items, true)}` : mark.note || summary(mark.items, true))))
  }
  if (!found.length) out.push(h('p.none', query.trim() ? 'No marks match. Try a file name, a website or a day, such as “pdf yesterday”.'
    : phone ? 'Share a link to Leftmark from any app, or link your computer in Settings to see its marks here.'
      : 'Marks appear here when you mark your place, and by themselves after a break.'))
  return out
}

/* ---------- Pages ---------- */

function page() {
  if (view === 'settings') return settings()
  if (view === 'live') return [livePage(), composer()]
  const mark = state.marks.find(m => m.id === view)
  return mark ? [markPage(mark), actionBar(mark)] : livePage()
}

function livePage() {
  const { items, startedAt } = state.live
  const { status, settings: options } = state
  return h('div.scroll', h('div.column',
    h('header.head', ribbon('live'), h('h1', phone ? 'Not marked yet' : options.paused ? 'Paused' : 'Right now'),
      h('p.meta', phone ? 'Links you shared to Leftmark since your last mark' : options.paused ? 'Leftmark is not remembering anything' : `Since ${span(startedAt, startedAt).replace('Today at ', '')}`)),
    options.paused && !phone && hint('Remembering is paused', 'Nothing you open is kept until you turn it back on.', 'Start again', () => api.setSettings({ paused: false })),
    status.saveProblem && h('section.hint', h('div', h('b', 'New marks are not being saved'), h('p', 'Check that this computer has free disk space.'))),
    status.needsAccess && hint('Let Leftmark see open documents', 'In System Settings, turn on Leftmark under Privacy & Security, Accessibility.', 'Open settings', () => api.askAccess()),
    !phone && !status.browsers.length && hint('Bring back browser tabs too', 'Add the Leftmark extension to Chrome, Edge or Brave. It takes a minute.', 'Show me how', () => go('settings')),
    items.length ? groups(items, item => h('button.icon', { type: 'button', title: 'Forget this', 'aria-label': `Forget ${item.title}`, onclick: () => api.dropLive(item.id) }, icon('close', 17)))
      : !options.paused && h('p.meta', phone ? 'Nothing yet.' : 'Open a document or a folder and it shows up here within a few seconds.')))
}

function hint(title, text, action, onclick) {
  return h('section.hint', h('div', h('b', title), h('p', text)), h('button.btn', { type: 'button', onclick }, action))
}

const canOpen = (item, mark) => item.kind === 'tab' || (!phone && (!item.device || item.device === state.device) && (!!item.device || mark.device === state.device || !mark.device))
const isPicked = (item, mark) => canOpen(item, mark) && (choices.get(mark.id)?.get(item.id) ?? (!item.closed && item.kind !== 'app'))

function markPage(mark) {
  const title = h('textarea', {
    rows: 1, value: mark.title, 'aria-label': 'Title', maxLength: 200,
    onkeydown: event => { if (event.key === 'Enter') { event.preventDefault(); event.target.blur() } },
    onchange: event => api.edit(mark.id, { title: event.target.value.replace(/\n/g, ' ') })
  })
  const from = mark.device && mark.device !== state.device ? ` on ${deviceName(mark.device)}` : ''
  return h('div.scroll', h('div.column',
    h('header.head', ribbon(mark.done ? 'done' : ''), title, h('p.meta', span(mark.startedAt || mark.at, mark.at) + from)),
    h('label.next', h('span', 'Next step'), h('textarea', {
      rows: 1, value: mark.note, placeholder: 'What should you do first when you come back?', maxLength: 2000,
      onchange: event => api.edit(mark.id, { note: event.target.value })
    })),
    groups(mark.items, item => h('button.icon', { type: 'button', title: 'Remove from this mark', 'aria-label': `Remove ${item.title}`, onclick: event => { event.preventDefault(); api.edit(mark.id, { removeItem: item.id }) } }, icon('close', 17)), mark)))
}

function groups(items, action, mark) {
  const out = []
  for (const kind of Object.keys(NAMES)) {
    const list = items.filter(item => item.kind === kind && !item.closed)
    if (list.length) out.push(h('section.group', h('h2', NAMES[kind][1][0].toUpperCase() + NAMES[kind][1].slice(1), h('span', String(list.length))), h('ul', list.map(item => row(item, action, mark)))))
  }
  const closed = items.filter(item => item.closed)
  if (closed.length) out.push(h('details.group', h('summary', 'Closed earlier ', h('span', String(closed.length))), h('ul', closed.map(item => row(item, action, mark)))))
  return out
}

function row(item, action, mark) {
  const place = item.kind === 'tab' ? host(item.target) : item.kind === 'app' ? '' : shorten(item.target)
  const elsewhere = mark && !canOpen(item, mark)
  return h('li', h(mark ? 'label.item' : 'div.item',
    mark && h('input', {
      type: 'checkbox', checked: isPicked(item, mark), disabled: elsewhere, 'aria-label': `Pick up ${item.title}`,
      onchange: event => {
        if (!choices.has(mark.id)) choices.set(mark.id, new Map())
        choices.get(mark.id).set(item.id, event.target.checked)
        root.querySelector('.bar')?.replaceWith(actionBar(mark))
      }
    }),
    tile(item), h('div.words', { title: item.target }, h('b', item.title), (place || elsewhere) && h('span', elsewhere ? `On ${deviceName(item.device || mark.device) || 'your computer'}` : place)), action(item)))
}

function shorten(path) {
  const parts = path.split(/[\\/]/).filter(Boolean)
  return parts.slice(0, -1).slice(-2).join(path.includes('\\') ? ' \\ ' : ' / ') || path
}

function tile(item) {
  if (item.kind === 'folder' || item.kind === 'app') return h('div.tile', icon(item.kind, 17))
  const name = item.kind === 'tab' ? host(item.target) : extension(item.target)
  let sum = 0
  for (const char of name) sum = (sum * 31 + char.charCodeAt(0)) >>> 0
  return h(`div.tile.c${sum % 6}`, { 'aria-hidden': 'true' }, item.kind === 'file' ? icon('file', 16) : (name[0] || '?').toUpperCase())
}

/* ---------- Bars ---------- */

function composer() {
  const nothing = !state.live.items.length
  const submit = async event => {
    event.preventDefault()
    const note = draft
    draft = ''
    document.activeElement?.blur()
    const id = await api.markNow({ note })
    await refresh(true)
    if (phone && !view) history.pushState({}, '')
    view = id
    draw()
    toast('Marked. You can close everything now.')
  }
  return h('form.bar.glass', { onsubmit: submit },
    h('input', { value: draft, placeholder: 'What will you do next?', 'aria-label': 'Next step', maxLength: 500, oninput: event => { draft = event.target.value; const button = event.target.form.querySelector('.main'); button.disabled = nothing && !draft.trim() } }),
    h('button.main', { type: 'submit', disabled: nothing && !draft.trim() }, phone ? 'Mark' : 'Mark my place'))
}

function actionBar(mark) {
  const picked = mark.items.filter(item => isPicked(item, mark))
  return h('div.bar.act.glass',
    h('button.main', {
      type: 'button', disabled: !picked.length,
      onclick: async event => {
        event.currentTarget.disabled = true
        const { opened, failed } = await api.pickUp(mark.id, picked.map(item => item.id))
        draw()
        toast(failed.length ? `Opened ${opened}. ${failed[0].title}: ${failed[0].problem}${failed.length > 1 ? ` ${count(failed.length - 1, ['other', 'others'])} did not open either.` : ''}` : `Opened ${count(opened, ['thing', 'things'])}.`)
      }
    }, picked.length ? `Pick up ${count(picked.length, ['thing', 'things'])}` : 'Nothing to pick up'),
    h('button.plain', { type: 'button', onclick: () => api.edit(mark.id, { done: !mark.done }) }, mark.done ? 'Not done' : 'Done'),
    h('button.icon', {
      type: 'button', title: 'Delete', 'aria-label': 'Delete this mark',
      onclick: async () => {
        await api.remove(mark.id)
        if (phone) history.back(); else view = 'live'
        await refresh(true)
        toast('Mark deleted.', 'Undo', async () => { await api.restore(); if (!phone) view = mark.id; refresh(true) })
      }
    }, icon('trash', 19)))
}

let toastTimer
function toast(text, action, run) {
  clearTimeout(toastTimer)
  toastBox.replaceChildren(h('span', text), action ? h('button', { type: 'button', onclick: () => { toastBox.className = ''; run() } }, action) : '')
  toastBox.className = 'on'
  toastTimer = setTimeout(() => { toastBox.className = '' }, action ? 7000 : 4500)
}

/* ---------- Settings ---------- */

const toggle = (name, title, text) => h('label.set', h('div', h('b', title), text && h('p', text)),
  h('input.switch', { type: 'checkbox', role: 'switch', checked: state.settings[name], onchange: event => api.setSettings({ [name]: event.target.checked }) }))
const choose = (name, title, text, options) => h('label.set', h('div', h('b', title), text && h('p', text)),
  h('select', { onchange: event => api.setSettings({ [name]: typeof options[0][0] === 'number' ? Number(event.target.value) : event.target.value }) },
    options.map(([value, label]) => h('option', { value, selected: state.settings[name] === value }, label))))
const words = (name, title, text) => h('label.set.tall', h('b', title), h('p', text),
  h('textarea', { value: state.settings[name].join('\n'), onchange: event => api.setSettings({ [name]: event.target.value.split('\n') }) }))
const theme = () => choose('theme', 'Appearance', '', [['system', 'Same as this device'], ['light', 'Light'], ['dark', 'Dark']])

function settings() {
  return h('div.scroll', h('div.column.settings', h('h1', 'Settings'), phone ? phoneSettings() : desktopSettings(), about()))
}

function about() {
  return h('section.about', { 'aria-label': 'About' }, h('h2', 'About'),
    h('div.credit', ribbon(), h('div', h('b', 'Atik Bin Masud'), h('p', 'Designed and made Leftmark'), h('p', `Version ${state.version}. © 2026 Atik Bin Masud`)),
      h('button.btn', { type: 'button', onclick: () => api.openAuthor() }, 'GitHub')))
}

function desktopSettings() {
  const { status } = state
  const mac = state.platform === 'darwin'
  return [
    h('h2', 'Browser tabs'),
    status.browserProblem ? h('p.meta', 'Another program is using the connection that the extension needs. Restart the computer and open Leftmark first.')
      : status.browsers.length
        ? h('div.set', h('div', h('b', status.browsers.map(b => b.name).join(', ')), h('p', status.browsers.some(b => b.active) ? 'Connected. Private windows are never included.' : 'Connected before, but not open right now.')), h('button.btn', { type: 'button', onclick: () => api.forgetBrowsers() }, 'Disconnect'))
        : [h('ol.steps',
          h('li', 'Show the extension folder with the button below.'),
          h('li', 'In your browser, open the extensions page (chrome://extensions or edge://extensions) and turn on Developer mode.'),
          h('li', 'Drag the folder onto that page, or choose “Load unpacked” and select it.'),
          h('li', 'Click the Leftmark icon in the browser and choose Connect.')),
        h('button.btn', { type: 'button', onclick: () => api.showExtension() }, 'Show the extension folder')],
    h('h2', 'Your phone'),
    status.phoneLink
      ? [h('div.set', h('div', h('b', 'Phone link is on'), h('p', !status.phoneLinkOpen ? 'It could not start. Turn it off and on again.' : status.lastSync ? `Last update ${ago(status.lastSync)}` : 'Waiting for your phone.')),
        h('div.pair', !link && h('button.btn', { type: 'button', onclick: showLink }, 'Show code'), h('button.btn', { type: 'button', onclick: async () => { link = null; await api.phoneLink(false); refresh(true) } }, 'Turn off')))]
      : h('div.set', h('div', h('b', 'See your marks on your phone'), h('p', 'Works over your own Wi-Fi, sealed with a key only your two devices have. There is no account and no cloud.')), h('button.btn', { type: 'button', onclick: showLink }, 'Link a phone')),
    link && (link.error ? h('p.meta', link.error) : h('div',
      h('p.meta.gap', 'In Leftmark on your phone, open Settings and choose Scan code. Anyone who scans this can read your marks, so keep it to yourself.'),
      h('div.qr', h('img', { alt: 'Code to scan with your phone', src: 'data:image/svg+xml;utf8,' + encodeURIComponent(link.svg) })),
      h('button.btn', { type: 'button', onclick: async () => { await navigator.clipboard.writeText(link.text); toast('Link copied.') } }, 'Copy as text'))),
    backupSettings(),
    h('h2', 'Marks'),
    choose('gapMinutes', 'Start a new session after a break of', '', [[10, '10 minutes'], [30, '30 minutes'], [60, '1 hour'], [120, '2 hours']]),
    choose('keepDays', 'Keep automatic marks for', 'Marks you made or changed stay until you delete them.', [[7, '1 week'], [30, '1 month'], [90, '3 months'], [365, '1 year']]),
    toggle('greet', 'Remind me where I left off', 'A quiet notification when you come back from a break.'),
    h('div.set', h('div', h('b', 'Mark from anywhere'), h('p', status.shortcutProblem ? 'Another app already uses this shortcut, so it does not work here.' : 'Opens a small bar over whatever you are doing.')), h('kbd', mac ? '⌘ ⌥ L' : 'Ctrl + Alt + L')),
    h('h2', 'Privacy'),
    words('ignoreSites', 'Websites to ignore', 'One per line. Any address that contains one of these is never remembered.'),
    words('ignorePaths', 'Files, folders and apps to ignore', 'One per line, such as “Private” or “Taxes”.'),
    h('div.set', h('div', h('b', 'Erase everything'), h('p', 'Deletes every mark, setting and link from this computer.')), h('button.btn', { type: 'button', onclick: async () => { await api.eraseAll(); view = null; refresh(true) } }, 'Erase')),
    h('h2', 'App'), theme(),
    toggle('openAtLogin', 'Open when I sign in', 'Starts quietly in the background.')
  ]
}
/* ---------- Backup ---------- */

const PLACES = { google: 'Google Drive', apple: 'iCloud Drive', folder: 'your folder' }

function backupSettings() {
  const { backup } = state.status
  const ask = next => { asking = next; refresh(true); document.querySelector('.ask input')?.focus() }
  const restore = h('div.set', h('div', h('b', 'Restore from a backup'), h('p', 'Brings back marks that are missing here. Nothing is overwritten.')),
    h('button.btn', { type: 'button', onclick: async () => { const name = await api.chooseBackup(); if (name) ask({ restore: name }) } }, 'Choose a file'))
  const how = 'Your marks are locked with a password of your own before they are saved, so neither Google nor Apple can read them.'
  if (phone) return [h('h2', 'Backup'),
    h('div.set', h('div', h('b', 'Save a backup'), h('p', backup ? `Last saved ${ago(backup.savedAt)}.` : `${how} Choose Google Drive, or any other place, in the next window.`)), h('button.btn', { type: 'button', onclick: () => ask({ place: 'file' }) }, 'Save')),
    asking?.place && askPassword(), restore, asking?.restore && askPassword()]
  return [h('h2', 'Backup'),
    backup
      ? h('div.set', h('div', h('b', `Backing up to ${PLACES[backup.place]}`), h('p', backup.problem ? 'The last backup could not be written. Check that the folder is available.' : `Last saved ${ago(backup.savedAt)}, and again every hour. ${backup.folder}`)),
        h('div.pair', h('button.btn', { type: 'button', onclick: () => api.backUpNow() }, 'Back up now'), h('button.btn', { type: 'button', onclick: () => api.setBackup(null) }, 'Turn off')))
      : [h('p.meta', how), ['google', 'apple'].map(place => h('div.set', h('div', h('b', PLACES[place]), !clouds?.[place] && h('p', !clouds ? 'Looking for it on this computer.' : place === 'google' ? 'Install Google Drive for desktop and sign in to use this.' : state.platform === 'darwin' ? 'Turn on iCloud Drive in System Settings to use this.' : 'Install iCloud for Windows and turn on iCloud Drive to use this.')),
        h('button.btn', { type: 'button', disabled: !clouds?.[place], onclick: () => ask({ place }) }, 'Use'))),
      h('div.set', h('div', h('b', 'Another folder'), h('p', 'Such as a USB drive or OneDrive.')), h('button.btn', { type: 'button', onclick: () => ask({ place: 'folder' }) }, 'Use'))],
    asking?.place && askPassword(), restore, asking?.restore && askPassword()]
}

function askPassword() {
  const { place, restore } = asking
  const field = (name, label) => h('input', { type: 'password', name, placeholder: label, 'aria-label': label, autocomplete: 'off', required: true })
  return h('form.ask', {
    onsubmit: async event => {
      event.preventDefault()
      const { password, again } = event.target.elements
      const say = text => { event.target.querySelector('p').textContent = text }
      if (again && again.value !== password.value) return say('The two passwords are not the same.')
      const button = event.target.querySelector('.main')
      button.disabled = true
      const result = restore ? await api.restoreBackup(password.value) : { problem: await api.setBackup(place, password.value) }
      button.disabled = false
      if (result.problem) return say(result.problem)
      asking = null
      refresh(true)
      toast(!restore ? 'Backup saved.' : result.restored ? `Brought back ${count(result.restored, ['mark', 'marks'])}.` : 'Everything in that backup is already here.')
    }
  },
  h('p', { role: 'status' }, restore ? `Enter the password for ${restore}.` : 'Choose a password for the backup. Write it down: without it, nobody can open the backup, including you.'),
  field('password', 'Password'), !restore && field('again', 'Password again'),
  h('div.pair', h('button.main', { type: 'submit' }, restore ? 'Restore' : 'Save backup'), h('button.plain', { type: 'button', onclick: () => { asking = null; refresh(true) } }, 'Cancel')))
}

async function showLink() {
  try { link = await api.phoneLink(true) } catch { link = { error: 'The phone link could not start. Another program may be using its connection.' } }
  refresh(true)
}

function phoneSettings() {
  const { status } = state
  const connect = async text => {
    const result = await api.link(text)
    if (result.error) toast(result.error)
    else toast(`Linked to ${result.name}.`)
    refresh(true)
  }
  return [
    h('h2', 'Your computer'),
    status.computer
      ? [h('div.set', h('div', h('b', status.computer), h('p', status.syncProblem || (status.lastSync ? `Last update ${ago(status.lastSync)}` : 'Not updated yet'))), h('button.btn', { type: 'button', onclick: async () => { const problem = await api.sync(); toast(problem || 'Up to date.'); refresh(true) } }, 'Update')),
        h('div.set', h('div', h('b', 'Unlink'), h('p', 'Marks that are already here stay.')), h('button.btn', { type: 'button', onclick: async () => { await api.unlink(); refresh(true) } }, 'Unlink'))]
      : [h('p.meta', 'On your computer, open Leftmark, then Settings, and choose Link a phone. Both must be on the same Wi-Fi.'),
        h('div.linkbox', h('button.main', { type: 'button', onclick: async () => { const text = await api.scan(); if (text) connect(text) } }, 'Scan code')),
        h('form.linkbox', { onsubmit: event => { event.preventDefault(); connect(event.target.elements.text.value) } }, h('input', { name: 'text', placeholder: 'Or paste the link as text', 'aria-label': 'Link as text', autocomplete: 'off' }), h('button.btn', { type: 'submit' }, 'Link'))],
    backupSettings(),
    h('h2', 'App'), theme()
  ]
}

/* ---------- First run and the bar over other apps ---------- */

function firstRun() {
  let openAtLogin = true
  const mac = state.platform === 'darwin'
  return h('div.first.drag', h('div', ribbon(),
    h('h1', 'Pick up where you left off'),
    phone
      ? [h('p', 'Share a link to Leftmark from any app, add your next step, and find it again when you are ready.'), h('p.meta', 'Link your computer to see what you left open there. Your marks stay on your own devices.')]
      : [h('p', 'Leftmark remembers which documents, folders, apps and tabs you had open, and opens them again when you come back.'),
        h('p.meta', 'It keeps names and locations only. It never records your screen, your typing or what is inside a file. Everything stays on this computer, encrypted.'),
        mac && h('p.meta', 'macOS will ask you to allow this. Leftmark needs it to see which documents are open.'),
        h('label.check', h('span', 'Open when I sign in'), h('input.switch', { type: 'checkbox', role: 'switch', checked: true, onchange: event => { openAtLogin = event.target.checked } }))],
    h('button.main', { type: 'button', onclick: async () => { await api.start({ openAtLogin }); if (mac) api.askAccess(); view = phone ? null : 'live'; refresh(true) } }, phone ? 'Get started' : 'Start remembering')))
}

function drawQuick() {
  root.replaceChildren(h('div.over', h('form.bar', {
    onsubmit: async event => {
      event.preventDefault()
      const input = event.target.elements.note
      await api.markNow({ note: input.value })
      input.value = ''
      api.closeQuick()
    }
  }, h('p', `Marking ${summary(state.live.items).toLowerCase()}`), h('input', { name: 'note', placeholder: 'What will you do next?', 'aria-label': 'Next step', maxLength: 500, autocomplete: 'off' }), h('button.main', { type: 'submit' }, 'Mark'))))
}

document.addEventListener('keydown', event => {
  if (isQuick && event.key === 'Escape') return api.closeQuick()
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && !isQuick) { event.preventDefault(); document.getElementById('search')?.focus() }
})

api.onChange(() => { if (!isQuick || document.hidden) refresh() })
api.onCommand(async command => {
  if (command.quick) { await refresh(true); root.querySelector('input')?.focus() }
  if (command.select) { view = command.select; await refresh(true) }
})
refresh(true)
