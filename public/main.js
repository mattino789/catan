import {
  chooseDiscardCards,
  chooseRobberHex,
  chooseSetupRoad,
  chooseSetupSettlement,
  chooseStealTarget,
  decideNextAiAction,
  evaluateTradeOffer,
  findWillingTradePartner,
  improveHumanTradeOffer,
} from './ai.js';
import { sound } from './audio.js';
import {
  BUILDING_COSTS,
  I18N,
  RESOURCES,
} from './constants.js';
import {
  buildCity,
  buildRoad,
  buildSettlement,
  buyDevCard,
  canAfford,
  canPlayDevCard,
  computeWinProbabilities,
  createGame,
  endTurn,
  executePlayerTrade,
  getLegalCityVertices,
  getLegalRoadEdges,
  getLegalSettlementVertices,
  getPublicVP,
  getTotalVP,
  getTradeRatio,
  getVPBreakdown,
  moveRobber,
  placeSetupRoad,
  placeSetupSettlement,
  playKnight,
  playMonopoly,
  playRoadBuilding,
  playYearOfPlenty,
  rollDice,
  stealFrom,
  submitDiscard,
  totalCards,
  tradeWithBank,
} from './engine.js';
import { BoardRenderer, createResourceIconSvg } from './renderer.js';
import { loadStats, recordGameResult, resetStats, summarizeStats } from './stats.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

let lang = 'pl';
let fastMode = false;
let state = createGame({ playerCount: 4, difficulty: 'medium', layout: 'balanced', targetVP: 10 });
let buildMode = null; // null | 'road' | 'settlement' | 'city'
let sessionId = 0;
let aiRunning = false;
let activeModalType = null;
let hintTimer = null;
let playerStats = loadStats();
let statsRecordedForGame = false;

function t() {
  return I18N[lang];
}

function el(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== '') node.textContent = text;
  return node;
}

const dom = {
  backHome: document.getElementById('back-home-link'),
  appTitle: document.getElementById('app-title'),
  turnBadge: document.getElementById('turn-badge'),
  btnStats: document.getElementById('btn-stats'),
  btnRules: document.getElementById('btn-rules'),
  btnSpeed: document.getElementById('btn-speed'),
  btnSound: document.getElementById('btn-sound'),
  btnLang: document.getElementById('btn-lang'),
  btnNewGame: document.getElementById('btn-new-game'),
  phaseBanner: document.getElementById('phase-banner'),
  boardSvg: document.getElementById('board-svg'),
  die1: document.getElementById('die-1'),
  die2: document.getElementById('die-2'),
  diceSum: document.getElementById('dice-sum'),
  bankStrip: document.getElementById('bank-strip'),
  hintToast: document.getElementById('hint-toast'),
  logScroll: document.querySelector('.log-columns-scroll'),
  playersList: document.getElementById('players-list'),
  logHeading: document.getElementById('log-heading'),
  gameLog: document.getElementById('game-log'),
  handHeading: document.getElementById('hand-heading'),
  handCards: document.getElementById('hand-cards'),
  devHeading: document.getElementById('dev-heading'),
  devCards: document.getElementById('dev-cards'),
  buildHeading: document.getElementById('build-heading'),
  btnRoll: document.getElementById('btn-roll'),
  btnRoad: document.getElementById('btn-build-road'),
  btnSettlement: document.getElementById('btn-build-settlement'),
  btnCity: document.getElementById('btn-build-city'),
  btnBuyDev: document.getElementById('btn-buy-dev'),
  labelRoad: document.getElementById('label-road'),
  labelSettlement: document.getElementById('label-settlement'),
  labelCity: document.getElementById('label-city'),
  labelDev: document.getElementById('label-dev'),
  costRoad: document.getElementById('cost-road'),
  costSettlement: document.getElementById('cost-settlement'),
  costCity: document.getElementById('cost-city'),
  costDev: document.getElementById('cost-dev'),
  btnTrade: document.getElementById('btn-trade'),
  btnCancelMode: document.getElementById('btn-cancel-mode'),
  btnEndTurn: document.getElementById('btn-end-turn'),
  modalBackdrop: document.getElementById('modal-backdrop'),
  modalCard: document.getElementById('modal-card'),
  modalTitle: document.getElementById('modal-title'),
  modalClose: document.getElementById('modal-close'),
  modalBody: document.getElementById('modal-body'),
  modalFooter: document.getElementById('modal-footer'),
};

const renderer = new BoardRenderer(dom.boardSvg, {
  onVertexClick: handleVertexClick,
  onEdgeClick: handleEdgeClick,
  onHexClick: handleHexClick,
});

function showHint(message) {
  dom.hintToast.textContent = message;
  dom.hintToast.classList.remove('hidden');
  if (hintTimer) clearTimeout(hintTimer);
  hintTimer = setTimeout(() => {
    dom.hintToast.classList.add('hidden');
  }, 2400);
}

function formatResourceMap(map) {
  const dict = t().resources;
  const parts = [];
  for (const r of RESOURCES) {
    if (map[r] > 0) parts.push(`${map[r]}× ${dict[r]}`);
  }
  return parts.join(', ');
}

function formatCompactLogEntry(entry) {
  const dict = t();
  const fn = dict.logCompact[entry.key];
  const p = entry.params || {};
  if (!fn) return entry.key;

  switch (entry.key) {
    case 'gameStart': return fn(p.n);
    case 'placeSettlement': return fn(p.round);
    case 'placeRoad': return fn();
    case 'roll': return fn(p.d1, p.d2, p.sum);
    case 'production': return fn(formatResourceMap(p.gained || {}));
    case 'bankShortage': return fn(dict.resources[p.resource] || p.resource);
    case 'robberSeven': return fn();
    case 'discard': return fn(p.n);
    case 'moveRobber': return fn(dict.resources[p.terrain] || p.terrain, p.number);
    case 'steal': return fn(p.victim);
    case 'stealYou': return fn(p.victim, dict.resources[p.resource] || p.resource);
    case 'buildRoad': return fn();
    case 'buildSettlement': return fn();
    case 'buildCity': return fn();
    case 'buyDev': return fn();
    case 'playKnight': return fn();
    case 'playRoadBuilding': return fn();
    case 'playYearOfPlenty': return fn(dict.resources[p.r1], dict.resources[p.r2]);
    case 'playMonopoly': return fn(dict.resources[p.resource], p.count);
    case 'bankTrade': return fn(p.giveAmt, dict.resources[p.giveRes], dict.resources[p.recRes]);
    case 'playerTrade': return fn(p.to, formatResourceMap(p.give), formatResourceMap(p.receive));
    case 'longestRoad': return fn(p.len);
    case 'largestArmy': return fn(p.n);
    case 'victory': return fn(p.vp);
    case 'tradeRejected': return fn(p.name);
    default: return entry.key;
  }
}

function getLogItemClass(key) {
  if (key === 'roll') return 'log-item-roll';
  if (key === 'production') return 'log-item-gain';
  if (key === 'buildRoad' || key === 'buildSettlement' || key === 'buildCity' || key === 'placeSettlement' || key === 'placeRoad' || key === 'buyDev') {
    return 'log-item-build';
  }
  if (key === 'bankTrade' || key === 'playerTrade' || key === 'tradeRejected') return 'log-item-trade';
  if (key === 'playKnight' || key === 'playRoadBuilding' || key === 'playYearOfPlenty' || key === 'playMonopoly' || key === 'longestRoad' || key === 'largestArmy' || key === 'victory') {
    return 'log-item-special';
  }
  if (key === 'robberSeven' || key === 'discard' || key === 'moveRobber' || key === 'steal' || key === 'stealYou') {
    return 'log-item-danger';
  }
  return '';
}

function renderCostRow(container, cost) {
  container.innerHTML = '';
  for (const [res, amt] of Object.entries(cost)) {
    const pip = el('span', 'cost-pip');
    pip.textContent = String(amt);
    pip.appendChild(createResourceIconSvg(res, 12));
    container.appendChild(pip);
  }
}

