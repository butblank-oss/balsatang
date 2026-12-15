/* 발사탕 엔진 — 채점·원료 판정·판정 카드 생성.

   원래 이 로직은 scripts/lib/ 에만 있어서 Node 에서만 돌았다. 어드민이
   브라우저에서 같은 계산을 하려면 옮겨 적어야 했고, 옮겨 적는 순간 두 벌이
   되어 서로 어긋난다 — 예전 어드민이 딱 그렇게 어긋나서 구매 링크를 버렸다.

   그래서 로직을 여기 한 벌만 둔다.
     · 브라우저 : <script src="engine.js"> 로 읽는다
     · Node     : scripts/lib/shared.mjs 가 이 파일을 읽어 그대로 내보낸다

   앞에 dict.js(원료 사전)와 phrases.js(문구 템플릿)가 먼저 와야 한다.

   ⚠ AI 는 점수를 매기지 않는다. 사실만 뽑고 여기 루브릭이 계산한다.
*/
/* 탄수화물 — 건물기준 탄수(%). 낮을수록 좋다. */
function rateCarb(dmCarb) {
  if (dmCarb == null) return null;
  if (dmCarb <= 16) return 5;
  if (dmCarb <= 26) return 4;
  if (dmCarb <= 35) return 3;
  if (dmCarb <= 47) return 2;
  return 1;
}

/* 원료 — 조단백(%)이 기준. 다만 1번 원료가 곡물이면 3점을 넘지 못한다. */
function rateQuality(protein, firstIngrCat) {
  if (protein == null) return null;
  let s = protein >= 32 ? 5 : protein >= 25 ? 4 : protein >= 16 ? 3 : 2;
  if (firstIngrCat === 'grain') s = Math.min(s, 3);
  return s;
}

/* 첨가물 — 주의 성분 개수. 위험 성분이 하나라도 있으면 3점을 넘지 못한다. */
function rateAdditive(cautionN, dangerN) {
  if (cautionN == null) return null;
  let s = cautionN === 0 ? 5 : cautionN <= 2 ? 4 : cautionN <= 4 ? 3 : 2;
  if ((dangerN ?? 0) > 0) s = Math.min(s, 3);
  return s;
}

/* 가성비 — kg당 가격(원). 타입과 무관한 절대 구간.
   구간은 기존 41종의 채점을 최대한 재현하도록 맞췄다(90% 일치). */
function rateValue(pKg) {
  if (pKg == null) return null;
  if (pKg <= 10000) return 5;
  if (pKg <= 16000) return 4;
  if (pKg <= 32000) return 3;
  if (pKg <= 45000) return 2;
  return 1;
}

/* 원료 별점에 쓰는 단백질 — 수분이 많은 사료(화식·습식·생식)는 건식 수준(수분 10%)으로 맞춘다.
   등록성분의 조단백은 봉투 그대로(수분 포함) 값이라, 수분 70%대 화식은 단백질이 10% 안팎으로 적혀
   실제보다 별점이 크게 낮게 나온다. 루브릭 경계(32·25·16%)는 수분 10%대 건식에 맞춘 것이므로
   같은 기준(수분 10%)으로 환산한다. 수분 20% 이하인 건식은 그대로 둔다 — 기존 점수가 움직이지 않는다.
   2026-10-12 대표 결정. 화면·facts.protein 은 라벨 값 그대로 두고 채점에만 쓴다. */
const MOIST_HIGH = 20, MOIST_BASE = 10;
function qualityProtein(protein, moisture) {
  if (protein == null) return null;
  const m = moisture == null || moisture === '' ? null : Number(moisture);
  if (m == null || Number.isNaN(m) || m <= MOIST_HIGH || m >= 100) return Number(protein);
  return Math.round(Number(protein) * (100 - MOIST_BASE) / (100 - m) * 10) / 10;
}

/* 사실(facts)에서 ratings 전체를 계산한다.
   facts = { dmCarb, protein, firstIngrCat, cautionN, dangerN, pKg, moisture? }
   moisture 는 보장성분표(ga.moisture)에서 넘긴다 — 저장하는 사실값이 아니라 채점 보조값이다. */
function rateAll(facts) {
  /* pKg 가 없으면 value 는 null 이 된다. 가격 확보 전에도 나머지 3개는 채점된다. */
  return {
    quality: rateQuality(qualityProtein(facts.protein, facts.moisture), facts.firstIngrCat),
    carb: rateCarb(facts.dmCarb),
    additive: rateAdditive(facts.cautionN, facts.dangerN),
    value: rateValue(facts.pKg)
  };
}

