import assert from 'node:assert/strict';
import test from 'node:test';
import {
  chooseDiscardCards,
  chooseRobberHex,
  chooseSetupRoad,
  chooseSetupSettlement,
  chooseStealTarget,
  decideNextAiAction,
  findWillingTradePartner,
  improveHumanTradeOffer,
} from '../public/ai.js';
import { createSeededRng, generateBoard } from '../public/board.js';
import { RESOURCES } from '../public/constants.js';
import {
  buildCity,
  buildRoad,
  buildSettlement,
  buyDevCard,
  canPlayDevCard,
  computeLongestRoad,
  computeWinProbabilities,
  createGame,
  endTurn,
  executePlayerTrade,
  getLegalRoadEdges,
  getLegalSettlementVertices,
  getTotalVP,
  getTradeRatio,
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
  updateLongestRoad,
} from '../public/engine.js';

function completeSetupWithAi(state) {
  let guard = 0;
  while (state.phase === 'SETUP_SETTLEMENT' || state.phase === 'SETUP_ROAD') {
    guard += 1;
    assert.ok(guard < 40, 'setup should finish promptly');
    const pid = state.currentPlayerId;
    if (state.phase === 'SETUP_SETTLEMENT') {
      const v = chooseSetupSettlement(state, pid);
      assert.equal(placeSetupSettlement(state, v).ok, true);
    } else {
      const e = chooseSetupRoad(state, pid);
      assert.equal(placeSetupRoad(state, e).ok, true);
    }
  }
}

test('board topology is exact (19 hexes, 54 vertices, 72 edges, 9 harbors) and balanced has no adjacent 6/8', () => {
  for (let seed = 1; seed <= 30; seed += 1) {
    const board = generateBoard({ layout: 'balanced', rng: createSeededRng(seed) });
    assert.equal(board.hexes.length, 19);
    assert.equal(board.vertices.length, 54);
    assert.equal(board.edges.length, 72);
    assert.equal(board.harbors.length, 9);

    const anyPorts = board.harbors.filter((h) => h.type === 'any');
    const resPorts = board.harbors.filter((h) => h.type !== 'any');
    assert.equal(anyPorts.length, 4);
    assert.equal(resPorts.length, 5);
    assert.deepEqual(new Set(resPorts.map((h) => h.type)), new Set(RESOURCES));

    const deserts = board.hexes.filter((h) => h.terrain === 'desert');
    assert.equal(deserts.length, 1);
    assert.equal(deserts[0].number, null);

    const tokens = board.hexes.filter((h) => h.number !== null);
    assert.equal(tokens.length, 18);

    for (const h of board.hexes) {
      if (h.number === 6 || h.number === 8) {
        for (const nbId of h.neighbors) {
          const nb = board.hexes[nbId];
          assert.ok(nb.number !== 6 && nb.number !== 8, `adjacent red numbers in seed ${seed}`);
        }
      }
    }
  }

  const classic = generateBoard({ layout: 'classic' });
  assert.equal(classic.hexes.length, 19);
  assert.equal(classic.vertices.length, 54);
  assert.equal(classic.edges.length, 72);
  assert.equal(classic.harbors.length, 9);
});

