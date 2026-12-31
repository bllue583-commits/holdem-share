/* sim.js — pure heads-up NLHE state machine, opponent model, option analysis. window.PokerSim
   State is plain JSON (cloneable) so undo = restore a snapshot. */
(function (root) {
  'use strict';
  const E = root.PokerEngine;
  const clone = o => JSON.parse(JSON.stringify(o));
  const STREETS = ['preflop', 'flop', 'turn', 'river'];

  // ---------- preflop strength (Chen formula, Bill Chen) ----------
  function chen(h) {
    const v = c => E.RANKS.indexOf(c[0]) + 2;
    let a = v(h[0]), b = v(h[1]); if (b > a) [a, b] = [b, a];
    const base = x => (x === 14 ? 10 : x === 13 ? 8 : x === 12 ? 7 : x === 11 ? 6 : x / 2);
    let s = base(a);
    if (a === b) return Math.max(5, s * 2);
    if (h[0][1] === h[1][1]) s += 2;
    const gap = a - b - 1;
    s -= gap === 0 ? 0 : gap === 1 ? 1 : gap === 2 ? 2 : gap === 3 ? 4 : 5;
    if (gap <= 1 && a < 12) s += 1;
    return Math.ceil(s);
  }
  // ---------- ranges: 1,326 combos with weights (회의 #2 백로그 7: 보드 인식 레인지) ----------
  // 169 starting hands ordered by all-in equity vs a random hand (80k Monte Carlo each, precomputed)
  const RANK169 = ["AA","KK","QQ","JJ","TT","99","88","AKs","AQs","77","AJs","AKo","ATs","AQo","AJo","KQs","66","A9s","ATo","KJs","A8s","KTs","KQo","A7s","A9o","KJo","QJs","A6s","K9s","55","A8o","A5s","KTo","QTs","A4s","A7o","K8s","QJo","A3s","K9o","A5o","K7s","A6o","Q9s","A2s","JTs","QTo","44","A4o","K6s","Q8s","K8o","J9s","A3o","K7o","K5s","JTo","Q9o","K4s","A2o","Q7s","K6o","K3s","T9s","Q8o","33","J8s","K5o","Q6s","K2s","J9o","Q5s","K4o","J7s","T8s","Q7o","Q4s","T9o","J8o","K3o","T7s","98s","Q6o","Q3s","K2o","Q5o","J6s","Q2s","22","J5s","T8o","J7o","J4s","97s","Q4o","T6s","J3s","98o","Q3o","87s","T7o","J6o","J2s","Q2o","T5s","96s","J5o","97o","J4o","T4s","T6o","86s","T3s","95s","76s","J3o","87o","T2s","96o","85s","T5o","J2o","94s","75s","T4o","93s","86o","65s","84s","95o","T3o","92s","76o","74s","T2o","54s","85o","64s","83s","94o","82s","53s","75o","93o","73s","65o","63s","84o","92o","74o","43s","54o","64o","72s","52s","62s","83o","73o","82o","42s","53o","63o","32s","43o","72o","52o","62o","42o","32o"];
  const R = E.RANKS;
  function cls(h) {
    const a = R.indexOf(h[0][0]), b = R.indexOf(h[1][0]), hi = R[Math.max(a, b)], lo = R[Math.min(a, b)];
    return a === b ? hi + hi : hi + lo + (h[0][1] === h[1][1] ? 's' : 'o');
  }
  let ALL = null, RP = null, ORDER = null, IDX = null;      // ALL[k] = [c1,c2]; RP[k] = preflop percentile 0(best)..1; ORDER = indices strong→weak
  function init() {
    if (ALL) return;
    ALL = [];
    for (let i = 0; i < 52; i++) for (let j = i + 1; j < 52; j++) ALL.push([E.toCode(i), E.toCode(j)]);
    IDX = new Map(); ALL.forEach((h, k) => { IDX.set(h[0] + h[1], k); IDX.set(h[1] + h[0], k); });
    const ri = {}; RANK169.forEach((c, i) => { ri[c] = i; });
    ORDER = ALL.map((h, k) => k).sort((x, y) => ri[cls(ALL[x])] - ri[cls(ALL[y])]);
    RP = new Array(ALL.length);
    ORDER.forEach((k, pos) => { RP[k] = pos / ALL.length; });
  }
  function combos() { init(); return ORDER.map(k => ALL[k]); }
  const blocked = (h, dead) => dead.includes(h[0]) || dead.includes(h[1]);
  // spec: number = top-X% by preflop rank (legacy), or array of 1326 weights
  function sampler(spec, dead, rand) {
    init();
    const idx = [], cum = []; let tot = 0;
    if (typeof spec === 'number') {
      const n = Math.max(12, Math.round(ALL.length * spec));
      for (let i = 0; i < n; i++) { const k = ORDER[i]; if (!blocked(ALL[k], dead)) { idx.push(k); tot += 1; cum.push(tot); } }
    } else {
      for (let k = 0; k < ALL.length; k++) { const w = spec[k]; if (w > 0 && !blocked(ALL[k], dead)) { idx.push(k); tot += w; cum.push(tot); } }
    }
    if (!idx.length) return null;
    return () => { const x = rand() * tot; let lo = 0, hi = cum.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < x) lo = m + 1; else hi = m; } return ALL[idx[lo]]; };
  }
  // 본전 폭(회의 #21): 프리플랍 1:1 올인에서, 상대가 상위 몇 %까지 넓게 올인해야 내 승률이 본전에 닿는가.
  //   p*(h) = min{ p : e(h, 상위 p) ≥ need }, e = Σ n(i)·EQ[h][i] / Σ n(i), n(i) = 내 카드와 안 겹치는 조합 수. 표는 eq169.js, 순서는 RANK169.
  //   반환 { p, flips }: p가 null이면 아무 패로나 올인해도 본전 미달. flips > 1(경계가 둘 이상)이면 문장을 쓰지 않는다. 채점에는 쓰지 않는다.
  let EQT = null;
  function eq169(i, j) { if (i === j) return 0.5; const a = Math.min(i, j), b = Math.max(i, j), v = EQT[a * 168 - a * (a - 1) / 2 + b - a - 1] / 255; return i < j ? v : 1 - v; }
  function breakevenWidth(me, need) {
    if (!root.EQ169 || !me || me.length < 2 || !(need > 0)) return null;
    init(); if (!EQT) { const s = atob(root.EQ169); EQT = new Uint8Array(s.length); for (let k = 0; k < s.length; k++) EQT[k] = s.charCodeAt(k); }
    const n = new Array(169).fill(0), all = new Array(169).fill(0), h = RANK169.indexOf(cls(me));
    ALL.forEach(c => { const i = RANK169.indexOf(cls(c)); all[i]++; if (!blocked(c, me)) n[i]++; });
    let s = 0, t = 0, used = 0, p = null, prev = null, flips = 0;
    for (let i = 0; i < 169; i++) { s += n[i] * eq169(h, i); t += n[i]; used += all[i]; if (used < 36) continue; const ok = s / t >= (prev ? need - 0.01 : need);   // 1%p 안의 되돌림은 표 오차로 본다
      if (ok && p === null) p = used / 1326; if (prev !== null && ok !== prev) flips++; prev = ok; }
    if (p !== null && !prev) flips = 9;
    return { p, flips };
  }
  function rangeCombos(spec, dead) {           // list form (legacy callers)
    init();
    if (typeof spec === 'number') { const n = Math.max(12, Math.round(ALL.length * spec)); return ORDER.slice(0, n).map(k => ALL[k]).filter(h => !blocked(h, dead)); }
    return ALL.filter((h, k) => spec[k] > 0.05 && !blocked(h, dead));
  }
  function specKey(spec) {
    if (typeof spec === 'number') return 'p' + Math.round(spec * 1000);
    let h = 0; for (let k = 0; k < spec.length; k++) if (spec[k]) h = (h + Math.round(spec[k] * 1000) * ((k * 2654435761) % 1000003)) % 2147483647;
    return 'w' + h;
  }
  // equity of hand vs a range (spec) on board (Monte Carlo, seeded → deterministic)
  // 리버 전수 열거 (회의 #12): 남은 카드가 없으므로 상대 레인지의 모든 콤보와 직접 견준다. 승·무·패 비율을 돌려준다.
  function riverWTL(hand, spec, board) {
    if (board.length !== 5 || !Array.isArray(spec)) return null;
    init();
    const st = strengths(board), my = E.evaluate(hand.concat(board).map(E.toInt));
    let w = 0, t = 0, l = 0;
    for (let k = 0; k < ALL.length; k++) {
      const x = spec[k]; if (!(x > 0) || st.sc[k] < 0 || blocked(ALL[k], hand)) continue;
      if (my > st.sc[k]) w += x; else if (my === st.sc[k]) t += x; else l += x;
    }
    const tot = w + t + l;
    return tot > 0 ? { w: w / tot, t: t / tot, l: l / tot } : null;
  }
  function eqVsRange(hand, spec, board, iters) {
    iters = iters || 2500;
    if (board.length === 5 && Array.isArray(spec)) {   // 리버는 표본 잡음 없이 정확히 (무승부는 반 승)
      const kx = 'evx|' + hand.join('') + '|' + specKey(spec) + '|' + board.join('');
      return E.memo(kx, () => { const r = riverWTL(hand, spec, board); return r ? r.w + r.t / 2 : 0.5; });
    }
    const key = 'evr|' + hand.join('') + '|' + specKey(spec) + '|' + board.join('') + '|' + iters;
    return E.memo(key, () => eqVsRangeRaw(hand, spec, board, iters, E.seeded(E.hashStr(key))));
  }
  function eqVsRangeRaw(hand, spec, board, iters, rand) {
    const dead = hand.concat(board);
    const pick = sampler(spec, dead, rand);
    if (!pick) return 0.5;
    const hI = hand.map(E.toInt), bI = board.map(E.toInt);
    let win = 0;
    for (let it = 0; it < iters; it++) {
      const oI = pick().map(E.toInt);
      const used = new Set(hI.concat(bI, oI));
      const full = bI.slice();
      while (full.length < 5) { const c = (rand() * 52) | 0; if (!used.has(c)) { used.add(c); full.push(c); } }
      const a = E.evaluate(hI.concat(full)), b = E.evaluate(oI.concat(full));
      win += a > b ? 1 : a === b ? 0.5 : 0;
    }
    return win / iters;
  }
  const rangeOf = (S, p) => (S.rw && S.rw[p]) || S.oppRange[p];
  // 모델 레인지 안에서 특정 핸드가 차지하는 확률 (관찰자가 보는 카드 dead 제외) — 레인지 모델의 로그 점수 계산용
  function handProb(S, p, cards, dead) {
    init(); const w = S.rw && S.rw[p], c0 = cards[0], c1 = cards[1];
    let tot = 0, mine = null, n = 0;
    for (let k = 0; k < ALL.length; k++) { const h = ALL[k]; if (blocked(h, dead)) continue; const x = w ? w[k] : 1; tot += x; n++; if ((h[0] === c0 && h[1] === c1) || (h[0] === c1 && h[1] === c0)) mine = x; }
    return mine === null || tot <= 0 ? null : { p: mine / tot, uniform: 1 / n };
  }

  // ---------- positions ----------
  // preflop action order for an N-handed table
  const SEAT_ORDER = {
    2: ['BTN', 'BB'], 3: ['BTN', 'SB', 'BB'], 4: ['CO', 'BTN', 'SB', 'BB'], 5: ['HJ', 'CO', 'BTN', 'SB', 'BB'],
    6: ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'], 7: ['UTG', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'],
    8: ['UTG', 'UTG+1', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'], 9: ['UTG', 'UTG+1', 'UTG+2', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'],
    10: ['UTG', 'UTG+1', 'UTG+2', 'MP', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'] };
  // approximate raise-first-in frequency by position (standard tournament charts, ~20–40BB, 8–9 handed)
  const RFI = { UTG: 0.13, 'UTG+1': 0.15, 'UTG+2': 0.17, MP: 0.18, LJ: 0.19, HJ: 0.23, CO: 0.29, BTN: 0.45, SB: 0.40 };
  function rfiFor(S, p) {
    if (S.hu) return 0.85;
    const pos = S.pos[p], n = S.playersLeft || 9;
    let r = RFI[pos] || 0.25;
    if (n <= 6) r *= 1.25; if (n <= 4) r *= 1.25;   // shorter tables open wider
    return Math.min(0.9, r);
  }
  // in position = acts last postflop
  const isIP = (S, p) => p !== S.postFirst;
  // 실현률은 realizeFactor 하나로 통일했다(회의 후속). 예전 이름은 별칭으로 남긴다.
  const realization = (S, p) => realizeFactor(S, p, false);

  // hole cards of p; if unknown in the record (laydown never shown), sample once from p's estimated range and keep it
  function cardsOf(S, hand, p) {
    const c = hand.players[p].cards; if (c) return c;
    S.assumed = S.assumed || {};
    if (!S.assumed[p]) {
      const dead = (hand.players[1 - p].cards || []).concat(S.runBoard || []);
      const pick = sampler(rangeOf(S, p) || 0.3, dead, E.seeded(E.hashStr('assume|' + hand.id + '|' + p + '|' + (S.log || []).length)));
      S.assumed[p] = pick ? pick() : rangeCombos(0.3, dead)[0];
    }
    return S.assumed[p];
  }
  const known = (hand, p) => !!hand.players[p].cards;
  // equity of p vs the opponent's real cards, or vs their estimated range when the cards were never shown
  function eqVsOpp(S, hand, p, board, iters) {
    const o = 1 - p;
    if (known(hand, o)) return E.equity([cardsOf(S, hand, p), hand.players[o].cards], board, { iters: iters || 15000 }).equity[0];
    return eqVsRange(cardsOf(S, hand, p), rangeOf(S, o), board, Math.min(4000, iters || 3000));
  }

  // ---------- state ----------
  function fullBoard(hand) {
    const b = hand.board || {};
    const real = (b.flop || []).concat(b.turn ? [b.turn] : [], b.river ? [b.river] : []);
    const used0 = real.concat(hand.players[0].cards || [], hand.players[1].cards || []);
    // 기록되지 않은 보드 카드는 핸드 ID로 시드를 고정해 채운다(재생마다 같은 카드).
    // 기록된 승자(hand.winner: 0/1, 무승부 -1)가 있으면 그 결과와 맞는 카드만 쓴다 — 가상 카드 때문에 실제 패자가 이기는 일을 막는다.
    const rand = E.seeded(E.hashStr('fb|' + hand.id));
    const both = hand.players[0].cards && hand.players[1].cards;
    let out = real.slice();
    for (let t = 0; t < 400; t++) {
      const used = new Set(used0); out = real.slice();
      while (out.length < 5) { const c = E.toCode((rand() * 52) | 0); if (!used.has(c)) { used.add(c); out.push(c); } }
      if (real.length === 5 || hand.winner == null || !both) break;
      const s0 = E.evaluate(hand.players[0].cards.concat(out).map(E.toInt)), s1 = E.evaluate(hand.players[1].cards.concat(out).map(E.toInt));
      if ((s0 > s1 ? 0 : s1 > s0 ? 1 : -1) === hand.winner) break;
    }
    return { cards: out, realCount: real.length };
  }
  // Generalized two-player pot. Optional hand fields (multi-handed final-table pots):
  //   players[i].posted  — blind this player posted (0 / sb / bb)
  //   players[i].antePaid — ante this player paid (dead, goes to pot)
  //   deadMoney — chips in the pot from players who folded (their blinds/antes)
  //   preflopFirst / postflopFirst — index (0|1) acting first on each street
  // Without them, heads-up defaults apply (BTN = SB acts first preflop, BB first postflop).
  function create(hand, side) {
    const P = hand.players;
    let btn = P.findIndex(p => p.pos === 'BTN');
    const bbIdx = P.findIndex(p => p.pos === 'BB');
    const hu = P.every(p => p.posted === undefined) && btn >= 0 && bbIdx >= 0;
    const pre = hand.preflopFirst != null ? hand.preflopFirst : (hu ? btn : (bbIdx >= 0 ? 1 - bbIdx : 0));
    const post = hand.postflopFirst != null ? hand.postflopFirst : (hu ? bbIdx : 1 - pre);
    const fb = fullBoard(hand);
    const S = { handId: hand.id, side, opp: 1 - side, btn, bbp: post, preFirst: pre, postFirst: post, bb: hand.blinds.bb,
      stacks: P.map(p => p.stack), committed: [0, 0], pot: hand.deadMoney || 0, street: 'preflop', board: [],
      runBoard: fb.cards, realBoardCount: fb.realCount, toAct: pre, acted: [false, false], lastRaise: hand.blinds.bb,
      ai: 0, branched: false, branchAt: null, folded: null, done: false, winner: null,
      oppRange: [1, 1], log: [], decisions: [], hu, pos: P.map(p => p.pos), playersLeft: hand.playersLeft || (hu ? 2 : 0) };
    const take = (p, x) => { const a = Math.min(x, S.stacks[p]); S.stacks[p] -= a; return a; };
    if (hu) {
      const ante = hand.blinds.ante || 0;
      if (ante) (hand.blinds.anteType === 'each' ? [0, 1] : [bbIdx]).forEach(p => { S.pot += take(p, ante); });
      S.committed[btn] += take(btn, hand.blinds.sb); S.committed[bbIdx] += take(bbIdx, hand.blinds.bb);
    } else {
      P.forEach((p, i) => { if (p.antePaid) S.pot += take(i, p.antePaid); if (p.posted) S.committed[i] += take(i, p.posted); });
    }
    return S;
  }
  const potTotal = S => S.pot + S.committed[0] + S.committed[1];
  const floorBet = S => (S.street === 'preflop' ? S.bb : 0);
  function legal(S, p) {
    const maxC = Math.max(...S.committed, floorBet(S));
    const toCall = Math.min(maxC - S.committed[p], S.stacks[p]);
    const maxTo = S.committed[p] + S.stacks[p];
    const minTo = Math.min(maxC + Math.max(S.lastRaise, S.bb), maxTo);
    const oppCovered = S.stacks[1 - p] === 0;
    // 상대 베팅이 내 스택을 넘으면(커버당함) 넘는 만큼은 콜해도 걸리지 않고 상대에게 돌아간다.
    // pot은 이 초과분을 뺀 '실질 팟' — 필요 승률·팟 오즈·SPR은 모두 이 값으로 계산한다. 원래 합계는 potRaw.
    const excess = Math.max(0, maxC - S.committed[p] - toCall);
    return { toCall, canCheck: toCall === 0, canRaise: S.stacks[p] > toCall && !oppCovered, minTo, maxTo, maxC, pot: potTotal(S) - excess, potRaw: potTotal(S), excess };
  }
  function cat(act) { return act === 'fold' ? 'fold' : act === 'check' || act === 'call' ? 'passive' : 'aggr'; }

  // apply {act,to} by player p. Returns list of events. Mutates S.
  function apply(S, p, a) {
    const ev = [];
    const maxBefore = Math.max(...S.committed, floorBet(S));
    let act = a.act, put = 0;
    if (act === 'fold') { S.folded = p; S.done = true; S.winner = 1 - p; ev.push({ t: 'act', p, act }); }
    else if (act === 'check') { S.acted[p] = true; ev.push({ t: 'act', p, act }); }
    else {
      let to;
      if (act === 'call') to = Math.min(maxBefore, S.committed[p] + S.stacks[p]);
      else if (act === 'allin') to = S.committed[p] + S.stacks[p];
      else to = Math.min(a.to, S.committed[p] + S.stacks[p]);
      if (act !== 'call' && to <= maxBefore) act = 'call', to = Math.min(maxBefore, S.committed[p] + S.stacks[p]);
      put = Math.max(0, to - S.committed[p]);
      S.stacks[p] -= put; S.committed[p] += put;
      if (S.committed[p] > maxBefore) {
        S.lastRaise = Math.max(S.lastRaise, S.committed[p] - maxBefore);
        S.acted = [false, false];
        if (act === 'call') act = 'raise';
      }
      if (S.stacks[p] === 0 && act !== 'call') act = 'allin';
      S.acted[p] = true;
      ev.push({ t: 'act', p, act, put, to: S.committed[p], allin: S.stacks[p] === 0 });
    }
    S.log.push({ street: S.street, p, act, to: S.committed[p], put });
    if (S.done) { ev.push(...collect(S)); return ev; }
    S.toAct = 1 - p;
    const o = 1 - p;
    const equal = S.committed[0] === S.committed[1];
    const someoneAllin = S.stacks[0] === 0 || S.stacks[1] === 0;
    const roundOver = (S.acted[0] && S.acted[1] && (equal || someoneAllin)) ||
      (act === 'call' && someoneAllin) || (S.stacks[o] === 0 && S.committed[p] >= S.committed[o] && S.acted[p]);
    if (roundOver) {
      ev.push(...collect(S));
      if (S.stacks[0] === 0 || S.stacks[1] === 0 || S.street === 'river') {
        // run out. 올인으로 끝난 판은 표시해 둔다(화면이 '왜 쇼다운인지'를 말할 수 있게)
        S.allinShow = S.stacks[0] === 0 || S.stacks[1] === 0;
        if (S.allinShow && S.board.length < 5) ev.push({ t: 'runout', from: S.street });
        while (S.board.length < 5) ev.push(...dealStreet(S));
        showdown(S); ev.push({ t: 'showdown', winner: S.winner });
      } else {
        ev.push(...dealStreet(S));
        S.toAct = S.postFirst; S.acted = [false, false]; S.lastRaise = S.bb;
      }
    }
    return ev;
  }
  function collect(S) {
    // return uncalled excess
    const [a, b] = S.committed;
    const ev = [];
    if (a !== b) {
      const hi = a > b ? 0 : 1, diff = Math.abs(a - b);
      S.committed[hi] -= diff; S.stacks[hi] += diff; ev.push({ t: 'refund', p: hi, amt: diff });
    }
    const amts = S.committed.slice();
    S.pot += amts[0] + amts[1]; S.committed = [0, 0];
    ev.push({ t: 'collect', amts });
    if (S.done && S.folded !== null) { S.stacks[S.winner] += S.pot; ev.push({ t: 'award', p: S.winner, amt: S.pot }); }
    return ev;
  }
  function dealStreet(S) {
    const idx = STREETS.indexOf(S.street) + 1;
    S.street = STREETS[idx];
    const n = S.street === 'flop' ? 3 : 1;
    const cards = S.runBoard.slice(S.board.length, S.board.length + n);
    const fake = cards.map((c, k) => S.board.length + k >= S.realBoardCount);
    S.board.push(...cards);
    return [{ t: 'street', street: S.street, cards, fake }];
  }
  function showdown(S, hand) {
    S.done = true;
    S.needShowdown = true;
  }
  function resolveShowdown(S, hand) {
    const v = [0, 1].map(p => E.evaluate(cardsOf(S, hand, p).concat(S.board).map(E.toInt)));
    S.winner = v[0] > v[1] ? 0 : v[1] > v[0] ? 1 : -1;
    if (S.winner >= 0) S.stacks[S.winner] += S.pot;
    else { S.stacks[0] += Math.floor(S.pot / 2); S.stacks[1] += S.pot - Math.floor(S.pot / 2); }
    S.needShowdown = false;
    return S.winner;
  }

  // ---------- range read of a player from their actions ----------
  // 콤보별 현재 강도: 프리플랍은 169 순위, 포스트플랍은 보드 위 메이드 핸드 점수 + 드로우 여부
  function strengths(board) {
    init();
    const bI = board.map(E.toInt), sc = new Array(ALL.length), draw = new Array(ALL.length);
    const river = board.length >= 5;
    for (let k = 0; k < ALL.length; k++) {
      const h = ALL[k];
      if (blocked(h, board)) { sc[k] = -1; draw[k] = false; continue; }
      const cs = h.map(E.toInt).concat(bI);
      sc[k] = E.evaluate(cs);
      draw[k] = false;
      if (!river && E.category(sc[k]) < 4) {
        const suit = [0, 0, 0, 0]; let mask = 0;
        cs.forEach(c => { suit[c & 3]++; mask |= 1 << (c >> 2); });
        if (suit.some(n => n === 4)) draw[k] = true;       // 플러시 드로우
        else {                                              // 오픈엔디드/더블거트샷: 완성 랭크가 2개 이상
          let outs = 0;
          for (let r = 0; r < 13; r++) if (!(mask & (1 << r))) { const m = mask | (1 << r), mm = (m << 1) | ((m >> 12) & 1); for (let hi = 13; hi >= 4; hi--) if (((mm >> (hi - 4)) & 31) === 31) { outs++; break; } }
          if (outs >= 2) draw[k] = true;
        }
      }
    }
    return { sc, draw };
  }
  // 현재 가중 레인지 안에서의 백분위(0 = 가장 강함)
  function percentiles(w, key) {
    const idx = []; let tot = 0;
    for (let k = 0; k < w.length; k++) if (w[k] > 0 && key[k] >= 0) { idx.push(k); tot += w[k]; }
    idx.sort((x, y) => key[y] - key[x]);
    const q = new Array(w.length).fill(1); let acc = 0;
    idx.forEach(k => { q[k] = tot ? (acc + w[k] / 2) / tot : 1; acc += w[k]; });
    return q;
  }
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  // 레인지 모델 모수 θ (research/judgment-math.md §3). 1이 기본값이며 스타일·보정은 이 배율로 표현한다.
  //   k = 프리플랍 레이즈 레인지 폭, v = 포스트플랍 밸류 컷, b = 블러프 비중, c = 콜 레인지 폭,
  //   e = 포스트플랍 레인지 밖 핸드 누수, ep = 프리플랍 누수(회의 #3: 프리플랍과 포스트플랍을 분리)
  const TH0 = { k: 1, v: 1, b: 1, c: 1, e: 1, ep: 1 };
  // 기본값(회의 #3 R3, 'TV 코퍼스 보정'): 밸류 컷 0.8배, 포스트플랍 누수 4배, 블러프 비중은 맥락별 —
  //   헤즈업 3, 헤즈업이 아니면 플랍·턴 2 · 리버 1.5. 실제 상대 패 대비 승률의 편향이 맥락별로 0에 가깝도록 맞춘 값이다.
  //   화제가 된 핸드 위주의 코퍼스로 맞췄으므로 실전 모집단보다 블러프가 많을 수 있다. 원래 값은 { v: 1, e: 1, b: 1 }.
  const ctxB = S => (!S || S.street === 'preflop') ? 1 : S.hu ? 3 : S.street === 'river' ? 1.5 : 2;
  const thetaOf = S => Object.assign({}, TH0, { v: 0.8, e: 4, b: ctxB(S) }, root.POKER_THETA || {}, (S && S.theta) || {});
  // 버블 팩터 구간(10·50·90 백분위). 전원 스택을 모를 때 쓰는 표 — engine.bubbleFactor로 상금표 2종 × 무작위 스택 분포에서 계산 (회의 #3 R5).
  //   열: 남은 인원 7~9 / 4~6 / 3. 스택 순위(평균 대비 숏 <0.6, 빅 >1.6)를 모르면 가능한 순위를 감싼 넓은 구간을 쓴다.
  const BF_TABLE = {
    cover: { big: [[1.04, 1.15, 1.47], [1.02, 1.10, 1.35], [1.01, 1.04, 1.08]], mid: [[1.07, 1.25, 1.57], [1.05, 1.20, 1.48], [1.03, 1.10, 1.26]], short: [[1.04, 1.19, 1.35], [1.04, 1.12, 1.26], [1.01, 1.03, 1.06]], any: [[1.04, 1.20, 1.57], [1.02, 1.14, 1.48], [1.01, 1.05, 1.26]] },
    covered: { big: [[1.99, 2.16, 2.50], [1.94, 2.21, 2.55], [1.17, 1.35, 1.77]], mid: [[1.56, 1.76, 2.02], [1.42, 1.67, 2.00], [1.17, 1.35, 1.77]], short: [[1.21, 1.44, 1.67], [1.13, 1.35, 1.67], [1.04, 1.13, 1.43]], any: [[1.21, 1.60, 2.02], [1.13, 1.50, 2.00], [1.04, 1.24, 1.77]] } };
  function bfBand(S, hand, p) {
    const n = hand.playersLeft || 2; if (S.hu || n < 3) return null;
    const o = 1 - p, covers = S.stacks[p] + S.committed[p] > S.stacks[o] + S.committed[o];
    const col = n >= 7 ? 0 : n >= 4 ? 1 : 2, rank = hand.players[p].stackRank || 'any';
    const b = BF_TABLE[covers ? 'cover' : 'covered'][rank][col];
    return { lo: b[0], mid: b[1], hi: b[2], covers, n, rank };
  }
  // 포스트플랍 베팅·레이즈의 가능도 ℓ(공격 | 핸드): 레인지 안 백분위 q가 밸류 컷 안이면 1, 드로우 0.6, 나머지는 블러프 비중.
  // updateRange(상대 패 읽기)와 modelDecide(컴퓨터 상대의 실제 행동)가 같은 함수를 써서, 화면 속 상대와 채점·풀이가 같은 상대를 가정한다.
  function aggrLikelihood(S, T, L, act, to, pot) {
    const size = (to - L.maxC) / pot;
    let vc = size < 0.4 ? 0.55 : size < 0.8 ? 0.42 : size < 1.2 ? 0.32 : 0.24;
    if (L.maxC > 0) vc *= 0.65;
    if (act === 'allin' || to >= L.maxTo) vc = Math.min(vc, 0.3);
    vc = Math.min(0.95, vc * T.v);
    // 블러프 비중: 리버는 놓친 드로우가 블러프로 바뀌므로 더 높게(실전 리버 블러프 빈도 반영)
    const bluffW = Math.min(1, (S.street === 'river' ? (size >= 0.8 ? 0.3 : 0.22) : 0.12) * T.b);
    const lik = (q, draw) => (q <= vc ? 1 : draw ? 0.6 : bluffW);
    lik.vc = vc; lik.size = size; lik.bluff = bluffW;   // 설명 필름용 기록(계산에는 쓰지 않음)
    return lik;
  }
  const ALT_B = [2 / 3, 1.5];   // 리버 블러프 배수의 낮은 끝·높은 끝 (회의 #12 R1)
  // 포스트플랍 행동 하나가 콤보별 가중치에 곱하는 배수 f(백분위, 드로우 여부). tr이 있으면 설명용 기록을 채운다.
  function postMult(S, T, L, a, aggr, to, pot, need, tr) {
    if (aggr) {
      const lik = aggrLikelihood(S, T, L, a.act, to, pot);
      if (tr) Object.assign(tr, { kind: 'bet', keep: lik.vc, size: lik.size, bluff: lik.bluff, raise: L.maxC > 0 });
      return lik;
    }
    if (a.act === 'call') {
      const f = Math.min(1, clamp(1.05 - 1.6 * need, 0.15, 0.85) * T.c), leak = Math.min(1, 0.04 * T.e);
      if (tr) Object.assign(tr, { kind: 'call', keep: f, need, leak });
      return (q, draw) => (q <= f ? (q < 0.06 ? 0.5 : 1) : draw ? 0.9 : leak);
    }
    if (a.act === 'check' && a.model && L.canRaise) {
      // 컴퓨터 상대의 체크: 베팅하지 않은 확률 1 − P(베팅 | 핸드)가 곧 가능도다(modelDecide와 같은 식).
      const lik = aggrLikelihood(S, T, L, 'bet', modelBetTo(S, L), pot);
      if (tr) { tr.kind = 'check'; tr.model = true; }
      return (q, draw) => Math.max(0, 1 - BET_SCALE * lik(q, draw));
    }
    if (a.act === 'check') { if (tr) tr.kind = 'check'; return q => (q < 0.1 ? 0.5 : 1); }
    return null;
  }
  // 회의 #14 5(a): 첫 진입 올인 쇼브 범위 = 헤즈업 칩 EV 내시 푸시 표(유효 스택 3~25BB × 데드 머니 0~1BB).
  //   표 값은 tools/audit/nash-table.js(nash.js, 표본 600)로 만든 값이고, 스택 축 → 데드 축 순서로 선형 보간한다(표 밖은 끝값).
  //   25BB를 넘으면 25BB 값에 (25/eff)^1.5를 곱한다 — 이 외삽은 근거가 약한 판단이다(푸시/폴드 균형 영역이 아니고 표본도 적다).
  //   헤즈업이 아니고 SB도 아닌 자리의 쇼브는 rfiFor보다 넓을 수 없다(뒤에 둘 이상 남음). 읽기와 컴퓨터의 콜(eq ≥ need)이 같은 범위를 쓴다.
  const NASH_ST = [3, 4, 5, 6, 8, 10, 12, 15, 20, 25], NASH_D = [0, 0.25, 0.5, 1];
  const NASH_T = [[0.777, 0.738, 0.712, 0.678, 0.617, 0.578, 0.527, 0.452, 0.400, 0.363],
                  [0.827, 0.771, 0.745, 0.734, 0.675, 0.622, 0.577, 0.522, 0.435, 0.394],
                  [0.860, 0.803, 0.779, 0.753, 0.698, 0.652, 0.616, 0.561, 0.461, 0.425],
                  [0.946, 0.859, 0.822, 0.809, 0.758, 0.710, 0.668, 0.627, 0.540, 0.466]];
  function lerpT(xs, ys, x) {
    if (x <= xs[0]) return ys[0];
    for (let i = 1; i < xs.length; i++) if (x <= xs[i]) { const u = (x - xs[i - 1]) / (xs[i] - xs[i - 1]); return ys[i - 1] + u * (ys[i] - ys[i - 1]); }
    return ys[ys.length - 1];
  }
  function nashPush(eff, dead) { return lerpT(NASH_D, NASH_D.map((d, j) => lerpT(NASH_ST, NASH_T[j], eff)), dead); }
  function shoveRange(S, p, eff) {
    const dead = S.pot / S.bb;   // 앤티 + 데드 머니(이미 낸 블라인드는 committed라 빠진다)
    let r = eff <= 25 ? nashPush(eff, dead) : nashPush(25, dead) * Math.pow(25 / eff, 1.5);
    if (!S.hu && S.pos[p] !== 'SB') r = Math.min(r, rfiFor(S, p));
    return clamp(r, 0.03, 0.95);
  }
  function updateRange(S, p, a, L) {
    init();
    if (a.act === 'fold') return;
    const T = thetaOf(S);
    S.rw = S.rw || [null, null];
    let w = S.rw[p] ? S.rw[p].slice() : new Array(ALL.length).fill(1);
    const w0 = w.slice();
    let tot0 = 0; for (let k = 0; k < w.length; k++) tot0 += w[k];
    const tr = { street: S.street, act: a.act, before: tot0 / ALL.length };   // 좁히기 기록(설명 필름용, 계산에는 쓰지 않음)
    const pot = Math.max(L.pot, 1), need = L.toCall > 0 ? L.toCall / (L.pot + L.toCall) : 0;
    const aggr = a.act === 'bet' || a.act === 'raise' || a.act === 'allin';
    const to = a.act === 'allin' ? L.maxTo : a.to || 0;
    const eff = Math.min(S.stacks[0] + S.committed[0], S.stacks[1] + S.committed[1]) / S.bb;
    if (S.street === 'preflop') {
      const firstIn = L.maxC <= S.bb && !(S.pos && S.pos[p] === 'BB');
      const shove0 = aggr && firstIn && (a.act === 'allin' || to >= L.maxTo);
      if (aggr && firstIn) { const r = clamp((shove0 ? shoveRange(S, p, eff) : rfiFor(S, p)) * T.k, 0.02, 1); Object.assign(tr, { kind: 'open', keep: r }, shove0 ? { shove: true, eff: Math.round(eff) } : {}); for (let k = 0; k < w.length; k++) w[k] *= RP[k] <= r ? 1 : Math.min(1, 0.02 * T.ep); }
      else {
        const key = RP.map(x => 1 - x), q = percentiles(w, key);
        if (aggr) {
          const allin = a.act === 'allin' || to >= L.maxTo;
          // 리레이즈 레인지(전체 핸드 대비, 표준 근사): 3벳 ~10%, 4벳 ~5%. 오픈에 대한 리쇼브는 스택 깊이에 따라.
          const raisesSoFar = (S.log || []).filter(x => x.street === 'preflop' && (x.act === 'raise' || x.act === 'allin' || x.act === 'bet')).length;
          const facingRaise = L.maxC > S.bb;
          const abs = allin
            ? (facingRaise ? (eff <= 12 ? 0.25 : eff <= 20 ? 0.15 : eff <= 35 ? 0.1 : 0.06) : (eff <= 12 ? 0.45 : eff <= 20 ? 0.3 : 0.18))
            : (raisesSoFar >= 2 ? 0.05 : 0.1);
          // 절대 기준(전체 1326 콤보의 상위 abs)과 현재 레인지 안의 상위 비율 중 더 좁은 쪽
          let curTot = 0; for (let k = 0; k < w.length; k++) curTot += w[k];
          const r = Math.min(1, abs * T.k * ALL.length / Math.max(1, curTot));
          Object.assign(tr, { kind: 'reraise', keep: abs * T.k, allin });
          for (let k = 0; k < w.length; k++) w[k] *= q[k] <= r ? 1 : Math.min(1, 0.03 * T.ep);
        } else if (a.act === 'call') {
          const f = Math.min(1, (firstIn ? 0.7 : clamp(1.1 - 1.8 * need, 0.08, 0.9)) * T.c);
          Object.assign(tr, { kind: 'pcall', keep: f, need });
          for (let k = 0; k < w.length; k++) w[k] *= q[k] <= f ? (q[k] < 0.12 * f ? 0.6 : 1) : Math.min(1, 0.02 * T.ep);
        }
      }
    } else {
      const st = strengths(S.board), q = percentiles(w, st.sc);
      for (let k = 0; k < w.length; k++) if (st.sc[k] < 0) w[k] = 0;
      { let tb = 0; for (let k = 0; k < w.length; k++) tb += w[k]; tr.board = tb / ALL.length; }   // 보드와 겹치는 패를 뺀 직후(설명용)
      const f = postMult(S, T, L, a, aggr, to, pot, need, tr);
      if (f) for (let k = 0; k < w.length; k++) w[k] *= f(q[k], st.draw[k]);
      // 회의 #12 R1: 리버에서는 블러프 배수를 2/3배·1.5배로 바꾼 레인지도 나란히 갱신한다.
      //   이 코퍼스가 구별하지 못하는 범위(평균 편향 ±2SE) 안에서 판정이 갈리는지 보려는 것이다. ③의 가상 가지(S.noAlt)에서는 생략.
      if (S.street === 'river' && !S.noAlt) {
        S.rwAlt = S.rwAlt || [null, null];
        const prev = S.rwAlt[p] || [w0, w0];
        S.rwAlt[p] = ALT_B.map((kb, i) => {
          const v = prev[i].slice(); for (let k = 0; k < v.length; k++) if (st.sc[k] < 0) v[k] = 0;
          const fv = postMult(S, Object.assign({}, T, { b: T.b * kb }), L, a, aggr, to, pot, need, null);
          if (fv) { const qv = percentiles(v, st.sc); for (let k = 0; k < v.length; k++) v[k] *= fv(qv[k], st.draw[k]); }
          return v.map(x => Math.round(x * 1000) / 1000);
        });
      }
    }
    let tot = 0; for (let k = 0; k < w.length; k++) tot += w[k];
    S.rw[p] = w.map(x => Math.round(x * 1000) / 1000);
    S.oppRange[p] = Math.max(0.01, tot / ALL.length);
    tr.after = tot / ALL.length; if (!tr.kind) tr.kind = S.street === 'preflop' && a.act === 'check' ? 'pcheck' : 'other';
    S.rt = S.rt || [[], []]; S.rt[p].push(tr);
  }

  // 블러프·세미 블러프 해설: 승률 구간으로 말을 고르고, '가끔' 대신 실제 빈도를 말한다.
  function bluffWhy(sel, eq, pct, raise) {
    const freq = sel.prob >= 0.85 ? '거의 언제나' : sel.prob >= 0.6 ? '열에 예닐곱 번' : sel.prob >= 0.4 ? '절반쯤' : sel.prob >= 0.2 ? '네댓 번에 한 번쯤' : '드물게';
    const verb = raise ? '레이즈' : '베팅';
    let core;
    if (sel.kind === 'draw') core = `지금 이길 확률은 ${pct(eq)}쯤이지만 아직 맞출 카드가 남은 패예요. 상대가 접으면 바로 이기고, 따라와도 역전할 수 있어서 <b>세미 블러프로 ${verb}</b>했어요`;
    else if (eq >= 0.35) core = `이길 확률이 ${pct(eq)}쯤인 어중간한 패예요. 상대가 더 좋은 패를 접게 만들려고 <b>블러프 성격의 ${verb}</b>를 했어요`;
    else core = `이길 확률이 ${pct(eq)}쯤밖에 안 돼서 쇼다운으로는 거의 못 이기는 패예요. 상대가 접어 주길 바라고 <b>블러프로 ${verb}</b>했어요`;
    return `${core}. 이 상대는 이런 패로 ${freq} ${verb}해요. 대회 영상 핸드에 맞춘 상대라 블러프가 많은 편이고, 실전의 낮은 판돈 상대는 큰 베팅에 블러프를 훨씬 적게 섞어요.`;
  }
  // ---------- opponent model ----------
  // 포스트플랍 베팅·레이즈는 updateRange와 같은 가능도(aggrLikelihood)에서 뽑는다(회의 후속: 상대 모델과 채점 모델 일치).
  //   P(공격 | 핸드) = scale × ℓ(핸드). 사후 레인지는 ℓ의 비율에만 의존하므로 scale을 바꿔도 읽기와 행동은 계속 일치한다.
  //   베팅은 BET_SCALE, 레이즈는 RAISE_SCALE(밸류도 가끔 체크·콜로 숨김 — 블러프가 과하지 않게).
  //   난수는 핸드·상태·카드로 시드를 고정해 같은 장면은 같은 행동을 한다.
  // BET_SCALE 0.6: 체크를 받았을 때 베팅 빈도가 실제 프로(35%)와 비슷해지도록(1이면 66%). 사후 레인지는 비율에만 의존하므로 읽기와의 일치는 그대로다.
  const BET_SCALE = 0.6, RAISE_SCALE = 0.4;
  let LAST_MIX = null;   // 이번 결정이 섞인 전략이었는지(0 < P < 1) — evaluateOption이 두 갈래 기대값을 낼 때 쓴다
  // 체크를 받은 뒤 컴퓨터 상대의 베팅 크기(팟의 3분의 2, 칩이 적으면 올인). updateRange가 체크를 읽을 때도 같은 크기를 쓴다.
  function modelBetTo(S, L) {
    const spr = Math.min(S.stacks[0], S.stacks[1]) / Math.max(L.pot, 1);
    return spr < 1.2 ? L.maxTo : Math.min(L.maxTo, Math.max(L.minTo, Math.round(L.maxC + L.pot * 0.66)));
  }
  function postflopAggr(S, hand, p, L, to, scale, force) {
    init();
    const me = cardsOf(S, hand, p), k = IDX.get(me[0] + me[1]);
    const T = thetaOf(S), st = strengths(S.board);
    const w0 = (S.rw && S.rw[p]) || new Array(ALL.length).fill(1);
    const w = w0.map((x, i) => (st.sc[i] < 0 ? 0 : x));
    if (!(w[k] > 0)) w[k] = 0.001;                 // 레인지 밖 카드(실제 기록)도 백분위를 매길 수 있게
    const q = percentiles(w, st.sc);
    const lik = aggrLikelihood(S, T, L, to >= L.maxTo ? 'allin' : 'bet', to, Math.max(L.pot, 1));
    const l = lik(q[k], st.draw[k]);
    const prob = Math.min(1, scale * l);
    const u = E.seeded(E.hashStr('md|' + hand.id + '|' + p + '|' + (S.log || []).length + '|' + S.board.join('') + '|' + me.join('')))();
    const go = force === undefined ? u < prob : force;
    if (prob > 0 && prob < 1) LAST_MIX = { prob, go };
    return { go, prob, kind: l >= 1 ? 'value' : st.draw[k] ? 'draw' : 'bluff', q: q[k], l };
  }
  // Returns {act,to,why,principles,eq,need,rangePct}
  function modelDecide(S, hand, p, force) {
    LAST_MIX = null;
    const m = modelDecideRaw(S, hand, p, force); m.model = true;
    if (LAST_MIX) { m.mix = LAST_MIX.prob; m.mixGo = LAST_MIX.go; }
    return m;
  }
  function modelDecideRaw(S, hand, p, force) {
    const L = legal(S, p);
    const me = cardsOf(S, hand, p);
    const villain = 1 - p;
    const rp = S.oppRange[villain];
    const eq = eqVsRange(me, rangeOf(S, villain), S.board, 2500);
    const pct = x => (x * 100).toFixed(0) + '%';
    const rTxt = `상대가 지금까지 친 걸 보면, 들고 있을 만한 패는 전체에서 강한 쪽 ${pct(rp)}쯤으로 보여요`;
    const spr = Math.min(S.stacks[0], S.stacks[1]) / Math.max(L.pot, 1);
    const posTxt = isIP(S, p) ? '플랍부터 나중에 행동하는 자리라는 점' : '플랍부터 먼저 행동해야 하는 자리라는 점';
    if (L.toCall > 0) {
      const need = L.toCall / (L.pot + L.toCall) / realizeFactor(S, p, S.stacks[villain] === 0 || L.toCall >= S.stacks[p]);
      const shoveR = spr < 1.5 || L.maxTo <= L.pot * 2.5;
      const toR = shoveR ? L.maxTo : Math.min(L.maxTo, Math.max(L.minTo, Math.round(L.maxC * 3)));
      const sel = S.street === 'preflop' || !L.canRaise ? null : postflopAggr(S, hand, p, L, toR, RAISE_SCALE, force);
      if (sel && sel.go && sel.kind !== 'value') {
        return { act: toR >= L.maxTo ? 'allin' : 'raise', to: toR, eq, need, rangePct: rp, bluff: true,
          why: `${rTxt}. ${bluffWhy(sel, eq, pct, true)}`,
          principles: ['range_thinking', 'bet_sizing'] };
      }
      if (sel ? sel.go : (eq >= 0.62 && L.canRaise)) {
        const shove = shoveR, to = toR;
        return { act: to >= L.maxTo ? 'allin' : 'raise', to, eq, need, rangePct: rp,
          why: `${rTxt}. 그 패들을 상대로 이길 확률이 ${pct(eq)}나 돼요. 본전 승률 ${pct(need)}를 훌쩍 넘으니, 그냥 콜하기보다 <b>레이즈해서 더 받아 내는</b> 쪽을 골랐어요${shove ? '. 남은 칩이 팟에 비해 적어서 아예 올인이에요' : ''}.`,
          principles: ['range_thinking', 'value_bet', shove ? 'spr' : 'bet_sizing'] };
      }
      if (eq >= need) return { act: 'call', to: L.maxC, eq, need, rangePct: rp,
        why: `${rTxt}. ${bbS(S, L.toCall)}를 내고 ${bbS(S, L.pot + L.toCall)}를 노리는 콜이라, ${posTxt}까지 넣어도 ${pct(need)}만 이기면 본전이에요. 이길 확률은 ${pct(eq)}쯤이니 <b>콜이 남는 장사</b>예요.`,
        principles: ['pot_odds', 'range_thinking', 'equity_realization'] };
      return { act: 'fold', to: 0, eq, need, rangePct: rp,
        why: `${rTxt}. 이길 확률은 ${pct(eq)}쯤인데, ${posTxt}까지 넣으면 ${pct(need)}는 이겨야 본전이에요. 따라가면 길게 봐서 손해라 <b>접었어요</b>.`,
        principles: ['pot_odds', 'range_thinking'] };
    }
    // no bet to face
    const toB = modelBetTo(S, L), shoveB = toB >= L.maxTo;
    const selB = S.street === 'preflop' || !L.canRaise ? null : postflopAggr(S, hand, p, L, toB, BET_SCALE, force);
    if (selB && selB.go && selB.kind !== 'value') {
      return { act: toB >= L.maxTo ? 'allin' : (L.maxC > 0 ? 'raise' : 'bet'), to: toB, eq, need: 0, rangePct: rp, bluff: true,
        why: `${rTxt}. ${bluffWhy(selB, eq, pct, false)}`,
        principles: ['range_thinking', 'bet_sizing'] };
    }
    if (selB ? selB.go : (L.canRaise && eq >= 0.6)) {
      const shove = shoveB, to = toB;
      return { act: to >= L.maxTo ? 'allin' : (L.maxC > 0 ? 'raise' : 'bet'), to, eq, need: 0, rangePct: rp,
        why: `${rTxt}. 그 패들을 상대로 ${pct(eq)}쯤 이기고 있으니, 더 약한 패한테 받아 내려고 <b>베팅</b>했어요(팟의 3분의 2쯤)${shove ? '. 남은 칩이 적어서 올인이에요' : ''}.`,
        principles: ['value_bet', 'bet_sizing', 'range_thinking'] };
    }
    return { act: 'check', to: 0, eq, need: 0, rangePct: rp,
      why: `${rTxt}. 이길 확률은 ${pct(eq)}쯤이에요. 여기서 베팅하면 나보다 약한 패는 접고 강한 패만 따라올 테니, <b>체크로 판을 키우지 않기로</b> 했어요.`,
      principles: ['pot_control', 'range_thinking'] };
  }

  // ---------- step: what the next actor does (non-user) ----------
  // For the actual line: returns actual action if not branched.
  function actualNext(S, hand) {
    if (S.branched) return null;
    const a = hand.actions[S.ai];
    if (!a || a.street !== S.street || a.p !== S.toAct) return null;
    return a;
  }
  // compare user's choice with the actual action; returns {match, snapTo}
  function matchActual(S, hand, choice) {
    const a = actualNext(S, hand);
    if (!a) return { match: false, actual: null };
    const L = legal(S, S.toAct);
    const proTo = a.act === 'allin' ? L.maxTo : a.act === 'call' ? L.maxC : a.to || 0;
    const proAct = (a.act === 'raise' || a.act === 'bet') && proTo >= L.maxTo ? 'allin' : a.act;
    if (cat(choice.act) !== cat(proAct)) return { match: false, actual: a, proAct, proTo };
    if (cat(proAct) === 'aggr') {
      const r = choice.to / Math.max(proTo, 1);
      if (r < 0.75 || r > 1.33) return { match: false, actual: a, proAct, proTo, sizeOnly: true };
    }
    return { match: true, actual: a, proAct, proTo };
  }

  // ---------- option analysis at a decision state ----------
  // 회의 #17 F-13: 크기는 금액순으로, 화면 단위(0.1BB, 100BB 이상은 1BB)가 같으면 한 줄만. 라벨에는 금액을 넣지 않는다(표가 붙인다).
  //   extra = [{ to, lb, tag }]: ③이 프로(또는 나)의 실제 크기를 표에 더할 때 쓴다(회의 #17 F-04). 같은 화면 금액의 기본 크기가 있으면 그 줄에 tag만 붙인다.
  const shownBB = (S, to) => { const v = to / S.bb; return Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 10) / 10; };
  function optionsAt(S, extra) {
    const p = S.toAct, L = legal(S, p), out = [];
    if (L.toCall > 0) out.push({ act: 'fold', to: 0, label: '폴드' });
    out.push(L.canCheck ? { act: 'check', to: 0, label: '체크' } : { act: 'call', to: L.maxC, label: '콜' });
    if (L.canRaise) {
      const sizes = [];
      [['half', 0.5, '½팟'], ['pot', 1, '팟']].forEach(([k, f, lb]) => sizes.push({ to: Math.round(L.maxC + (L.pot + L.toCall) * f), lb }));
      if (S.street === 'preflop' && L.maxC <= S.bb * 1.01) sizes.push({ to: Math.round(S.bb * 2.5), lb: '기본 오픈' });   // '레이즈 2.5배 2.5BB'처럼 같은 수가 두 번 읽히지 않게
      else if (L.maxC > 0) sizes.push({ to: Math.round(L.maxC * 2.5), lb: '2.5배' });
      const ex = (extra || []).filter(s => s && s.to > 0);
      const seen = new Map(), allinKey = shownBB(S, L.maxTo), rows = [];
      ex.concat(sizes).forEach(s => {
        const to = Math.max(L.minTo, Math.min(s.to, L.maxTo)), k = shownBB(S, to);
        if (to >= L.maxTo || k === allinKey) return;
        if (seen.has(k)) { const r = seen.get(k); if (s.tag && !r.tag) r.tag = s.tag; return; }
        const r = { to, lb: s.lb, tag: s.tag || null }; seen.set(k, r); rows.push(r);
      });
      rows.sort((a, b) => a.to - b.to).forEach(r => out.push({ act: L.maxC > 0 ? 'raise' : 'bet', to: r.to, label: `${L.maxC > 0 ? '레이즈' : '벳'} ${r.lb}`, tag: r.tag }));
      out.push({ act: 'allin', to: L.maxTo, label: '올인' });
    }
    return out;
  }
  // 회의 #17 F-04: ③ 판정. 모델 한계 행(상대 폴드율 0.5 이상으로 센 값)은 '최고 EV'·판정 비교에서 뺀다.
  //   rows = [{ o, r: { ev, evs, modelFolds } }], pro = 프로 행(가장 가까운 한 줄) → { bestSafe, limit:[모델 한계 행], verdict: 'good'|'split'|'hold'|null }
  const MODEL_LIMIT = 0.5;
  function pickRow(rows, act, to) {
    const c = cat(act), same = rows.filter(x => cat(x.o.act) === c);
    if (!same.length) return null;
    if (c !== 'aggr') return same[0];
    if (act === 'allin') return same.find(x => x.o.act === 'allin') || null;
    return same.filter(x => x.o.act !== 'allin').reduce((b, x) => (!b || Math.abs(x.o.to - to) < Math.abs(b.o.to - to) ? x : b), null) || same.find(x => x.o.act === 'allin');
  }
  function judgeRows(rows, pro, bb) {
    const safe = rows.filter(x => !(x.r.modelFolds >= MODEL_LIMIT));
    const bestSafe = (safe.length ? safe : rows).reduce((b, x) => (x.r.ev > b.r.ev ? x : b), (safe.length ? safe : rows)[0]);
    const limit = rows.filter(x => x.r.modelFolds >= MODEL_LIMIT && (x.r.ev > bestSafe.r.ev || x === pro));   // 프로 행이 모델 한계면(판정 보류) 그 줄에도 배지와 풀이
    let verdict = null;
    if (pro) verdict = pro.r.modelFolds >= MODEL_LIMIT ? 'hold' : pro.r.ev >= bestSafe.r.ev - Math.abs(bestSafe.r.ev) * 0.15 - bb ? 'good' : 'split';
    return { bestSafe, limit, verdict };
  }
  // EV (chips, relative to stack before decision) of option vs the opponent's ACTUAL cards,
  // opponent answers with the model; afterwards no more betting is simulated — 베팅이 남은 끝은 실현률 R로 깎는다(회의 #12).
  // 컴퓨터 상대의 첫 응답이 섞인 전략(가끔 블러프)이면, 한 번 뽑은 결과가 아니라 두 갈래의 기대값으로 계산한다.
  //   opts.fp: 1인칭 계산 — 상대가 다시 베팅했을 때 나의 콜/폴드를 상대 실제 패가 아니라 추정 레인지 대비 승률로 정한다.
  function evaluateOption(S0, hand, opt, opts, force) {
    opts = opts || {};
    const p = S0.toAct, o = 1 - p;
    const start = S0.stacks[p];   // 이번 스트리트에 이미 낸 칩은 매몰 비용 — 폴드 = 0 기준과 맞춤 (회의 #2)
    if (opt.act === 'fold') return { ev: 0, path: '더 내는 칩이 없어요. 이 0을 기준으로 다른 선택과 비교해요', resp: null };
    const S = clone(S0); S.noAlt = true;
    const L = legal(S, p);
    updateRange(S, p, opt, L);
    apply(S, p, opt);
    let resp = null, path = '';
    let guard = 0;
    while (!S.done && S.toAct === o && guard++ < 4 && S.street === S0.street) {
      const first = !resp;
      const m = modelDecide(S, hand, o, first ? force : undefined);
      if (first && force === undefined && m.mix != null) {
        const pa = m.mix, a = evaluateOption(S0, hand, opt, opts, true), b = evaluateOption(S0, hand, opt, opts, false);
        const main = m.mixGo ? a : b;
        const fo = r => (r.foldP != null ? r.foldP : r.resp && r.resp.act === 'fold' ? 1 : 0);   // 상대 폴드도 뽑힌 한 갈래가 아니라 기대값으로 (회의 #12)
        return { ev: pa * a.ev + (1 - pa) * b.ev, path: `(상대가 ${Math.round(pa * 100)}%쯤 공격한다고 보고 평균 낸 값) ` + main.path, resp: main.resp, mix: pa, foldP: pa * fo(a) + (1 - pa) * fo(b) };
      }
      resp = resp || m;
      path += `상대 ${({ fold: '폴드', check: '체크', call: '콜', bet: '벳', raise: '레이즈', allin: '올인' })[m.act]}${m.to ? ' ' + bbS(S, m.to) : ''}`;
      updateRange(S, o, m, legal(S, o));
      apply(S, o, m);
      if (!S.done && S.toAct === p && S.street === S0.street) {
        // our best response by pot odds vs actual hand
        const L2 = legal(S, p);
        const eq = opts.fp ? eqVsRange(cardsOf(S, hand, p), rangeOf(S, o), S.board, 2500) : eqVsOpp(S, hand, p, S.board, 6000);
        const need = L2.toCall / (L2.pot + L2.toCall);
        const R2 = realizeFactor(S, p, L2.toCall >= S.stacks[p] || S.stacks[o] === 0);   // ① judge와 같은 규칙: e·R ≥ 본전 (회의 #12 Q1)
        const r = eq * R2 >= need ? { act: 'call', to: L2.maxC } : { act: 'fold', to: 0 };
        path += ` → 나는 ${r.act === 'call' ? '콜' : '폴드'}(승률 ${(eq * 100).toFixed(0)}%${R2 < 1 ? ` × 실현률 ${Math.round(R2 * 100)}%` : ''} · 본전 ${(need * 100).toFixed(0)}%)`;
        apply(S, p, r);
      }
    }
    let ev;
    if (S.done && S.folded !== null) ev = S.stacks[p] - start;
    else {
      const total = S.pot + S.committed[0] + S.committed[1];
      const invested = start - S.stacks[p];
      const boardNow = S.board.slice(0, Math.max(S0.board.length, S.needShowdown ? S0.board.length : S.board.length));
      // 상대가 콜·레이즈한 뒤의 (좁혀진) 레인지 기준. 1인칭 열은 ① judge와 같은 표본 수(2500)로 같은 승률 값을 쓴다.
      const eq = opts.fp ? eqVsRange(cardsOf(S, hand, p), rangeOf(S, o), S0.board, 2500) : eqVsOpp(S, hand, p, S0.board, 15000);
      void boardNow;
      // 회의 #12 Q1: 베팅이 더 남은 끝(올인도 리버도 아님)은 ① judge와 같은 실현률을 곱한다. 스트리트는 결정 시점(S0) 기준
      //   (콜이 라운드를 닫으면 S.street는 이미 다음 스트리트다). 이렇게 하면 라운드를 닫는 콜의 EV = (팟+콜)·(e·R − 본전)이 되어 ①과 부호가 같다.
      const Rz = (S.needShowdown || S.stacks[0] === 0 || S.stacks[1] === 0) ? 1 : realizeFactor(S0, p, false);
      ev = Rz * eq * total - invested;
      path += `${path ? ' → ' : ''}${Rz < 1 ? '남은 베팅까지 어림하면' : '이대로 끝까지 가면'}: 승률 ${(eq * 100).toFixed(1)}%${Rz < 1 ? ` × 실현률 ${Math.round(Rz * 100)}%` : ''} × 팟 ${bbS(S, total)} − 내가 낸 칩 ${bbS(S, invested)}`;
    }
    return { ev, path, resp };
  }

  // ---------- ICM 위험 (회의 #2: qFold와 foldJudge가 함께 쓰는 공용 함수) ----------
  // payouts와 생존자 전원 스택이 없으면 숫자를 지어내지 않고 정성적 수준만 돌려준다.
  function riskPremium(S, hand, p) {
    const o = 1 - p, L = legal(S, p);
    const mine = S.stacks[p] + S.committed[p], theirs = S.stacks[o] + S.committed[o];
    const n = hand.playersLeft || (S.hu ? 2 : 0);
    const covers = mine > theirs;
    const bigCall = L.toCall >= S.stacks[p] * 0.9 || L.toCall + S.committed[p] >= mine * 0.9;
    const eliminate = !covers && bigCall;   // 콜하고 지면 탈락(또는 거의)
    if (S.hu || n === 2) return { level: 'none', eliminate, covers, text: '둘만 남은 승부라 상금은 칩에 그대로 비례해요. 칩만 보고 판단하면 돼요' };
    if (n < 3) return { level: 'unknown', eliminate, covers, text: '테이블에 몇 명 남았는지 기록이 없어요' };
    // 회의 #11 P14: 커버해도 콜이 내 칩의 절반을 넘으면 버블 팩터가 1.5 안팎까지 오른다(4명 남고 30 대 25면 1.56)
    if (covers) return L.toCall + S.committed[p] > mine * 0.5
      ? { level: 'medium', eliminate: false, covers, text: '내 칩이 더 많아서 져도 탈락하지는 않아요. 그래도 내 칩의 절반 넘게 걸려 있어서 상금 부담이 꽤 있어요' }
      : { level: 'small', eliminate: false, covers, text: '내 칩이 더 많아서 져도 탈락하지 않아요. 상금 부담은 작아요' };
    if (L.toCall <= mine * 0.1) return { level: 'none', eliminate: false, covers, text: '콜 금액이 내 칩의 10%도 안 돼요. 상금 부담은 거의 없어요' };
    return { level: eliminate ? 'large' : 'medium', eliminate, covers, text: eliminate ? `상대 칩이 더 많아서 콜했다가 지면 탈락이에요. ${n}명이 남은 지금은 한 계단만 올라가도 상금이 커지니, 칩만 따질 때보다 더 자주 이길 수 있어야 콜할 만해요(정확히 얼마나 더인지는 상금표와 모두의 칩을 알아야 계산돼요)` : '내 칩의 큰 몫이 걸려 있어서 상금 부담이 어느 정도 있어요' };
  }

  // 1인칭(내 시점) EV: 상대 패를 모른다고 보고, 추정 레인지에서 뽑은 여러 핸드에 대해 평균
  function evaluateOptionFP(S0, hand, opt, samples) {
    samples = samples || 6;
    const p = S0.toAct, o = 1 - p;
    if (opt.act === 'fold') return { ev: 0, evs: new Array(samples).fill(0), path: '더 내는 칩이 없어요. 이 0을 기준으로 다른 선택과 비교해요', modelFolds: 0 };
    const fpHand = Object.assign({}, hand, { players: hand.players.map((pl, i) => (i === o ? Object.assign({}, pl, { cards: null }) : pl)) });
    const me = cardsOf(S0, hand, p), dead = me.concat(S0.board);
    // 선택지끼리 같은 상대 패 표본을 쓴다(공통 난수) — 선택지 간 EV 차이의 잡음을 줄이고 쌍체 비교가 가능해진다
    const rand = E.seeded(E.hashStr('fp|' + hand.id + '|' + S0.street + '|' + S0.board.join('') + '|' + S0.committed.join(',')));
    let sum = 0, folds = 0, path = ''; const evs = [];
    for (let k = 0; k < samples; k++) {
      const pick = sampler(rangeOf(S0, o) || 0.3, dead, rand);
      const S1 = clone(S0); S1.assumed = {}; S1.assumed[p] = me; S1.assumed[o] = pick ? pick() : null;
      const r = evaluateOption(S1, fpHand, opt, { fp: true });
      sum += r.ev; evs.push(r.ev); folds += r.foldP != null ? r.foldP : (r.resp && r.resp.act === 'fold' ? 1 : 0);
      if (!path) path = r.path;
    }
    return { ev: sum / samples, evs, modelFolds: folds / samples, path };
  }

  // 에퀴티 실현률: 올인·리버는 100%, 그 외엔 포지션/스트리트에 따라 덜 실현 (표준 근사치)
  const bbS = (S, n) => { const v = n / S.bb; return (Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 10) / 10) + 'BB'; };
  // ---------- 승률이 어떻게 나왔는지 풀어 보여 주기 (회의 #5) ----------
  // 내 패 두 장이 보드와 만나 무엇이 됐는지: strong(투페어 이상) / over·top / mid·weak / ahigh·none, 그리고 드로우 아웃 수
  const RV = '23456789TJQKA', rkv = c => RV.indexOf(c[0]) + 2;
  function boardCat(b) {
    if (b.length === 5) return E.category(E.evaluate(b.map(E.toInt)));
    const cnt = {}; b.forEach(c => { cnt[rkv(c)] = (cnt[rkv(c)] || 0) + 1; }); const v = Object.values(cnt).sort((x, y) => y - x);
    return v[0] === 4 ? 7 : v[0] === 3 ? 3 : v[0] === 2 ? (v[1] === 2 ? 2 : 1) : 0;
  }
  function straightRanks(cards) {
    const has = new Set(cards.map(rkv)); if (has.has(14)) has.add(1);
    const made = st => { for (let lo = 1; lo <= 10; lo++) { let ok = true; for (let k = 0; k < 5; k++) if (!st.has(lo + k)) { ok = false; break; } if (ok) return true; } return false; };
    if (made(has)) return [];
    const out = [];
    for (let r = 2; r <= 14; r++) { if (has.has(r)) continue; const st = new Set(has); st.add(r); if (r === 14) st.add(1); if (made(st)) out.push(r); }
    return out;
  }
  function handRole(me, board) {
    if (board.length < 3) return { cls: 'pre', outs: 0, outCards: [], draws: [] };
    const all = me.concat(board), hc = E.category(E.evaluate(all.map(E.toInt))), bc = boardCat(board);
    const br = board.map(rkv).sort((a, b) => b - a), ub = [...new Set(br)], r1 = rkv(me[0]), r2 = rkv(me[1]);
    const pairCls = () => {
      if (r1 === r2 && !br.includes(r1)) return r1 > ub[0] ? 'over' : r1 > (ub[1] || 0) ? 'mid' : 'weak';
      const hit = [r1, r2].filter(r => br.includes(r)).sort((a, b) => b - a)[0];
      if (hit == null) return null; return hit === ub[0] ? 'top' : hit === ub[1] ? 'mid' : 'weak';
    };
    const air = () => (r1 === 14 || r2 === 14) ? 'ahigh' : 'none';
    let cls;
    if (bc === 0) cls = hc >= 2 ? 'strong' : hc === 1 ? (pairCls() || air()) : air();
    else if (bc === 1) cls = hc >= 3 ? 'strong' : hc === 2 ? (pairCls() || air()) : air();
    else cls = hc > bc ? (bc === 2 && hc === 2 ? air() : 'strong') : air();
    const outCards = [], draws = [];
    if (board.length < 5 && cls !== 'strong') {
      const sc = {}; all.forEach(c => { sc[c[1]] = (sc[c[1]] || 0) + 1; });
      const fs = Object.keys(sc).find(x => sc[x] === 4 && me.some(c => c[1] === x));
      const sr = straightRanks(all), brd = straightRanks(board), srMine = sr.filter(r => !brd.includes(r));
      const dead = new Set(all);
      if (fs) { draws.push('플러시'); for (const r of RV) { const c = r + fs; if (!dead.has(c)) outCards.push(c); } }
      if (srMine.length) { draws.push(srMine.length >= 2 ? '스트레이트(양쪽 열림)' : '스트레이트(한 장 끼우기)');
        srMine.forEach(r => { for (const x of 'shdc') { const c = RV[r - 2] + x; if (!dead.has(c) && !outCards.includes(c)) outCards.push(c); } }); }
    }
    return { cls, outs: outCards.length, outCards, draws };
  }
  const ROLE_GROUPS = [
    { key: 'strong', name: '아주 강한 패(투페어 이상)', is: r => r.cls === 'strong' },
    { key: 'top', name: '탑 페어·오버페어', is: r => r.cls === 'top' || r.cls === 'over' },
    { key: 'mid', name: '미들·바텀 페어', is: r => r.cls === 'mid' || r.cls === 'weak' },
    { key: 'draw', name: '스트레이트·플러시 드로우', is: r => r.outs >= 8 },
    { key: 'air', name: '아무것도 안 맞은 패(에어)', is: () => true },
  ];
  const PRE_GROUPS = [
    { key: 'bigpair', name: '하이 포켓 페어(AA~TT)', is: c => c.length === 2 && 'AKQJT'.includes(c[0]) },
    { key: 'pair', name: '로우 포켓 페어(99~22)', is: c => c.length === 2 },
    { key: 'ace', name: '에이스 포함(Ax)', is: c => c[0] === 'A' },
    { key: 'broad', name: '브로드웨이 두 장(K·Q·J·T)', is: c => 'KQJT'.includes(c[0]) && 'KQJT'.includes(c[1]) },
    { key: 'other', name: '나머지 패(K-7, 9-8처럼 페어·A·브로드웨이가 아닌 패)', is: () => true },
  ];
  // 반환: { rangePct, groups:[{key,name,share,eq,examples}], eRaw, R, e, need, ip, allin, street }
  function explainEquity(S, hand, p, L) {
    init();
    const o = 1 - p, me = cardsOf(S, hand, p), spec = rangeOf(S, o), board = S.board, dead = me.concat(board), pre = board.length < 3;
    const key = 'expl|' + me.join('') + '|' + specKey(spec) + '|' + board.join('');
    const base = E.memo(key, () => {
      const defs = pre ? PRE_GROUPS : ROLE_GROUPS, G = defs.map(d => ({ key: d.key, name: d.name, w: 0, spec: new Array(ALL.length).fill(0), ex: {} }));
      let tot = 0, n = 0;
      for (let k = 0; k < ALL.length; k++) {
        const h = ALL[k]; if (blocked(h, dead)) continue; n++;
        const x = typeof spec === 'number' ? (RP[k] <= Math.max(spec, 12 / ALL.length) ? 1 : 0) : spec[k];
        if (!(x > 0)) continue; tot += x;
        const probe = pre ? cls(h) : handRole(h, board), gi = defs.findIndex(d => d.is(probe)), g = G[gi];
        g.w += x; g.spec[k] = x; const c = cls(h); g.ex[c] = Math.max(g.ex[c] || 0, x);
      }
      const groups = G.filter(g => g.w > 0).map(g => ({ key: g.key, name: g.name, share: g.w / tot,
        eq: eqVsRange(me, g.spec, board, 1500), examples: Object.keys(g.ex).sort((a, b) => (g.ex[b] - g.ex[a]) || (RANK169.indexOf(a) - RANK169.indexOf(b))).slice(0, 4) }));
      // 회의 #17 F-06: 이길 확률은 ① 판정(foldJudge)·③ 표와 같은 호출 하나(레인지 전체, 표본 2500, 같은 memo 키). 묶음별 eq는 막대 그림용으로만 쓴다.
      return { rangePct: tot / Math.max(1, n), groups, eRaw: eqVsRange(me, spec, board, 2500) };
    });
    const allin = L && L.toCall > 0 ? (L.toCall >= S.stacks[p] || S.stacks[o] === 0) : false, R = realizeFactor(S, p, allin);
    const need = L && L.toCall > 0 ? L.toCall / (L.pot + L.toCall) : 0;
    return Object.assign({}, base, { R, e: base.eRaw * R, need, ip: isIP(S, p), allin, street: S.street, pot: L ? L.pot : 0, call: L ? L.toCall : 0, bb: S.bb, trace: (S.rt && S.rt[o]) || [] });
  }
  // ---------- 회의 #13: 묶음 몫 · 상대 모델이 보는 내 패 ----------
  // 묶음은 풀이(explainEquity)와 같은 정의를 쓴다. 리버에는 드로우 묶음이 없어 타일이 4개가 된다(K = 보여 준 타일 수).
  function groupIdx(board) {
    init();
    return E.memo('gidx|' + board.join(''), () => { const pre = board.length < 3, defs = pre ? PRE_GROUPS : ROLE_GROUPS;
      return ALL.map(h => blocked(h, board) ? -1 : defs.findIndex(d => d.is(pre ? cls(h) : handRole(h, board)))); });
  }
  function groupDefs(board) { return board.length < 3 ? PRE_GROUPS : board.length >= 5 ? ROLE_GROUPS.filter(d => d.key !== 'draw') : ROLE_GROUPS; }
  // w: 1,326 콤보 가중(null이면 고르게). dead: 보드 말고 더 뺄 카드(내 패 등). 반환 [{key,name,share}] — 몫이 0인 묶음도 빼지 않는다.
  function groupShares(w, board, dead) {
    const gi = groupIdx(board), full = board.length < 3 ? PRE_GROUPS : ROLE_GROUPS, acc = full.map(() => 0); let tot = 0;
    for (let k = 0; k < ALL.length; k++) {
      if (gi[k] < 0 || (dead && blocked(ALL[k], dead))) continue;
      const x = w ? w[k] : 1; if (!(x > 0)) continue; acc[gi[k]] += x; tot += x;
    }
    return groupDefs(board).map(d => ({ key: d.key, name: d.name, share: tot ? acc[full.indexOf(d)] / tot : 0 }));
  }
  function groupOf(cards, board) { init(); const full = board.length < 3 ? PRE_GROUPS : ROLE_GROUPS, i = groupIdx(board)[IDX.get(cards[0] + cards[1])]; return i >= 0 ? full[i].key : null; }
  // 타일에 올릴 예시 패(묶음마다 n개). 이번 행동 '직전' 레인지에서 가중이 최대의 절반 이상인 패 가운데 뽑는다(회의 #13 R1 A 수정안):
  //   보드만으로 뽑으면 예시의 절반쯤이 모델 눈에 거의 없는 패(72o 투페어 등)가 되고, 직전 레인지를 쓰면 이번 행동의 갱신은 새지 않는다.
  //   2차 리뷰: 예시 카드는 포커 표기대로 높은 카드부터(A♠4♠).
  function groupExamples(w, board, dead, seed, n) {
    const gi = groupIdx(board), full = board.length < 3 ? PRE_GROUPS : ROLE_GROUPS; let mx = 0;
    const live = k => gi[k] >= 0 && !(dead && blocked(ALL[k], dead));
    for (let k = 0; k < ALL.length; k++) if (live(k)) mx = Math.max(mx, w ? w[k] : 1);
    const out = {};
    groupDefs(board).forEach(d => {
      const g = full.indexOf(d), pick = thr => { const c = []; for (let k = 0; k < ALL.length; k++) if (live(k) && gi[k] === g && (w ? w[k] : 1) >= thr) c.push(k); return c; };
      let c = pick(0.5 * mx); if (c.length < (n || 2)) c = pick(1e-9); if (c.length < (n || 2)) c = c.concat(pick(-1).filter(k => !c.includes(k)));
      c.sort((x, y) => E.hashStr(seed + d.key + x) - E.hashStr(seed + d.key + y));
      const res = [], seen = new Set();
      for (const k of c) { const cl = cls(ALL[k]).slice(0, 2); if (seen.has(cl)) continue; seen.add(cl); res.push(ALL[k].slice().sort((x, y) => rkv(y) - rkv(x))); if (res.length >= (n || 2)) break; }
      out[d.key] = res;
    });
    return out;
  }
  // 상대 모델이 내 행동에서 읽는 내 레인지(S.rw[p])와 그 안에서 내 패의 자리. 죽은 카드는 보드만 쓴다(상대의 실제 패는 쓰지 않는다).
  //   tv = ½Σ|몫(후) − 몫(전)|, up = 가장 늘어난 묶음, pi = (내 패보다 센 패의 가중 + ½·같은 세기) ÷ 전체, rho = 내 콤보 가중 ÷ 최대 가중.
  //   세기 순서는 포스트플랍 메이드 핸드 점수, 프리플랍 169 순위. 드로우는 이 순서에서 늘 약한 쪽에 찍히므로 draw로 따로 알린다.
  function mirrorRead(S, p, wPrev, cards) {
    init();
    const board = S.board, w = S.rw && S.rw[p]; if (!w || !cards) return null;
    const a = groupShares(wPrev, board), b = groupShares(w, board);
    let tv = 0, up = null;
    b.forEach((g, i) => { const d = g.share - a[i].share; tv += Math.abs(d) / 2; if (!up || d > up.d) up = { key: g.key, name: g.name, from: a[i].share, to: g.share, d }; });
    const me = IDX.get(cards[0] + cards[1]), pre = board.length < 3, key = pre ? null : strengths(board).sc, sk = k => pre ? -RP[k] : key[k];
    let tot = 0, above = 0, tie = 0, mx = 0; const mine = sk(me);
    for (let k = 0; k < ALL.length; k++) {
      const x = w[k]; if (!(x > 0) || blocked(ALL[k], board)) continue;
      tot += x; if (x > mx) mx = x;
      const v = sk(k); if (v > mine) above += x; else if (v === mine) tie += x;
    }
    if (!(tot > 0)) return null;
    const group = groupOf(cards, board);
    return { before: a, after: b, tv, up, pi: (above + tie / 2) / tot, rho: mx ? w[me] / mx : 0, group, draw: !pre && board.length < 5 && group === 'draw' };
  }
  function realizeFactor(S, p, allin) {
    if (allin || S.street === 'river') return 1;
    const ip = isIP(S, p);
    if (S.street === 'preflop') return ip ? 0.92 : 0.78;
    return ip ? 0.96 : 0.87;
  }
  root.PokerSim = { breakevenWidth, classOf: cls, handRole, explainEquity, handProb, sampler, TH0, bfBand, thetaOf, realizeFactor, rangeOf, strengths, RANK169, evaluateOptionFP, nashPush, shoveRange, riskPremium, cardsOf, known, eqVsOpp, SEAT_ORDER, rfiFor, isIP, realization, create, legal, apply, resolveShowdown, modelDecide, updateRange, actualNext, matchActual,
    optionsAt, pickRow, judgeRows, MODEL_LIMIT, evaluateOption, eqVsRange, riverWTL, ALT_B, chen, cat, clone, potTotal, groupShares, groupOf, groupExamples, mirrorRead };
})(typeof window !== 'undefined' ? window : globalThis);