/* 게이트가 쓰는 설명문 — 왜 이 점수인지 사람에게 보여준다. */
const RUBRIC_TEXT = {
  quality: '조단백 32%↑=5, 25%↑=4, 16%↑=3, 그 미만=2. 1번 원료가 곡물이면 최대 3점. 수분 20% 넘는 사료(화식·습식)는 수분 10% 기준으로 환산',
  carb: '건물기준 탄수 16%↓=5, 26%↓=4, 35%↓=3, 47%↓=2, 초과=1',
  additive: '주의 성분 0개=5, 1~2개=4, 3~4개=3, 5개↑=2. 위험 성분 있으면 최대 3점',
  value: 'kg당 1만원↓=5, 1.6만원↓=4, 3.2만원↓=3, 4.5만원↓=2, 초과=1'
};

/* 사실 항목의 필수 키 — 이게 없으면 채점을 검증할 수 없다. */
const REQUIRED_FACT_KEYS = ['dmCarb', 'protein', 'firstIngrCat', 'cautionN', 'dangerN'];

/* 건물기준 탄수 계산 — 100 − (조단백 + 조지방 + 조섬유 + 수분 + 조회분), 수분을 뺀 기준으로 환산.
   2026-10-09 대표 결정: 예전엔 원본 41종(34종이 조회분 미표기)에 맞추느라 조회분을 빼지 않아
   탄수가 조회분만큼(평균 약 9%p) 높게 나왔다. 일반적인 계산(NFE)대로 조회분까지 빼고,
   루브릭 경계도 같은 폭(9%p)만큼 낮춰 별점·총점은 그대로 두었다(DATA-POLICY 4.1).
   조회분이 표기되지 않으면 추측하지 않고 null — 탄수 별점을 매길 수 없어 게이트에서 멈춘다. */
function computeDmCarb(ga = {}) {
  /* 입력칸에서 곧장 넘어오면 값이 문자열이다. 그대로 더하면 "22"+"9"+"5"+"11" 이
     "229511" 로 이어붙어 -257765% 같은 값이 조용히 나온다. 실제로 심사 화면의
     '탄수 채우기' 가 그래서 쓸 수 없는 상태였다. 여기서 한 번 숫자로 만든다. */
  const n = v => (v === '' || v == null ? null : Number(v));
  const protein = n(ga.protein), fat = n(ga.fat), fiber = n(ga.fiber), moisture = n(ga.moisture), ash = n(ga.ash);
  if ([protein, fat, fiber, moisture, ash].some(v => v == null || Number.isNaN(v))) return null;
  const carb = 100 - (protein + fat + fiber + moisture + ash);
  return Math.round((carb / (100 - moisture)) * 1000) / 10;
}

/* 종합 점수 — DATA-POLICY 4. 가중치 합이 1이어야 한다. */
const SCORE_WEIGHT = { quality: 0.45, additive: 0.28, carb: 0.20, value: 0.07 };
function computeScore(ratings) {
  const w = SCORE_WEIGHT;
  const raw = 2 * (w.quality * ratings.quality + w.additive * ratings.additive +
                   w.carb * ratings.carb + w.value * ratings.value);
  return Math.round(raw * 10) / 10;
}