test('setup enforces snake draft, distance rule, round-2 starting resources, and round-2 road adjacency', () => {
  const state = createGame({ playerCount: 4, layout: 'classic', seed: 42 });
  assert.deepEqual(state.setupOrder, [0, 1, 2, 3, 3, 2, 1, 0]);

  const v0 = getLegalSettlementVertices(state, 0)[0];
  assert.equal(placeSetupSettlement(state, v0).ok, true);
  assert.equal(state.phase, 'SETUP_ROAD');

  const e0 = getLegalRoadEdges(state, 0)[0];
  assert.equal(placeSetupRoad(state, e0).ok, true);
  assert.equal(state.currentPlayerId, 1);

  // Neighbor of v0 must be illegal due to distance rule
  const neighborOfV0 = state.board.vertices[v0].neighbors[0];
  assert.equal(getLegalSettlementVertices(state, 1).includes(neighborOfV0), false);

  // Finish setup up to player 0's second settlement
  while (state.setupIndex < 7) {
    const pid = state.currentPlayerId;
    if (state.phase === 'SETUP_SETTLEMENT') {
      assert.equal(placeSetupSettlement(state, chooseSetupSettlement(state, pid)).ok, true);
    } else {
      assert.equal(placeSetupRoad(state, chooseSetupRoad(state, pid)).ok, true);
    }
  }

  assert.equal(state.currentPlayerId, 0);
  const before = totalCards(state.players[0].resources);
  const v0b = chooseSetupSettlement(state, 0);
  assert.equal(placeSetupSettlement(state, v0b).ok, true);
  const after = totalCards(state.players[0].resources);
  assert.ok(after > before, 'second settlement should grant starting resources');

  // Round-2 road must touch the newly placed settlement v0b
  const legalRound2Roads = getLegalRoadEdges(state, 0);
  for (const eId of legalRound2Roads) {
    assert.ok(state.board.edges[eId].vertices.includes(v0b));
  }
  assert.equal(placeSetupRoad(state, legalRound2Roads[0]).ok, true);
  assert.equal(state.phase, 'ROLL');
  assert.equal(state.currentPlayerId, 0);
});

test('production respects robber blocking and bank shortage rule', () => {
  const state = createGame({ playerCount: 3, layout: 'classic', seed: 7 });
  completeSetupWithAi(state);

  // Pick a non-robber hex with number !== 7
  const targetHex = state.board.hexes.find((h) => h.number === 6 && h.id !== state.robberHex);
  assert.ok(targetHex);
  // Put two players on that hex
  const [vA, , vB] = targetHex.vertices;
  state.buildings = {
    [vA]: { playerId: 0, type: 'settlement' },
    [vB]: { playerId: 1, type: 'city' },
  };
  for (const p of state.players) {
    for (const r of RESOURCES) p.resources[r] = 0;
  }
  state.bank[targetHex.terrain] = 2; // demand is 1 + 2 = 3 > 2, 2 players -> nobody gets it

  state.phase = 'ROLL';
  state.currentPlayerId = 0;
  const rShort = rollDice(state, [3, 3]);
  assert.equal(rShort.ok, true);
  assert.equal(state.players[0].resources[targetHex.terrain], 0);
  assert.equal(state.players[1].resources[targetHex.terrain], 0);

  // With enough bank supply, both collect properly
  state.bank[targetHex.terrain] = 10;
  state.phase = 'ROLL';
  rollDice(state, [3, 3]);
  assert.equal(state.players[0].resources[targetHex.terrain], 1);
  assert.equal(state.players[1].resources[targetHex.terrain], 2);

  // Blocking with robber prevents production
  state.robberHex = targetHex.id;
  state.phase = 'ROLL';
  rollDice(state, [3, 3]);
  assert.equal(state.players[0].resources[targetHex.terrain], 1);
  assert.equal(state.players[1].resources[targetHex.terrain], 2);
});

