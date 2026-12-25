import { createHash } from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as core from '../js/core.js';
import { sampleData } from './sample.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const TEXT = new Set(['.html', '.css', '.js', '.mjs', '.json', '.svg', '.md', '.txt', '.yml', '']);
const SKIP = new Set(['node_modules', '.git', 'screenshots', 'test-results', 'playwright-report', 'design']);
function textFiles(dir = root) {
  return readdirSync(dir).flatMap((name) => {
    if (SKIP.has(name)) return [];
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return textFiles(path);
    return TEXT.has(extname(name)) ? [path] : [];
  });
}
const people = (...list) => ({ schema: 1, sample: false, people: list, retiredIds: [] });
const fatherOf = (id) => (id.includes('.') ? id.slice(0, id.lastIndexOf('.')) : 'ANS');
const person = (id, order = 1, name = 'أحمد', fatherId = id === 'ANS' ? null : fatherOf(id)) => ({ id, fatherId, name, order });
// A line of three grandfathers that then branches, and a separate root.
const forest = () => people(person('ANS', 1, 'سالم'), person('ANS.2', 1, 'خالد', 'ANS'), person('ANS.3', 1, 'عمر', 'ANS.2'),
  person('A', 1, 'سعد', 'ANS.3'), person('B', 2, 'فهد (أبو زيد)', 'ANS.3'), person('B.1', 1, 'زيد'), person('C', 2, 'ماجد', null), person('C.1', 1, 'راشد'));

test('the clan name is never misspelled anywhere in the site or data', () => {
  // The wrong spellings are built from code points so that this file does not contain them.
  const stem = String.fromCharCode(0x639, 0x646, 0x627, 0x633, 0x648);
  const wrong = [0x647, 0x627, 0x6C1, 0x6D5].map((c) => stem + String.fromCharCode(c));
  const files = textFiles();
  assert.ok(files.length > 15);
  let correct = 0;
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    assert.ok(!text.includes('\uFFFD'), `${file}: broken UTF-8`);
    const plain = text.replace(/[\u064B-\u065F\u0670\u0640]/g, '');
    for (const bad of wrong) assert.ok(!plain.includes(bad), `${file}: misspelled clan name`);
    // After the stem only taa marbuta is allowed.
    for (const m of plain.matchAll(new RegExp(`${stem}(.?)`, 'gu'))) {
      assert.equal(m[1], 'ة', `${file}: clan name must end with taa marbuta`);
      correct += 1;
    }
    for (const m of text.matchAll(/\b(?:al)?an+a+s+w\w*/gi)) assert.match(m[0], /anasweh/i, `${file}: Latin spelling ${m[0]}`);
  }
  assert.ok(correct > 5);
  assert.match(readFileSync(join(root, 'index.html'), 'utf8'), /<title>شجرة عائلة عشيرة العناسوة<\/title>/);
});

test('the public pages contain no English text and no third-party resources', () => {
  for (const name of ['index.html', '404.html']) {
    const html = readFileSync(join(root, name), 'utf8');
    const body = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ');
    assert.doesNotMatch(body, /[A-Za-z]/, `${name}: visible text`);
    for (const m of html.matchAll(/\b(?:aria-label|alt|title|placeholder)="([^"]*)"/g)) assert.doesNotMatch(m[1], /[A-Za-z]/, `${name}: ${m[0]}`);
    for (const m of html.matchAll(/<(?:script|link|img)[^>]+(?:src|href)="([^"]*)"/g)) assert.doesNotMatch(m[1], /^(https?:)?\/\//, `${name}: ${m[1]}`);
    assert.match(html, /<html lang="ar" dir="rtl">/);
    assert.match(html, /default-src 'none'/);
    assert.doesNotMatch(html, /admin/i, `${name} must not mention the admin page`);
  }
});

test('the 404 page allows exactly its own small script', () => {
  const html = readFileSync(join(root, '404.html'), 'utf8');
  const [, code] = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(html.includes(`script-src 'sha256-${createHash('sha256').update(code).digest('base64')}'`));
});

test('data is always rendered as text, and nothing unsafe is used', () => {
  for (const name of readdirSync(join(root, 'js'))) {
    const code = readFileSync(join(root, 'js', name), 'utf8');
    assert.doesNotMatch(code, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|localStorage/, name);
  }
});

