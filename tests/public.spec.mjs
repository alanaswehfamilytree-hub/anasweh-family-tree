import { test, expect } from '@playwright/test';
import { sampleData } from './sample.mjs';
import { card, expectArabicOnly, expectCleanTree, expectReadable, isPhone, open, place, scale, settle, shot, touchPath, useSample } from './helpers.mjs';

test.beforeEach(useSample);

test('loads: Arabic only, RTL, clean layout, no errors, nothing external', async ({ page, baseURL }, info) => {
  const errors = [];
  const external = [];
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('kaspersky-labs.com')) errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  // Kaspersky antivirus on the test computer injects its own script into pages opened over http in Firefox.
  const local = (url) => url.startsWith(baseURL) || url.startsWith('data:') || new URL(url).hostname.endsWith('.kaspersky-labs.com');
  page.on('request', (r) => { if (!local(r.url())) external.push(r.url()); });
  await open(page);
  expect(errors).toEqual([]);
  expect(external).toEqual([]);
  await expect(page).toHaveTitle('شجرة عائلة عشيرة العناسوة');
  expect(await page.evaluate(() => [document.documentElement.dir, document.documentElement.lang])).toEqual(['rtl', 'ar']);
  await expect(page.locator('#sample')).toBeVisible();
  await expect(card(page, 'ANS')).toBeInViewport({ ratio: 1 });
  // Wide screens also open the grandsons, at a slightly smaller size.
  await expectReadable(page, ['ANS', 'C'], page.viewportSize().width > 1500 ? 13 : 15);
  if (page.viewportSize().width > 1500) {
    const cut = await page.locator('#tree .card').evaluateAll((all) => all.filter((c) => { const b = c.getBoundingClientRect(); return b.left < 0 || b.right > innerWidth; }).length);
    expect(cut, 'nobody is cut off at the edges').toBe(0);
  }
  await expectArabicOnly(page);
  await expectCleanTree(page);
  const fonts = await page.evaluate(() => [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replaceAll('"', '')));
  expect(fonts).toEqual(expect.arrayContaining(['El Messiri']));
  const layout = await page.evaluate(() => {
    const box = (s) => document.querySelector(s).getBoundingClientRect();
    const title = box('h1 img');
    const small = [...document.querySelectorAll('button, input')].filter((b) => b.offsetParent).filter((b) => b.getBoundingClientRect().height < 43 || b.getBoundingClientRect().width < 43).map((b) => b.id);
    return { wide: document.documentElement.scrollWidth - innerWidth, small, title: title.width, titleInside: title.left >= 0 && title.right <= innerWidth };
  });
  expect(layout).toMatchObject({ wide: 0, small: [], titleInside: true });
  expect(layout.title).toBeGreaterThan(150);
  await shot(page, info, '01-load');
});

test('zoom buttons, show all and fold', async ({ page }, info) => {
  await open(page);
  const start = await scale(page);
  await page.click('#zoom-in');
  await settle(page);
  expect(await scale(page)).toBeGreaterThan(start * 1.2);
  await shot(page, info, '02-zoom-in');
  await page.click('#zoom-out');
  await settle(page);
  await page.click('#zoom-out');
  await settle(page);
  expect(await scale(page)).toBeLessThan(start);
  await page.click('#show-all');
  await settle(page);
  await expect(page.locator('#tree .node')).toHaveCount(150);
  await expectCleanTree(page);
  const inside = await page.evaluate(() => {
    const stage = document.querySelector('#stage').getBoundingClientRect();
    return [...document.querySelectorAll('#tree .card')].every((n) => {
      const b = n.getBoundingClientRect();
      return b.left >= stage.left && b.right <= stage.right && b.top >= stage.top && b.bottom <= stage.bottom;
    });
  });
  expect(inside, 'every person is on screen').toBe(true);
  const used = await page.evaluate(() => document.querySelector('#tree > g').getBoundingClientRect().height / document.querySelector('#stage').clientHeight);
  expect(used, 'the whole tree uses the height of the screen').toBeGreaterThan(0.4);
  await shot(page, info, '03-show-all');
  // Tapping near a tiny card zooms to that person.
  const target = await card(page, 'A').boundingBox();
  await page.mouse.click(target.x + target.width / 2, target.y + target.height / 2);
  await settle(page);
  await expect(page.locator('#person')).toBeVisible();
  await expectReadable(page, ['A']);
  await page.click('#close');
  await page.click('#reset');
  await settle(page);
  expect(await page.locator('#tree .node').count()).toBeLessThan(40);
  await expect(card(page, 'ANS')).toBeInViewport({ ratio: 1 });
});