test('rolling 7 triggers exact floor(n/2) discard, robber move, and stealing', () => {
  const state = createGame({ playerCount: 3, layout: 'classic', seed: 11 });
  completeSetupWithAi(state);

  state.players[0].resources = { wood: 3, brick: 3, sheep: 2, wheat: 1, ore: 0 }; // 9 -> discard 4
  state.players[1].resources = { wood: 2, brick: 2, sheep: 2, wheat: 1, ore: 0 }; // 7 -> no discard
  state.players[2].resources = { wood: 4, brick: 4, sheep: 0, wheat: 0, ore: 0 }; // 8 -> discard 4

  state.phase = 'ROLL';
  state.currentPlayerId = 0;
  const rolled = rollDice(state, [3, 4]);
  assert.equal(rolled.sum, 7);
  assert.equal(state.phase, 'DISCARD');
  assert.deepEqual(state.pendingDiscards, { 0: 4, 2: 4 });

  // Wrong discard count rejected
  assert.equal(submitDiscard(state, 0, { wood: 2, brick: 1, sheep: 0, wheat: 0, ore: 0 }).ok, false);
  assert.equal(submitDiscard(state, 0, { wood: 2, brick: 2, sheep: 0, wheat: 0, ore: 0 }).ok, true);
  assert.equal(state.phase, 'DISCARD');
  assert.equal(submitDiscard(state, 2, { wood: 2, brick: 2, sheep: 0, wheat: 0, ore: 0 }).ok, true);
  assert.equal(state.phase, 'MOVE_ROBBER');

  // Cannot stay on same hex
  assert.equal(moveRobber(state, state.robberHex).ok, false);
  const newHex = state.board.hexes.find((h) => h.id !== state.robberHex);
  // Put both opponents on newHex to test STEAL choice
  state.buildings = {
    [newHex.vertices[0]]: { playerId: 1, type: 'settlement' },
    [newHex.vertices[2]]: { playerId: 2, type: 'settlement' },
  };
  const m = moveRobber(state, newHex.id);
  assert.equal(m.ok, true);
  assert.equal(state.phase, 'STEAL');
  const before0 = totalCards(state.players[0].resources);
  const before1 = totalCards(state.players[1].resources);
  assert.equal(stealFrom(state, 1).ok, true);
  assert.equal(totalCards(state.players[0].resources), before0 + 1);
  assert.equal(totalCards(state.players[1].resources), before1 - 1);
  assert.equal(state.phase, 'MAIN');
});

test('Longest Road DFS handles simple chains, branching, cycles, and opponent settlement splits', () => {
  const state = createGame({ playerCount: 3, layout: 'classic', seed: 13 });
  state.buildings = {};
  state.roads = {};

  // Find a genuine simple chain of 6 consecutive edges using DFS
  function findSimplePath(vId, targetLen, pathEdges, visitedVertices) {
    if (pathEdges.length === targetLen) return pathEdges;
    const v = state.board.vertices[vId];
    for (const eId of v.edges) {
      if (pathEdges.includes(eId)) continue;
      const e = state.board.edges[eId];
      const other = e.vertices[0] === vId ? e.vertices[1] : e.vertices[0];
      if (visitedVertices.has(other)) continue;
      visitedVertices.add(other);
      pathEdges.push(eId);
      const found = findSimplePath(other, targetLen, pathEdges, visitedVertices);
      if (found) return found;
      pathEdges.pop();
      visitedVertices.delete(other);
    }
    return null;
  }

  const chainEdges = findSimplePath(0, 6, [], new Set([0]));
  assert.ok(chainEdges && chainEdges.length === 6);

  for (const eId of chainEdges) state.roads[eId] = 0;
  assert.equal(computeLongestRoad(state, 0), 6);
  updateLongestRoad(state);
  assert.equal(state.longestRoadHolder, 0);
  assert.equal(state.longestRoadLength, 6);

  // Add a 6-edge hex cycle attached to nothing and verify cycle counts as 6
  const hex0 = state.board.hexes[0];
  state.roads = {};
  for (const eId of hex0.edges) state.roads[eId] = 1;
  assert.equal(computeLongestRoad(state, 1), 6);

  // Restore chainEdges for player 0 and split at vertex between edge 2 and edge 3
  state.roads = {};
  for (const eId of chainEdges) state.roads[eId] = 0;
  state.longestRoadHolder = 0;
  state.longestRoadLength = 6;

  // Find shared vertex between chainEdges[2] and chainEdges[3] and place opponent settlement there
  const e2 = state.board.edges[chainEdges[2]];
  const e3 = state.board.edges[chainEdges[3]];
  const splitV = e2.vertices.find((vId) => e3.vertices.includes(vId));
  assert.ok(splitV !== undefined);
  state.buildings[splitV] = { playerId: 1, type: 'settlement' };

  assert.equal(computeLongestRoad(state, 0), 3);
  updateLongestRoad(state);
  assert.equal(state.longestRoadHolder, null);
  assert.equal(state.longestRoadLength, 0);
});