test('the published data file is valid, and the repo holds no private data', () => {
  assert.deepEqual(core.validateData(JSON.parse(readFileSync(join(root, 'data/family.json'), 'utf8'))), []);
  for (const file of textFiles().filter((f) => !/package-lock|LICENSE|\.svg$/.test(f))) {
    // The two all-zero numbers are the obviously fake ones the tests use.
    const text = core.toLatinDigits(readFileSync(file, 'utf8')).replace(/0790{7}|990{8}/g, '');
    assert.doesNotMatch(text, /(?<![\d.])(?:\+?962|0)7[789]\d{7}(?!\d)/, `${file}: phone number`);
    assert.doesNotMatch(text, /(?<![\d.])(?:9\d{9}|2000\d{6})(?!\d)/, `${file}: national ID`);
    for (const m of text.matchAll(/[\w.+-]+@[\w-]+\.[a-z]{2,}/gi)) {
      if (m[0].startsWith('playwright') || m[0].endsWith('.test') || m[0].endsWith('example.com')) continue;
      assert.match(m[0], /^(alanaswehfamilytree@gmail\.com|git@github\.com)$/, `${file}: ${m[0]}`);
    }
  }
});

test('public codes use abjad letters and Arabic-Indic digits', () => {
  assert.equal(core.publicCode('ANS'), 'الجد');
  assert.equal(core.publicCode('A'), 'أ');
  assert.equal(core.publicCode('A.2.1'), 'أ-٢-١');
  assert.deepEqual(['B', 'C', 'D', 'E', 'F'].map(core.publicCode), ['ب', 'ج', 'د', 'هـ', 'و']);
  assert.equal(core.publicCode('C.10.12'), 'ج-١٠-١٢');
  const many = Array.from({ length: 60 }, (_, i) => i);
  const data = people(person('ANS'));
  const codes = many.map((i) => { const id = core.nextChildId(data, 'ANS'); data.people.push(person(id, i + 1)); return core.publicCode(id); });
  assert.equal(new Set(codes).size, 60);
});

test('IDs are permanent: never renumbered and never reused', () => {
  let data = people(person('ANS'), person('A', 1), person('B', 2));
  let r = core.addSon(data, 'A', { name: 'خالد' });
  assert.equal(r.id, 'A.1');
  r = core.addSon(r.data, 'A', { name: 'عمر', order: 1 });
  assert.equal(r.id, 'A.2');
  data = r.data;
  assert.deepEqual(core.buildModel(data).children.get('A').map((p) => p.id), ['A.2', 'A.1'], 'order changes, IDs do not');
  data = core.removePerson(data, 'A.2');
  assert.deepEqual(data.retiredIds, ['A.2']);
  assert.equal(core.addSon(data, 'A', { name: 'سعد' }).id, 'A.3');
  data = core.removePerson(data, 'B');
  assert.equal(core.addSon(data, 'ANS', { name: 'سعد' }).id, 'C');
  assert.throws(() => core.removePerson(data, 'A'), /أبناء/);
  assert.throws(() => core.removePerson(data, 'ANS'));
  assert.deepEqual(core.validateData(data), []);
});

test('several roots and a numbered line of grandfathers', () => {
  const data = forest();
  assert.deepEqual(core.validateData(data), []);
  const model = core.buildModel(data);
  assert.equal(model.root.id, 'ANS');
  assert.deepEqual(model.roots.map((p) => p.id), ['ANS', 'C']);
  assert.deepEqual(core.singleLine(model, model.root).map((p) => p.id), ['ANS', 'ANS.2', 'ANS.3']);
  assert.deepEqual(['ANS.2', 'ANS.5', 'E'].map(core.publicCode), ['الجد-٢', 'الجد-٥', 'هـ']);
  assert.equal(core.countDescendants(model, 'ANS'), 5);
  // Letters form one series for sons of the line and for separate roots, and are never reused.
  assert.deepEqual(['ANS', 'ANS.3', null].map((id) => core.nextChildId(data, id)), ['D', 'D', 'D']);
  assert.equal(core.nextChildId(data, 'B'), 'B.2');
  const fewer = core.removePerson(core.removePerson(data, 'C.1'), 'C');
  assert.equal(core.addSon(fewer, 'ANS.3', { name: 'بدر' }).id, 'D');
  assert.deepEqual(core.validateData(core.addSon(data, 'ANS.2', { name: 'بدر' }).data), []);
  for (const [id, father] of [['ANS.2', null], ['ANS.4', 'ANS.2'], ['A', 'B'], ['B.1', 'A'], ['ANS.1', 'ANS'], ['ANS.2.1', 'ANS.2']]) {
    const wrong = forest();
    wrong.people = [...wrong.people.filter((p) => p.id !== id), person(id, 1, 'بدر', father)];
    assert.ok(core.validateData(wrong).length, `${id} under ${father}`);
  }
  assert.deepEqual(JSON.parse(core.serialize(data)), data);
});

