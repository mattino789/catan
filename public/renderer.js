const SVG_NS = 'http://www.w3.org/2000/svg';

const TERRAIN_COLORS = {
  wood: { top: '#3c7a49', bot: '#24522f', stroke: '#1d4025' },
  brick: { top: '#c66843', bot: '#984426', stroke: '#6f2e17' },
  sheep: { top: '#8cc051', bot: '#659432', stroke: '#4b6e22' },
  wheat: { top: '#e6b842', bot: '#c18e1f', stroke: '#8f6610' },
  ore: { top: '#7f8a94', bot: '#535c65', stroke: '#3a4148' },
  desert: { top: '#e4cca0', bot: '#c3a46e', stroke: '#9b7e4c' },
};

function el(tag, attrs = {}, parent = null) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== null && v !== undefined) {
      node.setAttribute(k, String(v));
    }
  }
  if (parent) parent.appendChild(node);
  return node;
}

export function createResourceIconSvg(resource, size = 18) {
  const svg = el('svg', {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    class: `res-svg res-svg-${resource}`,
    'aria-hidden': 'true',
  });

  if (resource === 'wood') {
    el('path', { d: 'M12 2L6 11h3.5L5 17h5.5v5h3v-5H19l-4.5-6H18L12 2z', fill: '#2c6b3a' }, svg);
    el('path', { d: 'M12 2L6 11h6V2z', fill: '#479455', opacity: '0.55' }, svg);
  } else if (resource === 'brick') {
    el('rect', { x: 2, y: 5, width: 9.5, height: 6, rx: 1, fill: '#b84b2a' }, svg);
    el('rect', { x: 12.5, y: 5, width: 9.5, height: 6, rx: 1, fill: '#c95c39' }, svg);
    el('rect', { x: 6.5, y: 12.5, width: 11, height: 6.5, rx: 1, fill: '#9f3e20' }, svg);
    el('rect', { x: 2, y: 12.5, width: 3.5, height: 6.5, rx: 0.8, fill: '#c95c39' }, svg);
    el('rect', { x: 18.5, y: 12.5, width: 3.5, height: 6.5, rx: 0.8, fill: '#b84b2a' }, svg);
  } else if (resource === 'sheep') {
    el('circle', { cx: 8.5, cy: 12, r: 4.5, fill: '#f8f5ef', stroke: '#7a8a68', 'stroke-width': 1 }, svg);
    el('circle', { cx: 13.5, cy: 10.5, r: 5, fill: '#fcfaf6', stroke: '#7a8a68', 'stroke-width': 1 }, svg);
    el('circle', { cx: 17, cy: 13.5, r: 3.5, fill: '#f3eee4', stroke: '#7a8a68', 'stroke-width': 1 }, svg);
    el('circle', { cx: 6.2, cy: 11.5, r: 2.3, fill: '#3d3935' }, svg);
    el('rect', { x: 8, y: 16, width: 2, height: 4.5, rx: 0.8, fill: '#4b453e' }, svg);
    el('rect', { x: 14, y: 16, width: 2, height: 4.5, rx: 0.8, fill: '#4b453e' }, svg);
  } else if (resource === 'wheat') {
    el('path', { d: 'M12 21V5', stroke: '#8f6210', 'stroke-width': 1.8, 'stroke-linecap': 'round' }, svg);
    for (const [cx, cy, rot] of [
      [9.5, 16, -28],
      [14.5, 16, 28],
      [9.2, 11.8, -28],
      [14.8, 11.8, 28],
      [9.5, 7.8, -24],
      [14.5, 7.8, 24],
      [12, 4.8, 0],
    ]) {
      el(
        'ellipse',
        {
          cx,
          cy,
          rx: 2,
          ry: 3.1,
          fill: '#e8b32b',
          stroke: '#9b6b0f',
          'stroke-width': 0.7,
          transform: `rotate(${rot} ${cx} ${cy})`,
        },
        svg
      );
    }
  } else if (resource === 'ore') {
    el('polygon', { points: '3,19 10,6 15,14 18,9 21,19', fill: '#5f6973', stroke: '#343b42', 'stroke-width': 1 }, svg);
    el('polygon', { points: '10,6 13,11 10,10.2 7.5,11.4', fill: '#dce4eb' }, svg);
    el('polygon', { points: '18,9 19.6,13.5 17.8,12.5 16.4,13.4', fill: '#cfd9e2' }, svg);
  } else if (resource === 'any') {
    el('text', {
      x: 12,
      y: 16.5,
      'text-anchor': 'middle',
      'font-size': 13,
      'font-weight': 700,
      fill: '#233b4d',
    }, svg).textContent = '?';
  } else if (resource === 'dev') {
    el('rect', {
      x: 4,
      y: 2.5,
      width: 16,
      height: 19,
      rx: 2.5,
      fill: '#59446e',
      stroke: '#36254a',
      'stroke-width': 1.2,
    }, svg);
    el('polygon', {
      points: '12,6.5 13.5,10.2 17.5,10.5 14.4,13 15.4,16.8 12,14.7 8.6,16.8 9.6,13 6.5,10.5 10.5,10.2',
      fill: '#f4d37a',
    }, svg);
  }
  return svg;
}

