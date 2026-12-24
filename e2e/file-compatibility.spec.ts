import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

async function save(page: Page, button = 'Save to File') {
  if (button === 'Save to File') {
    await page.getByRole('button', { name: button, exact: true }).click();
    button = 'Save design';
  }
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: button, exact: true }).click();
  const path = await (await pending).path();
  return JSON.parse(await readFile(path!, 'utf8'));
}

async function open(page: Page, data: unknown, name: string) {
  const pending = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open File', exact: true }).click();
  await (await pending).setFiles({ name: name + '.forma.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(data)) });
}

test('history-only sink designs and checkpoint downloads retain both orientations', async ({ page, context }) => {
  test.setTimeout(120_000);
  await context.addInitScript(() => { Reflect.deleteProperty(window, 'showSaveFilePicker'); });
  await page.goto('/');
  await page.getByRole('tab', { name: 'Library' }).click();
  for (const side of ['left', 'right']) {
    await page.getByRole('button', { name: new RegExp('VATTUDALEN sink · ' + side) }).click();
  }
  await page.getByRole('button', { name: 'Save Version', exact: true }).click();
  const active = await save(page);
  expect(active.schemaVersion).toBe(6);
  await page.getByRole('button', { name: 'Version history', exact: true }).click();
  const checkpoint = await save(page, 'Download Version 1');
  expect(checkpoint.schemaVersion).toBe(6);
  expect(checkpoint.doc.versions).toEqual([]);
  await page.getByRole('button', { name: 'Close version history' }).click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Delete');
  const historic = await save(page);
  expect(historic.doc.customParts).toEqual([]);
  expect(historic.schemaVersion).toBe(6);
  await open(page, historic, 'History only');
  await expect(page.getByText('Opened History only', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Version history', exact: true }).click();
  await page.getByRole('button', { name: 'Restore', exact: true }).click();
  const restored = await save(page);
  expect(restored.doc.customParts).toEqual(active.doc.customParts);
  expect(restored.doc.transforms).toEqual(active.doc.transforms);

  // Supply loopback URLs of independently built older releases for a downgrade check.
  for (const url of (process.env.FORMA_LEGACY_READER_URLS ?? '').split(',').filter(Boolean)) {
    const old = await context.newPage();
    await old.goto(url);
    await old.getByRole('tab', { name: 'Library' }).click();
    await old.getByRole('button', { name: /KARLBY walnut veneer/ }).click();
    await old.getByRole('button', { name: 'Save Version', exact: true }).click();
    const before = await save(old);
    expect(before.schemaVersion).toBe(5);
    for (const design of [active, historic, checkpoint]) {
      await open(old, design, 'Unsupported');
      await expect(old.getByText(/Not a Forma file, or an unsupported version/)).toBeVisible();
      expect(await save(old)).toEqual(before);
    }
    await open(page, before, 'Legacy');
    await expect(page.getByText('Opened Legacy', { exact: true })).toBeVisible();
    const imported = await save(page);
    expect(imported.doc.customParts).toEqual(before.doc.customParts);
    expect(imported.doc.versions).toMatchObject(before.doc.versions);
    // Simulate an upgrade on the same origin using the old editor's real draft.
    const oldDraft = await old.evaluate(() => localStorage.getItem('forma:doc'));
    expect(oldDraft).toBeTruthy();
    await page.goto('/favicon.svg');
    await page.evaluate(raw => {
      localStorage.clear();
      localStorage.setItem('forma:doc', raw!);
    }, oldDraft);
    await page.goto('/');
    const migrated = await save(page);
    expect(migrated.doc.versions).toMatchObject(before.doc.versions);
    await open(page, active, 'Local sink');
    await expect.poll(() => page.evaluate(() =>
      JSON.parse(localStorage.getItem('forma:doc:v6') ?? '{}').schemaVersion)).toBe(6);
    expect(await page.evaluate(() => localStorage.getItem('forma:doc'))).toBe(oldDraft);
    const newDraft = await page.evaluate(() => localStorage.getItem('forma:doc:v6'));
    await old.evaluate(raw => localStorage.setItem('forma:doc:v6', raw!), newDraft);
    await old.reload();
    expect((await save(old)).doc.customParts).toEqual(before.doc.customParts);
    expect(await old.evaluate(() => localStorage.getItem('forma:doc:v6'))).toBe(newDraft);
    await old.close();
  }
});

test('a newer local draft survives startup and edits byte for byte', async ({ page }) => {
  const raw = JSON.stringify({ schemaVersion: 7, doc: { customParts: [] } });
  await page.addInitScript(raw => localStorage.setItem('forma:doc:v6', raw), raw);
  await page.goto('/');
  await page.getByRole('tab', { name: 'Library' }).click();
  await page.getByRole('button', { name: /KARLBY walnut veneer/ }).click();
  await expect.poll(() => page.evaluate(async () => {
    const path = '/src/store/uiStore.ts';
    return (await import(path)).useUiStore.getState().saveStatus;
  })).toBe('error');
  expect(await page.evaluate(() => localStorage.getItem('forma:doc:v6'))).toBe(raw);
});
