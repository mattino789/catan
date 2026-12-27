import { pipWeight } from './board.js';
import { BUILDING_COSTS, RESOURCES } from './constants.js';
import {
  canAfford,
  canPlayDevCard,
  getLegalCityVertices,
  getLegalRoadEdges,
  getLegalSettlementVertices,
  getPublicVP,
  getStealCandidates,
  getTotalVP,
  getTradeRatio,
  totalCards,
} from './engine.js';

function getDifficulty(state, playerId) {
  return state.players[playerId]?.difficulty || state.difficulty || 'medium';
}

function ownedResources(state, playerId) {
  const seen = new Set();
  for (const [vIdStr, b] of Object.entries(state.buildings)) {
    if (b.playerId !== playerId) continue;
    const v = state.board.vertices[Number(vIdStr)];
    for (const hId of v.hexes) {
      const hex = state.board.hexes[hId];
      if (hex.terrain !== 'desert') seen.add(hex.terrain);
    }
  }
  return seen;
}

function scoreVertex(state, playerId, vertexId, isSetup = false) {
  const vertex = state.board.vertices[vertexId];
  const diff = getDifficulty(state, playerId);
  const existing = ownedResources(state, playerId);

  let pips = 0;
  const vertexRes = new Set();
  const resScore = {};

  for (const hId of vertex.hexes) {
    const hex = state.board.hexes[hId];
    if (hex.terrain === 'desert') continue;
    const w = pipWeight(hex.number);
    pips += w;
    vertexRes.add(hex.terrain);
    resScore[hex.terrain] = (resScore[hex.terrain] || 0) + w;
  }

  let score = pips * 10;

  // Diversity bonus
  score += vertexRes.size * (isSetup ? 9 : 6);

  // Missing resource synergy (very valuable on 2nd settlement)
  let newResCount = 0;
  for (const r of vertexRes) {
    if (!existing.has(r)) newResCount += 1;
  }
  score += newResCount * (diff === 'hard' ? 14 : 9);

  // Prefer brick+wood pairing for early roads, wheat+ore for late cities
  if (isSetup) {
    if (vertexRes.has('wheat') && vertexRes.has('brick')) score += 6;
    if (vertexRes.has('wood') && vertexRes.has('brick')) score += 7;
    if (vertexRes.has('wheat') && vertexRes.has('ore')) score += 5;
  } else {
    if (vertexRes.has('ore') || vertexRes.has('wheat')) score += 5;
  }

  // Harbor bonus
  if (vertex.port) {
    if (vertex.port === 'any') score += 8;
    else if (resScore[vertex.port] >= 3 || existing.has(vertex.port)) score += 12;
    else score += 4;
  }

  // Penalize high-concentration single resource slightly
  const hexCount = vertex.hexes.filter((hId) => state.board.hexes[hId].terrain !== 'desert').length;
  if (hexCount <= 1 && !vertex.port) score -= 12;

  // Difficulty noise
  const rng = state._rng || Math.random;
  const noise = diff === 'easy' ? 28 : diff === 'medium' ? 8 : 1.5;
  score += (rng() - 0.5) * noise;
  return score;
}

export function chooseSetupSettlement(state, playerId) {
  const legal = getLegalSettlementVertices(state, playerId);
  if (legal.length === 0) return null;
  let best = legal[0];
  let bestScore = -Infinity;
  for (const vId of legal) {
    const s = scoreVertex(state, playerId, vId, true);
    if (s > bestScore) {
      bestScore = s;
      best = vId;
    }
  }
  return best;
}

function scoreRoadEdge(state, playerId, edgeId) {
  const edge = state.board.edges[edgeId];
  const diff = getDifficulty(state, playerId);
  let score = 0;

  for (const vId of edge.vertices) {
    const v = state.board.vertices[vId];
    if (state.buildings[vId]) continue;

    // Direct open settlement spot 1 edge away
    const distOk = v.neighbors.every((nb) => !state.buildings[nb]);
    if (distOk) {
      score += scoreVertex(state, playerId, vId, false) * 0.65;
    } else {
      // Look 2 hops ahead for expansion potential
      for (const nbId of v.neighbors) {
        if (state.buildings[nbId]) continue;
        const nb = state.board.vertices[nbId];
        if (nb.neighbors.every((n2) => !state.buildings[n2])) {
          score += scoreVertex(state, playerId, nbId, false) * 0.35;
        }
      }
    }
  }

  const rng = state._rng || Math.random;
  const noise = diff === 'easy' ? 22 : diff === 'medium' ? 6 : 1;
  score += (rng() - 0.5) * noise;
  return score;
}

