import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = process.cwd()
const read = (rel) => readFileSync(join(root, rel), 'utf8')

const titlebar = read('src/components/WindowTitleBar.tsx')
const mainContent = read('src/components/MainContent/index.tsx')
const layout = read('src/app/layout.tsx')
const themeCtx = read('src/contexts/ThemeContext.tsx')
const tauriConf = JSON.parse(read('src-tauri/tauri.conf.json'))

const PALETTE =
  /\b(?:bg|text|border|ring|from|to|via|fill|stroke|divide|placeholder|outline|accent|decoration)-(?:gray|white|black|blue|red|green|amber|yellow|indigo|purple|pink|emerald|cyan|sky|violet|rose|orange|teal|lime|fuchsia|slate|zinc|neutral|stone)(?:-[0-9]{2,3})?\b/

describe('integrated custom title bar', () => {
  it('configures a frameless shadowed Tauri window without hardcoded Light theme', () => {
    const win = tauriConf.app.windows[0]
    assert.equal(win.decorations, false, 'window must use frameless decorations: false')
    assert.equal(win.shadow, true, 'window must preserve native shadow & resize border')
    assert.equal(win.theme, undefined, 'window must not hardcode a static OS theme')

    const perms = tauriConf.app.security.capabilities[0].permissions
    for (const req of [
      'core:window:allow-minimize',
      'core:window:allow-toggle-maximize',
      'core:window:allow-close',
      'core:window:allow-start-dragging',
      'core:window:allow-is-maximized',
      'core:window:allow-set-theme',
    ]) {
      assert.ok(perms.includes(req), `capability must grant ${req}`)
    }
  })

  it('uses semantic design tokens only and respects reduced motion', () => {
    assert.ok(!PALETTE.test(titlebar), 'WindowTitleBar must not hardcode raw palette colors')
    assert.doesNotMatch(titlebar, /hover:bg-accent\b/, 'WindowTitleBar must not use hover:bg-accent')
    assert.match(titlebar, /motion-reduce:transition-none/, 'transitions must respect reduced motion')
  })

  it('exposes drag region and accessible window control buttons', () => {
    assert.match(titlebar, /data-tauri-drag-region/, 'title bar must expose native drag region')
    assert.match(titlebar, /aria-label="Minimize window"/, 'minimize button must be labeled')
    assert.match(titlebar, /Maximize window/, 'maximize button must be labeled')
    assert.match(titlebar, /Restore window/, 'restore state must be labeled')
    assert.match(titlebar, /aria-label="Close window"/, 'close button must be labeled')
  })

  it('mounts inside MainContent and floating during onboarding/loading, and syncs window theme', () => {
    assert.match(mainContent, /<WindowTitleBar/, 'MainContent must mount WindowTitleBar')
    assert.match(layout, /<WindowTitleBar floating/, 'layout must mount floating WindowTitleBar for onboarding/loading')
    assert.match(themeCtx, /setTheme\(resolved\)/, 'ThemeContext must sync Tauri window theme')
  })
})
