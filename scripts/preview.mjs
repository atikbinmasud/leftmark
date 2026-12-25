// Draws the interface with sample data, for checking the design and for the pictures in the README.
import puppeteer from 'puppeteer-core'
import { mkdirSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

const out = process.argv[2] || 'release/preview'
mkdirSync(out, { recursive: true })
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox', '--allow-file-access-from-files'] })

function sample(platform, options) {
  const H = 3600000, now = Date.now(), pc = 'Study PC#a1', me = platform === 'android' ? 'My phone#b2' : pc
  let n = 0
  const it = (kind, target, title, extra) => ({ id: 'i' + n++, kind, target, title, ...extra })
  const tabs = [it('tab', 'https://www.dsebd.org/', 'Dhaka Stock Exchange'), it('tab', 'https://scholar.google.com/scholar?q=tax', 'digital payments and the tax base - Google Scholar'), it('tab', 'https://www.bb.org.bd/en/', 'Bangladesh Bank, publications'), it('tab', 'https://data.worldbank.org/indicator', 'Indicators | Data'), it('tab', 'https://docs.google.com/document/d/1', 'Literature notes')]
  const files = [it('file', 'C:\\Users\\Me\\Documents\\Research\\Digital payments draft.docx', 'Digital payments draft.docx'), it('file', 'C:\\Users\\Me\\Documents\\Research\\Sources\\Findex 2025.pdf', 'Findex 2025.pdf')]
  const mark = (id, ago, title, note, items, extra) => ({ id, title, note, items, at: now - ago * H, startedAt: now - (ago + 1.6) * H, auto: false, done: false, device: pc, updatedAt: now, ...extra })
  const state = {
    platform, material: false, version: '0.1.0', device: me,
    marks: [
      mark('m1', 20, 'Digital payments draft', 'Rewrite the second paragraph, then check the 2024 figure', [...tabs, ...files, it('folder', 'C:\\Users\\Me\\Documents\\Research\\Sources', 'Sources'), it('app', 'C:\\Word.exe', 'Microsoft Word'), it('tab', 'https://www.youtube.com/watch?v=1', 'Study music', { closed: true })]),
      mark('m2', 25, 'Campaign slides', 'Ask the group for the last chart', [it('tab', 'https://www.canva.com/design/1', 'Campaign slides'), it('file', 'C:\\Users\\Me\\Desktop\\Brief.pdf', 'Brief.pdf')]),
      mark('m3', 49, 'Ratio analysis', '', [it('file', 'C:\\Users\\Me\\Ratio analysis.xlsx', 'Ratio analysis.xlsx'), ...tabs.slice(0, 2)], { auto: true }),
      mark('m4', 74, 'Japanese homework', '', [it('file', 'C:\\Users\\Me\\Lesson 9.pdf', 'Lesson 9.pdf')], { done: true }),
      mark('m5', 170, 'Laptop comparison', 'Compare the two under 80,000', tabs.slice(1, 4))
    ],
    live: { startedAt: now - H, items: platform === 'android' ? tabs.slice(0, 2) : [...tabs.slice(0, 3), ...files.slice(0, 1), it('app', 'C:\\Word.exe', 'Microsoft Word')] },
    settings: { started: true, theme: 'system', gapMinutes: 30, keepDays: 30, greet: true, openAtLogin: true, ignoreSites: ['bank', 'paypal.com'], ignorePaths: ['Private'], paused: false, ...options },
    status: { browsers: [{ name: 'Google Chrome', active: true }], phoneLink: false, lastSync: now - 120000, computer: 'Study PC' }
  }
  const folders = async () => ({ google: 'G:\\\\My Drive', apple: null })
  const nothing = async () => ({ opened: 8, failed: [] })
  window.leftmark = new Proxy({ getState: async () => state, cloudFolders: folders, onChange() {}, onCommand: f => { window.command = f } }, { get: (o, k) => o[k] || nothing })
}

const url = pathToFileURL(resolve('dist/ui/index.html')).href
async function shot(name, platform, width, height, { dark, options, steps, search = '' } = {}) {
  const tabPage = await browser.newPage()
  tabPage.on('pageerror', error => { console.error(name, error.message); process.exitCode = 1 })
  tabPage.on('console', message => { if (message.type() === 'error') { console.error(name, message.text()); process.exitCode = 1 } })
  await tabPage.setViewport({ width, height, deviceScaleFactor: platform === 'android' ? 2 : 1.5 })
  await tabPage.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }])
  await tabPage.evaluateOnNewDocument(sample, platform, options || {})
  await tabPage.goto(url + search)
  await tabPage.waitForSelector('#app > *')
  if (steps) await steps(tabPage)
  await new Promise(done => setTimeout(done, 400))
  await tabPage.screenshot({ path: `${out}/${name}.png` })
  await tabPage.close()
}
const click = text => async tabPage => { await tabPage.evaluate(t => [...document.querySelectorAll('button')].find(b => b.textContent.includes(t) || b.getAttribute('aria-label') === t).click(), text) }

await shot('mark', 'win32', 1120, 760, { steps: click('Digital payments draft') })
await shot('mark-dark', 'win32', 1120, 760, { dark: true, steps: click('Digital payments draft') })
await shot('live', 'win32', 1120, 760)
await shot('settings', 'win32', 1120, 1500, { steps: click('Settings') })
await shot('backup', 'win32', 1120, 1500, { steps: async p => { await click('Settings')(p); await new Promise(r => setTimeout(r, 300)); await p.evaluate(() => [...document.querySelectorAll('.set')].find(e => e.textContent.includes('Google Drive')).querySelector('button').click()) } })
const down = async p => { await click('Settings')(p); await p.evaluate(() => { const s = document.querySelector('.scroll'); s.scrollTop = 1e5 }) }
await shot('about', 'win32', 1120, 760, { steps: down })
await shot('phone-about', 'android', 400, 860, { steps: down })
await shot('first', 'win32', 1120, 760, { options: { started: false } })
await shot('small', 'win32', 720, 520, { steps: click('Digital payments draft') })
await shot('quick', 'win32', 620, 132, { search: '?quick=1' })
await shot('phone-list', 'android', 400, 860)
await shot('phone-mark', 'android', 400, 860, { steps: click('Digital payments draft') })
await shot('phone-dark', 'android', 400, 860, { dark: true, steps: click('Digital payments draft') })
await shot('phone-settings', 'android', 400, 860, { steps: click('Settings') })
await shot('phone-first', 'android', 400, 860, { options: { started: false } })
await browser.close()
