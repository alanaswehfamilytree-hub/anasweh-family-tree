// Generates the original SVG ornaments and the sample data. Run once with: node tests/make-assets.mjs
// It refuses to touch data/family.json once that file holds real (non-sample) data.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { sampleData } from './sample.mjs';
import { serialize } from '../js/core.js';

const root = new URL('../', import.meta.url);
const save = (path, text) => writeFileSync(new URL(path, root), `${text.trim()}\n`, 'utf8');
const starPoints = (radius, centre) => Array.from({ length: 7 }, (_, i) => {
  const angle = ((-90 + (360 / 7) * i * 3) * Math.PI) / 180;
  return `${(centre + radius * Math.cos(angle)).toFixed(2)},${(centre + radius * Math.sin(angle)).toFixed(2)}`;
}).join(' ');

save('img/star.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="200" height="200"><g fill="none" stroke="#b48a35" stroke-linejoin="round"><polygon points="${starPoints(94, 100)}" stroke-width="1.6"/><circle cx="100" cy="100" r="97" stroke-width=".7"/></g></svg>`);
save('img/icon.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="#12483a"/><polygon points="${starPoints(13, 16)}" fill="#e3c27a"/></svg>`);
save('img/search.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#12483a" stroke-width="2.4" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21"/></svg>');
save('img/band.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="52" height="26" viewBox="0 0 52 26"><g fill="none" stroke="#e3c27a" stroke-width="1.2"><path d="M0 1.5h52M0 24.5h52" stroke="#b48a35"/><rect x="19.5" y="6.5" width="13" height="13"/><rect x="19.5" y="6.5" width="13" height="13" transform="rotate(45 26 13)"/><path d="M35.2 13 43.6 5 52 13l-8.4 8zM16.8 13 8.4 5 0 13l8.4 8z" stroke="#b48a35"/></g><circle cx="26" cy="13" r="2.6" fill="#e3c27a"/><circle cx="43.6" cy="13" r="1.6" fill="#b48a35"/><circle cx="8.4" cy="13" r="1.6" fill="#b48a35"/></svg>');

const dataFile = new URL('data/family.json', root);
if (existsSync(dataFile) && !JSON.parse(readFileSync(dataFile, 'utf8')).sample) console.log('data/family.json holds real data: left untouched');
else save('data/family.json', serialize(sampleData(150)));
