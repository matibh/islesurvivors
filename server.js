require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST", "DELETE"]
  }
});

// --- SUPABASE ---
const supabase = createClient(
  process.env.SUPABASE_URL || '',
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY || '',
  { auth: { persistSession: false, autoRefreshToken: false } }
);

app.use(express.json());
app.use(express.static(path.join(__dirname, 'client/dist'), {
  setHeaders: (res, path) => {
    if (path.endsWith('.html')) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }
  }
}));

// Allow CORS on API routes
app.use('/api', (req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// --- GAME CONSTANTS ---
const WORLD_WIDTH = 4000;
const WORLD_HEIGHT = 4000;
const TILE_SIZE = 40;
const COLS = Math.floor(WORLD_WIDTH / TILE_SIZE);
const ROWS = Math.floor(WORLD_HEIGHT / TILE_SIZE);

const PLAYER_SIZE = 14;          // Hitbox físico real (colisión con paredes)
const PLAYER_ATTRACT_SIZE = 26;   // Hitbox imán (zona blanda de proximidad)
const PLAYER_SPEED = 5.5;
const KNOCKBACK_FORCE = 33;
const RESPAWN_TIME = 3000;

const state = {
  players: {},
  mobs: [],
  chests: {},
  droppedItems: {},
  trees: {},
  obstacles: {},  // stone1, stone2, btree1, cactus1
  chat: [],  // últimos 20 mensajes
};

let nextChestId = 1;
let nextDropId = 1;
let nextTreeId = 1;
let nextObstacleId = 1;

const respawnTimers = {};
const mobRespawnTimers = {};

// --- SPATIAL HASH GRID (Optimización de colisiones O(1)) ---
// Divide el mapa en celdas. Cada entidad solo checa colisión contra
// las entidades dentro de su misma celda. Elimina el loop O(N²).
const GRID_CELL_SIZE = 80; // px. Debe ser >= al objeto más grande
class SpatialHashGrid {
  constructor() { this.cells = new Map(); }
  clear() { this.cells.clear(); }
  _key(x, y) {
    const cx = Math.floor(x / GRID_CELL_SIZE);
    const cy = Math.floor(y / GRID_CELL_SIZE);
    return `${cx},${cy}`;
  }
  insert(entity, x, y) {
    const key = this._key(x, y);
    if (!this.cells.has(key)) this.cells.set(key, []);
    this.cells.get(key).push(entity);
  }
  query(x, y) {
    // Retorna entidades en la celda y las 8 celdas vecinas
    const results = [];
    const cx = Math.floor(x / GRID_CELL_SIZE);
    const cy = Math.floor(y / GRID_CELL_SIZE);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const key = `${cx + dx},${cy + dy}`;
        if (this.cells.has(key)) results.push(...this.cells.get(key));
      }
    }
    return results;
  }
}
const spatialGrid = new SpatialHashGrid();

// --- MOB CONSTANTS ---
const MOB_WIDTH = 22; // Ancho del hitbox del mob
const MOB_HEIGHT = 14; // Alto del hitbox del mob
const SLIME_CHASE_RANGE = 120;
const SLIME_LOSE_RANGE = 150;
const SLIME_RESPAWN_TIME = 10000;
const SLIME_COUNT = 5;
const MOB_FRAME_TICKS = 3; // ticks por frame de animación
let mobFrameTick = 0;
let nextMobId = 1;

// --- MAP GENERATION ---
// 0: Agua profunda (impassable)
// 1: Pasto
// 2: Arena
// 3: Roca (impassable)
// 4: Puente/Camino
// 5: Pared cabaña (impassable)
// 6: Piso cabaña

let worldMap = [];

