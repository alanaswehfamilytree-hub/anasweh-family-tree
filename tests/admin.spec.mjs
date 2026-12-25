// The GitHub API is replaced by a small in-memory imitation: these tests never reach the network.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { sampleData } from './sample.mjs';
import { addSon, editPerson, serialize } from '../js/core.js';
import { card, settle, shot } from './helpers.mjs';

const TOKEN = 'github_pat_FAKE_FOR_TESTS_ONLY';

class FakeGitHub {
  constructor(data) {
    this.count = 0;
    this.blobs = new Map();
    this.trees = new Map();
    this.commits = new Map();
    this.writes = [];
    this.tokens = new Set();
    this.commitData(data);
  }

  sha() { this.count += 1; return `sha${this.count}`; }

  commitData(data) {
    const blob = this.sha();
    this.blobs.set(blob, Buffer.from(serialize(data)));
    const tree = this.sha();
    this.trees.set(tree, new Map([...(this.files || []), ['data/family.json', blob]]));
    this.head = this.sha();
    this.commits.set(this.head, { tree, parents: [] });
  }

  get files() { return this.head && this.trees.get(this.commits.get(this.head).tree); }

  get data() { return JSON.parse(this.blobs.get(this.files.get('data/family.json')).toString('utf8')); }

  async attach(page) {
    await page.route('https://api.github.com/**', async (route) => {
      const request = route.request();
      const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
      if (request.method() === 'OPTIONS') { await route.fulfill({ status: 204, headers }); return; }
      const [status, json] = this.answer(request);
      await route.fulfill({ status, headers, json });
    });
  }

  answer(request) {
    const url = new URL(request.url());
    const path = url.pathname.replace(/^\/repos\/[^/]+\/[^/]+/, '');
    const body = request.postDataJSON();
    const token = request.headers().authorization;
    this.tokens.add(token);
    if (token !== `Bearer ${TOKEN}`) return [401, {}];
    if (request.method() !== 'GET') this.writes.push(`${request.method()} ${path}`);
    if (path === '/git/ref/heads/main') return [200, { object: { sha: this.head } }];
    if (path === '/contents/data/family.json') {
      const sha = this.trees.get(this.commits.get(url.searchParams.get('ref')).tree).get('data/family.json');
      return [200, { sha, content: this.blobs.get(sha).toString('base64').replace(/.{60}/g, '$&\n') }];
    }
    if (path.startsWith('/git/commits/')) return [200, { tree: { sha: this.commits.get(path.split('/').pop()).tree } }];
    const sha = this.sha();
    if (path === '/git/blobs') { this.blobs.set(sha, Buffer.from(body.content, 'base64')); return [201, { sha }]; }
    if (path === '/git/trees') {
      const files = new Map(this.trees.get(body.base_tree));
      for (const e of body.tree) {
        if (e.sha === null) { if (!files.delete(e.path)) return [422, {}]; } else files.set(e.path, e.sha);
      }
      this.trees.set(sha, files);
      return [201, { sha }];
    }
    if (path === '/git/commits') { this.commits.set(sha, { tree: body.tree, parents: body.parents, message: body.message }); return [201, { sha }]; }
    if (path === '/git/refs/heads/main') {
      if (this.beforePatch) { this.beforePatch(); this.beforePatch = null; }
      if (body.force !== false || this.commits.get(body.sha).parents[0] !== this.head) return [422, {}];
      this.head = body.sha;
      return [200, {}];
    }
    return [404, {}];
  }
}

async function login(page, data = sampleData(150)) {
  const github = new FakeGitHub(data);
  await github.attach(page);
  await page.goto('./admin/');
  await page.fill('#token', TOKEN);
  await page.click('#login-button');
  await page.waitForSelector('body[data-ready]');
  await settle(page);
  return github;
}

async function pick(page, id) {
  await page.fill('#search', '');
  await page.evaluate(() => document.activeElement.blur());
  await card(page, id).dispatchEvent('click');
  await settle(page);
  await expect(page.locator('#editor')).toBeVisible();
}

async function publish(page) {
  await page.click('#publish');
  await page.click('#publish-confirm');
}

