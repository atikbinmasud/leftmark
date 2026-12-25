// Run with: osascript -l JavaScript mac.js
// Prints JSON: open apps, the documents their windows show, and open Finder folders.
// It never reads window titles, keystrokes or the contents of any file.
function run() {
  const items = []
  const problems = []
  const toPath = url => decodeURIComponent(String(url).replace(/^file:\/\/(localhost)?/, ''))
  try {
    const events = Application('System Events')
    const processes = events.applicationProcesses.whose({ backgroundOnly: false })()
    for (const process of processes) {
      try {
        const name = process.name()
        if (name === 'Finder' || name === 'Leftmark' || name === 'Electron') continue
        items.push({ kind: 'app', target: process.applicationFile().posixPath(), title: name })
        for (const window of process.windows()) {
          try {
            const url = window.attributes.byName('AXDocument').value()
            if (url && String(url).startsWith('file://')) items.push({ kind: 'file', target: toPath(url) })
          } catch (e) {}
        }
      } catch (e) {}
    }
  } catch (e) { problems.push(String(e)) }
  try {
    const finder = Application('Finder')
    if (finder.running()) {
      for (const window of finder.finderWindows()) {
        try { items.push({ kind: 'folder', target: toPath(window.target().url()) }) } catch (e) {}
      }
    }
  } catch (e) { problems.push(String(e)) }
  return JSON.stringify({ items, problems })
}