export function chooseSetupRoad(state, playerId) {
  const legal = getLegalRoadEdges(state, playerId);
  if (legal.length === 0) return null;
  let best = legal[0];
  let bestScore = -Infinity;
  for (const eId of legal) {
    const s = scoreRoadEdge(state, playerId, eId);
    if (s > bestScore) {
      bestScore = s;
      best = eId;
    }
  }
  return best;
}

function missingForCost(resources, cost) {
  const miss = {};
  let total = 0;
  for (const [r, amt] of Object.entries(cost)) {
    const d = Math.max(0, amt - (resources[r] || 0));
    if (d > 0) {
      miss[r] = d;
      total += d;
    }
  }
  return { miss, total };
}

function pickGoalCost(state, playerId) {
  const player = state.players[playerId];
  const res = player.resources;
  const goals = [];

  if (player.pieces.cities > 0 && getLegalCityVertices(state, playerId).length > 0) {
    goals.push({ name: 'city', cost: BUILDING_COSTS.city, priority: 100 });
  }
  if (player.pieces.settlements > 0 && getLegalSettlementVertices(state, playerId).length > 0) {
    goals.push({ name: 'settlement', cost: BUILDING_COSTS.settlement, priority: 95 });
  }
  if (state.devDeck.length > 0) {
    goals.push({ name: 'devCard', cost: BUILDING_COSTS.devCard, priority: 60 });
  }
  if (player.pieces.roads > 0 && getLegalRoadEdges(state, playerId).length > 0) {
    goals.push({ name: 'road', cost: BUILDING_COSTS.road, priority: 55 });
  }

  let best = null;
  let bestScore = -Infinity;
  for (const g of goals) {
    const { total } = missingForCost(res, g.cost);
    const s = g.priority - total * 22;
    if (s > bestScore) {
      bestScore = s;
      best = g;
    }
  }
  return best;
}

export function chooseDiscardCards(state, playerId) {
  const player = state.players[playerId];
  const required = state.pendingDiscards[playerId] || 0;
  const discard = { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 };
  if (required <= 0) return discard;

  const working = { ...player.resources };
  const goal = pickGoalCost(state, playerId);
  const reserve = goal ? goal.cost : {};

  let remaining = required;
  while (remaining > 0) {
    let pickRes = null;
    let bestScore = -Infinity;
    for (const r of RESOURCES) {
      if (working[r] <= 0) continue;
      // Prefer discarding surplus above goal reserve, then highest count
      const overReserve = working[r] - (reserve[r] || 0);
      const score = (overReserve > 0 ? 100 : 0) + working[r] * 4 + (r === 'sheep' || r === 'wood' ? 1 : 0);
      if (score > bestScore) {
        bestScore = score;
        pickRes = r;
      }
    }
    if (!pickRes) break;
    working[pickRes] -= 1;
    discard[pickRes] += 1;
    remaining -= 1;
  }
  return discard;
}

export function chooseRobberHex(state, playerId) {
  const diff = getDifficulty(state, playerId);
  const legal = state.board.hexes.filter((h) => h.id !== state.robberHex);
  let bestHex = legal[0].id;
  let bestScore = -Infinity;

  for (const hex of legal) {
    if (hex.terrain === 'desert') {
      if (-50 > bestScore) {
        bestScore = -50;
        bestHex = hex.id;
      }
      continue;
    }
    const pips = pipWeight(hex.number);
    let ownHit = 0;
    let oppHit = 0;
    let hasStealable = false;

    for (const vId of hex.vertices) {
      const b = state.buildings[vId];
      if (!b) continue;
      const mult = b.type === 'city' ? 2 : 1;
      if (b.playerId === playerId) {
        ownHit += mult * pips;
      } else {
        const oppVP = getPublicVP(state, b.playerId);
        oppHit += mult * pips * (1 + oppVP * 0.16);
        if (totalCards(state.players[b.playerId].resources) > 0) {
          hasStealable = true;
        }
      }
    }

    let score = oppHit * 10 - ownHit * (diff === 'hard' ? 22 : 16) + (hasStealable ? 18 : 0);
    if (diff === 'easy') {
      const rng = state._rng || Math.random;
      score += (rng() - 0.5) * 45;
    }
    if (score > bestScore) {
      bestScore = score;
      bestHex = hex.id;
    }
  }
  return bestHex;
}

