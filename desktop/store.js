import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * One encrypted file. The data is sealed with AES-256-GCM; the key to it is held by
 * Windows (DPAPI) or the macOS Keychain, through Electron's safeStorage.
 */
export class Store {
  constructor(folder, vault) {
    mkdirSync(folder, { recursive: true })
    this.file = join(folder, 'leftmark.data')
    this.keyFile = join(folder, 'leftmark.key')
    this.vault = vault
    this.key = null
  }

  /** Reads what was saved, or null the first time. Throws if the system will not hand over its keys right now. */
  async load() {
    if (!await this.vault.isAsyncEncryptionAvailable()) throw new Error('locked')
    let saved = null
    if (existsSync(this.file)) {
      try {
        const { result } = await this.vault.decryptStringAsync(readFileSync(this.keyFile))
        this.key = Buffer.from(result, 'base64')
        const raw = readFileSync(this.file)
        const open = createDecipheriv('aes-256-gcm', this.key, raw.subarray(0, 12))
        open.setAuthTag(raw.subarray(12, 28))
        saved = JSON.parse(Buffer.concat([open.update(raw.subarray(28)), open.final()]).toString('utf8'))
      } catch {
        // Never overwrite what could not be read: set it aside and start again.
        const suffix = '.unreadable-' + Date.now()
        for (const path of [this.file, this.keyFile]) if (existsSync(path)) renameSync(path, path + suffix)
        this.key = null
      }
    }
    if (!this.key) await this.makeKey()
    return saved
  }

  async makeKey() {
    this.key = randomBytes(32)
    write(this.keyFile, await this.vault.encryptStringAsync(this.key.toString('base64')))
  }

  save(value) {
    const iv = randomBytes(12)
    const lock = createCipheriv('aes-256-gcm', this.key, iv)
    const body = Buffer.concat([lock.update(JSON.stringify(value), 'utf8'), lock.final()])
    write(this.file, Buffer.concat([iv, lock.getAuthTag(), body]))
  }

  async erase() {
    for (const path of [this.file, this.keyFile]) rmSync(path, { force: true })
    await this.makeKey()
  }
}

function write(path, data) {
  writeFileSync(path + '.new', data, { mode: 0o600 })
  renameSync(path + '.new', path)
}