function generateIsland() {
  worldMap = new Array(ROWS).fill(0).map(() => new Array(COLS).fill(0));
  const cx = COLS / 2;
  const cy = ROWS / 2;
  const maxRadius = Math.min(cx, cy) - 5; // Dejar margen de agua

  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const dx = c - cx;
      const dy = r - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);
      
      // Forma irregular basada en ruido simple
      const noise = Math.sin(c * 0.2) * 5 + Math.cos(r * 0.2) * 5;
      const effectiveRadius = maxRadius + noise;

      if (dist > effectiveRadius) {
        worldMap[r][c] = 0; // Agua
      } else if (dist > effectiveRadius - 4) {
        worldMap[r][c] = 2; // Arena
      } else {
        // Pasto por defecto, sin rocas
        worldMap[r][c] = 1; // Pasto
      }
    }
  }

  // Generar un río más realista (random walk orgánico centrado)
  let currentCol = cx + (Math.random() * 4 - 2); // Inicia casi en el centro
  let riverVelocity = (Math.random() - 0.5);
  
  const riverDataByRow = [];

  for (let r = 0; r < ROWS; r++) {
    riverVelocity += (Math.random() - 0.5) * 0.8;
    
    // Fuerza para mantener el río cerca del centro (cx)
    const distFromCenter = currentCol - cx;
    riverVelocity -= distFromCenter * 0.05; 

    riverVelocity = Math.max(-1.5, Math.min(1.5, riverVelocity)); // clamp
    currentCol += riverVelocity;
    
    // Ancho constante (5 tiles) para que los puentes encajen perfecto y no haya zonas angostas
    const currentWidth = 5;
    
    const startCol = Math.floor(currentCol);
    riverDataByRow.push({ col: startCol, w: currentWidth });

    for (let w = 0; w < currentWidth; w++) {
      let rc = startCol + w;
      if (rc >= 0 && rc < COLS) {
        if (worldMap[r][rc] === 1 || worldMap[r][rc] === 2) {
          worldMap[r][rc] = 0; // Agua
        }
      }
    }
  }

  // Colocar más puentes y mejor anclados (hasta 8 puentes)
  let bridgeCount = 0;
  for (let r = 5; r < ROWS - 5; r++) {
    if (bridgeCount >= 8) break;
    if (Math.random() < 0.12) { // 12% prob por fila
      const rData = riverDataByRow[r];
      const startCol = rData.col;
      const rWidth = rData.w;
      
      const leftOk = worldMap[r][startCol-1] === 1 || worldMap[r][startCol-1] === 2;
      const rightOk = worldMap[r][startCol+rWidth] === 1 || worldMap[r][startCol+rWidth] === 2;
      
      // Asegurarse de que no esté pegado a otro puente
      let isBridgeClear = true;
      for (let y = -4; y <= 5; y++) {
        for (let x = -2; x <= rWidth+2; x++) {
          if (r+y >= 0 && r+y < ROWS && startCol+x >= 0 && startCol+x < COLS) {
             if (worldMap[r+y][startCol+x] === 4) isBridgeClear = false;
          }
        }
      }
      
      if (leftOk && rightOk && isBridgeClear) {
        // Puente de 3 tiles de alto
        for(let y = 0; y < 3; y++) {
          // Ancla 1 tile en la tierra de cada lado (-1 hasta rWidth)
          for(let w = -1; w <= rWidth; w++) {
            if (worldMap[r+y] && startCol+w >= 0 && startCol+w < COLS) {
              const tile = worldMap[r+y][startCol+w];
              if (tile === 0 || tile === 1 || tile === 2) {
                worldMap[r+y][startCol+w] = 4; // Puente
              }
            }
          }
        }
        bridgeCount++;
        r += 10; // Espaciado mínimo
      }
    }
  }

  // Helper para verificar si hay espacio seguro (sin agua ni puentes cerca)
  function canBuildRoom(r, c, w, h) {
    const margin = 2;
    for (let y = -margin; y < h + margin; y++) {
      for (let x = -margin; x < w + margin; x++) {
        if (r+y < 0 || r+y >= ROWS || c+x < 0 || c+x >= COLS) return false;
        const tile = worldMap[r+y][c+x];
        if (tile === 0 || tile === 4) return false; // Agua o puente
      }
    }
    return true;
  }

  // Helper: crear habitación con paredes y puertas
  function buildRoom(r, c, w, h, addChest) {
    // Primero poner piso interior
    for (let y = 1; y < h-1; y++) {
      for (let x = 1; x < w-1; x++) {
        if (r+y < ROWS && c+x < COLS) {
          worldMap[r+y][c+x] = 6;
        }
      }
    }

    // Paredes con grandes huecos aleatorios (estilo ruinas)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (r+y >= ROWS || c+x >= COLS) continue;
        if (y===0 || y===h-1 || x===0 || x===w-1) {
          // Todo el borde es entrada rota sin pared
          worldMap[r+y][c+x] = 6; // Hueco (entrada rota)
        }
      }
    }

    // (Escombros sueltos removidos)

    // Piso extendido alrededor
    const rubbleRadius = 1;
    for (let ry = r-rubbleRadius; ry < r+h+rubbleRadius; ry++) {
      for (let cx = c-rubbleRadius; cx < c+w+rubbleRadius; cx++) {
        if (ry < 0 || ry >= ROWS || cx < 0 || cx >= COLS) continue;
        if (ry >= r && ry < r+h && cx >= c && cx < c+w) continue;
        if (worldMap[ry][cx] === 1 && Math.random() < 0.4) {
          worldMap[ry][cx] = 6;
        }
      }
    }

    return { r, c, w, h };
  }

  // Rastrear centros de cabañas para spawnear gólems
  const golemZones = [];

  // Generar 30 cabañas simples
  for (let i = 0; i < 30; i++) {
    let r = Math.floor(ROWS * 0.1 + Math.random() * ROWS * 0.8);
    let c = Math.floor(COLS * 0.1 + Math.random() * COLS * 0.8);
    if (worldMap[r][c] === 1) {
      const w = 7 + Math.floor(Math.random() * 4);
      const h = 7 + Math.floor(Math.random() * 4);
      if (canBuildRoom(r, c, w, h)) {
        buildRoom(r, c, w, h, true);
        // Guardar el centro de la cabaña como zona de gólem
        golemZones.push({
          x: (c + Math.floor(w / 2)) * TILE_SIZE,
          y: (r + Math.floor(h / 2)) * TILE_SIZE
        });
      }
    }
  }

  // Generar 8 mini-dungeons (2-3 cuartos conectados con corredores)
  for (let i = 0; i < 8; i++) {
    let r = Math.floor(ROWS * 0.1 + Math.random() * ROWS * 0.8);
    let c = Math.floor(COLS * 0.1 + Math.random() * COLS * 0.8);
    if (worldMap[r][c] === 1) {
      // Verificar espacio amplio para todo el minidungeon (aprox 22x15 tiles)
      if (!canBuildRoom(r, c, 22, 15)) continue;

      const w1 = 7 + Math.floor(Math.random() * 3);
      const h1 = 7 + Math.floor(Math.random() * 3);
      buildRoom(r, c, w1, h1, false); // Sala entrada

      // Sala 2 a la derecha, conectada con corredor
      const c2 = c + w1 + 1; // dejar 2 tiles de gap entre salas
      if (c2 + 10 < COLS && worldMap[r+1] && worldMap[r+1][c2]) {
        const w2 = 6 + Math.floor(Math.random() * 3);
        const h2 = 6 + Math.floor(Math.random() * 3);
        buildRoom(r, c2, w2, h2, false);
        // Guardar centro del dungeon como zona de gólem
        golemZones.push({
          x: (c2 + Math.floor(w2 / 2)) * TILE_SIZE,
          y: (r  + Math.floor(h2 / 2)) * TILE_SIZE
        });

        // Corredor horizontal entre sala 1 y sala 2 (a la altura del centro)
        const corridorR = r + Math.floor(Math.min(h1, h2) / 2);
        for (let cx = c + w1 - 1; cx <= c2 + 1; cx++) {
          if (corridorR >= 0 && corridorR < ROWS && cx >= 0 && cx < COLS) {
            worldMap[corridorR][cx] = 6; // piso de pasillo
          }
        }

        // Sala del tesoro debajo de sala 2, conectada con corredor
        const r3 = r + h2 + 1;
        if (r3 + 6 < ROWS) {
          buildRoom(r3, c2, 5, 5, true); // Sala con cofre
          // Corredor vertical entre sala 2 y sala tesoro
          const corridorC = c2 + Math.floor(w2 / 2);
          for (let ry = r + h2 - 1; ry <= r3 + 1; ry++) {
            if (ry >= 0 && ry < ROWS && corridorC >= 0 && corridorC < COLS) {
              worldMap[ry][corridorC] = 6;
            }
          }
        }
      }
    }
  }


  // --- 4. Generar Cofres al Final ---
  // Para evitar que las ruinas superpuestas sobreescriban cofres con paredes,
  // generamos los cofres AHORA que el mapa está 100% terminado.
  let allFloorTiles = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (worldMap[r][c] === 6) {
        allFloorTiles.push({ r, c });
      }
    }
  }
  
  // Mezclar array para randomizar (Fisher-Yates)
  for (let i = allFloorTiles.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [allFloorTiles[i], allFloorTiles[j]] = [allFloorTiles[j], allFloorTiles[i]];
  }

  // Poner 40 cofres en la isla
  const chestCount = Math.min(40, allFloorTiles.length);
  for (let i = 0; i < chestCount; i++) {
    const tile = allFloorTiles[i];
    const chestId = 'chest_' + nextChestId++;
    state.chests[chestId] = {
      id: chestId,
      x: tile.c * TILE_SIZE + TILE_SIZE / 2,
      y: tile.r * TILE_SIZE + TILE_SIZE / 2,
      hp: 3,
      lastHitBy: {}
    };
  }

  // --- 5. Generar Árboles en Tiles de Pasto ---
  const treeVariants = ['tree1', 'tree2', 'tree3'];
  let treesPlaced = 0;
  const maxTrees = 250;
  // Iterar en orden aleatorio para distribuir bien
  const allGrassTiles = [];
  for (let r = 1; r < ROWS - 1; r++) {
    for (let c = 1; c < COLS - 1; c++) {
      if (worldMap[r][c] === 1) {
        // Verificar que haya pasto en un radio de 1 tile (3x3 total) para que la base y alrededores sean puro pasto
        let allGrass = true;
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (worldMap[r + dr][c + dc] !== 1) {
              allGrass = false;
              break;
            }
          }
          if (!allGrass) break;
        }
        if (allGrass) {
          allGrassTiles.push({ r, c });
        }
      }
    }
  }
  for (let i = allGrassTiles.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [allGrassTiles[i], allGrassTiles[j]] = [allGrassTiles[j], allGrassTiles[i]];
  }
  for (const tile of allGrassTiles) {
    if (treesPlaced >= maxTrees) break;
    const tx = tile.c * TILE_SIZE + TILE_SIZE / 2;
    const ty = tile.r * TILE_SIZE + TILE_SIZE / 2;
    // Verificar separacion minima de 70px con otros arboles
    let tooClose = false;
    for (const existing of Object.values(state.trees)) {
      const edx = tx - existing.x;
      const edy = ty - existing.y;
      if (edx*edx + edy*edy < 70*70) { tooClose = true; break; }
    }
    if (tooClose) continue;
    const variant = treeVariants[Math.floor(Math.random() * treeVariants.length)];
    const tid = 'tree_' + nextTreeId++;
    state.trees[tid] = { id: tid, x: tx, y: ty, variant, lastHitBy: {} };
    treesPlaced++;
  }

  // --- 6. Generar Obstáculos (stones, btree1, cactus1) ---
  const grassObstacleVariants = ['vetaoro', 'vetahierro', 'btree1'];
  const sandObstacleVariant = 'cactus1';

  // Colectar tiles de pasto y arena para obstáculos
  const allSandTiles = [];
  const allObstacleGrassTiles = [];
  for (let r = 1; r < ROWS - 1; r++) {
    for (let c = 1; c < COLS - 1; c++) {
      const tile = worldMap[r][c];
      if (tile === 1) allObstacleGrassTiles.push({ r, c });
      if (tile === 2) allSandTiles.push({ r, c });
    }
  }

  // Fisher-Yates shuffle para pasto
  for (let i = allObstacleGrassTiles.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [allObstacleGrassTiles[i], allObstacleGrassTiles[j]] = [allObstacleGrassTiles[j], allObstacleGrassTiles[i]];
  }
  // Fisher-Yates shuffle para arena
  for (let i = allSandTiles.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [allSandTiles[i], allSandTiles[j]] = [allSandTiles[j], allSandTiles[i]];
  }

  // Helper: distancia mínima con obstáculos y árboles existentes
  function isFarFromOthers(tx, ty, minDist) {
    for (const ob of Object.values(state.obstacles)) {
      const ex = tx - ob.x; const ey = ty - ob.y;
      if (ex*ex + ey*ey < minDist*minDist) return false;
    }
    for (const tr of Object.values(state.trees)) {
      const ex = tx - tr.x; const ey = ty - tr.y;
      if (ex*ex + ey*ey < minDist*minDist) return false;
    }
    return true;
  }

  // Colocar 80 obstáculos en pasto
  let grassObsPlaced = 0;
  for (const tile of allObstacleGrassTiles) {
    if (grassObsPlaced >= 80) break;
    const tx = tile.c * TILE_SIZE + TILE_SIZE / 2;
    const ty = tile.r * TILE_SIZE + TILE_SIZE / 2;
    if (!isFarFromOthers(tx, ty, 60)) continue;
    const variant = grassObstacleVariants[Math.floor(Math.random() * grassObstacleVariants.length)];
    const oid = 'obs_' + nextObstacleId++;
    state.obstacles[oid] = { id: oid, x: tx, y: ty, variant, isCactus: false, lastHitBy: {} };
    grassObsPlaced++;
  }

  // Colocar 40 cactus en arena
  let cactusPlaced = 0;
  for (const tile of allSandTiles) {
    if (cactusPlaced >= 40) break;
    const tx = tile.c * TILE_SIZE + TILE_SIZE / 2;
    const ty = tile.r * TILE_SIZE + TILE_SIZE / 2;
    if (!isFarFromOthers(tx, ty, 55)) continue;
    const oid = 'obs_' + nextObstacleId++;
    state.obstacles[oid] = { id: oid, x: tx, y: ty, variant: 'cactus1', isCactus: true, lastHitBy: {} };
    cactusPlaced++;
  }

  // --- 7. Generar Obstáculos de Piedra (walls, columns) ---
  // Poner más paredes que columnas para que las columnas sean raras
  const stoneObstacles = [
    'wall1', 'wall1', 'wall1', 
    'wall2', 'wall2', 'wall2', 
    'wall3', 'wall3', 'wall3', 
    'column1', 'column2', 'column3'
  ];
  let stoneObsPlaced = 0;
  // Usamos los tiles de piso (6) que sobraron después de ubicar los cofres
  for (let i = Math.min(40, allFloorTiles.length); i < allFloorTiles.length; i++) {
    if (stoneObsPlaced >= 60) break;
    const tile = allFloorTiles[i];
    const tx = tile.c * TILE_SIZE + TILE_SIZE / 2;
    const ty = tile.r * TILE_SIZE + TILE_SIZE / 2;
    
    // Distancia menor para interiores (40px de separación) para que quepan en las salas
    if (!isFarFromOthers(tx, ty, 40)) continue;
    // Extra safety: make sure it's not too close to a chest
    let chestTooClose = false;
    for (const c of Object.values(state.chests)) {
      if (Math.abs(c.x - tx) < 40 && Math.abs(c.y - ty) < 40) { chestTooClose = true; break; }
    }
    if (chestTooClose) continue;

    const variant = stoneObstacles[Math.floor(Math.random() * stoneObstacles.length)];
    const oid = 'obs_' + nextObstacleId++;
    state.obstacles[oid] = { id: oid, x: tx, y: ty, variant, isCactus: false, lastHitBy: {} };
    stoneObsPlaced++;
  }
  return golemZones;
}

const golemZones = generateIsland();

function isWalkable(x, y, size) {
  return isWalkableRect(x, y, size, size);
}

function isWalkableRect(x, y, w, h) {
  const points = [
    {cx: x, cy: y},
    {cx: x + w, cy: y},
    {cx: x, cy: y + h},
    {cx: x + w, cy: y + h}
  ];
  for (let p of points) {
    const c = Math.floor(p.cx / TILE_SIZE);
    const r = Math.floor(p.cy / TILE_SIZE);
    if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return false; // Fuera del mundo
    const tile = worldMap[r][c];
    if (tile === 0 || tile === 3 || tile === 5) return false; // Agua, Roca, Pared (impassable)
  }
  return true;
}

// Verifica que (x,y) con tamaño size no colisione con arboles ni cofres
// Usado para colocar drops (monedas) en lugares validos
function isNotBlockedByObjects(cx, cy) {
  const TREE_HB_HW = 12;
  const TREE_HB_HH = 7;
  for (const tid in state.trees) {
    const t = state.trees[tid];
    const hbCY = t.y + 22;
    if (Math.abs(cx - t.x) < TREE_HB_HW + 10 && Math.abs(cy - hbCY) < TREE_HB_HH + 10) return false;
  }
  for (const cid in state.chests) {
    const c = state.chests[cid];
    if (Math.abs(cx - c.x) < 14 && Math.abs(cy - c.y) < 14) return false;
  }
  return true;
}

// Chequeo completo para el golem: tiles + objetos del juego (árboles, cofres, obstáculos)
function isGolemClear(x, y) {
  if (!isWalkableRect(x, y, MOB_WIDTH, MOB_HEIGHT)) return false;
  const cx = x + MOB_WIDTH / 2;
  const cy = y + MOB_HEIGHT / 2;
  // Árboles
  for (const tid in state.trees) {
    const t = state.trees[tid];
    const hbCY = t.y + 22;
    if (Math.abs(cx - t.x) < 18 && Math.abs(cy - hbCY) < 16) return false;
  }
  // Cofres
  for (const cid in state.chests) {
    const c = state.chests[cid];
    if (Math.abs(cx - c.x) < 18 && Math.abs(cy - c.y) < 18) return false;
  }
  // Obstáculos
  for (const oid in state.obstacles) {
    const o = state.obstacles[oid];
    const hbCY = o.y + 22;
    if (Math.abs(cx - o.x) < 18 && Math.abs(cy - hbCY) < 16) return false;
  }
  return true;
}

