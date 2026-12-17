/* glossary.js — 화면에 나오는 포커 용어에 점선 밑줄을 긋고, 마우스를 올리거나 탭하면 뜻이 뜨게 한다(tips.js).
   본문에 괄호로 풀어 쓰지 않는다(회의 #5). 블록마다 첫 등장에만 밑줄을 긋는다.
   교과서 원리와 이어진 용어는 data-pid가 붙어 설명 상자에서 교과서로 갈 수 있다.
   숫자 뒤 단위(예: 39.5BB), 카드·칩·입력창 안은 건드리지 않는다. */
(function () {
  'use strict';
  const G = {
    'UTG+1': ['Under the Gun +1', '언더 더 건 다음 자리'],
    'UTG+2': ['Under the Gun +2', '언더 더 건 두 번째 다음 자리'],
    UTG: ['Under the Gun', '언더 더 건 · 프리플랍 첫 행동 자리'],
    MP: ['Middle Position', '미들 포지션'],
    LJ: ['Lojack', '로잭'],
    HJ: ['Hijack', '하이잭'],
    CO: ['Cutoff', '컷오프 · 버튼 오른쪽 자리'],
    BTN: ['Button', '버튼 · 딜러 자리'],
    SB: ['Small Blind', '스몰 블라인드'],
    BB: ['Big Blind', '빅 블라인드'],
    IP: ['In Position', '인 포지션 · 나중에 행동'],
    OOP: ['Out of Position', '아웃 오브 포지션 · 먼저 행동'],
    SPR: ['Stack-to-Pot Ratio', '스택 대비 팟 비율'],
    EV: ['Expected Value', '기대값'],
    RFI: ['Raise First In', '첫 오픈 레이즈'],
    MDF: ['Minimum Defense Frequency', '최소 방어 빈도'],
    GTO: ['Game Theory Optimal', '게임 이론 최적 전략'],
    ICM: ['Independent Chip Model', '독립 칩 모델'],
    LAG: ['Loose-Aggressive', '루즈-어그레시브'],
    TAG: ['Tight-Aggressive', '타이트-어그레시브'],
    FT: ['Final Table', '파이널 테이블'],
    HU: ['Heads-Up', '헤즈업 · 1대1'],
    NLHE: ["No-Limit Hold'em", '노리밋 홀덤'],
    NLH: ["No-Limit Hold'em", '노리밋 홀덤'],
    WSOP: ['World Series of Poker', '월드 시리즈 오브 포커'],
    WSOPE: ['World Series of Poker Europe', '월드 시리즈 오브 포커 유럽'],
    EPT: ['European Poker Tour', '유러피언 포커 투어'],
    WPT: ['World Poker Tour', '월드 포커 투어'],
    SHRB: ['Super High Roller Bowl', '슈퍼 하이롤러 볼'],
    PSPC: ['PokerStars Players Championship', '포커스타즈 플레이어스 챔피언십'],
    PGT: ['PokerGO Tour', '포커고 투어'],
    'C벳': ['Continuation Bet', '연속 베팅 · 프리플랍 레이저의 플랍 베팅'],
    '3벳': ['3-Bet', '리레이즈 · 세 번째 베팅'],
    Ax: ['A-x', '에이스와 아무 카드 한 장(A♠5♦ 같은 패)'],
    Kx: ['K-x', '킹과 아무 카드 한 장'],
    '4벳': ['4-Bet', '3벳에 대한 리레이즈'],
    '5벳': ['5-Bet', '4벳에 대한 리레이즈'],
  };
  // 한글 용어 → [쉬운 말 풀이, 교과서 원리 id]. 긴 말부터 찾는다.
  const KO = {
    '폴드 에퀴티': ['내가 베팅했을 때 상대가 접어 줘서 얻는 이득', 'fold_equity'],
    '임플라이드 오즈': ['노리는 패가 완성되면 그 뒤에 더 받을 칩까지 넣은 계산', 'implied_odds'],
    '에퀴티 실현': ['계산상 이길 확률을 실제로 얼마나 챙기는가. 나중에 행동하면 더 많이 챙긴다', 'equity_realization'],
    '실현률': ['계산상 이길 확률 중 실제로 챙기는 몫. 뒤에 베팅이 남아 있으면 이기고 있어도 접게 되는 판이 생겨 100%를 못 챙긴다. 이 앱은 자리(먼저/나중 행동)에 따른 고정 규칙값을 쓴다', 'equity_realization'],
    '추정 레인지': ['상대가 지금까지 한 행동으로 미루어, 상대가 들고 있을 만한 패들', 'range_thinking'],
    '레인지': ['상대가 들고 있을 만한 패들의 묶음. 한 가지 패로 찍지 않고 여러 패로 본다', 'range_thinking'],
    '필요 승률': ['콜해서 본전이 되려면 이겨야 하는 최소 확률 = 내 콜 ÷ (팟 + 내 콜)', 'pot_odds'],
    '팟 오즈': ['콜 가격. 내 콜 ÷ (팟 + 내 콜)이 본전 기준', 'pot_odds'],
    '유효 스택': ['두 사람 스택 중 작은 쪽. 이 판에서 실제로 걸 수 있는 최대치', 'stack_depth'],
    '에퀴티': ['끝까지 갔을 때 이길 확률(비기면 절반)', null],
    '에쿼티': ['끝까지 갔을 때 이길 확률(비기면 절반)', null],
    '필요 에쿼티': ['콜해서 본전이 되려면 이겨야 하는 최소 확률 = 내 콜 ÷ (팟 + 내 콜)', 'pot_odds'],
    // 2차 리뷰: 입문자가 막히는 해설 용어(턴·배럴·Ax 등)
    '턴': ['네 번째 공용 카드가 깔린 단계', null],
    '두 번째 배럴': ['플랍에 베팅한 사람이 턴에서 한 번 더 이어서 하는 베팅', null],
    '세 번째 배럴': ['플랍·턴에 이어 리버에서도 또 하는 베팅', null],
    '배럴': ['스트리트마다 이어서 하는 베팅. 두 번째 배럴은 턴, 세 번째는 리버', null],
    '림프': ['프리플랍에 레이즈하지 않고 빅 블라인드만큼만 맞춰 들어가는 것', null],
    '셔브': ['남은 칩을 전부 거는 것(올인)', null],
    '쇼브': ['남은 칩을 전부 거는 것(올인)', null],
    '스틸': ['블라인드·앤티를 가져가려고 뒤쪽 자리에서 하는 오픈 레이즈', null],
    '체크레이즈': ['먼저 체크했다가 상대가 베팅하면 레이즈하는 것', null],
    '체크백': ['마지막에 행동하는 사람이 베팅하지 않고 체크로 넘기는 것', null],
    '플로트': ['지금은 약해도 다음 스트리트에 빼앗을 생각으로 콜하는 것', null],
    '수딧': ['두 장이 같은 무늬(예: A♠K♠)', null],
    '수티드': ['두 장이 같은 무늬(예: A♠K♠)', null],
    '오프수트': ['두 장의 무늬가 다름(예: A♠K♥)', null],
    '거트샷': ['가운데 한 장만 들어오면 되는 스트레이트 드로우(아웃 4장)', null],
    '넛': ['지금 보드에서 나올 수 있는 가장 센 패', null],
    '블러프': ['더 센 패를 접게 하려고 약한 패로 하는 베팅', null],
    '드로우': ['한두 장 더 들어오면 완성되는 패(스트레이트·플러시 등)', null],
    '도미네이트': ['같은 카드를 공유하면서 키커가 밀리는 상태(예: AK에 대한 AQ)', null],
    '컨티뉴에이션 벳': ['프리플랍 레이저가 플랍에서 이어서 하는 베팅(C벳)', null],
    '아웃': ['내 패를 이기는 패로 바꿔 주는 남은 카드', 'rule_of_2_4'],
    '블러프 캐처': ['상대가 블러프일 때만 이기는 패', 'hero_call'],
    '세미 블러프': ['지금은 지고 있지만 좋아질 수 있는 패로 하는 베팅', 'semi_bluff'],
    '블로커': ['내가 들고 있어서 상대가 가질 수 없게 된 카드', 'blockers'],
    '밸류 벳': ['더 약한 패가 콜해 주길 바라고 하는 베팅', 'value_bet'],
    '매몰 비용': ['이미 낸 칩. 돌려받지 못하므로 지금 결정에 넣지 않는다', null],
    '버블 팩터': ['졌을 때 잃는 상금 ÷ 이겼을 때 얻는 상금. 1보다 클수록 콜에 더 높은 승률이 필요하다', 'icm_basics'],
    '쇼다운': ['마지막 베팅이 끝나고 패를 열어 승부를 가리는 것', null],
    '프리플랍': ['공용 카드가 깔리기 전, 내 두 장만 보고 하는 첫 베팅 단계', null],
    '플랍': ['공용 카드 세 장이 깔린 단계', null],
    '리버': ['마지막(다섯 번째) 공용 카드가 깔린 단계', null],
    '헤즈업': ['두 사람만 남은 1대1 승부', 'hu_position'],
    '올인': ['남은 칩을 전부 거는 것', null],
    '오버페어': ['보드의 어떤 카드보다도 높은 포켓 페어', null],
    '탑 페어': ['보드에서 가장 높은 카드와 맞춘 페어', null],
    '키커': ['같은 페어끼리 승부를 가르는 나머지 높은 카드', null],
    '인 포지션': ['상대보다 나중에 행동하는 자리. 상대 행동을 보고 정할 수 있어 유리하다', 'hu_position'],
    '아웃 오브 포지션': ['상대보다 먼저 행동하는 자리. 정보 없이 먼저 정해야 해서 불리하다', 'hu_position'],
  };
  const koKeys = Object.keys(KO).sort((a, b) => b.length - a.length);
  const keys = Object.keys(G).sort((a, b) => b.length - a.length).map(k => k.replace(/[+]/g, '\\+'));
  const RE = new RegExp('(?<![A-Za-z0-9+.\\-])(' + keys.join('|') + ')(?![A-Za-z0-9+\\-])|(?<![가-힣])(' + koKeys.join('|') + ')', 'g');   // 2차 리뷰: '턴'이 '패턴' 안에서 잡히지 않게 한글 낱말 앞머리에서만
  const SKIP = 'SCRIPT,STYLE,INPUT,TEXTAREA,SELECT,ABBR,CODE,PRE,BUTTON,.term,.tipbox,.pk-card,.pk-chip,.pk-stack,.pk-stackval,#trainer-log,.noterm';
  const BLOCK = '#panel,#thought,#modal-body,#under,#action-log li,#hand-title,#hand-meta,.pk-nameplate,.hand-card,.hero,.branch-flag,.toast,[class*="toast"]';
  const DONE = new WeakSet();
  // 데이터에 이미 "BB(Big Blind, 빅 블라인드)"처럼 풀어 쓴 곳은 괄호 부분을 걷어 낸다(설명은 툴팁으로)
  const reEsc = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const STRIP = new RegExp('(' + keys.join('|') + ')\\((?:' + Object.keys(G).map(k => reEsc(G[k][0])).join('|') + ')[^)]*\\)', 'g');
  const strip = t => String(t == null ? '' : t).replace(STRIP, '$1');

  function tipOf(k) { return G[k] ? `${G[k][0]} — ${G[k][1]}` : KO[k][0]; }
  function blockOf(node) { const el = node.parentElement; return (el && el.closest(BLOCK)) || document.body; }
  function processText(tn) {
    if (DONE.has(tn)) return;
    const txt = strip(tn.nodeValue); RE.lastIndex = 0;
    if (!txt || !RE.test(txt)) return;
    const p = tn.parentElement; if (!p || p.closest(SKIP)) return;
    const block = blockOf(tn);
    const seen = new Set([...block.querySelectorAll('.term.first')].map(e => e.dataset.k));
    const frag = document.createDocumentFragment();
    let last = 0; RE.lastIndex = 0; let m;
    while ((m = RE.exec(txt))) {
      const k = m[1] || m[2];
      if (m.index > last) { const t = document.createTextNode(txt.slice(last, m.index)); DONE.add(t); frag.appendChild(t); }
      const a = document.createElement('span'); a.className = 'term' + (seen.has(k) ? '' : ' first'); seen.add(k);
      a.dataset.k = k; a.dataset.tip = tipOf(k); if (KO[k] && KO[k][1]) a.dataset.pid = KO[k][1];
      a.textContent = k; frag.appendChild(a);
      last = m.index + k.length;
    }
    if (last < txt.length) { const t = document.createTextNode(txt.slice(last)); DONE.add(t); frag.appendChild(t); }
    tn.parentNode.replaceChild(frag, tn);
  }
  function walk(root) {
    if (!root) return;
    if (root.nodeType === 3) return processText(root);
    if (root.nodeType !== 1 || root.closest(SKIP)) return;
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const list = []; while (tw.nextNode()) list.push(tw.currentNode);
    list.forEach(processText);
  }
  function start() {
    walk(document.body);
    new MutationObserver(ms => ms.forEach(m => {
      if (m.type === 'characterData') return walk(m.target);
      m.addedNodes.forEach(walk);
    })).observe(document.body, { childList: true, subtree: true, characterData: true });
  }
  window.PokerGlossary = { terms: G, expand: walk, strip };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