test('search, person card, path highlight and details', async ({ page }, info) => {
  await open(page);
  await page.fill('#search', 'عبدالرحمن');
  await expect(page.locator('#results [role="option"]').first()).toContainText('عبد الرحمن');
  await expect(page.locator('#results .count')).toHaveText(/^النتائج: [٠-٩]+$/);
  await expectArabicOnly(page);
  await shot(page, info, '04-search');
  await page.locator('#results [role="option"]').nth(1).click();
  await settle(page);
  await expect(page.locator('#person-name')).toHaveText('عبد الرحمن');
  await expect(page.locator('#person-lineage')).toContainText(' بن ');
  await expect(page.locator('#person-lineage')).toContainText('الجد التجريبي');
  await expect(page.locator('#person-details dt')).toHaveCount(0);
  await expect(page.locator('#person-photo')).toBeHidden();
  const id = await page.locator('#tree .node.selected').getAttribute('data-id');
  await expect(page.locator('#tree .node.on-path')).toHaveCount(id.split('.').length + 1);
  expect(await page.locator('.beam').getAttribute('d')).toMatch(/^M.+V/);
  // The chosen person must not be hidden behind the card or the buttons.
  const covered = await page.evaluate(() => {
    const s = document.querySelector('#tree .node.selected .card').getBoundingClientRect();
    return ['#person', '.controls', '.search', '.site-header'].filter((sel) => {
      const b = document.querySelector(sel).getBoundingClientRect();
      return Math.min(s.right, b.right) - Math.max(s.left, b.left) > 6 && Math.min(s.bottom, b.bottom) - Math.max(s.top, b.top) > 6;
    });
  });
  expect(covered).toEqual([]);
  await expect(card(page, id)).toBeInViewport({ ratio: 1 });
  await expectReadable(page, [id]);
  await expectArabicOnly(page);
  await shot(page, info, '05-card');
  await page.click('#close');
  await expect(page.locator('#person')).toBeHidden();
  await expect(page.locator('#tree .on-path')).toHaveCount(0);

  await page.fill('#search', 'الابن التجريبي الأول');
  await page.keyboard.press('Enter');
  await settle(page);
  await expect(page.locator('#person-details')).toContainText('١٩٠١');
  await expect(page.locator('#person-code')).toHaveText('أ');
  await shot(page, info, '06-card-details');
  await page.fill('#search', 'ققققق');
  await expect(page.locator('#results')).toContainText('لا توجد نتائج');
});

test('request button: email, copy buttons and privacy note', async ({ page, browserName }, info) => {
  await open(page);
  await page.evaluate(() => {
    window.copied = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { window.copied.push(t); } } });
    // Keep the test browser from launching a mail program.
    document.querySelector('#request').addEventListener('click', (e) => e.preventDefault());
  });
  await card(page, 'ANS').click();
  await settle(page);
  await expect(page.locator('#request')).toHaveText('طلب إضافة أو تعديل');
  await expect(page.locator('#request-help')).toBeHidden();
  const mail = new URL(await page.locator('#request').getAttribute('href'));
  expect(mail.protocol + mail.pathname).toBe('mailto:alanaswehfamilytree@gmail.com');
  expect(mail.searchParams.get('body')).toContain('رمز الشخص: الجد');
  await page.click('#request');
  await expect(page.locator('#request-help')).toBeVisible();
  expect(await page.locator('#email').evaluate((e) => e.getClientRects().length), 'the address stays on one line').toBe(1);
  await page.click('#copy-email');
  await expect(page.locator('#toast')).toHaveText('تم نسخ العنوان');
  await page.click('#copy-text');
  await expect(page.locator('#toast')).toHaveText('تم نسخ نص الطلب');
  const copied = await page.evaluate(() => window.copied);
  expect(copied[0]).toBe('alanaswehfamilytree@gmail.com');
  expect(copied[1]).toContain('المرفقات المطلوبة');
  await expect(page.locator('.privacy')).toContainText('للتحقق فقط ثم تُحذف');
  await expectArabicOnly(page);
  await shot(page, info, '07-request');
  await page.keyboard.press('Escape');
  await expect(page.locator('#request-help')).toBeHidden();
  await expect(page.locator('#person-name'), 'Escape closes the dialog only').toBeVisible();
  await page.click('#request');
  // Without the clipboard interface the older copy method must still answer the person.
  if (browserName === 'chromium') {
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined }));
    await page.click('#copy-email');
    await expect(page.locator('#toast')).toHaveText('تم نسخ العنوان');
  }
});

