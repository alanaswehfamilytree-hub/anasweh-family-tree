// Search box with a result list, shared by the public page and the admin page.
import { buildSearchIndex, search, lineage, publicCode } from './core.js';

export function attachSearch(input, list, onPick) {
  let model = null;
  let index = [];
  let people = [];
  let active = -1;

  const close = () => {
    list.hidden = true;
    active = -1;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  };

  const pick = (person) => {
    close();
    input.value = person.name;
    input.blur();
    onPick(person.id);
  };

  const show = () => {
    if (!model || !input.value.trim()) { close(); return; }
    people = search(index, input.value);
    active = -1;
    list.replaceChildren(...people.map((person, i) => {
      const li = document.createElement('li');
      li.id = `result-${i}`;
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
        father.textContent = `بن ${lineage(model, person.fatherId)}`;
        li.append(father);
      }
      li.addEventListener('click', () => pick(person));
      return li;
    }));
    if (!people.length) {
      const li = document.createElement('li');
      li.className = 'empty';
      li.textContent = 'لا توجد نتائج. جرّب جزءًا من الاسم.';
      list.append(li);
    }
    list.hidden = false;
    list.scrollTop = 0;
    input.setAttribute('aria-expanded', 'true');
  };

  const move = (step) => {
    if (!people.length || list.hidden) return;
    list.children[active]?.setAttribute('aria-selected', 'false');
    active = active < 0 && step < 0 ? people.length - 1 : (active + step + people.length) % people.length;
    const li = list.children[active];
    li.setAttribute('aria-selected', 'true');
    li.scrollIntoView({ block: 'nearest' });
    input.setAttribute('aria-activedescendant', li.id);
  };

  input.addEventListener('input', show);
  input.addEventListener('focus', show);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
    else if (e.key === 'Escape') close();
    else if (e.key === 'Enter' && !list.hidden && people.length) { e.preventDefault(); pick(people[Math.max(active, 0)]); }
  });
  document.addEventListener('pointerdown', (e) => {
    if (!list.contains(e.target) && e.target !== input) close();
  });

  return {
    setModel(next) { model = next; index = buildSearchIndex(next); },
  };
}
