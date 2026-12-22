/* quiz.js — 결정 근거 객관식(3문항 × 3지선다). window.PokerQuiz
   데이터에 action.quiz = [{q, options:[a,b,c], answer:0..2, explain, principles}] 가 있으면 그걸 쓰고,
   없으면 현재 상태에서 자동 생성한다(승률 / 수학 / 포지션). */
(function (root) {
  'use strict';
  const E = root.PokerEngine, Sim = root.PokerSim;
  const pct = x => Math.round(x * 100) + '%';
  function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  // deterministic shuffle so undo/replay shows the same order
  // 회의 #17 F-18: 보기마다 '왜 틀렸나' 한 줄(why)을 받아 섞인 순서대로 optWhy로 돌려준다. 문자열 보기는 지금처럼(why 없음).
  function arrange(correct, wrongs, seed) {
    const W = w => (w && typeof w === 'object' ? w : { t: w, why: '' });
    const opts = [{ t: correct, ok: true, why: '' }, Object.assign({ ok: false }, W(wrongs[0])), Object.assign({ ok: false }, W(wrongs[1]))];
    let h = hash(seed);
    for (let i = 2; i > 0; i--) { const j = h % (i + 1); h = Math.floor(h / 3) + 7; [opts[i], opts[j]] = [opts[j], opts[i]]; }
    return { options: opts.map(o => o.t), answer: opts.findIndex(o => o.ok), optWhy: opts.map(o => o.why || '') };
  }

  function qEquity(S, hand, p, seed) {
    const me = Sim.cardsOf(S, hand, p);
    let eq, basis;
    if (!S.board.length) { eq = E.equity([me, null], [], { iters: 20000 }).equity[0]; basis = '랜덤 핸드 대비'; }
    else { eq = Sim.eqVsRange(me, Sim.rangeOf(S, 1 - p), S.board, 2500); basis = `상대 추정 레인지(상위 ${Math.round(S.oppRange[1 - p] * 100)}%) 대비`; }
    const bands = ['40% 미만', '40~60%', '60% 이상'];
    const k = eq < 0.4 ? 0 : eq < 0.6 ? 1 : 2;
    const a = arrange(bands[k], bands.filter((_, i) => i !== k), seed + 'eq');
    // keep natural order for bands instead of shuffled
    return { q: `지금 내 핸드(${E.handName(me)}${S.board.length ? ', ' + E.describe(me.concat(S.board)) : ''})의 승률은 ${basis} 대략 어느 정도일까요?`,
      options: bands, answer: k, explain: `${basis} 승률은 약 ${pct(eq)}예요.${!S.board.length ? ' 프리플랍 승률은 핸드 랭크·수딧·커넥터 여부로 대부분 결정돼요.' : ' 보드가 깔린 뒤에는 상대가 이 액션을 할 만한 핸드들(레인지) 기준으로 생각해야 해요.'}`,
      principles: S.board.length ? ['range_thinking', 'hand_strength_categories'] : ['preflop_matchups', 'hand_strength_categories'], _unused: a };
  }

  function qMath(S, hand, p, L, seed) {
    const bb = S.bb;
    if (L.toCall > 0) {
      const need = L.toCall / (L.pot + L.toCall), wrong1 = L.toCall / L.pot, wrong2 = need / 2;
      const allinish = L.toCall >= S.stacks[p] || S.stacks[1 - p] === 0 || S.street === 'river', R = Sim.realizeFactor(S, p, allinish);
      const fmt = x => (x * 100).toFixed(1) + '%';
      let w1 = wrong1, w2 = wrong2;
      if (Math.abs(w1 - need) < 0.03) w1 = need + 0.12;
      if (Math.abs(w2 - need) < 0.03) w2 = Math.max(0.02, need - 0.12);
      const a = arrange(fmt(need), [fmt(w1), fmt(w2)], seed + 'po');
      const fb = bbFmt(bb); return { q: `콜 ${fb(L.toCall)}의 본전 승률(팟 오즈)은? (현재 팟 ${fb(L.pot)})`,
        options: a.options, answer: a.answer,
        explain: `본전 승률 = 콜 금액 / (팟 + 콜 금액) = ${fb(L.toCall)} / ${fb(L.pot + L.toCall)} = ${fmt(need)}. 흔한 실수: 콜 / 팟(${fmt(wrong1)})로 계산하는 것.${allinish ? '' : ` ${Sim.isIP(S, p) ? '인 포지션이라 에쿼티를 거의 다 실현할 수 있어요.' : `아웃 오브 포지션이라 실현률(약 ${Math.round(R * 100)}%)을 감안하면 실제로는 약 ${fmt(need / R)}가 필요해요.`}`}`,
        principles: ['pot_odds', 'equity_realization'] };
    }
    const eff = Math.min(S.stacks[0] + S.committed[0], S.stacks[1] + S.committed[1]) - Math.min(S.committed[0], S.committed[1]);
    const spr = eff / Math.max(L.pot, 1);
    const f = x => x < 1 ? x.toFixed(2) : x.toFixed(1);
    const a = arrange(f(spr), [f(spr * 2.2 + 0.4), f(spr / 2.5)], seed + 'spr');
    const effBB = (Math.min(S.stacks[0] + S.committed[0], S.stacks[1] + S.committed[1]) / bb).toFixed(1);
    return { q: `현재 SPR(유효 스택 / 팟)은 약 얼마일까요? (팟 ${bbFmt(bb)(L.pot)}, 유효 스택 약 ${effBB}BB)`,
      options: a.options, answer: a.answer,
      explain: `SPR = ${bbFmt(bb)(eff)} / ${bbFmt(bb)(L.pot)} ≈ ${f(spr)}. ${spr < 2 ? 'SPR이 낮아 탑페어급이면 사실상 스택을 걸 각오를 하는 구간이에요.' : spr < 6 ? '중간 SPR: 투페어 이상이면 스택을 걸 만하고, 원페어는 신중해야 해요.' : 'SPR이 높아 원페어로 큰 팟을 만들면 위험하고, 임플라이드 오즈·포지션이 중요해요.'}`,
      principles: ['spr', 'stack_depth'] };
  }

  const POS_POOL = {
    ip: '포스트플랍에서 내가 마지막에 행동하므로(인 포지션) 정보 이점이 있고 에쿼티를 더 많이 실현해요',
    oop: '포스트플랍에서 내가 먼저 행동하므로(아웃 오브 포지션) 실현률이 낮아 같은 핸드라도 더 강해야 해요',
    bbDef: 'BB는 이미 1BB를 냈고 프리플랍 액션을 닫으므로 팟 오즈상 넓게 디펜스할 수 있어요(단, 포스트플랍엔 OOP)',
    short: '스택이 짧아 포스트플랍 플레이가 거의 없으므로 포지션보다 푸시/폴드 수학(폴드 에쿼티·콜 레인지)이 핵심이에요',
    early: '앞에 행동할 사람이 많은 초반 포지션이라 뒤에서 강한 핸드가 나올 확률이 높아 레인지를 좁혀야 해요',
    late: '뒤에 남은 사람이 적은 후반 포지션(BTN·CO)이라 오픈 레인지를 넓혀 블라인드를 훔칠 수 있어요',
    // always-false statements
    f1: '포지션은 내 핸드의 승률(에쿼티) 자체를 바꿔요',
    f2: 'SB는 포스트플랍에서 항상 마지막에 행동해요',
    f3: 'HU에서 BTN은 포스트플랍에 먼저 행동해요',
    f4: '스택이 깊을수록 포지션의 가치는 줄어들어요',
  };
  function qPosition(S, hand, p, L, seed) {
    const effBB = Math.min(S.stacks[0] + S.committed[0], S.stacks[1] + S.committed[1]) / S.bb;
    const pos = hand.players[p].pos;
    let key;
    if (effBB <= 13) key = 'short';
    else if (S.street === 'preflop' && pos === 'BB' && L.toCall > 0) key = 'bbDef';
    else if (S.street === 'preflop' && L.maxC <= S.bb && !S.hu && ['UTG', 'UTG+1', 'UTG+2', 'MP', 'LJ'].includes(pos)) key = 'early';
    else if (S.street === 'preflop' && L.maxC <= S.bb && !S.hu && ['CO', 'BTN'].includes(pos)) key = 'late';
    else key = Sim.isIP(S, p) ? 'ip' : 'oop';
    // wrong options: opposite position statement (when it's false here) + an always-false one
    const wrongPool = [];
    if (key !== 'ip' && !Sim.isIP(S, p)) wrongPool.push('ip');
    if (key !== 'oop' && Sim.isIP(S, p)) wrongPool.push('oop');
    const falses = ['f1', 'f2', 'f3', 'f4'], h = hash(seed + 'pos');
    for (let i = 0; wrongPool.length < 2; i++) { const f = falses[(h + i) % 4]; if (!wrongPool.includes(f)) wrongPool.push(f); }
    const a = arrange(POS_POOL[key], [POS_POOL[wrongPool[0]], POS_POOL[wrongPool[1]]], seed + 'pos');
    const posKo = S.hu && pos === 'BTN' ? 'BTN / SB' : pos;
    return { q: `내 자리(${posKo}${S.hu ? ', 헤즈업' : ''}, 유효 스택 ${effBB.toFixed(1)}BB)에서 이 결정에 가장 맞는 설명은?`,
      options: a.options, answer: a.answer,
      explain: `정답: "${POS_POOL[key]}". 오답 해설: 포지션은 원래 승률이 아니라 그 승률을 얼마나 '실현'하느냐를 바꾸고, 포스트플랍에선 블라인드가 먼저 행동해요(헤즈업에선 BB가 먼저, 버튼이 마지막). 스택이 깊을수록 포지션의 가치는 커져요.`,
      principles: key === 'short' ? ['push_fold_nash', 'stack_depth', 'fold_equity'] : key === 'bbDef' ? ['pot_odds', 'hu_position', 'equity_realization'] : ['hu_position', 'equity_realization'] };
  }

  // ---------- 계산 과정 문항 (2026-11-30 회의 채택, 암산 근사 기준으로 허용 오차 완화) ----------
  const f1 = x => (x * 100).toFixed(1) + '%', fd = n => Math.round(n).toLocaleString();   // fd: 상금($) 표기
  const bbFmt = bb => n => (Math.round(n / bb * 10) / 10) + 'BB';   // 문항 속 금액은 BB (회의 #5). 회의 #17 F-08: 식 안이라 100BB 이상도 소수 한 자리
  const bbNum = bb => n => Math.round(n / bb * 10) / 10;             // 화면에 적힌 그 값(식과 답을 맞출 때)
  const money = s => { const m = String(s || '').replace(/[^0-9.]/g, ''); return m ? +m : null; };
  function farEnough(vals, unit) { // 보기끼리 3%p(금액은 10%) 이상 차이
    for (let i = 0; i < vals.length; i++) for (let j = i + 1; j < vals.length; j++) {
      const a = vals[i], b = vals[j]; if (unit === '%' ? Math.abs(a - b) < 0.03 : Math.abs(a - b) < Math.max(Math.abs(a), Math.abs(b)) * 0.1) return false; }
    return true;
  }
  function mkCalc(id, q, correct, wrongs, num, explain, principles, seed, tip) {
    const a = arrange(correct, wrongs, seed + id);
    return { calc: true, calcId: id, q, options: a.options, answer: a.answer, optWhy: a.optWhy, numeric: num, explain: explain + (tip ? `<br><b>💡 암산 팁</b> — ${tip}` : ''), principles };
  }
  function calcCandidates(S, hand, p, L, seed) {
    const o = 1 - p, me = Sim.cardsOf(S, hand, p), out = [];
    const myC = S.committed[p], opC = S.committed[o], C = L.toCall, bb = S.bb, fc = bbFmt(bb);
    const excess = Math.max(0, opC - (myC + C));          // 커버당할 때 상대 초과분은 팟에서 뺌
    const P = L.pot, firstDecision = !S.log.some(e => e.p === p);
    const allinish = C > 0 && (C >= S.stacks[p] || S.stacks[o] === 0);
    // 1) 콜 EV — 리버 또는 올인 콜
    if (C > 0 && (S.street === 'river' || allinish)) {
      const e = Sim.eqVsRange(me, Sim.rangeOf(S, o), S.board, 2500), eR = E.equity([me, null], S.board, { iters: 8000 }).equity[0];
      // 회의 #17 F-07: 식에 적힌 값(정수 % 승률, 소수 한 자리 BB)으로 답을 낸다 — 화면의 식을 그대로 계산하면 답이 나오게
      const nb = bbNum(bb), eS = Math.round(e * 100) / 100, ev = eS * nb(P + C) - nb(C), w1 = (e * P - C) / bb, w2 = (eR * (P + C) - C) / bb;
      if (farEnough([ev, w1, w2], 'bb')) out.push(mkCalc('call_ev', `콜했을 때의 기대값(EV)은? 폴드 = 0 기준. (팟 ${fc(P)}, 콜 ${fc(C)}, 상대 추정 레인지 대비 승률 약 ${pct(e)})`,
        `승률 × (팟 + 콜) − 콜 = ${pct(e)} × ${fc(P + C)} − ${fc(C)}`, [{ t: `승률 × 팟 − 콜 = ${pct(e)} × ${fc(P)} − ${fc(C)}`, why: '이기면 지금 팟뿐 아니라 내가 넣은 콜도 돌아와요. 그 몫을 빠뜨리면 EV가 실제보다 작게 나와요.' },
          { t: `랜덤 핸드 대비 승률(${pct(eR)}) × (팟 + 콜) − 콜`, why: '상대가 아무 패나 들고 있다고 본 승률이에요. 올인하거나 베팅하는 상대는 그보다 강한 패를 들고 있어요.' }],
        { value: ev, unit: 'BB', tolerance: Math.max(1, Math.abs(ev) * 0.2) },
        `EV = ${pct(e)} × ${fc(P + C)} − ${fc(C)} = ${ev.toFixed(1)}BB. ${ev >= 0 ? '0보다 크니 콜이 폴드보다 나아요.' : '0보다 작으니 <b>폴드가 정답</b>이에요.'}`,
        ['pot_odds', 'range_thinking', 'fundamental_theorem'], seed, '승률이 본전 승률보다 몇 %p 높은지 × (팟+콜)이 곧 EV예요. 예: 5%p × 20BB = +1BB.'));
    }
    // 2) 팟 오즈(필요 승률)
    if (C > 0) {
      const need = C / (P + C), w1 = C / P;
      const facingRaise = myC > 0;
      const w2 = facingRaise ? opC / (P - myC + opC) : (P - C > 0 ? C / (P - C) : need * 2);
      const w2lab = facingRaise ? `상대의 총 베팅액(${fc(opC)})을 그대로 콜 금액으로: ${fc(opC)} / (팟 − 내가 낸 ${fc(myC)} + ${fc(opC)})` : `베팅 / 베팅 전 팟 = ${fc(C)} / ${fc(P - C)}`;
      const vals = [need, w1, w2], far = farEnough(vals, '%');
      const why1 = `이기면 내 콜 ${fc(C)}도 돌아오니 나누는 수에 콜을 더해야 해요. 지금 팟으로만 나누면 기준이 ${f1(w1)}로 실제보다 높아 보여서, 콜해야 할 패를 접게 돼요.`;
      const why2 = facingRaise ? `상대의 총 베팅액을 그대로 콜로 셌어요. 내가 이미 낸 ${fc(myC)}는 빼고, 더 내야 하는 ${fc(C)}만 콜 금액이에요.` : '베팅 / 베팅 전 팟은 상대 베팅이 팟의 몇 %인지(크기)예요. 본전 승률이 아니에요.';
      const opts = far ? [`콜 / (팟 + 콜) = ${fc(C)} / ${fc(P + C)}`, [{ t: `콜 / 현재 팟 = ${fc(C)} / ${fc(P)}`, why: why1 }, { t: w2lab, why: why2 }]]
        : [`콜 / (팟 + 콜)`, [{ t: '콜 / 현재 팟', why: why1 }, { t: facingRaise ? '상대 총 베팅액 / (팟 + 상대 총 베팅액)' : '베팅 / 베팅 전 팟', why: why2 }]];
      const r = C / Math.max(1, P - C);
      out.push(mkCalc('pot_odds', `가운데에 ${fc(P)}가 있고(상대 베팅 포함) 내가 낼 콜은 ${fc(C)}예요. 콜해서 손해 보지 않으려면 승률이 최소 몇 %는 돼야 할까요? 맞는 계산을 고르세요.${excess ? ` (상대 올인 중 내가 받을 수 없는 ${fc(excess)}는 이미 뺐어요)` : ''}`,
        opts[0], opts[1], { value: need * 100, unit: '%', tolerance: 4 },
        `가운데에는 이미 ${fc(P)}가 있어요. 내가 ${fc(C)}를 넣고 이기면 ${fc(P + C)}를 가져오는데, 그중 ${fc(C)}는 원래 내 칩이에요. 그래서 ${fc(C)} / ${fc(P + C)} = <b>${f1(need)}</b>, 그만큼만 이겨도 본전이에요.${facingRaise ? ' 레이즈를 마주했을 때는 이미 낸 내 칩은 빼고 "더 내야 하는 금액"만 콜 금액으로 세어요.' : ''}${far ? '' : ' (보기 값이 서로 비슷해서 이번에는 식만 보여 드렸어요.)'}`,
        ['pot_odds'], seed, `베팅 크기로 외우기: ⅓팟→20%, ½팟→25%, ⅔팟→28.5%, 팟→33%, 2배 팟→40%. 지금 베팅은 팟의 약 ${(r * 100).toFixed(0)}%.`));
    }
    // 3) 헤즈업 ICM은 선형
    const J = hand.journey && (root.JOURNEYS || []).find(j => j.id === hand.journey), pays = hand.payouts || (J && J.payouts);
    if (S.hu && firstDecision && pays) {
      const p1 = money((pays.find(x => x.place === 1) || {}).prize), p2 = money((pays.find(x => x.place === 2) || {}).prize);
      if (p1 && p2) {
        const mine = S.stacks[p] + myC, tot = mine + S.stacks[o] + opC + S.pot, ratio = mine / tot;
        // 회의 #17 F-07: 칩 비율은 소수 한 자리 %로 보이고, 그 값으로 계산한다(식과 답이 맞게). $는 금액 앞에.
        const rS = Math.round(ratio * 1000) / 1000, v = p2 + (p1 - p2) * rS, w1 = (p1 + p2) * rS, w2 = p1 * rS;
        if (farEnough([v, w1, w2], '$')) out.push(mkCalc('hu_icm', `헤즈업. 1등 $${fd(p1)}, 2등 $${fd(p2)}, 내 칩 비율 ${f1(rS)}. 지금 내 상금 기대값은?`,
          `2등 상금 + (1등 − 2등) × 칩 비율`, [{ t: '(1등 + 2등) × 칩 비율', why: '2등 상금은 지더라도 이미 받는 돈이에요. 칩 비율을 곱하는 건 1등과 2등의 차액뿐이에요.' }, { t: '1등 상금 × 칩 비율', why: '지더라도 받는 2등 상금을 빠뜨렸어요. 2등 상금은 확정이고, 차액만 칩에 비례해요.' }], { value: v, unit: '$', tolerance: v * 0.05 },
          `상금 기대값 = $${fd(p2)} + $${fd(p1 - p2)} × ${f1(rS)} = $${fd(v)}. 2등 상금은 이미 확정이고 남은 차액만 칩에 비례해요. 그래서 헤즈업에선 <b>ICM 프리미엄이 0</b> — 본전 승률은 칩 팟 오즈와 같아요. "상금이 크니까 조심"하며 접으면 아까운 폴드가 돼요.`,
          ['icm_basics', 'chip_leader_pressure'], seed, '헤즈업이면 상금 걱정은 잊고 칩 기준으로만 판단해요.'));
      }
    }
    // 4) 아웃 → 승률 (엔진이 확정한 스트레이트/플러시 드로우)
    if (C > 0 && (S.street === 'flop' || S.street === 'turn')) {
      const cur = E.category(E.evaluate(me.concat(S.board).map(E.toInt)));
      if (cur < 4) {
        const dead = new Set(me.concat(S.board));
        let outs = 0;
        for (let i = 0; i < 52; i++) { const c = E.toCode(i); if (dead.has(c)) continue; const nc = E.category(E.evaluate(me.concat(S.board, [c]).map(E.toInt))); if (nc === 4 || nc === 5 || nc === 8) outs++; }
        if (outs >= 4 && outs <= 15) {
          const flop = S.street === 'flop', unseen = flop ? 47 : 46;
          const correct = flop && allinish ? 1 - (47 - outs) * (46 - outs) / 2162 : outs / unseen;
          const w1 = flop && allinish ? outs / 47 : (flop ? 1 - (47 - outs) * (46 - outs) / 2162 : outs * 0.04);
          const w2 = outs / (unseen - outs);
          const lab = flop && allinish ? '두 장을 다 보니까 아웃 × 4쯤' : '한 장만 보니까 아웃 × 2쯤';
          if (farEnough([correct, w1, w2], '%')) out.push(mkCalc('outs', `스트레이트나 플러시를 완성시켜 주는 카드(아웃)가 ${outs}장 남아 있어요. ${flop && allinish ? '올인이라 남은 두 장을 다 봐요. 완성될 확률은 얼마쯤일까요?' : '이번 콜로는 카드 한 장만 더 볼 수 있어요. 완성될 확률은 얼마쯤일까요?'}`,
            lab, [{ t: flop && allinish ? '한 장만 본다고 치고 아웃 × 2쯤' : '두 장 다 본다고 치고 아웃 × 4쯤', why: flop && allinish ? '올인이라 턴과 리버를 둘 다 봐요. 한 장 기준(× 2)은 확률을 반쯤으로 낮춰 봐요.' : '이번 콜로 확실히 보는 건 한 장뿐이에요. 다음 장에서 상대가 또 베팅할 수 있어서 × 4는 너무 좋게 봐요.' },
              { t: `아웃 ${outs}장 대 나머지 ${unseen - outs}장, 이 비율을 그대로 %로`, why: `'${outs} 대 ${unseen - outs}'는 비율(오즈)이지 확률이 아니에요. 확률은 아웃 / 남은 카드 전체예요.` }],
            { value: correct * 100, unit: '%', tolerance: 4 },
            `정확히 계산하면 ${f1(correct)}예요. ${flop && allinish ? '올인이면 마지막 카드까지 다 보니까 × 4로 어림해요.' : '올인이 아니면 다음 카드에서 상대가 또 베팅할 수 있어요. 지금 콜로 확실히 볼 수 있는 건 한 장뿐이라 × 2로 어림해요. 여기서 × 4를 쓰면 실제보다 좋게 봐서 <b>너무 많이 따라가게</b> 돼요. × 2는 다음 한 장에 완성될 확률이라 바닥값이고, 풀이에 나오는 승률은 끝까지 갔을 때의 값이에요. 실제는 그 두 값 사이에 있어요.'} '${outs} 대 ${unseen - outs}'는 확률이 아니라 비율이라 그대로 %로 읽으면 안 돼요.`,
            ['rule_of_2_4', 'implied_odds'], seed, '한 장이면 아웃 × 2, 두 장이면 아웃 × 4. 아웃이 8장을 넘으면 × 4는 조금 넉넉하게 나오니 살짝 깎아서 생각하세요.'));
        }
      }
    }
    // 5) 쇼브 손익분기 폴드 에쿼티 (헤즈업 또는 SB 대 BB)
    const effBB = Math.min(S.stacks[0] + S.committed[0], S.stacks[1] + S.committed[1]) / bb;
    if (S.street === 'preflop' && L.canRaise && effBB <= 15 && (S.hu || hand.players[p].pos === 'SB')) {
      const effTo = Math.min(L.maxTo, S.stacks[o] + opC);   // 내가 상대를 커버하면 초과분은 돌려받으므로 위험 금액은 유효 스택까지
      const R = effTo - myC, Cc = effTo - opC, P0 = L.pot;
      const e = Sim.eqVsRange(me, Math.min(0.4, S.oppRange[o]), [], 2500);
      const K = e * (P0 + R + Cc) - R;
      if (K < 0) {
        const fe = -K / (P0 - K), w1 = R / (R + P0), anteDead = (hand.blinds.ante || 0) + (hand.deadMoney || 0);
        const P1 = P0 - anteDead, K1 = e * (P1 + R + Cc) - R, w2 = anteDead && K1 < 0 ? -K1 / (P1 - K1) : 1 - e;
        if (farEnough([fe, w1, w2], '%')) out.push(mkCalc('shove_fe', `${effBB.toFixed(1)}BB에서 올인(실제로 거는 금액 ${fc(R)})할 때, 손해를 보지 않으려면 상대가 최소 몇 % 폴드해야 할까요? (팟 ${fc(P0)}, 콜당했을 때 승률 약 ${pct(e)})`,
          `콜당했을 때의 손실 K = 승률×(팟+내 올인+상대 콜) − 내 올인 → FE = −K / (팟 − K)`, [{ t: '순수 블러프 공식: 내 올인 / (내 올인 + 팟)', why: '콜당하면 한 번도 못 이긴다고 본 식이에요. 콜당해도 이기는 판이 있으니 필요한 폴드율은 그보다 낮아요.' },
            anteDead ? { t: '앤티·데드머니를 빼고 계산', why: '앤티와 데드머니도 상대가 접으면 내가 가져가는 팟이에요. 빼면 쇼브를 실제보다 나쁘게 봐요.' } : { t: '1 − 콜당했을 때 승률', why: '지는 확률일 뿐, 팟 크기와 거는 금액을 따지지 않은 값이에요.' }],
          { value: fe * 100, unit: '%', tolerance: 5 },
          `K = ${pct(e)} × ${fc(P0 + R + Cc)} − ${fc(R)} = ${fc(K)}, 손익분기 FE = ${f1(fe)}. 순수 블러프 공식(${f1(w1)})은 콜당해도 이길 확률을 무시해 쇼브를 너무 비관적으로 봐요(=과다 폴드).`,
          ['push_fold_nash', 'fold_equity'], seed, '숏스택 쇼브는 "콜당해도 30~40%는 이긴다" + "앤티가 팟을 키운다" 덕에 필요한 폴드율이 생각보다 낮아요.'));
      }
    }
    // 6) MDF (리버에서 베팅을 처음 마주했을 때). 회의 #11 P13: MDF는 블러프의 승률이 0이고 수비가 블러프 캐처일 때의 무차별 조건이라
    //    (Chen & Ankenman 2006) 블러프에도 에쿼티가 남는 플랍·턴에는 내지 않는다.
    if (S.street === 'river' && C > 0 && myC === 0) {
      const Ppre = P - C, mdf = Ppre / (Ppre + C), w1 = 1 - C / (P + C), w2 = 1 - C / Math.max(1, Ppre);
      if (farEnough([mdf, w1, w2], '%')) out.push(mkCalc('mdf', `상대가 ${fc(Ppre)} 팟에 ${fc(C)}를 베팅했어요. 상대의 블러프가 자동으로 이득을 못 보게 하려면 내 레인지 중 최소 몇 %를 계속(콜·레이즈)해야 할까(MDF)?`,
        `베팅 전 팟 / (베팅 전 팟 + 베팅) = ${fc(Ppre)} / ${fc(Ppre + C)}`, [{ t: `1 − 팟 오즈 = 1 − ${fc(C)} / ${fc(P + C)}`, why: '내 콜의 본전 승률에서 나온 값이에요. MDF는 상대 블러프가 본전이 되는 폴드율에서 나와요(나누는 수가 베팅 전 팟 + 베팅).' },
          { t: `1 − 베팅 / 베팅 전 팟`, why: '베팅이 팟의 몇 %인지(크기)를 1에서 뺀 값이라, 베팅이 팟보다 크면 0 아래로 내려가요. 계속해야 하는 비율이 아니에요.' }], null,
        `MDF = ${f1(mdf)} (상대 블러프의 손익분기 폴드율 α = ${f1(1 - mdf)}). 단, MDF는 내 <b>레인지 전체</b>의 기준이지 이 핸드 하나의 정답이 아니에요 — 이번 핸드가 레인지의 아래쪽이면 접는 게 맞을 수 있어요. 세션 전체 폴드 비율 진단에 써요.`,
        ['mdf', 'bluff_alpha'], seed, '반팟 베팅 → 67% 방어, 팟 베팅 → 50% 방어.'));
    }
    // 7) 유효 BB / M (첫 결정, 25BB 이하)
    if (firstDecision && (S.stacks[p] + myC) / bb <= 25) {
      const n = hand.playersLeft || (S.hu ? 2 : 9), sb = hand.blinds.sb || bb / 2, ante = hand.blinds.ante || 0;
      const orbit = sb + bb + (hand.blinds.anteType === 'each' ? ante * n : hand.blinds.anteType === 'bb' ? ante : 0);
      const mine = S.stacks[p] + myC + (hand.players[p].antePaid || 0), M = mine / orbit;
      // 회의 #17 F-18: BB 앤티 오답은 남은 인원 n명분(3명 남은 판에 '9명분'이 나오지 않게). 값이 정답과 너무 가까우면 'BB × 2'로 바꾼다
      const w1 = mine / bb, wAnte = hand.blinds.anteType === 'bb' && ante ? mine / (sb + bb + ante * n) : null, wBB2 = mine / (bb * 2);
      const useAnte = wAnte != null && farEnough([M, w1, wAnte], 'bb'), w2 = useAnte ? wAnte : wBB2;
      const w2o = useAnte ? { t: `BB 앤티를 남은 ${n}명 모두 낸다고 곱해서`, why: 'BB 앤티는 빅 블라인드 한 사람이 한 번만 내요. 인원수만큼 곱하면 한 바퀴 비용이 부풀어요.' } : { t: '스택 / (BB × 2)', why: 'SB는 BB의 절반이고, 앤티도 빠졌어요. 한 바퀴에 실제로 나가는 칩으로 나눠야 해요.' };
      if (farEnough([M, w1, w2], 'bb')) out.push(mkCalc('m_ratio', `내 스택 ${fc(mine)}. M(한 바퀴 버틸 수 있는 횟수)은 약 얼마일까요? (SB ${fc(sb)}, BB ${fc(bb)}${ante ? `, 앤티 ${fc(ante)} ${hand.blinds.anteType === 'bb' ? 'BB 앤티' : '각자'}` : ''})`,
        `스택 / (SB + BB + 한 바퀴 앤티 ${fc(orbit - sb - bb)})`, [{ t: '스택 / BB(=BB 수)', why: 'BB 수는 블라인드 한 번 값으로 나눈 거예요. M은 한 바퀴(SB + BB + 앤티)를 몇 번 버티는지예요.' }, w2o],
        { value: M, unit: '', tolerance: Math.max(0.5, M * 0.1) },
        `M = ${fc(mine)} / ${fc(orbit)} ≈ ${M.toFixed(1)} (유효 스택 ${effBB.toFixed(1)}BB). M이 10 아래면 푸시/폴드 구간에 가까워 '작게 오픈했다 접기'보다 '올인 또는 폴드'가 나아요.`,
        ['stack_depth', 'push_fold_nash'], seed, '대략 M ≈ BB 수 / 2.5 (BB 앤티 구조).'));
    }
    return out;
  }
  function qCalc(S, hand, p, L, seed, noPrice, noCall) {
    // 회의 #16: 액션 전 믿음 문항에서 이미 본전(팟 오즈)을 물었으면 같은 계산을 또 내지 않는다
    // 2차 리뷰: 내가 레이즈·올인을 골랐으면 '콜' 기준 문항(본전·콜 EV)은 내 행동과 어긋나므로 내지 않는다
    const c = calcCandidates(S, hand, p, L, seed).filter(x => !(noPrice && x.calcId === 'pot_odds') && !(noCall && (x.calcId === 'pot_odds' || x.calcId === 'call_ev')));
    if (!c.length) return null;
    return c[hash(seed + 'pick') % Math.min(2, c.length)];   // 우선순위 상위 2개 중 하나(같은 결정은 항상 같은 문항)
  }

  // when the learner chose to FOLD: what was the deciding reason at this moment?
  // 회의 #17 F-12: ① 판정(game.js foldJudge의 결과 judge: type·e·need·m·tol·bf·bfStar)을 받아 같은 기준으로 가른다.
  //   - 칩으로 콜이 확실히 나은데(m > tol) 채점하는 결정이 과다 폴드면, '상금 때문에'를 ✅로 채점하지 않고 해설 첫 문장을 "이 폴드는 손해였어요"로.
  //   - '아슬아슬'은 |m| ≤ tol(① 판정과 같은 폭)일 때만. 상금 문단은 한 번만.
  function localJudge(S, hand, p, L) {   // judge를 못 받았을 때(감사 스크립트 등): foldJudge와 같은 식의 간이판
    const o = 1 - p, me = Sim.cardsOf(S, hand, p), allin = L.toCall >= S.stacks[p] || S.stacks[o] === 0;
    const eRaw = Sim.eqVsRange(me, Sim.rangeOf(S, o), S.board, 2500), R = Sim.realizeFactor(S, p, allin), e = eRaw * R;
    const need = L.toCall ? L.toCall / (L.pot + L.toCall) : 0, tol = S.street === 'preflop' ? 0.05 : (S.street === 'river' || allin) ? 0.06 : 0.08;
    const scored = (allin && (S.street === 'preflop' || S.hu)) || S.street === 'river';
    return { e, eRaw, R, need, m: e - need, tol, scored, type: null, bf: null, bfStar: null };
  }
  function qFold(S, hand, p, L, seed, action, judge) {
    const j = judge && judge.e != null && judge.need != null ? judge : localJudge(S, hand, p, L);
    const e = j.e, need = j.need, m = j.m != null ? j.m : e - need, tol = j.tol || 0.05;
    const rp = Sim.riskPremium(S, hand, p), elim = rp.eliminate && (rp.level === 'large' || rp.level === 'medium');
    const P = {
      price: '가격이 안 맞아요 — 내가 이길 확률이 본전 승률에 못 미쳐요',
      icm: '지면 탈락이에요 — 상대 칩이 더 많아서, 아슬아슬한 승부라면 상금을 생각해 접는 게 나아요',
      range: '상대가 친 걸 보면(레이즈, 큰 베팅, 계속된 베팅) 강한 패일 가능성이 높아졌어요',
      none: '지금 보니 접을 이유가 약했어요',
      enter: '먼저 들어가기엔 약한 패예요',
      w1: '이미 낸 칩이 아까워서, 더 잃기 전에 그만둬요',
      w2: '내 카드 두 장이 약해 보여요(상대가 무슨 패일지는 생각하지 않음)',
    };
    const eTxt = `${pct(e)}${j.R != null && j.R < 1 ? '(남은 베팅 몫을 뺀 값)' : ''}`;
    const gap = Math.round(Math.abs(m) * 100);
    // 탈락 위험이 없을 때 상금 부담을 rp.level에 맞춰 한 마디로(rp.text와 같은 말을 되풀이하지 않는다)
    const lvl = rp.level === 'small' ? ' 상금 부담도 작고요.' : rp.level === 'medium' && !rp.eliminate ? ' 내 칩의 큰 몫이 걸려 상금 부담이 어느 정도 있지만, 이 가격 차이를 뒤집을 만큼은 아니에요.' : '';
    const over = m > tol, close = Math.abs(m) <= tol, scoredOver = over && j.scored !== false && (j.type == null || j.type === 'overFold');
    let key, why;
    if (L.toCall && m < -tol) { key = 'price'; why = `상대가 들고 있을 만한 패들을 상대로 이길 확률은 ${eTxt}쯤인데, 손해 보지 않으려면 ${pct(need)}는 이겨야 해요. 가격이 안 맞으니 접는 게 맞아요.`; }
    else if (close && elim) { key = 'icm'; why = `칩만 놓고 보면 이길 확률 ${eTxt}에 본전 승률 ${pct(need)}로 아슬아슬해요(차이 ${gap}%p). 이렇게 비슷할 때는 지면 탈락이라는 상금 부담이 폴드 쪽으로 기울게 해요.`; }
    else if (close) { key = m < 0 ? 'price' : 'range'; why = `칩만 놓고 보면 이길 확률 ${eTxt}에 본전 승률 ${pct(need)}로 아슬아슬해요(차이 ${gap}%p). 콜도 폴드도 큰 실수는 아니에요.${m >= 0 ? ' 접는다면 상대가 친 걸 보고 강한 패 쪽으로 읽었기 때문일 거예요.' : ''}`; }
    else if (j.type === 'icmHold') { key = 'icm'; why = `칩으로는 콜이 나아요(이길 확률 ${eTxt}, 본전 승률 ${pct(need)}). 그래도 지면 탈락이라, 상금 부담(버블 팩터)이 얼마나 크냐에 따라 폴드도 맞을 수 있는 자리예요${j.bf ? `(이 자리 추정 ${j.bf.lo}~${j.bf.hi}, 폴드가 맞으려면 ${j.bfStar} 이상)` : ''}.`; }
    else if (scoredOver) { key = 'none'; why = `<b>이 폴드는 손해였어요.</b> 칩으로 보면 이길 확률 ${eTxt}가 본전 승률 ${pct(need)}보다 ${gap}%p 높아서 콜이 나은 자리예요.${!S.hu && j.bfStar ? ` 상금 때문에 접는 게 맞으려면 버블 팩터가 ${j.bfStar} 이상이어야 해요${j.bf ? `(이 자리 추정 ${j.bf.lo}~${j.bf.hi})` : ''}.` : elim ? ' 지면 탈락이라는 부담을 감안해도 이 차이를 뒤집기는 어려워요.' : ''}`; }
    else { key = 'range'; why = `가격만 보면 따라갈 만해요(이길 확률 ${eTxt}, 본전 승률 ${pct(need)}).${lvl} 그런데도 접는다면 이유는 하나, 상대가 친 걸 보니 강한 패일 가능성이 높다고 읽었기 때문이어야 해요.${over && j.scored === false ? ' 뒤에 베팅이 남은 결정이라 ①에서는 참고로만 봤어요.' : ''}`; }
    // 실제 프로가 여기서 접었고 foldBasis가 있으면, 그 '결정적 계기'를 정답으로 쓴다(아까운 폴드로 채점한 자리는 제외: 손해를 정답으로 만들지 않는다)
    // 상대가 아직 벳·레이즈하지 않았는데(블라인드만) 접었으면 '상대가 친 걸 보면'은 말이 안 된다(회의 #19)
    if ((key === 'range' || key === 'price') && !S.log.some(x => x.p === 1 - p && /^(bet|raise|allin|call)$/.test(x.act))) { key = 'enter'; why = '상대는 아직 아무것도 하지 않았어요. 블라인드를 두고 먼저 들어가기엔 약한 패라서 접은 거예요.'; }
    const fb = action && action.act === 'fold' && action.foldBasis;
    let correct = P[key];
    if (fb && fb.trigger && key !== 'none') { correct = fb.trigger.length > 140 ? fb.trigger.slice(0, 137) + '…' : fb.trigger; why = `프로가 접은 이유예요. ${fb.trigger}${fb.whyNow ? ` ${fb.whyNow}` : ''}`; }
    // 보기마다 '왜 아닌가' 한 줄 (F-18)
    const WHY = {
      price: m >= 0 ? `가격은 콜해도 되는 가격이었어요. 이길 확률 ${eTxt}가 본전 승률 ${pct(need)}보다 높았어요. 이걸 골랐다면 고칠 곳은 가격 계산이 아니라 내 승률 예측이에요.` : '가격만으로는 접을 만큼 모자라지 않았어요.',
      icm: !rp.eliminate ? '지금은 져도 탈락하지 않는 자리라, 이 이유는 맞지 않아요.' : over ? `상금 부담은 있지만, 칩으로 ${gap}%p 남는 콜을 뒤집을 만큼은 아니에요.` : '탈락 부담보다 가격이 먼저예요. 가격만으로도 접을 이유가 충분했어요.',
      range: key === 'price' ? '상대 패를 읽는 건 좋아요. 다만 여기서는 그 읽기를 넣어 셈한 이길 확률로도 가격이 안 맞아서, 가격이 더 직접적인 이유예요.' : over ? '상대가 친 걸 보고 좁힌 패들로 이미 셈했는데도 콜이 나았어요. 더 강하게 읽을 근거가 따로 있지 않다면 이유가 되기 어려워요.' : '상대 패 읽기는 이미 이길 확률에 들어 있어요.',
      none: '접을 이유가 있었어요. 위 해설을 보세요.',
      w1: '이미 낸 칩은 돌아오지 않아요. 결정에는 앞으로 낼 칩과 얻을 칩만 넣어요(매몰 비용).',
      w2: '내 카드 두 장만 보면 안 돼요. 상대가 이렇게 칠 만한 패들과 가격을 같이 봐야 해요.',
    };
    // 그럴듯한 오답: 이 상황에서 성립하지 않는 근거 1개 + 흔한 실수 1개. 과다 폴드면 '상금 때문에'(탈락 자리) 또는 '상대가 강해 보여서'를 미끼로 둔다
    const falseKeys = key === 'none' ? ['price', elim ? 'icm' : 'range'] : (key === 'enter' ? ['icm'] : ['price', 'icm', 'range']).filter(k => k !== key && !(k === 'price' && m < 0) && !(k === 'icm' && rp.eliminate));
    const h = hash(seed + 'fold');
    const wk = [falseKeys.length ? falseKeys[h % falseKeys.length] : 'w2', h % 2 ? 'w1' : 'w2'];
    if (wk[0] === wk[1]) wk[1] = wk[0] === 'w1' ? 'w2' : 'w1';
    const a = arrange(correct, wk.map(k => ({ t: P[k], why: WHY[k] })), seed + 'fold');
    // 상금 문단은 한 번만: 본문(why)이 이미 상금 부담을 말했으면(range의 lvl, 버블 팩터를 적은 none·icmHold) 덧붙이지 않는다
    const saidPrize = (key === 'range' && lvl) || (key === 'none' && !S.hu && (j.bfStar || elim)) || (j.type === 'icmHold' && j.bf);
    const tail = rp.text && !saidPrize ? `<br><span class="small">상금 쪽을 보면: ${rp.text}.</span>` : '';
    return { q: '접기로 한 가장 큰 이유는 무엇인가요?', options: a.options, answer: a.answer, optWhy: a.optWhy, fold: true, overFold: key === 'none',
      explain: `${why}${tail}`,
      principles: key === 'icm' ? ['icm_basics', 'pot_odds'] : key === 'price' ? ['pot_odds', 'range_thinking'] : key === 'none' ? ['pot_odds', 'icm_basics'] : ['range_thinking', 'hero_call'] };
  }

  // ---------- 씽킹 프로세스 카드 (회의 #2 백로그 11; research/thinking-process.md의 공통 7단계) ----------
  const STEPS = [
    { id: 'situation', ko: '상황 — 스택 깊이·포지션·토너먼트 압박(ICM)' },
    { id: 'profile', ko: '상대 성향 — 이 선수의 스타일·리드·최근 흐름' },
    { id: 'range', ko: '상대 레인지 — 이 액션을 할 만한 핸드들' },
    { id: 'myhand', ko: '내 핸드 위치 — 내 레인지에서 강한 쪽인가 약한 쪽인가' },
    { id: 'price', ko: '가격 — 팟 오즈·본전 승률·실현률' },
    { id: 'goal', ko: '목적 — 밸류·블러프·보호·폴드 에쿼티' },
    { id: 'plan', ko: '다음 계획 — 다음 스트리트·팟 크기 관리' },
  ];
  const P2STEP = { stack_depth: 'situation', push_fold_nash: 'situation', spr: 'situation', icm_basics: 'situation', chip_leader_pressure: 'situation', hu_position: 'situation',
    live_reads: 'profile', balance_vs_exploit: 'profile', tilt_and_variance: 'profile',
    range_thinking: 'range', hu_preflop_ranges: 'range', polarized_vs_merged: 'range', board_texture: 'range',
    hand_strength_categories: 'myhand', preflop_matchups: 'myhand', dominated_hands: 'myhand', coinflip: 'myhand', blockers: 'myhand', hand_rankings: 'myhand',
    pot_odds: 'price', rule_of_2_4: 'price', implied_odds: 'price', reverse_implied_odds: 'price', mdf: 'price', equity_realization: 'price', fundamental_theorem: 'price',
    value_bet: 'goal', bluff_alpha: 'goal', semi_bluff: 'goal', fold_equity: 'goal', cbet: 'goal', check_raise: 'goal', hero_call: 'goal', bet_sizing: 'goal',
    pot_control: 'plan', slowplay: 'plan' };
  // 프로의 결정적 단계: 그 액션의 첫 번째(가장 중요한) 교과서 원리가 속한 단계
  function proStep(action) {
    const ps = (action && action.principles) || [];
    for (const id of ps) if (P2STEP[id]) return P2STEP[id];
    return null;
  }
  function qThink(action) {
    const ps = proStep(action);
    return { thinking: true, q: '이 결정을 할 때 가장 중요하게 본 기준은 무엇인가요? (정답은 없어요. ②에서 프로의 생각과 비교해 봐요)', options: STEPS.map(s => s.ko), stepIds: STEPS.map(s => s.id), answer: ps ? STEPS.findIndex(s => s.id === ps) : -1,
      explain: ps ? `프로가 여기서 중요하게 본 기준은 <b>${STEPS.find(s => s.id === ps).ko.split(' — ')[0]}</b>예요(해설 기준).` : '프로가 무엇을 중요하게 봤는지는 기록이 없어요.', principles: [] };
  }
  // Q1 (베팅을 마주했을 때): 내 실현 승률이 필요 승률보다 높은가/비슷한가/낮은가 — 폴드 판정과 같은 기준
  function qVsNeed(S, hand, p, L, seed) {
    const o = 1 - p, me = Sim.cardsOf(S, hand, p);
    const allin = L.toCall >= S.stacks[p] || S.stacks[o] === 0;
    const eRaw = Sim.eqVsRange(me, Sim.rangeOf(S, o), S.board, 2500), R = Sim.realizeFactor(S, p, allin), e = eRaw * R;
    const need = L.toCall / (L.pot + L.toCall), m = e - need;
    const opts = ['본전보다 확실히 높아요 → 콜할 만한 가격', '본전과 비슷해요(±5%p 이내) → 아슬아슬한 가격', '본전보다 확실히 낮아요 → 비싼 가격'];
    const k = m > 0.05 ? 0 : m < -0.05 ? 2 : 1;
    return { q: `상대가 들 만한 패에 내가 이길 확률은, 본전 승률 ${pct(need)}와 비교하면 어떤가요?${R < 1 ? ' (뒤에 나올 벳까지 생각해서)' : ''}`, options: opts, answer: k,
      explain: `${S.board.length === 5 ? '콜하면' : '끝까지 가면'} 약 ${pct(eRaw)} 이겨요.${R < 1 ? ` 뒤에 벳이 더 남아 있어서 ${Sim.isIP(S, p) ? '조금' : '(먼저 행동하는 자리라 더)'} 깎으면 ${pct(e)}예요.` : ''} 본전은 ${pct(need)}라서 ${m > 0.05 ? '콜할 만한 가격이에요' : m < -0.05 ? '콜하기엔 비싼 가격이에요' : '아슬아슬해요'}.`,
      principles: ['pot_odds', 'equity_realization', 'range_thinking'] };
  }

  function build(S, hand, p, L, action, choice, opts) {
    opts = opts || {};
    // 핵심 결정에서만 출제: 베팅을 마주했을 때, 폴드할 때, 실제 기록과 갈라질 때. 핸드당 최대 4문항.
    const key = L.toCall > 0 || (choice && choice.act === 'fold') || opts.diverge;
    const budget = Math.max(0, 4 - (opts.askedSoFar || 0));
    const isFold = choice && choice.act === 'fold';
    if (!key || (!budget && !isFold)) return [];
    const seedQ = hand.id + '|' + S.street + '|' + S.board.join('') + '|' + S.committed.join(',') + '|' + p;
    if (opts.level !== 'full') {
      // 입문(회의 #5): 숫자를 주지 않고 비교만 시키는 문항과 7지선다는 내지 않는다.
      // 폴드하면 폴드 근거 1문항, 드로우가 있으면 아웃 계산 1문항(핸드당 한 번). 가격 계산은 액션 전 믿음 문항에서 한다.
      const list = [];
      if (isFold) list.push(action && action.foldQuiz ? Object.assign({ authored: true, fold: true }, action.foldQuiz) : qFold(S, hand, p, L, seedQ, action, opts.judge));
      if (L.toCall > 0 && (opts.askedSoFar || 0) < 1) { const pick = calcCandidates(S, hand, p, L, seedQ).find(x => x.calcId === 'outs'); if (pick) list.push(pick); }
      return list;
    }
    const aggr = !!(choice && /^(raise|allin|bet)$/.test(choice.act));
    const q1 = L.toCall > 0 && !aggr ? qVsNeed(S, hand, p, L, seedQ) : qEquity(S, hand, p, seedQ);
    const q2 = qCalc(S, hand, p, L, seedQ, opts.beliefAsked, aggr || L.toCall > 0);   // 바로 앞 문항이 승률과 본전의 비교라, 같은 답이 나오는 콜 EV·본전 문항은 내지 않는다(회의 #19)
    const list = [];
    // 폴드할 때는 '폴드 근거' 문항이 최우선(예산이 1개만 남아도 이것부터)
    if (choice && choice.act === 'fold') list.push(action && action.foldQuiz ? Object.assign({ authored: true, fold: true }, action.foldQuiz) : qFold(S, hand, p, L, seedQ, action, opts.judge));
    list.push(q1);
    if (q2) list.push(q2);
    list.push(qThink(action));
    return list.slice(0, Math.max(budget, choice && choice.act === 'fold' ? 1 : 0));
  }
  function buildLegacy(S, hand, p, L, action, choice) {
    const seedF = hand.id + '|' + S.street + '|' + S.board.join('') + '|' + S.committed.join(',') + '|' + p;
    if (choice && choice.act === 'fold') {
      const base = action && Array.isArray(action.quiz) && action.quiz.length ? action.quiz.slice(0, 2).map(q => Object.assign({ authored: true }, q)) : [qEquity(S, hand, p, seedF), qCalc(S, hand, p, L, seedF) || qMath(S, hand, p, L, seedF)];
      const fq = action && action.foldQuiz ? Object.assign({ authored: true, fold: true }, action.foldQuiz) : qFold(S, hand, p, L, seedF, action);
      return base.concat([fq]);
    }
    if (action && Array.isArray(action.quiz) && action.quiz.length) return action.quiz.slice(0, 3).map(q => Object.assign({ authored: true }, q));
    const seed = hand.id + '|' + S.street + '|' + S.board.join('') + '|' + S.committed.join(',') + '|' + p;
    return [qEquity(S, hand, p, seed), qCalc(S, hand, p, L, seed) || qMath(S, hand, p, L, seed), qPosition(S, hand, p, L, seed)];
  }
  root.PokerQuiz = { build, calcCandidates, STEPS, P2STEP, proStep };
})(typeof window !== 'undefined' ? window : globalThis);