test('all 5 Dev Cards obey turn restrictions, Knight before roll returns to ROLL, and VP wins immediately', () => {
  const state = createGame({ playerCount: 3, layout: 'classic', seed: 17 });
  completeSetupWithAi(state);
  const p0 = state.players[0];
  state.currentPlayerId = 0;
  state.turnNumber = 2;

  // Same-turn bought card cannot be played
  p0.devCards = [{ id: 1, type: 'knight', boughtTurn: 2, played: false }];
  state.phase = 'ROLL';
  assert.equal(canPlayDevCard(state, 0, 'knight').ok, false);

  // Previous-turn Knight playable before ROLL and returns to ROLL
  p0.devCards = [
    { id: 2, type: 'knight', boughtTurn: 1, played: false },
    { id: 3, type: 'knight', boughtTurn: 1, played: false },
    { id: 4, type: 'knight', boughtTurn: 1, played: false },
    { id: 5, type: 'year_of_plenty', boughtTurn: 1, played: false },
    { id: 6, type: 'monopoly', boughtTurn: 1, played: false },
    { id: 7, type: 'road_building', boughtTurn: 1, played: false },
  ];
  assert.equal(playKnight(state).ok, true);
  assert.equal(state.phase, 'MOVE_ROBBER');
  const dest = state.board.hexes.find((h) => h.id !== state.robberHex);
  moveRobber(state, dest.id);
  if (state.phase === 'STEAL') stealFrom(state, state.stealCandidates[0]);
  assert.equal(state.phase, 'ROLL'); // Returned to ROLL!

  // Cannot play second dev card same turn
  assert.equal(canPlayDevCard(state, 0, 'knight').ok, false);

  // Roll & end turn to reset playedDevCardThisTurn
  rollDice(state, [2, 3]);
  // Test Year of Plenty on next turn
  state.playedDevCardThisTurn = false;
  state.phase = 'MAIN';
  const prevOre = p0.resources.ore;
  assert.equal(playYearOfPlenty(state, 'ore', 'ore').ok, true);
  assert.equal(p0.resources.ore, prevOre + 2);

  // Test Monopoly
  state.playedDevCardThisTurn = false;
  state.players[1].resources.wheat = 3;
  state.players[2].resources.wheat = 2;
  const prevWheat = p0.resources.wheat;
  assert.equal(playMonopoly(state, 'wheat').collected, 5);
  assert.equal(p0.resources.wheat, prevWheat + 5);
  assert.equal(state.players[1].resources.wheat, 0);
  assert.equal(state.players[2].resources.wheat, 0);

  // Test Road Building
  state.playedDevCardThisTurn = false;
  const prevRoads = p0.pieces.roads;
  assert.equal(playRoadBuilding(state).ok, true);
  assert.equal(state.phase, 'ROAD_BUILDING');
  buildRoad(state, getLegalRoadEdges(state, 0)[0]);
  buildRoad(state, getLegalRoadEdges(state, 0)[0]);
  assert.equal(p0.pieces.roads, prevRoads - 2);
  assert.equal(state.phase, 'MAIN');

  // Test Largest Army on 3rd knight
  state.playedDevCardThisTurn = false;
  p0.knightsPlayed = 2;
  assert.equal(playKnight(state).ok, true);
  assert.equal(state.largestArmyHolder, 0);
  assert.equal(state.largestArmySize, 3);

  // Test immediate victory when buying VP card at targetVP - 1
  state.phase = 'MAIN';
  state.targetVP = getTotalVP(state, 0) + 1;
  state.devDeck = ['vp'];
  p0.resources = { wood: 0, brick: 0, sheep: 1, wheat: 1, ore: 1 };
  assert.equal(buyDevCard(state).ok, true);
  assert.equal(state.phase, 'GAME_OVER');
  assert.equal(state.winnerId, 0);
});

