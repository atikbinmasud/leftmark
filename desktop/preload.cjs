const { contextBridge, ipcRenderer } = require('electron')
const call = name => (...args) => ipcRenderer.invoke('leftmark', name, ...args)
const names = ['getState', 'markNow', 'edit', 'remove', 'pickUp', 'setSettings', 'start', 'phoneLink', 'showExtension', 'askAccess',
  'forgetBrowsers', 'eraseAll', 'closeQuick', 'dropLive', 'restore', 'cloudFolders', 'setBackup', 'backUpNow', 'chooseBackup', 'restoreBackup', 'openAuthor']
contextBridge.exposeInMainWorld('leftmark', {
  ...Object.fromEntries(names.map(name => [name, call(name)])),
  onChange: listener => { ipcRenderer.on('changed', () => listener()) },
  onCommand: listener => { ipcRenderer.on('command', (_event, command) => listener(command)) }
})