test('choosing a person unfolds his sons only; choosing him again folds them', async ({ page }, info) => {
  await open(page);
  await card(page, 'C').focus();
  await page.keyboard.press('Enter');
  await settle(page);
  await expect(card(page, 'C')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#person-name')).toHaveText('الابن التجريبي الثالث');
  const sons = page.locator('#tree .node[data-id^="C."]');
  const count = await sons.count();
  expect(count).toBeGreaterThan(0);
  await expect(page.locator('#tree .node')).toHaveCount(6 + count);
  await expectCleanTree(page);
  await shot(page, info, '08-unfolded');
  await page.keyboard.press('Enter');
  await settle(page);
  await expect(card(page, 'C')).toHaveAttribute('aria-expanded', 'false');
  await expect(sons).toHaveCount(0);
  await expect(page.locator('#tree .node[data-id="C"] .badge')).toHaveText(/^[٠-٩]+$/);
  // An ancestor in the panel leads to him.
  await page.locator('#person-lineage button').last().click();
  await settle(page);
  await expect(page.locator('#person-name')).toHaveText('الجد التجريبي');
});

test('a father with many sons keeps names readable, and the rest are reached by dragging', async ({ page }, info) => {
  const data = sampleData(30);
  for (let i = 0; i < 12; i += 1) data.people.push({ id: `E.${50 + i}`, fatherId: 'E', name: 'محمد ضياء الدين عبد الحميد', order: 50 + i });
  await page.route('**/data/family.json', (route) => route.fulfill({ json: data }));
  await open(page);
  await page.fill('#search', 'الابن التجريبي الخامس');
  await page.keyboard.press('Enter');
  await settle(page);
  await expect(card(page, 'E')).toBeInViewport({ ratio: 1 });
  await expectReadable(page, ['E', 'E.50', 'E.61']);
  await shot(page, info, '14-many-sons');
});

test('opens straight on the tree: visible, still and ready to tap, with nothing over it', async ({ page }, info) => {
  await page.goto('./');
  await page.waitForSelector('body[data-ready]');
  test.skip(await isPhone(page), 'phones open on the list, tested in phone.spec.mjs');
  // No waiting here: everything must be in place in the first moment.
  const first = await page.evaluate(() => {
    const nodes = [...document.querySelectorAll('#tree .node')];
    const covered = nodes.filter((n) => {
      const b = n.querySelector('.edge').getBoundingClientRect();
      const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
      const stage = document.querySelector('#stage').getBoundingClientRect();
      const inside = x > stage.left && x < stage.right && y > stage.top && y < stage.bottom - 24;
      return inside && document.elementFromPoint(x, y)?.closest('.node') !== n;
    }).map((n) => n.dataset.id);
    return { count: nodes.length, faded: nodes.filter((n) => n.getAttribute('opacity') !== '1.000').length, covered, moving: document.querySelector('#tree').dataset.moving };
  });
  expect(first).toMatchObject({ faded: 0, covered: [], moving: 'no' });
  expect(first.count).toBeGreaterThanOrEqual(6);
  await expect(page.locator('#search')).toBeVisible();
  await expect(page.locator('#zoom-in')).toBeEnabled();
  await expect(page.locator('.gate, canvas:not(#sky)')).toHaveCount(0);
  const before = await page.locator('#tree > g').getAttribute('transform');
  await page.waitForTimeout(700);
  expect(await page.locator('#tree > g').getAttribute('transform'), 'no opening movement').toBe(before);
  const box = await card(page, 'ANS').boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.locator('#person-name')).toHaveText('الجد التجريبي');
  await shot(page, info, '15-first-tap');
});

test('reduced motion: no movement', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await page.fill('#search', 'مصطفى');
  await page.keyboard.press('Enter');
  expect(await page.locator('#tree').getAttribute('data-moving'), 'the view changes at once').toBe('no');
  await expect(page.locator('.beam')).toBeHidden();
  const still = await page.evaluate(async () => {
    const look = () => [document.querySelector('.star g').getAttribute('transform'), document.querySelector('#tree > g').getAttribute('transform'), document.querySelector('#sky').toDataURL()].join();
    await new Promise((r) => { setTimeout(r, 300); });
    const before = look();
    await new Promise((r) => { setTimeout(r, 500); });
    return before === look() && getComputedStyle(document.querySelector('.photo')).animationName === 'none';
  });
  expect(still).toBe(true);
});

