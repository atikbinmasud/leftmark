import { execFile, spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// Scripts are read by other programs, so they live outside the packed archive.
const here = dirname(fileURLToPath(import.meta.url)).replace('app.asar', 'app.asar.unpacked')
const EVERY = 15

/** Calls onItems with what is open now, every few seconds, until stopped. */
export function startCapture({ since, onItems }) {
  let stopped = false, child, timer, tries = 0

  function windows(from) {
    child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', join(here, 'windows.ps1'),
      '-Since', String(from), '-Every', String(EVERY), '-ParentId', String(process.pid)], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
    createInterface({ input: child.stdout }).on('line', line => { if (read(line)) tries = 0 })
    child.on('error', () => {})
    child.on('close', () => {
      if (!stopped) timer = setTimeout(windows, Math.min(5 * 60_000, 5_000 * 2 ** tries++), Date.now())
    })
  }

  function mac() {
    child = execFile('/usr/bin/osascript', ['-l', 'JavaScript', join(here, 'mac.js')], { timeout: 60_000 }, (error, out) => {
      if (!error) read(out)
      if (!stopped) timer = setTimeout(mac, EVERY * 1000)
    })
  }

  function read(line) {
    if (stopped) return false
    try {
      const { items } = JSON.parse(line)
      onItems(items.filter(item => item.kind !== 'file' || isFile(item.target)))
      return true
    } catch { return false }
  }

  if (process.platform === 'win32') windows(since)
  if (process.platform === 'darwin') mac()
  return () => { stopped = true; clearTimeout(timer); child?.kill() }
}

function isFile(path) { try { return statSync(path).isFile() } catch { return false } }
