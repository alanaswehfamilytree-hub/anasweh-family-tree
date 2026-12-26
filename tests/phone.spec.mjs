// The list that phones open on. Skipped on computers.
import { test, expect } from '@playwright/test';
import { sampleData } from './sample.mjs';
import { card, expectArabicOnly, expectCleanList, isPhone, settle, shot, useSample } from './helpers.mjs';

test.beforeEach(useSample);

const start = async (page) => {
  await page.goto('./');
  await page.waitForSelector('body[data-ready]');
  test.skip(!(await isPhone(page)), 'computers show the tree only');
};
const name = (page) => page.locator('.me h2');
const son = (page, text) => page.locator('.son').filter({ hasText: text }).first();
const still = (page) => page.waitForFunction(() => document.querySelector('#view').getAnimations({ subtree: true }).every((a) => a.playState !== 'running'));

// Three grandfathers in one line, long names, a separate root, one person with every detail.
function forest() {
  const data = sampleData(60);
  data.people.forEach((p) => { if (p.fatherId === 'ANS') p.fatherId = 'ANS.3'; });
  data.people.push({ id: 'ANS.2', fatherId: 'ANS', name: 'الجد التجريبي الثاني', order: 1 }, { id: 'ANS.3', fatherId: 'ANS.2', name: 'الجد التجريبي الثالث', order: 1 });
  data.people.push({ id: 'F', fatherId: null, name: 'أصل تجريبي منفصل', order: 2 }, { id: 'F.1', fatherId: 'F', name: 'ابن الأصل المنفصل', order: 1 });
  for (let i = 1; i < 10; i += 1) data.people.push({ id: `F.1.${i}`, fatherId: 'F.1', name: 'محمد ضياء الدين عبد الحميد', order: i });
  data.people.find((p) => p.id === 'A').photo = 'photos/test-1.jpg';
  return data;
}
async function withForest(page) {
  await page.route('**/data/family.json', (route) => route.fulfill({ json: forest() }));
  await page.route('**/photos/test-1.jpg', (route) => route.fulfill({ path: 'img/salt-real.jpg' }));
}

test('phone: opens on the grandfather, clean, Arabic only, no errors', async ({ page, baseURL }, info) => {
  const problems = [];
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('kaspersky-labs.com')) problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('request', (r) => { if (!r.url().startsWith(baseURL) && !new URL(r.url()).hostname.endsWith('.kaspersky-labs.com')) problems.push(r.url()); });
  await start(page);
  await expect(name(page)).toHaveText('الجد التجريبي');
  await expect(page.locator('.son')).toHaveCount(5);
  await expect(page.locator('#sample')).toBeVisible();
  await expect(page.locator('#b-up')).toBeDisabled();
  for (const hidden of ['#tree', '#search', '#tools', '#to-list', '#find']) await expect(page.locator(hidden)).toBeHidden();
  await expectArabicOnly(page);
  await expectCleanList(page);
  const layout = await page.evaluate(() => {
    const title = document.querySelector('h1 img').getBoundingClientRect();
    const small = [...document.querySelectorAll('button, a.ask')].filter((b) => b.offsetParent && b.getBoundingClientRect().height < 44).map((b) => b.textContent);
    return { small, inside: title.left >= 0 && title.right <= innerWidth, title: title.width };
  });
  expect(layout).toMatchObject({ small: [], inside: true });
  expect(layout.title).toBeGreaterThan(150);
  expect(problems).toEqual([]);
  await shot(page, info, '40-phone-home');
});

test('phone: from father to son and back with the back button', async ({ page }, info) => {
  await withForest(page);
  await start(page);
  await expect(page.locator('.only')).toHaveText(['الجد التجريبي الثاني', 'الجد التجريبي الثالث']);
  await expect(page.locator('.apart')).toContainText('شجرة أصل تجريبي منفصل');
  await expectCleanList(page);
  await shot(page, info, '41-phone-line');
  await son(page, 'الابن التجريبي الأول').click();
  await expect(name(page)).toHaveText('الابن التجريبي الأول');
  await still(page);
  await expect(page.locator('.father')).toHaveText('الجد التجريبي الثالث');
  await expect(page.locator('.fathers')).toHaveText(/بن الجد التجريبي الثالث بن الجد التجريبي الثاني بن الجد التجريبي/);
  await expect(page.locator('.me dl')).toContainText('١٩٠١');
  await expect(page.locator('.me img')).toBeVisible();
  await expect(page.locator('.facts')).toContainText('الرمز: أ');
  await expectArabicOnly(page);
  await expectCleanList(page);
  await shot(page, info, '42-phone-person');
  const grandson = await page.locator('.son b, .only').first().textContent();
  await page.locator('.son, .only').first().click();
  await expect(name(page)).toHaveText(grandson);
  await page.click('#b-up');
  await expect(name(page)).toHaveText('الابن التجريبي الأول');
  await page.locator('.fathers button').last().click();
  await expect(name(page)).toHaveText('الجد التجريبي');
  for (const previous of ['الابن التجريبي الأول', grandson, 'الابن التجريبي الأول', 'الجد التجريبي']) {
    await page.goBack();
    await expect(name(page)).toHaveText(previous);
  }
  await page.locator('.apart button').click();
  await expect(name(page)).toHaveText('أصل تجريبي منفصل');
  await expect(page.locator('.son')).toHaveCount(9);
  await still(page);
  await expectCleanList(page);
  await page.locator('.son').last().scrollIntoViewIfNeeded();
  await shot(page, info, '43-phone-nine-sons');
  // Going back also returns to the same place on the list.
  const y = await page.locator('#view').evaluate((v) => v.scrollTop);
  await page.locator('.son').last().click();
  await expect(page.locator('.none')).toBeVisible();
  await page.goBack();
  await expect(page.locator('.son')).toHaveCount(9);
  expect(await page.locator('#view').evaluate((v) => v.scrollTop)).toBeCloseTo(y, -1);
});