export function chooseStealTarget(state, playerId) {
  const candidates = state.stealCandidates.length > 0
    ? state.stealCandidates
    : getStealCandidates(state, state.robberHex, playerId);
  if (candidates.length === 0) return null;

  let best = candidates[0];
  let bestScore = -Infinity;
  for (const vId of candidates) {
    const score = getPublicVP(state, vId) * 20 + totalCards(state.players[vId].resources) * 2;
    if (score > bestScore) {
      bestScore = score;
      best = vId;
    }
  }
  return best;
}

function resourceNeedWeight(state, playerId, resource) {
  const player = state.players[playerId];
  let need = 1.0;
  // Boost resources that complete imminent builds
  for (const cost of [BUILDING_COSTS.city, BUILDING_COSTS.settlement, BUILDING_COSTS.devCard, BUILDING_COSTS.road]) {
    if (!cost[resource]) continue;
    const { miss, total } = missingForCost(player.resources, cost);
    if (miss[resource]) {
      need += total === 1 ? 2.4 : total === 2 ? 1.2 : 0.45;
    }
  }
  // Diminishing utility for excess duplicates
  const have = player.resources[resource] || 0;
  if (have >= 3) need *= 0.65;
  if (have >= 5) need *= 0.45;
  return need;
}

export function evaluateTradeOffer(state, aiId, proposerId, aiReceives, aiGives) {
  const ai = state.players[aiId];
  const diff = getDifficulty(state, aiId);

  for (const r of RESOURCES) {
    if ((aiGives[r] || 0) > ai.resources[r]) {
      return { accept: false, reasonKey: 'missing' };
    }
    if ((aiGives[r] || 0) > 0 && (aiReceives[r] || 0) > 0) {
      return { accept: false, reasonKey: 'sameResource' };
    }
  }

  let gainVal = 0;
  let lossVal = 0;
  for (const r of RESOURCES) {
    const rec = aiReceives[r] || 0;
    const giv = aiGives[r] || 0;
    if (rec > 0) gainVal += rec * resourceNeedWeight(state, aiId, r);
    if (giv > 0) lossVal += giv * resourceNeedWeight(state, aiId, r);
  }

  // Leader-blocking penalty if proposer is close to winning
  const proposerVP = getPublicVP(state, proposerId);
  if (proposerVP >= state.targetVP - 2 && diff !== 'easy') {
    lossVal += diff === 'hard' ? 1.6 : 0.8;
  }

  const margin = diff === 'easy' ? -0.35 : diff === 'medium' ? 0.15 : 0.45;
  if (gainVal - lossVal >= margin) {
    return { accept: true, reasonKey: 'beneficial' };
  }
  if (proposerVP >= state.targetVP - 2 && diff !== 'easy') {
    return { accept: false, reasonKey: 'leaderBlock' };
  }
  return { accept: false, reasonKey: 'unfair' };
}

export function findWillingTradePartner(state, proposerId, proposerGives, proposerReceives) {
  const results = [];
  const accepting = [];

  for (const p of state.players) {
    if (p.id === proposerId || p.isHuman) continue;
    const decision = evaluateTradeOffer(state, p.id, proposerId, proposerGives, proposerReceives);
    results.push({ playerId: p.id, name: p.name, ...decision });
    if (decision.accept) {
      accepting.push({ playerId: p.id, vp: getPublicVP(state, p.id) });
    }
  }

  if (accepting.length === 0) {
    return { partnerId: null, results };
  }

  // Prefer the accepting opponent with the lowest public VP (tie-break by playerId)
  accepting.sort((a, b) => a.vp - b.vp || a.playerId - b.playerId);
  return { partnerId: accepting[0].playerId, results };
}

