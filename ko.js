/* ko.js — 대회 핸드 해설(②)을 화면 말투·단위에 맞춘다(Gemini 2차 리뷰, 회의 #17).
   데이터 파일은 그대로 두고, 앱이 시작할 때 한 번만 바꾼다(앞으로 들어올 데이터도 같은 규칙을 탄다).
   1) 합쇼체 → 해요체: '했습니다' → '했어요', '입니다' → '이에요/예요', '합니다' → '해요'.
   2) 칩 단위 → BB: '12.2만', '2.4M', '325K', '3,870,000' → 그 판의 빅 블라인드로 나눈 'N BB'. 바로 뒤의 같은 값 괄호 '(3.0BB)'는 지운다.
   3) 카드 표기: 'Ah' → 'A♥', 'Ts' → '10♠'.
   상금·인원·연도 같은 숫자(달러·원·명·개·년…)는 건드리지 않는다. */
(function (root) {
  'use strict';
  const B = 0xAC00, isH = c => c >= '가' && c <= '힣';
  const dec = c => { const x = c.charCodeAt(0) - B; return { cho: Math.floor(x / 588), jung: Math.floor((x % 588) / 28), jong: x % 28 }; };
  const enc = (cho, jung, jong) => String.fromCharCode(B + cho * 588 + jung * 28 + (jong || 0));
  const J = { a: 0, ae: 1, ya: 2, eo: 4, e: 5, yeo: 6, o: 8, wa: 9, oe: 11, u: 13, wo: 14, wi: 16, eu: 18, ui: 19, i: 20 };
  const BRIGHT = new Set([J.a, J.ya, J.o]);
  const P_IRR = new Set(['렵', '럽', '롭', '깝', '겁', '볍', '갑', '맙', '쉽', '덥', '춥', '맵']);     // ㅂ 불규칙: 어렵다 → 어려워요
  const D_IRR = { 듣: '들어요', 걷: '걸어요', 닫: '닫아요', 싣: '실어요' };
  const S_IRR = { 낫: '나아요', 짓: '지어요', 잇: '이어요', 붓: '부어요', 긋: '그어요' };
  const H_IRR = { 그렇: '그래요', 이렇: '이래요', 저렇: '저래요', 어떻: '어때요' };
  const REU_EX = { 따르: '따라요', 치르: '치러요', 들르: '들러요' };
  // 받침이 있는 어간 + 어요/아요
  function closed(stem) {
    const last = stem.slice(-1), head = stem.slice(0, -1), d = dec(last);
    if (d.jong === 20) return stem + '어요';                                     // 했·였·겠 …
    for (const k in H_IRR) if (stem.endsWith(k)) return stem.slice(0, -k.length) + H_IRR[k];
    if (D_IRR[last] && head.length <= 1) return head + D_IRR[last];
    if (S_IRR[last]) return head + S_IRR[last];
    if (P_IRR.has(last)) return head + enc(d.cho, d.jung, 0) + '워요';
    if (last === '돕') return head + '도와요';
    if (last === '갖') return head + '가져요';
    return stem + (BRIGHT.has(d.jung) ? '아요' : '어요');
  }
  // 받침이 없는 어간 + 어요/아요 (축약)
  function open(stem) {
    const last = stem.slice(-1), head = stem.slice(0, -1), d = dec(last);
    if (last === '하') return head + '해요';
    for (const k in REU_EX) if (stem.endsWith(k)) return stem.slice(0, -k.length) + REU_EX[k];
    if (last === '르' && head) { const p = dec(head.slice(-1)); return head.slice(0, -1) + enc(p.cho, p.jung, 8) + (BRIGHT.has(p.jung) ? '라요' : '러요'); }
    if (d.jung === J.eu) { const p = head ? dec(head.slice(-1)) : null; return head + enc(d.cho, p && BRIGHT.has(p.jung) ? J.a : J.eo, 0) + '요'; }
    if (last === '푸') return head + '퍼요';
    switch (d.jung) {
      case J.o: return head + enc(d.cho, J.wa) + '요';
      case J.u: return head + enc(d.cho, J.wo) + '요';
      case J.i: return head + enc(d.cho, J.yeo) + '요';
      case J.oe: return head + enc(d.cho, 10) + '요';                             // 되 → 돼
      case J.wi: case J.ui: case 12: case 17: return stem + '어요';
      default: return stem + '요';                                                // 가·서·내·세·켜 …
    }
  }
  // 받침 소리가 있는지(이에요/예요 고르기). 숫자·영문·기호는 읽는 소리로.
  const DIGIT_CLOSED = { 0: true, 1: true, 3: true, 6: true, 7: true, 8: true };
  function closedSound(before) {
    const t = before.replace(/[\s)"'’”\]]+$/, '');
    const c = t.slice(-1);
    if (!c) return false;
    if (isH(c)) return dec(c).jong !== 0;
    if (/\d/.test(c)) return !!DIGIT_CLOSED[c];
    if (/[LMNR]/i.test(c)) return true;
    return false;                                                                // %, BB, K, ♠ …
  }
  const ID_VERBS = new Set(['쓰입니다', '돋보입니다', '엿보입니다', '내보입니다', '줄입니다', '높입니다', '붙입니다', '섞입니다', '쌓입니다', '움직입니다', '기울입니다', '꺾입니다', '묶입니다', '받아들입니다', '끌어들입니다']);
  // 어절 하나(…니다/…니까)를 해요체로
  function word(w, before) {
    const q = /니까$/.test(w), base = w.replace(/니까$/, '니다');
    let out = null;
    if (/(아|아니)닙니다$/.test(base) && base.endsWith('아닙니다')) out = base.slice(0, -4) + '아니에요';
    else if (base.endsWith('것입니다')) out = base.slice(0, -4) + '거예요';
    else if (base === '겁니다' || base.endsWith('는겁니다') || base.endsWith('ㄹ겁니다')) out = base.slice(0, -3) + '거예요';
    else if (base.endsWith('십니다')) out = base.slice(0, -3) + '세요';
    else if (base.endsWith('습니다')) { const stem = base.slice(0, -3); out = stem ? closed(stem) : null; }
    else if (base.endsWith('입니다') && base !== '보입니다' && ![...ID_VERBS].some(v => base.endsWith(v))) {
      const head = base.slice(0, -3); out = head + (closedSound(before + head) ? '이에요' : '예요');
    } else if (/[가-힣]니다$/.test(base)) {
      const c = base.slice(-3, -2), d = dec(c), head = base.slice(0, -3);
      if (d.jong !== 17) return w;                                               // ㅂ니다가 아니면 그대로
      const v = enc(d.cho, d.jung, 0);
      if (base === '깁니다') out = '길어요';
      else if (base.endsWith('드뭅니다')) out = head.slice(0, -1) + '드물어요';
      else if (base.endsWith('기웁니다')) out = head.slice(0, -1) + '기울어요';
      else if (base.endsWith('돕니다') && head) out = head + '돌아요';
      else if (base === '팝니다') out = '팔아요';
      else if (base.endsWith('뒤집니다')) out = head + '집어요';
      else if (v === '드') out = head + '들어요';                                  // ㄹ 어간: 들다·만들다·힘들다
      else if (v === '머') out = head + '멀어요';
      else if (v === '여' && !head) out = '열어요';
      else if (v === '아' && !head) out = '알아요';
      else if (base.endsWith('겁니다')) out = head + '거예요';
      else out = open(head + v);
    }
    if (!out) return w;
    return q ? out : out;
  }
  const END = /([가-힣]+)(니다|니까)(?=$|[\s.,!?…()\[\]"'’”·:;~—-])/g;
  function polite(s) {
    if (!s || typeof s !== 'string' || !/니[다까]|십시오/.test(s)) return s;
    return s.replace(END, (m, stem, tail, off, all) => word(stem + tail, all.slice(Math.max(0, off - 6), off)))
      .replace(/십시오/g, '세요').replace(/합시다/g, '해요').replace(/봅시다/g, '봐요');
  }
  // ---- 칩 → BB ----
  const NO_UNIT = '(?![\\d,.]*\\s*(?:달러|원|명|개|년|위|번|콤보|조합|핸드|가지|회|판|%|배|큼|분|초|일|시간|레벨))';
  const num = x => parseFloat(String(x).replace(/,/g, ''));
  const bbTxt = (v) => { const a = Math.abs(v); return (a >= 100 ? Math.round(v) : a >= 10 ? +v.toFixed(1) : +v.toFixed(1)) + 'BB'; };
  function chips(s, bb) {
    if (!s || typeof s !== 'string' || !(bb > 0)) return s;
    const cv = amt => bbTxt(amt / bb);
    let t = s
      .replace(new RegExp('(?<![\\d$.,₩€£¥])(\\d[\\d,]*(?:\\.\\d+)?)억(?:\\s*(\\d[\\d,]*(?:\\.\\d+)?)만)?' + NO_UNIT, 'g'), (m, a, b) => cv(num(a) * 1e8 + (b ? num(b) * 1e4 : 0)))
      .replace(new RegExp('(?<![\\d$.,₩€£¥])(\\d[\\d,]*(?:\\.\\d+)?)만(?!\\s*(?:달러|원|명|큼))' , 'g'), (m, a) => (num(a) * 1e4 / bb > 1000 && num(a) / bb >= 0.1 ? cv(num(a)) + '만' : cv(num(a) * 1e4)))   // '35,000만 더 내면'처럼 만 단위로 읽으면 1,000BB를 넘는 값은 '~만(only)'으로 본다
      .replace(/(?<![\d$.,₩€£¥A-Za-z])(\d[\d,]*(?:\.\d+)?)\s?([MK])(?![A-Za-z])/g, (m, a, u) => cv(num(a) * (u === 'M' ? 1e6 : 1e3)))
      .replace(new RegExp('(?<![\\d$.,₩€£¥A-Za-z])(\\d{1,3}(?:,\\d{3})+)(?![\\d.])' + NO_UNIT, 'g'), (m, a) => cv(num(a)));
    // 같은 값을 바로 뒤 괄호로 또 적은 경우: '3.1BB(3.0BB)' → '3.1BB'
    t = t.replace(/(\d+(?:\.\d+)?)BB\s?\((?:약\s?)?(\d+(?:\.\d+)?)\s?BB\)/g, (m, a, b) => Math.abs(num(a) - num(b)) <= Math.max(0.15, num(b) * 0.05) ? `${a}BB` : m);
    // 'BB'는 받침 없는 소리(비비)라 조사를 맞춘다: 2BB을 → 2BB를, 10.4BB이라 → 10.4BB라
    return t.replace(/BB(을|은|과|으로|이라|이며|이고|이니까|이지만|이)(?=[\s.,)·]|$)/g, (m, p) => 'BB' + ({ 을: '를', 은: '는', 과: '와', 으로: '로', 이라: '라', 이며: '며', 이고: '고', 이니까: '니까', 이지만: '지만', 이: '가' })[p]);
  }
  // ---- 카드 코드 → 기호 ----
  const SU = { s: '♠', h: '♥', d: '♦', c: '♣' };
  function cards(s) {
    if (!s || typeof s !== 'string') return s;
    return s.replace(/(?<![A-Za-z0-9])((?:[2-9TJQKA][shdc]){1,5})(?![A-Za-z0-9])/g, m => m.match(/../g).map(c => (c[0] === 'T' ? '10' : c[0]) + SU[c[1]]).join(''));
  }
  const prose = (s, bb) => cards(polite(chips(s, bb)));   // 단위를 먼저 바꿔야 '10만입니다' → '2.5BB예요'
  // 핸드 데이터의 해설 문자열을 한 번에 바꾼다(why·analysis·foldBasis·note 아님: note는 영어 원문 메모)
  const FIELDS = ['why'];
  function normalizeHands(H) {
    for (const h of H || []) {
      if (h.__ko) continue; h.__ko = true;
      const bb = h.blinds && h.blinds.bb;
      for (const a of h.actions || []) {
        for (const f of FIELDS) if (typeof a[f] === 'string') a[f] = prose(a[f], bb);
        const an = a.analysis;
        if (an) { ['math', 'style'].forEach(k => { if (typeof an[k] === 'string') an[k] = prose(an[k], bb); }); ['pros', 'cons'].forEach(k => { if (Array.isArray(an[k])) an[k] = an[k].map(x => prose(x, bb)); }); }
        const fb = a.foldBasis;
        if (fb) for (const k in fb) { if (typeof fb[k] === 'string') fb[k] = prose(fb[k], bb); else if (Array.isArray(fb[k])) fb[k] = fb[k].map(x => (typeof x === 'string' ? prose(x, bb) : x)); }
      }
    }
    return H;
  }
  // 객체 안의 모든 한글 문자열을 f로(영문 원문·숫자 키는 그대로)
  function deep(x, f) {
    if (typeof x === 'string') return /[가-힣]/.test(x) ? f(x) : x;
    if (Array.isArray(x)) { for (let i = 0; i < x.length; i++) x[i] = deep(x[i], f); return x; }
    if (x && typeof x === 'object') { for (const k in x) x[k] = deep(x[k], f); return x; }
    return x;
  }
  function normalizeAll(W) {
    const fresh = (W.HANDS || []).filter(h => !h.__ko);
    normalizeHands(fresh);
    for (const h of fresh) { const bb = h.blinds && h.blinds.bb; ['result', 'commentary', 'chipContextKo'].forEach(k => { if (h[k] != null) h[k] = deep(h[k], x => prose(x, bb)); }); ['facts', 'unknowns'].forEach(k => { if (h[k] != null) h[k] = deep(h[k], x => cards(polite(x))); }); }
    if (W.PLAYER_STYLES && !W.PLAYER_STYLES.__ko) { deep(W.PLAYER_STYLES, polite); Object.defineProperty(W.PLAYER_STYLES, '__ko', { value: true }); }
    if (W.JOURNEYS && !W.JOURNEYS.__ko) { deep(W.JOURNEYS, polite); Object.defineProperty(W.JOURNEYS, '__ko', { value: true }); }
  }
  root.PokerKo = { normalizeAll, deep, polite, chips, cards, prose, normalizeHands, _word: word };
})(typeof window !== 'undefined' ? window : globalThis);
