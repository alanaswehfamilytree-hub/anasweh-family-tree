// Generates the original SVG icons and the sample data. Run once with: node tests/make-assets.mjs
// It refuses to touch data/family.json once that file holds real (non-sample) data.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { sampleData } from './sample.mjs';
import { serialize } from '../js/core.js';
import { starPath } from '../js/ornament.js';

const root = new URL('../', import.meta.url);
const save = (path, text) => writeFileSync(new URL(path, root), `${text.trim()}\n`, 'utf8');
const star = (outer, inner) => starPath(outer, inner, 7);

save('img/icon.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="#150c38"/><path d="${star(13.5, 4.8)}" transform="translate(16 16.5)" fill="#e9cb87"/></svg>`);
save('img/search.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#f3dca4" stroke-width="2.2"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21"/></svg>');

const dataFile = new URL('data/family.json', root);
if (existsSync(dataFile) && !JSON.parse(readFileSync(dataFile, 'utf8')).sample) console.log('data/family.json holds real data: left untouched');
else save('data/family.json', serialize(sampleData(150)));