function getInteractiveTargets() {
  if (state.phase === 'GAME_OVER') return {};
  const current = state.players[state.currentPlayerId];
  if (!current.isHuman) return {};

  if (state.phase === 'SETUP_SETTLEMENT') {
    return { vertexIds: getLegalSettlementVertices(state, current.id), vertexMode: 'settlement' };
  }
  if (state.phase === 'SETUP_ROAD' || state.phase === 'ROAD_BUILDING') {
    return { edgeIds: getLegalRoadEdges(state, current.id) };
  }
  if (state.phase === 'MOVE_ROBBER') {
    return { hexIds: state.board.hexes.filter((h) => h.id !== state.robberHex).map((h) => h.id) };
  }
  if (state.phase === 'MAIN' && buildMode === 'road') {
    return { edgeIds: getLegalRoadEdges(state, current.id) };
  }
  if (state.phase === 'MAIN' && buildMode === 'settlement') {
    return { vertexIds: getLegalSettlementVertices(state, current.id), vertexMode: 'settlement' };
  }
  if (state.phase === 'MAIN' && buildMode === 'city') {
    return { vertexIds: getLegalCityVertices(state, current.id), vertexMode: 'city' };
  }
  return {};
}

function getPhaseBannerText() {
  const dict = t();
  const current = state.players[state.currentPlayerId];
  if (state.phase === 'GAME_OVER') {
    const winner = state.players[state.winnerId];
    return dict.phases.gameOver(winner?.name || '');
  }
  if (current.isHuman && state.phase === 'MAIN' && buildMode) {
    return dict.modes[buildMode];
  }
  switch (state.phase) {
    case 'SETUP_SETTLEMENT': return dict.phases.setupSettlement(current.name);
    case 'SETUP_ROAD': return dict.phases.setupRoad(current.name);
    case 'ROLL': return dict.phases.roll(current.name);
    case 'DISCARD': {
      const human = state.players[0];
      if (state.pendingDiscards[human.id]) {
        return dict.phases.discardYou(state.pendingDiscards[human.id]);
      }
      const nextId = Number(Object.keys(state.pendingDiscards)[0]);
      return dict.phases.discardWait(state.players[nextId]?.name || '');
    }
    case 'MOVE_ROBBER': return dict.phases.moveRobber(current.name);
    case 'STEAL': return dict.phases.steal(current.name);
    case 'ROAD_BUILDING': return dict.phases.roadBuilding(current.name, state.freeRoadsRemaining);
    case 'MAIN': return dict.phases.main(current.name);
    default: return dict.appTitle;
  }
}

function renderStaticLabels() {
  const dict = t();
  document.documentElement.lang = lang;
  dom.appTitle.textContent = dict.appTitle;
  dom.backHome.textContent = dict.backHome;
  dom.btnStats.textContent =
    playerStats.gamesPlayed > 0
      ? dict.statsBadge(playerStats.wins, playerStats.losses)
      : dict.stats;
  dom.btnRules.textContent = dict.rules;
  dom.btnSpeed.textContent = fastMode ? dict.speedFast : dict.speedNormal;
  dom.btnSound.textContent = sound.enabled ? dict.soundOn : dict.soundOff;
  dom.btnSound.setAttribute('aria-pressed', String(sound.enabled));
  dom.btnLang.textContent = dict.langSwitch;
  dom.btnNewGame.textContent = dict.newGame;
  dom.logHeading.textContent = dict.playersAndLog;
  dom.handHeading.textContent = dict.handTitle;
  dom.devHeading.textContent = dict.devCardsTitle;
  dom.buildHeading.textContent = dict.buildTitle;
  dom.btnRoll.textContent = dict.rollDice;
  dom.labelRoad.textContent = dict.road;
  dom.labelSettlement.textContent = dict.settlement;
  dom.labelCity.textContent = dict.city;
  dom.labelDev.textContent = dict.buyDev;
  dom.btnTrade.textContent = dict.trade;
  dom.btnCancelMode.textContent = dict.cancel;
  dom.btnEndTurn.textContent = dict.endTurn;
  renderCostRow(dom.costRoad, BUILDING_COSTS.road);
  renderCostRow(dom.costSettlement, BUILDING_COSTS.settlement);
  renderCostRow(dom.costCity, BUILDING_COSTS.city);
  renderCostRow(dom.costDev, BUILDING_COSTS.devCard);
}

