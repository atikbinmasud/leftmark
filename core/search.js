import { extension, host } from './util.js'

const DAY = 86_400_000
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
const PARTS = { morning: [5, 12], afternoon: [12, 17], evening: [17, 22], night: [18, 29], tonight: [17, 29] }
const FILLER = new Set(('continue resume reopen open find show get back pick up where was were i me my mine the a an that this ' +
  'what which working work on at in from of to for with when about and or left off did do had have it is session sessions ' +
  'everything all something please before after stuff thing things').split(' '))
const TYPES = {
  pdf: ['pdf'], pdfs: ['pdf'], doc: ['doc', 'docx'], document: ['doc', 'docx', 'pdf', 'odt', 'pages'], word: ['doc', 'docx'],
  sheet: ['xls', 'xlsx', 'csv', 'numbers'], spreadsheet: ['xls', 'xlsx', 'csv', 'numbers'], excel: ['xls', 'xlsx', 'csv'],
  slides: ['ppt', 'pptx', 'key'], presentation: ['ppt', 'pptx', 'key'], powerpoint: ['ppt', 'pptx'],
  image: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'heic'], picture: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'heic'],
  screenshot: ['png', 'jpg'], photo: ['jpg', 'jpeg', 'heic', 'png']
}

function dayStart(time, offset = 0) {
  const date = new Date(time)
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset).getTime()
}

/** Reads the "when" out of a sentence, in the person's own time zone. */
export function parseQuery(query, now) {
  let words = query.toLowerCase().replace(/[^\p{L}\p{N}\p{M}.\s-]/gu, ' ').split(/\s+/).map(w => w.replace(/^\.+|\.+$/g, '')).filter(Boolean)
  let from = null, to = null, part = null
  const take = (index, count) => words.splice(index, count)
  const range = (start, end) => { from = start; to = end }
  const find = (...options) => words.findIndex(word => options.includes(word))

  let i
  if ((i = words.findIndex((w, n) => /^\d+$/.test(w) && /^(day|week|month)s?$/.test(words[n + 1] || '') && words[n + 2] === 'ago')) >= 0) {
    const count = Number(words[i]) * (words[i + 1].startsWith('week') ? 7 : words[i + 1].startsWith('month') ? 30 : 1)
    const slack = words[i + 1].startsWith('day') ? 0 : words[i + 1].startsWith('week') ? 3 : 10
    range(dayStart(now, -count - slack), dayStart(now, -count + slack + 1)); take(i, 3)
  } else if ((i = words.findIndex((w, n) => (w === 'last' || w === 'this') && words[n + 1] === 'week')) >= 0) {
    // Weeks start on Sunday.
    const start = dayStart(now, -new Date(now).getDay())
    words[i] === 'this' ? range(start, now + 1) : range(dayStart(start, -7), start); take(i, 2)
  } else if ((i = words.findIndex((w, n) => (w === 'last' || w === 'this') && words[n + 1] === 'month')) >= 0) {
    const date = new Date(now), back = words[i] === 'last' ? 1 : 0
    range(new Date(date.getFullYear(), date.getMonth() - back, 1).getTime(), new Date(date.getFullYear(), date.getMonth() - back + 1, 1).getTime()); take(i, 2)
  } else if ((i = find('yesterday')) >= 0) {
    range(dayStart(now, -1), dayStart(now)); take(i, 1)
  } else if ((i = find('today', 'tonight')) >= 0) {
    range(dayStart(now), dayStart(now, 1)); if (words[i] === 'tonight') part = 'tonight'; take(i, 1)
  } else if ((i = words.findIndex(w => DAYS.includes(w))) >= 0) {
    // A day's name means the most recent one that has already ended or, for today's name, a week ago.
    const back = (new Date(now).getDay() - DAYS.indexOf(words[i]) + 7) % 7 || 7
    range(dayStart(now, -back), dayStart(now, -back + 1))
    words[i - 1] === 'last' ? take(i - 1, 2) : take(i, 1)
  } else if ((i = words.findIndex((w, n) => isMonth(w) && (isDay(words[n + 1]) || isDay(words[n - 1])))) >= 0) {
    const after = isDay(words[i + 1])
    const day = parseInt(after ? words[i + 1] : words[i - 1], 10)
    const month = MONTHS.findIndex(name => name.startsWith(words[i].slice(0, 3)))
    let date = new Date(new Date(now).getFullYear(), month, day)
    if (date.getTime() > now) date = new Date(date.getFullYear() - 1, month, day)
    range(date.getTime(), dayStart(date.getTime(), 1)); take(after ? i : i - 1, 2)
  }
  if ((i = words.findIndex(w => Object.hasOwn(PARTS, w))) >= 0) {
    part = words[i]; take(i, 1)
    if (from === null) range(dayStart(now), dayStart(now, 1))
  }
  const types = []
  words = words.filter(word => {
    if (FILLER.has(word) || word === 'last') return false
    if (Object.hasOwn(TYPES, word)) { types.push(TYPES[word]); return false }
    return true
  })
  return { from, to, part, types, words }
}

function isMonth(word) { return !!word && word.length >= 3 && MONTHS.some(name => name === word || name.slice(0, 3) === word) }
function isDay(word) { return /^([1-9]|[12]\d|3[01])(st|nd|rd|th)?$/.test(word || '') }

function inPart(time, part) {
  const [start, end] = PARTS[part]
  const hour = new Date(time).getHours()
  return (hour >= start && hour < end) || (end > 24 && hour < end - 24)
}

export function search(marks, query, now) {
  if (!query.trim()) return marks
  const { from, to, part, types, words } = parseQuery(query, now)
  const results = []
  for (const mark of marks) {
    const start = mark.startedAt || mark.at
    if (from !== null && !(mark.at >= from && start < to)) continue
    if (part && !inPart(mark.at, part) && !inPart(start, part)) continue
    if (!types.every(list => mark.items.some(item => item.kind === 'file' && list.includes(extension(item.target))))) continue
    let score = 0
    const found = words.every(word => {
      const starts = value => (value || '').toLowerCase().split(/[^\p{L}\p{N}\p{M}]+/u).some(piece => piece.startsWith(word))
      if (starts(mark.title)) score += 6
      else if (starts(mark.note)) score += 4
      else if (mark.items.some(item => starts(item.title))) score += 2
      else if (mark.items.some(item => starts(item.kind === 'tab' ? host(item.target) + ' ' + item.target : item.target))) score += 1
      else return false
      return true
    })
    if (found) results.push({ mark, score })
  }
  return results.sort((a, b) => b.score - a.score || b.mark.at - a.mark.at).map(result => result.mark)
}