test('phone: search with the name of the father, and back', async ({ page }, info) => {
  await start(page);
  await page.click('#b-find');
  await expect(page.locator('#find-text')).toBeFocused();
  await page.fill('#find-text', 'عبدالرحمن');
  const options = page.locator('#find-results [role="option"]');
  const all = await options.count();
  expect(all).toBeGreaterThan(1);
  await expect(page.locator('#find-count')).toHaveText(/^النتائج: [٠-٩]+$/);
  await expectArabicOnly(page);
  await shot(page, info, '44-phone-search');
  const father = (await options.first().locator('small').textContent()).split('بن ')[1].trim();
  await page.fill('#find-text', `عبد الرحمن بن ${father}`);
  expect(await options.count()).toBeLessThan(all);
  await options.first().click();
  await expect(page.locator('#find')).toBeHidden();
  await expect(name(page)).toHaveText('عبد الرحمن');
  await expect(page.locator('.father')).toHaveText(father);
  await page.goBack();
  await expect(name(page), 'back skips the search and returns to the previous person').toHaveText('الجد التجريبي');
  await page.click('#b-find');
  await page.fill('#find-text', 'ققققق');
  await expect(page.locator('#find-count')).toContainText('لا توجد نتائج');
  await page.goBack();
  await expect(page.locator('#find')).toBeHidden();
  await page.click('#b-find');
  await page.click('#find-close');
  await expect(page.locator('#find')).toBeHidden();
  await expect(name(page)).toHaveText('الجد التجريبي');
});

test('phone: the whole tree and the way back to the same person', async ({ page }, info) => {
  await start(page);
  await son(page, 'الابن التجريبي الثالث').click();
  await still(page);
  await page.click('#b-map');
  await settle(page);
  await expect(page.locator('#view')).toBeHidden();
  await expect(card(page, 'C')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#tree .node.selected')).toHaveAttribute('data-id', 'C');
  const back = page.locator('#to-list');
  await expect(back).toHaveText('رجوع إلى القائمة');
  expect((await back.boundingBox()).height).toBeGreaterThanOrEqual(48);
  await expectArabicOnly(page);
  await shot(page, info, '45-phone-map');
  await back.click();
  await expect(name(page)).toHaveText('الابن التجريبي الثالث');
  // The back button closes the tree too, and someone chosen on the tree is then on the list.
  await page.click('#b-map');
  await settle(page);
  await page.fill('#search', 'الابن التجريبي الثاني');
  await page.keyboard.press('Enter');
  await settle(page);
  await expect(page.locator('#person-name')).toHaveText('الابن التجريبي الثاني');
  await shot(page, info, '46-phone-map-person');
  await page.goBack();
  await expect(page.locator('#tree')).toBeHidden();
  await expect(name(page)).toHaveText('الابن التجريبي الثاني');
  await page.goBack();
  await expect(name(page)).toHaveText('الجد التجريبي');
});

test('phone: the request goes out for the person on the card', async ({ page }) => {
  await start(page);
  await son(page, 'الابن التجريبي الثاني').click();
  await still(page);
  await page.evaluate(() => {
    window.copied = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { window.copied.push(t); } } });
    document.querySelector('.ask').addEventListener('click', (e) => e.preventDefault());
  });
  const mail = new URL(await page.locator('.ask').getAttribute('href'));
  expect(mail.pathname).toBe('alanaswehfamilytree@gmail.com');
  expect(mail.searchParams.get('body')).toContain('رمز الشخص: ب');
  await page.click('.ask');
  await expect(page.locator('#request-help')).toBeVisible();
  await page.click('#copy-text');
  expect((await page.evaluate(() => window.copied))[0]).toContain('الابن التجريبي الثاني بن الجد التجريبي');
});

test('phone: reduced motion, reloading and turning into a wide window', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await start(page);
  await son(page, 'الابن التجريبي الرابع').click();
  expect(await page.evaluate(() => document.querySelector('#view').getAnimations({ subtree: true }).length)).toBe(0);
  await page.reload();
  await expect(name(page), 'reloading keeps the person').toHaveText('الابن التجريبي الرابع');
  const size = page.viewportSize();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.locator('#view')).toBeHidden();
  await expect(page.locator('#person-name')).toHaveText('الابن التجريبي الرابع');
  await expect(card(page, 'D')).toBeInViewport({ ratio: 1 });
  await page.setViewportSize(size);
  await expect(name(page)).toHaveText('الابن التجريبي الرابع');
});