function renderUI() {
  const dict = t();
  const human = state.players[0];
  const current = state.players[state.currentPlayerId];
  const isHumanTurn = current.isHuman && state.phase !== 'GAME_OVER';
  const colClass = state.players.length === 3 ? 'cols-3' : 'cols-4';

  renderStaticLabels();
  dom.turnBadge.textContent = `${dict.turn} ${state.turnNumber}`;
  dom.phaseBanner.textContent = getPhaseBannerText();

  // Dice HUD
  if (state.dice) {
    dom.die1.textContent = String(state.dice[0]);
    dom.die2.textContent = String(state.dice[1]);
    dom.diceSum.textContent = String(state.dice[0] + state.dice[1]);
  } else {
    dom.die1.textContent = '–';
    dom.die2.textContent = '–';
    dom.diceSum.textContent = '';
  }

  // Bank strip
  dom.bankStrip.innerHTML = '';
  for (const r of RESOURCES) {
    const item = el('span', `bank-item${state.bank[r] === 0 ? ' empty' : ''}`);
    item.title = dict.resources[r];
    item.appendChild(createResourceIconSvg(r, 14));
    item.appendChild(document.createTextNode(String(state.bank[r])));
    dom.bankStrip.appendChild(item);
  }
  const devBankItem = el('span', `bank-item bank-item-dev${state.devDeck.length === 0 ? ' empty' : ''}`);
  devBankItem.id = 'bank-dev-count';
  devBankItem.title = state.devDeck.length === 0 ? dict.hints.noDeck : dict.devCardsTitle;
  devBankItem.appendChild(createResourceIconSvg('dev', 14));
  devBankItem.appendChild(document.createTextNode(String(state.devDeck.length)));
  dom.bankStrip.appendChild(devBankItem);

  // Players column headers
  const winProbs = computeWinProbabilities(state);
  dom.playersList.className = `players-header-grid ${colClass}`;
  dom.playersList.innerHTML = '';
  for (const p of state.players) {
    const wp = winProbs[p.id];
    const card = el('div', `player-card${p.id === state.currentPlayerId && state.phase !== 'GAME_OVER' ? ' active' : ''}`);
    const top = el('div', 'player-card-top');
    const idWrap = el('div', 'player-id-wrap');
    idWrap.appendChild(el('span', `player-swatch swatch-${p.color.id}`));
    idWrap.appendChild(el('span', 'player-name', p.name));
    top.appendChild(idWrap);

    const vp = p.isHuman ? getTotalVP(state, p.id) : getPublicVP(state, p.id);
    top.appendChild(el('span', 'player-vp', `${vp} ${dict.vpShort}`));
    card.appendChild(top);

    if (wp) {
      const wpRow = el('div', 'winprob-row');
      wpRow.title = dict.winChanceTooltip(wp.winProb, wp.rank, wp.incomePips, wp.diversity, wp.publicVP);
      wpRow.appendChild(
        el('span', `winprob-pill${wp.rank === 1 ? ' leader' : ''}`, `#${wp.rank} · ${wp.winProb}%`)
      );
      const barSvg = document.createElementNS(SVG_NS, 'svg');
      barSvg.setAttribute('viewBox', '0 0 100 6');
      barSvg.setAttribute('preserveAspectRatio', 'none');
      barSvg.setAttribute('class', 'winprob-bar');
      barSvg.setAttribute('aria-hidden', 'true');
      const track = document.createElementNS(SVG_NS, 'rect');
      track.setAttribute('x', '0');
      track.setAttribute('y', '0');
      track.setAttribute('width', '100');
      track.setAttribute('height', '6');
      track.setAttribute('rx', '3');
      track.setAttribute('fill', '#e6dac5');
      barSvg.appendChild(track);
      const fill = document.createElementNS(SVG_NS, 'rect');
      fill.setAttribute('x', '0');
      fill.setAttribute('y', '0');
      fill.setAttribute('width', String(Math.max(0, Math.min(100, wp.winProb))));
      fill.setAttribute('height', '6');
      fill.setAttribute('rx', '3');
      fill.setAttribute('fill', wp.rank === 1 ? '#2f7a41' : '#9c7a4c');
      barSvg.appendChild(fill);
      wpRow.appendChild(barSvg);
      card.appendChild(wpRow);
    }

    const bd = getVPBreakdown(state, p.id);
    const stats = el('div', 'player-stats');
    stats.appendChild(el('span', '', `${dict.settlements}: ${bd.settlements}`));
    stats.appendChild(el('span', '', `${dict.cities}: ${bd.cities}`));
    stats.appendChild(el('span', '', `${dict.cards}: ${totalCards(p.resources)}`));
    stats.appendChild(el('span', '', `${dict.roads}: ${p.longestRoadLength}`));
    stats.appendChild(el('span', '', `${dict.knights}: ${p.knightsPlayed}`));
    card.appendChild(stats);

    const badges = el('div', 'player-badges');
    if (state.longestRoadHolder === p.id) badges.appendChild(el('span', 'badge', `${dict.longestRoad} (+2)`));
    if (state.largestArmyHolder === p.id) badges.appendChild(el('span', 'badge badge-army', `${dict.largestArmy} (+2)`));
    if (badges.childNodes.length > 0) card.appendChild(badges);

    dom.playersList.appendChild(card);
  }

  // Turn-aligned multi-column log
  dom.gameLog.className = `log-matrix ${colClass}`;
  dom.gameLog.innerHTML = '';
  const visibleEntries = state.log.filter((entry) => entry.key !== 'endTurn');
  const latestEntry = visibleEntries.length > 0 ? visibleEntries[visibleEntries.length - 1] : null;

  const turnGroups = [];
  let currentGroup = null;
  for (const entry of visibleEntries) {
    const turnNum = entry.turn ?? 0;
    if (!currentGroup || currentGroup.turn !== turnNum) {
      currentGroup = {
        turn: turnNum,
        globals: [],
        byPlayer: state.players.map(() => []),
      };
      turnGroups.push(currentGroup);
    }
    if (entry.playerId === null || entry.playerId === undefined || !currentGroup.byPlayer[entry.playerId]) {
      currentGroup.globals.push(entry);
    } else {
      currentGroup.byPlayer[entry.playerId].push(entry);
    }
  }

  for (const group of turnGroups) {
    const block = el('div', 'log-turn-block');
    const turnLabel = group.turn === 0 ? dict.setupTurnLabel : `${dict.turn} ${group.turn}`;
    block.appendChild(el('div', 'log-turn-bar', turnLabel));

    for (const gEntry of group.globals) {
      block.appendChild(el('div', 'log-global-notice', formatCompactLogEntry(gEntry)));
    }

    const hasPlayerItems = group.byPlayer.some((arr) => arr.length > 0);
    if (hasPlayerItems) {
      const row = el('div', `log-turn-row ${colClass}`);
      for (let pid = 0; pid < state.players.length; pid += 1) {
        const items = group.byPlayer[pid];
        const cell = el('div', `log-cell${items.length === 0 ? ' empty' : ''}`);
        for (const item of items) {
          const catClass = getLogItemClass(item.key);
          const isLatest = item === latestEntry ? ' log-item-latest' : '';
          cell.appendChild(
            el('div', `log-item${catClass ? ` ${catClass}` : ''}${isLatest}`, formatCompactLogEntry(item))
          );
        }
        row.appendChild(cell);
      }
      block.appendChild(row);
    }

    dom.gameLog.appendChild(block);
  }

  if (dom.logScroll) {
    dom.logScroll.scrollTop = dom.logScroll.scrollHeight;
  }

  // Hand cards
  dom.handCards.innerHTML = '';
  for (const r of RESOURCES) {
    const count = human.resources[r];
    const card = el('div', `res-card${count === 0 ? ' zero' : ''}`);
    card.appendChild(createResourceIconSvg(r, 20));
    card.appendChild(el('span', 'res-card-count', String(count)));
    card.appendChild(el('span', 'res-card-name', dict.resources[r]));
    dom.handCards.appendChild(card);
  }

  // Dev cards
  dom.devCards.innerHTML = '';
  const unplayed = human.devCards.filter((c) => !c.played);
  if (unplayed.length === 0) {
    dom.devCards.appendChild(el('span', 'dev-empty', dict.noDevCards));
  } else {
    const counts = {};
    for (const c of unplayed) counts[c.type] = (counts[c.type] || 0) + 1;
    for (const [type, cnt] of Object.entries(counts)) {
      const btn = el('button', `dev-chip${type === 'vp' ? ' vp-chip' : ''}`, `${dict.devCards[type].name}${cnt > 1 ? ` ×${cnt}` : ''}`);
      btn.type = 'button';
      btn.title = dict.devCards[type].desc;
      if (type === 'vp') {
        btn.disabled = true;
      } else {
        const check = canPlayDevCard(state, human.id, type);
        btn.disabled = !check.ok || !isHumanTurn;
        if (btn.disabled) {
          let reasonText = '';
          if (!isHumanTurn || check.reason === 'not_turn') {
            reasonText = dict.hints.notYourTurn;
          } else if (check.reason === 'wrong_phase') {
            reasonText = dict.hints.wrongPhaseDev;
          } else if (dict.hints[check.reason]) {
            reasonText = dict.hints[check.reason];
          }
          if (reasonText) {
            btn.title = `${dict.devCards[type].desc}\n(${reasonText})`;
          }
        }
        btn.addEventListener('click', () => handlePlayDevCard(type));
      }
      dom.devCards.appendChild(btn);
    }
  }

  // Action buttons
  const canRoll = isHumanTurn && state.phase === 'ROLL';
  const canMain = isHumanTurn && state.phase === 'MAIN';
  dom.btnRoll.disabled = !canRoll;
  dom.btnRoll.classList.toggle('hidden', !canRoll);

  const legalRoads = getLegalRoadEdges(state, human.id);
  const legalSettlements = getLegalSettlementVertices(state, human.id);
  const legalCities = getLegalCityVertices(state, human.id);
  const affordRoad = canAfford(human.resources, BUILDING_COSTS.road);
  const affordSettlement = canAfford(human.resources, BUILDING_COSTS.settlement);
  const affordCity = canAfford(human.resources, BUILDING_COSTS.city);
  const affordDev = canAfford(human.resources, BUILDING_COSTS.devCard);

  dom.labelRoad.textContent = `${dict.road} (${human.pieces.roads})`;
  dom.btnRoad.disabled = !canMain || !affordRoad || legalRoads.length === 0;
  dom.btnRoad.title = human.pieces.roads <= 0
    ? dict.hints.noPieces
    : legalRoads.length === 0
      ? dict.hints.noRoadSpace
      : !affordRoad
        ? dict.hints.notEnoughResources
        : '';

  dom.labelSettlement.textContent = `${dict.settlement} (${human.pieces.settlements})`;
  dom.btnSettlement.disabled = !canMain || !affordSettlement || legalSettlements.length === 0;
  dom.btnSettlement.title = human.pieces.settlements <= 0
    ? dict.hints.noPieces
    : legalSettlements.length === 0
      ? dict.hints.noSettlementSpace
      : !affordSettlement
        ? dict.hints.notEnoughResources
        : '';

  dom.labelCity.textContent = `${dict.city} (${human.pieces.cities})`;
  dom.btnCity.disabled = !canMain || !affordCity || legalCities.length === 0;
  dom.btnCity.title = human.pieces.cities <= 0
    ? dict.hints.noPieces
    : legalCities.length === 0
      ? dict.hints.noCityTarget
      : !affordCity
        ? dict.hints.notEnoughResources
        : '';

  dom.labelDev.textContent = `${dict.buyDev} (${state.devDeck.length})`;
  dom.btnBuyDev.disabled = !canMain || !affordDev || state.devDeck.length === 0;
  dom.btnBuyDev.title = state.devDeck.length === 0
    ? dict.hints.noDeck
    : !affordDev
      ? dict.hints.notEnoughResources
      : '';
  dom.btnTrade.disabled = !canMain;
  dom.btnEndTurn.disabled = !canMain;

  dom.btnRoad.classList.toggle('active-mode', buildMode === 'road');
  dom.btnSettlement.classList.toggle('active-mode', buildMode === 'settlement');
  dom.btnCity.classList.toggle('active-mode', buildMode === 'city');
  dom.btnCancelMode.classList.toggle('hidden', !buildMode);

  // Render SVG board
  renderer.render(state, getInteractiveTargets());
}

function animateDice() {
  dom.die1.classList.remove('rolling');
  dom.die2.classList.remove('rolling');
  void dom.die1.offsetWidth;
  dom.die1.classList.add('rolling');
  dom.die2.classList.add('rolling');
}

function handleRollEvents(events) {
  for (const ev of events) {
    if (ev.type === 'hexPulse') renderer.triggerHexPulse(ev.hexIds);
  }
  const hasProd = events.some((ev) => ev.type === 'production');
  if (hasProd) {
    renderer.spawnResourcePopups(events);
    sound.playGain();
  }
}

