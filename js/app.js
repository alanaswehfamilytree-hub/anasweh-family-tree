import { buildModel, validateData, publicCode, lineage, toArabicDigits, requestMailto, requestText, CONTACT_EMAIL } from './core.js';
import { TreeView } from './tree.js';
import { attachSearch } from './search.js';

const $ = (id) => document.getElementById(id);
const stage = $('stage');
const card = $('person');
const controls = document.querySelector('.controls');

let model = null;
let current = null;

// How much of the stage the card and the buttons cover on each side.
function insets(whole) {
  const area = stage.getBoundingClientRect();
  const covered = { top: 0, right: 0, bottom: 0, left: 0 };
  const buttons = controls.getBoundingClientRect();
  if (buttons.width > area.width * 0.8) covered.top = buttons.bottom - area.top + 6;
  if (!card.hidden) {
    const box = card.getBoundingClientRect();
    if (box.width > area.width * 0.8) covered.bottom = area.bottom - box.top;
    else {
      covered.left = box.right - area.left;
      covered.right = area.right - buttons.left;
    }
  } else if (!covered.top && (whole || area.height < 420)) covered.right = area.right - buttons.left;
  return covered;
}

const tree = new TreeView($('tree'), { onSelect: openCard, getInsets: insets });
const finder = attachSearch($('search'), $('results'), (id) => tree.select(id));

function openCard(id) {
  const person = model.byId.get(id);
  current = id;
  $('person-name').textContent = person.name;
  $('person-code').textContent = publicCode(id);
  $('person-lineage').textContent = lineage(model, id);
  const photo = $('person-photo');
  photo.hidden = !person.photo;
  if (person.photo) {
    photo.src = person.photo;
    photo.alt = `صورة ${person.name}`;
  } else photo.removeAttribute('src');
  const details = [
    ['سنة الميلاد', person.birthYear && toArabicDigits(person.birthYear)],
    ['سنة الوفاة', person.deathYear && toArabicDigits(person.deathYear)],
    ['العمل', person.job],
    ['نبذة', person.bio],
  ].filter(([, value]) => value);
  $('person-details').replaceChildren(...details.flatMap(([label, value]) => {
    const dt = document.createElement('dt');
    const dd = document.createElement('dd');
    dt.textContent = label;
    dd.textContent = value;
    return [dt, dd];
  }));
  $('request').href = requestMailto(model, id);
  $('request-help').hidden = true;
  card.hidden = false;
  stage.classList.add('has-card');
  card.querySelector('.person-scroll').scrollTop = 0;
}

function closeCard() {
  card.hidden = true;
  stage.classList.remove('has-card');
  current = null;
  tree.clearSelection();
}

let toastTimer;
function toast(text) {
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
  card.append(area);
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
$('request').addEventListener('click', () => {
  $('request-help').hidden = false;
  requestAnimationFrame(() => $('request-help').scrollIntoView({ block: 'start' }));
});
$('email').textContent = CONTACT_EMAIL;
$('copy-email').addEventListener('click', () => copy(CONTACT_EMAIL, 'تم نسخ العنوان'));
$('copy-text').addEventListener('click', () => copy(requestText(model, current), 'تم نسخ نص الطلب'));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !card.hidden) closeCard(); });

async function load() {
  $('message').hidden = false;
  $('retry').hidden = true;
  $('message-text').textContent = 'جارٍ تحميل الشجرة…';
  try {
    const response = await fetch('data/family.json', { cache: 'no-cache' });
    if (!response.ok) throw new Error('load');
    const data = await response.json();
    if (validateData(data).length) throw new Error('data');
    // Names are measured before drawing, so wait briefly for the fonts.
    await Promise.race([
      Promise.all(['400', '600'].map((w) => document.fonts.load(`${w} 20px "IBM Plex Sans Arabic"`, 'العناسوة'))).catch(() => {}),
      new Promise((resolve) => { setTimeout(resolve, 4000); }),
    ]);
    model = buildModel(data);
    $('sample').hidden = !data.sample;
    finder.setModel(model);
    tree.setModel(model);
    $('message').hidden = true;
    document.body.dataset.ready = 'yes';
  } catch {
    $('message-text').textContent = 'تعذّر تحميل الشجرة. تحقّق من الاتصال بالإنترنت ثم أعد المحاولة.';
    $('retry').hidden = false;
  }
}

$('retry').addEventListener('click', load);
load();