function getValidSpawnPoint(forPlayer = false) {
  let r, c;
  let attempts = 0;
  while (true) {
    attempts++;
    r = Math.floor(Math.random() * ROWS);
    c = Math.floor(Math.random() * COLS);
    const tile = worldMap[r][c];
    // Para jugadores: solo pasto o arena (nunca dentro de una casa)
    // Para mobs: pasto, arena o piso de cabaña
    if (forPlayer) {
      if (tile === 1 || tile === 2) {
        return { x: c * TILE_SIZE + TILE_SIZE / 2, y: r * TILE_SIZE + TILE_SIZE / 2 };
      }
    } else {
      if (tile === 1 || tile === 2 || tile === 6) {
        return { x: c * TILE_SIZE + TILE_SIZE / 2, y: r * TILE_SIZE + TILE_SIZE / 2 };
      }
    }
    if (attempts > 10000) {
      // Fallback al centro del mapa
      return { x: WORLD_WIDTH / 2, y: WORLD_HEIGHT / 2 };
    }
  }
}

function spawnSlime(id) {
  const spawn = getValidSpawnPoint();
  return {
    id: id || ('slime_' + nextMobId++),
    x: spawn.x,
    y: spawn.y,
    direction: 'down',
    frame: 0,
    state: 'idle',
    moveTimer: 0,
    moveDirX: 0,
    moveDirY: 0,
    targetPlayerId: null,
    hp: 30,
    maxHp: 30,
    attack: 3,
    defense: 1,
    speed: 1.2,
    chaseSpeed: 2.5,
    goldDrop: 10,
    expDrop: 20,
    alive: true,
  };
}

function spawnGhost(id) {
  const spawn = getValidSpawnPoint();
  return {
    id: id || ('ghost_' + nextMobId++),
    type: 'ghost',
    x: spawn.x,
    y: spawn.y,
    direction: 'down',
    frame: 0,
    state: 'idle',
    moveTimer: 0,
    moveDirX: 0,
    moveDirY: 0,
    targetPlayerId: null,
    hp: 20,
    maxHp: 20,
    attack: 2,
    defense: 0,
    speed: 1.6,
    chaseSpeed: 3.5,
    chaseRange: 240,
    goldDrop: 25,
    expDrop: 50,
    alive: true,
  };
}

function spawnGolem(id) {
  const spawn = getValidSpawnPoint();
  return {
    id: id || ('golem_' + nextMobId++),
    type: 'golem',
    x: spawn.x,
    y: spawn.y,
    direction: 'down',
    frame: 0,
    state: 'idle',
    moveTimer: 0,
    moveDirX: 0,
    moveDirY: 0,
    targetPlayerId: null,
    hp: 300,
    maxHp: 300,
    attack: 18,
    defense: 10,
    speed: 0.8,
    chaseSpeed: 1.8,
    chaseRange: 280,
    goldDrop: 150,
    expDrop: 300,
    alive: true,
  };
}

// Spawn initial slimes
for (let i = 0; i < SLIME_COUNT * 4; i++) {
  state.mobs.push(spawnSlime('slime_' + (i + 1)));
  nextMobId = (SLIME_COUNT * 4) + 1;
}

// Spawn initial ghosts
for (let i = 0; i < 20; i++) {
  state.mobs.push(spawnGhost());
}

// Spawn initial golems: 1 per building zone
for (let i = 0; i < golemZones.length; i++) {
  const zone = golemZones[i];
  const g = spawnGolem();
  g.x = zone.x;
  g.y = zone.y;
  // Assign a fixed zone so it always respawns here
  g.homeZone = { x: zone.x, y: zone.y };
  state.mobs.push(g);
}

// --- SHOP ITEMS ---
const SHOP_ITEMS = [
  { id: 'sword',        name: 'Espada',               slot: 'weapon',     type: 'weapon',     price: 100, stats: { attack: 8,  critChance: 0.05, critDamage: 0.2  }, rarity: 1 },
  { id: 'axe',         name: 'Hacha',                slot: 'weapon',     type: 'weapon',     price: 120, stats: { attack: 12, critChance: 0.02, critDamage: 0.3  }, rarity: 1 },
  { id: 'spear',       name: 'Lanza',                slot: 'weapon',     type: 'weapon',     price: 80,  stats: { attack: 5,  critChance: 0.10, critDamage: 0.1  }, rarity: 1 },
  { id: 'dagger',      name: 'Daga',                 slot: 'weapon',     type: 'weapon',     price: 60,  stats: { attack: 3,  critChance: 0.15, critDamage: 0.15 }, rarity: 1 },
  { id: 'leather_armor',name: 'Armadura de Cuero',   slot: 'chestplate', type: 'chestplate', price: 80,  stats: { defense: 3,  maxHp: 10 }, rarity: 1 },
  { id: 'chainmail',   name: 'Cota de Malla',        slot: 'chestplate', type: 'chestplate', price: 150, stats: { defense: 6,  maxHp: 20 }, rarity: 1 },
  { id: 'plate_armor', name: 'Armadura de Placas',   slot: 'chestplate', type: 'chestplate', price: 250, stats: { defense: 10, maxHp: 30 }, rarity: 1 },
  { id: 'leather_helmet',name: 'Casco de Cuero',     slot: 'helmet',     type: 'helmet',     price: 50,  stats: { defense: 2  }, rarity: 1 },
  { id: 'iron_helmet', name: 'Casco de Hierro',      slot: 'helmet',     type: 'helmet',     price: 100, stats: { defense: 4  }, rarity: 1 },
  { id: 'steel_helmet',name: 'Casco de Acero',       slot: 'helmet',     type: 'helmet',     price: 180, stats: { defense: 7  }, rarity: 1 },
  { id: 'ring_str',    name: 'Anillo de Fuerza',     slot: 'ring',       type: 'ring',       price: 120, stats: { attack: 4   }, rarity: 1 },
  { id: 'ring_def',    name: 'Anillo de Defensa',    slot: 'ring',       type: 'ring',       price: 120, stats: { defense: 3  }, rarity: 1 },
  { id: 'ring_hp',     name: 'Anillo de Vida',       slot: 'ring',       type: 'ring',       price: 150, stats: { maxHp: 15   }, rarity: 1 },
  { id: 'ring_crit',   name: 'Anillo de Crítico',   slot: 'ring',       type: 'ring',       price: 200, stats: { critChance: 0.05, critDamage: 0.1 }, rarity: 1 },
  { id: 'ring_regen',  name: 'Anillo de Regeneración', slot: 'ring',    type: 'ring',       price: 350, stats: { regen: 2    }, rarity: 1 },
  { id: 'ring_speed',  name: 'Anillo de Velocidad',  slot: 'ring',       type: 'ring',       price: 300, stats: { speed: 1.5  }, rarity: 1 },
  { id: 'ring_speed_ex',name:'Anillo de Velocidad Extrema', slot:'ring', type: 'ring',       price: 600, stats: { speed: 3.5  }, rarity: 1 },
];

function getRandomColor() {
  const letters = '0123456789ABCDEF';
  let color = '#';
  for (let i = 0; i < 6; i++) {
    color += letters[Math.floor(Math.random() * 16)];
  }
  return color;
}

function calculateExpToNext(level) {
  return Math.floor(100 * Math.pow(1.15, level));
}

function calculateTotalStats(player) {
  let total = {
    maxHp: player.statsBase.maxHp,
    attack: player.statsBase.attack,
    defense: player.statsBase.defense,
    speed: player.statsBase.speed,
    critChance: player.statsBase.critChance,
    critDamage: player.statsBase.critDamage,
    regen: 0, // HP regen per second (ticks applied in game loop)
  };

  const equipSlots = ['helmet', 'chestplate', 'weapon', 'ring1', 'ring2', 'amulet'];
  for (const slot of equipSlots) {
    const item = player.equipment[slot];
    if (item && item.stats) {
      for (const stat in item.stats) {
        if (total[stat] !== undefined) {
          total[stat] += item.stats[stat] * (item.rarity || 1);
        }
      }
    }
  }
  return total;
}

function addExp(socketId, amount) {
  const player = state.players[socketId];
  if (!player) return;

  player.exp += amount;
  let leveledUp = false;

  while (player.exp >= player.expToNext) {
    player.exp -= player.expToNext;
    player.level += 1;
    player.expToNext = calculateExpToNext(player.level);
    
    player.statsBase.maxHp += 10;
    player.statsBase.attack += 2;
    player.statsBase.defense += 1;
    player.statsBase.speed += 0.1;
    
    leveledUp = true;
  }

  if (leveledUp) {
    player.statsTotal = calculateTotalStats(player);
    player.hp = player.statsTotal.maxHp; 
    io.to(socketId).emit('levelUp', { level: player.level, newStats: player.statsTotal });
    io.emit('notification', { message: `⬆️ ¡${player.name || socketId.substring(0,4)} subió al nivel ${player.level}!`, type: 'levelup' });
  }
}

function spawnPlayer(socketId, initialScore = 0, keepRPG = null) {
  let rpgData = keepRPG;
  if (!rpgData) {
    rpgData = {
      level: 1,
      exp: 0,
      expToNext: 100,
      gold: 10000,
      statsBase: {
        maxHp: 100,
        attack: 5,
        defense: 0,
        speed: 4.5,
        critChance: 0.05,
        critDamage: 1.5
      }
    };
  }

  const spawn = getValidSpawnPoint(true);
  const newPlayer = {
    id: socketId,
    characterId: keepRPG?.characterId || null,
    name: keepRPG?.name || state.players[socketId]?.name || 'Aventurero_' + socketId.substring(0, 4),
    charClass: keepRPG?.charClass || 'Guerrero',
    x: spawn.x,
    y: spawn.y,
    color: keepRPG?.color || state.players[socketId]?.color || getRandomColor(),
    direction: 'down',
    frame: 0,
    inputs: { x: 0, y: 0 },
    score: keepRPG?.score || state.players[socketId]?.score || initialScore,
    kills: keepRPG?.kills || state.players[socketId]?.kills || 0,

    level:     rpgData.level,
    exp:       rpgData.exp,
    expToNext: rpgData.expToNext,
    gold:      rpgData.gold,
    statsBase: rpgData.statsBase,
    equipment: {
      weapon: null, helmet: null, chestplate: null, amulet: null, ring1: null, ring2: null,
      ...Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`inv${i}`, null])),
      ...Object.fromEntries(Array.from({ length: 4 }, (_, i) => [`craft${i}`, null])),
      ...(keepRPG?.equipment || {})
    },
    statsTotal: {}
  };

  newPlayer.statsTotal = calculateTotalStats(newPlayer);
  newPlayer.hp = newPlayer.statsTotal.maxHp;

  state.players[socketId] = newPlayer;
  syncInventory(socketId);
}

function syncInventory(socketId) {
  const p = state.players[socketId];
  if (p) {
    io.to(socketId).emit('inventoryUpdate', { equipment: p.equipment, gold: p.gold });
  }
}

// --- Helper: save character to DB ---
async function saveCharacter(socketId) {
  const p = state.players[socketId];
  if (!p || !p.characterId) return; // sin personaje DB no guardamos
  try {
    await supabase.from('characters').update({
      level:       p.level,
      exp:         p.exp,
      exp_to_next: p.expToNext,
      gold:        p.gold,
      stats_base:  p.statsBase,
      equipment:   p.equipment,
      kills:       p.kills,
      score:       p.score,
      last_seen:   new Date().toISOString(),
    }).eq('id', p.characterId);
  } catch (e) {
    console.error('saveCharacter error:', e.message);
  }
}