test('login: rejects wrong tokens, keeps the right one in this tab only, logs out', async ({ page }, info) => {
  const github = new FakeGitHub(sampleData(30));
  await github.attach(page);
  await page.goto('./admin/');
  await shot(page, info, '20-admin-login');
  await page.fill('#token', 'ghp_classic_token');
  await page.click('#login-button');
  await expect(page.locator('#login-error')).toContainText('fine-grained');
  expect(github.tokens.size, 'a classic token is never sent').toBe(0);
  await page.fill('#token', 'github_pat_wrong');
  await page.click('#login-button');
  await expect(page.locator('#login-error')).toContainText('غير صحيح');
  await page.fill('#token', TOKEN);
  await page.click('#login-button');
  await expect(page.locator('#workspace')).toBeVisible();
  await expect(page.locator('#publish')).toBeDisabled();
  expect(await page.evaluate(() => [Object.values(sessionStorage), localStorage.length, document.cookie])).toEqual([[TOKEN], 0, '']);
  await page.click('#logout');
  await expect(page.locator('#login')).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.length)).toBe(0);
});

test('add, edit, delete and publish as one commit', async ({ page }, info) => {
  const github = await login(page);
  const firstHead = github.head;
  await pick(page, 'B');
  await shot(page, info, '21-admin-editor');
  await expect(page.locator('#delete'), 'B has sons').toBeDisabled();

  await page.click('#add-son');
  await page.fill('#f-name', 'سيف 0790000000');
  await page.click('#save');
  await expect(page.locator('#editor-errors')).toBeVisible();
  await shot(page, info, '22-admin-rejected');
  await page.fill('#f-name', 'سيف الدين');
  await page.fill('#f-order', '1');
  await page.fill('#f-birth', '١٩٨٠');
  await page.click('#save');
  await settle(page);
  await expect(page.locator('#editor-title')).toContainText('سيف الدين (ب-٣)');
  await shot(page, info, '23-admin-added');

  await pick(page, 'ANS');
  await expect(page.locator('#order-field')).toBeHidden();
  await pick(page, 'C');
  await page.fill('#f-name', 'اسم معدّل');
  await page.fill('#f-bio', 'اتصل على ٠٧٩ ٠٠٠ ٠٠٠٠');
  await page.click('#save');
  await expect(page.locator('#editor-errors')).toContainText('رقم');
  await page.fill('#f-bio', 'نبذة سليمة');
  await page.click('#save');
  await shot(page, info, '24-admin-edited');

  const leaf = github.data.people.filter((p) => !github.data.people.some((q) => q.fatherId === p.id)).at(-1);
  await page.fill('#search', '');
  await page.evaluate(() => document.querySelector('#show-all').click());
  await settle(page);
  await pick(page, leaf.id);
  await page.click('#delete');
  await shot(page, info, '25-admin-delete');
  await page.click('#confirm-yes');
  await expect(page.locator(`#tree .node[data-id="${leaf.id}"]`)).toHaveCount(0);

  expect(github.writes, 'nothing is sent before publishing').toEqual([]);
  await page.click('#publish');
  await expect(page.locator('#changes')).toContainText('سيف الدين بن الابن التجريبي الثاني');
  await expect(page.locator('#changes')).toContainText('كان: الابن التجريبي الثالث');
  await expect(page.locator('#changes')).toContainText('حذف: ١');
  await shot(page, info, '26-admin-preview');
  await page.click('#publish-confirm');
  await expect(page.locator('#status')).toContainText('تم النشر');
  await shot(page, info, '27-admin-published');
  expect(github.commits.get(github.head).parents, 'one commit on top of the previous one').toEqual([firstHead]);
  expect(github.writes.filter((w) => w === 'POST /git/commits')).toHaveLength(1);
  const saved = github.data;
  expect(saved.people.find((p) => p.id === 'B.3')).toMatchObject({ name: 'سيف الدين', order: 1, birthYear: 1980 });
  expect(saved.people.find((p) => p.id === 'C')).toMatchObject({ name: 'اسم معدّل', bio: 'نبذة سليمة' });
  expect(saved.people.some((p) => p.id === leaf.id)).toBe(false);
  expect(saved.retiredIds).toEqual([leaf.id]);
});

