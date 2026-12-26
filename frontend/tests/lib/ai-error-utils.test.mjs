import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = process.cwd()
const read = (rel) => readFileSync(join(root, rel), 'utf8')

// Lightweight pure TS-free check + source contract checks across all 4 AI error surfaces
describe('AI missing-model and provider error UX', () => {
  const helper = read('src/lib/aiErrorUtils.ts')
  const contextDetail = read('src/app/context/context-detail-client.tsx')
  const summaryHook = read('src/hooks/meeting-details/useSummaryGeneration.ts')
  const overviewTab = read('src/components/MeetingWorkspace/OverviewTab.tsx')
  const tasksTab = read('src/components/MeetingWorkspace/TasksTab.tsx')
  const dailyHook = read('src/hooks/daily/useDailyBrief.ts')
  const dailySection = read('src/components/DailyMeeting/DailyBriefSection.tsx')
  const platformHook = read('src/hooks/usePlatform.ts')

  it('aiErrorUtils maps missing built-in models to friendly names and Model Library CTA', () => {
    assert.match(helper, /model file not found/i)
    assert.match(helper, /please download the model/i)
    assert.match(helper, /'qwen3\.5:4b':\s*'Qwen 3\.5 4B'/)
    assert.match(helper, /Settings → Models/)
    assert.match(helper, /showModelLibraryAction:\s*true/)
  })

  it('strips internal Context Memory UUID wrappers and local file paths', () => {
    assert.match(helper, /context memory extraction failed for meeting/)
    assert.match(helper, /\[A-Za-z\]:\\\\/)
  })

  it('Context Memory rebuild uses parseAiActionError, closes modal on model error, and offers Open Models CTA', () => {
    assert.match(contextDetail, /parseAiActionError\(/)
    assert.match(contextDetail, /if \(parsed\.showModelLibraryAction\)[\s\S]*?setRebuildOpen\(false\)/)
    assert.match(contextDetail, /\/settings\?tab=models/)
  })

  it('Summary, Meeting Intelligence, and Daily Brief all surface actionable Settings -> Models recovery', () => {
    assert.match(summaryHook, /parseAiActionError\(/)
    assert.match(summaryHook, /\/settings\?tab=models/)
    assert.match(overviewTab, /parseAiActionError\(/)
    assert.match(overviewTab, /Open Model Library/)
    assert.match(tasksTab, /parseAiActionError\(/)
    assert.match(tasksTab, /Open Model Library/)
    assert.match(dailyHook, /parseAiActionError\(/)
    assert.match(dailySection, /Open Model Library/)
  })

  it('usePlatform guards optional OS plugin internals to avoid noisy console warnings', () => {
    assert.match(platformHook, /__TAURI_OS_PLUGIN_INTERNALS__/)
  })
})
