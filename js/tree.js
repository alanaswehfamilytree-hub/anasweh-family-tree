// Draws the tree as SVG and handles pan, zoom, pinch, collapsing and path highlighting.
import { publicCode, toArabicDigits, pathToRoot } from './core.js';

const NS = 'http://www.w3.org/2000/svg';
export const CARD_W = 180;
export const CARD_H = 72;
const GAP_X = 26;
const COUSIN_GAP = 44;
const ROW = CARD_H + 92;
const MAX_SCALE = 2.4;
const FAR_SCALE = 0.32;
const FONT = '"IBM Plex Sans Arabic", sans-serif';

const cardPath = (inset, r) => {
  const [l, t, w, b] = [inset, inset, CARD_W - inset, CARD_H - inset];
  return `M${l + r},${t}H${w - r}A${r},${r} 0 0 0 ${w},${t + r}V${b - r}A${r},${r} 0 0 0 ${w - r},${b}`
    + `H${l + r}A${r},${r} 0 0 0 ${l},${b - r}V${t + r}A${r},${r} 0 0 0 ${l + r},${t}Z`;
};
const OUTER = cardPath(0, 11);
const INNER = cardPath(5, 10);
const DIAMONDS = [0, CARD_W].map((x) => `M${x},${CARD_H / 2 - 7}l7,7l-7,7l-7,-7Z`).join('');

function el(name, attrs = {}, parent = null) {
  const node = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (parent) parent.append(node);
  return node;
}

const measurer = document.createElement('canvas').getContext('2d');
const fitCache = new Map();

// Picks the largest size at which the name fits its card, on one line or two.
function fitName(name) {
  const cached = fitCache.get(name);
  if (cached) return cached;
  const max = CARD_W - 28;
  const width = (text, size) => {
    measurer.font = `600 ${size}px ${FONT}`;
    return measurer.measureText(text).width;
  };
  let result = null;
  for (let size = 23; size >= 19 && !result; size -= 1) if (width(name, size) <= max) result = { size, lines: [name] };
  if (!result) {
    const words = name.split(' ');
    for (let size = 18; size >= 10 && !result; size -= 1) {
      let best = null;
      for (let i = 1; i < words.length; i += 1) {
        const lines = [words.slice(0, i).join(' '), words.slice(i).join(' ')];
        const widest = Math.max(...lines.map((l) => width(l, size)));
        if (!best || widest < best.widest) best = { widest, lines };
      }
      if (best && best.widest <= max) result = { size, lines: best.lines };
      else if (width(name, size) <= max) result = { size, lines: [name] };
    }
  }
  result ||= { size: 10, lines: [name] };
  fitCache.set(name, result);
  return result;
}

// Compact tidy layout using subtree contours. The eldest son ends up on the right.
export function layoutTree(model, isOpen, stretch = 1) {
  const offsets = new Map();
  const visit = (person) => {
    const kids = isOpen(person.id) ? model.children.get(person.id) : [];
    let left = [];
    let right = [];
    const at = [];
    kids.forEach((kid, i) => {
      const c = visit(kid);
      let shift = 0;
      if (i > 0) {
        shift = -Infinity;
        for (let d = 0; d < Math.min(right.length, c.left.length); d += 1) {
          shift = Math.max(shift, right[d] - c.left[d] + CARD_W + (d === 0 ? GAP_X : COUSIN_GAP));
        }
      }
      at.push(shift);
      c.left.forEach((v, d) => { if (d >= left.length) left[d] = v + shift; });
      c.right.forEach((v, d) => { right[d] = v + shift; });
    });
    const mid = kids.length ? (at[0] + at[at.length - 1]) / 2 : 0;
    kids.forEach((kid, i) => offsets.set(kid.id, at[i] - mid));
    return { left: [0, ...left.map((v) => v - mid)], right: [0, ...right.map((v) => v - mid)] };
  };
  visit(model.root);
  const nodes = [];
  const place = (person, x, depth) => {
    nodes.push({ person, x: -x, y: depth * ROW * stretch, depth });
    if (isOpen(person.id)) for (const kid of model.children.get(person.id)) place(kid, x + offsets.get(kid.id), depth + 1);
  };
  place(model.root, 0, 0);
  return nodes;
}

