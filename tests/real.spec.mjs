// The published tree. When the list it was made from is on this computer, both must be the same.
import { test, expect } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { buildModel, buildSearchIndex, search, serialize, toArabicDigits, validateData } from '../js/core.js';
import { card, expectArabicOnly, expectCleanList, expectReadable, isPhone, open, settle, shot } from './helpers.mjs';

const SOURCE = 'design/mobile-v1/people.json';
const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const published = read('data/family.json');
let data = null;
if (!published.sample) data = published;
else if (existsSync(SOURCE)) data = { schema: 1, sample: false, people: read(SOURCE), retiredIds: [] };

test.skip(!data, 'the real names are not on this computer');
test.beforeEach(({ page }) => published.sample && page.route('**/data/family.json', (route) => route.fulfill({ contentType: 'application/json', body: serialize(data) })));

const under = (model, id) => 1 + model.children.get(id).reduce((n, p) => n + under(model, p.id), 0);
const busiest = (model) => [...model.children].sort((a, b) => b[1].length - a[1].length)[0][0];

test('real data: 883 people, every name unchanged on the tree', async ({ page }, info) => {
  expect(validateData(data)).toEqual([]);
  const model = buildModel(data);
  expect([data.people.length, under(model, 'ANS'), under(model, 'E')]).toEqual([883, 857, 26]);
  await open(page);
  await expect(page.locator('#sample')).toBeHidden();
  if (existsSync(SOURCE)) expect(data.people).toEqual(read(SOURCE));
  await expect(card(page, 'ANS')).toBeInViewport({ ratio: 1 });
  if (!(await isPhone(page)) && !(await page.locator('#to-list').isVisible())) {
    await expectReadable(page, ['ANS', 'ANS.5', 'A', 'D', 'E'], 13);
    for (const id of ['ANS.5', 'A', 'D', 'E']) await expect(card(page, id)).toBeInViewport({ ratio: 1 });
  }
  await expectArabicOnly(page);
  await shot(page, info, '50-real-tree');
  const ms = await page.evaluate(() => { const t = performance.now(); document.querySelector('#show-all').click(); return performance.now() - t; });
  console.log(`${info.project.name}: 883 people drawn in ${Math.round(ms)} ms`);
  expect(ms).toBeLessThan(2500);
  await settle(page);
  // A name on two lines is joined again with the space it was split at.
  const drawn = await page.locator('#tree .node').evaluateAll((all) => all.map((n) => [n.dataset.id, [...n.querySelectorAll('.name')].map((t) => t.textContent).join(' ')]));
  expect(Object.fromEntries(drawn)).toEqual(Object.fromEntries(data.people.map((p) => [p.id, p.name])));
  // Names are fitted to 166. Browsers measure less exactly while the tree is this small, hence 172; the plaque's inner line is at 186.
  const wide = await page.evaluate(() => [...document.querySelectorAll('#tree .node')].flatMap((n) => [...n.querySelectorAll('.name')].filter((t) => t.getComputedTextLength() > (n.dataset.id === 'ANS' ? 258 : 172)).map(() => n.dataset.id)));
  expect(wide, 'names wider than their plaque').toEqual([]);
  // The separate tree has its name above it and no line to the main one.
  const roots = await page.evaluate(() => ({ links: document.querySelectorAll('#tree .link').length, notes: [...document.querySelectorAll('#tree .note')].map((n) => [n.closest('.node').dataset.id, n.textContent]) }));
  expect(roots).toEqual({ links: data.people.length - 2, notes: [['E', `شجرة ${data.people.find((p) => p.id === 'E').name}`]] });
  await shot(page, info, '51-real-all');
});

test('real data: every row of the open tree is free of overlaps, and the largest family is readable', async ({ page }, info) => {
  const model = buildModel(data);
  const father = busiest(model);
  expect(model.children.get(father)).toHaveLength(9);
  await open(page);
  await page.evaluate(() => document.querySelector('#show-all').click());
  await settle(page);
  const overlaps = await page.evaluate(() => {
    const rows = new Map();
    for (const g of document.querySelectorAll('#tree .node')) {
      const [x, y] = g.getAttribute('transform').match(/-?[\d.]+/g).map(Number);
      rows.set(y, [...(rows.get(y) || []), x]);
    }
    return [...rows.values()].flatMap((xs) => xs.sort((a, b) => a - b).filter((x, i) => i && x - xs[i - 1] < 214)).length;
  });
  expect(overlaps).toBe(0);
  await card(page, father).dispatchEvent('click');
  await settle(page);
  await expect(card(page, father)).toBeInViewport({ ratio: 1 });
  await expectReadable(page, [father, ...model.children.get(father).map((p) => p.id)]);
  await shot(page, info, '52-real-nine-sons');
});