test('importing a list numbers the grandfathers, the branches and the separate roots', () => {
  const text = 'سالم\n خالد\n  عمر\n   سعد\n   فهد (أبو زيد)\n    زيد\nماجد\n راشد';
  const { rows, errors } = core.parseIndentedList(text);
  assert.deepEqual(errors, []);
  assert.deepEqual(core.importRows(sampleData(20), rows, null), forest());
  const line = core.importRows(sampleData(20), core.parseIndentedList('سالم\n خالد\n  عمر').rows, null);
  assert.deepEqual(line.people.map((p) => p.id), ['ANS', 'A', 'A.1'], 'a line that never branches');
});

test('search takes a name with the names of his fathers, with or without a nickname', () => {
  const index = core.buildSearchIndex(core.buildModel(forest()));
  const find = (q) => core.search(index, q).map((p) => p.id);
  assert.deepEqual(find('زيد فهد'), ['B.1']);
  assert.deepEqual(find('زيد بن فهد بن عمر'), ['B.1']);
  assert.deepEqual(find('زيد فهد ابو زيد عمر'), ['B.1']);
  assert.deepEqual(find('راشد ماجد'), ['C.1']);
  assert.deepEqual(find('راشد سالم'), []);
  const many = people(person('ANS'), ...Array.from({ length: 90 }, (_, i) => person(`A.${i + 1}`, i + 1)), person('A'));
  assert.equal(core.search(core.buildSearchIndex(core.buildModel(many)), 'أحمد').length, 92, 'every match is counted');
});

test('search ignores hamza forms, diacritics, taa marbuta and alef maqsura', () => {
  const data = people(person('ANS', 1, 'موسى'), person('A', 1, 'أُسامة'), person('A.1', 1, 'عبد الرحمن'), person('B', 2, 'مؤيد'), person('C', 3, 'رائد'));
  const model = core.buildModel(data);
  const index = core.buildSearchIndex(model);
  const find = (q) => core.search(index, q).map((p) => p.id);
  assert.deepEqual(find('اسامه'), ['A']);
  assert.deepEqual(find('إسامة'), ['A']);
  assert.deepEqual(find('موسي'), ['ANS']);
  assert.deepEqual(find('مويد'), ['B']);
  assert.deepEqual(find('رايد'), ['C']);
  assert.deepEqual(find('عبدالرحمن'), ['A.1']);
  assert.deepEqual(find('عبد الرحمن بن أسامة'), ['A.1']);
  assert.deepEqual(find('أ-١'), ['A.1']);
  assert.deepEqual(find('زيد'), []);
  assert.equal(model.byId.get('A').name, 'أُسامة', 'stored names are untouched');
});

test('the request email is prefilled correctly', () => {
  const data = people(person('ANS', 1, 'الجد'), person('A', 1, 'خالد'), person('A.2', 1, 'أحمد'));
  const url = new URL(core.requestMailto(core.buildModel(data), 'A.2'));
  assert.equal(url.pathname, 'alanaswehfamilytree@gmail.com');
  assert.match(url.searchParams.get('subject'), /أحمد \(أ-٢\)/);
  const body = url.searchParams.get('body');
  for (const part of ['رمز الشخص: أ-٢', 'أحمد بن خالد بن الجد', 'اسم مقدم الطلب', 'صلة القرابة', 'إضافة مولود', 'إضافة شخص غير ظاهر', 'تعديل معلومات', 'إضافة صورة شخصية', '- حذف', 'تفاصيل الطلب', 'الأمامية والخلفية', 'تغطية الرقم الوطني', 'شهادة الميلاد مع هوية الأب']) assert.ok(body.includes(part), part);
  assert.doesNotMatch(body, /[A-Za-z]/);
});

