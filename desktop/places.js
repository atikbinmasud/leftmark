import { readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

/** A drive that is not connected can take very long to answer, so nobody waits for it. */
async function isFolder(path) {
  const slow = new Promise(done => setTimeout(done, 1500, false))
  return Promise.race([stat(path).then(found => found.isDirectory(), () => false), slow])
}
async function first(paths) {
  const found = await Promise.all(paths.map(isFolder))
  return paths[found.indexOf(true)] || null
}

/** Finds the folders that Google Drive and iCloud Drive keep in step with the cloud. */
export async function cloudFolders() {
  const home = homedir()
  if (process.platform === 'darwin') {
    const storage = join(home, 'Library', 'CloudStorage')
    const accounts = (await readdir(storage).catch(() => [])).filter(name => name.startsWith('GoogleDrive-'))
    return {
      google: await first([...accounts.map(name => join(storage, name, 'My Drive')), join(home, 'My Drive')]),
      apple: await first([join(home, 'Library', 'Mobile Documents', 'com~apple~CloudDocs')])
    }
  }
  const letters = process.platform === 'win32' ? [...'GDEFHIJKLMNOPQRSTUVWXYZ'].map(letter => letter + ':\\My Drive') : []
  return { google: await first([...letters, join(home, 'My Drive')]), apple: await first([join(home, 'iCloudDrive')]) }
}