function normalizeIngredient(raw) {
  let s = String(raw ?? '').trim().replace(/\s+/g, ' ');
  if (!s) return null;
  if (DICT.alias[s]) return DICT.alias[s];
  const bare = s.replace(/\s*\([^)]*\)\s*$/, '').trim();   // 끝의 괄호 설명 제거
  if (DICT.alias[bare]) return DICT.alias[bare];
  if (DICT.ingredients[bare]) return bare;
  const noOrganic = bare.replace(/^유기농\s*/, '').trim();
  if (DICT.alias[noOrganic]) return DICT.alias[noOrganic];
  if (DICT.ingredients[noOrganic]) return noOrganic;

  /* 라벨은 원료 앞뒤에 수식어를 붙인다 — '신선한 닭고기', '통 붉은 렌틸콩',
     '건조된 치커리 뿌리'. 사전에 수식어까지 다 넣으면 조합이 끝없이 늘어난다.
     아카나 라벨 40개 중 35개가 이것 때문에 '모름' 으로 떨어졌고, 모름이 많으면
     주의·위험 성분을 셀 수 없어 별점 자체가 안 나온다.
     수식어를 벗겨 다시 찾아본다. 벗겨도 없으면 그대로 모른다고 한다. */
  const STRIP = [
    /^(신선한|신선|생|날|통|건조된|건조|말린|탈수|자연산|자연방목|방목|국내산|수입산|무염|순수)\s+/,
    /\s+(분말|가루|파우더|밀|미트밀|부산물)$/,
    /^(붉은|녹색|노란|흰|검은)\s+/,
    /* 산지 수식어 — 지위픽은 '뉴질랜드 초록입홍합' 처럼 원료마다 붙인다 */
    /^(뉴질랜드|호주|캐나다|미국|노르웨이|프랑스|네덜란드|덴마크|아일랜드|스코틀랜드|아이슬란드|태국|국내|국산)\s*산?\s+/
  ];
  let t = noOrganic;
  for (let i = 0; i < 4 && t; i++) {
    let cut = t;
    for (const re of STRIP) cut = cut.replace(re, ' ').trim();
    cut = cut.replace(/\s+/g, ' ').trim();
    if (cut === t || !cut) break;
    t = cut;
    if (DICT.alias[t]) return DICT.alias[t];
    if (DICT.ingredients[t]) return t;
  }

  /* 띄어쓰기는 라벨마다 다르다 — '닭 지방' 과 '닭지방', '밀크 시슬' 과 '밀크시슬'.
     사전에 두 벌씩 넣는 대신 공백을 지우고 한 번 더 찾는다. */
  const tight = s => s.replace(/\s+/g, '');
  const flat = new Map();
  for (const k of Object.keys(DICT.alias)) flat.set(tight(k), DICT.alias[k]);
  for (const k of Object.keys(DICT.ingredients)) flat.set(tight(k), k);
  for (const cand of [t, noOrganic, bare]) {
    const hit = flat.get(tight(cand));
    if (hit) return hit;
  }
  return s;
}

/* 어느 사료에나 들어가는 영양 보충제류. 하나씩 사전에 넣는 대신 형태로 알아본다.
   모른다고 표시하면 '분류하지 못한 원료' 가 매번 십수 개씩 잡혀 쓸모가 없어진다. */
const PATTERNS = [
  [/비타민|바이오틴|엽산|나이아신|판토텐산|리보플라빈|티아민|피리독신|콜레칼시페롤|토코페롤/, 'vitamin', 'safe', '비타민 보충제'],
  [/미네랄|미량광물|광물질|무기물|아연|셀레늄|망간|코발트|요오드|구리|철분|황산|마그네슘/, 'vitamin', 'safe', '미네랄 보충제'],
  [/인산칼슘|탄산칼슘|석회석|염화칼륨|염화콜린|제올라이트|제올라이트|규조토/, 'other', 'safe', '칼슘·전해질 보충 원료'],
  [/메치오닌|메티오닌|라이신|트레오닌|트립토판|아르기닌|카르니틴|타우린|타이로신|티로신/, 'other', 'safe', '아미노산 보충제'],
  [/프로바이오|바실러스|락토바실러스|Bacillus|Lactobacillus|효소|프로테아제/i, 'probiotic', 'safe', '유익균·소화효소'],
  [/추출물|분말$|믹스$/, 'herb', 'safe', '보조 원료'],
];

function lookupIngredient(raw) {
  const name = normalizeIngredient(raw);
  if (!name) return null;
  let hit = DICT.ingredients[name];
  if (!hit) {
    for (const [re, cat, safe, desc] of PATTERNS) {
      if (re.test(name)) { hit = { cat, safe, basis: null, desc, warn: null, allergen: false }; break; }
    }
  }
  return {
    name: String(raw).trim(),
    cat: hit?.cat ?? 'other',
    safe: hit?.safe ?? 'unknown',      /* 사전에 없으면 모른다고 한다. 안전하다고 하지 않는다 */
    basis: hit?.basis ?? null,
    desc: hit?.desc ?? null,
    warn: hit?.warn ?? null,
    allergen: hit?.allergen ?? false,
    known: !!hit,
    func: DICT.functional[name] ?? null
  };
}

/* '옥수수이에요' 처럼 어색하게 붙는 걸 막는다. 받침이 있으면 이에요, 없으면 예요. */
function iyeyo(word) {
  const last = String(word ?? '').trim().slice(-1);
  const code = last.charCodeAt(0);
  if (code >= 0xAC00 && code <= 0xD7A3) {
    return (code - 0xAC00) % 28 ? `${word}이에요` : `${word}예요`;
  }
  return `${word}이에요`;   /* 영문·숫자로 끝나면 읽는 대로 이에요 */
}