function chooseBankTradeToGoal(state, playerId, cost) {
  const player = state.players[playerId];
  const { miss } = missingForCost(player.resources, cost);
  const missingEntries = Object.entries(miss);
  if (missingEntries.length === 0) return null;

  const targetRes = missingEntries[0][0];
  if (state.bank[targetRes] <= 0) return null;

  // Find a resource with surplus above what's required for `cost` and enough to pay trade ratio
  let bestGive = null;
  let bestRatio = 99;
  for (const r of RESOURCES) {
    if (r === targetRes) continue;
    const ratio = getTradeRatio(state, playerId, r);
    const reserve = cost[r] || 0;
    if (player.resources[r] - reserve >= ratio && ratio < bestRatio) {
      bestRatio = ratio;
      bestGive = r;
    }
  }
  if (!bestGive) return null;
  return { type: 'BANK_TRADE', giveRes: bestGive, receiveRes: targetRes };
}

function chooseEmergencyDiscardTrimTrade(state, playerId) {
  const player = state.players[playerId];
  if (totalCards(player.resources) <= 7) return null;

  let bestGive = null;
  let bestScore = -Infinity;
  for (const r of RESOURCES) {
    const ratio = getTradeRatio(state, playerId, r);
    if (player.resources[r] < ratio) continue;
    const score = player.resources[r] - ratio;
    if (score > bestScore) {
      bestScore = score;
      bestGive = r;
    }
  }
  if (!bestGive) return null;

  const targetRes = RESOURCES.find((r) => r !== bestGive && state.bank[r] > 0 && player.resources[r] < 2);
  if (!targetRes) return null;
  return { type: 'BANK_TRADE', giveRes: bestGive, receiveRes: targetRes };
}

function chooseYearOfPlentyPair(state, playerId) {
  const player = state.players[playerId];
  const goal = pickGoalCost(state, playerId);
  const picks = [];

  if (goal) {
    const { miss } = missingForCost(player.resources, goal.cost);
    for (const [r, amt] of Object.entries(miss)) {
      for (let i = 0; i < amt && picks.length < 2; i += 1) {
        if (state.bank[r] > picks.filter((p) => p === r).length) picks.push(r);
      }
    }
  }

  const preferred = ['ore', 'wheat', 'brick', 'wood', 'sheep'];
  for (const r of preferred) {
    while (picks.length < 2 && state.bank[r] > picks.filter((p) => p === r).length) {
      picks.push(r);
    }
  }
  return picks.length === 2 ? picks : [preferred[0], preferred[1]];
}

function chooseMonopolyResource(state, playerId) {
  let bestRes = null;
  let bestGain = 0;
  for (const r of RESOURCES) {
    let available = 0;
    for (const other of state.players) {
      if (other.id !== playerId) available += other.resources[r];
    }
    const weighted = available * (1 + resourceNeedWeight(state, playerId, r) * 0.25);
    if (available >= 3 && weighted > bestGain) {
      bestGain = weighted;
      bestRes = r;
    }
  }
  return bestRes;
}

function shouldPlayKnightNow(state, playerId) {
  if (!canPlayDevCard(state, playerId, 'knight').ok) return false;
  const robberHex = state.board.hexes[state.robberHex];
  const blocksUs = robberHex.vertices.some((vId) => state.buildings[vId]?.playerId === playerId);
  const player = state.players[playerId];
  const nearLargestArmy =
    state.largestArmyHolder !== playerId &&
    player.knightsPlayed + 1 >= Math.max(3, state.largestArmySize + 1);
  return blocksUs || nearLargestArmy;
}

function considerHumanTradeOffer(state, playerId) {
  const diff = getDifficulty(state, playerId);
  if (diff === 'easy') return null;
  if (state.aiTurnState.offeredHuman) return null;
  const human = state.players.find((p) => p.isHuman);
  if (!human || human.id === playerId) return null;

  const goal = pickGoalCost(state, playerId);
  if (!goal) return null;
  const player = state.players[playerId];
  const { miss } = missingForCost(player.resources, goal.cost);
  const wantRes = Object.keys(miss).find((r) => human.resources[r] > 0);
  if (!wantRes) return null;

  // Offer a surplus resource not needed for current goal
  let offerRes = null;
  let maxSurplus = 0;
  for (const r of RESOURCES) {
    if (r === wantRes) continue;
    const surplus = player.resources[r] - (goal.cost[r] || 0);
    if (surplus > maxSurplus) {
      maxSurplus = surplus;
      offerRes = r;
    }
  }
  if (!offerRes || maxSurplus < 1) return null;
  // Don't offer to human if human is 1 VP from winning
  if (getTotalVP(state, human.id) >= state.targetVP - 1 && diff === 'hard') return null;

  return {
    type: 'OFFER_TRADE',
    targetId: human.id,
    giveMap: { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0, [offerRes]: 1 },
    receiveMap: { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0, [wantRes]: 1 },
  };
}