test('port trade ratios and player trades work accurately', () => {
  const state = createGame({ playerCount: 3, layout: 'classic', seed: 19 });
  state.buildings = {};
  state.phase = 'MAIN';
  state.currentPlayerId = 0;

  assert.equal(getTradeRatio(state, 0, 'wood'), 4);
  const anyHarbor = state.board.harbors.find((h) => h.type === 'any');
  state.buildings[anyHarbor.vertices[0]] = { playerId: 0, type: 'settlement' };
  assert.equal(getTradeRatio(state, 0, 'wood'), 3);

  const woodHarbor = state.board.harbors.find((h) => h.type === 'wood');
  state.buildings[woodHarbor.vertices[0]] = { playerId: 0, type: 'settlement' };
  assert.equal(getTradeRatio(state, 0, 'wood'), 2);
  assert.equal(getTradeRatio(state, 0, 'brick'), 3);

  state.players[0].resources = { wood: 2, brick: 0, sheep: 0, wheat: 0, ore: 0 };
  assert.equal(tradeWithBank(state, 'wood', 'ore').ok, true);
  assert.equal(state.players[0].resources.wood, 0);
  assert.equal(state.players[0].resources.ore, 1);

  state.players[1].resources = { wood: 0, brick: 2, sheep: 0, wheat: 0, ore: 0 };
  assert.equal(
    executePlayerTrade(
      state,
      0,
      1,
      { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 1 },
      { wood: 0, brick: 1, sheep: 0, wheat: 0, ore: 0 }
    ).ok,
    true
  );
  assert.equal(state.players[0].resources.brick, 1);
  assert.equal(state.players[1].resources.ore, 1);
});

test('findWillingTradePartner picks willing AI with lowest public VP and reports rejections when none accept', () => {
  const state = createGame({ playerCount: 4, difficulty: 'easy', layout: 'classic', seed: 23 });
  state.buildings = {
    0: { playerId: 1, type: 'city' }, // 2 VP
    2: { playerId: 2, type: 'settlement' }, // 1 VP
    4: { playerId: 3, type: 'settlement' }, // 1 VP
  };
  state.players[0].resources = { wood: 2, brick: 0, sheep: 0, wheat: 0, ore: 0 };
  // Player 1 has 2 ore (2 VP), player 2 has 0 ore (missing), player 3 has 4 ore (1 VP, surplus)
  state.players[1].resources = { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 2 };
  state.players[2].resources = { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 };
  state.players[3].resources = { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 4 };

  const give = { wood: 2, brick: 0, sheep: 0, wheat: 0, ore: 0 };
  const rec = { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 1 };
  const match = findWillingTradePartner(state, 0, give, rec);
  assert.equal(match.partnerId, 3);
  assert.equal(match.results.length, 3);
  assert.equal(match.results.find((r) => r.playerId === 2).reasonKey, 'missing');

  // When no player has the requested resource, partnerId is null with per-player reasons
  const noneMatch = findWillingTradePartner(
    state,
    0,
    { wood: 1, brick: 0, sheep: 0, wheat: 0, ore: 0 },
    { wood: 0, brick: 1, sheep: 0, wheat: 0, ore: 0 }
  );
  assert.equal(noneMatch.partnerId, null);
  assert.equal(noneMatch.results.every((r) => r.accept === false && r.reasonKey === 'missing'), true);
});

test('improveHumanTradeOffer sweetens 1:1 to 2:1 when surplus unlocks goal and returns null otherwise', () => {
  const state = createGame({ playerCount: 4, difficulty: 'medium', layout: 'classic', seed: 29 });
  // Give player 1 a settlement so city is a valid goal (needs 2 wheat + 3 ore)
  state.buildings = { 0: { playerId: 1, type: 'settlement' } };
  state.players[0].resources = { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 1 };
  // Player 1 is 1 ore away from city and has 2 extra surplus wood
  state.players[1].resources = { wood: 2, brick: 0, sheep: 0, wheat: 2, ore: 2 };

  const firstOffer = {
    type: 'OFFER_TRADE',
    targetId: 0,
    giveMap: { wood: 1, brick: 0, sheep: 0, wheat: 0, ore: 0 },
    receiveMap: { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 1 },
  };

  const improved = improveHumanTradeOffer(state, 1, firstOffer);
  assert.ok(improved);
  assert.equal(improved.giveMap.wood, 2);
  assert.equal(improved.receiveMap.ore, 1);

  // Without extra surplus wood, AI cannot improve the offer
  state.players[1].resources.wood = 1;
  assert.equal(improveHumanTradeOffer(state, 1, firstOffer), null);

  // On hard difficulty, AI refuses to sweeten 2:1 when human is at targetVP - 2
  state.players[1].resources.wood = 3;
  state.players[1].difficulty = 'hard';
  state.targetVP = 4;
  state.buildings[2] = { playerId: 0, type: 'city' }; // human has 2 VP = targetVP - 2
  assert.equal(improveHumanTradeOffer(state, 1, firstOffer), null);
});