test('validation rejects private data and accepts normal text', () => {
  const bad = ['0790000000', '٠٧٩٠٠٠٠٠٠٠', '079 000 0000', '079-000-0000', '+962 7 9000 0000', '9900000000', 'رقمه ٩٩٠٠٠٠٠٠٠٠', 'x@example.com', 'x @ y', 'Ahmad'];
  for (const text of bad) assert.ok(core.privacyProblem(text), text);
  for (const text of ['عمل معلمًا بين 1990-2005', 'ولد سنة ١٩٥٠ وتوفي سنة ٢٠١٠', 'له ٣ كتب', 'من عشيرة العناسوة']) assert.equal(core.privacyProblem(text), null, text);
  const v = (extra) => core.validatePerson({ id: 'A', name: 'أحمد', ...extra }, 2026);
  assert.deepEqual(v({}), []);
  assert.deepEqual(v({ name: 'عبد الرحمن (أبو أحمد)' }), []);
  assert.ok(v({ name: 'أحمد 5' }).length);
  assert.ok(v({ name: ' ' }).length);
  assert.ok(v({ birthYear: 2000, deathYear: 1990 }).length);
  assert.ok(v({ birthYear: 2050 }).length);
  assert.ok(v({ birthYear: 2015, photo: 'photos/A-1.jpg' }).length, 'photos of minors');
  assert.ok(v({ photo: 'https://x/y.jpg' }).length);
  assert.ok(core.validateData(people(person('ANS'), { ...person('A'), phone: '1' })).length, 'unknown fields');
  assert.ok(core.validateData(people(person('ANS'), person('A.1'))).length, 'missing father');
});

test('bulk import reads indentation, with spaces, tabs and bullets', () => {
  const { rows, errors } = core.parseIndentedList('سالم\n  خالد\n    عمر\n    - سعد\n  يحيى\n\t\tزيد');
  assert.deepEqual(errors, []);
  const data = core.importRows(sampleData(20), rows, null);
  assert.deepEqual(data.people.map((p) => `${p.id}:${p.name}:${p.order}`), ['ANS:سالم:1', 'A:خالد:1', 'A.1:عمر:1', 'A.2:سعد:2', 'B:يحيى:2', 'B.1:زيد:1']);
  assert.equal(data.sample, false);
  assert.deepEqual(core.validateData(data), []);
  assert.ok(core.parseIndentedList('سالم\n    خالد\n  عمر').errors.length, 'unclear indentation');
  assert.ok(core.parseIndentedList('سالم\n  0790000000').errors.length);
  assert.throws(() => core.importRows(data, core.parseIndentedList('سالم\nخالد').rows, null));
  const more = core.importRows(data, core.parseIndentedList('ماجد\n  فهد\nراشد').rows, 'A');
  assert.deepEqual(more.people.slice(-3).map((p) => `${p.id}:${p.order}`), ['A.3:3', 'A.3.1:1', 'A.4:4']);
});

test('merging keeps both sides and reports real conflicts', () => {
  const base = people(person('ANS'), person('A', 1), person('B', 2));
  const mine = core.editPerson(base, 'A', { name: 'خالد' });
  const theirs = core.addSon(base, 'B', { name: 'عمر' }).data;
  const ok = core.mergeData(base, mine, theirs);
  assert.deepEqual(ok.conflicts, []);
  assert.equal(ok.data.people.find((p) => p.id === 'A').name, 'خالد');
  assert.ok(ok.data.people.some((p) => p.id === 'B.1'));
  assert.deepEqual(core.validateData(ok.data), []);
  assert.deepEqual(core.mergeData(base, mine, core.editPerson(base, 'A', { name: 'سعد' })).conflicts, ['A']);
  assert.deepEqual(core.mergeData(base, core.addSon(base, 'B', { name: 'زيد' }).data, theirs).conflicts, ['B.1'], 'same new ID on both sides');
  assert.deepEqual(core.mergeData(base, core.removePerson(base, 'B'), theirs).conflicts, ['B.1'], 'son added under a deleted father');
});

test('a backup survives a round trip, and restoring it retires newer IDs', () => {
  const data = sampleData(150);
  assert.deepEqual(JSON.parse(core.serialize(data)), data);
  const real = people(person('ANS'), person('A', 1));
  const later = core.addSon(real, 'ANS', { name: 'سعد' }).data;
  const restored = core.restoreBackup(later, real);
  assert.deepEqual(restored.retiredIds, ['B']);
  assert.equal(core.nextChildId(restored, 'ANS'), 'C');
});

test('sample data: 150 people in 7 generations, and 1000 people', () => {
  for (const size of [150, 1000]) {
    const data = sampleData(size);
    const model = core.buildModel(data);
    assert.equal(data.people.length, size);
    assert.deepEqual(core.validateData(data), []);
    assert.equal(Math.max(...data.people.map((p) => core.pathToRoot(model, p.id).length)), 7);
    assert.ok(data.sample);
  }
});