export function improveHumanTradeOffer(state, playerId, prevOffer) {
  if (!prevOffer) return null;
  const player = state.players[playerId];
  const human = state.players[prevOffer.targetId];
  if (!player || !human) return null;

  const diff = getDifficulty(state, playerId);
  // Hard AI won't sweeten a 2:1 deal for a human close to winning
  if (diff === 'hard' && getTotalVP(state, human.id) >= state.targetVP - 2) {
    return null;
  }

  const wantRes = RESOURCES.find((r) => (prevOffer.receiveMap[r] || 0) > 0);
  if (!wantRes || human.resources[wantRes] < (prevOffer.receiveMap[wantRes] || 0)) {
    return null;
  }

  const goal = pickGoalCost(state, playerId);
  const reserve = goal ? goal.cost : {};

  // Find an extra surplus card above goal reserve + already offered cards
  let extraRes = null;
  let bestSurplus = 0;
  for (const r of RESOURCES) {
    if (r === wantRes) continue;
    const alreadyOffered = prevOffer.giveMap[r] || 0;
    const remaining = player.resources[r] - alreadyOffered;
    if (remaining < 1) continue;
    const surplus = remaining - (reserve[r] || 0);
    if (surplus > bestSurplus) {
      bestSurplus = surplus;
      extraRes = r;
    }
  }
  if (!extraRes) return null;

  // Decide whether paying 2:1 is worthwhile for AI:
  // worthwhile if it completes the current goal immediately, trims >6 cards, or wantRes is high value
  const missingNow = goal ? missingForCost(player.resources, goal.cost).total : 99;
  const unlocksBuild = missingNow <= 1;
  const manyCards = totalCards(player.resources) >= 7;
  const wantWeight = resourceNeedWeight(state, playerId, wantRes);
  const giveWeight = resourceNeedWeight(state, playerId, extraRes);
  if (!unlocksBuild && !manyCards && wantWeight < giveWeight * 1.15) {
    return null;
  }

  return {
    type: 'OFFER_TRADE',
    targetId: prevOffer.targetId,
    giveMap: {
      ...prevOffer.giveMap,
      [extraRes]: (prevOffer.giveMap[extraRes] || 0) + 1,
    },
    receiveMap: { ...prevOffer.receiveMap },
  };
}

