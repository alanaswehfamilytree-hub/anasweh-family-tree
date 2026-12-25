// Shared data logic: no DOM access, so the same code runs in the browser and in the unit tests.

export const ROOT_ID = 'ANS';
export const CONTACT_EMAIL = 'alanaswehfamilytree@gmail.com';

const ABJAD = ['أ', 'ب', 'ج', 'د', 'هـ', 'و', 'ز', 'ح', 'ط', 'ي', 'ك', 'ل', 'م', 'ن',
  'س', 'ع', 'ف', 'ص', 'ق', 'ر', 'ش', 'ت', 'ث', 'خ', 'ذ', 'ض', 'ظ', 'غ'];

// ANS is the first grandfather. ANS.2, ANS.3 ... are the single line below him, one son each.
// A letter starts a branch: a son of someone in that line, or a separate root with no known father.
// Everyone else is his father's ID with a number added.
export const ID_PATTERN = /^(ANS(\.([2-9]|[1-9]\d+))?|[A-Z]{1,2}(\.[1-9]\d*)*)$/;
export const PHOTO_PATTERN = /^photos\/[A-Za-z0-9-]+\.jpg$/;

/* ---------- digits and codes ---------- */

export function toArabicDigits(value) {
  return String(value).replace(/\d/g, (d) => String.fromCharCode(0x0660 + Number(d)));
}

export function toLatinDigits(value) {
  return String(value)
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06F0));
}

function lettersToNumber(letters) {
  let n = 0;
  for (const c of letters) n = n * 26 + (c.charCodeAt(0) - 64);
  return n;
}

function numberToLetters(n) {
  let out = '';
  while (n > 0) {
    n -= 1;
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26);
  }
  return out;
}

function branchLetter(n) {
  let out = '';
  while (n > 0) {
    n -= 1;
    out = ABJAD[n % 28] + out;
    n = Math.floor(n / 28);
  }
  return out;
}

export function publicCode(id) {
  const [letters, ...rest] = id.split('.');
  return [letters === ROOT_ID ? 'الجد' : branchLetter(lettersToNumber(letters)), ...rest.map(toArabicDigits)].join('-');
}

const isForefather = (id) => id === ROOT_ID || id.startsWith(`${ROOT_ID}.`);
const isBranch = (id) => !isForefather(id) && !id.includes('.');

function fatherFits(id, fatherId) {
  if (id === ROOT_ID) return fatherId === null;
  if (isBranch(id)) return fatherId === null || isForefather(fatherId);
  const [, start, n] = id.match(/^(.*)\.(\d+)$/);
  if (start === ROOT_ID) return fatherId === (n === '2' ? ROOT_ID : `${ROOT_ID}.${n - 1}`);
  return fatherId === start;
}

function childIndex(id) {
  const cut = id.lastIndexOf('.');
  return cut === -1 ? lettersToNumber(id) : Number(id.slice(cut + 1));
}

// IDs are permanent: deleted ones stay in retiredIds, so a new son never receives an old ID.
export function nextChildId(data, fatherId) {
  // All branch letters come from one series, whoever the father is, so no letter appears twice.
  const branch = fatherId === null || isForefather(fatherId);
  let max = 0;
  const consider = (id) => {
    if (branch ? isBranch(id) : id.slice(0, id.lastIndexOf('.')) === fatherId) max = Math.max(max, childIndex(id));
  };
  data.people.forEach((p) => consider(p.id));
  (data.retiredIds || []).forEach(consider);
  return branch ? numberToLetters(max + 1) : `${fatherId}.${max + 1}`;
}

/* ---------- model ---------- */

export function buildModel(data) {
  const byId = new Map(data.people.map((p) => [p.id, p]));
  const children = new Map(data.people.map((p) => [p.id, []]));
  const roots = [];
  for (const p of data.people) (p.fatherId === null ? roots : children.get(p.fatherId))?.push(p);
  for (const list of [roots, ...children.values()]) list.sort((a, b) => a.order - b.order);
  // The first grandfather leads; any other root is a branch whose link to him is not known.
  return { data, byId, children, root: byId.get(ROOT_ID), roots };
}

// The person, then his only son, and so on until someone has no son or several.
export function singleLine(model, person) {
  const line = [person];
  for (let sons = model.children.get(person.id); sons.length === 1; sons = model.children.get(sons[0].id)) line.push(sons[0]);
  return line;
}

