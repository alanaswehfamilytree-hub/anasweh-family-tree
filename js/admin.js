import {
  ROOT_ID, addSon, buildModel, clone, diffData, editPerson, importRows, lineage, mergeData, parseIndentedList,
  publicCode, removePerson, restoreBackup, serialize, toArabicDigits, toLatinDigits, validateData, validatePerson,
} from './core.js';
import { GitHub, ConflictError } from './github.js';
import { TreeView } from './tree.js';
import { attachSearch } from './search.js';

const TOKEN_KEY = 'anasweh-admin-token';
const $ = (id) => document.getElementById(id);

let github = null;
let published = null; // { head, blob, data } as last read from GitHub
let draft = null;
let model = null;
let history = [];
let mode = null; // { type: 'edit' | 'add', id }
let pendingPhoto = null; // undefined = unchanged, null = remove, { path } = new file
const newPhotos = new Map(); // path -> { bytes, url } for photos that are not published yet

// On phones the zoom buttons form a row above the tree.
function insets() {
  const area = $('stage').getBoundingClientRect();
  const buttons = document.querySelector('.controls').getBoundingClientRect();
  return { top: buttons.width > area.width * 0.8 ? buttons.bottom - area.top : 0, right: 0, bottom: 0, left: 0 };
}

const tree = new TreeView($('tree'), { onSelect: openEditor, getInsets: insets });
const finder = attachSearch($('search'), $('results'), (id) => tree.select(id));

/* ---------- small helpers ---------- */

function showErrors(target, errors) {
  target.hidden = !errors.length;
  if (target.tagName === 'UL') {
    target.replaceChildren(...errors.slice(0, 12).map((e) => {
      const li = document.createElement('li');
      li.textContent = e;
      return li;
    }));
  } else target.textContent = errors.join(' ');
}

const setStatus = (text) => { $('status').textContent = text; };

function ask(text, yes) {
  const dialog = $('confirm-dialog');
  $('confirm-text').textContent = text;
  $('confirm-yes').textContent = yes;
  dialog.showModal();
  return new Promise((resolve) => {
    const finish = (answer) => { dialog.onclose = null; dialog.close(); resolve(answer); };
    $('confirm-yes').onclick = () => finish(true);
    $('confirm-no').onclick = () => finish(false);
    dialog.onclose = () => resolve(false);
  });
}

function changeCount() {
  const d = diffData(published.data, draft);
  return d.added.length + d.removed.length + d.changed.length;
}
const isDirty = () => Boolean(published) && serialize(draft) !== serialize(published.data);

/* ---------- draft ---------- */

function refresh({ keepView = true } = {}) {
  model = buildModel(draft);
  finder.setModel(model);
  tree.setModel(model, { keepView });
  $('sample').hidden = !draft.sample;
  $('undo').disabled = !history.length;
  $('publish').disabled = !isDirty();
  setStatus(isDirty() ? `تغييرات غير منشورة: ${toArabicDigits(changeCount())}` : 'لا توجد تغييرات');
}

function change(next, options) {
  history.push(draft);
  if (history.length > 50) history.shift();
  draft = next;
  refresh(options);
}

$('undo').addEventListener('click', () => {
  draft = history.pop();
  closeEditor();
  refresh();
});

window.addEventListener('beforeunload', (e) => { if (isDirty()) e.preventDefault(); });

/* ---------- login ---------- */

async function start(token) {
  $('login-button').disabled = true;
  showErrors($('login-error'), []);
  try {
    const client = new GitHub(token);
    const loaded = await client.load();
    const problems = validateData(loaded.data);
    if (problems.length) throw new Error(`ملف البيانات المنشور فيه مشكلة: ${problems[0]}`);
    sessionStorage.setItem(TOKEN_KEY, token);
    github = client;
    published = loaded;
    draft = clone(loaded.data);
    history = [];
    $('login').hidden = true;
    for (const id of ['workspace', 'logout', 'search-box']) $(id).hidden = false;
    await document.fonts.load('700 20px "El Messiri"', 'العناسوة').catch(() => {});
    refresh({ keepView: false });
    document.body.dataset.ready = 'yes';
  } catch (error) {
    sessionStorage.removeItem(TOKEN_KEY);
    showErrors($('login-error'), [error.message]);
  } finally {
    $('login-button').disabled = false;
    $('token').value = '';
  }
}

$('login-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const token = $('token').value.trim();
  // Classic tokens open every repo of the account, so only fine-grained ones are accepted.
  if (!token.startsWith('github_pat_')) {
    $('token').value = '';
    showErrors($('login-error'), ['استخدم fine-grained token فقط (يبدأ بـ github_pat_). الأنواع الأخرى تفتح كل الـ repos.']);
    return;
  }
  start(token);
});