export class TreeView {
  constructor(svg, { onSelect = () => {}, getInsets = () => ({ top: 0, right: 0, bottom: 0, left: 0 }) } = {}) {
    this.svg = svg;
    this.onSelect = onSelect;
    this.getInsets = getInsets;
    this.view = { x: 0, y: 0, k: 1 };
    this.open = new Set();
    // Rows are spread apart while the whole tree is shown, so that it fills tall screens.
    this.stretch = 1;
    this.nodes = [];
    this.selected = null;
    this.pointers = new Map();
    this.world = el('g', {}, svg);
    this.linkLayer = el('path', { class: 'link' }, this.world);
    this.pathLayer = el('path', { class: 'link link-path' }, this.world);
    this.nodeLayer = el('g', {}, this.world);
    this.bindEvents();
    new ResizeObserver(() => this.onResize()).observe(svg);
  }

  /* ----- data ----- */

  setModel(model, { keepView = false } = {}) {
    this.model = model;
    if (keepView) {
      for (const id of [...this.open]) if (!model.byId.has(id)) this.open.delete(id);
      if (this.selected && !model.byId.has(this.selected)) this.selected = null;
      this.render();
      this.apply();
    } else {
      this.selected = null;
      this.resetView(false);
    }
  }

  isOpen = (id) => this.open.has(id);

  render() {
    this.nodes = layoutTree(this.model, this.isOpen, this.stretch);
    this.position = new Map(this.nodes.map((n) => [n.person.id, n]));
    this.nodeLayer.replaceChildren(...this.nodes.map((n) => this.drawNode(n)));
    const xs = this.nodes.map((n) => n.x);
    this.box = {
      left: Math.min(...xs) - CARD_W / 2,
      right: Math.max(...xs) + CARD_W / 2,
      top: 0,
      bottom: Math.max(...this.nodes.map((n) => n.y)) + CARD_H + 34,
    };
    this.linkLayer.setAttribute('d', this.nodes.map((n) => this.linkTo(n)).join(''));
    this.highlight();
  }

  linkTo(n) {
    const father = n.person.fatherId && this.position.get(n.person.fatherId);
    if (!father) return '';
    const y0 = father.y + CARD_H;
    return `M${father.x},${y0}V${y0 + (n.y - y0) * 0.61}H${n.x}V${n.y}`;
  }

  drawNode(n) {
    const { person } = n;
    const code = publicCode(person.id);
    const g = el('g', { class: 'node', transform: `translate(${n.x - CARD_W / 2},${n.y})` });
    g.dataset.id = person.id;
    const card = el('g', { class: 'card', role: 'button', tabindex: '0', 'aria-label': `${person.name}، الرمز ${code}` }, g);
    el('path', { class: 'card-outer', d: OUTER }, card);
    el('path', { class: 'card-inner', d: INNER }, card);
    el('path', { class: 'card-gem', d: DIAMONDS }, card);
    const { size, lines } = fitName(person.name);
    const baselines = lines.length === 1 ? [35] : [25, 25 + size * 1.12];
    lines.forEach((line, i) => {
      const text = el('text', { class: 'name', x: CARD_W / 2, y: baselines[i], 'font-size': size, direction: 'rtl' }, card);
      text.textContent = line;
    });
    const codeText = el('text', { class: 'code', x: CARD_W / 2, y: lines.length === 1 ? 58 : 62.5, 'font-size': lines.length === 1 ? 16 : 14, direction: 'rtl' }, card);
    codeText.textContent = code;
    const sons = this.model.children.get(person.id).length;
    if (sons) {
      const open = this.isOpen(person.id);
      const count = toArabicDigits(sons);
      const toggle = el('g', {
        class: open ? 'toggle is-open' : 'toggle',
        role: 'button',
        tabindex: '0',
        'aria-expanded': String(open),
        'aria-label': open ? `إخفاء أبناء ${person.name}` : `إظهار أبناء ${person.name}، العدد ${count}`,
        transform: `translate(${CARD_W / 2},${CARD_H + 17})`,
      }, g);
      el('rect', { class: 'hit', x: -40, y: -15, width: 80, height: 50 }, toggle);
      el('rect', { class: 'badge', x: -26, y: -15, width: 52, height: 32, rx: 16 }, toggle);
      const label = el('text', { y: 7, 'font-size': 20, direction: 'rtl' }, toggle);
      label.textContent = open ? '−' : `+${count}`;
    }
    n.g = g;
    n.shown = true;
    return g;
  }