function addTerrainMotif(parent, hex) {
  const g = el('g', {
    transform: `translate(${hex.x.toFixed(1)} ${hex.y.toFixed(1)})`,
    class: 'terrain-motif',
    'pointer-events': 'none',
  }, parent);

  if (hex.terrain === 'wood') {
    const trees = [
      [-22, -18, 0.9],
      [20, -20, 0.85],
      [-26, 8, 0.78],
      [24, 12, 0.82],
      [0, -32, 0.75],
    ];
    for (const [tx, ty, s] of trees) {
      const tg = el('g', { transform: `translate(${tx} ${ty}) scale(${s})` }, g);
      el('rect', { x: -2, y: 6, width: 4, height: 7, fill: '#4b311d' }, tg);
      el('polygon', { points: '0,-14 -10,0 10,0', fill: '#1e4a29' }, tg);
      el('polygon', { points: '0,-8 -12,8 12,8', fill: '#2a6237' }, tg);
      el('polygon', { points: '0,-14 -10,0 0,0', fill: '#3f844e', opacity: '0.45' }, tg);
    }
  } else if (hex.terrain === 'brick') {
    el('path', { d: 'M-36,18 Q-14,-28 14,18 Z', fill: '#9f4627', opacity: '0.55' }, g);
    el('path', { d: 'M-8,22 Q16,-24 38,22 Z', fill: '#b35532', opacity: '0.6' }, g);
    for (const [bx, by] of [
      [-24, -18],
      [-11, -18],
      [-17, -10],
      [14, -22],
      [27, -22],
      [20, -14],
    ]) {
      el('rect', { x: bx, y: by, width: 11, height: 6, rx: 1, fill: '#7f331a', opacity: '0.72' }, g);
    }
  } else if (hex.terrain === 'sheep') {
    el('ellipse', { cx: -18, cy: -22, rx: 22, ry: 12, fill: '#79ab42', opacity: '0.45' }, g);
    el('ellipse', { cx: 20, cy: 18, rx: 20, ry: 11, fill: '#6c9c39', opacity: '0.4' }, g);
    const sheepPos = [
      [-20, -14, 0.72],
      [22, -14, 0.65],
      [0, 30, 0.68],
    ];
    for (const [sx, sy, s] of sheepPos) {
      const sg = el('g', { transform: `translate(${sx} ${sy}) scale(${s})` }, g);
      el('circle', { cx: -4, cy: 0, r: 5, fill: '#f8f5ef' }, sg);
      el('circle', { cx: 2, cy: -1, r: 5.5, fill: '#ffffff' }, sg);
      el('circle', { cx: 7, cy: 1, r: 4, fill: '#f1ebe0' }, sg);
      el('circle', { cx: -7, cy: -1, r: 2.8, fill: '#3d3732' }, sg);
    }
  } else if (hex.terrain === 'wheat') {
    for (let i = -30; i <= 30; i += 10) {
      el('line', {
        x1: i,
        y1: -26,
        x2: i + 3,
        y2: -4,
        stroke: '#9b7013',
        'stroke-width': 1.4,
        opacity: '0.55',
      }, g);
      el('line', {
        x1: i - 2,
        y1: 24,
        x2: i + 1,
        y2: 42,
        stroke: '#9b7013',
        'stroke-width': 1.3,
        opacity: '0.45',
      }, g);
    }
    el('circle', { cx: -22, cy: -22, r: 3.5, fill: '#ffe594', opacity: '0.65' }, g);
    el('circle', { cx: 24, cy: -20, r: 3.2, fill: '#ffe594', opacity: '0.6' }, g);
  } else if (hex.terrain === 'ore') {
    el('polygon', { points: '-36,20 -16,-24 4,20', fill: '#57616a', opacity: '0.7' }, g);
    el('polygon', { points: '-16,-24 -8,-6 -16,-9 -24,-5', fill: '#e1e8ee', opacity: '0.85' }, g);
    el('polygon', { points: '-4,22 18,-28 38,22', fill: '#4b545d', opacity: '0.8' }, g);
    el('polygon', { points: '18,-28 27,-7 18,-10 9,-6', fill: '#ecf1f5', opacity: '0.9' }, g);
  } else if (hex.terrain === 'desert') {
    el('path', { d: 'M-36,12 Q-12,-4 12,10 T40,6', fill: 'none', stroke: '#b38f58', 'stroke-width': 2.2, opacity: '0.65' }, g);
    el('path', { d: 'M-30,26 Q0,10 30,24', fill: 'none', stroke: '#a9844e', 'stroke-width': 2, opacity: '0.55' }, g);
    el('path', { d: 'M-24,-18 v14 M-24,-12 h-4 v-5 M-24,-10 h4 v-4', fill: 'none', stroke: '#557d42', 'stroke-width': 2.4, 'stroke-linecap': 'round' }, g);
    el('circle', { cx: 22, cy: -22, r: 6, fill: '#f6df9e', opacity: '0.5' }, g);
  }
}

