/*
 * A backup leaves the device, so it is sealed with a password before it does.
 * PBKDF2-SHA256 turns the password into the key; AES-256-GCM seals the contents.
 */
import { fromBase64, seal, toBase64, unseal } from './link.js'
import { cleanItem } from './session.js'

const ROUNDS = 600_000
export const MIN_PASSWORD = 8

export async function keyFrom(password, salt = toBase64(crypto.getRandomValues(new Uint8Array(16)))) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: fromBase64(salt), iterations: ROUNDS }, base, 256)
  return { key: toBase64(new Uint8Array(bits)), salt }
}

export async function sealBackup({ key, salt }, { device, marks, settings, now }) {
  const { ignoreSites, ignorePaths } = settings
  const contents = { device, savedAt: now, marks: marks.filter(mark => !mark.deleted), settings: { ignoreSites, ignorePaths } }
  return JSON.stringify({ leftmarkBackup: 1, salt, ...await seal(key, 'backup', contents) })
}

/** Throws 'not-a-backup' or 'wrong-password'. */
export async function openBackup(text, password) {
  let file
  try { file = JSON.parse(text) } catch {}
  if (file?.leftmarkBackup !== 1 || typeof file.salt !== 'string') throw new Error('not-a-backup')
  try { return await unseal((await keyFrom(password, file.salt)).key, 'backup', file) } catch { throw new Error('wrong-password') }
}

/** Brings back what is missing or was deleted. Marks that are newer here stay as they are. */
export function restoreMarks(local, saved, now) {
  const byId = new Map(local.map(mark => [mark.id, mark]))
  let restored = 0
  for (const mark of Array.isArray(saved) ? saved : []) {
    if (typeof mark?.id !== 'string' || !Number.isFinite(mark.at)) continue
    const here = byId.get(mark.id)
    if (here && !here.deleted && here.updatedAt >= mark.updatedAt) continue
    const items = (mark.items || []).map(item => {
      const clean = cleanItem(item)
      return clean && { id: String(item.id), ...clean, ...(item.closed ? { closed: true } : {}), ...(item.device ? { device: String(item.device) } : {}) }
    }).filter(Boolean)
    byId.set(mark.id, {
      id: mark.id, title: String(mark.title || 'Untitled').slice(0, 200), note: String(mark.note || '').slice(0, 2000), items,
      startedAt: Number(mark.startedAt) || mark.at, at: mark.at, auto: false, done: !!mark.done, device: String(mark.device || ''), updatedAt: now
    })
    restored++
  }
  return { marks: [...byId.values()], restored }
}