// Human interaction handlers
function handleVertexClick(vertexId) {
  const human = state.players[0];
  if (!state.players[state.currentPlayerId].isHuman) return;

  if (state.phase === 'SETUP_SETTLEMENT') {
    const res = placeSetupSettlement(state, vertexId);
    if (res.ok) {
      sound.playPlace();
      renderUI();
      handleRollEvents(res.events);
    }
    return;
  }

  if (state.phase === 'MAIN' && buildMode === 'settlement') {
    const res = buildSettlement(state, vertexId);
    if (res.ok) {
      buildMode = null;
      sound.playPlace();
      afterStateChange();
    }
    return;
  }

  if (state.phase === 'MAIN' && buildMode === 'city') {
    const res = buildCity(state, vertexId);
    if (res.ok) {
      buildMode = null;
      sound.playPlace();
      afterStateChange();
    }
  }
}

function handleEdgeClick(edgeId) {
  if (!state.players[state.currentPlayerId].isHuman) return;

  if (state.phase === 'SETUP_ROAD') {
    const res = placeSetupRoad(state, edgeId);
    if (res.ok) {
      sound.playPlace();
      afterStateChange();
    }
    return;
  }

  if (state.phase === 'ROAD_BUILDING' || (state.phase === 'MAIN' && buildMode === 'road')) {
    const res = buildRoad(state, edgeId);
    if (res.ok) {
      if (state.phase === 'MAIN') buildMode = null;
      sound.playPlace();
      afterStateChange();
    }
  }
}

function handleHexClick(hexId) {
  if (!state.players[state.currentPlayerId].isHuman) return;
  if (state.phase !== 'MOVE_ROBBER') return;

  const res = moveRobber(state, hexId);
  if (res.ok) {
    sound.playRobber();
    afterStateChange();
  }
}

function handlePlayDevCard(type) {
  if (!state.players[state.currentPlayerId].isHuman) return;
  buildMode = null;

  if (type === 'knight') {
    const res = playKnight(state);
    if (res.ok) {
      sound.playRobber();
      afterStateChange();
    } else {
      showHint(t().hints[res.error] || res.error);
    }
    return;
  }
  if (type === 'road_building') {
    const res = playRoadBuilding(state);
    if (res.ok) {
      sound.playPlace();
      afterStateChange();
    } else {
      showHint(t().hints[res.error] || res.error);
    }
    return;
  }
  if (type === 'year_of_plenty') {
    openYearOfPlentyModal();
    return;
  }
  if (type === 'monopoly') {
    openMonopolyModal();
  }
}

function afterStateChange() {
  renderUI();

  if (state.phase === 'GAME_OVER') {
    sound.playVictory();
    openGameOverModal();
    return;
  }

  const humanId = state.players[0].id;
  if (state.phase === 'DISCARD' && state.pendingDiscards[humanId]) {
    openDiscardModal();
    return;
  }

  if (state.phase === 'STEAL' && state.players[state.currentPlayerId].isHuman) {
    openStealModal();
    return;
  }

  pumpAiIfNeeded();
}

// Modals helper
function openModal({ type, title, dismissable = true, wide = false, bodyNodes = [], footerNodes = [] }) {
  activeModalType = type;
  dom.modalCard.classList.toggle('wide', Boolean(wide));
  dom.modalTitle.textContent = title;
  dom.modalClose.classList.toggle('hidden', !dismissable);
  dom.modalBody.innerHTML = '';
  dom.modalFooter.innerHTML = '';
  for (const n of bodyNodes) dom.modalBody.appendChild(n);
  for (const n of footerNodes) dom.modalFooter.appendChild(n);
  dom.modalBackdrop.classList.remove('hidden');
}

function closeModal(force = false) {
  if (!force && dom.modalClose.classList.contains('hidden')) return;
  activeModalType = null;
  dom.modalCard.classList.remove('wide');
  dom.modalBackdrop.classList.add('hidden');
}

function openSetupModal() {
  const dict = t().setup;
  const grid = el('div', 'form-grid');

  const nameField = el('div', 'field full');
  nameField.appendChild(el('label', '', dict.nameLabel));
  const nameInput = el('input');
  nameInput.type = 'text';
  nameInput.id = 'setup-name';
  nameInput.maxLength = 18;
  nameInput.value = state.players[0]?.name || 'Ty';
  nameField.appendChild(nameInput);
  grid.appendChild(nameField);

  const playersField = el('div', 'field');
  playersField.appendChild(el('label', '', dict.playersLabel));
  const playersSelect = el('select');
  playersSelect.id = 'setup-players';
  playersSelect.append(
    new Option(dict.players4, '4', true, true),
    new Option(dict.players3, '3')
  );
  playersField.appendChild(playersSelect);
  grid.appendChild(playersField);

  const diffField = el('div', 'field');
  diffField.appendChild(el('label', '', dict.difficultyLabel));
  const diffSelect = el('select');
  diffSelect.id = 'setup-difficulty';
  diffSelect.append(
    new Option(dict.easy, 'easy'),
    new Option(dict.medium, 'medium', true, true),
    new Option(dict.hard, 'hard')
  );
  diffField.appendChild(diffSelect);
  grid.appendChild(diffField);

  const layoutField = el('div', 'field');
  layoutField.appendChild(el('label', '', dict.layoutLabel));
  const layoutSelect = el('select');
  layoutSelect.id = 'setup-layout';
  layoutSelect.append(
    new Option(dict.balanced, 'balanced', true, true),
    new Option(dict.classic, 'classic')
  );
  layoutField.appendChild(layoutSelect);
  grid.appendChild(layoutField);

  const targetField = el('div', 'field');
  targetField.appendChild(el('label', '', dict.targetLabel));
  const targetSelect = el('select');
  targetSelect.id = 'setup-target';
  targetSelect.append(
    new Option(dict.vpOption(10), '10', true, true),
    new Option(dict.vpOption(12), '12'),
    new Option(dict.vpOption(8), '8')
  );
  targetField.appendChild(targetSelect);
  grid.appendChild(targetField);

  const intro = el('p', '', dict.subtitle);
  const startBtn = el('button', 'btn btn-primary', dict.startBtn);
  startBtn.type = 'button';
  startBtn.id = 'btn-start-game';
  startBtn.addEventListener('click', () => {
    sessionId += 1;
    aiRunning = false;
    buildMode = null;
    statsRecordedForGame = false;
    state = createGame({
      playerCount: Number(playersSelect.value),
      difficulty: diffSelect.value,
      layout: layoutSelect.value,
      targetVP: Number(targetSelect.value),
      humanName: nameInput.value.trim() || (lang === 'pl' ? 'Ty' : 'You'),
    });
    closeModal(true);
    renderUI();
  });

  openModal({
    type: 'setup',
    title: dict.title,
    dismissable: false,
    bodyNodes: [intro, grid],
    footerNodes: [startBtn],
  });
}

