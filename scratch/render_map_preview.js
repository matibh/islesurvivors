const fs = require('fs');
const zlib = require('zlib');
const path = require('path');
const { generateIsland, getWorldSnapshot } = require('../server.js');

// Minimal pure-Node PNG encoder (RGBA)
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  const crc = crc32(Buffer.concat([typeBuf, data]));
  crcBuf.writeUInt32BE(crc, 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * 4);
    raw[rowStart] = 0; // filter None
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

// 1. Run 10 seeds for detailed timing & structure breakdown
const N = 10;
const sums = { total: 0, terrain: 0, flood: 0, bridges: 0, structures: 0, astar: 0, resources: 0 };
let sumCabins = 0, sumDungeons = 0;
let sumLeft = 0, sumCenterLand = 0, sumRight = 0;

for (let i = 0; i < N; i++) {
  const seed = 1000 + i * 7919;
  const res = generateIsland(seed);
  const t = res.timings;
  sums.total += t.totalMs;
  sums.terrain += t.terrainMs;
  sums.flood += t.floodMs;
  sums.bridges += t.bridgesMs;
  sums.structures += t.structuresMs;
  sums.astar += t.astarMs;
  sums.resources += t.resourcesMs;
  sumCabins += res.structureCounts.cabinsBuilt;
  sumDungeons += res.structureCounts.dungeonsBuilt;

  const st = res.regionStats;
  const cLand = st.CENTER.landTiles - st.CENTER.bridgeTiles;
  const tot = st.LEFT.landTiles + cLand + st.RIGHT.landTiles;
  sumLeft += (st.LEFT.landTiles / tot) * 100;
  sumCenterLand += (cLand / tot) * 100;
  sumRight += (st.RIGHT.landTiles / tot) * 100;
}

console.log('\n=== DESGLOSE DE RENDIMIENTO (promedio 10 semillas) ===');
console.log(`Total:       ${(sums.total / N).toFixed(1)} ms`);
console.log(`- Terreno:   ${(sums.terrain / N).toFixed(1)} ms`);
console.log(`- FloodFill: ${(sums.flood / N).toFixed(1)} ms`);
console.log(`- Puentes:   ${(sums.bridges / N).toFixed(1)} ms`);
console.log(`- Estruct.:  ${(sums.structures / N).toFixed(1)} ms`);
console.log(`- A* Caminos:${(sums.astar / N).toFixed(1)} ms`);
console.log(`- Recursos:  ${(sums.resources / N).toFixed(1)} ms`);

console.log('\n=== ESTRUCTURAS Y REGIONES (promedio 10 semillas) ===');
console.log(`Cabañas construidas:       ${(sumCabins / N).toFixed(1)} / 30 intentadas`);
console.log(`Mini-dungeons construidos: ${(sumDungeons / N).toFixed(1)} / 8 intentados`);
console.log(`Tierra LEFT:               ${(sumLeft / N).toFixed(1)}%`);
console.log(`Tierra CENTER (frontera):  ${(sumCenterLand / N).toFixed(1)}%`);
console.log(`Tierra RIGHT (avanzada):   ${(sumRight / N).toFixed(1)}%`);

// 2. Render Seed 1000 to PNG (4x scale = 1400x900)
const previewRes = generateIsland(1000);
const { worldMap, regionMap, COLS, ROWS, TILE_SIZE } = getWorldSnapshot();
const SCALE = 4;
const W = COLS * SCALE;
const H = ROWS * SCALE;
const rgba = Buffer.alloc(W * H * 4);

function setPixel(px, py, r, g, b) {
  if (px < 0 || px >= W || py < 0 || py >= H) return;
  const idx = (py * W + px) * 4;
  rgba[idx] = r; rgba[idx + 1] = g; rgba[idx + 2] = b; rgba[idx + 3] = 255;
}

for (let r = 0; r < ROWS; r++) {
  for (let c = 0; c < COLS; c++) {
    const t = worldMap[r][c];
    const reg = regionMap[r][c];
    let col = [13, 44, 76]; // 0: agua

    if (t === 1) { // Pasto por región
      if (reg === 'LEFT') col = [52, 168, 83];        // Verde claro (inicial)
      else if (reg === 'CENTER') col = [217, 155, 38]; // Ámbar/dorado (frontera)
      else col = [24, 106, 59];                        // Verde oscuro (avanzada)
    } else if (t === 2) { // Arena por región
      if (reg === 'LEFT') col = [235, 215, 130];
      else if (reg === 'CENTER') col = [245, 185, 85];
      else col = [195, 175, 100];
    } else if (t === 4) { // Puente
      col = [180, 83, 9];
    } else if (t === 6) { // Piso estructura
      col = [220, 38, 38]; // Rojo para que resalten cabañas/dungeons
    } else if (t === 7) { // Camino polvo
      col = [212, 180, 131];
    }

    for (let sy = 0; sy < SCALE; sy++) {
      for (let sx = 0; sx < SCALE; sx++) {
        // Borde superior/inferior en puentes para ver el ancho
        if (t === 4 && (sy === 0 || sy === SCALE - 1) && (worldMap[r - 1]?.[c] !== 4 || worldMap[r + 1]?.[c] !== 4)) {
          setPixel(c * SCALE + sx, r * SCALE + sy, 253, 224, 71);
        } else {
          setPixel(c * SCALE + sx, r * SCALE + sy, col[0], col[1], col[2]);
        }
      }
    }
  }
}

// Marcar centros de golemZones con cuadros blancos
for (const z of previewRes.golemZones) {
  const cx = Math.floor((z.x / TILE_SIZE) * SCALE);
  const cy = Math.floor((z.y / TILE_SIZE) * SCALE);
  for (let dy = -4; dy <= 4; dy++) {
    for (let dx = -4; dx <= 4; dx++) {
      if (Math.abs(dx) === 4 || Math.abs(dy) === 4) setPixel(cx + dx, cy + dy, 255, 255, 255);
    }
  }
}

const outPath = 'C:\\Users\\matia\\.gemini\\antigravity\\brain\\6ae932a8-36b7-43ad-9256-39d39715a715\\map_preview.png';
fs.writeFileSync(outPath, encodePNG(W, H, rgba));
console.log(`\nImagen guardada en: ${outPath} (${W}x${H})`);
process.exit(0);
