// The Balance and New menus: the balance file (userData/balance.toml) and fresh worlds.
// A world made by New starts with built-in values, so an applied balance file is re-applied.
import { client, command, say } from './engineClient'
import { EngineError } from './protocol'
import { store } from './store'

export type NewKind = 'slice' | 'reference' | 'sandbox'

/** True from a successful apply until a reset: New worlds get the file too. */
let applied = false

export function _resetForTests(): void {
  applied = false
}

/** Fetches the catalog again: tuning (a balance file, a reset, a load, a New world) changes it. */
export async function refreshCatalog(): Promise<void> {
  try {
    store.set({ catalog: await client.catalog() })
  } catch (e) {
    say(String(e))
  }
}

async function apply(path: string): Promise<boolean> {
  try {
    await client.request({ cmd: 'tune', path })
  } catch (e) {
    say(`Balance file not applied: ${e instanceof EngineError ? e.message : String(e)}`)
    return false
  }
  applied = true
  await refreshCatalog()
  return true
}

export async function applyBalanceAtStart(): Promise<void> {
  const path = await window.sg.balancePath()
  if (!(await window.sg.exists(path))) return
  if (await apply(path)) say('Balance file applied')
}

export async function applyBalance(): Promise<void> {
  const path = await window.sg.balancePath()
  if (!(await window.sg.exists(path))) {
    say('No balance file yet: use "Edit balance file" first')
    return
  }
  if (await apply(path)) say('Balance file applied')
}

export async function resetBalance(): Promise<void> {
  await command({ cmd: 'tune', reset: true })
  applied = false
  await refreshCatalog()
  say('Built-in balance restored')
}

/** Writes the current values to the file if it is missing, then opens it in the system editor. */
export async function editBalance(): Promise<void> {
  const path = await window.sg.balancePath()
  if (!(await window.sg.exists(path))) await command({ cmd: 'tune-dump', path })
  const err = await window.sg.openPath(path)
  if (err) say(`Could not open ${path}: ${err}`)
}

export async function newWorld(kind: NewKind): Promise<void> {
  if (kind === 'reference') {
    // The balance goes in between `new` and the build: placing reads knob defaults and battery
    // charge from the catalog, so the line must be built under it (as systems-cli --tune does).
    const errors = await window.sg.runReference(applied ? await window.sg.balancePath() : undefined)
    if (errors.length) say(`Reference line: ${errors.join('; ')}`)
    await refreshCatalog()
    return
  }
  await command({ cmd: 'new', scenario: kind })
  if (applied) {
    const path = await window.sg.balancePath()
    if (await apply(path)) return
  }
  await refreshCatalog()
}