  highlight() {
    const path = this.selected ? pathToRoot(this.model, this.selected).map((p) => p.id) : [];
    const onPath = new Set(path);
    let d = '';
    for (const n of this.nodes) {
      const id = n.person.id;
      n.g.classList.toggle('on-path', onPath.has(id));
      n.g.classList.toggle('selected', id === this.selected);
      if (onPath.has(id)) d += this.linkTo(n);
    }
    this.pathLayer.setAttribute('d', d);
  }

  /* ----- actions ----- */

  // Changes the row spacing while keeping whatever is at the given screen height in place.
  setStretch(stretch, screenY) {
    if (stretch === this.stretch) return;
    const worldY = (screenY - this.view.y) / this.view.k;
    const moved = worldY * (stretch / this.stretch);
    this.stretch = stretch;
    this.render();
    this.view.y = screenY - moved * this.view.k;
  }

  reveal(id) {
    let changed = false;
    for (const p of pathToRoot(this.model, id).slice(1)) {
      if (!this.open.has(p.id)) { this.open.add(p.id); changed = true; }
    }
    if (changed) this.render();
  }

  select(id, { notify = true } = {}) {
    if (!this.model.byId.has(id)) return;
    this.selected = id;
    this.setStretch(1, (this.position.get(id)?.y || 0) * this.view.k + this.view.y);
    this.reveal(id);
    this.highlight();
    if (notify) this.onSelect(id);
    this.focusOn(id);
  }

  // Selects a person with his sons unfolded, for example to show sons that were just imported.
  selectWithSons(id) {
    if (!this.open.has(id) && this.model.children.get(id)?.length) {
      this.open.add(id);
      this.render();
    }
    this.select(id);
  }

  clearSelection() {
    this.selected = null;
    this.highlight();
  }

  focusOn(id) {
    const n = this.position.get(id);
    const area = this.freeArea();
    const k = Math.min(Math.max(this.view.k, area.width < 500 ? 0.95 : 1.1), 1.5);
    // Keep the person clear of the card, with room below for the sons when there is any.
    const cy = area.top + Math.max(CARD_H * k * 0.5 + 8, area.height * 0.42);
    this.animateTo({ k, x: area.left + area.width / 2 - n.x * k, y: cy - (n.y + CARD_H / 2) * k });
  }

  toggle(id) {
    const before = this.position.get(id);
    const opening = !this.open.has(id);
    if (opening) this.open.add(id);
    else this.open.delete(id);
    this.render();
    const after = this.position.get(id);
    this.view.x += (before.x - after.x) * this.view.k;
    this.apply();
    const area = this.freeArea();
    const { k, x, y } = this.view;
    if (opening) {
      const bottom = (after.y + ROW + CARD_H + 40) * k + y;
      const over = bottom - (area.top + area.height);
      const room = after.y * k + y - area.top - 8;
      if (over > 0 && room > 0) this.animateTo({ k, x, y: y - Math.min(over, room) });
    }
    this.nodeLayer.querySelector(`[data-id="${CSS.escape(id)}"] .toggle`)?.focus({ preventScroll: true });
  }

  zoomBy(factor) {
    const area = this.freeArea();
    const px = area.left + area.width / 2;
    const py = area.top + area.height / 2;
    this.animateTo(this.scaledAround(px, py, factor, this.target || this.view), 250);
  }

  showAll() {
    for (const [id, kids] of this.model.children) if (kids.length) this.open.add(id);
    this.stretch = 1;
    this.render();
    const area = this.freeArea(true);
    const { k } = this.fitView(true);
    if (k < FAR_SCALE) {
      this.stretch = Math.min(Math.max((area.height * 0.78) / ((this.box.bottom - this.box.top) * k), 1), 60);
      this.render();
    }
    this.animateTo(this.fitView(true));
  }

  resetView(animate = true) {
    // Open as many generations as stay readable on this screen, and at least the sons.
    const levels = (depth) => {
      const open = new Set();
      const visit = (person, d) => {
        if (d >= depth) return;
        open.add(person.id);
        this.model.children.get(person.id).forEach((kid) => visit(kid, d + 1));
      };
      visit(this.model.root, 0);
      return open;
    };
    const area = this.freeArea();
    let chosen = levels(1);
    for (let depth = 2; depth <= 4; depth += 1) {
      const open = levels(depth);
      const xs = layoutTree(this.model, (id) => open.has(id)).map((n) => n.x);
      const width = Math.max(...xs) - Math.min(...xs) + CARD_W + 40;
      if (area.width / width < 0.72) break;
      chosen = open;
    }
    this.open = chosen;
    this.stretch = 1;
    this.render();
    const fit = this.fitView();
    const k = Math.min(Math.max(fit.k, 0.72), 1.15);
    const target = { k, x: area.left + area.width / 2, y: Math.max(fit.y, area.top + 14) };
    if (k <= fit.k) target.x = area.left + area.width / 2 - ((this.box.left + this.box.right) / 2) * k;
    else target.y = area.top + 14;
    if (animate) this.animateTo(target);
    else { this.stop(); this.view = target; this.apply(); }
  }

