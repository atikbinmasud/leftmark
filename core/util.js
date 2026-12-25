export const KINDS = ['tab', 'file', 'folder', 'app']

export function uid() {
  const bytes = crypto.getRandomValues(new Uint8Array(9))
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, 'a').replace(/\//g, 'b')
}

export function host(url) {
  try { return new URL(url).hostname.replace(/^www\./, '') } catch { return '' }
}

export function baseName(path) {
  return String(path).replace(/[\\/]+$/, '').split(/[\\/]/).pop() || String(path)
}

export function extension(path) {
  const name = baseName(path)
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
}

const SECRET_PARAMS = /[?&#](access_token|id_token|refresh_token|auth_token|reset_token|password|passwd|api_key|apikey|client_secret)=/i

/** Only ordinary web pages are kept. Links that carry a password or token are not. */
export function isKeepableUrl(url) {
  if (typeof url !== 'string' || url.length > 4000 || !/^https?:\/\//i.test(url)) return false
  if (SECRET_PARAMS.test(url)) return false
  try {
    const parsed = new URL(url)
    return !parsed.username && !parsed.password
  } catch { return false }
}

// Files that would run code when opened are never remembered as documents.
const RUNNABLE = new Set(('exe com bat cmd ps1 psm1 vbs vbe js jse wsf wsh msi msp msix appx scr pif hta cpl reg lnk url jar ' +
  'inf scf gadget application appref-ms settingcontent-ms library-ms search-ms chm iso img vhd vhdx ' +
  'app command sh bash zsh csh tool workflow action scpt scptd applescript pkg mpkg dmg terminal webloc inetloc fileloc py pyw rb pl desktop apk').split(' '))

export function isRunnable(path) {
  // Windows ignores trailing dots and spaces, so "a.exe. " still runs.
  const clean = String(path).replace(/[. ]+$/, '')
  return RUNNABLE.has(extension(clean)) || /:[^\\/]*$/.test(clean.slice(2))
}

export function isLocalPath(path) {
  if (typeof path !== 'string' || path.length > 2000 || /[\0\r\n]/.test(path)) return false
  return /^[a-z]:\\/i.test(path) || (path.startsWith('/') && !path.startsWith('//'))
}

export function itemKey(item) {
  if (item.kind === 'tab') return 'tab:' + item.target.replace(/#.*$/, '').replace(/\/$/, '')
  return item.kind + ':' + item.target.toLowerCase().replace(/[\\/]+$/, '')
}

/** `sites` are matched against a page's address (not its title); `paths` against files, folders and apps. */
export function isIgnored(item, { sites = [], paths = [] } = {}) {
  const [where, words] = item.kind === 'tab' ? [host(item.target), sites] : [item.target, paths]
  return words.some(word => word && where.toLowerCase().includes(word.toLowerCase()))
}
