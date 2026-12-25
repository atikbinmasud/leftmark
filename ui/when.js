const DAY = 86_400_000
const format = options => new Intl.DateTimeFormat(undefined, options)
const clock = format({ hour: 'numeric', minute: '2-digit' })
const midnight = time => new Date(time).setHours(0, 0, 0, 0)

export function dayName(time, now = Date.now()) {
  const days = Math.round((midnight(now) - midnight(time)) / DAY)
  if (days <= 0) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days < 7) return format({ weekday: 'long' }).format(time)
  const sameYear = new Date(time).getFullYear() === new Date(now).getFullYear()
  return format({ day: 'numeric', month: 'long', ...(sameYear ? {} : { year: 'numeric' }) }).format(time)
}
export function span(start, end) {
  const from = clock.format(start), to = clock.format(end)
  const day = dayName(end)
  return end - start < 60_000 || from === to ? `${day} at ${to}` : midnight(start) === midnight(end) ? `${day}, ${from} to ${to}` : `${dayName(start)} ${from} to ${day.toLowerCase()} ${to}`
}
export function ago(time, now = Date.now()) {
  const minutes = Math.round((now - time) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  return minutes < 24 * 60 ? `${Math.round(minutes / 60)} h ago` : dayName(time, now)
}
