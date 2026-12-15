/* 발사탕 — 화면 로직.

   데이터(data.js)와 계산은 그대로 두고 UI 만 새 디자인으로 옮긴 것이다.

   ⚠ 제품 종합 점수(f.score)는 화면에 렌더링하지 않는다.
     정렬·추천 가중치로만 쓴다. 별점(f.ratings)은 사람이 판단하는 재료라 남긴다.
     이유는 docs/DATA-POLICY 와 디자인 핸드오프 NOTES.md 참고.

   ⚠ 처방식(f.rx)은 별점도 보여주지 않는다.
     질환 때문에 일부러 단백질을 낮추거나 탄수화물을 높인 사료가 많아서, 일반 기준으로
     별점을 매기면 수의사가 처방한 사료가 '나쁜 사료' 로 보인다. 점수·별점은 데이터에
     그대로 두고 화면에서만 가린다 — 엔진(engine/)은 건드리지 않는다.
     가리는 자리는 네 곳이다: ratingCards(별점), compareCases·renderCompare(우열 판정),
     renderResult(맞춤 추천 후보), searchResults(추천순 맨 뒤).
*/

/* ═══ 짧은 도우미 ═══ */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const won = n => Math.round(n).toLocaleString('ko-KR');
const gLabel = g => g >= 1000 ? (Math.round(g / 100) / 10) + 'kg' : g + 'g';
const icon = (k, size = 20, cls = '') =>
  `<span class="i ${cls}" style="width:${size}px;height:${size}px"><svg viewBox="0 0 24 24">${ICONS[k] || ''}</svg></span>`;

/* 받침에 따라 조사를 고른다. '오리젠은/램은' 처럼 어색해지는 걸 막는다. */
function josa(word, withJong, withoutJong) {
  const ch = String(word ?? '').trim().slice(-1).charCodeAt(0);
  const has = ch >= 0xAC00 && ch <= 0xD7A3 ? (ch - 0xAC00) % 28 !== 0 : true;
  return has ? withJong : withoutJong;
}

/* ═══ 사료 상태 ═══
   세 가지를 확실히 구분한다. 배지를 숨기면 '확인했고 없음' 과 '아직 확인 안 함' 이 섞인다. */
function analysisState(f) {
  const d = DETAIL[f.id];
  return (d && (d.ingr || []).length) ? 'analyzed' : 'pending';
}
function cautionState(f) {
  if (analysisState(f) === 'pending') return { k: 'pending', n: 0, label: '분석 준비 중' };
  const n = f.warnN ?? 0;
  return n > 0
    /* 핸드오프는 '주의성분 N종' 이다. 예전엔 3종 이상을 '3종+' 로 뭉갰는데,
       7종인 사료와 3종인 사료가 같아 보였다. 실제 수를 적는다. */
    ? { k: 'has', n, label: `주의성분 ${n}종` }
    : { k: 'none', n: 0, label: '주의성분 없음' };
}
function cautionBadge(f) {
  const s = cautionState(f);
  const mark = s.k === 'none' ? `<span class="dot">${icon('check', 9)}</span>`
    : s.k === 'has' ? `<span class="dot">!</span>` : `<span class="dot"></span>`;
  return `<span class="cbadge ${s.k}">${mark}${s.label}</span>`;
}
/* ── 상세 헤더의 큰 주의성분 배지 ──
   아이콘과 텍스트 라벨은 반드시 한 세트다. 예전엔 원만 그리고 라벨을 안 붙여서,
   '분석 준비 중' 은 아무 표시 없는 빈 회색 원으로만 보였다 — 무슨 뜻인지 알 길이
   없었다. 세 상태 모두 라벨을 붙인다. */
function cautionBadgeLg(f) {
  const s = cautionState(f);
  const mark = s.k === 'none' ? icon('check', 24)
    : s.k === 'has' ? '!' : '·';
  return `<div style="flex:none;display:flex;flex-direction:column;align-items:flex-end;gap:8px">
    <span class="cbadge-lg ${s.k}">${mark}</span>
    <span style="font-size:13px;font-weight:700;letter-spacing:-.02em;color:#fff;white-space:nowrap">${esc(s.label)}</span>
  </div>`;
}

/* 찜 — 이 브라우저에만 남는다. 목록 화면은 아직 없다. */
const isSaved = id => state.saved.includes(id);
const heartIcon = on => `<span class="i ui" style="width:22px;height:22px">
  <svg viewBox="0 0 24 24" style="fill:${on ? 'currentColor' : 'none'}">${ICONS.heartOutline}</svg></span>`;

function cautionTag(f) {
  const s = cautionState(f);
  return `<span class="tag ${s.k === 'none' ? 'safe' : s.k === 'has' ? 'caution' : 'pending'}">${s.label}</span>`;
}

/* ═══ 성분 사실 태그 ═══
   판단이 아니라 라벨에 적힌 사실만 태그로 만든다. */
const GRAIN_WORDS = /옥수수|밀|소맥|대두|보리|귀리|쌀|현미|곡류|글루텐|콘그릿츠/;
function foodTags(f) {
  const d = DETAIL[f.id] || {};
  const n = d.nutrient || {};
  const out = [];
  const names = (d.ingr || []).map(i => i.name);
  if (names.length && !names.some(x => GRAIN_WORDS.test(x))) out.push('그레인프리');
  if (n.protein >= 30 && n.basis !== 'dm') out.push(`조단백 ${n.protein}%`);
  /* 첫 원료는 고기든 곡물이든 사실이다. 예전엔 고기일 때만 적어서, 곡물로 시작하는
     사료는 태그가 하나도 없이 남았다 — 자랑거리가 없다고 사실을 감추면 안 된다. */
  const first = (d.ingr || [])[0];
  if (first) out.push(`첫 원료 ${first.name.replace(/\s*\(.*$/, '').slice(0, 10)}`);
  if (f.sizes?.includes('small')) out.push('소형견');
  /* 처방식은 맨 앞이다. 뒤에 붙이면 slice(0,3) 에 밀려 목록·검색 결과에서 사라진다 —
     그 사료에 대해 가장 먼저 알아야 할 사실이 안 보이게 된다. */
  if (f.rx) out.unshift('처방식');
  return out.slice(0, 3);
}

/* 카드 한 줄 설명.
   예전엔 태그가 없으면 '분석 준비 중' 을 적었다. 그런데 그건 "아직 확인 못 했다" 는
   뜻이고, 태그가 없는 건 "내세울 특징이 없다" 는 뜻이다. 시저처럼 분석이 다 끝난
   사료가 '분석 준비 중' 으로 뜨는 사고가 실제로 났다. 이 서비스에서 그 둘을 섞는
   건 가장 하면 안 되는 일이라, 진짜 미확보일 때만 그렇게 적는다. */
function cardSub(f) {
  if (analysisState(f) === 'pending') return '분석 준비 중';
  const t = foodTags(f)[0];
  if (t) return t;
  const n = (DETAIL[f.id] || {}).nutrient || {};
  if (n.protein != null) return n.basis === 'dm' ? `단백질 ${n.protein}% (건물기준)` : `조단백 ${n.protein}%`;
  return [typeKo(f.type), COUNTRY_KO[f.country]].filter(Boolean).join(' · ') || '성분 분석 완료';
}
function tagRow(f) {
  return `<div class="tags">${cautionTag(f)}${foodTags(f).slice(0, 2)
    .map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div>`;
}

/* ═══ 제품 이미지 웰 ═══ */
function well(f, size) {
  const pend = analysisState(f) === 'pending';
  const src = /^https?:/.test(f.thumb || '') ? f.thumb : null;
  const initial = `<span class="initial" style="font-size:${Math.round(size / 3)}px">${esc((f.brand || '?')[0])}</span>`;
  /* 이미지가 안 뜨면 빈 칸이 남는다. 브랜드 이니셜로 바꿔 자리를 지킨다. */
  const inner = src
    ? `<img src="${esc(src)}" alt="" loading="lazy" onerror="this.parentNode.innerHTML=this.dataset.fb" data-fb="${esc(initial)}">`
    : initial;
  return `<div class="well well-${size}${pend ? ' pending' : ''}">${inner}</div>`;
}

/* ═══ 가격 ═══ */
function per100g(f) {
  if (!f.price?.pKg) return null;
  return Math.round(f.price.pKg / 10);
}
function buyUrlOf(f) {
  if (f.price?.buyUrl) return f.price.buyUrl;
  /* 대표 가격에 링크가 없어도 판매처별 가격에는 있는 경우가 있다. 그걸 안 보면
     화면 위에는 '구매' 버튼이 둘인데 하단 고정 버튼만 '구매 링크 준비 중' 이 된다. */
  const p = (DETAIL[f.id]?.prices || []).find(x => x.url);
  if (p) return p.url;
  const r = (f.src?.sources || []).find(s => s.role === 'retail');
  return r ? r.url : null;
}

/* ═══ 칼로리 ═══ */
function kcalPerKg(f) {
  const n = (DETAIL[f.id] || {}).nutrient || {};
  if (n.calKg) return { v: n.calKg, est: false };
  const v = Math.round(((n.protein || 0) * 3.5 + (n.fat || 0) * 8.5 + (n.carb || 0) * 3.5) * 10);
  return { v: v > 0 ? v : 3600, est: true };
}

/* ═══ 검색 ═══ */
/* cooked = 화식(익힌 사료), raw = 생식. 예전엔 raw 를 '화식' 으로 적었다. */
const TYPE_KO = { dry: '건식', wet: '습식', cooked: '화식', freeze_dried: '동결건조',
  air_dried: '에어드라이', raw: '생식', topping: '토핑' };
const typeKo = t => TYPE_KO[t] || t;

const SEARCH_SYNONYM = [
  { tags: ['eye_tear'], words: ['눈물', '눈물자국', '눈물착색', '착색', '피부', '피모', '털', '가려움', '아토피', '눈곱'] },
  { tags: ['weight'], words: ['다이어트', '체중', '비만', '살', '감량', '뚱뚱', '체중관리', '저칼로리', '칼로리'] },
  { tags: ['kidney'], words: ['신장', '콩팥', '신부전', '요로', '방광', '결석', '유리너리'] },
  { tags: ['liver'], words: ['간', '간수치', '간질환', '헤파틱', '담낭'] },
  { tags: ['joint'], words: ['관절', '슬개골', '고관절', '다리', '절뚝', '연골', '관절염'] },
  { tags: ['digestive'], words: ['소화', '장', '설사', '무른변', '구토', '위장', '장염', '변'] },
  { tags: ['allergy'], words: ['알러지', '알레르기', '두드러기', '가수분해', '단일단백', '저알러지'] },
  { tags: ['picky_eater'], words: ['입맛', '편식', '안먹', '기호성', '까다', '잘안먹'] },
  { tags: ['senior'], words: ['시니어', '노견', '노령', '늙은', '고령', '노화'] },
  { tags: ['post_surgery'], words: ['수술', '회복', '병후', '요양', '아픈'] },
  { tags: ['healthy'], words: ['건강', '일반', '평범', '유지'] },
  { tags: ['heart'], words: ['심장', '심장병', '심부전'] },
  { tags: ['immune'], words: ['면역', '면역력', '기력', '활력'] },
  { tags: ['dental'], words: ['치아', '이빨', '구강', '치석', '입냄새'] },
  { tags: ['skin'], words: ['피부병', '습진', '각질'] }
];
/* 한 글자 단어는 정확히 일치할 때만 인정한다 — '신장' 안의 '장'이 소화 태그를 끌어오지 않게. */
const wordHit = (n, w) => w.length <= 1 ? n === w : n.includes(w);
function synonymTags(q) {
  const n = q.replace(/\s/g, '');
  if (!n) return [];
  const out = new Set();
  for (const g of SEARCH_SYNONYM) if (g.words.some(w => wordHit(n, w))) g.tags.forEach(t => out.add(t));
  return [...out];
}

const state = {
  tab: 'home',
  query: '',
  filters: new Set(),
  sort: 'recommend',            /* recommend | priceAsc | recent — 품질 점수 정렬은 없다 */
  compare: [],                  /* 최대 2, 탭을 옮겨도 유지 */
  pet: null,
  feeding: { weightKg: 5, meals: 2, bagG: 0 },
  recent: [],
  saved: [],                    /* 찜 — 상세 화면 하트 */
  detailId: null,
  detailTab: 'nutrition',
  articleId: null,
  articleCat: null,
  wizard: { step: 0, data: {} }
};

/* ═══ 저장 ═══ */
const LS = 'balsatang.v2';
function save() {
  try {
    localStorage.setItem(LS, JSON.stringify({
      pet: state.pet, feeding: state.feeding, compare: state.compare,
      recent: state.recent.slice(0, 12), saved: state.saved
    }));
  } catch { }
}
function load() {
  try {
    const j = JSON.parse(localStorage.getItem(LS) || '{}');
    Object.assign(state, {
      pet: j.pet ?? null,
      feeding: j.feeding ?? state.feeding,
      compare: (j.compare ?? []).filter(id => FOODS.some(f => f.id === id)).slice(0, 2),
      recent: (j.recent ?? []).filter(id => FOODS.some(f => f.id === id)),
      saved: (j.saved ?? []).filter(id => FOODS.some(f => f.id === id))
    });
  } catch { }
}

/* ═══ 검색·필터·정렬 ═══ */
function matchQuery(f, q) {
  if (!q) return true;
  /* 처방식을 검색거리에 넣는다. 홈의 '처방식' 고민 칩이 state.query='처방식' 을 넣는데,
     제품명에 그 글자가 든 사료는 없어서 칩이 늘 빈 결과를 냈다. */
  const hay = `${f.brand} ${f.name}${f.rx ? ' 처방식' : ''} ${TYPE_KO[f.type] || ''}`.toLowerCase().replace(/\s/g, '');
  const nq = q.toLowerCase().replace(/\s/g, '');
  if (hay.includes(nq)) return true;
  const tags = synonymTags(q);
  return tags.length > 0 && tags.some(t => (f.func || []).includes(t) || (f.concerns || []).includes(t));
}
const FILTERS = {
  noCaution: { label: '주의성분 없음', test: f => cautionState(f).k === 'none' },
  grainFree: { label: '그레인프리', test: f => foodTags(f).includes('그레인프리') },
  small: { label: '소형견', test: f => (f.sizes || []).some(s => s === 'small' || s === 'all') },
  /* 홈 배너 '첫 원료가 고기인 사료' 가 여기로 들어온다 */
  meatFirst: { label: '첫 원료 고기', test: f => isMeatFirst(f) }
};
function searchResults() {
  let list = FOODS.filter(f => matchQuery(f, state.query));
  for (const k of state.filters) list = list.filter(FILTERS[k].test);
  const s = state.sort;
  /* '많이 찾는 순'은 조회수가 있어야 한다. 아직 없으므로 라벨을 '발사탕 추천순'으로 두고
     내부 score 로 정렬한다. 없는 데이터를 있는 것처럼 말하지 않는다. */
  if (s === 'priceAsc') list.sort((a, b) => (a.price?.pKg ?? 9e9) - (b.price?.pKg ?? 9e9));
  else if (s === 'recent') list = list.slice().reverse();
  /* 추천순에서 처방식은 맨 뒤다. 수의사 처방 없이 먼저 보일 사료가 아니다.
     '처방식' 으로 검색했을 때는 그 결과 안에서만 뒤로 가므로 찾는 데는 지장이 없다. */
  else list.sort((a, b) => (a.rx ? 1 : 0) - (b.rx ? 1 : 0) || (b.score ?? 0) - (a.score ?? 0));
  return list;
}
const SORT_LABEL = { recommend: '발사탕 추천순', priceAsc: '가격 낮은 순', recent: '최근 분석 순' };
const AGE_KO = { all: '전연령', puppy: '퍼피', adult: '성견', senior: '시니어' };
const ageLabel = f => (f.ages || []).map(a => AGE_KO[a] || a).join('·') || '전연령';

/* ═══ 토스트 ═══ */
let toastTimer;
function toast(msg, action) {
  const el = $('#toast');
  el.innerHTML = `<span>${esc(msg)}</span>` +
    (action ? `<button data-toast-act>${esc(action.label)}</button>` : '');
  if (action) $('[data-toast-act]', el).onclick = () => { el.classList.remove('on'); action.run(); };
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), 2400);
}

/* ═══ 비교함 ═══ */
/* 담고 나서 어디로 갈지가 중요하다.
   담아만 두고 화면에 그대로 있으면 사용자는 다음에 뭘 할지 모른다.
   그래서 담는 즉시 비교 화면으로 데려가고, 거기서 두 번째를 고르게 한다.
   goCompare=false 는 이미 비교 화면 안에서 고른 경우다(화면 이동이 필요 없다). */
function addCompare(id, goCompare = true) {
  if (state.compare.includes(id)) { toast('이미 담긴 사료예요'); return; }
  if (state.compare.length >= 2) {
    /* 예전엔 '바꾸기' 를 토스트에 달았다. 토스트는 2.4초면 사라진다 — 그 안에 못
       누르면 아무 일도 안 일어나고, 보던 사료는 안 담긴 채 원래 둘이 그대로 남는다.
       "담기를 눌렀는데 그대로다" 는 말이 그래서 나왔다.
       꽉 찼을 때는 어느 쪽을 밀어낼지 눌러서 고르게 한다. */
    const f = FOODS.find(x => x.id === id);
    const slot = (i, mark) => {
      const cur = FOODS.find(x => x.id === state.compare[i]);
      if (!cur) return '';
      return `<button class="row press" data-swap="${i}">
        ${well(cur, 44)}
        <span class="row-b">
          <span class="row-name" style="display:block">${mark} ${esc(cur.brand)} ${esc(cur.name)}</span>
          <span class="row-meta">이 자리를 <b>${esc(f.name)}</b> 로 바꿔요</span></span>
        ${icon('refresh', 18, 'chev')}</button>`;
    };
    sheet('비교함이 꽉 찼어요',
      `<p class="t-bodySm c-sub" style="padding:2px 0 10px">두 개까지 담을 수 있어요.
         <b>${esc(f.brand)} ${esc(f.name)}</b> 를 넣으려면 어느 쪽을 뺄까요?</p>
       ${slot(0, 'Ⓐ')}${slot(1, 'Ⓑ')}`,
      el => $$('[data-swap]', el).forEach(b => b.onclick = () => {
        state.compare[Number(b.dataset.swap)] = id;
        save(); closeSheet();
        goCompare ? go('compare') : render();
        toast(`${f.name} 로 바꿨어요`);
      }));
    return;
  }
  state.compare.push(id); save();
  if (goCompare) go('compare'); else render();
  toast(state.compare.length === 1 ? '담았어요. 비교할 사료를 하나 더 골라주세요' : '비교함에 담았어요');
}

/* ═══ 사료 고르기 시트 ═══
   비교할 사료를 검색 화면으로 튕기지 않고 이 자리에서 고른다.
   비교하다 말고 다른 화면으로 나가면 하던 일이 끊긴다. */
function openPicker(slotIndex) {
  const render_ = (q = '') => {
    const list = FOODS
      .filter(f => !state.compare.includes(f.id) || state.compare[slotIndex] === f.id)
      .filter(f => !q || `${f.brand} ${f.name}`.toLowerCase().replace(/\s/g, '').includes(q.toLowerCase().replace(/\s/g, '')))
      .slice(0, 40);
    return `
      <div class="stick">
        <div class="searchbox sm">
          ${icon('search', 18)}<input id="pk-q" value="${esc(q)}" placeholder="사료 이름으로 찾기" autocomplete="off">
        </div>
      </div>
      <div id="pk-list">${pickerGroups(list, q)}</div>`;
  };
  sheet('비교할 사료 고르기', render_(), el => {
    const bind = () => $$('[data-pick]', el).forEach(b =>
      b.onclick = () => {
        const id = b.dataset.pick;
        closeSheet();
        if (state.compare[slotIndex]) state.compare[slotIndex] = id, save(), render();
        else addCompare(id, false);
      });
    bind();
    const q = $('#pk-q', el);
    let t;
    q.addEventListener('input', () => {
      clearTimeout(t);
      t = setTimeout(() => {
        $('#pk-list', el).innerHTML = pickerGroups(
          FOODS.filter(f => !state.compare.includes(f.id) || state.compare[slotIndex] === f.id)
            .filter(f => `${f.brand} ${f.name}`.toLowerCase().replace(/\s/g, '').includes(q.value.toLowerCase().replace(/\s/g, '')))
            .slice(0, 40), q.value);
        bind();
      }, 200);
    });
    setTimeout(() => q.focus(), 80);
  }, { fixed: true });
}
/* 검색어가 없으면 최근 본 사료를 앞에 따로 묶는다.
   대개 그중 하나를 고른다. 다만 최근 본 게 실제로 있을 때만 머리말을 붙인다 —
   아무거나 위에 두고 '최근 본 사료' 라고 쓰면 거짓말이 된다. */
