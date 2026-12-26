// Draws the tree as SVG: stone plaques, gold links, the light that runs from the grandfather to the
// selected person, and the camera (pan, zoom, pinch). Shared by the public page and the admin page.
import { pathToRoot, publicCode, singleLine, toArabicDigits } from './core.js';
import { starPath } from './ornament.js';

const NS = 'http://www.w3.org/2000/svg';
export const CARD_W = 200;
export const CARD_H = 100;
const ROOT_HALF = 150;
const ROOT_TOP = 176;
const ROOT_BOTTOM = 100;
const GAP_X = 34;
const COUSIN_GAP = 50;
const ROW = 196;
const LINE_ROW = 144; // closer rows for the single line between the grandfather and the first branching
const MAX_SCALE = 2.2;
const FAR_SCALE = 0.3;
const READABLE = 15.5; // the smallest size, in screen pixels, of a name in a framed group
const MANY = 300; // above this number the cards appear at once instead of one by one
const FONT = '"El Messiri", Tahoma, serif';

const plaque = (q) => {
  const [a, b, c] = [CARD_W / 2 - q, CARD_H / 2 - q, 9];
  return `M${c - a} ${-b}H${a - c}V${c - b}H${a}V${b - c}H${a - c}V${b}H${c - a}V${b - c}H${-a}V${c - b}H${c - a}Z`;
};
const arch = (q) => `M${q - 150} ${100 - q}V-20C${q - 150} -80 -80 -120 0 ${q * 1.3 - 176}C80 -120 ${150 - q} -80 ${150 - q} -20V${100 - q}Z`;
const SHAPES = { card: [plaque(0), plaque(7)], root: [arch(0), arch(11)] };

function el(name, attrs = {}, parent = null) {
  const node = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (parent) parent.append(node);
  return node;
}

const GRADIENTS = {
  stone: ['linearGradient', { x1: 0, y1: 0, x2: 0, y2: 1 }, [[0, '#2b241c'], [0.12, '#1a1511'], [1, '#0d0b09']]],
  ivory: ['linearGradient', { x1: 0, y1: 0, x2: 0, y2: 1 }, [[0, '#fffaf0'], [1, '#dccbab']]],
  gold: ['linearGradient', { x1: 0, y1: 0, x2: 1, y2: 1 }, [[0, '#fbe9ba'], [0.45, '#b98d42'], [0.7, '#e9cb87'], [1, '#8f6a2c']]],
  halo: ['radialGradient', {}, [[0, '#ffe7b0', 0.55], [1, '#ffe7b0', 0]]],
};
let drawings = 0;

const measurer = document.createElement('canvas').getContext('2d');
const fitCache = new Map();

