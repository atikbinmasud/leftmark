const DOOR = 'http://127.0.0.1:47615'
let timer

async function post(path, body, token) {
  const response = await fetch(DOOR + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) },
    body: JSON.stringify(body)
  })
  return { status: response.status, body: await response.json().catch(() => ({})) }
}

/** Sends the address and title of each open tab to Leftmark on this computer, and nowhere else. */
async function sendTabs() {
  const { token } = await chrome.storage.local.get('token')
  if (!token) return
  const tabs = (await chrome.tabs.query({}))
    .filter(tab => !tab.incognito && /^https?:/.test(tab.url || ''))
    .map(tab => ({ url: tab.url, title: tab.title || '' }))
  try {
    const { status } = await post('/tabs', { tabs }, token)
    if (status === 401) await chrome.storage.local.set({ token: null, state: 'off' })
    else await chrome.storage.local.set({ state: status === 200 ? 'on' : 'away' })
  } catch { await chrome.storage.local.set({ state: 'away' }) }
}
function soon() { clearTimeout(timer); timer = setTimeout(sendTabs, 1500) }

async function connect(code) {
  await chrome.storage.local.set({ state: 'waiting', code })
  const brands = navigator.userAgentData?.brands?.map(brand => brand.brand) || []
  const browser = ['Microsoft Edge', 'Brave', 'Opera', 'Google Chrome'].find(name => brands.includes(name)) || 'your browser'
  try {
    const asked = await post('/connect', { code, browser })
    if (asked.status !== 200) return chrome.storage.local.set({ state: 'off' })
    for (let i = 0; i < 120; i++) {
      await new Promise(resolve => setTimeout(resolve, 1000))
      const answer = await post('/connect/answer', { id: asked.body.id })
      if (answer.status === 202) continue
      if (!answer.body.token) break
      await chrome.storage.local.set({ token: answer.body.token, state: 'on' })
      return sendTabs()
    }
    await chrome.storage.local.set({ state: 'off' })
  } catch { await chrome.storage.local.set({ state: 'missing' }) }
}

chrome.runtime.onMessage.addListener((message, _sender, reply) => {
  if (message.connect) connect(message.connect)
  if (message.disconnect) chrome.storage.local.set({ token: null, state: 'off' })
  reply(true)
})
chrome.tabs.onCreated.addListener(soon)
chrome.tabs.onRemoved.addListener(soon)
chrome.tabs.onUpdated.addListener((_id, change) => { if (change.url || change.title) soon() })
chrome.alarms.onAlarm.addListener(sendTabs)
chrome.alarms.create('tabs', { periodInMinutes: 1 })
chrome.runtime.onStartup.addListener(soon)
soon()