function openTradeModal() {
  const dict = t().tradeModal;
  const resDict = t().resources;
  const human = state.players[0];
  let tab = 'players';
  let giveRes = RESOURCES.find((r) => human.resources[r] >= getTradeRatio(state, human.id, r)) || 'wood';
  let recRes = RESOURCES.find((r) => r !== giveRes) || 'brick';
  let partnerId = state.players.find((p) => !p.isHuman)?.id ?? 1;
  const offerGive = { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 };
  const offerRec = { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 };
  let statusText = '';
  let statusClass = '';

  const renderContent = () => {
    const body = [];
    const topBar = el('div', 'trade-top-bar');
    const tabs = el('div', 'tabs');
    const tabPlayers = el('button', `tab-btn${tab === 'players' ? ' active' : ''}`, dict.tabPlayers);
    tabPlayers.type = 'button';
    tabPlayers.id = 'trade-tab-players';
    tabPlayers.addEventListener('click', () => { tab = 'players'; statusText = ''; renderContent(); });
    const tabBank = el('button', `tab-btn${tab === 'bank' ? ' active' : ''}`, dict.tabBank);
    tabBank.type = 'button';
    tabBank.id = 'trade-tab-bank';
    tabBank.addEventListener('click', () => { tab = 'bank'; statusText = ''; renderContent(); });
    tabs.append(tabPlayers, tabBank);
    topBar.appendChild(tabs);

    const footer = [];

    if (tab === 'bank') {
      body.push(topBar);
      const cols = el('div', 'trade-columns');

      const giveCol = el('div', 'trade-col');
      giveCol.appendChild(el('span', 'trade-col-label', dict.youGive));
      const giveGrid = el('div', 'picker-grid');
      for (const r of RESOURCES) {
        const ratio = getTradeRatio(state, human.id, r);
        const btn = el('button', `res-pick-btn${giveRes === r ? ' selected' : ''}`);
        btn.type = 'button';
        btn.disabled = human.resources[r] < ratio;
        btn.appendChild(createResourceIconSvg(r, 20));
        btn.appendChild(el('span', '', resDict[r]));
        btn.appendChild(el('span', '', `${ratio}:1`));
        btn.addEventListener('click', () => {
          giveRes = r;
          if (recRes === giveRes) recRes = RESOURCES.find((x) => x !== giveRes);
          renderContent();
        });
        giveGrid.appendChild(btn);
      }
      giveCol.appendChild(giveGrid);

      const recCol = el('div', 'trade-col');
      recCol.appendChild(el('span', 'trade-col-label', dict.youReceive));
      const recGrid = el('div', 'picker-grid');
      for (const r of RESOURCES) {
        const btn = el('button', `res-pick-btn${recRes === r ? ' selected' : ''}`);
        btn.type = 'button';
        btn.disabled = r === giveRes || state.bank[r] <= 0;
        btn.appendChild(createResourceIconSvg(r, 20));
        btn.appendChild(el('span', '', resDict[r]));
        btn.appendChild(el('span', '', `(${state.bank[r]})`));
        btn.addEventListener('click', () => { recRes = r; renderContent(); });
        recGrid.appendChild(btn);
      }
      recCol.appendChild(recGrid);

      cols.append(giveCol, recCol);
      body.push(cols);

      const ratio = getTradeRatio(state, human.id, giveRes);
      const canExec = human.resources[giveRes] >= ratio && state.bank[recRes] > 0 && giveRes !== recRes;
      const execBtn = el('button', 'btn btn-primary', dict.executeBank);
      execBtn.type = 'button';
      execBtn.disabled = !canExec;
      execBtn.addEventListener('click', () => {
        const res = tradeWithBank(state, giveRes, recRes);
        if (res.ok) {
          sound.playTrade();
          renderUI();
          renderContent();
        }
      });
      footer.push(execBtn);
    } else {
      const partnerWrap = el('div', 'trade-partner-inline');
      partnerWrap.appendChild(el('label', '', dict.selectPartner));
      const sel = el('select');
      for (const p of state.players) {
        if (p.isHuman) continue;
        sel.appendChild(new Option(`${p.name} (${totalCards(p.resources)} ${t().cards.toLowerCase()})`, String(p.id), p.id === partnerId, p.id === partnerId));
      }
      sel.addEventListener('change', () => { partnerId = Number(sel.value); });
      partnerWrap.appendChild(sel);
      topBar.appendChild(partnerWrap);
      body.push(topBar);

      const cols = el('div', 'trade-columns');

      const giveCol = el('div', 'trade-col');
      giveCol.appendChild(el('span', 'trade-col-label', dict.youGive));
      for (const r of RESOURCES) {
        const row = el('div', 'counter-row');
        const left = el('div', 'counter-left');
        left.appendChild(createResourceIconSvg(r, 16));
        left.appendChild(el('span', '', `${resDict[r]} (${human.resources[r]})`));
        const ctrl = el('div', 'counter-ctrl');
        const minus = el('button', 'btn btn-ghost', '−');
        minus.type = 'button';
        minus.disabled = offerGive[r] <= 0;
        minus.addEventListener('click', () => { offerGive[r] -= 1; renderContent(); });
        const plus = el('button', 'btn btn-ghost', '+');
        plus.type = 'button';
        plus.disabled = offerGive[r] >= human.resources[r];
        plus.addEventListener('click', () => { offerGive[r] += 1; renderContent(); });
        ctrl.append(minus, el('span', 'counter-val', String(offerGive[r])), plus);
        row.append(left, ctrl);
        giveCol.appendChild(row);
      }

      const recCol = el('div', 'trade-col');
      recCol.appendChild(el('span', 'trade-col-label', dict.youReceive));
      for (const r of RESOURCES) {
        const row = el('div', 'counter-row');
        const left = el('div', 'counter-left');
        left.appendChild(createResourceIconSvg(r, 16));
        left.appendChild(el('span', '', resDict[r]));
        const ctrl = el('div', 'counter-ctrl');
        const minus = el('button', 'btn btn-ghost', '−');
        minus.type = 'button';
        minus.disabled = offerRec[r] <= 0;
        minus.addEventListener('click', () => { offerRec[r] -= 1; renderContent(); });
        const plus = el('button', 'btn btn-ghost', '+');
        plus.type = 'button';
        plus.disabled = offerRec[r] >= 6;
        plus.addEventListener('click', () => { offerRec[r] += 1; renderContent(); });
        ctrl.append(minus, el('span', 'counter-val', String(offerRec[r])), plus);
        row.append(left, ctrl);
        recCol.appendChild(row);
      }

      cols.append(giveCol, recCol);
      body.push(cols);

      const findBtn = el('button', 'btn btn-primary', dict.findTrader);
      findBtn.type = 'button';
      findBtn.id = 'btn-find-trader';
      findBtn.addEventListener('click', () => {
        if (totalCards(offerGive) === 0 || totalCards(offerRec) === 0) {
          statusText = dict.noResources;
          statusClass = 'err';
          renderContent();
          return;
        }
        const match = findWillingTradePartner(state, human.id, offerGive, offerRec);
        if (match.partnerId !== null) {
          const partner = state.players[match.partnerId];
          const res = executePlayerTrade(state, human.id, match.partnerId, offerGive, offerRec);
          if (res.ok) {
            partnerId = match.partnerId;
            sound.playTrade();
            statusText = dict.accepted(partner.name);
            statusClass = 'ok';
            for (const r of RESOURCES) { offerGive[r] = 0; offerRec[r] = 0; }
            renderUI();
            renderContent();
            return;
          }
        }
        const details = match.results
          .map((item) => `${item.name}: ${dict.reasons[item.reasonKey] || item.reasonKey}`)
          .join(', ');
        statusText = dict.noOneAccepted(details);
        statusClass = 'err';
        renderContent();
      });

      const proposeBtn = el('button', 'btn btn-secondary', dict.proposeTrade);
      proposeBtn.type = 'button';
      proposeBtn.id = 'btn-propose-trade';
      proposeBtn.addEventListener('click', () => {
        if (totalCards(offerGive) === 0 || totalCards(offerRec) === 0) {
          statusText = dict.noResources;
          statusClass = 'err';
          renderContent();
          return;
        }
        const partner = state.players[partnerId];
        const decision = evaluateTradeOffer(state, partnerId, human.id, offerGive, offerRec);
        if (decision.accept) {
          const res = executePlayerTrade(state, human.id, partnerId, offerGive, offerRec);
          if (res.ok) {
            sound.playTrade();
            statusText = dict.accepted(partner.name);
            statusClass = 'ok';
            for (const r of RESOURCES) { offerGive[r] = 0; offerRec[r] = 0; }
            renderUI();
            renderContent();
            return;
          }
        }
        statusText = dict.rejected(partner.name, dict.reasons[decision.reasonKey] || decision.reasonKey);
        statusClass = 'err';
        renderContent();
      });
      footer.push(findBtn, proposeBtn);
    }

    if (statusText) {
      body.push(el('div', `status-msg ${statusClass}`, statusText));
    }

    const closeBtn = el('button', 'btn btn-ghost', t().close);
    closeBtn.type = 'button';
    closeBtn.addEventListener('click', () => closeModal(true));
    footer.push(closeBtn);

    openModal({
      type: 'trade',
      title: dict.title,
      dismissable: true,
      wide: true,
      bodyNodes: body,
      footerNodes: footer,
    });
  };

  renderContent();
}

