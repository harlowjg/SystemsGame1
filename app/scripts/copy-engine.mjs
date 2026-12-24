// Copies the release engine from the cargo target-dir into resources/engine/.
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const cfg = readFileSync(join(app, '../engine-rs/.cargo/config.toml'), 'utf8')
const m = cfg.match(/target-dir\s*=\s*"([^"]+)"/)
const target = m ? m[1] : join(app, '../engine-rs/target')
const exe = process.platform === 'win32' ? 'systems-engine.exe' : 'systems-engine'
mkdirSync(join(app, 'resources/engine'), { recursive: true })
copyFileSync(join(target, 'release', exe), join(app, 'resources/engine', exe))
console.log(`copied ${exe}`)