export function countDescendants(model, id) {
  return model.children.get(id).reduce((sum, son) => sum + 1 + countDescendants(model, son.id), 0);
}

export function sonsText(n) {
  if (n === 1) return 'ابن واحد';
  if (n === 2) return 'ابنان';
  return `${toArabicDigits(n)} ${n % 100 > 2 && n % 100 < 11 ? 'أبناء' : 'ابنًا'}`;
}

// The optional facts about a person, as [label, text] pairs.
export function personDetails(person) {
  return [
    ['سنة الميلاد', person.birthYear && toArabicDigits(person.birthYear)],
    ['سنة الوفاة', person.deathYear && toArabicDigits(person.deathYear)],
    ['العمل', person.job],
    ['نبذة', person.bio],
  ].filter(([, value]) => value);
}

export function pathToRoot(model, id) {
  const path = [];
  for (let p = model.byId.get(id); p; p = model.byId.get(p.fatherId)) path.push(p);
  return path;
}

export function lineage(model, id) {
  return pathToRoot(model, id).map((p) => p.name).join(' بن ');
}

/* ---------- search ---------- */

// For comparing only: stored names are never changed.
export function normalizeArabic(text) {
  return toLatinDigits(text)
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/ء/g, '')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const squeeze = (text) => text.replace(/ /g, '');
const dropBin = (text) => text.split(' ').filter((w) => w !== 'بن' && w !== 'ابن').join(' ');

export function buildSearchIndex(model) {
  const key = (names) => squeeze(dropBin(normalizeArabic(names.join(' '))));
  return model.data.people.map((person) => {
    const names = pathToRoot(model, person.id).map((p) => p.name);
    return {
      person,
      name: squeeze(normalizeArabic(person.name)),
      // A nickname in brackets may be typed or left out.
      chains: [key(names), key(names.map((n) => n.replace(/\(.*?\)/g, ' ')))],
      code: squeeze(normalizeArabic(publicCode(person.id))),
    };
  });
}

// Finds a name, a name followed by the names of his fathers, or a code. Returns every match, best first.
export function search(index, query) {
  const q = squeeze(dropBin(normalizeArabic(query)));
  if (!q) return [];
  const hits = [];
  for (const entry of index) {
    let rank = -1;
    if (entry.name === q || entry.code === q) rank = 0;
    else if (entry.name.startsWith(q)) rank = 1;
    else if (entry.chains.some((chain) => chain.startsWith(q))) rank = 2;
    else if (entry.name.includes(q)) rank = 3;
    if (rank >= 0) hits.push({ rank, person: entry.person });
  }
  hits.sort((a, b) => a.rank - b.rank || a.person.id.length - b.person.id.length);
  return hits.map((h) => h.person);
}

/* ---------- request email ---------- */

export function requestText(model, id) {
  const person = model.byId.get(id);
  return [
    'السلام عليكم ورحمة الله وبركاته،',
    '',
    `رمز الشخص: ${publicCode(id)}`,
    `اسم الشخص: ${lineage(model, id)}`,
    '',
    'اسم مقدم الطلب: ',
    `صلة القرابة بـ«${person.name}»: `,
    '',
    'نوع الطلب (اترك المناسب واحذف الباقي):',
    '- إضافة مولود',
    '- إضافة شخص غير ظاهر',
    '- تعديل معلومات',
    '- إضافة صورة شخصية',
    '- حذف',
    '',
    'تفاصيل الطلب: ',
    '',
    'المرفقات المطلوبة:',
    '- صورة الهوية (الأمامية والخلفية)، ويمكن تغطية الرقم الوطني.',
    '- للمولود: شهادة الميلاد مع هوية الأب.',
    '- الصورة الشخصية اختيارية وللبالغين فقط، ويطلبها الشخص نفسه أو والده أو ابنه.',
    '',
    'تُستخدم الوثائق للتحقق فقط ثم تُحذف.',
  ].join('\n');
}

export function requestSubject(model, id) {
  return `طلب بخصوص شجرة عشيرة العناسوة: ${model.byId.get(id).name} (${publicCode(id)})`;
}

export function requestMailto(model, id) {
  const body = requestText(model, id).replace(/\n/g, '\r\n');
  return `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(requestSubject(model, id))}&body=${encodeURIComponent(body)}`;
}

