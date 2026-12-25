const $ = id => document.getElementById(id)
const views = {
  off: ['Connect to Leftmark', 'Leftmark can then bring your tabs back. They are sent to the app on this computer and nowhere else.', 'Connect'],
  waiting: ['Check this code', 'Leftmark is asking to connect. Accept if it shows the same code.', ''],
  on: ['Connected', 'Leftmark remembers your open tabs. Private windows are never included.', 'Disconnect'],
  away: ['Leftmark is not open', 'Your tabs will be remembered again once the app is running.', 'Disconnect'],
  missing: ['Leftmark is not open', 'Open the app on this computer, then try again.', 'Try again']
}
async function draw() {
  const { state = 'off', code } = await chrome.storage.local.get(['state', 'code'])
  const [title, text, button] = views[state]
  $('title').textContent = title
  $('text').textContent = text
  $('code').hidden = state !== 'waiting'
  $('code').textContent = code || ''
  $('button').hidden = !button
  $('button').textContent = button
  $('button').className = state === 'on' || state === 'away' ? 'quiet' : ''
}
$('button').addEventListener('click', async () => {
  const { state = 'off' } = await chrome.storage.local.get('state')
  if (state === 'on' || state === 'away') return chrome.runtime.sendMessage({ disconnect: true })
  const code = String(1000 + crypto.getRandomValues(new Uint32Array(1))[0] % 9000)
  chrome.runtime.sendMessage({ connect: code })
})
chrome.storage.onChanged.addListener(draw)
draw()
