const {
  generateIsland,
  getRegionAt,
  getRegionStats,
  getWorldSnapshot
} = require('../server.js');

const SEED_COUNT = parseInt(process.argv[2] || '30', 10);

function checkConnectivity(worldMap, regionMap, ROWS, COLS) {
  let startR = -1, startC = -1;
  let rightLandTotal = 0;

  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const t = worldMap[r][c];
      if (t !== 0 && t !== 3 && t !== 5) {
        if (regionMap[r][c] === 'LEFT' && startR === -1) {
          startR = r; startC = c;
        }
        if (regionMap[r][c] === 'RIGHT') {
          rightLandTotal++;
        }
      }
    }
  }

  if (startR === -1 || rightLandTotal === 0) {
    return { connected: false, reachedRight: 0, rightLandTotal, reachedLeft: 0 };
  }

  const visited = new Uint8Array(ROWS * COLS);
  const queue = [startR * COLS + startC];
  visited[startR * COLS + startC] = 1;
  let head = 0;
  let reachedRight = 0;
  let reachedLeft = 0;
  const dirs = [-1, 0, 1, 0, 0, -1, 0, 1];

  while (head < queue.length) {
    const idx = queue[head++];
    const r = Math.floor(idx / COLS);
    const c = idx % COLS;
    const reg = regionMap[r][c];
    if (reg === 'RIGHT') reachedRight++;
    if (reg === 'LEFT') reachedLeft++;

    for (let i = 0; i < 4; i++) {
      const nr = r + dirs[i * 2];
      const nc = c + dirs[i * 2 + 1];
      if (nr >= 0 && nr < ROWS && nc >= 0 && nc < COLS) {
        const t = worldMap[nr][nc];
        if (t !== 0 && t !== 3 && t !== 5) {
          const nIdx = nr * COLS + nc;
          if (!visited[nIdx]) {
            visited[nIdx] = 1;
            queue.push(nIdx);
          }
        }
      }
    }
  }

  return {
    connected: reachedRight > 0 && reachedRight === rightLandTotal,
    reachedRight,
    rightLandTotal,
    reachedLeft
  };
}

console.log(`\n=== BANCO DE PRUEBAS MULTI-SEMILLA (${SEED_COUNT} semillas) ===\n`);

let passed = 0;
let failed = 0;
const times = [];
const leftPcts = [];
const rightPcts = [];
const bridgeCounts = [];
const bridgeSpans = [];
const golemZoneCounts = [];
const cabinsBuiltArr = [];
const cabinsAttemptedArr = [];
const dungeonsBuiltArr = [];
const dungeonsAttemptedArr = [];

for (let i = 0; i < SEED_COUNT; i++) {
  const seed = 1000 + i * 7919;
  const res = generateIsland(seed);
  const snap = getWorldSnapshot();
  const { worldMap, regionMap, state, COLS, ROWS, TILE_SIZE } = snap;
  const stats = res.regionStats;

  const leftLand = stats.LEFT.landTiles;
  const rightIslandLand = (stats.CENTER.landTiles - stats.CENTER.bridgeTiles) + stats.RIGHT.landTiles;
  const totalIslandLand = leftLand + rightIslandLand;

  const leftPct = (leftLand / totalIslandLand) * 100;
  const rightPct = (rightIslandLand / totalIslandLand) * 100;
  const conn = checkConnectivity(worldMap, regionMap, ROWS, COLS);

  const okBridges = res.bridges.length === 4;
  const okConn = conn.connected;
  const okProp = leftPct >= 20 && leftPct <= 40 && rightPct >= 60 && rightPct <= 80;

  if (okBridges && okConn && okProp) {
    passed++;
  } else {
    failed++;
    console.log(`[FAIL] Seed ${seed}: bridges=${res.bridges.length}, connected=${conn.connected} (${conn.reachedRight}/${conn.rightLandTotal}), LEFT=${leftPct.toFixed(1)}%, RIGHT=${rightPct.toFixed(1)}%`);
  }

  times.push(res.timings.totalMs);
  leftPcts.push(leftPct);
  rightPcts.push(rightPct);
  bridgeCounts.push(res.bridges.length);
  for (const b of res.bridges) bridgeSpans.push(b.span * TILE_SIZE);
  golemZoneCounts.push(res.golemZones.length);
  cabinsBuiltArr.push(res.structureCounts.cabinsBuilt);
  cabinsAttemptedArr.push(res.structureCounts.cabinsAttempted);
  dungeonsBuiltArr.push(res.structureCounts.dungeonsBuilt);
  dungeonsAttemptedArr.push(res.structureCounts.dungeonsAttempted);

  if (i < 5) {
    const spansPx = res.bridges.map(b => `${b.span * TILE_SIZE}px`).join(', ');
    console.log(`Seed ${seed}: ${res.timings.totalMs.toFixed(1)}ms | LEFT=${leftPct.toFixed(1)}% | RIGHT=${rightPct.toFixed(1)}% | Puentes=${res.bridges.length} [${spansPx}] | Zonas=${res.golemZones.length} | Conectado=${conn.connected}`);
  }
}

const avg = arr => arr.reduce((a, b) => a + b, 0) / arr.length;
const min = arr => Math.min(...arr);
const max = arr => Math.max(...arr);

console.log(`\n--- RESUMEN (${SEED_COUNT} semillas) ---`);
console.log(`Aprobadas: ${passed}/${SEED_COUNT} | Fallidas: ${failed}`);
console.log(`Proporción tierra LEFT:  avg=${avg(leftPcts).toFixed(1)}% (min=${min(leftPcts).toFixed(1)}%, max=${max(leftPcts).toFixed(1)}%)`);
console.log(`Proporción tierra RIGHT: avg=${avg(rightPcts).toFixed(1)}% (min=${min(rightPcts).toFixed(1)}%, max=${max(rightPcts).toFixed(1)}%)`);
console.log(`Puentes por mapa:        min=${min(bridgeCounts)}, max=${max(bridgeCounts)}`);
console.log(`Largo de puentes (agua): avg=${avg(bridgeSpans).toFixed(0)}px (min=${min(bridgeSpans)}px, max=${max(bridgeSpans)}px)`);
console.log(`Zonas (cabañas+dungeons):avg=${avg(golemZoneCounts).toFixed(1)} (min=${min(golemZoneCounts)}, max=${max(golemZoneCounts)})`);
console.log(`Cabañas construidas:     avg=${avg(cabinsBuiltArr).toFixed(1)}/30 (min=${min(cabinsBuiltArr)}, max=${max(cabinsBuiltArr)}) | Intentos avg=${avg(cabinsAttemptedArr).toFixed(1)} | Fallidas avg=${(30 - avg(cabinsBuiltArr)).toFixed(1)}`);
console.log(`Dungeons construidos:    avg=${avg(dungeonsBuiltArr).toFixed(1)}/8 (min=${min(dungeonsBuiltArr)}, max=${max(dungeonsBuiltArr)}) | Intentos avg=${avg(dungeonsAttemptedArr).toFixed(1)} | Fallidas avg=${(8 - avg(dungeonsBuiltArr)).toFixed(1)}`);
console.log(`Tiempo generación:       avg=${avg(times).toFixed(1)}ms (min=${min(times).toFixed(1)}ms, max=${max(times).toFixed(1)}ms)\n`);

process.exit(failed > 0 ? 1 : 0);
