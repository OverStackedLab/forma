import { expect, test, type Page } from '@playwright/test';

const user = {
  id: '6c0af992-5681-4593-874c-8312c8ee00b2',
  aud: 'authenticated',
  role: 'authenticated',
  email: 'designer@example.test',
  app_metadata: {},
  user_metadata: {},
  created_at: '2026-12-05T00:00:00Z',
};
const payload = Buffer.from(JSON.stringify({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url');
const session = {
  access_token: `eyJhbGciOiJIUzI1NiJ9.${payload}.test`,
  refresh_token: 'fixture-refresh-token',
  token_type: 'bearer',
  expires_in: 3600,
  user,
};

async function signIn(page: Page) {
  await page.getByRole('button', { name: 'Cloud', exact: true }).click();
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill('not a real password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Save a new cloud copy', exact: true })).toBeVisible();
}

test('cloud saves survive refresh, reopen in another session, and reject stale and failed writes', async ({ browser }) => {
  const olderUrl = process.env.FORMA_LEGACY_CLOUD_READER_URL;
  if (olderUrl) test.setTimeout(120_000);
  const contexts = await Promise.all([browser.newContext(), browser.newContext()]);
  let row: { id: string; title: string; revision: number; updated_at: string; snapshot: unknown } | undefined;
  let writes = 0;
  let inserts = 0;
  let offline = false;
  let incompatible = false;
  try {
    for (const context of contexts) await context.route('https://forma-mock.supabase.test/**', async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      const method = request.method();
      const headers = {
        'access-control-allow-origin': '*',
        'access-control-allow-headers': '*',
        'access-control-allow-methods': 'GET, POST, OPTIONS',
      };
      const respond = (json: unknown, status = 200) => route.fulfill({ json, status, headers });
      if (method === 'OPTIONS') return route.fulfill({ status: 204, headers });
      if (path === '/auth/v1/token') return respond(session);
      if (path === '/auth/v1/logout') return route.fulfill({ status: 204, headers });
      if (path === '/rest/v1/cloud_designs' && method === 'GET') {
        if (request.url().includes('id=eq.')) {
          return respond(incompatible ? { ...row, snapshot: { schemaVersion: 7, doc: { customParts: [] } } } : row);
        }
        return respond(row ? [row] : []);
      }
      if (offline) return route.abort('failed');
      if (path === '/rest/v1/cloud_designs' && method === 'POST') {
        writes += 1;
        inserts += 1;
        const { title, snapshot } = request.postDataJSON();
        row = { id: '28464546-257f-4418-9741-a8eddc3fe09b', title, snapshot, revision: 1, updated_at: '2026-12-05T00:00:00Z' };
        return respond(row, 201);
      }
      if (path === '/rest/v1/rpc/update_cloud_design' && method === 'POST') {
        writes += 1;
        const { design_id, expected_revision, new_title, new_snapshot } = request.postDataJSON();
        if (!row || row.id !== design_id || row.revision !== expected_revision) return respond([]);
        row = { ...row, title: new_title, snapshot: new_snapshot, revision: row.revision + 1 };
        return respond([row]);
      }
      return respond({ message: 'Unexpected mocked request' }, 404);
    });

    const [first, second] = await Promise.all(contexts.map((context) => context.newPage()));
    await first.goto('/');
    await first.getByRole('tab', { name: 'Library' }).click();
    await first.getByRole('button', { name: /VATTUDALEN sink · left/ }).click();
    await first.getByRole('button', { name: 'Save Version', exact: true }).click();
    await signIn(first);
    expect(writes).toBe(0);
    await first.getByRole('button', { name: 'Save a new cloud copy', exact: true }).click();
    await expect(first.getByRole('status').filter({ hasText: 'Saved Untitled Design' })).toBeVisible();
    expect(writes).toBe(1);
    const sink = { shape: 'vattudalen', presetId: 'vattudalen-left' };
    expect(row?.snapshot).toMatchObject({
      schemaVersion: 6, doc: { customParts: [sink], versions: [{ doc: { customParts: [sink] } }] },
    });

    // Optional independent pre-v6 cloud-enabled build, configured with the same mock URL.
    if (olderUrl) {
      const older = await second.context().newPage();
      await older.goto(olderUrl);
      await older.getByRole('tab', { name: 'Library' }).click();
      await older.getByRole('button', { name: /KARLBY walnut veneer/ }).click();
      await signIn(older);
      await older.getByRole('button', { name: 'Untitled Design', exact: true }).click();
      await older.getByRole('button', { name: 'Open cloud design', exact: true }).click();
      await expect(older.getByRole('status').filter({ hasText: 'local draft was not changed' })).toBeVisible();
      await expect(older.getByRole('button', { name: 'Update cloud design', exact: true })).toHaveCount(0);
      await older.getByRole('button', { name: 'Close', exact: true }).click();
      await older.getByRole('tab', { name: 'Assembly' }).click();
      await expect(older.getByRole('treeitem', { name: /KARLBY walnut veneer/ })).toBeVisible();
      expect(writes).toBe(1);
      await older.close();
    }

    await second.goto('/');
    await signIn(second);
    incompatible = true;
    await second.getByRole('button', { name: 'Untitled Design', exact: true }).click();
    await second.getByRole('button', { name: 'Open cloud design', exact: true }).click();
    await expect(second.getByRole('status').filter({ hasText: 'local draft was not changed' })).toBeVisible();
    await expect(second.getByRole('button', { name: 'Update cloud design', exact: true })).toHaveCount(0);
    expect(writes).toBe(1);
    incompatible = false;
    await second.getByRole('button', { name: 'Open cloud design', exact: true }).click();
    await expect(second.getByRole('status').filter({ hasText: 'from the cloud' })).toBeVisible();
    await second.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(second.getByText('1 part', { exact: false }).first()).toBeVisible();
    await second.getByRole('button', { name: 'Cloud', exact: true }).click();

    await first.getByRole('button', { name: 'Close', exact: true }).click();
    await first.reload();
    await first.getByRole('tab', { name: 'Library' }).click();
    await first.getByRole('button', { name: /JÄRSTORP white laminate/ }).click();
    await first.getByRole('button', { name: 'Undo', exact: true }).click();
    await first.getByRole('button', { name: 'Redo', exact: true }).click();
    await first.getByRole('button', { name: 'Cloud', exact: true }).click();
    await expect(first.getByText('Linked cloud design: Untitled Design')).toBeVisible();
    await first.getByRole('button', { name: 'Update cloud design', exact: true }).click();
    await expect(first.getByRole('status').filter({ hasText: 'Saved Untitled Design' })).toBeVisible();
    expect(inserts).toBe(1);
    expect(row?.snapshot).not.toHaveProperty('cloudLink');
    expect(row?.snapshot).toMatchObject({ doc: { customParts: [expect.any(Object), expect.any(Object)] } });
    await second.getByRole('button', { name: 'Update cloud design', exact: true }).click();
    await expect(second.getByRole('status').filter({ hasText: 'changed elsewhere' })).toBeVisible();
    expect(row?.revision).toBe(2);
    await first.getByRole('button', { name: 'Close', exact: true }).click();
    const chooser = first.waitForEvent('filechooser');
    await first.getByRole('button', { name: 'Open File', exact: true }).click();
    await (await chooser).setFiles({
      name: 'Separate.forma.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(row?.snapshot)),
    });
    await expect(first.getByText('Separate', { exact: true })).toBeVisible();
    await first.getByRole('button', { name: 'Cloud', exact: true }).click();
    await expect(first.getByRole('button', { name: 'Save a new cloud copy', exact: true })).toBeVisible();
    await expect(first.getByRole('button', { name: 'Update cloud design', exact: true })).toHaveCount(0);

    offline = true;
    await second.getByRole('button', { name: 'Save a cloud copy', exact: true }).click();
    await expect(second.getByRole('status').filter({ hasText: 'Your local draft was not changed' })).toBeVisible();
    offline = false;
    await second.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(second.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
    await second.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(second.getByRole('button', { name: 'Save to File', exact: true })).toBeEnabled();
    await expect(second.getByText('1 part', { exact: false }).first()).toBeVisible();
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});

test('a signed-out editor still autosaves and exports without talking to Supabase', async ({ page }, info) => {
  const requests: string[] = [];
  await page.route('https://forma-mock.supabase.test/**', async (route) => {
    requests.push(route.request().url());
    await route.abort();
  });
  await page.addInitScript(() => { Reflect.deleteProperty(window, 'showSaveFilePicker'); });
  await page.goto('/');
  await page.getByRole('tab', { name: 'Library' }).click();
  await page.getByRole('button', { name: /KARLBY walnut veneer/ }).click();
  await expect.poll(() => page.evaluate(() => {
    const doc = JSON.parse(localStorage.getItem('forma:doc:v6') ?? '{}').doc;
    return doc?.customParts?.length ?? 0;
  })).toBe(1);
  await page.reload();
  await page.getByRole('tab', { name: 'Assembly' }).click();
  const part = page.getByRole('treeitem').filter({ hasText: 'KARLBY walnut veneer' });
  await expect(part).toBeVisible();

  await page.getByRole('button', { name: 'Save to File', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save design', exact: true }).click();
  const filename = info.outputPath('Guest design.forma.json');
  await (await download).saveAs(filename);
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open File', exact: true }).click();
  await (await chooser).setFiles(filename);
  await expect(page.getByText('Guest design', { exact: true })).toBeVisible();
  await expect(part).toBeVisible();
  expect(requests).toEqual([]);
});
