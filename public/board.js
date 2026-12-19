import { HARBOR_POOL, NUMBER_TOKENS, PIP_WEIGHTS, TILE_COUNTS } from './constants.js';

export const HEX_RADIUS = 62;
const SQRT3 = Math.sqrt(3);

// Axial neighbor directions for pointy-top hexes
const AXIAL_DIRS = [
  [1, 0],
  [1, -1],
  [0, -1],
  [-1, 0],
  [-1, 1],
  [0, 1],
];

// Deterministic classic beginner layout (ordered row by row top-to-bottom, left-to-right)
const CLASSIC_LAYOUT = [
  { terrain: 'ore', number: 10 },
  { terrain: 'sheep', number: 2 },
  { terrain: 'wood', number: 9 },

  { terrain: 'wheat', number: 12 },
  { terrain: 'brick', number: 6 },
  { terrain: 'sheep', number: 4 },
  { terrain: 'brick', number: 10 },

  { terrain: 'wheat', number: 9 },
  { terrain: 'wood', number: 11 },
  { terrain: 'desert', number: null },
  { terrain: 'wood', number: 3 },
  { terrain: 'ore', number: 8 },

  { terrain: 'wood', number: 8 },
  { terrain: 'ore', number: 3 },
  { terrain: 'wheat', number: 4 },
  { terrain: 'sheep', number: 5 },

  { terrain: 'brick', number: 5 },
  { terrain: 'wheat', number: 6 },
  { terrain: 'sheep', number: 11 },
];

export function createSeededRng(seed = 123456789) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle(arr, rng = Math.random) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function pipWeight(num) {
  return num ? PIP_WEIGHTS[num] || 0 : 0;
}

export function hexNeighbors(q, r) {
  return AXIAL_DIRS.map(([dq, dr]) => [q + dq, r + dr]);
}

function axialToPixel(q, r, radius = HEX_RADIUS) {
  return {
    x: radius * (SQRT3 * q + (SQRT3 / 2) * r),
    y: radius * (1.5 * r),
  };
}

function hexCorners(cx, cy, radius = HEX_RADIUS) {
  const corners = [];
  for (let i = 0; i < 6; i += 1) {
    const angle = (Math.PI / 180) * (60 * i - 30);
    corners.push({
      x: cx + radius * Math.cos(angle),
      y: cy + radius * Math.sin(angle),
    });
  }
  return corners;
}

function roundKey(x, y) {
  return `${Math.round(x * 10)}_${Math.round(y * 10)}`;
}

function buildCoords() {
  const coords = [];
  for (let r = -2; r <= 2; r += 1) {
    for (let q = -2; q <= 2; q += 1) {
      if (Math.abs(q + r) <= 2) {
        coords.push({ q, r });
      }
    }
  }
  return coords;
}

function hasAdjacentRedNumbers(hexes, numbers) {
  for (let i = 0; i < hexes.length; i += 1) {
    const n1 = numbers[i];
    if (n1 !== 6 && n1 !== 8) continue;
    for (const nbId of hexes[i].neighbors) {
      const n2 = numbers[nbId];
      if (n2 === 6 || n2 === 8) return true;
    }
  }
  return false;
}

function orderCoastalEdgesClockwise(edges, vertices) {
  const coastal = edges.filter((e) => e.isCoastal);
  const scored = coastal.map((edge) => {
    const vA = vertices[edge.vertices[0]];
    const vB = vertices[edge.vertices[1]];
    const mx = (vA.x + vB.x) / 2;
    const my = (vA.y + vB.y) / 2;
    // Clockwise from top (-pi/2)
    let angle = Math.atan2(my, mx) + Math.PI / 2;
    if (angle < 0) angle += Math.PI * 2;
    return { edge, angle };
  });
  scored.sort((a, b) => a.angle - b.angle);
  return scored.map((item) => item.edge);
}