$('logout').addEventListener('click', async () => {
  if (isDirty() && !(await ask('لديك تغييرات غير منشورة ستضيع عند الخروج.', 'خروج دون نشر'))) return;
  sessionStorage.removeItem(TOKEN_KEY);
  published = null;
  github = null;
  window.location.reload();
});

/* ---------- editor ---------- */

const FIELDS = { 'f-name': 'name', 'f-birth': 'birthYear', 'f-death': 'deathYear', 'f-job': 'job', 'f-bio': 'bio' };

function fillEditor(person, title, line) {
  $('panel-empty').hidden = true;
  $('editor').hidden = false;
  $('editor-title').textContent = title;
  $('editor-lineage').textContent = line;
  for (const [field, key] of Object.entries(FIELDS)) $(field).value = person[key] ?? '';
  $('photo-consent').checked = false;
  $('photo-file').disabled = true;
  $('photo-file').value = '';
  pendingPhoto = undefined;
  showPhoto(person.photo);
  showErrors($('editor-errors'), []);
  $('panel').scrollTop = 0;
}

function showPhoto(path) {
  const image = $('photo-preview');
  image.hidden = !path;
  $('photo-remove').hidden = !path;
  if (path) image.src = newPhotos.get(path)?.url || `../${path}`;
  else image.removeAttribute('src');
}

function openEditor(id) {
  const person = model.byId.get(id);
  mode = { type: 'edit', id };
  fillEditor(person, `${person.name} (${publicCode(id)})`, `${lineage(model, id)}. الرمز الداخلي: ${id}`);
  $('person-actions').hidden = false;
  $('photo-field').hidden = false;
  $('order-field').hidden = person.fatherId === null;
  $('f-order').value = person.order;
  $('f-order').max = person.fatherId === null ? 1 : model.children.get(person.fatherId).length;
  const sons = model.children.get(id).length;
  $('delete').disabled = sons > 0 || id === ROOT_ID;
  $('delete').title = sons ? 'لا يمكن حذفه لأن له أبناء في الشجرة' : '';
}

function closeEditor() {
  mode = null;
  $('editor').hidden = true;
  $('panel-empty').hidden = false;
  tree.clearSelection();
}

$('add-son').addEventListener('click', () => {
  const father = model.byId.get(mode.id);
  const count = model.children.get(father.id).length;
  mode = { type: 'add', id: father.id };
  fillEditor({}, 'إضافة ابن', `الأب: ${lineage(model, father.id)}`);
  $('person-actions').hidden = true;
  $('photo-field').hidden = true;
  $('order-field').hidden = false;
  $('f-order').value = count + 1;
  $('f-order').max = count + 1;
  $('f-name').focus();
});

$('cancel').addEventListener('click', () => {
  if (mode.type === 'add') openEditor(mode.id);
  else closeEditor();
});

function readEditor() {
  const fields = {};
  for (const [field, key] of Object.entries(FIELDS)) fields[key] = $(field).value.trim();
  const errors = [];
  for (const [key, label] of [['birthYear', 'سنة الميلاد'], ['deathYear', 'سنة الوفاة']]) {
    const text = toLatinDigits(fields[key]);
    if (!text) fields[key] = undefined;
    else if (/^\d{4}$/.test(text)) fields[key] = Number(text);
    else { errors.push(`${label}: اكتب السنة بأربعة أرقام`); fields[key] = undefined; }
  }
  if (!$('order-field').hidden) {
    const order = Number($('f-order').value);
    if (Number.isInteger(order) && order >= 1) fields.order = order;
    else errors.push('الترتيب يجب أن يكون رقمًا من ١ فما فوق');
  }
  if (pendingPhoto !== undefined) fields.photo = pendingPhoto?.path;
  return { fields, errors };
}

$('editor').addEventListener('submit', (e) => {
  e.preventDefault();
  const { fields, errors } = readEditor();
  let next;
  let id = mode.id;
  if (mode.type === 'add') ({ data: next, id } = addSon(draft, mode.id, fields));
  else next = editPerson(draft, id, fields);
  errors.push(...validatePerson(next.people.find((p) => p.id === id)));
  showErrors($('editor-errors'), errors);
  if (errors.length) {
    $('editor-errors').scrollIntoView({ block: 'nearest' });
    return;
  }
  change(next);
  tree.select(id);
});

$('delete').addEventListener('click', async () => {
  const { id } = mode;
  const person = model.byId.get(id);
  if (!(await ask(`حذف «${person.name}» (${publicCode(id)}) من المسودة؟ لن يُستخدم رمزه مرة أخرى.`, 'حذف'))) return;
  const next = removePerson(draft, id);
  closeEditor();
  change(next);
});

/* ---------- photo: redrawn on a canvas, which drops EXIF and GPS data ---------- */

