import { KINDS, baseName, host, isIgnored, isKeepableUrl, isLocalPath, isRunnable, itemKey, uid } from './util.js'

export const MINUTE = 60_000
/** Something counts as "still open" if it was seen this close to the last activity. */
const STILL_OPEN = 3 * MINUTE
/** Things that were only open for a moment are dropped once closed. */
const PASSING = 2 * MINUTE
const MAX_ITEMS = 120

export function cleanItem(raw) {
  if (!raw || !KINDS.includes(raw.kind) || typeof raw.target !== 'string') return null
  if (raw.kind === 'tab' ? !isKeepableUrl(raw.target) : !isLocalPath(raw.target)) return null
  if (raw.kind === 'file' && isRunnable(raw.target)) return null
  const fallback = raw.kind === 'tab' ? host(raw.target) : baseName(raw.target)
  const title = String(raw.title || fallback).replace(/\s+/g, ' ').trim().slice(0, 200)
  return { kind: raw.kind, target: raw.target, title: title || fallback }
}

export function newSession(now) {
  return { id: uid(), startedAt: now, lastActive: now, items: {}, marked: [] }
}

/** Adds what is open right now to the current session. */
export function observe(session, rawItems, now, ignore = {}) {
  session.lastActive = Math.max(session.lastActive, now)
  for (const raw of rawItems) {
    const item = cleanItem(raw)
    if (!item || isIgnored(item, ignore)) continue
    const key = itemKey(item)
    const seenAt = Math.min(raw.at || now, now)
    const known = session.items[key]
    if (known) {
      known.title = item.title
      known.lastSeen = Math.max(known.lastSeen, seenAt)
    } else {
      session.items[key] = { ...item, id: uid(), firstSeen: seenAt, lastSeen: seenAt }
    }
  }
  const keys = Object.keys(session.items)
  if (keys.length > MAX_ITEMS) {
    keys.sort((a, b) => session.items[b].lastSeen - session.items[a].lastSeen)
    for (const key of keys.slice(MAX_ITEMS)) delete session.items[key]
  }
  return session
}

/** A document stays part of the session after it is closed; other things count as closed. */
function isOpen(item, session) {
  return item.kind === 'file' || item.lastSeen >= session.lastActive - STILL_OPEN
}

export function sessionItems(session) {
  return Object.values(session.items)
    .map(item => ({ ...item, closed: !isOpen(item, session) }))
    .filter(item => !item.closed || item.lastSeen - item.firstSeen >= PASSING)
    .sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || a.firstSeen - b.firstSeen)
}

function tidy(items) {
  return items.map(({ id, kind, target, title, closed, device }) => ({
    id, kind, target, title, ...(closed ? { closed } : {}), ...(device ? { device } : {})
  }))
}

/** Names a mark after the work in it: a document first, then a folder, then a page. */
export function suggestTitle(items) {
  const open = items.filter(item => !item.closed)
  const pick = kind => open.find(item => item.kind === kind)
  const file = pick('file')
  if (file) return baseName(file.target).replace(/\.[^.]+$/, '')
  const folder = pick('folder')
  if (folder) return folder.title
  const tab = pick('tab')
  if (tab) return tab.title
  return (open[0] || items[0])?.title || 'Untitled'
}

export function makeMark({ items, title, note = '', startedAt, at, auto = false, device }) {
  const kept = tidy(items)
  // A thought with nothing open is a mark too: the thought becomes its name.
  if (!kept.length && !title?.trim()) { title = note; note = '' }
  return {
    id: uid(),
    title: (title || '').trim().slice(0, 200) || suggestTitle(kept),
    note: note.trim().slice(0, 2000),
    items: kept,
    startedAt, at, auto, done: false,
    device, updatedAt: at
  }
}

/** The person marked their place. What was in that mark is not reported again when the session ends. */
export function markSession(session, { title, note, now, device }) {
  const items = sessionItems(session)
  const mark = makeMark({ items, title, note, startedAt: session.startedAt, at: now, device })
  session.marked = Object.keys(session.items)
  session.startedAt = now
  return mark
}

/** Ends a session. Returns a mark if there was enough new in it to come back to. */
export function endSession(session, device) {
  const items = sessionItems(session)
  const already = new Set(session.marked)
  const fresh = items.filter(item => item.kind !== 'app' && !already.has(itemKey(item)))
  if (fresh.length < 2) return null
  return makeMark({ items, startedAt: session.startedAt, at: session.lastActive, auto: true, device })
}
