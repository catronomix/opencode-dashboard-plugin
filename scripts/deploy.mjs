/**
 * Copies the built plugin into the local OpenCode plugin directory.
 *
 * `dist/` is the compiled output of `npm run build` (tsup), so the installed
 * copy is exactly what npm would ship: ESM with the JSX already transformed by
 * babel-preset-solid. OpenCode resolves `@opencode/plugin`, `@opentui/*` and
 * `solid-js` from its own runtime, so no node_modules are needed (and a local
 * copy would shadow the host instances).
 */
import { copyFile, mkdir, readdir, rm } from "node:fs/promises"
import { existsSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const root = dirname(fileURLToPath(new URL("../package.json", import.meta.url)))
const source = join(root, "dist")
const target = join(homedir(), ".config", "opencode", "plugins", "session-dashboard")

if (!existsSync(join(source, "tui.js"))) {
  console.error(`${source} has no tui.js; run \`npm run build\` first (or \`npm run deploy\`, which builds)`)
  process.exit(1)
}

await rm(target, { recursive: true, force: true })
await mkdir(target, { recursive: true })

const entries = await readdir(source)
let copied = 0
for (const entry of entries) {
  if (!/\.js$/.test(entry)) continue
  await copyFile(join(source, entry), join(target, entry))
  copied++
}

console.log(`deployed ${copied} built file(s) to ${target}`)