test('real data: search counts every match and finds a name with his father', async ({ page }, info) => {
  const found = search(buildSearchIndex(buildModel(data)), 'محمد يوسف');
  // The same question asked without the search code: a محمد whose father is a يوسف, or a name that holds both.
  const by = new Map(data.people.map((p) => [p.id, p]));
  const plain = data.people.filter((p) => `${p.name} ${by.get(p.fatherId)?.name || ''}`.trim().startsWith('محمد يوسف') || p.name.includes('محمد يوسف'));
  expect(found.map((p) => p.id).sort()).toEqual(plain.map((p) => p.id).sort());
  expect(found.length).toBeGreaterThan(0);
  await page.goto('./');
  await page.waitForSelector('body[data-ready]');
  const phone = await isPhone(page);
  if (phone) await page.click('#b-find');
  const [box, list, count] = phone ? ['#find-text', '#find-results', '#find-count'] : ['#search', '#results', '#results .count'];
  await page.fill(box, 'محمد');
  const all = search(buildSearchIndex(buildModel(data)), 'محمد').length;
  await expect(page.locator(count)).toHaveText(`النتائج: ${toArabicDigits(all)}، أضف اسم الأب لتضييق البحث`);
  await shot(page, info, '53-real-search');
  await page.fill(box, 'محمد يوسف');
  await expect(page.locator(count)).toHaveText(`النتائج: ${toArabicDigits(found.length)}`);
  await page.locator(`${list} [role="option"]`).first().click();
  await expect(page.locator(phone ? '.me h2' : '#person-name')).toHaveText(found[0].name);
  await settle(page);
  await shot(page, info, '54-real-found');
});

test('real data: the phone list shows each of the 883 people whole and unchanged', async ({ page }, info) => {
  test.setTimeout(240000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./');
  await page.waitForSelector('body[data-ready]');
  test.skip(!(await isPhone(page)), 'computers show the tree only');
  await expectCleanList(page);
  await shot(page, info, '55-real-phone-home');
  const other = data.people.find((p) => p.id === 'E').name;
  await expect(page.locator('.apart p')).toHaveText(`شجرة ${other}`);
  await page.locator('.apart').scrollIntoViewIfNeeded();
  await shot(page, info, '57-real-phone-second-tree');
  await page.locator('.apart button').click();
  await expect(page.locator('.me h2')).toHaveText(other);
  await expect(page.locator('.father')).toHaveCount(0);
  await shot(page, info, '58-real-phone-second-root');
  // The back button's own event, sent for each person in turn.
  const wrong = await page.evaluate((people) => {
    const by = new Map(people.map((p) => [p.id, p]));
    const out = [];
    const view = document.querySelector('#view');
    for (const p of people) {
      window.dispatchEvent(new PopStateEvent('popstate', { state: { id: p.id } }));
      const fathers = [];
      for (let f = by.get(p.fatherId); f; f = by.get(f.fatherId)) fathers.push(f.name);
      if (view.querySelector('.me h2').textContent !== p.name) out.push(`${p.id}: name`);
      if (JSON.stringify([...view.querySelectorAll('.fathers button')].map((b) => b.textContent)) !== JSON.stringify(fathers)) out.push(`${p.id}: fathers`);
      if (view.scrollWidth > view.clientWidth) out.push(`${p.id}: scrolls sideways`);
      for (const plate of view.querySelectorAll('.plate')) {
        const b = plate.getBoundingClientRect();
        if (b.left < 0 || b.right > innerWidth + 0.5 || plate.scrollWidth > plate.clientWidth + 1) out.push(`${p.id}: overflow`);
      }
    }
    return out;
  }, data.people);
  expect(wrong).toEqual([]);
  const father = busiest(buildModel(data));
  await page.evaluate((id) => window.dispatchEvent(new PopStateEvent('popstate', { state: { id } })), father);
  await expect(page.locator('.son')).toHaveCount(9);
  await expectCleanList(page);
  await shot(page, info, '56-real-phone-nine-sons');
});
