/* What Leftmark does on a phone: keep shared links, hold marks, and trade them with a linked computer. */
import { App } from '@capacitor/app'
import { CapacitorHttp, registerPlugin } from '@capacitor/core'
import { Preferences } from '@capacitor/preferences'
import { markSession, newSession, observe, sessionItems } from '../core/session.js'
import { edit, merge, outgoing, remove, visible } from '../core/marks.js'
import { keyFrom, MIN_PASSWORD, openBackup, restoreMarks, sealBackup } from '../core/backup.js'
import { callSync, readLinkText } from '../core/link.js'
import { host, uid } from '../core/util.js'

const Shared = registerPlugin('Shared')
let chosenBackup = ''
const listeners = [], commands = []
let data, lastRemoved = null, syncProblem = '', syncing = null, later
const ready = load()

async function load() {
  const { value } = await Preferences.get({ key: 'leftmark' })
  let saved = null
  try { saved = JSON.parse(value) } catch {}
  const { name } = await Shared.device().catch(() => ({ name: 'Phone' }))
  data = { device: `${name.replace(/#/g, '')}#${uid().slice(0, 6)}`, marks: [], session: null, link: null, lastSync: 0, ...saved, settings: { started: false, theme: 'system', paused: false, ...saved?.settings } }
}
async function save(quiet) {
  await Preferences.set({ key: 'leftmark', value: JSON.stringify(data) })
  for (const listener of listeners) listener()
  if (!quiet && data.link) { clearTimeout(later); later = setTimeout(sync, 1500) }
}

/** Takes in what other apps have shared since the last look. */
async function takeShared() {
  await ready
  const { items } = await Shared.take()
  let added = 0
  for (const { text, subject } of items) {
    const url = /https?:\/\/[^\s<>"]+/i.exec(text || '')?.[0]
    if (!url) continue
    const rest = text.replace(url, '').replace(/\s+/g, ' ').trim()
    data.session ||= newSession(Date.now())
    observe(data.session, [{ kind: 'tab', target: url, title: subject || rest || host(url) }], Date.now())
    added++
  }
  if (!added) return
  // On a phone, what was shared stays until it is marked.
  for (const item of Object.values(data.session.items)) item.lastSeen = data.session.lastActive
  data.settings.started = true
  await save()
  for (const command of commands) command({ select: 'live' })
}

async function post(url, body) {
  const response = await CapacitorHttp.post({ url, data: body, headers: { 'content-type': 'application/json' }, connectTimeout: 4000, readTimeout: 15000 })
  if (response.status !== 200) throw new Error('Refused')
  return typeof response.data === 'string' ? JSON.parse(response.data) : response.data
}

/** Returns a sentence about what went wrong, or '' if all is well. */
function sync() {
  return syncing ||= (async () => {
    if (!data.link) return ''
    try {
      const answer = await callSync(data.link, { marks: outgoing(data.marks), device: data.device }, post)
      if (!data.link) return ''
      data.marks = merge(data.marks, answer.marks, Date.now(), data.device).marks
      data.link.lastHost = answer.host
      data.lastSync = Date.now()
      syncProblem = ''
    } catch { syncProblem = 'Your computer did not answer. Check that Leftmark is open there and both are on the same Wi-Fi.' }
    await save(true)
    return syncProblem
  })().finally(() => { syncing = null })
}

window.leftmark = {
  async getState() {
    await ready
    for (const item of Object.values(data.session?.items || {})) item.lastSeen = data.session.lastActive
    return {
      platform: 'android', material: false, version: __VERSION__, device: data.device, marks: visible(data.marks),
      live: data.session ? { startedAt: data.session.startedAt, items: sessionItems(data.session) } : { startedAt: Date.now(), items: [] },
      settings: data.settings, status: { browsers: [], computer: data.link?.name || '', lastSync: data.lastSync, syncProblem, backup: data.savedAt ? { savedAt: data.savedAt } : null }
    }
  },
  async markNow({ title, note } = {}) {
    data.session ||= newSession(Date.now())
    const mark = markSession(data.session, { title, note: note || '', now: Date.now(), device: data.device })
    data.marks.push(mark)
    data.session = null
    await save()
    return mark.id
  },
  async dropLive(id) {
    for (const [key, item] of Object.entries(data.session?.items || {})) if (item.id === id) delete data.session.items[key]
    if (!Object.keys(data.session?.items || {}).length) data.session = null
    await save(true)
  },
  async edit(id, patch) { edit(data.marks, id, patch, Date.now()); await save() },
  async remove(id) { lastRemoved = structuredClone(data.marks.find(m => m.id === id)); remove(data.marks, id, Date.now()); await save() },
  async restore() {
    const index = data.marks.findIndex(m => m.id === lastRemoved?.id)
    if (index >= 0) data.marks[index] = { ...lastRemoved, updatedAt: Date.now() + 1 }
    await save()
  },
  async pickUp(id, ids) {
    const items = data.marks.find(m => m.id === id)?.items.filter(item => ids.includes(item.id) && item.kind === 'tab') || []
    const failed = []
    for (const item of items) {
      try { await Shared.open({ url: item.target }) } catch { failed.push({ id: item.id, title: item.title, problem: 'No browser opened it.' }) }
      await new Promise(resolve => setTimeout(resolve, 350))
    }
    return { opened: items.length - failed.length, failed }
  },
  async setSettings(patch) { if (['system', 'light', 'dark'].includes(patch.theme)) data.settings.theme = patch.theme; await save(true) },
  async start() { data.settings.started = true; await save(true) },
  async scan() {
    try { return (await Shared.scan()).text || '' } catch { return '' }
  },
  async link(text) {
    const link = readLinkText(text)
    if (!link) return { error: 'That is not a Leftmark code. Use the one under Settings, Link a phone.' }
    const before = data.link
    data.link = link
    const problem = await sync()
    if (problem) { data.link = before; syncProblem = ''; await save(true); return { error: problem } }
    return { name: link.name }
  },
  async setBackup(_place, password) {
    if (password.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters.`
    const now = Date.now()
    const text = await sealBackup(await keyFrom(password), { device: data.device, marks: data.marks, settings: {}, now })
    const { saved } = await Shared.saveFile({ name: `Leftmark ${new Date(now).toISOString().slice(0, 10)}.leftmark`, text }).catch(() => ({ saved: false }))
    if (!saved) return 'No backup was saved.'
    data.savedAt = now
    await save(true)
    return ''
  },
  async chooseBackup() {
    try { chosenBackup = (await Shared.openFile()).text || '' } catch { chosenBackup = '' }
    return chosenBackup ? 'your backup' : ''
  },
  async restoreBackup(password) {
    try {
      const saved = await openBackup(chosenBackup, password)
      const { marks, restored } = restoreMarks(data.marks, saved.marks, Date.now())
      data.marks = marks
      chosenBackup = ''
      await save()
      return { restored }
    } catch (error) { return { problem: error.message === 'wrong-password' ? 'That password does not open this backup.' : 'This file is not a Leftmark backup.' } }
  },
  async unlink() { data.link = null; data.lastSync = 0; syncProblem = ''; await save(true) },
  openAuthor: () => Shared.open({ url: 'https://github.com/atikbinmasud' }),
  async sync() { return sync() },
  onChange: listener => { listeners.push(listener) },
  onCommand: listener => { commands.push(listener) }
}

App.addListener('resume', () => { takeShared(); sync() })
App.addListener('backButton', ({ canGoBack }) => { canGoBack ? history.back() : App.minimizeApp() })
Shared.addListener('shared', takeShared)
ready.then(() => { takeShared(); sync() })