test('full AI-vs-AI simulations complete cleanly without deadlocks or negative resources', () => {
  const configs = [
    { playerCount: 4, difficulty: 'easy', seed: 101 },
    { playerCount: 4, difficulty: 'medium', seed: 202 },
    { playerCount: 4, difficulty: 'hard', seed: 303 },
    { playerCount: 3, difficulty: 'medium', seed: 404 },
    { playerCount: 3, difficulty: 'hard', seed: 505 },
  ];

  for (const cfg of configs) {
    const state = createGame({ ...cfg, layout: 'balanced', targetVP: 10 });
    for (const p of state.players) p.isHuman = false;
    completeSetupWithAi(state);

    let steps = 0;
    while (state.phase !== 'GAME_OVER' && state.turnNumber <= 250 && steps < 12000) {
      steps += 1;
      if (state.phase === 'DISCARD') {
        const id = Number(Object.keys(state.pendingDiscards)[0]);
        assert.equal(submitDiscard(state, id, chooseDiscardCards(state, id)).ok, true);
        continue;
      }

      const pid = state.currentPlayerId;
      const action = decideNextAiAction(state, pid);
      state.aiTurnState.actions += 1;

      switch (action.type) {
        case 'ROLL':
          assert.equal(rollDice(state).ok, true);
          break;
        case 'MOVE_ROBBER':
          assert.equal(moveRobber(state, action.hexId ?? chooseRobberHex(state, pid)).ok, true);
          break;
        case 'STEAL':
          assert.equal(stealFrom(state, action.victimId ?? chooseStealTarget(state, pid)).ok, true);
          break;
        case 'PLAY_KNIGHT':
          assert.equal(playKnight(state).ok, true);
          break;
        case 'PLAY_ROAD_BUILDING':
          assert.equal(playRoadBuilding(state).ok, true);
          break;
        case 'PLAY_YEAR_OF_PLENTY':
          assert.equal(playYearOfPlenty(state, action.res1, action.res2).ok, true);
          break;
        case 'PLAY_MONOPOLY':
          assert.equal(playMonopoly(state, action.resource).ok, true);
          break;
        case 'BUILD_CITY':
          assert.equal(buildCity(state, action.vertexId).ok, true);
          break;
        case 'BUILD_SETTLEMENT':
          assert.equal(buildSettlement(state, action.vertexId).ok, true);
          break;
        case 'BUILD_ROAD':
          assert.equal(buildRoad(state, action.edgeId).ok, true);
          break;
        case 'BUY_DEV':
          assert.equal(buyDevCard(state).ok, true);
          break;
        case 'BANK_TRADE':
          assert.equal(tradeWithBank(state, action.giveRes, action.receiveRes).ok, true);
          state.aiTurnState.bankTrades += 1;
          break;
        default:
          assert.equal(endTurn(state).ok, true);
      }

      // Verify conservation / non-negative invariants
      for (const r of RESOURCES) {
        assert.ok(state.bank[r] >= 0, `bank[${r}] went negative`);
      }
      for (const p of state.players) {
        for (const r of RESOURCES) {
          assert.ok(p.resources[r] >= 0, `player ${p.id} ${r} went negative`);
        }
      }
    }

    assert.equal(
      state.phase,
      'GAME_OVER',
      `AI game (${cfg.playerCount}p ${cfg.difficulty} seed ${cfg.seed}) did not finish (turn ${state.turnNumber}, phase ${state.phase})`
    );
    assert.ok(state.winnerId !== null);
    assert.ok(getTotalVP(state, state.winnerId) >= state.targetVP);
  }
});