export function decideNextAiAction(state, playerId) {
  const player = state.players[playerId];

  if (state.phase === 'SETUP_SETTLEMENT') {
    return { type: 'SETUP_SETTLEMENT', vertexId: chooseSetupSettlement(state, playerId) };
  }
  if (state.phase === 'SETUP_ROAD') {
    return { type: 'SETUP_ROAD', edgeId: chooseSetupRoad(state, playerId) };
  }
  if (state.phase === 'DISCARD') {
    return { type: 'DISCARD', cards: chooseDiscardCards(state, playerId) };
  }
  if (state.phase === 'MOVE_ROBBER') {
    return { type: 'MOVE_ROBBER', hexId: chooseRobberHex(state, playerId) };
  }
  if (state.phase === 'STEAL') {
    return { type: 'STEAL', victimId: chooseStealTarget(state, playerId) };
  }
  if (state.phase === 'ROAD_BUILDING') {
    return { type: 'BUILD_ROAD', edgeId: chooseSetupRoad(state, playerId) };
  }
  if (state.phase === 'ROLL') {
    if (shouldPlayKnightNow(state, playerId)) {
      return { type: 'PLAY_KNIGHT' };
    }
    return { type: 'ROLL' };
  }
  if (state.phase !== 'MAIN') {
    return { type: 'END_TURN' };
  }

  // Safety cap to prevent infinite turn loops
  if (state.aiTurnState.actions >= 18) {
    return { type: 'END_TURN' };
  }

  // 1. Play advantageous Dev Cards
  if (canPlayDevCard(state, playerId, 'monopoly').ok) {
    const monoRes = chooseMonopolyResource(state, playerId);
    if (monoRes) return { type: 'PLAY_MONOPOLY', resource: monoRes };
  }
  if (canPlayDevCard(state, playerId, 'year_of_plenty').ok) {
    const [r1, r2] = chooseYearOfPlentyPair(state, playerId);
    return { type: 'PLAY_YEAR_OF_PLENTY', res1: r1, res2: r2 };
  }
  if (canPlayDevCard(state, playerId, 'road_building').ok) {
    return { type: 'PLAY_ROAD_BUILDING' };
  }
  if (shouldPlayKnightNow(state, playerId)) {
    return { type: 'PLAY_KNIGHT' };
  }

  // 2. Build highest-value affordable structure
  const legalCities = getLegalCityVertices(state, playerId);
  if (canAfford(player.resources, BUILDING_COSTS.city) && legalCities.length > 0) {
    let bestV = legalCities[0];
    let bestS = -Infinity;
    for (const vId of legalCities) {
      const s = scoreVertex(state, playerId, vId, false);
      if (s > bestS) {
        bestS = s;
        bestV = vId;
      }
    }
    return { type: 'BUILD_CITY', vertexId: bestV };
  }

  const legalSettlements = getLegalSettlementVertices(state, playerId);
  if (canAfford(player.resources, BUILDING_COSTS.settlement) && legalSettlements.length > 0) {
    let bestV = legalSettlements[0];
    let bestS = -Infinity;
    for (const vId of legalSettlements) {
      const s = scoreVertex(state, playerId, vId, false);
      if (s > bestS) {
        bestS = s;
        bestV = vId;
      }
    }
    return { type: 'BUILD_SETTLEMENT', vertexId: bestV };
  }

  // Build road if we can expand or compete for Longest Road (avoid burning wood/brick if nearly at a settlement)
  const legalRoads = getLegalRoadEdges(state, playerId);
  const { total: missSettle } = missingForCost(player.resources, BUILDING_COSTS.settlement);
  const needMoreRoad = legalSettlements.length < 2 || player.longestRoadLength >= 4 || totalCards(player.resources) > 6;
  if (
    canAfford(player.resources, BUILDING_COSTS.road) &&
    legalRoads.length > 0 &&
    needMoreRoad &&
    (missSettle >= 2 || legalSettlements.length === 0 || totalCards(player.resources) > 6)
  ) {
    return { type: 'BUILD_ROAD', edgeId: chooseSetupRoad(state, playerId) };
  }

  // Buy Dev Card if affordable and deck non-empty
  if (canAfford(player.resources, BUILDING_COSTS.devCard) && state.devDeck.length > 0) {
    const { total: missCity } = missingForCost(player.resources, BUILDING_COSTS.city);
    if (missCity >= 2 || legalCities.length === 0 || totalCards(player.resources) > 6) {
      return { type: 'BUY_DEV' };
    }
  }

  // 3. Smart bank/port trades to unlock a goal or stay under 7 cards
  if (state.aiTurnState.bankTrades < 4) {
    const priorityCosts = [];
    if (legalCities.length > 0) priorityCosts.push(BUILDING_COSTS.city);
    if (legalSettlements.length > 0) priorityCosts.push(BUILDING_COSTS.settlement);
    if (legalRoads.length > 0 && legalSettlements.length === 0) priorityCosts.push(BUILDING_COSTS.road);
    if (state.devDeck.length > 0) priorityCosts.push(BUILDING_COSTS.devCard);

    for (const cost of priorityCosts) {
      const trade = chooseBankTradeToGoal(state, playerId, cost);
      if (trade) return trade;
    }
    const trim = chooseEmergencyDiscardTrimTrade(state, playerId);
    if (trim) return trim;
  }

  // 4. Optional 1-per-turn fair trade offer to human player
  const offer = considerHumanTradeOffer(state, playerId);
  if (offer) return offer;

  // 5. Fallback road/dev if still over 7 cards
  if (totalCards(player.resources) > 7) {
    if (canAfford(player.resources, BUILDING_COSTS.road) && legalRoads.length > 0) {
      return { type: 'BUILD_ROAD', edgeId: chooseSetupRoad(state, playerId) };
    }
    if (canAfford(player.resources, BUILDING_COSTS.devCard) && state.devDeck.length > 0) {
      return { type: 'BUY_DEV' };
    }
  }

  return { type: 'END_TURN' };
}