function buildDefs(svg) {
  const defs = el('defs', {}, svg);

  const seaGrad = el('radialGradient', { id: 'sea-grad', cx: '50%', cy: '48%', r: '62%' }, defs);
  el('stop', { offset: '0%', 'stop-color': '#216080' }, seaGrad);
  el('stop', { offset: '62%', 'stop-color': '#16435c' }, seaGrad);
  el('stop', { offset: '100%', 'stop-color': '#0e2d40' }, seaGrad);

  for (const [terrain, cols] of Object.entries(TERRAIN_COLORS)) {
    const grad = el('linearGradient', { id: `grad-${terrain}`, x1: '0%', y1: '0%', x2: '100%', y2: '100%' }, defs);
    el('stop', { offset: '0%', 'stop-color': cols.top }, grad);
    el('stop', { offset: '100%', 'stop-color': cols.bot }, grad);
  }

  const shadow = el('filter', { id: 'piece-shadow', x: '-30%', y: '-30%', width: '160%', height: '160%' }, defs);
  el('feDropShadow', { dx: 0, dy: 2, stdDeviation: 2, 'flood-color': '#0a1820', 'flood-opacity': '0.45' }, shadow);
}

function drawSettlement(parent, x, y, color) {
  const g = el('g', { transform: `translate(${x.toFixed(1)} ${y.toFixed(1)})`, filter: 'url(#piece-shadow)', class: 'building-piece' }, parent);
  el('polygon', {
    points: '-9,9 -9,-2 0,-11 9,-2 9,9',
    fill: color.fill,
    stroke: color.stroke,
    'stroke-width': 2.1,
    'stroke-linejoin': 'round',
  }, g);
  el('polygon', {
    points: '-9,-2 0,-11 0,9 -9,9',
    fill: '#ffffff',
    opacity: '0.18',
  }, g);
}

function drawCity(parent, x, y, color) {
  const g = el('g', { transform: `translate(${x.toFixed(1)} ${y.toFixed(1)})`, filter: 'url(#piece-shadow)', class: 'building-piece' }, parent);
  el('polygon', {
    points: '-13,10 -13,-1 -4,-1 -4,-13 3,-17 10,-13 10,-1 13,-1 13,10',
    fill: color.fill,
    stroke: color.stroke,
    'stroke-width': 2.2,
    'stroke-linejoin': 'round',
  }, g);
  el('rect', { x: -8, y: 2, width: 4, height: 4, rx: 0.6, fill: color.light, opacity: '0.85' }, g);
  el('rect', { x: 2, y: -9, width: 4, height: 5, rx: 0.6, fill: color.light, opacity: '0.85' }, g);
}