function openDiscardModal() {
  const dict = t().discardModal;
  const resDict = t().resources;
  const human = state.players[0];
  const required = state.pendingDiscards[human.id] || 0;
  const chosen = { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 };

  const renderContent = () => {
    const picked = totalCards(chosen);
    const body = [el('p', '', dict.desc(required, picked))];

    for (const r of RESOURCES) {
      if (human.resources[r] <= 0) continue;
      const row = el('div', 'counter-row');
      const left = el('div', 'counter-left');
      left.appendChild(createResourceIconSvg(r, 18));
      left.appendChild(el('span', '', `${resDict[r]} (${human.resources[r]})`));
      const ctrl = el('div', 'counter-ctrl');
      const minus = el('button', 'btn btn-ghost', '−');
      minus.type = 'button';
      minus.disabled = chosen[r] <= 0;
      minus.addEventListener('click', () => { chosen[r] -= 1; renderContent(); });
      const plus = el('button', 'btn btn-ghost', '+');
      plus.type = 'button';
      plus.disabled = chosen[r] >= human.resources[r] || picked >= required;
      plus.addEventListener('click', () => { chosen[r] += 1; renderContent(); });
      ctrl.append(minus, el('span', 'counter-val', String(chosen[r])), plus);
      row.append(left, ctrl);
      body.push(row);
    }

    const confirmBtn = el('button', 'btn btn-primary', dict.btn);
    confirmBtn.type = 'button';
    confirmBtn.disabled = picked !== required;
    confirmBtn.addEventListener('click', () => {
      const res = submitDiscard(state, human.id, chosen);
      if (res.ok) {
        closeModal(true);
        afterStateChange();
      }
    });

    openModal({
      type: 'discard',
      title: dict.title,
      dismissable: false,
      bodyNodes: body,
      footerNodes: [confirmBtn],
    });
  };

  renderContent();
}

function openStealModal() {
  const dict = t().stealModal;
  const list = el('div', 'steal-list');
  for (const vId of state.stealCandidates) {
    const p = state.players[vId];
    const btn = el('button', 'steal-btn');
    btn.type = 'button';
    const left = el('div', 'player-id-wrap');
    left.appendChild(el('span', `player-swatch swatch-${p.color.id}`));
    left.appendChild(el('span', '', p.name));
    btn.append(left, el('span', '', dict.cardsCount(totalCards(p.resources))));
    btn.addEventListener('click', () => {
      const res = stealFrom(state, vId);
      if (res.ok) {
        sound.playGain();
        closeModal(true);
        afterStateChange();
      }
    });
    list.appendChild(btn);
  }
  openModal({
    type: 'steal',
    title: dict.title,
    dismissable: false,
    bodyNodes: [el('p', '', dict.desc), list],
    footerNodes: [],
  });
}

function openYearOfPlentyModal() {
  const dict = t().yopModal;
  const resDict = t().resources;
  let r1 = RESOURCES.find((r) => state.bank[r] > 0) || 'ore';
  let r2 = RESOURCES.find((r) => state.bank[r] > 0) || 'wheat';

  const renderContent = () => {
    const body = [el('p', '', dict.desc), el('label', '', dict.first)];
    const g1 = el('div', 'picker-grid');
    for (const r of RESOURCES) {
      const btn = el('button', `res-pick-btn${r1 === r ? ' selected' : ''}`);
      btn.type = 'button';
      btn.disabled = state.bank[r] <= 0;
      btn.appendChild(createResourceIconSvg(r, 20));
      btn.appendChild(el('span', '', resDict[r]));
      btn.addEventListener('click', () => { r1 = r; renderContent(); });
      g1.appendChild(btn);
    }
    body.push(g1, el('label', '', dict.second));

    const g2 = el('div', 'picker-grid');
    for (const r of RESOURCES) {
      const needed = r === r1 ? 2 : 1;
      const btn = el('button', `res-pick-btn${r2 === r ? ' selected' : ''}`);
      btn.type = 'button';
      btn.disabled = state.bank[r] < needed;
      btn.appendChild(createResourceIconSvg(r, 20));
      btn.appendChild(el('span', '', resDict[r]));
      btn.addEventListener('click', () => { r2 = r; renderContent(); });
      g2.appendChild(btn);
    }
    body.push(g2);

    const confirmBtn = el('button', 'btn btn-primary', t().confirm);
    confirmBtn.type = 'button';
    confirmBtn.addEventListener('click', () => {
      const res = playYearOfPlenty(state, r1, r2);
      if (res.ok) {
        sound.playGain();
        closeModal(true);
        afterStateChange();
      }
    });
    const cancelBtn = el('button', 'btn btn-ghost', t().cancel);
    cancelBtn.type = 'button';
    cancelBtn.addEventListener('click', () => closeModal(true));

    openModal({
      type: 'yop',
      title: dict.title,
      dismissable: true,
      bodyNodes: body,
      footerNodes: [confirmBtn, cancelBtn],
    });
  };

  renderContent();
}

function openMonopolyModal() {
  const dict = t().monopolyModal;
  const resDict = t().resources;
  let picked = 'ore';

  const renderContent = () => {
    const grid = el('div', 'picker-grid');
    for (const r of RESOURCES) {
      const btn = el('button', `res-pick-btn${picked === r ? ' selected' : ''}`);
      btn.type = 'button';
      btn.appendChild(createResourceIconSvg(r, 22));
      btn.appendChild(el('span', '', resDict[r]));
      btn.addEventListener('click', () => { picked = r; renderContent(); });
      grid.appendChild(btn);
    }

    const confirmBtn = el('button', 'btn btn-primary', t().confirm);
    confirmBtn.type = 'button';
    confirmBtn.addEventListener('click', () => {
      const res = playMonopoly(state, picked);
      if (res.ok) {
        sound.playGain();
        closeModal(true);
        afterStateChange();
      }
    });
    const cancelBtn = el('button', 'btn btn-ghost', t().cancel);
    cancelBtn.type = 'button';
    cancelBtn.addEventListener('click', () => closeModal(true));

    openModal({
      type: 'monopoly',
      title: dict.title,
      dismissable: true,
      bodyNodes: [el('p', '', dict.desc), grid],
      footerNodes: [confirmBtn, cancelBtn],
    });
  };

  renderContent();
}

function openRulesModal() {
  const dict = t().rulesModal;
  const costsGrid = el('div', 'rules-costs');
  for (const [key, label] of [
    ['road', t().road],
    ['settlement', t().settlement],
    ['city', t().city],
    ['devCard', t().buyDev],
  ]) {
    const card = el('div', 'rule-cost-card');
    card.appendChild(el('span', '', label));
    const costSpan = el('span', 'cost-row');
    renderCostRow(costSpan, BUILDING_COSTS[key]);
    card.appendChild(costSpan);
    costsGrid.appendChild(card);
  }

  const vpUl = el('ul', 'rules-list');
  for (const line of dict.vpList) vpUl.appendChild(el('li', '', line));
  const tipsUl = el('ul', 'rules-list');
  for (const line of dict.tipsList) tipsUl.appendChild(el('li', '', line));

  const closeBtn = el('button', 'btn btn-primary', t().close);
  closeBtn.type = 'button';
  closeBtn.addEventListener('click', () => closeModal(true));

  openModal({
    type: 'rules',
    title: dict.title,
    dismissable: true,
    bodyNodes: [
      el('h3', '', dict.costsHeading),
      costsGrid,
      el('h3', '', dict.vpHeading),
      vpUl,
      el('h3', '', dict.tipsHeading),
      tipsUl,
    ],
    footerNodes: [closeBtn],
  });
}

function buildDiceChartSvg() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 330 110');
  svg.setAttribute('class', 'dice-chart-svg');

  let maxCount = 1;
  for (let s = 2; s <= 12; s += 1) {
    if ((state.diceStats[s] || 0) > maxCount) maxCount = state.diceStats[s];
  }

  for (let s = 2; s <= 12; s += 1) {
    const count = state.diceStats[s] || 0;
    const x = 14 + (s - 2) * 28;
    const h = Math.round((count / maxCount) * 66);
    const y = 84 - h;

    const rect = document.createElementNS(SVG_NS, 'rect');
    rect.setAttribute('x', String(x));
    rect.setAttribute('y', String(y));
    rect.setAttribute('width', '20');
    rect.setAttribute('height', String(Math.max(2, h)));
    rect.setAttribute('rx', '3');
    rect.setAttribute('fill', s === 7 ? '#b83227' : s === 6 || s === 8 ? '#c98f1a' : '#226282');
    svg.appendChild(rect);

    const lbl = document.createElementNS(SVG_NS, 'text');
    lbl.setAttribute('x', String(x + 10));
    lbl.setAttribute('y', '100');
    lbl.setAttribute('text-anchor', 'middle');
    lbl.setAttribute('font-size', '11');
    lbl.setAttribute('font-weight', '700');
    lbl.setAttribute('fill', '#492f1a');
    lbl.textContent = String(s);
    svg.appendChild(lbl);

    if (count > 0) {
      const cnt = document.createElementNS(SVG_NS, 'text');
      cnt.setAttribute('x', String(x + 10));
      cnt.setAttribute('y', String(y - 4));
      cnt.setAttribute('text-anchor', 'middle');
      cnt.setAttribute('font-size', '9');
      cnt.setAttribute('font-weight', '700');
      cnt.setAttribute('fill', '#2b2118');
      cnt.textContent = String(count);
      svg.appendChild(cnt);
    }
  }
  return svg;
}

