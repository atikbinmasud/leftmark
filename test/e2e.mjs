// Starts the real app, uses it like a person would and checks the result.
// node test/e2e.mjs [path to the packaged app]
import puppeteer from 'puppeteer-core'
import assert from 'node:assert/strict'
import { execFile, execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { openBackup } from '../core/backup.js'
import { callSync, readLinkText } from '../core/link.js'

const packaged = process.argv[2]
if (packaged && resolve(packaged).startsWith(resolve('.') + sep)) throw new Error('Install the app first: inside this folder it can borrow files that people do not have')
const command = packaged ? resolve(packaged) : (await import('electron')).default
const profile = mkdtempSync(join(tmpdir(), 'leftmark-'))
const work = mkdtempSync(join(tmpdir(), 'work-'))
const shots = resolve('release/shots'); mkdirSync(shots, { recursive: true })
const platform = process.platform
const sleep = ms => new Promise(done => setTimeout(done, ms))
const port = 9433

async function start(...extra) {
  const child = spawn(command, [...(packaged ? [] : ['.']), `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    ...(platform === 'linux' ? ['--no-sandbox', '--password-store=basic'] : []), ...extra], { stdio: 'inherit' })
  for (let i = 0; i < 120; i++) {
    await sleep(500)
    try {
      const browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, defaultViewport: null })
      const page = (await browser.pages()).find(p => p.url().includes('index.html') && !p.url().includes('quick'))
      if (page) { await page.waitForSelector('#app > *'); return { child, browser, page } }
      browser.disconnect()
    } catch {}
  }
  throw new Error('The app did not start')
}
async function stop({ child, browser }) {
  browser.disconnect()
  const ended = new Promise(done => child.once('exit', done))
  child.kill(); await Promise.race([ended, sleep(8000)])
}
const press = (page, text) => page.evaluate(label => {
  const button = [...document.querySelectorAll('button')].find(b => b.textContent.includes(label))
  if (!button) throw new Error('No button: ' + label)
  button.click()
}, text)
const state = page => page.evaluate(() => window.leftmark.getState())
/** Looks like someone is at the computer. */
function nudge() {
  if (platform === 'win32') execFile('powershell.exe', ['-NoProfile', '-Command', "(New-Object -ComObject WScript.Shell).SendKeys('{F15}')"], () => {})
  if (platform === 'darwin') execFile('osascript', ['-e', 'tell application "System Events" to key code 113'], () => {})
  if (platform === 'linux') execFile('xdotool', ['mousemove_relative', '1', '1'], () => {})
}
function screen(name) {
  const file = join(shots, name)
  try {
    if (platform === 'win32') execFileSync('powershell.exe', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object Drawing.Bitmap $b.Width,$b.Height; [Drawing.Graphics]::FromImage($i).CopyFromScreen(0,0,0,0,$i.Size); $i.Save('${file}')`])
    if (platform === 'darwin') execFileSync('screencapture', ['-x', file])
    if (platform === 'linux') execFileSync('import', ['-window', 'root', file])
  } catch (error) { console.log('No screen picture:', error.message.split('\n')[0]) }
}

// A stand-in for the folder that Google Drive or iCloud keeps on this computer.
const cloud = platform === 'darwin' ? ['google', join(homedir(), 'Library/CloudStorage/GoogleDrive-test/My Drive')] : ['apple', join(homedir(), 'iCloudDrive')]
mkdirSync(cloud[1], { recursive: true })

let app = await start()
let { page } = app
page.on('pageerror', error => { console.error(error); process.exitCode = 1 })
await sleep(1000); screen(`${platform}-first.png`)
await press(page, 'Start remembering')
await page.waitForSelector('.frame')

const name = 'Leftmark রিপোর্ট.txt'
const file = join(work, name)
writeFileSync(file, 'hello')
if (platform === 'win32') { execFile('explorer.exe', [work], () => {}); await sleep(3000); execFile('explorer.exe', [file], () => {}) }
if (platform === 'darwin') { execFile('open', [work], () => {}); execFile('open', ['-a', 'TextEdit', file], () => {}) }

let seen = []
if (platform !== 'linux') {
  for (let i = 0; i < 30; i++) {
    nudge(); await sleep(3000)
    seen = (await state(page)).live.items
    if (['file', 'folder', 'app'].every(kind => seen.some(item => item.kind === kind))) break
  }
  console.log('Seen:', seen.map(item => `${item.kind} ${item.title} (${item.target})`).join('\n      '))
  assert.ok(seen.some(item => item.kind === 'file' && item.title.normalize() === name.normalize()), 'the open document was noticed')
  assert.ok(seen.some(item => item.kind === 'folder'), 'the open folder was noticed')
  assert.ok(seen.some(item => item.kind === 'app'), 'open apps were noticed')
}
screen(`${platform}-live.png`)

