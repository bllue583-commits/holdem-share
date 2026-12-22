/* ko.js — 대회 핸드 해설(②)을 화면 말투·단위에 맞춘다(Gemini 2차 리뷰, 회의 #17).
   데이터 파일은 그대로 두고, 앱이 시작할 때 한 번만 바꾼다(앞으로 들어올 데이터도 같은 규칙을 탄다).
   1) 합쇼체 → 해요체: '했습니다' → '했어요', '입니다' → '이에요/예요', '합니다' → '해요'.
   2) 칩 단위 → BB: '12.2만', '2.4M', '325K', '3,870,000' → 그 판의 빅 블라인드로 나눈 'N BB'. 바로 뒤의 같은 값 괄호 '(3.0BB)'는 지운다.
   3) 카드 표기: 'Ah' → 'A♥', 'Ts' → '10♠'. 'A-7s'(수티드 표기)의 '7s'는 카드가 아니다.
   4) 평서체 '…했다.' → '…했어요.'(plain), 조사 자리표시 'Farber은(는)' → 'Farber는', 용어 표기 통일(에쿼티·셔브·수티드·키커·거트샷·빅 블라인드),
      영어 괄호·라벨('c벳(continuation bet)', 'Day 6, Level 30', '2nd $… -> 1st', 'after heads-up deal')을 한국어로(회의 #17 F-10·F-15·F-16·F-17).
   상금·인원·연도 같은 숫자(달러·원·유로·명·개·년…)는 건드리지 않는다. */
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
    const t = before.replace(/\s*\([^()]*\)\s*$/, '').replace(/[\s)"'’”\]]+$/, '');   // '2위(€583,300)' → '2위'로 판단(조사는 괄호 앞말에 맞춘다)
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
    return s.replace(END, (m, stem, tail, off, all) => word(stem + tail, all.slice(Math.max(0, off - 40), off)))
      .replace(/십시오/g, '세요').replace(/합시다/g, '해요').replace(/봅시다/g, '봐요');
  }
  // ---- 칩 → BB ----  (회의 #17 F-03: 식·상금·중복 값 보호)
  const CUR = '달러|원|유로|파운드|엔|위안|명|개|년|위|번|콤보|조합|핸드|가지|회|판|%|배|큼|분|초|일|시간|레벨';
  const NO_UNIT = '(?![\\d,.]*\\s*(?:' + CUR + '))(?![\\d,.]*\\s*[만억]?\\s*[~→-]\\s*[\\d,.]+\\s*[만억]?\\s*(?:' + CUR + '))';   // '25~30만 유로'의 앞 수도 상금
  const PRIZE = '(?<!(?:\\d위|우승|상금|페이 ?점프|차이)\\s?)';
  const num = x => parseFloat(String(x).replace(/,/g, ''));
  const bbTxt = (v) => { const a = Math.abs(v); return (a >= 100 ? Math.round(v) : Math.round(v * 10) / 10) + 'BB'; };
  // 변환한 값 바로 뒤의 '칩'과 저자가 적어 둔 BB('(32BB)', '= 32BB', ', 32BB')를 함께 먹는다
  const TAIL = '(\\s?칩(?!\\s?리더))?(?:(\\s?\\((?:약\\s?)?|\\s?=\\s?(?:약\\s?)?|,\\s?)(\\d+(?:\\.\\d+)?)\\s?BB(\\))?)?';
  function chips(s, bb) {
    if (!s || typeof s !== 'string' || !(bb > 0)) return s;
    // 비율·식 보호: '870÷(1,375+1,740) ≈ 28%', '2,870/7,220 = 약 39.8%' — 단위가 생략된 식이라 건드리지 않는다
    s = s.replace(/(\d[\d,]*)억\s?(\d)천만/g, (m, a, b) => num(a) + b / 10 + '억').replace(/(\d[\d,]*)만\s?(\d)천(?!만)/g, (m, a, b) => num(a) + b / 10 + '만');   // '11만 5천' → '11.5만'(회의 #19: 'BB 5천'으로 갈라지던 것)
    const keep = [];
    s = s.replace(/\(?\d[\d,.]*\)?(?:\s*[÷\/×+−-]\s*\(?\d[\d,.]*\)?)+(?=[^%.]{0,14}%)/g, m => (keep.push(m), '\u0000' + (keep.length - 1) + '\u0001'));
    const cvT = (amt, k, sep, bbv, close) => {
      const mine = amt / bb;
      if (bbv == null) return mine < 0.05 ? null : bbTxt(mine);              // 0BB가 나오면 단위가 생략된 수로 보고 그대로 둔다
      const theirs = num(bbv), near = Math.abs(mine - theirs) <= Math.max(0.15, theirs * 0.1);
      const paren = sep.includes('(');
      if (paren && !close) return bbTxt(mine) + sep + bbv + 'BB';             // 괄호가 안 닫히면 손대지 않음
      if (near) return bbTxt(mine) + (paren ? '' : (close || ''));            // 같은 값 두 번 → 한 번
      if (sep.includes(',')) return bbTxt(mine) + sep + bbv + 'BB' + (close || '');   // 다른 값 나열
      return bbTxt(theirs) + (paren ? '' : (close || ''));                    // 값이 다르면 저자가 적은 BB(다른 블라인드 레벨 기준일 수 있음)
    };
    let t = s
      .replace(new RegExp('(?<![\\d$.,₩€£¥])(\\d[\\d,]*(?:\\.\\d+)?)억(?:\\s*(\\d[\\d,]*(?:\\.\\d+)?)만)?' + NO_UNIT + TAIL, 'g'), (m, a, b, k, sp, v, c) => cvT(num(a) * 1e8 + (b ? num(b) * 1e4 : 0), k, sp, v, c) ?? m)
      .replace(new RegExp(PRIZE + '(?<![\\d$.,₩€£¥])(\\d[\\d,]*(?:\\.\\d+)?)만(?!\\s*(?:달러|원|유로|파운드|명|큼))' + NO_UNIT.replace(/^.*?\)\)/, '') + TAIL, 'g'), (m, a, k, sp, v, c) => (num(a) * 1e4 / bb > 1000 && num(a) / bb >= 0.1 ? bbTxt(num(a) / bb) + '만' + m.slice(m.indexOf('만') + 1) : cvT(num(a) * 1e4, k, sp, v, c) ?? m))   // '35,000만 더 내면'처럼 만 단위로 읽으면 1,000BB를 넘는 값은 '~만(only)'으로 본다
      .replace(new RegExp('(?<![\\d$.,₩€£¥A-Za-z])(\\d[\\d,]*(?:\\.\\d+)?)\\s?([MK])(?![A-Za-z])' + NO_UNIT + TAIL, 'g'), (m, a, u, k, sp, v, c) => cvT(num(a) * (u === 'M' ? 1e6 : 1e3), k, sp, v, c) ?? m)
      .replace(new RegExp('(?<![\\d$.,₩€£¥A-Za-z])(\\d{1,3}(?:,\\d{3})+)(?!\\d|,\\d|\\.\\d)' + NO_UNIT + TAIL, 'g'), (m, a, k, sp, v, c) => cvT(num(a), k, sp, v, c) ?? m);
    // 같은 값을 바로 뒤 괄호로 또 적은 경우: '3.1BB(3.0BB)' → '3.1BB'
    t = t.replace(/(\d+(?:\.\d+)?)BB\s?\((?:약\s?)?(\d+(?:\.\d+)?)\s?BB\)/g, (m, a, b) => Math.abs(num(a) - num(b)) <= Math.max(0.15, num(b) * 0.05) ? `${a}BB` : m);
    // '55만은 약 2.2BB' → '2.2BB'
    t = t.replace(/(\d+(?:\.\d+)?)BB([은는]) (?:약 ?)?(\d+(?:\.\d+)?) ?(?:BB|빅 ?블라인드)(이고|고|이에요|예요|입니다|이며|며)?(?!\d|\.\d)/g, (m, a, p, b, e) => Math.abs(num(a) - num(b)) <= Math.max(0.15, num(b) * 0.05) ? a + 'BB' + (e || '') : m);
    t = t.replace(/\u0000(\d+)\u0001/g, (m, i) => keep[+i]);
    // 'BB'는 받침 없는 소리(비비)라 조사를 맞춘다: 2BB을 → 2BB를, 10.4BB이라 → 10.4BB라
    return t.replace(/(BB\([^()]*\))(을|은|과|으로|이라|이며|이고|이에요|이)(?=[\s.,)·]|$)/g, (m, a, p) => a + ({ 을: '를', 은: '는', 과: '와', 으로: '로', 이라: '라', 이며: '며', 이고: '고', 이에요: '예요', 이: '가' })[p])   // 괄호 뒤 조사도 괄호 앞말(BB)에 맞춘다
      .replace(/BB(을|은|과|으로|이라|이며|이고|이니까|이지만|이에요|이)(?=[\s.,)·]|$)/g, (m, p) => 'BB' + ({ 을: '를', 은: '는', 과: '와', 으로: '로', 이라: '라', 이며: '며', 이고: '고', 이니까: '니까', 이지만: '지만', 이에요: '예요', 이: '가' })[p]);
  }
  // ---- 카드 코드 → 기호 ----
  const SU = { s: '♠', h: '♥', d: '♦', c: '♣' };
  function cards(s) {
    if (!s || typeof s !== 'string') return s;
    return s.replace(/(?<![A-Za-z0-9]|[2-9TJQKA]-)((?:[2-9TJQKA][shdc]){1,5})(?![A-Za-z0-9])/g, m => m.match(/../g).map(c => (c[0] === 'T' ? '10' : c[0]) + SU[c[1]]).join(''))
      .replace(/(?<![A-Za-z0-9])T(?=[♠♥♦♣])/g, '10');                          // 데이터에 이미 기호로 적힌 'T♥9♥'
  }
  // ---- 평서체 '-다.' → 해요체 (F-17) ----
  // 명사+이다 축약('위치다' = 위치이다)처럼 규칙으로 못 가리는 말은 표로
  const PLAIN_EX = { 위치다: '위치예요', 차이다: '차이예요', 깊이다: '깊이예요', 길이다: '길이예요', 이하다: '이하예요' };
  const PLAIN_SKIP = new Set(['바다', '따다', '보다', '마다', '다다']);
  function plainWord(w, before) {
    if (PLAIN_SKIP.has(w)) return null;
    for (const k in PLAIN_EX) if (w.endsWith(k) && (w === k || !/하다$/.test(k))) return w.slice(0, -k.length) + PLAIN_EX[k];
    const stem = w.slice(0, -1); if (!stem) return null;
    if (w === '이다') return closedSound(before) ? '이에요' : '예요';
    if (w.endsWith('아니다')) return w.slice(0, -3) + '아니에요';
    if (/이다$/.test(w) && stem.length > 1) { const h = w.slice(0, -2); return h + (closedSound(before + h) ? '이에요' : '예요'); }   // 명사+이다
    if (/든다$/.test(w)) return w.slice(0, -2) + '들어요';                                   // 만든다·힘든다(ㄹ 탈락)
    const last = stem.slice(-1), d = dec(last);
    if (stem.endsWith('는') && stem.length > 1) return closed(stem.slice(0, -1));          // 접는다 → 접어요
    if (d.jong === 4) return open(stem.slice(0, -1) + enc(d.cho, d.jung, 0));               // 한다 → 해요, 된다 → 돼요
    if (d.jong !== 0) return closed(stem);                                                   // 했다·없다·높다
    return open(stem);                                                                       // 크다 → 커요
  }
  function plain(s) {
    if (!s || typeof s !== 'string' || !/다/.test(s)) return s;
    return s.replace(/([가-힣]+)다(?=[.!?]|\s*$|\s*\))/g, (m, _, off, all) => plainWord(m, all.slice(Math.max(0, off - 40), off)) || m);
  }
  // ---- 조사 ----
  // 받침 있는 말 → 받침 없는 말로 바꿀 때 뒤 조사를 맞춘다(수딧은 → 수티드는)
  const J_OPEN = { 이었으나: '였으나', 이었고: '였고', 이었다: '였다', 이에요: '예요', 이지만: '지만', 이니까: '니까', 이라서: '라서', 이라: '라', 이면: '면', 이고: '고', 이며: '며', 으로: '로', 은: '는', 을: '를', 과: '와', 이: '가' };
  const J_CLOSE = { 였으나: '이었으나', 였고: '이었고', 예요: '이에요', 지만: '이지만', 라서: '이라서', 라: '이라', 면: '이면', 고: '이고', 며: '이며', 는: '은', 를: '을', 와: '과', 가: '이' };
  const jRe = m => new RegExp('^(' + Object.keys(m).sort((a, b) => b.length - a.length).join('|') + ')(?![가-힣])');
  const J_OPEN_RE = jRe(J_OPEN), J_CLOSE_RE = jRe(J_CLOSE);
  // from(받침 있음/없음) → to 치환. toClosed: 바꾼 말이 받침으로 끝나는지
  function swap(s, from, to, toClosed) {
    const re = new RegExp(from + '([가-힣]*)', 'g'), M = toClosed ? J_CLOSE : J_OPEN, R = toClosed ? J_CLOSE_RE : J_OPEN_RE;
    return s.replace(re, (m, rest) => to + rest.replace(R, p => M[p]));
  }
  // 라틴 이름 뒤 '은(는)': 끝소리가 ㄴ·ㄹ·ㅁ·ㅇ이면 '은'(Stern·Koon·Lamb·Neuville), 아니면 '는'(Farber·Riess)
  const latinClosed = w => /(?:[lmn]|ng|mb|lle)$/i.test(w);
  function josaSlots(s) {
    return s.replace(/([A-Za-z]+)(은\(는\)|는\(은\)|이\(가\)|가\(이\)|을\(를\)|를\(을\)|과\(와\)|와\(과\))/g, (m, w, p) => {
      const c = latinClosed(w), k = p[0];
      const pair = { 은: ['은', '는'], 는: ['은', '는'], 이: ['이', '가'], 가: ['이', '가'], 을: ['을', '를'], 를: ['을', '를'], 과: ['과', '와'], 와: ['과', '와'] }[k];
      return w + pair[c ? 0 : 1];
    });
  }
  // 괄호 뒤 '이에요/예요'는 괄호 앞말에 맞춘다: '2위(€583,300)이에요' → '2위(€583,300)예요', '베팅(팟의 44%)예요' → '베팅(팟의 44%)이에요'
  function parenCopula(s) {
    return s.replace(/([가-힣A-Za-z0-9%])(\([^()]*\))(이에요|예요)/g, (m, c, par, cop) => c + par + (closedSound(c) ? '이에요' : '예요'));
  }
  // ---- 표기 통일·영어 괄호 (F-15·F-16) ----
  const glossKeys = () => { const G = root.PokerGlossary && root.PokerGlossary.terms; return G ? new Set(Object.keys(G)) : null; };
  function lex(s) {
    if (!s || typeof s !== 'string') return s;
    let t = josaSlots(s)
      .replace(/에퀴티/g, '에쿼티').replace(/쇼브/g, '셔브').replace(/킥커/g, '키커').replace(/거셧/g, '거트샷').replace(/오프슈트/g, '오프수트').replace(/빅블라인드/g, '빅 블라인드');
    t = swap(t, '수딧', '수티드', false);
    t = swap(t, '(?:요구치|필요치)', '필요한 승률', true);
    // C벳: 'c벳(continuation bet, 컨티뉴에이션 베팅)', 'c-bet(Continuation Bet, …)', 'C벳(Continuation Bet, 연속 베팅)' → 'C벳(컨티뉴에이션 벳)'
    t = t.replace(/(?<![A-Za-z])[cC](?:-?bet|-?벳)\s?\((?:[Cc]ontinuation [Bb]et)[^()]*\)/g, 'C벳(컨티뉴에이션 벳)')
      .replace(/\((?:[Cc]ontinuation [Bb]et)(?:, ?[^()]*)?\)/g, '(컨티뉴에이션 벳)')
      .replace(/(?<![A-Za-z])c(?:-bet|벳)(?![A-Za-z])/g, 'C벳');
    // 'PCA(PokerStars Caribbean Adventure, 포커스타즈 …)' → 'PCA(포커스타즈 …)'. 용어 상자(glossary.js)가 있는 약어는 그쪽이 괄호를 걷으므로 건드리지 않는다
    const GK = glossKeys();
    t = t.replace(/\b([A-Z][A-Za-z+]{1,5})\(([A-Z][A-Za-z'’\- ]+), ?([^()]*[가-힣][^()]*)\)/g, (m, ab, en, ko) => (GK && GK.has(ab) ? m : `${ab}(${ko})`))
      .replace(/BvB\(Blind vs\.? Blind\)/g, 'BvB(블라인드 대 블라인드)').replace(/\(small ball\)/g, '');
    // 대회 진행 표기
    t = t.replace(/(\d+)개 핸드 클래스 중/g, '시작 패 $1종 중');
    t = t.replace(/\bDay (\d+)/g, '$1일 차').replace(/\bLevel (\d+)/g, '레벨 $1').replace(/\bHand #/g, '핸드 #');
    return parenCopula(t);
  }
  // 상금 줄(payJump·firstPrize): '2nd $2,460,000 -> 1st $3,690,000 (+$1,230,000)' → '2위 $2,460,000 → 1위 $3,690,000 (+$1,230,000)'
  const MONEY_EX = [
    [/^Deal struck: both locked (\S+); (\S+) and the trophy left to play for$/, '딜 성사: 두 사람 모두 $1 확보, 남은 $2과 트로피를 놓고 승부'],
    [/^Winner (\S+) vs runner-up (\S+) \(deal\)$/, '우승 $1 vs 준우승 $2 (딜)'],
    [/^Heads-up deal already made: (\w+) (\S+) and (\w+) (\S+) locked, (\S+) left for the winner$/, '헤즈업 딜 완료: $1 $2, $3 $4 확보, 우승자에게 $5 추가'],
    [/^not captured \(won by ([^)]+)\)$/, '기록 없음 (우승 $1)'], [/^not stated in source$/, '출처에 없음'],
  ];
  function money(s) {
    if (!s || typeof s !== 'string' || !/[A-Za-z]/.test(s)) return s;
    for (const [re, to] of MONEY_EX) if (re.test(s)) return s.replace(re, to);
    return s
      .replace(/\b(EUR|USD) ?(?=\d)/g, (m, c) => (c === 'EUR' ? '€' : '$'))
      .replace(/\b(\d+)(?:st|nd|rd|th)\b/g, '$1위').replace(/\s*->\s*/g, ' → ')
      .replace(/\(final table\)/g, '(파이널 테이블)')
      .replace(/next elimination \+/g, '다음 탈락 때 +').replace(/\bonly \+(\S+), flat jumps/g, '+$1뿐, 간격이 고름')
      .replace(/\+(\S+) for everyone else (?:if|when) (\w+) busts/g, '$2 탈락 시 남은 모두 +$1')
      .replace(/\+(\S+) for everyone (?:left|else)/g, '남은 모두 +$1')
      .replace(/\(bubble: the next elimination pays everyone (\S+)\)/g, '(버블: 다음 탈락 때 남은 모두 $1 확보)')
      .replace(/\(no one had busted yet\)/g, '(아직 탈락자 없음)')
      .replace(/\(this hand decides the title\)/g, '(이 핸드로 우승 결정)').replace(/\(this hand\)/g, '(이번 핸드)').replace(/\(this elimination\)/g, '(이번 탈락)')
      .replace(/\(this hand: (\w+) out in (\d+)위\)/g, '(이번 핸드: $1 $2위 탈락)')
      .replace(/; winner (\$[\d,.]+[MK]?)(?=$|\))/g, '; 우승 $1')
      // 짧은 스택 메모
      .replace(/; (.+?) had only ~(\d+) ?BB$/, '; $1 약 $2BB뿐')
      .replace(/; (\w+) ~(\d+) ?BB was the short stack/, '; 숏스택 $1 약 $2BB').replace(/; (\w+) was the short stack/, '; 숏스택 $1')
      .replace(/\((.+) still short\)/, '($1 — 아직 숏스택)')
      .replace(/\((\w+), the big chip leader, was not at risk\)/, '($1: 큰 칩 리더라 탈락 위험 없음)')
      .replace(/\((\w+), ~(\d+) ?BB, busted the very next hand\)/, '($1 약 $2BB, 바로 다음 핸드에 탈락)')
      .replace(/\((\w+) busted the next hand\)/, '($1 다음 핸드에 탈락)')
      .replace(/~(\d+(?:\.\d+)?) ?BB/g, '약 $1BB')
      .replace(/; (\d+)위 already (\S+)/g, '; $1위는 이미 $2')
      // 딜
      .replace(/\((?:after )?(?:a )?(heads-up|HU|three-way|3-way)( ICM)? deal\)/gi, (m, k, i) => `(${/^(heads|HU)/i.test(k) ? '헤즈업' : '3인'}${i ? ' ICM' : ''} 딜 후)`)
      .replace(/\((?:after )?(heads-up|three-way)( ICM)? deal; (?:listed first prize|original|listed 1위 prize was) ([^)]+)\)/gi, (m, k, i, v) => `(${k.toLowerCase() === 'heads-up' ? '헤즈업' : '3인'}${i ? ' ICM' : ''} 딜 후; 원래 1위 상금 ${v})`)
      .replace(/\(pre-deal; winner took (\S+) after a 3-way ICM deal\)/g, '(딜 전 금액; 3인 ICM 딜 후 우승자 $1)')
      .replace(/\(pre-deal; (\w+) took (\S+) after a 3-way deal\)/g, '(딜 전 금액; 3인 딜 후 $1 $2)')
      .replace(/\(pre-deal; ([\w ]+?) received (\S+) after heads-up deal(?:, ([\w ]+?) (\S+))?\)/g, (m, a, x, b, y) => `(딜 전 금액; 헤즈업 딜 후 ${a} ${x}${b ? `, ${b} ${y}` : ''})`)
      .replace(/\((\w+) (\S+) after HU ICM deal\)/g, '(헤즈업 ICM 딜 후 $1 $2)')
      .replace(/\(listed before the three-way ICM deal; winner received (\S+)\)/g, '(3인 ICM 딜 전 금액; 우승자 실수령 $1)')
      .replace(/\((\w+), per WPT\)/g, '($1, WPT 발표)')
      .replace(/\((?:includes|incl\.) (\S+) WPT World Championship seat\)/g, '($1 WPT 월드 챔피언십 시트 포함)')
      .replace(/\((?:includes|incl\.) (\S+) Tournament of Champions seat\)/g, '($1 토너먼트 오브 챔피언스 시트 포함)')
      .replace(/\((?:includes|incl\.) (\S+) seat\)/g, '($1 시트 포함)')
      .replace(/\(includes (\S+) added by (\w+)\)/g, '($2 추가 상금 $1 포함)');
  }
  const geo = s => (typeof s === 'string' ? s.replace(/(모두|전부|전체를|BB를|칩을|스택을) 거예요/g, '$1 걸어요') : s);   // '칩을 모두 겁니다'(걸다)
  const prose = (s, bb) => geo(cards(lex(plain(polite(chips(s, bb))))));   // 단위를 먼저 바꿔야 '10만입니다' → '2.5BB예요'
  const text = s => cards(lex(plain(polite(s))));                       // 칩 변환 없이(우승자의 길·선수 스타일·facts)
  const label = s => lex(polite(s));                                     // 제목·라벨: 평서체 '…막히다' 제목체는 그대로
  // 핸드 데이터의 해설 문자열을 한 번에 바꾼다(why·analysis·foldBasis·note 아님: note는 영어 원문 메모)
  const FIELDS = ['why'];
  function normalizeHands(H) {
    for (const h of H || []) {
      if (h.__ko) continue; h.__ko = true;
      const bb = h.blinds && h.blinds.bb;
      for (const a of h.actions || []) {
        for (const f of FIELDS) if (typeof a[f] === 'string') a[f] = prose(a[f], bb);
        const an = a.analysis;
        if (an && typeof an.verdict === 'string') an.verdict = label(an.verdict);
        if (an) { ['math', 'style'].forEach(k => { if (typeof an[k] === 'string') an[k] = prose(an[k], bb); }); ['pros', 'cons'].forEach(k => { if (Array.isArray(an[k])) an[k] = an[k].map(x => prose(x, bb)); }); }
        for (const fb of [a.foldBasis, a.giveUpBasis]) if (fb) for (const k in fb) { if (typeof fb[k] === 'string') fb[k] = prose(fb[k], bb); else if (Array.isArray(fb[k])) fb[k] = fb[k].map(x => (typeof x === 'string' ? prose(x, bb) : x)); }
      }
    }
    return H;
  }
  // 객체 안의 모든 한글 문자열을 f로(영문 원문·숫자 키는 그대로). f(문자열, 키)
  function deep(x, f, key) {
    if (typeof x === 'string') return /[가-힣]/.test(x) ? f(x, key) : x;
    if (Array.isArray(x)) { for (let i = 0; i < x.length; i++) x[i] = deep(x[i], f, key); return x; }
    if (x && typeof x === 'object') { for (const k in x) x[k] = deep(x[k], f, k); return x; }
    return x;
  }
  const LABEL_KEYS = /^(title|titleKo|label|labelKo|eventKo|stageKo|name)$/;
  const byKey = (s, k) => (LABEL_KEYS.test(k || '') ? label(s) : text(s));
  function normalizeAll(W) {
    const fresh = (W.HANDS || []).filter(h => !h.__ko);
    normalizeHands(fresh);
    for (const h of fresh) {
      const bb = h.blinds && h.blinds.bb;
      ['result', 'commentary', 'chipContextKo'].forEach(k => { if (h[k] != null) h[k] = deep(h[k], x => prose(x, bb)); });
      ['facts', 'unknowns'].forEach(k => { if (h[k] != null) h[k] = deep(h[k], x => text(x)); });
      ['title', 'eventKo', 'stageKo', 'stage'].forEach(k => { if (typeof h[k] === 'string') h[k] = names(label(h[k])); });
      ['firstPrize', 'payJump'].forEach(k => { if (typeof h[k] === 'string') h[k] = money(h[k]); });
    }
    if (W.PLAYER_STYLES && !W.PLAYER_STYLES.__ko) { deep(W.PLAYER_STYLES, byKey); Object.defineProperty(W.PLAYER_STYLES, '__ko', { value: true }); }
    if (W.JOURNEYS && !W.JOURNEYS.__ko) {
      for (const j of W.JOURNEYS) { for (const k in j) if (k !== 'firstPrize') { j[k] = deep(j[k], byKey, k); j[k] = deep(j[k], x => names(j.id === 'triton19-zang' && /[가-힣]/.test(x) ? x.replace(/애런 장\(Aaron Zang\)/g, '애런 장').replace(/(?:Aaron )?Zang(?![a-z])/g, '애런 장') : x)); } if (typeof j.firstPrize === 'string') j.firstPrize = money(j.firstPrize); }
      Object.defineProperty(W.JOURNEYS, '__ko', { value: true });
    }
  }
  // 회의 #20: 띄어쓰기와 이름 표기를 하나로
  const NAMES = [[/메인이벤트/g, '메인 이벤트'], [/페디야/g, '파딜랴'], [/수딧/g, '수티드']];
  const names = s => NAMES.reduce((o, [re, to]) => (re.lastIndex = 0, o.replace(re, to)), s);
  root.PokerKo = { names, normalizeAll, deep, polite, plain, chips, cards, lex, money, prose, text, normalizeHands, _word: word };
})(typeof window !== 'undefined' ? window : globalThis);
