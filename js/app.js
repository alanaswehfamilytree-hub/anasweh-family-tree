import { buildModel, validateData, pathToRoot, personDetails, publicCode, toArabicDigits, requestMailto, requestText, CONTACT_EMAIL } from './core.js';
import { TreeView } from './tree.js';
import { attachSearch } from './search.js';
import { startSky } from './sky.js';
import { PhoneList } from './phone.js';

const $ = (id) => document.getElementById(id);
const stage = $('stage');
const card = $('person');
const tools = $('tools');
const help = $('request-help');

let model = null;
let current = null; // the person in the panel
let asked = null; // the person the request is about

// How much of the stage the panel, the search box and the buttons cover on each side.
function insets(whole) {
  const area = stage.getBoundingClientRect();
  const covered = { top: 0, right: 0, bottom: 0, left: 0 };
  const row = tools.getBoundingClientRect();
  const rowBottom = Math.max(0, row.bottom - area.top);
  const sideways = matchMedia('(min-width: 480px) and (max-height: 500px)').matches;
  if (sideways) {
    // Phones held sideways: buttons on the right, the panel on the left.
    covered.top = 8;
    covered.right = row.width + 16;
    if (current) covered.left = card.offsetWidth;
    return covered;
  }
  // On wide screens the tree passes between the search box and the buttons.
  covered.top = whole || area.width < 760 ? rowBottom + 8 : 26;
  covered.bottom = current ? card.offsetHeight + 12 : 28;
  return covered;
}

const tree = new TreeView($('tree'), { onSelect: openCard, getInsets: insets, accordion: true });
const finder = attachSearch($('search'), $('results'), (id) => tree.select(id));
startSky($('sky'), () => (tree.view.x - stage.clientWidth / 2) * 0.03);

/* ---------- phones: a list that leads from father to son, with the tree one tap away ---------- */

const phone = matchMedia('(max-width: 760px), (max-height: 500px) and (any-pointer: coarse)');
const list = new PhoneList({ onRequest: askAbout, onMap: openMap, onLeaveMap: closeMap });

function openMap(id) {
  document.body.classList.add('map');
  if (tree.model !== model) tree.setModel(model);
  if (id === model.root.id) tree.resetView();
  else tree.select(id, { notify: false });
}

// Returns the person who was chosen last on the tree, so that the list opens on him.
function closeMap() {
  const id = tree.selected;
  closeCard();
  document.body.classList.remove('map');
  return id;
}

function arrange() {
  if (phone.matches) {
    const id = tree.model && tree.selected;
    if (id) closeCard();
    list.start(id);
    return;
  }
  const id = list.stop();
  document.body.classList.remove('map');
  if (tree.model !== model) tree.setModel(model);
  if (id && id !== model.root.id) tree.select(id);
}
phone.addEventListener('change', () => { if (model) arrange(); });

function openCard(id) {
  const person = model.byId.get(id);
  current = id;
  $('person-name').textContent = person.name;
  $('person-code').textContent = publicCode(id);
  // «بن» between the names; every ancestor is a button that leads to him.
  $('person-lineage').replaceChildren(...pathToRoot(model, id).slice(1).flatMap((ancestor) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = ancestor.name;
    button.addEventListener('click', () => tree.select(ancestor.id));
    return ['بن ', button, ' '];
  }));
  const sons = model.children.get(id).length;
  $('person-sons').hidden = !sons;
  $('person-sons').textContent = `عدد الأبناء: ${toArabicDigits(sons)}`;
  const photo = $('person-photo');
  photo.hidden = !person.photo;
  if (person.photo) {
    photo.src = person.photo;
    photo.alt = `صورة ${person.name}`;
  } else photo.removeAttribute('src');
  const details = personDetails(person);
  $('person-details').replaceChildren(...details.map(([label, value]) => {
    const row = document.createElement('div');
    const dt = document.createElement('dt');
    const dd = document.createElement('dd');
    dt.textContent = label;
    dd.textContent = value;
    row.append(dt, dd);
    return row;
  }));
  $('request').href = requestMailto(model, id);
  $('person-details').hidden = !details.length;
  document.body.classList.add('has-card');
  card.querySelector('.person-scroll').scrollTop = 0;
}

function closeCard() {
  document.body.classList.remove('has-card');
  current = null;
  tree.clearSelection();
}

let toastTimer;
function toast(text) {
  // An open dialog covers the page, so the note moves inside it.
  (help.open ? help : document.body).append($('toast'));
  $('toast').textContent = text;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 2500);
}

async function copy(text, done) {
  try {
    await navigator.clipboard.writeText(text);
    toast(done);
    return;
  } catch { /* older phones: use the selection method below */ }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.className = 'offscreen';
  help.append(area);
  area.select();
  area.setSelectionRange(0, text.length);
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { /* reported below */ }
  area.remove();
  toast(ok ? done : 'تعذّر النسخ');
}

$('zoom-in').addEventListener('click', () => tree.zoomBy(1.4));
$('zoom-out').addEventListener('click', () => tree.zoomBy(1 / 1.4));
$('show-all').addEventListener('click', () => { closeCard(); tree.showAll(); toast('اضغط على الشجرة لتقريبها'); });
$('reset').addEventListener('click', () => { closeCard(); tree.resetView(); });
$('close').addEventListener('click', closeCard);
// The link itself opens the mail program; this window helps whoever has none.
function askAbout(id) {
  asked = id;
  if (!help.open) help.showModal();
}
$('request').addEventListener('click', () => askAbout(current));
$('request-close').addEventListener('click', () => help.close());
help.addEventListener('click', (e) => { if (e.target === help) help.close(); });
$('email').textContent = CONTACT_EMAIL;
$('copy-email').addEventListener('click', () => copy(CONTACT_EMAIL, 'تم نسخ العنوان'));
$('copy-text').addEventListener('click', () => copy(requestText(model, asked), 'تم نسخ نص الطلب'));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && current && !help.open) closeCard(); });

async function load() {
  $('message').hidden = false;
  $('retry').hidden = true;
  $('message-text').textContent = 'جارٍ تحميل الشجرة…';
  try {
    const response = await fetch('data/family.json', { cache: 'no-cache' });
    if (!response.ok) throw new Error('load');
    const data = await response.json();
    if (validateData(data).length) throw new Error('data');
    $('sample').hidden = !data.sample;
    // Names are measured before drawing, so wait briefly for the fonts.
    await Promise.race([
      Promise.all(['500', '700'].map((w) => document.fonts.load(`${w} 20px "El Messiri"`, 'العناسوة'))).catch(() => {}),
      new Promise((resolve) => { setTimeout(resolve, 4000); }),
    ]);
    model = buildModel(data);
    finder.setModel(model);
    list.setModel(model);
    arrange();
    $('message').hidden = true;
    document.body.dataset.ready = 'yes';
  } catch {
    $('message-text').textContent = 'تعذّر تحميل الشجرة. تحقّق من الاتصال بالإنترنت ثم أعد المحاولة.';
    $('retry').hidden = false;
  }
}

$('retry').addEventListener('click', load);
load();