/* ── 영양 프로파일 ─────────────────────────────────────── */
function deriveNutrient(ga = {}, opts = {}) {
  const num = v => (v == null || v === '' ? null : Number(v));
  /* 건물기준(DM) 값만 공개된 처방식 — 힐스 한국 공식은 봉투 기준 등록성분 없이 수분을 뺀
     평균값(단백질·지방·탄수화물·조섬유)만 싣는다. 수분·조회분이 없으니 봉투 기준으로
     되돌릴 수 없고, 되돌리려고 수분을 짐작하면 없는 값을 만드는 것이 된다(2026-10-12 대표 결정:
     건물기준 값을 그대로 싣고 기준을 밝힌다). 그래서 기준(basis)을 함께 넘기고, 화면은
     basis 가 'dm' 이면 '건물기준' 이라고 적는다. 탄수는 제조사가 밝힌 값을 그대로 쓴다. */
  const dm = opts.gaDm;
  if (!ga?.protein && dm && typeof dm === 'object') {
    return {
      protein: num(dm.protein), fat: num(dm.fat), fiber: num(dm.fiber),
      moisture: null, ash: null, carb: null, dmCarb: num(dm.carb),
      meat: opts.meatRatio ?? null,
      calKg: num(ga?.kcalPerKg ?? ga?.calKg),
      src: opts.src ?? 'label',
      basis: 'dm'
    };
  }
  const protein = num(ga.protein), fat = num(ga.fat), fiber = num(ga.fiber);
  const ash = num(ga.ash), moisture = num(ga.moisture);
  let carb = null, dmCarb = null;
  if ([protein, fat, fiber, moisture, ash].every(v => v != null)) {
    carb = Math.round((100 - (protein + fat + fiber + moisture + ash)) * 10) / 10;
    dmCarb = computeDmCarb({ protein, fat, fiber, moisture, ash });
  }
  return {
    protein, fat, fiber, moisture, ash, carb, dmCarb,
    meat: opts.meatRatio ?? null,
    /* 들어올 때는 kcalPerKg(등록 폼·라벨 판독), 저장된 뒤에는 calKg 다.
       calKg 를 안 보면 어드민에서 조단백만 고쳐도 칼로리가 통째로 날아간다 —
       그 값으로 급여량을 계산하므로 상세 화면의 '하루 몇 g' 이 조용히 사라진다. */
    calKg: num(ga.kcalPerKg ?? ga.calKg),
    src: opts.src ?? 'label'
  };
}

/* ── 원료 목록 ─────────────────────────────────────────── */
/* 상위 5개를 주원료(main)로 본다. 사료 표기는 함량 많은 순이라 앞쪽이 실제 구성을 좌우한다. */
function deriveIngredients(list = []) {
  return list.map((raw, i) => {
    const info = lookupIngredient(raw);
    return {
      rank: i + 1, main: i < 5, name: info.name,
      cat: info.cat, safe: info.safe, basis: info.basis,
      desc: info.desc, warn: info.warn, allergen: info.allergen
    };
  });
}

function deriveDist(ingr = []) {
  const d = { safe: 0, caution: 0, danger: 0, unknown: 0, total: ingr.length };
  for (const i of ingr) d[i.safe === 'unknown' ? 'unknown' : i.safe]++;
  return d;
}

/* ── 기능성 원료 ───────────────────────────────────────── */
function deriveFuncIngr(list = []) {
  const out = {};
  for (const raw of list) {
    const info = lookupIngredient(raw);
    if (!info.func) continue;
    const { key, ev } = info.func;
    (out[key] ??= []);
    if (out[key].some(x => x.n === info.name)) continue;
    out[key].push({ n: info.name, note: null, ev });
  }
  return out;
}

const FUNC_LABEL = {
  eye_tear: '눈물·피모', joint: '관절', digestive: '소화·장', immune: '면역·활력',
  heart: '심장', kidney: '신장', liver: '간', weight: '체중 관리',
  skin: '피부·피모', dental: '치아'
};

/* ── 판정 카드 ─────────────────────────────────────────── */
/* 기존 41종이 쓰던 category 를 그대로 쓴다: ingredient_quality, carb_level,
   additive_safety, nutrition_balance, price_value, functional_benefit */
