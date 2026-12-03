import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

describe('Model Library and Settings deduplication', () => {
  it('Parakeet friendly names stay unified so Parakeet and Lightning never contradict', () => {
    const parakeet = read('src/lib/parakeet.ts');
    assert.ok(parakeet.includes("'Parakeet v3 (Lightning)'"), 'v3-int8 must display as Parakeet v3 (Lightning)');
    assert.ok(parakeet.includes("'Parakeet v2 (Compact)'"), 'v2-int8 must display as Parakeet v2 (Compact)');
    assert.ok(parakeet.includes("'Parakeet v3 (Precise)'"), 'v3-fp32 must display as Parakeet v3 (Precise)');
  });

  it('ModelLibrary separates Transcription and Summary categories and explains on-demand downloads truthfully', () => {
    const lib = read('src/components/ModelLibrary.tsx');
    assert.ok(lib.includes('Transcription Models (Speech-to-Text)'), 'must expose distinct Transcription category');
    assert.ok(lib.includes('Summary Models (Meeting Intelligence)'), 'must expose distinct Summary category');
    assert.ok(lib.includes('Why models download on demand'), 'must explain why local models download on demand');
    assert.ok(!lib.includes('~60 MB'), 'must not claim an inaccurate ~60 MB installer size');
    assert.ok(lib.includes("emit('model-config-updated'"), 'must broadcast model-config-updated so Summary tab stays synced');
  });

  it('Settings page mounts a single Models tab and routes Transcription and Summary shortcuts to the matching category', () => {
    const page = read('src/app/settings/page.tsx');
    assert.ok(page.includes("value: 'models'"), 'Settings must include a canonical models tab');
    assert.ok(page.includes("setModelsInitialSection('transcription')"), 'Transcription shortcut must open Models on transcription');
    assert.ok(page.includes("setModelsInitialSection('summary')"), 'Summary shortcut must open Models on summary');
    assert.ok(page.includes('<ModelLibrary initialSection={modelsInitialSection} />'), 'ModelLibrary must receive initialSection');
  });

  it('TranscriptSettings and ModelSettingsModal do not duplicate full catalogs when Model Library navigation is provided', () => {
    const ts = read('src/components/TranscriptSettings.tsx');
    assert.ok(ts.includes('!onNavigateToModels && uiProvider === \'localWhisper\''), 'Whisper full catalog must be suppressed when Model Library is available');
    assert.ok(ts.includes('!onNavigateToModels && uiProvider === \'parakeet\''), 'Parakeet full catalog must be suppressed when Model Library is available');
    assert.ok(!ts.includes('⚡ Parakeet') && !ts.includes('🏠 Local Whisper'), 'provider selector must not use emoji icons');

    const modal = read('src/components/ModelSettingsModal.tsx');
    assert.ok(modal.includes('onNavigateToModels ?'), 'ModelSettingsModal must render compact Built-in AI selector when Model Library is available');
    const summary = read('src/components/SummaryModelSettings.tsx');
    assert.ok(summary.includes('onNavigateToModels={onNavigateToModels}'), 'SummaryModelSettings must pass onNavigateToModels to ModelSettingsModal');
  });
});

describe('Download state-machine hardening', () => {
  for (const rel of [
    'src/components/BuiltInModelManager.tsx',
    'src/components/ParakeetModelManager.tsx',
    'src/components/WhisperModelManager.tsx',
  ]) {
    it(`${rel} guards against duplicate concurrent downloads with a synchronous ref`, () => {
      const src = read(rel);
      assert.ok(src.includes('inFlightDownloadsRef'), `${rel} must track in-flight downloads synchronously`);
      assert.ok(src.includes('inFlightDownloadsRef.current.has('), `${rel} must block duplicate concurrent downloads`);
      assert.ok(src.includes('inFlightDownloadsRef.current.delete('), `${rel} must release in-flight lock on completion/cancel/error`);
    });
  }

  it('WhisperModelManager clears persisted localStorage entries on completion and error', () => {
    const src = read('src/components/WhisperModelManager.tsx');
    assert.ok(!src.includes('setDownloadingModels(prev => {\n            const newSet = new Set(prev);\n            newSet.delete(modelName);'), 'WhisperModelManager must use updateDownloadingModels so localStorage never leaks stale entries');
  });
});

describe('Recordings folder policy and Windows NSIS packaging', () => {
  it('RecordingSettings wires native folder picker and open folder action', () => {
    const rec = read('src/components/RecordingSettings.tsx');
    assert.ok(rec.includes("invoke<string | null>('select_recording_folder')"), 'RecordingSettings must invoke select_recording_folder');
    assert.ok(rec.includes("invoke('open_recordings_folder')"), 'RecordingSettings must invoke open_recordings_folder');
  });

  it('tauri.conf.json preserves separate Recall Desktop identity and currentUser NSIS wizard mode', () => {
    const conf = JSON.parse(read('src-tauri/tauri.conf.json'));
    assert.equal(conf.productName, 'Recall Desktop');
    assert.equal(conf.identifier, 'ai.recall.desktop');
    assert.equal(conf.bundle?.createUpdaterArtifacts, false);
    assert.ok(conf.bundle?.targets?.includes('nsis'), 'NSIS target must remain enabled');
    assert.equal(conf.bundle?.windows?.nsis?.installMode, 'currentUser');
  });
});