/* ---------- validation ---------- */

// The misspelled clan name (final heh), built from code points so the spelling test does not flag this file.
const MISSPELLED = String.fromCharCode(0x639, 0x646, 0x627, 0x633, 0x648, 0x647);

export function privacyProblem(value) {
  const text = toLatinDigits(value);
  if (/@/.test(text)) return 'لا يُسمح بكتابة بريد إلكتروني';
  // Plain years such as 1990-2005 are fine; any other run of 7 or more digits is not.
  const withoutYears = text.replace(/(^|[^\d])(1[3-9]\d\d|20\d\d)(?=[^\d]|$)/g, '$1');
  if (/\d(?:[\s\-–_.()+/\\]*\d){6,}/.test(withoutYears)) return 'لا يُسمح بكتابة رقم هاتف أو رقم وطني أو أي رقم طويل';
  if (/[A-Za-z]/.test(text)) return 'يُكتب النص بالعربية فقط';
  if (text.replace(/[\u064B-\u065F\u0640]/g, '').includes(MISSPELLED)) return 'اسم العشيرة يُكتب «العناسوة» بالتاء المربوطة';
  return null;
}

export function validatePerson(person, thisYear = new Date().getFullYear()) {
  const errors = [];
  const name = person.name || '';
  if (name.trim().length < 2) errors.push('الاسم مطلوب');
  else if (name.length > 60) errors.push('الاسم أطول من ٦٠ حرفًا');
  else if (!/^[\u0621-\u063A\u0640-\u0652\u0670\u0671\s()]+$/.test(name)) errors.push('الاسم يُكتب بحروف عربية فقط');
  for (const [key, label, max] of [['name', 'الاسم', 60], ['job', 'العمل', 80], ['bio', 'النبذة', 400]]) {
    const value = person[key];
    if (value === undefined) continue;
    if (typeof value !== 'string') { errors.push(`${label}: قيمة غير صالحة`); continue; }
    if (value.length > max && key !== 'name') errors.push(`${label}: النص أطول من ${toArabicDigits(max)} حرفًا`);
    const problem = privacyProblem(value);
    if (problem) errors.push(`${label}: ${problem}`);
  }
  for (const [key, label] of [['birthYear', 'سنة الميلاد'], ['deathYear', 'سنة الوفاة']]) {
    const year = person[key];
    if (year !== undefined && !(Number.isInteger(year) && year >= 1300 && year <= thisYear)) errors.push(`${label}: سنة غير صالحة`);
  }
  if (person.birthYear && person.deathYear && person.deathYear < person.birthYear) errors.push('سنة الوفاة قبل سنة الميلاد');
  if (person.photo !== undefined) {
    if (!PHOTO_PATTERN.test(person.photo)) errors.push('مسار الصورة غير صالح');
    if (person.birthYear && thisYear - person.birthYear < 18) errors.push('الصورة الشخصية للبالغين فقط');
  }
  return errors;
}

const PERSON_KEYS = new Set(['id', 'fatherId', 'name', 'order', 'birthYear', 'deathYear', 'job', 'bio', 'photo']);

export function validateData(data) {
  if (!data || !Array.isArray(data.people) || !data.people.length) return ['ملف البيانات فارغ أو غير صالح'];
  if (data.retiredIds !== undefined && !Array.isArray(data.retiredIds)) return ['قائمة الرموز المحذوفة غير صالحة'];
  const errors = [];
  const ids = new Set();
  for (const p of data.people) {
    if (!p || typeof p.id !== 'string' || !ID_PATTERN.test(p.id)) { errors.push('يوجد رمز غير صالح'); continue; }
    if (ids.has(p.id)) errors.push(`${p.id}: رمز مكرر`);
    ids.add(p.id);
  }
  if (!ids.has(ROOT_ID)) errors.push('الجد الأول غير موجود');
  for (const p of data.people) {
    if (!p || !ID_PATTERN.test(p.id)) continue;
    const where = `${p.id}: `;
    if (!fatherFits(p.id, p.fatherId)) errors.push(`${where}الأب لا يطابق الرمز`);
    else if (p.fatherId !== null && !ids.has(p.fatherId)) errors.push(`${where}الأب غير موجود`);
    if (!Number.isInteger(p.order) || p.order < 1) errors.push(`${where}الترتيب غير صالح`);
    for (const key of Object.keys(p)) if (!PERSON_KEYS.has(key)) errors.push(`${where}حقل غير معروف`);
    for (const e of validatePerson(p)) errors.push(where + e);
  }
  for (const id of data.retiredIds || []) if (ids.has(id)) errors.push(`${id}: رمز محذوف مستخدم من جديد`);
  return errors;
}