// Picks the largest size at which the name fits its plaque, on one line or two.
function fitName(name) {
  const cached = fitCache.get(name);
  if (cached) return cached;
  const max = CARD_W - 34;
  const width = (text, size) => {
    measurer.font = `700 ${size}px ${FONT}`;
    return measurer.measureText(text).width;
  };
  let result = null;
  for (let size = 32; size >= 26 && !result; size -= 1) if (width(name, size) <= max) result = { size, lines: [name] };
  if (!result) {
    const words = name.split(' ');
    for (let size = 24; size >= 10 && !result; size -= 1) {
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

function fitRootName(name) {
  measurer.font = `700 42px ${FONT}`;
  return Math.min(42, (42 * 250) / measurer.measureText(name).width);
}

// Compact tidy layout using subtree contours. The eldest son ends up on the right.
// Separate roots stand beside the grandfather, to his left.
export function layoutTree(model, isOpen, stretch = 1) {
  const offsets = new Map();
  const visit = (person) => {
    const top = person === null;
    let kids = [];
    if (top) kids = model.roots;
    else if (isOpen(person.id)) kids = model.children.get(person.id);
    let left = [];
    let right = [];
    const at = [];
    kids.forEach((kid, i) => {
      const c = visit(kid);
      let shift = 0;
      if (i > 0) {
        shift = -Infinity;
        for (let d = 0; d < Math.min(right.length, c.left.length); d += 1) {
          const gap = top && d === 0 ? ROOT_HALF - CARD_W / 2 + COUSIN_GAP : COUSIN_GAP;
          shift = Math.max(shift, right[d] - c.left[d] + CARD_W + (d === 0 && !top ? GAP_X : gap));
        }
      }
      at.push(shift);
      c.left.forEach((v, d) => { if (d >= left.length) left[d] = v + shift; });
      c.right.forEach((v, d) => { right[d] = v + shift; });
    });
    const mid = kids.length && !top ? (at[0] + at[at.length - 1]) / 2 : 0;
    kids.forEach((kid, i) => offsets.set(kid.id, at[i] - mid));
    return { left: [0, ...left.map((v) => v - mid)], right: [0, ...right.map((v) => v - mid)] };
  };
  visit(null);
  const line = singleLine(model, model.root).length - 1;
  const rowY = (depth) => {
    if (!depth) return 0;
    const close = Math.min(depth, line);
    return ((close ? 66 : 90) + close * LINE_ROW + (depth - close) * ROW) * stretch;
  };
  const nodes = [];
  const place = (person, x, depth) => {
    nodes.push({ person, x: -x, y: rowY(depth), depth });
    if (isOpen(person.id)) for (const kid of model.children.get(person.id)) place(kid, x + offsets.get(kid.id), depth + 1);
  };
  for (const root of model.roots) place(root, offsets.get(root.id), 0);
  return nodes;
}

export class TreeView {
  // accordion: choosing a person unfolds his line and his sons and folds everything else.
  // Without it (admin page) branches are folded and unfolded with a button of their own.
  constructor(svg, { onSelect = () => {}, getInsets = () => ({ top: 0, right: 0, bottom: 0, left: 0 }), accordion = false } = {}) {
    this.svg = svg;
    this.onSelect = onSelect;
    this.getInsets = getInsets;
    this.accordion = accordion;
    this.calm = matchMedia('(prefers-reduced-motion: reduce)');
    this.view = { x: 0, y: 0, k: 1 };
    this.open = new Set();
    // Rows are spread apart while the whole tree is shown, so that it fills tall screens.
    this.stretch = 1;
    this.items = new Map();
    this.selected = null;
    this.pointers = new Map();
    this.last = 0;

    drawings += 1;
    const defs = el('defs', {}, svg);
    this.paint = {};
    for (const [name, [tag, attrs, stops]] of Object.entries(GRADIENTS)) {
      const id = `paint-${drawings}-${name}`;
      const gradient = el(tag, { id, ...attrs }, defs);
      for (const [offset, color, opacity = 1] of stops) el('stop', { offset, 'stop-color': color, 'stop-opacity': opacity }, gradient);
      this.paint[name] = `url(#${id})`;
    }
    this.world = el('g', {}, svg);
    this.linkLayer = el('g', { fill: 'none' }, this.world);
    this.lightLayer = el('g', {}, this.world);
    this.nodeLayer = el('g', {}, this.world);
    this.halo = el('circle', { class: 'halo', r: 210, fill: this.paint.halo }, this.lightLayer);
    this.beam = el('path', { class: 'beam' }, this.lightLayer);
    this.halo.style.display = 'none';
    this.beam.style.display = 'none';
    this.bindEvents();
    new ResizeObserver(([{ contentRect: r }]) => this.onResize(r.width, r.height)).observe(svg);
  }

  /* ----- data ----- */

  setModel(model, { keepView = false } = {}) {
    this.model = model;
    this.items.clear();
    this.linkLayer.replaceChildren();
    this.nodeLayer.replaceChildren();
    if (keepView) {
      for (const id of [...this.open]) if (!model.byId.has(id)) this.open.delete(id);
      if (this.selected && !model.byId.has(this.selected)) this.selected = null;
      this.render(true);
      this.apply();
    } else {
      this.selected = null;
      // The page opens with everyone already in place.
      this.view = this.resetView();
      this.stop();
      this.step(Infinity);
      this.apply();
      this.report();
    }
  }

  isOpen = (id) => this.open.has(id);

  render(atOnce = false) {
    const placed = layoutTree(this.model, this.isOpen, this.stretch);
    const snap = atOnce || this.calm.matches || placed.length > MANY || this.items.size > MANY;
    const seen = new Set();
    for (const { person, x, y, depth } of placed) {
      seen.add(person.id);
      let item = this.items.get(person.id);
      if (!item) {
        item = { person, depth, x, y, s: 0, wait: 0, isRoot: person === this.model.root };
        const place = person.fatherId === null ? 0 : this.model.children.get(person.fatherId).indexOf(person);
        item.wait = Math.min(place, 8) * 0.14;
        this.draw(item);
        this.items.set(person.id, item);
      }
      item.tx = x;
      item.ty = y;
      item.want = true;
    }
    for (const [id, item] of this.items) if (!seen.has(id)) item.want = false;
    this.visible = placed.map((p) => this.items.get(p.person.id));
    this.box = this.bounds(this.visible);
    this.growing = true;
    this.marks();
    this.step(snap ? Infinity : 0);
    this.report();
    this.wake();
  }

  bounds(items) {
    const box = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
    for (const n of items) {
      const half = n.isRoot ? ROOT_HALF : CARD_W / 2;
      box.left = Math.min(box.left, n.tx - half);
      box.right = Math.max(box.right, n.tx + half);
      box.top = Math.min(box.top, n.ty - (n.isRoot ? ROOT_TOP : CARD_H / 2));
      box.bottom = Math.max(box.bottom, n.ty + (n.isRoot ? ROOT_BOTTOM : CARD_H / 2 + 20));
    }
    return box;
  }

  linkTo(n, joined = false) {
    const father = this.items.get(n.person.fatherId);
    const y0 = father.y + (father.isRoot ? ROOT_BOTTOM : CARD_H / 2);
    const y1 = n.y - CARD_H / 2;
    return `${joined ? 'L' : 'M'}${father.x.toFixed(1)} ${y0.toFixed(1)}V${(y1 - 46).toFixed(1)}H${n.x.toFixed(1)}V${y1.toFixed(1)}`;
  }

  draw(n) {
    const { person } = n;
    const code = publicCode(person.id);
    const sons = this.model.children.get(person.id).length;
    n.g = el('g', { class: n.isRoot ? 'node root' : 'node' }, this.nodeLayer);
    n.g.dataset.id = person.id;
    n.card = el('g', { class: 'card', role: 'button', tabindex: '0', 'aria-label': `${person.name}، الرمز ${code}` }, n.g);
    const [outer, inner] = n.isRoot ? SHAPES.root : SHAPES.card;
    el('path', { class: 'shadow', d: outer, transform: `translate(0 ${n.isRoot ? 12 : 9})` }, n.card);
    n.edge = el('path', { class: 'edge', d: outer }, n.card);
    n.inner = el('path', { class: 'inner', d: inner }, n.card);
    const write = (text, name, y, size) => {
      const node = el('text', { class: name, y, 'font-size': size, direction: 'rtl' }, n.card);
      node.textContent = text;
    };
    if (n.isRoot) {
      const place = el('g', { class: 'star', transform: 'translate(0 -58)' }, n.card);
      n.star = el('g', {}, place);
      el('path', { d: starPath(56, 20, 7), fill: this.paint.gold }, n.star);
      el('path', { d: starPath(56, 20, 7), fill: 'none', stroke: '#0b0908', 'stroke-width': 1.5, transform: 'scale(.72)' }, n.star);
      n.size = fitRootName(person.name);
      write(person.name, 'name', 48, n.size.toFixed(1));
      write(code, 'code', 80, 18);
    } else {
      if (person.fatherId === null) write(`شجرة ${person.name}`, 'note', -68, 26);
      else {
        n.link = el('g', {}, this.linkLayer);
        n.linkBack = el('path', { class: 'link-shadow', pathLength: 1 }, n.link);
        n.linkLine = el('path', { class: 'link', pathLength: 1 }, n.link);
      }
      const { size, lines } = fitName(person.name);
      n.size = size;
      if (lines.length === 1) write(lines[0], 'name', -2, size);
      else lines.forEach((line, i) => write(line, 'name', -20 + i * size, size));
      write(code, 'code', lines.length === 1 ? 24 : 25, lines.length === 1 ? 17 : 14.5);
    }
    if (!sons) return;
    const count = toArabicDigits(sons);
    const bottom = n.isRoot ? ROOT_BOTTOM : CARD_H / 2;
    n.badge = el('g', { class: this.accordion ? 'badge' : 'badge toggle', transform: `translate(0 ${bottom})` }, this.accordion ? n.card : n.g);
    if (!this.accordion) {
      n.badge.setAttribute('role', 'button');
      n.badge.setAttribute('tabindex', '0');
      el('rect', { class: 'hit', x: -36, y: -14, width: 72, height: 44 }, n.badge);
    }
    el('path', { class: 'gem', d: 'M0 -17L17 0L0 17L-17 0Z', stroke: this.paint.gold }, n.badge);
    n.count = el('text', { y: 6, 'font-size': 17 }, n.badge);
    n.count.textContent = count;
  }

  // Colours: the selected person in ivory, his line in bright gold, everyone else a little dimmer.
  marks() {
    const path = this.selected ? pathToRoot(this.model, this.selected).map((p) => p.id) : [];
    const onPath = new Set(path);
    const { stone, ivory, gold } = this.paint;
    for (const n of this.items.values()) {
      const { id, fatherId } = n.person;
      const me = id === this.selected;
      const on = onPath.has(id);
      const near = !this.selected || on || fatherId === this.selected;
      n.g.classList.toggle('on-path', on);
      n.g.classList.toggle('selected', me);
      n.edge.setAttribute('fill', me ? ivory : stone);
      n.edge.setAttribute('stroke', on || n.isRoot || !this.selected ? gold : '#7d6438');
      n.dim = near ? 1 : 0.62;
      if (n.link) {
        n.link.classList.toggle('on-path', on);
        n.link.classList.toggle('dim', !near);
        if (on) this.linkLayer.append(n.link);
      }
      if (n.badge) {
        const open = this.isOpen(id);
        (this.accordion ? n.card : n.badge).setAttribute('aria-expanded', String(open));
        n.badge.classList.toggle('is-open', open);
        if (!this.accordion) {
          const count = toArabicDigits(this.model.children.get(id).length);
          n.count.textContent = open ? '−' : count;
          n.badge.setAttribute('aria-label', open ? `إخفاء أبناء ${n.person.name}` : `إظهار أبناء ${n.person.name}، العدد ${count}`);
        }
      }
      this.pose(n);
    }
    // On the admin page a branch can be folded while someone inside it is selected.
    const seen = Boolean(this.items.get(this.selected)?.want);
    this.lit = seen ? path.reverse().map((id) => this.items.get(id)) : [];
    this.halo.style.display = seen ? '' : 'none';
    this.beam.style.display = this.lit.length > 1 && !this.calm.matches ? '' : 'none';
  }

  /* ----- actions ----- */

  // Changes the row spacing at once, keeping whatever is at the given screen height in place.
  setStretch(stretch, screenY) {
    if (stretch === this.stretch) return;
    const worldY = (screenY - this.view.y) / this.view.k;
    const moved = worldY * (stretch / this.stretch);
    this.stretch = stretch;
    this.render(true);
    this.view.y = screenY - moved * this.view.k;
  }

  hasSons(id) { return this.model.children.get(id).length > 0; }

  select(id, { notify = true } = {}) {
    if (!this.model.byId.has(id)) return;
    this.atHome = false;
    this.setStretch(1, (this.items.get(id)?.y || 0) * this.view.k + this.view.y);
    this.selected = id;
    const line = pathToRoot(this.model, id).map((p) => p.id);
    if (this.accordion) this.open = new Set(line.filter((one) => this.hasSons(one)));
    else line.slice(1).forEach((one) => this.open.add(one));
    this.render();
    if (notify) this.onSelect(id);
    this.focusOn(id);
  }

  // Selects a person with his sons unfolded, for example to show sons that were just imported.
  selectWithSons(id) {
    if (this.hasSons(id)) this.open.add(id);
    this.select(id);
  }

  clearSelection() {
    this.selected = null;
    this.marks();
  }

  // Frames a person with his father and sons. When they do not all fit at a readable size,
  // the father is left out first, then some of the sons: the visitor pans to see the others.
  focusOn(id, duration = 1700) {
    const n = this.items.get(id);
    const area = this.freeArea();
    const narrow = area.width < 640;
    const father = this.items.get(n.person.fatherId);
    const sons = this.isOpen(id) ? this.model.children.get(id).map((p) => this.items.get(p.id)) : [];
    const near = [n, ...sons];
    const readable = READABLE / Math.min(...near.map((one) => one.size));
    const fit = (group) => {
      const box = this.bounds(group);
      const [w, h] = [box.right - box.left + 24, box.bottom - box.top + 20];
      return { box, w, h, k: Math.min(narrow ? 0.95 : 1.1, area.width / w, area.height / h) };
    };
    let shown = father && !narrow ? fit([father, ...near]) : null;
    if (!shown || shown.k < readable) shown = fit(near);
    const alone = fit([n]);
    const k = Math.max(shown.k, Math.min(readable, area.width / alone.w, area.height / alone.h));
    const wide = shown.w * k <= area.width + 1;
    const tall = shown.h * k <= area.height + 1;
    const middle = area.left + area.width / 2;
    this.animateTo({
      k,
      x: middle - (wide ? (shown.box.left + shown.box.right) / 2 : n.tx) * k,
      y: tall
        ? area.top + area.height / 2 - ((shown.box.top + shown.box.bottom) / 2) * k
        : area.top + 10 * k - alone.box.top * k,
    }, duration);
  }

  toggle(id) {
    const before = this.items.get(id).tx;
    const opening = !this.open.has(id);
    if (opening) this.open.add(id);
    else this.open.delete(id);
    this.render();
    const after = this.items.get(id);
    const area = this.freeArea();
    const { k } = this.view;
    const x = this.view.x + (before - after.tx) * k;
    let { y } = this.view;
    if (opening) {
      const over = (after.ty + ROW + CARD_H / 2 + 24) * k + y - (area.top + area.height);
      const room = (after.ty - CARD_H / 2) * k + y - area.top - 8;
      if (over > 0 && room > 0) y -= Math.min(over, room);
    }
    this.animateTo({ k, x, y }, 900);
  }

  zoomBy(factor) {
    this.atHome = false;
    const area = this.freeArea();
    const px = area.left + area.width / 2;
    const py = area.top + area.height / 2;
    this.animateTo(this.scaledAround(px, py, factor, this.fly?.to || this.view), 600);
  }

  showAll() {
    this.atHome = false;
    for (const [id, kids] of this.model.children) if (kids.length) this.open.add(id);
    this.stretch = 1;
    this.render();
    const area = this.freeArea(true);
    const { k } = this.fitView(true);
    if (k < FAR_SCALE) {
      this.stretch = Math.min(Math.max((area.height * 0.88) / ((this.box.bottom - this.box.top) * k), 1), 60);
      this.render(true);
    }
    this.animateTo(this.fitView(true), 1700);
  }

  // The opening view: as many generations as stay readable on this screen, and at least the sons.
  resetView() {
    const levels = (depth) => {
      const open = new Set();
      const visit = (person, d) => {
        if (d >= depth || !this.hasSons(person.id)) return;
        open.add(person.id);
        this.model.children.get(person.id).forEach((kid) => visit(kid, d + 1));
      };
      // The single line at the top is always open: generations are counted from the first branching.
      line.forEach((person) => { if (this.hasSons(person.id)) open.add(person.id); });
      visit(line[line.length - 1], 0);
      return open;
    };
    const line = singleLine(this.model, this.model.root);
    const area = this.freeArea();
    this.stretch = 1;
    this.open = levels(1);
    let grandsons = false;
    for (let depth = 2; depth <= 3; depth += 1) {
      const open = levels(depth);
      const nodes = layoutTree(this.model, (id) => open.has(id));
      const xs = nodes.map((n) => n.x);
      if (line.length > 1 && area.height / (Math.max(...nodes.map((n) => n.y)) + ROOT_TOP + CARD_H) < 0.45) break;
      if ((area.width - 32) / (Math.max(...xs) - Math.min(...xs) + CARD_W) < 0.5) break;
      this.open = open;
      grandsons = true;
    }
    this.render();
    const fit = this.fitView();
    const readable = READABLE / Math.min(...this.visible.map((n) => n.size));
    // The small tree of the admin page prefers showing the sons to large names.
    const whole = this.accordion ? area.height / (ROOT_TOP + ROOT_BOTTOM + 24) : 0.4;
    // With the grandsons open everyone fits; otherwise names stay readable and the visitor pans.
    const k = grandsons ? fit.k : Math.min(Math.max(fit.k, Math.min(readable, whole)), 1.05);
    const target = { k, x: fit.x, y: fit.y };
    if (k > fit.k) {
      target.x = area.left + area.width / 2;
      target.y = area.top + 12 + ROOT_TOP * k;
    }
    this.animateTo(target, 1700);
    this.atHome = true;
    return target;
  }

  /* ----- camera ----- */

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
    const k = Math.min((area.width - 32) / w, (area.height - 28) / h, 1.05);
    return {
      k,
      x: area.left + area.width / 2 - ((this.box.left + this.box.right) / 2) * k,
      y: area.top + 14 + Math.max(0, (area.height - 28 - h * k) / 2) - this.box.top * k,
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
    const zoomingOut = this.fly && this.fly.to.k < FAR_SCALE;
    if (this.stretch > 1 && this.view.k >= FAR_SCALE && !zoomingOut) this.setStretch(1, this.svg.parentElement.clientHeight / 2);
    const { clientWidth: w, clientHeight: h } = this.svg.parentElement;
    const v = this.view;
    if (!this.fly) {
      // The tree can never be dragged completely off the screen.
      const keep = 90;
      v.x = Math.min(Math.max(v.x, keep - this.box.right * v.k), w - keep - this.box.left * v.k);
      v.y = Math.min(Math.max(v.y, keep - this.box.bottom * v.k), h - keep - this.box.top * v.k);
    }
    this.world.setAttribute('transform', `translate(${v.x.toFixed(2)},${v.y.toFixed(2)}) scale(${v.k.toFixed(4)})`);
    this.svg.classList.toggle('far', v.k < FAR_SCALE);
    this.svg.dataset.scale = v.k.toFixed(3);
    // Whatever is outside the screen is not drawn at all.
    const [left, right, top, bottom] = [(-60 - v.x) / v.k, (w + 60 - v.x) / v.k, (-60 - v.y) / v.k, (h + 60 - v.y) / v.k];
    for (const n of this.items.values()) {
      const half = n.isRoot ? ROOT_HALF : CARD_W / 2;
      const above = n.isRoot ? ROOT_TOP : CARD_H;
      const shown = n.x + half > left && n.x - half < right && n.y + 110 > top && n.y - above < bottom;
      if (shown !== n.shown) {
        n.shown = shown;
        n.g.style.display = shown ? '' : 'none';
      }
      if (!n.link) continue;
      const father = this.items.get(n.person.fatherId);
      if (!father) continue;
      const linkShown = Math.max(n.x, father.x) > left && Math.min(n.x, father.x) < right && n.y > top && father.y < bottom;
      if (linkShown !== n.linkShown) {
        n.linkShown = linkShown;
        n.link.style.display = linkShown ? '' : 'none';
      }
    }
  }

  stop() {
    this.fly = null;
    this.report();
  }

  animateTo(to, duration = 700) {
    if (this.calm.matches) {
      this.fly = null;
      this.view = { ...to };
      this.apply();
    } else {
      this.fly = { from: { ...this.view }, to, t: 0, seconds: duration / 1000 };
      this.wake();
    }
    this.report();
  }

  moved() {
    this.dirty = true;
    this.wake();
  }

  report() {
    this.svg.dataset.moving = this.fly || this.growing ? 'yes' : 'no';
  }

  /* ----- animation ----- */

  wake() {
    if (this.frame) return;
    this.last = 0;
    this.frame = requestAnimationFrame(this.tick);
  }

  tick = (now) => {
    const dt = this.last ? Math.min((now - this.last) / 1000, 0.05) : 0.016;
    this.last = now;
    if (this.fly) this.travel(dt);
    if (this.growing) this.step(dt);
    if (this.dirty) { this.dirty = false; this.apply(); }
    this.report();
    const alive = !this.calm.matches && this.items.size > 0 && !this.hidden;
    if (alive) this.shine(now / 1000);
    this.frame = alive || this.fly || this.growing || this.dirty ? requestAnimationFrame(this.tick) : 0;
  };

  travel(dt) {
    const { fly } = this;
    fly.t = Math.min(1, fly.t + dt / fly.seconds);
    const { from, to, t } = fly;
    const e = t < 0.5 ? 8 * t ** 4 : 1 - ((2 - 2 * t) ** 4) / 2;
    const { clientWidth: w, clientHeight: h } = this.svg.parentElement;
    const centre = (v) => [(w / 2 - v.x) / v.k, (h / 2 - v.y) / v.k];
    const [[x0, y0], [x1, y1]] = [centre(from), centre(to)];
    const k = from.k * (to.k / from.k) ** e;
    this.view = { k, x: w / 2 - (x0 + (x1 - x0) * e) * k, y: h / 2 - (y0 + (y1 - y0) * e) * k };
    if (t === 1) { this.view = { ...to }; this.fly = null; }
    this.dirty = true;
  }

  // Moves every plaque towards its place. Infinity puts all of them there at once.
  step(dt) {
    const e = 1 - Math.exp(-dt * 3.2);
    const away = 1 - Math.exp(-dt * 8);
    let busy = false;
    for (const [id, n] of this.items) {
      if (dt === Infinity) n.wait = 0;
      if (n.want) {
        if (n.wait > 0) n.wait -= dt;
        else n.s += (1 - n.s) * e;
        n.x += (n.tx - n.x) * e;
        n.y += (n.ty - n.y) * e;
        if (n.s > 0.995 && Math.abs(n.tx - n.x) < 0.4 && Math.abs(n.ty - n.y) < 0.4) { n.s = 1; n.x = n.tx; n.y = n.ty; }
        else busy = true;
      } else {
        n.s -= n.s * away;
        if (n.s < 0.02) {
          n.g.remove();
          n.link?.remove();
          this.items.delete(id);
        } else busy = true;
      }
    }
    for (const n of this.items.values()) this.pose(n);
    if (this.lit.length) {
      const n = this.items.get(this.selected);
      this.halo.setAttribute('transform', `translate(${n.x.toFixed(1)} ${n.y.toFixed(1)})`);
      if (this.lit.length > 1) {
        this.beam.setAttribute('d', this.lit.slice(1).map((one, i) => this.linkTo(one, i > 0)).join(''));
        this.beamLength = this.beam.getTotalLength();
      }
    }
    this.growing = busy;
    this.dirty = true;
  }

  pose(n) {
    const size = n.person.id === this.selected ? 1.08 : 1;
    n.g.setAttribute('transform', `translate(${n.x.toFixed(1)},${(n.y + (1 - n.s) * 34).toFixed(1)}) scale(${size})`);
    n.g.setAttribute('opacity', (Math.max(0, Math.min(1, n.s * 1.6 - 0.6)) * n.dim).toFixed(3));
    if (!n.link || !this.items.has(n.person.fatherId)) return;
    const d = this.linkTo(n);
    const drawn = Math.min(1, n.s * 1.25);
    for (const line of [n.linkBack, n.linkLine]) {
      line.setAttribute('d', d);
      line.setAttribute('stroke-dasharray', drawn > 0.995 ? 'none' : `${drawn.toFixed(3)} 2`);
    }
  }

  // The slow star over the grandfather, and the light running down the line of the selected person.
  shine(t) {
    const root = this.items.get(this.model.root.id);
    if (root?.shown) root.star.setAttribute('transform', `rotate(${((t * 5) % 360).toFixed(2)})`);
    if (this.lit.length < 2) return;
    const u = (t % 4.2) / 2.6;
    const at = -150 + u * (this.beamLength + 170);
    this.beam.setAttribute('stroke-dasharray', `${Math.max(0, Math.min(150, at + 150)).toFixed(1)} ${(this.beamLength + 400).toFixed(0)}`);
    this.beam.setAttribute('stroke-dashoffset', (-Math.max(0, at)).toFixed(1));
    this.beam.setAttribute('opacity', u > 1 ? 0 : 0.95);
  }

  onResize(width, height) {
    // Nothing to do while the phone list covers the tree.
    this.hidden = !width;
    if (!this.model || this.hidden) return;
    this.wake();
    if (this.size && (Math.abs(width - this.size.width) > 40 || Math.abs(height - this.size.height) > 160)) {
      if (this.selected) this.focusOn(this.selected, 700);
      else if (this.atHome) this.resetView();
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
      this.atHome = false;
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
      this.moved();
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
      this.atHome = false;
      const p = local(e);
      const pixels = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1);
      const factor = Math.exp(-Math.max(-300, Math.min(300, pixels)) * (e.ctrlKey ? 0.01 : 0.0016));
      this.view = this.scaledAround(p.x, p.y, factor);
      this.moved();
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
      this.moved();
    });
  }

  activate(target, at) {
    const far = this.view.k < FAR_SCALE;
    let id = target.closest('.node')?.dataset.id;
    if (!far && target.closest('.toggle')) { this.toggle(id); return; }
    if (!id && far && at) id = this.nearest(at);
    if (!id) return;
    // Choosing the selected person again folds or unfolds his sons.
    if (this.accordion && id === this.selected && this.hasSons(id) && !far) {
      if (this.open.has(id)) this.open.delete(id);
      else this.open.add(id);
      this.render();
      this.focusOn(id);
    } else this.select(id);
  }

  // When the whole tree is on screen the cards are tiny, so a tap picks the closest one.
  nearest(at) {
    let best = null;
    let distance = 30;
    for (const n of this.visible) {
      const d = Math.hypot(n.x * this.view.k + this.view.x - at.x, n.y * this.view.k + this.view.y - at.y);
      if (d < distance) { distance = d; best = n.person.id; }
    }
    return best;
  }
}