function pickerGroups(list, q) {
  if (q) return pickerRows(list);
  const recent = state.recent.map(id => list.find(f => f.id === id)).filter(Boolean);
  const rest = list.filter(f => !recent.includes(f));
  const head = t => `<div class="t-micro c-mute" style="margin:16px 0 2px">${t}</div>`;
  return (recent.length ? head('최근 본 사료') + pickerRows(recent) : '')
       + (rest.length ? (recent.length ? head('전체 사료') : '') + pickerRows(rest) : '');
}
function pickerRows(list) {
  if (!list.length) return '<p class="t-bodySm c-sub" style="padding:24px 0;text-align:center">찾는 사료가 없어요.</p>';
  return list.map(f => `<button class="row press" data-pick="${f.id}">
    ${well(f, 44)}
    <span class="row-b">
      <span class="row-brand">${esc(f.brand)}</span>
      <span class="row-name" style="display:block">${esc(f.name)}</span>
      <span class="row-meta">${cautionState(f).label}${f.price?.pKg ? ` · 100g당 ${won(per100g(f))}원` : ''}</span>
    </span>
    ${icon('plus', 18, 'chev')}</button>`).join('');
}

/* ═══ 서버가 붙을 자리 ═══
   분석 요청·알림 신청은 접수할 서버가 아직 없다. 지금은 폼으로 보내고,
   백엔드가 생기면 이 함수 안만 fetch 로 바꾸면 화면은 건드릴 필요가 없다. */
const REQUEST_FORM = null;   /* 예: 'https://docs.google.com/forms/d/e/…/viewform?usp=pp_url&entry.1=' */
function submitRequest(type, payload) {
  if (REQUEST_FORM) {
    window.open(REQUEST_FORM + encodeURIComponent(`[${type}] ${JSON.stringify(payload)}`), '_blank', 'noopener');
    return;
  }
  toast('접수 창구를 준비 중이에요');
}

/* ═══ 화면 이동 ═══

   주소에 지금 화면을 적는다. 예전에는 pushState 에 상태만 넣고 주소는 그대로 뒀다.
   그래서 검색하다 새로고침하면 홈으로 튕겼고, 사료 상세를 남에게 링크로 보낼 수도
   없었다. 주소가 화면을 담고 있어야 새로고침·뒤로가기·공유가 전부 맞아떨어진다. */
const TABS = ['home', 'compare', 'content', 'custom'];
/* 탭이 없는 화면은 어느 탭에서 들어온 것인지로 불을 켠다. 맞춤 입력은 맞춤,
   글 상세는 콘텐츠다. 검색·사료 상세는 어디서든 들어오므로 직전 탭을 그대로 둔다. */
const TAB_PARENT = { wizard: 'custom', article: 'content' };

/* 주소는 진짜 경로로 적는다 (/food/<id>/, /content/<id>/). 예전엔 '#/글/…' 처럼 # 뒤에
   적었는데, 한글과 # 이 섞인 주소는 낯설어 보이고 검색엔진은 # 뒤를 읽지 않는다.
   사료·글 경로는 build-pages 가 만드는 검색용 페이지 주소와 같다 — 한 글에 주소가 하나다. */
function urlFor(screen, opt = {}) {
  switch (screen) {
    case 'home': return '/';
    case 'search': return '/search/' + (state.query ? '?q=' + encodeURIComponent(state.query) : '');
    case 'detail': return '/food/' + encodeURIComponent(opt.id ?? state.detailId ?? '') + '/';
    case 'article': return '/content/' + encodeURIComponent(opt.articleId ?? state.articleId ?? '') + '/';
    default: return '/' + screen + '/';
  }
}

/* 지금 열 화면의 경로. 셋 중 하나에서 온다.
   · 예전 주소(#/글/…, #/food/…) — 이미 퍼진 링크·북마크도 그대로 열려야 한다
   · 404.html 이 넘긴 ?r= — 정적 파일이 없는 경로(/search/, /compare/ …)로 바로 들어온 경우
   · 그 밖엔 주소창의 경로 그대로 */