test('dragging, wheel and pinch', async ({ page, browserName, hasTouch, isMobile }, info) => {
  await open(page);
  const area = await page.locator('#stage').boundingBox();
  const cx = area.x + area.width * 0.45;
  const cy = area.y + area.height * 0.72;
  const [x0, y0] = await place(page);
  if (hasTouch) await touchPath(page, browserName, [[{ x: cx, y: cy }, { x: cx - 60, y: cy - 40 }]]);
  else {
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx - 60, cy - 40, { steps: 6 });
    await page.mouse.up();
    await settle(page);
  }
  const [x1, y1] = await place(page);
  expect(Math.abs(x1 - x0 + 60)).toBeLessThan(18);
  expect(Math.abs(y1 - y0 + 40)).toBeLessThan(18);
  await expect(page.locator('#person'), 'a drag is not a tap').toBeHidden();
  const k0 = await scale(page);
  if (hasTouch) {
    await touchPath(page, browserName, [[{ x: cx - 30, y: cy }, { x: cx - 75, y: cy }], [{ x: cx + 30, y: cy }, { x: cx + 75, y: cy }]]);
    expect(await scale(page)).toBeGreaterThan(k0 * 1.7);
    await shot(page, info, '09-pinch');
    await touchPath(page, browserName, [[{ x: cx - 75, y: cy }, { x: cx - 25, y: cy }], [{ x: cx + 75, y: cy }, { x: cx + 25, y: cy }]]);
    expect(await scale(page)).toBeLessThan(k0 * 1.1);
    expect(await page.evaluate(() => window.visualViewport.scale), 'the page itself does not zoom').toBeCloseTo(1, 1);
  }
  if (!isMobile) {
    const k1 = await scale(page);
    await page.mouse.move(cx, cy);
    await page.mouse.wheel(0, -240);
    await expect.poll(() => scale(page)).toBeGreaterThan(k1 * 1.2);
    await shot(page, info, '09-wheel');
  }
});

test('error message, retry and the 404 page', async ({ page, baseURL }, info) => {
  let fail = true;
  await page.route('**/data/family.json', (route) => (fail ? route.fulfill({ status: 500 }) : route.continue()));
  await page.goto('./');
  await expect(page.locator('#message')).toContainText('تعذّر تحميل الشجرة');
  await expectArabicOnly(page);
  await shot(page, info, '10-error');
  fail = false;
  await page.click('#retry');
  await expect(page.locator('body[data-ready]')).toBeVisible();
  const response = await page.goto('./missing-page/x');
  expect(response.status()).toBe(404);
  await expect(page.locator('.message')).toContainText('الصفحة غير موجودة');
  await expectArabicOnly(page);
  // Styled, with its title and picture, although the address is two folders deep.
  await expect.poll(() => page.evaluate(() => [document.querySelector('h1 img').naturalWidth > 0, getComputedStyle(document.querySelector('.stage')).position !== 'static' || getComputedStyle(document.body).margin === '0px'])).toEqual([true, true]);
  await shot(page, info, '11-not-found');
  await page.click('.message a');
  await expect(page).toHaveURL(baseURL);
  await expect(page.locator('body[data-ready]')).toBeVisible();
});

test('the admin page opens on the sign-in form only, with no errors and nothing external', async ({ page, baseURL }, info) => {
  const problems = [];
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('kaspersky-labs.com')) problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('request', (r) => { if (!r.url().startsWith(baseURL) && !new URL(r.url()).hostname.endsWith('.kaspersky-labs.com')) problems.push(r.url()); });
  await page.goto('./admin/');
  await expect(page.locator('#login-button')).toBeVisible();
  await expect(page.locator('#workspace')).toBeHidden();
  await page.evaluate(() => document.fonts.ready);
  expect(problems).toEqual([]);
  await shot(page, info, '13-admin-sign-in');
});

test('1000 people stay fast and readable', async ({ page }, info) => {
  const data = sampleData(1000);
  data.people[2].photo = 'photos/test-1.jpg';
  await page.route('**/data/family.json', (route) => route.fulfill({ json: data }));
  await page.route('**/photos/test-1.jpg', (route) => route.fulfill({ path: 'img/salt-real.jpg' }));
  await open(page);
  const ms = await page.evaluate(() => {
    const t = performance.now();
    document.querySelector('#show-all').click();
    return performance.now() - t;
  });
  await settle(page);
  await expect(page.locator('#tree .node')).toHaveCount(1000);
  await expectCleanTree(page);
  info.annotations.push({ type: 'draw 1000', description: `${Math.round(ms)} ms` });
  console.log(`${info.project.name}: 1000 people drawn in ${Math.round(ms)} ms`);
  expect(ms).toBeLessThan(2500);
  await shot(page, info, '12-thousand');
  await page.fill('#search', 'الابن التجريبي الثاني');
  await page.keyboard.press('Enter');
  await settle(page);
  await expect(page.locator('#person-photo')).toBeVisible();
  await expect(card(page, 'B')).toBeInViewport({ ratio: 1 });
  await expectReadable(page, ['B']);
  const drawn = await page.locator('#tree .node').evaluateAll((all) => all.filter((n) => n.style.display !== 'none').length);
  expect(drawn, 'people outside the screen are not drawn').toBeLessThan(60);
  await shot(page, info, '13-thousand-photo');
});
