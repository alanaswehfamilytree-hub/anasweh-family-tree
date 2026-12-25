// The phone view: one person at a time, his father above him and his sons below him.
// Every step is an entry in the browser history, so the phone's back button returns to the previous
// person, or closes the search or the tree.
import { countDescendants, pathToRoot, personDetails, publicCode, requestMailto, singleLine, sonsText, toArabicDigits } from './core.js';
import { attachSearch } from './search.js';

const $ = (id) => document.getElementById(id);
const EASE = 'cubic-bezier(.2,.75,.2,1)';

function make(tag, className, text, parent) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  if (tag === 'button') node.type = 'button';
  parent?.append(node);
  return node;
}

export class PhoneList {
  constructor({ onRequest, onMap, onLeaveMap }) {
    Object.assign(this, { onRequest, onMap, onLeaveMap });
    this.calm = matchMedia('(prefers-reduced-motion: reduce)');
    this.view = $('view');
    this.active = false;
    this.person = null;
    this.place = 'list'; // or 'find' or 'map'
    // The person found takes the place of the search in the history.
    this.finder = attachSearch($('find-text'), $('find-results'), (id) => {
      history.replaceState({ id }, '');
      this.leave();
      this.show(id);
    }, $('find-count'));
    $('b-find').addEventListener('click', () => { this.push({ id: this.person.id, place: 'find' }); this.enter('find'); });
    $('b-map').addEventListener('click', () => { this.push({ id: this.person.id, place: 'map' }); this.enter('map'); });
    $('b-up').addEventListener('click', () => this.go(this.person.fatherId, this.view.querySelector('.father')));
    $('b-home').addEventListener('click', () => this.go(this.model.root.id));
    $('find-close').addEventListener('click', () => history.back());
    $('to-list').addEventListener('click', () => history.back());
    $('find').addEventListener('keydown', (e) => { if (e.key === 'Escape') history.back(); });
    window.addEventListener('popstate', (e) => { if (this.active) this.restore(e.state); });
  }

  setModel(model) {
    this.model = model;
    this.finder.setModel(model);
  }

  start(id) {
    this.active = true;
    const known = [id, history.state?.id].find((one) => one && this.model.byId.has(one)) || this.model.root.id;
    history.replaceState({ id: known }, '');
    this.show(known);
  }

  // Wide screens show the tree alone. Returns the person who was on the list.
  stop() {
    if (!this.active) return null;
    const chosen = this.leave();
    this.active = false;
    return chosen || this.person.id;
  }

  /* ----- moving around ----- */

  push(state) {
    history.replaceState({ ...history.state, y: this.view.scrollTop }, '');
    history.pushState(state, '');
  }

  go(id, from) {
    if (id === this.person.id) { this.view.scrollTo({ top: 0, behavior: this.calm.matches ? 'auto' : 'smooth' }); return; }
    this.push({ id });
    this.show(id, from);
  }

  enter(place) {
    this.place = place;
    if (place === 'map') { this.onMap(this.person.id); return; }
    $('find').hidden = false;
    $('find-text').focus();
  }

  // Closes the search or the tree. Returns the person chosen on the tree, if any.
  leave() {
    const { place } = this;
    this.place = 'list';
    $('find').hidden = true;
    return place === 'map' ? this.onLeaveMap() : null;
  }

  restore(state) {
    const from = this.place;
    const chosen = this.leave();
    const id = [chosen, state?.id].find((one) => one && this.model.byId.has(one)) || this.model.root.id;
    if (chosen && chosen !== state?.id) { history.replaceState({ id }, ''); this.show(id); return; }
    if (id !== this.person.id) this.show(id);
    this.view.scrollTop = state?.y || 0;
    if (state?.place) this.enter(state.place);
    else if (from !== 'list') $(from === 'find' ? 'b-find' : 'b-map').focus();
  }

  /* ----- drawing ----- */

  button(className, person, parent) {
    const node = make('button', className, person.name, parent);
    node.addEventListener('click', () => this.go(person.id, node));
    return node;
  }

