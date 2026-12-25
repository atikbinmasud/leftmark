import { build } from 'esbuild'
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'

const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const options = { bundle: true, format: 'iife', target: 'es2022', minify: true, legalComments: 'none', define: { __VERSION__: JSON.stringify(version) } }

rmSync('dist', { recursive: true, force: true })
for (const [folder, entry] of [['dist/ui', 'ui/app.js'], ['dist/phone', 'mobile/index.js']]) {
  mkdirSync(folder, { recursive: true })
  cpSync('ui/index.html', folder + '/index.html')
  cpSync('ui/style.css', folder + '/style.css')
  await build({ ...options, entryPoints: [entry], outfile: folder + '/app.js' })
}
const manifest = JSON.parse(readFileSync('extension/manifest.json', 'utf8'))
if (manifest.version !== version) writeFileSync('extension/manifest.json', JSON.stringify({ ...manifest, version }, null, 2) + '\n')
