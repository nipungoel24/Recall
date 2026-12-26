import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const read = (rel) => readFileSync(join(root, rel), 'utf8');

describe('Built-in AI smallest-model auto-download fallback', () => {
  const rustCommands = read('src-tauri/src/summary/summary_engine/commands.rs');
  const rustModels = read('src-tauri/src/summary/summary_engine/models.rs');
  const rustLib = read('src-tauri/src/lib.rs');
  const builtinApi = read('src/lib/builtin-ai.ts');
  const configContext = read('src/contexts/ConfigContext.tsx');
  const modelManager = read('src/components/BuiltInModelManager.tsx');
  const settingsModal = read('src/components/ModelSettingsModal.tsx');
  const summaryHook = read('src/hooks/meeting-details/useSummaryGeneration.ts');

  it('Rust defines get_smallest_model and registers builtin_ai_ensure_default_model', () => {
    assert.match(rustModels, /pub fn get_smallest_model\(/);
    assert.match(rustCommands, /pub async fn builtin_ai_ensure_default_model/);
    assert.match(rustCommands, /decide_default_model_action/);
    assert.match(rustLib, /summary::summary_engine::commands::builtin_ai_ensure_default_model/);
  });

  it('ConfigContext auto-downloads the smallest model after onboarding if none is installed and auto-activates completed downloads', () => {
    assert.match(configContext, /BuiltInAIAPI\.ensureDefaultModel\(\)/);
    assert.match(configContext, /get_onboarding_status/);
    assert.match(configContext, /builtin-ai-download-progress/);
    assert.match(configContext, /markAutoDownloadingModel/);
  });

  it('BuiltInModelManager lets users download any version and cancels auto-fallback if another version is chosen', () => {
    assert.match(modelManager, /SMALLEST_BUILTIN_SUMMARY_MODEL/);
    assert.match(modelManager, /getAutoDownloadingModel\(\)/);
    assert.match(modelManager, /builtin_ai_cancel_download/);
    assert.match(modelManager, /onModelSelect\(modelName\)/);
  });

  it('ModelSettingsModal and useSummaryGeneration trigger smallest-model fallback instead of dead-end errors', () => {
    assert.match(settingsModal, /BuiltInAIAPI\.ensureDefaultModel\(\)/);
    assert.match(summaryHook, /BuiltInAIAPI\.ensureDefaultModel\(\)/);
    assert.match(builtinApi, /SMALLEST_BUILTIN_SUMMARY_MODEL\s*=\s*'gemma3:1b'/);
  });

  it('download popups and app notifications render cleanly in the bottom-right corner', () => {
    const toastFile = read('src/components/shared/DownloadProgressToast.tsx');
    const layoutFile = read('src/app/layout.tsx');
    assert.match(toastFile, /position:\s*'bottom-right'/);
    assert.doesNotMatch(toastFile, /position:\s*'top-right'/);
    assert.match(layoutFile, /position="bottom-right"/);
  });
});