function drawRobber(parent, x, y) {
  const g = el('g', { transform: `translate(${x.toFixed(1)} ${y.toFixed(1)})`, filter: 'url(#piece-shadow)', class: 'robber-pawn' }, parent);
  el('ellipse', { cx: 0, cy: 13, rx: 11, ry: 4.5, fill: '#0b1014', opacity: '0.45' }, g);
  el('path', {
    d: 'M-9,12 C-9,2 -5,-4 -3,-7 C-5,-9 -6,-12 -5,-15 C-4,-19 4,-19 5,-15 C6,-12 5,-9 3,-7 C5,-4 9,2 9,12 Z',
    fill: '#23282d',
    stroke: '#f0e7d6',
    'stroke-width': 1.4,
  }, g);
  el('path', { d: 'M-2,-13 C-1,-15 1,-15 2,-13', fill: 'none', stroke: '#8f9aa3', 'stroke-width': 1.2 }, g);
}

export class BoardRenderer {
  constructor(svgEl, callbacks = {}) {
    this.svg = svgEl;
    this.callbacks = callbacks;
    this.hexLayer = null;
    this.popupLayer = null;
    this.lastState = null;
    this.buildShell();
  }

  buildShell() {
    this.svg.setAttribute('viewBox', '-390 -365 780 730');
    this.svg.setAttribute('role', 'img');
    this.svg.setAttribute('aria-label', 'Catan board');
    this.svg.innerHTML = '';
    buildDefs(this.svg);

    // Ocean backdrop & subtle compass rings
    el('rect', { x: -390, y: -365, width: 780, height: 730, fill: 'url(#sea-grad)' }, this.svg);
    el('circle', { cx: 0, cy: 0, r: 325, fill: 'none', stroke: '#6cb3d4', 'stroke-width': 1, opacity: '0.16', 'stroke-dasharray': '5 8' }, this.svg);
    el('circle', { cx: 0, cy: 0, r: 300, fill: 'none', stroke: '#d8c5a0', 'stroke-width': 2.2, opacity: '0.2' }, this.svg);

    this.harborLayer = el('g', { id: 'layer-harbors' }, this.svg);
    this.hexLayer = el('g', { id: 'layer-hexes' }, this.svg);
    this.coastRing = el('g', { id: 'layer-coast' }, this.svg);
    this.tokenLayer = el('g', { id: 'layer-tokens' }, this.svg);
    this.roadLayer = el('g', { id: 'layer-roads' }, this.svg);
    this.buildingLayer = el('g', { id: 'layer-buildings' }, this.svg);
    this.robberLayer = el('g', { id: 'layer-robber' }, this.svg);
    this.targetLayer = el('g', { id: 'layer-targets' }, this.svg);
    this.popupLayer = el('g', { id: 'layer-popups', 'pointer-events': 'none' }, this.svg);
  }