/* ---------- editing (every function returns new data and leaves its input unchanged) ---------- */

export const clone = (data) => JSON.parse(JSON.stringify(data));

function placeInOrder(data, person, position) {
  const siblings = data.people
    .filter((p) => p.fatherId === person.fatherId && p.id !== person.id)
    .sort((a, b) => a.order - b.order);
  const at = Math.min(Math.max(position, 1), siblings.length + 1) - 1;
  siblings.splice(at, 0, person);
  siblings.forEach((p, i) => { p.order = i + 1; });
}

function applyFields(person, fields) {
  for (const key of ['name', 'birthYear', 'deathYear', 'job', 'bio', 'photo']) {
    if (!(key in fields)) continue;
    const value = typeof fields[key] === 'string' ? fields[key].trim().replace(/[ \t]+/g, ' ') : fields[key];
    if (value === undefined || value === null || value === '') delete person[key];
    else person[key] = value;
  }
}

export function addSon(data, fatherId, fields) {
  const next = clone(data);
  const id = nextChildId(next, fatherId);
  const person = { id, fatherId, name: '', order: 1 };
  applyFields(person, fields);
  next.people.push(person);
  placeInOrder(next, person, fields.order || Infinity);
  return { data: next, id };
}

export function editPerson(data, id, fields) {
  const next = clone(data);
  const person = next.people.find((p) => p.id === id);
  applyFields(person, fields);
  if (fields.order && person.fatherId !== null) placeInOrder(next, person, fields.order);
  return next;
}

export function removePerson(data, id) {
  if (id === ROOT_ID) throw new Error('لا يمكن حذف الجد الأول');
  if (data.people.some((p) => p.fatherId === id)) throw new Error('لا يمكن حذفه لأن له أبناء في الشجرة');
  const next = clone(data);
  const person = next.people.find((p) => p.id === id);
  next.people = next.people.filter((p) => p.id !== id);
  next.retiredIds = [...new Set([...(next.retiredIds || []), id])];
  next.people.filter((p) => p.fatherId === person.fatherId)
    .sort((a, b) => a.order - b.order)
    .forEach((p, i) => { p.order = i + 1; });
  return next;
}

/* ---------- bulk import ---------- */

export function parseIndentedList(text) {
  const rows = [];
  const errors = [];
  const stack = [];
  text.replace(/\r/g, '').split('\n').forEach((raw, i) => {
    if (!raw.trim()) return;
    const lineNo = toArabicDigits(i + 1);
    const lead = raw.match(/^[\s\u200E\u200F]*/)[0].replace(/[\u200E\u200F]/g, '').replace(/\t/g, '    ').length;
    const name = raw.trim().replace(/^[\u200E\u200F]+/, '').replace(/^[-•*–]\s*/, '').replace(/\s+/g, ' ').trim();
    while (stack.length && stack[stack.length - 1].indent > lead) stack.pop();
    if (stack.length && stack[stack.length - 1].indent === lead) stack.pop();
    else if (rows.length && lead < rows[rows.length - 1].indent) errors.push(`السطر ${lineNo}: المسافة قبل الاسم لا تطابق أي مستوى سابق`);
    const row = { name, indent: lead, parent: stack.length ? stack[stack.length - 1].index : -1, index: rows.length };
    for (const e of validatePerson({ name })) errors.push(`السطر ${lineNo}: ${e}`);
    rows.push(row);
    stack.push(row);
  });
  if (!rows.length) errors.push('القائمة فارغة');
  return { rows, errors };
}