// ─────────── HTTP AUTH + CHARACTER ENDPOINTS ───────────

// POST /api/register
app.post('/api/register', async (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password)
    return res.status(400).json({ error: 'username y password requeridos' });
  if (username.length < 3 || username.length > 20)
    return res.status(400).json({ error: 'username: 3-20 caracteres' });
  if (password.length < 6)
    return res.status(400).json({ error: 'password: mínimo 6 caracteres' });

  // Usamos email fake para el sistema de auth de Supabase
  const fakeEmail = `${username.toLowerCase().replace(/[^a-z0-9]/g,'_')}@islesurvivors.game`;
  const { data, error } = await supabase.auth.admin.createUser({
    email: fakeEmail,
    password,
    email_confirm: true,
    user_metadata: { username },
  });
  if (error) {
    if (error.message.includes('already registered') || error.code === 'email_exists')
      return res.status(409).json({ error: 'El nombre de usuario ya existe' });
    return res.status(400).json({ error: error.message });
  }

  // Login inmediato para obtener token (usando cliente temporal para no romper service_role global)
  const tempClient = createClient(
    process.env.SUPABASE_URL || '',
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY || '',
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
  const { data: session, error: loginErr } = await tempClient.auth.signInWithPassword({
    email: fakeEmail, password
  });
  if (loginErr) return res.status(500).json({ error: loginErr.message });

  return res.json({
    token: session.session.access_token,
    username: data.user.user_metadata.username,
    userId: data.user.id,
  });
});

// POST /api/login
app.post('/api/login', async (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password)
    return res.status(400).json({ error: 'username y password requeridos' });

  const fakeEmail = `${username.toLowerCase().replace(/[^a-z0-9]/g,'_')}@islesurvivors.game`;
  
  const tempClient = createClient(
    process.env.SUPABASE_URL || '',
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY || '',
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
  const { data, error } = await tempClient.auth.signInWithPassword({
    email: fakeEmail, password
  });
  if (error) return res.status(401).json({ error: 'Usuario o contraseña incorrectos' });

  return res.json({
    token: data.session.access_token,
    username: data.user.user_metadata.username || username,
    userId: data.user.id,
  });
});

// Middleware para verificar token en rutas /api/characters
async function requireAuth(req, res, next) {
  const auth = req.headers.authorization || '';
  const token = auth.replace('Bearer ', '');
  if (!token) return res.status(401).json({ error: 'Sin token' });
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) return res.status(401).json({ error: 'Token inválido' });
  req.user = data.user;
  next();
}

// GET /api/characters
app.get('/api/characters', requireAuth, async (req, res) => {
  const { data, error } = await supabase
    .from('characters')
    .select('*')
    .eq('user_id', req.user.id)
    .order('created_at', { ascending: true });
  if (error) return res.status(500).json({ error: error.message });
  return res.json(data);
});

// POST /api/characters — crear personaje
app.post('/api/characters', requireAuth, async (req, res) => {
  const { name, char_class } = req.body || {};
  if (!name || name.trim().length < 2)
    return res.status(400).json({ error: 'Nombre de al menos 2 caracteres' });

  const validClasses = ['Guerrero', 'Mago', 'Arquero'];
  const finalClass = validClasses.includes(char_class) ? char_class : 'Guerrero';

  // Máximo 3 personajes
  const { count } = await supabase
    .from('characters')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', req.user.id);
  if (count >= 3)
    return res.status(400).json({ error: 'Máximo 3 personajes por cuenta' });

  const { data, error } = await supabase
    .from('characters')
    .insert({ user_id: req.user.id, name: name.trim().substring(0, 16), char_class: finalClass })
    .select()
    .single();
  if (error) return res.status(500).json({ error: error.message });
  return res.json(data);
});

// DELETE /api/characters/:id
app.delete('/api/characters/:id', requireAuth, async (req, res) => {
  const { error } = await supabase
    .from('characters')
    .delete()
    .eq('id', req.params.id)
    .eq('user_id', req.user.id);
  if (error) return res.status(500).json({ error: error.message });
  return res.json({ ok: true });
});

// ───────────────────────────────────────────────────────

io.on('connection', async (socket) => {
  // --- Auth + character load ---
  const token       = socket.handshake.auth?.token;
  const characterId = socket.handshake.auth?.characterId;

  if (token && characterId) {
    // Autenticar
    const { data: userData, error: authErr } = await supabase.auth.getUser(token);
    if (!authErr && userData.user) {
      // Cargar personaje de DB
      const { data: charData, error: charErr } = await supabase
        .from('characters')
        .select('*')
        .eq('id', characterId)
        .eq('user_id', userData.user.id)
        .single();

      console.log('Socket connect char fetch:', { characterId, userId: userData.user.id, charData, charErr });

      if (charData) {
        // Spawn con datos de DB
        const keepRPG = {
          level:     charData.level,
          exp:       charData.exp,
          expToNext: charData.exp_to_next,
          gold:      (charData.gold && !isNaN(charData.gold)) ? charData.gold : 0,
          statsBase: charData.stats_base || {
            maxHp: charData.base_max_hp || 100,
            attack: charData.base_attack || 5,
            defense: charData.base_defense || 0,
            speed: charData.base_speed || 4.5,
            critChance: charData.base_crit_chance || 0.05,
            critDamage: charData.base_crit_damage || 1.5
          },
          equipment: { 
            weapon: null, helmet: null, chestplate: null, amulet: null, ring1: null, ring2: null,
            ...Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`inv${i}`, null])),
            ...Object.fromEntries(Array.from({ length: 4 }, (_, i) => [`craft${i}`, null])),
            ...(charData.equipment || {})
          },
          kills:     charData.kills || 0,
          score:     charData.score || 0,
          name:      charData.name,
          charClass: charData.char_class || 'Guerrero',
          characterId: charData.id,
        };
        socket.emit('initMap', worldMap);
        spawnPlayer(socket.id, 0, keepRPG);
        socket.emit('yourId', socket.id);
        syncInventory(socket.id);
      } else {
        socket.emit('authError', 'Personaje no encontrado');
        socket.disconnect();
        return;
      }
    } else {
      socket.emit('authError', 'Token inválido');
      socket.disconnect();
      return;
    }
  } else {
    // Modo invitado (sin login) — permite jugar sin cuenta
    socket.emit('initMap', worldMap);
    spawnPlayer(socket.id);
    socket.emit('yourId', socket.id);
  }

  socket.on('openShop', () => {
    socket.emit('shopItems', SHOP_ITEMS);
  });

  socket.on('buyItem', ({ itemId, slot }) => {
    const p = state.players[socket.id];
    if (!p) return;
    const itemDef = SHOP_ITEMS.find(i => i.id === itemId);
    if (!itemDef) return;

    if (itemDef.slot !== slot && !(itemDef.slot === 'ring' && (slot === 'ring1' || slot === 'ring2'))) {
      socket.emit('notification', { message: 'Slot incorrecto para este objeto.', type: 'error' });
      return;
    }

    if (p.gold < itemDef.price) {
      socket.emit('notification', { message: 'Oro insuficiente.', type: 'error' });
      return;
    }

    if (p.equipment[slot] !== null) {
      socket.emit('notification', { message: 'Inventario lleno en este slot. Vende el actual.', type: 'error' });
      return;
    }

    p.gold -= itemDef.price;
    p.equipment[slot] = { ...itemDef };
    p.statsTotal = calculateTotalStats(p);
    
    if (p.hp > p.statsTotal.maxHp) p.hp = p.statsTotal.maxHp;

    syncInventory(socket.id);
    socket.emit('notification', { message: `Compraste ${itemDef.name}`, type: 'success' });
  });

  socket.on('moveItem', ({ sourceSlot, targetSlot }) => {
    const p = state.players[socket.id];
    if (!p) return;
    
    if (p.equipment[sourceSlot] === undefined || p.equipment[targetSlot] === undefined) return;
    if (sourceSlot === targetSlot) return;

    const sourceItem = p.equipment[sourceSlot];
    const targetItem = p.equipment[targetSlot];

    if (!sourceItem) return;

    if (targetItem && targetItem.id === sourceItem.id && sourceItem.slot === 'resource') {
      const space = 24 - targetItem.amount;
      if (space > 0) {
        const toAdd = Math.min(space, sourceItem.amount);
        targetItem.amount += toAdd;
        sourceItem.amount -= toAdd;
        if (sourceItem.amount <= 0) {
          p.equipment[sourceSlot] = null;
        }
      }
    } else {
      const equipSlots = ['weapon', 'helmet', 'chestplate', 'amulet', 'ring1', 'ring2'];
      
      const isTargetEquip = equipSlots.includes(targetSlot);
      if (isTargetEquip && sourceItem.slot !== (targetSlot.startsWith('ring') ? 'ring' : targetSlot)) {
        socket.emit('notification', { message: 'No puedes equipar esto aquí.', type: 'error' });
        return;
      }
      
      const isSourceEquip = equipSlots.includes(sourceSlot);
      if (isSourceEquip && targetItem && targetItem.slot !== (sourceSlot.startsWith('ring') ? 'ring' : sourceSlot)) {
        socket.emit('notification', { message: 'No puedes equipar esto aquí.', type: 'error' });
        return;
      }

      p.equipment[targetSlot] = sourceItem;
      p.equipment[sourceSlot] = targetItem;
    }

    p.statsTotal = calculateTotalStats(p);
    if (p.hp > p.statsTotal.maxHp) p.hp = p.statsTotal.maxHp;
    
    syncInventory(socket.id);
  });

  socket.on('sellItem', ({ slot }) => {
    const p = state.players[socket.id];
    if (!p || !p.equipment[slot]) return;

    // Restore gold if it became NaN or null from a previous bug
    if (!p.gold || isNaN(p.gold)) p.gold = 0;

    const item = p.equipment[slot];

    // Price table for resources that don't have a price field
    const RESOURCE_PRICES = {
      superior_essence: 300, // esencia superior vale 300g base → 150g al vender
      essence: 50,  // esencia vale 50g base → 25g al vender
      ore1: 20,     // mineral de oro
      ore2: 15,     // mineral de hierro
    };

    const basePrice = item.price ?? (item.id ? RESOURCE_PRICES[item.id] : undefined) ?? 0;
    const amount = item.amount || 1;
    const sellPrice = Math.floor(basePrice * 0.5) * amount;

    if (sellPrice <= 0 && basePrice <= 0) {
      socket.emit('notification', { message: `${item.name} no se puede vender.`, type: 'error' });
      return;
    }

    p.gold += sellPrice;
    p.equipment[slot] = null;
    p.statsTotal = calculateTotalStats(p);

    if (p.hp > p.statsTotal.maxHp) p.hp = p.statsTotal.maxHp;

    syncInventory(socket.id);
  });

  socket.on('input', (inputs) => {
    if (state.players[socket.id]) {
      state.players[socket.id].inputs = inputs;
    }
  });

  socket.on('ping', (timestamp) => {
    socket.emit('pong', timestamp);
  });

  // Chat global
  socket.on('chat', (data) => {
    const p = state.players[socket.id];
    if (!p) return;
    const msg = { name: p.name, text: data.text.substring(0, 100) };
    state.chat.push(msg);
    if (state.chat.length > 20) state.chat.shift();
    io.emit('chatMessage', msg);
  });

  socket.on('setName', (newName) => {
    const p = state.players[socket.id];
    if (p && newName && typeof newName === 'string') {
      p.name = newName.substring(0, 16); // Max 16 chars
    }
  });

  socket.on('disconnect', async () => {
    await saveCharacter(socket.id); // Guardar al desconectar
    delete state.players[socket.id];
    if (respawnTimers[socket.id]) {
      clearTimeout(respawnTimers[socket.id]);
      delete respawnTimers[socket.id];
    }
  });
});

