import { expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { sampleData } from './sample.mjs';

const published = JSON.parse(readFileSync('data/family.json', 'utf8'));

// The tests know the sample people. Once the real names are published they get the sample in their place.
export async function useSample({ page }) {
  if (!published.sample) await page.route('**/data/family.json', (route) => route.fulfill({ json: sampleData(150) }));
}

export async function shot(page, info, name) {
  const file = `${info.project.name}-${name}`.replace(/[^\w-]+/g, '_');
  await page.screenshot({ path: `tests/screenshots/${file}.png`, scale: 'css' });
}

export async function settle(page) {
  await page.waitForFunction(() => document.querySelector('#tree').dataset.moving !== 'yes');
  await page.evaluate(() => new Promise((r) => { requestAnimationFrame(() => requestAnimationFrame(r)); }));
}

export const isPhone = (page) => page.locator('#phone-nav').isVisible();

// Opens the page on the tree. Phones start on the list, so there the tree is one tap further.
export async function open(page, path = './') {
  await page.goto(path);
  await page.waitForSelector('body[data-ready]');
  if (await isPhone(page)) await page.click('#b-map');
  await settle(page);
}

// Nothing sticks out of the screen, and no text leaves its plaque.
export async function expectCleanList(page) {
  const problems = await page.evaluate(() => {
    const out = [];
    const view = document.querySelector('#view');
    if (view.scrollWidth > view.clientWidth || document.documentElement.scrollWidth > innerWidth) out.push('scrolls sideways');
    for (const plate of view.querySelectorAll('.plate')) {
      const box = plate.getBoundingClientRect();
      if (box.left < 0 || box.right > innerWidth + 0.5) out.push(`plaque outside: ${plate.textContent}`);
      const range = document.createRange();
      range.selectNodeContents(plate);
      for (const t of range.getClientRects()) if (t.width && (t.left < box.left + 4 || t.right > box.right - 4 || t.top < box.top || t.bottom > box.bottom)) out.push(`text leaves its plaque: ${plate.textContent}`);
    }
    for (const li of view.querySelectorAll('.sons li')) {
      const [line, twig, b] = [getComputedStyle(li, '::before'), getComputedStyle(li, '::after'), li.getBoundingClientRect()];
      if (b.right - parseFloat(line.right) > innerWidth || b.right - parseFloat(twig.right) > innerWidth) out.push('line outside the screen');
    }
    return out;
  });
  expect(problems).toEqual([]);
}

// Any Latin letter in visible text, labels, the title or meta tags, except the contact address.
export async function expectArabicOnly(page) {
  const found = await page.evaluate(() => {
    const texts = [document.title];
    for (const m of document.querySelectorAll('meta[name="description"], meta[property]')) texts.push(m.content);
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) if (!walker.currentNode.parentElement.closest('script, style, noscript')) texts.push(walker.currentNode.data);
    for (const e of document.querySelectorAll('*')) for (const a of ['aria-label', 'title', 'alt', 'placeholder']) if (e.hasAttribute(a)) texts.push(e.getAttribute(a));
    return texts.map((t) => t.replaceAll('alanaswehfamilytree@gmail.com', '')).filter((t) => /[A-Za-z]/.test(t));
  });
  expect(found).toEqual([]);
}

// Cards never overlap, names stay inside their cards, and the eldest brother is on the right.
export async function expectCleanTree(page) {
  const problems = await page.evaluate(() => {
    const out = [];
    const rows = new Map();
    for (const g of document.querySelectorAll('#tree .node')) {
      const [x, y] = g.getAttribute('transform').match(/-?[\d.]+/g).map(Number);
      if (!rows.has(y)) rows.set(y, []);
      rows.get(y).push({ x, id: g.dataset.id });
      if (g.style.display === 'none') continue;
      for (const t of g.querySelectorAll('.name')) {
        const w = t.getComputedTextLength();
        if (w > (g.dataset.id === 'ANS' ? 252 : 167)) out.push(`${g.dataset.id}: name is ${Math.round(w)} wide`);
        if (Number(t.getAttribute('font-size')) < 13) out.push(`${g.dataset.id}: name is too small`);
      }
    }
    for (const row of rows.values()) {
      row.sort((a, b) => a.x - b.x);
      row.forEach((n, i) => { if (i && n.x - row[i - 1].x < 214) out.push(`${n.id} overlaps ${row[i - 1].id}`); });
    }
    return out;
  });
  expect(problems).toEqual([]);
  const order = await page.evaluate(async () => {
    const { people } = await (await fetch(`${location.pathname.replace(/admin\/$/, '')}data/family.json`)).json();
    const at = (id) => Number(document.querySelector(`#tree .node[data-id="${id}"]`)?.getAttribute('transform').match(/-?[\d.]+/)[0]);
    return people.filter((p) => p.fatherId === 'ANS').sort((a, b) => a.order - b.order).map((p) => at(p.id));
  });
  expect(order.every((x, i) => i === 0 || x < order[i - 1]), 'eldest on the right').toBe(true);
}

// The names of these people are at least 15 pixels high on screen.
export async function expectReadable(page, ids, least = 15) {
  const sizes = await page.evaluate((list) => {
    const k = Number(document.querySelector('#tree').dataset.scale);
    return list.map((id) => Number(document.querySelector(`#tree .node[data-id="${id}"] .name`).getAttribute('font-size')) * k);
  }, ids);
  for (const size of sizes) expect(size).toBeGreaterThanOrEqual(least);
}

export const card = (page, id) => page.locator(`#tree .node[data-id="${id}"] .card`);
export const scale = (page) => page.locator('#tree').evaluate((e) => Number(e.dataset.scale));
export const place = (page) => page.locator('#tree > g').evaluate((g) => g.getAttribute('transform').match(/-?[\d.]+/g).slice(0, 2).map(Number));

// Two fingers moving apart (or one finger dragging). Chromium gets real touch input through the
// browser; WebKit has no such interface, so there the same pointer events are dispatched by script.
export async function touchPath(page, browserName, fingers, steps = 8) {
  const at = (f, t) => ({ x: f[0].x + (f[1].x - f[0].x) * t, y: f[0].y + (f[1].y - f[0].y) * t });
  if (browserName === 'chromium') {
    const cdp = await page.context().newCDPSession(page);
    const send = (type, t) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : fingers.map((f, id) => ({ ...at(f, t), id })) });
    await send('touchStart', 0);
    for (let i = 1; i <= steps; i += 1) await send('touchMove', i / steps);
    await send('touchEnd', 1);
  } else {
    const events = [];
    const add = (type, t) => fingers.forEach((f, i) => events.push({ type, id: i + 11, ...at(f, t) }));
    add('pointerdown', 0);
    for (let i = 1; i <= steps; i += 1) add('pointermove', i / steps);
    add('pointerup', 1);
    await page.evaluate(async (list) => {
      const svg = document.querySelector('#tree');
      for (const e of list) {
        svg.dispatchEvent(new PointerEvent(e.type, { pointerId: e.id, pointerType: 'touch', isPrimary: e.id === 11, bubbles: true, cancelable: true, clientX: e.x, clientY: e.y }));
        await new Promise((r) => { setTimeout(r, 8); });
      }
    }, events);
  }
  await settle(page);
}
