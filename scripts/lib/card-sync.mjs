/* 발행된 사료에서 '다른 칸을 그대로 옮겨 적은 값'이 원본과 어긋났는지 찾는다.

   판정 카드와 '주의성분 N종'은 다른 칸(가격·기능성 원료·원재료 목록)에서 만들어지는데,
   만든 뒤에 원본만 바뀌면 화면에 옛 값이 그대로 남는다. 실제로 있었던 일:
     · 가격을 고쳤는데 가성비 카드 제목은 옛 kg당 가격 그대로였다
     · 관절 카드 본문에 템플릿 예시('초록입홍합')가 박혀, 초록입홍합이 없는 사료에도 찍혔다
     · 원재료에 '주의' 소금이 있는데 '주의성분 0종'으로 나갔다

   한 벌의 규칙으로 verify-data(검사)와 refresh-cards(고침)가 같이 쓴다.
   고칠 수 있는 건 fix 를 달고, 사람이 봐야 하는 건 fix 없이 내보낸다. */
import { ENGINE, PHRASES } from './shared.mjs';

const won = n => n.toLocaleString('ko-KR');
const FUNC_TPL = Object.fromEntries(
  (PHRASES.verdict ?? []).filter(t => t.id.startsWith('func_')).map(t => [t.id, t]));
const FUNC_VAR = { func_eye: 'eyeIngr', func_joint: 'jointIngr', func_gut: 'gutIngr', func_immune: 'immuneIngr' };

export function findStale(FOODS_ALL, DETAIL) {
  const out = [];
  for (const f of FOODS_ALL) {
    const d = DETAIL[f.id];
    if (!d) continue;
    const at = `${f.brand} ${f.name}`;

    /* 1. 주의성분 수 = 원재료 목록의 주의 + 위험 */
    if (Array.isArray(d.ingr) && d.ingr.length) {
      const want = d.ingr.filter(i => i.safe === 'caution' || i.safe === 'danger').length;
      if ((f.warnN ?? 0) !== want) out.push({ at, what: `주의성분 ${f.warnN ?? 0}종 → 원재료 기준 ${want}종`,
        fix: () => { f.warnN = want; } });
    }

    const v = d.verdict;
    if (!v) continue;
    const pKg = f.price?.pKg;
    for (const kind of ['pos', 'cau', 'dan']) {
      for (const c of v[kind] ?? []) {
        /* 2. 가성비 카드의 kg당 가격 = 지금 가격 */
        if (c.category === 'price_value' && pKg != null) {
          const good = c.title.match(/^가성비가 좋아요 \(kg당 ([\d,]+)원\)$/);
          const high = c.title.match(/^가격이 높아요 \(kg당 ([\d.]+)만원\)$/);
          if (good && good[1] !== won(pKg)) {
            out.push({ at, what: `가성비 카드 kg당 ${good[1]}원 → ${won(pKg)}원`,
              fix: pKg <= 10000 ? () => { c.title = `가성비가 좋아요 (kg당 ${won(pKg)}원)`; } : null });
          }
          const man = String(Math.round(pKg / 100) / 100);
          if (high && high[1] !== man) {
            out.push({ at, what: `가격 카드 kg당 ${high[1]}만원 → ${man}만원`,
              fix: pKg > 45000 ? () => { c.title = `가격이 높아요 (kg당 ${man}만원)`; } : null });
          }
        }
        /* 3. 템플릿으로 고른 기능성 카드 본문 = 그 사료의 기능성 원료 */
        const tpl = FUNC_TPL[c.category];
        if (tpl) {
          const vars = ENGINE.phraseVars({ nutrient: d.nutrient, ingr: d.ingr, price: f.price, funcIngr: d.funcIngr });
          const body = ENGINE.fillPhrase(tpl.body, vars);
          if (!vars[FUNC_VAR[c.category]]) out.push({ at, what: `${tpl.title} 카드가 있는데 해당 기능성 원료가 없음`, fix: null });
          else if (c.body !== body) out.push({ at, what: `${tpl.title} 본문 "${c.body}" → "${body}"`,
            fix: () => { c.body = body; } });
        }
      }
    }
  }
  return out;
}

/* data.js 에서 FOODS_ALL·DETAIL 을 꺼내고, 고친 뒤 같은 자리에 다시 넣는다 */
export function parseData(src) {
  const fm = src.match(/const FOODS_ALL\s*=\s*(\[[\s\S]*?\]);\n/);
  const dm = src.match(/const DETAIL\s*=\s*(\{[\s\S]*?\});\s*\n/);
  return { FOODS_ALL: JSON.parse(fm[1]), DETAIL: JSON.parse(dm[1]), fm, dm };
}
export function writeData(src, { FOODS_ALL, DETAIL, fm, dm }) {
  return src.replace(fm[1], () => JSON.stringify(FOODS_ALL)).replace(dm[1], () => JSON.stringify(DETAIL));
}