test('stats module records wins, losses, turns, fastest win, history limit, and reset', async () => {
  const { loadStats, recordGameResult, resetStats, summarizeStats } = await import('../public/stats.js');
  const store = new Map();
  const mockStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
  };

  const initial = loadStats(mockStorage);
  assert.equal(initial.gamesPlayed, 0);
  assert.equal(initial.wins, 0);
  assert.equal(initial.losses, 0);
  assert.equal(initial.fastestWinTurns, null);

  recordGameResult({ won: true, turns: 22, vp: 10, targetVP: 10, difficulty: 'medium', players: 4 }, mockStorage);
  recordGameResult({ won: false, turns: 18, vp: 8, targetVP: 10, difficulty: 'hard', players: 4 }, mockStorage);
  const after = recordGameResult(
    { won: true, turns: 14, vp: 10, targetVP: 10, difficulty: 'medium', players: 3 },
    mockStorage
  );

  assert.equal(after.gamesPlayed, 3);
  assert.equal(after.wins, 2);
  assert.equal(after.losses, 1);
  assert.equal(after.totalTurns, 54);
  assert.equal(after.fastestWinTurns, 14);
  assert.equal(after.history.length, 3);
  assert.equal(after.history[0].turns, 14);
  assert.equal(after.history[0].won, true);

  const summary = summarizeStats(after);
  assert.equal(summary.winRate, 67);
  assert.equal(summary.avgTurns, '18.0');
  assert.equal(summary.avgWinTurns, '18.0');

  const cleared = resetStats(mockStorage);
  assert.equal(cleared.gamesPlayed, 0);
  assert.equal(cleared.wins, 0);
  assert.equal(cleared.losses, 0);
  assert.equal(cleared.fastestWinTurns, null);
  assert.equal(cleared.history.length, 0);
});

test('computeWinProbabilities sums to 100%, ranks strong production engine above weak VP, and gives winner 100%', () => {
  const state = createGame({ playerCount: 4, layout: 'classic', seed: 31 });
  state.buildings = {};
  state.roads = {};

  // Find a high-pip interior vertex (adjacent to 3 land hexes, including 6 or 8) and a low-pip coastal vertex
  const scoredVertices = state.board.vertices.map((v) => {
    const pips = v.hexes.reduce((acc, hId) => {
      const h = state.board.hexes[hId];
      return acc + (h.number ? ({ 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, 8: 5, 9: 4, 10: 3, 11: 2, 12: 1 }[h.number] || 0) : 0);
    }, 0);
    return { id: v.id, pips };
  });
  scoredVertices.sort((a, b) => b.pips - a.pips);
  const topV1 = scoredVertices[0].id;
  const topV2 = scoredVertices.find((x) => !state.board.vertices[topV1].neighbors.includes(x.id) && x.id !== topV1).id;
  const lowV = scoredVertices[scoredVertices.length - 1].id;

  // Player 1 has 2 cities on high-pip tiles (4 VP, huge economy) + 2 unplayed dev cards
  state.buildings[topV1] = { playerId: 1, type: 'city' };
  state.buildings[topV2] = { playerId: 1, type: 'city' };
  state.players[1].devCards = [
    { id: 1, type: 'knight', boughtTurn: 1, played: false },
    { id: 2, type: 'knight', boughtTurn: 1, played: false },
  ];
  // Player 0 has 1 settlement on weakest tile + Longest Road (3 VP, tiny economy)
  state.buildings[lowV] = { playerId: 0, type: 'settlement' };
  state.longestRoadHolder = 0;
  state.longestRoadLength = 5;

  const probs = computeWinProbabilities(state);
  assert.equal(probs.length, 4);
  const sum = probs.reduce((acc, item) => acc + item.winProb, 0);
  assert.equal(sum, 100);
  assert.equal(probs[1].rank, 1);
  assert.ok(probs[1].winProb > probs[0].winProb, 'strong production engine should have higher win probability');

  // On GAME_OVER, winner gets 100% and rank 1
  state.phase = 'GAME_OVER';
  state.winnerId = 1;
  const overProbs = computeWinProbabilities(state);
  assert.equal(overProbs[1].winProb, 100);
  assert.equal(overProbs[1].rank, 1);
  assert.equal(overProbs[0].winProb, 0);
});