await page.evaluate(() => { const input = document.querySelector('.bar input'); input.value = 'Write the introduction'; input.dispatchEvent(new Event('input', { bubbles: true })) })
await press(page, 'Mark my place')
await sleep(800)
let { marks } = await state(page)
assert.equal(marks.length, 1)
screen(`${platform}-mark.png`)
if (platform !== 'linux') {
  assert.equal(marks[0].note, 'Write the introduction')
  const id = marks[0].items.find(item => item.kind === 'file').id
  assert.deepEqual(await page.evaluate((mark, item) => window.leftmark.pickUp(mark, [item]), marks[0].id, id), { opened: 1, failed: [] })
}

if (platform !== 'linux') {
  // The bar that opens over other apps with the keyboard shortcut.
  if (platform === 'win32') execFileSync('powershell.exe', ['-NoProfile', '-Command', "(New-Object -ComObject WScript.Shell).SendKeys('^%l')"])
  else execFileSync('osascript', ['-e', 'tell application "System Events" to keystroke "l" using {command down, option down}'])
  let quick
  for (let i = 0; i < 20 && !quick; i++) { await sleep(500); quick = (await app.browser.pages()).find(p => p.url().includes('quick=1')) }
  assert.ok(quick, 'the shortcut opened the bar')
  await sleep(1500); screen(`${platform}-bar.png`)
  await quick.evaluate(() => { document.querySelector('input').value = 'From the bar'; document.querySelector('form').requestSubmit() })
  await sleep(1000)
  assert.equal((await state(page)).marks[0].note, 'From the bar')
}

const before = (await state(page)).marks.length
const code = await page.evaluate(() => window.leftmark.phoneLink(true))
if (code.text) {
  const link = readLinkText(code.text)
  link.hosts = ['127.0.0.1']
  const post = async (url, body) => { const r = await fetch(url, { method: 'POST', body: JSON.stringify(body) }); if (!r.ok) throw new Error(r.status); return r.json() }
  const at = Date.now()
  const answer = await callSync(link, { device: 'Phone#1', marks: [{ id: 'phonemark1', title: 'From the phone', note: '', at, startedAt: at, updatedAt: at, device: 'Phone#1', items: [{ id: 't1', kind: 'tab', target: 'https://example.com/', title: 'Example' }] }] }, post)
  assert.equal(answer.marks.length, before + 1)
  assert.equal((await fetch('http://127.0.0.1:47616/sync', { method: 'POST', body: '{}' })).status, 400)
} else console.log('Phone link:', code.error)
// A web page must not be able to talk to the extension's door.
assert.equal((await fetch('http://127.0.0.1:47615/tabs', { method: 'POST', body: '{}', headers: { origin: 'https://evil.com' } })).status, 403)

await press(page, 'Settings')
await sleep(2500)
await page.evaluate(name => [...document.querySelectorAll('.set')].find(row => row.textContent.includes(name)).querySelector('button').click(), cloud[0] === 'google' ? 'Google Drive' : 'iCloud Drive')
assert.ok(await page.evaluate(() => document.querySelector('.about').textContent.includes('Atik Bin Masud')), 'the credit is shown')
await page.waitForSelector('.ask')
await page.evaluate(() => { for (const input of document.querySelectorAll('.ask input')) input.value = 'correct horse'; document.querySelector('.ask').requestSubmit() })
await page.waitForFunction(() => document.body.textContent.includes('Backing up to'), { timeout: 15000 })
screen(`${platform}-backup.png`)
const backupFile = readdirSync(join(cloud[1], 'Leftmark')).find(name => name.endsWith('.leftmark'))
const saved = await openBackup(readFileSync(join(cloud[1], 'Leftmark', backupFile), 'utf8'), 'correct horse')
assert.equal(saved.marks.length, (await state(page)).marks.length, 'the backup holds every mark')

const total = (await state(page)).marks.length
await stop(app)
assert.ok(existsSync(join(profile, 'leftmark.data')))
assert.ok(!readFileSync(join(profile, 'leftmark.data')).includes('introduction'), 'what is stored cannot be read')
app = await start()
await sleep(1500)
assert.equal((await state(app.page)).marks.length, total, 'marks are still there after a restart')
await stop(app)
console.log('Everything works on', platform)
process.exit()