  render(state, interactive = {}) {
    this.lastState = state;
    const { board } = state;

    this.harborLayer.innerHTML = '';
    this.hexLayer.innerHTML = '';
    this.coastRing.innerHTML = '';
    this.tokenLayer.innerHTML = '';
    this.roadLayer.innerHTML = '';
    this.buildingLayer.innerHTML = '';
    this.robberLayer.innerHTML = '';
    this.targetLayer.innerHTML = '';

    // 1. Coastal warm sand rim beneath outer island edges
    for (const hex of board.hexes) {
      const pts = hex.corners.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
      el('polygon', {
        points: pts,
        fill: '#e3d0a8',
        stroke: '#e3d0a8',
        'stroke-width': 13,
        'stroke-linejoin': 'round',
      }, this.coastRing);
    }

    // 2. Harbors (piers + maritime badges)
    for (const harbor of board.harbors) {
      const vA = board.vertices[harbor.vertices[0]];
      const vB = board.vertices[harbor.vertices[1]];
      el('line', {
        x1: vA.x.toFixed(1),
        y1: vA.y.toFixed(1),
        x2: harbor.outX.toFixed(1),
        y2: harbor.outY.toFixed(1),
        stroke: '#b9935f',
        'stroke-width': 4,
        'stroke-linecap': 'round',
      }, this.harborLayer);
      el('line', {
        x1: vB.x.toFixed(1),
        y1: vB.y.toFixed(1),
        x2: harbor.outX.toFixed(1),
        y2: harbor.outY.toFixed(1),
        stroke: '#b9935f',
        'stroke-width': 4,
        'stroke-linecap': 'round',
      }, this.harborLayer);

      const hg = el('g', { transform: `translate(${harbor.outX.toFixed(1)} ${harbor.outY.toFixed(1)})` }, this.harborLayer);
      el('circle', {
        cx: 0,
        cy: 0,
        r: 18,
        fill: '#f7f0e2',
        stroke: '#6b472a',
        'stroke-width': 2,
        filter: 'url(#piece-shadow)',
      }, hg);

      if (harbor.type === 'any') {
        el('text', {
          x: 0,
          y: 4.5,
          'text-anchor': 'middle',
          class: 'harbor-text',
        }, hg).textContent = '3:1';
      } else {
        const icon = createResourceIconSvg(harbor.type, 16);
        icon.setAttribute('x', -8);
        icon.setAttribute('y', -13);
        hg.appendChild(icon);
        el('text', {
          x: 0,
          y: 12,
          'text-anchor': 'middle',
          class: 'harbor-ratio-small',
        }, hg).textContent = '2:1';
      }
    }

    // 3. Terrain Hexes
    for (const hex of board.hexes) {
      const pts = hex.corners.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
      const cols = TERRAIN_COLORS[hex.terrain] || TERRAIN_COLORS.desert;
      const g = el('g', { class: 'hex-group', 'data-hex-id': hex.id }, this.hexLayer);
      el('polygon', {
        points: pts,
        fill: `url(#grad-${hex.terrain})`,
        stroke: cols.stroke,
        'stroke-width': 2.2,
        'stroke-linejoin': 'round',
      }, g);
      addTerrainMotif(g, hex);
    }

    // Move coast rim behind hexes by putting it inside harborLayer order properly
    this.svg.insertBefore(this.coastRing, this.hexLayer);

    // 4. Number Tokens (with distance from 7 in parentheses, e.g. 6 (1), 10 (3))
    const pipMap = { 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, 8: 5, 9: 4, 10: 3, 11: 2, 12: 1 };
    for (const hex of board.hexes) {
      if (hex.number === null) continue;
      const isRobber = hex.id === state.robberHex;
      const isRed = hex.number === 6 || hex.number === 8;
      const distFrom7 = Math.abs(7 - hex.number);
      const tg = el('g', {
        transform: `translate(${hex.x.toFixed(1)} ${hex.y.toFixed(1)})`,
        class: isRobber ? 'number-token dimmed' : 'number-token',
      }, this.tokenLayer);
      el('rect', {
        x: -27,
        y: -16,
        width: 54,
        height: 32,
        rx: 16,
        fill: '#f7efde',
        stroke: '#7e623f',
        'stroke-width': 1.8,
        filter: 'url(#piece-shadow)',
      }, tg);
      const numText = el('text', {
        x: 0,
        y: 3.5,
        'text-anchor': 'middle',
        class: isRed ? 'token-num hot' : 'token-num',
      }, tg);
      numText.textContent = String(hex.number);
      el('tspan', {
        class: 'token-dist',
        dx: 2.5,
      }, numText).textContent = `(${distFrom7})`;

      const pips = pipMap[hex.number] || 0;
      const startX = -((pips - 1) * 4.4) / 2;
      for (let i = 0; i < pips; i += 1) {
        el('circle', {
          cx: (startX + i * 4.4).toFixed(1),
          cy: 10.5,
          r: 1.5,
          fill: isRed ? '#b62b23' : '#4a3d2d',
        }, tg);
      }
    }

    // 5. Roads
    for (const [eIdStr, ownerId] of Object.entries(state.roads)) {
      const edge = board.edges[Number(eIdStr)];
      const vA = board.vertices[edge.vertices[0]];
      const vB = board.vertices[edge.vertices[1]];
      const color = state.players[ownerId].color;
      el('line', {
        x1: vA.x.toFixed(1),
        y1: vA.y.toFixed(1),
        x2: vB.x.toFixed(1),
        y2: vB.y.toFixed(1),
        stroke: color.stroke,
        'stroke-width': 10.5,
        'stroke-linecap': 'round',
        filter: 'url(#piece-shadow)',
      }, this.roadLayer);
      el('line', {
        x1: vA.x.toFixed(1),
        y1: vA.y.toFixed(1),
        x2: vB.x.toFixed(1),
        y2: vB.y.toFixed(1),
        stroke: color.fill,
        'stroke-width': 6.5,
        'stroke-linecap': 'round',
      }, this.roadLayer);
    }

    // 6. Buildings
    for (const [vIdStr, b] of Object.entries(state.buildings)) {
      const v = board.vertices[Number(vIdStr)];
      const color = state.players[b.playerId].color;
      if (b.type === 'city') {
        drawCity(this.buildingLayer, v.x, v.y, color);
      } else {
        drawSettlement(this.buildingLayer, v.x, v.y, color);
      }
    }

    // 7. Robber
    const rHex = board.hexes[state.robberHex];
    if (rHex) {
      drawRobber(this.robberLayer, rHex.x + 2, rHex.y - 2);
    }

    // 8. Interactive targets
    if (interactive.hexIds?.length) {
      for (const hId of interactive.hexIds) {
        const hex = board.hexes[hId];
        const pts = hex.corners.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
        const poly = el('polygon', {
          points: pts,
          class: 'target-hex',
          'data-hex-id': hId,
        }, this.targetLayer);
        poly.addEventListener('click', () => this.callbacks.onHexClick?.(hId));
      }
    }

    if (interactive.edgeIds?.length) {
      for (const eId of interactive.edgeIds) {
        const edge = board.edges[eId];
        const vA = board.vertices[edge.vertices[0]];
        const vB = board.vertices[edge.vertices[1]];
        const g = el('g', { class: 'target-edge-group', 'data-edge-id': eId }, this.targetLayer);
        const mx = (vA.x + vB.x) / 2;
        const my = (vA.y + vB.y) / 2;
        const len = Math.hypot(vB.x - vA.x, vB.y - vA.y);
        const deg = (Math.atan2(vB.y - vA.y, vB.x - vA.x) * 180) / Math.PI;
        el('rect', {
          x: (-len / 2).toFixed(1),
          y: -11,
          width: len.toFixed(1),
          height: 22,
          rx: 6,
          transform: `translate(${mx.toFixed(1)} ${my.toFixed(1)}) rotate(${deg.toFixed(1)})`,
          class: 'target-edge-hit',
        }, g);
        el('line', {
          x1: vA.x.toFixed(1),
          y1: vA.y.toFixed(1),
          x2: vB.x.toFixed(1),
          y2: vB.y.toFixed(1),
          class: 'target-edge-vis',
        }, g);
        g.addEventListener('click', () => this.callbacks.onEdgeClick?.(eId));
      }
    }

    if (interactive.vertexIds?.length) {
      const mode = interactive.vertexMode || 'settlement';
      for (const vId of interactive.vertexIds) {
        const v = board.vertices[vId];
        const circle = el('circle', {
          cx: v.x.toFixed(1),
          cy: v.y.toFixed(1),
          r: mode === 'city' ? 16 : 11,
          class: `target-vertex ${mode}`,
          'data-vertex-id': vId,
        }, this.targetLayer);
        circle.addEventListener('click', () => this.callbacks.onVertexClick?.(vId));
      }
    }
  }