test('photos are shrunk, lose their EXIF data, and can be removed', async ({ page }, info) => {
  const github = await login(page);
  await pick(page, 'B');
  // A real JPEG with an EXIF block that contains a marker standing in for GPS data.
  const jpeg = readFileSync('img/salt-real.jpg');
  const payload = Buffer.from('Exif\0\0SECRET-GPS-LOCATION');
  const marker = Buffer.from([0xff, 0xe1, 0, payload.length + 2]);
  const buffer = Buffer.concat([jpeg.subarray(0, 2), marker, payload, jpeg.subarray(2)]);
  await expect(page.locator('#photo-file')).toBeDisabled();
  await page.check('#photo-consent');
  await page.setInputFiles('#photo-file', { name: 'me.jpg', mimeType: 'image/jpeg', buffer });
  await expect(page.locator('#photo-preview')).toBeVisible();
  await page.click('#save');
  await page.locator('#photo-preview').scrollIntoViewIfNeeded();
  await shot(page, info, '28-admin-photo');
  await publish(page);
  await expect(page.locator('#status')).toContainText('تم النشر');
  const { photo } = github.data.people.find((p) => p.id === 'B');
  expect(photo).toMatch(/^photos\/B-[0-9a-f]{10}\.jpg$/);
  const bytes = github.blobs.get(github.files.get(photo));
  expect(bytes.includes('SECRET-GPS')).toBe(false);
  expect(bytes.includes('Exif')).toBe(false);
  expect(await page.locator('#photo-preview').evaluate((i) => Math.max(i.naturalWidth, i.naturalHeight))).toBe(512);
  await page.click('#photo-remove');
  await page.click('#save');
  await publish(page);
  await expect(page.locator('#publish-dialog')).toBeHidden();
  expect(github.files.has(photo)).toBe(false);
  expect(github.data.people.find((p) => p.id === 'B').photo).toBeUndefined();
});

test('conflicts never overwrite newer data', async ({ page }, info) => {
  const base = sampleData(60);
  const github = await login(page, base);
  await pick(page, 'B');
  await page.fill('#f-name', 'تعديلي');
  await page.click('#save');
  // Someone else adds a person first: my edit is placed on top and must be confirmed again.
  github.commitData(addSon(base, 'C', { name: 'إضافة غيري' }).data);
  await publish(page);
  await expect(page.locator('#publish-error')).toContainText('راجع القائمة');
  expect(github.writes).toEqual([]);
  await shot(page, info, '29-admin-merged');
  await page.click('#publish-confirm');
  await expect(page.locator('#status')).toContainText('تم النشر');
  expect(github.data.people.map((p) => p.name)).toEqual(expect.arrayContaining(['تعديلي', 'إضافة غيري']));

  // Both sides change the same person: stop. The change lands between my check and my write.
  await pick(page, 'B');
  await page.fill('#f-name', 'تعديلي الثاني');
  await page.click('#save');
  github.beforePatch = () => github.commitData(editPerson(github.data, 'B', { name: 'تعديل غيري' }));
  await publish(page);
  await expect(page.locator('#publish-error')).toContainText('تعارضت');
  await shot(page, info, '30-admin-conflict');
  expect(github.data.people.find((p) => p.id === 'B').name).toBe('تعديل غيري');
});