function currentRoute() {
  if (/^#\/./.test(location.hash) || location.hash === '#/') return location.hash.slice(1);
  const r = new URLSearchParams(location.search).get('r');
  if (r && r.startsWith('/')) return r;
  return location.pathname + location.search;
}

/* 경로를 읽어 화면 상태로 되돌린다. 모르는 경로면 홈. */
function applyRoute(route = currentRoute()) {
  const [pathPart, queryPart] = String(route).split('?');
  let seg;
  try { seg = pathPart.split('/').filter(Boolean).map(decodeURIComponent); } catch { seg = []; }
  const q = new URLSearchParams(queryPart || '');

  if (!seg.length) { state.screen = state.tab = 'home'; return; }
  const [head, arg] = seg;

  if (head === 'search') {
    if (q.has('q')) state.query = q.get('q');
    state.screen = 'search'; return;
  }
  if (head === 'food' && arg && FOODS_ALL.some(f => f.id === arg)) {
    state.detailId = arg; state.detailTab = 'nutrition'; state.screen = 'detail'; return;
  }
  /* '글' 은 예전 주소(#/글/<id>) */
  if ((head === 'content' || head === '글') && arg) { state.articleId = arg; state.screen = 'article'; return; }
  if (TABS.includes(head)) { state.screen = state.tab = head; return; }
  if (['wizard', 'terms', 'privacy'].includes(head)) { state.screen = head; return; }
  state.screen = state.tab = 'home';
}

function go(screen, opt = {}) {
  if (screen === 'detail' && opt.id) {
    state.detailId = opt.id;
    state.detailTab = opt.tab || 'nutrition';
    state.recent = [opt.id, ...state.recent.filter(x => x !== opt.id)].slice(0, 12);
    save();
  }
  if (screen === 'article' && opt.articleId) state.articleId = opt.articleId;
  if (TABS.includes(screen)) state.tab = screen;
  state.screen = screen;
  render();
  window.scrollTo(0, 0);
  history.pushState({ screen, ...opt }, '', urlFor(screen, opt));
}

/* 검색어는 화면을 옮기지 않고 주소만 갈아끼운다 — 글자마다 방문 기록이 쌓이면
   뒤로가기를 스무 번 눌러야 빠져나온다. */
function syncSearchUrl() {
  if (state.screen !== 'search') return;
  history.replaceState({ screen: 'search' }, '', urlFor('search'));
}

window.addEventListener('popstate', () => { applyRoute(); render(); });
/* 누가 예전 방식으로 #/… 를 붙여도(옛 링크·QA 스크립트) 같은 화면을 열고 주소는 경로로 고친다 */
window.addEventListener('hashchange', () => {
  if (!location.hash.startsWith('#/')) return;
  applyRoute(); render(); window.scrollTo(0, 0);
  history.replaceState({ screen: state.screen }, '', urlFor(state.screen));
});

/* ═══════════════════════════════════════════════════════
   01 홈
   ═══════════════════════════════════════════════════════ */
/* 고민 아이콘 8종 — 디자인 원본(design_handoff 3a)의 SVG 를 그대로 옮긴 것이다.
   색만 currentColor 로 바꿔 어느 배경에서든 쓰게 했다. */
const CONCERN_ICON = {
  skin: `<path d="M12 3.4c3.3 3.6 5.1 6.1 5.1 8.4a5.1 5.1 0 01-10.2 0c0-2.3 1.8-4.8 5.1-8.4z"></path><circle cx="9.9" cy="12.3" r=".95" fill="currentColor" stroke="none"></circle><circle cx="13.6" cy="13.9" r=".95" fill="currentColor" stroke="none"></circle><circle cx="10.8" cy="15.8" r=".95" fill="currentColor" stroke="none"></circle>`,
  weight: `<path d="M12 5.6V19M8.4 19h7.2M4.2 8.2h15.6"></path><circle cx="12" cy="4.2" r="1.4"></circle><path d="M4.2 8.2L1.9 13.4M4.2 8.2l2.3 5.2M1.9 13.4a2.3 2.3 0 004.6 0M19.8 8.2l-2.3 5.2M19.8 8.2l2.3 5.2M17.5 13.4a2.3 2.3 0 004.6 0"></path>`,
  joint: `<path d="M9.2 3.6v4.9a3.3 3.3 0 003.3 3.3M14.8 20.4v-4.9a3.3 3.3 0 00-3.3-3.3"></path><path d="M6.1 13.4a6.2 6.2 0 01.5-3.1M17.9 10.6a6.2 6.2 0 01-.5 3.1"></path><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none"></circle>`,
  gut: `<circle cx="12" cy="12" r="8.6"></circle><path d="M6.6 10.6q1.35-1.7 2.7 0t2.7 0 2.7 0"></path><path d="M6.6 14.4q1.35-1.7 2.7 0t2.7 0 2.7 0"></path>`,
  tear: `<path d="M3.9 11.8c2.3-3.1 5-4.7 8.1-4.7s5.8 1.6 8.1 4.7"></path><circle cx="12" cy="10.6" r="2.2"></circle><path d="M12 15.6c1.15 1.3 1.75 2.1 1.75 2.8a1.75 1.75 0 01-3.5 0c0-.7.6-1.5 1.75-2.8z"></path>`,
  picky: `<path d="M3.4 13h17.2a8.6 8.6 0 01-17.2 0z"></path><path d="M6.8 20.4h10.4"></path><path d="M12 9.9S9.1 8.3 9.1 6.5A1.75 1.75 0 0112 5.3a1.75 1.75 0 012.9 1.2c0 1.8-2.9 3.4-2.9 3.4z"></path>`,
  senior: `<path d="M12 20.2S3.6 15.1 3.6 9.6A4.5 4.5 0 0112 7.3a4.5 4.5 0 018.4 2.3c0 5.5-8.4 10.6-8.4 10.6z"></path><path d="M6.9 11.4h2.7l1.4-2.5 1.9 4.5 1.4-2h2.8"></path>`,
  rx: `<rect x="3.6" y="3.6" width="16.8" height="16.8" rx="5"></rect><path d="M12 8.3v7.4M8.3 12h7.4"></path>`,
};
const cicon = (k, size) =>
  `<span class="i" style="width:${size}px;height:${size}px"><svg viewBox="0 0 24 24">${CONCERN_ICON[k] || ''}</svg></span>`;

const CONCERNS = [
  { key: 'skin', label: '피부·알러지', ico: 'droplet', tags: ['skin', 'allergy', 'eye_tear'] },
  { key: 'weight', label: '체중 관리', ico: 'scale', tags: ['weight'] },
  { key: 'joint', label: '관절', ico: 'bone', tags: ['joint'] },
  { key: 'gut', label: '장·소화', ico: 'soup', tags: ['digestive'] },
  { key: 'tear', label: '눈물자국', ico: 'eye', tags: ['eye_tear'] },
  { key: 'picky', label: '잘 안 먹어요', ico: 'utensils', tags: ['picky_eater'] },
  { key: 'senior', label: '노령견 케어', ico: 'heartPulse', tags: ['senior'] },
  { key: 'rx', label: '처방식', ico: 'cross', tags: [] }
];


const isMeatFirst = f => ['meat', 'fish', 'organ'].includes((DETAIL[f.id]?.ingr || [])[0]?.cat);

/* ═══ 01 홈 — 화해형 랭킹 (2026-10 리뉴얼 메인 컨셉) ═══
   순서는 '발사탕 추천순' 이다(내부 점수로 정렬, 처방식은 뒤). 점수 숫자는 보이지 않는다 —
   대신 별점 네 개와 주의성분·가격이라는 사실을 줄마다 둔다. */
const HOME_CHIPS = [
  ['all', '전체', () => true],
  ['dry', '건식', f => f.type === 'dry'],
  ['air', '에어드라이', f => f.type === 'air_dried' || f.type === 'freeze_dried'],
  ['wet', '화식·습식', f => ['cooked', 'wet', 'raw'].includes(f.type)],
  ['small', '소형견', f => (f.sizes || []).some(x => x === 'small' || x === 'all')],
  ['senior', '시니어', f => (f.ages || []).some(x => x === 'senior' || x === 'all')],
  ['rx', '처방식', f => !!f.rx]
];
/* 랭킹 아래 테마 줄 — 가로로 넘기는 카드. 사료가 둘 이상일 때만 보인다.
   key 는 '더보기' 가 검색으로 넘길 CONCERNS 키다. */
const HOME_THEMES = [
  { t: '100g당 가격이 착한 사료', more: 'price', pick: list => list.filter(f => f.price?.pKg).sort((a, b) => a.price.pKg - b.price.pKg) },
  { t: '눈물 많은 아이에게', more: 'tear', tags: ['eye_tear'] },
  { t: '체중 관리 중이라면', more: 'weight', tags: ['weight'] },
  { t: '관절이 걱정된다면', more: 'joint', tags: ['joint'] },
  { t: '장이 약한 아이에게', more: 'gut', tags: ['digestive'] }
];
/* 순위 변동(▲1)·NEW 는 붙이지 않는다. 순위 기록이 없고, publishedAt 은 재판정 때도
   새로 찍혀서 오래된 사료가 NEW 로 보였다. 없는 사실을 만들지 않는다. */
/* 줄마다 보이는 것은 판단이 아니라 라벨에서 읽은 사실이다 — 주의성분 수, 1번 원료, 추정 탄수.
   막대 별점은 한눈에 안 읽혔다(대표 피드백). '추천률' 같은 숫자는 근거 데이터(후기·조사)가
   없어 만들지 않는다. */
/* 로고 — 그라데이션 막대사탕 발자국(2026-10 대표 선택). 그라데이션 색은 로고에만 쓴다. */
const LOGO_GRAD = '<defs><linearGradient id="bstg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7B2FF7"/><stop offset=".6" stop-color="#B14CE6"/><stop offset="1" stop-color="#FF7FB5"/></linearGradient></defs>';
function rankFacts(f) {
  const d = DETAIL[f.id] || {};
  const first = (d.ingr || [])[0];
  const out = [];
  if (first) out.push(`첫 원료 ${first.name.replace(/\s*\(.*$/, '').replace(/\(\d+%\)/, '').slice(0, 8)}`);
  if (d.nutrient?.dmCarb != null) out.push(`탄수 ${Math.round(d.nutrient.dmCarb)}%`);
  return out;
}

function rankRow(f, i) {
  return `<button class="r-row press" data-go-detail="${f.id}">
    <span class="r-no"><b>${i + 1}</b></span>
    ${well(f, 92)}
    <span class="r-b">
      <span class="r-br">${esc(f.brand)}</span>
      <span class="r-nm">${esc(f.name)}</span>
      <span class="r-pr">${f.price?.pKg ? `<b>${won(per100g(f))}원</b> / 100g` : '<span style="color:var(--ink50)">가격 확인 중</span>'}</span>
      <span class="r-tags">${cautionTag(f)}${f.rx ? '<span class="tag">수의사 처방식</span>' : ''}${rankFacts(f).map(t => `<span class="tag">${esc(t)}</span>`).join('')}</span>
    </span>
  </button>`;
}

function themeCard(f) {
  return `<button class="h-pc press" data-go-detail="${f.id}">
    ${well(f, 148)}
    <span class="n"><b>${esc(f.brand)}</b> ${esc(f.name)}</span>
    <span class="p">${f.price?.pKg ? `${won(per100g(f))}원<small> / 100g</small>` : '<small>가격 확인 중</small>'}</span>
    ${cautionTag(f)}
  </button>`;
}

function renderHome() {
  const analyzed = FOODS.filter(f => analysisState(f) === 'analyzed');
  const chip = HOME_CHIPS.find(c => c[0] === state.homeChip) || HOME_CHIPS[0];
  const pool = analyzed.filter(chip[2]);
  const byRec = (a, b) => (a.rx ? 1 : 0) - (b.rx ? 1 : 0) || (b.score ?? 0) - (a.score ?? 0);
  const ranked = pool.slice().sort(byRec);
  /* 열 개는 스크롤이 너무 길었다(대표 피드백). 다섯 개만 보이고 나머지는 '전체 랭킹' 으로. */
  const shown = ranked.slice(0, 5);
  const themes = HOME_THEMES.map(th => {
    const base = pool.filter(f => !f.rx);
    const list = th.pick ? th.pick(base)
      : base.filter(f => th.tags.some(t => (f.func || []).includes(t) || (f.concerns || []).includes(t))).sort(byRec);
    return { ...th, list: list.slice(0, 8) };
  }).filter(th => th.list.length >= 2);
  const mine = state.pet ? analyzed.filter(f => !f.rx).map(f => ({ f, m: matchScore(f, state.pet) }))
    .sort((a, b) => b.m - a.m).slice(0, 3).map(x => x.f) : [];
  const updated = analyzed.map(f => f.src?.publishedAt).filter(Boolean).sort().pop();
  const ymd = updated ? updated.slice(0, 10).replace(/-/g, '.') : '';

  return `
  <div class="h-top">
    <span class="h-logo" aria-label="발사탕"><svg width="22" height="26" viewBox="0 0 58 68" aria-hidden="true">${LOGO_GRAD}<rect x="25.5" y="42" width="7" height="24" rx="3.5" fill="#E3D4F7"/><circle cx="29" cy="27" r="25" fill="url(#bstg)"/><g fill="#fff"><circle cx="19.5" cy="21" r="3.6"/><circle cx="25.8" cy="16" r="3.8"/><circle cx="32.6" cy="16" r="3.8"/><circle cx="38.8" cy="21" r="3.6"/><path d="M29.2 24c6 0 10 5 10 9.5 0 3.5-3 5-5.5 4.2-2.2-.7-3-1.2-4.5-1.2s-2.3.5-4.5 1.2C22.2 38.5 19.2 37 19.2 33.5c0-4.5 4-9.5 10-9.5z"/></g></svg>발사탕</span>
    <button class="h-search press" data-go="search">${icon('search', 18)}<span>사료 이름, 브랜드, 원료</span></button>
    <button class="h-me press" data-go="compare" aria-label="비교">${icon('compare', 24, 'ui')}</button>
  </div>
  <nav class="h-menu">
    <button class="on">추천 랭킹</button>
    <button data-go="custom">맞춤 추천</button>
    <button data-go="content">읽을거리</button>
  </nav>
  <div class="chiprow" style="margin-top:14px;padding:0 16px">
    ${HOME_CHIPS.map(([k, l]) => `<button class="chip press${chip[0] === k ? ' on' : ''}" data-hchip="${k}">${l}</button>`).join('')}
  </div>

  <div class="r-sec">
    <div class="r-up">${ymd ? `${ymd} 업데이트 · ` : ''}라벨 기준</div>
    <h2 class="r-h">발사탕 추천 TOP 5</h2>
    <div class="r-list">${shown.length ? shown.map(rankRow).join('')
      : `<p class="t-bodySm c-sub" style="padding:30px 0;text-align:center">이 조건의 사료를 아직 분석하지 못했어요.</p>`}</div>
    ${ranked.length > 5 ? `<button class="r-all press" data-hsort="recommend">전체 랭킹 ${ranked.length}개 보기 ›</button>` : ''}
  </div>

  ${mine.length ? `<div class="h-sec"><div class="h-card">
    <div class="k">우리 아이 맞춤</div>
    <h3><b>${esc(state.pet.name || '우리 아이')}</b>에게 잘 맞는 사료 ${mine.length}개</h3>
    <div class="h-list" style="padding:6px 0 0">${mine.map(f => `<button class="h-li press" data-go-detail="${f.id}">
      ${well(f, 48)}<span class="t"><b>${esc(f.brand)} ${esc(f.name)}</b><span>${esc(cautionState(f).label)}${f.price?.pKg ? ` · 100g당 ${won(per100g(f))}원` : ''}</span></span>
      ${icon('chevronRight', 16, 'chev')}</button>`).join('')}</div>
  </div></div>` : `<button class="h-strip press" data-go="custom">
    ${icon('paw', 34)}
    <span class="tx"><b>우리 아이 맞춤으로 볼까요?</b><span>몸무게 · 나이 · 고민만, 1분이면 돼요</span></span>
    <span class="go">시작하기</span>
  </button>`}

  ${themes.map(th => `<div class="h-sec">
    <div class="h-sech"><h2>${esc(th.t)}</h2>
      <button ${th.more === 'price' ? 'data-hsort="priceAsc"' : `data-concern="${th.more}"`}>더보기 ${icon('chevronRight', 16)}</button></div>
    <div class="h-rail">${th.list.map(themeCard).join('')}</div>
  </div>`).join('')}

  ${siteFooter()}`;
}

/* ═══════════════════════════════════════════════════════
   02 검색 결과
   ═══════════════════════════════════════════════════════ */
function renderSearch() {
  const list = searchResults();
  const allCount = FOODS.filter(f => matchQuery(f, state.query)).length;
  const picked = state.compare.length;

  const chips = [
    `<button class="chip press${state.filters.size === 0 ? ' on' : ''}" data-filter="">전체<em>${allCount}</em></button>`,
    ...Object.entries(FILTERS).map(([k, v]) =>
      `<button class="chip press${state.filters.has(k) ? ' on' : ''}" data-filter="${k}">${v.label}</button>`)
  ].join('');

  return `
  <div class="top icons">
    <button class="iconbtn press" data-back>${icon('chevronRight', 24, 'ui')}</button>
    <div class="searchbox sm" style="flex:1">
      ${icon('search', 18)}
      <input id="q" value="${esc(state.query)}" placeholder="사료 이름을 검색해보세요" autocomplete="off">
    </div>
  </div>
  <div id="s-body">${searchBodyHtml()}</div>
  `;
}

/* 검색어·필터에 따라 바뀌는 부분. 입력칸은 여기 들어있지 않다. */
function searchBodyHtml() {
  const list = searchResults();
  const allCount = FOODS.filter(f => matchQuery(f, state.query)).length;
  const picked = state.compare.length;
  const chips = [
    `<button class="chip press${state.filters.size === 0 ? ' on' : ''}" data-filter="">전체<em>${allCount}</em></button>`,
    ...Object.entries(FILTERS).map(([k, v]) =>
      `<button class="chip press${state.filters.has(k) ? ' on' : ''}" data-filter="${k}">${v.label}</button>`)
  ].join('');
  const rows = list.length ? list.map(f => `
    <button class="row press" data-go-detail="${f.id}" style="align-items:flex-start">
      ${well(f, 82)}
      <span class="row-b">
        <span class="row-brand">${esc(f.brand)}<i></i>${esc(ageLabel(f))}</span>
        <span class="row-name" style="display:block">${esc(f.name)}</span>
        ${tagRow(f)}
        <span class="row-meta" style="display:block;margin-top:6px">${esc(searchSummary(f))}</span>
      </span>
    </button>`).join('') : renderEmptySearch();

  return `
  <div class="chiprow" style="margin-top:12px">${chips}</div>
  <div style="display:flex;align-items:center;justify-content:space-between;padding:20px var(--screenX) 4px">
    <div class="t-caption c-sub"><b style="color:var(--ink);font-size:15px;font-weight:800">${list.length}개</b>의 사료</div>
    <button class="t-caption c-sub press" data-sort style="display:flex;align-items:center;gap:3px">
      ${SORT_LABEL[state.sort]} ${icon('chevronRight', 14)}
    </button>
  </div>
  <div style="padding:0 var(--screenX)">${rows}</div>
  ${picked ? `<div class="dock"><button class="btn dark press" data-go="compare">선택한 ${picked}개 비교하기</button></div>` : ''}`;
}

/* 사실 서술만. 판단하지 않는다. */
function searchSummary(f) {
  const d = DETAIL[f.id] || {}, n = d.nutrient || {};
  const bits = [];
  const first = (d.ingr || [])[0];
  if (first) bits.push(`첫 원료가 ${first.name}`);
  if (n.protein) bits.push(n.basis === 'dm' ? `단백질 ${n.protein}% (건물기준)` : `조단백 ${n.protein}%`);
  if (!bits.length && f.price?.pKg) bits.push(`100g당 ${won(per100g(f))}원`);
  if (!bits.length) return '원료표를 확보하는 중이에요';
  return bits.join(' · ');
}

/* E1 — 검색 결과 없음 */
function renderEmptySearch() {
  const q = state.query.trim();
  const near = FOODS.filter(f => analysisState(f) === 'analyzed').slice(0, 3);
  return `<div class="empty">
    <div class="orb">${icon('search', 38)}</div>
    <h2>${q ? `'${esc(q)}'${josa(q, '은', '는')}\n아직 분석하지 못했어요` : '조건을 다 만족하는\n사료가 없어요'}</h2>
    <p>원료표를 구하는 대로 올려드릴게요.
요청하시면 우선순위로 올라가요.</p>
    <div class="acts">
      <button class="btn pri press" data-request="analysis">이 사료 분석 요청하기</button>
      <button class="btn ghost press" data-clear-search>다른 이름으로 검색</button>
    </div>
    ${near.length ? `<div style="width:100%;margin-top:40px;text-align:left">
      <div class="t-sub" style="margin-bottom:10px">혹시 이걸 찾으셨나요?</div>
      ${near.map(f => `<button class="row press" data-go-detail="${f.id}">
        ${well(f, 44)}<span class="row-b"><span class="row-name" style="display:block">${esc(f.brand)} ${esc(f.name)}</span></span>
        ${icon('chevronRight', 16, 'chev')}</button>`).join('')}
    </div>` : ''}
  </div>`;
}

/* ═══ 대가성 고지 ═══

   쿠팡 파트너스가 최종 승인을 반려했다. 사유: "대가성 문구는 활동 게시물
   최상단 혹은 제목에 기재하셔야 합니다." 지적된 주소는 사료 상세 화면이다.

   내가 잘못 짚었다. 푸터에 상시 노출하면 된다고 봤는데 푸터는 최상단이 아니고,
   게다가 사료 상세에는 독이 있어서 푸터를 아예 안 붙였다. 그래서 이 화면의
   고지는 급여량·가격 탭 안쪽에만 있었다 — 구매 버튼이 바로 거기 있는데도
   사람이 탭을 옮겨야 보이는 자리였다.

   파트너스 가이드가 요구하는 세 가지를 그대로 맞춘다.
     (1) 제목 또는 첫 부분에 본문과 구별되게  → 본문 맨 앞(뒤로가기 줄 바로 아래).
         쿠팡이 든 통과 예시도 블로그 내비 아래 첫 줄이다.
     (2) 본문보다 크게 하거나 눈에 띄는 색    → 앰버 띠 + '광고' 배지
     (3) 조건부·불확정 표현 없이             → '제공받습니다' (받을 수 있습니다 ✗)

   구매 링크는 사료 상세에만 있다(독 CTA, 급여량·가격 탭의 판매처 행).
   그래서 이 화면에만 붙인다 — 링크가 없는 화면에 광고 딱지를 붙이면
   그것도 사실과 다르다. */
function adBanner() {
  return `<aside class="adband">
    <span class="adband-tag">광고</span>
    <p>이 페이지의 구매 링크는 쿠팡 파트너스 활동의 일환으로,
      이에 따라 <b>일정액의 수수료를 제공받습니다.</b></p>
  </aside>`;
}

/* ═══════════════════════════════════════════════════════
   03 / 07 사료 상세 — 성분 분석 · 급여량·가격
   ═══════════════════════════════════════════════════════ */
const RATING_LABEL = { quality: '원료 품질', carb: '탄수화물', additive: '주의성분', value: '가성비' };

function renderDetail() {
  const f = FOODS.find(x => x.id === state.detailId);
  if (!f) return renderHome();
  const pend = analysisState(f) === 'pending';
  const s = cautionState(f);
  const d = DETAIL[f.id] || {};
  const attrs = [
    foodTags(f)[0], typeKo(f.type),
    f.price?.pKg ? `${won(per100g(f))}원/100g` : null
  ].filter(Boolean);

  const src = /^https?:/.test(f.thumb || '') ? f.thumb : null;
  return `
  <div class="d-bar">
    <button class="iconbtn press" data-back aria-label="뒤로">${icon('chevronRight', 24, 'ui')}</button>
    <div style="flex:1"></div>
    <button class="iconbtn press" data-save="${f.id}" aria-pressed="${isSaved(f.id)}" aria-label="찜">${heartIcon(isSaved(f.id))}</button>
    <button class="iconbtn press" data-share aria-label="공유">${icon('share', 22, 'ui')}</button>
  </div>
  ${adBanner()}
  <div class="d-hero${pend ? ' pending' : ''}">${src
    ? `<img src="${esc(src)}" alt="" onerror="this.outerHTML='<span class=initial>${esc((f.brand || '?')[0])}</span>'">`
    : `<span class="initial">${esc((f.brand || '?')[0])}</span>`}</div>
  <div class="d-info">
    <div class="d-brand">${esc(f.brand)} · ${esc(ageLabel(f))}</div>
    <h1 class="d-name">${esc(f.name)}</h1>
    <div class="d-tags">${cautionTag(f)}${attrs.map(a => `<span class="tag">${esc(a)}</span>`).join('')}</div>
  </div>

  <div>
    <div class="d-tabs">
      ${[['nutrition', '성분 분석'], ['feeding', '급여량 · 가격']].map(([k, l]) => `
        <button class="press" data-dtab="${k}" style="height:50px;font-size:15.5px;font-weight:${state.detailTab === k ? 700 : 500};color:${state.detailTab === k ? 'var(--ink)' : 'var(--ink50)'};box-shadow:${state.detailTab === k ? 'inset 0 -2px 0 var(--ink)' : 'none'}">${l}</button>`).join('')}
    </div>
    ${pend ? renderPending(f) : state.detailTab === 'nutrition' ? renderNutritionTab(f, d) : renderFeedingTab(f, d)}
  </div>

  ${pend ? '' : `<div class="dock">
    <button class="btn ghost icon press" data-add-compare="${f.id}">${icon('compare', 18)}비교 담기</button>
    ${/* 급여량·가격 탭까지 온 사람은 사러 가려는 사람이다. 그 탭에서는 구매를 주 버튼으로 둔다.
          링크가 없으면 없는 대로 말해야 한다 — 눌러놓고 아무 일도 없으면 안 된다. */
      state.detailTab === 'nutrition'
        ? `<button class="btn pri press" data-dtab="feeding">급여량 · 가격 보기</button>`
        : buyUrlOf(f)
          ? `<button class="btn pri press" data-buy="${esc(buyUrlOf(f))}" data-buy-at="cta">구매하러 가기</button>`
          /* 비활성이라도 읽혀야 한다. opacity 로 흐리면 대비가 1.9:1 까지 떨어진다. */
          : `<button class="btn press" data-request="price" disabled
              style="background:var(--surface);color:var(--ink50);box-shadow:var(--outline)">구매 링크 준비 중</button>`}
  </div>`}`;
}

/* 해외 본사(글로벌) 정보 안내 — DATA-POLICY 3.5.
   국내 사료관리법 표시사항이 아니라 제조사 글로벌 사이트의 정보로 분석한 사료다.
   쿠팡에서 파는 국내 제품 봉투와 숫자가 다를 수 있어, 성분 분석 탭의 기본 정보(숫자)
   바로 아래에 띄운다 — 그 숫자에 대한 안내라서다. 어드민에서 사료마다 문구를
   고쳐 쓸 수 있고(specNote), 비우면 브랜드 이름으로 기본 문구를 만든다. */
/* 성분값이 어디서 왔는지 — 보장성분 인용(ga.protein)이 가리키는 출처의 종류.
   제조사가 성분 수치를 공개하지 않은 처방식은 다나와 상품 정보로 싣기로 했다(2026-10-12 대표 결정).
   그 경우 사용자가 제조사 발표값으로 오해하지 않게 출처를 밝힌다. */
function gaFromDanawa(f) {
  const e = f.src?.evidence?.['ga.protein'];
  const s = e ? f.src?.sources?.[e.src] : null;
  /* 수집 때 다나와 스펙(catalog)을 바로 쓴 경우와, 심사 화면에서 대표가 '다나와 값으로 채우기'로
     확인해 넣은 경우(role label · 주소가 다나와) 둘 다 다나와 값이다. */
  return !!s && (s.role === 'catalog' || /(^|\.)danawa\.com\//.test(String(s.url || '').replace(/^https?:\/\//, '')));
}
function specNoteText(f) {
  const notes = [];
  if (f.specOrigin === 'overseas') {
    notes.push(String(f.specNote || '').trim()
      || `※ ${f.brand} 글로벌에서 제시되는 기본 정보로서, 국내 사료관리법에 따른 제품 표시사항과 일부 다를 수 있습니다.`);
  }
  if ((DETAIL[f.id] || {}).nutrient?.basis === 'dm') {
    notes.push('※ 제조사가 수분을 뺀 기준(건물기준) 평균값만 공개해요. 봉투에 적힌 등록성분과 숫자가 달라요.');
  }
  if (gaFromDanawa(f)) {
    notes.push('※ 제조사 공식 페이지에 성분 수치가 없어 다나와 상품 정보의 등록성분을 옮겼어요. 실제 봉투 표기와 다를 수 있어요.');
  }
  return notes.join('\n');
}
function specNotice(f) {
  const t = specNoteText(f);
  if (!t) return '';
  return `<div style="margin-top:12px;padding:12px 14px;border-radius:var(--rThumbMd);background:var(--surface)">
    <div style="font-size:12px;font-weight:700;letter-spacing:-.02em;color:var(--ink)">${esc(f.brand)} ${esc(f.name)}</div>
    <p class="t-bodySm c-sub" style="margin-top:4px;white-space:pre-line">${esc(t)}</p>
  </div>`;
}

/* E7 — 분석 준비 중 */
function renderPending(f) {
  return `<div style="padding:8px var(--screenX) 40px">
    <div class="empty" style="padding:34px 8px 24px">
      <div class="orb neutral">${icon('package', 38)}</div>
      <h2>아직 원료표를\n확보하지 못했어요</h2>
      <p>확실하지 않은 정보로 판단하면
안 하느니만 못하다고 생각해요.
제조사에 자료를 요청해둔 상태예요.</p>
    </div>
    <div class="t-sub" style="margin-top:6px">지금 알 수 있는 것</div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:12px">
      ${[['분류', (f.rx ? '처방식' : '일반식') + ' · ' + typeKo(f.type)], ['원산지', COUNTRY_KO[f.country] || f.country],
       ['가격', f.price?.p ? `${won(f.price.p)}원 / ${gLabel(f.price.wg)}` : '확인 전'],
       ['성분', '확인 전']].map(([k, v]) => `
        <div style="border-radius:var(--rThumbMd);background:var(--surface);padding:13px 14px">
          <div class="t-micro c-mute">${k}</div>
          <div style="margin-top:4px;font-size:15px;font-weight:700;letter-spacing:-.03em">${esc(v)}</div>
        </div>`).join('')}
    </div>
    <div style="display:flex;flex-direction:column;gap:8px;margin-top:24px">
      <button class="btn pri press" data-request="notify">분석되면 알림 받기</button>
      <button class="btn ghost press" data-go="search">비슷한 사료 보기</button>
    </div>
  </div>`;
}

/* 고민별 관련 원료 — 어떤 고민에 도움되는 원료가 몇 종 들어있는지.
   6종을 늘 같은 순서로 보여준다. 0종이면 회색으로 '없음' 이라고 말한다.
   해당되는 것만 보여주면 사료마다 항목이 달라져 비교가 안 된다. */
const FUNC_ROWS = [
  { k: 'skin', fn: ['skin'], icon: 'skin', label: '피부·알러지' },
  { k: 'eye_tear', fn: ['eye_tear'], icon: 'tear', label: '눈물자국' },
  { k: 'joint', fn: ['joint'], icon: 'joint', label: '관절' },
  { k: 'digestive', fn: ['digestive'], icon: 'gut', label: '장·소화' },
  { k: 'heart', fn: ['heart'], icon: 'senior', label: '심장' },
  { k: 'immune', fn: ['immune'], icon: 'picky', label: '면역·활력' }
];


function funcBars(d) {
  const fi = d.funcIngr || {};
  const rows = FUNC_ROWS.map(r => {
    /* funcIngr 는 {n: 이름} 만 담는다. 판정은 원료 목록에서 찾아 붙인다 —
       '청어' 가 관련 원료라는 것만 알려주고 그게 양호한지 안 보여주면 반쪽이다. */
    const byName = new Map((d.ingr || []).map(x => [x.name, x]));
    const items = r.fn.flatMap(k => fi[k] || [])
      .map(x => ({ name: x.n, safe: byName.get(x.n)?.safe ?? 'safe' }));
    return { ...r, n: items.length, items };
  });

  /* 세로 막대 6칸 — 대표 피드백(2026-10-08): 목록으로 바꿨더니 '문제 있는 성분' 처럼 읽혔다.
     막대는 '도움 되는 원료가 몇 종' 을 보여 주는 좋은 쪽 그림이라 다시 막대로 둔다.
     트랙 높이는 고정, 3종 이상이면 꽉 찬다 — 사료마다 같은 1종이 같은 길이로 보이게.
     예외: 원료 목록이 없으면(분석 전) 칸을 통째로 숨기고, 하나도 못 찾았으면 빈 막대 여섯 개 대신 한 줄로. */
  if (!(d.ingr || []).length) return '';
  const MAXBUCKET = 3;
  const pct = n => n <= 0 ? 0 : Math.min(1, n / MAXBUCKET) * 100;
  const hit = rows.filter(r => r.n);
  const head = `<h2 class="t-sub" style="margin-top:40px">고민별 관련 원료</h2>
  <p style="margin-top:2px;font-size:13px;color:var(--ink50);letter-spacing:-.02em">고민에 도움 되는 것으로 알려진 원료가 몇 종 들었는지예요</p>`;
  if (!hit.length) return head + `<p class="ingrtext" style="margin-top:14px">원료 목록에서 고민별로 도움 되는 원료를 찾지 못했어요.</p>`;
  return head + `
  <div class="fbars">${rows.map(r => `
    <div class="fbar">
      <span class="fbar-n${r.n ? '' : ' zero'}">${r.n ? r.n + '종' : '없음'}</span>
      <div class="fbar-track">${r.n ? `<div class="fbar-fill" style="height:${pct(r.n)}%"></div>` : ''}</div>
      <span class="fbar-ic${r.n ? '' : ' zero'}">${cicon(r.icon, 14)}</span>
      <span class="fbar-l${r.n ? '' : ' zero'}">${esc(r.label).replace('·', '·<wbr>')}</span>
    </div>`).join('')}</div>
  <div class="fbar-names">${hit.map(r => `<div><b>${esc(r.label)}</b><span>${esc(r.items.map(x => x.name).join(', '))}</span></div>`).join('')}</div>`;
}

/* ── 이런 아이에게 어떨까요 ──
   어드민의 '맞춤 태그' 가 여기로 나온다. 지금까지 이 값(detail.fit·fitCaution)을
   읽는 곳이 없어서, 심사자가 사료마다 문장을 채워 넣어도 사용자에게는 한 줄도
   보이지 않았다.

   같은 고민이 양쪽에 다 나올 수 있다 — 아카나 라이트앤피트는 '신장 케어에 쓰이는
   원료가 들어있어요' 와 '단백질과 나트륨이 있어 신장이 약한 아이는 상담이 필요해요'
   가 둘 다 맞다. 한쪽을 지우면 거짓이 되므로 둘 다 보인다. */
const CONCERN_KO = {
  healthy: '건강한 아이', picky_eater: '입맛 까다로운 아이', weight: '체중 관리 중인 아이',
  eye_tear: '눈물 많은 아이', allergy: '알러지가 있는 아이', digestive: '소화가 약한 아이',
  joint: '관절이 걱정인 아이', post_surgery: '수술 · 회복 중인 아이', senior: '시니어',
  puppy: '어린 강아지', liver: '간이 약한 아이', kidney: '신장이 약한 아이',
  skin: '피부가 약한 아이', dental: '치아 관리', immune: '면역이 걱정인 아이'
};
/* 고민 코드를 화면에 이미 있는 아이콘으로 잇는다. 없으면 기본 아이콘으로 나간다. */
const CONCERN_PIC = {
  eye_tear: 'tear', allergy: 'skin', skin: 'skin', digestive: 'gut',
  joint: 'joint', weight: 'weight', senior: 'senior', picky_eater: 'picky',
  liver: 'rx', kidney: 'rx', post_surgery: 'rx', puppy: 'senior', healthy: 'senior',
  immune: 'senior', dental: 'picky'
};

function fitCards(f, d) {
  const good = (d.fit || []).filter(x => x && String(x.label || '').trim());
  const care = (d.fitCaution || []).filter(x => x && String(x.label || '').trim());
  if (!good.length && !care.length) return '';

  const card = (x, kind) => {
    const pic = CONCERN_PIC[x.concernType];
    return `<div class="fitcard">
      <span class="fitcard-ic ${kind}">${pic ? cicon(pic, 15) : icon(kind === 'good' ? 'check' : 'alert', 15)}</span>
      <div style="display:flex;flex-direction:column;gap:2px;min-width:0">
        <span class="fitcard-t">${esc(CONCERN_KO[x.concernType] || x.concernType || '')}</span>
        <span class="fitcard-b">${esc(x.label)}</span>
      </div></div>`;
  };

  return `<div class="fitzone">
    <h2 class="t-sub">이런 아이에게 어떨까요?</h2>
    <p style="margin-top:2px;font-size:13px;color:var(--ink50);letter-spacing:-.02em">등록한 프로필과 원료를 맞춰봤어요</p>
    ${good.length ? `<div class="fitgroup good">
      <span class="fitdot good">${icon('check', 10)}</span>이런 아이들에게 좋아요</div>
      <div class="fitlist">${good.map(x => card(x, 'good')).join('')}</div>` : ''}
    ${/* ⚠ 처방식이어도 이 경고를 지우지 않는다 — 알러지 유발 원료처럼 안전에 걸리는 것이 섞여 있어,
         통째로 숨기면 꼭 봐야 할 것까지 사라진다. 대신 안내를 한 줄 붙여 오해만 막는다.
         "탄수화물이 높아 체중 관리가 필요한 아이는 주의"·"위험 성분이 있어 장기 급여는 권하지
         않아요" 는 처방식에선 수의사가 일부러 그렇게 정했을 수 있는 값이다. */''}
    ${care.length ? `<div class="fitgroup care">
      <span class="fitdot care">!</span>이런 아이들은 주의가 필요해요</div>
      <div class="fitlist">${care.map(x => card(x, 'care')).join('')}</div>
      ${f.rx ? `<p class="t-micro c-mute" style="margin-top:10px;font-weight:500">처방식은 질환 관리를 위해 일부러 조정한 영양이 있어요. 수의사와 상담한 뒤 판단해 주세요.</p>` : ''}` : ''}
  </div>`;
}

/* 03 성분 분석 */
function renderNutritionTab(f, d) {
  const v = d.verdict || {};
  const cards = [
    ...(v.pos || []).map(x => ['pos', x]),
    ...(v.cau || []).map(x => ['cau', x]),
    /* 위험 카드는 dan 에 담는다. 예전 데이터가 bad 로 쓰던 시절이 있어 둘 다 받는다 —
       한쪽만 읽던 탓에 '출처가 불투명한 고기 가루' 같은 경고가 화면에서 통째로 빠졌었다. */
    ...(v.dan || v.bad || []).map(x => ['cau', x])   /* 빨강 금지 — 위험도 앰버로 */
  ].slice(0, 5);
  const n = d.nutrient || {};
  const ingr = (d.ingr || []).slice().sort((a, b) => (a.rank || 99) - (b.rank || 99));

  /* 기본 정보는 이 탭의 것이다. 성분을 보러 온 사람이 제일 먼저 확인하는 값이다. */
  /* 건물기준(dm) 값만 있는 처방식은 칸 이름에 기준을 붙인다 — 같은 '18%' 라도 봉투 기준과
     건물기준은 다른 숫자다. 수분은 제조사가 밝히지 않았으니 비워 둔다(짐작하지 않는다). */
  const dm = n.basis === 'dm';
  const basic = [
    ['분류', (f.rx ? '처방식' : '일반식') + ' · ' + typeKo(f.type)],
    ['원산지', COUNTRY_KO[f.country] || f.country],
    [dm ? '단백질ㅣ지방 (건물기준)' : '단백질ㅣ지방', `${n.protein ?? '—'}% ㅣ ${n.fat ?? '—'}%`],
    [dm ? '탄수화물 (건물기준)' : '탄수화물 (추정)', n.dmCarb != null ? n.dmCarb + '%' : '—'],
    [dm ? '조섬유 (건물기준)' : '조섬유', n.fiber != null ? n.fiber + '%' : '—'],
    ['수분', n.moisture != null ? n.moisture + '%' : (dm ? '공개 안 됨' : '—')]
  ];

  return `<div style="padding:28px var(--screenX) 0">
    <h2 class="t-sub">기본 정보</h2>
    <div class="factgrid">
      ${basic.map(([k, val]) => `
        <div class="factcard">
          <span class="factcard-k">${k}</span>
          <span class="factcard-v">${esc(val)}</span>
        </div>`).join('')}
    </div>
    ${specNotice(f)}

    ${ratingCards(f)}

    ${/* 판정 카드 — 카드마다 색 배경을 깔던 것을 테두리 하나로 묶은 목록으로 바꿨다.
         색 덩어리가 다섯 개씩 쌓이면 무엇이 중요한지가 안 보인다. */''}
    ${/* ⚠ 처방식은 이 카드를 통째로 숨긴다. 문구가 일반 기준의 판정이라 그대로 두면 거짓이 된다 —
         "탄수화물이 높아요 … 체중 관리가 필요한 아이는 주의하세요"·"조단백이 낮아요 … AAFCO
         권장 최소치에 못 미쳐요" 는 신장·체중 처방식이 일부러 그렇게 만든 값이다. 문구는 엔진이
         만든 자연어라 판정만 골라 떼어낼 수 없고, 화면에서 고쳐 쓰면 엔진과 두 벌이 된다.
         원료·주의성분·성분표는 아래에 일반 사료와 똑같이 그대로 있다. */''}
    ${f.rx ? `<h2 class="t-sub" style="margin-top:40px">이 사료를 이렇게 봤어요</h2>
    <p style="margin-top:2px;font-size:13px;color:var(--ink50);letter-spacing:-.02em">처방식은 질환 관리를 위해 영양을 일부러 조정해요. 그래서 일반 사료 기준의 판정은 보여드리지 않아요. 원료와 성분은 아래에 그대로 있어요.</p>`
      : cards.length ? `<h2 class="t-sub" style="margin-top:40px">이 사료를 이렇게 봤어요</h2>
    <p style="margin-top:2px;font-size:13px;color:var(--ink50);letter-spacing:-.02em">원료표에서 바로 확인한 사실이에요</p>
    <div class="verlist">${cards.map(([k, c]) => `
      <div class="verrow">
        <span class="verrow-ic ${k}">${k === 'pos' ? icon('check', 15) : '!'}</span>
        <div style="display:flex;flex-direction:column;gap:3px;min-width:0">
          <span class="verrow-t">${esc(c.title)}</span>
          <span class="verrow-b">${esc(c.body)}</span>
        </div></div>`).join('')}</div>` : ''}

    ${funcBars(d)}

    ${fitCards(f, d)}

    ${/* 원료 칩에 양호·주의를 색으로 물려 뒀었다. 이제 그 판단은 위쪽
         '이런 아이에게 어떨까요?' 와 헤더 배지가 맡는다. 같은 말을 세 번 하면
         어느 것이 결론인지 흐려진다. 여기서는 표기 순서 그대로 읽히게만 둔다. */''}
    ${ingr.length ? `<div style="display:flex;align-items:baseline;justify-content:space-between;margin-top:40px">
      <h2 class="t-sub">원료 전체</h2>
      <button class="sec-more press" data-ingr-sheet>${ingr.length}개 모두 보기</button></div>
    <p class="ingrtext">${esc(ingr.slice(0, 12).map(i => i.name).join(', '))}${ingr.length > 12 ? '…' : ''}</p>` : ''}

    <p class="note" style="padding:0">모든 분석은 라벨 표기 성분 기준의 참고용이에요.
건강 문제는 수의사와 상담해주세요.</p>
    <div style="height:26px"></div>
  </div>`;
}

/* 별점 4카드 — 종합 점수는 노출하지 않지만 항목별 판단 재료는 남긴다.
   동그라미로는 몇 점인지 한눈에 안 들어와서 별로 바꿨다.
   채운 별은 보라, 빈 별은 윤곽만 — 색 없이도 개수로 읽힌다. */
const STAR_PATH = 'M12 2.5l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2.5z';
function stars(v) {
  return [1, 2, 3, 4, 5].map(i => `<svg width="16" height="16" viewBox="0 0 24 24" style="display:block">
    <path d="${STAR_PATH}" fill="${i <= v ? 'var(--purple700)' : 'none'}"
      stroke="${i <= v ? 'none' : 'var(--starOff)'}" stroke-width="1.6" stroke-linejoin="round"></path></svg>`).join('');
}
/* 처방식 용도 — 데이터팀이 넣는 rxFor 키를 화면 말로 옮기는 표.
   ⚠ '용도 이름' 까지만 쓴다. 효과를 우리 말로 새로 쓰지 않는다("신장병에 좋다" 금지) —
   우리는 수의사가 아니고, 그 한 줄이 처방을 대신하는 말로 읽힌다. */
const RX_FOR_KO = {
  kidney: '신장 관리용', digestive: '소화 관리용', allergy: '알러지 관리용',
  urinary: '요로 관리용', weight: '체중 관리용', liver: '간 관리용',
  joint: '관절 관리용', diabetes: '혈당 관리용'
};
/* 모르는 키는 버린다 — 키를 그대로 찍으면 화면에 'pancreas' 같은 영문이 나온다. */
const rxForLabel = f => (f.rxFor || []).map(k => RX_FOR_KO[k]).filter(Boolean).join(' · ');

function ratingCards(f) {
  /* 처방식은 별점을 보여주지 않는다 — 머리말 ⚠ 참고. ratings 는 데이터에 그대로 남는다. */
  if (f.rx) {
    const forKo = rxForLabel(f);
    return `<h2 class="t-sub" style="margin-top:40px">이 사료는요</h2>
    <div class="card soft" style="padding:15px 16px">
      <span style="height:26px;padding:0 10px;border-radius:6px;background:var(--ink);color:#fff;font-size:12px;font-weight:700;display:inline-flex;align-items:center">수의사 처방식${forKo ? ' · ' + esc(forKo) : ''}</span>
      <p class="t-bodySm c-sub" style="margin-top:10px">질환 관리를 위해 만든 사료예요. 수의사와 상담한 뒤 급여해 주세요. 일반 사료와 같은 기준으로 점수를 매기지 않아요.</p>
    </div>`;
  }
  const r = f.ratings;
  if (!r) return '';
  return `<h2 class="t-sub" style="margin-top:40px">항목별로 보면</h2>
  <div class="factgrid">
    ${Object.entries(RATING_LABEL).map(([k, label]) => r[k] == null ? '' : `
      <div class="factcard">
        <span class="factcard-k">${label}</span>
        <span style="display:flex;gap:3px;margin-top:4px">${stars(r[k])}</span>
      </div>`).join('')}
  </div>`;
}

/* 급여량 계산 — 성견 유지 기준 RER×1.6 */
function feedingNumbers(f) {
  const w = Math.max(0.5, Math.min(90, Number(state.feeding.weightKg) || 5));
  const meals = state.feeding.meals || 2;
  const kcal = kcalPerKg(f);
  const rer = 70 * Math.pow(w, 0.75);
  const daily = Math.round(rer * 1.6 / kcal.v * 1000);
  const bagG = state.feeding.bagG || f.price?.wg || 2000;
  const days = daily > 0 ? Math.round(bagG / daily) : 0;
  const monthCost = f.price?.pKg ? Math.round(daily * 30 / 1000 * f.price.pKg) : null;
  return {
    daily, perMeal: Math.round(daily / meals), days, bagG, kcal, monthCost,
    bagLabel: `${gLabel(bagG)} 한 봉지로 약 ${days}일` + (monthCost ? ` · 월 약 ${won(monthCost)}원` : '')
  };
}

/* 07 급여량 · 가격 */
function renderFeedingTab(f, d) {
  const n = d.nutrient || {};
  const feed = feedingNumbers(f);
  const opts = (f.price?.wgOptions || [f.price?.wg]).filter(Boolean);
  const prices = (d.prices && d.prices.length) ? d.prices
    : (f.price?.p ? [{ wg: f.price.wg, shop: f.price.shop, price: f.price.p, pKg: f.price.pKg, url: buyUrlOf(f) }] : []);

  /* 이 탭에 들어온 사람은 대개 '얼마인지'와 '어디서 사는지'를 먼저 본다.
     그래서 최저가·구매 링크를 맨 위에 둔다. */
  const priceBlock = `
    <h2 class="t-section">구매하러 가기</h2>
    <div style="margin-top:12px">
      ${prices.length ? prices.map((p, i) => `
        <div class="card" style="display:flex;align-items:center;gap:12px;padding:14px 16px;margin-bottom:8px">
          <div style="flex:1;min-width:0">
            <div class="t-micro c-mute">${esc(SHOP_KO[p.shop] || p.shop || '판매처')} · ${gLabel(p.wg)}</div>
            <div style="margin-top:3px"><b style="font-size:18px;font-weight:800;letter-spacing:-.04em">${won(p.price)}원</b>
              <span class="t-caption c-sub" style="margin-left:5px">(kg당 ${won(p.pKg)}원)</span></div>
          </div>
          ${p.url ? `<button class="press" data-buy="${esc(p.url)}" data-buy-at="price${i}" data-buy-shop="${esc(p.shop || '')}" style="height:40px;padding:0 18px;border-radius:var(--rSegment);font-size:14px;font-weight:700;${i === 0 ? 'background:var(--purple700);color:#fff' : 'box-shadow:var(--outline);color:var(--ink70)'}">구매</button>`
        : `<span class="t-caption c-cap">링크 준비 중</span>`}
        </div>`).join('') : `<p class="t-bodySm c-sub">등록된 판매처 가격이 없어요.</p>`}
    </div>
    <p class="partners">이 페이지의 구매 링크는 쿠팡 파트너스 활동의 일환으로, 이에 따라 일정액의 수수료를 제공받습니다. 수수료는 발사탕의 성분 분석에 영향을 주지 않아요.</p>`;

  return `<div style="padding:28px var(--screenX) 40px">
    ${priceBlock}

    <div class="card" style="margin-top:24px;border-radius:var(--rCardLg);padding:20px 18px">
      <h2 class="t-sub">하루에 얼마나 줄까요?</h2>
      <p class="t-caption c-cap" style="margin-top:4px">몸무게와 하루 끼니 수를 입력해주세요</p>

      <div class="t-caption c-sub" style="margin-top:18px">우리 아이 몸무게</div>
      <div style="display:flex;align-items:center;gap:10px;margin-top:8px">
        <div style="width:96px;height:56px;border-radius:var(--rInput);background:var(--surfaceInput);display:grid;place-items:center">
          <input id="fw" type="number" inputmode="decimal" min="0.5" max="90" step="0.1" value="${state.feeding.weightKg}"
            style="width:100%;text-align:center;font-size:22px;font-weight:800;letter-spacing:-.04em">
        </div>
        <span class="t-caption c-sub">kg</span>
        <input id="fwr" type="range" min="1" max="40" step="0.5" value="${Math.min(40, state.feeding.weightKg)}" style="flex:1">
      </div>

      <div class="t-caption c-sub" style="margin-top:18px">하루 끼니 수</div>
      <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:8px">
        ${[1, 2, 3, 4].map(m => `<button class="press" data-meals="${m}" style="height:44px;border-radius:var(--rSegment);font-size:14px;font-weight:700;${state.feeding.meals === m ? 'background:var(--ink);color:#fff' : 'box-shadow:var(--outline);color:var(--ink70)'}">${m}끼</button>`).join('')}
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;border-radius:var(--rInput);background:var(--surface);margin-top:16px;overflow:hidden">
        <div style="padding:15px 10px;text-align:center;border-right:var(--divider)">
          <div class="t-caption c-sub">하루 권장량</div>
          <div style="font-size:26px;font-weight:800;letter-spacing:-.04em;color:var(--purple700);margin-top:3px">${feed.daily}g</div>
        </div>
        <div style="padding:15px 10px;text-align:center">
          <div class="t-caption c-sub">1회 (하루 ${state.feeding.meals}끼)</div>
          <div style="font-size:26px;font-weight:800;letter-spacing:-.04em;margin-top:3px">${feed.perMeal}g</div>
        </div>
      </div>

      <!-- 봉지 용량은 사람이 직접 적는다.
           예전엔 우리가 등록해 둔 용량만 버튼으로 줬다. 파는 용량이 하나뿐인 사료는
           버튼이 하나만 덩그러니 떠서 고를 것도 없었고, 같은 사료라도 대용량을 따로
           사 오는 사람은 자기 봉지를 넣을 방법이 없었다.
           우리가 아는 용량은 아래에 눌러 넣는 지름길로만 남긴다. -->
      <div class="t-caption c-sub" style="margin-top:18px">봉지 용량</div>
      <div style="display:flex;align-items:center;gap:10px;margin-top:8px">
        <div style="width:110px;height:56px;border-radius:var(--rInput);background:var(--surfaceInput);display:grid;place-items:center">
          <input id="bagkg" type="number" inputmode="decimal" min="0.1" max="30" step="0.1"
            value="${Math.round(feed.bagG / 100) / 10}"
            style="width:100%;text-align:center;font-size:22px;font-weight:800;letter-spacing:-.04em">
        </div>
        <span class="t-caption c-sub">kg</span>
        <span class="t-micro c-mute" style="flex:1;font-weight:500;line-height:1.5">집에 있는 봉지<br>크기로 적어주세요</span>
      </div>
      ${opts.length ? `<div style="display:flex;gap:6px;margin-top:9px;flex-wrap:wrap">
        ${opts.map(g => `<button class="press" data-bag="${g}" style="height:32px;padding:0 13px;border-radius:var(--rChip);font-size:12.5px;font-weight:700;letter-spacing:-.02em;${feed.bagG === g ? 'background:var(--ink);color:#fff' : 'box-shadow:var(--outline);color:var(--ink70)'}">${gLabel(g)}</button>`).join('')}
      </div>` : ''}
      <div style="display:flex;align-items:center;gap:12px;margin-top:14px;padding:16px 18px;
                  border-radius:var(--rInput);background:var(--surface);color:var(--ink)">
        <div style="flex:1;min-width:0;font-size:12.5px;font-weight:600;letter-spacing:-.02em;line-height:1.5;color:var(--ink70)">
          ${gLabel(feed.bagG)} 한 봉지 · 하루 ${state.feeding.meals}끼 기준${feed.monthCost ? `<br>월 예상 약 ${won(feed.monthCost)}원` : ''}
        </div>
        <div style="font-size:30px;font-weight:800;letter-spacing:-.04em">${feed.days}<span style="font-size:17px;margin-left:1px">일</span></div>
      </div>

      <p class="t-micro" style="margin-top:14px;color:var(--footnote);font-weight:500;line-height:1.6">성견 유지 기준(RER×1.6) 계산값이에요. 활동량·나이에 따라 달라져요.${feed.kcal.est ? `<br>이 사료는 칼로리 표기가 없어 영양성분으로 추정한 값(약 ${won(feed.kcal.v)}kcal/kg)을 썼어요.` : ''}</p>
    </div>

    <button class="h-strip press" style="margin:24px 0 0;width:100%" data-go="compare">
      ${icon('compare', 24)}
      <span class="tx"><b>지금 먹는 사료와 비교하기</b><span>성분을 나란히 놓고 비교해드려요</span></span>
      <span class="go">비교하기</span>
    </button>

  </div>`;
}

/* ═══════════════════════════════════════════════════════
   08 / 09 비교 — A/B 구분 시스템
   ═══════════════════════════════════════════════════════
   브랜드가 아니라 A/B 로 부른다. 같은 브랜드끼리 비교하는 일이 흔해서
   양쪽 라벨이 같아지면 표가 무용지물이 된다.
   색만으로 구분하면 색각 이상 사용자가 못 읽으므로 A/B 문자를 항상 함께 둔다. */

/* 두 이름에서 가장 짧은 구별어를 뽑는다. 사람이 실제로 그렇게 부른다 — '벤슨', '램'. */
function abLabels(a, b) {
  if (a.brand !== b.brand) return [a.brand, b.brand];
  const wa = a.name.split(/\s+/), wb = b.name.split(/\s+/);
  let p = 0; while (p < wa.length && p < wb.length && wa[p] === wb[p]) p++;
  let s = 0; while (s < wa.length - p && s < wb.length - p && wa[wa.length - 1 - s] === wb[wb.length - 1 - s]) s++;
  const ra = wa.slice(p, wa.length - s).join(' '), rb = wb.slice(p, wb.length - s).join(' ');
  if (ra.length >= 2 && rb.length >= 2) return [ra, rb];
  if (a.name !== b.name) return [a.name, b.name];
  const diff = k => a[k] !== b[k];
  if (diff('price') && a.price?.wg !== b.price?.wg) return [gLabel(a.price.wg), gLabel(b.price.wg)];
  if (String(a.ages) !== String(b.ages)) return [String(a.ages), String(b.ages)];
  return [COUNTRY_KO[a.country] || a.country, COUNTRY_KO[b.country] || b.country];
}

function slotView(f, side) {
  const color = side === 'A' ? 'var(--purple700)' : 'var(--blue700)';
  const chipBg = side === 'A' ? 'var(--purple100)' : 'var(--blue100)';
  if (!f) return `<button class="press" data-pick-slot="${side === 'A' ? 0 : 1}" style="flex:1;min-width:0;border-radius:var(--rCard);padding:16px 12px;display:flex;flex-direction:column;align-items:center;gap:10px;box-shadow:inset 0 0 0 1.5px var(--line);border:1.5px dashed transparent">
    <div style="width:88px;height:88px;border-radius:14px;border:1.5px dashed var(--ink20);display:grid;place-items:center;color:var(--ink20);font-size:28px;font-weight:300">＋</div>
    <div class="t-caption c-cap" style="text-align:center;white-space:pre-line">비교할 사료를\n하나 더 골라주세요</div>
  </button>`;
  const other = state.compare.map(id => FOODS.find(x => x.id === id)).filter(Boolean).find(x => x.id !== f.id);
  const label = other ? abLabels(side === 'A' ? f : other, side === 'A' ? other : f)[side === 'A' ? 0 : 1] : f.brand;
  const slot = side === 'A' ? 0 : 1;
  /* 썸네일을 눌러도 다른 사료를 고를 수 있게 한다. '바꾸기' 글자만 있으면
     누를 수 있는 줄 모른다 — 실제로 그래서 못 찾는다는 말을 들었다. */
  /* 두 칸은 높이를 맞춘다 — 이름이 한쪽만 두 줄이면 칸 크기가 달라 보였다(대표 피드백).
     이름 자리는 두 줄 높이로 고정하고, 버튼은 맨 아래에 붙인다. */
  return `<div style="flex:1;min-width:0;border-radius:var(--rCard);padding:14px 12px;box-shadow:inset 0 0 0 2px ${color};display:flex;flex-direction:column;align-items:center;gap:8px">
    <span style="align-self:flex-start;max-width:100%;height:22px;padding:0 8px;border-radius:6px;background:${chipBg};color:${color};font-size:11px;font-weight:800;display:inline-flex;align-items:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${side} · ${esc(label)}</span>
    <button class="press" data-pick-slot="${slot}" style="position:relative;display:block" aria-label="다른 사료로 바꾸기">
      ${well(f, 88)}
      <!-- 썸네일에서 떼어내는 흰 테두리다. 그림자로 흉내내지 않는다 — 앱 안에 그림자를 안 쓴다. -->
      <span style="position:absolute;right:-4px;bottom:-4px;width:30px;height:30px;border-radius:50%;border:3px solid #fff;
        background:${color};color:#fff;display:grid;place-items:center">
        ${icon('compare', 14)}</span>
    </button>
    <div style="width:100%;flex:1;display:flex;flex-direction:column;text-align:center">
      <div class="t-micro c-mute">${esc(f.brand)}</div>
      <div style="font-size:14px;font-weight:700;letter-spacing:-.03em;line-height:1.35;margin-top:2px;min-height:2.7em;margin-bottom:10px;word-break:keep-all;
        display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${esc(f.name)}</div>
      <button class="press" data-pick-slot="${slot}" style="margin-top:auto;width:100%;height:34px;flex:none;border-radius:var(--rChip);
        font-size:12.5px;font-weight:700;letter-spacing:-.02em;color:${color};background:${chipBg}">다른 사료로 바꾸기</button>
    </div>
  </div>`;
}

/* 상황별 판단 — 사실 서술만. 우열을 단정하지 않는다. */
const CASES = [
  { key: 'tear', label: '눈물이 많은 아이라면', fn: 'eye_tear' },
  { key: 'joint', label: '관절이 걱정된다면', fn: 'joint' },
  /* ⚠ 값이 없을 때 큰 수로 메꾸지 마라. ?? 99 로 메꿨더니 표기가 없는 사료가 '탄수화물 99%' 가
     되어, 없는 숫자에서 만든 "52.4%p 낮아요" 가 화면에 찍혔다(§1 — 없는 데이터를 있는 것처럼
     말하지 않는다). 지금은 null 로 두고 compareCases 가 '비교할 수 없음' 으로 가른다. */
  { key: 'weight', label: '체중 관리 중이라면', metric: f => DETAIL[f.id]?.nutrient?.dmCarb, lower: true,
    say: (w, l) => `${w.n}가 탄수화물이 ${Math.abs(Math.round((l.v - w.v) * 10) / 10)}%p 낮아요.`,
    rxSay: (a, b) => `탄수화물 ${a.n} ${Math.round(a.v * 10) / 10}% · ${b.n} ${Math.round(b.v * 10) / 10}%` },
  { key: 'skin', label: '알러지가 의심된다면', metric: f => (DETAIL[f.id]?.ingr || []).filter(i => i.allergen).length, lower: true,
    say: (w, l) => `${w.n} 쪽에 알러지 유발 가능 원료가 ${l.v - w.v}개 적어요.`,
    rxSay: (a, b) => `알러지 유발 가능 원료 ${a.n} ${a.v}개 · ${b.n} ${b.v}개` },
  { key: 'gut', label: '장이 약하다면', fn: 'digestive' }
];
function compareCases(A, B, la, lb) {
  const out = [];
  const rx = !!(A.rx || B.rx);
  for (const c of CASES) {
    let win = null, body = '';
    if (c.fn) {
      const na = (DETAIL[A.id]?.funcIngr?.[c.fn] || []).length, nb = (DETAIL[B.id]?.funcIngr?.[c.fn] || []).length;
      if (na === nb) { out.push({ key: c.key, label: c.label, win: null, body: '두 사료 모두 이 기준으론 차이가 없어요.' }); continue; }
      win = na > nb ? 'A' : 'B';
      const w = win === 'A' ? A : B, items = (DETAIL[w.id]?.funcIngr?.[c.fn] || []).map(x => x.n).join(', ');
      body = `${win === 'A' ? la : lb}에 ${items} 원료가 들어있어요.`;
    } else {
      const va = c.metric(A), vb = c.metric(B);
      /* '표기가 없다' 와 '값이 같다' 는 다른 말이다. 뭉쳐서 '차이가 없어요' 라고 하면
         재 보지도 않은 것을 재 봤다고 말하는 게 된다. */
      if (va == null || vb == null) { out.push({ key: c.key, label: c.label, win: null, body: '한쪽이라도 표기가 없어 이 기준으론 비교할 수 없어요.' }); continue; }
      if (va === vb) { out.push({ key: c.key, label: c.label, win: null, body: '두 사료 모두 이 기준으론 차이가 없어요.' }); continue; }
      win = (c.lower ? va < vb : va > vb) ? 'A' : 'B';
      const w = win === 'A' ? { n: la, v: va } : { n: lb, v: vb };
      const l = win === 'A' ? { n: lb, v: vb } : { n: la, v: va };
      /* 처방식이면 say 를 쓸 수 없다 — '낮아요'·'적어요' 는 사실이 아니라 우열 평가다.
         질환 때문에 일부러 탄수화물을 높이거나 원료를 바꾼 경우가 있어서, 낮은 쪽을 '낮아요'
         라고 적으면 수의사가 처방한 사료를 깎는 말이 된다. 숫자는 그대로 두고 두 값을 나란히만 적는다. */
      body = rx && c.rxSay ? c.rxSay({ n: la, v: va }, { n: lb, v: vb }) : c.say(w, l);
    }
    out.push({ key: c.key, label: c.label, win, body });
  }
  /* 한쪽이라도 처방식이면 우열을 가리지 않는다. win 을 null 로만 두면 '차이 없음' 으로
     읽혀 거짓이 되므로 rx 를 따로 표시한다. */
  if (rx) return out.map(c => ({ ...c, win: null, rx: true }));
  return out;
}

const CMP_ROWS = [
  { label: '주의성분', get: f => f.warnN ?? 0, fmt: v => v ? `${v}종` : '없음', lower: true },
  { label: '조단백', get: f => DETAIL[f.id]?.nutrient?.protein, fmt: v => v != null ? v + '%' : '표기 없음', higher: true },
  { label: '조지방', get: f => DETAIL[f.id]?.nutrient?.fat, fmt: v => v != null ? v + '%' : '표기 없음' },  /* 방향이 갈려 강조 안 함 */
  { label: '탄수화물 (추정)', get: f => DETAIL[f.id]?.nutrient?.dmCarb, fmt: v => v != null ? v + '%' : '표기 없음', lower: true },
  { label: '생육 함량', get: f => DETAIL[f.id]?.nutrient?.meat, fmt: v => v != null ? v + '%' : '표기 없음', higher: true },
  { label: 'kg당 가격', get: f => f.price?.pKg, fmt: v => v != null ? won(v) + '원' : '표기 없음', lower: true }
];

function renderCompare() {
  const [A, B] = [0, 1].map(i => FOODS.find(x => x.id === state.compare[i]));
  if (!A || !B) return renderCompareEmpty(A || B);
  const [la, lb] = abLabels(A, B);
  const cases = compareCases(A, B, la, lb);
  const rxCmp = !!(A.rx || B.rx);
  const sameBrand = A.brand === B.brand;

  return `
  <div class="top lg">
    <h1 class="t-page">두 사료, 이렇게 달라요</h1>
    <div style="flex:1"></div>
    <button class="sec-more press" data-reset-compare>초기화</button>
  </div>
  <p class="t-bodySm c-sub" style="padding:6px var(--screenX) 0">우열이 아니라, 우리 아이 상황에 맞는 쪽을 찾아드려요</p>

  ${sameBrand ? `<div style="margin:16px var(--screenX) 0;border-radius:14px;background:var(--purple100);padding:11px 13px;font-size:12.5px;font-weight:600;color:var(--purple700);letter-spacing:-.02em">같은 <b>${esc(A.brand)}</b> 제품이라 <b>맛 이름</b>으로 구분해드려요.</div>` : ''}

  <div style="display:flex;align-items:stretch;gap:8px;padding:18px var(--screenX) 0">
    ${slotView(A, 'A')}
    <span style="align-self:center;width:30px;height:30px;border-radius:50%;background:var(--purple900);color:#fff;font-size:11px;font-weight:800;display:grid;place-items:center;flex-shrink:0">VS</span>
    ${slotView(B, 'B')}
  </div>

  <div class="sec lg">
    <h2 class="t-section">상황별로 보면 이래요</h2>
    <div style="margin-top:12px;display:flex;flex-direction:column;gap:8px">
      ${cases.map(c => `<div class="card soft" style="padding:15px 16px">
        <div class="t-caption" style="color:var(--ink50);display:flex;align-items:center;gap:6px">${cicon(c.key, 17)}${c.label}</div>
        <div style="display:flex;align-items:center;gap:7px;margin-top:8px;flex-wrap:wrap">
          ${c.rx
      ? `<span class="chip neutral" style="height:24px;font-size:11px;padding:0 9px">처방식이라 우열을 가리지 않아요</span>`
      : c.win
        ? `<span style="height:24px;padding:0 9px;border-radius:999px;background:${c.win === 'A' ? 'var(--purple700)' : 'var(--blue700)'};color:#fff;font-size:11px;font-weight:800;display:inline-flex;align-items:center">${c.win} · ${esc(c.win === 'A' ? la : lb)}</span>
             <b style="font-size:15px;font-weight:700;letter-spacing:-.03em">쪽이 더 맞아요</b>`
        : `<span class="chip neutral" style="height:24px;font-size:11px;padding:0 9px">차이 없음</span>`}
        </div>
        <p class="t-bodySm c-sub" style="margin-top:8px">${esc(c.body)}</p>
      </div>`).join('')}
    </div>
    ${rxCmp ? `<p class="t-micro c-mute" style="margin-top:10px;font-weight:500">처방식은 질환 관리를 위해 일부러 조정한 값일 수 있어요. 수의사와 상담한 뒤 골라 주세요.</p>` : ''}
  </div>

  <div class="sec lg">
    <h2 class="t-section">숫자로 자세히 비교하기</h2>
    <!-- overflow:hidden 이면 스크롤 컨테이너가 생겨 sticky 가 죽는다. clip 은 자르기만 한다. -->
    <div style="margin-top:12px;border-radius:var(--rInput);box-shadow:inset 0 0 0 1px var(--line);overflow:clip">
      <div style="display:flex;position:sticky;top:0;z-index:2;background:var(--cmpHead)">
        <div style="flex:1;padding:12px 14px;font-size:12px;font-weight:800;color:var(--purple700)">Ⓐ ${esc(la)}</div>
        <div style="width:88px;text-align:center;padding:12px 4px;font-size:12px;font-weight:600;color:var(--ink50)">항목</div>
        <div style="flex:1;padding:12px 14px;text-align:right;font-size:12px;font-weight:800;color:var(--blue700)">${esc(lb)} Ⓑ</div>
      </div>
      ${CMP_ROWS.map(r => {
        const va = r.get(A), vb = r.get(B);
        let winA = false, winB = false;
        /* 처방식은 숫자표에서도 '더 나은 쪽' 을 굵게 집지 않는다 — 일부러 낮춘 값이
           '지는 값' 으로 보인다. 숫자 자체는 그대로 보여준다. */
        if (!rxCmp && va != null && vb != null && va !== vb && (r.lower || r.higher)) {
          const aWins = r.lower ? va < vb : va > vb;
          winA = aWins; winB = !aWins;
        }
        const cell = (v, win, color, align) =>
          `<div style="flex:1;padding:14px;text-align:${align};background:${color === 'A' ? 'var(--purple50)' : 'var(--blue50)'};
            font-size:15px;font-weight:${win ? 800 : 600};letter-spacing:-.03em;
            color:${win ? (color === 'A' ? 'var(--purple700)' : 'var(--blue700)') : 'var(--ink70)'}">${esc(r.fmt(v))}</div>`;
        return `<div style="display:flex;border-top:var(--divider)">
          ${cell(va, winA, 'A', 'left')}
          <div style="width:88px;padding:14px 4px;text-align:center;font-size:12px;font-weight:600;color:var(--ink50)">${r.label}</div>
          ${cell(vb, winB, 'B', 'right')}</div>`;
      }).join('')}
    </div>
    <p class="t-micro c-mute" style="margin-top:10px;font-weight:500">${rxCmp
      ? '처방식이 들어 있어 더 나은 쪽을 따로 표시하지 않아요. 수의사와 상담한 뒤 골라 주세요.'
      : '진하게 표시된 값이 해당 항목에서 더 나은 쪽이에요.'}</p>
  </div>

  <div class="sec lg">
    <h2 class="t-section">각 사료 자세히 보기</h2>
    <div style="display:flex;gap:8px;margin-top:12px">
      ${[[A, la], [B, lb]].map(([f, l]) => `<button class="press" data-go-detail="${f.id}" style="flex:1;min-width:0;border-radius:var(--rThumbMd);box-shadow:var(--outline);padding:13px;text-align:left">
        <div class="t-micro c-mute">${esc(f.brand)}</div>
        <div style="font-size:14px;font-weight:700;letter-spacing:-.03em;margin-top:3px">${esc(f.name)} ›</div></button>`).join('')}
    </div>
  </div>
  ${siteFooter()}`;
}

/* E5 — 슬롯이 덜 찼을 때 */
function renderCompareEmpty(one) {
  const recent = state.recent.map(id => FOODS.find(f => f.id === id)).filter(Boolean).filter(f => !state.compare.includes(f.id)).slice(0, 3);
  return `
  <div class="top lg"><h1 class="t-page">비교하기</h1></div>
  ${one ? `<div style="display:flex;align-items:stretch;gap:8px;padding:20px var(--screenX) 0">
    ${slotView(one, 'A')}
    <span style="align-self:center;width:30px;height:30px;border-radius:50%;background:var(--purple900);color:#fff;font-size:11px;font-weight:800;display:grid;place-items:center;flex-shrink:0">VS</span>
    ${slotView(null, 'B')}
  </div>` : ''}
  <div class="empty">
    ${one ? '' : `<div class="orb">${icon('compare', 38)}</div>`}
    <h2>하나만 있으면 비교가 안 돼요</h2>
    <p>지금 먹는 사료를 골라두면