  show(id, from) {
    const start = from?.getBoundingClientRect();
    const { model } = this;
    const person = model.byId.get(id);
    const father = model.byId.get(person.fatherId);
    this.person = person;
    const page = make('div', 'wrap');
    if (father) {
      this.button('plate name father', father, page).setAttribute('aria-label', `الأب: ${father.name}`);
      make('div', 'stem', '', page);
    }
    const card = this.card(person, page);
    this.sons(person, page);
    if (!father) this.otherRoots(person, page);
    const credit = document.querySelector('.stage > .credit').cloneNode(true);
    credit.className = 'photo-credit';
    page.append(credit);
    this.view.replaceChildren(page);
    this.view.scrollTop = 0;
    $('b-up').disabled = !father;
    if (from) card.querySelector('h2').focus({ preventScroll: true });
    if (start && !this.calm.matches) this.animate(page, card, start);
  }

  card(person, page) {
    const { model } = this;
    const sons = model.children.get(person.id).length;
    const all = countDescendants(model, person.id);
    const card = make('section', person.fatherId === null ? 'plate me first' : 'plate me', '', page);
    if (person.photo) {
      const photo = make('img', '', '', card);
      photo.src = person.photo;
      photo.alt = `صورة ${person.name}`;
    }
    make('h2', '', person.name, card).tabIndex = -1;
    const fathers = pathToRoot(model, person.id).slice(1);
    if (fathers.length) {
      const line = make('p', 'fathers', '', card);
      for (const one of fathers) { line.append(' بن '); this.button('', one, line); }
    }
    const facts = make('p', 'facts', '', card);
    make('bdi', '', publicCode(person.id), make('span', '', 'الرمز: ', facts));
    if (sons) make('span', '', sonsText(sons), facts);
    if (all > sons) make('span', '', `الذرية: ${toArabicDigits(all)}`, facts);
    const details = personDetails(person);
    if (details.length) {
      const box = make('dl', '', '', card);
      for (const [label, value] of details) {
        const row = make('div', '', '', box);
        make('dt', '', `${label}:`, row);
        make('dd', '', value, row);
      }
    }
    const request = make('a', 'ask', 'طلب إضافة أو تعديل', card);
    request.href = requestMailto(model, person.id);
    request.addEventListener('click', () => this.onRequest(person.id));
    return card;
  }

  // An only son is followed by his own only son, and so on, until the line branches.
  sons(person, page) {
    const { children } = this.model;
    const line = singleLine(this.model, person);
    for (const one of line.slice(1)) {
      make('div', 'stem', '', page);
      this.button('plate name only', one, page);
    }
    const last = line[line.length - 1];
    const sons = children.get(last.id);
    if (!sons.length) {
      if (last === person) make('span', '', 'لا أبناء مسجلين له في الشجرة', make('p', 'none', '', page));
      return;
    }
    make('div', 'join', '', page);
    const list = make('ul', 'sons', '', page);
    list.setAttribute('aria-label', `أبناء ${last.name}`);
    for (const son of sons) {
      const button = make('button', 'plate son', '', make('li', '', '', list));
      make('b', '', son.name, button);
      const count = children.get(son.id).length;
      if (count) make('small', '', sonsText(count), button);
      button.addEventListener('click', () => this.go(son.id, button));
    }
  }

  otherRoots(person, page) {
    for (const root of this.model.roots) {
      if (root === person) continue;
      const box = make('div', 'apart', '', page);
      make('p', '', root === this.model.root ? 'الشجرة الرئيسية' : 'فرع غير موصول في الشجرة الأصلية', box);
      this.button('plate name', root, box);
    }
  }

  // The plaque that was tapped grows into the new card, then the rest follows.
  animate(page, card, start) {
    const end = card.getBoundingClientRect();
    card.animate([
      { transform: `translate(${start.x + start.width / 2 - end.x - end.width / 2}px,${start.y + start.height / 2 - end.y - end.height / 2}px) scale(${start.width / end.width},${start.height / end.height})`, opacity: 0.6 },
      { transform: 'none', opacity: 1 },
    ], { duration: 480, easing: EASE });
    for (const e of page.children) {
      if (e !== card && !e.matches('.sons')) e.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 350, delay: 200, fill: 'backwards' });
    }
    page.querySelectorAll('li').forEach((e, i) => e.animate(
      [{ opacity: 0, transform: 'translateY(26px)' }, { opacity: 1, transform: 'none' }],
      { duration: 420, delay: 200 + 45 * Math.min(i, 9), easing: EASE, fill: 'backwards' },
    ));
  }
}