function deriveVerdict({ nutrient, ingr, dist, funcIngr, price, facts }) {
  const pos = [], cau = [], dan = [];
  const pct = v => `${Number(v).toFixed(1).replace(/\.0$/, '')}%`;

  /* 1번 원료 — 무엇으로 만든 사료인지가 가장 먼저 보여야 한다 */
  const first = ingr[0];
  if (first) {
    if (first.cat === 'meat' || first.cat === 'fish' || first.cat === 'organ') {
      pos.push({ icon: '🥩', category: 'ingredient_quality',
        title: first.cat === 'fish' ? '첫 번째 원료가 생선이에요' : '첫 번째 원료가 고기예요',
        body: `원재료 표기 맨 앞이 ${iyeyo(first.name)}. 함량이 가장 많다는 뜻이에요.` });
    } else if (first.cat === 'grain' || first.cat === 'legume') {
      cau.push({ icon: '🌾', category: 'ingredient_quality',
        title: '첫 번째 원료가 고기가 아니에요',
        body: `맨 앞이 ${iyeyo(first.name)}. 고기보다 ${first.cat === 'grain' ? '곡물' : '콩류'}로 더 많이 채웠다는 뜻이에요.` });
    }
  }

  /* 상위 5개 중 동물성 비중 */
  const top = ingr.filter(i => i.main);
  const animal = top.filter(i => ['meat', 'fish', 'organ'].includes(i.cat)).length;
  if (top.length >= 3 && animal >= 3) {
    pos.push({ icon: '💪', category: 'ingredient_quality',
      title: '주원료 대부분이 동물성이에요',
      body: `상위 ${top.length}개 중 ${animal}개가 고기·생선이에요.` });
  }

  /* 출처가 불투명한 원료.
     고기인데 어떤 동물인지 안 밝힌 건 위험으로, 곡물·식물성 충전재의 품목 미표기는
     주의로 나눈다. 둘을 같은 무게로 다루면 경고가 무뎌진다. */
  const opaqueMeat = ingr.filter(i => ['meat', 'fish', 'organ'].includes(i.cat) && i.safe === 'danger');
  if (opaqueMeat.length) {
    dan.push({ icon: '🚨', category: 'ingredient_quality',
      title: '출처가 불투명한 고기 원료가 있어요',
      body: `${opaqueMeat.map(v => v.name).join(', ')} — 어떤 동물의 어느 부위인지 표기되지 않았어요.` });
  }
  const opaquePlant = ingr.filter(i => i.warn === '원료 추적 불가' && !opaqueMeat.includes(i));
  if (opaquePlant.length) {
    cau.push({ icon: '🔍', category: 'ingredient_quality',
      title: '품목이 밝혀지지 않은 원료가 있어요',
      body: `${opaquePlant.map(v => v.name).join(', ')} — 어떤 곡물·식물인지 표기되지 않아 알러지 원인을 추적하기 어려워요.` });
  }

  /* 탄수화물 */
  const c = nutrient.dmCarb;
  if (c != null) {
    if (c <= 16) pos.push({ icon: '📉', category: 'carb_level',
      title: `탄수화물이 낮아요 (${pct(c)} 추정)`, body: '건물기준 16% 이하로 낮은 편이에요.' });
    else if (c <= 26) pos.push({ icon: '📊', category: 'carb_level',
      title: `탄수화물이 적당해요 (${pct(c)} 추정)`, body: '건물기준 16~26% 수준이에요.' });
    else if (c <= 35) cau.push({ icon: '📊', category: 'carb_level',
      title: `탄수화물이 조금 높아요 (${pct(c)} 추정)`, body: '건물기준 26~35% 수준이에요.' });
    else if (c <= 47) cau.push({ icon: '📊', category: 'carb_level',
      title: `탄수화물이 높아요 (${pct(c)} 추정)`, body: '건물기준 35~47% 수준이에요. 체중 관리가 필요한 아이는 주의하세요.' });
    else cau.push({ icon: '⚠️', category: 'carb_level',
      title: `탄수화물이 매우 높아요 (${pct(c)} 추정)`, body: '건물기준 47%를 넘어요. 곡물 비중이 큰 사료예요.' });
  }

  /* 단백질 */
  const pr = nutrient.protein;
  if (pr != null) {
    if (pr >= 32) pos.push({ icon: '🍖', category: 'nutrition_balance',
      title: `조단백이 높아요 (${pct(pr)})`, body: '프리미엄 사료 기준(28% 이상)을 넘어요.' });
    else if (pr < 18) cau.push({ icon: '🍖', category: 'nutrition_balance',
      title: `조단백이 낮아요 (${pct(pr)})`, body: 'AAFCO 성견 권장 최소치(18%)에 못 미쳐요.' });
  }

  /* 첨가물 */
  /* 출처 불투명한 고기는 위에서 따로 말했다. 여기서는 첨가물 쪽만 센다 —
     같은 원료로 카드를 두 장 만들면 실제보다 위험해 보인다. */
  const dangerIngr = ingr.filter(i => i.safe === 'danger' && !opaqueMeat.includes(i));
  if (dangerIngr.length) {
    dan.push({ icon: '☠️', category: 'additive_safety',
      title: `위험 성분 ${dangerIngr.length}개 포함`,
      body: `${dangerIngr.map(i => i.name).join(', ')} — 장기 급여 시 위험이 보고된 성분이에요.` });
  }
  const cautionN = facts?.cautionN ?? dist.caution;
  if (cautionN === 0 && !dangerIngr.length) {
    pos.push({ icon: '✅', category: 'additive_safety',
      title: '주의 성분이 없어요', body: '충전재·불명확한 첨가물이 확인되지 않았어요.' });
  } else if (cautionN >= 5) {
    cau.push({ icon: '⚡', category: 'additive_safety',
      title: `주의 성분 ${cautionN}개 포함`,
      body: '곡물 충전재·향미제 등 주의해서 볼 원료가 많은 편이에요.' });
  }

  /* 가성비 */
  const pKg = price?.pKg;
  if (pKg != null) {
    const man = Math.round(pKg / 100) / 100;
    if (pKg <= 10000) pos.push({ icon: '💰', category: 'price_value',
      title: `가성비가 좋아요 (kg당 ${pKg.toLocaleString('ko-KR')}원)`, body: 'kg당 1만원 이하예요.' });
    else if (pKg > 45000) cau.push({ icon: '💸', category: 'price_value',
      title: `가격이 높아요 (kg당 ${man}만원)`, body: 'kg당 4.5만원을 넘어요.' });
  }

  /* 기능성 */
  for (const [k, arr] of Object.entries(funcIngr)) {
    const proven = arr.filter(x => x.ev === 'proven');
    if (!proven.length) continue;
    pos.push({ icon: '🌿', category: 'functional_benefit',
      title: `${FUNC_LABEL[k] ?? k}에 도움되는 원료가 있어요`,
      body: `${proven.map(x => x.n).join(', ')} — 근거가 확인된 원료예요.` });
  }

  /* 모르는 원료가 많으면 그대로 말한다 */
  if (dist.unknown >= 3) {
    cau.push({ icon: '❓', category: 'ingredient_quality',
      title: `분류하지 못한 원료 ${dist.unknown}개`,
      body: '사전에 없는 원료라 안전성을 판단하지 않았어요.' });
  }
  return { pos, cau, dan };
}

