import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = process.cwd()
const read = (rel) => readFileSync(join(root, rel), 'utf8')

describe('Meeting Notes local file, folder, and media attachments', () => {
  const helper = read('src/lib/noteAttachments.ts')
  const editor = read('src/components/BlockNoteEditor/Editor.tsx')
  const summaryView = read('src/components/AISummary/BlockNoteSummaryView.tsx')
  const notesTab = read('src/components/MeetingWorkspace/NotesTab.tsx')
  const globalsCss = read('src/app/globals.css')
  const tauriConf = JSON.parse(read('src-tauri/tauri.conf.json'))
  const rustAttachments = read('src-tauri/src/api/attachments.rs')

  it('wires uploadFile and resolveFileUrl into both BlockNote editors', () => {
    assert.match(editor, /uploadFile/)
    assert.match(editor, /resolveFileUrl:\s*resolveNoteAttachmentUrl/)
    assert.match(summaryView, /uploadFile/)
    assert.match(summaryView, /resolveFileUrl:\s*resolveNoteAttachmentUrl/)
  })

  it('supports image, audio, video, generic file, and local folder attachments', () => {
    assert.match(helper, /api_save_note_attachment/)
    assert.match(helper, /api_read_note_attachment/)
    assert.match(helper, /api_pick_note_folder/)
    assert.match(helper, /api_open_note_attachment/)
    assert.match(notesTab, /Attach File/)
    assert.match(notesTab, /Link Folder/)
  })

  it('allows local blob URLs for inline image and audio/video playback without opening remote hosts', () => {
    const csp = tauriConf.app.security.csp
    assert.match(csp['img-src'], /\bblob:/)
    assert.match(csp['media-src'], /\bblob:/)
    assert.ok(!csp['media-src'].includes('*'))
    assert.equal(tauriConf.app.security.assetProtocol.enable, false)
  })

  it('confines attachment file operations via path_guard in Rust', () => {
    assert.match(rustAttachments, /resolve_within\(/)
    assert.match(rustAttachments, /MAX_ATTACHMENT_BYTES/)
    assert.match(rustAttachments, /blocking_pick_folder/)
  })

  it('styles BlockNote file placeholders with semantic theme tokens for Dark Mode', () => {
    assert.match(globalsCss, /\.bn-add-file-button/)
    assert.match(globalsCss, /\.bn-file-default-preview/)
  })
})
