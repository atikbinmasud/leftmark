import { cleanItem } from './session.js'

const DAY = 86_400_000

export function visible(marks) {
  return marks.filter(mark => !mark.deleted).sort((a, b) => b.at - a.at)
}

export function edit(marks, id, patch, now) {
  const mark = marks.find(m => m.id === id && !m.deleted)
  if (!mark) return null
  if (typeof patch.title === 'string') mark.title = patch.title.trim().slice(0, 200) || mark.title
  if (typeof patch.note === 'string') mark.note = patch.note.trim().slice(0, 2000)
  if (typeof patch.done === 'boolean') mark.done = patch.done
  if (patch.removeItem) mark.items = mark.items.filter(item => item.id !== patch.removeItem)
  // Touching an automatic mark is a sign that it matters, so it stops expiring.
  mark.auto = false
  mark.updatedAt = Math.max(now, mark.updatedAt + 1)
  return mark
}

/** Leaves a small tombstone so that a linked phone or computer forgets it too. */
export function remove(marks, id, now) {
  const index = marks.findIndex(m => m.id === id)
  if (index < 0) return
  marks[index] = { id, deleted: true, updatedAt: Math.max(now, marks[index].updatedAt + 1) }
}

export function expire(marks, now, keepDays) {
  return marks.filter(mark => {
    if (mark.deleted) return now - mark.updatedAt < 90 * DAY
    return !mark.auto || now - mark.at < keepDays * DAY
  })
}

const text = (value, max) => (typeof value === 'string' ? value.slice(0, max) : '')
const time = (value, now) => (Number.isFinite(value) ? Math.min(Math.max(0, value), now + DAY) : 0)

/** Checks a mark that arrived from another device before it is trusted. */
function cleanIncoming(raw, now, known, self) {
  if (!raw || typeof raw.id !== 'string' || !/^[\w=]{4,24}$/.test(raw.id)) return null
  const updatedAt = time(raw.updatedAt, now)
  if (raw.deleted) return { id: raw.id, deleted: true, updatedAt }
  const mine = new Map((known?.items || []).map(item => [item.id, item]))
  const items = []
  for (const entry of Array.isArray(raw.items) ? raw.items.slice(0, 200) : []) {
    if (!entry || typeof entry.id !== 'string') continue
    // What this device recorded itself is never rewritten from outside.
    if (mine.has(entry.id)) { items.push(mine.get(entry.id)); continue }
    const item = cleanItem(entry)
    if (!item) continue
    const device = text(entry.device || raw.device, 60)
    // A path only means something on the device that saw it.
    if (item.kind !== 'tab' && (!device || device === self)) continue
    items.push({ id: entry.id.slice(0, 24), ...item, device, ...(entry.closed ? { closed: true } : {}) })
  }
  return {
    id: raw.id, title: text(raw.title, 200) || 'Untitled', note: text(raw.note, 2000), items,
    startedAt: time(raw.startedAt, now), at: time(raw.at, now),
    auto: !!raw.auto, done: !!raw.done, device: text(raw.device, 60), updatedAt
  }
}

/** Joins two sets of marks. For each mark, the most recent change wins. */
export function merge(local, incoming, now, self) {
  const byId = new Map(local.map(mark => [mark.id, mark]))
  let changed = 0
  for (const raw of Array.isArray(incoming) ? incoming.slice(0, 5000) : []) {
    const known = byId.get(raw?.id)
    const mark = cleanIncoming(raw, now, known, self)
    if (!mark || (known && known.updatedAt >= mark.updatedAt)) continue
    byId.set(mark.id, mark)
    changed++
  }
  return { marks: [...byId.values()], changed }
}

/** What gets sent: every item carries the name of the device it belongs to. */
export function outgoing(marks) {
  return marks.map(mark => mark.deleted ? mark : {
    ...mark, items: mark.items.map(item => ({ ...item, device: item.device || mark.device }))
  })
}