  /* ----- view ----- */

  // With whole = true the buttons at the side count as covered space too.
  freeArea(whole = false) {
    const { clientWidth: w, clientHeight: h } = this.svg.parentElement;
    const i = this.getInsets(whole);
    return { left: i.left, top: i.top, width: Math.max(w - i.left - i.right, 60), height: Math.max(h - i.top - i.bottom, 60) };
  }

  fitView(whole = false) {
    const area = this.freeArea(whole);
    const w = this.box.right - this.box.left;
    const h = this.box.bottom - this.box.top;
    const k = Math.min((area.width - 32) / w, (area.height - 28) / h, 1.3);
    return {
      k,
      x: area.left + area.width / 2 - ((this.box.left + this.box.right) / 2) * k,
      y: area.top + 14 + Math.max(0, (area.height - 28 - h * k) * 0.3),
    };
  }

  minScale() {
    return Math.min(this.fitView().k * 0.9, 0.4);
  }

  scaledAround(px, py, factor, from = this.view) {
    const k = Math.min(Math.max(from.k * factor, this.minScale()), MAX_SCALE);
    const f = k / from.k;
    return { k, x: px - (px - from.x) * f, y: py - (py - from.y) * f };
  }

  apply() {
    if (!this.box) return;
    // Zooming back in brings the normal row spacing back.
    const zoomingOut = this.target && this.target.k < FAR_SCALE;
    if (this.stretch > 1 && this.view.k >= FAR_SCALE && !zoomingOut) this.setStretch(1, this.svg.parentElement.clientHeight / 2);
    const { clientWidth: w, clientHeight: h } = this.svg.parentElement;
    const v = this.view;
    // The tree can never be dragged completely off the screen.
    const keep = 90;
    v.x = Math.min(Math.max(v.x, keep - this.box.right * v.k), w - keep - this.box.left * v.k);
    v.y = Math.min(Math.max(v.y, keep - this.box.bottom * v.k), h - keep - this.box.top * v.k);
    this.world.setAttribute('transform', `translate(${v.x.toFixed(2)},${v.y.toFixed(2)}) scale(${v.k.toFixed(4)})`);
    this.svg.classList.toggle('far', v.k < FAR_SCALE);
    this.svg.dataset.scale = v.k.toFixed(3);
    const margin = 60;
    for (const n of this.nodes) {
      const sx = n.x * v.k + v.x;
      const sy = n.y * v.k + v.y;
      const half = (CARD_W / 2) * v.k + margin;
      const shown = sx > -half && sx < w + half && sy > -(CARD_H + 40) * v.k - margin && sy < h + margin;
      if (shown !== n.shown) {
        n.shown = shown;
        n.g.style.display = shown ? '' : 'none';
      }
    }
  }

  stop() {
    cancelAnimationFrame(this.frame);
    this.target = null;
    this.svg.dataset.moving = 'no';
  }