바꿀 때마다 바로 비교할 수 있어요.</p>
    <div class="acts">
      <button class="btn pri press" data-pick-slot="${state.compare.length}">비교할 사료 고르기</button>
      ${recent.length ? `<button class="btn ghost press" data-recent-sheet>최근 본 사료에서 고르기</button>` : ''}
    </div>
  </div>
  ${siteFooter()}`;
}

/* ═══════════════════════════════════════════════════════
   05 맞춤 추천 입력 — 한 화면
   ═══════════════════════════════════════════════════════
   5스텝으로 나눴더니 뎁스가 깊어 되돌아가기가 번거로웠다.
   입력 항목이 일곱 개뿐이라 한 화면에 다 놓고 스크롤로 훑게 한다.
   값은 바꿀 때마다 draft 에 들어가고, '추천 받기' 를 눌러야 확정된다. */
const CONCERN_OPTS = [
  ['skin', '피부가 자주 붉어져요'], ['eye_tear', '눈물자국이 심해요'], ['digestive', '변이 무르고 잦아요'],
  ['weight', '체중이 늘고 있어요'], ['joint', '관절이 약해요'], ['senior', '나이가 많아요'],
  ['picky_eater', '잘 안 먹어요'], ['value', '가성비가 중요해요'], ['none', '딱히 없어요']
];
const ALLERGEN_OPTS = ['닭', '소고기', '양고기', '연어', '오리', '옥수수', '밀', '대두', '유제품'];
const ACTIVITY_OPTS = [['low', '거의 실내'], ['mid', '하루 30분~1시간'], ['high', '한 시간 이상']];
const AGE_OPTS = [['puppy', '퍼피 ~1세'], ['adult', '성견 1~7세'], ['senior', '시니어 7세+']];

function renderWizard() {
  const d = state.wizard.data;
  const chips = (opts, key, multi) => {
    const cur = multi ? new Set(d[key] || []) : new Set(d[key] ? [d[key]] : []);
    return `<div class="concerns">${opts.map(o => {
      const [k, label] = Array.isArray(o) ? o : [o, o];
      return `<button class="chip press${cur.has(k) ? ' on' : ''}" data-wz-set="${key}" data-wz-val="${esc(k)}" data-wz-multi="${multi ? 1 : ''}">${esc(label)}</button>`;
    }).join('')}</div>`;
  };
  const label = (t, sub) => `<div style="margin-top:32px">
    <div class="t-sub">${t}${sub ? ` <span class="t-caption c-cap" style="font-weight:600">${sub}</span>` : ''}</div></div>`;

  return `
  <div class="top icons" style="align-items:center">
    <button class="iconbtn press" data-back>${icon('chevronRight', 24, 'ui')}</button>
    <h1 class="t-page" style="flex:1">우리 아이를 알려주세요</h1>
  </div>
  <div style="padding:12px var(--screenX) 0">
    <p class="t-bodySm c-sub">몇 가지만 알려주시면 맞는 사료를 골라드려요. 회원가입 없이도 돼요.</p>

    ${label('아이 이름', '선택')}
    <input class="wz-in" id="wz-name" style="margin-top:12px" placeholder="이름 (선택)" value="${esc(d.name || '')}">

    ${label('견종', '선택')}
    <input class="wz-in" id="wz-breed" style="margin-top:12px" placeholder="예) 말티즈 (선택)" value="${esc(d.breed || '')}">

    ${label('나이')}
    <div style="margin-top:12px">${chips(AGE_OPTS, 'ageGroup', false)}</div>

    ${label('몸무게')}
    <div style="display:flex;align-items:center;gap:10px;margin-top:12px">
      <div style="width:110px;height:56px;border-radius:var(--rInput);background:var(--surfaceInput);display:grid;place-items:center">
        <input id="wz-kg" type="number" inputmode="decimal" step="0.1" min="0.5" max="90" value="${esc(d.kg ?? '')}"
          placeholder="5.0" style="width:100%;text-align:center;font-size:20px;font-weight:800;letter-spacing:-.04em">
      </div>
      <span class="t-caption c-sub">kg</span>
      <span class="t-caption c-cap" id="wz-kg-msg" style="flex:1">0.5~90kg 사이로 적어주세요</span>
    </div>

    ${label('지금 고민', '여러 개 선택 가능')}
    <div style="margin-top:12px">${chips(CONCERN_OPTS, 'concerns', true)}</div>

    ${label('활동량', '급여량 계산에 써요')}
    <div style="margin-top:12px">${chips(ACTIVITY_OPTS, 'activity', false)}</div>

    ${label('피해야 할 원료', '고른 원료가 든 사료는 빼드려요')}
    <div style="margin-top:12px">${chips(ALLERGEN_OPTS, 'allergens', true)}</div>
  </div>
  <div class="dock col">
    <!-- 결과 화면의 '다시 분석하기' 와 같은 말을 쓰면 이 버튼이 초기화처럼 읽힌다.
         이건 입력을 확정하고 결과로 가는 버튼이라 그렇게 말해야 한다. -->
    <button class="btn dark press" data-wz-submit>${state.pet ? '이 조건으로 다시 찾기' : '맞춤 사료 추천받기'}</button>
    <p class="t-caption c-cap" style="text-align:center">입력한 정보는 맞춤 추천에만 사용해요</p>
  </div>`;
}

/* ═══ 06 추천 결과 ═══ */
/* kg당 가격을 0~1 로 환산한다. 1 이 가장 싸다.
   구간은 루브릭의 가성비 기준과 같은 눈금을 쓴다(1만/1.6만/3.2만/4.5만). */
function valueScale(pKg) {
  if (pKg == null) return null;
  if (pKg <= 10000) return 1;
  if (pKg <= 16000) return 0.75;
  if (pKg <= 32000) return 0.5;
  if (pKg <= 45000) return 0.25;
  return 0;
}

function matchScore(f, pet) {
  let s = 50;
  const d = DETAIL[f.id] || {};
  const concerns = (pet.concerns || []).filter(c => c !== 'none');
  for (const c of concerns) {
    if (c === 'value') continue;                  /* 가격은 아래에서 따로 본다 */
    if ((d.funcIngr?.[c] || []).length) s += 12;
    if ((f.concerns || []).includes(c)) s += 6;
  }
  if ((pet.allergens || []).some(a => a !== 'none' && (d.ingr || []).some(i => i.name.includes(a)))) s -= 40;
  if (cautionState(f).k === 'none') s += 10;
  s += Math.round((f.score ?? 0) * 1.5);          /* 내부 점수는 가중치로만 */

  /* 가성비를 고민으로 골랐으면 kg당 가격을 크게 본다.
     이게 없으면 점수만 높은 비싼 사료가 늘 1등이 된다 — 실제로 그랬다.
     가격을 모르는 사료는 올려줄 근거가 없으니 중간으로 둔다. */
  if (concerns.includes('value')) {
    const v = valueScale(f.price?.pKg);
    s += v == null ? -6 : Math.round((v - 0.5) * 44);
  }
  return Math.max(5, Math.min(99, s));
}
function renderResult() {
  const pet = state.pet;
  if (!pet) return renderProfileEmpty();
  /* 처방식은 맞춤 추천에서 뺀다. 질환 관리용이라 수의사 처방 없이 '우리 아이 맞춤 1위' 로
     내밀 사료가 아니다. 검색과 홈의 '처방식' 칩으로는 그대로 찾을 수 있다. */
  const ranked = FOODS.filter(f => analysisState(f) === 'analyzed' && !f.rx)
    .map(f => ({ f, m: matchScore(f, pet) })).sort((a, b) => b.m - a.m);
  const [top, ...rest] = ranked;
  if (!top) return renderProfileEmpty();
  const reasons = matchReasons(top.f, pet);

  return `
  <div class="top lg" style="align-items:center;gap:11px">
    <div style="width:44px;height:44px;border-radius:50%;background:var(--surface);display:grid;place-items:center;color:var(--ink25)">${icon('dog', 22)}</div>
    <div style="flex:1;min-width:0">
      <div class="t-item">${esc(pet.name || '우리 아이')}</div>
      <div class="t-micro c-mute" style="font-weight:600">${[pet.breed, pet.age ? pet.age + '살' : null, pet.kg ? pet.kg + 'kg' : null].filter(Boolean).join(' · ')}</div>
    </div>
    <button class="chip press" data-edit-pet>다시 분석하기</button>
  </div>

  <div style="padding:24px var(--screenX) 0">
    <h1 class="t-product" style="white-space:pre-line">${esc(headline(pet))}</h1>
  </div>

  <div class="sec">
    <button class="press" data-go-detail="${top.f.id}" style="width:100%;text-align:left;border-radius:var(--rCardLg);box-shadow:var(--outline);overflow:hidden">
      <div style="background:#fff;height:180px;display:grid;place-items:center;position:relative;box-shadow:var(--imageWell)">
        ${/^https?:/.test(top.f.thumb || '') ? `<img src="${esc(top.f.thumb)}" alt="" style="height:150px;object-fit:contain">` : ''}
        <span style="position:absolute;top:12px;left:12px;height:26px;padding:0 11px;border-radius:999px;background:var(--purple900);color:#fff;font-size:11px;font-weight:800;display:inline-flex;align-items:center">${esc(pet.name || '우리 아이')} 맞춤 1위</span>
      </div>
      <div style="padding:16px">
        <div class="t-micro c-mute">${esc(top.f.brand)}</div>
        <div style="display:flex;align-items:flex-end;justify-content:space-between;gap:10px;margin-top:3px">
          <div style="font-size:18px;font-weight:800;letter-spacing:-.04em;min-width:0">${esc(top.f.name)}</div>
          <div style="text-align:right;flex-shrink:0">
            <div style="font-size:22px;font-weight:800;letter-spacing:-.04em;color:var(--purple700);line-height:1">${top.m}%</div>
            <div class="t-tag c-mute" style="margin-top:3px">${esc(pet.name || '우리 아이')} 매칭</div>
          </div>
        </div>
        <div style="margin-top:14px;display:flex;flex-direction:column;gap:8px">
          ${reasons.map(r => `<div style="display:flex;gap:8px;align-items:flex-start">
            <span style="width:16px;height:16px;border-radius:50%;background:var(--purple100);color:var(--purple700);display:grid;place-items:center;flex-shrink:0;margin-top:2px">${icon('check', 10)}</span>
            <span class="t-bodySm">${esc(r)}</span></div>`).join('')}
        </div>
      </div>
    </button>
  </div>

  <div class="sec lg">
    <h2 class="t-section">다음 후보</h2>
    <div style="margin-top:8px">
      ${rest.slice(0, 2).map(({ f, m }) => `<button class="row press" data-go-detail="${f.id}">
        ${well(f, 44)}
        <span class="row-b"><span class="row-name" style="display:block">${esc(f.brand)} ${esc(f.name)}</span>
        <!-- 퍼센트에는 반드시 아이 이름을 붙인다. 이름이 없으면 제품 점수처럼 읽힌다. -->
        <span class="row-meta">${esc(pet.name || '우리 아이')} 매칭 ${m}% · ${esc(nextReason(f, top.f))}</span></span>
        ${icon('chevronRight', 16, 'chev')}</button>`).join('')}
    </div>
  </div>
  ${siteFooter()}`;
}
function headline(pet) {
  const cs = (pet.concerns || []).filter(c => c !== 'none');
  const KO = { skin: '피부', eye_tear: '눈물', digestive: '소화', weight: '체중', joint: '관절' };
  if (!cs.length) return '주의성분이 적고\n영양이 고른 사료예요';
  /* '눈물와 관절를' 처럼 조사가 어긋나면 문장이 대번에 어색해진다 */
  const words = cs.slice(0, 2).map(c => KO[c] || c);
  const joined = words.length === 2
    ? `${words[0]}${josa(words[0], '과', '와')} ${words[1]}`
    : words[0];
  return `${joined}${josa(joined, '을', '를')} 함께 보면\n이 사료가 가장 맞아요`;
}
function matchReasons(f, pet) {
  const d = DETAIL[f.id] || {}, out = [];
  for (const c of (pet.concerns || [])) {
    const items = d.funcIngr?.[c] || [];
    if (items.length) {
      const names = items.map(x => x.n).join('·');
      out.push(`${names}${josa(names, '이', '가')} 들어 있어 도움될 수 있어요`);
    }
  }
  if ((pet.concerns || []).includes('value') && f.price?.pKg) {
    const v = valueScale(f.price.pKg);
    out.unshift(v >= 0.75 ? `kg당 ${won(f.price.pKg)}원으로 저렴한 편이에요`
      : v >= 0.5 ? `kg당 ${won(f.price.pKg)}원으로 보통 수준이에요`
        : `kg당 ${won(f.price.pKg)}원이라 가격은 높은 편이에요`);
  }
  if (cautionState(f).k === 'none') out.push('주의성분으로 볼 원료가 없어요');
  if (f.price?.pKg) out.push(`100g당 ${won(per100g(f))}원 · 하루 약 ${feedingNumbers(f).daily}g`);
  return out.slice(0, 3);
}
function nextReason(f, top) {
  if ((f.price?.pKg ?? 9e9) < (top.price?.pKg ?? 9e9)) return '가격이 조금 더 낮아요';
  if (cautionState(f).k === 'none') return '주의성분이 없어요';
  return '성분 구성이 비슷해요';
}
/* E6 */
function renderProfileEmpty() {
  return `<div class="top lg"><h1 class="t-page">맞춤 추천</h1></div>
  <div class="empty">
    <div class="orb">${icon('dog', 38)}</div>
    <h2>우리 아이를 아직\n모르고 있어요</h2>
    <p>몸무게·나이·고민 다섯 가지만 알려주시면
