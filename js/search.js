// Search box with a result list, shared by the public page and the admin page.
import { buildSearchIndex, pathToRoot, publicCode, search, toArabicDigits } from './core.js';

const LIMIT = 60;
const FATHERS = 4; // names shown after each result

// With a counter element the list has a screen of its own: it stays open and the count is written there.
// Without one it drops down under the box, and the count is its first line.
export function attachSearch(input, list, onPick, counter = null) {
  let model = null;
  let index = [];
  let people = [];
  let active = -1;

  const options = () => list.querySelectorAll('[role="option"]');

  const close = () => {
    if (counter) { list.replaceChildren(); counter.textContent = ''; people = []; } else list.hidden = true;
    active = -1;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  };

  const pick = (person) => {
    close();
    input.value = counter ? '' : person.name;
    input.blur();
    onPick(person.id);
  };

  const show = () => {
    if (!model || !input.value.trim()) { close(); return; }
    const found = search(index, input.value);
    people = found.slice(0, LIMIT);
    active = -1;
    input.removeAttribute('aria-activedescendant');
    list.replaceChildren(...people.map((person, i) => {
      const li = document.createElement('li');
      li.id = `${list.id}-${i}`;
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', 'false');
      const name = document.createElement('strong');
      const code = document.createElement('bdi');
      name.textContent = `${person.name} `;
      code.textContent = `(${publicCode(person.id)})`;
      name.append(code);
      li.append(name);
      if (person.fatherId !== null) {
        const father = document.createElement('small');
        father.textContent = pathToRoot(model, person.fatherId).slice(0, FATHERS).map((p) => `بن ${p.name}`).join(' ');
        li.append(father);
      }
      li.addEventListener('click', () => pick(person));
      return li;
    }));
    const count = counter || document.createElement('li');
    count.textContent = found.length
      ? `النتائج: ${toArabicDigits(found.length)}${found.length > LIMIT ? '، أضف اسم الأب لتضييق البحث' : ''}`
      : 'لا توجد نتائج. جرّب جزءًا من الاسم.';
    if (!counter) {
      count.className = 'count';
      count.setAttribute('role', 'presentation');
      list.prepend(count);
    }
    list.hidden = false;
    list.scrollTop = 0;
    input.setAttribute('aria-expanded', 'true');
  };

  const move = (step) => {
    if (!people.length || list.hidden) return;
    options()[active]?.setAttribute('aria-selected', 'false');
    active = active < 0 && step < 0 ? people.length - 1 : (active + step + people.length) % people.length;
    const li = options()[active];
    li.setAttribute('aria-selected', 'true');
    li.scrollIntoView({ block: 'nearest' });
    input.setAttribute('aria-activedescendant', li.id);
  };

  input.addEventListener('input', show);
  input.addEventListener('focus', show);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
    else if (e.key === 'Escape' && !counter) close();
    else if (e.key === 'Enter' && !list.hidden && people.length) { e.preventDefault(); pick(people[Math.max(active, 0)]); }
  });
  document.addEventListener('pointerdown', (e) => {
    if (!counter && !list.contains(e.target) && e.target !== input) close();
  });

  return {
    setModel(next) { model = next; index = buildSearchIndex(next); },
  };
}