$('photo-consent').addEventListener('change', (e) => { $('photo-file').disabled = !e.target.checked; });

$('photo-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, 512 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise((resolve) => { canvas.toBlob(resolve, 'image/jpeg', 0.85); });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const stamp = Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => b.toString(16).padStart(2, '0')).join('');
    const path = `photos/${mode.id.replace(/\./g, '-')}-${stamp}.jpg`;
    newPhotos.set(path, { bytes, url: URL.createObjectURL(blob) });
    pendingPhoto = { path };
    showPhoto(path);
    showErrors($('editor-errors'), []);
  } catch {
    showErrors($('editor-errors'), ['تعذّر قراءة هذه الصورة. جرّب صورة بصيغة JPG أو PNG.']);
  }
});

$('photo-remove').addEventListener('click', () => {
  pendingPhoto = null;
  $('photo-file').value = '';
  showPhoto(null);
});

/* ---------- bulk import ---------- */

let importResult = null;
let importTree = null;

$('import').addEventListener('click', () => {
  const father = mode ? model.byId.get(mode.id) : null;
  $('import-father').textContent = father ? `${father.name} (${publicCode(father.id)})` : 'اختر شخصًا من الشجرة أولًا';
  $('import-append').disabled = !father;
  // Replacing real data would renumber permanent IDs, so it is only offered for the sample tree.
  $('import-replace').disabled = !draft.sample;
  $('import-replace').checked = draft.sample;
  $('import-append').checked = !draft.sample && Boolean(father);
  $('import-text').value = '';
  resetImport();
  $('import-dialog').showModal();
});

function resetImport() {
  importResult = null;
  $('import-confirm').disabled = true;
  $('import-preview').hidden = true;
  showErrors($('import-errors'), []);
}
$('import-text').addEventListener('input', resetImport);
for (const id of ['import-replace', 'import-append']) $(id).addEventListener('change', resetImport);

$('import-show').addEventListener('click', () => {
  resetImport();
  const { rows, errors } = parseIndentedList($('import-text').value);
  const replace = $('import-replace').checked;
  if (!replace && !$('import-append').checked) errors.push('اختر مكان الإضافة');
  if (!errors.length) {
    try {
      importResult = { data: importRows(draft, rows, replace ? null : mode.id), focus: replace ? ROOT_ID : mode.id };
      errors.push(...validateData(importResult.data));
    } catch (error) {
      errors.push(error.message);
    }
  }
  showErrors($('import-errors'), errors);
  if (errors.length) { importResult = null; return; }
  const apart = replace ? rows.filter((r) => r.parent === -1).length - 1 : 0;
  const note = apart ? ` منها فروع منفصلة لا تتصل بالجد الأول: ${toArabicDigits(apart)}.` : '';
  $('import-summary').textContent = `عدد الأسماء في القائمة: ${toArabicDigits(rows.length)}.${note} راجع الشجرة ثم اضغط «تأكيد الاستيراد».`;
  $('import-preview').hidden = false;
  importTree ||= new TreeView($('import-tree'));
  importTree.setModel(buildModel(importResult.data));
  if (replace) importTree.showAll();
  else importTree.selectWithSons(importResult.focus);
  $('import-confirm').disabled = false;
});

$('import-confirm').addEventListener('click', () => {
  const { data, focus } = importResult;
  $('import-dialog').close();
  closeEditor();
  change(data, { keepView: focus !== ROOT_ID });
  tree.selectWithSons(focus);
});

/* ---------- backup ---------- */

