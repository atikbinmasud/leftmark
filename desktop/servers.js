import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import { networkInterfaces } from 'node:os'

export const BROWSER_PORT = 47615
export const PHONE_PORT = 47616

function readJson(request, limit) {
  return new Promise((resolve, reject) => {
    let size = 0
    const parts = []
    request.on('data', part => {
      size += part.length
      if (size > limit) { reject(new Error('Too large')); request.destroy() } else parts.push(part)
    })
    request.on('end', () => { try { resolve(JSON.parse(Buffer.concat(parts).toString('utf8') || '{}')) } catch (error) { reject(error) } })
    request.on('error', reject)
  })
}

function send(response, status, value) {
  response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
  response.end(JSON.stringify(value))
}

const hash = token => createHash('sha256').update(token).digest('hex')

/**
 * Listens on this computer only. The browser extension connects once, the person approves it,
 * and from then on it may send the list of open tabs. It cannot read anything back.
 */
export function startBrowserServer({ getClients, addClient, approve, onTabs, port = BROWSER_PORT }) {
  let waiting = null

  const server = createServer(async (request, response) => {
    try {
      // Web pages cannot use this door: it needs the extension's origin and the exact local address.
      const origin = request.headers.origin || ''
      if (request.headers.host !== `127.0.0.1:${server.address().port}` || !/^(chrome|moz)-extension:\/\//.test(origin)) return send(response, 403, {})
      if (request.method !== 'POST') return send(response, 405, {})
      const body = await readJson(request, 2_000_000)

      if (request.url === '/connect') {
        if (waiting && waiting.answer === undefined) return send(response, 409, { error: 'busy' })
        if (!/^\d{4}$/.test(body.code)) return send(response, 400, {})
        const entry = waiting = { id: randomBytes(16).toString('hex'), answer: undefined }
        const name = String(body.browser || 'Browser').replace(/[^\w .-]/g, '').slice(0, 40)
        approve({ code: body.code, browser: name }).then(yes => {
          if (!yes) { entry.answer = { denied: true }; return }
          const token = randomBytes(32).toString('hex')
          addClient({ hash: hash(token), name })
          entry.answer = { token }
        }, () => { entry.answer = { denied: true } })
        return send(response, 200, { id: entry.id })
      }
      if (request.url === '/connect/answer') {
        if (!waiting || body.id !== waiting.id) return send(response, 404, {})
        if (waiting.answer === undefined) return send(response, 202, { waiting: true })
        send(response, 200, waiting.answer)
        waiting = null
        return
      }

      const given = Buffer.from(hash((request.headers.authorization || '').replace(/^Bearer /, '')))
      const client = getClients().find(c => timingSafeEqual(Buffer.from(c.hash), given))
      if (!client) return send(response, 401, {})
      if (request.url === '/tabs') {
        const tabs = (Array.isArray(body.tabs) ? body.tabs.slice(0, 300) : [])
          .map(tab => ({ kind: 'tab', target: String(tab?.url || ''), title: String(tab?.title || '') }))
        onTabs(client, tabs)
        return send(response, 200, { ok: true })
      }
      send(response, 404, {})
    } catch { if (!response.headersSent && !response.destroyed) send(response, 400, {}) }
  })
  return listen(server, port, '127.0.0.1')
}

/** Listens on the local network, only while the phone link is on. Everything is sealed with the key in the QR code. */
export function startPhoneServer(handle, port = PHONE_PORT) {
  const server = createServer(async (request, response) => {
    try {
      if (request.method !== 'POST' || request.url !== '/sync') return send(response, 404, {})
      send(response, 200, await handle(await readJson(request, 12_000_000)))
    } catch { if (!response.headersSent && !response.destroyed) send(response, 400, {}) }
  })
  return listen(server, port, '0.0.0.0')
}

function listen(server, port, address) {
  server.requestTimeout = 20_000
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, address, () => {
      server.removeListener('error', reject)
      server.on('error', () => {})
      resolve(server)
    })
  })
}

/** This computer's addresses on the home network, most likely one first. */
export function localAddresses() {
  const found = []
  for (const [name, list] of Object.entries(networkInterfaces())) {
    for (const entry of list || []) {
      if (entry.family !== 'IPv4' || entry.internal || !/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(entry.address)) continue
      const virtual = /vethernet|vmware|virtualbox|docker|wsl|bridge|tap|tun|utun|vnic|hyper/i.test(name)
      found.push({ address: entry.address, rank: (virtual ? 10 : 0) + (entry.address.startsWith('192.168.') ? 0 : 1) })
    }
  }
  return found.sort((a, b) => a.rank - b.rank).map(entry => entry.address).slice(0, 6)
}
