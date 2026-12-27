import { generateBoard, createSeededRng, pipWeight } from './board.js';
import {
  AI_NAMES,
  BANK_SUPPLY,
  BUILDING_COSTS,
  DEV_DECK_COUNTS,
  PIECE_LIMITS,
  PLAYER_PALETTES,
  RESOURCES,
} from './constants.js';

function emptyResources() {
  return { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 };
}

function buildDevDeck(rng) {
  const deck = [];
  for (const [type, count] of Object.entries(DEV_DECK_COUNTS)) {
    for (let i = 0; i < count; i += 1) deck.push(type);
  }
  for (let i = deck.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

export function totalCards(resourceMap) {
  let sum = 0;
  for (const r of RESOURCES) sum += resourceMap[r] || 0;
  return sum;
}

export function canAfford(resourceMap, cost) {
  for (const [res, amt] of Object.entries(cost)) {
    if ((resourceMap[res] || 0) < amt) return false;
  }
  return true;
}

function spendResources(player, bank, cost) {
  for (const [res, amt] of Object.entries(cost)) {
    player.resources[res] -= amt;
    bank[res] += amt;
  }
}

function createLogEntry(key, params = {}, turn = 0, playerId = null) {
  return { key, params, turn, playerId };
}

export function createGame({
  playerCount = 4,
  difficulty = 'medium',
  layout = 'balanced',
  targetVP = 10,
  humanName = 'Ty',
  seed = null,
  rng = null,
} = {}) {
  const count = playerCount === 3 ? 3 : 4;
  const random = rng || (seed !== null ? createSeededRng(seed) : Math.random);
  const board = generateBoard({ layout, rng: random });

  const players = [];
  for (let i = 0; i < count; i += 1) {
    const isHuman = i === 0;
    players.push({
      id: i,
      name: isHuman ? (humanName?.trim() || 'Ty') : AI_NAMES[i - 1],
      isHuman,
      difficulty: isHuman ? null : difficulty,
      color: PLAYER_PALETTES[i],
      resources: emptyResources(),
      devCards: [], // { id, type, boughtTurn, played }
      knightsPlayed: 0,
      pieces: {
        roads: PIECE_LIMITS.roads,
        settlements: PIECE_LIMITS.settlements,
        cities: PIECE_LIMITS.cities,
      },
      longestRoadLength: 0,
    });
  }

  // Snake draft: [0..n-1, n-1..0]
  const setupOrder = [];
  for (let i = 0; i < count; i += 1) setupOrder.push(i);
  for (let i = count - 1; i >= 0; i -= 1) setupOrder.push(i);

  const bank = {};
  for (const r of RESOURCES) bank[r] = BANK_SUPPLY;

  const diceStats = {};
  for (let s = 2; s <= 12; s += 1) diceStats[s] = 0;

  return {
    board,
    players,
    bank,
    devDeck: buildDevDeck(random),
    nextDevId: 1,
    targetVP,
    difficulty,
    layout,
    phase: 'SETUP_SETTLEMENT',
    setupOrder,
    setupIndex: 0,
    lastPlacedSettlementVertex: null,
    currentPlayerId: setupOrder[0],
    turnNumber: 1,
    dice: null,
    diceStats,
    robberHex: board.desertHexId,
    pendingDiscards: {}, // { playerId: countRequired }
    stealCandidates: [],
    returnPhaseAfterRobber: 'MAIN',
    freeRoadsRemaining: 0,
    playedDevCardThisTurn: false,
    longestRoadHolder: null,
    longestRoadLength: 0,
    largestArmyHolder: null,
    largestArmySize: 0,
    winnerId: null,
    buildings: {}, // { vertexId: { playerId, type: 'settlement' | 'city' } }
    roads: {}, // { edgeId: playerId }
    log: [createLogEntry('gameStart', { n: count }, 0, null)],
    aiTurnState: { actions: 0, bankTrades: 0, offeredHuman: false },
    _rng: random,
  };
}

function getRng(state) {
  return typeof state._rng === 'function' ? state._rng : Math.random;
}

function pushLog(state, key, params = {}, playerId = state.currentPlayerId) {
  const isSetup = state.phase === 'SETUP_SETTLEMENT' || state.phase === 'SETUP_ROAD';
  const turn = isSetup ? 0 : state.turnNumber;
  state.log.push(createLogEntry(key, params, turn, playerId));
  if (state.log.length > 240) {
    state.log.splice(0, state.log.length - 240);
  }
}

export function getPublicVP(state, playerId) {
  const player = state.players[playerId];
  let vp = 0;
  for (const b of Object.values(state.buildings)) {
    if (b.playerId === playerId) {
      vp += b.type === 'city' ? 2 : 1;
    }
  }
  if (state.longestRoadHolder === playerId) vp += 2;
  if (state.largestArmyHolder === playerId) vp += 2;
  if (state.phase === 'GAME_OVER' && player) {
    vp += player.devCards.filter((c) => c.type === 'vp').length;
  }
  return vp;
}

export function getTotalVP(state, playerId) {
  const player = state.players[playerId];
  let vp = 0;
  for (const b of Object.values(state.buildings)) {
    if (b.playerId === playerId) {
      vp += b.type === 'city' ? 2 : 1;
    }
  }
  if (state.longestRoadHolder === playerId) vp += 2;
  if (state.largestArmyHolder === playerId) vp += 2;
  vp += player.devCards.filter((c) => c.type === 'vp').length;
  return vp;
}

export function getVPBreakdown(state, playerId) {
  const player = state.players[playerId];
  let settlements = 0;
  let cities = 0;
  for (const b of Object.values(state.buildings)) {
    if (b.playerId === playerId) {
      if (b.type === 'city') cities += 1;
      else settlements += 1;
    }
  }
  const longestRoad = state.longestRoadHolder === playerId ? 2 : 0;
  const largestArmy = state.largestArmyHolder === playerId ? 2 : 0;
  const vpCards = player.devCards.filter((c) => c.type === 'vp').length;
  return {
    settlements,
    cities,
    longestRoad,
    largestArmy,
    bonuses: longestRoad + largestArmy,
    vpCards,
    total: settlements + cities * 2 + longestRoad + largestArmy + vpCards,
  };
}

export function checkVictory(state) {
  if (state.phase === 'GAME_OVER') return true;
  const pid = state.currentPlayerId;
  const total = getTotalVP(state, pid);
  if (total >= state.targetVP) {
    state.phase = 'GAME_OVER';
    state.winnerId = pid;
    pushLog(state, 'victory', { name: state.players[pid].name, vp: total });
    return true;
  }
  return false;
}

export function getPlayerPorts(state, playerId) {
  const ports = new Set();
  for (const [vIdStr, b] of Object.entries(state.buildings)) {
    if (b.playerId !== playerId) continue;
    const v = state.board.vertices[Number(vIdStr)];
    if (v?.port) ports.add(v.port);
  }
  return ports;
}

export function getTradeRatio(state, playerId, resource) {
  const ports = getPlayerPorts(state, playerId);
  if (ports.has(resource)) return 2;
  if (ports.has('any')) return 3;
  return 4;
}

export function isVertexDistanceLegal(state, vertexId) {
  if (state.buildings[vertexId]) return false;
  const vertex = state.board.vertices[vertexId];
  if (!vertex) return false;
  return vertex.neighbors.every((nbId) => !state.buildings[nbId]);
}

export function getLegalSettlementVertices(state, playerId) {
  const player = state.players[playerId];
  if (!player || player.pieces.settlements <= 0) return [];
  const isSetup = state.phase === 'SETUP_SETTLEMENT';
  const result = [];
  for (const v of state.board.vertices) {
    if (!isVertexDistanceLegal(state, v.id)) continue;
    if (isSetup) {
      result.push(v.id);
    } else {
      const hasOwnRoad = v.edges.some((eId) => state.roads[eId] === playerId);
      if (hasOwnRoad) result.push(v.id);
    }
  }
  return result;
}

export function getLegalRoadEdges(state, playerId) {
  const player = state.players[playerId];
  if (!player || player.pieces.roads <= 0) return [];

  if (state.phase === 'SETUP_ROAD') {
    const vId = state.lastPlacedSettlementVertex;
    if (vId === null || vId === undefined) return [];
    const v = state.board.vertices[vId];
    return v ? v.edges.filter((eId) => state.roads[eId] === undefined) : [];
  }

  const result = [];
  for (const edge of state.board.edges) {
    if (state.roads[edge.id] !== undefined) continue;
    let connected = false;
    for (const vId of edge.vertices) {
      const b = state.buildings[vId];
      if (b && b.playerId === playerId) {
        connected = true;
        break;
      }
      // Opponent building blocks road continuity through this vertex
      if (b && b.playerId !== playerId) {
        continue;
      }
      const v = state.board.vertices[vId];
      if (v.edges.some((adjEdgeId) => adjEdgeId !== edge.id && state.roads[adjEdgeId] === playerId)) {
        connected = true;
        break;
      }
    }
    if (connected) result.push(edge.id);
  }
  return result;
}

export function getLegalCityVertices(state, playerId) {
  const player = state.players[playerId];
  if (!player || player.pieces.cities <= 0) return [];
  const result = [];
  for (const [vIdStr, b] of Object.entries(state.buildings)) {
    if (b.playerId === playerId && b.type === 'settlement') {
      result.push(Number(vIdStr));
    }
  }
  return result;
}

// Exact backtracking edge-disjoint simple path DFS respecting opponent building breaks
export function computeLongestRoad(state, playerId) {
  const adj = new Map(); // vertexId -> [{ to, edgeId }]
  const playerEdges = [];

  for (const [eIdStr, owner] of Object.entries(state.roads)) {
    if (owner !== playerId) continue;
    const eId = Number(eIdStr);
    const edge = state.board.edges[eId];
    if (!edge) continue;
    playerEdges.push(eId);
    const [a, b] = edge.vertices;
    if (!adj.has(a)) adj.set(a, []);
    if (!adj.has(b)) adj.set(b, []);
    adj.get(a).push({ to: b, edgeId: eId });
    adj.get(b).push({ to: a, edgeId: eId });
  }

  if (playerEdges.length === 0) return 0;

  let best = 0;
  const usedEdges = new Set();

  function dfs(vId, length) {
    if (length > best) best = length;
    const nexts = adj.get(vId);
    if (!nexts) return;
    for (const { to, edgeId } of nexts) {
      if (usedEdges.has(edgeId)) continue;
      usedEdges.add(edgeId);
      const b = state.buildings[to];
      if (b && b.playerId !== playerId) {
        // Road terminates at opponent building; counts this edge, cannot continue past it
        if (length + 1 > best) best = length + 1;
      } else {
        dfs(to, length + 1);
      }
      usedEdges.delete(edgeId);
    }
  }

  for (const startVertex of adj.keys()) {
    dfs(startVertex, 0);
  }

  return best;
}

export function updateLongestRoad(state) {
  const lengths = state.players.map((p) => {
    const len = computeLongestRoad(state, p.id);
    p.longestRoadLength = len;
    return len;
  });

  const maxLen = Math.max(...lengths);
  const currentHolder = state.longestRoadHolder;

  if (maxLen < 5) {
    state.longestRoadHolder = null;
    state.longestRoadLength = 0;
    return null;
  }

  const tiedPlayers = lengths
    .map((len, id) => ({ id, len }))
    .filter((item) => item.len === maxLen);

  // If current holder is tied for max, they keep it
  if (currentHolder !== null && lengths[currentHolder] === maxLen) {
    state.longestRoadLength = maxLen;
    return null;
  }

  if (tiedPlayers.length === 1) {
    const newHolder = tiedPlayers[0].id;
    state.longestRoadHolder = newHolder;
    state.longestRoadLength = maxLen;
    pushLog(state, 'longestRoad', { name: state.players[newHolder].name, len: maxLen }, newHolder);
    return newHolder;
  }

  // Tie after previous holder's road was broken: nobody holds it until broken
  if (currentHolder !== null && lengths[currentHolder] < maxLen) {
    state.longestRoadHolder = null;
    state.longestRoadLength = 0;
  }
  return null;
}

export function updateLargestArmy(state) {
  const counts = state.players.map((p) => p.knightsPlayed);
  const maxKnights = Math.max(...counts);
  const currentHolder = state.largestArmyHolder;

  if (maxKnights < 3) return null;

  if (currentHolder !== null && counts[currentHolder] >= maxKnights) {
    state.largestArmySize = counts[currentHolder];
    return null;
  }

  const leaders = counts
    .map((n, id) => ({ id, n }))
    .filter((item) => item.n === maxKnights);

  if (leaders.length === 1) {
    const newHolder = leaders[0].id;
    state.largestArmyHolder = newHolder;
    state.largestArmySize = maxKnights;
    pushLog(state, 'largestArmy', { name: state.players[newHolder].name, n: maxKnights }, newHolder);
    return newHolder;
  }
  return null;
}

export function placeSetupSettlement(state, vertexId) {
  if (state.phase !== 'SETUP_SETTLEMENT') {
    return { ok: false, error: 'wrong_phase' };
  }
  const pid = state.currentPlayerId;
  const legal = getLegalSettlementVertices(state, pid);
  if (!legal.includes(vertexId)) {
    return { ok: false, error: 'illegal_vertex' };
  }

  const player = state.players[pid];
  state.buildings[vertexId] = { playerId: pid, type: 'settlement' };
  player.pieces.settlements -= 1;
  state.lastPlacedSettlementVertex = vertexId;

  const isSecondRound = state.setupIndex >= state.players.length;
  const events = [{ type: 'placeSettlement', playerId: pid, vertexId }];
  pushLog(state, 'placeSettlement', { name: player.name, round: isSecondRound ? 2 : 1 });

  if (isSecondRound) {
    const vertex = state.board.vertices[vertexId];
    const gained = {};
    for (const hexId of vertex.hexes) {
      const hex = state.board.hexes[hexId];
      if (hex.terrain !== 'desert' && state.bank[hex.terrain] > 0) {
        player.resources[hex.terrain] += 1;
        state.bank[hex.terrain] -= 1;
        gained[hex.terrain] = (gained[hex.terrain] || 0) + 1;
        events.push({
          type: 'production',
          playerId: pid,
          hexId,
          vertexId,
          resource: hex.terrain,
          amount: 1,
        });
      }
    }
    if (Object.keys(gained).length > 0) {
      pushLog(state, 'production', { name: player.name, gained });
    }
  }

  state.phase = 'SETUP_ROAD';
  return { ok: true, events };
}

export function placeSetupRoad(state, edgeId) {
  if (state.phase !== 'SETUP_ROAD') {
    return { ok: false, error: 'wrong_phase' };
  }
  const pid = state.currentPlayerId;
  const legal = getLegalRoadEdges(state, pid);
  if (!legal.includes(edgeId)) {
    return { ok: false, error: 'illegal_edge' };
  }

  const player = state.players[pid];
  state.roads[edgeId] = pid;
  player.pieces.roads -= 1;
  pushLog(state, 'placeRoad', { name: player.name });

  state.setupIndex += 1;
  state.lastPlacedSettlementVertex = null;

  if (state.setupIndex >= state.setupOrder.length) {
    state.currentPlayerId = 0;
    state.phase = 'ROLL';
    state.turnNumber = 1;
    state.playedDevCardThisTurn = false;
    state.aiTurnState = { actions: 0, bankTrades: 0, offeredHuman: false };
  } else {
    state.currentPlayerId = state.setupOrder[state.setupIndex];
    state.phase = 'SETUP_SETTLEMENT';
  }

  return { ok: true, events: [{ type: 'placeRoad', playerId: pid, edgeId }] };
}

export function rollDice(state, forcedDice = null) {
  if (state.phase !== 'ROLL') {
    return { ok: false, error: 'wrong_phase' };
  }
  const rng = getRng(state);
  const d1 = forcedDice ? forcedDice[0] : 1 + Math.floor(rng() * 6);
  const d2 = forcedDice ? forcedDice[1] : 1 + Math.floor(rng() * 6);
  const sum = d1 + d2;
  const pid = state.currentPlayerId;
  const player = state.players[pid];

  state.dice = [d1, d2];
  state.diceStats[sum] = (state.diceStats[sum] || 0) + 1;
  pushLog(state, 'roll', { name: player.name, d1, d2, sum });

  const events = [{ type: 'dice', d1, d2, sum, playerId: pid }];

  if (sum === 7) {
    pushLog(state, 'robberSeven');
    const pending = {};
    for (const p of state.players) {
      const count = totalCards(p.resources);
      if (count > 7) {
        pending[p.id] = Math.floor(count / 2);
      }
    }
    state.pendingDiscards = pending;
    state.returnPhaseAfterRobber = 'MAIN';
    if (Object.keys(pending).length > 0) {
      state.phase = 'DISCARD';
    } else {
      state.phase = 'MOVE_ROBBER';
    }
    return { ok: true, d1, d2, sum, events };
  }

  // Compute production demand per resource across matching non-robber hexes
  const matchingHexes = state.board.hexes.filter(
    (h) => h.number === sum && h.id !== state.robberHex && h.terrain !== 'desert'
  );
  events.push({ type: 'hexPulse', hexIds: matchingHexes.map((h) => h.id) });

  const demandByResource = {};
  for (const r of RESOURCES) {
    demandByResource[r] = { total: 0, claims: [] };
  }

  for (const hex of matchingHexes) {
    for (const vId of hex.vertices) {
      const b = state.buildings[vId];
      if (!b) continue;
      const amt = b.type === 'city' ? 2 : 1;
      const entry = demandByResource[hex.terrain];
      entry.total += amt;
      entry.claims.push({ playerId: b.playerId, hexId: hex.id, vertexId: vId, amount: amt });
    }
  }

  const gainedByPlayer = {};

  for (const res of RESOURCES) {
    const { total, claims } = demandByResource[res];
    if (total === 0) continue;

    const uniquePlayers = [...new Set(claims.map((c) => c.playerId))];
    if (total <= state.bank[res]) {
      for (const claim of claims) {
        state.players[claim.playerId].resources[res] += claim.amount;
        state.bank[res] -= claim.amount;
        if (!gainedByPlayer[claim.playerId]) gainedByPlayer[claim.playerId] = {};
        gainedByPlayer[claim.playerId][res] = (gainedByPlayer[claim.playerId][res] || 0) + claim.amount;
        events.push({
          type: 'production',
          playerId: claim.playerId,
          hexId: claim.hexId,
          vertexId: claim.vertexId,
          resource: res,
          amount: claim.amount,
        });
      }
    } else if (uniquePlayers.length === 1 && state.bank[res] > 0) {
      // Single claimant receives whatever remains in the bank
      const onlyPlayerId = uniquePlayers[0];
      const rem = state.bank[res];
      state.players[onlyPlayerId].resources[res] += rem;
      state.bank[res] = 0;
      if (!gainedByPlayer[onlyPlayerId]) gainedByPlayer[onlyPlayerId] = {};
      gainedByPlayer[onlyPlayerId][res] = (gainedByPlayer[onlyPlayerId][res] || 0) + rem;
      const firstClaim = claims[0];
      events.push({
        type: 'production',
        playerId: onlyPlayerId,
        hexId: firstClaim.hexId,
        vertexId: firstClaim.vertexId,
        resource: res,
        amount: rem,
      });
    } else {
      // Official shortage rule: multiple claimants and bank short -> nobody gets it
      pushLog(state, 'bankShortage', { resource: res }, null);
    }
  }

  for (const [pIdStr, gained] of Object.entries(gainedByPlayer)) {
    const p = state.players[Number(pIdStr)];
    pushLog(state, 'production', { name: p.name, gained }, p.id);
  }

  state.phase = 'MAIN';
  return { ok: true, d1, d2, sum, events };
}

export function submitDiscard(state, playerId, cards) {
  if (state.phase !== 'DISCARD') {
    return { ok: false, error: 'wrong_phase' };
  }
  const required = state.pendingDiscards[playerId];
  if (!required) {
    return { ok: false, error: 'not_required' };
  }
  const player = state.players[playerId];
  let sum = 0;
  for (const res of RESOURCES) {
    const n = cards[res] || 0;
    if (n < 0 || n > player.resources[res]) {
      return { ok: false, error: 'invalid_cards' };
    }
    sum += n;
  }
  if (sum !== required) {
    return { ok: false, error: 'wrong_count' };
  }

  for (const res of RESOURCES) {
    const n = cards[res] || 0;
    if (n > 0) {
      player.resources[res] -= n;
      state.bank[res] += n;
    }
  }

  delete state.pendingDiscards[playerId];
  pushLog(state, 'discard', { name: player.name, n: required }, player.id);

  if (Object.keys(state.pendingDiscards).length === 0) {
    state.phase = 'MOVE_ROBBER';
  }
  return { ok: true, events: [{ type: 'discard', playerId, count: required }] };
}

export function getStealCandidates(state, hexId, thiefId) {
  const hex = state.board.hexes[hexId];
  if (!hex) return [];
  const victimIds = new Set();
  for (const vId of hex.vertices) {
    const b = state.buildings[vId];
    if (b && b.playerId !== thiefId) {
      if (totalCards(state.players[b.playerId].resources) > 0) {
        victimIds.add(b.playerId);
      }
    }
  }
  return [...victimIds];
}

function executeSteal(state, thiefId, victimId) {
  const thief = state.players[thiefId];
  const victim = state.players[victimId];
  const bag = [];
  for (const r of RESOURCES) {
    for (let i = 0; i < victim.resources[r]; i += 1) bag.push(r);
  }
  if (bag.length === 0) return null;
  const stolen = bag[Math.floor(getRng(state)() * bag.length)];
  victim.resources[stolen] -= 1;
  thief.resources[stolen] += 1;

  if (thief.isHuman || victim.isHuman) {
    pushLog(state, 'stealYou', { thief: thief.name, victim: victim.name, resource: stolen });
  } else {
    pushLog(state, 'steal', { thief: thief.name, victim: victim.name });
  }
  return stolen;
}

export function moveRobber(state, hexId) {
  if (state.phase !== 'MOVE_ROBBER') {
    return { ok: false, error: 'wrong_phase' };
  }
  if (hexId === state.robberHex || !state.board.hexes[hexId]) {
    return { ok: false, error: 'illegal_hex' };
  }
  const thiefId = state.currentPlayerId;
  const thief = state.players[thiefId];
  state.robberHex = hexId;
  const hex = state.board.hexes[hexId];
  pushLog(state, 'moveRobber', { name: thief.name, terrain: hex.terrain, number: hex.number });

  const candidates = getStealCandidates(state, hexId, thiefId);
  const events = [{ type: 'moveRobber', playerId: thiefId, hexId }];

  if (candidates.length === 0) {
    state.stealCandidates = [];
    state.phase = state.returnPhaseAfterRobber || 'MAIN';
    return { ok: true, events };
  }

  if (candidates.length === 1) {
    const stolen = executeSteal(state, thiefId, candidates[0]);
    state.stealCandidates = [];
    state.phase = state.returnPhaseAfterRobber || 'MAIN';
    if (stolen) events.push({ type: 'steal', thiefId, victimId: candidates[0], resource: stolen });
    return { ok: true, events };
  }

  state.stealCandidates = candidates;
  state.phase = 'STEAL';
  return { ok: true, events };
}

export function stealFrom(state, victimId) {
  if (state.phase !== 'STEAL') {
    return { ok: false, error: 'wrong_phase' };
  }
  if (!state.stealCandidates.includes(victimId)) {
    return { ok: false, error: 'illegal_victim' };
  }
  const thiefId = state.currentPlayerId;
  const stolen = executeSteal(state, thiefId, victimId);
  state.stealCandidates = [];
  state.phase = state.returnPhaseAfterRobber || 'MAIN';
  return {
    ok: true,
    events: stolen ? [{ type: 'steal', thiefId, victimId, resource: stolen }] : [],
  };
}

export function buildRoad(state, edgeId) {
  const isFree = state.phase === 'ROAD_BUILDING';
  if (state.phase !== 'MAIN' && !isFree) {
    return { ok: false, error: 'wrong_phase' };
  }
  const pid = state.currentPlayerId;
  const player = state.players[pid];
  if (!isFree && !canAfford(player.resources, BUILDING_COSTS.road)) {
    return { ok: false, error: 'cannot_afford' };
  }
  const legal = getLegalRoadEdges(state, pid);
  if (!legal.includes(edgeId)) {
    return { ok: false, error: 'illegal_edge' };
  }

  if (!isFree) spendResources(player, state.bank, BUILDING_COSTS.road);
  state.roads[edgeId] = pid;
  player.pieces.roads -= 1;
  pushLog(state, 'buildRoad', { name: player.name });

  updateLongestRoad(state);
  const events = [{ type: 'buildRoad', playerId: pid, edgeId }];

  if (isFree) {
    state.freeRoadsRemaining -= 1;
    const nextLegal = getLegalRoadEdges(state, pid);
    if (state.freeRoadsRemaining <= 0 || player.pieces.roads <= 0 || nextLegal.length === 0) {
      state.freeRoadsRemaining = 0;
      state.phase = 'MAIN';
    }
  }

  checkVictory(state);
  return { ok: true, events };
}

export function buildSettlement(state, vertexId) {
  if (state.phase !== 'MAIN') {
    return { ok: false, error: 'wrong_phase' };
  }
  const pid = state.currentPlayerId;
  const player = state.players[pid];
  if (!canAfford(player.resources, BUILDING_COSTS.settlement)) {
    return { ok: false, error: 'cannot_afford' };
  }
  const legal = getLegalSettlementVertices(state, pid);
  if (!legal.includes(vertexId)) {
    return { ok: false, error: 'illegal_vertex' };
  }

  spendResources(player, state.bank, BUILDING_COSTS.settlement);
  state.buildings[vertexId] = { playerId: pid, type: 'settlement' };
  player.pieces.settlements -= 1;
  pushLog(state, 'buildSettlement', { name: player.name });

  // Building a settlement may split an opponent's road
  updateLongestRoad(state);
  checkVictory(state);
  return { ok: true, events: [{ type: 'buildSettlement', playerId: pid, vertexId }] };
}

export function buildCity(state, vertexId) {
  if (state.phase !== 'MAIN') {
    return { ok: false, error: 'wrong_phase' };
  }
  const pid = state.currentPlayerId;
  const player = state.players[pid];
  if (!canAfford(player.resources, BUILDING_COSTS.city)) {
    return { ok: false, error: 'cannot_afford' };
  }
  const legal = getLegalCityVertices(state, pid);
  if (!legal.includes(vertexId)) {
    return { ok: false, error: 'illegal_vertex' };
  }

  spendResources(player, state.bank, BUILDING_COSTS.city);
  state.buildings[vertexId] = { playerId: pid, type: 'city' };
  player.pieces.cities -= 1;
  player.pieces.settlements += 1;
  pushLog(state, 'buildCity', { name: player.name });

  checkVictory(state);
  return { ok: true, events: [{ type: 'buildCity', playerId: pid, vertexId }] };
}

export function buyDevCard(state) {
  if (state.phase !== 'MAIN') {
    return { ok: false, error: 'wrong_phase' };
  }
  if (state.devDeck.length === 0) {
    return { ok: false, error: 'empty_deck' };
  }
  const pid = state.currentPlayerId;
  const player = state.players[pid];
  if (!canAfford(player.resources, BUILDING_COSTS.devCard)) {
    return { ok: false, error: 'cannot_afford' };
  }

  spendResources(player, state.bank, BUILDING_COSTS.devCard);
  const type = state.devDeck.pop();
  const card = {
    id: state.nextDevId++,
    type,
    boughtTurn: state.turnNumber,
    played: false,
  };
  player.devCards.push(card);
  pushLog(state, 'buyDev', { name: player.name });

  checkVictory(state);
  return { ok: true, card, events: [{ type: 'buyDev', playerId: pid, cardType: type }] };
}

export function canPlayDevCard(state, playerId, cardType) {
  if (playerId !== state.currentPlayerId) return { ok: false, reason: 'not_turn' };
  if (cardType === 'vp') return { ok: false, reason: 'passive' };

  const player = state.players[playerId];
  const playablePhase = cardType === 'knight' ? state.phase === 'ROLL' || state.phase === 'MAIN' : state.phase === 'MAIN';
  if (!playablePhase) return { ok: false, reason: 'wrong_phase' };
  if (state.playedDevCardThisTurn) return { ok: false, reason: 'alreadyPlayedDev' };

  const card = player.devCards.find((c) => c.type === cardType && !c.played);
  if (!card) return { ok: false, reason: 'missing' };

  const notBoughtNow = player.devCards.find(
    (c) => c.type === cardType && !c.played && c.boughtTurn < state.turnNumber
  );
  if (!notBoughtNow) return { ok: false, reason: 'boughtThisTurn' };

  if (cardType === 'road_building') {
    const legal = getLegalRoadEdges(state, playerId);
    if (player.pieces.roads <= 0 || legal.length === 0) {
      return { ok: false, reason: 'noRoadSpace' };
    }
  }

  return { ok: true, card: notBoughtNow };
}

export function playKnight(state) {
  const pid = state.currentPlayerId;
  const check = canPlayDevCard(state, pid, 'knight');
  if (!check.ok) return { ok: false, error: check.reason };

  check.card.played = true;
  state.playedDevCardThisTurn = true;
  state.players[pid].knightsPlayed += 1;
  state.returnPhaseAfterRobber = state.phase; // ROLL -> ROLL, MAIN -> MAIN
  state.phase = 'MOVE_ROBBER';
  pushLog(state, 'playKnight', { name: state.players[pid].name });

  updateLargestArmy(state);
  const won = checkVictory(state);
  return { ok: true, won, events: [{ type: 'playKnight', playerId: pid }] };
}

export function playRoadBuilding(state) {
  const pid = state.currentPlayerId;
  const check = canPlayDevCard(state, pid, 'road_building');
  if (!check.ok) return { ok: false, error: check.reason };

  const legal = getLegalRoadEdges(state, pid);
  const allowed = Math.min(2, state.players[pid].pieces.roads, legal.length);
  if (allowed <= 0) return { ok: false, error: 'noRoadSpace' };

  check.card.played = true;
  state.playedDevCardThisTurn = true;
  state.freeRoadsRemaining = allowed;
  state.phase = 'ROAD_BUILDING';
  pushLog(state, 'playRoadBuilding', { name: state.players[pid].name });
  return { ok: true, events: [{ type: 'playRoadBuilding', playerId: pid }] };
}

export function playYearOfPlenty(state, res1, res2) {
  const pid = state.currentPlayerId;
  const check = canPlayDevCard(state, pid, 'year_of_plenty');
  if (!check.ok) return { ok: false, error: check.reason };
  if (!RESOURCES.includes(res1) || !RESOURCES.includes(res2)) {
    return { ok: false, error: 'invalid_resource' };
  }

  check.card.played = true;
  state.playedDevCardThisTurn = true;
  const player = state.players[pid];
  const gained = [];
  for (const r of [res1, res2]) {
    if (state.bank[r] > 0) {
      state.bank[r] -= 1;
      player.resources[r] += 1;
      gained.push(r);
    }
  }
  pushLog(state, 'playYearOfPlenty', { name: player.name, r1: res1, r2: res2 });
  return { ok: true, gained, events: [{ type: 'playYearOfPlenty', playerId: pid, resources: gained }] };
}

export function playMonopoly(state, resource) {
  const pid = state.currentPlayerId;
  const check = canPlayDevCard(state, pid, 'monopoly');
  if (!check.ok) return { ok: false, error: check.reason };
  if (!RESOURCES.includes(resource)) {
    return { ok: false, error: 'invalid_resource' };
  }

  check.card.played = true;
  state.playedDevCardThisTurn = true;
  const player = state.players[pid];
  let collected = 0;
  for (const other of state.players) {
    if (other.id === pid) continue;
    const amt = other.resources[resource];
    if (amt > 0) {
      other.resources[resource] = 0;
      player.resources[resource] += amt;
      collected += amt;
    }
  }
  pushLog(state, 'playMonopoly', { name: player.name, resource, count: collected });
  return { ok: true, collected, events: [{ type: 'playMonopoly', playerId: pid, resource, count: collected }] };
}

export function tradeWithBank(state, giveRes, receiveRes) {
  if (state.phase !== 'MAIN') {
    return { ok: false, error: 'wrong_phase' };
  }
  if (!RESOURCES.includes(giveRes) || !RESOURCES.includes(receiveRes) || giveRes === receiveRes) {
    return { ok: false, error: 'invalid_trade' };
  }
  const pid = state.currentPlayerId;
  const player = state.players[pid];
  const ratio = getTradeRatio(state, pid, giveRes);
  if (player.resources[giveRes] < ratio) {
    return { ok: false, error: 'cannot_afford' };
  }
  if (state.bank[receiveRes] < 1) {
    return { ok: false, error: 'bank_empty' };
  }

  player.resources[giveRes] -= ratio;
  state.bank[giveRes] += ratio;
  state.bank[receiveRes] -= 1;
  player.resources[receiveRes] += 1;

  pushLog(state, 'bankTrade', { name: player.name, giveAmt: ratio, giveRes, recRes: receiveRes });
  return { ok: true, ratio, events: [{ type: 'bankTrade', playerId: pid, giveRes, receiveRes, ratio }] };
}

export function executePlayerTrade(state, fromId, toId, giveMap, receiveMap) {
  if (state.phase !== 'MAIN') {
    return { ok: false, error: 'wrong_phase' };
  }
  if (fromId === toId) return { ok: false, error: 'same_player' };
  const from = state.players[fromId];
  const to = state.players[toId];
  if (!from || !to) return { ok: false, error: 'invalid_player' };

  const giveSum = totalCards(giveMap);
  const recSum = totalCards(receiveMap);
  if (giveSum === 0 || recSum === 0) {
    return { ok: false, error: 'empty_trade' };
  }
  for (const r of RESOURCES) {
    if ((giveMap[r] || 0) < 0 || (receiveMap[r] || 0) < 0) {
      return { ok: false, error: 'invalid_amount' };
    }
    if (from.resources[r] < (giveMap[r] || 0)) return { ok: false, error: 'from_cannot_afford' };
    if (to.resources[r] < (receiveMap[r] || 0)) return { ok: false, error: 'to_cannot_afford' };
  }

  for (const r of RESOURCES) {
    const g = giveMap[r] || 0;
    const rec = receiveMap[r] || 0;
    from.resources[r] = from.resources[r] - g + rec;
    to.resources[r] = to.resources[r] + g - rec;
  }

  pushLog(
    state,
    'playerTrade',
    {
      from: from.name,
      to: to.name,
      give: { ...giveMap },
      receive: { ...receiveMap },
    },
    fromId
  );
  return { ok: true, events: [{ type: 'playerTrade', fromId, toId }] };
}

export function endTurn(state) {
  if (state.phase !== 'MAIN') {
    return { ok: false, error: 'wrong_phase' };
  }
  const prevId = state.currentPlayerId;
  pushLog(state, 'endTurn', { name: state.players[prevId].name });

  state.currentPlayerId = (prevId + 1) % state.players.length;
  if (state.currentPlayerId === 0) {
    state.turnNumber += 1;
  }
  state.phase = 'ROLL';
  state.playedDevCardThisTurn = false;
  state.freeRoadsRemaining = 0;
  state.aiTurnState = { actions: 0, bankTrades: 0, offeredHuman: false };
  return { ok: true, events: [{ type: 'endTurn', nextPlayerId: state.currentPlayerId }] };
}

export function computeWinProbabilities(state) {
  const n = state.players.length;
  if (n === 0) return [];

  if (state.phase === 'GAME_OVER' && state.winnerId !== null) {
    return state.players.map((p) => ({
      playerId: p.id,
      winProb: p.id === state.winnerId ? 100 : 0,
      rank: p.id === state.winnerId ? 1 : 2,
      incomePips: 0,
      diversity: 0,
      publicVP: getPublicVP(state, p.id),
    }));
  }

  const metrics = state.players.map((p) => {
    const publicVP = getPublicVP(state, p.id);
    const resPips = { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 };
    let incomePips = 0;
    let rawPips = 0;

    for (const [vIdStr, b] of Object.entries(state.buildings)) {
      if (b.playerId !== p.id) continue;
      const mult = b.type === 'city' ? 2 : 1;
      const v = state.board.vertices[Number(vIdStr)];
      if (!v) continue;
      for (const hId of v.hexes) {
        const hex = state.board.hexes[hId];
        if (!hex || hex.terrain === 'desert') continue;
        const w = pipWeight(hex.number) * mult;
        rawPips += w;
        const robberFactor = hId === state.robberHex ? 0.65 : 1.0;
        incomePips += w * robberFactor;
        resPips[hex.terrain] += w;
      }
    }

    const diversity = RESOURCES.filter((r) => resPips[r] > 0).length;
    const ports = getPlayerPorts(state, p.id);
    let portBonus = 0;
    for (const port of ports) {
      if (port === 'any') portBonus += 1.1;
      else if (resPips[port] > 0) portBonus += Math.min(2.4, 0.8 + resPips[port] * 0.25);
      else portBonus += 0.35;
    }

    const handCount = totalCards(p.resources);
    const handScore = Math.min(handCount, 7) * 0.32 - Math.max(0, handCount - 7) * 0.22;
    const unplayedDev = p.devCards.filter((c) => !c.played).length;

    let raceMomentum = 0;
    if (state.longestRoadHolder !== p.id && p.longestRoadLength >= 4) {
      const roadGap = Math.max(1, state.longestRoadLength + 1 - p.longestRoadLength);
      if (roadGap <= 2) raceMomentum += 0.9 / roadGap;
    }
    if (state.largestArmyHolder !== p.id && p.knightsPlayed >= 2) {
      const armyGap = Math.max(1, Math.max(3, state.largestArmySize + 1) - p.knightsPlayed);
      if (armyGap <= 2) raceMomentum += 0.9 / armyGap;
    }

    const hasSettleSpot = p.pieces.settlements > 0 && getLegalSettlementVertices(state, p.id).length > 0;
    const hasCitySpot = p.pieces.cities > 0 && getLegalCityVertices(state, p.id).length > 0;
    const expansionBonus = (hasSettleSpot ? 0.55 : 0) + (hasCitySpot ? 0.35 : 0);

    // Effective production rate (economy engine)
    const rate = 1.6 + incomePips * 0.38 + diversity * 0.65 + portBonus + expansionBonus;
    // Effective VP remaining adjusted for liquid assets (cards, unplayed dev cards, race momentum)
    const assetBoost = Math.min(2.2, Math.max(0, handScore * 0.35 + unplayedDev * 0.42 + raceMomentum * 0.5));
    const effRemaining = Math.max(0.35, state.targetVP - publicVP - assetBoost);
    // Expected turns-to-win proxy (lower is stronger)
    const eta = effRemaining / (rate / 10);

    return {
      playerId: p.id,
      publicVP,
      incomePips: Math.round(rawPips),
      diversity,
      eta,
    };
  });

  // Softmax over -eta to convert strength into normalized win probabilities
  const temp = 0.55;
  const maxLogit = Math.max(...metrics.map((m) => -m.eta * temp));
  const weights = metrics.map((m) => Math.exp(-m.eta * temp - maxLogit));
  const sumW = weights.reduce((a, b) => a + b, 0) || 1;
  const exactPcts = weights.map((w) => (w / sumW) * 100);

  // Largest-remainder rounding so percentages always sum to 100
  const floors = exactPcts.map((x) => Math.floor(x));
  let remainder = 100 - floors.reduce((a, b) => a + b, 0);
  const order = exactPcts
    .map((x, idx) => ({ idx, frac: x - floors[idx] }))
    .sort((a, b) => b.frac - a.frac);
  for (let i = 0; i < remainder; i += 1) {
    floors[order[i].idx] += 1;
  }

  // Compute rank (1 = highest win probability, ties share rank)
  const sortedByScore = metrics
    .map((m, idx) => ({ idx, prob: floors[idx], eta: m.eta }))
    .sort((a, b) => b.prob - a.prob || a.eta - b.eta);
  const ranks = new Array(n).fill(1);
  for (let i = 0; i < sortedByScore.length; i += 1) {
    if (i > 0 && sortedByScore[i].prob === sortedByScore[i - 1].prob) {
      ranks[sortedByScore[i].idx] = ranks[sortedByScore[i - 1].idx];
    } else {
      ranks[sortedByScore[i].idx] = i + 1;
    }
  }

  return metrics.map((m, idx) => ({
    playerId: m.playerId,
    winProb: floors[idx],
    rank: ranks[idx],
    incomePips: m.incomePips,
    diversity: m.diversity,
    publicVP: m.publicVP,
  }));
}