$('backup').addEventListener('click', () => {
  const url = URL.createObjectURL(new Blob([serialize(draft)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `anasweh-backup-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
});

$('restore').addEventListener('click', () => $('restore-file').click());
$('restore-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const backup = JSON.parse(await file.text());
    const problems = validateData(backup);
    if (problems.length) throw new Error(problems[0]);
    const next = restoreBackup(draft, backup);
    // A backup holds photo paths, not the photos, so paths that no longer exist are dropped.
    let missing = 0;
    await Promise.all(next.people.filter((p) => p.photo && !newPhotos.has(p.photo)).map(async (p) => {
      const found = await fetch(`../${p.photo}`, { method: 'HEAD', cache: 'no-store' }).then((r) => r.ok).catch(() => false);
      if (!found) { delete p.photo; missing += 1; }
    }));
    const count = toArabicDigits(next.people.length);
    const note = missing ? ` عدد الصور غير الموجودة التي ستُزال: ${toArabicDigits(missing)}.` : '';
    if (!(await ask(`استبدال المسودة بالنسخة الاحتياطية؟ عدد الأسماء فيها: ${count}.${note} لن يُنشر شيء قبل أن تضغط «نشر».`, 'استبدال'))) return;
    closeEditor();
    change(next, { keepView: false });
  } catch (error) {
    setStatus(`لم تُستعد النسخة: ${error instanceof SyntaxError ? 'الملف ليس JSON صالحًا' : error.message}`);
  }
});

/* ---------- publish ---------- */

function listChanges() {
  const { added, changed, removed } = diffData(published.data, draft);
  const before = buildModel(published.data);
  const groups = [['إضافة', added, model], ['تعديل', changed, model], ['حذف', removed, before]];
  $('changes').replaceChildren(...groups.filter(([, people]) => people.length).flatMap(([title, people, source]) => {
    const heading = document.createElement('h3');
    heading.textContent = `${title}: ${toArabicDigits(people.length)}`;
    const list = document.createElement('ul');
    list.append(...people.slice(0, 200).map((p) => {
      const li = document.createElement('li');
      const old = before.byId.get(p.id);
      const renamed = title === 'تعديل' && old.name !== p.name ? ` (كان: ${old.name})` : '';
      li.textContent = `${lineage(source, p.id)} [${publicCode(p.id)}]${renamed}`;
      return li;
    }));
    return [heading, list];
  }));
  return { added, changed, removed };
}

$('publish').addEventListener('click', () => {
  listChanges();
  showErrors($('publish-error'), []);
  $('publish-dialog').showModal();
});

// Photos to upload are the new ones the draft uses; photos to delete are published ones it no longer uses.
function photoChanges(current) {
  const used = new Set(draft.people.map((p) => p.photo).filter(Boolean));
  const old = new Set(current.people.map((p) => p.photo).filter(Boolean));
  const photos = new Map();
  for (const path of used) if (newPhotos.has(path) && !old.has(path)) photos.set(path, newPhotos.get(path).bytes);
  for (const path of old) if (!used.has(path)) photos.set(path, null);
  return photos;
}

$('publish-confirm').addEventListener('click', async () => {
  const button = $('publish-confirm');
  const problems = validateData(draft);
  showErrors($('publish-error'), problems.slice(0, 3));
  if (problems.length) return;
  button.disabled = true;
  button.textContent = 'جارٍ النشر…';
  try {
    const { added, changed, removed } = diffData(published.data, draft);
    const result = await github.publish({
      text: serialize(draft),
      baseBlob: published.blob,
      photos: photoChanges(published.data),
      message: `Update family tree: ${added.length} added, ${changed.length} edited, ${removed.length} removed`,
    });
    published = { ...result, data: clone(draft) };
    history = [];
    $('publish-dialog').close();
    refresh();
    setStatus('تم النشر. يظهر على الموقع خلال دقيقة أو دقيقتين.');
  } catch (error) {
    if (error instanceof ConflictError) await resolveConflict();
    else showErrors($('publish-error'), [`${error.message} لم يُنشر شيء، ومسودتك محفوظة هنا.`]);
  } finally {
    button.disabled = false;
    button.textContent = 'نشر الآن';
  }
});

// The published file changed after it was loaded. Bring in the newer version and keep my edits on top,
// but only when no person was changed on both sides.
async function resolveConflict() {
  try {
    const latest = await github.load();
    const merged = mergeData(published.data, draft, latest.data);
    const problems = merged.conflicts.length ? [] : validateData(merged.data);
    if (merged.conflicts.length || problems.length) {
      const codes = merged.conflicts.map(publicCode).join('، ');
      showErrors($('publish-error'), [`لم يُنشر شيء: عُدّلت البيانات من مكان آخر، وتعارضت مع تعديلاتك${codes ? ` في: ${codes}` : ''}. نزّل نسخة احتياطية من مسودتك، ثم سجّل الخروج وادخل من جديد وأعد هذه التعديلات.`]);
      return;
    }
    published = latest;
    history = [];
    draft = merged.data;
    closeEditor();
    refresh();
    listChanges();
    showErrors($('publish-error'), ['لم يُنشر شيء بعد: عُدّلت البيانات من مكان آخر، فأخذتُ النسخة الأحدث ووضعت تعديلاتك فوقها. راجع القائمة ثم اضغط «نشر الآن» مرة أخرى.']);
  } catch (error) {
    showErrors($('publish-error'), [error.message]);
  }
}

/* ---------- start ---------- */

for (const button of document.querySelectorAll('[data-close]')) button.addEventListener('click', () => button.closest('dialog').close());
$('zoom-in').addEventListener('click', () => tree.zoomBy(1.4));
$('zoom-out').addEventListener('click', () => tree.zoomBy(1 / 1.4));
$('show-all').addEventListener('click', () => tree.showAll());
$('reset').addEventListener('click', () => tree.resetView());

const saved = sessionStorage.getItem(TOKEN_KEY);
if (saved) start(saved);
