// Saved draft files: save -> open gives back the same draft, original .xlsx and settings.
import { describe, expect, it } from 'vitest';
import { parseWorkbookBuffer } from '../lib/parseWorkbook';
import { reducer, type History } from '../lib/reducer';
import { draftFileName, makeDraftFile, readDraftFile } from '../lib/draftFile';
import { exportCompletedWorkbook } from '../lib/exportExcel';
import { buildFixture, testSettings } from './fixture';

describe('saved draft files', async () => {
  const original = await buildFixture();
  const { draft } = await parseWorkbookBuffer(original.slice(0), 'Draft 1.xlsx');
  let h: History = { past: [], present: draft, future: [] };
  h = reducer(h, { type: 'setName', shiftId: draft.days[0].shifts[0].id, slot: 0, value: 'Cedrick' });
  const settings = testSettings();

  it('round-trips the draft, the original workbook and the settings', () => {
    const opened = readDraftFile(makeDraftFile(h.present!, original, settings));
    expect(opened.draft).toEqual(h.present);
    expect(new Uint8Array(opened.original!)).toEqual(new Uint8Array(original));
    expect(opened.settings).toEqual(settings);
  });

  it('the reopened workbook still exports the completed Excel', async () => {
    const opened = readDraftFile(makeDraftFile(h.present!, original, settings));
    const { buffer } = await exportCompletedWorkbook(opened.original!, opened.draft, opened.settings!);
    expect(buffer.byteLength).toBeGreaterThan(0);
  });

  it('works without the original workbook', () => {
    expect(readDraftFile(makeDraftFile(h.present!, null, settings)).original).toBeNull();
  });

  it('upgrades a draft saved before the Officials tab existed', () => {
    const old = JSON.parse(makeDraftFile(h.present!, null, settings));
    delete old.draft.officials;
    expect(readDraftFile(JSON.stringify(old)).draft.officials).toEqual([]);
  });

  it('rejects files that are not saved drafts, with a clear message', () => {
    expect(() => readDraftFile('not json')).toThrow(/not valid JSON/);
    expect(() => readDraftFile(JSON.stringify(settings))).toThrow(/isn't a Sup Draft Board saved draft/);
    const newer = { ...JSON.parse(makeDraftFile(h.present!, null, settings)), fileVersion: 99 };
    expect(() => readDraftFile(JSON.stringify(newer))).toThrow(/newer version/);
  });

  it('names the file after the draft', () => {
    expect(draftFileName(h.present!)).toBe('Draft 1 - saved draft.json');
  });
});