test('bulk import, backup and restore', async ({ page }, info) => {
  const github = await login(page);
  await page.click('#import');
  await page.fill('#import-text', 'سالم\n    خالد 0790000000');
  await page.click('#import-show');
  await expect(page.locator('#import-errors')).toContainText('السطر ٢');
  await expect(page.locator('#import-confirm')).toBeDisabled();
  await page.fill('#import-text', 'سالم\n    خالد\n        عمر\n        سعد\n    يحيى');
  await page.click('#import-show');
  await expect(page.locator('#import-summary')).toContainText('٥');
  await expect(page.locator('#import-tree .node')).toHaveCount(5);
  await page.waitForFunction(() => document.querySelector('#import-tree').dataset.moving !== 'yes');
  await page.locator('#import-confirm').scrollIntoViewIfNeeded();
  await shot(page, info, '31-admin-import');
  await page.click('#import-confirm');
  // Small screens start with only the sons open, so open everything before counting.
  await page.evaluate(() => document.querySelector('#show-all').click());
  await expect(page.locator('#tree .node')).toHaveCount(5);
  await expect(page.locator('#sample')).toBeHidden();
  await publish(page);
  await expect(page.locator('#status')).toContainText('تم النشر');
  expect(github.data.people.map((p) => p.id)).toEqual(['ANS', 'A', 'A.1', 'A.2', 'B']);
  expect(github.data.sample).toBe(false);

  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#backup')]);
  expect(download.suggestedFilename()).toMatch(/^anasweh-backup-[\d-]+\.json$/);
  const backup = readFileSync(await download.path());
  expect(JSON.parse(backup.toString('utf8')).people).toHaveLength(5);

  // Real data can no longer be replaced by an import, only extended.
  await pick(page, 'B');
  await page.click('#import');
  await expect(page.locator('#import-replace')).toBeDisabled();
  await page.fill('#import-text', 'ماجد');
  await page.click('#import-show');
  await expect(page.locator('#import-tree .node[data-id="B.1"]'), 'the preview shows the new son').toHaveCount(1);
  await page.click('#import-confirm');
  await expect(page.locator('#tree .node[data-id="B.1"]')).toHaveCount(1);
  await page.setInputFiles('#restore-file', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from('{bad') });
  await expect(page.locator('#status')).toContainText('لم تُستعد');
  await page.setInputFiles('#restore-file', { name: 'b.json', mimeType: 'application/json', buffer: backup });
  await page.click('#confirm-yes');
  await expect(page.locator('#tree .node[data-id="B.1"]')).toHaveCount(0);
  await page.click('#undo');
  await expect(page.locator('#undo')).toBeEnabled();
});

test('branches fold and unfold with their own button', async ({ page }) => {
  await login(page);
  const button = page.locator('#tree .node[data-id="C"] .toggle');
  if (await button.getAttribute('aria-expanded') === 'true') { await button.dispatchEvent('click'); await settle(page); }
  const before = await page.locator('#tree .node').count();
  await button.focus();
  await page.keyboard.press('Enter');
  await settle(page);
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  expect(await page.locator('#tree .node').count()).toBeGreaterThan(before);
  await page.locator('#tree .node[data-id="C.1"] .card').dispatchEvent('click');
  await settle(page);
  await page.waitForTimeout(800);
  await button.dispatchEvent('click');
  await settle(page);
  await expect(page.locator('#tree .node'), 'also while someone inside is selected').toHaveCount(before);
});

test('a line of grandfathers and separate branches: import, add and edit', async ({ page }, info) => {
  const github = await login(page);
  await page.click('#import');
  await page.fill('#import-text', 'سالم\n  خالد\n    عمر\n      سعد\n      فهد (أبو زيد)\nماجد\n  راشد');
  await page.click('#import-show');
  await expect(page.locator('#import-summary')).toContainText('فروع منفصلة لا تتصل بالجد الأول: ١');
  await page.waitForFunction(() => document.querySelector('#import-tree').dataset.moving !== 'yes');
  await page.locator('#import-confirm').scrollIntoViewIfNeeded();
  await shot(page, info, '32-admin-import-branches');
  await page.click('#import-confirm');
  await settle(page);
  await pick(page, 'C');
  await expect(page.locator('#order-field'), 'a separate root has no brothers').toBeHidden();
  await page.fill('#f-job', 'تاجر');
  await page.click('#save');
  await expect(page.locator('#editor-errors')).toBeHidden();
  await pick(page, 'ANS.3');
  await expect(page.locator('#editor-title')).toContainText('عمر (الجد-٣)');
  await page.click('#add-son');
  await page.fill('#f-name', 'بدر');
  await page.click('#save');
  await settle(page);
  await expect(page.locator('#editor-title')).toContainText('بدر (د)');
  await shot(page, info, '33-admin-branches');
  await publish(page);
  await expect(page.locator('#status')).toContainText('تم النشر');
  expect(github.data.people.map((p) => [p.id, p.fatherId, p.name])).toEqual([
    ['ANS', null, 'سالم'], ['ANS.2', 'ANS', 'خالد'], ['ANS.3', 'ANS.2', 'عمر'], ['A', 'ANS.3', 'سعد'], ['B', 'ANS.3', 'فهد (أبو زيد)'],
    ['C', null, 'ماجد'], ['C.1', 'C', 'راشد'], ['D', 'ANS.3', 'بدر']]);
});