/* ── 이런 아이에게 어떨까요 ────────────────────────────── */
function deriveFit({ nutrient, ingr, dist, funcIngr }) {
  const fit = [], cau = [];
  const has = k => (funcIngr[k] ?? []).length > 0;
  const c = nutrient.dmCarb, fatV = nutrient.fat, pr = nutrient.protein;

  if (has('eye_tear')) fit.push({ concernType: 'eye_tear', label: '눈물·피부에 도움되는 원료가 들어있어요' });
  if (has('joint')) fit.push({ concernType: 'joint', label: '관절에 도움되는 원료가 들어있어요' });
  if (has('digestive')) fit.push({ concernType: 'digestive', label: '소화하기 좋은 원료 구성이에요' });
  if (has('immune')) fit.push({ concernType: 'immune', label: '면역에 도움되는 원료가 들어있어요' });
  if (has('kidney')) fit.push({ concernType: 'kidney', label: '신장 케어에 쓰이는 원료가 들어있어요' });
  if (has('liver')) fit.push({ concernType: 'liver', label: '간 건강에 쓰이는 원료가 들어있어요' });

  if (c != null && c <= 21 && dist.danger === 0)
    fit.push({ concernType: 'healthy', label: '탄수화물이 낮고 위험 성분이 없어요' });
  if (pr != null && pr >= 28)
    fit.push({ concernType: 'post_surgery', label: '단백질이 높아 회복기에 도움이 될 수 있어요' });

  if (c != null && c > 35)
    cau.push({ concernType: 'weight', label: '탄수화물이 높아 체중 관리가 필요한 아이는 주의가 필요해요' });
  else if (fatV != null && fatV >= 18)
    cau.push({ concernType: 'weight', label: '지방이 높아 체중 관리가 필요한 아이는 주의가 필요해요' });

  const allergens = ingr.filter(i => i.allergen);
  if (allergens.length)
    cau.push({ concernType: 'allergy',
      label: `${allergens.slice(0, 3).map(i => i.name).join('·')} 같은 알러지 유발 가능 원료가 있어요` });

  if (dist.danger > 0)
    cau.push({ concernType: 'healthy', label: '위험 성분이 있어 장기 급여는 권하지 않아요' });

  const salt = ingr.some(i => i.name.includes('소금') || i.name.includes('염'));
  if (salt && pr != null && pr >= 30)
    cau.push({ concernType: 'kidney', label: '단백질과 나트륨이 있어 신장이 약한 아이는 상담이 필요해요' });

  return { fit, fitCaution: cau };
}

