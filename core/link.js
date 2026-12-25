/*
 * The link between a phone and a computer on the same Wi-Fi.
 * The QR code carries a random 256-bit key that never travels over the network;
 * everything sent is sealed with it (AES-256-GCM).
 */
const encoder = new TextEncoder()
const decoder = new TextDecoder()
const FRESH = 10 * 60_000

export function toBase64(bytes) {
  let out = ''
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(out)
}
export function fromBase64(value) { return Uint8Array.from(atob(value), char => char.charCodeAt(0)) }

export function newKey() { return toBase64(crypto.getRandomValues(new Uint8Array(32))) }

async function importKey(key) {
  return crypto.subtle.importKey('raw', fromBase64(key), 'AES-GCM', false, ['encrypt', 'decrypt'])
}

export async function seal(key, purpose, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(purpose) }, await importKey(key), encoder.encode(JSON.stringify(value)))
  return { iv: toBase64(iv), data: toBase64(new Uint8Array(data)) }
}

export async function unseal(key, purpose, box) {
  if (typeof box?.iv !== 'string' || typeof box?.data !== 'string') throw new Error('Not a sealed message')
  const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(box.iv), additionalData: encoder.encode(purpose) }, await importKey(key), fromBase64(box.data))
  return JSON.parse(decoder.decode(data))
}

export function linkText({ hosts, port, key, name }) {
  return 'leftmark://link?' + new URLSearchParams({ h: hosts.join(','), p: String(port), k: key, n: name })
}

export function readLinkText(value) {
  try {
    const url = new URL(String(value).trim())
    if (url.protocol !== 'leftmark:') return null
    const params = new URLSearchParams(url.search)
    const hosts = (params.get('h') || '').split(',').filter(h => /^\d{1,3}(\.\d{1,3}){3}$/.test(h)).slice(0, 6)
    const port = Number(params.get('p')), key = params.get('k') || ''
    if (!hosts.length || !(port > 1023 && port < 65536) || fromBase64(key).length !== 32) return null
    return { hosts, port, key, name: (params.get('n') || 'Computer').slice(0, 60) }
  } catch { return null }
}

/** Phone side: sends its marks, gets the joined set back. `post(url, body)` does the network call. */
export async function callSync(link, payload, post, now = Date.now()) {
  const nonce = toBase64(crypto.getRandomValues(new Uint8Array(12)))
  const body = await seal(link.key, 'request', { ...payload, nonce, sentAt: now })
  let failure
  for (const host of [...new Set([link.lastHost, ...link.hosts].filter(Boolean))]) {
    let reply
    try { reply = await post(`http://${host}:${link.port}/sync`, body) } catch (error) { failure = error; continue }
    const answer = await unseal(link.key, 'answer', reply)
    if (answer.nonce !== nonce) throw new Error('The answer did not match the request')
    return { ...answer, host }
  }
  throw failure || new Error('No address to try')
}

/** Computer side. Old or repeated requests are turned away. */
export function makeSyncHandler(getKey, onSync) {
  const seen = new Map()
  return async (body, now = Date.now()) => {
    const key = getKey()
    if (!key) throw new Error('Phone link is off')
    const request = await unseal(key, 'request', body)
    if (typeof request.nonce !== 'string' || Math.abs(now - request.sentAt) > FRESH || seen.has(request.nonce)) throw new Error('Old request')
    for (const [nonce, at] of seen) if (now - at > 2 * FRESH) seen.delete(nonce)
    seen.set(request.nonce, now)
    return seal(key, 'answer', { ...(await onSync(request)), nonce: request.nonce })
  }
}
