/* game.js — 3-pass trainer: ① 내 플레이(분기+되돌리기) ② 프로의 실제 플레이 ③ 선택지 분석. */
(function () {
  'use strict';
  const E = window.PokerEngine, UI = window.PokerUI, Sim = window.PokerSim;
  // 회의 #17(Gemini 2차 리뷰): 대회 해설을 화면 말투(해요체)·단위(BB)·카드 기호로 한 번에 맞춘다(ko.js). 데이터 파일은 그대로.
  if (window.PokerKo) try { window.PokerKo.normalizeAll(window); } catch (e) { console.error('ko normalize', e); }
  if (window.PokerEasy) HANDS.forEach(h => { if (typeof h.title === 'string') h.title = PokerEasy.tidy(h.title); });   // 목록에 뜨는 제목도 같은 규칙으로 (회의 #20)
  const $ = (s, el) => (el || document).querySelector(s);
  const fmt = n => UI.formatAmt(n);            // 금액은 BB로 (회의 #5). 칩 그대로는 chipsF
  const chipsF = n => UI.formatChips(n);
  const amt2 = n => `${fmt(n)} <small class="chips">${chipsF(n)}</small>`;
  // 사용자 피드백(2026-12-06): 연출이 전체적으로 너무 짧다 → 바탕 박자를 1.5배로 늦춘다(ui.js의 PACE와 같은 값). 속도 설정은 그 위에 곱한다.
  const PACE = 1.5;
  const sleep = ms => new Promise(r => setTimeout(r, ms * PACE / G.speed));
  const nextFrame = () => new Promise(r => setTimeout(r, 0));
  const STREET_KO = { preflop: '프리플랍', flop: '플랍', turn: '턴', river: '리버' };
  const ACT_KO = { fold: '폴드', check: '체크', call: '콜', bet: '벳', raise: '레이즈', allin: '올인' };
  // 회의 #16(Gemini 검토): 콜은 '상대 총액(to)'이 아니라 '내가 더 내는 몫(put)'을 보인다. 버튼·가격 막대(L.toCall)와 같은 숫자. 예전 기록(put 없음)은 to로.
  const actLabel = (a, to, put) => ACT_KO[a] + (!to || a === 'check' || a === 'fold' ? '' : ' ' + fmt(a === 'call' && put != null ? put : to));
  const pct = x => (x * 100).toFixed(1) + '%';
  const pctI = x => Math.round(x * 100) + '%';   // 회의 #17 F-06: 이길 확률은 정수 %로(①과 같은 반올림)
  // 회의 #17 F-09: 0.05BB 미만은 부호 없는 '0BB', '+'는 0.05BB 이상일 때만
  const isZeroBB = (v, bb) => Math.abs(v / (bb || 1)) < 0.05;
  const sgnAmt = (v, bb) => (isZeroBB(v, bb) ? '0BB' : (v > 0 ? '+' : '') + fmt(v));
  const sgnAmt2 = (v, bb) => `${sgnAmt(v, bb)} <small class="chips">${isZeroBB(v, bb) ? '0' : (v > 0 ? '+' : '') + chipsF(v)}</small>`;   // F-16: 칩 쪽도 같은 부호
  const POS_KO = {};  // 포지션은 약어로 표기 → glossary.js가 "CO(Cutoff, 컷오프)"처럼 풀어씀
  const posKo = (h, p) => { const x = h.players[p].pos; return x === 'BTN' && h.players.every(q => q.posted === undefined) ? 'BTN / SB' : x; };
  const evName = h => h.eventKo || h.event;
  // ①과 라이브러리·여정 목록에서는 결과/상대 패를 암시하는 원래 제목 대신 중립 제목을 쓴다 (회의 #2 백로그 1)
  const playedSet = () => new Set(window.TRAINER_LOG.filter(l => l.pass2Seen).map(l => l.handId).concat(G.seen2 || []));
  function neutralTitle(h, side, noYear) {
    const st = h.stageKo || h.stage || '';
    const who = side != null ? `${h.players[side].name} 시점` : h.players.map(p => p.name).join(' vs ');
    return `${noYear ? '' : h.year || ''} ${st}${st ? ' · ' : ''}${who}`.trim();
  }
  const titleFor = (h, side, reveal) => (reveal ? h.title : neutralTitle(h, side));
  const stName = h => h.stageKo || h.stage;
  // 대회 최종 순위(데이터의 finish). 1위는 트로피, 2~5위는 'N위' 꼬리표. 라이브러리에서만 보여 준다(① 도중에는 이름 옆에 붙이지 않는다)
  const finTag = (h, name) => { const f = h.finish && h.finish[name]; return !f ? '' : f === 1 ? ' <span class="fin fin-1" title="이 대회 우승">🏆 우승</span>' : ` <span class="fin" title="이 대회 최종 순위">${f}위</span>`; };
  const finOnly = () => { const b = document.getElementById('lib-fin'); return !!(b && b.checked); };
  const FP_SAMPLES = 16;   // ③ 내 시점 EV의 상대 패 표본 수
  const esc = t => String(t == null ? '' : t).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
  function styleCard(name) {
    const st = (window.PLAYER_STYLES || {})[name];
    if (!st) return '';
    const ps = playerSteps(name);
    return `<details class="style-card"><summary>🎭 ${name} — <b>${esc(PokerEasy.tidy(st.styleKo))}</b></summary><p>${esc(PokerEasy.tidy(st.summary))}</p>${ps.n >= 5 ? `<div class="profile mini">${radarSVG([{ d: ps, cls: 'pro', name }], 170)}<p class="small muted">데이터 속 ${name}의 결정 ${ps.n}개가 인용한 원리로 본 사고 과정 분포 — 주로 <b>${STEP_SHORT[ps.v.indexOf(Math.max(...ps.v))]}</b></p></div>` : ''}${(st.tendencies || []).length ? `<ul>${st.tendencies.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}${st.achievements ? `<p class="small muted">${esc(st.achievements)}</p>` : ''}</details>`;
  }
  // 기록 해설의 본전 승률이 이 판의 팟과 2%p 넘게 어긋나면 해설의 숫자 대신 앱의 계산을 보여 준다(회의 #19, 콜 해설 56건)
  function mathText(a, L) {
    const t = a.analysis.math || '', m = /(\d+(?:\.\d+)?)% 이상 이기면 본전|본전 승률[은이]? 약? ?(\d+(?:\.\d+)?)%/.exec(t);
    if (!L || a.act !== 'call' || !(L.toCall > 0) || !m) return esc(t);
    const need = L.toCall / (L.pot + L.toCall) * 100; if (Math.abs(+(m[1] || m[2]) - need) <= 2) return esc(t);
    return `콜하려면 ${fmt(L.toCall)}, 콜한 뒤 팟은 ${fmt(L.pot + L.toCall)}예요. ${Math.round(need)}% 이상 이기면 본전이에요. <small class="muted">(기록 해설의 숫자가 이 판의 팟과 맞지 않아 앱의 계산으로 바꿨어요.)</small>`;
  }
  function analysisBlock(a, L) {
    const an = a && a.analysis; if (!an) return '';
    const raw = an.verdictRaw || an.verdict, vc = !raw ? '' : /실수|고위험|논쟁/.test(raw) ? ' vt-warn' : /표준|무난|합리|가격상/.test(raw) ? '' : ' vt-style';
    const cons = (an.cons || []).filter(x => !/^(특별히 걸리는 점은 (거의 )?없어요|답이 분명한 자리라|따로 적힌 위험은 없어요)/.test(x)), pros = an.pros || [];
    return `<div class="analysis">${an.verdict ? `<div class="verdict-tag${vc}">${esc(an.verdict)}</div>` : ''}
      <div class="two"><div><h5>🧮 수학으로 보면</h5><p>${mathText(a, L)}</p></div><div><h5>🎭 스타일로 보면</h5><p>${esc(an.style)}</p></div></div>
      ${pros.length || cons.length ? `<div class="two">${pros.length ? `<div><h5 class="pos">이렇게 친 이유</h5><ul>${pros.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}${cons.length ? `<div><h5 class="neg">감수한 위험</h5><ul>${cons.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}</div>` : ''}</div>`;
  }
  const PASS_KO = { 1: '① 내 플레이', 2: '② 프로의 실제 플레이', 3: '③ 선택지 분석' };

  window.TRAINER_LOG = window.TRAINER_LOG || [];
  const G = { speed: 1, hand: null, idx: -1, side: 0, pass: 1, S: null, history: [], p1: [], token: 0 };

  // ---------- textbook ----------
  // 데이터가 쓰는 다른 이름(회의 #19: 'three_bet' 같은 영문 id가 화면에 그대로 나왔다)
  const TAG_ALIAS = { bluff_catching: 'hero_call', bluff_frequency: 'bluff_alpha' }, TAG_PLAIN = { position: '포지션', three_bet: '3벳' };
  function tag(id) {
    id = TAG_ALIAS[id] || id;
    const TB = window.TEXTBOOK, p = TB && TB.principles[id];
    if (!p) return TAG_PLAIN[id] || '';
    return `<span class="term first noterm" data-pid="${id}" data-tip="${p ? (p.short || '').replace(/"/g, '&quot;') : ''}">${p ? p.title.replace(/\s*\(.*\)$/, '') : id}</span>`;
  }
  // 관련 개념은 한 줄로만 보여 준다. 단어에 마우스를 올리면 설명이 뜬다 (회의 #5: 📘 칩 줄 제거)
  const tags = ids => { const t = [...new Set((ids || []).map(tag).filter(Boolean))]; return t.length ? `<div class="tags small muted">📘 ${t.join(' · ')}</div>` : ''; };
  // 회의 #18: 플랍 읽는 순서(board.js). 플랍의 첫 결정에만 붙인다
  const flopRead = (S, side) => { try { return window.BoardRead && S.street === 'flop' && !(S.log || []).some(x => x.street === 'flop' && x.p === side) ? BoardRead.read(S, side) : null; } catch (e) { return null; } };
  const tbTag = id => { const TB = window.TEXTBOOK, p = TB && TB.principles[id]; return `<span class="tb-tag" data-pid="${id}">${p ? p.title : id}</span>`; };
  function openModal(html) { $('#modal-body').innerHTML = html; $('#modal').classList.add('open'); for (let e = $('#modal-body'); e && e !== document.body; e = e.parentElement) e.scrollTop = 0; }   // 교과서 목록에서 들어가면 글이 중간부터 보이던 문제
  function openPrinciple(id) {
    const p = window.TEXTBOOK && window.TEXTBOOK.principles[id]; if (!p) return;
    openModal(`<p class="small"><a href="#" class="tb-back">← 목차</a></p><h2>${p.title}</h2><p class="muted">${p.short || ''}</p>${p.body || ''}${p.formula ? `<pre class="formula">${p.formula}</pre>` : ''}${p.example ? `<div class="example"><b>예시</b><br>${p.example}</div>` : ''}`);
  }
  function openTextbook() {
    const TB = window.TEXTBOOK; if (!TB) return;
    openModal(`<h2>📘 홀덤 기본 교과서</h2>` + TB.chapters.map((c, i) => `<section><h3>${c.title}</h3><p class="muted">${c.intro || ''}</p><div>${(c.principleIds || []).map(tbTag).join(' ')}</div></section>`).join(''));
  }
  // 회의 #7 15: 클릭으로만 쓰던 요소를 키보드로도 (WCAG 2.1.1) — 포커스를 주고 Enter·Space를 클릭으로
  const KB_SEL = '.hand-card, .jcard, .tb-tag, .spoiler:not(.shown), [data-jstep], .term.first';
  const kbPrep = root => (root.querySelectorAll ? root.querySelectorAll(KB_SEL) : []).forEach(el => { if (!el.hasAttribute('tabindex')) { el.setAttribute('tabindex', '0'); if (!el.matches('.term')) el.setAttribute('role', 'button'); } });
  // 회의 #14 7-0: 추가된 노드 자신과 그 자손만 처리한다(예전엔 부모 전체를 다시 훑어 카드 1,375장에서 O(n²)). 형제는 각자 addedNodes로 들어온다
  const kbOne = el => { if (!el.hasAttribute('tabindex')) { el.setAttribute('tabindex', '0'); if (!el.matches('.term')) el.setAttribute('role', 'button'); } };
  new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => { if (n.nodeType === 1) { if (n.matches && n.matches(KB_SEL)) kbOne(n); kbPrep(n); if (n.matches && n.matches('.film')) filmRun(n); else if (n.querySelectorAll) n.querySelectorAll('.film').forEach(filmRun); } }))).observe(document.body, { childList: true, subtree: true });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const el = e.target; if (!el.matches || !el.matches(KB_SEL)) return;
    e.preventDefault();
    if (el.matches('.term')) { el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); return; }
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  document.addEventListener('click', e => { const d = $('#hd-set'); if (d && d.open && !d.contains(e.target)) d.open = false; });
  document.addEventListener('click', e => {
    if (e.target.closest('.tb-back')) { e.preventDefault(); return openTextbook(); }
    const t = e.target.closest('.tb-tag, .tip-link'); if (t) { e.preventDefault(); if (window.Tips) Tips.hide(0); return openPrinciple(t.dataset.pid); }
    if (e.target.id === 'modal' || e.target.closest('#modal-close')) $('#modal').classList.remove('open');
    const b = e.target.closest('[data-hand]'); if (b) startHand(+b.dataset.hand, +b.dataset.side, 1);
    const sp = e.target.closest('.spoiler'); if (sp) sp.classList.add('shown');
  });

  // ---------- list ----------
  // ---------- home: random continuous play ----------
  function loadQueue() { try { return JSON.parse(localStorage.getItem('pkQueue') || '[]'); } catch (e) { return []; } }
  function saveQueue(q) { try { localStorage.setItem('pkQueue', JSON.stringify(q)); } catch (e) {} }
  // 폴드 가중 큐 (회의 #2 백로그 3): 내가 맡은 쪽이 '폴드' 결정을 내리는 핸드가 40% 이상 되도록 섞는다.
  const sideFolds = (h, s) => h.actions.some(a => a.p === s && a.act === 'fold');
  const sideFacesBet = (h, s) => { try { const S = Sim.create(h, s); for (const a of h.actions) { if (S.done) break; const L = Sim.legal(S, S.toAct); if (S.toAct === s && L.toCall > 0) return true; Sim.apply(S, S.toAct, a.act === 'call' ? { act: 'call', to: L.maxC } : a.act === 'allin' ? { act: 'allin', to: L.maxTo } : { act: a.act, to: a.to || 0 }); } } catch (e) {} return false; };
  function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  // 회의 #21(사용자 "프로 경기 랜덤으로 섞고"): 안 쳐 본 판만으로 큐를 만들고, 같은 대회는 최근 6판 안에, 같은 선수는 최근 3판 안에 다시 나오지 않게 고른다.
  const evKey = h => h.year + '|' + ((String(h.event || '').match(/WSOP Europe|WSOP Paradise|WSOP|EPT|WPT|Triton|PokerStars Players|Super High Roller Bowl|Poker Masters|PokerGO|Poker Open|partypoker|Poker Party|Aussie|National Heads/i) || [h.series || h.event])[0]).toLowerCase();
  function mixer(H) {
    const by = new Map(H.map(h => [h.id, h])), ev = [], pl = [];
    return list => { let k = -1; const n = Math.min(60, list.length);
      for (let i = 0; i < n && k < 0; i++) { const h = by.get(list[i].id); if (!ev.slice(-6).includes(evKey(h)) && !h.players.some(p => pl.slice(-6).includes(p.name))) k = i; }
      const it = list.splice(k < 0 ? 0 : k, 1)[0], h = by.get(it.id); ev.push(evKey(h)); h.players.forEach(p => pl.push(p.name)); return it; };
  }
  const libSig = H => H.length + '|' + E.hashStr(H.map(h => h.id).join(','));   // 라이브러리에 새 판이 들어오면 큐를 다시 섞는다(전에는 옛 큐가 끝날 때까지 새 판이 안 나왔다)
  function buildQueue(foldOnly) {
    const all = window.HANDS || [], done = new Set(window.TRAINER_LOG.map(l => l.handId)), left = all.filter(h => !done.has(h.id)), H = left.length ? left : all, folds = [], others = [];
    H.forEach(h => {
      const fs = [0, 1].filter(s => (h.hero == null || h.hero === s) && sideFolds(h, s));
      if (fs.length) folds.push({ id: h.id, side: fs[Math.floor(Math.random() * fs.length)], fold: true });
      else if (!foldOnly) { const side = h.hero != null ? h.hero : (Math.random() < 0.5 ? 0 : 1); others.push({ id: h.id, side }); }
    });
    shuffle(folds); shuffle(others);
    const q = [], take = mixer(H);
    if (foldOnly) { while (folds.length) q.push(take(folds)); return q; }
    while (folds.length || others.length)     // 5개 중 2개는 폴드 결정 핸드. 자리는 매번 섞는다(두 판 다 접는 판이라는 규칙이 읽히지 않게)
      for (const f of shuffle([1, 1, 0, 0, 0])) { const L = f ? folds : others; if (L.length) q.push(take(L)); }
    return q;
  }
  // ---------- 간격 반복(라이트너): 틀린 장면은 5핸드 뒤, 다시 틀리면 다시 5핸드 뒤, 맞히면 15핸드 뒤 한 번 더 (회의 #2 백로그 15) ----------
  function loadReview() { try { return JSON.parse(localStorage.getItem('pkReview') || '[]'); } catch (e) { return []; } }
  function saveReview(r) { try { localStorage.setItem('pkReview', JSON.stringify(r)); } catch (e) {} }
  function handsPlayedCount() { try { return +(localStorage.getItem('pkCount') || 0); } catch (e) { return 0; } }
  function scheduleReview(h, side, mistakes) {
    const n = handsPlayedCount(), R = loadReview().filter(x => !(x.id === h.id && x.side === side)), prev = loadReview().find(x => x.id === h.id && x.side === side);
    if (mistakes) R.push({ id: h.id, side, due: n + 5, box: 1, why: mistakes });
    else if (prev && prev.box === 1) R.push({ id: h.id, side, due: n + 15, box: 2, why: prev.why });
    saveReview(R);
  }
  // ---------- 입문 5판 (회의 #14 제안 8) ----------
  // 처음 5판은 헤즈업에서 상대의 프리플랍 올인을 '마주한 쪽'을 맡는다(가격·승률 두 칸만 생각하면 되는 판).
  // 유효 스택 상한은 이 상수 하나다. WP-E의 5(a)(내시 쇼브 범위)가 들어가서 10에서 15로 올렸다(회의 #14 결정 8).
  const INTRO_N = 5, INTRO_MAX_BB = 15;
  // 데이터의 unknowns는 자유 문장이다. 스택 추정만 적힌 것과 '확인했다'는 메모는 판정을 흔들지 않는 것으로 보고,
  // 카드·액션·금액(블라인드·레벨·앤티·포지션·순서 등)이 걸린 것만 '확인 안 된 부분'으로 센다. 애매하면 '걸린다' 쪽으로 센다.
  const UNK_NONE = /confirmed against|general poker math|not something .{0,40} said/i;
  const UNK_STACK = /stack|스택|chip[- ]?counts?|칩 ?카운트|chips in play|in play/i;
  const UNK_HARD = /\bcards?\b|suits?\b|hole|hand:|\bboard\b|\bturn\b|\briver\b|kicker|blind|level|\bante\b|order|button|position|seat label|street|limp|카드|무늬|보드|턴|리버|블라인드|레벨|앤티|순서|포지션|버튼|림프/i;
  const hardUnknowns = h => (h.unknowns || []).filter(u => !UNK_NONE.test(u) && !(UNK_STACK.test(u) && !UNK_HARD.test(u)));
  // 끝낸 판 수 = 결정을 하나라도 기록한 서로 다른 판(계정 기록과 합쳐진 TRAINER_LOG 기준). except: 지금 치는 판은 빼고 센다
  const handsDone = except => { const s = new Set(window.TRAINER_LOG.map(l => l.handId)); if (except != null) s.delete(except); return s.size; };
  // 입문 후보 판: 헤즈업, 프리플랍 첫 자발 행동이 올인, 그 응답(콜·폴드)을 내가 한다, 유효 스택 ≤ INTRO_MAX_BB, 두 사람 카드가 다 있고 카드·액션 불확실 없음
  function introFacing(h) {
    if ((h.playersLeft || 2) > 2 || hardUnknowns(h).length) return null;
    if (!h.players.every(p => p.cards && p.cards.length === 2 && p.cards.every(c => c && !/\?/.test(c)))) return null;
    if (Math.min(...h.players.map(p => p.stack)) / h.blinds.bb > INTRO_MAX_BB) return null;
    try {
      const S = Sim.create(h, 0); if (!S.hu) return null;
      const a0 = h.actions[0], a1 = h.actions[1];
      if (!a0 || !a1 || a0.street !== 'preflop' || a1.street !== 'preflop' || a0.p !== S.toAct || a1.p !== 1 - a0.p) return null;
      const L0 = Sim.legal(S, S.toAct), shove = a0.act === 'allin' || ((a0.act === 'raise' || a0.act === 'bet') && (a0.to || 0) >= L0.maxTo);
      if (!shove || (a1.act !== 'call' && a1.act !== 'fold')) return null;
      const side = a1.p; if (h.hero != null && h.hero !== side) return null;
      const act = { act: 'allin', to: L0.maxTo }; Sim.updateRange(S, S.toAct, act, L0); Sim.apply(S, S.toAct, act);
      const L = Sim.legal(S, side); if (!(L.toCall > 0)) return null;
      return { side, resp: a1.act, S, L };
    } catch (e) { return null; }
  }
  // 5판 계획은 한 번 정해 localStorage에 둔다. 3번째 자리는 "계산은 비싸다는데 프로는 콜한 판"(m < −0.05, 채점과 같은 식 e − need).
  //   지금 모델로는 그런 판이 없을 수 있어서, 없으면 계산이 근소(|m| ≤ 0.05)한데 프로가 콜한 판을 넣는다. 그것도 없으면 무작위.
  //   후보가 INTRO_N개보다 적으면 null(조용히 평소 무작위로).
  //   회의 #19: 상대가 먼저 올인한 판에는 '폴드가 맞는 판'이 하나도 없어 늘 콜만 배우게 된다. 내가 먼저 레이즈하고 올인을 받은 판 중
  //   프로가 접었고 계산으로도 폴드인 판을 2번째와 5번째에 넣는다(첫 레이즈는 프로가 한 대로 자동으로 친다).
  const INTRO_V = 2, INTRO_FOLD = [['wsop-hu-2125-2', 1], ['wsop-me-2225-24', 0], ['pgt-aria-47', 0]];
  const introAuto = (S, L, p) => G.pass === 1 && G.autoOpen === G.hand.id && S.hu && S.street === 'preflop' && !S.branched && S.stacks[1 - p] > 0 && L.toCall < S.stacks[p];
  function introPlan() {
    const H = window.HANDS || [];
    let P = null; try { P = JSON.parse(localStorage.getItem('pkIntro') || 'null'); } catch (e) {}
    if (P && P.v === INTRO_V && P.max === INTRO_MAX_BB && Array.isArray(P.q) && P.q.every(x => H.some(h => h.id === x.id))) return P.q;
    const C = [];
    H.forEach(h => { const f = introFacing(h); if (!f) return;
      let m = null; if (f.resp === 'call') { try { const e = Sim.eqVsRange(Sim.cardsOf(f.S, h, f.side), Sim.rangeOf(f.S, 1 - f.side), [], 2000); m = e - f.L.toCall / (f.L.pot + f.L.toCall); } catch (e) {} }
      C.push({ id: h.id, side: f.side, m }); });
    if (C.length < INTRO_N) return null;
    shuffle(C);
    const third = C.find(c => c.m != null && c.m < -0.05) || C.find(c => c.m != null && Math.abs(c.m) <= 0.05);
    const rest = C.filter(c => c !== third).slice(0, INTRO_N - (third ? 1 : 0));
    if (third) rest.splice(2, 0, third);
    const q = rest.map(c => ({ id: c.id, side: c.side })), folds = shuffle(INTRO_FOLD.filter(x => H.some(h => h.id === x[0]))).slice(0, 2).map(x => ({ id: x[0], side: x[1], auto: true }));
    [1, 4].forEach((k, i) => { if (folds[i]) q[k] = folds[i]; });
    try { localStorage.setItem('pkIntro', JSON.stringify({ v: INTRO_V, max: INTRO_MAX_BB, q, n: C.length })); } catch (e) {}
    return q;
  }
  function nextIntro() {
    if (handsDone() >= INTRO_N) return null;
    const q = introPlan(); if (!q) return null;
    const done = new Set(window.TRAINER_LOG.map(l => l.handId));
    return q.find(x => !done.has(x.id)) || null;
  }
  function nextRandom(mode) {
    try { localStorage.setItem('pkCount', String(handsPlayedCount() + 1)); } catch (e) {}
    { const H0 = window.HANDS || [], R = loadReview(), n = handsPlayedCount(), due = R.find(x => x.due <= n && H0.some(h => h.id === x.id));
      if (due) { saveReview(R.filter(x => x !== due).concat([Object.assign({}, due, { due: n + 1000 })])); G.reviewing = due; G.journey = null;
        UI.toast(`🔁 복습: 전에 아쉬웠던 장면이에요 (${String(due.why).replace('과다 폴드', '아까운 폴드').replace('과다 콜', '비싼 콜').replace('근거 오답', '이유를 틀림')})`, { type: 'info', ms: 2600 }); return startHand(H0.findIndex(h => h.id === due.id), due.side, 1); } }
    G.reviewing = null;
    const H = window.HANDS || []; if (!H.length) return;
    if (mode === 'fold' || mode === 'mixed') G.mode = mode;
    if (G.mode !== 'fold') { const it = nextIntro(), i = it ? H.findIndex(h => h.id === it.id) : -1;
      if (i >= 0) { G.streak = (G.streak || 0) + 1; G.journey = null; G.autoOpen = it.auto ? it.id : null; return startHand(i, it.side, 1); } }
    const key = G.mode === 'fold' ? 'pkQueueFold' : 'pkQueue';
    let q = []; try { q = JSON.parse(localStorage.getItem(key) || '[]'); } catch (e) {}
    const sig = libSig(H), done = new Set(window.TRAINER_LOG.map(l => l.handId)), fresh = q.filter(x => !done.has(x.id));   // 다른 기기에서 이미 친 판도 건너뛴다
    q = (fresh.length ? fresh : q).filter(x => H.some(h => h.id === x.id));
    try { if (localStorage.getItem(key + 'Sig') !== sig) { q = []; localStorage.setItem(key + 'Sig', sig); } } catch (e) {}
    if (!q.length) q = buildQueue(G.mode === 'fold');
    const it = q.shift(); try { localStorage.setItem(key, JSON.stringify(q)); } catch (e) {}
    G.streak = (G.streak || 0) + 1; G.journey = null;
    startHand(H.findIndex(h => h.id === it.id), it.side, 1);
  }
  function renderList() {
    if (G.cleanup) { try { G.cleanup(); } catch (e) {} G.cleanup = null; }
    if (G.story) { G.story.skip(); G.story = null; }
    G.token++;
    $('#view-game').hidden = true; $('#view-hist').hidden = true; $('#view-list').hidden = false;
    const H = window.HANDS || [];
    const played = new Set(window.TRAINER_LOG.map(l => l.handId));
    const matches = window.TRAINER_LOG.filter(l => l.pro), agree = matches.filter(l => l.match).length;
    // 회의 #14 제안 8: 5판 전 홈은 소개 한 줄·지금 사다리 칸·시작 버튼만(지표 타일·'채점 대상' 문단은 0과 '-'뿐이라 숨긴다, B7)
    if (played.size < INTRO_N) {
      const ld = ladderState(), n = played.size;
      $('#home').innerHTML = `<div class="hero home-first"><h2>헤즈업 교본</h2>
        <p class="home-one">실제 대회 판을 프로와 같은 자리에서 쳐 보고, 내 생각과 프로의 생각을 비교해 봐요.</p>
        <p class="ladder-one">🪜 지금 연습 중 · <b>${ld.i + 1}단계 ${ld.rung.name}</b> — “${ld.rung.q}”</p>
        <button class="pk-btn raise big home-go" id="start-random">${n ? `▶ 이어서 하기 <small>첫 ${INTRO_N}판 중 ${n + 1}번째</small>` : '▶ 첫 판 시작'}</button>
        <p class="small muted">처음 ${INTRO_N}판은 상대의 올인에 콜할지 접을지만 정해요. 그다음부터는 플랍·턴·리버도 직접 쳐요.</p>
        <div id="coach-box"></div></div>`;
    } else
    $('#home').innerHTML = `<div class="hero home-main">
      <div id="coach-box"></div>
      <div class="home-acts"><button class="pk-btn raise big" id="start-random">▶ 프로 경기 이어서 치기</button><button class="pk-btn call" id="start-fold">🧭 폴드 훈련</button><button class="pk-btn" id="open-hist">📒 내 기록 복기${window.TRAINER_LOG.length ? ` <small>${window.PlayStore ? PlayStore.groups(window.TRAINER_LOG).size + '판' : ''}</small>` : ''}</button></div>
      <p class="small muted">실제 대회 핸드 <b>${H.length}</b>개를 섞어서 내요. 안 쳐 본 판이 <b>${H.filter(h => !played.has(h.id)).length}</b>개 남았어요.</p>
      <details class="home-more"><summary>숫자 더 보기</summary>
      ${(() => { const J = window.TRAINER_LOG.filter(l => l.judge && l.judge.scored); const ok = J.filter(l => l.judge.type === 'ok').length, cl = J.filter(l => l.judge.type === 'close').length, oc = J.filter(l => l.judge.type === 'overCall'), of = J.filter(l => l.judge.type === 'overFold');
        const hold = window.TRAINER_LOG.filter(l => l.judge && l.judge.type === 'bluffHold').length;
        // 회의 #14 제안 6: 과다 폴드를 리버 전 올인과 리버로 나눈다(합치면 스트리트 구성 때문에 '폴드에 엄격한' 것처럼 보인다). 리버 쪽은 TV 대회 상대 기준
        const ofA = of.filter(l => l.street !== 'river'), ofR = of.filter(l => l.street === 'river');
        const tile = (name, L) => `<div>${name}<b>${L.length}${L.length ? ` <small>−${L.reduce((n, l) => n + l.judge.lossBB, 0).toFixed(1)}BB</small>` : ''}</b></div>`;
        return `<div class="stats fold-stats"><div>콜·폴드 판단 <small>채점 ${J.length}번</small><b>${J.length || hold ? `✅${ok} · ➖${cl} · ⚠️${oc.length + of.length}${hold ? ` · 🎭${hold}` : ''}` : '-'}</b></div>${tile('비싼 콜', oc)}${tile('아까운 폴드 · 올인', ofA)}${tile('아까운 폴드 · 리버', ofR)}</div>
        <p class="small muted">콜하면 승부가 끝나는 결정(올인과 리버)만 채점해요. 상금이나 상대의 블러프에 따라 답이 바뀌는 자리(🎭)는 채점하지 않아요.</p>`; })()}
      ${(() => { const K = window.TRAINER_LOG.filter(l => l.res != null && l.judge && l.ctx); if (!K.length) return '';
        // 회의 #12 R5: 한 판에서는 운의 몫이 결정의 몫보다 2.5배쯤 커서 나란히 두면 결과에 눈이 간다. 올인 콜을 15번 모은 뒤 누적으로만 보인다.
        if (K.length < 15) return `<p class="small muted">올인 콜 15번이 모이면, 딴 칩이 결정 덕인지 운 덕인지 나눠 보여 드려요 (${K.length}/15)</p>`;
        let D = 0, Z = 0, V = 0; K.forEach(l => { const T = l.ctx.potBB + l.ctx.callBB, e = l.judge.e; D += e * T - l.ctx.callBB; Z += l.res * T - l.ctx.callBB; V += T * T * e * (1 - e); });
        const X = 1.64 * Math.sqrt(V), sg = v => (Math.round(Math.abs(v)) === 0 ? '' : v > 0 ? '+' : '−') + Math.abs(v).toFixed(0) + 'BB';   // F-09: ±0BB 없이
        return `<div class="stats"><div>올인 콜 ${K.length}번의 결과<b>${sg(Z)}</b></div><div>결정으로 번 몫<b>${sg(D)}</b></div><div>운의 몫<b>${sg(Z - D)}</b></div></div>
          <p class="small muted">결과 = 결정의 몫 + 운의 몫이에요(칩 기준). ${K.length}번이면 운만으로 ±${X.toFixed(0)}BB쯤 오르내리는 건 흔해요. ${Math.abs(D) < X ? '결정의 몫이 아직 운과 구별되지 않아요.' : '결정의 몫이 운의 폭을 넘어섰어요.'} 운의 몫은 판이 쌓일수록 0 쪽으로 돌아가고, 결정의 몫은 쌓여요. 리버 콜은 승률 계산이 거칠어서 넣지 않았어요.</p>`; })()}
      ${(() => { const B = window.TRAINER_LOG.filter(l => l.belief); if (!B.length) return ''; const pr = B.filter(l => l.belief.price.ok).length, fast = B.filter(l => l.belief.price.ok && l.belief.price.inTime).length, C = B.filter(l => l.belief.coherent != null), co = C.filter(l => l.belief.coherent).length, R = B.filter(l => !l.belief.hint && l.judge && l.judge.eRaw != null && l.street !== 'river');
        // 회의 #11 P10: 브라이어는 스트리트 구성이 값을 정하고 30개로는 실력을 가르지 못한다(구분에 71~342개 필요). 방향은 15개면 ±3~4%p로 잡힌다.
        // 열린 끝 칸('80% 이상' 등)의 적중은 치우침 0으로 세고, 리버는 블러프 가정에 따라 값이 움직여 뺀다. 숫자 대신 말로, 5%p 이상일 때만.
        const bias = R.length ? R.reduce((n, l) => n + (readHit(l) && readOpen(l) ? 0 : l.belief.q - l.judge.eRaw), 0) / R.length : 0;
        const dir = R.length < 15 ? `모으는 중 ${R.length}/15` : bias >= 0.05 ? '높게 보는 편' : bias <= -0.05 ? '낮게 보는 편' : '치우침 없음';
        return `<div class="stats"><div>본전 승률 계산<b>${pr}/${B.length}</b><small> 5초 이내 ${fast}</small></div><div>예상한 승률대로 선택<b>${co}/${C.length}</b></div><div>승률 예측 성향 <small>(리버 제외)</small><b>${dir}</b></div></div>
        <p class="small muted">승률 예측 성향은 내가 예상한 승률이 앱의 계산보다 늘 높거나 낮은지를 봐요. ${R.length >= 15 && bias >= 0.05 ? '내 패를 조금 좋게 보는 편이에요. 상대가 강하게 칠 때 한 칸 낮춰 골라 보세요.' : R.length >= 15 && bias <= -0.05 ? '내 패를 조금 나쁘게 보는 편이에요. 값이 쌀 때 한 칸 높여 골라 보세요.' : '한 판 한 판의 맞고 틀림보다 어느 쪽으로 치우치는지가 고칠 거리예요.'}</p>`; })()}
      ${profileBlock()}
      <div class="stats"><div>플레이한 핸드 <small>(다시 친 판은 한 번만)</small><b>${played.size}</b></div><div>프로와 일치율(보조)<b>${matches.length ? Math.round(agree / matches.length * 100) + '%' : '-'}</b></div><div>아직 안 쳐 본 핸드<b>${H.filter(h => !played.has(h.id)).length}</b></div></div>
      <div class="hist-entry">${syncNote()}</div></details>
      <details class="home-more"><summary>이 앱은 어떻게 하나요?</summary><p class="small">핸드마다 ① 내 플레이 → ② 프로의 실제 플레이 → ③ 선택지 분석 순으로 진행돼요. 어느 쪽 선수가 될지는 랜덤이에요. 금액은 모두 빅 블라인드(BB) 단위예요.</p><p class="small">접을지 고민되는 장면이 5판에 2판쯤 섞여 있어요. 폴드 훈련은 그런 장면만 이어져요.</p></details>
      </div>`;
    renderCoach();
    // 회의 #14 B9·A7: 상대 패 고르기의 홈 누적 문장은 판 수와 상관없이 보이지 않는다(기록은 그대로 쌓인다)
    { const b = $('#open-hist'); if (b) b.onclick = () => renderHistory(); }
    $('#start-random').onclick = () => nextRandom('mixed');
    { const b = $('#start-fold'); if (b) b.onclick = () => nextRandom('fold'); }
    // 회의 #14 B6: 우승자의 길 24장은 카드 하나로 접고, 처음 펼칠 때 그린다
    // 회의 #17 F-25: 우승자의 길은 연도순(최신 먼저). id로 찾으므로 정렬해도 안전
    const J = (window.JOURNEYS || []).slice().sort((a, b) => (b.year || 0) - (a.year || 0)), jbox = $('#journeys'), jWasOpen = !!(jbox.querySelector('details') || {}).open;
    jbox.innerHTML = J.length ? `<details class="jfold"${jWasOpen ? ' open' : ''}><summary>🏆 우승자의 길 ${J.length}개 보기 <small class="muted">— 챔피언이 칩을 지키고 키워 간 과정, 특히 언제·왜 폴드했는지</small></summary><div class="jgrid"></div></details>` : '';
    const jRender = () => { const g = jbox.querySelector('.jgrid'); if (!g || g.childElementCount) return;
      g.innerHTML = J.map(j => {
        const hs = journeyHands(j.id), folds = hs.filter(heroFolded).length, done = hs.filter(x => played.has(x.id)).length;
        return `<article class="jcard" data-journey="${esc(j.id)}"><div class="hc-top"><span class="hc-year">${j.year}</span><span class="small muted">${done}/${hs.length}</span></div>
        <h3>${esc(j.titleKo || j.champion)}</h3><p class="muted small">${esc(j.eventKo || j.event)}${j.firstPrize ? ' · 우승 ' + esc(j.firstPrize) : ''}</p>
        ${chartSVG(j, -1, true)}<p class="small">핵심 장면 ${hs.length}개${folds ? ` · 폴드 결정 ${folds}개 포함` : ''}</p></article>`; }).join(''); };
    { const d = jbox.querySelector('details'); if (d) { d.ontoggle = () => { if (d.open) jRender(); }; if (d.open) jRender(); } }
    // 회의 #14 7a: 라이브러리 1,375장은 <details>를 펼칠 때 그린다. 계정 기록과 합친 뒤 다시 그릴 때는 펼쳐져 있을 때만 새로 그린다
    const lib = $('#view-list details.library'), list = $('#hand-list');
    const libRender = () => { const seen2 = playedSet();
      list.innerHTML = H.map((h, i) => `<article class="hand-card" data-hand="${i}" data-side="${Math.random() < 0.5 ? 0 : 1}">
        <div class="hc-top"><span class="hc-year">${h.year}</span><span class="conf conf-${h.confidence}">신뢰도 ${({ high: '높음', medium: '보통', low: '낮음' })[h.confidence] || '?'}</span></div>
        <h3>${esc(seen2.has(h.id) ? h.title : neutralTitle(h))}</h3><p class="muted small">${esc(evName(h))} · ${esc(stName(h))}</p>
        <p class="small">${h.players.map(p => esc(p.name) + finTag(h, p.name)).join(' vs ')}${played.has(h.id) ? ' <span class="done">✔</span>' : ''}</p></article>`).filter((x, i) => !finOnly() || H[i].finish).join('') || '<p>핸드 데이터가 없어요.</p>'; };
    { const fb = $('#lib-fin'); if (fb) { $('#lib-fin-n').textContent = H.filter(h => h.finish).length; fb.onchange = () => libRender(); } }
    if (lib) { lib.ontoggle = () => { if (lib.open && !list.childElementCount) libRender(); }; if (lib.open) libRender(); else list.innerHTML = ''; }
    else libRender();
    $('#lib-count').textContent = H.length;
  }
  // ---------- 내 행동 조언 (회의 #15, coach.js) ----------
  // 홈의 플레이 버튼 아래. 기록이 바뀔 때마다 다시 분석하고, 지표 요약은 계정의 설정·진도 문서(behavior)에도 둔다(Claude가 읽어 편지를 쓴다).
  function coachNow(ld) {
    const res = Coach.analyze(window.TRAINER_LOG, { ladder: ld, seen2: playedSet() });
    if (window.PlayStore) PlayStore.setBehavior({ at: new Date().toISOString(), plays: res.nPlays, decisions: res.nDec, cards: res.cards.map(c => ({ id: c.id, lv: c.lv, text: c.text })), metrics: res.metrics });
    return res;
  }
  function renderCoach() {
    const box = $('#coach-box'); if (!box || !window.Coach) return;
    let ld = null; try { ld = ladderState(); } catch (e) {}
    const res = coachNow(ld);
    const mail = window.PlayStore && PlayStore.mail();
    Coach.mount(box, res, mail && mail.text ? mail : null);
  }
  // ---------- 사고 과정 프로필 (레이더) ----------
  const STEP_SHORT = ['상황', '상대 성향', '상대 레인지', '내 핸드 위치', '가격', '목적', '다음 계획'];
  function stepDist(steps) {
    const ids = window.PokerQuiz.STEPS.map(s => s.id), c = ids.map(() => 0); let n = 0;
    steps.forEach(x => { const i = ids.indexOf(x); if (i >= 0) { c[i]++; n++; } });
    return { v: c.map(x => (n ? x / n : 0)), n };
  }
  let PLAYER_STEPS = null;
  function playerSteps(name) {
    if (!PLAYER_STEPS) { PLAYER_STEPS = {}; (window.HANDS || []).forEach(h => h.actions.forEach(a => { const st = window.PokerQuiz.proStep(a), nm = h.players[a.p] && h.players[a.p].name; if (st && nm) (PLAYER_STEPS[nm] = PLAYER_STEPS[nm] || []).push(st); })); }
    return stepDist(PLAYER_STEPS[name] || []);
  }
  function radarSVG(series, size) {
    size = size || 220; const c = size / 2, r = size / 2 - 34, N = 7;
    const pt = (i, v) => { const a = -Math.PI / 2 + i * 2 * Math.PI / N; return [c + Math.cos(a) * r * v, c + Math.sin(a) * r * v]; };
    const max = Math.max(0.3, ...series.flatMap(s => s.d.v));
    const grid = [0.33, 0.66, 1].map(f => `<polygon points="${[...Array(N)].map((_, i) => pt(i, f).join(',')).join(' ')}" class="rd-grid"/>`).join('');
    const axes = [...Array(N)].map((_, i) => { const [x, y] = pt(i, 1.18); return `<text x="${x}" y="${y}" class="rd-lab" text-anchor="middle">${STEP_SHORT[i]}</text>`; }).join('');
    const polys = series.map(s => `<polygon points="${s.d.v.map((v, i) => pt(i, v / max).join(',')).join(' ')}" class="rd-poly ${s.cls}"><title>${s.name}</title></polygon>`).join('');
    return `<svg viewBox="0 0 ${size} ${size}" class="radar" role="img" aria-label="사고 과정 프로필">${grid}${axes}${polys}</svg>`;
  }
  function profileBlock() {
    const L = window.TRAINER_LOG.filter(l => l.thinkStep);
    if (L.length < 3) return (qLevel() === 'basic' ? '' : `<p class="small muted">🧠 결정할 때 가장 중요하게 본 기준을 ${3 - L.length}번 더 고르면, 프로와 비교한 그림이 여기에 나와요.</p>`);
    const me = stepDist(L.map(l => l.thinkStep)), pro = stepDist(L.filter(l => l.proStep).map(l => l.proStep));
    const top = d => STEP_SHORT[d.v.indexOf(Math.max(...d.v))];
    return `<div class="profile"><div>${radarSVG([{ d: pro, cls: 'pro', name: '같은 결정에서 프로' }, { d: me, cls: 'me', name: '나' }])}</div>
      <div class="small"><h4 style="margin:0 0 6px">🧠 내 사고 과정 프로필 <span class="muted">(${me.n}회)</span></h4>
      <p><span class="lg me"></span> 나: 주로 <b>${top(me)}</b>에서 결정</p><p><span class="lg pro"></span> 같은 장면의 프로: 주로 <b>${top(pro)}</b>에서 결정</p>
      <p class="muted">정답이 있는 문제가 아니에요. 어느 단계에 무게를 두는지가 곧 스타일이에요(씽킹 프로세스 = 스타일).</p></div></div>`;
  }

  // ---------- 내 기록 복기 (2026-12-07) ----------
  // 판마다 결정을 '생각의 순서'로 다시 보여 준다: 가격 → 상대 패 → 내 읽기 → 결정의 열쇠 → 선택 → 판정. 숫자는 각 줄의 보조로만.
  // ① 원칙: ②를 아직 안 본 핸드는 프로의 선택과 상대의 실제 패를 가린다(다시 플레이할 때 스포일러가 되지 않게).
  // 머리줄의 저장 상태(참고: 사용자의 기말 대비 페이지 — 저장 중/저장됨·시각을 늘 보여 준다)
  function savePill() {
    const el = $('#save-pill'); if (!el || !window.PlayStore) return;
    const m = PlayStore.mode(), at = PlayStore.savedAt(), hm = at ? new Date(at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }) : '';
    const st = m === 'synced' ? (PlayStore.pending() ? ['saving', '저장 중…'] : ['ok', at ? `계정에 저장됨 · ${hm}` : '계정과 맞춰짐']) : m === 'connecting' ? ['saving', '불러오는 중…'] : m === 'retry' ? ['warn', '다시 올리는 중'] : m === 'full' ? ['warn', '저장 공간 참'] : ['local', '이 기기에만 저장'];
    el.dataset.s = st[0]; el.querySelector('span').textContent = st[1]; el.title = st[1];
  }
  function syncNote() {
    const m = window.PlayStore ? PlayStore.mode() : 'local';
    const t = { synced: ['☁️', '계정에 저장 중이에요. 같은 계정으로 연 PC와 폰이 같은 기록을 봐요.'], connecting: ['⏳', '계정 기록을 불러오는 중이에요…'],
      retry: ['🔁', '연결이 잠깐 끊겨 다시 올리는 중이에요. 이 기기에는 이미 저장돼 있어요.'],
      full: ['⚠️', '계정 저장 공간이 찼어요. 이 기기에는 계속 저장돼요.'], local: ['📱', window.TRAINER_GUEST ? '공유판이라 기록은 이 브라우저에만 저장돼요. 다른 기기나 브라우저에서는 처음부터 시작해요.' : '지금은 이 기기의 브라우저에만 저장돼요(로그인한 Claude에서 열면 계정에 저장돼요).'] }[m] || ['📱', ''];
    return `<p class="small muted" id="sync-note"><span aria-hidden="true">${t[0]}</span> ${t[1]}</p>`;
  }
  const HIST = { filter: 'all', shown: 15 };
  const sideIdx = s => (s === 'B' ? 1 : 0);
  const whenKo = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString('ko-KR', { month: 'long', day: 'numeric', weekday: 'short', hour: 'numeric', minute: '2-digit' }); };
  const STEP_KO = id => { const s = (window.PokerQuiz.STEPS || []).find(x => x.id === id); return s ? s.ko.split(' — ')[0] : null; };
  // 적은 승률과 고른 행동이 다를 때: 무엇이 무엇과 다른지 한 문장으로(회의 #19 — '읽기와 행동이 어긋남'은 뜻이 안 읽혔다)
  const mismatchKo = d => { const b = d.belief; return !b || b.coherent !== false ? '' : ` · 이 승률대로라면 ${b.implied === 'fold' ? '폴드인데 콜했어요' : '콜인데 폴드했어요'}`; };
  const HJ = { ok: ['✅ 좋은 판단', 'good'], close: ['➖ 아슬아슬, 어느 쪽도 괜찮음', 'mid'], overFold: ['⚠️ 접기에는 아까운 가격', 'bad'], overCall: ['⚠️ 콜하기에는 비싼 가격', 'bad'], hold: ['🔎 참고(판정 보류)', 'ref'], holdOk: ['🔎 참고(판정 보류)', 'ref'], icmHold: ['🏆 상금 압박에 따라 갈림', 'mid'], bluffHold: ['🎭 상대 블러프 빈도에 따라 갈림', 'mid'], nojudge: ['레이즈·벳은 채점 안 함', 'ref'], rewound: ['↶ 되돌림, 채점 안 함', 'ref'] };
  const actTxt = (d, a) => a ? `${ACT_KO[a.act] || a.act}${a.act === 'call' && d.ctx && d.ctx.callBB ? ` ${d.ctx.callBB}BB` : ''}` : '';
  // 한 결정을 생각의 순서대로: 있는 단계만 줄로 적는다
  function thinkRows(d, seen) {
    const R = [], j = d.judge, b = d.belief, k = d.pick;
    if (d.flop && d.flop.name) R.push(['플랍 모양', `${esc(d.flop.name)} <small>${esc(d.flop.who || '')}</small>`]);
    const need = b && b.need != null ? b.need : j && j.need != null ? j.need : d.potOdds || null;
    if (need) R.push(['가격', `${Math.round(need * 100)}%만 이기면 본전이에요${b && b.price ? (b.price.ok ? ' · 가격 문제 맞힘' : ' · 가격 문제 틀림') : ''}`]);
    else if (d.fstar) R.push(['가격', `블러프라면 상대가 10번에 ${Math.max(1, Math.round(d.fstar * 10))}번 넘게 접어야 본전이에요`]);
    if (k && k.sel) R.push(['상대 패', `${k.sel.map(x => GSHORT[x] || x).join(', ')}로 봤어요${seen && k.actual ? ` → 실제는 ${GSHORT[k.actual] || k.actual} (${k.hit ? '고른 묶음 안' : '밖'})` : ''}`]);
    if (b) R.push(['내가 예상한 승률', `${b.qText || Math.round(b.q * 100) + '%'}${b.hint ? ' (힌트 봄)' : ''}${mismatchKo(d)}`]);
    const me = STEP_KO(d.thinkStep), pro = STEP_KO(d.proStep);
    if (me || (seen && pro)) R.push(['가장 중요하게 본 기준', [me ? `나는 <b>${esc(me)}</b>` : '', seen && pro ? `프로는 <b>${esc(pro)}</b>` : ''].filter(Boolean).join(' · ')]);   // 입문에서는 묻지 않으므로 '안 고름'이라고 적지 않는다(회의 #19)
    R.push(['선택', `나 <b>${actTxt(d, d.my)}</b>${d.pro ? (seen ? ` · 프로 <b>${actTxt(d, d.pro)}</b>${d.match ? ' (같음)' : ''}` : ' · 프로의 선택은 ②를 보면 나와요') : d.branchedBefore ? ' · 대회와 달라진 뒤' : ''}`]);
    if (j && HJ[j.type]) R.push(['채점', `${HJ[j.type][0]}${j.lossBB ? ` −${j.lossBB}BB` : ''}${j.e != null ? ` <small>이길 확률 추정 ${band(j.e)}</small>` : ''}`, HJ[j.type][1]]);
    return R;
  }
  function playCard(g, i) {
    const s = PlayStore.summarize(g), h = (window.HANDS || []).find(x => x.id === s.handId), seen = playedSet().has(s.handId), si = sideIdx(s.side);
    const cards = h && h.players[si] && h.players[si].cards ? h.players[si].cards.map(mini).join('') : '';
    const title = h ? (seen ? h.title : neutralTitle(h, si)) : s.handId;
    const decs = g.map(d => { const bd = (d.board || '').match(/../g) || [];
      return `<li class="hp-dec"><div class="hp-spot"><b>${STREET_KO[d.street] || d.street}</b>${bd.length ? `<span>${bd.map(mini).join('')}</span>` : ''}${d.ctx ? `<small class="muted">팟 ${d.ctx.potBB}BB${d.ctx.callBB ? ` · 콜 ${d.ctx.callBB}BB` : ''} · 스택 ${d.ctx.stackBB}BB</small>` : ''}</div>
        <ol class="hp-think">${thinkRows(d, seen).map((r, k) => `<li class="${r[2] || ''}" style="--k:${k}"><span>${r[0]}</span><p>${r[1]}</p></li>`).join('')}</ol></li>`; }).join('');
    return `<article class="hp-card" data-play="${esc(s.playId)}"><header><div><time>${esc(whenKo(s.at))}</time><h3>${esc(title)}</h3>
        <p class="small muted">${esc(s.player)} 시점 ${cards ? `· 내 패 ${cards}` : ''}${h ? ` · ${esc(evName(h))}` : ''}</p></div>
        <p class="hp-tally">${s.scored ? `좋음 ${s.good} · 아슬 ${s.close} · 아쉬움 <b class="${s.bad ? 'neg' : ''}">${s.bad}</b>` : '채점한 결정 없음'}</p></header>
      <ol class="hp-decs">${decs}</ol>
      <div class="actions">${h ? `<button class="pk-btn" data-replay="${esc(s.playId)}">↻ 이 판 다시 플레이</button>` : ''}<button class="pk-btn" data-ask="${esc(s.playId)}">💬 Claude에게 물어볼 요약 복사</button></div></article>`;
  }
  // Claude와 대화할 때 붙여 넣는 글: 판의 생각 순서를 그대로 옮긴다
  function playText(g) {
    const s = PlayStore.summarize(g), h = (window.HANDS || []).find(x => x.id === s.handId), seen = playedSet().has(s.handId), si = sideIdx(s.side);
    const strip = t => String(t).replace(/<[^>]+>/g, '');
    const head = `[헤즈업 교본 복기] ${whenKo(s.at)} · 핸드 ${s.handId} · ${s.player} 시점${h && h.players[si].cards ? ' · 내 패 ' + h.players[si].cards.join(' ') : ''}${h ? ' · ' + evName(h) : ''}`;
    const body = g.map(d => `- ${STREET_KO[d.street] || d.street}${d.board ? ' ' + d.board : ''}${d.ctx ? ` (팟 ${d.ctx.potBB}BB, 콜 ${d.ctx.callBB}BB, 스택 ${d.ctx.stackBB}BB)` : ''}\n` + thinkRows(d, seen).map(r => `  · ${r[0]}: ${strip(r[1])}`).join('\n')).join('\n');
    return `${head}\n${body}\n질문: 이 판에서 내 생각의 순서 중 어디가 약했는지, 다음에 같은 자리에서 무엇부터 따져야 하는지 알려 줘.`;
  }
  async function copyOut(text, label) {
    try { await navigator.clipboard.writeText(text); UI.toast(`📋 ${label}을 복사했어요. Claude 대화창에 붙여 넣으세요`, { type: 'info', ms: 2600 }); }
    catch (e) { openModal(`<h3>${esc(label)}</h3><p class="small muted">자동 복사가 막혀 있어요. 아래 글을 길게 눌러 전체 선택한 뒤 복사하세요.</p><textarea class="copy-box" readonly>${esc(text)}</textarea>`); const t = $('#modal .copy-box'); if (t) { t.focus(); t.select(); } }
  }
  function renderHistory() {
    if (G.cleanup) { try { G.cleanup(); } catch (e) {} G.cleanup = null; }
    if (G.story) { G.story.skip(); G.story = null; }
    G.token++;
    $('#view-game').hidden = true; $('#view-list').hidden = true; $('#view-hist').hidden = false;
    const all = [...PlayStore.groups(PlayStore.tagPlays(window.TRAINER_LOG)).values()].sort((a, b) => (a[0].t < b[0].t ? 1 : -1));
    const bad = g => g.some(d => d.judge && (d.judge.type === 'overFold' || d.judge.type === 'overCall'));
    const fold = g => g.some(d => d.my && d.my.act === 'fold');
    const list = HIST.filter === 'bad' ? all.filter(bad) : HIST.filter === 'fold' ? all.filter(fold) : all;
    const nDec = window.TRAINER_LOG.length, keySteps = window.TRAINER_LOG.filter(l => l.thinkStep).length;
    const F = [['all', `전체 ${all.length}`], ['bad', `아쉬움 있던 판 ${all.filter(bad).length}`], ['fold', `내가 접은 판 ${all.filter(fold).length}`]];
    $('#hist').innerHTML = `<div class="hero"><p class="small"><a href="#" id="h-back">← 홈</a></p><h2>📒 내 기록 복기</h2>
      <p class="muted">${all.length}판 · 결정 ${nDec}개 · 가장 중요하게 본 기준을 고른 결정 ${keySteps}개. 그때 어떤 순서로 생각했는지 다시 봐요: 가격 → 상대 패 → 내 읽기 → 결정의 열쇠 → 선택 → 판정.</p>
      ${syncNote()}
      <div class="hp-filter" role="group" aria-label="기록 거르기">${F.map(f => `<button class="pk-btn${HIST.filter === f[0] ? ' on' : ''}" data-hf="${f[0]}" aria-pressed="${HIST.filter === f[0]}">${f[1]}</button>`).join('')}</div>
      <div class="actions"><button class="pk-btn" id="h-json">⤓ 전체 기록 복사(JSON)</button></div>
      <p class="small muted">Claude와 공부할 때: 판마다 ‘물어볼 요약 복사’를 눌러 대화창에 붙여 넣거나, 전체 기록(JSON)을 붙여 넣으면 그 기록을 근거로 팁과 질문을 받을 수 있어요.</p></div>
      ${list.length ? `<div class="hp-list">${list.slice(0, HIST.shown).map(playCard).join('')}</div>${list.length > HIST.shown ? `<div class="actions" style="justify-content:center"><button class="pk-btn" id="h-more">더 보기 (${list.length - HIST.shown}판 남음)</button></div>` : ''}`
        : `<div class="hero"><p>${all.length ? '이 조건에 맞는 판이 아직 없어요.' : '아직 기록이 없어요. 한 판 치면 여기서 그 판의 생각 순서를 다시 볼 수 있어요.'}</p><div class="actions"><button class="pk-btn raise big" id="h-start">▶ 랜덤 연속 플레이</button></div></div>`}`;
    const byId = new Map(all.map(g => [g[0].play, g]));
    $('#h-back').onclick = e => { e.preventDefault(); renderList(); };
    $('#hist').querySelectorAll('[data-hf]').forEach(b => b.onclick = () => { HIST.filter = b.dataset.hf; HIST.shown = 15; renderHistory(); });
    const more = $('#h-more'); if (more) more.onclick = () => { HIST.shown += 15; renderHistory(); };
    const st = $('#h-start'); if (st) st.onclick = () => nextRandom('mixed');
    $('#h-json').onclick = () => copyOut(JSON.stringify(all.map(g => PlayStore.summarize(g))), '전체 기록(JSON)');
    $('#hist').querySelectorAll('[data-ask]').forEach(b => b.onclick = () => copyOut(playText(byId.get(b.dataset.ask)), '이 판의 요약'));
    $('#hist').querySelectorAll('[data-replay]').forEach(b => b.onclick = () => { const g = byId.get(b.dataset.replay), i = (window.HANDS || []).findIndex(h => h.id === g[0].handId); if (i >= 0) { G.journey = null; startHand(i, sideIdx(g[0].side), 1); } });
    window.scrollTo(0, 0);
  }

  // ---------- champion journeys ----------
  const journeyHands = id => (window.HANDS || []).filter(h => h.journey === id).sort((a, b) => (a.step || 0) - (b.step || 0));
  const heroFolded = h => h.actions.some(a => a.p === h.hero && a.act === 'fold');
  function chartSVG(j, cur, mini) {
    const T = (j.timeline || []).filter(t => t.chips != null);
    if (T.length < 2) return '';
    const W = 600, H = mini ? 90 : 220, pl = mini ? 6 : 56, pr = 10, pt = 12, pb = mini ? 8 : 34;
    const max = Math.max(...T.map(t => t.chips)) * 1.08;
    const x = i => pl + (W - pl - pr) * (i / (T.length - 1)), y = v => pt + (H - pt - pb) * (1 - v / max);
    const pts = T.map((t, i) => `${x(i).toFixed(1)},${y(t.chips).toFixed(1)}`).join(' ');
    const hands = journeyHands(j.id);
    const marks = T.map((t, i) => {
      if (!t.handId) return mini ? '' : `<circle cx="${x(i)}" cy="${y(t.chips)}" r="2.5" class="jc-pt"><title>${esc(t.labelKo || t.label)} · ${chipsF(t.chips)}</title></circle>`;
      const h = hands.find(z => z.id === t.handId), k = hands.indexOf(h), seen = h && playedSet().has(h.id), fold = seen && heroFolded(h);
      return `<circle cx="${x(i)}" cy="${y(t.chips)}" r="${mini ? 3.5 : 6}" class="jc-hand ${!seen ? 'pending' : fold ? 'fold' : 'play'} ${k === cur ? 'cur' : ''}" ${mini ? '' : `data-jstep="${k}"`}><title>${seen ? `${esc(t.labelKo || t.label)} · ${fmt(t.chips)}${fold ? ' · 폴드' : ''}${t.noteKo ? ' — ' + esc(t.noteKo) : ''}` : `장면 ${k + 1} (아직 안 봄)`}</title></circle>`;
    }).join('');
    const axis = mini ? '' : [0, 0.5, 1].map(f => `<text x="${pl - 6}" y="${y(max / 1.08 * f) + 4}" class="jc-ax" text-anchor="end">${chipsF(Math.round(max / 1.08 * f))}</text>`).join('') +
      T.map((t, i) => (i % Math.ceil(T.length / 6) === 0 || i === T.length - 1) ? `<text x="${x(i)}" y="${H - 10}" class="jc-ax" text-anchor="middle">${t.playersLeft != null ? t.playersLeft + '명' : ''}</text>` : '').join('');
    return `<svg class="jchart${mini ? ' mini' : ''}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="칩 추이"><polyline points="${pts}" class="jc-line"/>${axis}${marks}</svg>`;
  }
  function openJourney(id, focus) {
    G.token++;
    const j = (window.JOURNEYS || []).find(x => x.id === id); if (!j) return;
    const hs = journeyHands(id), played = new Set(window.TRAINER_LOG.map(l => l.handId)), seen2 = playedSet();
    const next = focus != null ? focus : Math.max(0, hs.findIndex(h => !played.has(h.id)));
    G.journey = { id, idx: next };
    $('#view-game').hidden = true; $('#view-hist').hidden = true; $('#view-list').hidden = false;
    $('#home').innerHTML = `<div class="hero jview"><p class="small"><a href="#" id="j-back">← 홈</a></p><h2>${esc(j.titleKo || j.champion)}</h2>
      <p class="muted">${esc(j.eventKo || j.event)} · ${j.entrants ? esc(j.entrants) + '명 참가 · ' : ''}${j.firstPrize ? '우승 상금 ' + esc(j.firstPrize) : ''}</p>
      <p class="jsum">${esc(window.PokerEasy ? PokerEasy.tidy(j.summaryKo || j.facts || '') : j.summaryKo || j.facts || '')}</p>
      ${chartSVG(j, next, false)}
      <p class="small muted">● 회색 = 아직 안 본 장면(결과 비공개), ● 금색 = 플레이한 장면, ● 파란색 = 폴드한 장면. 점을 누르면 그 장면부터 시작해요.</p>
      <ol class="jsteps">${hs.map((h, k) => { const seen = seen2.has(h.id); return `<li class="${k === next ? 'cur' : ''} ${seen ? 'done' : ''}" data-jstep="${k}"><b>${esc(h.stageKo || h.stage)}</b> · ${esc(seen ? h.title : `장면 ${k + 1}`)} ${seen && heroFolded(h) ? '<span class="badge pro">폴드</span>' : ''}${seen ? ' ✔' : ''}${seen ? `<br><span class="small muted">${esc(h.chipContextKo || '')}</span>` : ''}</li>`; }).join('')}</ol>
      ${(j.payouts || []).length ? `<details><summary>파이널 테이블 상금 구조</summary><table class="tbl">${j.payouts.map(x => `<tr><td>${x.place}위</td><td>${esc(x.prize)}</td></tr>`).join('')}</table></details>` : ''}
      <button class="pk-btn raise big" id="j-go">▶ ${next > 0 ? '이어서' : '시작'}: 장면 ${next + 1}</button></div>`;
    $('#j-back').onclick = e => { e.preventDefault(); G.journey = null; renderList(); };
    $('#j-go').onclick = () => playJourneyStep(next);
    $('#home').querySelectorAll('[data-jstep]').forEach(el => el.addEventListener('click', () => openJourney(id, +el.dataset.jstep)));
    window.scrollTo(0, 0);
  }
  function playJourneyStep(k) {
    const hs = journeyHands(G.journey.id), h = hs[k]; if (!h) return openJourney(G.journey.id);
    G.journey.idx = k;
    startHand(window.HANDS.indexOf(h), h.hero, 1);
  }
  document.addEventListener('click', e => { const c = e.target.closest('[data-journey]'); if (c) openJourney(c.dataset.journey); });

  // ---------- rendering ----------
  const seatEl = p => (p === G.side ? $('#seat-bottom') : $('#seat-top'));
  const narrow = () => window.innerWidth <= 640;
  function showOpp() { return G.pass > 1 || (G.S && G.S.done); }
  function renderAll(full) {
    const S = G.S, h = G.hand;
    [0, 1].forEach(p => {
      const el = seatEl(p), pl = h.players[p];
      el.querySelector('.pk-name').innerHTML = `${pl.name}${p === G.side ? ' <small>· 나</small>' : ''}`;   // 회의 #17 F-20: 뜻 없는 A/B 표식은 뺀다
      el.querySelector('.pk-pos').textContent = posKo(h, p);
      { const sv = el.querySelector('.pk-stackval'); sv._pkCount = (sv._pkCount || 0) + 1; sv.textContent = fmt(S.stacks[p]); }
      const bet = el.querySelector('.pk-bet'); bet.innerHTML = '';
      if (S.committed[p] > 0) bet.appendChild(UI.chipStackEl(S.committed[p], { salt: 'bet' + p, maxCols: 4, cap: 22 }));
      const pile = el.querySelector('.pk-seatchips'); if (pile) { pile.innerHTML = ''; if (S.stacks[p] > 0) pile.appendChild(UI.chipStackEl(S.stacks[p], { salt: 'stack' + p, maxCols: narrow() ? 4 : 6, cap: narrow() ? 20 : 32 })); }
      el.classList.toggle('folded', S.folded === p);
      if (full) {
        const hole = el.querySelector('.pk-hole'); hole.innerHTML = '';
        (pl.cards || ['??', '??']).forEach(c => { const open = pl.cards && (p === G.side || showOpp()); hole.appendChild(UI.cardEl(open ? c : '??', { faceDown: !open })); });
      }
    });
    if (full) {
      const b = $('#board'); b.innerHTML = '';
      S.board.forEach((c, k) => { const ce = UI.cardEl(c); if (k >= S.realBoardCount) ce.classList.add('fake-card'); b.appendChild(ce); });
      placeDealer();
    }
    const pot = $('#pot'); pot.innerHTML = ''; if (S.pot) pot.appendChild(UI.chipStackEl(S.pot, { salt: 'pot', maxCols: narrow() ? 5 : 7, cap: 34 }));
    // 한쪽 벳이 다른 쪽 스택을 넘으면 그만큼은 돌려받으므로 팟에서 뺀다(회의 #19: 테이블 143BB와 문항 12.8BB가 같이 보였다)
    const over = S.done ? 0 : Math.max(0, ...[0, 1].map(p => S.committed[p] - S.committed[1 - p] - S.stacks[1 - p]));
    $('#pot-label').textContent = '팟 ' + fmt(Sim.potTotal(S) - over);
    $('#branch-flag').hidden = !S.branched;
  }
  function logLine(html, cls) {
    G.S.ui = G.S.ui || []; G.S.ui.push([html, cls || '']);
    const li = document.createElement('li'); li.className = cls || ''; li.innerHTML = html;
    $('#action-log').appendChild(li); li.scrollIntoView({ block: 'nearest' });
  }
  function renderLog() { $('#action-log').innerHTML = (G.S.ui || []).map(([h, c]) => `<li class="${c}">${h}</li>`).join(''); }
  function setPanel(html) { const p = $('#panel'); p.innerHTML = html || (G.pass === 2 && G.S && !G.S.done ? '<p class="idle" role="status">실제 대회 기록을 재생하고 있어요…</p>' : ''); p.scrollTop = 0; }
  function setThought(html) { $('#thought').innerHTML = html; $('#thought').hidden = !html; }

  function placeDealer() {
    const S = G.S, db = $('#dealer-btn');
    if (S.btn >= 0) { db.style.display = ''; seatEl(S.btn).querySelector('.pk-dealer-slot').appendChild(db); } else db.style.display = 'none';
  }
  const still = () => !!(UI.reduced && UI.reduced());
  // 상대가 잠깐 생각하는 모습: 차례 표시와 점 세 개. 길이를 들쭉날쭉하게 해서 기계처럼 보이지 않게 한다
  async function oppThink(p) {
    const el = seatEl(p); el.classList.add('acting');
    const ms = 420 + Math.random() * 700;
    if (!still()) UI.bubble(el, '<span class="pk-dots" aria-label="생각 중"><i></i><i></i><i></i></span>', { type: 'think', ms: Math.max(200, ms - 180) });
    await sleep(ms); el.classList.remove('acting');
  }
  function setPile(p) {
    const pile = seatEl(p).querySelector('.pk-seatchips'); if (!pile) return;
    pile.innerHTML = ''; if (G.S.stacks[p] > 0) pile.appendChild(UI.chipStackEl(G.S.stacks[p], { salt: 'stack' + p, maxCols: narrow() ? 4 : 6, cap: narrow() ? 20 : 32 }));
  }
  function muck(p) {   // 접은 카드를 앞으로 밀어낸다
    if (still()) return;
    const dir = p === G.side ? -1 : 1;
    seatEl(p).querySelectorAll('.pk-hole .pk-card').forEach((c, k) => { if (c.animate) c.animate([{ transform: 'none' }, { transform: `translate(${k ? 10 : -10}px, ${dir * 26}px) rotate(${k ? 16 : -12}deg) scale(.92)` }], { duration: 320 * PACE / G.speed, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'forwards' }); });
  }
  async function animate(events) {
    // 판이 바뀌면(홈·다음 판·패스 전환) 남은 연출을 그만둔다: 이전 판의 보드·기록·승자 표시가 새 판에 남던 문제
    const S = G.S, names = G.hand.players.map(p => p.name), tok = G.token, gone = () => tok !== G.token;
    for (const e of events) {
      if (gone()) return;
      if (e.t === 'act') {
        // 콜로 올인이 되는 판은 '올인 콜'이라고 적는다: 버튼·말풍선·기록 어디에도 올인이 안 보여 '올인도 아닌데 쇼다운'처럼 보이던 문제(사용자 보고 2026-12-06)
        const txt = e.act === 'fold' ? '폴드' : e.act === 'check' ? '체크' : e.act === 'call' && e.allin ? `올인 콜 ${fmt(e.put)}` : `${ACT_KO[e.act]} ${e.act === 'call' ? fmt(e.put) : fmt(e.to) + '까지'}${e.allin && e.act !== 'allin' ? ' (올인)' : ''}`;
        const say = e.act === 'fold' ? '폴드' : e.act === 'check' ? '체크' : `${ACT_KO[e.act]} ${fmt(e.act === 'call' ? e.put : e.to)}`;
        logLine(`<b>${names[e.p]}</b> ${txt}`, e.p === G.side ? 'me' : '');
        const allin = e.act === 'allin' || e.allin;
        if (e.put) {
          if (G.skipAnim && e.p === G.side) { G.skipAnim = false; }           // already pushed by drag
          else {
            if (!allin && UI.bubble) UI.bubble(seatEl(e.p), say, { ms: 1300 });
            const sv = seatEl(e.p).querySelector('.pk-stackval');             // chips visibly leave the stack
            if (UI.countTo) UI.countTo(sv, S.stacks[e.p] + e.put, S.stacks[e.p], 420, fmt); else sv.textContent = fmt(S.stacks[e.p]);
            const flight = UI.animateBet(e.put, seatEl(e.p), { allin, kind: e.act, say: e.act === 'call' && e.allin ? '올인 콜!' : null });
            setPile(e.p);
            await flight; if (gone()) return;
          }
        } else {
          if (UI.bubble) UI.bubble(seatEl(e.p), say, { ms: 1200 });
          if (e.act === 'fold') muck(e.p);
        }
        renderAll();
        await sleep(e.p === G.side ? 220 : 640); if (gone()) return;
      } else if (e.t === 'refund') {
        logLine(`${names[e.p]}에게 받지 않은 ${fmt(e.amt)} 반환`, 'sys');
      } else if (e.t === 'collect') {
        const who = [0, 1].filter(p => e.amts[p] > 0);
        const flights = who.map(p => UI.moveChips(e.amts[p], seatEl(p).querySelector('.pk-bet'), $('#pot'), { max: 9, spread: 12 }));
        who.forEach(p => { seatEl(p).querySelector('.pk-bet').innerHTML = ''; });   // 날아가는 칩과 겹쳐 보이지 않게 먼저 비운다
        await Promise.all(flights); if (gone()) return;
        renderAll();
      } else if (e.t === 'runout') {
        // 올인이라 더 베팅할 수 없다: 왜 남은 카드가 한꺼번에 열리는지 먼저 알린다
        logLine(`— 올인: 더 베팅할 칩이 없어 남은 카드를 모두 열어요 —`, 'sys');
        if (UI.banner) UI.banner($('#table'), '<small>올인</small> 남은 카드를 모두 열어요', { type: 'runout noterm', ms: 1500 });
        await sleep(still() ? 0 : 1100); if (gone()) return;
      } else if (e.t === 'street') {
        logLine(`— ${STREET_KO[e.street]} ${e.cards.map(mini).join('')}${e.fake.some(Boolean) ? ' <span class="badge warn">무작위</span>' : ''} —`, 'street');
        if (UI.banner) UI.banner($('#table'), STREET_KO[e.street], { ms: 1100 });
        await sleep(still() ? 0 : 380); if (gone()) return;
        // 뒤집힌 채로 놓고 나서 연다. 플랍은 세 장을 깔고 하나씩, 리버는 한 박자 쉬고
        const els = await Promise.all(e.cards.map((c, k) => UI.deal(c, $('#board'), { faceDown: !still(), delay: k * 120 })));
        if (gone()) { els.forEach(el => el && el.remove && el.remove()); return; }
        els.forEach((el, k) => { if (e.fake[k]) { el.classList.add('fake-card'); el.title = '실제 대회에서 공개되지 않은 카드 — 무작위로 채움'; } });
        await sleep(still() ? 0 : e.street === 'river' ? 420 : 160); if (gone()) return;
        for (const el of els) { const f = UI.flip(el); if (els.length > 1) await sleep(150); else await f; if (gone()) return; }
        await sleep(420);
      } else if (e.t === 'award') {
        seatEl(e.p).classList.add('winner');
        $('#pot').innerHTML = '';
        await UI.moveChips(e.amt, $('#pot'), seatEl(e.p).querySelector('.pk-seatchips') || seatEl(e.p).querySelector('.pk-stackval'), { max: 14, spread: 16 });
        if (gone()) return;
        S.pot = 0; renderAll(); celebrate(e.p, e.amt);
      }
    }
  }
  // 팟을 가져간 쪽: 금빛 조각, 스택 숫자가 올라간다
  // 회의 #14 X2: 조각은 테이블 안 overflow:hidden 층에만 날린다(패널·풀이 위로 겹치지 않게). 16 → 12개
  function celebrate(p, amt) {
    const sv = seatEl(p).querySelector('.pk-stackval');
    if (UI.burst) UI.burst(seatEl(p).querySelector('.pk-nameplate'), 12, $('#table'));
    if (UI.countTo && amt > 0) UI.countTo(sv, G.S.stacks[p] - amt, G.S.stacks[p], 700, fmt);
    sv.classList.remove('bump'); void sv.offsetWidth; sv.classList.add('bump');
  }
  // 쇼다운: 두 사람의 족보 이름표를 붙이고, 이긴 다섯 장을 띄운다
  function bestFive(codes) {
    if (codes.length < 5) return [];
    let best = null, bs = -1; const n = codes.length;
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++) for (let d = c + 1; d < n; d++) for (let f = d + 1; f < n; f++) {
      const five = [codes[a], codes[b], codes[c], codes[d], codes[f]], s = E.evaluate(five.map(E.toInt)); if (s > bs) { bs = s; best = five; } }
    return best || [];
  }
  function showdownMarks() {
    const S = G.S, h = G.hand; if (S.board.length < 5) return;
    const winners = S.winner === -1 ? [0, 1] : [S.winner], lit = new Set();
    [0, 1].forEach(p => { const cs = h.players[p].cards; if (!cs) return;
      const hole = seatEl(p).querySelector('.pk-hole'); hole.querySelectorAll('.pk-handtag').forEach(x => x.remove());
      const tag = document.createElement('div'); tag.className = 'pk-handtag' + (winners.includes(p) ? ' win' : ''); tag.textContent = E.describe(cs.concat(S.board)); hole.appendChild(tag);
      // 좁은 화면에서 패 이름표가 이름판을 덮지 않게 옆으로 비킨다 (회의 #12 화면 점검)
      const np = seatEl(p).querySelector('.pk-nameplate');
      if (np) { tag.style.animation = 'none'; const a = tag.getBoundingClientRect(), b = np.getBoundingClientRect(), tb = $('#table').getBoundingClientRect(); tag.style.animation = '';
        if (a.bottom > b.top + 1 && b.bottom > a.top + 1 && a.right > b.left + 1 && b.right > a.left + 1) {
          const cA = (a.left + a.right) / 2, cB = (b.left + b.right) / 2;
          let dx = cA <= cB ? b.left - a.right - 4 : b.right - a.left + 4;
          dx = Math.max(tb.left + 4 - a.left, Math.min(tb.right - 4 - a.right, dx));
          tag.style.marginLeft = dx + 'px'; } }
      if (winners.includes(p)) { const five = bestFive(S.board.concat(cs)); five.forEach(c => lit.add(c)); hole.querySelectorAll('.pk-card').forEach(el => el.classList.toggle('pk-win', five.includes(el.dataset.code))); }
      else hole.querySelectorAll('.pk-card').forEach(el => el.classList.add('pk-dim')); });
    $('#board').querySelectorAll('.pk-card').forEach(el => { const on = lit.has(el.dataset.code); el.classList.toggle('pk-win', on); el.classList.toggle('pk-dim', !on); });
  }

  // ---------- start ----------
  async function startHand(i, side, pass) {
    if (G.cleanup) { try { G.cleanup(); } catch (e) {} G.cleanup = null; }
    if (G.story) { G.story.skip(); G.story = null; }
    const tok = ++G.token; G.peeked = false; G.beliefs = {}; G.picks = {}; G.rwHist = [{}, {}]; G.mirRare = false; G.revealed = false;
    G.hand = window.PokerEasy ? PokerEasy.hand(window.HANDS[i]) : window.HANDS[i]; G.idx = i; G.side = side; G.pass = pass;
    G.S = Sim.create(G.hand, side); G.history = []; UI.setBB(G.S.bb); G.hints = {}; G.lastExplain = null; G.fbSeen = 0;
    if (pass === 1) { G.p1 = []; G.p1Delta = null; G.playId = window.PlayStore ? PlayStore.newPlayId(G.hand.id) : null; }
    $('#view-list').hidden = true; $('#view-hist').hidden = true; $('#view-game').hidden = false;
    setPanel(''); setThought(''); $('#action-log').innerHTML = ''; $('#board').innerHTML = '';
    ['#seat-top', '#seat-bottom'].forEach(s => { $(s + ' .pk-hole').innerHTML = ''; $(s).classList.remove('winner', 'folded'); });
    const h = G.hand;
    // 회의 #17 F-20: 대회 이름에 연도가 있으면 제목 앞 연도를 빼고(2021 · 2020이 엇갈려 보이지 않게), 제목에 이미 있는 단계는 작은 글씨에 되풀이하지 않는다
    const hdTitle = pass > 1 ? titleFor(h, side, true) : neutralTitle(h, side, /(?:19|20)\d\d/.test(evName(h) || '')), hdSub = [evName(h), stName(h)].filter(x => x && !hdTitle.includes(x)).join(' · ');
    $('#hand-title').innerHTML = `${esc(hdTitle)}${hdSub ? ` <small class="muted">${esc(hdSub)}</small>` : ''}`;
    $('#hand-title').dataset.tip = window.PokerGlossary.strip(`${hdTitle}${hdSub ? '\n' + hdSub : ''}`);
    const under = $('#under'); if (under) under.innerHTML = '';
    if (pass > 1) { G.seen2 = (G.seen2 || []).concat(h.id); try { localStorage.setItem('pkSeen2', JSON.stringify(G.seen2)); } catch (e) {} }
    // 회의 #14 제안 9: 스택 추정만 있는 판(대부분)에는 배지를 달지 않는다. 카드·액션·금액이 걸린 불확실이 있을 때만(hardUnknowns)
    const hu = hardUnknowns(h), unk = hu.length ? `<span class="badge warn" title="${esc(hu.join(' / '))}">⚠ 확인 안 된 부분 ${hu.length}</span>` : '';
    $('#hand-meta').innerHTML = `<b class="unit-note" data-tip="이 화면의 금액은 모두 빅 블라인드(BB) 몇 개인지로 적어요. 선수들도 칩 개수가 아니라 BB로 계산해요. 스택과 팟의 크기를 같은 자로 잴 수 있기 때문이에요.">1BB = 칩 ${chipsF(h.blinds.bb)}</b> · ${h.buyin ? `바이인 ${esc(h.buyin)} · ` : ''}${h.firstPrize ? `우승 상금 ${esc(h.firstPrize)} · ` : ''}블라인드 ${chipsF(h.blinds.sb)}/${chipsF(h.blinds.bb)}${h.blinds.ante ? ` · 앤티 ${chipsF(h.blinds.ante)} (${h.blinds.anteType === 'bb' ? 'BB 앤티' : '각자'})` : ''}  ${unk}`;
    $('#stepper').innerHTML = [1, 2, 3].map(k => `<span class="${k === pass ? 'on' : k < pass ? 'past' : ''}">${PASS_KO[k]}</span>`).join('<i>›</i>');
    renderAll(false); placeDealer();
    { const t = $('#table'); t.classList.remove('pk-sweep'); void t.offsetWidth; t.classList.add('pk-sweep'); }   // 판을 시작할 때 펠트 위로 빛이 한 번 지나간다
    logLine(`${h.players.map((p, k) => `<b>${esc(p.name)}</b>(${posKo(h, k)}, ${fmt(p.stack)})`).join(' vs ')}${h.deadMoney ? ` · 데드머니 ${fmt(h.deadMoney)}` : ''}${h.playersLeft ? ` · ${h.playersLeft}명 남음` : ''}`, 'sys');
    if (pass === 3) return analysis(tok);
    const told = await tableStory(h, tok);
    if (tok !== G.token) return;
    // 서사가 없는 판(헤즈업)은 블라인드가 더미에서 나와 놓이는 모습부터 보여 준다
    if (!told && !still()) {
      const posts = [0, 1].filter(p => G.S.committed[p] > 0), bets = posts.map(p => seatEl(p).querySelector('.pk-bet'));
      bets.forEach(b => { b.style.visibility = 'hidden'; });
      await Promise.all(posts.map((p, k) => sleep(k * 160).then(() => UI.animateBet(G.S.committed[p], seatEl(p), { kind: 'post' }))));
      bets.forEach(b => { b.style.visibility = ''; });
      if (tok !== G.token) return;
    }
    if (pass === 1 || h.chipContextKo || h.payJump) setThought(($('#thought').hidden ? '' : $('#thought').innerHTML) + `<div class="chipctx"><b>💰 칩은 이래요</b><p>${esc(pass === 1 ? autoChipContext(h, side) : (h.chipContextKo || autoChipContext(h, side)))}</p>${h.payJump ? `<p class="small">한 계단 오를 때마다 상금: ${esc(h.payJump)}</p>` : ''}</div>`);
    const f = G.S.preFirst, order = [1 - f, f, 1 - f, f];   // 두 사람에게 번갈아 딜 (SB 대 BB는 preFirst = postFirst라 그 둘로 만들면 한쪽에 4장이 감)
    for (let k = 0; k < 4; k++) {
      const p = order[k], c = h.players[p].cards ? h.players[p].cards[k >> 1] : '??', open = c !== '??' && (p === side || pass > 1);
      if (tok !== G.token) return;
      await UI.deal(open ? c : '??', seatEl(p).querySelector('.pk-hole'), { faceDown: !open || !still() });   // 받을 때는 뒤집힌 채로
    }
    // 다 받은 뒤에 내 카드(②에서는 상대 카드도)를 연다
    if (!still()) { const turn = []; [side, 1 - side].forEach(p => { if (p === side || pass > 1) seatEl(p).querySelectorAll('.pk-hole .pk-card:not(.unknown)').forEach(c => turn.push(c)); });
      for (const c of turn) { UI.flip(c); await sleep(130); } await sleep(380); if (tok !== G.token) return; }
    const ring = told === 'table' ? '' : ringHTML(h, side, false).html, hint = '<div class="readbar" aria-hidden="true"><i></i></div><p class="small muted">준비되면 여기를 탭하세요. 그대로 둬도 곧 시작해요.</p>';
    // 회의 #14 제안 4: 연출(PACE·서사·딜)은 그대로 두고, 4번째 판부터 소개 글만 한 줄로 줄인다. readWait는 글 길이를 따르므로 대기도 같이 준다(하한 4초)
    const brief = handsDone(h.id) >= 3, me = esc(h.players[side].name);
    if (pass === 1) setPanel(brief ? `<div class="intro brief"><h3>${PASS_KO[1]}</h3>${ring}<p>이번 판에서 나는 <b>${me}</b> 선수예요. 올인이나 플랍 뒤의 벳을 받으면 <b>가격과 내 승률</b>을 먼저 물어볼게요. 그 밖에는 바로 골라요.</p>${hint}</div>`
      : `<div class="intro"><h3>${PASS_KO[1]}</h3>${ring}<p>이번 판에서 나는 <b>${me}</b> 선수예요. 상대가 올인하면 바로 고르지 말고, <b>손해 보지 않으려면 최소 몇 % 이겨야 하는지(본전 승률) → 상대가 무슨 패일지 → 내가 몇 % 이길지</b>를 차례로 생각해 봐요. 그다음에 콜할지 접을지 골라요.</p><p class="small muted">막막하면 내 카드를 눌러 보세요. 실제 대회와 다르게 치면 그때부터는 컴퓨터가 상대를 맡아요.</p>${hint}</div>`);
    if (pass === 2) setPanel(brief ? `<div class="intro brief"><h3>${PASS_KO[2]}</h3>${ring}<p>이번엔 실제 대회 그대로 따라가요. 프로가 <b>무엇을, 왜</b> 골랐는지 내 생각과 비교해 봐요.</p>${hint}</div>`
      : `<div class="intro"><h3>${PASS_KO[2]}</h3>${ring}<p>이번에는 실제 대회에서 벌어진 그대로 따라가 봐요. 상대 패도 펼쳐 놓았어요. 결정마다 프로가 <b>무엇을, 왜</b> 골랐는지 봐요. 프로의 선택이 꼭 정답은 아니니, 내 생각과 어디서 갈렸는지를 보면 돼요.</p>${hint}</div>`);
    await readWait(tok, ($('#panel .intro') || {}).innerText);
    if (tok !== G.token) return;
    loop(tok);
  }

  // ---------- folded-seat narrative ----------
  // 회의 #17 F-05: 데이터의 자리 이름이 SEAT_ORDER 표에 없으면(9인 'MP', 5인 'UTG' 등) 표의 비슷한 자리 하나를 그 이름으로 바꿔 끼운다.
  //   storyLines·ringHTML·ringSpec이 같은 표를 써서, 상대 자리를 '먼저 접은 자리'로 세지 않는다.
  const SEAT_ALIAS = { MP: ['UTG+2', 'LJ', 'HJ', 'UTG+1'], UTG1: ['UTG+1', 'UTG'], UTG2: ['UTG+2', 'LJ', 'UTG+1'], EP: ['UTG', 'UTG+1'], UTG: ['HJ', 'CO'], 'UTG+1': ['LJ', 'HJ', 'CO'], 'UTG+2': ['LJ', 'HJ'], LJ: ['HJ', 'CO'], HJ: ['CO'] };
  function seatOrder(h) {
    const n = h.playersLeft || 2, order = (Sim.SEAT_ORDER[Math.min(n, 10)] || Sim.SEAT_ORDER[9]).slice();
    const live = h.players.map(p => p.pos), fixed = new Set(live.filter(x => order.includes(x)));
    const fit = pos => { if (!pos || order.includes(pos)) return; const alt = (SEAT_ALIAS[pos] || []).find(x => order.includes(x) && !fixed.has(x)); if (alt) { order[order.indexOf(alt)] = pos; fixed.add(pos); } };
    live.forEach(fit);
    (h.folded || []).forEach(f => fit(f.pos));
    return order;
  }
  function storyLines(h) {
    const n = h.playersLeft || 2;
    if (n <= 2) return [];
    const order = seatOrder(h);
    const inPot = h.players.map(p => p.pos);
    const firstIdx = Math.min(...inPot.map(x => order.indexOf(x)).filter(i => i >= 0));
    const named = {}; (h.folded || []).forEach(f => { named[f.pos] = f.name; });
    const lines = [];
    order.forEach((pos, i) => {
      if (inPot.includes(pos)) return;
      const who = `${POS_KO[pos] || pos}${named[pos] ? `(${esc(named[pos])})` : ''}`;
      const blind = pos === 'SB' ? ` — 스몰블라인드 ${fmt(h.blinds.sb)}는 데드머니로 팟에 남음` : pos === 'BB' ? ` — 빅블라인드${h.blinds.anteType === 'bb' && h.blinds.ante ? '·BB 앤티' : ''}는 데드머니로 팟에 남음` : '';
      lines.push({ pos, before: i < firstIdx, text: `${who} 폴드${blind}` });
    });
    return lines;
  }
  // 테이블 한 바퀴: 앞자리부터 차례로 폴드하는 모습을 보여 주고, 승부할 두 사람만 남긴다 (사용자 요청)
  function ringHTML(h, side, animate) {
    const n = h.playersLeft || 2; if (n <= 2) return { html: '', ms: 0 };
    const order = seatOrder(h), lines = storyLines(h), byPos = {};
    lines.forEach(l => { byPos[l.pos] = l; });
    const seq = lines.filter(l => l.before).concat(lines.filter(l => !l.before));   // 폴드가 보이는 순서
    const STEP = 520, firstAt = lines.filter(l => l.before).length;
    const me = h.players[side].pos, op = h.players[1 - side].pos;
    const seats = order.map((pos, i) => {
      const a = -Math.PI / 2 + (2 * Math.PI * i) / order.length, x = 50 + 37 * Math.cos(a), y = 50 + 39 * Math.sin(a);
      const k = seq.findIndex(l => l.pos === pos), fold = k >= 0, who = pos === me ? `나 · ${esc(h.players[side].name)}` : pos === op ? `상대 · ${esc(h.players[1 - side].name)}` : (h.folded || []).find(f => f.pos === pos)?.name;
      const d = fold ? (k < firstAt ? k : k + 1) * STEP : firstAt * STEP;
      return `<div class="rg-seat ${fold ? 'fold' : 'live'}${pos === me ? ' me' : ''}" style="left:${x.toFixed(1)}%;top:${y.toFixed(1)}%;--d:${animate ? d : 0}ms"><i class="rg-cards"><b></b><b></b></i><span class="rg-pos">${POS_KO[pos] || pos}</span>${who ? `<small>${who}</small>` : ''}${fold ? '<em>폴드</em>' : ''}</div>`;
    }).join('');
    const ms = animate ? (seq.length + 1) * STEP + 600 : 0;
    return { html: `<div class="ring${animate ? ' play' : ''}${order.length > 6 ? ' many' : ''}" role="img" aria-label="${n}명 테이블. ${seq.map(l => (POS_KO[l.pos] || l.pos) + ' 폴드').join(', ')}. ${POS_KO[me] || me}(나)와 ${POS_KO[op] || op}(상대)의 승부."><div class="rg-felt"><span>${n}명 테이블</span></div>${seats}</div>`, ms };
  }
  // 읽을 시간을 준다: 글 길이에 맞춰 기다리고, 패널을 탭하면 바로 넘어간다
  function readWait(tok, text) {
    const ms = Math.max(4000, Math.min(10000, (text || '').length * 50));
    const bar = $('#panel .readbar'); if (bar) bar.style.setProperty('--ms', ms + 'ms');
    return new Promise(res => { let done = false; const go = () => { if (done) return; done = true; clearTimeout(t); $('#panel').removeEventListener('click', go); res(); };
      const t = setTimeout(go, ms); $('#panel').addEventListener('click', go); });
  }
  // 큰 테이블 위에서 재생할 서사의 재료를 만든다. 자리를 정할 수 없는 기록이면 null (작은 그림으로 대신한다)
  function ringSpec(h, side) {
    const n = h.playersLeft || 2; if (n <= 2) return null;
    const order = seatOrder(h);
    const ALT = { MP: ['LJ', 'HJ', 'UTG+2', 'UTG+1'], EP: ['UTG', 'UTG+1'], UTG1: ['UTG+1', 'UTG'], UTG2: ['UTG+2', 'UTG+1'] };
    const slot = pos => { if (order.includes(pos)) return order.indexOf(pos); for (const x of ALT[pos] || []) if (order.includes(x)) return order.indexOf(x); return -1; };
    const mi = slot(h.players[side].pos), oi = slot(h.players[1 - side].pos);
    if (mi < 0 || oi < 0 || mi === oi) return null;
    const S = G.S, named = {}; (h.folded || []).forEach(f => { named[f.pos] = f.name; });
    const first = Math.min(mi, oi), sbI = order.indexOf('SB'), bbI = order.indexOf('BB'), live = { [mi]: side, [oi]: 1 - side };
    let dead = h.deadMoney || 0;
    const sbDead = sbI >= 0 && !(sbI in live) ? Math.min(h.blinds.sb, dead) : 0; dead -= sbDead;
    const bbDead = bbI >= 0 && !(bbI in live) ? Math.min(h.blinds.bb, dead) : 0;
    const antes = Math.max(0, S.pot - sbDead - bbDead);
    // 앤티보다 많이 쌓여 있으면 앞에서 들어왔다 접은 사람의 칩이 섞인 것이다(자막에서 앤티라고만 부르지 않는다)
    const anteDue = h.blinds.ante ? (h.blinds.anteType === 'bb' ? h.blinds.ante : h.blinds.ante * order.length) : 0, extraDead = antes > anteDue * 1.05 + 1;
    const seats = order.map((pos, i) => {
      const p = live[i], lab = i === sbI ? 'SB' : i === bbI ? 'BB' : '';
      if (p != null) return { pos: esc(h.players[p].pos), sub: (p === side ? '나 · ' : '상대 · ') + esc(h.players[p].name), role: p === side ? 'me' : 'opp', fold: false, blind: S.committed[p], blindLabel: lab };
      return { pos, sub: named[pos] ? esc(named[pos]) : '', role: '', fold: true, before: i < first, blind: i === sbI ? sbDead : i === bbI ? bbDead : 0, blindLabel: lab };
    });
    const behind = order.length - 1 - first, fp = live[first], who = fp === side ? '<b>내 차례</b>예요.' : `<b>${esc(h.players[fp].name)}</b>(${esc(order[first])}) 차례예요.`;
    return { seats, me: mi, btn: order.indexOf('BTN'), first, antes, potEnd: S.pot, total: Sim.potTotal(S), fmt,
      label: `${Math.min(n, order.length)}명 테이블. 앞자리 ${first}명이 접고 ${order[mi]}(나)와 ${order[oi]}(상대)만 남아요.`,
      captions: {
        seats: n > order.length ? `대회에 <b>${n}명</b>이 남았어요. 자리 배치는 어림으로 그렸어요. 금색 테두리가 <b>나</b>, 흰 테두리가 이 판의 상대예요.` : `<b>${n}명</b>이 앉은 테이블이에요. 금색 테두리가 <b>나</b>, 흰 테두리가 이 판의 상대예요.`,
        blinds: `딜러 버튼(D) 다음 두 자리가 <b>블라인드</b>를 먼저 내요.${antes > 0 ? (extraDead ? (anteDue ? ' 앤티와 먼저 접은 사람의 칩도 팟에 있어요.' : ' 먼저 접은 사람의 칩도 팟에 있어요.') : ' 앤티도 팟에 들어가요.') : ''}`,
        deal: '모두 카드를 두 장씩 받아요.',
        turn: first ? `BB 다음 자리부터 차례가 돌아요. 앞자리 <b>${first}명</b>은 접어요.` : 'BB 다음 자리부터 차례가 돌아요.',
        stop: `${who} 뒤에 아직 <b>${behind}명</b>이 남아 있어요. ${behind >= 4 ? '남은 사람이 많을수록 강한 패로만 들어와요.' : '남은 사람이 적으면 더 넓은 패로 들어올 수 있어요.'}`,
        rest: `이 판에서 나머지 자리는 접어요. 실제로는 앞사람이 들어오는 걸 보고 접어요.${sbDead + bbDead > 0 ? ' 접은 블라인드의 칩은 <b>팟에 남아요</b>(데드머니).' : ''}`,
        end: '이제 <b>둘의 승부</b>예요.',
        brief: `<b>${Math.min(n, order.length)}명</b> 테이블 · ${first ? `앞에서 ${first}명이 접고 ` : ''}두 사람의 승부예요.` } };
  }
  // 반환: 'table'(큰 테이블에서 재생) | 'panel'(작은 그림) | ''(서사 없음)
  async function tableStory(h, tok) {
    const lines = storyLines(h);
    if (!lines.length) return '';
    const spec = !still() && UI.ringStory ? ringSpec(h, G.side) : null;
    let seen = 0; try { seen = +(localStorage.getItem('pkStory') || 0); } catch (e) {}
    if (spec) {
      spec.brief = G.pass > 1;            // 같은 판을 다시 볼 때는 끝 장면만 (회의 #11)
      spec.quick = seen >= 3;             // 세 판 본 뒤에는 자막을 짧게 머문다
      setPanel(`<div class="intro"><h3>📖 이 판이 시작되기 전</h3><p>이 판이 어떻게 <b>두 사람의 승부</b>가 됐는지 테이블에서 보여 드려요.</p><p class="small muted">테이블을 탭하면 바로 넘어가요.</p></div>`);
      const st = UI.ringStory($('#table'), spec); G.story = st;
      await st.promise; if (G.story === st) G.story = null;
      if (tok !== G.token) return 'table';
      try { localStorage.setItem('pkStory', String(seen + 1)); } catch (e) {}
    } else {
      const rg = ringHTML(h, G.side, !still());
      setPanel(`<div class="intro"><h3>📖 이 판이 시작되기 전</h3>${rg.html}<p class="small muted">앞자리부터 차례로 접고, 두 사람만 남아요.</p></div>`);
      if (rg.ms) await new Promise(r => setTimeout(r, rg.ms));
    }
    const before = lines.filter(l => l.before), after = lines.filter(l => !l.before);
    const first = h.players[G.S.preFirst];
    logLine(`📖 ${h.playersLeft}명 테이블 · ${before.length ? `${first.name}(${posKo(h, G.S.preFirst)}) 앞에서 ${before.length}명이 폴드` : `첫 액션은 ${first.name}(${posKo(h, G.S.preFirst)})`}`, 'story');
    for (const l of before) logLine(`  · ${l.text}`, 'story');
    if (after.length) logLine(`  · 이후 ${after.map(l => l.text).join(', ')}`, 'story');
    setThought(`<b>📖 이 판이 시작되기 전</b><p>지금 테이블에는 ${h.playersLeft}명이 남아 있어요. ${before.length ? `앞자리(${before.map(l => POS_KO[l.pos] || l.pos).join('·')})는 먼저 접었고, ` : ''}이 판은 두 사람의 승부가 됐어요.${after.length ? ` 뒤에 있던 ${after.map(l => POS_KO[l.pos] || l.pos).join(', ')}도 접었어요.` : ''}</p>
      <p class="small muted">자리에 따라 같은 패도 값어치가 달라져요. 뒤에 사람이 많이 남은 앞자리는 강한 패로만 들어가야 하고, 블라인드는 이미 낸 칩 덕에 싸게 따라갈 수 있지만 그 뒤로는 계속 먼저 행동해야 해요.</p>`);
    return spec ? 'table' : 'panel';
  }

  function autoChipContext(h, side) {
    const S = G.S, o = 1 - side, bb = S.bb;
    const mine = S.stacks[side] + S.committed[side], theirs = S.stacks[o] + S.committed[o];
    const nm = h.players[o].name, f1 = x => (x / bb).toFixed(1);
    // 뻔한 말(지면 탈락)은 빼고, 실제로 오갈 수 있는 칩(유효 스택)만 짚는다 (사용자 피드백)
    return `내 칩 ${f1(mine)}BB · 상대(${nm}) ${f1(theirs)}BB (유효 스택 ${f1(Math.min(mine, theirs))}BB)`;   // 회의 #20: 한 줄로. 뜻은 용어 설명(점선)에서
  }

  // ---------- main loop ----------
  async function loop(tok) {
    const h = G.hand;
    while (!G.S.done) {
      if (tok !== G.token) return;
      const S = G.S, p = S.toAct, L = Sim.legal(S, p);
      let action, actual = Sim.actualNext(S, h);
      if (p === G.side) {
        if (actual && introAuto(S, L, p)) {   // 입문: 첫 레이즈는 프로가 한 대로
          action = toAction(actual, L); S.ai++;
          UI.toast(`첫 ${ACT_KO[action.act]}은 프로가 한 대로 대신 쳤어요. 상대가 어떻게 나오는지 보세요`.replace('레이즈은', '레이즈는').replace('체크은', '체크는'), { type: 'info', ms: 2600 }); await sleep(still() ? 0 : 900); if (tok !== G.token) return;
        } else if (G.pass === 1) {
          G.history.push({ S: Sim.clone(S), log: window.TRAINER_LOG.length, p1: G.p1.length });
          // 능동 문항(회의 #3 R6): 믿음은 액션 전에 묻고 잠근다. 같은 결정 지점으로 돌아와도 다시 묻지 않는다.
          const bk = beliefKey(S);
          G.awaiting = { L, key: bk };
          if (!G.beliefs[bk] && wantsBelief(S, L)) { G.beliefs[bk] = await beliefUI(L); if (tok !== G.token) return; if (G.beliefs[bk].pick) G.picks[S.street] = Object.assign({ key: bk }, G.beliefs[bk].pick); }
          // 믿음 화면이 안 뜨는 자리에서도, 이 스트리트에서 벳을 처음 마주했다면 상대 패 고르기만 따로 묻는다(회의 #13 R3)
          else if (wantsPick(S, L)) { const sp = pickSpec(S); if (sp.K >= 3) { G.picks[S.street] = Object.assign({ key: bk, solo: true }, await pickUI(L, sp)); if (tok !== G.token) return; } }
          const belief = G.beliefs[bk] || null, pick = G.picks[S.street] && G.picks[S.street].key === bk ? G.picks[S.street] : null;
          setState('acting', L, belief);
          G.decAt = Date.now(); const choice = await decideUI(L);
          if (tok !== G.token) return;
          if (choice.undo) { G.awaiting = null; undo(); continue; }
          const m = Sim.matchActual(S, h, choice);
          const asked = G.p1.reduce((n, d) => n + (d.quiz ? d.quiz.length : 0), 0);
          const quiz = window.PokerQuiz.build(S, h, p, L, actual, choice, { diverge: !S.branched && !m.match, askedSoFar: asked, level: qLevel(), beliefAsked: !!belief, judge: choice.act === 'fold' ? foldJudge(choice, L) : null });   // 회의 #17 F-12: 폴드 이유 문항은 ① 판정과 같은 기준
          const qa = quiz.length ? await quizUI(quiz, choice) : { answers: [], nums: [] };
          if (tok !== G.token) return;
          if (qa.back) { G.history.pop(); continue; }
          recordP1(choice, m, L, quiz, qa.answers, qa.nums, belief, pick);
          // 믿음을 잠근 결정은 액션 직후에 풀이를 바로 보여 준다(상대의 실제 패·프로의 선택은 쓰지 않는다)
          if (belief && L.toCall > 0) { G.fbSeen = (G.fbSeen || 0) + 1; await feedbackUI(L, choice, belief, bk, pick); if (tok !== G.token) return; }
          else if (pick && pick.solo && !pick.skipped && !pick.shown) { pick.shown = true; await pickFbUI(pick, choice); if (tok !== G.token) return; }
          G.awaiting = null;
          if (m.match) { action = { act: m.proAct, to: m.proTo }; S.ai++;
            // 회의 #17 F-13: 금액이 ±25% 안이라 프로 금액으로 맞출 때는 말없이 바꾸지 않고 알린다
            const snap = Sim.cat(choice.act) === 'aggr' && fmt(choice.to) !== fmt(m.proTo);
            UI.toast(snap ? `프로도 비슷한 크기로 ${ACT_KO[m.proAct]}했어요. ${fmt(choice.to)} → ${fmt(m.proTo)}로 맞췄어요. 대회 그대로 이어져요` : '프로도 같은 선택을 했어요. 대회 그대로 이어져요', { type: 'good', ms: snap ? 2600 : 1600 }); }
          else {
            action = choice;
            if (!S.branched) {
              S.branched = true; S.branchAt = { street: S.street, ai: S.ai };
              logLine(`↪ 여기서 대회와 달라졌어요(대회에서는 ${m.actual ? ACT_KO[m.proAct] + (m.proTo ? ' ' + fmt(m.proTo) : '') : '기록 없음'}). 이제 상대는 컴퓨터예요`, 'branch');
              UI.toast(`프로와 다른 선택이에요${m.sizeOnly ? '(금액이 달라요)' : ''}. 여기서부터는 컴퓨터가 상대 역할을 해요`, { type: 'info', ms: 2400 });
            }
          }
          setPanel('');
        } else {
          await proPanel(actual, L);
          if (tok !== G.token) return;
          action = actual ? toAction(actual, L) : { act: L.canCheck ? 'check' : 'fold', to: 0 };
          S.ai++;
        }
      } else {
        if (actual) {
          action = toAction(actual, L); S.ai++;
          if (G.pass === 2 && actual.why) setThought(`<b>${h.players[p].name}의 생각 (실제)</b><p>${actual.why}</p>${tags(actual.principles)}${actual.analysis || styleCard(h.players[p].name) ? `<details class="more"><summary>🧮 수학 · 🎭 스타일로 보기</summary>${analysisBlock(actual, L)}${styleCard(h.players[p].name)}</details>` : ''}`);
          else setThought('');
        } else {
          const m = Sim.modelDecide(S, h, p);
          action = { act: m.act, to: m.to, model: true };
          if (G.pass !== 1) setThought(`<b>${h.players[p].name}의 생각 <span class="badge warn">컴퓨터가 대신 쳤어요</span></b><p>${m.why}</p>${tags(m.principles)}`);
        }
        await oppThink(p);
        if (tok !== G.token) return;
      }
      const wPrev = S.rw && S.rw[p] ? S.rw[p] : null;
      G.rwHist[p][(S.log || []).length] = wPrev;          // 이 행동 직전의 레인지(고르기 타일의 예시 패와 '전 → 후' 비교에 쓴다)
      Sim.updateRange(S, p, action, L);
      // 내 패 비추기(회의 #13): ①에서 내 벳·레이즈·콜 뒤에, 상대 모델이 읽는 내 레인지를 보여 준다. 판이 끝나는 행동 뒤에는 생략.
      const mir = G.pass === 1 && p === G.side && !G.peeked ? mirrorSpec(S, p, wPrev, action) : null;
      const ev = Sim.apply(S, p, action);
      if (mir && !S.done) {
        const cut = ev.findIndex(e => e.t !== 'act'), k = cut < 0 ? ev.length : cut;
        await animate(ev.slice(0, k)); if (tok !== G.token) return;
        const last = G.p1[G.p1.length - 1]; if (last) last.mirror = mir.rec;
        await mirrorUI(mir); if (tok !== G.token) return;
        await animate(ev.slice(k));
      } else await animate(ev);
    }
    if (tok !== G.token) return;
    await finishPass(tok);
  }
  function toAction(a, L) {
    if (a.act === 'call') return { act: 'call', to: L.maxC };
    if (a.act === 'allin') return { act: 'allin', to: L.maxTo };
    return { act: a.act, to: a.to || 0 };
  }

  function undo() {
    G.history.pop(); // current decision snapshot
    const prev = G.history.pop();
    if (!prev) return;
    if (G.S.board.length > prev.S.board.length || G.S.done) { G.peeked = true; UI.toast('↶ 이미 본 카드가 있어서, 여기부터는 채점하지 않아요', { type: 'info', ms: 2200 }); }
    G.S = prev.S;
    { const drop = new Set(G.p1.slice(prev.p1)); G.p1.length = prev.p1;   // 계정 기록과 합쳐진 뒤에도 이번 판의 결정만 지운다
      const keep = window.TRAINER_LOG.filter(l => !drop.has(l)); window.TRAINER_LOG.length = 0; keep.forEach(l => window.TRAINER_LOG.push(l)); }
    dumpLog();
    { const u = $('#under'); if (u) u.innerHTML = ''; }   // 끝난 판을 되돌리면 앞 결과가 남아 있었다(회의 #19)
    ['#seat-top', '#seat-bottom'].forEach(s => $(s).classList.remove('winner'));
    setThought(''); renderAll(true); renderLog();
    UI.toast('↶ 직전 결정을 취소했어요', { type: 'info', ms: 1200 });
  }

  // ---------- 승률 풀이 카드, 가격 막대, 내 카드 설명 (회의 #5) ----------
  const band = e => { const c = Math.round(e * 20) * 5; return `${Math.max(0, c - 5)}~${Math.min(100, c + 5)}%`; };
  const r5 = x => Math.round(x * 20) * 5;
  const N_GRID = [1.5, 2, 2.5, 3, 3.5, 4, 5, 6, 8, 10, 12, 15, 20];
  // 회의 #16 후속 2(사용자: "2~3번이랑 3~4번은 겹치는 거 아냐? %로 생각했을 때 격차를 넓혀 줘, 25·35보다 20·40처럼 대략"):
  //   본전은 정확한 정수 %로 말하고, 보기는 10% 눈금의 어림값 '약 40%'를 서로 20%p 넘게 떨어뜨려 낸다(좌석 D 동의).
  //   먼저 정수 %로 반올림한 뒤 10 단위로(동점은 올림) — 토스트의 '25% → 약 30%'와 정답이 늘 같게.
  const pc100 = need => Math.round(need * 100 + 1e-9);
  const round10 = need => Math.min(90, Math.max(10, Math.floor(pc100(need) / 10 + 0.5) * 10));
  const nOf = need => `${pc100(need)}%`;   // 결정 패널·요약·풀이가 쓰는 본전 표기
  const GCOL = { strong: '#c0392b', top: '#e67e22', mid: '#d4b24c', draw: '#5aa9ff', air: '#4f6b5c', bigpair: '#c0392b', pair: '#d4b24c', ace: '#e67e22', broad: '#5aa9ff', other: '#4f6b5c' };
  const SUIT = { s: '♠', h: '♥', d: '♦', c: '♣' };
  const mini = c => `<span class="mc ${c[1]}">${c[0] === 'T' ? '10' : c[0]}${SUIT[c[1]]}</span>`;
  const qLevel = () => { try { return localStorage.getItem('pkLevel') || 'basic'; } catch (e) { return 'basic'; } };
  function priceBar(L, PX) {   // 팟과 내 콜을 한 줄로: 내 콜이 전체에서 차지하는 몫이 곧 본전 기준
    const w = 100 * L.toCall / (L.pot + L.toCall), pot = PX ? PX.pot + 'BB' : fmt(L.pot), call = PX ? PX.call + 'BB' : fmt(L.toCall);
    return `<div class="pricebar noterm"><span class="pb-pot" style="width:${100 - w}%">팟 ${pot}</span><span class="pb-call" style="width:${w}%">내 콜 ${call}</span></div>`;
  }
  // 회의 #16: 가격 문항의 숫자가 어디서 왔는지. 모든 값은 0.1BB로 반올림한 뒤 더한다(화면의 덧셈이 늘 맞게).
  //   팟 = 지난 팟(프리플랍이면 앤티·데드 머니) + 상대가 이번 스트리트에 낸 몫(내 스택을 넘는 몫은 뺌) + 내가 이번 스트리트에 이미 낸 몫 = L.pot
  function priceParts(S, L) {
    const me = G.side, o = 1 - me, r = v => Math.round(v / S.bb * 10) / 10, n = v => String(+(+v).toFixed(1));   // 회의 #17 F-08: 식 안의 금액은 100BB 이상이어도 소수 한 자리
    const pre = S.street === 'preflop', h = G.hand, acted = (S.log || []).some(e => e.p === me && e.street === S.street);
    // 회의 #19: 팟과 콜은 테이블·버튼과 같은 반올림(전체를 한 번만)으로 두고, 조각을 반올림하며 생긴 0.1BB는 가장 큰 조각에 얹는다.
    //   전에는 조각의 합을 팟으로 써서 한 화면에 38.6BB와 38.7BB가 같이 보였다(콜을 마주한 자리의 8%).
    const opp = r(S.committed[o] - L.excess), mine = r(S.committed[me]), base = r(S.pot), oppTo = r(S.committed[o]);
    const pot = r(L.pot), call = r(L.toCall), capped = L.toCall < L.maxC - S.committed[me] - 1e-9 || L.excess > 0;
    const parts = [[pre ? '상대가 낸' : '상대가 이번에 낸', opp]];
    if (mine) parts.push([acted ? '내가 이미 낸' : S.pos[me] === 'BB' ? '내 빅 블라인드' : '내 블라인드', mine]);
    if (base) parts.push([pre ? ((h.blinds && h.blinds.ante) || h.players.some(q => q.antePaid) ? (h.deadMoney ? '앤티·데드 머니' : '앤티') : '데드 머니') : '지난 스트리트까지 팟', base]);
    { const gap = Math.round((pot - parts.reduce((s, p) => s + p[1], 0)) * 10) / 10; if (gap) { const big = parts.reduce((x, y) => (y[1] > x[1] ? y : x)); big[1] = Math.round((big[1] + gap) * 10) / 10; } }
    const total = Math.round((pot + call) * 10) / 10;
    return { parts, pot: n(pot), call: n(call), total: n(total), opp: n(opp), mine: n(mine), capped, excess: L.excess > 0 ? n(r(L.excess)) : null, oppTo: n(oppTo) };
  }
  // 예제 걷기(회의 #11 P18 → #16): 2단계는 ①~④ 다 보여 주고 마지막 나눗셈만 남긴다, 1단계는 ①②만, 0단계는 막대만
  function priceSteps(PX, scaffold) {
    if (scaffold === 0) return '<p class="small muted">막대의 두 숫자로 직접 풀어 보세요.</p>';
    const from = PX.parts.map(p => `${p[0]} ${n1(p[1])}`).join(' + ');
    // 회의 #20: 줄글 대신 숫자 한 줄. 팟이 어디서 왔는지(회의 #16)는 작은 글씨로 남긴다
    const sum = `<p class="price-line"><b>팟 ${PX.pot}BB</b> · <b>내 콜 ${PX.call}BB</b>${PX.capped ? '(남은 칩 전부)' : ''} → 콜한 뒤 팟 <b>${PX.total}BB</b></p>`;
    const src = `<p class="small muted">팟 = ${from}${PX.excess ? ` · 상대가 더 낸 ${PX.excess}BB는 내 스택을 넘어서 돌려받아요` : ''}</p>`;
    const ask = scaffold === 2 ? `<p class="small">본전 승률 = 내 콜 / 콜한 뒤 팟 = <b>${PX.call} / ${PX.total}</b>. 어림 잣대: ${PX.total}의 1/2은 ${n1(PX.total / 2)}, 1/4은 ${n1(PX.total / 4)}</p>` : '<p class="small">내 콜은 콜한 뒤 팟의 몇 %일까요?</p>';
    return `<div class="price-steps">${sum}${src}${ask}</div>`;
  }
  // 화면에 보이는 두 수를 나눈 값이 본전 %와 1 어긋날 때(반올림)만 붙이는 말
  const roundNote = (call, total, need) => (Math.round(100 * call / total) !== pc100(need) ? ' (BB를 반올림해서 1%쯤 차이 나요)' : '');
  const n1 = v => String(+(+v).toFixed(1));   // 회의 #17 F-08: 식 안에서는 100BB 이상도 소수 한 자리
  // ③ 내 시점 EV를 0 기준 막대로 (회의 #7 8: 같은 축 위 위치 비교). 가장 큰 절댓값이 반 폭
  const evBar = (v, mx) => `<div class="evbar" aria-hidden="true"><i class="${v >= 0 ? 'p' : 'n'}" style="width:${Math.min(50, 50 * Math.abs(v) / mx)}%"></i></div>`;

  // ---------- 풀이 요약 필름 (회의 #8) ----------
  // 사용자 결정: 계속 반복, 버튼 없음. 좌석 합의: 정적 4단계 목록은 그대로 두고 그 위에 그림 1개 + 한 줄짜리 필름을 얹는다.
  // 범위 막대(상대 패 구성)와 승률 막대(내가 이길 확률)는 축이 달라 이어 붙이지 않고 축 이름을 바꿔 크로스페이드한다. 수치는 기존 계산값만 쓴다.
  const FILM_MS = 4500, FILM_LAST_MS = 7000;
  // ---------- 생각의 사다리 (회의 #9) ----------
  // 가치 판단(가격) 위에 질문을 한 칸씩 쌓는다. '운이었나?'는 칸이 아니라 모든 칸에 붙는 레일.
  const RUNGS = [
    { name: '가격', q: '콜해서 손해 보지 않으려면 최소 몇 % 이겨야 하지?', how: '내 콜을 콜한 뒤 팟으로 나눠 본전 승률을 구해요' },
    { name: '상대 패', q: '상대는 이렇게 칠 때 어떤 패들을 들고 있을까?', how: '상대가 친 걸 보고 패를 좁혀서, 그 패들에 내가 몇 % 이길지 어림해요' },
    { name: '앞날', q: '뒤에 벳이 더 나와도 이 패로 버틸 수 있을까?', how: '턴·리버에 나올 벳까지 생각해요' },
    { name: '선택지', q: '콜 말고 레이즈나 폴드는 어땠을까? 내가 먼저 칠 땐, 벳하면 더 약한 패가 콜해 줄까, 더 좋은 패가 접어 줄까?', how: '콜·레이즈·폴드를 비교해요. 먼저 칠 땐 밸류인지 블러프인지 정해요' }];
  const LADDER = { win: 15, min: 10, price: 0.8, read: 0.7, coherent: 0.8, future: 5, down: 0.6 };
  // 회의 #11 P1·P2: 통과한 칸과 2칸을 통과한 시점을 기억한다. 올림은 문턱 이상일 때, 내림은 down(0.6) 미만으로 떨어질 때만 —
  // 매 결정 다시 계산하면 문턱 근처 학습자가 오르내리며 축하를 여러 번 본다(p=0.8에서 60문항에 평균 2.7번 → 이력으로 약 1번).
  function ladderMem() { try { return JSON.parse(localStorage.getItem('pkLadder') || '{}') || {}; } catch (e) { return {}; } }
  function ladderSave(m) { try { localStorage.setItem('pkLadder', JSON.stringify(m)); } catch (e) {} }
  // 읽기 적중: |q − ē| ≤ 0.10. 양 끝 칸('80% 이상'·'10% 이하')은 열린 구간이라 그 너머도 적중으로 본다.
  // 회의 #11 P3: 문항이 묻는 것은 '끝까지 갔을 때 이길 확률'(eRaw)이므로 채점도 eRaw로 한다(전에는 e = eRaw·R이라 낮춰 적는 쪽이 유리했다).
  // 회의 #11 P6: 리버의 ē는 상대 블러프 빈도 가정에 따라 중앙값 16.5%p 움직이므로 허용폭을 0.15로 넓힌다.
  const readE = j => (j.eRaw != null ? j.eRaw : j.e);
  function readHit(l) {
    const b = l.belief, e = readE(l.judge), op = readOpen(l);
    if (op === 'hi' && e >= b.q) return true;
    if (op === 'lo' && e <= b.q) return true;
    // 회의 #12 R3: 리버의 모델 승률은 양 끝에서 과신한다(실제 패 대비 기울기 0.61). 실제 빈도에 맞춘 읽기(0.2 + 0.6·e 근처)를
    //   오답 처리하면 과신을 가르치게 되므로 그것도 적중으로 센다. (B는 ±0.15를 ±0.10으로 좁히자고 했으나 2:1로 원안)
    if (l.street === 'river') return Math.abs(b.q - e) <= 0.15 + 1e-9 || Math.abs(b.q - (0.2 + 0.6 * e)) <= 0.10 + 1e-9;
    return Math.abs(b.q - e) <= 0.10 + 1e-9;
  }
  // 내 읽기가 따져 본 값보다 높았나: 적중 범위를 벗어나 위쪽일 때만 (낙관 문장과 사다리가 같은 기준을 쓴다)
  const readHigh = l => !!(l.belief && !l.belief.hint && l.judge && l.judge.e != null && !readHit(l) && l.belief.q > readE(l.judge));
  // 회의 #12 R2: 리버의 '10번에 N번'은 세 단계 범위로만 말한다. 모델이 본 질 확률 pl → 10번 중 지는 판 수의 범위.
  //   실제 패 대비(리버 546자리): pl<0.4 → 3.2±0.3번, 0.4~0.6 → 4.6±0.5번, >0.6 → 7.3±0.3번. 거의 지지 않는 패(pl<0.05)는 예외(실제 1.1±0.5번).
  const riverBand = pl => (pl < 0.05 ? { lo: 0, hi: 1, nut: true } : pl < 0.4 ? { lo: 2, hi: 4 } : pl <= 0.6 ? { lo: 4, hi: 6 } : { lo: 6, hi: 8 });
  function ladderState() {
    const log = window.TRAINER_LOG, rate = (a, f) => a.length ? a.filter(f).length / a.length : 0;
    const P = log.filter(l => l.belief && l.belief.price).slice(-LADDER.win), pr = rate(P, l => l.belief.price.ok);
    const R = log.filter(l => l.belief && !l.belief.hint && l.judge && l.judge.e != null).slice(-LADDER.win), rh = rate(R, readHit);
    const C = R.filter(l => l.belief.coherent != null), co = rate(C, l => l.belief.coherent);
    const M = ladderMem(), full = a => a.length >= LADDER.min;
    const keep = (was, a, v, up) => up || (!!was && !(full(a) && v < LADDER.down));
    const p0 = keep(M.p, P, pr, full(P) && pr >= LADDER.price);
    const rKeep = keep(M.r, R, rh, full(R) && rh >= LADDER.read && (!C.length || co >= LADDER.coherent)), r0 = p0 && rKeep;   // 2칸 이력은 가격 칸과 따로 기억
    // 앞날 칸의 노출은 그 칸에 올라선 뒤부터 센다(전에는 전체 로그를 세어 2칸을 넘는 순간 3칸도 통과했다)
    const rAt = rKeep ? (M.rAt != null && M.r ? Math.min(M.rAt, log.length) : log.length) : null;
    const F = r0 ? log.slice(rAt).filter(l => l.judge && l.judge.R != null && l.judge.R < 1).length : 0;
    if (M.p !== p0 || M.r !== rKeep || M.rAt !== rAt) ladderSave({ p: p0, r: rKeep, rAt });
    const pass = [p0, r0, F >= LADDER.future];
    let i = 0; while (i < 3 && pass[i]) i++;
    const P100 = v => Math.round(v * 100);
    const pOk = P.filter(l => l.belief.price.ok).length, rOk = R.filter(readHit).length, goal = (a, v) => (a.length < LADDER.min ? `${LADDER.min}번을 채우고 ${P100(v)}%를 넘으면 다음 단계예요.` : `${P100(v)}%를 넘으면 다음 단계예요.`);
    const prog = [`최근 가격 문제 ${P.length}번 중 ${pOk}번 맞혔어요. ${goal(P, LADDER.price)}`,
      `${R.length ? `최근 승률 예측 ${R.length}번 중 ${rOk}번이 앱의 계산과 비슷했어요. ` : ''}${goal(R, LADDER.read)}${C.length && co < LADDER.coherent ? ` 예상한 승률대로 선택한 건 ${C.length}번 중 ${C.filter(l => l.belief.coherent).length}번이에요.` : ''}`,
      `뒤에 벳이 남은 결정을 ${LADDER.future}번 중 ${Math.min(F, LADDER.future)}번 해 봤어요.`,
      '마지막 단계예요. 가격·상대 패·앞날을 다 놓고 선택지를 비교해 보세요.'][i];
    const short = [P.length ? `${P.length}번 중 ${pOk}번 맞힘` : '', R.length ? `승률 예측 ${R.length}번 중 ${rOk}번이 계산과 비슷` : '', `${LADDER.future}번 중 ${Math.min(F, LADDER.future)}번 해 봄`, ''][i];   // 풀이 한 줄(회의 #14 B1)
    return { i, rung: RUNGS[i], next: RUNGS[i + 1] || null, prog, short };
  }
  // 사다리를 실제 칸으로 그린다: 아래 칸부터 차례로 켜지고, 다음 칸은 깜빡인다. 칸이 오른 판에는 승급 장면을 한 번 (회의 #11)
  function ladderUp(st) {
    let prev = null; try { prev = localStorage.getItem('pkRung'); } catch (e) {}
    const up = prev != null && st.i > +prev; if (prev == null || st.i > +prev) { try { localStorage.setItem('pkRung', String(st.i)); } catch (e) {} }   // 가장 높이 올랐던 칸을 기억: 축하는 칸마다 처음 한 번만
    return up;
  }
  function ladderLine(st) {
    st = st || ladderState();
    const up = ladderUp(st);
    const rungs = RUNGS.map((r, k) => `<li class="${k < st.i ? 'done' : k === st.i ? 'on' : k === st.i + 1 ? 'next' : ''}" style="--i:${k}"><b>${k + 1}. ${r.name}</b><span>${r.how}</span></li>`).reverse().join('');
    return `<div class="ladder${up ? ' up' : ''}">${up ? `<div class="ld-up" role="status">🎉 사다리 ${st.i + 1}단계 <b>${st.rung.name}</b>${[0, 8].includes(hasBatchim(st.rung.name) || 0) ? '로' : '으로'} 올라왔어요. 이제 이것도 생각해요: “${st.rung.q}”</div>` : ''}
      <div class="ld-head"><b>🪜 생각의 사다리</b> <span>한 번에 질문 하나씩 연습해요. 지금은 ${st.i + 1}단계 · ${st.rung.name}</span></div>
      <ol class="ld-rungs">${rungs}</ol>
      <p class="ld-q">지금 연습: “${st.rung.q}”${st.next ? `<br><small>다음 단계 · ${st.next.name}: “${st.next.q}”</small>` : ''}</p><small class="ld-prog">${st.prog}</small></div>`;
  }
  // 회의 #14 B1: 결정마다 뜨던 4칸 카드 대신 한 줄. 칸이 오른 판에는 축하 한 줄을 붙인다(4칸 카드는 ① 결과에 한 번)
  function ladderLineShort(st) {
    st = st || ladderState();
    const up = ladderUp(st);
    return `<p class="ladder-line${up ? ' up' : ''}"><span>🪜 지금 연습: <b>${st.i + 1}단계 ${st.rung.name}</b>${st.short ? ` · ${st.short}` : ''}${st.next ? ` · 다음 단계: ${st.next.name}` : ''}</span>${up ? `<span class="ll-up" role="status">🎉 ${st.i + 1}단계로 올라왔어요</span>` : ''}</p>`;
  }
  // '운이었나?' 레일: 결정(판정) × 결과(실제 승패) 2×2. 액션을 끝낸 콜(judge.scored)에만 결과를 붙인다.
  // 회의 #11: 분모는 10으로 통일(B·C 2:1, A는 20), 양 끝은 1~9로 자른다(리버의 ē는 양 끝에서 과신 — "약 7번 진다"던 자리의 실제 패배가 100번에 32번).
  // 2×2 위에는 액션 전에 잠근 내 읽기를 두고(사후확신 대응), '같은 자리 10번'을 점으로 뽑아 보인다(모의 경험, Hogarth & Soyer 2011).
  const HOLD_ASK = '다음엔 이걸 물어보세요: “상대가 블러프로 칠 만한 놓친 드로우가 이 보드에 있나요?” 있으면 콜 쪽, 없으면 폴드 쪽이에요.';
  function luckBlock(d, won, split) {
    const j = d.judge; if (!j) return '';
    const fold = d.my.act === 'fold', river = d.street === 'river', st = STREET_KO[d.street];
    // (1) 리버 판정 보류: 블러프 배수를 2/3배~1.5배로 바꾸면 판정이 달라지는 자리 (회의 #12 R1)
    if (j.type === 'bluffHold') {
      const l1 = fold ? '이 폴드는 채점하지 않았어요. 상대가 블러프를 얼마나 섞느냐에 따라 폴드가 맞기도, 콜이 맞기도 한 자리예요.' : '이 콜은 채점하지 않았어요. 상대가 블러프를 얼마나 섞느냐에 따라 콜이 맞기도, 폴드가 맞기도 한 자리예요.';
      const l2 = j.m < 0 ? '블러프가 평소만큼이면 폴드가 맞고, 그보다 잦으면 콜도 괜찮아요.' : fold ? '블러프가 평소만큼이면 콜이 조금 이득이고, 그보다 드물면 폴드로 잃는 게 없어요.' : '블러프가 평소만큼이면 콜이 이득이고, 그보다 드물면 이득이 사라져요. 이 한 판으로는 어느 쪽인지 알 수 없어요.';
      return `<div class="luck hold"><h5>🎭 판정 보류 · 상대 블러프에 따라 갈려요 <small class="muted">${st} ${fold ? '폴드' : '콜'}</small></h5><p class="small">${l1}</p><p class="small">${l2}</p><p class="small"><b>${HOLD_ASK}</b></p></div>`;
    }
    if (!j.scored) return '';
    const rb = river ? riverBand(1 - j.e) : null;
    // (2) 폴드: 결과가 없는 결정이라 "콜했다면"을 본전과 같은 분모로 말한다 (회의 #12 Q5a)
    if (fold) {
      if (!['ok', 'close', 'overFold'].includes(j.type)) return '';
      const N = pc100(j.e), M = pc100(j.need), M10 = Math.max(1, Math.round(j.need * 10));   // 회의 #20: '10번에 몇 번' 대신 %
      const wTxt = rb ? (rb.nut ? '90% 넘게' : `${(10 - rb.hi) * 10}~${(10 - rb.lo) * 10}%`) : `약 ${N}%`;
      const same = rb ? (M10 >= 10 - rb.hi && M10 <= 10 - rb.lo) : N === M;   // 반올림한 숫자가 겹치면 숫자 대신 말로
      // 리버의 가장 낮은 단("2~4번 이김")보다 본전이 더 낮으면 범위를 말하지 않는다: "2~4번 이기는데 본전은 1번"은 콜이 맞다는 말로 읽힌다 (회의 #12 구현 검증)
      const under = rb && !rb.nut && M10 < 10 - rb.hi, icmOk = j.bf && j.type === 'ok' && j.e >= j.need;
      const say = under && j.type === 'close' ? `<b>어느 쪽도 괜찮았어요.</b> 콜했다면 이기는 판이 드문 자리였지만, 본전 승률도 ${M}%뿐이라 차이가 거의 없어요.`
        : under && j.type === 'ok' ? `<b>맞는 폴드</b>로 봤어요. 콜했다면 본전 승률 ${M}%만큼도 이기기 어려운 자리예요.`
        : icmOk ? `<b>맞는 폴드</b>예요. 칩만 보면 콜했을 때 ${wTxt} 이겨서 본전 승률 ${M}%는 넘지만, 상금 부담(ICM)까지 따지면 모자라요.`
        : j.type === 'close' ? `<b>어느 쪽도 괜찮았어요.</b> 콜했다면 ${wTxt} 이기는 자리였고, 본전 승률도 ${M}%라 차이가 거의 없어요.`
        : j.type === 'ok' ? `<b>맞는 폴드</b>예요. 콜했다면 ${wTxt} 이기는 자리인데, ${same ? '본전에는 조금 못 미쳤어요.' : `손해 보지 않으려면 ${M}%는 이겨야 했어요.`}`
        : `<b>아까운 폴드</b>예요. 콜했다면 ${wTxt} 이기는 자리였고, ${same ? '본전은 조금 넘었어요.' : `${M}%만 이겨도 본전이었어요.`}`;
      return `<div class="luck foldcf"><h5>🧮 콜했다면? <small class="muted">${st} 폴드</small></h5><p class="small">${say}</p>${river ? '<p class="small muted">리버는 상대가 블러프를 얼마나 섞느냐에 따라 달라져서 범위로만 말해요.</p>' : ''}<p class="small muted">상대의 실제 패는 보지 않았어요. ②에서 패가 공개돼도 이 판정은 바뀌지 않아요.</p></div>`;
    }
    if (!['ok', 'close', 'overCall'].includes(j.type)) return '';
    // (3) 콜인데 실제로 비긴 판: 2×2를 그리지 않고 한 줄만
    if (split) return `<div class="luck"><h5>🎲 운이었나? <small class="muted">${st} 콜</small></h5><p class="small">비겨서 팟을 나눴어요. 결과가 아니라 위 판정으로 결정을 돌아보세요.</p></div>`;
    // (4) 콜: 결정 × 결과 2×2와 같은 자리 10번
    const good = j.type !== 'overCall', close = j.type === 'close', raw = (1 - j.e) * 10, N = Math.max(1, Math.min(9, Math.round(raw)));
    const lo = rb ? rb.lo : N, hi = rb ? rb.hi : N, mid = (lo + hi) / 2;
    const nTxt = rb ? (rb.nut ? '1번 이하' : `${lo}~${hi}번`) : raw < 0.5 ? '1번 이하' : raw > 9.5 ? '9번 이상' : `약 ${N}번`;
    const loseCl = nTxt === '1번 이하' ? '10번에 1번도 잘 안 지는 자리' : `10번에 ${nTxt}은 지는 자리`;
    const cell = (g, w) => `<div class="${g === good && w === won ? 'on' : ''}">${g ? (close ? '아슬아슬한 결정' : '좋은 결정') : '손해 보는 결정'} · ${w ? '이김' : '짐'}</div>`;
    const say = close ? (won ? `아슬아슬한 가격이었고 결과는 좋았어요. ${loseCl}라, 졌더라도 탓할 결정이 아니에요.` : `<b>결정 탓이 아니에요.</b> ${loseCl}였고, 콜도 폴드도 괜찮은 자리였어요.`)
      : good ? (won ? `결정도 결과도 좋았어요. ${loseCl}라, 졌더라도 같은 콜이 맞아요.`
        : mid >= 5 ? `<b>결정 탓이 아니에요.</b> ${loseCl}였지만, 이 가격은 ${Math.round(j.need * 100)}%만 이겨도 본전이라 콜할 만했어요. 이번엔 지는 쪽이 나왔을 뿐이에요.`
          : `<b>결정 탓이 아니에요.</b> ${loseCl}였고, 이번이 그 판이었어요. 다음에도 같은 콜을 하세요.`)
      : won ? `<b>이겼지만 손해 보는 결정</b>이에요. 같은 콜을 10번 하면 ${nTxt}은 져서, 이 가격으로는 길게 보면 칩이 줄어요.` : `<b>운 탓만은 아니에요.</b> ${loseCl}였고, 이 가격에 콜하기엔 너무 자주 져요.`;
    const b = d.belief, eR = readE(j), qT = b ? esc(b.qText || Math.round(b.q * 100) + '%') : '';
    // 낙관 문장은 사다리와 같은 기준(readHit)을 쓴다. 이긴 것을 '읽기가 맞았다'로 말하지 않는다 (회의 #12 Q7)
    const opt = readHigh(d) ? (close ? ` 다만 내가 예상한 승률(${qT})은 앱의 계산(${band(eR)})보다 높았어요. 이번 콜은 아슬아슬한 가격이라 괜찮지만, 같은 생각으로 더 비싼 콜을 하면 손해예요.` : good ? ` 다만 내가 예상한 승률(${qT})은 앱의 계산(${band(eR)})보다 높았어요. 이번 콜은 가격이 좋아서 괜찮았지만, 더 비싼 콜이었다면 손해였을 거예요.` : ` 내가 예상한 승률(${qT})이 앱의 계산(${band(eR)})보다 높아서 비싼 콜로 이어졌어요. 이기고 진 것과 상관없이, 고칠 건 승률 예측이에요.`) : '';
    const locked = b && !b.hint ? `<p class="lk-lock small">🔒 결정 전에 예상한 내 승률: <b>${qT}</b></p>` : '';
    // 점 10개: 지는 판 lo개, 상대에 따라 달라지는 판 (hi−lo)개, 나머지는 이기는 판. 이번 판은 이김/짐 점 가운데 하나(테두리).
    const seed = E.hashStr(G.hand.id + d.street + 'luck'), order = [...Array(10).keys()].sort((x, y) => ((x * 7 + seed) % 10) - ((y * 7 + seed) % 10));
    const lose = new Set(order.slice(0, lo)), unc = new Set(order.slice(lo, hi)), kind = k => (lose.has(k) ? 'l' : unc.has(k) ? 'u' : 'w');
    const cur0 = order.find(k => kind(k) === (won ? 'w' : 'l')), cur = cur0 != null ? cur0 : order.find(k => kind(k) === 'u'), dots = [...Array(10).keys()].map(k => `<i class="${kind(k)}${k === cur ? ' cur' : ''}" style="--k:${order.indexOf(k)}"></i>`).join('');
    const key = hi > lo ? `<i class="w"></i>이김 ${10 - hi} · <i class="u"></i>상대에 따라 ${hi - lo} · <i class="l"></i>짐 ${lo}` : `<i class="w"></i>이김 ${10 - N} · <i class="l"></i>짐 ${N}`;
    const aria = hi > lo ? `같은 자리에서 10번 콜하면 ${lo}번에서 ${hi}번쯤 져요` : `같은 자리에서 10번 콜하면 ${10 - N}번쯤 이기고 ${N}번쯤 져요`;
    const note = river ? '<p class="small muted lk-note">리버는 상대가 블러프를 얼마나 섞느냐에 따라 달라져서 범위로만 말해요.</p>' : '';
    const tieLine = j.tie >= 0.15 ? '<p class="small muted">이 보드에서는 비겨서 팟을 나누는 판도 나와요. 위 점에서는 비기는 판을 이김과 짐에 반씩 넣었어요.</p>' : '';
    return `<div class="luck"><h5>🎲 운이었나? <small class="muted">${st} 콜</small>${river ? ' <span class="badge warn">대략</span>' : ''}</h5>${locked}<div class="luck-grid" role="img" aria-label="결정과 결과 2×2 중 ${good ? (close ? '아슬아슬한' : '좋은') : '손해 보는'} 결정, ${won ? '이김' : '짐'}">${cell(true, true)}${cell(true, false)}${cell(false, true)}${cell(false, false)}</div>
      <div class="lk-sim" role="img" aria-label="${aria}"><span>같은 자리 10번</span><div class="lk-dots">${dots}</div><span class="lk-key">${key} · <i class="cur"></i>이번 판</span></div>${note}<p class="small">${say}${opt}</p>${tieLine}</div>`;
  }
  // 말 수식 → 숫자 수식 두 장짜리 작은 필름 (회의 #10). 같은 filmStart로 계속 반복한다.
  function miniFilm(label, fr) {
    return `<div class="film mini noterm" role="region" aria-roledescription="carousel" aria-label="${label} ${fr.length}장" tabindex="0">
      <div class="fm-stage" aria-live="off">${fr.map((f, i) => `<section class="fm-frame${i === 0 ? ' on' : ''}" role="group" aria-roledescription="slide" aria-label="${i + 1}/${fr.length} ${f.name}"><div class="fm-tag">${f.name}</div>${f.html}</section>`).join('')}</div>
      <div class="fm-foot"><div class="fm-dots">${fr.map((f, i) => `<i data-k="${i}" class="${i === 0 ? 'on' : ''}" title="${f.name}"><b></b><em>${f.name}</em></i>`).join('')}</div><span class="fm-hint">탭하면 멈춰요</span></div></div>`;
  }
  // 말 장에는 숫자를 넣지 않고 방향만 (회의 #10: 학습 좌석 — 말 장의 '위쪽 70%'와 숫자 장의 몫 0.67이 엇갈려 보임)
  const RANGE_WORD = (t, P) => ({
    open: t.shove ? `먼저 올인했어요. 스택이 ${t.eff}BB면 이 정도로 넓게 올인해요.` : '먼저 레이즈했어요. 레이즈할 만한 좋은 패만 남아요.',
    reraise: `다시 ${t.allin ? '올인' : '레이즈'}했어요. 아주 센 패 위주로만 남아요.`,
    pcall: '콜했어요. 콜할 만한 패가 남고, 아주 센 패는 레이즈했을 테니 조금 줄어요.',
    pcheck: '체크했어요. 돈을 더 안 냈으니 그대로예요.',
    bet: `팟의 ${P(t.size)}%로 ${t.act === 'allin' ? '올인' : t.raise ? '레이즈' : '벳'}했어요. 센 패는 다 남고, ${t.street === 'river' ? '' : '드로우는 꽤 남고, '}약한 패는 블러프로 칠 때만 조금 남아요.`,
    call: `콜했어요. 중간 이상 패${t.street === 'river' ? '가' : '와 드로우가'} 남고, 약한 패는 거의 접어요. 제일 센 패는 레이즈했을 테니 절반만 남아요.`,
    check: '체크했어요. 거의 그대로예요. 아주 센 패 일부는 벳했을 테니 조금 빠져요.',
    other: '그대로예요.' })[t.kind] || '그대로예요.';
  function rangeFilm(x) {
    const T = (x.trace || []).filter(t => t.before > 0); if (!T.length) return '';
    const P = v => Math.round(v * 100), last = T[T.length - 1].after, A = t => `${STREET_KO[t.street]} ${ACT_KO[t.act] || t.act}`;
    // 단계: (새 카드와 겹치는 패 빼기) → 행동. 마지막에 분모를 '셀 수 있는 패'로 맞춘다(회의 #10: 수학 좌석).
    const ST = [{ l: '처음', v: 1 }], W = [], seenSt = new Set();
    T.forEach(t => {
      let v0 = t.before;
      if (t.board != null && t.board < t.before - 0.005) { ST.push({ l: `${STREET_KO[t.street]} 카드 깔림`, v: t.board, r: t.board / t.before }); v0 = t.board;
        if (!seenSt.has(t.street)) W.push(`<b>${STREET_KO[t.street]} 카드 깔림</b> 보드에 나온 카드와 겹치는 패는 상대가 들 수 없어 빠져요.`); }
      seenSt.add(t.street);
      ST.push({ l: A(t), v: t.after, r: t.after / v0 }); W.push(`<b>${A(t)}</b> ${RANGE_WORD(t, P)}`);
    });
    const dead = x.rangePct > 0 && Math.abs(P(last) - P(x.rangePct)) >= 1 ? x.rangePct / last : null;
    if (dead) { ST.push({ l: '셀 수 있는 패로 다시 세기', v: x.rangePct, r: dead, note: dead > 1 ? '패가 는 게 아니라 분모가 줄었어요' : '' });
      W.push('<b>마지막 정리</b> 내 카드 두 장과 겹치는 패를 빼고, 분모도 상대가 실제로 들 수 있는 패만으로 줄여서 비율을 다시 내요.'); }
    const fr = [];
    fr.push({ name: '말로 풀면', html: `<div class="fm-q">왜 ${P(x.rangePct)}%일까?</div><div class="fm-think">행동 하나마다 "이렇게 칠 패만 남긴다"를 거듭해요. <b>남은 비율 = 앞의 비율 × 이번에 남는 몫</b></div>
      <ol class="fm-words">${W.map((w, i) => `<li style="--i:${i}">${w}</li>`).join('')}</ol>` });
    fr.push({ name: '숫자로 풀면', html: `<div class="fm-q">100% ${ST.slice(1).map(s => `× ${s.r.toFixed(2)}`).join(' ')} ≈ ${P(x.rangePct)}%</div>
      <div class="fm-steps">${ST.map((s, i) => `<div style="--i:${i}"><span>${s.l}</span><i><b style="--w:${Math.min(100, s.v * 100)}%"></b></i><em>${P(s.v)}%${s.r != null ? ` <small>(×${s.r.toFixed(2)})</small>` : ''}</em>${s.note ? `<small class="fm-note">${s.note}</small>` : ''}</div>`).join('')}</div>
      <div class="fm-num">×0.5는 절반만 남는다는 뜻이에요.</div>` });
    return miniFilm('상대 패가 좁혀지는 과정', fr);
  }
  // 본전 눈금이 '콜 ÷ (팟 + 콜)' 자리로 미끄러져 들어온 뒤, 내 이길 확률 막대가 자라서 눈금을 넘는지 보여 준다 (회의 #10)
  function beBar(e, need, mq) {
    const P = v => Math.round(v * 100), m = e - need, lab = need < 0.18 ? ' l' : need > 0.82 ? ' r' : '';
    return `<div class="fm-bar axis pb${mq == null ? '' : ' has-mine'}"><div class="fm-win ${m < -0.05 ? 'short' : ''}" style="--w:${P(e)}%"></div><div class="fm-need slide${lab}" style="--x:${(need * 100).toFixed(1)}%"><span>본전 ${P(need)}%</span></div>${mq == null ? '' : `<div class="fm-mine" style="left:${mq}%"></div>`}</div><div class="pb-cap"><span>막대 = 내가 이길 확률 약 ${P(e)}%</span><span>${m > 0.05 ? '눈금을 넘어요 → 콜해 볼 만해요' : m < -0.05 ? '눈금에 못 미쳐요 → 비싼 콜' : '눈금 근처 → 아슬아슬'}</span></div>`;
  }
  // 콜 EV(BB). 화면 식에 적히는 반올림 값(승률 1%, 칩 0.1BB)으로 계산한다(회의 #17 F-07). 채점의 '평균 몇 BB'도 이 값을 써서 식과 요약이 늘 같다(회의 #20)
  const evShown = (e, pot, call, bb) => { const p = Math.round(e * 100) / 100, r = v => Math.round(v / bb * 10) / 10; return p * r(pot) - (1 - p) * r(call); };
  function priceFilm(x) {
    if (!x.need || !x.call) return '';
    const bb = x.bb || 1, c = x.call / bb, p = x.pot / bb, f1 = v => (Math.round(v * 10) / 10).toFixed(1), pc = (Math.round(p * 10) + Math.round(c * 10)) / 10,   // 합은 반올림한 두 수의 합(12.6 + 9.6 = 22.3처럼 안 맞는 덧셈 방지)
       P = v => Math.round(v * 100), ev = evShown(x.e, x.pot, x.call, bb);
    return miniFilm('본전 승률 계산', [
      { name: '말로 풀면', html: `<div class="fm-q">콜해서 손해 보지 않으려면 최소 몇 % 이겨야 할까?</div><div class="fm-think">이기면 팟(상대 벳 포함)을 가져오고, 지면 내가 낸 콜만 잃어요. 그래서</div>
        <div class="fm-formula"><b>본전 승률</b> = <span>내 콜</span> / <span>콜한 뒤 전체 팟</span> <small>(= 팟 + 내 콜)</small></div>
        <div class="fm-num">이보다 자주 이기면 콜할수록 칩이 늘고(EV +), 덜 이기면 줄어요(EV −).</div>` },
      { name: '숫자로 풀면', html: `<div class="fm-q">${f1(c)} / ${f1(pc)} ≈ ${pc100(x.need)}%</div><div class="fm-num">내 콜 ${f1(c)}BB / 콜한 뒤 팟 ${f1(pc)}BB(팟 ${f1(p)} + 내 콜 ${f1(c)}). 포커에서는 이 가격을 <b>팟 오즈</b> ${(p / c).toFixed(1)} : 1이라고도 말해요.${roundNote(c.toFixed(1), pc, x.need)}</div>
        ${beBar(x.e, x.need)}
        <div class="fm-formula">EV(콜) = ${P(x.e)}% × ${f1(p)}BB <span>이기면 얻음</span> − ${100 - P(x.e)}% × ${f1(c)}BB <span>지면 잃음</span> ≈ <b class="${ev >= 0 ? 'pos' : 'neg'}">${Math.abs(ev) < 0.05 ? '0' : (ev > 0 ? '+' : '') + f1(ev)}BB</b></div>
        <div class="fm-num">같은 콜을 여러 번 하면 한 번에 평균 이만큼 늘거나 줄어요.${x.rawCut ? ' 끝까지 갔을 때의 이길 확률로 셌어요. 남은 베팅까지 치면 조금 줄어요.' : x.R < 1 ? ` 이길 확률 ${P(x.e)}%는 남은 베팅 때문에 끝까지 다 챙기지 못하는 몫을 뺀 값이에요.` : ''} </div>` }]);
  }
  function filmHTML(x, mineQ, line, nextQ) {
    // 회의 #8-2(사용자: "숫자보다 씽킹 프로세스"): 장마다 큰 질문 → 생각 한 문장 → 그림, 숫자는 작은 꼬리표로만.
    // 장 이름표는 사고 과정 7단계(quiz.js STEPS)의 말을 그대로 쓴다. 문장 선택은 기존 값의 비교·정렬뿐이고 새 수식은 없다.
    const g = x.groups.filter(q => q.share >= 0.005), P = v => Math.round(v * 100), fr = [];
    const nm = q => q.name.replace(/\s*\(.*\)\s*$/, '');
    const frame = (step, q, think, fig, num) => fr.push({ name: step, html: `<div class="fm-q">${q}</div><div class="fm-think">${think}</div><div class="fm-fig">${fig}</div>${num ? `<div class="fm-num">${num}</div>` : ''}` });
    const rp = Math.max(1, P(x.rangePct)), acts = line ? line.split(/\s*→\s*/) : [];
    // 1. 상대 레인지: 행동 줄거리 → 칠 만한 패만 남김
    frame('상대 레인지', '상대는 왜 이렇게 쳤을까?',
      acts.length ? '이렇게 치는 건 아무 패나가 아니에요. 칠 만한 패만 남겨요.' : '아직 보여 준 게 없어요. 거의 어떤 패든 될 수 있어요.',
      `${acts.length ? `<div class="fm-acts">${acts.map((a, i) => `<span style="--i:${i}">${esc(a)}</span>`).join('<i>→</i>')}</div>` : ''}<div class="fm-bar"><div class="fm-range" style="--w:${rp}%">${g.map(q => `<span style="width:${q.share * 100}%;background:${GCOL[q.key]}"></span>`).join('')}</div></div>
       <div class="fm-ex">${g.slice().sort((a, b) => b.share - a.share).slice(0, 3).map(q => `<span><i style="background:${GCOL[q.key]}"></i>${esc(nm(q))}${q.examples.length ? ` <small>${esc(q.examples.slice(0, 2).join(' '))}</small>` : ''}</span>`).join('')}</div>`,
      `남은 패: 전체의 약 ${rp}%`);
    // 2. 내 핸드 위치: 이기는 그룹과 지는 그룹 (50% 선 기준 분류)
    const srt = g.slice().sort((a, b) => a.eq - b.eq), lose = srt.filter(q => q.eq < 0.5), win = srt.filter(q => q.eq >= 0.5);
    const think2 = lose.length && win.length ? `<b>${esc(nm(lose[0]))}</b>에는 지고, <b>${esc(nm(win[win.length - 1]))}</b>에는 이겨요.` : lose.length ? '이렇게 칠 만한 패 대부분에 <b>지고 있어요</b>.' : '이렇게 칠 만한 패 대부분을 <b>이기고 있어요</b>.';
    frame('내 핸드 위치', '그 패들한테 나는 이기고 있나?', think2,
      `<div class="fm-vs">${g.map((q, i) => `<div class="fm-vrow" style="--i:${i}"><i style="background:${GCOL[q.key]}"></i><div class="fm-vbar"><span class="${q.eq >= 0.5 ? 'w' : 'l'}" style="--w:${Math.abs(q.eq - 0.5) * 100}%"></span></div></div>`).join('')}<div class="fm-vlab"><span>내가 짐</span><span>내가 이김</span></div></div>`,
      `섞어 보면 약 ${P(x.eRaw)}% 이겨요`);
    // 3. 다음 계획 (실현률이 1보다 작을 때만)
    if (x.R < 1) frame('다음 계획', '끝까지 다 챙길 수 있을까?',
      x.ip ? '상대를 보고 나중에 정할 수 있어서 손해가 작아요. 조금만 깎아요.' : '내가 먼저 정해야 해서, 뒤에 베팅이 나오면 접게 되는 판이 생겨요. 조금 깎아요.',
      `<div class="fm-bar"><div class="fm-win cut" style="--w:${P(x.eRaw)}%;--lost:${x.eRaw > 0 ? Math.max(0, 100 * (1 - x.e / x.eRaw)).toFixed(1) : 0}%"><span class="fm-lost"></span></div></div>`,
      `약 ${P(x.eRaw)}% → 약 ${P(x.e)}%`);
    if (x.need) {
      // 4. 가격
      const nd = x.need;
      frame('가격', '콜해서 손해 보지 않으려면 최소 몇 % 이겨야 하지?',
        nd < 0.25 ? '팟에 비해 내 콜이 작아요. <b>가끔만 이겨도</b> 돼요.' : nd < 0.4 ? '내 콜이 꽤 커요. <b>제법 자주</b> 이겨야 해요.' : '팟에 비해 내 콜이 커요. <b>절반 가까이</b> 이겨야 해요.',
        `<div class="fm-bar price"><span class="fp-pot" style="width:${100 - nd * 100}%">팟</span><span class="fp-call" style="width:${nd * 100}%">내 콜</span></div>`,
        `${nOf(nd)}만 이기면 본전 · 가격은 먼저 세어 두고, 마지막에 승률과 비교해요`);
      // 5. 결론: 가장 큰 이유 하나 → 행동, 그리고 내 읽기와의 비교. 숫자는 한 줄로만
      const m = x.e - nd, mq = mineQ == null ? null : P(mineQ), bc = Math.round((x.eRaw != null ? x.eRaw : x.e) * 20) * 5;   // 읽기는 '끝까지 갔을 때 이길 확률'을 물었으므로 eRaw와 견준다
      const why = m > 0.05 ? (nd < 0.25 ? '값이 싸서' : '이기는 패가 많아서') : m < -0.05 ? (x.R < 1 && x.eRaw >= nd ? '끝까지 다 챙기지 못해서' : '지는 패가 많아서') : '이길 확률이 본전과 비슷해서';
      const act = m > 0.05 ? '<b class="pos">콜해 볼 만해요</b>' : m < -0.05 ? '<b class="neg">접는 게 칩을 아끼는 길이에요</b>' : '<b>아슬아슬해요</b>. 어느 쪽도 큰 실수는 아니에요';
      const mine = mq == null ? '' : mq < bc - 10 ? ' 나는 이길 확률을 이보다 <b>낮게</b> 봤어요.' : mq > bc + 10 ? ' 나는 이길 확률을 이보다 <b>높게</b> 봤어요.' : ' 내가 예상한 승률도 이와 비슷했어요.';   // 비교 폭은 요약(vsCalc)과 같은 ±10%p
      const chain = fr.map(f => f.name);
      frame('결론', '그래서, 콜할까?', `${why} → ${act}.${x.tailText ? ' ' + x.tailText : ''}${mine}`,
        `<div class="fm-chain">${chain.map((c, i) => `<span style="--i:${i}">${c}</span>`).join('<i>›</i>')}</div>${beBar(x.e, nd, mq)}`,
        `이길 확률 약 ${P(x.e)}% · 본전 ${P(nd)}%${mq == null ? '' : ` · ▲ 내 답 ${mq}%`}`);
    }
    if (fr.length < 2) return '';
    if (nextQ) fr[fr.length - 1].html += `<div class="fm-next">🪜 다음엔 이것도 물어봐요: <b>${nextQ}</b></div>`;
    return `<div class="film noterm" role="region" aria-roledescription="carousel" aria-label="생각의 순서 ${fr.length}장" tabindex="0">
      <div class="fm-stage" aria-live="off">${fr.map((f, i) => `<section class="fm-frame${i === 0 ? ' on' : ''}" role="group" aria-roledescription="slide" aria-label="${i + 1}/${fr.length} ${f.name}">${f.html}</section>`).join('')}</div>
      <div class="fm-foot"><div class="fm-dots">${fr.map((f, i) => `<i data-k="${i}" class="${i === 0 ? 'on' : ''}" title="${f.name}"><b></b><em>${f.name}</em></i>`).join('')}</div><span class="fm-hint">탭하면 멈춰요 · 옆으로 밀면 넘어가요</span></div></div>`;
  }
  function filmStart(root) {
    if (!root) return; root.querySelectorAll('.film').forEach(filmRun);
  }
  function filmRun(el) {
    if (el.dataset.run) return; el.dataset.run = '1';
    const fr = [...el.querySelectorAll('.fm-frame')], dots = [...el.querySelectorAll('.fm-dots i')], stage = el.querySelector('.fm-stage');
    const reduced = UI.reduced && UI.reduced();
    let k = 0, t = null, hold = false, hover = false, seen = true, hidden = false;
    const show = n => { k = (n + fr.length) % fr.length;
      fr.forEach((f, i) => { f.classList.toggle('on', i === k); if (i === k) { f.classList.remove('play'); void f.offsetWidth; f.classList.add('play'); } });
      dots.forEach((d, i) => { d.classList.toggle('on', i === k); d.classList.remove('run'); }); };
    const running = () => !reduced && !hold && !hover && seen && !hidden && el.isConnected;
    const sched = () => { clearTimeout(t); el.classList.toggle('paused', !running()); stage.setAttribute('aria-live', running() ? 'off' : 'polite');
      if (!running()) return; const d = dots[k]; const ms = k === fr.length - 1 ? FILM_LAST_MS : FILM_MS;
      if (d) { d.style.setProperty('--ms', ms + 'ms'); d.classList.remove('run'); void d.offsetWidth; d.classList.add('run'); }
      t = setTimeout(() => { if (!el.isConnected) return; show(k + 1); sched(); }, ms); };
    show(0); if (reduced) { el.classList.add('paused'); fr.forEach(f => f.classList.add('play')); }
    el.addEventListener('mouseenter', () => { hover = true; sched(); }); el.addEventListener('mouseleave', () => { hover = false; sched(); });
    el.addEventListener('focusin', () => { hover = true; sched(); }); el.addEventListener('focusout', () => { hover = false; sched(); });
    let x0 = null, moved = false;
    el.addEventListener('pointerdown', e => { x0 = e.clientX; moved = false; });
    el.addEventListener('pointerup', e => { if (x0 == null) return; const dx = e.clientX - x0; x0 = null;
      if (Math.abs(dx) > 30) { moved = true; hold = true; show(k + (dx < 0 ? 1 : -1)); sched(); } });
    el.addEventListener('click', e => { if (moved) { moved = false; return; } const d = e.target.closest('.fm-dots i');
      if (d) { hold = true; show(+d.dataset.k); } else hold = !hold; sched(); });
    el.addEventListener('keydown', e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); hold = !hold; sched(); }
      else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); hold = true; show(k + (e.key === 'ArrowRight' ? 1 : -1)); sched(); } });
    if ('IntersectionObserver' in window) new IntersectionObserver(es => { seen = es[0].intersectionRatio >= 0.5; sched(); }, { threshold: [0, 0.5, 1] }).observe(el);
    const vis = () => { if (!el.isConnected) { document.removeEventListener('visibilitychange', vis); return; } hidden = document.hidden; sched(); };
    document.addEventListener('visibilitychange', vis);
    sched();
  }
  // ---------- 회의 #14 제안 3: 풀이 세 문장 요약 ----------
  // 수식은 하나도 바꾸지 않는다. Sim.explainEquity의 값(e, eRaw, need)을 읽기만 한다.
  // <summary-core> tools/audit/23-summary-consistency.js가 이 구간을 그대로 떼어 검사한다. 바깥 이름은 nOf만 쓴다.
  // 회의 #20: 요약도 아래 식과 같은 1% 단위(전에는 요약 15%, 식 13%로 어긋났다). 95% 넘으면 말로.
  const sumFreq = p => (p >= 0.95 ? null : { p: Math.max(1, Math.round(p * 100)) });   // null = 거의 늘
  const freqKo = f => (!f ? '거의 늘' : `약 ${f.p}%`);
  const sumCat = m => (m > 0.05 ? 1 : m < -0.05 ? -1 : 0);   // 4단계 판정과 같은 ±0.05
  const VERDICT_KO = { 1: '콜해 볼 만한 가격', 0: '아슬아슬한 가격', '-1': '콜하기에는 비싼 가격' };
  const TAIL_KO = { mid: '다만 뒤에 벳이 더 나오면 접어야 할 때도 있어서 조금 더 아슬아슬해요.', bad: '다만 뒤에 벳이 더 나오면 접어야 할 때도 있어서 비싼 가격이에요.' };
  function summaryCore(x, rung, mineQ, open) {   // open: 적은 승률이 양 끝 보기(이하·이상)면 'lo'·'hi' — 그 너머도 같은 답으로 본다(채점 readHit과 같게)
    const need = x.need || 0, eRaw = x.eRaw != null ? x.eRaw : x.e, raw = rung < 2;   // 1~2칸 학습자: 이길 확률은 eRaw 하나만 보인다(B3)
    const shown = raw ? eRaw : x.e, v = sumCat(x.e - need), vs = sumCat(shown - need);   // 판정어는 지금처럼 e로(r2-A 4-a)
    const tail = raw && vs !== v ? (v === 0 ? 'mid' : 'bad') : '';   // cat(eRaw−need) ≠ cat(e−need)일 때만 꼬리 문장(r2-A 4-b). R ≤ 1이라 e는 불리한 쪽으로만 움직인다
    const pN = need ? nOf(need) : 0, wf = sumFreq(shown);
    const paren = false;   // % 표기라 괄호로 %를 덧붙일 일이 없다(회의 #16 후속 2)   // 판정이 아슬아슬이 아닌데 이길 횟수가 본전 구간 안으로 보이면 괄호 %(r2-A 4-c)
    const mq = mineQ == null ? null : Math.round(mineQ * 100), rc = Math.round(eRaw * 20) * 5;   // 읽기는 eRaw와 견준다(풀이 mineLine과 같은 rLo~rHi)
    const vsCalc = mq == null ? null : (open === 'lo' && rc <= mq) || (open === 'hi' && rc >= mq) ? 0 : mq < rc - 10 ? -1 : mq > rc + 10 ? 1 : 0;   // 읽기 보기가 20%p 간격이라 ±10%p 안은 '비슷'
    const vsNeed = mq == null || !need ? null : (mineQ - need > 0.10 + 1e-9 ? 1 : mineQ - need < -0.10 - 1e-9 ? -1 : 0);   // 일관성 판정과 같은 ±0.10   // 본전과 내 읽기의 비교 방향(r2-A 4-d)
    return { need, eRaw, shown, raw, v, vs, tail, word: VERDICT_KO[v], tailText: tail ? TAIL_KO[tail] : '', pN, wf, paren, vsCalc, vsNeed };
  }
  // </summary-core>
  const hasBatchim = w => { const c = String(w).replace(/<[^>]*>/g, '').replace(/[^가-힣A-Za-z0-9]+$/, '').slice(-1), k = c.charCodeAt(0) - 0xAC00; return k >= 0 && k <= 11171 ? k % 28 : 0; };
  const eul = w => (hasBatchim(w) ? '을' : '를');
  // 세 문장: ① 가격 ② 상대 패 ③ 그래서. 그다음 줄에 내가 예상한 승률, 그다음 줄에 이번 선택(jd = foldJudge의 결과)이 어땠는지.
  const cardsNow = S => { try { return Sim.cardsOf(S, G.hand, G.side); } catch (e) { return null; } };
  function summaryHTML(x, S, rung, mineQ, mineText, pick, open, choice, jd) {
    const c = summaryCore(x, rung, mineQ, open), P = v => Math.round(v * 100), line = opponentStory(S), pre = x.street === 'preflop';
    const rb = v => Math.round(v / (x.bb || 1) * 10) / 10, s1 = c.need ? `${n1(rb(x.call))}BB를 내면 팟은 ${n1(Math.round((rb(x.pot) + rb(x.call)) * 10) / 10)}BB가 돼요. <b>${c.pN}</b>만 이기면 본전이에요.` : '낼 칩이 없어서 가격은 공짜예요.';
    const top = x.groups.filter(q => q.share >= 0.005).sort((a, b) => b.share - a.share)[0], nm = top ? (GSHORT[top.key] || top.name) : '';
    let s2 = line ? `상대는 이렇게 쳤어요: ${esc(line)}.` : '상대는 아직 이렇다 할 행동을 하지 않았어요.';
    if (top) s2 += ` 이럴 때 가장 많이 들고 있을 패는 <b>${nm}</b>${hasBatchim(nm.replace(/\s*\(.*\)$/, '')) ? '이에요' : '예요'}(약 ${Math.max(1, P(top.share))}%).`;
    if (pick && !pick.skipped && pick.sel && pick.sel.length && !pre) { const ps = pick.sel.map(k => `'${GSHORT[k]}'`).join('·'); s2 += ` 나는 ${ps}${eul(ps)} 떠올렸어요.`; }
    const cut = x.R < 1 ? (c.raw ? '끝까지 가면 ' : '뒤에 나올 벳까지 치면 ') : '';
    let s3 = `그런 상대에게 내 패는 ${cut}<b>${freqKo(c.wf)}</b> 이겨요.`;
    if (c.need) {
      const cmp = c.vs > 0 ? '본전보다 높' : c.vs < 0 ? '본전보다 낮' : '본전과 비슷하', w = `<b class="${c.v > 0 ? 'pos' : c.v < 0 ? 'neg' : ''}">${c.word}</b>이에요.`;
      s3 += c.tail ? ` ${cmp}지만, 뒤에 벳이 더 나오면 접어야 할 때도 있어서 ${w}` : ` ${cmp}${c.vs ? '으니' : '니'} ${w}`;
    }
    if (pre && x.allin && c.need) { const wk = widthKo(cardsNow(S), c.need, x.rangePct, c.v); if (wk) s3 += ` <span class="ex-width">${wk}</span>`; }
    const s4 = c.vsCalc != null ? `<p>내가 예상한 승률(${esc(mineText)})은 앱의 계산${c.vsCalc > 0 ? '보다 <b>높았어요</b>' : c.vsCalc < 0 ? '보다 <b>낮았어요</b>' : '과 <b>비슷했어요</b>'}.</p>` : '';
    return `<section class="ex-sum" aria-label="세 줄 요약"><p><b class="ex-k">① 가격</b> ${s1}</p><p><b class="ex-k">② 상대 패</b> ${s2}</p><p><b class="ex-k">③ 그래서</b> ${s3}</p>${s4}${choiceKo(choice, jd)}</section>`;
  }
  // 본전 폭 한 문장(회의 #21, 3/3 합의). 앱이 읽은 상대 폭으로 낸 판정과 말이 엇갈리거나 경계가 둘 이상이면 쓰지 않는다.
  function widthKo(me, need, rangePct, v) {
    const w = Sim.breakevenWidth ? Sim.breakevenWidth(me, need) : null; if (!w || w.flips > 1) return '';
    if (w.p === null) return v > 0 ? '' : '이 패는 상대가 아무 패로나 올인해도 본전에 못 미쳐요.';
    if (rangePct != null && ((v > 0 && w.p > rangePct) || (v < 0 && w.p <= rangePct))) return '';
    if (w.p <= 0.05) return v < 0 ? '' : '아주 좋은 패로만 올인하는 상대에게도 콜할 만해요.';
    const n = Math.min(95, Math.max(5, Math.round(w.p * 20) * 5));
    return v < 0 ? `상대가 <b>상위 ${n}%보다 넓게</b> 올인하는 사람이라야 이득인 콜이에요.` : `상대가 <b>상위 ${n}%보다 넓게</b> 올인하면 이득인 콜이에요.`;
  }
  // 이번 선택이 어땠는지 한 줄(회의 #19): 접어서 손해 본 판인데 초록색 '콜해 볼 만한 가격'만 보여, 내 폴드가 어땠는지 알 수 없었다. 판정은 foldJudge 그대로
  function choiceKo(choice, jd) {
    if (!choice || !jd) return '';
    const l = jd.lossBB ? `${jd.lossBB}BB` : '';
    const t = jd.type === 'overFold' ? `이번 폴드는 <b class="neg">아까웠어요</b>. 콜했다면 한 번에 평균 ${l}를 더 얻는 자리예요.`
      : jd.type === 'overCall' ? `이번 콜은 <b class="neg">비쌌어요</b>. 같은 콜을 되풀이하면 한 번에 평균 ${l}를 잃어요.`
      : jd.type === 'ok' ? `이번 ${choice.act === 'fold' ? '폴드' : '콜'}는 <b class="pos">좋은 선택</b>이에요.`.replace('콜는', '콜은')
      : jd.type === 'close' ? '이번 자리는 콜도 폴드도 괜찮아요.'
      : jd.type === 'nojudge' ? '레이즈는 채점하지 않아요. 위 가격은 콜했을 때의 이야기예요.'
      : jd.type === 'icmHold' ? '상금까지 생각하면 폴드도 맞을 수 있는 자리라 채점하지 않아요.'
      : jd.type === 'bluffHold' ? '상대가 블러프를 얼마나 하느냐에 따라 답이 바뀌는 자리라 채점하지 않아요.' : '';
    return t ? `<p class="ex-choice">${t}</p>` : '';
  }
  // 풀이 단계 블록들. raw(1~2칸 학습자)면 이길 확률은 eRaw 하나만 쓰고 '남은 베팅' 단계는 빼며, 판정어만 e로 낸다(B3).
  function explainParts(x, S, mineQ, raw, brief) {   // brief: 직후 풀이. 요약 ②가 상대의 행동을 이미 말했으므로 되풀이하지 않는다(회의 #21)
    const line = opponentStory(S), g = x.groups.filter(q => q.share >= 0.005), P = v => Math.round(v * 100);
    const step = (t, body, cls) => `<div class="ex-step${cls ? ' ' + cls : ''}"><div class="ex-h">${t}</div>${body}</div>`, parts = {};
    parts.range = step('상대가 무슨 패일까', `<p>${line && brief ? `이렇게 칠 만한 패는 전체의 <b>${Math.max(1, P(x.rangePct))}%</b>쯤이에요.` : line ? `상대는 이렇게 쳤어요: <b>${esc(line)}</b>. 아무 패로나 이렇게 치지는 않아요. 이렇게 칠 만한 패는 전체의 <b>${Math.max(1, P(x.rangePct))}%</b>쯤이에요.` : '상대는 아직 이렇다 할 행동을 하지 않았어요. 지금은 거의 어떤 패든 들고 있을 수 있어요.'}</p>
      <div class="ex-bar">${g.map(q => `<span style="width:${q.share * 100}%;background:${GCOL[q.key]}" title="${q.name} ${P(q.share)}%"></span>`).join('')}</div>${line ? rangeFilm(x) : ''}`);
    // B4: 묶음 표는 가능성 % 한 열과 승률 막대만 (두 번째 % 열은 지웠다)
    parts.eq = step('그 패들을 상대로 나는 얼마나 이길까', `<table class="ex-t">${g.map(q => `<tr><td><i style="background:${GCOL[q.key]}"></i>${q.name}${q.examples.length ? ` <small class="muted">예: ${q.examples.slice(0, 3).join(', ')}</small>` : ''}</td><td>${P(q.share)}%</td><td><div class="ex-eq" title="이길 확률 약 ${P(q.eq)}%"><span style="width:${q.eq * 100}%"></span></div></td></tr>`).join('')}</table>
      <p class="small muted">%는 상대가 그 패일 가능성, 막대는 그때 내가 이길 확률이에요. 모두 합쳐 평균을 내면 나는 <b>${P(x.eRaw)}%</b>쯤 이겨요.</p>`);
    if (x.R < 1 && !raw) parts.real = step('그런데 그만큼을 다 챙기지는 못해요', `<p>뒤에 벳이 더 나오면, 이기고 있던 패도 접게 될 때가 있어요. ${x.ip ? '그래도 나는 상대가 하는 걸 보고 <b>나중에</b> 정해서 손해가 작은 편이에요' : '나는 상대보다 <b>먼저</b> 정해야 해서 이런 손해가 더 커요'}. 그래서 ${P(x.eRaw)}%에서 조금 깎아 <b>${P(x.e)}%</b>쯤으로 봐요.</p>`);
    if (x.need) {
      // 회의 #7 9: 본전(눈금) · 계산 구간(점선 상자) · 내 읽기(▲)를 같은 축에 — 색이 아니라 모양과 글자로 구분
      const c = summaryCore(x, raw ? 0 : 2, null), sh = c.shown, bc = r5(sh), bLo = Math.max(0, bc - 5), bHi = Math.min(100, bc + 5);
      const mq = mineQ == null ? null : P(mineQ), edge = mq == null ? '' : mq < 8 ? ' edge-l' : mq > 92 ? ' edge-r' : '';
      const xf = raw ? Object.assign({}, x, { e: c.eRaw, R: 1, rawCut: x.R < 1 }) : x;
      parts.price = step('그래서 이 가격에 콜해도 될까', `<div class="ex-cmp axis"><div class="ex-fill ${c.vs > 0 ? 'good' : c.vs < 0 ? 'bad' : 'mid'}" style="width:${sh * 100}%"></div><div class="ex-band" style="left:${bLo}%;width:${bHi - bLo}%" title="앱이 계산한 승률 ${bLo}~${bHi}%"></div><div class="ex-tick" style="left:${x.need * 100}%"><span>본전 ${P(x.need)}%</span></div>${mq == null ? '' : `<div class="ex-mine${edge}" style="left:${mq}%"><span>내 답 ${mq}%</span></div>`}</div>
      <div class="ex-legend"><span><i class="lg-tick"></i>본전 승률</span><span><i class="lg-band"></i>앱이 계산한 승률 ${bLo}~${bHi}%</span>${mq == null ? '' : '<span><i class="lg-mine"></i>내가 예상한 승률</span>'}</div>
      ${priceFilm(xf)}`);
    }
    parts.foot = `<p class="small muted ex-foot">상대의 실제 패는 보지 않고, 상대가 친 것만 보고 앱이 계산했어요. 틀릴 수 있어요.${x.street === 'flop' || x.street === 'turn' ? ' 플랍과 턴은 특히 오차가 커요.' : ''}</p>`;
    return parts;
  }
  // 풀이 카드 전체(내 카드 설명·② '이길 확률 풀이와 숫자'에서 쓴다). 순서: 상대 패 → 승률 → (남은 베팅) → 가격
  function explainCard(x, S, mineQ, film, nextQ) {
    const raw = ladderState().i < 2, p = explainParts(x, S, mineQ, raw);
    const xf = raw ? Object.assign({}, x, { e: x.eRaw != null ? x.eRaw : x.e, R: 1, tailText: summaryCore(x, 0, null).tailText }) : x;
    return '<div class="explain">' + (film ? filmHTML(xf, mineQ, opponentStory(S), nextQ) : '') + p.range + p.eq + (p.real || '') + (p.price || '') + p.foot + '</div>';
  }
  // 회의 #14 제안 3 — 결정 직후 풀이: 사다리 한 줄 → 세 문장 요약 → 지금 칸 상세(필름 하나) → 나머지는 접기
  function feedbackExplain(x, S, ld, mineQ, mineText, pick, open, choice, jd) {
    const raw = ld.i < 2, p = explainParts(x, S, mineQ, raw, true), pc = pick && !pick.skipped ? pickCompare(pick) : '';
    const xf = raw ? Object.assign({}, x, { e: x.eRaw != null ? x.eRaw : x.e, R: 1, tailText: summaryCore(x, 0, null).tailText }) : x;
    const all = [['range', '상대 패', p.range], ['pick', '내가 고른 묶음', pc], ['eq', '승률', p.eq], ['real', '뒤에 나올 벳', p.real], ['price', '가격', p.price]].filter(z => z[2]);
    const NOW = [['price'], ['range', 'eq'], [p.real ? 'real' : 'price'], []][ld.i] || [];
    const now = all.filter(z => NOW.includes(z[0])), rest = all.filter(z => !NOW.includes(z[0])), film = filmHTML(xf, mineQ, opponentStory(S), ld.next ? ld.next.q : null);
    const nowHTML = ld.i >= 3 ? '<p class="ex-r4">마지막 단계예요. ③에서 선택지를 하나씩 비교해 봐요.</p>' : now.map(z => z[2]).join('');
    return `<div class="explain ex-fb">${ladderLineShort(ld)}${summaryHTML(x, S, ld.i, mineQ, mineText, pick, open, choice, jd)}
      <div class="ex-now"><div class="ex-now-h">지금 연습하는 것 · ${ld.rung.name}</div>${nowHTML}</div>
      ${rest.length || film ? `<details class="ex-more"><summary>나머지 풀이 보기${rest.length ? ' · ' + rest.map(z => z[1]).join(' · ') : ''}${film ? ' · 생각의 순서' : ''}</summary>${rest.map(z => z[2]).join('')}${film}</details>` : ''}
      ${p.foot}</div>`;
  }
  // 내 카드에 마우스를 올리면(탭하면) 뜨는 설명. 내 차례에 아직 액션을 고르기 전에는 숫자 대신 세는 법만 보여 주고,
  // '추정 보기'를 누르면 풀이를 연다(힌트로 기록 — 그 결정은 읽기 기록에서 뺀다).
  function myCardsTip() {
    const S = G.S, h = G.hand; if (!S || !h) return '';
    const me = h.players[G.side].cards; if (!me) return '';
    const pre = S.board.length < 3, role = Sim.handRole(me, S.board);
    let html = `<div class="cardtip"><b>${E.handName(me)}</b>${pre ? '' : ` · 지금 <b>${E.describe(me.concat(S.board))}</b>`}`;
    if (pre) { const i = Sim.RANK169.indexOf(Sim.classOf(me)); html += i >= 0 ? `<p class="small">시작 패는 모두 169가지인데, 이 패는 <b>${i + 1}번째</b>예요(1번째가 가장 강해요). 아무 패나 든 상대에게 이길 확률로 줄 세웠어요.</p>` : ''; }
    else if (S.board.length < 5) html += role.outs ? `<p class="small">아직 완성은 아니지만 <b>${role.draws.join(', ')}</b>를 노릴 수 있어요. 완성시켜 주는 카드(아웃)는 <b>${role.outs}장</b>이에요: ${role.outCards.slice(0, 15).map(mini).join('')}<br>맞을 확률은 이렇게 어림해요. 카드를 한 장만 더 본다면 <b>아웃 × 2</b>, 두 장 다 본다면 <b>아웃 × 4</b> (%).</p>` : '<p class="small">스트레이트나 플러시를 노릴 만한 모양은 아니에요.</p>';
    else html += '<p class="small">카드는 다 깔렸어요. 지금 패가 그대로 최종 패예요.</p>';
    if (S.done) return html + '</div>';
    const aw = G.pass === 1 ? G.awaiting : null, myTurn = S.toAct === G.side;
    const L = aw ? aw.L : myTurn ? Sim.legal(S, G.side) : null;
    if (aw && !G.hints[aw.key]) return html + `<button class="tip-btn" data-hint="1">🔎 앱이 계산한 승률 보기</button><div class="small muted">상대가 친 걸 보고 차근차근 계산해 드려요. 미리 보면 이번 승률 예측은 기록에 넣지 않아요.</div></div>`;
    if (!L) return html + '<p class="small muted">지금은 상대 차례예요.</p></div>';
    try { html += explainCard(Sim.explainEquity(S, h, G.side, L), S); } catch (e) {}
    const opp = h.players[1 - G.side];
    if (G.pass > 1 && opp.cards) html += `<p class="small">참고로, 상대가 실제로 들고 있던 ${E.handName(opp.cards)}를 상대로는 ${pctI(Sim.eqVsOpp(S, h, G.side, S.board, 6000))}였어요. 결정하는 순간에는 알 수 없던 정보예요.</p>`;
    return html + '</div>';
  }
  // 진행 버튼을 보드 바로 아래에도 띄운다(패널이 길어도 잘리지 않게)
  const NEXT_IDS = ['#next-rand', '#go3', '#go2', '#cont', '#fb-go', '#q-go', '#q-ok', '#b-ok'];
  function syncNextBar() {
    const bar = $('#next-bar'); if (!bar) return;
    const t = NEXT_IDS.map(id => $('#panel ' + id)).find(Boolean);
    if (!t) { bar.hidden = true; bar.innerHTML = ''; return; }
    let b = bar.querySelector('button'); if (!b) { b = document.createElement('button'); bar.appendChild(b); b.addEventListener('click', () => { const x = NEXT_IDS.map(id => $('#panel ' + id)).find(Boolean); if (x && !x.disabled) x.click(); }); }
    b.className = 'pk-btn raise'; b.textContent = t.textContent; b.disabled = t.disabled; bar.hidden = false;
  }

  // ---------- pass 1: 액션 전에 잠그는 믿음 문항 ----------
  // 가격(계산, 정답 있음) → 내 읽기(정답 없음, 실제 상대 패로 보정만 기록) → 서사(정답 없음). research/judgment-math.md §10
  // 회의 #16 후속 2: 승률 읽기 보기는 '약 20 / 40 / 60 / 80%' 네 칸(양 끝은 열린 구간). 새 기록에는 bk: 'r20'과 열린 끝(open)을 같이 남긴다.
  //   예전 기록의 qIdx는 그때의 표로 읽어야 하므로 옛 표(OLD_*)를 남겨 둔다(좌석 D: 지금 표 길이로 읽으면 옛 0.60이 '열린 끝'으로 잘못 적중).
  const R20 = [{ t: '약 20% 이하', q: 0.20, open: 'lo' }, { t: '약 40%', q: 0.40 }, { t: '약 60%', q: 0.60 }, { t: '약 80% 이상', q: 0.80, open: 'hi' }];
  const BELIEF_BUCKETS = R20, PRE_BUCKETS = R20;
  const OLD_POST = [{ t: '10% 이하', q: 0.10 }, { t: '약 25%', q: 0.25 }, { t: '약 40%', q: 0.40 }, { t: '약 60%', q: 0.60 }, { t: '80% 이상', q: 0.80 }];
  const OLD_PRE = [{ t: '25% 이하', q: 0.25 }, { t: '약 35%', q: 0.35 }, { t: '약 45%', q: 0.45 }, { t: '약 55%', q: 0.55 }, { t: '70% 이상', q: 0.70 }];
  // 읽기의 열린 끝: 새 기록은 저장된 open, 예전 기록은 그때의 5칸 표 기준
  const readOpen = l => { const b = l.belief; if (b.bk === 'r20' || b.bk === 'n20') return b.open || null; const last = 4; return b.qIdx === 0 ? 'lo' : b.qIdx === last ? 'hi' : null; };
  const readText = b => b.qText || (b.bk === 'r20' ? R20 : OLD_POST)[b.qIdx].t;
  // 회의 #16 후속 3(사용자 "보기가 꼭 4개일 필요는 없지, 자유롭게"): 승률 읽기 보기를 이 자리의 본전에 맞춰 놓는다.
  //   c = 본전의 10 단위 어림(가격 문항 정답과 같음), 보기 = c ± 20의 배수 중 10~90%(4~5개, 간격 20%p, 양 끝 열린 구간).
  //   그래서 가운데 칸 'c'를 고르면 '본전과 비슷'(콜·폴드 경계), 위 칸은 콜, 아래 칸은 폴드가 곧바로 읽힌다 — 프리플랍처럼 승률이 30~65%에 몰린
  //   자리에서도 고정 20·40·60·80보다 본전 근처를 가른다(좌석 D의 해상도 우려에 대한 답). 점수(|q−e| ≤ 0.10, 열린 끝)는 그대로.
  const bucketsFor = (S, need) => {
    if (need == null) return S.street === 'preflop' ? PRE_BUCKETS : BELIEF_BUCKETS;
    const c = round10(need), v = []; for (let x = c % 20 === 0 ? 20 : 10; x <= 90; x += 20) v.push(x);
    return v.map((x, i) => ({ t: `약 ${x}%${i === 0 ? ' 이하' : i === v.length - 1 ? ' 이상' : ''}`, q: x / 100, open: i === 0 ? 'lo' : i === v.length - 1 ? 'hi' : null, mid: x === c }));
  };
  const beliefKey = S => S.street + '|' + (S.log || []).length + '|' + S.committed.join(',');
  function wantsBelief(S, L) {
    if (!(L.toCall > 0) || G.peeked || !G.hand.players[G.side].cards) return false;
    const allin = L.toCall >= S.stacks[G.side] || S.stacks[1 - G.side] === 0;
    if (S.street === 'river' || allin) return true;
    if (S.street === 'preflop') return false;
    return Object.keys(G.beliefs).length === 0;      // 플랍·턴은 핸드당 한 번만
  }
  function opponentStory(S) {
    const o = 1 - G.side, parts = []; let st = null;
    (S.log || []).forEach(e => { if (e.p !== o) return; const big = e.act === 'bet' || e.act === 'raise' || e.act === 'allin';
      parts.push((e.street !== st ? STREET_KO[e.street] + ' ' : '') + (big && e.to ? `${ACT_KO[e.act]} ${fmt(e.to)}` : ACT_KO[e.act])); st = e.street; });
    return parts.join(' → ');
  }
  // Claude와 같이 풀 때 읽는 상태(1인칭 정보만). ①에서는 상대 패·모델 승률·프로의 선택을 넣지 않는다.
  function setState(phase, L, belief) {
    const S = G.S, me = G.hand.players[G.side];
    const st = { handId: G.hand.id, pass: G.pass, phase, street: S.street, board: S.board.slice(), myCards: me.cards, myPos: me.pos, playersLeft: G.hand.playersLeft || 2,
      pot: L ? L.pot : null, toCall: L ? L.toCall : null, effBB: +(Math.min(S.stacks[0] + S.committed[0], S.stacks[1] + S.committed[1]) / S.bb).toFixed(1),
      opponentLine: opponentStory(S), need: phase === 'belief-open' || !L || !L.toCall ? null : +(L.toCall / (L.pot + L.toCall)).toFixed(3),
      lockedBelief: belief ? { priceAnswer: belief.price.options[belief.price.answer], priceCorrect: belief.price.ok, winChance: belief.q, pick: belief.pick && !belief.pick.skipped ? belief.pick.sel.map(k => GSHORT[k]) : null } : null };
    window.TRAINER_STATE = st;
    let el = $('#trainer-state'); if (!el) { const lg = $('#trainer-log'); if (lg) { el = document.createElement('pre'); el.id = 'trainer-state'; lg.parentNode.insertBefore(el, lg); } }
    if (el) el.textContent = 'STATE ' + JSON.stringify(st);
  }
  // ---------- 회의 #13: 상대 패 골라 보기 · 상대 모델이 보는 내 패 ----------
  // 고르는 대상은 풀이와 같은 묶음 타일(플랍·턴 5개, 리버 4개). 포스트플랍에서 벳·레이즈를 마주한 스트리트 첫 번에만 묻는다.
  // 화면에 점수는 내지 않는다(늘 같은 답만 눌러도 높게 나오는 지표라 사다리 승급에도 쓰지 않는다). 모델의 읽기는 내가 고르고 액션한 뒤에만 보여 준다.
  const GSHORT = { strong: '아주 강한 패', top: '탑 페어·오버페어', mid: '미들·바텀 페어', draw: '드로우', air: '에어', bigpair: '하이 포켓 페어', pair: '로우 포켓 페어', ace: 'Ax', broad: '브로드웨이 두 장', other: '페어도 A도 없는 평범한 패(K-7, 9-8 등)' };   // 회의 #17 F-20: '페어·A·브로드웨이 아닌 패'는 들고 있지 않은 것으로 설명해 어색했다
  const GSUB = { strong: '투페어 이상', top: '', mid: '', draw: '스트레이트·플러시', air: '아무것도 안 맞음' };
  const PICK_BIG = 0.25, PICK_RARE = 0.05, PICK_UP = 0.05, PICK_MIN = 30;
  const AGG_KO = a => a === 'bet' ? '벳' : a === 'call' ? '콜' : a === 'allin' ? '올인' : '레이즈';
  const RO = a => a === 'raise' || a === 'call' ? '로' : '으로';
  function wantsPick(S, L) {
    return G.pass === 1 && S.street !== 'preflop' && L.toCall > 0 && !G.peeked && !!G.hand.players[G.side].cards && !G.picks[S.street] && !!(S.rw && S.rw[1 - G.side]);
  }
  // 상대의 가장 최근 행동과 그 직전 레인지(G.rwHist는 기록 순번으로 저장해 되돌리기에도 어긋나지 않는다)
  function lastOppAct(S) {
    const o = 1 - G.side, log = S.log || [];
    for (let i = log.length - 1; i >= 0; i--) if (log[i].p === o) return { i, act: log[i].act, w: G.rwHist[o][i] || null };
    return { i: -1, act: 'bet', w: null };
  }
  function pickSpec(S) {
    const o = 1 - G.side, me = G.hand.players[G.side].cards, last = lastOppAct(S);
    const now = Sim.groupShares(S.rw[o], S.board, me), before = Sim.groupShares(last.w, S.board, me);
    const ex = Sim.groupExamples(last.w || S.rw[o], S.board, me, G.hand.id + S.street, 2);
    const tiles = now.map((g, i) => ({ key: g.key, share: +g.share.toFixed(3), from: +before[i].share.toFixed(3), ex: ex[g.key] || [] })).filter(t => t.ex.length);
    return { tiles, K: tiles.length, cap: Math.max(1, Math.min(3, tiles.length - 2)), act: last.act, street: S.street };
  }
  const capKo = n => ['', '한', '두', '세'][n] || n;
  function pickHTML(spec, num) {
    return `<div class="q think pickq"><div class="qt">${num ? num + '. ' : ''}이렇게 치는 상대, 어떤 패를 들고 있을 것 같나요? <span class="badge pro">정답 없음</span> <span class="badge">최대 ${spec.cap}개</span></div>
      <p class="small muted">${capKo(spec.cap)} 개까지 골라 보세요. 옆의 카드는 예시예요.</p>
      <div class="pickgrid">${spec.tiles.map(t => `<button type="button" class="pick-tile" data-g="${t.key}" aria-pressed="false"><i style="background:${GCOL[t.key]}"></i><span class="pt-n">${GSHORT[t.key]}${GSUB[t.key] ? `<small>${GSUB[t.key]}</small>` : ''}</span><span class="pt-ex" aria-label="예">${t.ex.map(h => `<span class="pt-h">${h.map(mini).join('')}</span>`).join('')}</span></button>`).join('')}</div>
      <button type="button" class="pick-skip" id="pick-skip" aria-pressed="false">잘 모르겠어요, 건너뛸게요</button></div>`;
  }
  // 타일 고르기 묶음. onChange(state)로 알린다. state = { sel:[keys], skipped }
  function bindPick(root, spec, onChange) {
    const sel = new Set(); let skipped = false;
    const paint = () => { root.querySelectorAll('.pick-tile').forEach(b => { const on = sel.has(b.dataset.g); b.classList.toggle('sel', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
      const sk = root.querySelector('#pick-skip'); if (sk) { sk.classList.toggle('sel', skipped); sk.setAttribute('aria-pressed', skipped ? 'true' : 'false'); }
      onChange({ sel: spec.tiles.map(t => t.key).filter(k => sel.has(k)), skipped }); };
    root.querySelectorAll('.pick-tile').forEach(b => b.addEventListener('click', () => {
      const k = b.dataset.g;
      if (sel.has(k)) sel.delete(k);
      else if (sel.size >= spec.cap) { UI.toast(`${capKo(spec.cap)} 개까지만 골라 보세요. 바꾸려면 고른 것을 다시 눌러 빼면 돼요`, { type: 'info', ms: 2200 }); return; }
      else { sel.add(k); skipped = false; }
      paint();
    }));
    const sk = root.querySelector('#pick-skip'); if (sk) sk.addEventListener('click', () => { skipped = !skipped; if (skipped) sel.clear(); paint(); });
    paint();
  }
  // 기록용 원자료: 고른 묶음 S, 보여 준 타일 수 K, 스트리트, 모델 몫. N = Σ_{g∈S} s_g − |S|/K (모델 기준, 화면에 내지 않음)
  function pickResult(spec, st) {
    const sh = {}, fr = {}; spec.tiles.forEach(t => { sh[t.key] = t.share; fr[t.key] = t.from; });
    const N = st.skipped || !st.sel.length ? null : +(st.sel.reduce((n, k) => n + sh[k], 0) - st.sel.length / spec.K).toFixed(3);
    return { street: spec.street, K: spec.K, cap: spec.cap, act: spec.act, sel: st.sel.slice(), skipped: !!st.skipped || !st.sel.length, shares: sh, from: fr, N };
  }
  // 되돌려 주는 말은 두 문장까지: 놓친 큰 묶음(모델 몫 25% 이상) · 골랐지만 드문 묶음(5% 미만, 이번 행동으로 늘었으면 말을 바꾼다) · 가장 늘어난 묶음
  function pickLines(pk) {
    const P = x => Math.round(x * 100), keys = Object.keys(pk.shares), S = new Set(pk.sel), d = k => pk.shares[k] - pk.from[k], act = AGG_KO(pk.act);
    const about = x => x < 0.01 ? '1%도 안 돼요' : `약 ${P(x)}%`;
    const up = keys.slice().sort((a, b) => d(b) - d(a))[0];
    const missed = keys.filter(k => !S.has(k) && pk.shares[k] >= PICK_BIG).sort((a, b) => pk.shares[b] - pk.shares[a])[0];
    const rare = keys.filter(k => S.has(k) && pk.shares[k] < PICK_RARE).sort((a, b) => pk.shares[a] - pk.shares[b])[0];
    const out = [];
    if (missed) out.push(`고르지 않은 <b>${GSHORT[missed]}</b>도 자주 나오는 패예요(약 ${P(pk.shares[missed])}%).`);
    if (rare) out.push(d(rare) >= 0.01 ? `고른 <b>${GSHORT[rare]}</b>는 이번 ${act}${RO(pk.act)} 늘긴 했지만 아직 드물어요(${P(pk.from[rare])}% → ${P(pk.shares[rare])}%).` : `고른 <b>${GSHORT[rare]}</b>는 이 자리에서 드물어요(${about(pk.shares[rare])}).`);
    if (!missed && !rare) out.push('고른 패가 앱의 계산에서도 자주 나오는 패예요.');
    if (out.length < 2 && up && d(up) >= PICK_UP) out.push(`이번 ${act} 뒤에 가장 많이 늘어난 패는 <b>${GSHORT[up]}</b>예요(${P(pk.from[up])}% → ${P(pk.shares[up])}%).`);
    return out.slice(0, 2);
  }
  function pickCompare(pk) {
    if (!pk || pk.skipped) return '';
    const S = new Set(pk.sel), keys = Object.keys(pk.shares);
    return `<div class="pick-cmp"><div class="pc-h">상대가 들고 있을 패 <span class="muted">· 앱의 계산</span></div>
      ${keys.map(k => `<div class="pc-row${S.has(k) ? ' sel' : ''}"><span class="pc-n"><i style="background:${GCOL[k]}"></i><span>${GSHORT[k]}</span></span><span class="pc-bar"><span style="width:${Math.round(pk.shares[k] * 100)}%;background:${GCOL[k]}"></span></span><b>${pk.shares[k] > 0 && pk.shares[k] < 0.01 ? '<1' : Math.round(pk.shares[k] * 100)}%</b><em>${S.has(k) ? '내가 고름' : ''}</em></div>`).join('')}
      ${pickLines(pk).map(t => `<p>${t}</p>`).join('')}
      <p class="small muted">점수를 매기는 게 아니에요. 상대가 친 것만 보고 앱이 계산한 비율이에요.</p></div>`;
  }
  // 믿음 화면이 안 뜨는 자리(플랍에서 이미 물은 뒤의 턴 벳 등)에서는 고르기만 따로 묻는다. 액션 고르기 앞의 별도 단계.
  // 회의 #14 제안 2(최소판): 좁은 화면(≤980px)에서는 믿음 문항을 한 칸씩. 위에 보드·내 패·가격·상대 행동을 담은 고정 띠(≤132px)를 둔다.
  //   띠는 패널 안에 따로 그린 정적 그림이라 #table의 id를 복제하지 않는다. 진행은 #b-ok 하나(자동 넘김 없음). 데스크톱은 그대로.
  const beliefStepped = () => !!(window.matchMedia && window.matchMedia('(max-width: 980px)').matches);
  function beliefStrip(S, L, names) {
    const me = G.hand.players[G.side], opp = opponentStory(S);
    return `<div class="bstrip"><div class="bs-cards"><span class="bs-board">${S.board.length ? S.board.map(mini).join('') : '<small>보드 카드 없음 · 프리플랍</small>'}</span><span class="bs-me"><small>내 패</small>${me.cards.map(mini).join('')}</span></div>
      <p class="bs-line">팟 ${fmt(L.pot)}${L.toCall ? ' <small>(상대 벳 포함)</small>' : ''} · 내 콜 ${fmt(L.toCall)}</p>
      <p class="bs-line bs-opp">상대: ${esc(opp) || '아직 아무것도 안 함'}</p>
      ${names.length > 1 ? `<ol class="bs-steps">${names.map((n, i) => `<li class="${i === 0 ? 'on' : ''}">${n}</li>`).join('')}</ol>` : ''}</div>`;
  }
  // 띠의 작은 내 카드도 누르면 같은 설명이 뜨게(회의 #19: '내 카드를 눌러 보세요'인데 눈앞의 카드는 반응이 없었다)
  const stripTip = () => { const el = $('#panel .bs-me'); if (el && window.Tips) Tips.set(el, myCardsTip); };
  // 좁은 화면에서 새 질문·풀이가 화면 밖 아래에 그려져 멈춘 것처럼 보이던 것(회의 #19). 끝나면 테이블로 돌려보낸다
  const phoneTop = sel => { if (!beliefStepped()) return; const e = $(sel); if (e && e.scrollIntoView) e.scrollIntoView({ block: 'start' }); };
  function pickUI(L, spec) {
    const S = G.S, me = G.hand.players[G.side], stepped = beliefStepped();
    return new Promise(resolve => {
      let st = { sel: [], skipped: false };
      setPanel(`<div class="quiz belief pickonly${stepped ? ' stepped' : ''}">${stepped ? beliefStrip(S, L, ['상대 패']) : ''}<h3>고르기 전에, 상대 패부터 떠올려 볼까요</h3>
        <p class="muted b-intro">내 패 <b>${E.handName(me.cards)}</b> · 지금 <b>${E.describe(me.cards.concat(S.board))}</b> · ${STREET_KO[S.street]}</p>
        <p class="small b-intro">상대는 이렇게 쳤어요: <b>${esc(opponentStory(S))}</b></p>
        ${pickHTML(spec, 0)}
        <div class="actions"><button class="pk-btn raise" id="b-ok" disabled>골랐어요, 액션 고르기 ▶</button></div></div>`);
      renderAll();
      if (stepped) { phoneTop('#panel'); stripTip(); }
      bindPick($('#panel'), spec, x => { st = x; const b = $('#b-ok'); if (b) { b.disabled = !(x.sel.length || x.skipped); b.textContent = x.skipped ? '건너뛰고 액션 고르기 ▶' : '골랐어요, 액션 고르기 ▶'; } syncNextBar(); });
      $('#b-ok').onclick = () => { if (stepped) { const t = $('#table'); if (t && t.scrollIntoView) t.scrollIntoView({ block: 'start' }); } resolve(pickResult(spec, st)); };
    });
  }
  function pickFbUI(pk, choice) {
    return new Promise(resolve => {
      const act = actLabel(choice.act, choice.to, choice.put);
      setPanel(`<div class="reveal fb"><h3>내가 고른 상대 패, 앱의 계산과 비교해 볼까요 <small class="muted">— 내 선택: ${act}</small></h3>${pickCompare(pk)}
        <div class="actions"><button class="pk-btn raise" id="fb-go">계속 ▶</button></div></div>`);
      phoneTop('#panel');
      $('#fb-go').addEventListener('click', () => { phoneTop('#table'); resolve(); }, { once: true });
    });
  }
  // 내 패 비추기: 벳·레이즈·콜 뒤에, 상대 모델이 그 행동에서 읽는 내 레인지와 그 안의 내 패 자리를 2~3초 보여 준다(탭하면 넘어감).
  //   체크 뒤와 변화가 작을 때(TV < 0.05)는 생략. "강해 보이니 블러프가 통한다" 같은 조언은 넣지 않는다.
  function mirrorSpec(S, p, wPrev, action) {
    const a = action.act; if (!(a === 'bet' || a === 'raise' || a === 'call' || a === 'allin')) return null;
    const cards = G.hand.players[p].cards; if (!cards) return null;
    let m; try { m = Sim.mirrorRead(S, p, wPrev, cards); } catch (e) { return null; }
    if (!m || m.tv < 0.05) return null;
    const P = x => Math.round(x * 100), who = a === 'call' ? '콜한' : a === 'bet' ? '벳한' : a === 'allin' ? '올인한' : '레이즈한';
    const rare = m.rho <= 0.1, tier = m.pi <= 0.25 ? 0 : m.pi >= 0.75 ? 2 : 1, TN = ['센 쪽', '가운데쯤', '약한 쪽'];
    let line = '', strip = false;
    if (rare) { if (G.mirRare) { if (m.up.d < PICK_UP) return null; } else { G.mirRare = true; line = '상대는 내가 이 패일 거라고는 잘 생각하지 못해요. 프로도 네댓 번에 한 번은 이런 패로 쳤어요.'; } }
    else if (m.draw) { const g = m.after.find(x => x.key === 'draw'); line = `내 패는 아직 완성 전인 <b>드로우</b>예요.${g ? ` 상대는 내가 드로우일 가능성을 ${P(g.share)}%쯤으로 봐요.` : ''}`; }
    else { strip = true; line = `상대가 보기에 내가 들고 있을 만한 패 중에서, 지금 내 패는 <b>${TN[tier]}</b>이에요.`; }
    const up = m.up.d >= PICK_UP ? m.up : null;
    let ex = []; if (up) { try { ex = (Sim.groupExamples(S.rw[p], S.board, null, G.hand.id + S.street + 'm', 3)[up.key] || []); } catch (e) {} }
    return { act: a, who, up, ex, strip, tier, line, rec: { tv: +m.tv.toFixed(3), pi: +m.pi.toFixed(3), rho: +m.rho.toFixed(3), group: m.group, up: up ? { key: up.key, from: +up.from.toFixed(3), to: +up.to.toFixed(3) } : null, rare, draw: m.draw } };
  }
  function mirrorUI(sp) {
    const P = x => Math.round(x * 100), tb = $('#table'); if (!tb) return Promise.resolve();
    return new Promise(resolve => {
      const el = document.createElement('div'); el.className = 'pk-mirror noterm' + (still() ? ' still' : ''); el.setAttribute('role', 'status');
      const ms = Math.max(2600, (sp.line ? 4200 : 3000) / Math.max(0.6, G.speed));
      el.style.setProperty('--ms', ms + 'ms');
      el.innerHTML = `<div class="mr-h">내 ${AGG_KO(sp.act)}${sp.act === 'raise' ? '를' : '을'} 본 상대는 이렇게 생각해요</div>
        <p class="mr-who">컴퓨터 상대 기준이에요. 사람은 다르게 볼 수 있어요.</p>
        ${sp.up ? `<div class="mr-up"><span class="mr-n"><i style="background:${GCOL[sp.up.key]}"></i>${GSHORT[sp.up.key]}</span><span class="mr-bar"><span class="mr-from" style="width:${P(sp.up.from)}%"></span><span class="mr-to" style="--w0:${P(sp.up.from)}%;--w:${P(sp.up.to)}%;background:${GCOL[sp.up.key]}"></span></span><b>${P(sp.up.from)}% → ${P(sp.up.to)}%</b></div><div class="mr-cap">상대가 전보다 더 의심하는 내 패${sp.ex.length ? ` · 예 <span class="mr-ex">${sp.ex.map(h => `<span class="pt-h">${h.map(mini).join('')}</span>`).join('')}</span>` : ''}</div>` : ''}
        ${sp.strip ? `<div class="mr-strip" data-t="${sp.tier}"><span>센 쪽</span><span>가운데</span><span>약한 쪽</span><em>내 패</em></div>` : ''}
        ${sp.line ? `<p>${sp.line}</p>` : ''}
        <div class="mr-foot"><span>탭하면 넘어가요</span></div><i class="mr-timer"></i>`;
      document.body.appendChild(el);
      // 탁자에서 지금 화면에 보이는 부분의 가운데에 띄운다(360px에서는 패널이 첫 화면 밖이라 탁자 위가 아니면 안 보인다)
      const r = tb.getBoundingClientRect(), vh = window.innerHeight, top = Math.max(r.top, 8), bot = Math.min(r.bottom, vh - 8), h = el.offsetHeight;
      el.style.left = Math.round(r.left + r.width / 2) + 'px';
      el.style.top = Math.round(Math.max(8, Math.min(vh - h - 8, top + (bot - top - h) * 0.42))) + 'px';
      const tk = G.token; let done = false;
      const fin = () => { if (done) return; done = true; clearTimeout(tm); clearInterval(iv); el.remove(); resolve(); };
      const tm = setTimeout(fin, ms), iv = setInterval(() => { if (tk !== G.token) fin(); }, 200);
      el.addEventListener('click', fin);
    });
  }
  function beliefUI(L) {
    const S = G.S, me = G.hand.players[G.side];
    const need = L.toCall / (L.pot + L.toCall), PX = priceParts(S, L);
    // 회의 #16 후속 2: 보기 = 10% 눈금의 어림값 4개. 정답은 본전에 가장 가까운 10의 배수 c, 나머지는 c에서 20%p 이상(c±20, c±40) 떨어뜨린다.
    //   흔한 실수 '콜 ÷ 지금 팟'의 어림값이 c+20 이상이면 오답 하나로 넣는다. 본전은 50%를 넘지 않으니 90%는 쓰지 않는다. 정답 자리는 해시로(회의 #11 P4a).
    const ci = round10(need), slip = round10(Math.min(0.99, L.toCall / Math.max(L.pot, 1)));
    const below = [ci - 20, ci - 40].filter(v => v >= 10), above = [ci + 20, ci + 40].filter(v => v <= 80);
    let nb = Math.min(E.hashStr(G.hand.id + S.street) % 4, below.length), na = 3 - nb; if (na > above.length) { na = above.length; nb = Math.min(below.length, 3 - na); }
    const up = above.slice(0, na); if (na && slip >= ci + 20 && slip <= 80 && !up.includes(slip) && up.slice(0, -1).every(v => Math.abs(v - slip) >= 20)) up[up.length - 1] = slip;   // 2차 확인: 실수 보기도 20%p 간격을 지킨다(60·70처럼 붙지 않게)
    const opts = below.slice(0, nb).reverse().concat([ci], up.sort((a, b) => a - b)), priceAns = nb, BK = bucketsFor(S, need);
    // 회의 #13: 2번 문항은 '상대 패 골라 보기' 타일로 바꿨다(전의 네 보기 서사 문항을 대체). 프리플랍 올인 화면에는 2번이 없다.
    const spec = wantsPick(S, L) ? pickSpec(S) : null, story = !!(spec && spec.K >= 3);
    // 회의 #11 P18: 예제 걷기 — 연속으로 맞히면 숫자 대입부터, 그다음 말 공식을 걷는다. 틀리면 다시 다 보여 준다.
    // 연속 정답은 새 형식(fmt 'ten')끼리만 센다 — 예전 형식에서 이어진 연속 기록으로 새 문항을 처음부터 풀이 없이 받지 않게(좌석 C)
    const PL = window.TRAINER_LOG.filter(l => l.belief && l.belief.price && l.belief.price.fmt === 'r10'); let streak = 0; while (streak < PL.length && PL[PL.length - 1 - streak].belief.price.ok) streak++;
    const scaffold = streak >= 6 ? 0 : streak >= 3 ? 1 : 2;
    // 회의 #14 제안 2: 칸 모드는 들어올 때 한 번 정한다(도중에 회전해도 유지). 칸 = 가격 → (상대 패) → 내 승률
    const stepped = beliefStepped(), steps = story ? ['price', 'pick', 'q'] : ['price', 'q'], SN = { price: '가격', pick: '상대 패', q: '내 승률' };
    setState('belief-open', L, null);
    return new Promise(resolve => {
      const ans = { price: -1, q: -1 }, t0 = Date.now(); let priceMs = null, pst = { sel: [], skipped: false }, cur = 0, toasted = false;
      const cell = (k, html) => `<div class="bstep${!stepped || k === steps[0] ? ' cur' : ''}" data-step="${k}">${html}</div>`;
      // 회의 #14 B10: 예제를 다 보여 주는 단계(scaffold 2)에서는 '5초' 표시를 숨긴다. 시간은 그대로 잰다.
      setPanel(`<div class="quiz belief${stepped ? ' stepped' : ''}" data-cur="1">${stepped ? beliefStrip(S, L, steps.map(k => SN[k])) : ''}<h3>고르기 전에 먼저 생각해 봐요</h3>
        <p class="muted b-intro">내 패 <b>${E.handName(me.cards)}</b>${S.board.length ? ` · 지금 <b>${E.describe(me.cards.concat(S.board))}</b>` : ''} · ${STREET_KO[S.street]}</p>
        <p class="small b-intro">상대는 이렇게 쳤어요: <b>${esc(opponentStory(S)) || '아직 아무것도 안 함'}</b></p>
        ${cell('price', `<div class="q"><div class="qt">1. 콜해서 손해 보지 않으려면, 승률이 최소 <span style="white-space:nowrap">몇 %는</span> 돼야 할까요?${scaffold === 2 ? '' : ' <span class="badge me">5초 계산</span> <span class="muted small" id="b-timer"></span>'}</div>
          <p class="small muted">한 판의 결과가 아니라, 같은 콜을 여러 번 했을 때의 기준이에요(본전 승률).</p>
          ${priceBar(L, PX)}
          ${priceSteps(PX, scaffold)}
          <div class="optgrid c2">${opts.map((k, j) => `<button class="opt" data-q="price" data-o="${j}"><span>${j + 1}</span>약 ${k}%</button>`).join('')}</div></div>`)}
        ${story ? cell('pick', pickHTML(spec, 2)) : ''}
        ${cell('q', `<div class="q think"><div class="qt">${story ? 3 : 2}. ${S.board.length === 5 ? '지금 콜하면, 이길 확률은' : '콜하고 끝까지 가면, 이길 확률은'} 몇 %쯤일까요? <span class="badge pro">어림이면 충분해요</span></div>
          <p class="small muted">상대가 들고 있을 만한 패를 떠올리고, 그 패들에 내가 얼마나 이길지 예상해 보세요. 고른 뒤에 앱의 계산과 비교해 드려요. 막막하면 내 카드를 눌러 보세요.</p>
          <div class="optgrid c2">${BK.map((b, j) => `<button class="opt" data-q="q" data-o="${j}"><span>${j + 1}</span>${b.t}</button>`).join('')}</div></div>`)}
        <div class="actions"><button class="pk-btn raise" id="b-ok" disabled>${stepped ? `다음: ${SN[steps[1]]} ▶` : '액션 고르기 ▶'}</button></div></div>`);
      renderAll();
      const panelTop = () => { const p = $('#panel'); if (p && p.scrollIntoView) p.scrollIntoView({ block: 'start' }); };
      if (stepped) { panelTop(); stripTip(); }
      const tk = G.token;
      const timer = setInterval(() => { const el = $('#b-timer'); if (tk !== G.token || !el) { clearInterval(timer); return; } if (priceMs != null) return; const s = (Date.now() - t0) / 1000; el.textContent = s <= 5 ? `${Math.ceil(5 - s)}초` : '시간 초과(계속 답할 수 있음)'; }, 250);
      $('#panel').querySelectorAll('.opt').forEach(b => b.addEventListener('click', () => {
        const k = b.dataset.q; ans[k] = +b.dataset.o; if (k === 'price' && priceMs == null) priceMs = Date.now() - t0;
        $('#panel').querySelectorAll(`.opt[data-q="${k}"]`).forEach(x => x.classList.toggle('sel', x === b));
        okState();
      }));
      const done = k => (k === 'price' ? ans.price >= 0 : k === 'q' ? ans.q >= 0 : !!(pst.sel.length || pst.skipped));
      // 칸 모드: 지금 칸을 답하기 전에는 #b-ok를 끈다(smoke가 문항을 건너뛰지 않게, r2-C §1.3 조건 1)
      const okState = () => { const b = $('#b-ok'); if (b) b.disabled = stepped ? !steps.slice(0, cur + 1).every(done) : ans.price < 0 || ans.q < 0 || (story && !(pst.sel.length || pst.skipped)); syncNextBar(); };
      if (story) bindPick($('#panel'), spec, x => { pst = x; okState(); });
      const priceToast = () => { toasted = true; const ok = ans.price === priceAns, calc = `${PX.call} / ${PX.total} ≈ ${pc100(need)}%${roundNote(PX.call, PX.total, need)}`;
        UI.toast(ok ? `✅ 맞아요. ${calc}.` : opts[ans.price] === slip && slip !== ci ? `❌ 지금 팟 ${PX.pot}BB가 아니라 콜한 뒤 팟 ${PX.total}BB로 나눠요. ${calc}, 정답은 '약 ${ci}%'예요.` : `❌ 정답은 '약 ${ci}%'예요. ${calc}.`, { type: ok ? 'good' : 'bad', ms: 3600 }); };
      const go = n => {   // 칸 n으로: 지금 칸만 보이고(나머지는 display:none), 점과 버튼 문구를 바꾼다
        cur = n; const root = $('#panel .belief'); if (!root) return; root.dataset.cur = String(n + 1);
        root.querySelectorAll('.bstep').forEach(el => el.classList.toggle('cur', el.dataset.step === steps[n]));
        root.querySelectorAll('.bs-steps li').forEach((li, i) => { li.classList.toggle('on', i === n); li.classList.toggle('done', i < n); });
        const b = $('#b-ok'); if (b) b.textContent = n < steps.length - 1 ? `다음: ${SN[steps[n + 1]]} ▶` : '액션 고르기 ▶';
        okState(); panelTop();
      };
      $('#b-ok').onclick = () => {
        if (stepped && cur < steps.length - 1) { if (!done(steps[cur])) return; if (steps[cur] === 'price') priceToast(); go(cur + 1); return; }   // 가격은 1칸 끝에서 바로 답을 알려 준다
        clearInterval(timer);
        const ok = ans.price === priceAns;
        if (!toasted) priceToast();
        if (stepped) { const t = $('#table'); if (t && t.scrollIntoView) t.scrollIntoView({ block: 'start' }); }
        resolve({ price: { fmt: 'r10', options: opts.map(k => `약 ${k}%`), answer: ans.price, correct: priceAns, ok, ms: priceMs, inTime: priceMs != null && priceMs <= 5000, scaffold }, q: BK[ans.q].q, qText: BK[ans.q].t, qIdx: ans.q, bk: 'n20', open: BK[ans.q].open || null, pick: story ? pickResult(spec, pst) : null, need: +need.toFixed(3) });
      };
    });
  }
  // ---------- pass 1: decision UI ----------
  // 액션 직후 풀이: 내 읽기 · 추정 · 본전 기준을 나란히 놓고 4단계로 설명한다
  function feedbackUI(L, choice, belief, key, pick) {
    const S = G.S, h = G.hand;
    return new Promise(resolve => {
      let x; try { x = Sim.explainEquity(S, h, G.side, L); } catch (e) { resolve(); return; }
      const act = actLabel(choice.act, choice.to, choice.put);
      const ld = ladderState();
      // 회의 #14 제안 3: 사다리 한 줄 → 세 문장 요약 → 지금 칸 상세와 필름 하나 → 나머지는 접기(B1·B2 지움). 힌트를 본 결정은 내 읽기를 견주지 않는다
      const mineQ = belief && !G.hints[key] ? belief.q : null;
      setPanel(`<div class="reveal fb"><h3>방금 결정, 같이 볼까요 <small class="muted">— 내 선택: ${act}</small></h3>
        ${feedbackExplain(x, S, ld, mineQ, belief ? belief.qText : '', pick, belief ? belief.open : null, choice, foldJudge(choice, L))}
        <div class="actions"><button class="pk-btn raise" id="fb-go">계속 ▶</button></div></div>`);
      phoneTop('#panel');
      if (pick) pick.shown = true;
      filmStart($('#panel .ex-now'));   // 한 화면에 도는 필름은 지금 칸의 것 하나. 접힌 필름은 처음 열 때 시작한다
      const more = $('#panel .ex-more'); if (more) more.addEventListener('toggle', () => { if (more.open) filmStart(more); });
      $('#fb-go').addEventListener('click', () => { phoneTop('#table'); resolve(); }, { once: true });
    });
  }
  // 회의 #16: 자리 문장은 지금 스트리트의 순서와 남은 베팅으로 정한다(전에는 포스트플랍 순서만 봐서 프리플랍 BB를 '먼저 정하는 자리'라고 했다)
  function posLine(S, L) {
    if (!L.canRaise && L.toCall) return '남은 베팅이 없어서 자리는 상관없어요. 콜하면 카드만 끝까지 펼쳐져요';
    const ip = Sim.isIP(S, G.side);
    if (S.street === 'preflop') { const first = G.side === S.preFirst;   // 회의 #20: 프리플랍과 플랍 뒤의 차례가 같으면 한 번만 말한다
      return first === !ip ? (ip ? '프리플랍부터 리버까지 상대를 보고 나중에 정하는 유리한 자리' : '프리플랍부터 리버까지 상대보다 먼저 정해야 하는 불리한 자리')
        : ip ? '프리플랍은 먼저 정하지만, 플랍부터는 상대를 보고 나중에 정하는 유리한 자리' : '프리플랍은 상대 다음에 정하지만, 플랍부터는 먼저 정해야 하는 자리'; }
    return ip ? '상대가 하는 걸 보고 나중에 정하는 유리한 자리' : '상대보다 먼저 정해야 하는 불리한 자리';
  }
  function decideUI(L) {
    const S = G.S, me = G.hand.players[G.side];
    return new Promise(resolve => {
      const canUndo = G.history.length > 1;
      // 회의 #17 F-22: 앞 화면(가격 문항 등)의 토스트가 결정 버튼·안내를 덮지 않게 지운다(결정 화면에서는 CSS로 클릭도 통과시킨다)
      if (UI.clearToast) UI.clearToast(); else document.querySelectorAll('.pk-toast').forEach(t => t.remove());
      setPanel(`<div class="decide"><h3>내 차례예요 · ${STREET_KO[S.street]}${S.branched ? '' : ''}</h3>
        <p class="muted">내 패 <b>${E.handName(me.cards)}</b>${S.board.length ? ` · 지금 <b>${E.describe(me.cards.concat(S.board))}</b>` : ''} · ${posLine(S, L)}</p>
        ${opponentStory(S) ? `<p class="small">상대는 이렇게 쳤어요: <b>${esc(opponentStory(S))}</b></p>` : ''}
        ${window.BoardRead ? BoardRead.askHTML(flopRead(S, G.side)) : ''}
        ${!L.toCall && S.street !== 'preflop' && L.canRaise && ladderState().i >= 3 ? '<p class="small ld-ask">벳하기 전에 한 가지만요. 더 약한 패가 <b>콜</b>해 줄까요, 더 좋은 패가 <b>폴드</b>해 줄까요? 둘 다 아니면 체크가 기본이에요.</p>' : ''}
        ${L.excess > 0 ? `<p class="small muted">상대 벳 중 내 스택을 넘는 <b>${fmt(L.excess)}</b>는 상대가 돌려받아요. 그래서 팟에서 뺐어요.</p>` : ''}
        <div class="facts"><div>팟 <small>${L.excess > 0 ? '(내가 맞설 수 있는 만큼)' : L.toCall ? '(상대 벳 포함)' : ''}</small><b>${amt2(L.pot)}</b></div>${L.toCall ? `<div>내가 낼 콜<b>${amt2(L.toCall)}</b></div><div>본전 승률<b>${nOf(L.toCall / (L.pot + L.toCall))} <small class="chips">보다 자주 이기면 이득</small></b></div>` : ''}<div>남은 스택<b>나 ${fmt(S.stacks[G.side])} <small class="chips">상대 ${fmt(S.stacks[G.S.opp])}</small></b></div></div>
        <div class="actions mainacts">
          <div class="facts-mini">팟 <b>${fmt(L.pot)}</b>${L.toCall ? ` · 콜 <b>${fmt(L.toCall)}</b> · 본전 승률 <b>${nOf(L.toCall / (L.pot + L.toCall))}</b>` : ''}${window.BoardRead ? BoardRead.miniHTML(flopRead(S, G.side)) : ''}</div>
          ${L.toCall ? '<button class="pk-btn fold" data-act="fold">폴드</button>' : ''}
          <button class="pk-btn call" data-act="${L.canCheck ? 'check' : 'call'}">${L.canCheck ? '체크' : (L.toCall >= S.stacks[G.side] ? '올인 콜 ' : '콜 ') + fmt(L.toCall)}</button>
          ${L.canRaise && L.minTo < L.maxTo ? `<button class="pk-btn raise" data-act="raise">${L.maxC > 0 ? '레이즈' : '벳'} <span id="raise-amt">${fmt(L.minTo)}</span></button>` : ''}
          ${L.canRaise ? `<button class="pk-btn allin" data-act="allin">올인 ${fmt(L.maxTo)}</button>` : ''}
        </div>
        ${L.toCall > 0 && (L.toCall >= S.stacks[G.side] || S.stacks[G.S.opp] === 0) && S.street !== 'river' ? `<p class="small allin-note">${L.toCall >= S.stacks[G.side] ? '콜하면 내 칩이 모두 들어가요(올인 콜).' : '상대는 올인이에요.'} 더 베팅할 칩이 없어서, 콜하면 남은 카드를 모두 열고 바로 쇼다운해요.</p>` : ''}
        ${L.canRaise && L.minTo < L.maxTo ? `<div class="small muted sizer-label">${L.maxC > 0 ? '레이즈' : '벳'} 금액은 아래에서 골라요.</div>` : ''}
        <div id="sizer"></div>
        ${canUndo ? '<div class="actions"><button class="pk-btn" data-act="undo">↶ 되돌리기</button></div>' : ''}</div>`);
      renderAll();
      // 회의 #17 F-14(V3 시제품): 좁은 화면에서는 내 카드가 고정 액션 막대 바로 위에 오게(가격 요약은 막대 안에 있다)
      if (beliefStepped()) { const mySeat = seatEl(G.side); if (mySeat && mySeat.scrollIntoView) mySeat.scrollIntoView({ block: 'end' }); }
      let sel = null, drag = null;
      const myC = S.committed[G.side];
      if (L.canRaise && L.minTo < L.maxTo) {
        sel = UI.chipSelector($('#sizer'), { min: L.minTo, max: L.maxTo, step: 1, value: L.minTo, onChange: v => { const e = $('#raise-amt'); if (e) e.textContent = fmt(v); if (drag) drag.setValue(v - myC); } });
        sel.setPot(L.pot + L.toCall, L.maxC);   // 레이즈 크기 = 상대 벳 + 콜한 뒤 팟 × 비율(③의 optionsAt과 같은 식)
      }
      if (UI.dragBet && S.stacks[G.side] > 0 && L.canRaise) {   // 회의 #16: 더 걸 수 없으면(상대 올인·내 올인 콜) 칩 쌓기 판을 내지 않는다
        drag = UI.dragBet(seatEl(G.side), { min: Math.max(0, L.minTo - myC), max: S.stacks[G.side], toCall: L.toCall, pot: L.pot, step: 1,
          onChange: v => { if (sel && v + myC >= L.minTo) sel.setValue(v + myC); },
          onCommit: (v, info) => {
            const to = myC + v;
            let act;
            if (L.toCall > 0 && v >= L.toCall && (v === L.toCall || L.toCall >= S.stacks[G.side] || !L.canRaise)) act = 'call';
            else if (v >= S.stacks[G.side] || (info && info.allin)) act = 'allin';
            else if (L.toCall > 0 && v === L.toCall) act = 'call';
            else if (v === 0 && L.canCheck) act = 'check';
            else if (L.canRaise && to >= L.minTo) act = L.maxC > 0 ? 'raise' : 'bet';
            else { UI.toast(L.toCall > 0 && v < L.toCall ? `콜하려면 ${fmt(L.toCall)}가 필요해요` : `최소 ${L.maxC > 0 ? '레이즈' : '벳'}은 ${fmt(L.minTo)}까지예요 (지금 ${fmt(to)})`, { type: 'bad' }); return false; }
            // show the pushed chips until the action is applied
            const bet = seatEl(G.side).querySelector('.pk-bet'); bet.innerHTML = ''; bet.appendChild(UI.chipStackEl(act === 'allin' ? myC + S.stacks[G.side] : to, { salt: 'bet' + G.side, maxCols: 4, cap: 22 }));
            seatEl(G.side).querySelector('.pk-stackval').textContent = fmt(S.stacks[G.side] - (act === 'allin' ? S.stacks[G.side] : v));
            G.skipAnim = true;
            done({ act, to: act === 'allin' ? L.maxTo : act === 'call' ? L.maxC : to, dragged: true });
          } });
      }
      if (beliefStepped()) requestAnimationFrame(() => { const el = seatEl(G.side); if (el && el.scrollIntoView && $('#panel .decide')) el.scrollIntoView({ block: 'end' }); });   // 칩 쌓기 판이 끼어들면 내 카드가 막대 뒤로 밀려서 한 번 더 맞춘다(회의 #18)
      seatEl(G.side).classList.add('acting');
      const done = r => { G.cleanup = null; if (sel) sel.destroy(); if (drag) drag.destroy(); if (!r.dragged) G.skipAnim = false; seatEl(G.side).classList.remove('acting'); document.removeEventListener('keydown', key); resolve(r); };
      G.cleanup = () => { if (sel) sel.destroy(); if (drag) drag.destroy(); seatEl(G.side).classList.remove('acting'); document.removeEventListener('keydown', key); };
      const key = e => { if ((e.metaKey || e.ctrlKey) && e.key === 'z' && canUndo) { e.preventDefault(); done({ undo: true }); } };
      document.addEventListener('keydown', key);
      $('#panel').querySelectorAll('[data-act]').forEach(b => b.addEventListener('click', () => {
        let act = b.dataset.act, to = 0;
        if (act === 'undo') return done({ undo: true });
        let put = null; if (act === 'call') { to = L.maxC; put = L.toCall; }
        if (act === 'raise') { to = sel ? sel.getValue() : L.minTo; act = to >= L.maxTo ? 'allin' : L.maxC > 0 ? 'raise' : 'bet'; }
        if (act === 'allin') to = L.maxTo;
        done(put != null ? { act, to, put } : { act, to });
      }));
    });
  }
  function quizUI(quiz, choice) {
    return new Promise(resolve => {
      const ans = quiz.map(() => -1);
      setPanel(`<div class="quiz"><h3>${quiz.length > 1 ? `${quiz.length}가지만 더 물어볼게요` : '하나만 더 물어볼게요'} <small class="muted">— 내 선택: ${actLabel(choice.act, choice.to, choice.put)}</small></h3>
        ${quiz.some(q => q.calc) ? '<p class="small muted">계산 문제는 답을 바로 알려 드려요. 나머지는 ②에서 같이 봐요.</p>' : '<p class="small muted">답은 ②에서 프로의 생각과 같이 봐요.</p>'}
        ${quiz.map((q, i) => `<div class="q${q.thinking ? ' think' : ''}"><div class="qt">${i + 1}. ${q.q}${q.calc ? ' <span class="badge me">계산</span>' : ''}${q.thinking ? ' <span class="badge pro">사고 과정</span>' : ''}</div>
          ${q.numeric ? `<label class="numin">✍️ 직접 계산한 값 <input type="number" step="any" inputmode="decimal" data-num="${i}" placeholder="${q.numeric.unit === '%' ? '예: 33' : q.numeric.unit === 'BB' ? '예: -1.5' : '숫자'}"> <span>${q.numeric.unit || ''}</span> <small class="muted">(선택 · 아래에서 맞는 계산 과정도 고르세요)</small></label>` : ''}
          ${q.options.map((o, j) => `<button class="opt" data-q="${i}" data-o="${j}"><span>${j + 1}</span>${o}</button>`).join('')}</div>`).join('')}
        <div class="actions"><button class="pk-btn" id="q-back">← 액션 다시 고르기</button><button class="pk-btn raise" id="q-ok" disabled>답 확인 ▶</button></div></div>`);
      $('#panel').querySelectorAll('.opt').forEach(b => b.addEventListener('click', () => {
        const i = +b.dataset.q; ans[i] = +b.dataset.o;
        $('#panel').querySelectorAll(`.opt[data-q="${i}"]`).forEach(x => x.classList.toggle('sel', x === b));
        $('#q-ok').disabled = ans.some(a => a < 0);
      }));
      phoneTop('#panel');
      const key = e => { const n = +e.key; if (n >= 1 && n <= 3) { const i = ans.findIndex(a => a < 0); if (i >= 0) $('#panel').querySelector(`.opt[data-q="${i}"][data-o="${n - 1}"]`).click(); } };
      document.addEventListener('keydown', key);
      const done = r => { document.removeEventListener('keydown', key); phoneTop('#table'); resolve(r); };
      $('#q-back').onclick = () => done({ back: true });
      $('#q-ok').onclick = () => {
        const nums = quiz.map((q, i) => { const el = $(`#panel [data-num="${i}"]`); return el && el.value !== '' ? +el.value : null; });
        const ci = quiz.findIndex(q => q.calc);
        if (ci < 0) return done({ answers: ans.slice(), nums });
        // 계산 문항은 즉시 피드백 (회의 #2: 판단 문항은 ②에서, 계산은 바로)
        const q = quiz[ci], ok = ans[ci] === q.answer;
        const box = document.createElement('div'); box.className = 'calc-fb ' + (ok ? 'good' : 'bad');
        const myWhy = !ok && q.optWhy ? q.optWhy[ans[ci]] : '';
        box.innerHTML = `<b>${ok ? '✅ 맞아요' : '❌ 아쉬워요'}</b> — 정답: ${q.options[q.answer]}${myWhy ? `<br><span class="small">내가 고른 보기는: ${myWhy}</span>` : ''}<br><span class="small">${q.explain}</span><div class="actions"><button class="pk-btn raise" id="q-go">확인하고 진행 ▶</button></div>`;
        $('#q-ok').closest('.actions').replaceWith(box);
        $('#q-go').onclick = () => done({ answers: ans.slice(), nums });
      };
    });
  }
  // ---------- fold basis ----------
  function foldTimeline() {
    const S = G.S, h = G.hand, me = G.side;
    const start = Sim.create(h, me), invested0 = h.players[me].stack - start.stacks[me];
    const rows = []; let inv = invested0, info = [], street = 'preflop', shown = 0;
    const boardAt = st => ({ preflop: 0, flop: 3, turn: 4, river: 5 })[st];
    S.log.forEach(e => {
      // 회의 #17 F-13·F-20: 내 콜은 위쪽(②의 '내 선택')과 같이 '더 낸 몫(put)'으로, 보드는 카드 기호로
      if (e.street !== street) { street = e.street; const n = boardAt(street); info.push(`${STREET_KO[street]} ${S.runBoard.slice(shown, n).map(mini).join('')}`); shown = n; }
      if (e.p === me) { rows.push({ street: e.street, act: e.act, to: e.to, put: e.put, before: inv, info: info.slice() }); inv += e.put || 0; info = []; }
      else info.push(esc(`상대 ${actLabel(e.act, e.put ? e.to : 0, e.put)}`));
    });
    if (S.street !== street) info.push(`${STREET_KO[S.street]} ${S.board.slice(shown).map(mini).join('')}`);
    rows.push({ street: S.street, act: 'fold', before: inv, info, now: true });
    return { rows, total: inv, invested0 };
  }
  function foldBlock(actual) {
    const fb = actual.foldBasis, T = foldTimeline();
    const table = `<table class="tbl"><tr><th>내 결정</th><th>그때까지 낸 칩</th><th>그 전에 새로 알게 된 것</th></tr>${T.rows.map(r => `<tr class="${r.now ? 'best' : ''}"><td>${STREET_KO[r.street]} · ${r.now ? '<b>폴드</b>' : actLabel(r.act, r.to, r.put)}</td><td>${fmt(r.before)}${r.now || !(T.total - r.before > 0) ? '' : `<br><small class="muted">여기서 접었다면 ${fmt(T.total - r.before)}를 아꼈어요</small>`}</td><td class="small">${r.info.length ? r.info.join(' → ') : '<span class="muted">—</span>'}</td></tr>`).join('')}</table>`;
    return `<div class="foldbox"><h4>🧭 왜 여기서 접었을까요</h4>
      ${fb ? `<p><b>마음을 바꾼 순간</b><br>${esc(fb.trigger)}</p><p><b>왜 지금 접었나</b><br>${esc(fb.whyNow)}</p><details class="more"><summary>왜 더 일찍 접지 않았을까요</summary><p>${esc(fb.whyNotEarlier)}</p>${fb.watchFor ? `<p class="small"><b>다음에 볼 것</b><br>${esc(fb.watchFor)}</p>` : ''}</details>` : '<p class="small muted">이 판에는 접은 이유를 적어 둔 설명이 아직 없어요. 아래 표를 보면서 어떤 정보가 마음을 굳히게 했을지 짚어 보세요.</p>'}
      <h5>언제 접을까 — 일찍 접으면 덜 잃지만, 접을 이유는 뒤로 갈수록 뚜렷해져요</h5>${table}
      <p class="small muted">이미 낸 ${fmt(T.total)}는 돌아오지 않아요. 아깝다고 따라가지 말고, 지금 더 낼 칩이 그만한 값을 하는지만 봐요.</p></div>`;
  }
  function quizReview(entry) {
    if (!entry || !entry.quiz) return '';
    const graded = entry.quiz.filter(q => !q.thinking), right = graded.filter(q => entry.answers[entry.quiz.indexOf(q)] === q.answer).length;
    // 회의 #14 B11: 채점할 문항이 없는 판에는 "0 / 0" 배지를 달지 않는다
    return `${graded.length ? `<h4>내가 고른 답 <span class="badge ${right === graded.length ? 'best' : right >= graded.length - 1 ? 'me' : 'warn'}">${right} / ${graded.length}</span></h4>` : ''}
      ${entry.quiz.map((q, i) => { if (q.thinking) { const mine = q.options[entry.answers[i]], pro = q.answer >= 0 ? q.options[q.answer] : null;
          return `<div class="qr think"><div class="qt">🧠 가장 중요하게 본 기준</div><div class="small">나: <b>${mine ? mine.split(' — ')[0] : '-'}</b> · 프로: <b>${pro ? pro.split(' — ')[0] : '정보 없음'}</b> ${pro && mine === pro ? '— 같은 기준을 봤어요' : pro ? '— 다른 기준을 봤어요(스타일 차이예요)' : ''}</div><div class="small muted">${q.explain}</div></div>`; }
        const ok = entry.answers[i] === q.answer, myWhy = !ok && q.optWhy ? q.optWhy[entry.answers[i]] : '';
        return `<div class="qr ${ok ? 'ok' : 'no'}"><div class="qt">${i + 1}. ${q.q}</div>
        <div class="small">내 답: <b>${q.options[entry.answers[i]] || '-'}</b> ${ok ? '✅' : `❌ · 정답: <b>${q.options[q.answer]}</b>`}</div>
        ${myWhy ? `<div class="small qr-mine">내가 고른 보기는: ${myWhy}</div>` : ''}
        ${q.numeric ? (() => { const n = (entry.nums || [])[i], v = q.numeric.value, tol = q.numeric.tolerance || 0, u = q.numeric.unit || '';
          // 회의 #17 F-07: '$'는 금액 앞에($3,231,210), 나머지 단위는 뒤에
          const fx = x => (u === '%' || u === 'BB' || u === '' ? (+x).toFixed(1) : Math.round(x).toLocaleString()), wu = x => (u === '$' ? '$' + fx(x) : fx(x) + u);
          return `<div class="small">✍️ 직접 계산: ${n == null ? '<span class="muted">입력 안 함</span>' : `<b>${wu(n)}</b> ${Math.abs(n - v) <= tol ? '✅' : '❌'}`} · 정답 <b>${wu(v)}</b>${tol ? ` <span class="muted">(허용 ±${wu(tol)})</span>` : ''}</div>`; })() : ''}
        <div class="small muted">${q.explain || ''}</div>${tags(q.principles)}</div>`; }).join('')}`;
  }
  // 폴드 판단 채점 (회의 결정): 상대 실제 패가 아니라 추정 레인지 기준. m = e − need, 근소 구간 ±3%p(프리플랍·비종결 ±5%p)
  function foldJudge(choice, L) {
    if (!(L.toCall > 0)) return null;
    const S = G.S, h = G.hand, p = G.side, o = 1 - p;
    if (G.peeked) return { type: 'rewound' };
    const allin = L.toCall >= S.stacks[p] || S.stacks[o] === 0;
    let act = choice.act;
    if (act === 'allin' && (S.stacks[o] === 0 || !L.canRaise)) act = 'call';          // 올인 콜 = 콜
    if (act === 'raise' || act === 'bet' || act === 'allin') return { type: 'nojudge', note: '레이즈·쇼브는 폴드 에퀴티가 있어 이 지표로 채점하지 않음' };
    const myCards = Sim.cardsOf(S, h, p);
    const eRaw = Sim.eqVsRange(myCards, Sim.rangeOf(S, o), S.board, 2500), R = Sim.realizeFactor(S, p, allin), e = eRaw * R;
    const need = L.toCall / (L.pot + L.toCall), m = e - need;
    const tol = S.street === 'preflop' ? 0.05 : (S.street === 'river' || allin) ? 0.06 : 0.08;
    // 헤드라인 지표는 레인지 오차가 작은 결정만: 프리플랍, 리버 올인, 헤즈업 올인 (회의 #2)
    const scored = (allin && (S.street === 'preflop' || S.hu)) || S.street === 'river';   // 콜이 액션을 끝내는 결정만 헤드라인 채점: 프리플랍·헤즈업 올인, 그리고 리버의 모든 콜/폴드 (회의 #3 R4)
    const rp = Sim.riskPremium(S, h, p);
    const lossBB = Math.abs(evShown(e, L.pot, L.toCall, S.bb));
    // 헤즈업이 아닌 올인 결정은 버블 팩터 구간으로 필요 승률을 올려 본다: need_ICM = BF·C ÷ (P + BF·C)
    const bf = allin ? Sim.bfBand(S, h, p) : null, needAt = k => k * L.toCall / (L.pot + k * L.toCall);
    const mIcmLo = bf ? e - needAt(bf.hi) : m, mIcmHi = bf ? e - needAt(bf.lo) : m;
    const typeAt = ee => {
      const mm = ee - need, lo = bf ? ee - needAt(bf.hi) : mm, hi = bf ? ee - needAt(bf.lo) : mm;
      if (bf) return act === 'fold' ? (lo > tol ? 'overFold' : hi < -tol ? 'ok' : mm > tol ? 'icmHold' : 'close') : (hi < -tol ? 'overCall' : lo > tol ? 'ok' : mm > tol ? 'icmHold' : 'close');
      if (Math.abs(mm) <= tol) return 'close';
      if (act === 'fold' && mm > 0) return (rp.eliminate && rp.level !== 'none') ? 'icmHold' : 'overFold';
      if (act === 'call' && mm < 0) return 'overCall';
      return 'ok';
    };
    let type = typeAt(e), tie = null, eLo = null, eHi = null;
    // 회의 #12 R1: 리버 판정은 상대 블러프 배수에 크게 기댄다(배수를 바꾸면 리버 판정의 4분의 1이 달라진다).
    //   이 코퍼스가 구별하지 못하는 범위(기본의 2/3배~1.5배, 실제 패 대비 평균 편향이 약 ±2SE) 안에서 단정(맞음·과다)이 달라지면
    //   '블러프 빈도에 따라 갈림'으로 두고 채점하지 않는다. 기본이 근소면 그대로 근소(감점이 없으므로).
    if (S.street === 'river') {
      const wtl = Sim.riverWTL(myCards, Sim.rangeOf(S, o), S.board); if (wtl) tie = +wtl.t.toFixed(3);
      const A = S.rwAlt && S.rwAlt[o];
      if (A) {
        eLo = Sim.eqVsRange(myCards, A[0], S.board); eHi = Sim.eqVsRange(myCards, A[1], S.board);
        if ((type === 'ok' || type === 'overFold' || type === 'overCall') && (typeAt(eLo) !== type || typeAt(eHi) !== type)) type = 'bluffHold';
      }
    }
    if (!scored && type !== 'icmHold') type = type === 'close' || type === 'ok' ? 'holdOk' : 'hold';
    return { type, scored: scored && type !== 'icmHold' && type !== 'bluffHold', tie, eLo: eLo == null ? null : +eLo.toFixed(3), eHi: eHi == null ? null : +eHi.toFixed(3), eRaw: +eRaw.toFixed(3), R, e: +e.toFixed(3), need: +need.toFixed(3), m: +m.toFixed(3), tol, postflop: S.street !== 'preflop',
      lossBB: type === 'overFold' || type === 'overCall' ? +lossBB.toFixed(1) : 0, call: L.toCall, multi: !S.hu, icm: rp.text,
      // 손익분기 버블 팩터 BF* = e·P ÷ ((1−e)·C): 헤즈업이 아닌 자리에서 이 폴드가 맞으려면 ICM 압박이 이만큼은 돼야 한다 (judgment-math §5)
      bfStar: !S.hu && e > 0 && e < 1 ? +(e * L.pot / ((1 - e) * L.toCall)).toFixed(2) : null, bf };
  }
  const JUDGE_KO = { ok: '✅ 좋은 판단', close: '➖ 아슬아슬', overFold: '⚠️ 아까운 폴드', overCall: '⚠️ 비싼 콜', hold: '🔎 참고만', holdOk: '🔎 참고만', icmHold: '🏆 상금에 따라 달라요', bluffHold: '🎭 상대 블러프에 따라 달라요', nojudge: '레이즈는 채점 안 해요', rewound: '↶ 되돌려서 채점 안 해요' };
  function recordP1(choice, m, L, quiz, answers, nums, belief, pick) {
    const S = G.S, h = G.hand, me = h.players[G.side];
    const entry = { t: new Date().toISOString(), play: G.playId || undefined, handId: h.id, side: G.side ? 'B' : 'A', player: me.name, street: S.street, board: S.board.join(''),
      ai: S.branched ? null : S.ai, branchedBefore: S.branched, my: { act: choice.act, to: choice.to, put: choice.put },
      pro: m.actual && !S.branched ? { act: m.proAct, to: m.proTo } : null, match: m.match,
      potOdds: L.toCall ? +(L.toCall / (L.pot + L.toCall)).toFixed(3) : 0, quiz, answers, nums: nums || [],
      quizScore: quiz ? quiz.filter((q, i) => !q.thinking && answers[i] === q.answer).length : null, thinkStep: quiz ? (() => { const t = quiz.findIndex(q => q.thinking); return t >= 0 && answers[t] >= 0 ? quiz[t].stepIds[answers[t]] : null; })() : null,
      proStep: window.PokerQuiz.proStep(Sim.actualNext(G.S, G.hand)), judge: foldJudge(choice, L) };
    // 회의 #15: 결정 화면이 뜬 뒤 버튼까지 걸린 시간(서두름 지표), 이 판 전에 홈에서 본 조언 카드(조언 → 다음 결정의 닫힌 고리, Shute 2008)
    if (G.decAt) entry.ms = Date.now() - G.decAt;
    try { const cs = JSON.parse(localStorage.getItem('pkCoachShown') || 'null'); if (Array.isArray(cs) && cs.length) entry.coach = cs; } catch (e) {}
    { const fr = flopRead(S, G.side); if (fr) entry.flop = { k: fr.type.key, spot: fr.spot.kind, name: fr.type.name, who: fr.who }; }   // 회의 #18: 복기에 쓰는 플랍 모양(채점 안 함)
    const o = 1 - G.side;
    // 회의 #12 Q6: 벳·레이즈의 본전 폴드율 f* = 넣는 칩 ÷ (팟 + 넣는 칩). 모델과 무관한 가격 산수라 그대로 보여 줘도 정직하다.
    if (choice.act === 'bet' || choice.act === 'raise' || (choice.act === 'allin' && L.canRaise && S.stacks[o] > 0)) {
      const risk = Math.min(choice.act === 'allin' ? L.maxTo : choice.to || 0, S.committed[o] + S.stacks[o]) - S.committed[G.side];   // 상대가 맞출 수 있는 만큼만 걸린다(회의 #19)
      if (risk > 0 && L.pot > 0) entry.fstar = +(risk / (risk + L.pot)).toFixed(3);
    }
    entry.ctx = { potBB: +(L.pot / S.bb).toFixed(1), callBB: +(L.toCall / S.bb).toFixed(1), stackBB: +(S.stacks[G.side] / S.bb).toFixed(1), investedBB: +((me.stack - S.stacks[G.side]) / S.bb).toFixed(1),
      hu: !!S.hu, n: h.playersLeft || 2, covers: S.stacks[G.side] + S.committed[G.side] > S.stacks[o] + S.committed[o] };
    if (belief) {
      const act = choice.act === 'fold' ? 'fold' : (choice.act === 'call' || (choice.act === 'allin' && (S.stacks[o] === 0 || !L.canRaise))) ? 'call' : 'raise';
      const gap = belief.q - belief.need, implied = gap > 0.10 + 1e-9 ? 'call' : gap < -0.10 - 1e-9 ? 'fold' : 'either';   // 회의 #16 후속 2: 읽기 보기 해상도(±10%p)에 맞춤
      entry.belief = Object.assign({}, belief, { implied, coherent: act === 'raise' ? null : implied === 'either' ? true : implied === act, hint: !!G.hints[beliefKey(S)], afterFb: (G.fbSeen || 0) > 0 });
      // 실제 상대 패 대비 승률은 ②에서 공개될 때까지 로그에 싣지 않는다(열거되지 않는 속성)
      if (h.players[o].cards) Object.defineProperty(entry, '_eTrue', { value: Sim.eqVsOpp(S, h, G.side, S.board, 6000), enumerable: false });
    }
    // 회의 #13: 상대 패 고르기의 원자료(고른 묶음·타일 수·스트리트·모델 몫). 실제 패와의 견줌(hit, lin)은 패가 공개될 때 붙인다.
    if (pick && !pick.skipped) entry.pick = { street: pick.street, K: pick.K, sel: pick.sel.slice(), shares: pick.shares, from: pick.from, N: pick.N, hint: !!G.hints[beliefKey(S)] };
    G.p1.push(entry); window.TRAINER_LOG.push(entry); setState('acted', L, belief); dumpLog();
  }
  // 실제 패가 공개된 뒤에만 쓰는 중립 문장 한 줄(회의 #13). 한 판의 안/밖으로 읽기를 평가하지 않는다.
  function pickLine(d) {
    const k = d && d.pick; if (!k || k.actual == null) return '';
    return `🃏 상대 패를 <b>${k.sel.map(x => GSHORT[x]).join(', ')}</b>로 봤고, 실제로는 <b>${GSHORT[k.actual]}</b>였어요. <small class="muted">(한 판일 뿐이라 참고만 해요)</small>`;
  }
  function beliefLine(d) {
    const b = d.belief; if (!b) return '';
    const imp = b.implied === 'call' ? '콜 쪽' : b.implied === 'fold' ? '폴드 쪽' : '어느 쪽도 괜찮은 자리';
    return `<br>🧭 내가 예상한 승률 <b>${readText(b)}</b>, 본전 ${nOf(b.need)} → ${imp}${mismatchKo(d)}${b.eTrue != null ? ` · 상대의 실제 패에는 ${pctI(b.eTrue)} <small>(한 판일 뿐이라 참고만 해요)</small>` : ''} · 가격 문제 ${b.price.ok ? '✅' : '❌'}${b.price.ms != null ? ` ${(b.price.ms / 1000).toFixed(1)}초` : ''}`;
  }

  // ---------- pass 2: pro panel ----------
  function proPanel(actual, L) {
    const S = G.S, h = G.hand, me = h.players[G.side], opp = h.players[S.opp];
    return new Promise(resolve => {
      if (!actual) { resolve(); return; }
      const proTo = actual.act === 'allin' ? L.maxTo : actual.act === 'call' ? L.maxC : actual.to || 0;
      const mine = G.p1.find(d => d.ai === S.ai && !d.branchedBefore);
      const oppKnown = !!opp.cards, oppLbl = oppKnown ? `실제 ${E.handName(opp.cards)}` : `상대가 들 만한 패(패 비공개)`;
      // 2차 리뷰(수치 단일 소스): 프리플랍에 상대 패를 알면 '실제 상대 대비'와 '프리플랍 승률'은 같은 값이어야 한다 → 한 번만 계산(③과 같은 표본 수)
      const pre = S.street === 'preflop' && oppKnown ? E.equity([me.cards, opp.cards], [], { iters: 120000 }).equity[0] : null;
      const eqA = pre !== null ? pre : Sim.eqVsOpp(S, h, G.side, S.board, 30000);
      const eqR = E.equity([me.cards, null], S.board, { iters: 20000 }).equity[0];
      const need = L.toCall ? L.toCall / (L.pot + L.toCall) : 0;
      const cl = oppKnown ? E.classify(me.cards, opp.cards) : null;
      const d = (a, t, u) => actLabel(a, t, u);
      setPanel(`<div class="reveal"><h3>프로는 이렇게 쳤어요 · ${STREET_KO[S.street]} <small class="muted">${esc(me.name)}</small></h3>
        <div class="cmp ${mine ? (mine.match ? 'is-match' : 'is-diff') : ''}"><div><small>① 내 선택</small><b>${mine ? d(mine.my.act, mine.my.to, mine.my.put) + (mine.match ? `<span class="cmp-tag">✓ 같음${Sim.cat(mine.my.act) === 'aggr' && mine.my.to && fmt(mine.my.to) !== fmt(proTo) ? ` · ${fmt(mine.my.to)} → ${fmt(proTo)}로 맞췄어요` : ''}</span>` : '<span class="cmp-tag">≠ 다름</span>') : `<span class="muted">${G.autoOpen === h.id && S.street === 'preflop' && S.stacks[S.opp] > 0 ? '(프로가 한 대로 대신 쳤어요)' : '(이미 대회와 다르게 쳤어요)'}</span>`}</b></div><div><small>실제 (${me.name})</small><b>${d(actual.act, proTo, actual.act === 'call' ? L.toCall : null)}</b></div></div>
        <h4>왜 이렇게 쳤을까요</h4><p>${actual.why || '<span class="muted">이 결정에는 남겨 둔 설명이 없어요.</span>'}</p>${tags(actual.principles)}${window.BoardRead ? BoardRead.blockHTML(flopRead(S, G.side), me.cards ? E.describe(me.cards.concat(S.board)) : '') : ''}${actual.act === 'fold' ? foldBlock(actual) : ''}${analysisBlock(actual, L)}${styleCard(me.name)}${quizReview(mine)}${oppKnown && pickLine(mine) ? `<p class="small pick-line">${pickLine(mine)}</p>` : ''}
        <details class="more"><summary>이길 확률 풀이와 숫자</summary>${(() => { try { return explainCard(Sim.explainEquity(S, h, G.side, L), S); } catch (e) { return ''; } })()}
        <div class="facts">${L.toCall ? `<div>본전 승률<b>${nOf(need)}</b></div>` : ''}<div>아무 패나 든 상대에 이길 확률<b>${pctI(eqR)}</b></div><div>${oppLbl}에 이길 확률<b>${pctI(eqA)}</b></div></div>
        ${L.toCall ? `<p class="small">${oppKnown ? (eqA >= need ? '상대의 실제 패를 놓고 보면 콜이 이득이었어요.' : '상대의 실제 패를 놓고 보면 콜은 손해였어요. 다만 결정하는 순간에는 상대 패를 몰랐다는 점을 잊지 마세요.') : (eqA >= need ? '상대가 들고 있을 만한 패들을 놓고 보면 콜해 볼 만한 가격이었어요.' : '상대가 들고 있을 만한 패들을 놓고 봐도 콜하기에는 비싼 가격이었어요. 접을 이유가 돼요.')}</p>` : ''}
        ${pre !== null ? `<h4>프리플랍 승률과 근거</h4><p><b>${E.handName(me.cards)} ${pctI(pre)}</b> vs ${E.handName(opp.cards)} ${pctI(1 - pre)} — <b>${cl.label}</b>. ${cl.text}</p>${tags(cl.principles)}` : ''}
        </details>
        <button class="pk-btn call" id="cont">다음 장면으로 ▶</button></div>`);
      $('#cont').addEventListener('click', () => { setPanel(''); resolve(); }, { once: true });
    });
  }

  // ---------- end of pass ----------
  async function finishPass(tok) {
    const S = G.S, h = G.hand;
    if (S.needShowdown) Sim.resolveShowdown(S, h);
    // flip opponent cards
    const showOpp = G.pass > 1 || S.folded === null;   // 실전처럼: 쇼다운일 때만 상대 패 공개
    const holes = seatEl(S.opp).querySelectorAll('.pk-hole .pk-card');
    if (S.folded === null && h.players[S.opp].cards && UI.banner) {
      // 쇼다운이 왜 열리는지 기록에 남긴다(올인이었는지, 리버 베팅이 끝났는지)
      logLine(`— 쇼다운: ${S.allinShow ? '올인이 받아들여져' : '리버 베팅이 끝나'} 두 사람의 패를 공개해요 —`, 'sys');
      UI.banner($('#table'), '쇼다운', { type: 'show', ms: 1500 }); await sleep(still() ? 0 : 900); }
    if (tok !== G.token) return;
    if (showOpp && h.players[S.opp].cards) for (let k = 0; k < holes.length; k++) { await UI.flip(holes[k], h.players[S.opp].cards[k]); if (tok !== G.token) return; }
    if (S.folded === null && S.winner !== null) {
      showdownMarks();
      await sleep(still() ? 0 : 1500);
      if (tok !== G.token) return;
      if (S.winner >= 0) {
        const won = S.pot; seatEl(S.winner).classList.add('winner'); $('#pot').innerHTML = '';
        await UI.moveChips(won, $('#pot'), seatEl(S.winner).querySelector('.pk-seatchips') || seatEl(S.winner).querySelector('.pk-stackval'), { max: 14, spread: 16 });
        if (tok !== G.token) return;
        S.pot = 0; renderAll(); celebrate(S.winner, won);
      } else { S.pot = 0; renderAll(); }
    }
    if (tok !== G.token) return;
    const hn = p => !h.players[p].cards ? `${h.players[p].name} <span class="muted">— 실제 대회에서도 패가 공개되지 않음</span>` : `${h.players[p].name} <b>${E.handName(h.players[p].cards)}</b>${S.board.length >= 3 ? ` · ${E.describe(h.players[p].cards.concat(S.board))}` : ''}`;
    const winTxt = S.winner === -1 ? '스플릿' : `${h.players[S.winner].name} 승리${S.folded !== null ? (S.folded === G.side ? ' (내가 폴드)' : ` (${h.players[S.folded].name} 폴드)`) : ''}`;   // 2차 리뷰: 누가 접었는지 밝힌다
    const delta = S.stacks[G.side] - h.players[G.side].stack;
    if (G.pass === 1) {
      G.p1Delta = delta;
      G.p1.forEach(d => { const j = d.judge; if (j && j.scored && d.my.act !== 'fold' && d.street !== 'river' && ['ok', 'close', 'overCall'].includes(j.type) && d.ctx && d.res == null) d.res = S.winner === -1 ? 0.5 : S.winner === G.side ? 1 : 0; });
      // 회의 #13 R4: 실제 패 기준 원자료. hit = 1[실제 묶음 ∈ 고른 묶음], lin = hit − |S|/K (K = 보여 준 타일 수). 화면에는 내지 않는다.
      if (h.players[S.opp].cards) G.p1.forEach(d => { if (!d.pick) return; try { const a = Sim.groupOf(h.players[S.opp].cards, (d.board || '').match(/../g) || []); d.pick.actual = a; d.pick.hit = d.pick.sel.includes(a) ? 1 : 0; d.pick.lin = +(d.pick.hit - d.pick.sel.length / d.pick.K).toFixed(3); } catch (e) {} });
      G.revealed = true; G.p1.forEach(d => { if (d.belief && d._eTrue != null) { d.belief.eTrue = +d._eTrue.toFixed(3); if (!d.belief.hint) d.belief.brier = +((d.belief.q - d._eTrue) ** 2).toFixed(3); } }); dumpLog();
      { const errs = []; G.p1.forEach(d => { if (d.judge && (d.judge.type === 'overFold' || d.judge.type === 'overCall')) errs.push(d.judge.type === 'overFold' ? '아까운 폴드' : '비싼 콜'); if (d.quiz && d.quizScore < d.quiz.filter(q => !q.thinking).length - 1) errs.push('이유를 틀림'); });
        scheduleReview(h, G.side, errs.length ? [...new Set(errs)].join('·') : null); }
      // 한눈에 보는 결과: 결정마다 카드 한 장 — 막대(내가 이길 확률 추정)와 눈금(본전 기준)
      const VERD = { ok: ['✅ 좋은 판단이었어요', 'good'], close: ['➖ 아슬아슬했어요 — 어느 쪽도 괜찮아요', 'mid'], overFold: ['⚠️ 접기에는 아까운 가격이었어요', 'bad'], overCall: ['⚠️ 콜하기에는 비싼 가격이었어요', 'bad'], hold: ['🔎 참고', 'ref'], holdOk: ['🔎 참고', 'ref'], icmHold: ['🏆 상금 압박에 따라 갈림', 'mid'], bluffHold: ['🎭 상대 블러프 빈도에 따라 갈려요', 'mid'], nojudge: ['벳·레이즈는 채점하지 않아요', ''], rewound: ['↶ 되돌려서 채점하지 않아요', ''] };
      const worst = G.p1.filter(d => d.judge && d.judge.lossBB).sort((a, b) => b.judge.lossBB - a.judge.lossBB)[0];
      const cards = G.p1.map((d, i) => { const jd = d.judge, v = jd ? VERD[jd.type] : null, bd = (d.board || '').match(/../g) || [];
        const m = jd && jd.e != null ? jd.e - jd.need : 0, col = m > jd?.tol ? 'good' : m < -(jd?.tol || 0) ? 'bad' : 'mid';
        const refTxt = jd && jd.type === 'hold' ? (d.my.act === 'fold' ? ' — 가격만 보면 접기 아까웠어요' : ' — 가격만 보면 콜이 비쌌어요') : '';
        return `<div class="rs-card ${d === worst ? 'worst' : ''} ${jd && jd.e != null ? '' : 'lite'}" style="--i:${i}"><div class="rs-top"><b>${STREET_KO[d.street]}</b><span>${bd.map(mini).join('')}</span></div>
          <div class="rs-act">${actLabel(d.my.act, d.my.to, d.my.put)}</div>
          ${d.fstar ? `<div class="small muted">블러프였다면 상대가 ${pc100(d.fstar)}% 넘게 접어야 이득이에요. 콜을 받아도 이길 수 있는 패라면 덜 접어도 괜찮아요.</div>` : ''}
          ${jd && jd.e != null ? `<div class="rs-bar ${v && v[1] === 'ref' ? 'ref' : ''}"><div class="rs-fill ${col}" style="--w:${Math.round(jd.e * 100)}%"></div><div class="rs-tick" style="left:${Math.round(jd.need * 100)}%"></div></div>
            <div class="small muted">앱이 계산한 승률 ${band(jd.e)} · 본전 ${Math.round(jd.need * 100)}%</div>` : ''}
          ${v ? `<div class="rs-verdict">${v[0]}${jd.lossBB ? ` −${jd.lossBB}BB` : ''}${refTxt}</div>` : ''}
          ${d.belief ? `<div class="small muted">내가 예상한 승률 ${readText(d.belief)}${d.belief.hint ? ' (힌트 봄)' : ''}${mismatchKo(d)}</div>` : ''}</div>`; }).join('');
      const cnt = t => G.p1.filter(d => d.judge && t.includes(d.judge.type)).length, nGood = cnt(['ok']), nClose = cnt(['close']), nBad = cnt(['overFold', 'overCall']), nHold = cnt(['bluffHold', 'icmHold']);
      const msg = nGood + nClose + nBad === 0 ? '이번 판에는 채점한 결정이 없었어요. 칩이 늘고 준 것만으로는 잘 쳤는지 알 수 없어요.' : nBad && delta > 0 ? '이번에는 이겼지만, 손해 보는 결정이 ' + nBad + '번 있었어요. 같은 결정을 되풀이하면 칩이 줄어요.' : !nBad && delta < 0 ? '칩은 잃었지만 결정에는 잘못이 없었어요. 포커는 잘 쳐도 질 수 있어요. 결과 말고 결정을 보세요.' : nBad ? '빨간 테두리가 가장 아쉬운 결정이에요. ②에서 프로는 어떻게 했는지 봐요.' : '';
      const under = $('#under'); if (under) under.innerHTML = `<div class="rs-head"><div><small>내 결정</small><b>좋음 ${nGood} · 아슬아슬 ${nClose} · 아쉬움 ${nBad}${nHold ? ` · 채점 안 함 ${nHold}` : ''}</b></div><div><small>결과(카드 운 포함)</small><b class="${delta >= 0 ? 'pos' : 'neg'}">${sgnAmt(delta, S.bb)}</b></div>${msg ? `<div class="rs-msg">${msg}</div>` : ''}</div><div class="rs-strip">${cards}</div>${(() => { const won = S.winner === G.side; const lb = G.p1.map(d => luckBlock(d, won, S.winner === -1)).join(''); return lb ? `<div class="lucks">${lb}</div>` : ''; })()}${ladderLine()}
        <p class="small muted">막대는 앱이 계산한 내 승률, 흰 눈금은 본전이에요. 막대가 눈금을 넘으면 콜해 볼 만해요. 빗금 친 막대는 뒤에 벳이 더 남은 결정이라 참고만 하세요.</p>`;
      if (under && under.scrollIntoView) setTimeout(() => under.scrollIntoView({ block: 'nearest', behavior: UI.reduced && UI.reduced() ? 'auto' : 'smooth' }), 60);
      const rows = G.p1.map(d => `<div><b>${STREET_KO[d.street]} · ${actLabel(d.my.act, d.my.to, d.my.put)}</b> <span class="muted">${d.branchedBefore ? '대회와 달라진 뒤' : d.match ? '프로와 같은 선택' : '여기서 대회와 달라짐'}</span><br>${d.judge && d.judge.e != null ? `${JUDGE_KO[d.judge.type]}${d.judge.lossBB ? ` −${d.judge.lossBB}BB` : ''} · <span class="muted">앱이 계산한 승률 ${pctI(d.judge.e)}${d.judge.R < 1 ? ` (끝까지 가면 ${pctI(d.judge.eRaw)}, 뒤에 나올 벳만큼 깎았어요)` : ''} · 본전 ${nOf(d.judge.need)}${d.judge.multi ? ' (칩 기준)' : ''}${d.judge.type === 'icmHold' ? ' · ' + d.judge.icm : ''}${d.judge.multi && d.judge.bfStar > 1.02 && d.judge.m > 0 ? ` · 칩만 보면 콜이 이득이에요. 폴드가 맞으려면 버블 팩터가 <b>${d.judge.bfStar}</b> 이상이어야 해요${d.judge.bf ? ` (이 상황의 추정 구간 ${d.judge.bf.lo}~${d.judge.bf.hi})` : ''}` : ''}${beliefLine(d)}${showOpp && pickLine(d) ? '<br>' + pickLine(d) : ''}</span>` : '<span class="muted">상대 벳이 없던 자리예요</span>'}</div>`).join('');
      const overCalls = G.p1.filter(d => d.judge && d.judge.type === 'overCall' && d.judge.scored);
      const lateFold = G.p1.some(d => d.my.act === 'fold') ? overCalls.reduce((n, d) => n + d.judge.call, 0) : 0;
      setPanel(`<div class="reveal final"><h3>${PASS_KO[1]} 결과</h3><p>${hn(G.side)}<br>${showOpp ? hn(S.opp) : `${h.players[S.opp].name} <span class="muted">— 쇼다운 없이 끝나 패가 공개되지 않았어요 (②에서 확인)</span>`}</p>
        <p><b>${winTxt}</b> · 내 칩은 <b class="${delta >= 0 ? 'pos' : 'neg'}">${sgnAmt2(delta, S.bb)}</b> <small class="muted">(판 시작 전 스택 기준, 내가 낸 블라인드${(G.hand.blinds && G.hand.blinds.ante) || G.hand.players[G.side].antePaid ? '·앤티' : ''} 포함)</small></p>
        <p class="small">결정별 채점은 테이블 바로 아래에 있어요. 이제 프로는 어떻게 했는지 볼까요?</p>
        ${lateFold ? `<p class="small neg">⏱ 더 일찍 접었다면 ${fmt(lateFold)}를 아낄 수 있었어요.</p>` : ''}
        ${S.branched ? '<p class="small muted">대회와 다르게 친 뒤로는 컴퓨터가 상대였어요. 점선 테두리 카드는 대회에 나오지 않아 무작위로 깐 카드예요.</p>' : ''}
        <details class="more"><summary>숫자 자세히</summary><div class="dlist">${rows}</div>
        <p class="small muted">상대의 실제 패는 채점에 쓰지 않아요. 상대가 친 것만 보고 계산한 승률을 본전과 비교해요. 콜하면 승부가 끝나는 결정(올인·리버)만 채점하고, 차이가 5~8%p 안이면 아슬아슬로 봐요.</p></details>
        <div class="actions"><button class="pk-btn" id="undo-end" ${G.history.length ? '' : 'disabled'}>↶ 되돌리기</button><button class="pk-btn raise" id="go2">② 프로의 실제 플레이 보기 ▶</button></div></div>`);
      $('#go2').onclick = () => startHand(G.idx, G.side, 2);
      $('#undo-end').onclick = () => { const last = G.history.pop(); if (!last) return; G.history.push(last); G.history.push(null); undo(); setPanel(''); loop(G.token); };
    } else if (G.pass === 2) {
      setPanel(`<div class="reveal final"><h3>실제 대회에서는 이렇게 끝났어요</h3><p>${hn(0)}<br>${hn(1)}</p><p><b>결과:</b> ${h.result || winTxt}</p>
        <h4>이 판을 돌아보면</h4><p>${h.commentary || ''}</p>
        ${G.p1.filter(d => d.branchedBefore && d.quiz).length ? `<details><summary>대회와 달라진 뒤 내가 고른 답</summary>${G.p1.filter(d => d.branchedBefore && d.quiz).map(quizReview).join('')}</details>` : ''}
        ${(h.unknowns || []).length ? `<details><summary>${[hardUnknowns(h).length ? `⚠ 확인 안 된 부분 ${hardUnknowns(h).length}` : '', h.unknowns.length > hardUnknowns(h).length ? `참고 메모 ${h.unknowns.length - hardUnknowns(h).length}` : ''].filter(Boolean).join(' · ')}</summary><ul>${hardUnknowns(h).concat(h.unknowns.filter(u => !hardUnknowns(h).includes(u))).map(u => `<li>${u}</li>`).join('')}</ul></details>` : ''}
        <details><summary>출처</summary><ul>${(h.sources || []).map(s => `<li><a href="${s}" target="_blank" rel="noopener">${s}</a></li>`).join('')}</ul></details>
        <div class="actions"><button class="pk-btn raise" id="go3">③ 선택지 분석 보기 ▶</button></div></div>`);
      $('#go3').onclick = () => startHand(G.idx, G.side, 3);
    }
  }

  // 회의 #21: 갈린 결정 하나만 펼치고 나머지는 한 줄씩. 접힌 줄을 열면 전과 같은 내용이 모두 있다.
  function anaLayout(out) {
    const m = out.reduce((b, z, i) => (z.key > out[b].key ? i : b), 0), rest = out.filter((z, i) => i !== m), any = out.some(z => z.split);
    return `<h4>${out[m].key >= 1e4 ? '이 결정을 먼저 보세요' : any ? '여기서 갈렸어요' : '가장 고민되는 결정이에요'}</h4>${out[m].html(true)}${rest.length ? `<h4>나머지 결정 ${rest.length}개</h4>${rest.map(z => z.html(false)).join('')}` : ''}`;
  }
  // 회의 #21(사용자 "다르게 친 이유도 분석하면 좋을 거니까"): 내 이유는 ①에서 내가 고른 답에서만, 프로의 이유는 해설 첫 문장에서만 가져온다. 지어내지 않는다.
  function whyDiff(d, a, L) {
    const b = d.belief, j = d.judge, me = [];
    if (b && b.price && b.price.ok === false) me.push(`본전을 다르게 봤어요. 이 콜의 본전은 <b>${nOf(b.need)}</b>예요.`);
    if (b && j && j.e != null && Math.abs(b.q - j.e) > 0.10) me.push(`이길 확률을 <b>${readText(b)}</b>로 봤어요. 앱 계산은 <b>${pctI(j.e)}</b>예요.`);
    if (b && b.coherent === false) me.push(b.implied === 'call' ? '내 예상대로라면 콜 쪽인데 접었어요.' : '내 예상대로라면 폴드 쪽인데 콜했어요.');
    if (!me.length) { const c = Sim.cat(d.my.act), p = Sim.cat(d.pro ? d.pro.act : a.act), W = { fold: '이 판에서 손을 뗐고', passive: '칩을 더 걸지 않고 지켜봤고', aggr: '먼저 칩을 걸었고' }, P = { fold: '접었어요', passive: '지켜봤어요', aggr: '칩을 더 걸었어요' };
      if (c !== p) me.push(`${W[c]}, 프로는 ${P[p]}.`); }
    const why = String(a.why || '').replace(/<[^>]+>/g, '').trim(), sents = why.match(/.*?[.!?](?=\s|$)/g) || (why ? [why] : []);
    const first = sents.length ? [sents.slice(0, 2).join('').trim()] : null;
    if (!me.length && !first) return '';
    return `<div class="why-diff"><h5>다르게 친 이유</h5>${me.length ? `<p><b class="who">나</b> ${me.slice(0, 2).join(' ')}</p>` : ''}${first ? `<p><b class="who">프로</b> ${first[0]}</p>` : ''}</div>`;
  }

  // ---------- pass 3: option analysis ----------
  async function analysis(tok) {
    const h = G.hand;
    // replay actual line headless, collecting my decision states
    const S = Sim.create(h, G.side), points = [];
    while (!S.done) {
      const a = Sim.actualNext(S, h); if (!a) break;
      const L = Sim.legal(S, S.toAct);
      if (S.toAct === G.side) points.push({ S: Sim.clone(S), a, L });
      const act = toAction(a, L);
      Sim.updateRange(S, S.toAct, act, L); S.ai++;
      Sim.apply(S, S.toAct, act);
    }
    let realDelta = null;
    try { if (S.needShowdown) Sim.resolveShowdown(S, h); realDelta = S.stacks[G.side] - h.players[G.side].stack; } catch (e) {}
    G.S = Sim.create(h, G.side); renderAll(true);
    const me = h.players[G.side], opp = h.players[1 - G.side];
    const oppKnown = !!opp.cards;
    const pre = oppKnown ? E.equity([me.cards, opp.cards], [], { iters: 120000 }).equity[0] : E.equity([me.cards, null], [], { iters: 40000 }).equity[0];
    const cl = oppKnown ? E.classify(me.cards, opp.cards) : { label: '상대 패 비공개', text: '대회에서 상대 패가 공개되지 않았어요. 아래는 상대가 친 것을 보고 짐작한 패를 기준으로 계산했어요.', principles: ['range_thinking'] };
    let html = `<div class="reveal final"><h3>${PASS_KO[3]}</h3>
      <div id="ana-points"><p class="muted">계산 중…</p></div>
      <details class="ana-pro"><summary>프리플랍 승률</summary><div class="eqlab"><span>${E.handName(me.cards)} ${pctI(pre)}</span><span>${pctI(1 - pre)} ${oppKnown ? E.handName(opp.cards) : '랜덤 핸드'}</span></div><div class="eqbar" aria-hidden="true"><span style="width:${pre * 100}%"></span><span style="width:${(1 - pre) * 100}%"></span></div>
      <p><b>${cl.label}</b> — ${cl.text}</p>${tags(cl.principles)}</details>
      <details class="ana-pro"><summary>숫자 읽는 법</summary><p class="small muted">결정마다 다른 선택지의 기댓값(EV)을 비교해 봐요. EV는 같은 선택을 여러 번 했을 때 평균으로 늘거나 주는 칩이에요. 접으면 0이고, 이미 낸 칩은 세지 않아요.<br>
      <b>내 시점</b>은 상대 패를 모르는 채로 계산한 값이에요. 이 칸으로 판단해요.
      <b class="muted">상대 패를 알았다면</b> 칸은 참고로만 보세요.</p></details><div id="ana-end"></div></div>`;
    setPanel(html);
    const out = [];
    for (let k = 0; k < points.length; k++) {
      await nextFrame(); if (tok !== G.token) return;
      const { S: s0, a, L } = points[k];
      // 회의 #17 F-04·F-13: 프로(와 나)의 실제 크기가 기본 크기들과 5% 넘게 다르면 그 크기를 한 줄 더한다. 배지·판정은 가장 가까운 한 줄에만.
      const proTo = a.act === 'allin' ? L.maxTo : a.act === 'call' ? L.maxC : a.to || 0;
      const proAct = (a.act === 'raise' || a.act === 'bet') && proTo >= L.maxTo ? 'allin' : a.act;
      const mine = G.p1.find(d => d.ai === s0.ai && !d.branchedBefore);
      const near = (list, to) => list.some(o => Sim.cat(o.act) === 'aggr' && o.act !== 'allin' && Math.abs(o.to - to) <= Math.max(to, 1) * 0.05);
      const extra = [], base0 = Sim.optionsAt(s0);
      if (Sim.cat(proAct) === 'aggr' && proAct !== 'allin' && proTo > 0 && !near(base0, proTo)) extra.push({ to: proTo, lb: '프로 크기' });
      const myAggr = mine && Sim.cat(mine.my.act) === 'aggr' && mine.my.act !== 'allin' && mine.my.to > 0 && mine.my.to < L.maxTo;
      if (myAggr && !near(base0, mine.my.to) && !(extra.length && Math.abs(extra[0].to - mine.my.to) <= Math.max(mine.my.to, 1) * 0.05)) extra.push({ to: mine.my.to, lb: '내 크기' });
      const opts = extra.length ? Sim.optionsAt(s0, extra) : base0;
      Sim.cardsOf(s0, h, 1 - G.side);   // 상대 가상 패(비공개 핸드)를 선택지 전체에 1회 고정
      // 회의 #14 7b: 선택지마다 화면에 양보한다(표본은 E.seeded로 고정이라 값은 같고, 가장 긴 블로킹만 준다)
      const rows = [];
      for (const o of opts) { await nextFrame(); if (tok !== G.token) return; rows.push({ o, r: Sim.evaluateOptionFP(s0, h, o, FP_SAMPLES), r3: oppKnown ? Sim.evaluateOption(s0, h, o) : null }); }
      const pickAny = (act, to) => Sim.pickRow(rows, act, to) || (act === 'allin' ? Sim.pickRow(rows, 'call', to) : null);
      const pr = pickAny(proAct, proTo), mr = mine ? pickAny(mine.my.act, mine.my.to) : null;
      // 회의 #17 F-04: '최고 EV'·판정·오차 검정은 모델 한계가 아닌 행(상대 폴드율 < 0.5로 센 값) 중 최고(bestSafe) 기준
      const jr = Sim.judgeRows(rows, pr, s0.bb), best = jr.bestSafe, limitSet = new Set(jr.limit);
      // 1·2위 차이가 표본 오차보다 큰지 쌍체 비교(같은 상대 패 표본)로 확인 — 아니면 '최고 EV' 배지를 붙이지 않는다
      const second = rows.filter(x => x !== best && !(x.r.modelFolds >= Sim.MODEL_LIMIT)).reduce((b, x) => (!b || x.r.ev > b.r.ev ? x : b), null);
      let evClear = true, evGap = 0, evSe = 0, evTol = 0;
      if (second) { const d = best.r.evs.map((v, i) => v - second.r.evs[i]), md = d.reduce((x, y) => x + y, 0) / d.length; evGap = md; evSe = Math.sqrt(d.reduce((x, y) => x + (y - md) * (y - md), 0) / Math.max(1, d.length - 1) / d.length); const allinC = L.toCall > 0 && (L.toCall >= s0.stacks[G.side] || s0.stacks[1 - G.side] === 0), tolEV = (s0.street === 'preflop' ? 0.05 : (s0.street === 'river' || allinC) ? 0.06 : 0.08) * (L.pot + L.toCall); evTol = Math.max(1.75 * evSe, tolEV); evClear = md > evTol; }
      if (mine && mine.judge && mine.judge.type === 'bluffHold') evClear = false;   // 회의 #12: ①에서 보류한 리버 결정은 ③에서도 단정하지 않는다. 1.75는 t(15)의 단측 5% (표본 16개)   // 회의 #11 P9: 콜 EV는 레인지 평균이라 se=0인 경우가 40% — foldJudge와 같은 여유를 하한으로 둔다
      const evMax = Math.max(1, ...rows.map(x => Math.abs(x.r.ev)));
      const isPro = x => x === pr, isMine = x => !!mr && x === mr;
      await nextFrame(); if (tok !== G.token) return;
      // 2차 리뷰(수치 단일 소스): 프리플랍·실제 패 공개면 위 승률 막대와 같은 값. 레인지 대비는 ① 풀이·판정과 같은 호출(회의 #17 F-06: explainEquity.eRaw = eqVsRange 2500)
      const eqA = s0.street === 'preflop' && oppKnown ? pre : Sim.eqVsOpp(s0, h, G.side, s0.board, 20000);
      const eqRange = Sim.eqVsRange(me.cards, Sim.rangeOf(s0, 1 - G.side), s0.board, 2500);
      const nFold = r => Math.round(r.modelFolds * FP_SAMPLES);
      const need = L.toCall ? L.toCall / (L.pot + L.toCall) : 0, nm = x => x ? x.o.label.replace(/ ?(내|프로) 크기/, '') + (x.o.to && x.o.act !== 'call' ? ' ' + fmt(x.o.to) : '') : '-';
      // 회의 #21: 어느 결정을 펼칠지 — 내 비싼 콜·아까운 폴드 → 나와 프로가 갈린 결정(먼저 갈린 것) → 프로와 계산이 갈린 결정 → 가장 아슬아슬한 결정
      const bad = !!(mine && mine.judge && mine.judge.scored && /^over/.test(mine.judge.type)), split = !!(mine && !mine.match);
      const proGap = pr && evClear && pr !== best && !limitSet.has(pr) ? (best.r.ev - pr.r.ev) / s0.bb : 0;
      const key = bad ? 3e4 + mine.judge.lossBB : split ? 2e4 - k : proGap > 1 ? 1e4 + Math.min(proGap, 999) : (L.toCall ? 1 / (0.02 + Math.abs(eqRange - need)) : 0) + k * 0.01;
      const row = x => { const { o, r } = x; return `<tr class="${x === best ? 'best' : ''}${isMine(x) ? ' mine' : ''}"><td><b>${o.label}</b>${o.to && o.act !== 'call' ? ' ' + fmt(o.to) : ''}${isPro(x) ? ' <span class="badge pro">프로</span>' : ''}${isMine(x) ? ' <span class="badge me">나</span>' : ''}${x === best ? (evClear ? ' <span class="badge best">가장 좋은 선택</span>' : ' <span class="badge warn">1·2위가 비슷해요</span>') : ''}${limitSet.has(x) ? ' <span class="badge warn">믿기 어려운 값</span>' : ''}</td><td class="ev ${r.ev >= 0 ? 'pos' : 'neg'}"><b>${sgnAmt(r.ev, s0.bb)}</b>${evBar(r.ev, evMax)}</td></tr>`; };
      const main = rows.filter(x => x === best || isPro(x) || isMine(x) || ['fold', 'call', 'check'].includes(x.o.act));
      const tag = bad ? '<span class="badge warn">아쉬움</span>' : split ? '<span class="badge me">프로와 다름</span>' : !evClear ? '<span class="badge warn">아슬아슬</span>' : '';
      out.push({ key, split, html: open => `<details class="ana ana2"${open ? ' open' : ''}><summary><span class="ana-st">${STREET_KO[s0.street]}</span> ${s0.board.length ? `<span class="ana-bd">${s0.board.map(mini).join('')}</span>` : ''}<span class="ana-who">${mine ? (mine.match ? `나 = 프로 <b>${nm(pr)}</b>` : `나 <b>${nm(mr)}</b> · 프로 <b>${nm(pr)}</b>`) : `프로 <b>${nm(pr)}</b>`}</span>${tag}</summary>
        <p class="ana-line">팟 <b>${fmt(L.pot)}</b>${L.toCall ? ` · 콜 <b>${fmt(L.toCall)}</b> · 본전 <b>${nOf(need)}</b>` : ''} · 내 승률 <b>${pctI(eqRange)}</b></p>
        ${(() => { const al = s0.street === 'preflop' && L.toCall > 0 && (L.toCall >= s0.stacks[G.side] || s0.stacks[1 - G.side] === 0), w = al ? widthKo(me.cards, need, null, eqRange - need > 0.05 ? 1 : eqRange - need < -0.05 ? -1 : 0) : ''; return w ? `<p class="small ana-width">${w}</p>` : ''; })()}
        ${split ? whyDiff(mine, a, L) : ''}
        <table class="tbl ana-main">${main.map(row).join('')}</table>
        ${(() => { const say = [], mj = mine && mine.judge, MQ = { ok: '좋은 결정', close: '아슬아슬한 결정', overCall: '비싼 콜', overFold: '아까운 폴드' };
          const v = jr.verdict, same = mj && MQ[mj.type] && mine.match;
          // 프로와 같은 콜·폴드면 ①에서 받은 판정과 같은 말로(같은 결정에 다른 평가가 나오지 않게, 회의 #19)
          if (same) say.push(`프로도 나도 같은 선택이었고, 계산으로 보면 <b>${MQ[mj.type]}</b>${mj.type === 'overFold' ? '예요' : '이에요'}.${mj.type === 'close' ? ' 콜도 폴드도 괜찮아요.' : ''}`);
          else {
            if (pr) say.push(v === 'hold' ? '프로의 선택은 상대가 자주 접는다고 봐야 좋은 값이라 <b>좋고 나쁨을 말하지 않을게요</b>.' : `프로의 선택은 그때 알 수 있던 정보로 보면 <b title="가장 좋은 선택과의 차이가 그 값의 15% + 1BB보다 작으면 좋은 결정으로 봐요">${v === 'good' ? '좋은 결정' : '의견이 갈릴 만한 결정'}</b>이에요.`);
            if (mj && MQ[mj.type]) say.push(`①에서 내 선택은 <b>${MQ[mj.type]}</b>${mj.type === 'overFold' ? '였어요' : '이었어요'}.${mj.type === 'close' ? ' 콜도 폴드도 괜찮아요.' : ''}`);
          }
          return say.length ? `<p class="small">${say.join(' ')}</p>` : ''; })()}
        ${limitSet.size && main.some(x => limitSet.has(x)) ? `<p class="small muted">⚠ <b>믿기 어려운 값</b>은 컴퓨터 상대가 절반 넘게 접는다고 보고 계산한 값이에요. '가장 좋은 선택'을 고를 때 뺐어요.</p>` : ''}
        ${a.why || a.analysis ? `<details class="ana-pro"><summary>② 프로 해설 다시 보기</summary><p class="small">${a.why || '-'}</p>${tags(a.principles)}${analysisBlock(a, L)}</details>` : ''}
        <details class="ana-pro"><summary>선택지 ${rows.length}개 모두 보기${oppKnown ? ' · 상대 패를 알았다면' : ''}</summary>${oppKnown ? `<p class="small muted">상대의 실제 패에 이길 확률은 ${pctI(eqA)}였어요. 결정할 때는 몰랐던 값이라 참고만 하세요.</p>` : ''}
        <table class="tbl"><tr><th>선택</th><th class="ev">내 시점</th><th class="muted ev">상대 패를 알았다면</th><th class="flow">이렇게 흘러가요 <small class="muted">내 시점, 상대 패 하나를 예로</small></th></tr>
        ${rows.map(x => { const { o, r, r3 } = x; return `<tr class="${x === best ? 'best' : ''}${isMine(x) ? ' mine' : ''}"><td><b>${o.label}</b>${o.to && o.act !== 'call' ? ' ' + fmt(o.to) : ''}${isPro(x) ? ' <span class="badge pro">프로</span>' : ''}${isMine(x) ? ' <span class="badge me">나</span>' : ''}${x === best ? (evClear ? ' <span class="badge best">가장 좋은 선택</span>' : ` <span class="badge warn" title="1·2위 차이 ${(evGap / s0.bb).toFixed(1)}BB가 계산 오차(±${(evTol / s0.bb).toFixed(1)}BB) 안이라 어느 쪽이 낫다고 말할 수 없어요">1·2위가 비슷해요</span>`) : ''}${limitSet.has(x) ? ' <span class="badge warn">믿기 어려운 값</span>' : ''}</td>
          <td class="ev ${r.ev >= 0 ? 'pos' : 'neg'}"><b>${sgnAmt(r.ev, s0.bb)}</b>${evBar(r.ev, evMax)}${r.modelFolds ? `<small>폴드 가정 ${nFold(r)}/${FP_SAMPLES}</small>` : ''}</td>
          <td class="ev muted">${r3 ? sgnAmt(r3.ev, s0.bb) : '—'}</td>
          <td class="small flow">${r.path}</td></tr>`; }).join('')}
        </table>
        <p class="small muted">'내 시점' 값은 상대가 들 만한 패 ${FP_SAMPLES}가지로 계산한 평균이에요.<span class="flow"> 오른쪽 흐름은 그중 한 패를 예로 든 계산이라, 그 식의 답은 평균과 달라요.</span></p>
        ${rows.some(x => x.r.modelFolds) ? `<p class="small muted">폴드 가정: 상대가 들 만한 패 ${FP_SAMPLES}가지로 계산했을 때, 그중 접는다고 본 패의 수예요.</p>` : ''}
        ${limitSet.size && !main.some(x => limitSet.has(x)) ? `<p class="small muted">⚠ <b>믿기 어려운 값</b>: 컴퓨터 상대가 절반 넘게 접는다고 보고 계산한 값이에요. 사람도 그렇게 접을지는 알 수 없어서 '가장 좋은 선택'을 고를 때 뺐어요.</p>` : ''}
        </details></details>` });
      $('#ana-points').innerHTML = k < points.length - 1 ? `<p class="muted">결정 ${points.length}개 중 ${k + 1}개를 계산했어요…</p>` : anaLayout(out);
    }
    // 결과와 운 이야기는 맨 아래에서 한 번만(회의 #19: 결정마다 같은 문단이 되풀이됐다)
    { const lastA = points.length ? points[points.length - 1].a.act : null, res = d => d > 0 ? '칩을 땄어요' : d < 0 ? '칩을 잃었어요' : '본전이었어요', bits = [];
      if (realDelta != null) bits.push(`대회에서 프로는 이 판에서 ${lastA === 'fold' ? '접었어요' : res(realDelta)}.`);
      if (G.p1Delta != null && G.p1.length) bits.push(`내 판에서는 ${G.p1[G.p1.length - 1].my.act === 'fold' ? '내가 접었어요' : res(G.p1Delta)}.`);
      if (bits.length && points.length) $('#ana-end').insertAdjacentHTML('beforeend', `<p class="small"><b>결정과 결과는 따로 봐요.</b> ${bits.join(' ')}${lastA !== 'fold' && realDelta != null ? ' 이기고 지는 데는 카드 운이 섞이니, 위의 결정만 보고 배우면 돼요.' : ''}</p>`); }
    if (!points.length) $('#ana-points').innerHTML = '<p class="muted">이 판에는 내가 정할 결정이 없었어요.</p>';
    $('#ana-end').insertAdjacentHTML('beforeend', `<div class="actions"><button class="pk-btn raise big" id="next-rand">다음 판으로 ▶</button><button class="pk-btn" id="flip-side">상대 쪽으로 다시</button><button class="pk-btn" id="re1">① 다시 플레이</button><button class="pk-btn call" id="tolist">홈</button></div>`);
    $('#next-rand').onclick = () => nextRandom();
    if (G.journey) { const nb = $('#next-rand'); const hs = journeyHands(G.journey.id), k = G.journey.idx + 1;
      nb.textContent = hs[k] ? '🏆 다음 장면 ▶' : '🏆 우승자의 길로 돌아가기'; nb.onclick = () => hs[k] ? openJourney(G.journey.id, k) : openJourney(G.journey.id); }
    $('#flip-side').onclick = () => startHand(G.idx, 1 - G.side, 1);
    $('#re1').onclick = () => startHand(G.idx, G.side, 1);
    $('#tolist').onclick = renderList;
  }

  function dumpLog() {
    // ① 도중에는 프로의 선택·판정·정답이 화면의 로그로 새지 않게 가린다(②에서 공개). 저장은 전체를 한다.
    const hide = G.pass === 1 && !G.revealed ? new Set(G.p1 || []) : new Set();
    const view = window.TRAINER_LOG.map(l => hide.has(l) ? { t: l.t, handId: l.handId, side: l.side, street: l.street, board: l.board, my: l.my, belief: l.belief ? { price: l.belief.price, winChance: l.belief.q, pick: l.pick ? l.pick.sel : null, implied: l.belief.implied, coherent: l.belief.coherent } : null, hidden: '프로의 선택·판정·정답은 ② 정답 플레이에서 공개' } : l);
    const el = $('#trainer-log'); if (el) el.textContent = JSON.stringify(view, null, 1);
    try { localStorage.setItem('trainerLog', JSON.stringify(window.TRAINER_LOG)); } catch (e) {}
    // 결정마다 행동 정리(지표 요약)를 다시 내고 계정(db)에 바로 올린다: PC와 폰이 같은 기록을 보고, Claude가 실시간 요약을 읽는다
    if (window.Coach) { try { let ld = null; try { ld = ladderState(); } catch (e) {} coachNow(ld); } catch (e) {} }
    if (window.PlayStore) { PlayStore.touchPrefs(); }
  }

  // 같은 핸드가 여러 슬라이스에서 수집될 수 있음 → 양쪽 홀카드(없으면 한쪽)+보드+BB로 키를 만들어 중복 제거.
  // 우선순위: 우승자의 길(journey) 핸드 > 분석(analysis)이 더 많은 핸드 > 먼저 로드된 핸드
  function dedupeHands() {
    const H = window.HANDS || [], seen = new Map(), score = h => (h.journey ? 1000 : 0) + h.actions.filter(a => a.analysis).length;
    H.forEach((h, i) => {
      // 신뢰도 표기를 high/medium/low로 정규화(원래 문구는 confidenceNote에 보존)
      const cm = /^(high|medium|low)/.exec(h.confidence || ''); if (cm && h.confidence !== cm[1]) { h.confidenceNote = h.confidence; h.confidence = cm[1]; }
      const cards = h.players.map(p => (p.cards || ['?', '?']).slice().sort().join('')).sort().join('|');
      const b = h.board || {}, key = [cards, (b.flop || []).join(''), b.turn || '', b.river || '', h.blinds && h.blinds.bb].join('/');
      const prev = seen.get(key);
      if (prev == null || score(h) > score(H[prev])) seen.set(key, i);
    });
    const keep = new Set(seen.values()), before = H.length;
    window.HANDS = H.filter((h, i) => keep.has(i));
    window.DEDUPED = before - window.HANDS.length;
  }
  window.addEventListener('DOMContentLoaded', () => {
    dedupeHands();
    try { G.seen2 = JSON.parse(localStorage.getItem('pkSeen2') || '[]'); } catch (e) { G.seen2 = []; }
    try { const s = JSON.parse(localStorage.getItem('trainerLog') || '[]'); if (Array.isArray(s)) window.TRAINER_LOG = s; } catch (e) {}
    dumpLog();
    $('#btn-textbook').onclick = openTextbook;
    $('#btn-list').onclick = renderList;
    $('#speed').onchange = e => { G.speed = +e.target.value; if (UI.setSpeed) UI.setSpeed(G.speed); };
    $('#fourcolor').onchange = e => UI.setFourColor(e.target.checked);
    const lv = $('#qlevel'); if (lv) { lv.value = qLevel(); lv.onchange = e => { try { localStorage.setItem('pkLevel', e.target.value); } catch (x) {} if (window.PlayStore) PlayStore.touchPrefs(); }; }
    // 코치 연동 로그는 #debug(또는 ?debug=1)일 때만 보인다 (회의 #5)
    const cl = $('#coach-log'); if (cl) cl.hidden = !(location.hash === '#debug' || /[?&]debug=1/.test(location.search));
    if (window.Tips) Tips.set($('#seat-bottom .pk-hole'), myCardsTip);
    document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('.tipbox [data-hint]'); if (!b || !G.awaiting) return; G.hints[G.awaiting.key] = true; Tips.refresh(); });
    new MutationObserver(syncNextBar).observe($('#panel'), { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
    renderList();
    if (window.PlayStore) {
      PlayStore.onMode(() => { const el = $('#sync-note'); if (el) el.outerHTML = syncNote(); savePill(); });
      PlayStore.onMail(() => { if (!$('#view-list').hidden) renderCoach(); });
      // 계정 기록과 합친 뒤 홈(또는 복기 화면)이 열려 있으면 새 숫자로 다시 그린다. 핸드 도중에는 화면을 건드리지 않는다.
      PlayStore.init(() => { const lv2 = $('#qlevel'); if (lv2) lv2.value = qLevel(); try { G.seen2 = JSON.parse(localStorage.getItem('pkSeen2') || '[]'); } catch (e) {}
        if (!$('#view-list').hidden) renderList(); else if (!$('#view-hist').hidden) renderHistory(); });
    }
  });
  window.Trainer = { G, startHand, renderList, nextRandom, openJourney, ladderState, luckBlock };
})();
