#!/usr/bin/env node
/* 발행된 사료의 판정 카드·주의성분 수를 원본 칸에 맞춰 다시 맞춘다.

     node scripts/refresh-cards.mjs --dry   무엇이 바뀔지만 본다
     node scripts/refresh-cards.mjs         data.js 에 반영한다

   무엇을 보는지는 scripts/lib/card-sync.mjs 에 있다. 기계가 정답을 알 수 없는 것
   (예: 기능성 원료가 없는데 기능성 카드가 붙은 경우)은 고치지 않고 알리기만 한다. */
import { readFile, writeFile } from 'node:fs/promises';
import { findStale, parseData, writeData } from './lib/card-sync.mjs';

const DATA_JS = 'data.js';
const DRY = process.argv.includes('--dry');

const src = await readFile(DATA_JS, 'utf-8');
const data = parseData(src);
const stale = findStale(data.FOODS_ALL, data.DETAIL);

let fixed = 0;
for (const s of stale) {
  console.log(`${s.fix ? '고침' : '확인 필요'} · ${s.at} — ${s.what}`);
  if (s.fix && !DRY) { s.fix(); fixed++; }
}
if (!stale.length) console.log('어긋난 곳이 없습니다.');
if (!DRY && fixed) {
  await writeFile(DATA_JS, writeData(src, data));
  console.log(`\n${fixed}곳을 data.js 에 반영했습니다.`);
}
if (stale.some(s => !s.fix)) process.exitCode = 1;
