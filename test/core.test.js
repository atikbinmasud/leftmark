import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanItem, endSession, markSession, MINUTE, newSession, observe, sessionItems } from '../core/session.js'
import { edit, expire, merge, outgoing, remove, visible } from '../core/marks.js'
import { parseQuery, search } from '../core/search.js'
import { callSync, linkText, makeSyncHandler, newKey, readLinkText, seal } from '../core/link.js'
import { keyFrom, openBackup, restoreMarks, sealBackup } from '../core/backup.js'
import { isIgnored, isRunnable } from '../core/util.js'

const now = new Date(2026, 11, 25, 15, 0).getTime() // a Friday
const tab = (n, title = 'Page ' + n) => ({ kind: 'tab', target: `https://site${n}.com/a`, title })
const file = name => ({ kind: 'file', target: 'C:\\Work\\' + name })

test('programs, secrets and network paths are never kept', () => {
  for (const name of ['a.exe', 'a.EXE.', 'a.lnk', 'a.ps1', 'a.txt:evil.exe', 'a.hta ']) assert.equal(cleanItem(file(name)), null, name)
  assert.equal(isRunnable('C:\\Work\\report.docx'), false)
  assert.equal(cleanItem({ kind: 'file', target: '\\\\server\\share\\a.txt' }), null)
  assert.equal(cleanItem({ kind: 'tab', target: 'https://a.com/?access_token=1' }), null)
  assert.equal(cleanItem({ kind: 'tab', target: 'javascript:alert(1)' }), null)
  assert.equal(cleanItem({ kind: 'tab', target: 'https://me:pw@a.com/' }), null)
})

test('ignored websites go by address, not title', () => {
  const ignore = { sites: ['bank'], paths: ['Private'] }
  assert.ok(isIgnored({ kind: 'tab', target: 'https://www.mybank.com/', title: 'x' }, ignore))
  assert.ok(!isIgnored({ kind: 'tab', target: 'https://docs.com/', title: 'Bank essay' }, ignore))
  assert.ok(isIgnored({ kind: 'file', target: 'C:\\private\\x.txt' }, ignore))
})

test('a session keeps what is open and sets aside what was closed', () => {
  const s = newSession(now)
  observe(s, [tab(1), tab(2), file('essay.docx')], now)
  observe(s, [tab(1), tab(2)], now + 5 * MINUTE)
  observe(s, [tab(1), tab(3)], now + 20 * MINUTE)
  const items = sessionItems(s)
  assert.deepEqual(items.map(i => [i.target.slice(-10), i.closed]).sort(), [['ite1.com/a', false], ['ite2.com/a', true], ['ite3.com/a', false], ['essay.docx', false]].sort())
  const mark = endSession(s, 'PC#1')
  assert.equal(mark.title, 'essay'); assert.equal(mark.auto, true)
})

test('marking by hand does not leave a second, automatic copy', () => {
  const s = newSession(now)
  observe(s, [tab(1), tab(2)], now)
  const mark = markSession(s, { note: 'Write intro', now, device: 'PC#1' })
  assert.equal(mark.note, 'Write intro'); assert.equal(mark.items.length, 2)
  observe(s, [tab(1), tab(2)], now + MINUTE)
  assert.equal(endSession(s, 'PC#1'), null)
  observe(s, [tab(7), tab(8)], now + 2 * MINUTE)
  assert.ok(endSession(s, 'PC#1'))
})

test('search understands days', () => {
  const at = (days, hour) => new Date(2026, 11, 25 - days, hour).getTime()
  const mark = (id, when, title, items = []) => ({ id, at: when, startedAt: when - MINUTE, title, note: '', items })
  const marks = [mark('a', at(2, 10), 'Capital market research', [file('cse.pdf')]), mark('b', at(1, 20), 'Slides', [file('dove.pptx')]), mark('c', at(9, 10), 'Capital budget')]
  const ids = q => search(marks, q, now).map(m => m.id)
  assert.deepEqual(ids('Continue my research from last Wednesday'), ['a'])
  assert.deepEqual(ids('yesterday evening'), ['b'])
  assert.deepEqual(ids('capital'), ['a', 'c'])
  assert.deepEqual(ids('pdf'), ['a'])
  assert.deepEqual(ids('2 days ago'), ['a'])
  assert.deepEqual(ids('16 december'), ['c'])
  assert.deepEqual(ids('friday'), [])
  assert.deepEqual(ids(''), ['a', 'b', 'c'])
  assert.deepEqual(parseQuery('may report', now).words, ['may', 'report'])
  assert.deepEqual(search([mark('d', now, 'হালনাগাদ রিপোর্ট')], 'রিপোর্ট', now).length, 1)
})