/* ── 한 번에 ───────────────────────────────────────────── */
function deriveDetail({ ga, gaDm, ingredients, facts, price, weightOptions, rxInfo,
                       kcalPerKg, meatRatio, prices }) {
  /* 라벨에 칼로리가 적혀 있으면 그 값을 쓴다. 없을 때만 화면이 영양성분으로 추정하는데,
     지방이 높은 사료일수록 추정이 벌어져 급여량이 그만큼 어긋난다. */
  const nutrient = deriveNutrient({ ...(ga ?? {}), kcalPerKg: kcalPerKg ?? ga?.kcalPerKg ?? null },
                                  { meatRatio: meatRatio ?? null, gaDm: gaDm ?? null });
  const ingr = deriveIngredients(ingredients ?? []);
  const dist = deriveDist(ingr);
  const funcIngr = deriveFuncIngr(ingredients ?? []);
  const verdict = deriveVerdict({ nutrient, ingr, dist, funcIngr, price, facts });
  const { fit, fitCaution } = deriveFit({ nutrient, ingr, dist, funcIngr });

  const opts = (weightOptions ?? (price?.wgOptions ?? []))
    .slice().sort((a, b) => a - b)
    .map(g => ({ g, label: g >= 1000 ? `${Math.round(g / 100) / 10}kg` : `${g}g` }));

  return {
    rxInfo: rxInfo ?? null,
    weightOpts: opts,
    verdict, nutrient, ingr, funcIngr, dist,
    fit, fitCaution,
    /* 용량별 가격을 받았으면 그걸 쓴다. 없으면 대표 가격 한 줄로 대신한다 —
       예전엔 무조건 한 줄이라 1kg·6kg 을 같이 파는 사료도 하나만 보였다. */
    prices: (prices?.length)
      ? prices.map(x => ({ wg: x.wg, shop: x.shop ?? price?.shop ?? 'coupang',
          price: x.price, pKg: x.pKg ?? Math.round(x.price / x.wg * 1000),
          url: x.url ?? null, avail: true }))
      : price?.p > 0
        ? [{ wg: price.wg, shop: price.shop, price: price.p, pKg: price.pKg,
             url: price.buyUrl ?? null, avail: true }]
        : [],
    recall: null
  };
}

/* ── 문구 채우기 ───────────────────────────────────────
   템플릿의 {중괄호}를 그 사료의 값으로 바꾼다. 값이 없으면 중괄호를 지운다 —
   화면에 '{dmCarb}' 가 그대로 나오면 안 된다. */
function fillPhrase(tpl, vars = {}) {
  return String(tpl ?? '').replace(/\{(\w+)\}/g, (_, k) => {
    const v = vars[k];
    return v == null || v === '' ? '' : String(v);
  }).replace(/\s{2,}/g, ' ').trim()
    /* '{items} — 설명' 에서 값이 비면 대시만 남는다 */
    .replace(/^—\s*/, '');
}

/* 사료 하나에서 문구에 쓸 값을 뽑는다.
   기능성 원료는 그 사료에 실제로 든 이름을 쓴다 — 템플릿에 '초록입홍합' 같은 예시를
   박아 두었더니, 초록입홍합이 없는 사료에도 그대로 찍혔다. */
function phraseVars({ nutrient = {}, ingr = [], price = {}, funcIngr = {} } = {}) {
  const pct = v => (v == null ? null : `${v}%`);
  const allergens = ingr.filter(i => i.allergen).map(i => i.name);
  const funcNames = k => {
    const names = (funcIngr?.[k] ?? []).map(x => x.n);
    return names.length ? names.slice(0, 3).join('·') : null;
  };
  return {
    eyeIngr: funcNames('eye_tear'), jointIngr: funcNames('joint'),
    gutIngr: funcNames('digestive'), immuneIngr: funcNames('immune'),
    protein: pct(nutrient.protein), fat: pct(nutrient.fat), fiber: pct(nutrient.fiber),
    moisture: pct(nutrient.moisture), dmCarb: pct(nutrient.dmCarb), meat: pct(nutrient.meat),
    first: ingr[0]?.name ?? null,
    allergens: allergens.length ? allergens.slice(0, 3).join('·') : null,
    items: null,
    pKg: price.pKg != null ? price.pKg.toLocaleString('ko-KR') : null,
    price: price.p != null ? price.p.toLocaleString('ko-KR') : null
  };
}


