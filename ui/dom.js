/** Tiny element builder: h('p.meta', { onclick }, 'text', child) */
export function h(tag, props, ...children) {
  const [name, ...classes] = tag.split('.')
  const node = document.createElement(name)
  if (classes.length) node.className = classes.join(' ')
  if (props && (typeof props !== 'object' || props instanceof Node || Array.isArray(props))) { children.unshift(props); props = null }
  for (const [key, value] of Object.entries(props || {})) {
    if (value === undefined || value === null || value === false) continue
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value)
    else if (key === 'class') node.classList.add(...String(value).split(' ').filter(Boolean))
    else if (key in node && !key.includes('-')) node[key] = value
    else node.setAttribute(key, value === true && !key.startsWith('aria-') ? '' : value)
  }
  node.append(...children.flat(Infinity).filter(child => child !== null && child !== undefined && child !== false))
  return node
}

const paths = {
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  settings: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/>',
  trash: '<path d="M5 7h14M10 7V4.5h4V7M7 7l.8 12.5h8.4L17 7"/>',
  close: '<path d="m7 7 10 10M17 7 7 17"/>',
  file: '<path d="M7 3.5h6.5L18 8v12.5H7zM13.5 3.5V8H18"/>',
  folder: '<path d="M3.5 6.5h6l2 2.5h9v10h-17z"/>',
  app: '<rect x="4.5" y="4.5" width="15" height="15" rx="4"/><path d="M4.5 9h15"/>',
  pause: '<path d="M9 6v12M15 6v12"/>',
  play: '<path d="M8 5.5v13l10-6.5z"/>'
}
export function icon(name, size = 20) {
  const holder = document.createElement('template')
  holder.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`
  return holder.content.firstChild
}
export function ribbon(kind = '') {
  const holder = document.createElement('template')
  holder.innerHTML = '<div class="ribbon"><svg viewBox="0 0 24 104" preserveAspectRatio="none" aria-hidden="true"><path fill="currentColor" d="M0 0h24v104L12 93 0 104z"/></svg></div>'
  const node = holder.content.firstChild
  if (kind) node.classList.add(kind)
  return node
}