export function generateBoard({ layout = 'balanced', rng = Math.random } = {}) {
  const coords = buildCoords();
  const coordMap = new Map();
  const hexes = coords.map((c, id) => {
    const { x, y } = axialToPixel(c.q, c.r, HEX_RADIUS);
    coordMap.set(`${c.q},${c.r}`, id);
    return {
      id,
      q: c.q,
      r: c.r,
      x,
      y,
      terrain: 'desert',
      number: null,
      vertices: [],
      edges: [],
      neighbors: [],
      corners: hexCorners(x, y, HEX_RADIUS),
    };
  });

  // Compute hex neighbor IDs
  for (const hex of hexes) {
    for (const [nq, nr] of hexNeighbors(hex.q, hex.r)) {
      const nbId = coordMap.get(`${nq},${nr}`);
      if (nbId !== undefined) hex.neighbors.push(nbId);
    }
  }

  // Deduplicate vertices (54) and edges (72)
  const vertices = [];
  const vertexByKey = new Map();
  const edges = [];
  const edgeByKey = new Map();

  for (const hex of hexes) {
    const vIds = [];
    for (const corner of hex.corners) {
      const key = roundKey(corner.x, corner.y);
      let vId = vertexByKey.get(key);
      if (vId === undefined) {
        vId = vertices.length;
        vertexByKey.set(key, vId);
        vertices.push({
          id: vId,
          x: corner.x,
          y: corner.y,
          hexes: [],
          edges: [],
          neighbors: [],
          port: null,
        });
      }
      if (!vertices[vId].hexes.includes(hex.id)) {
        vertices[vId].hexes.push(hex.id);
      }
      vIds.push(vId);
    }
    hex.vertices = vIds;

    for (let i = 0; i < 6; i += 1) {
      const a = vIds[i];
      const b = vIds[(i + 1) % 6];
      const low = Math.min(a, b);
      const high = Math.max(a, b);
      const eKey = `${low}-${high}`;
      let eId = edgeByKey.get(eKey);
      if (eId === undefined) {
        eId = edges.length;
        edgeByKey.set(eKey, eId);
        edges.push({
          id: eId,
          vertices: [low, high],
          hexes: [],
          isCoastal: false,
        });
        vertices[low].edges.push(eId);
        vertices[high].edges.push(eId);
        vertices[low].neighbors.push(high);
        vertices[high].neighbors.push(low);
      }
      if (!edges[eId].hexes.includes(hex.id)) {
        edges[eId].hexes.push(hex.id);
      }
      hex.edges.push(eId);
    }
  }

  for (const edge of edges) {
    edge.isCoastal = edge.hexes.length === 1;
  }

  // Assign terrains and numbers
  if (layout === 'classic') {
    for (let i = 0; i < hexes.length; i += 1) {
      hexes[i].terrain = CLASSIC_LAYOUT[i].terrain;
      hexes[i].number = CLASSIC_LAYOUT[i].number;
    }
  } else {
    const terrainPool = [];
    for (const [terrain, count] of Object.entries(TILE_COUNTS)) {
      for (let i = 0; i < count; i += 1) terrainPool.push(terrain);
    }
    const shuffledTerrains = shuffle(terrainPool, rng);
    for (let i = 0; i < hexes.length; i += 1) {
      hexes[i].terrain = shuffledTerrains[i];
    }

    const landIndices = hexes.filter((h) => h.terrain !== 'desert').map((h) => h.id);
    let assignedNumbers = null;
    for (let attempt = 0; attempt < 250; attempt += 1) {
      const candidate = new Array(hexes.length).fill(null);
      const shuffledNums = shuffle(NUMBER_TOKENS, rng);
      for (let i = 0; i < landIndices.length; i += 1) {
        candidate[landIndices[i]] = shuffledNums[i];
      }
      if (!hasAdjacentRedNumbers(hexes, candidate)) {
        assignedNumbers = candidate;
        break;
      }
    }
    if (!assignedNumbers) {
      // Deterministic fallback placement for 6/8 on non-adjacent land tiles
      assignedNumbers = new Array(hexes.length).fill(null);
      const reds = [6, 6, 8, 8];
      const others = shuffle(
        NUMBER_TOKENS.filter((n) => n !== 6 && n !== 8),
        rng
      );
      const chosenReds = new Set();
      for (const hId of shuffle(landIndices, rng)) {
        if (reds.length === 0) break;
        const adjRed = hexes[hId].neighbors.some((nb) => chosenReds.has(nb));
        if (!adjRed) {
          chosenReds.add(hId);
          assignedNumbers[hId] = reds.pop();
        }
      }
      let otherIdx = 0;
      for (const hId of landIndices) {
        if (assignedNumbers[hId] === null) {
          assignedNumbers[hId] = reds.length > 0 ? reds.pop() : others[otherIdx++];
        }
      }
    }
    for (let i = 0; i < hexes.length; i += 1) {
      hexes[i].number = assignedNumbers[i];
    }
  }

  // Place 9 harbors evenly around the 30 coastal edges
  const coastalOrdered = orderCoastalEdgesClockwise(edges, vertices);
  // Standard spacing pattern around 30 coastal edges: 3, 3, 4, 3, 3, 4, 3, 3, 4
  const harborIndices = [0, 3, 6, 10, 13, 16, 20, 23, 26];
  const harborTypes = layout === 'classic' ? [...HARBOR_POOL] : shuffle(HARBOR_POOL, rng);

  const harbors = harborIndices.map((edgeIdx, i) => {
    const edge = coastalOrdered[edgeIdx];
    const type = harborTypes[i];
    const vA = vertices[edge.vertices[0]];
    const vB = vertices[edge.vertices[1]];
    const mx = (vA.x + vB.x) / 2;
    const my = (vA.y + vB.y) / 2;
    const adjHex = hexes[edge.hexes[0]];
    let dx = mx - adjHex.x;
    let dy = my - adjHex.y;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len;
    dy /= len;

    const badgeDist = 42;
    const harbor = {
      id: i,
      type, // 'any' or resource string
      ratio: type === 'any' ? 3 : 2,
      edgeId: edge.id,
      vertices: [vA.id, vB.id],
      mx,
      my,
      outX: mx + dx * badgeDist,
      outY: my + dy * badgeDist,
      dirX: dx,
      dirY: dy,
    };

    vA.port = type;
    vB.port = type;
    return harbor;
  });

  const desertHex = hexes.find((h) => h.terrain === 'desert') || hexes[9];

  return {
    radius: HEX_RADIUS,
    hexes,
    vertices,
    edges,
    harbors,
    desertHexId: desertHex.id,
  };
}
