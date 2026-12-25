// Fake people for layout tests. Every lineage ends with "الابن التجريبي ... بن الجد التجريبي",
// so nobody can mistake it for a real one.
import { nextChildId } from '../js/core.js';

const NAMES = ['أحمد', 'محمد أمين', 'عبد الرحمن', 'إبراهيم خليل', 'حمزة', 'مصطفى', 'عبد الله نور الدين', 'يحيى', 'أسامة',
  'محمد صلاح الدين', 'طلحة', 'عبد الكريم', 'آدم', 'مؤيد', 'رائد', 'محمد ضياء الدين عبد الحميد', 'عيسى', 'هاني',
  'عبد العزيز سيف الإسلام', 'مرتضى', 'قتيبة', 'علاء الدين', 'لؤي', 'عبد المطلب', 'موسى', 'أحمد شمس الدين', 'عبيدة'];
const SONS = ['الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس'];

export function sampleData(total, generations = 7) {
  let seed = 7;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const data = { schema: 1, sample: true, people: [{ id: 'ANS', fatherId: null, name: 'الجد التجريبي', order: 1 }], retiredIds: [] };
  const depth = new Map([['ANS', 1]]);
  const sons = new Map();
  let used = 0;
  const add = (fatherId, name) => {
    const id = nextChildId(data, fatherId);
    sons.set(fatherId, (sons.get(fatherId) || 0) + 1);
    data.people.push({ id, fatherId, name, order: sons.get(fatherId) });
    depth.set(id, depth.get(fatherId) + 1);
    return id;
  };
  const pickName = () => { used += 1; return NAMES[(used * 5 + Math.floor(random() * 3)) % NAMES.length]; };

  SONS.forEach((n) => add('ANS', `الابن التجريبي ${n}`));
  // One line all the way down guarantees the requested number of generations.
  let last = 'A';
  while (depth.get(last) < generations) last = add(last, pickName());
  const maxSons = total > 400 ? 7 : 4;
  while (data.people.length < total) {
    const father = data.people[1 + Math.floor(random() * (data.people.length - 1))];
    if (depth.get(father.id) < generations && (sons.get(father.id) || 0) < maxSons) add(father.id, pickName());
  }
  Object.assign(data.people[1], { birthYear: 1901, deathYear: 1975, job: 'مزارع (مثال)', bio: 'نبذة تجريبية قصيرة لاختبار شكل البطاقة، وليست عن شخص حقيقي.' });
  return data;
}