  triggerHexPulse(hexIds = []) {
    for (const hId of hexIds) {
      const g = this.hexLayer.querySelector(`[data-hex-id="${hId}"]`);
      if (!g) continue;
      g.classList.remove('hex-pulse');
      // Force reflow for re-trigger
      void g.getBoundingClientRect();
      g.classList.add('hex-pulse');
      setTimeout(() => g.classList.remove('hex-pulse'), 950);
    }
  }

  spawnResourcePopups(events = []) {
    if (!this.lastState) return;
    const { board } = this.lastState;
    for (const ev of events) {
      if (ev.type !== 'production') continue;
      const v = board.vertices[ev.vertexId];
      if (!v) continue;
      const g = el('g', {
        transform: `translate(${v.x.toFixed(1)} ${(v.y - 16).toFixed(1)})`,
        class: 'res-popup',
      }, this.popupLayer);
      el('rect', {
        x: -17,
        y: -11,
        width: 34,
        height: 20,
        rx: 10,
        fill: '#fdf7ea',
        stroke: '#6b472a',
        'stroke-width': 1.4,
      }, g);
      const txt = el('text', {
        x: -7,
        y: 3,
        'text-anchor': 'middle',
        class: 'res-popup-text',
      }, g);
      txt.textContent = `+${ev.amount}`;
      const icon = createResourceIconSvg(ev.resource, 13);
      icon.setAttribute('x', 1);
      icon.setAttribute('y', -7.5);
      g.appendChild(icon);

      setTimeout(() => g.remove(), 1400);
    }
  }
}