  animateTo(target, duration = 650) {
    this.stop();
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.view = { ...target };
      this.apply();
      return;
    }
    const { clientWidth: w, clientHeight: h } = this.svg.parentElement;
    const from = { ...this.view };
    const centre = (v) => ({ x: (w / 2 - v.x) / v.k, y: (h / 2 - v.y) / v.k });
    const [c0, c1] = [centre(from), centre(target)];
    const ratio = Math.log(target.k / from.k);
    const start = performance.now();
    this.target = target;
    this.svg.dataset.moving = 'yes';
    const step = (now) => {
      const t = Math.min(Math.max((now - start) / duration, 0), 1);
      const e = t < 0.5 ? 4 * t ** 3 : 1 - ((-2 * t + 2) ** 3) / 2;
      const k = from.k * Math.exp(ratio * e);
      this.view = { k, x: w / 2 - (c0.x + (c1.x - c0.x) * e) * k, y: h / 2 - (c0.y + (c1.y - c0.y) * e) * k };
      if (t < 1) this.frame = requestAnimationFrame(step);
      else { this.view = { ...target }; this.stop(); }
      this.apply();
    };
    this.frame = requestAnimationFrame(step);
  }

  onResize() {
    if (!this.model) return;
    const width = this.svg.clientWidth;
    const height = this.svg.clientHeight;
    if (this.size && (Math.abs(width - this.size.width) > 40 || Math.abs(height - this.size.height) > 160)) {
      if (this.selected) this.focusOn(this.selected);
      else {
        this.view.x += (width - this.size.width) / 2;
        this.apply();
      }
    } else this.apply();
    this.size = { width, height };
  }

  /* ----- input ----- */

  bindEvents() {
    const { svg } = this;
    const local = (e) => {
      const r = svg.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    let tap = null;
    let lastPointerTap = -Infinity;

    svg.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      this.stop();
      this.pointers.set(e.pointerId, local(e));
      try { svg.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
      tap = this.pointers.size === 1 ? { target: e.target, at: local(e) } : null;
    });

    svg.addEventListener('pointermove', (e) => {
      const prev = this.pointers.get(e.pointerId);
      if (!prev) return;
      const now = local(e);
      if (this.pointers.size === 1) {
        if (tap) {
          if (Math.hypot(now.x - tap.at.x, now.y - tap.at.y) < 9) return;
          tap = null;
          svg.classList.add('dragging');
        }
        this.view.x += now.x - prev.x;
        this.view.y += now.y - prev.y;
      } else if (this.pointers.size === 2) {
        const other = [...this.pointers].find(([id]) => id !== e.pointerId)[1];
        const before = Math.hypot(prev.x - other.x, prev.y - other.y);
        const after = Math.hypot(now.x - other.x, now.y - other.y);
        const mid0 = { x: (prev.x + other.x) / 2, y: (prev.y + other.y) / 2 };
        const mid1 = { x: (now.x + other.x) / 2, y: (now.y + other.y) / 2 };
        if (before > 1 && after > 1) {
          this.view = this.scaledAround(mid0.x, mid0.y, after / before);
          this.view.x += mid1.x - mid0.x;
          this.view.y += mid1.y - mid0.y;
        }
      }
      this.pointers.set(e.pointerId, now);
      this.schedule();
    });

    const end = (e) => {
      if (!this.pointers.delete(e.pointerId)) return;
      if (this.pointers.size) return;
      svg.classList.remove('dragging');
      if (tap && e.type === 'pointerup') {
        lastPointerTap = performance.now();
        this.activate(tap.target, tap.at);
      }
      tap = null;
    };
    svg.addEventListener('pointerup', end);
    svg.addEventListener('pointercancel', end);

    // Screen readers send a click without pointer events.
    svg.addEventListener('click', (e) => {
      if (performance.now() - lastPointerTap > 700) this.activate(e.target, null);
    });
    svg.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      this.activate(e.target, null);
    });

    svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.stop();
      const p = local(e);
      const pixels = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1);
      const factor = Math.exp(-Math.max(-300, Math.min(300, pixels)) * (e.ctrlKey ? 0.01 : 0.0016));
      this.view = this.scaledAround(p.x, p.y, factor);
      this.schedule();
    }, { passive: false });

    // Safari trackpad pinch; on phones this only blocks the page zoom.
    let gesture = 1;
    svg.addEventListener('gesturestart', (e) => { e.preventDefault(); gesture = 1; });
    svg.addEventListener('gesturechange', (e) => {
      e.preventDefault();
      if (this.pointers.size) return;
      const p = local(e);
      this.view = this.scaledAround(p.x, p.y, e.scale / gesture);
      gesture = e.scale;
      this.schedule();
    });
  }

  schedule() {
    if (this.pending) return;
    this.pending = true;
    requestAnimationFrame(() => { this.pending = false; this.apply(); });
  }

  activate(target, at) {
    const far = this.view.k < FAR_SCALE;
    const toggle = !far && target.closest('.toggle');
    let id = target.closest('.node')?.dataset.id;
    if (toggle) { this.toggle(id); return; }
    if (!id && far && at) id = this.nearest(at);
    if (id) this.select(id);
  }

  // When the whole tree is on screen the cards are tiny, so a tap picks the closest one.
  nearest(at) {
    let best = null;
    let distance = 30;
    for (const n of this.nodes) {
      const d = Math.hypot(n.x * this.view.k + this.view.x - at.x, (n.y + CARD_H / 2) * this.view.k + this.view.y - at.y);
      if (d < distance) { distance = d; best = n.person.id; }
    }
    return best;
  }
}