// fatherId === null replaces the whole (sample) tree; otherwise the list is added under that person.
// In a new tree the first name is the grandfather, a single line below him is numbered ANS.2, ANS.3 ...
// until it branches, and any further name without indentation starts a separate branch.
export function importRows(data, rows, fatherId) {
  let next = fatherId === null ? { schema: 1, sample: false, people: [], retiredIds: [] } : clone(data);
  const ids = [];
  const counts = new Map();
  for (const p of next.people) counts.set(p.fatherId, (counts.get(p.fatherId) || 0) + 1);
  const sonsOf = (index) => rows.filter((r) => r.parent === index);
  const trunk = [];
  if (fatherId === null) {
    if (!rows.length || (rows.length > 1 && !sonsOf(0).length)) throw new Error('يجب أن تبدأ القائمة بالجد الأول، وتحته أبناؤه بمسافة');
    let line = [rows[0]];
    while (line.length === 1) { trunk.push(line[0].index); line = sonsOf(line[0].index); }
    // A line that never branches has no forefathers to number: only the first man is ANS.
    if (!line.length) trunk.length = 1;
  }
  for (const row of rows) {
    const father = row.parent === -1 ? fatherId : ids[row.parent];
    const place = trunk.indexOf(row.index);
    let id;
    if (place === -1) id = nextChildId(next, father);
    else id = place ? `${ROOT_ID}.${place + 1}` : ROOT_ID;
    const order = (counts.get(father) || 0) + 1;
    counts.set(father, order);
    ids.push(id);
    next.people.push({ id, fatherId: father, name: row.name, order });
  }
  return next;
}

/* ---------- backup and merging ---------- */

export function restoreBackup(current, backup) {
  const next = clone(backup);
  const kept = new Set(next.people.map((p) => p.id));
  const known = [...(current.retiredIds || []), ...(next.retiredIds || [])];
  // Sample IDs were never real, so they are not worth retiring.
  if (!current.sample) known.push(...current.people.map((p) => p.id));
  next.retiredIds = [...new Set(known)].filter((id) => !kept.has(id));
  return next;
}

export function diffData(before, after) {
  const a = new Map(before.people.map((p) => [p.id, p]));
  const b = new Map(after.people.map((p) => [p.id, p]));
  const same = (x, y) => stable(x) === stable(y);
  return {
    added: after.people.filter((p) => !a.has(p.id)),
    removed: before.people.filter((p) => !b.has(p.id)),
    changed: after.people.filter((p) => a.has(p.id) && !same(a.get(p.id), p)),
  };
}

const stable = (person) => (person ? JSON.stringify(person, Object.keys(person).sort()) : '');

// Three-way merge by person: applies my edits onto the newer published version.
// Anything both sides touched differently is reported and nothing is overwritten.
export function mergeData(base, mine, theirs) {
  const maps = [base, mine, theirs].map((d) => new Map(d.people.map((p) => [p.id, p])));
  const [b, m, t] = maps;
  const conflicts = [];
  const people = [];
  for (const id of new Set([...t.keys(), ...m.keys()])) {
    const [sb, sm, st] = [stable(b.get(id)), stable(m.get(id)), stable(t.get(id))];
    let pick;
    if (sm === st || sm === sb) pick = t.get(id);
    else if (st === sb) pick = m.get(id);
    else { conflicts.push(id); continue; }
    if (pick) people.push(clone(pick));
  }
  const ids = new Set(people.map((p) => p.id));
  for (const p of people) if (p.fatherId !== null && !ids.has(p.fatherId) && !conflicts.includes(p.id)) conflicts.push(p.id);
  const merged = clone(theirs);
  merged.sample = mine.sample === base.sample ? theirs.sample : mine.sample;
  merged.people = people;
  merged.retiredIds = [...new Set([...(theirs.retiredIds || []), ...(mine.retiredIds || [])])];
  for (const id of merged.retiredIds) if (ids.has(id) && !conflicts.includes(id)) conflicts.push(id);
  // Two sides may each have added a son at the same position; keep the order well defined.
  const groups = new Map();
  for (const p of people) groups.set(p.fatherId, [...(groups.get(p.fatherId) || []), p]);
  for (const list of groups.values()) {
    list.sort((x, y) => x.order - y.order || childIndex(x.id) - childIndex(y.id)).forEach((p, i) => { p.order = i + 1; });
  }
  return { data: merged, conflicts };
}

export function serialize(data) {
  const lines = data.people.map((p) => `    ${JSON.stringify(p)}`).join(',\n');
  return `{\n  "schema": 1,\n  "sample": ${Boolean(data.sample)},\n  "people": [\n${lines}\n  ],\n  "retiredIds": ${JSON.stringify(data.retiredIds || [])}\n}\n`;
}