// --- GUARDADO ESCALONADO (Evita picos en la BD con muchos jugadores) ---
// En lugar de guardar todos a la vez cada 30s, guarda 1 jugador por segundo
// en una cola rotatoria. Cada jugador se guarda ~cada 30s igualmente.
const saveQueue = [];
let saveQueueIndex = 0;

// Rellenar la cola cada 30 segundos con los jugadores actuales
setInterval(() => {
  const ids = Object.keys(state.players);
  // Reemplazar la cola con los jugadores actuales
  saveQueue.length = 0;
  saveQueue.push(...ids);
  saveQueueIndex = 0;
}, 30000);

// Procesar 1 jugador por segundo de la cola
setInterval(async () => {
  if (saveQueue.length === 0) return;
  const id = saveQueue[saveQueueIndex % saveQueue.length];
  saveQueueIndex++;
  if (id && state.players[id]) {
    await saveCharacter(id);
  }
}, 1000);

setInterval(() => {
  const playerIds = Object.keys(state.players);

  // --- Poblar el Spatial Hash Grid al inicio de cada tick ---
  spatialGrid.clear();
  for (const id of playerIds) {
    const p = state.players[id];
    if (p) spatialGrid.insert({ type: 'player', id }, p.x, p.y);
  }
  for (const mob of state.mobs) {
    if (mob.alive) spatialGrid.insert({ type: 'mob', mob }, mob.x, mob.y);
  }

  // Fase 1: Movimiento con slow por paredes y proximidad
  for (let id of playerIds) {
    const player = state.players[id];
    const baseSpd = player.statsTotal.speed || PLAYER_SPEED;
    
    // Slow multiplicador: 1.0 = normal, <1.0 = más lento
    let slowMult = player.proximitySlowMult ?? 1.0;
    // Reset para este tick (se recalcula al final del loop de colisiones)
    player.proximitySlowMult = 1.0;
    
    const spd = baseSpd * slowMult;
    const moving = player.inputs.x !== 0 || player.inputs.y !== 0;

    // Movimiento X con detección de choque con pared
    let nextX = player.x + player.inputs.x * spd;
    if (isWalkable(nextX, player.y, PLAYER_SIZE)) {
      player.x = nextX;
    } else if (moving && player.inputs.x !== 0) {
      // Chocó con pared lateral → aplica slow al próximo tick
      player.proximitySlowMult = Math.min(player.proximitySlowMult, 0.55);
    }
    
    // Movimiento Y con detección de choque con pared
    let nextY = player.y + player.inputs.y * spd;
    if (isWalkable(player.x, nextY, PLAYER_SIZE)) {
      player.y = nextY;
    } else if (moving && player.inputs.y !== 0) {
      // Chocó con pared vertical → aplica slow al próximo tick
      player.proximitySlowMult = Math.min(player.proximitySlowMult, 0.55);
    }

    player.x = Math.max(0, Math.min(WORLD_WIDTH - PLAYER_SIZE, player.x));
    player.y = Math.max(0, Math.min(WORLD_HEIGHT - PLAYER_SIZE, player.y));
    
    // Dirección
    if (player.inputs.x > 0) player.direction = 'right';
    else if (player.inputs.x < 0) player.direction = 'left';
    else if (player.inputs.y > 0) player.direction = 'down';
    else if (player.inputs.y < 0) player.direction = 'up';

    // Animación
    if (moving) {
      if (mobFrameTick % MOB_FRAME_TICKS === 0) {
        player.frame++;
        if (player.frame > 3 || player.frame < 1) player.frame = 1;
      }
    } else {
      player.frame = 0;
    }
    
    // HP Regen (applied every tick, rate is HP/second, game loop is 50ms)
    const regenRate = player.statsTotal.regen || 0;
    if (regenRate > 0 && player.hp < player.statsTotal.maxHp) {
      player.hp = Math.min(player.statsTotal.maxHp, player.hp + regenRate * (50 / 1000));
    }

    // --- Colisión con Cofres (Square Hitbox) ---
    for (const cid in state.chests) {
      const chest = state.chests[cid];
      // Hitbox de 24x24 (square)
      const size = 12;
      const dx = (player.x + PLAYER_SIZE/2) - chest.x;
      const dy = (player.y + PLAYER_SIZE/2) - chest.y;
      
      if (Math.abs(dx) < size + PLAYER_SIZE/2 && Math.abs(dy) < size + PLAYER_SIZE/2) {
        // Choca con cofre
        const dist = Math.sqrt(dx*dx + dy*dy) || 1;
        const nx = dx / dist;
        const ny = dy / dist;
        
        // Knockback en dirección exactamente opuesta a la colisión
        const pushX = player.x + nx * KNOCKBACK_FORCE;
        const pushY = player.y + ny * KNOCKBACK_FORCE;
        if (isWalkable(pushX, player.y, PLAYER_SIZE)) player.x = pushX;
        if (isWalkable(player.x, pushY, PLAYER_SIZE)) player.y = pushY;
        
        // Reducir velocidad al chocar
        player.proximitySlowMult = Math.min(player.proximitySlowMult, 0.55);
        
        const now = Date.now();
        if (!chest.lastHitBy) chest.lastHitBy = {};
        chest.lastHitBy[player.id] = now;
        
        // Sin cooldown para abrir rápido
        chest.hp -= 1;
        
        if (chest.hp <= 0) {
          delete state.chests[cid];
          
          const dropCount = 1 + Math.floor(Math.random() * 3);
          
          // Elegir tipos de objetos únicos (sin repetir slot)
          const availableSlots = ['weapon', 'helmet', 'chestplate', 'ring'];
          for(let i = availableSlots.length - 1; i > 0; i--) {
             const j = Math.floor(Math.random() * (i + 1));
             [availableSlots[i], availableSlots[j]] = [availableSlots[j], availableSlots[i]];
          }
          
          // Encontrar al jugador que abrió el cofre (el que está más cerca)
          let openerPlayer = null;
          let openerDist = Infinity;
          for (const pid of playerIds) {
            const p = state.players[pid];
            if (!p) continue;
            const odx = (p.x + PLAYER_SIZE/2) - chest.x;
            const ody = (p.y + PLAYER_SIZE/2) - chest.y;
            const od = Math.sqrt(odx*odx + ody*ody);
            if (od < openerDist) { openerDist = od; openerPlayer = p; }
          }

          // 1. Botín Garantizado: ORO
          const goldDropId = 'drop_' + nextDropId++;
          let goldX = chest.x;
          let goldY = chest.y;
          for(let tries=0; tries<25; tries++) {
            const angle = Math.random() * Math.PI * 2;
            const dist = 50 + Math.random() * 30; // Mínimo 50px de distancia
            const tx = chest.x + Math.cos(angle) * dist;
            const ty = chest.y + Math.sin(angle) * dist;
            
            const dxP = (player.x + PLAYER_SIZE/2) - tx;
            const dyP = (player.y + PLAYER_SIZE/2) - ty;
            if (Math.sqrt(dxP*dxP + dyP*dyP) > 48 && isWalkable(tx, ty, 20)) { 
               goldX = tx; 
               goldY = ty; 
               break; 
            }
          }
          state.droppedItems[goldDropId] = {
            id: goldDropId,
            item: { slot: 'gold', amount: Math.floor(50 + Math.random() * 100) }, // 50 a 150 oro
            x: goldX,
            y: goldY,
            spawnX: chest.x,
            spawnY: chest.y,
            spawnTime: Date.now()
          };

          // 2. Botín Aleatorio: Equipamiento
          for (let i = 0; i < dropCount; i++) {
            const chosenSlot = availableSlots[i];
            const slotItems = SHOP_ITEMS.filter(item => item.slot === chosenSlot || item.type === chosenSlot);
            const randItem = slotItems[Math.floor(Math.random() * slotItems.length)];

            const dropId = 'drop_' + nextDropId++;
            
            // Buscar lugar caminable fuera del rango de auto-loot
            let finalX = chest.x;
            let finalY = chest.y;
            for(let tries=0; tries<25; tries++) {
              const angle = Math.random() * Math.PI * 2;
              const dist = 35 + Math.random() * 20;
              const tx = chest.x + Math.cos(angle) * dist;
              const ty = chest.y + Math.sin(angle) * dist;
              const dxP = (player.x + PLAYER_SIZE/2) - tx;
              const dyP = (player.y + PLAYER_SIZE/2) - ty;
              if (Math.sqrt(dxP*dxP + dyP*dyP) > 20 && isWalkable(tx, ty, 20)) {
                finalX = tx;
                finalY = ty;
                break;
              }
            }

            // Siempre tirar el item (nunca convertir a oro)
            state.droppedItems[dropId] = {
              id: dropId,
              item: randItem,
              x: finalX,
              y: finalY,
              spawnX: chest.x,
              spawnY: chest.y,
              spawnTime: Date.now()
            };
          }
        }
      }
    }
    
    // --- Colisión con Árboles (indestructibles, solo pushback y vibración) ---
    for (const tid in state.trees) {
      const tree = state.trees[tid];
      const isWall = tree.variant && tree.variant.startsWith('wall');
      const TREE_HB_HW = isWall ? 22 : 12;
      const TREE_HB_HH = isWall ? 6 : 7;
      const hbCX = tree.x;
      const hbCY = tree.y + 22; // centro del tronco
      
      const playerCX = player.x + PLAYER_SIZE / 2;
      const playerCY = player.y + PLAYER_SIZE / 2;
      
      const dx = playerCX - hbCX;
      const dy = playerCY - hbCY;
      
      if (Math.abs(dx) < TREE_HB_HW + PLAYER_SIZE/2 && Math.abs(dy) < TREE_HB_HH + PLAYER_SIZE/2) {
        const dist = Math.sqrt(dx*dx + dy*dy) || 1;
        const nx = dx / dist;
        const ny = dy / dist;
        
        const pushX = player.x + nx * KNOCKBACK_FORCE;
        const pushY = player.y + ny * KNOCKBACK_FORCE;
        if (isWalkable(pushX, player.y, PLAYER_SIZE)) player.x = pushX;
        if (isWalkable(player.x, pushY, PLAYER_SIZE)) player.y = pushY;
        
        // Reducir velocidad al chocar (igual que con paredes)
        player.proximitySlowMult = Math.min(player.proximitySlowMult, 0.55);
        
        if (!tree.lastHitBy) tree.lastHitBy = {};
        tree.lastHitBy[player.id] = Date.now();
      }
    }

    // --- Colisión con Obstáculos (stone1, stone2, btree1, cactus1, walls) ---
    for (const oid in state.obstacles) {
      const obs = state.obstacles[oid];
      // Walls tienen hitbox más ancho
      const isWall = obs.variant && obs.variant.startsWith('wall');
      const OB_HB_HW = isWall ? 18 : 12;
      const OB_HB_HH = isWall ? 6 : 7;
      const hbCX = obs.x;
      const hbCY = obs.y + 22;

      const playerCX = player.x + PLAYER_SIZE / 2;
      const playerCY = player.y + PLAYER_SIZE / 2;
      const dx = playerCX - hbCX;
      const dy = playerCY - hbCY;

      if (Math.abs(dx) < OB_HB_HW + PLAYER_SIZE/2 && Math.abs(dy) < OB_HB_HH + PLAYER_SIZE/2) {
        const dist = Math.sqrt(dx*dx + dy*dy) || 1;
        const nx = dx / dist;
        const ny = dy / dist;
        const pushX = player.x + nx * KNOCKBACK_FORCE;
        const pushY = player.y + ny * KNOCKBACK_FORCE;
        if (isWalkable(pushX, player.y, PLAYER_SIZE)) player.x = pushX;
        if (isWalkable(player.x, pushY, PLAYER_SIZE)) player.y = pushY;

        player.proximitySlowMult = Math.min(player.proximitySlowMult, 0.55);

        if (!obs.lastHitBy) obs.lastHitBy = {};
        const now = Date.now();
        if (!obs.lastHitBy[player.id] || now - obs.lastHitBy[player.id] > 500) {
          obs.lastHitBy[player.id] = now;
          
          if (obs.variant && obs.variant.startsWith('veta')) {
            obs.hp = (obs.hp || 3) - 1;
            if (obs.hp <= 0) {
              const dropCount = 1 + Math.floor(Math.random() * 3);
              const isIron = obs.variant === 'vetahierro';
              for (let i = 0; i < dropCount; i++) {
                const dropId = 'drop_' + nextDropId++;
                let finalX = obs.x;
                let finalY = obs.y;
                for(let tries=0; tries<10; tries++) {
                  const angle = Math.random() * Math.PI * 2;
                  const dist = 15 + Math.random() * 20;
                  const tx = obs.x + Math.cos(angle)*dist;
                  const ty = obs.y + Math.sin(angle)*dist;
                  if (isWalkable(tx, ty, 10)) { finalX = tx; finalY = ty; break; }
                }
                state.droppedItems[dropId] = {
                  id: dropId,
                  item: { 
                    id: isIron ? 'ore2' : 'ore1', 
                    name: isIron ? 'Mineral de Hierro' : 'Mineral de Oro', 
                    slot: 'resource', 
                    amount: 1, 
                    price: isIron ? 15 : 20 
                  },
                  x: finalX,
                  y: finalY,
                  spawnX: obs.x,
                  spawnY: obs.y,
                  spawnTime: Date.now() + i * 150
                };
              }
              delete state.obstacles[oid];
              continue;
            }
          }
        }

        // Daño del cactus (5 HP cada 1 segundo)
        if (obs.isCactus) {
          const lastDmgKey = 'cactus_dmg_' + oid;
          if (!player[lastDmgKey] || Date.now() - player[lastDmgKey] > 1000) {
            player.hp = Math.max(0, player.hp - 5);
            player[lastDmgKey] = Date.now();
            // Notificar daño
            if (state.players[player.id]) {
              io.to(player.id).emit('playerHit', { type: 'cactus', damage: 5 });
            }
          }
        }
      }
    }
    
    // --- Autoloot (Items en el piso) ---
    for (const did in state.droppedItems) {
      const drop = state.droppedItems[did];

      // Delay pickup if recently spawned (for animation)
      if (Date.now() - (drop.spawnTime || 0) < 500) continue;

      const dx = (player.x + PLAYER_SIZE/2) - drop.x;
      const dy = (player.y + PLAYER_SIZE/2) - drop.y;
      const dist = Math.sqrt(dx*dx + dy*dy);
      
      // Radio de recolección
      if (dist < 18) {
        // Recoger
        const slot = drop.item.slot;
        
        if (slot === 'gold') {
          player.gold += drop.item.amount;
          io.to(id).emit('floatingText', { x: player.x, y: player.y - 20, text: `+${drop.item.amount} 🪙`, color: '#fbbf24' });
          io.to(id).emit('inventoryUpdate', { equipment: player.equipment, gold: player.gold });
          delete state.droppedItems[did];
        } else if (slot === 'resource') {
          let added = false;
          // 1. Buscar stack existente (amount < 24)
            for (let i = 0; i < 20; i++) {
              const invSlot = `inv${i}`;
              const currentItem = player.equipment[invSlot];
              if (currentItem && currentItem.id === drop.item.id && currentItem.amount < 24) {
                const space = 24 - currentItem.amount;
                const toAdd = Math.min(space, drop.item.amount);
                currentItem.amount += toAdd;
                drop.item.amount -= toAdd;
                added = true;
                if (drop.item.amount <= 0) break;
              }
            }
            // 2. Si sobra, buscar slot vacío
            if (drop.item.amount > 0) {
              for (let i = 0; i < 20; i++) {
                const invSlot = `inv${i}`;
                if (!player.equipment[invSlot]) {
                  player.equipment[invSlot] = { ...drop.item };
                  drop.item.amount = 0;
                  added = true;
                  break;
                }
              }
            }

            if (added && drop.item.amount <= 0) {
              io.to(id).emit('inventoryUpdate', { equipment: player.equipment, gold: player.gold });
              delete state.droppedItems[did];
            }
            // Si quedó algo en drop.item.amount, no se elimina del piso (inventario lleno)
          } else {
            let equipSlot = slot;
            if (slot === 'ring') {
              // Buscar el primer slot de anillo libre, o el con el anillo mas barato
              if (!player.equipment.ring1) {
                equipSlot = 'ring1';
              } else if (!player.equipment.ring2) {
                equipSlot = 'ring2';
              } else {
                // Ambos ocupados: comparar precios
                const r1price = player.equipment.ring1 ? player.equipment.ring1.price : 0;
                const r2price = player.equipment.ring2 ? player.equipment.ring2.price : 0;
                equipSlot = r1price <= r2price ? 'ring1' : 'ring2';
              }
            }
            const currentItem = player.equipment[equipSlot];
            
            if (!currentItem) {
              // Slot vacío → equipar directamente
              player.equipment[equipSlot] = drop.item;
              player.statsTotal = calculateTotalStats(player);
              io.to(id).emit('notification', { message: 'Equipaste: ' + drop.item.name, type: 'success' });
              io.to(id).emit('inventoryUpdate', { equipment: player.equipment, gold: player.gold });
              delete state.droppedItems[did];
            } else {
              // Slot ocupado → guardar en mochila
              let storedInBackpack = false;
              for (let i = 0; i < 20; i++) {
                const invSlot = `inv${i}`;
                if (!player.equipment[invSlot]) {
                  player.equipment[invSlot] = { ...drop.item };
                  player.statsTotal = calculateTotalStats(player);
                  io.to(id).emit('inventoryUpdate', { equipment: player.equipment, gold: player.gold });
                  delete state.droppedItems[did];
                  storedInBackpack = true;
                  break;
                }
              }
              // Si la mochila está llena, el item queda en el piso
            }
          }
        }
      }
    }

  // Fase 2: Colisiones (Combate Melee)
  for (let i = 0; i < playerIds.length; i++) {
    for (let j = i + 1; j < playerIds.length; j++) {
      const p1 = state.players[playerIds[i]];
      const p2 = state.players[playerIds[j]];

      if (!p1 || !p2) continue;

      const c1 = { x: p1.x + PLAYER_SIZE / 2, y: p1.y + PLAYER_SIZE / 2 };
      const c2 = { x: p2.x + PLAYER_SIZE / 2, y: p2.y + PLAYER_SIZE / 2 };

      const dx = c2.x - c1.x;
      const dy = c2.y - c1.y;
      const distance = Math.sqrt(dx * dx + dy * dy);

      if (distance < PLAYER_SIZE) {
        const nx = distance === 0 ? 1 : dx / distance;
        const ny = distance === 0 ? 0 : dy / distance;

        p1.x -= nx * KNOCKBACK_FORCE;
        p1.y -= ny * KNOCKBACK_FORCE;
        p2.x += nx * KNOCKBACK_FORCE;
        p2.y += ny * KNOCKBACK_FORCE;

        const isCrit1 = Math.random() < p1.statsTotal.critChance;
        let dmg1 = Math.max(1, p1.statsTotal.attack - p2.statsTotal.defense);
        if (isCrit1) dmg1 = Math.floor(dmg1 * p1.statsTotal.critDamage);

        const isCrit2 = Math.random() < p2.statsTotal.critChance;
        let dmg2 = Math.max(1, p2.statsTotal.attack - p1.statsTotal.defense);
        if (isCrit2) dmg2 = Math.floor(dmg2 * p2.statsTotal.critDamage);
        
        p2.hp -= dmg1;
        p1.hp -= dmg2;

        const handleDeath = (victim, killer) => {
          if (!state.players[killer.id]) return; 
          
          killer.score += 1;
          killer.kills += 1;
          
          const expGained = 20 + (victim.level * 5);
          const goldGained = 10 + (victim.level * 3);
          
          killer.gold += goldGained;
          io.to(killer.id).emit('notification', { message: `⚔️ ¡Mataste a ${victim.name || victim.id.substring(0,4)}!`, type: 'success' });
          io.to(killer.id).emit('floatingText', { x: victim.x, y: victim.y, text: `+${expGained} XP`, color: '#a855f7' });
          io.to(killer.id).emit('floatingText', { x: victim.x, y: victim.y + 15, text: `+${goldGained} 🪙`, color: '#fbbf24' });
          syncInventory(killer.id);
          addExp(killer.id, expGained);

          io.emit('notification', { message: `💀 ${killer.name || killer.id.substring(0,4)} mató a ${victim.name || victim.id.substring(0,4)}`, type: 'error' });
        };

        const p1Dead = p1.hp <= 0;
        const p2Dead = p2.hp <= 0;

        if (p1Dead && state.players[p1.id]) {
          handleDeath(p1, p2);
          
          const keepRPG = {
            level: p1.level, exp: p1.exp, expToNext: p1.expToNext, gold: 0, statsBase: { ...p1.statsBase },
            characterId: p1.characterId, name: p1.name, charClass: p1.charClass, color: p1.color
          };
          const s = p1.score;
          delete state.players[p1.id];
          io.to(p1.id).emit('playerDied', { respawnTime: RESPAWN_TIME });
          if (respawnTimers[p1.id]) clearTimeout(respawnTimers[p1.id]);
          respawnTimers[p1.id] = setTimeout(() => spawnPlayer(p1.id, s, keepRPG), RESPAWN_TIME);
        }

        if (p2Dead && state.players[p2.id]) {
          handleDeath(p2, p1);
          
          const keepRPG = {
            level: p2.level, exp: p2.exp, expToNext: p2.expToNext, gold: 0, statsBase: { ...p2.statsBase },
            characterId: p2.characterId, name: p2.name, charClass: p2.charClass, color: p2.color
          };
          const s = p2.score;
          delete state.players[p2.id];
          io.to(p2.id).emit('playerDied', { respawnTime: RESPAWN_TIME });
          if (respawnTimers[p2.id]) clearTimeout(respawnTimers[p2.id]);
          respawnTimers[p2.id] = setTimeout(() => spawnPlayer(p2.id, s, keepRPG), RESPAWN_TIME);
        }

        io.emit('playerHit', { px: (c1.x+c2.x)/2, py: (c1.y+c2.y)/2 });
      }
    }
  }

  // --- Fase 3: IA y Combate de Mobs ---
  mobFrameTick++;
  const shouldAdvanceFrame = (mobFrameTick % MOB_FRAME_TICKS === 0);

  for (let mob of state.mobs) {
    if (!mob.alive) continue;

    // Encontrar jugador más cercano
    let closestPlayer = null;
    let closestDist = Infinity;
    for (const pid of playerIds) {
      const p = state.players[pid];
      if (!p) continue;
      const dx = (p.x + PLAYER_SIZE / 2) - (mob.x + MOB_WIDTH / 2);
      const dy = (p.y + PLAYER_SIZE / 2) - (mob.y + MOB_HEIGHT / 2);
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < closestDist) { closestDist = dist; closestPlayer = p; }
    }

    let moving = false;
    const chaseRange = mob.chaseRange || SLIME_CHASE_RANGE;

    if (closestPlayer && closestDist < chaseRange) {
      // CHASE
      mob.state = 'chase';
      mob.targetPlayerId = closestPlayer.id;
      const dx = (closestPlayer.x + PLAYER_SIZE / 2) - (mob.x + MOB_WIDTH / 2);
      const dy = (closestPlayer.y + PLAYER_SIZE / 2) - (mob.y + MOB_HEIGHT / 2);
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > 1) {
        const nx = dx / dist;
        const ny = dy / dist;

        if (mob.type === 'golem') {
          // === GOLEM STEERING: usa isGolemClear para detectar objetos antes de tocarlos ===
          if (mob.steerAngle === undefined) mob.steerAngle = 0;
          if (mob.steerDir === undefined) mob.steerDir = 1;

          const baseAngle = Math.atan2(ny, nx);
          const testAngle = baseAngle + mob.steerAngle;
          const steerNx = Math.cos(testAngle);
          const steerNy = Math.sin(testAngle);
          const nXPos = mob.x + steerNx * mob.chaseSpeed;
          const nYPos = mob.y + steerNy * mob.chaseSpeed;

          const pathClear = isGolemClear(nXPos, nYPos);

          if (pathClear) {
            // Camino libre → avanzar y reducir steerAngle hacia 0
            mob.x = nXPos;
            mob.y = nYPos;
            mob.steerAngle *= 0.80;
            if (Math.abs(mob.steerAngle) < 0.04) mob.steerAngle = 0;
          } else {
            // Obstaculizado → girar el ángulo de avance
            mob.steerAngle += mob.steerDir * 0.20;
            if (Math.abs(mob.steerAngle) > Math.PI) {
              mob.steerDir *= -1;
              mob.steerAngle = mob.steerDir * 0.15;
            }
            // Intentar moverse con el ángulo actualizado
            const sa = baseAngle + mob.steerAngle;
            const sx = mob.x + Math.cos(sa) * mob.chaseSpeed;
            const sy = mob.y + Math.sin(sa) * mob.chaseSpeed;
            if (isGolemClear(sx, sy)) { mob.x = sx; mob.y = sy; }
            else if (isGolemClear(sx, mob.y)) { mob.x = sx; }
            else if (isGolemClear(mob.x, sy)) { mob.y = sy; }
          }
        } else {
          // Slime / Ghost: movimiento directo original
          const nXPos = mob.x + nx * mob.chaseSpeed;
          const nYPos = mob.y + ny * mob.chaseSpeed;
          if (isWalkableRect(nXPos, mob.y, MOB_WIDTH, MOB_HEIGHT)) mob.x = nXPos;
          if (isWalkableRect(mob.x, nYPos, MOB_WIDTH, MOB_HEIGHT)) mob.y = nYPos;
        }

        moving = true;
        // Dirección para sprite
        if (Math.abs(dx) > Math.abs(dy)) {
          mob.direction = dx > 0 ? 'right' : 'left';
        } else {
          mob.direction = dy > 0 ? 'down' : 'up';
        }
      }
    } else {
      // IDLE / WANDER
      if (mob.state === 'chase') {
        mob.moveTimer = 0; // Forzar nuevo wander inmediatamente para arreglar dirección
      }
      mob.state = 'idle';
      mob.targetPlayerId = null;
      mob.moveTimer--;
      if (mob.moveTimer <= 0) {
        const dirs = [[-1,0,'left'],[1,0,'right'],[0,-1,'up'],[0,1,'down']]; // Sin opción de quedarse quieto
        const chosen = dirs[Math.floor(Math.random() * dirs.length)];
        mob.moveDirX = chosen[0];
        mob.moveDirY = chosen[1];
        mob.direction = chosen[2];
        mob.moveTimer = 50 + Math.floor(Math.random() * 100);
      }
      if (mob.moveDirX !== 0 || mob.moveDirY !== 0) {
        const nXPos = mob.x + mob.moveDirX * mob.speed;
        const nYPos = mob.y + mob.moveDirY * mob.speed;
        
        // Si choca contra la pared al hacer wander, que cambie de dirección antes
        if (!isWalkableRect(nXPos, mob.y, MOB_WIDTH, MOB_HEIGHT) || !isWalkableRect(mob.x, nYPos, MOB_WIDTH, MOB_HEIGHT)) {
          mob.moveTimer = 0;
          mob.stuckFrames = (mob.stuckFrames || 0) + 1;
          // Anti-stuck: si lleva muchos frames bloqueado, teletransportar a zona segura
          if (mob.stuckFrames > 30) {
            mob.stuckFrames = 0;
            // Buscar posición libre alrededor
            for (let attempt = 0; attempt < 12; attempt++) {
              const ang = (attempt / 12) * Math.PI * 2;
              const nx = mob.x + Math.cos(ang) * 60;
              const ny = mob.y + Math.sin(ang) * 60;
              if (isWalkableRect(nx, ny, MOB_WIDTH, MOB_HEIGHT)) {
                mob.x = nx;
                mob.y = ny;
                mob.moveTimer = 0;
                break;
              }
            }
          }
        } else {
          mob.stuckFrames = 0;
          mob.x = nXPos;
          mob.y = nYPos;
          moving = true;
        }
      }
    }

    // Limites del mapa
    mob.x = Math.max(0, Math.min(WORLD_WIDTH - MOB_WIDTH, mob.x));
    mob.y = Math.max(0, Math.min(WORLD_HEIGHT - MOB_HEIGHT, mob.y));

    // --- Colisión de mobs con Árboles (solo slime/ghost) ---
    if (mob.type !== 'golem') {
      for (const tid in state.trees) {
        const tree = state.trees[tid];
        const TREE_HB_HW = 12;
        const TREE_HB_HH = 7;
        const hbCY = tree.y + 22;
        const mobCX = mob.x + MOB_WIDTH / 2;
        const mobCY = mob.y + MOB_HEIGHT / 2;
        const dx = mobCX - tree.x;
        const dy = mobCY - hbCY;
        if (Math.abs(dx) < TREE_HB_HW + MOB_WIDTH/2 && Math.abs(dy) < TREE_HB_HH + MOB_HEIGHT/2) {
          const dist = Math.sqrt(dx*dx + dy*dy) || 1;
          mob.x += (dx / dist) * 14;
          mob.y += (dy / dist) * 14;
        }
      }

      // --- Colisión de mobs con Cofres ---
      for (const cid in state.chests) {
        const chest = state.chests[cid];
        const size = 12;
        const mobCX = mob.x + MOB_WIDTH / 2;
        const mobCY = mob.y + MOB_HEIGHT / 2;
        const dx = mobCX - chest.x;
        const dy = mobCY - chest.y;
        if (Math.abs(dx) < size + MOB_WIDTH/2 && Math.abs(dy) < size + MOB_HEIGHT/2) {
          const dist = Math.sqrt(dx*dx + dy*dy) || 1;
          mob.x += (dx / dist) * 14;
          mob.y += (dy / dist) * 14;
        }
      }

      // --- Colisión de mobs con Obstáculos ---
      for (const oid in state.obstacles) {
        const obs = state.obstacles[oid];
        const OB_HB_HW = 12;
        const OB_HB_HH = 7;
        const hbCY = obs.y + 22;
        const mobCX = mob.x + MOB_WIDTH / 2;
        const mobCY = mob.y + MOB_HEIGHT / 2;
        const dx = mobCX - obs.x;
        const dy = mobCY - hbCY;
        if (Math.abs(dx) < OB_HB_HW + MOB_WIDTH/2 && Math.abs(dy) < OB_HB_HH + MOB_HEIGHT/2) {
          const dist = Math.sqrt(dx*dx + dy*dy) || 1;
          mob.x += (dx / dist) * 14;
          mob.y += (dy / dist) * 14;
        }
      }
    } // golem usa steering, no push

    if (shouldAdvanceFrame) {
      if (moving) {
        mob.frame++;
        if (mob.frame > 3 || mob.frame < 1) mob.frame = 1;
      } else {
        mob.frame = 0;
      }
    }

    // Colision con jugadores (doble hitbox: imán exterior + colisión interior)
    for (const pid of playerIds) {
      const player = state.players[pid];
      if (!player) continue;

      const mc = { x: mob.x + MOB_WIDTH / 2, y: mob.y + MOB_HEIGHT / 2 };
      const pc = { x: player.x + PLAYER_SIZE / 2, y: player.y + PLAYER_SIZE / 2 };
      const dx = pc.x - mc.x;
      const dy = pc.y - mc.y;
      const dist = Math.sqrt(dx * dx + dy * dy);

      // Zona imán (ATTRACT): reduce velocidad y empuja suavemente hacia la colisión
      const attractDist = (Math.max(MOB_WIDTH, MOB_HEIGHT) + PLAYER_ATTRACT_SIZE) / 2;
      const hardDist = (Math.max(MOB_WIDTH, MOB_HEIGHT) + PLAYER_SIZE) / 2;

      if (dist < attractDist) {
        // Aplicar slow en la zona imán
        player.proximitySlowMult = Math.min(player.proximitySlowMult ?? 1.0, 0.65);
        
        // Imán suave: empujar levemente al jugador hacia el mob (para forzar colisión real)
        if (dist > hardDist && dist > 0.1) {
          const pullStrength = 0.8; // px por tick de atracción
          const nx = dx / dist;
          const ny = dy / dist;
          const pullX = player.x - nx * pullStrength;
          const pullY = player.y - ny * pullStrength;
          if (isWalkable(pullX, player.y, PLAYER_SIZE)) player.x = pullX;
          if (isWalkable(player.x, pullY, PLAYER_SIZE)) player.y = pullY;
        }
      }

      if (dist < hardDist) {
        // Knockback exactamente opuesto al ángulo de colisión
        const angle = Math.atan2(dy, dx);
        const pushPx = player.x + Math.cos(angle) * KNOCKBACK_FORCE;
        const pushPy = player.y + Math.sin(angle) * KNOCKBACK_FORCE;
        if (isWalkable(pushPx, player.y, PLAYER_SIZE)) player.x = pushPx;
        if (isWalkable(player.x, pushPy, PLAYER_SIZE)) player.y = pushPy;
        
        const pushMx = mob.x - Math.cos(angle) * KNOCKBACK_FORCE;
        const pushMy = mob.y - Math.sin(angle) * KNOCKBACK_FORCE;
        if (mob.type !== 'golem') {
          if (isWalkableRect(pushMx, mob.y, MOB_WIDTH, MOB_HEIGHT)) mob.x = pushMx;
          if (isWalkableRect(mob.x, pushMy, MOB_WIDTH, MOB_HEIGHT)) mob.y = pushMy;
        }
        
        // Slow por impacto
        player.proximitySlowMult = Math.min(player.proximitySlowMult ?? 1.0, 0.4);
        
        const dmgToPlayer = Math.max(1, mob.attack - Math.floor(player.statsTotal.defense * 0.5));
        const dmgToMob = Math.max(1, player.statsTotal.attack - Math.floor(mob.defense * 0.5));

        player.hp -= dmgToPlayer;
        mob.hp -= dmgToMob;

        io.emit('playerHit', { px: (mc.x + pc.x) / 2, py: (mc.y + pc.y) / 2 });

        // Muerte del jugador por mob
        if (player.hp <= 0 && state.players[pid]) {
          const keepRPG = {
            level: player.level, exp: player.exp, expToNext: player.expToNext,
            gold: 0, statsBase: { ...player.statsBase },
            characterId: player.characterId,
            name: player.name,
            charClass: player.charClass,
            color: player.color
          };
          const s = player.score;
          delete state.players[pid];
          io.to(pid).emit('playerDied', { respawnTime: RESPAWN_TIME });
          const mobName = mob.type === 'ghost' ? 'fantasma' : mob.type === 'golem' ? 'gólem' : 'slime';
          io.emit('notification', { message: `💀 Un ${mobName} mató a ${player.name || pid.substring(0,4)}`, type: 'error' });
          if (respawnTimers[pid]) clearTimeout(respawnTimers[pid]);
          respawnTimers[pid] = setTimeout(() => spawnPlayer(pid, s, keepRPG), RESPAWN_TIME);
        }

        // Muerte del mob
        if (mob.hp <= 0 && mob.alive) {
          mob.alive = false;
          mob.hp = 0;
          const mobName = mob.type === 'ghost' ? 'fantasma' : mob.type === 'golem' ? 'gólem' : 'slime';
          // Drop de oro en el piso con pequeña animación (varias monedas)
          // Total de oro random (Slime ~10-22, Fantasma ~25-37)
          let totalGold = mob.goldDrop + Math.floor(Math.random() * 13);
          let remainingGold = totalGold;
          let coinIndex = 0;

          while (remainingGold > 0) {
            // Buscar posición caminable para la moneda (reintentar hasta 10 veces)
            let goldX = mob.x;
            let goldY = mob.y;
            for (let tries = 0; tries < 10; tries++) {
              const angle = Math.random() * Math.PI * 2;
              const dist = 15 + Math.random() * 25;
              const tx = mob.x + Math.cos(angle) * dist;
              const ty = mob.y + Math.sin(angle) * dist;
              if (isWalkable(tx, ty, 10) && isNotBlockedByObjects(tx, ty)) {
                goldX = tx;
                goldY = ty;
                break;
              }
            }

            // Cada moneda vale un número aleatorio (ej. 5 a 11)
            let coinAmount = 5 + Math.floor(Math.random() * 7);
            if (coinAmount > remainingGold) coinAmount = remainingGold;
            remainingGold -= coinAmount;

            const goldDropId = 'drop_' + nextDropId++;
            state.droppedItems[goldDropId] = {
              id: goldDropId,
              item: { slot: 'gold', amount: coinAmount },
              x: goldX, y: goldY,
              spawnX: mob.x, spawnY: mob.y,
              spawnTime: Date.now() + (coinIndex * 100) // delay para que salten espaciadas
            };
            coinIndex++;
          }

          // === NUEVO: DROP DE ESENCIAS ===
          let essenceAmount = Math.floor(Math.random() * 3); // 0, 1 o 2
          for (let i = 0; i < essenceAmount; i++) {
            let essX = mob.x;
            let essY = mob.y;
            for (let tries = 0; tries < 10; tries++) {
              const angle = Math.random() * Math.PI * 2;
              const dist = 15 + Math.random() * 25;
              const tx = mob.x + Math.cos(angle) * dist;
              const ty = mob.y + Math.sin(angle) * dist;
              if (isWalkable(tx, ty, 10) && isNotBlockedByObjects(tx, ty)) {
                essX = tx; essY = ty;
                break;
              }
            }
            const essDropId = 'drop_' + nextDropId++;
            
            let essenceItem;
            if (mob.type === 'golem') {
              essenceItem = { id: 'superior_essence', name: 'Esencia Mágica Superior', slot: 'resource', amount: 1 };
            } else {
              essenceItem = { id: 'essence', name: 'Esencia', slot: 'resource', amount: 1 };
            }

            state.droppedItems[essDropId] = {
              id: essDropId,
              item: essenceItem,
              x: essX, y: essY,
              spawnX: mob.x, spawnY: mob.y,
              spawnTime: Date.now() + (coinIndex * 100)
            };
            coinIndex++;
          }

          // Recompensar al jugador con XP si sigue vivo
          if (state.players[pid]) {
            io.to(pid).emit('floatingText', { x: mob.x, y: mob.y, text: `+${mob.expDrop} XP`, color: '#a855f7' });
            addExp(pid, mob.expDrop);
          }
          // Respawn del mob
          const mobId = mob.id;
          const mobType = mob.type;
          if (mobRespawnTimers[mobId]) clearTimeout(mobRespawnTimers[mobId]);
          mobRespawnTimers[mobId] = setTimeout(() => {
            const idx = state.mobs.findIndex(m => m.id === mobId);
            if (idx !== -1) {
              if (mobType === 'ghost') {
                state.mobs[idx] = spawnGhost(mobId);
              } else if (mobType === 'golem') {
                const newGolem = spawnGolem(mobId);
                // Respawn at home zone if it had one
                if (mob.homeZone) {
                  newGolem.x = mob.homeZone.x;
                  newGolem.y = mob.homeZone.y;
                  newGolem.homeZone = mob.homeZone;
                }
                state.mobs[idx] = newGolem;
              } else {
                state.mobs[idx] = spawnSlime(mobId);
              }
            }
          }, mobType === 'golem' ? SLIME_RESPAWN_TIME * 3 : SLIME_RESPAWN_TIME);
        }

        break; // Un slime solo choca con un jugador por tick
      }
    }
  }

  // --- Fase 4: Colisiones entre Mobs ---
  for (let i = 0; i < state.mobs.length; i++) {
    for (let j = i + 1; j < state.mobs.length; j++) {
      const m1 = state.mobs[i];
      const m2 = state.mobs[j];
      if (!m1.alive || !m2.alive) continue;

      const c1 = { x: m1.x + MOB_WIDTH / 2, y: m1.y + MOB_HEIGHT / 2 };
      const c2 = { x: m2.x + MOB_WIDTH / 2, y: m2.y + MOB_HEIGHT / 2 };
      const dx = c2.x - c1.x;
      const dy = c2.y - c1.y;
      const distance = Math.sqrt(dx * dx + dy * dy);

      if (distance < Math.max(MOB_WIDTH, MOB_HEIGHT)) {
        const nx = distance === 0 ? 1 : dx / distance;
        const ny = distance === 0 ? 0 : dy / distance;
        const pushForce = 2; // Repulsión suave para que no se superpongan

        m1.x -= nx * pushForce;
        m1.y -= ny * pushForce;
        m2.x += nx * pushForce;
        m2.y += ny * pushForce;
      }
    }
  }

  // --- FOV (Field of View) Culling Espacial ---
  // Tamaño máximo de la pantalla + margen. 1200px es suficiente para resoluciones anchas.
  const VIEW_DIST = 1200; 
  const VIEW_DIST_SQ = VIEW_DIST * VIEW_DIST;

  for (const pid of playerIds) {
    const p = state.players[pid];
    if (!p) continue;

    // Filtrar mobs visibles
    const localMobs = state.mobs.filter(m => {
      if (!m.alive) return false;
      const dx = m.x - p.x;
      const dy = m.y - p.y;
      return (dx * dx + dy * dy) < VIEW_DIST_SQ;
    });

    // Filtrar jugadores visibles
    const localPlayers = {};
    for (const opid in state.players) {
      const op = state.players[opid];
      const dx = op.x - p.x;
      const dy = op.y - p.y;
      if ((dx * dx + dy * dy) < VIEW_DIST_SQ) {
        // Delta Compression Básica: no enviar todo el inventario/stats de otros jugadores
        if (opid === pid) {
          localPlayers[opid] = op;
        } else {
          localPlayers[opid] = {
            id: op.id,
            name: op.name,
            charClass: op.charClass,
            x: op.x,
            y: op.y,
            hp: op.hp,
            maxHp: op.statsTotal?.maxHp || 100,
            level: op.level,
            color: op.color,
            direction: op.direction,
            frame: op.frame,
          };
        }
      }
    }

    // Filtrar cofres visibles
    const localChests = {};
    for (const cid in state.chests) {
      const c = state.chests[cid];
      const dx = c.x - p.x;
      const dy = c.y - p.y;
      if ((dx * dx + dy * dy) < VIEW_DIST_SQ) {
        localChests[cid] = c;
      }
    }

    // Filtrar items tirados visibles
    const localDrops = {};
    for (const did in state.droppedItems) {
      const d = state.droppedItems[did];
      const dx = d.x - p.x;
      const dy = d.y - p.y;
      if ((dx * dx + dy * dy) < VIEW_DIST_SQ) {
        localDrops[did] = d;
      }
    }

    // Filtrar árboles visibles
    const localTrees = {};
    for (const tid in state.trees) {
      const t = state.trees[tid];
      const dx = t.x - p.x;
      const dy = t.y - p.y;
      if ((dx * dx + dy * dy) < VIEW_DIST_SQ) {
        localTrees[tid] = t;
      }
    }

    // Filtrar obstáculos visibles
    const localObstacles = {};
    for (const oid in state.obstacles) {
      const ob = state.obstacles[oid];
      const dx = ob.x - p.x;
      const dy = ob.y - p.y;
      if ((dx * dx + dy * dy) < VIEW_DIST_SQ) {
        localObstacles[oid] = ob;
      }
    }

    const localState = {
      players: localPlayers,
      mobs: localMobs,
      chests: localChests,
      droppedItems: localDrops,
      trees: localTrees,
      obstacles: localObstacles,
      chat: state.chat,
    };

    io.to(pid).emit('world', localState);
  }
}, 50);

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Servidor escuchando en el puerto ${PORT}`);
});