/* ── 기능성 근거 강도 ───────────────────────────────────
   태그가 붙었다/안 붙었다만으로는 변별력이 없다. eye_tear 는 43종 중 32종에 붙는데
   근거가 대부분 생선·어유(오메가3)라 프리미엄 사료 대부분이 해당한다.
   근거 원료의 개수와 등급으로 강도를 매겨 정렬과 표시에 쓴다.
     강도 = proven 원료 × 2 + possible 원료 × 1 */
const EV_WEIGHT = { proven: 2, possible: 1 };
function strengthOf(list) {
  return (list || []).reduce((s, i) => s + (EV_WEIGHT[i.ev] ?? 1), 0);
}
function strengthMap(funcIngr) {
  if (!funcIngr) return undefined;
  const out = {};
  for (const [k, v] of Object.entries(funcIngr)) { const n = strengthOf(v); if (n > 0) out[k] = n; }
  return out;
}

/* ── 스테이징 한 건 → 발행용 사료 레코드 ────────────────
   scripts/merge-approved.mjs 가 하던 일을 여기로 옮겼다. 심사 화면이 브라우저에서
   그대로 발행할 수 있어야 하기 때문이다. 점수는 제출값이 아니라 항상 공식으로
   다시 계산한다 — 사람이든 AI 든 점수를 직접 써넣는 경로는 없다. */
function publishRecord(item, uuid, now) {
  const p = item.proposed;
  const detail = (p.ga || p.gaDm || p.ingredients)
    ? deriveDetail({
        ga: p.ga, gaDm: p.gaDm ?? null, ingredients: p.ingredients, facts: p.facts,
        price: p.price, weightOptions: p.price?.wgOptions, rxInfo: p.rxInfo ?? null,
        /* 등록 폼이 라벨에서 받아 온 값들. 여기서 안 넘기면 발행할 때 조용히 사라진다. */
        kcalPerKg: p.kcalPerKg ?? null, meatRatio: p.meatRatio ?? null, prices: p.prices ?? null
      })
    : null;
  const food = {
    id: uuid,
    brand: p.brand, brandSlug: p.brandSlug, country: p.country, name: p.name,
    /* rxFor 는 처방식이 어떤 상태용인지(용도 키 배열). 제조사 공식 문장을 근거로 받는다 —
       우리가 효능을 새로 쓰지 않는다. 같은 자리가 scripts/merge-approved.mjs 에도 있어
       둘 다 넘겨야 한다. 한쪽만 고치면 그 경로로 발행할 때 조용히 사라진다. */
    type: p.type, rx: p.rx, rxFor: p.rxFor ?? null, ages: p.ages, sizes: p.sizes,
    thumb: p.thumb ?? null, ico: p.ico ?? 'dog',
    score: computeScore(p.ratings),
    ratings: p.ratings, func: p.func, warnN: p.warnN ?? 0,
    concerns: p.concerns, price: p.price,
    funcStrength: strengthMap(p.funcIngr ?? detail?.funcIngr),
    specOrigin: p.specOrigin,
    status: 'published',
    srcState: 'sourced',
    src: {
      sources: item.sources,
      evidence: item.evidence,
      audit: { verdict: item.audit?.verdict ?? null, model: item.audit?.auditor?.model ?? null },
      stagingId: item.stagingId,
      publishedAt: now
    }
  };
  if (food.funcStrength === undefined) delete food.funcStrength;
  return { food, detail };
}

globalThis.ENGINE = {
  normalizeIngredient, lookupIngredient,
  rateCarb, rateQuality, rateAdditive, rateValue, rateAll, qualityProtein, computeDmCarb,
  computeScore, SCORE_WEIGHT, RUBRIC_TEXT, REQUIRED_FACT_KEYS,
  deriveNutrient, deriveIngredients, deriveDist, deriveFuncIngr,
  deriveVerdict, deriveFit, deriveDetail,
  fillPhrase, phraseVars, iyeyo, FUNC_LABEL,
  strengthOf, strengthMap, publishRecord
};