맞는 사료를 골라드릴게요. 1분이면 돼요.</p>
    <div class="acts">
      <button class="btn pri press" data-edit-pet>우리 아이 등록하기</button>
      <button class="btn ghost press" data-go="search">등록 없이 둘러보기</button>
    </div>
  </div>
  ${siteFooter()}`;
}

/* ═══ 콘텐츠 ═══ */
const articles = () => (typeof ARTICLES !== 'undefined' ? ARTICLES : []);

/* 읽는 데 걸리는 시간 — 한국어는 분당 500자 정도로 잡는다 */
function readMin(a) { return Math.max(1, Math.round((a.body || '').length / 500)); }

/* ═══ 콘텐츠 표지·에디터 ═══
   글마다 사진이 없어 아이콘 상자만 반복됐다 — '읽고 싶은 느낌' 이 안 났다(대표 피드백).
   분류별 색 바탕 + 큰 아이콘으로 표지를 그린다. 제조사 사진을 쓰지 않으니 저작권 걱정이 없고,
   글에 cover(이미지 주소)를 넣으면 그 사진이 우선한다. 색은 팔레트 토큰만 쓴다. */
const COVER_TONE = {
  '성분 가이드': ['var(--blue100)', 'var(--icBlue)'], '영양': ['var(--safeBg)', 'var(--icGreen)'],
  '건강 고민': ['var(--purple100)', 'var(--purple700)'], '사료 종류': ['var(--surface)', 'var(--icIndigo)'],
  '구매 팁': ['var(--cautionBg)', 'var(--icOrange)'], '생애주기': ['var(--blue50)', 'var(--icPink)']
};
/* AI 일러스트 표지(Higgsfield, 토스식 미니멀 — 대표 결정 2026-10-08). 글 id → 그림. 없으면 아이콘 표지. */
const COVER_IMG = { 'label-read': 1, 'allergy': 1, 'tear-stain': 1, 'food-types': 1, 'price-gap': 1,
  'senior-vs': 1, 'additives': 1, 'carb-grainfree': 1, 'life-stage': 1, 'price-per-kg': 1, 'weight-manage': 1, 'rx-when': 1,
  'label-anatomy-1': 1, 'label-anatomy-2': 1 };
/* 표지가 아직 없는 새 글은 분류 기본 그림을 쓴다 — 아이콘 상자가 다시 보이지 않게(대표 피드백 2026-10-08) */
const COVER_CAT = { '성분 가이드': 'cat-guide', '생애주기': 'cat-life', '영양': 'cat-nutri', '건강 고민': 'cat-health', '사료 종류': 'cat-types', '구매 팁': 'cat-buy' };
function articleCover(a, cls = '') {
  const key = COVER_IMG[a.id] ? a.id : (COVER_CAT[a.cat] || 'cat-guide');
  const src = a.cover || `assets/covers/${key}.webp?v=8`;
  if (/^(https?:|assets\/)/.test(src)) return `<span class="ac ${cls}"><img src="${esc(src)}" alt="" loading="lazy"></span>`;
  const [bg, fg] = COVER_TONE[a.cat] || ['var(--surface)', 'var(--ink70)'];
  return `<span class="ac ${cls}" style="--cbg:${bg};--cfg:${fg}" aria-hidden="true">
    <span class="ac-b1"></span><span class="ac-b2"></span>${icon(a.ico || 'book', 48)}</span>`;
}
const EDITOR_AV = `<span class="ed-av" aria-hidden="true"><svg viewBox="0 0 58 58">${LOGO_GRAD}<circle cx="29" cy="29" r="29" fill="url(#bstg)"/><g fill="#fff" transform="translate(0 2)"><circle cx="19.5" cy="21" r="3.6"/><circle cx="25.8" cy="16" r="3.8"/><circle cx="32.6" cy="16" r="3.8"/><circle cx="38.8" cy="21" r="3.6"/><path d="M29.2 24c6 0 10 5 10 9.5 0 3.5-3 5-5.5 4.2-2.2-.7-3-1.2-4.5-1.2s-2.3.5-4.5 1.2C22.2 38.5 19.2 37 19.2 33.5c0-4.5 4-9.5 10-9.5z"/></g></svg></span>`;
/* 날짜가 있으면 '3일 전', 없으면 읽는 시간만. 날짜를 지어내지 않는다. */
function articleWhen(a) {
  if (!a.date) return `약 ${readMin(a)}분`;
  const d = Math.floor((Date.now() - new Date(a.date + 'T00:00:00+09:00')) / 86400e3);
  const ago = d <= 0 ? '오늘' : d < 7 ? `${d}일 전` : a.date.replace(/-/g, '.');
  return `${ago} · 약 ${readMin(a)}분`;
}

/* 목록 — 토스 리서치형 피드(대표 결정 2026-10-08): 채널(분류)·시간 → 제목 → 요약 3줄 → 큰 표지.
   채널 아바타는 분류 색 + 아이콘. */
function chAvatar(a) {
  const [bg, fg] = COVER_TONE[a.cat] || ['var(--surface)', 'var(--ink70)'];
  return `<span class="tf-av" style="background:${bg};color:${fg}">${icon(a.ico || 'book', 18)}</span>`;
}
function renderContent() {
  const list = articles();
  const cats = [...new Set(list.map(a => a.cat).filter(Boolean))];
  const cur = state.articleCat;
  const shown = cur ? list.filter(a => a.cat === cur) : list;

  const chips = [`<button class="chip press${cur ? '' : ' on'}" data-acat="">전체<em>${list.length}</em></button>`,
  ...cats.map(c => `<button class="chip press${cur === c ? ' on' : ''}" data-acat="${esc(c)}">${esc(c)}</button>`)].join('');

  return `<div class="top lg"><h1 class="t-page">사료, 제대로 알기</h1></div>
  <p class="t-bodySm c-sub" style="padding:6px var(--screenX) 0">헷갈렸던 것들을 쉽게 풀어드려요</p>
  <div class="chiprow" style="margin-top:20px">${chips}</div>
  ${shown.length ? `<div class="tf">${shown.map(a => `
    <button class="tf-item press" data-article="${esc(a.id)}">
      <span class="tf-ch">${chAvatar(a)}<span><b>${esc(a.cat || '읽을거리')}</b><small>${esc(articleWhen(a))}</small></span></span>
      <span class="tf-t">${esc(a.title)}</span>
      ${a.excerpt ? `<span class="tf-x">${esc(a.excerpt)}</span>` : ''}
      ${articleCover(a, 'ac-wide')}
    </button>`).join('')}</div>`
    : `<div class="empty"><div class="orb neutral">${icon('book', 38)}</div>
         <h2>준비 중이에요</h2><p>사료를 고를 때 도움되는 글을 쓰고 있어요.</p></div>`}
  ${siteFooter()}`;
}

/* ═══ 글 속 사료 카드·비교표 ═══
   글쓴이(콘텐츠팀)는 id 대신 '브랜드 이름' 으로 적어도 된다 — [[사료 지위픽 에어드라이 고등어&양고기]].
   못 찾은 사료는 조용히 빠진다(없는 사료를 지어내지 않게). 숫자는 전부 발행된 데이터에서 읽는다 —
   글에 숫자를 따로 적으면 사료 정보가 바뀔 때 글만 옛 숫자로 남는다. */
const foodKey = s => String(s || '').toLowerCase().replace(/[^0-9a-z가-힣]/g, '');
function findFood(token) {
  const t = String(token || '').trim(), k = foodKey(t);
  if (!k) return null;
  return FOODS.find(f => f.id === t)
    || FOODS.find(f => foodKey(f.brand + f.name) === k)
    || (k.length >= 4 ? FOODS.find(f => foodKey(f.brand + f.name).includes(k)) : null) || null;
}
function embedFoods(args) {
  const seen = new Set();
  return String(args).split(/\s*,\s*/).map(findFood).filter(f => f && !seen.has(f.id) && seen.add(f.id));
}
function mdEmbed(kind, args) {
  const list = embedFoods(args);
  if (!list.length) return '';
  if (kind === '비교' && list.length >= 2) return embedCompare(list.slice(0, 3));
  if (kind === '대결' && list.length >= 2) return embedVs(list.slice(0, 2));
  return `<div class="md-foods">${list.map(f => `<button class="md-food press" data-go-detail="${f.id}">
    ${well(f, 64)}
    <span class="md-food-b">
      <span class="r-br">${esc(f.brand)}</span>
      <span class="r-nm">${esc(f.name)}</span>
      <span class="r-tags">${cautionTag(f)}${rankFacts(f).slice(0, 1).map(t => `<span class="tag">${esc(t)}</span>`).join('')}</span>
    </span>
    <span class="md-food-p">${f.price?.pKg ? `<b>${won(per100g(f))}원</b><small>100g</small>` : '<small>가격 확인 중</small>'}</span>
  </button>`).join('')}</div>`;
}
/* [[대결 A, B]] — 두 사료를 비교함에 담고 비교 화면(상황별 판단)으로 바로 보낸다.
   비교함에 있던 사료는 이 둘로 바뀐다. 누르기 전엔 아무것도 담지 않는다. */
function embedVs([a, b]) {
  const side = (f, k) => `<span class="md-vs-s">${well(f, 56)}<small>${k} · ${esc(f.brand)}</small><b>${esc(f.name)}</b></span>`;
  return `<button class="md-vs press" data-go-vs="${a.id},${b.id}">
    <span class="md-vs-h">${side(a, 'A')}<span class="md-vs-x">VS</span>${side(b, 'B')}</span>
    <span class="md-vs-cta">비교 화면에서 상황별로 보기 ${icon('chevronRight', 16)}</span>
  </button>`;
}
function embedCompare(list) {
  const D = f => DETAIL[f.id] || {};
  const first = f => (D(f).ingr || [])[0]?.name.replace(/\s*\(.*$/, '') || '—';
  const pct = v => v == null ? '—' : `${Math.round(v * 10) / 10}%`;
  const rows = [
    ['첫 원료', f => esc(first(f))],
    ['조단백', f => pct(D(f).nutrient?.protein)],
    ['탄수화물', f => pct(D(f).nutrient?.dmCarb), '건물 기준 추정'],
    ['주의성분', f => cautionTag(f)],
    ['100g당', f => f.price?.pKg ? `<b>${won(per100g(f))}원</b>` : '—']
  ];
  return `<div class="md-cmp" style="--n:${list.length}">
    <div class="md-cmp-h"><span></span>${list.map(f => `<button class="press" data-go-detail="${f.id}">${well(f, 56)}<b>${esc(f.brand)}</b><span>${esc(f.name)}</span></button>`).join('')}</div>
    ${rows.map(([k, fn, sub]) => `<div class="md-cmp-r"><span class="k">${k}${sub ? `<small>${sub}</small>` : ''}</span>${list.map(f => `<span>${fn(f)}</span>`).join('')}</div>`).join('')}
  </div>`;
}

/* 본문은 마크다운의 아주 좁은 갈래만 쓴다 — ###, -, >, 1., **강조**.
   라이브러리를 붙이는 대신 쓰는 문법만 직접 옮긴다. 값을 먼저 이스케이프하고
   그 다음에 태그를 만들기 때문에 본문에 태그를 적어도 그대로 글자로 나온다.

   ── 줄바꿈은 문단을 끊지 않는다 ──
   예전엔 줄 하나를 블록 하나로 봤다. 그래서 원고에서 보기 좋으라고 접어 쓴 줄이
   화면에서 따로 떨어져 나왔다 — 목록 항목이 두 줄이면 둘째 줄이 목록 밖으로
   튀어나와 들여쓰기가 어긋났다. 아티클 10편에 42군데, 약관·방침에 29군데였다.
   빈 줄이 나올 때까지는 같은 블록으로 잇는다(마크다운의 원래 규칙이다). */
function mdToHtml(src) {
  /* ==핵심 문장== → 형광펜(토스형). 한 문단에 한 번 정도만 쓴다. */
  const inline = t => esc(t)
    .replace(/==(.+?)==/g, '<mark class="hl">$1</mark>')
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/`(.+?)`/g, '<code>$1</code>');

  const out = [];
  let list = null;      /* 'ul' | 'ol' | null */
  let buf = null;       /* 아직 안 닫은 블록 { kind, text } */

  const flush = () => {
    if (!buf) return;
    const t = inline(buf.text);
    out.push(buf.kind === 'li' ? `<li>${t}</li>`
      : buf.kind === 'q' ? `<blockquote class="md-quote">${t}</blockquote>`
        : `<p class="md-p">${t}</p>`);
    buf = null;
  };
  const closeList = () => { flush(); if (list) { out.push(`</${list}>`); list = null; } };
  const openList = kind => {
    if (list === kind) flush(); else { closeList(); out.push(`<${kind} class="md-list">`); list = kind; }
  };

  for (const raw of String(src || '').split('\n')) {
    const line = raw.trim();
    if (!line) { closeList(); continue; }

    /* 글 속 사료 — [[사료 이름 또는 id, …]] 카드 / [[비교 A, B(, C)]] 비교표. 한 줄을 통째로 차지한다.
       화면은 mdEmbed(아래)로 카드를 그리고, 검색용 페이지(build-pages)는 같은 문법을 링크 목록으로 바꾼다. */
    /* '*컨센서스 기준' 처럼 별표로 시작하고 바로 글자가 붙은 줄은 작은 각주다(목록 '* ' 와 다르다). */
    const fn = line.match(/^\*(?![\*\s])(.+)$/);
    if (fn) { closeList(); out.push(`<p class="md-fn">*${inline(fn[1])}</p>`); continue; }

    const em = line.match(/^\[\[(사료|비교|대결)\s+(.+?)\]\]$/);
    if (em) { closeList(); out.push(typeof mdEmbed === 'function' ? mdEmbed(em[1], em[2]) : ''); continue; }

    const h = line.match(/^#{2,4}\s+(.*)$/);
    if (h) { closeList(); out.push(`<h3 class="t-section" style="margin:26px 0 10px">${inline(h[1])}</h3>`); continue; }

    const ul = line.match(/^[-*]\s+(.*)$/);
    if (ul) { openList('ul'); buf = { kind: 'li', text: ul[1] }; continue; }

    const ol = line.match(/^\d+\.\s+(.*)$/);
    if (ol) { openList('ol'); buf = { kind: 'li', text: ol[1] }; continue; }

    const q = line.match(/^>\s?(.*)$/);
    if (q) { closeList(); buf = { kind: 'q', text: q[1] }; continue; }

    /* 표시가 없는 줄은 새 블록이 아니라 앞 블록의 이어지는 줄이다.
       한글은 줄 끝에서 공백 없이 이어지는 게 자연스럽지만, 영문·숫자가 붙어
       있으면 단어가 들러붙는다. 공백 하나로 잇고 브라우저가 접게 둔다. */
    if (buf) { buf.text += ' ' + line; continue; }
    buf = { kind: 'p', text: line };
  }
  closeList();
  return out.join('');
}

/* ═══ 푸터 ═══

   쿠팡 파트너스 고지가 급여량·가격 탭 안쪽에만 있었다. 공정위 추천·보증
   심사지침은 '소비자가 쉽게 인식할 수 있는 위치' 를 요구하는데, 탭 하나
   안쪽은 그렇다고 보기 어렵다. 탭이 있는 화면 아래에 상시로 둔다.

   사업자정보는 SITE 에 값이 있는 줄만 나온다. 비어 있으면 그 줄이 통째로
   빠진다 — '준비 중' 같은 말을 대신 넣지 않는다. 없는 걸 있는 것처럼
   보이게 하는 쪽이 비어 있는 것보다 나쁘다. */
function siteFooter() {
  const biz = [
    SITE.name && ['상호', SITE.name],
    SITE.owner && ['대표', SITE.owner],
    SITE.bizNo && ['사업자등록번호', SITE.bizNo],
    SITE.mailOrderNo && ['통신판매업 신고', SITE.mailOrderNo],
    SITE.address && ['주소', SITE.address]
  ].filter(Boolean);

  return `<footer class="foot">
    <p class="foot-ad">이 서비스의 구매 링크는 쿠팡 파트너스 활동의 일환이며,
      이를 통해 일정액의 수수료를 받습니다. <b>수수료는 분석 결과에 영향을 주지 않습니다.</b></p>
    <p class="foot-p">모든 분석은 라벨 표기 성분 기준의 참고 정보예요.
      진단이나 처방이 아니며, 건강 문제는 수의사와 상담해주세요.</p>
    <nav class="foot-nav">
      <button class="press" data-go="terms">이용약관</button><span aria-hidden="true">·</span>
      <button class="press" data-go="privacy"><b>개인정보처리방침</b></button>
      ${SITE.email ? `<span aria-hidden="true">·</span>
        <a href="mailto:${esc(SITE.email)}">문의</a>` : ''}
    </nav>
    ${biz.length ? `<p class="foot-p">${biz.map(([k, v]) => `${k} ${esc(v)}`).join(' · ')}</p>` : ''}
    <p class="foot-p">© ${new Date().getFullYear()} 발사탕</p>
  </footer>`;
}

/* 약관·방침 — 콘텐츠 상세와 같은 틀을 쓴다. 렌더러를 새로 만들지 않는다. */
function renderLegal(key) {
  const doc = LEGAL[key];
  if (!doc) return renderHome();
  return `
  <div class="top icons">
    <button class="iconbtn press" data-back>${icon('chevronRight', 24, 'ui')}</button>
    <h1 class="t-item" style="flex:1">${esc(doc.title)}</h1>
  </div>
  <div style="padding:calc(14px + env(safe-area-inset-top)) var(--screenX) 0">
    <h2 class="t-product">${esc(doc.title)}</h2>
    <p class="t-caption c-sub" style="margin-top:8px">시행일 ${esc(doc.updatedAt)}</p>
  </div>
  <div class="sec md">${mdToHtml(doc.body)}</div>
  ${key === 'privacy' && window.Track ? `<div class="sec">
    <h2 class="t-section">사용 기록</h2>
    <p class="md-p">지금 이 기기는 사용 기록을 <b>${Track.isOn() ? '보내고 있어요' : '보내지 않아요'}</b>.</p>
    <button class="btn press" style="margin-top:12px" data-track-toggle>${Track.isOn() ? '기록 끄기' : '기록 다시 켜기'}</button>
  </div>` : ''}
  ${/* 문의처는 문서에 적어 두지 않고 여기서 붙인다. 이메일이 없으면 이 칸도
       없다 — 없는 연락처를 적으면 이의제기 경로가 있는 척하는 셈이다. */''}
  ${SITE.email ? `<div class="sec"><h2 class="t-section">문의</h2>
    <p class="md-p">틀린 내용을 발견하셨거나 궁금한 점이 있으면
      <a href="mailto:${esc(SITE.email)}">${esc(SITE.email)}</a> 으로 알려주세요.</p></div>` : ''}
  ${siteFooter()}`;
}

/* 03-1 콘텐츠 상세 */
/* 글 화면 — 토스 리서치형: #분류 → 큰 제목 → 날짜·읽는 시간 → 에디터 인사 → 굵은 첫 문단(요약) → 본문
   → '이번 글, 어떠셨나요?' → 함께 읽으면 좋은 글. 추천 수는 모으는 곳이 없어 보여 주지 않는다(지어내지 않는다). */
const VOTE_KEY = 'balsatang.votes';
const getVotes = () => { try { return JSON.parse(localStorage.getItem(VOTE_KEY) || '{}'); } catch { return {}; } };
function renderArticle() {
  const a = articles().find(x => x.id === state.articleId);
  if (!a) return renderContent();

  /* 본문에 사료 카드를 넣은 글은 아래 '관련 사료' 를 또 붙이지 않는다(같은 사료가 두 번 나온다). */
  const hasEmbed = /^\s*\[\[(사료|비교|대결)\s/m.test(a.body || '');
  let related = [];
  if (!hasEmbed) {
    try { related = FOODS.filter(f => { try { return a.match?.(f); } catch { return false; } }).slice(0, 3); }
    catch { related = []; }
  }
  const others = articles().filter(x => x.id !== a.id);
  const next = [...others.filter(x => x.cat === a.cat), ...others.filter(x => x.cat !== a.cat)].slice(0, 3);
  const vote = getVotes()[a.id];

  return `
  <div class="top icons">
    <button class="iconbtn press" data-back>${icon('chevronRight', 24, 'ui')}</button>
    <span style="flex:1"></span>
    <button class="iconbtn press" data-share-article="${esc(a.id)}" aria-label="공유">${icon('share', 22, 'ui')}</button>
  </div>
  <article class="art">
    <span class="art-tag">#${esc(a.cat || '읽을거리')}</span>
    <h2 class="art-t">${esc(a.title)}</h2>
    <div class="art-meta">${esc(articleWhen(a))}</div>
    <div class="art-hello">${EDITOR_AV}<p>안녕하세요,<br>발사탕 에디터입니다.</p></div>
    ${a.excerpt ? `<p class="art-lead">${esc(a.excerpt)}</p>` : ''}
    <div class="md art-body">${mdToHtml(a.body)}</div>
  </article>
  ${related.length ? `<div class="sec">
    <h2 class="t-section">이 글과 관련된 사료</h2>
    <div style="margin-top:12px">${related.map(f => `
      <button class="row press" data-go-detail="${f.id}">
        ${well(f, 44)}
        <span class="row-b">
          <span class="row-brand">${esc(f.brand)}</span>
          <span class="row-name" style="display:block">${esc(f.name)}</span>
        </span>${icon('chevronRight', 16, 'chev')}</button>`).join('')}</div>
  </div>` : ''}
  <div class="art-vote" id="art-vote">
    <b>이번 글, 어떠셨나요?</b>
    <span>${vote ? '의견 고마워요. 다음 글에 반영할게요.' : '눌러 주시면 다음 글에 반영할게요'}</span>
    <div><button class="press${vote === 'up' ? ' on' : ''}" data-article-vote="up" data-id="${esc(a.id)}">${icon('star', 18)}추천</button>
      <button class="press${vote === 'down' ? ' on' : ''}" data-article-vote="down" data-id="${esc(a.id)}">비추천</button></div>
  </div>
  <p class="art-disc">이 글은 일반적인 정보예요. 아이가 아프거나 처방식을 먹고 있다면 수의사와 상의해 주세요.</p>
  ${next.length ? `<div class="art-next">
    <h2 class="t-section">함께 읽으면 좋은 글</h2>
    ${next.map(x => `
      <button class="ct-row press" data-article="${esc(x.id)}">
        <span class="ct-rb"><span class="ct-t">${esc(x.title)}</span>
          <span class="ct-m ct-ch">${chAvatar(x)}${esc(x.cat || '읽을거리')}</span></span>
        ${articleCover(x, 'ac-sq')}
      </button>`).join('')}
    <button class="art-more press" data-go="content">다른 콘텐츠 보기</button>
  </div>` : ''}`;
}

/* ═══════════════════════════════════════════════════════
   렌더 + 이벤트
   ═══════════════════════════════════════════════════════ */
const VIEW = {
  home: renderHome, search: renderSearch, detail: renderDetail,
  compare: renderCompare, custom: () => state.pet ? renderResult() : renderProfileEmpty(),
  wizard: renderWizard, content: renderContent, article: renderArticle,
  terms: () => renderLegal('terms'), privacy: () => renderLegal('privacy')
};
const TAB_META = [['home', '홈', 'house'], ['compare', '비교', 'compare'], ['content', '콘텐츠', 'book'], ['custom', '맞춤', 'paw']];


/* 검색 결과 영역만 다시 그렸을 때 그 안의 버튼을 다시 잇는다.
   검색 입력칸은 이 영역 밖에 있어서 건드리지 않는다 — 한글 조합이 끊기면 안 된다. */
function wireSearchResults() {
  const b = $('#s-body');
  if (!b) return;
  const on = (sel, fn) => $$(sel, b).forEach(el => el.addEventListener('click', fn));
  on('[data-go-detail]', e => go('detail', { id: e.currentTarget.dataset.goDetail }));
  on('[data-filter]', e => {
    const k = e.currentTarget.dataset.filter;
    if (!k) state.filters.clear();
    else state.filters.has(k) ? state.filters.delete(k) : state.filters.add(k);
    repaintSearchResults();
  });
  on('[data-sort]', () => openSortSheet());
  on('[data-request]', e => submitRequest(e.currentTarget.dataset.request, { query: state.query, id: state.detailId }));
  on('[data-clear-search]', () => { state.query = ''; state.filters.clear(); const q = $('#q'); if (q) q.value = ''; repaintSearchResults(); q?.focus(); });
  on('[data-go]', e => go(e.currentTarget.dataset.go));
}

/* 검색 화면은 결과만 갈아끼운다.

   #view 를 통째로 다시 그리면 입력칸이 문서에서 잠깐 떨어져 나간다. 노드를
   붙잡았다가 도로 꽂아도 소용없다 — 떨어지는 순간 브라우저가 한글 조합을
   취소해서 'ㅈㅣㅇㅜㅍㅣㄱ' 처럼 자모가 흩어진다.
   그래서 검색어가 바뀔 때는 결과 영역만 새로 그린다. */
function repaintSearchResults() {
  const body = $('#s-body');
  if (!body) { render(); return; }
  body.innerHTML = searchBodyHtml();
  wireSearchResults();
  window.Track?.search(state.query, searchResults().length);
}

function render() {
  const s = state.screen || 'home';
  const view = $('#view');
  view.innerHTML = (VIEW[s] || renderHome)();
  const bar = $('#tabbar');
  /* 하단 탭은 모든 화면에 있다. 예전엔 네 화면에만 뒀는데, 사료 상세나 글을
     보다가 다른 곳으로 가려면 뒤로가기를 여러 번 눌러야 했다. */
  bar.hidden = false;
  const lit = TAB_PARENT[s] ?? state.tab;
  bar.innerHTML = TAB_META.map(([k, l, ic]) =>
    `<button data-tab="${k}" class="${lit === k ? 'on' : ''}">${icon(ic, 22, 'ui')}<span>${l}</span></button>`).join('');

  /* 본문 끝이 고정 바 아래로 숨지 않게 그만큼 여백을 준다.
     독이 있는 화면은 독이 탭 위에 얹히므로 둘을 합한 만큼 비운다. */
  const dock = $('.dock', view);
  view.classList.add('has-tabbar');
  view.classList.toggle('has-dock', !!dock);
  syncBars(dock);
  wire();
  logScreen(s);
}

/* 고정 바 높이를 재서 CSS 에 넘긴다. 숫자를 코드에 박으면 라벨이나 글꼴이
   바뀌는 순간 어긋난다 — 독이 탭 위에 얹히는 화면에서 특히 티가 난다. */
function syncBars(dock) {
  const bar = $('#tabbar');
  const root = document.documentElement.style;
  const h = bar.hidden ? 0 : Math.round(bar.getBoundingClientRect().height);
  root.setProperty('--tabbarH', h + 'px');
  /* 탭이 아래를 막고 있으면 독은 홈 인디케이터 여백을 또 줄 필요가 없다. */
  root.setProperty('--dockSafe', bar.hidden ? 'env(safe-area-inset-bottom)' : '0px');
  /* 상세 탭(성분 분석 / 급여량·가격)이 멈춰 설 자리. 위의 .d-bar 바로 밑이어야 하는데
     CSS 에 52px 로 박혀 있었고 실제 높이는 40px 이라 12px 이 늘 비었다. */
  const db = $('.d-bar');
  root.setProperty('--dbarH', db ? Math.round(db.getBoundingClientRect().height) + 'px' : '0px');
  /* ⚠ --dockH 는 반드시 --tabbarH 를 넣은 뒤에 잰다. 독의 아래 여백이 탭 높이를 쓰므로
     순서를 바꾸면 한 박자 전 높이를 재게 된다. */
  root.setProperty('--dockH', dock ? Math.round(dock.getBoundingClientRect().height) + 'px' : '0px');
}

/* 높이는 한 번 재고 끝낼 수 있는 값이 아니다. 아이폰 사파리는 스크롤하면서 주소창을
   접었다 폈다 하고, 그때마다 화면이 다시 잡히는데 예전엔 다시 재는 데가 한 곳도 없었다.
   그래서 스크롤 도중에 독과 탭이 어긋나 두 덩이로 갈라져 보였다. 글꼴이 늦게 뜰 때도
   바 높이가 몇 px 달라진다. 화면을 다시 그리지 않고 높이만 다시 넘긴다. */
function resyncBars() { syncBars($('.dock')); }
addEventListener('resize', resyncBars);
addEventListener('orientationchange', resyncBars);
visualViewport?.addEventListener('resize', resyncBars);
document.fonts?.ready.then(resyncBars);

function wire() {
  const v = $('#view');
  const on = (sel, ev, fn) => $$(sel, v).forEach(el => el.addEventListener(ev, fn));

  on('[data-go]', 'click', e => {
    const t = e.currentTarget.dataset.go;
    if (t === 'custom' && !state.pet) { go('wizard'); return; }
    if (t === 'search') { state.query = ''; state.filters.clear(); }
    go(t);
  });
  on('[data-go-detail]', 'click', e => go('detail', { id: e.currentTarget.dataset.goDetail }));
  on('[data-go-vs]', 'click', e => {
    const ids = e.currentTarget.dataset.goVs.split(',').filter(id => FOODS.some(f => f.id === id));
    if (ids.length !== 2) return;
    state.compare = ids; save(); go('compare');
  });
  on('[data-edit-pet]', 'click', () => { state.wizard = { step: 0, data: { ...(state.pet || {}) } }; go('wizard'); });
  on('[data-back]', 'click', () => history.back());
  on('[data-article]', 'click', e => go('article', { articleId: e.currentTarget.dataset.article }));
  on('[data-acat]', 'click', e => { state.articleCat = e.currentTarget.dataset.acat || null; render(); });
  on('[data-search]', 'click', e => { state.query = e.currentTarget.dataset.search; go('search'); });
  on('[data-concern]', 'click', e => {
    const c = CONCERNS.find(x => x.key === e.currentTarget.dataset.concern);
    state.query = c.key === 'rx' ? '처방식' : c.label.split('·')[0];
    state.filters.clear(); go('search');
  });
  on('[data-filter]', 'click', e => {
    const k = e.currentTarget.dataset.filter;
    if (!k) state.filters.clear();
    else state.filters.has(k) ? state.filters.delete(k) : state.filters.add(k);
    state.screen === 'search' ? repaintSearchResults() : render();
  });
  on('[data-sort]', 'click', () => openSortSheet());
  /* 홈 메뉴 탭·배너 — 검색 결과로 데려가면서 정렬·필터를 미리 걸어 둔다 */
  on('[data-hsort]', 'click', e => { state.query = ''; state.filters.clear(); state.sort = e.currentTarget.dataset.hsort; go('search'); });
  on('[data-hfilter]', 'click', e => { state.query = ''; state.filters.clear(); state.filters.add(e.currentTarget.dataset.hfilter); state.sort = 'recommend'; go('search'); });
  on('[data-hchip]', 'click', e => { state.homeChip = e.currentTarget.dataset.hchip; render(); });
  if (state.screen === 'search') wireSearchResults();
  on('[data-clear-search]', 'click', () => { state.query = ''; state.filters.clear(); render(); $('#q')?.focus(); });
  on('[data-add-compare]', 'click', e => addCompare(e.currentTarget.dataset.addCompare));
  on('[data-drop]', 'click', e => { state.compare = state.compare.filter(x => x !== e.currentTarget.dataset.drop); save(); render(); });
  on('[data-reset-compare]', 'click', () => { state.compare = []; save(); render(); });
  on('[data-dtab]', 'click', e => { state.detailTab = e.currentTarget.dataset.dtab; render(); });
  on('[data-buy]', 'click', e => window.open(e.currentTarget.dataset.buy, '_blank', 'noopener'));
  on('[data-request]', 'click', e => submitRequest(e.currentTarget.dataset.request, { query: state.query, id: state.detailId }));
  on('[data-track-toggle]', 'click', () => {
    const next = !Track.isOn();
    Track.setOn(next); render();
    toast(next ? '사용 기록을 다시 켰어요' : '사용 기록을 껐어요 — 이 기기의 기록 번호도 지웠어요');
  });
  on('[data-ingr-sheet]', 'click', () => openIngrSheet());
  on('[data-recent-sheet]', 'click', () => openRecentSheet());
  on('[data-pick-slot]', 'click', e => openPicker(+e.currentTarget.dataset.pickSlot));
  /* 글 공유 — 검색용 글 주소(/content/<id>/)로. ?from=share 로 '공유 링크' 유입이 잡힌다. */
  on('[data-share-article]', 'click', async e => {
    const a = articles().find(x => x.id === e.currentTarget.dataset.shareArticle);
    if (!a) return;
    const url = `${location.origin}/content/${encodeURIComponent(a.id)}/?from=share`;
    if (navigator.share) { try { await navigator.share({ title: `${a.title} — 발사탕`, url }); } catch { } return; }
    try { await navigator.clipboard.writeText(url); toast('링크를 복사했어요'); }
    catch { toast('링크를 복사하지 못했어요 — 주소창에서 복사해주세요'); }
  });
  /* 이번 글, 어떠셨나요? — 이 브라우저에만 기억하고, 사용 기록(article_feedback)으로 남는다. */
  on('[data-article-vote]', 'click', e => {
    const b = e.currentTarget, id = b.dataset.id, v = b.dataset.articleVote;
    const votes = getVotes(); votes[id] = v;
    try { localStorage.setItem(VOTE_KEY, JSON.stringify(votes)); } catch { }
    window.Track?.track('article_feedback', { id, v });
    const box = document.getElementById('art-vote');
    if (box) {
      box.querySelectorAll('[data-article-vote]').forEach(x => x.classList.toggle('on', x.dataset.articleVote === v));
      box.querySelector('span').textContent = '의견 고마워요. 다음 글에 반영할게요.';
    }
  });
  on('[data-share]', 'click', async () => {
    const f = FOODS.find(x => x.id === state.detailId);
    /* 사료 주소는 하나(/food/<id>/)다. 분석된 사료는 검색용 페이지가, 아직인 사료는 404.html 이 받아 앱으로 넘긴다. */
    /* ?from=share — 받은 사람이 어느 앱에서 열든 사용 분석에 '공유 링크' 로 잡히게. */
    const url = `${location.origin}/food/${encodeURIComponent(f.id)}/?from=share`;
    const share = { title: `${f.brand} ${f.name} — 발사탕`, url };
    /* 예전엔 navigator.share 가 없으면 복사하지도 않고 '복사했어요' 라고만 했다.
       거짓말이다. 실제로 복사하고, 그것도 안 되면 안 됐다고 말한다. */
    if (navigator.share) { try { await navigator.share(share); } catch { } return; }
    try { await navigator.clipboard.writeText(url); toast('링크를 복사했어요'); }
    catch { toast('링크를 복사하지 못했어요 — 주소창에서 복사해주세요'); }
  });

  /* 찜 — 이 브라우저에만 남는다. 화면을 다시 그리지 않고 버튼만 바꾼다:
     통째로 그리면 보던 자리가 맨 위로 튄다. */
  on('[data-save]', 'click', e => {
    const btn = e.currentTarget, id = btn.dataset.save;
    const i = state.saved.indexOf(id);
    if (i < 0) state.saved.unshift(id); else state.saved.splice(i, 1);
    save();
    const on2 = isSaved(id);
    btn.innerHTML = heartIcon(on2);
    btn.setAttribute('aria-pressed', String(on2));
    toast(on2 ? '찜했어요' : '찜을 해제했어요');
  });

  const q = $('#q', v);
  if (q) {
    let t;
    const apply = () => {
      clearTimeout(t);
      t = setTimeout(() => { state.query = q.value; repaintSearchResults(); syncSearchUrl(); }, 220);
    };
    q.addEventListener('input', apply);
    q.addEventListener('compositionend', apply);
    if (state.screen === 'search' && !state.query) setTimeout(() => q.focus(), 60);
  }

  /* 급여량 계산기 */
  const fw = $('#fw', v), fwr = $('#fwr', v);
  const setW = val => {
    const n = Math.max(0.5, Math.min(90, Number(val) || 5));
    state.feeding.weightKg = Math.round(n * 10) / 10; save(); render();
  };
  if (fw) fw.addEventListener('change', () => setW(fw.value));
  if (fwr) fwr.addEventListener('change', () => setW(fwr.value));
  on('[data-meals]', 'click', e => { state.feeding.meals = +e.currentTarget.dataset.meals; save(); render(); });
  on('[data-bag]', 'click', e => { state.feeding.bagG = +e.currentTarget.dataset.bag; save(); render(); });

  /* 봉지 용량 — 사람이 kg 로 적고, 안에서는 g 로 센다.
     change 로만 받는다. 글자마다 다시 그리면 '1.2' 를 치는 도중 '1' 에서 화면이
     통째로 갈아엎어져 칸이 비워진다. */
  const bag = $('#bagkg', v);
  if (bag) bag.addEventListener('change', () => {
    const kg = Number(bag.value);
    if (!Number.isFinite(kg) || kg <= 0) { bag.value = Math.round((state.feeding.bagG || 2000) / 100) / 10; return; }
    state.feeding.bagG = Math.round(Math.max(0.1, Math.min(30, kg)) * 1000);
    save(); render();
  });

  /* 맞춤 입력 — 한 화면이라 값이 바뀔 때마다 draft 에 담고, 제출할 때 확정한다 */
  const keepText = () => {
    const d = state.wizard.data;
    d.name = $('#wz-name')?.value.trim() ?? d.name;
    d.breed = $('#wz-breed')?.value.trim() ?? d.breed;
    const kg = $('#wz-kg')?.value;
    if (kg !== undefined && kg !== '') d.kg = Number(kg);
  };
  on('[data-wz-set]', 'click', e => {
    keepText();
    const { wzSet: key, wzVal: val, wzMulti: multi } = e.currentTarget.dataset;
    const d = state.wizard.data;
    if (multi) {
      const cur = new Set(d[key] || []);
      if (val === 'none') d[key] = cur.has('none') ? [] : ['none'];
      else { cur.delete('none'); cur.has(val) ? cur.delete(val) : cur.add(val); d[key] = [...cur]; }
    } else d[key] = d[key] === val ? null : val;
    const y = window.scrollY; render(); window.scrollTo(0, y);
  });
  on('[data-wz-submit]', 'click', () => {
    keepText();
    const d = state.wizard.data;
    const kg = Number(d.kg);
    if (!(kg >= 0.5 && kg <= 90)) {
      toast('몸무게를 0.5kg에서 90kg 사이로 적어주세요');
      $('#wz-kg')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      $('#wz-kg')?.focus();
      return;
    }
    const wasSet = !!state.pet;
    state.pet = { ...d, kg };
    state.feeding.weightKg = kg;
    /* 이름·견종·몸무게는 보내지 않는다. 어떤 고민이 많은지만 센다. */
    window.Track?.track('pet_profile_saved', {
      edit: wasSet, age: d.ageGroup ?? null, activity: d.activity ?? null,
      concerns: d.concerns ?? [], allergens: (d.allergens || []).filter(x => x !== 'none')
    });
    save(); go('custom');
  });

  $$('#tabbar button').forEach(b => b.onclick = () => {
    const k = b.dataset.tab;
    if (k === 'custom' && !state.pet) { go('wizard'); return; }
    go(k);
  });
}

/* ═══ 바텀시트 ═══ */
/* fixed=true 면 시트 높이를 고정한다. 안에서 검색해 걸러내는 시트가 그렇다 —
   내용에 맞춰 줄어들면 검색칸이 화면 아래로 따라 내려가 손가락 밑에서 도망간다. */
function sheet(title, bodyHtml, onWire, opt = {}) {
  const dim = $('#dim'), sh = $('#sheet');
  $('.sh-h', sh).textContent = title;
  $('.sh-b', sh).innerHTML = bodyHtml;
  sh.classList.toggle('fixed', !!opt.fixed);
  dim.classList.add('on'); sh.classList.add('on'); document.body.classList.add('noscroll');
  onWire?.($('.sh-b', sh));
}
function closeSheet() {
  $('#dim').classList.remove('on');
  $('#sheet').classList.remove('on', 'fixed');
  document.body.classList.remove('noscroll');
}
function openSortSheet() {
  sheet('정렬', Object.entries(SORT_LABEL).map(([k, l]) =>
    `<button class="press" data-s="${k}" style="display:flex;align-items:center;justify-content:space-between;width:100%;height:54px;font-size:15px;font-weight:${state.sort === k ? 800 : 500};color:${state.sort === k ? 'var(--purple700)' : 'var(--ink70)'};border-bottom:var(--divider)">${l}${state.sort === k ? icon('check', 18) : ''}</button>`).join(''),
    el => $$('[data-s]', el).forEach(b => b.onclick = () => { state.sort = b.dataset.s; closeSheet(); state.screen === 'search' ? repaintSearchResults() : render(); }));
}
function openIngrSheet() {
  const d = DETAIL[state.detailId] || {};
  const list = (d.ingr || []).slice().sort((a, b) => (a.rank || 99) - (b.rank || 99));
  sheet(`원료 ${list.length}개`, list.map(i => `
    <div style="display:flex;gap:10px;align-items:flex-start;padding:11px 0;border-bottom:var(--divider)">
      <span class="t-micro c-mute" style="width:20px;flex-shrink:0">${i.rank}</span>
      <div style="flex:1;min-width:0">
        <div style="font-size:14px;font-weight:${i.main ? 700 : 500};letter-spacing:-.03em">${esc(i.name)}
          ${i.safe === 'caution' ? '<span class="tag caution" style="margin-left:5px">주의</span>'
      : i.safe === 'danger' ? '<span class="tag caution" style="margin-left:5px">주의</span>'
        : i.safe === 'unknown' ? '<span class="tag pending" style="margin-left:5px">분류 전</span>' : ''}</div>
        ${i.basis ? `<p class="t-caption c-sub" style="margin-top:3px;font-weight:500">${esc(i.basis)}</p>` : ''}
      </div></div>`).join(''));
}
function openRecentSheet() {
  const list = state.recent.map(id => FOODS.find(f => f.id === id)).filter(Boolean).filter(f => !state.compare.includes(f.id));
  sheet('최근 본 사료', list.map(f => `<button class="row press" data-pick="${f.id}">
    ${well(f, 44)}<span class="row-b"><span class="row-name" style="display:block">${esc(f.brand)} ${esc(f.name)}</span></span>
    ${icon('plus', 18, 'chev')}</button>`).join('') || '<p class="t-bodySm c-sub" style="padding:20px 0">최근 본 사료가 없어요.</p>',
    el => $$('[data-pick]', el).forEach(b => b.onclick = () => { closeSheet(); addCompare(b.dataset.pick, false); }));
}

/* ═══ 사용 기록 ═══
   무엇을 보내는지는 track.js 머리말에 있다. 여기서는 화면 상태를 이벤트로 옮길 뿐이다.

   버튼마다 track() 을 박아 넣으면 새 버튼이 생길 때마다 빠진다. 그래서 문서 전체에서
   클릭을 한 번 가로채 data-* 속성으로 무슨 동작인지 알아낸다. 버튼이 이미 data-* 로
   자기 할 일을 말하고 있으니 그걸 그대로 읽는다. 캡처 단계라 원래 동작보다 먼저 돈다. */
const ACTION = {
  buy: 'buy_click', addCompare: 'compare_add', pick: 'compare_add', drop: 'compare_remove',
  resetCompare: 'compare_reset', pickSlot: 'compare_slot', save: 'save_toggle', share: 'share',
  filter: 'filter', s: 'sort', sort: 'sort_open', concern: 'concern_click', search: 'search_chip',
  tab: 'tab_click', dtab: 'detail_tab', request: 'request', ingrSheet: 'ingredients_open',
  recentSheet: 'recent_open', meals: 'feeding_meals', bag: 'feeding_bag', editPet: 'pet_edit',
  wzSet: 'wizard_answer', wzSubmit: 'wizard_submit', article: 'article_click', acat: 'article_category',
  go: 'nav', goDetail: 'food_click', clearSearch: 'search_clear', back: 'back', trackToggle: null
};
document.addEventListener('click', e => {
  if (!window.Track) return;
  const el = e.target.closest?.('button,a,[role=button]');
  if (!el) return;
  const ds = el.dataset;
  const k = Object.keys(ACTION).find(a => a in ds);
  if (!k || !ACTION[k]) return;
  const p = { screen: state.screen };
  const v = ds[k];
  if (k === 'buy') {
    let host = null; try { host = new URL(v).hostname.replace(/^www\./, ''); } catch { }
    Object.assign(p, { id: state.detailId, host, at: ds.buyAt || null, shop: ds.buyShop || null });
  } else if (k === 'save') Object.assign(p, { id: v, on: !isSaved(v) });
  else if (k === 'share') p.id = state.detailId;
  else if (k === 'filter') Object.assign(p, { key: v || 'all', on: v ? !state.filters.has(v) : false });
  else if (k === 'wzSet') Object.assign(p, { key: ds.wzSet, val: ds.wzVal });
  else if (k === 'request') Object.assign(p, { type: v, id: state.detailId, q: state.query ? state.query.slice(0, 60) : null });
  else if (k === 'goDetail' || k === 'pick' || k === 'addCompare' || k === 'drop') p.id = v;
  else if (v) p.v = String(v).slice(0, 80);
  /* 바로 화면을 옮기는 클릭은 어디서 눌렀는지가 중요하다 — 카드 목록의 몇 번째인지 */
  if (k === 'goDetail') {
    const list = el.parentElement ? [...el.parentElement.querySelectorAll('[data-go-detail]')] : [];
    p.pos = list.indexOf(el);
  }
  Track.track(ACTION[k], p);
}, true);

function logScreen(s) {
  if (!window.Track) return;
  const extra = s === 'detail' ? { id: state.detailId, tab: state.detailTab }
    : s === 'article' ? { id: state.articleId }
      : s === 'search' ? { q: state.query ? state.query.slice(0, 60) : null } : {};
  /* 상세 탭 전환은 같은 화면이라 screen_view 로 세지 않는다 (detail_tab 클릭으로 남는다) */
  Track.screenView(s, s === 'detail' ? { id: extra.id } : extra);
  if (s === 'search' && state.query) Track.search(state.query, searchResults().length);
}

/* ═══ 시작 ═══ */
load();
/* 주소에 적힌 화면부터 되살린다. 새로고침해도 보던 곳에 그대로 있어야 한다. */
applyRoute();
/* 첫 화면 기록(track)이 정리된 주소를 읽도록 그리기 전에 고친다 */
{
  /* 주소를 화면에 맞춰 정리한다. 경로 방식이 아닌 흔적(#/…, ?r=)은 지우고,
     ?from=share·utm 같은 나머지 꼬리표는 남긴다 (검색 화면은 ?q 를 urlFor 가 다시 붙인다). */
  const keep = new URLSearchParams(location.search);
  ['r', 'q'].forEach(k => keep.delete(k));
  let url = urlFor(state.screen);
  if ([...keep].length) url += (url.includes('?') ? '&' : '?') + keep;
  history.replaceState({ screen: state.screen }, '', url);
}
render();
/* 운영자 표시를 켜고 끈 직후 — 됐다는 걸 알려 준다 (track.js 의 ?bs_owner=on|off). */
if (window.Track?.ownerChanged) setTimeout(() => toast(Track.ownerChanged === 'on'
  ? '이 브라우저는 이제 \'내 방문\' 으로 표시돼요 — 사용 분석 숫자에서 빠져요' : '내 방문 표시를 껐어요'), 400);
$('#dim').addEventListener('click', closeSheet);