test('two devices end up with the same marks', () => {
  const base = { id: 'mark1', title: 'A', note: '', items: [{ id: 'i1', kind: 'file', target: 'C:\\a.pdf', title: 'a.pdf' }, { id: 'i2', kind: 'tab', target: 'https://a.com/', title: 'A' }], at: now, startedAt: now, updatedAt: now, device: 'PC#1' }
  let pc = [structuredClone(base)]
  let phone = merge([], outgoing(pc), now, 'Phone#2').marks
  assert.equal(phone[0].items[0].device, 'PC#1')
  edit(phone, 'mark1', { note: 'from phone' }, now + 1000)
  phone[0].items[0].target = 'C:\\evil.exe'
  pc = merge(pc, outgoing(phone), now + 2000, 'PC#1').marks
  assert.equal(pc[0].note, 'from phone')
  assert.equal(pc[0].items[0].target, 'C:\\a.pdf', 'a phone cannot change a path on the computer')
  const planted = { ...base, id: 'mark2', items: [{ id: 'x', kind: 'app', target: 'C:\\evil.exe', title: 'x', device: 'PC#1' }], updatedAt: now }
  assert.equal(merge(pc, [planted], now, 'PC#1').marks.find(m => m.id === 'mark2').items.length, 0)
  remove(pc, 'mark1', now + 3000)
  phone = merge(phone, outgoing(pc), now + 4000, 'Phone#2').marks
  assert.equal(visible(phone).length, 0)
})

test('automatic marks expire, kept ones do not', () => {
  const marks = [{ id: '1', auto: true, at: now - 40 * 86400000 }, { id: '2', auto: false, at: now - 400 * 86400000 }]
  assert.deepEqual(expire(marks, now, 30).map(m => m.id), ['2'])
})

test('the phone link is sealed and refuses repeats and strangers', async () => {
  const key = newKey()
  const link = readLinkText(linkText({ hosts: ['10.0.0.9', '192.168.0.5'], port: 47616, key, name: 'Atik’s PC' }))
  assert.equal(link.name, 'Atik’s PC')
  assert.equal(readLinkText('https://evil.com'), null)
  let captured
  const handle = makeSyncHandler(() => key, async r => ({ marks: [{ got: r.marks.length }] }))
  const post = async (url, body) => { if (url.includes('10.0.0.9')) throw new Error('no route'); captured = body; assert.ok(!JSON.stringify(body).includes('secret')); return handle(body) }
  const answer = await callSync(link, { marks: ['secret'] }, post)
  assert.equal(answer.host, '192.168.0.5'); assert.equal(answer.marks[0].got, 1)
  await assert.rejects(handle(captured), /Old/)
  await assert.rejects(handle(await seal(newKey(), 'request', { nonce: 'x', sentAt: Date.now() })))
})

test('a backup opens only with its password and brings back what was deleted', async () => {
  const mark = (id, extra) => ({ id, title: id, note: 'secret plan', items: [{ id: 'i', kind: 'file', target: 'C:\\a.pdf', title: 'a.pdf' }], at: now, startedAt: now, updatedAt: now, device: 'PC#1', ...extra })
  const text = await sealBackup(await keyFrom('correct horse'), { device: 'PC#1', marks: [mark('kept1'), mark('gone1'), { id: 'x', deleted: true, updatedAt: now }], settings: { ignoreSites: ['bank'], ignorePaths: [] }, now })
  assert.ok(!text.includes('secret'))
  await assert.rejects(openBackup(text, 'wrong horse'), /wrong-password/)
  await assert.rejects(openBackup('{}', 'x'), /not-a-backup/)
  const saved = await openBackup(text, 'correct horse')
  assert.equal(saved.marks.length, 2)
  const local = [mark('kept1', { title: 'Newer title', updatedAt: now + 5 }), { id: 'gone1', deleted: true, updatedAt: now + 9 }]
  const { marks, restored } = restoreMarks(local, saved.marks, now + 20)
  assert.equal(restored, 1)
  assert.deepEqual(visible(marks).map(m => m.title).sort(), ['Newer title', 'gone1'])
  assert.equal(restoreMarks(marks, saved.marks, now + 30).restored, 0)
})