function buildStatsGrid(stats) {
  const dict = t().statsModal;
  const s = summarizeStats(stats);
  const grid = el('div', 'stats-grid');

  const cards = [
    { val: String(s.wins), label: dict.wins, cls: 'win' },
    { val: String(s.losses), label: dict.losses, cls: 'loss' },
    { val: s.avgTurns !== null ? s.avgTurns : '–', label: dict.avgTurns, cls: '' },
    { val: s.fastestWinTurns !== null ? String(s.fastestWinTurns) : '–', label: dict.fastestWin, cls: '' },
  ];

  for (const item of cards) {
    const card = el('div', 'stat-card');
    card.appendChild(el('span', `stat-value${item.cls ? ` ${item.cls}` : ''}`, item.val));
    card.appendChild(el('span', 'stat-label', item.label));
    grid.appendChild(card);
  }
  return grid;
}

function buildStatsHistoryTable(stats) {
  const dict = t().statsModal;
  const setupDict = t().setup;
  const table = el('table', 'summary-table');
  const thead = el('thead');
  const hr = el('tr');
  for (const h of [dict.resultCol, dict.turnsCol, dict.vpCol, dict.diffCol]) {
    hr.appendChild(el('th', '', h));
  }
  thead.appendChild(hr);
  table.appendChild(thead);

  const tbody = el('tbody');
  for (const row of stats.history) {
    const tr = el('tr');
    const resTd = el('td', row.won ? 'result-win' : 'result-loss', row.won ? dict.winLabel : dict.lossLabel);
    const diffLabel = setupDict[row.difficulty] || row.difficulty;
    tr.append(
      resTd,
      el('td', '', String(row.turns)),
      el('td', '', `${row.vp}/${row.targetVP}`),
      el('td', '', diffLabel)
    );
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  return table;
}

function openStatsModal() {
  const dict = t().statsModal;
  let confirmingReset = false;

  const renderContent = () => {
    playerStats = loadStats();
    const body = [buildStatsGrid(playerStats)];

    if (playerStats.history.length === 0) {
      body.push(el('p', '', dict.empty));
    } else {
      body.push(el('h3', '', dict.historyHeading), buildStatsHistoryTable(playerStats));
    }

    const footer = [];
    if (playerStats.gamesPlayed > 0) {
      const resetBtn = el(
        'button',
        confirmingReset ? 'btn btn-primary' : 'btn btn-ghost',
        confirmingReset ? dict.confirmResetBtn : dict.resetBtn
      );
      resetBtn.type = 'button';
      resetBtn.id = 'btn-reset-stats';
      resetBtn.addEventListener('click', () => {
        if (!confirmingReset) {
          confirmingReset = true;
          renderContent();
          return;
        }
        playerStats = resetStats();
        confirmingReset = false;
        renderStaticLabels();
        renderContent();
      });
      footer.push(resetBtn);
    }

    const closeBtn = el('button', 'btn btn-primary', t().close);
    closeBtn.type = 'button';
    closeBtn.addEventListener('click', () => closeModal(true));
    footer.push(closeBtn);

    openModal({
      type: 'stats',
      title: dict.title,
      dismissable: true,
      bodyNodes: body,
      footerNodes: footer,
    });
  };

  renderContent();
}

function recordFinishedGameOnce() {
  if (statsRecordedForGame || state.phase !== 'GAME_OVER' || state.winnerId === null) return;
  statsRecordedForGame = true;
  const human = state.players[0];
  playerStats = recordGameResult({
    won: state.winnerId === human.id,
    turns: state.turnNumber,
    vp: getTotalVP(state, human.id),
    targetVP: state.targetVP,
    difficulty: state.difficulty,
    players: state.players.length,
  });
  renderStaticLabels();
}

function openGameOverModal() {
  recordFinishedGameOnce();

  const dict = t().gameOverModal;
  const statsDict = t().statsModal;
  const winner = state.players[state.winnerId];
  const msg = winner?.isHuman ? dict.youWon : dict.aiWon;

  const table = el('table', 'summary-table');
  const thead = el('thead');
  const hr = el('tr');
  for (const h of [dict.playerCol, dict.settlementsCol, dict.citiesCol, dict.bonusCol, dict.vpCardsCol, dict.totalCol]) {
    hr.appendChild(el('th', '', h));
  }
  thead.appendChild(hr);
  table.appendChild(thead);

  const tbody = el('tbody');
  for (const p of state.players) {
    const bd = getVPBreakdown(state, p.id);
    const tr = el('tr');
    tr.append(
      el('td', '', p.name),
      el('td', '', String(bd.settlements)),
      el('td', '', String(bd.cities)),
      el('td', '', String(bd.bonuses)),
      el('td', '', String(bd.vpCards)),
      el('td', '', String(bd.total))
    );
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);

  const againBtn = el('button', 'btn btn-primary', dict.playAgain);
  againBtn.type = 'button';
  againBtn.addEventListener('click', () => {
    closeModal(true);
    openSetupModal();
  });

  openModal({
    type: 'gameover',
    title: dict.title(winner?.name || ''),
    dismissable: true,
    bodyNodes: [
      el('p', '', `${msg} (${dict.turnsPlayed(state.turnNumber)})`),
      table,
      el('h3', '', statsDict.careerHeading),
      buildStatsGrid(playerStats),
      el('h3', '', dict.diceChartTitle),
      buildDiceChartSvg(),
    ],
    footerNodes: [againBtn],
  });
}

function askHumanTradeOffer(aiPlayer, giveMap, receiveMap, { isCounter = false } = {}) {
  return new Promise((resolve) => {
    const dict = t().offerModal;
    const summary = el('div', 'offer-summary');

    const wantsBox = el('div', 'offer-box');
    wantsBox.appendChild(el('div', 'offer-box-title', dict.wants));
    const wantsItems = el('div', 'offer-items');
    for (const r of RESOURCES) {
      if (receiveMap[r] > 0) {
        wantsItems.appendChild(createResourceIconSvg(r, 18));
        wantsItems.appendChild(el('span', '', `${receiveMap[r]}× ${t().resources[r]}`));
      }
    }
    wantsBox.appendChild(wantsItems);

    const offersBox = el('div', 'offer-box');
    offersBox.appendChild(el('div', 'offer-box-title', dict.offers));
    const offersItems = el('div', 'offer-items');
    for (const r of RESOURCES) {
      if (giveMap[r] > 0) {
        offersItems.appendChild(createResourceIconSvg(r, 18));
        offersItems.appendChild(el('span', '', `${giveMap[r]}× ${t().resources[r]}`));
      }
    }
    offersBox.appendChild(offersItems);
    summary.append(offersBox, wantsBox);

    const bodyNodes = isCounter
      ? [el('div', 'status-msg ok', dict.improvedNote(aiPlayer.name)), summary]
      : [summary];

    const acceptBtn = el('button', 'btn btn-primary', t().accept);
    acceptBtn.type = 'button';
    acceptBtn.id = 'btn-offer-accept';
    acceptBtn.addEventListener('click', () => { closeModal(true); resolve('accept'); });

    const footerNodes = [acceptBtn];

    if (!isCounter) {
      const tooWeakBtn = el('button', 'btn btn-secondary', dict.tooWeak);
      tooWeakBtn.type = 'button';
      tooWeakBtn.id = 'btn-offer-too-weak';
      tooWeakBtn.addEventListener('click', () => { closeModal(true); resolve('too_weak'); });
      footerNodes.push(tooWeakBtn);
    }

    const rejectBtn = el('button', 'btn btn-ghost', t().reject);
    rejectBtn.type = 'button';
    rejectBtn.id = 'btn-offer-reject';
    rejectBtn.addEventListener('click', () => { closeModal(true); resolve('reject'); });
    footerNodes.push(rejectBtn);

    openModal({
      type: 'ai-offer',
      title: isCounter ? dict.improvedTitle(aiPlayer.name) : dict.title(aiPlayer.name),
      dismissable: false,
      bodyNodes,
      footerNodes,
    });
  });
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function pumpAiIfNeeded() {
  if (aiRunning || state.phase === 'GAME_OVER') return;
  const mySession = sessionId;
  aiRunning = true;

  try {
    while (mySession === sessionId && state.phase !== 'GAME_OVER') {
      const waitMs = fastMode ? 120 : 480;

      // Handle AI discards during DISCARD phase even on human's turn
      if (state.phase === 'DISCARD') {
        const aiDiscardId = Object.keys(state.pendingDiscards)
          .map(Number)
          .find((id) => !state.players[id].isHuman);
        if (aiDiscardId !== undefined) {
          await delay(waitMs);
          if (mySession !== sessionId) return;
          submitDiscard(state, aiDiscardId, chooseDiscardCards(state, aiDiscardId));
          renderUI();
          continue;
        }
        // Only human discard left
        if (state.pendingDiscards[0] && activeModalType !== 'discard') {
          openDiscardModal();
        }
        break;
      }

      const current = state.players[state.currentPlayerId];
      if (current.isHuman) {
        if (state.phase === 'STEAL' && activeModalType !== 'steal') {
          openStealModal();
        }
        break;
      }

      await delay(waitMs);
      if (mySession !== sessionId) return;

      const action = decideNextAiAction(state, current.id);
      state.aiTurnState.actions += 1;

      if (action.type === 'SETUP_SETTLEMENT') {
        const res = placeSetupSettlement(state, action.vertexId ?? chooseSetupSettlement(state, current.id));
        if (res.ok) { sound.playPlace(); handleRollEvents(res.events); }
      } else if (action.type === 'SETUP_ROAD') {
        const res = placeSetupRoad(state, action.edgeId ?? chooseSetupRoad(state, current.id));
        if (res.ok) sound.playPlace();
      } else if (action.type === 'ROLL') {
        const res = rollDice(state);
        if (res.ok) {
          sound.playDice();
          animateDice();
          handleRollEvents(res.events);
        }
      } else if (action.type === 'MOVE_ROBBER') {
        const res = moveRobber(state, action.hexId ?? chooseRobberHex(state, current.id));
        if (res.ok) sound.playRobber();
      } else if (action.type === 'STEAL') {
        stealFrom(state, action.victimId ?? chooseStealTarget(state, current.id));
      } else if (action.type === 'PLAY_KNIGHT') {
        const res = playKnight(state);
        if (res.ok) sound.playRobber();
      } else if (action.type === 'PLAY_ROAD_BUILDING') {
        playRoadBuilding(state);
      } else if (action.type === 'PLAY_YEAR_OF_PLENTY') {
        playYearOfPlenty(state, action.res1, action.res2);
      } else if (action.type === 'PLAY_MONOPOLY') {
        playMonopoly(state, action.resource);
      } else if (action.type === 'BUILD_CITY') {
        if (buildCity(state, action.vertexId).ok) sound.playPlace();
      } else if (action.type === 'BUILD_SETTLEMENT') {
        if (buildSettlement(state, action.vertexId).ok) sound.playPlace();
      } else if (action.type === 'BUILD_ROAD') {
        if (buildRoad(state, action.edgeId).ok) sound.playPlace();
      } else if (action.type === 'BUY_DEV') {
        buyDevCard(state);
      } else if (action.type === 'BANK_TRADE') {
        if (tradeWithBank(state, action.giveRes, action.receiveRes).ok) {
          state.aiTurnState.bankTrades += 1;
          sound.playTrade();
        }
      } else if (action.type === 'OFFER_TRADE') {
        state.aiTurnState.offeredHuman = true;
        renderUI();
        const choice = await askHumanTradeOffer(current, action.giveMap, action.receiveMap);
        if (mySession !== sessionId) return;
        if (choice === 'accept') {
          if (executePlayerTrade(state, current.id, action.targetId, action.giveMap, action.receiveMap).ok) {
            sound.playTrade();
          }
        } else if (choice === 'too_weak') {
          const improved = improveHumanTradeOffer(state, current.id, action);
          if (improved) {
            await delay(fastMode ? 120 : 320);
            if (mySession !== sessionId) return;
            const secondChoice = await askHumanTradeOffer(
              current,
              improved.giveMap,
              improved.receiveMap,
              { isCounter: true }
            );
            if (mySession !== sessionId) return;
            if (secondChoice === 'accept') {
              if (executePlayerTrade(state, current.id, improved.targetId, improved.giveMap, improved.receiveMap).ok) {
                sound.playTrade();
              }
            } else {
              state.log.push({
                key: 'tradeRejected',
                params: { name: state.players[0].name },
                turn: state.turnNumber,
                playerId: current.id,
              });
            }
          } else {
            showHint(t().offerModal.noBetterOffer(current.name));
            state.log.push({
              key: 'tradeRejected',
              params: { name: state.players[0].name },
              turn: state.turnNumber,
              playerId: current.id,
            });
          }
        } else {
          state.log.push({
            key: 'tradeRejected',
            params: { name: state.players[0].name },
            turn: state.turnNumber,
            playerId: current.id,
          });
        }
      } else {
        endTurn(state);
      }

      renderUI();
      if (state.phase === 'GAME_OVER') {
        sound.playVictory();
        openGameOverModal();
        break;
      }
    }
  } finally {
    if (mySession === sessionId) {
      aiRunning = false;
    }
  }
}

// Wire topbar and dock controls
dom.btnNewGame.addEventListener('click', () => openSetupModal());
dom.btnStats.addEventListener('click', () => openStatsModal());
dom.btnRules.addEventListener('click', () => openRulesModal());
dom.modalClose.addEventListener('click', () => closeModal(false));

dom.btnSpeed.addEventListener('click', () => {
  fastMode = !fastMode;
  renderStaticLabels();
});

dom.btnSound.addEventListener('click', () => {
  sound.setEnabled(!sound.enabled);
  renderStaticLabels();
});

dom.btnLang.addEventListener('click', () => {
  lang = lang === 'pl' ? 'en' : 'pl';
  renderUI();
  if (activeModalType === 'setup') openSetupModal();
  if (activeModalType === 'rules') openRulesModal();
  if (activeModalType === 'stats') openStatsModal();
  if (activeModalType === 'gameover') openGameOverModal();
});

dom.btnRoll.addEventListener('click', () => {
  if (!state.players[state.currentPlayerId].isHuman || state.phase !== 'ROLL') return;
  const res = rollDice(state);
  if (res.ok) {
    sound.playDice();
    animateDice();
    afterStateChange();
    handleRollEvents(res.events);
  }
});

for (const [btn, mode] of [
  [dom.btnRoad, 'road'],
  [dom.btnSettlement, 'settlement'],
  [dom.btnCity, 'city'],
]) {
  btn.addEventListener('click', () => {
    if (!state.players[state.currentPlayerId].isHuman || state.phase !== 'MAIN') return;
    buildMode = buildMode === mode ? null : mode;
    renderUI();
  });
}

dom.btnBuyDev.addEventListener('click', () => {
  if (!state.players[state.currentPlayerId].isHuman || state.phase !== 'MAIN') return;
  buildMode = null;
  const res = buyDevCard(state);
  if (res.ok) {
    sound.playGain();
    showHint(`${t().devCards[res.card.type].name}!`);
    afterStateChange();
  } else if (res.error === 'empty_deck') {
    showHint(t().hints.noDeck);
  }
});

dom.btnTrade.addEventListener('click', () => {
  if (!state.players[state.currentPlayerId].isHuman || state.phase !== 'MAIN') return;
  buildMode = null;
  openTradeModal();
});

dom.btnCancelMode.addEventListener('click', () => {
  buildMode = null;
  renderUI();
});

dom.btnEndTurn.addEventListener('click', () => {
  if (!state.players[state.currentPlayerId].isHuman || state.phase !== 'MAIN') return;
  buildMode = null;
  if (endTurn(state).ok) {
    afterStateChange();
  }
});

document.addEventListener('keydown', (e) => {
  if (activeModalType) {
    if (e.key === 'Escape') closeModal(false);
    return;
  }
  if (e.key === 'Escape' && buildMode) {
    buildMode = null;
    renderUI();
  } else if (e.key === ' ' && state.players[state.currentPlayerId].isHuman) {
    if (document.activeElement?.tagName === 'BUTTON' || document.activeElement?.tagName === 'INPUT') return;
    e.preventDefault();
    if (state.phase === 'ROLL') dom.btnRoll.click();
    else if (state.phase === 'MAIN' && !buildMode) dom.btnEndTurn.click();
  }
});

// Initial render with live board behind Setup modal
renderUI();
openSetupModal();
