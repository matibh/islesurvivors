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
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.html') || filePath.endsWith('.glb')) {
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

function hashCode(str) {
  if (!str) return 0;
  let hash = 0;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    hash = ((hash << 5) - hash) + s.charCodeAt(i);
    hash |= 0;
  }
  return hash;
}

// --- GAME CONSTANTS ---
const WORLD_WIDTH = 14000;
const WORLD_HEIGHT = 9000;
const TILE_SIZE = 40;
const COLS = Math.floor(WORLD_WIDTH / TILE_SIZE);
const ROWS = Math.floor(WORLD_HEIGHT / TILE_SIZE);
const CHUNK_SIZE = 1000; // px por chunk. 25x25 tiles en un chunk 1000px
const CHUNK_COLS = Math.ceil(WORLD_WIDTH / CHUNK_SIZE);
const CHUNK_ROWS = Math.ceil(WORLD_HEIGHT / CHUNK_SIZE);
const TILES_PER_CHUNK = Math.ceil(CHUNK_SIZE / TILE_SIZE); // 25 tiles por chunk

const PLAYER_SIZE = 14;          // Hitbox físico real (colisión con paredes)
const PLAYER_ATTRACT_SIZE = 26;   // Hitbox imán (zona blanda de proximidad)
const PLAYER_SPEED = 4.0;
const KNOCKBACK_FORCE = 33;

// --- ARCHER CONSTANTS ---
const ARCHER_RANGE = 250;
const ARCHER_ATTACK_COOLDOWN = 500; // ms
const ARROW_SPEED = 18; // px per tick (50ms) -> 360px per second
const ARROW_HOMING_STRENGTH = 0.15; // lerp factor for velocity turning per tick
const ARROW_LIFETIME = 2000; // ms

// --- MAGO CONSTANTS ---
const MAGO_RANGE = 180;
const MAGO_ATTACK_COOLDOWN = 700; // ms — algo más lento que el arquero
const ORB_SPEED = 6;  // px per tick — más lento que la flecha, más pesado
const ORB_HOMING_STRENGTH = 0.20; // busca mejor al objetivo
const ORB_LIFETIME = 2500; // ms

// --- LIGHTNING (ORBE AMARILLA) CONSTANTS ---
const LIGHTNING_RANGE = 220;
const LIGHTNING_ATTACK_COOLDOWN = 600; // ms
const LIGHTNING_DURATION = 400; // ms (vida total del haz)

// --- ICE (ORBE AZUL) CONSTANTS ---
const ICE_RANGE = 220;
const ICE_ATTACK_COOLDOWN = 600; // ms
const ICE_SHARD_SPEED = 12; // px per tick
const ICE_SHARD_LIFETIME = 1800; // ms

// --- FIRE (ORBE ROJO) CONSTANTS ---
const FIRE_RANGE = 230;
const FIRE_ATTACK_COOLDOWN = 700; // ms — un poco más lento, más pesado
const FIRE_ORB_SPEED = 9; // px per tick — bola de fuego más lenta que el shard de hielo
const FIRE_ORB_LIFETIME = 2000; // ms
const FIRE_BURN_DURATION = 3500; // ms que dura el fuego sobre el enemigo
const FIRE_BURN_DPS = 0.8; // factor daño por tick (se multiplica por attack del jugador)

// --- ORB LEVELING CONSTANTS ---
const ORB_XP_BASE = 100;
const ORB_MAX_LEVEL = 7;
const ORB_STAT_RANGE_BONUS    = 25;
const ORB_STAT_COOLDOWN_BONUS = 75;
const ORB_STAT_SPEED_BONUS    = 2;
const ORB_STAT_DAMAGE_BONUS   = 0.15;

// --- ASCENDED (NIVEL 6) MEGA STATS ---
const ORB_MEGA_RANGE_BONUS    = 100;
const ORB_MEGA_COOLDOWN_BONUS = 200;
const ORB_MEGA_SPEED_BONUS    = 8;
const ORB_MEGA_DAMAGE_BONUS   = 0.50;
const ORB_CHAIN_RADIUS        = 120;
const ORB_NET_ROOT_DURATION   = 800;

// --- GOD TIER (NIVEL 7) DEFINITIVAS ---
const GOD_TIER_COOLDOWN_MS = 5000;
const GOD_TIER_SKILLS = {
  Arquero: {
    id: 'skill_god_natures_apocalypse',
    name: "Nature's Apocalypse",
    element: 'Naturaleza',
    color: '#22c55e',
    icon: '🌿',
    description: 'Explosión radial de 192 flechas en 8 oleadas (360°), atravesando hasta 3 enemigos (0.40D c/u).'
  },
  Mago: {
    id: 'skill_god_absolute_annihilation',
    name: 'Absolute Annihilation',
    element: 'Arcano',
    color: '#a855f7',
    icon: '🔮',
    description: 'Descarga arcana de 3D que ejecuta enemigos débiles y tiene hasta 8% de chance de ejecutar élites.'
  },
  Lightning: {
    id: 'skill_god_divine_cataclysm',
    name: 'Divine Cataclysm',
    element: 'Trueno',
    color: '#eab308',
    icon: '⚡',
    description: 'Tormenta eléctrica de 3.2D con cadenas de 0.8D (33% chance, hasta 8 saltos) y 20% de stun.'
  },
  Ice: {
    id: 'skill_god_absolute_zero',
    name: 'Absolute Zero',
    element: 'Hielo',
    color: '#3b82f6',
    icon: '❄️',
    description: 'Congela a los enemigos (vulnerabilidad x2 de daño) y desata 4 oleadas de hielo (0.35D c/u).'
  },
  Fire: {
    id: 'skill_god_infernal_apocalypse',
    name: 'Infernal Apocalypse',
    element: 'Fuego',
    color: '#ef4444',
    icon: '🔥',
    description: 'Lluvia de meteoritos (2.6D) que dejan zonas de fuego persistente durante 4s (0.25D/s, máx 1D).'
  }
};

// --- FRUIT CONSTANTS ---
const FRUIT_TYPES = [
  { id: 'apple',      name: 'Manzana',   emoji: '🍎', heal: 8,  stamina: 15 },
  { id: 'banana',     name: 'Banana',    emoji: '🍌', heal: 10, stamina: 25 },
  { id: 'strawberry', name: 'Frutilla',  emoji: '🍓', heal: 12, stamina: 20 },
  { id: 'orange',     name: 'Naranja',   emoji: '🍊', heal: 7,  stamina: 15 },
  { id: 'grapes',     name: 'Uvas',      emoji: '🍇', heal: 15, stamina: 30 },
  { id: 'watermelon', name: 'Sandía',    emoji: '🍉', heal: 20, stamina: 40 },
  { id: 'peach',      name: 'Durazno',   emoji: '🍑', heal: 9,  stamina: 20 },
  { id: 'cherry',     name: 'Cereza',    emoji: '🍒', heal: 6,  stamina: 12 }
];
const FRUIT_DROP_CHANCE = 0.25; // 25% chance per tree hit
const INITIAL_FRUIT_COUNT = 40; // frutas esparcidas en el bosque al inicio

function getRandomFruit() {
  return FRUIT_TYPES[Math.floor(Math.random() * FRUIT_TYPES.length)];
}

function createFruitDrop(forceGolden = false) {
  const base = getRandomFruit();
  // 20% de chance de que la fruta caída sea dorada (cura x2)
  const GOLDEN_CHANCE = 0.20;
  const isGolden = forceGolden || (Math.random() < GOLDEN_CHANCE);
  if (isGolden) {
    const isPeach = base.id === 'peach';
    const isGrapes = base.id === 'grapes';
    const suffix = isPeach ? 'Dorado' : (isGrapes ? 'Doradas' : 'Dorada');
    return {
      id: 'golden_' + base.id,
      name: `${base.name} ${suffix}`,
      slot: 'fruit',
      heal: base.heal * 2,
      stamina: (base.stamina || 15) * 2,
      emoji: base.emoji,
      isGolden: true,
      rarityName: 'legendary'
    };
  }
  return {
    id: base.id,
    name: base.name,
    slot: 'fruit',
    heal: base.heal,
    stamina: base.stamina,
    emoji: base.emoji,
    isGolden: false,
    rarityName: 'common'
  };
}

// --- ARCHER SKELETON CONSTANTS ---
const ARCHER_MOB_RANGE = 300;        // Rango de detección del arquero esqueleto
const ARCHER_MOB_ATTACK_RANGE = 270; // Distancia máxima a la que dispara
const ARCHER_MOB_COOLDOWN = 2200;    // ms entre disparos
const ARCHER_MOB_ARROW_SPEED = 14;   // px por tick (recta y rápida)
const ARCHER_MOB_ARROW_LIFETIME = 1800; // ms
const ARCHER_MOB_ARROW_DAMAGE = 12;  // daño base por flecha
const ARCHER_MOB_SAFE_DIST = 60;     // distancia mínima al jugador (retrocede si está muy cerca)

// --- MAGE SKELETON CONSTANTS ---
const MAGE_MOB_RANGE = 340;           // Rango de detección del mago esqueleto
const MAGE_MOB_ATTACK_RANGE = 300;    // Distancia máxima a la que lanza orbe
const MAGE_MOB_COOLDOWN = 2800;       // ms entre lanzamientos
const MAGE_MOB_ORB_SPEED = 6.8;       // px por tick
const MAGE_MOB_ORB_HOMING = 0.085;    // fuerza de teledirección hacia el jugador
const MAGE_MOB_ORB_LIFETIME = 3200;   // ms
const MAGE_MOB_ORB_DAMAGE = 18;       // daño base del orbe saturno
const MAGE_MOB_SAFE_DIST = 90;        // distancia mínima al jugador (retrocede si está muy cerca)

const STATIC_KNOCKBACK_FORCE = 25; // Knockback más suave para objetos inanimados
const RESPAWN_TIME = 3000;
const MERCHANT_INTERACT_RANGE = 150;

const state = {
  players: {},
  mobs: [],
  chests: {},
  droppedItems: {},
  puddles: {},
  trees: {},
  obstacles: {},  // stone1, stone2, btree1, cactus1
  npcs: {},       // NPCs estáticos (Mercader Fronterizo, etc.)
  chat: [],  // últimos 20 mensajes
  projectiles: {}, // Arquero arrows
  activeGodEffects: [], // Efectos activos de habilidades GOD TIER (oleadas, tormentas, zonas de fuego)
};

let nextChestId = 1;
let nextDropId = 1;
let nextPuddleId = 1;
let nextTreeId = 1;
let nextObstacleId = 1;
let nextProjectileId = 1;
let nextGodEffectId = 1;

const respawnTimers = {};
const respawnQueue = [];

const MOB_RESPAWN_LEVEL_RANGE = 5;
const MOB_RESPAWN_RADIUS = 200;
const MAX_RESPAWN_POSITION_ATTEMPTS = 10;
const MAX_RESPAWNS_PER_TICK = 5;

let minPlayerLevel = 1;
let maxPlayerLevel = 1;

function updatePlayerLevelBounds() {
  const playerIds = Object.keys(state.players);
  if (playerIds.length === 0) {
    minPlayerLevel = 1;
    maxPlayerLevel = 1;
    return;
  }
  let minL = Infinity;
  let maxL = -Infinity;
  for (const id of playerIds) {
    const l = state.players[id].level || 1;
    if (l < minL) minL = l;
    if (l > maxL) maxL = l;
  }
  minPlayerLevel = minL;
  maxPlayerLevel = maxL;
}

function applyMobScaling(mob, forcedRegion = null) {
  const region = forcedRegion || mob.region || getRegionAt(mob.x, mob.y);
  mob.region = region;
  if (mob.originX === undefined) mob.originX = mob.x;
  if (mob.originY === undefined) mob.originY = mob.y;

  // Nivel regional independiente de minPlayerLevel y de los jugadores conectados
  const { min: minL, max: maxL } = getRegionLevelRange(mob.x, mob.y, region);
  const level = Math.floor(Math.random() * (maxL - minL + 1)) + minL;

  mob.level = level;
  // Élites solo aparecen si el mob alcanzó nivel 5 o más
  mob.isElite = level >= 5 && Math.random() < 0.15;
  
  if (level > 1) {
    const scale15 = 1 + (level - 1) * 0.15;
    const scale10 = 1 + (level - 1) * 0.10;
    mob.hp = Math.floor(mob.hp * scale15);
    mob.maxHp = Math.floor(mob.maxHp * scale15);
    mob.attack = Math.floor(mob.attack * scale10);
    mob.defense = Math.floor(mob.defense * scale10);
    mob.goldDrop = Math.floor(mob.goldDrop * scale15);
    mob.expDrop = Math.floor(mob.expDrop * scale15);
  }

  if (mob.isElite) {
    if (mob.type === 'golem') {
      // Gólem Élite: COLOSO INVENCIBLE — todo x10 sobre el gólem común ya escalado
      mob.hp        *= 10;
      mob.maxHp     *= 10;
      mob.attack    *= 10;
      mob.defense   *= 10;
      mob.speed      = (mob.speed      || 0.8 ) * 2.5; // se mueve casi el doble de rápido
      mob.chaseSpeed = (mob.chaseSpeed || 1.8 ) * 3.0; // persecución muy agresiva
      mob.goldDrop  *= 25;  // recompensa enorme
      mob.expDrop   *= 25;
    } else {
      mob.hp *= 3;
      mob.maxHp *= 3;
      mob.attack = Math.floor(mob.attack * 1.5);
      mob.goldDrop *= 5;
      mob.expDrop *= 5;
    }
  }
  
  return mob;
}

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
  queryRadius(x, y, radius) {
    const results = [];
    const minCx = Math.floor((x - radius) / GRID_CELL_SIZE);
    const maxCx = Math.floor((x + radius) / GRID_CELL_SIZE);
    const minCy = Math.floor((y - radius) / GRID_CELL_SIZE);
    const maxCy = Math.floor((y + radius) / GRID_CELL_SIZE);
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cy = minCy; cy <= maxCy; cy++) {
        const key = `${cx},${cy}`;
        if (this.cells.has(key)) results.push(...this.cells.get(key));
      }
    }
    return results;
  }
  remove(entity, x, y) {
    const key = this._key(x, y);
    if (this.cells.has(key)) {
      const list = this.cells.get(key);
      const index = list.indexOf(entity);
      if (index !== -1) list.splice(index, 1);
    }
  }
}
const playerGrid = new SpatialHashGrid(300); // Celdas grandes para búsqueda de jugador (1500px radius max)
const mobGrid = new SpatialHashGrid(100); // Celdas pequeñas para colisiones (MOB_WIDTH=32)
const staticGrid = new SpatialHashGrid(); // Para árboles y obstáculos (no se limpia cada tick)

// --- GAME LOOP PROFILER ---
const profiler = {
  GridUpdate: { sum: 0, count: 0, max: 0 },
  Movement: { sum: 0, count: 0, max: 0 },
  PlayerCollisions: { sum: 0, count: 0, max: 0 },
  MobAI: { sum: 0, count: 0, max: 0 },
  MobCollisions: { sum: 0, count: 0, max: 0 },
  DropsCleanup: { sum: 0, count: 0, max: 0 },
  VisibilityNetwork: { sum: 0, count: 0, max: 0 },
  TotalTick: { sum: 0, count: 0, max: 0 },
  NetworkBytes: { sum: 0, count: 0, max: 0 }
};

setInterval(() => {
  console.log("\n=== GAME LOOP PROFILER (últimos 10s) ===");
  for (const [key, metrics] of Object.entries(profiler)) {
    if (metrics.count === 0) continue;
    const avg = (metrics.sum / metrics.count).toFixed(2);
    const unit = key === 'NetworkBytes' ? ' bytes/tick' : 'ms';
    console.log(`${key.padEnd(20)} | Promedio: ${avg}${unit} | Max: ${metrics.max.toFixed(2)}${unit}`);
    metrics.sum = 0;
    metrics.count = 0;
    metrics.max = 0;
  }
  console.log("========================================\n");
}, 10000);

// --- CHUNK MANAGER ---
// Almacena índice de qué entidades estáticas pertenecen a cada chunk.
// Clave: 'chunkX_chunkY', Valor: { trees: {}, obstacles: {}, chests: {} }
const chunkEntityIndex = new Map();

function getChunkKey(x, y) {
  const cx = Math.floor(x / CHUNK_SIZE);
  const cy = Math.floor(y / CHUNK_SIZE);
  return `${cx}_${cy}`;
}

function getChunkCoords(x, y) {
  return { cx: Math.floor(x / CHUNK_SIZE), cy: Math.floor(y / CHUNK_SIZE) };
}

function registerEntityInChunk(entityId, x, y, type) {
  const key = getChunkKey(x, y);
  if (!chunkEntityIndex.has(key)) {
    chunkEntityIndex.set(key, { trees: {}, obstacles: {}, chests: {} });
  }
  chunkEntityIndex.get(key)[type][entityId] = true;
}

function unregisterEntityFromChunk(entityId, x, y, type) {
  const key = getChunkKey(x, y);
  if (chunkEntityIndex.has(key)) {
    delete chunkEntityIndex.get(key)[type][entityId];
  }
}

// Devuelve los tiles de un rango de chunks (para streaming)
function getChunkTiles(cx, cy) {
  const startCol = cx * TILES_PER_CHUNK;
  const startRow = cy * TILES_PER_CHUNK;
  const endCol = Math.min(startCol + TILES_PER_CHUNK, COLS);
  const endRow = Math.min(startRow + TILES_PER_CHUNK, ROWS);
  const tiles = [];
  for (let r = startRow; r < endRow; r++) {
    const row = [];
    for (let c = startCol; c < endCol; c++) {
      row.push(worldMap[r] ? (worldMap[r][c] || 0) : 0);
    }
    tiles.push(row);
  }
  
  // Extraer entidades estáticas del chunk
  const chunkKey = `${cx}_${cy}`;
  const staticData = chunkEntityIndex.get(chunkKey) || { trees: {}, obstacles: {}, chests: {} };
  // Resolver los objetos reales desde state
  const resolvedTrees = {};
  for (const tid in staticData.trees) {
    if (state.trees[tid]) resolvedTrees[tid] = state.trees[tid];
  }
  const resolvedObstacles = {};
  for (const oid in staticData.obstacles) {
    if (state.obstacles[oid]) resolvedObstacles[oid] = state.obstacles[oid];
  }
  const resolvedChests = {};
  for (const cid in staticData.chests) {
    if (state.chests[cid]) resolvedChests[cid] = state.chests[cid];
  }

  // Debug log para confirmar datos
  // console.log(`[ChunkData] ${chunkKey} | Trees: ${Object.keys(resolvedTrees).length} | Obs: ${Object.keys(resolvedObstacles).length}`);

  return { cx, cy, startCol, startRow, tiles, trees: resolvedTrees, obstacles: resolvedObstacles, chests: resolvedChests };
}

// Genera datos del minimapa comprimidos: 1 byte por tile (valor de tile)
// El cliente solo necesita esto 1 vez para dibujar el minimapa estático
function generateMinimapData() {
  const data = [];
  for (let r = 0; r < ROWS; r++) {
    const row = [];
    for (let c = 0; c < COLS; c++) {
      row.push(worldMap[r][c] || 0);
    }
    data.push(row);
  }
  return {
    rows: ROWS,
    cols: COLS,
    tileSize: TILE_SIZE,
    worldWidth: WORLD_WIDTH,
    worldHeight: WORLD_HEIGHT,
    data,
    npcs: Object.values(state.npcs)
  };
}

// --- MOB CONSTANTS ---
const MOB_WIDTH = 22; // Ancho del hitbox del mob
const MOB_HEIGHT = 14; // Alto del hitbox del mob
const SLIME_CHASE_RANGE = 120;
const SLIME_LOSE_RANGE = 150;
const SLIME_RESPAWN_TIME = 10000;
const SLIME_COUNT = 5;
const MAX_MOBS = 300; // Cap global de mobs activos (vivos o muertos en array)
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
let regionMap = []; // 'LEFT' | 'CENTER' | 'RIGHT' por tile [r][c]
let rightRegionBounds = { minX: WORLD_WIDTH * 0.45, maxX: WORLD_WIDTH * 0.95 };

function getRegionAt(x, y) {
  const c = Math.max(0, Math.min(COLS - 1, Math.floor(x / TILE_SIZE)));
  const r = Math.max(0, Math.min(ROWS - 1, Math.floor(y / TILE_SIZE)));
  return (regionMap[r] && regionMap[r][c]) || 'LEFT';
}

function getRegionLevelRange(x, y, forcedRegion = null) {
  const region = forcedRegion || getRegionAt(x, y);
  if (region === 'LEFT') {
    return { min: 1, max: 4 };
  }
  if (region === 'CENTER') {
    return { min: 5, max: 9 };
  }
  // RIGHT: progresión continua desde 10-14 en la entrada oeste hasta 25-30 hacia el extremo este
  const span = Math.max(1, rightRegionBounds.maxX - rightRegionBounds.minX);
  const progress = Math.max(0, Math.min(1, (x - rightRegionBounds.minX) / span));
  const min = Math.round(10 + progress * 15);
  const max = Math.round(14 + progress * 16);
  return { min, max };
}

function getRegionStats() {
  const stats = {
    LEFT: { landTiles: 0, grassTiles: 0, sandTiles: 0 },
    CENTER: { landTiles: 0, grassTiles: 0, sandTiles: 0, bridgeTiles: 0 },
    RIGHT: { landTiles: 0, grassTiles: 0, sandTiles: 0 }
  };
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const t = worldMap[r][c];
      const reg = (regionMap[r] && regionMap[r][c]) || 'LEFT';
      if (t === 0) continue;
      if (t === 4 && stats.CENTER) {
        stats.CENTER.bridgeTiles++;
        stats.CENTER.landTiles++;
        continue;
      }
      if (stats[reg]) {
        stats[reg].landTiles++;
        if (t === 1) stats[reg].grassTiles++;
        else if (t === 2) stats[reg].sandTiles++;
      }
    }
  }
  return stats;
}

function createSeededRng(seed) {
  let s = (seed >>> 0) || 1;
  return function() {
    s += 0x6D2B79F5;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Algoritmo de Ruido Procedimental (Value Noise)
function hash(x, y) {
  let h = Math.imul(x * 374761393 + y * 668265263, 374761393);
  h = (h ^ (h >>> 13)) * 1274126177;
  return (h ^ (h >>> 16)) / 4294967296.0 + 0.5; // Retorna 0.0 a 1.0
}

function valueNoise(x, y) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;

  // Suavizado polinomial (Fade: 6t^5 - 15t^4 + 10t^3)
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);

  const v00 = hash(ix, iy);
  const v10 = hash(ix + 1, iy);
  const v01 = hash(ix, iy + 1);
  const v11 = hash(ix + 1, iy + 1);

  const lerpX1 = v00 + ux * (v10 - v00);
  const lerpX2 = v01 + ux * (v11 - v01);
  return lerpX1 + uy * (lerpX2 - lerpX1);
}

function fBm(x, y, octaves) {
  let total = 0;
  let frequency = 1;
  let amplitude = 1;
  let maxValue = 0;
  
  for (let i = 0; i < octaves; i++) {
    total += valueNoise(x * frequency, y * frequency) * amplitude;
    maxValue += amplitude;
    amplitude *= 0.5;
    frequency *= 2.0;
  }
  return total / maxValue;
}

function generateIsland(seed = null) {
  const genStart = performance.now();
  const rng = seed !== null ? createSeededRng(seed) : Math.random;
  const noiseOx = seed !== null ? (seed % 10000) * 17 + 1234 : 1234;
  const noiseOy = seed !== null ? (seed % 10000) * 31 + 5678 : 5678;

  // Limpiar estado estático para permitir re-generación limpia en pruebas multi-semilla
  state.trees = {};
  state.obstacles = {};
  state.chests = {};
  state.droppedItems = {};
  state.npcs = {};
  staticGrid.clear();
  for (const k in chunkEntityIndex) delete chunkEntityIndex[k];

  worldMap = new Array(ROWS).fill(0).map(() => new Array(COLS).fill(0));
  regionMap = new Array(ROWS).fill(null).map(() => new Array(COLS).fill('LEFT'));

  // Dos masas terrestres asimétricas:
  // - Isla izquierda (~30% de la tierra): centro en 19% X, 50% Y
  // - Canal amplio en el medio (~34%..46% X)
  // - Isla derecha (~70% de la tierra): centro en 70% X, 50% Y
  const cxLeft = COLS * 0.22;
  const cyLeft = ROWS * 0.50;
  const rxLeft = COLS * 0.17;
  const ryLeft = ROWS * 0.36;

  const cxRight = COLS * 0.67;
  const cyRight = ROWS * 0.50;
  const rxRight = COLS * 0.33;
  const ryRight = ROWS * 0.48;

  const channelMinCol = Math.floor(COLS * 0.33);
  const channelMaxCol = Math.floor(COLS * 0.38);

  const terrainStart = genStart;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      // Gradiente elíptico izquierdo
      const dxL = (c - cxLeft) / rxLeft;
      const dyL = (r - cyLeft) / ryLeft;
      const distL = Math.sqrt(dxL * dxL + dyL * dyL);
      const gradL = 1.0 - Math.min(1.0, distL);

      // Gradiente elíptico derecho
      const dxR = (c - cxRight) / rxRight;
      const dyR = (r - cyRight) / ryRight;
      const distR = Math.sqrt(dxR * dxR + dyR * dyR);
      const gradR = 1.0 - Math.min(1.0, distR);

      let gradient = Math.max(gradL, gradR);

      // Garantizar canal abierto entre ambas islas para que nunca se fusionen por ruido
      if (c >= channelMinCol && c <= channelMaxCol) {
        gradient = 0;
      }

      const noise = fBm((c + noiseOx) * 0.015, (r + noiseOy) * 0.015, 6);
      const height = (gradient * 0.62) + (noise * 0.38);

      if (c >= channelMinCol && c <= channelMaxCol) {
        worldMap[r][c] = 0; // Agua del canal
      } else if (height < 0.35) {
        worldMap[r][c] = 0; // Agua
      } else if (height >= 0.35 && height < 0.45) {
        worldMap[r][c] = 2; // Arena
      } else {
        worldMap[r][c] = 1; // Pasto
      }
    }
  }

  const terrainEnd = performance.now();

  // --- Limpieza de Islas Huérfanas (Flood Fill dual: desde centro izquierdo y derecho) ---
  const floodStart = performance.now();
  const visited = new Uint8Array(ROWS * COLS);
  const dirs = [-1, 0, 1, 0, 0, -1, 0, 1];

  function floodFromCenter(centerR, centerC) {
    let startR = Math.floor(centerR);
    let startC = Math.floor(centerC);
    if (worldMap[startR][startC] === 0) {
      let found = false;
      for (let radius = 1; radius < 80 && !found; radius++) {
        for (let dr = -radius; dr <= radius; dr++) {
          for (let dc = -radius; dc <= radius; dc++) {
            const nr = startR + dr, nc = startC + dc;
            if (nr >= 0 && nr < ROWS && nc >= 0 && nc < COLS && worldMap[nr][nc] !== 0) {
              startR = nr; startC = nc; found = true; break;
            }
          }
          if (found) break;
        }
      }
    }
    if (worldMap[startR][startC] === 0) return;

    const queue = [startR * COLS + startC];
    visited[startR * COLS + startC] = 1;
    let head = 0;
    while (head < queue.length) {
      const idx = queue[head++];
      const r = Math.floor(idx / COLS);
      const c = idx % COLS;
      for (let i = 0; i < 4; i++) {
        const nr = r + dirs[i * 2];
        const nc = c + dirs[i * 2 + 1];
        if (nr >= 0 && nr < ROWS && nc >= 0 && nc < COLS && worldMap[nr][nc] !== 0) {
          const nIdx = nr * COLS + nc;
          if (visited[nIdx] === 0) {
            visited[nIdx] = 1;
            queue.push(nIdx);
          }
        }
      }
    }
  }

  floodFromCenter(cyLeft, cxLeft);
  floodFromCenter(cyRight, cxRight);

  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (worldMap[r][c] !== 0 && visited[r * COLS + c] === 0) {
        worldMap[r][c] = 0; // Transformar a océano
      }
    }
  }

  const floodEnd = performance.now();

  // --- Construir 4 puentes principales, largos y anchos (7 tiles de alto = 280px) ---
  const bridgesStart = performance.now();
  const BRIDGE_HEIGHT = 7;
  const TARGET_BRIDGES = 4;
  const channelMidCol = Math.floor((channelMinCol + channelMaxCol) / 2);
  const bandMinR = Math.floor(ROWS * 0.24);
  const bandMaxR = Math.floor(ROWS * 0.74);
  const bandSize = Math.floor((bandMaxR - bandMinR) / TARGET_BRIDGES);
  const builtBridges = [];

  function findBridgeSpanAtRow(r) {
    if (r < 4 || r + BRIDGE_HEIGHT >= ROWS - 4) return null;

    // Buscar orilla derecha de la isla izquierda y orilla izquierda de la isla derecha
    let minLeftShore = -1;
    let maxRightShore = -1;
    const minLeftSearch = Math.max(2, Math.floor(cxLeft - rxLeft * 0.4));
    const maxRightSearch = Math.min(COLS - 3, Math.floor(cxRight + rxRight * 0.4));

    for (let y = 0; y < BRIDGE_HEIGHT; y++) {
      let lCol = -1;
      for (let c = channelMidCol; c >= minLeftSearch; c--) {
        if (worldMap[r + y][c] === 1 || worldMap[r + y][c] === 2) {
          lCol = c;
          break;
        }
      }
      let rCol = -1;
      for (let c = channelMidCol; c <= maxRightSearch; c++) {
        if (worldMap[r + y][c] === 1 || worldMap[r + y][c] === 2) {
          rCol = c;
          break;
        }
      }
      if (lCol === -1 || rCol === -1) return null;
      // Asegurar anclaje sólido (al menos 2 tiles de tierra)
      if (worldMap[r + y][lCol - 1] === 0 || worldMap[r + y][rCol + 1] === 0) return null;

      if (minLeftShore === -1 || lCol < minLeftShore) minLeftShore = lCol;
      if (maxRightShore === -1 || rCol > maxRightShore) maxRightShore = rCol;
    }

    const span = maxRightShore - minLeftShore - 1;
    if (span < 10 || span > 85) return null;

    // Evitar solapamiento con puentes ya construidos
    for (const b of builtBridges) {
      if (Math.abs(b.r - r) < BRIDGE_HEIGHT + 8) return null;
    }

    return { r, leftCol: minLeftShore, rightCol: maxRightShore, span };
  }

  for (let b = 0; b < TARGET_BRIDGES; b++) {
    const bStart = bandMinR + b * bandSize;
    const bEnd = (b === TARGET_BRIDGES - 1) ? bandMaxR : bStart + bandSize - BRIDGE_HEIGHT;
    const preferredR = bStart + Math.floor(rng() * Math.max(1, bEnd - bStart));

    let chosen = null;
    const maxDelta = Math.max(preferredR - bStart, bEnd - preferredR, 20);
    for (let d = 0; d <= maxDelta; d++) {
      const candidates = d === 0 ? [preferredR] : [preferredR + d, preferredR - d];
      for (const cr of candidates) {
        if (cr < Math.floor(ROWS * 0.14) || cr > Math.floor(ROWS * 0.84)) continue;
        const res = findBridgeSpanAtRow(cr);
        if (res) { chosen = res; break; }
      }
      if (chosen) break;
    }

    if (chosen) {
      for (let y = 0; y < BRIDGE_HEIGHT; y++) {
        for (let c = chosen.leftCol - 1; c <= chosen.rightCol + 1; c++) {
          if (c >= 0 && c < COLS) {
            worldMap[chosen.r + y][c] = 4; // Puente
          }
        }
      }
      builtBridges.push(chosen);
    }
  }

  // --- Plataforma comercial en Puente 2 (índice 1, o 0 como fallback) ---
  // Corredor principal de 7 tiles queda intacto; la plataforma se anexa al norte
  const marketBridge = builtBridges[1] || builtBridges[0];
  if (marketBridge) {
    const platW = 12;
    const platH = 8;
    const midCol = Math.floor((marketBridge.leftCol + marketBridge.rightCol) / 2);
    const platStartC = Math.max(2, midCol - Math.floor(platW / 2));
    const platEndC = Math.min(COLS - 3, platStartC + platW - 1);
    const platStartR = Math.max(2, marketBridge.r - platH);
    const platEndR = marketBridge.r - 1;

    for (let rr = platStartR; rr <= platEndR; rr++) {
      for (let cc = platStartC; cc <= platEndC; cc++) {
        const isBorder = (rr === platStartR || cc === platStartC || cc === platEndC);
        worldMap[rr][cc] = isBorder ? 4 : 6; // Borde madera de puente, interior piso de mercado
      }
    }

    const npcCenterC = Math.floor((platStartC + platEndC) / 2);
    const npcCenterR = Math.floor((platStartR + platEndR) / 2);
    const npcX = npcCenterC * TILE_SIZE + TILE_SIZE / 2;
    const npcY = npcCenterR * TILE_SIZE + TILE_SIZE / 2;

    state.npcs['merchant_bridge_2'] = {
      id: 'merchant_bridge_2',
      type: 'merchant',
      name: 'Mercader Fronterizo',
      x: npcX,
      y: npcY,
      radius: MERCHANT_INTERACT_RANGE
    };

    // Columnas decorativas en esquinas externas (sin obstruir corredor ni NPC)
    const decoCorners = [
      { r: platStartR + 1, c: platStartC + 1, variant: 'column1' },
      { r: platStartR + 1, c: platEndC - 1, variant: 'column2' }
    ];
    for (const dc of decoCorners) {
      const oid = 'obs_' + nextObstacleId++;
      state.obstacles[oid] = {
        id: oid,
        x: dc.c * TILE_SIZE + TILE_SIZE / 2,
        y: dc.r * TILE_SIZE + TILE_SIZE / 2,
        variant: dc.variant,
        isCactus: false,
        lastHitBy: {}
      };
    }
  }

  // --- Clasificación Regional (LEFT / CENTER / RIGHT) ---
  // LEFT: isla izquierda hasta el canal
  // CENTER: puentes + franja fronteriza oeste de la isla derecha (~18 tiles = 720px)
  // RIGHT: resto de la isla derecha hacia el este
  const FRONTIER_WIDTH = 18;
  let minRightCol = COLS - 1;
  let maxRightCol = 0;
  for (let r = 0; r < ROWS; r++) {
    let rightShore = -1;
    for (let c = channelMidCol; c < COLS; c++) {
      if (worldMap[r][c] === 1 || worldMap[r][c] === 2) {
        rightShore = c;
        break;
      }
    }
    const rightFrontierEnd = rightShore !== -1 ? rightShore + FRONTIER_WIDTH : channelMaxCol + FRONTIER_WIDTH;

    for (let c = 0; c < COLS; c++) {
      if (worldMap[r][c] === 4) {
        regionMap[r][c] = 'CENTER';
      } else if (c <= channelMidCol) {
        regionMap[r][c] = 'LEFT';
      } else if (c < rightFrontierEnd) {
        regionMap[r][c] = 'CENTER';
      } else {
        regionMap[r][c] = 'RIGHT';
        if (worldMap[r][c] !== 0) {
          if (c < minRightCol) minRightCol = c;
          if (c > maxRightCol) maxRightCol = c;
        }
      }
    }
  }
  if (maxRightCol > minRightCol) {
    rightRegionBounds = {
      minX: minRightCol * TILE_SIZE,
      maxX: maxRightCol * TILE_SIZE + TILE_SIZE
    };
  }

  const bridgesEnd = performance.now();
  const structuresStart = performance.now();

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
    const roomInnerTiles = [];
    // Primero poner piso interior
    for (let y = 1; y < h-1; y++) {
      for (let x = 1; x < w-1; x++) {
        if (r+y < ROWS && c+x < COLS) {
          worldMap[r+y][c+x] = 6;
          roomInnerTiles.push({ r: r+y, c: c+x });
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

    // --- Colocar cofres y escombros de piedra DENTRO de la cabaña ---
    // Mezclar tiles interiores
    for (let i = roomInnerTiles.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [roomInnerTiles[i], roomInnerTiles[j]] = [roomInnerTiles[j], roomInnerTiles[i]];
    }

    let chestCount = 0;
    let obsCount = 0;
    const maxRoomChests = addChest ? Math.floor(3 + Math.random() * 2) : 0; // 3 a 4 cofres si addChest es true
    const maxRoomObs = Math.floor(2 + Math.random() * 3); // 2 a 4 obstáculos (piedras/columnas)
    const stoneObstacles = ['wall1', 'wall1', 'wall2', 'wall3', 'column1', 'column2'];

    for (const tile of roomInnerTiles) {
      if (chestCount < maxRoomChests) {
        const chestId = 'chest_' + nextChestId++;
        state.chests[chestId] = {
          id: chestId,
          x: tile.c * TILE_SIZE + TILE_SIZE / 2,
          y: tile.r * TILE_SIZE + TILE_SIZE / 2,
          hp: 3,
          lastHitBy: {}
        };
        chestCount++;
      } else if (obsCount < maxRoomObs) {
        const variant = stoneObstacles[Math.floor(Math.random() * stoneObstacles.length)];
        const oid = 'obs_' + nextObstacleId++;
        state.obstacles[oid] = {
          id: oid,
          x: tile.c * TILE_SIZE + TILE_SIZE / 2,
          y: tile.r * TILE_SIZE + TILE_SIZE / 2,
          variant,
          isCactus: false,
          lastHitBy: {}
        };
        obsCount++;
      } else {
        break; // Ya colocamos todos los cofres y obstáculos
      }
    }

    return { r, c, w, h };
  }

  // Rastrear centros de cabañas para spawnear gólems
  const golemZones = [];
  const TARGET_CABINS = 30;
  const TARGET_DUNGEONS = 8;
  let cabinsAttempted = 0;
  let cabinsBuilt = 0;
  let dungeonsAttempted = 0;
  let dungeonsBuilt = 0;

  // Colectar y mezclar tiles de pasto válidos como candidatos de estructuras
  const structureCandidates = [];
  const minStructR = Math.floor(ROWS * 0.08);
  const maxStructR = Math.floor(ROWS * 0.92);
  const minStructC = Math.floor(COLS * 0.05);
  const maxStructC = Math.floor(COLS * 0.95);
  for (let r = minStructR; r < maxStructR; r++) {
    for (let c = minStructC; c < maxStructC; c++) {
      if (worldMap[r][c] === 1) {
        structureCandidates.push({ r, c });
      }
    }
  }
  for (let i = structureCandidates.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [structureCandidates[i], structureCandidates[j]] = [structureCandidates[j], structureCandidates[i]];
  }

  let candIdx = 0;

  // Generar 30 cabañas simples con reintentos sobre tiles de pasto válidos
  while (cabinsBuilt < TARGET_CABINS && candIdx < structureCandidates.length) {
    const { r, c } = structureCandidates[candIdx++];
    if (worldMap[r][c] !== 1) continue;
    cabinsAttempted++;
    const w = 7 + Math.floor(rng() * 4);
    const h = 7 + Math.floor(rng() * 4);
    if (canBuildRoom(r, c, w, h)) {
      buildRoom(r, c, w, h, true);
      cabinsBuilt++;
      golemZones.push({
        x: (c + Math.floor(w / 2)) * TILE_SIZE,
        y: (r + Math.floor(h / 2)) * TILE_SIZE
      });
    }
  }

  // Generar 8 mini-dungeons (2-3 cuartos conectados con corredores) con reintentos
  while (dungeonsBuilt < TARGET_DUNGEONS && candIdx < structureCandidates.length) {
    const { r, c } = structureCandidates[candIdx++];
    if (worldMap[r][c] !== 1) continue;
    dungeonsAttempted++;
    // Verificar espacio amplio para todo el minidungeon (aprox 22x15 tiles)
    if (!canBuildRoom(r, c, 22, 15)) continue;

    const w1 = 7 + Math.floor(rng() * 3);
    const h1 = 7 + Math.floor(rng() * 3);
    buildRoom(r, c, w1, h1, false); // Sala entrada

    // Sala 2 a la derecha, conectada con corredor
    const c2 = c + w1 + 1; // dejar 2 tiles de gap entre salas
    if (c2 + 10 < COLS && worldMap[r+1] && worldMap[r+1][c2]) {
      const w2 = 6 + Math.floor(rng() * 3);
      const h2 = 6 + Math.floor(rng() * 3);
      buildRoom(r, c2, w2, h2, false);
      dungeonsBuilt++;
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
  const structuresEnd = performance.now();
  // --- 3.5 Generar caminos de polvo (dust.png) conectando las cabañas (Pathfinding A*) ---
  const astarStart = performance.now();
  if (golemZones.length > 0) {
    // Nearest neighbor traversal para conectar siempre con la cabaña más cercana
    let unvisited = [...golemZones];
    let currentZone = unvisited.shift();
    const orderedZones = [currentZone];

    while (unvisited.length > 0) {
      let nearestIdx = 0;
      let minDistance = Infinity;
      for (let i = 0; i < unvisited.length; i++) {
        const dx = currentZone.x - unvisited[i].x;
        const dy = currentZone.y - unvisited[i].y;
        const distSq = dx * dx + dy * dy;
        if (distSq < minDistance) {
          minDistance = distSq;
          nearestIdx = i;
        }
      }
      currentZone = unvisited[nearestIdx];
      orderedZones.push(currentZone);
      unvisited.splice(nearestIdx, 1);
    }


    // A* muy optimizado usando un gScore plano y un array simple
    function findPathAStar(startR, startC, endR, endC) {
      const openSet = [{ r: startR, c: startC, f: 0, parent: null }];
      const gScores = new Float32Array(ROWS * COLS).fill(Infinity);
      gScores[startR * COLS + startC] = 0;
      
      while (openSet.length > 0) {
        let minIdx = 0;
        let minF = openSet[0].f;
        for (let k = 1; k < openSet.length; k++) {
          if (openSet[k].f < minF) { minF = openSet[k].f; minIdx = k; }
        }
        const current = openSet[minIdx];
        
        if (current.r === endR && current.c === endC) {
          const path = [];
          let curr = current;
          while(curr) { path.push({r: curr.r, c: curr.c}); curr = curr.parent; }
          return path; // No invertimos porque pintar de atrás para adelante es igual
        }
        
        // Fast remove (swap with last)
        const last = openSet.pop();
        if (minIdx < openSet.length) openSet[minIdx] = last;
        
        const currentG = gScores[current.r * COLS + current.c];
        
        // Arriba, Abajo, Izquierda, Derecha
        const dirs = [[-1,0],[1,0],[0,-1],[0,1]];
        for (let i = 0; i < 4; i++) {
          const nr = current.r + dirs[i][0];
          const nc = current.c + dirs[i][1];
          
          if (nr >= 0 && nr < ROWS && nc >= 0 && nc < COLS) {
            const tile = worldMap[nr][nc];
            // 0: Agua, 3: Roca, 5: Pared -> Impasables
            if (tile === 0 || tile === 3 || tile === 5) continue;
            
            const nIdx = nr * COLS + nc;
            // Si el tile es 4 (puente) le damos menor costo (0.8) para que el pathing prefiera puentes
            const cost = tile === 4 ? 0.8 : 1.0;
            const tentativeG = currentG + cost;
            
            if (tentativeG < gScores[nIdx]) {
              gScores[nIdx] = tentativeG;
              const h = Math.abs(nr - endR) + Math.abs(nc - endC);
              openSet.push({ r: nr, c: nc, f: tentativeG + h, parent: current });
            }
          }
        }
      }
      return []; // Si no hay ruta posible, retorna array vacío
    }

    for (let i = 0; i < orderedZones.length - 1; i++) {
      let startC = Math.floor(orderedZones[i].x / TILE_SIZE);
      let startR = Math.floor(orderedZones[i].y / TILE_SIZE);
      const endC = Math.floor(orderedZones[i + 1].x / TILE_SIZE);
      const endR = Math.floor(orderedZones[i + 1].y / TILE_SIZE);

      const path = findPathAStar(startR, startC, endR, endC);
      
      for (const node of path) {
        const { r: currR, c: currC } = node;
        // Solo pintamos polvo (7) sobre pasto (1) o arena (2).
        // NO pisamos puente (4) ni piso de cabaña (6).
        if (worldMap[currR][currC] === 1 || worldMap[currR][currC] === 2) {
          worldMap[currR][currC] = 7;
          // Hacer el camino un poco más orgánico (2x2) en algunos puntos
          if (currR + 1 < ROWS && (worldMap[currR+1][currC] === 1 || worldMap[currR+1][currC] === 2)) {
            worldMap[currR+1][currC] = 7;
          }
        }
      }
    }
  }




  const astarEnd = performance.now();
  const resourcesStart = performance.now();

  // --- 5. Generar Árboles en Tiles de Pasto ---
  // Solo Roble 3D (tree1). Pino removido sin reemplazo.
  const treeVariants = ['tree1'];
  let treesPlaced = 0;
  const mapAreaFactor = (WORLD_WIDTH * WORLD_HEIGHT) / (4000 * 4000);
  const maxTrees = Math.floor(125 * mapAreaFactor); // Escala proporcional al área (solo roble)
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
  // Grilla espacial temporal para chequear distancias mínimas en O(1) exacto
  const placementGrid = new SpatialHashGrid(80);

  for (const tile of allGrassTiles) {
    if (treesPlaced >= maxTrees) break;
    const tx = tile.c * TILE_SIZE + TILE_SIZE / 2;
    const ty = tile.r * TILE_SIZE + TILE_SIZE / 2;
    // Verificar separacion minima de 70px con otros arboles
    let tooClose = false;
    const nearbyTrees = placementGrid.queryRadius(tx, ty, 70);
    for (const existing of nearbyTrees) {
      const edx = tx - existing.x;
      const edy = ty - existing.y;
      if (edx*edx + edy*edy < 70*70) { tooClose = true; break; }
    }
    if (tooClose) continue;
    const variant = treeVariants[Math.floor(Math.random() * treeVariants.length)];
    const tid = 'tree_' + nextTreeId++;
    const treeObj = { id: tid, x: tx, y: ty, variant, lastHitBy: {} };
    state.trees[tid] = treeObj;
    placementGrid.insert(treeObj, tx, ty);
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

  // Helper: distancia mínima con obstáculos y árboles existentes (O(1) con grilla espacial)
  function isFarFromOthers(tx, ty, minDist) {
    const nearby = placementGrid.queryRadius(tx, ty, minDist);
    for (const item of nearby) {
      const ex = tx - item.x; const ey = ty - item.y;
      if (ex*ex + ey*ey < minDist*minDist) return false;
    }
    return true;
  }

  // Colocar obstáculos escalados en pasto
  const maxGrassObs = Math.floor(80 * mapAreaFactor);
  let grassObsPlaced = 0;
  for (const tile of allObstacleGrassTiles) {
    if (grassObsPlaced >= maxGrassObs) break;
    const tx = tile.c * TILE_SIZE + TILE_SIZE / 2;
    const ty = tile.r * TILE_SIZE + TILE_SIZE / 2;
    if (!isFarFromOthers(tx, ty, 60)) continue;
    const variant = grassObstacleVariants[Math.floor(Math.random() * grassObstacleVariants.length)];
    const oid = 'obs_' + nextObstacleId++;
    const obsObj = { id: oid, x: tx, y: ty, variant, isCactus: false, lastHitBy: {} };
    state.obstacles[oid] = obsObj;
    placementGrid.insert(obsObj, tx, ty);
    grassObsPlaced++;
  }

  // Colocar cactus escalados en arena
  const maxCactus = Math.floor(40 * mapAreaFactor);
  let cactusPlaced = 0;
  for (const tile of allSandTiles) {
    if (cactusPlaced >= maxCactus) break;
    const tx = tile.c * TILE_SIZE + TILE_SIZE / 2;
    const ty = tile.r * TILE_SIZE + TILE_SIZE / 2;
    if (!isFarFromOthers(tx, ty, 55)) continue;
    const oid = 'obs_' + nextObstacleId++;
    const obsObj = { id: oid, x: tx, y: ty, variant: 'cactus1', isCactus: true, lastHitBy: {} };
    state.obstacles[oid] = obsObj;
    placementGrid.insert(obsObj, tx, ty);
    cactusPlaced++;
  }


  // --- Spawn initial fruits near trees ---
  const treeIds = Object.keys(state.trees);
  let fruitsPlaced = 0;
  for (let attempt = 0; attempt < INITIAL_FRUIT_COUNT * 3 && fruitsPlaced < INITIAL_FRUIT_COUNT; attempt++) {
    const randomTree = state.trees[treeIds[Math.floor(Math.random() * treeIds.length)]];
    if (!randomTree || (randomTree.variant && randomTree.variant === 'btree1')) continue;
    const angle = Math.random() * Math.PI * 2;
    const dist = 30 + Math.random() * 50;
    const fx = randomTree.x + Math.cos(angle) * dist;
    const fy = randomTree.y + Math.sin(angle) * dist;
    if (!isWalkableRect(fx, fy, 5, 5)) continue;
    const dropItem = createFruitDrop();
    const fid = 'drop_' + nextDropId++;
    state.droppedItems[fid] = {
      id: fid,
      x: fx, y: fy,
      item: dropItem,
      spawnTime: Date.now()
    };
    fruitsPlaced++;
  }
  console.log(`  Frutas iniciales: ${fruitsPlaced}`);

  // --- Populate Static Hash Grid AND Chunk Entity Index with all static entities ---
  for (const tid in state.trees) {
    const t = state.trees[tid];
    staticGrid.insert(t, t.x, t.y);
    registerEntityInChunk(tid, t.x, t.y, 'trees');
  }
  for (const oid in state.obstacles) {
    const o = state.obstacles[oid];
    staticGrid.insert(o, o.x, o.y);
    registerEntityInChunk(oid, o.x, o.y, 'obstacles');
  }
  for (const cid in state.chests) {
    const ch = state.chests[cid];
    staticGrid.insert(ch, ch.x, ch.y);
    registerEntityInChunk(cid, ch.x, ch.y, 'chests');
  }

  const resourcesEnd = performance.now();
  const genEnd = performance.now();
  const regStats = getRegionStats();
  const totalLand = regStats.LEFT.landTiles + regStats.CENTER.landTiles + regStats.RIGHT.landTiles;
  const leftPct = totalLand > 0 ? ((regStats.LEFT.landTiles / totalLand) * 100).toFixed(1) : '0.0';
  const rightAllPct = totalLand > 0 ? (((regStats.CENTER.landTiles + regStats.RIGHT.landTiles - regStats.CENTER.bridgeTiles) / totalLand) * 100).toFixed(1) : '0.0';
  console.log(`[MAPA] Generado en ${(genEnd - genStart).toFixed(1)}ms | Puentes: ${builtBridges.length} | Tierra: LEFT=${leftPct}% RIGHT+FRONTIER=${rightAllPct}% (Total=${totalLand} tiles)`);

  return {
    golemZones,
    bridges: builtBridges,
    regionStats: regStats,
    structureCounts: {
      cabinsTarget: TARGET_CABINS,
      cabinsAttempted,
      cabinsBuilt,
      cabinsFailed: TARGET_CABINS - cabinsBuilt,
      dungeonsTarget: TARGET_DUNGEONS,
      dungeonsAttempted,
      dungeonsBuilt,
      dungeonsFailed: TARGET_DUNGEONS - dungeonsBuilt
    },
    timings: {
      totalMs: genEnd - genStart,
      terrainMs: terrainEnd - terrainStart,
      floodMs: floodEnd - floodStart,
      bridgesMs: bridgesEnd - bridgesStart,
      structuresMs: structuresEnd - structuresStart,
      astarMs: astarEnd - astarStart,
      resourcesMs: resourcesEnd - resourcesStart
    }
  };
}

const mapGenResult = generateIsland();
const golemZones = mapGenResult.golemZones;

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
  
  // O(1) Búsqueda en el Spatial Hash Grid
  const nearby = staticGrid.queryRadius(cx, cy, 30);
  for (const ent of nearby) {
    if (ent.id.startsWith('tree_') || ent.id.startsWith('obs_') || ent.id.startsWith('chest_')) {
      const isOak = ent.variant === 'tree1' || ent.variant === 'oak';
      const is3DTree = isOak;
      const isVein3D = ent.variant === 'vetaoro' || ent.variant === 'vetahierro';
      const hbCY = ent.id.startsWith('chest_') ? ent.y : (is3DTree ? ent.y - 2 : (isVein3D ? ent.y - 1 : ent.y + 22));
      const hbHW = ent.id.startsWith('chest_') ? 12 : (is3DTree ? 16 : (isVein3D ? 19 : TREE_HB_HW));
      const hbHH = ent.id.startsWith('chest_') ? 12 : (is3DTree ? 8 : (isVein3D ? 10 : TREE_HB_HH));
      if (Math.abs(cx - ent.x) < hbHW + 10 && Math.abs(cy - hbCY) < hbHH + 10) return false;
    }
  }

  for (const cid in state.chests) {
    const c = state.chests[cid];
    if (Math.abs(cx - c.x) < 14 && Math.abs(cy - c.y) < 14) return false;
  }
  return true;
}

// Chequeo completo para el mob: tiles + objetos del juego (árboles, cofres, obstáculos)
function isMobClear(x, y, w = MOB_WIDTH, h = MOB_HEIGHT) {
  if (!isWalkableRect(x, y, w, h)) return false;
  const cx = x + w / 2;
  const cy = y + h / 2;
  
  const nearby = staticGrid.queryRadius(cx, cy, 30);
  for (const ent of nearby) {
    if (ent.id.startsWith('tree_') || ent.id.startsWith('obs_') || ent.id.startsWith('chest_')) {
      const isOak = ent.variant === 'tree1' || ent.variant === 'oak';
      const is3DTree = isOak;
      const isVein3D = ent.variant === 'vetaoro' || ent.variant === 'vetahierro';
      const hbCY = ent.id.startsWith('chest_') ? ent.y : (is3DTree ? ent.y - 2 : (isVein3D ? ent.y - 1 : ent.y + 22));
      const hbHW = ent.id.startsWith('chest_') ? 12 : (is3DTree ? 16 : (isVein3D ? 19 : 18));
      const hbHH = ent.id.startsWith('chest_') ? 12 : (isVein3D ? 10 : 16);
      if (Math.abs(cx - ent.x) < hbHW && Math.abs(cy - hbCY) < hbHH) return false;
    }
  }

  // Cofres
  for (const cid in state.chests) {
    const c = state.chests[cid];
    if (Math.abs(cx - c.x) < 18 && Math.abs(cy - c.y) < 18) return false;
  }
  
  return true;
}

function getValidSpawnPoint(forPlayer = false, targetRegion = null) {
  let r, c;
  let attempts = 0;
  while (true) {
    attempts++;
    r = Math.floor(Math.random() * ROWS);
    c = Math.floor(Math.random() * COLS);
    const tile = worldMap[r][c];
    if (targetRegion && (!regionMap[r] || regionMap[r][c] !== targetRegion)) {
      if (attempts <= 2000) continue;
    }
    
    let validTile = false;
    if (forPlayer) {
      if (tile === 2) {
        // Buscar si hay agua "cerca pero no pegada" (a 2 o 3 tiles de distancia)
        let nearWater = false;
        for (let dr = -3; dr <= 3; dr++) {
          for (let dc = -3; dc <= 3; dc++) {
            // Ignorar los tiles adyacentes inmediatos para no aparecer "pegado" al agua
            if (Math.abs(dr) <= 1 && Math.abs(dc) <= 1) continue; 
            
            const nr = r + dr;
            const nc = c + dc;
            if (nr >= 0 && nr < ROWS && nc >= 0 && nc < COLS) {
              if (worldMap[nr][nc] === 0) {
                nearWater = true;
                break;
              }
            }
          }
          if (nearWater) break;
        }
        if (nearWater) validTile = true;
      }
    } else {
      if (tile === 1 || tile === 2 || tile === 6) validTile = true;
    }
    
    if (validTile && (!targetRegion || (regionMap[r] && regionMap[r][c] === targetRegion))) {
      const sx = c * TILE_SIZE + TILE_SIZE / 2;
      const sy = r * TILE_SIZE + TILE_SIZE / 2;
      // Verificar colisiones con estáticos
      if (isMobClear(sx, sy)) {
        return { x: sx, y: sy };
      }
    }
    
    if (attempts > 2000) {
      // Fallback seguro: buscar un tile caminable dentro de targetRegion si fue especificada
      if (targetRegion) {
        for (let rr = 0; rr < ROWS; rr++) {
          for (let cc = 0; cc < COLS; cc++) {
            if (regionMap[rr] && regionMap[rr][cc] === targetRegion) {
              const t = worldMap[rr][cc];
              if (t === 1 || t === 2 || t === 6) {
                const sx = cc * TILE_SIZE + TILE_SIZE / 2;
                const sy = rr * TILE_SIZE + TILE_SIZE / 2;
                if (isWalkableRect(sx, sy, MOB_WIDTH, MOB_HEIGHT)) return { x: sx, y: sy };
              }
            }
          }
        }
      }
      // Fallback general: buscar un tile caminable cerca del centro del mapa
      const cr = Math.floor(ROWS / 2);
      const cc = Math.floor(COLS / 2);
      for (let rad = 0; rad < Math.max(ROWS, COLS) / 2; rad++) {
        for (let dr = -rad; dr <= rad; dr++) {
          for (let dc = -rad; dc <= rad; dc++) {
            const nr = cr + dr, nc = cc + dc;
            if (nr >= 0 && nr < ROWS && nc >= 0 && nc < COLS) {
              const t = worldMap[nr][nc];
              if (t === 1 || t === 2 || t === 6) {
                const sx = nc * TILE_SIZE + TILE_SIZE / 2;
                const sy = nr * TILE_SIZE + TILE_SIZE / 2;
                if (isWalkableRect(sx, sy, MOB_WIDTH, MOB_HEIGHT)) return { x: sx, y: sy };
              }
            }
          }
        }
      }
      return { x: WORLD_WIDTH / 2, y: WORLD_HEIGHT / 2 };
    }
  }
}

// Garantiza que un mob nunca quede sobre agua, roca o pared ni salga de su región
function ensureMobOnLand(mob, fallbackX = null, fallbackY = null) {
  const mWidth = mob.isElite ? MOB_WIDTH * 1.5 : MOB_WIDTH;
  const mHeight = mob.isElite ? MOB_HEIGHT * 1.5 : MOB_HEIGHT;
  const targetRegion = mob.region || null;
  if (isWalkableRect(mob.x, mob.y, mWidth, mHeight) && (!targetRegion || getRegionAt(mob.x, mob.y) === targetRegion)) return;

  if (fallbackX !== null && fallbackY !== null && isWalkableRect(fallbackX, fallbackY, mWidth, mHeight) && (!targetRegion || getRegionAt(fallbackX, fallbackY) === targetRegion)) {
    mob.x = fallbackX;
    mob.y = fallbackY;
    return;
  }

  for (const radius of [20, 40, 60, 80, 120, 180]) {
    for (let i = 0; i < 8; i++) {
      const angle = (i / 8) * Math.PI * 2;
      const tx = mob.x + Math.cos(angle) * radius;
      const ty = mob.y + Math.sin(angle) * radius;
      if (isMobClear(tx, ty, mWidth, mHeight) && (!targetRegion || getRegionAt(tx, ty) === targetRegion)) {
        mob.x = tx;
        mob.y = ty;
        return;
      }
    }
  }

  const safe = getValidSpawnPoint(false, targetRegion);
  mob.x = safe.x;
  mob.y = safe.y;
}

function getLocalSpawnPoint(baseX, baseY, radius, targetRegion = null) {
  // Primer intento: dentro del radio solicitado y dentro de la misma región
  for (let attempts = 0; attempts < MAX_RESPAWN_POSITION_ATTEMPTS; attempts++) {
    const angle = Math.random() * Math.PI * 2;
    const dist = Math.random() * radius;
    const tx = baseX + Math.cos(angle) * dist;
    const ty = baseY + Math.sin(angle) * dist;
    
    if (tx < 100 || tx > WORLD_WIDTH - 100 || ty < 100 || ty > WORLD_HEIGHT - 100) continue;
    if (targetRegion && getRegionAt(tx, ty) !== targetRegion) continue;
    
    if (isWalkable(tx, ty, 15) && isMobClear(tx, ty)) {
      return { x: tx, y: ty };
    }
  }

  // Segundo intento: ampliar el radio ligeramente dentro de la misma región
  const extendedRadius = radius * 1.5;
  for (let attempts = 0; attempts < MAX_RESPAWN_POSITION_ATTEMPTS; attempts++) {
    const angle = Math.random() * Math.PI * 2;
    const dist = Math.random() * extendedRadius;
    const tx = baseX + Math.cos(angle) * dist;
    const ty = baseY + Math.sin(angle) * dist;
    
    if (tx < 100 || tx > WORLD_WIDTH - 100 || ty < 100 || ty > WORLD_HEIGHT - 100) continue;
    if (targetRegion && getRegionAt(tx, ty) !== targetRegion) continue;
    
    if (isWalkable(tx, ty, 15) && isMobClear(tx, ty)) {
      return { x: tx, y: ty };
    }
  }

  // Fallback seguro dentro de la misma región
  return getValidSpawnPoint(false, targetRegion);
}

function spawnSlime(id, killerLevel = null, spawnX = null, spawnY = null, forcedRegion = null) {
  const spawn = (spawnX !== null && spawnY !== null) ? { x: spawnX, y: spawnY } : getValidSpawnPoint(false, forcedRegion);
  const region = forcedRegion || getRegionAt(spawn.x, spawn.y);
  return applyMobScaling({
    id: id || ('slime_' + nextMobId++),
    type: 'slime',
    lastPuddleDrop: 0,
    x: spawn.x,
    y: spawn.y,
    originX: spawn.x,
    originY: spawn.y,
    region,
    direction: 'down',
    frame: 0,
    state: 'idle',
    moveTimer: 0,
    moveDirX: 0,
    moveDirY: 0,
    targetPlayerId: null,
    hp: 60,
    maxHp: 60,
    attack: 3,
    defense: 1,
    speed: 1.2,
    chaseSpeed: 2.5,
    goldDrop: 10,
    expDrop: 20,
    alive: true,
  });
}

function spawnGhost(id, killerLevel = null, spawnX = null, spawnY = null, forcedRegion = null) {
  const spawn = (spawnX !== null && spawnY !== null) ? { x: spawnX, y: spawnY } : getValidSpawnPoint(false, forcedRegion);
  const region = forcedRegion || getRegionAt(spawn.x, spawn.y);
  return applyMobScaling({
    id: id || ('ghost_' + nextMobId++),
    type: 'ghost',
    x: spawn.x,
    y: spawn.y,
    originX: spawn.x,
    originY: spawn.y,
    region,
    direction: 'down',
    frame: 0,
    state: 'idle',
    moveTimer: 0,
    moveDirX: 0,
    moveDirY: 0,
    targetPlayerId: null,
    hp: 40,
    maxHp: 40,
    attack: 2,
    defense: 0,
    speed: 0.45,
    chaseSpeed: 0.9,
    chaseRange: 110,
    goldDrop: 25,
    expDrop: 50,
    alive: true,
  });
}

function spawnSkeleton(id, killerLevel = null, spawnX = null, spawnY = null, forcedRegion = null) {
  const spawn = (spawnX !== null && spawnY !== null) ? { x: spawnX, y: spawnY } : getValidSpawnPoint(false, forcedRegion);
  const region = forcedRegion || getRegionAt(spawn.x, spawn.y);
  return applyMobScaling({
    id: id || ('skeleton_' + nextMobId++),
    type: 'skeleton',
    x: spawn.x,
    y: spawn.y,
    originX: spawn.x,
    originY: spawn.y,
    region,
    direction: 'down',
    frame: 0,
    state: 'idle',
    moveTimer: 0,
    moveDirX: 0,
    moveDirY: 0,
    targetPlayerId: null,
    hp: 70,
    maxHp: 70,
    attack: 5,
    defense: 2,
    speed: 1.4,
    chaseSpeed: 3.0,
    chaseRange: 220,
    goldDrop: 35,
    expDrop: 70,
    alive: true,
  });
}

function spawnArcherSkeleton(id, killerLevel = null, spawnX = null, spawnY = null, forcedRegion = null) {
  const spawn = (spawnX !== null && spawnY !== null) ? { x: spawnX, y: spawnY } : getValidSpawnPoint(false, forcedRegion);
  const region = forcedRegion || getRegionAt(spawn.x, spawn.y);
  const mob = applyMobScaling({
    id: id || ('archer_' + nextMobId++),
    type: 'skeleton_archer',
    x: spawn.x,
    y: spawn.y,
    originX: spawn.x,
    originY: spawn.y,
    region,
    direction: 'down',
    frame: 0,
    state: 'idle',
    moveTimer: 0,
    moveDirX: 0,
    moveDirY: 0,
    targetPlayerId: null,
    hp: 55,
    maxHp: 55,
    attack: ARCHER_MOB_ARROW_DAMAGE,
    defense: 1,
    speed: 0.7,          // Muy lento al caminar (wander)
    chaseSpeed: 0.9,     // No persigue rápido, mantiene distancia
    chaseRange: ARCHER_MOB_RANGE,
    goldDrop: 40,
    expDrop: 80,
    alive: true,
    lastArrowTime: 0,
    isShooting: false,   // flag visual de animación disparo
    shootingUntil: 0,
  });
  return mob;
}

function spawnMageSkeleton(id, killerLevel = null, spawnX = null, spawnY = null, forcedRegion = null) {
  const spawn = (spawnX !== null && spawnY !== null) ? { x: spawnX, y: spawnY } : getValidSpawnPoint(false, forcedRegion);
  const region = forcedRegion || getRegionAt(spawn.x, spawn.y);
  const mob = applyMobScaling({
    id: id || ('mage_' + nextMobId++),
    type: 'skeleton_mage',
    x: spawn.x,
    y: spawn.y,
    originX: spawn.x,
    originY: spawn.y,
    region,
    direction: 'down',
    frame: 0,
    state: 'idle',
    moveTimer: 0,
    moveDirX: 0,
    moveDirY: 0,
    targetPlayerId: null,
    hp: 90,
    maxHp: 90,
    attack: MAGE_MOB_ORB_DAMAGE,
    defense: 2,
    speed: 1.3,          // Se desplaza levitando como los demás mobs
    chaseSpeed: 1.15,    // Mantiene distancia con el jugador
    chaseRange: MAGE_MOB_RANGE,
    goldDrop: 55,
    expDrop: 110,
    alive: true,
    lastOrbTime: 0,
    isShooting: false,   // flag visual de animación mage_attack
    shootingUntil: 0,
  });
  return mob;
}

function spawnGolem(id, killerLevel = null, spawnX = null, spawnY = null, forcedRegion = null) {
  const spawn = (spawnX !== null && spawnY !== null) ? { x: spawnX, y: spawnY } : getValidSpawnPoint(false, forcedRegion);
  const region = forcedRegion || getRegionAt(spawn.x, spawn.y);
  return applyMobScaling({
    id: id || ('golem_' + nextMobId++),
    type: 'golem',
    x: spawn.x,
    y: spawn.y,
    originX: spawn.x,
    originY: spawn.y,
    region,
    direction: 'down',
    frame: 0,
    state: 'idle',
    moveTimer: 0,
    moveDirX: 0,
    moveDirY: 0,
    targetPlayerId: null,
    hp: 600,
    maxHp: 600,
    attack: 180, // Daño aumentado x10 (de 18 a 180): coloso temible de piedra
    defense: 10,
    speed: 0.8,
    chaseSpeed: 1.8,
    chaseRange: 280,
    goldDrop: 150,
    expDrop: 300,
    alive: true,
  });
}

function dropPuddle(mob) {
  if (mob.type !== 'slime') return;
  if (Math.random() > 0.5) return; // 50% de chance de NO tirar charco
  
  const now = Date.now();
  const puddleId = 'puddle_' + nextPuddleId++;
  state.puddles[puddleId] = {
    id: puddleId,
    mobId: mob.id,
    x: mob.x,
    y: mob.y,
    region: mob.region || getRegionAt(mob.x, mob.y),
    originX: mob.originX !== undefined ? mob.originX : mob.x,
    originY: mob.originY !== undefined ? mob.originY : mob.y,
    spawnTime: now
  };
}

function killMob(mob, killerSocketId) {
  if (!mob || !mob.alive) return;
  mob.alive = false;
  mob.hp = 0;
  dropPuddle(mob);

  const shooterPlayer = killerSocketId ? state.players[killerSocketId] : null;

  // Gold drops
  let totalGold = (mob.goldDrop || 10) + Math.floor(Math.random() * 13);
  if (mob.type === 'slime') totalGold += ((mob.level || 1) * (mob.level || 1));
  let remainingGold = totalGold;
  const MAX_COINS = 5;
  let coinIndex = 0;
  while (remainingGold > 0) {
    let goldX = mob.x;
    let goldY = mob.y;
    for (let tries = 0; tries < 10; tries++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = 15 + Math.random() * 25;
      const tx = mob.x + Math.cos(angle) * dist;
      const ty = mob.y + Math.sin(angle) * dist;
      if (isWalkable(tx, ty, 10) && isNotBlockedByObjects(tx, ty)) { goldX = tx; goldY = ty; break; }
    }
    const dropGold = coinIndex < MAX_COINS - 1 ? Math.floor(remainingGold / (MAX_COINS - coinIndex)) : remainingGold;
    const did = 'drop_' + nextDropId++;
    state.droppedItems[did] = { id: did, x: goldX, y: goldY, item: { slot: 'gold', amount: dropGold }, spawnTime: Date.now() };
    remainingGold -= dropGold;
    coinIndex++;
    if (coinIndex >= MAX_COINS) break;
  }

  // EXP & Feedback
  const expVal = Math.max(1, Math.floor((mob.expDrop || ((mob.level || 1) * 10)) / 2));
  if (shooterPlayer && killerSocketId) {
    io.to(killerSocketId).emit('floatingText', { x: mob.x, y: mob.y, text: `+${expVal} XP`, color: '#a855f7' });
    addExp(killerSocketId, expVal);
    addOrbExp(killerSocketId, expVal);
    shooterPlayer.score += (mob.level || 1) * 10;
    shooterPlayer.kills++;
  }

  // Essence drops
  const essenceDropChance = Math.min(0.7, 0.05 + ((mob.level || 1) - 1) * 0.06);
  if (Math.random() < essenceDropChance) {
    let essX = mob.x;
    let essY = mob.y;
    for (let tries = 0; tries < 10; tries++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = 15 + Math.random() * 25;
      const tx = mob.x + Math.cos(angle) * dist;
      const ty = mob.y + Math.sin(angle) * dist;
      if (isWalkable(tx, ty, 10) && isNotBlockedByObjects(tx, ty)) { essX = tx; essY = ty; break; }
    }
    const essDropId = 'drop_' + nextDropId++;
    const essenceItem = mob.type === 'golem' 
      ? { id: 'superior_essence', name: 'Esencia Mágica Superior', slot: 'resource', amount: 1 }
      : { id: 'essence', name: 'Esencia', slot: 'resource', amount: 1 };
    state.droppedItems[essDropId] = { id: essDropId, item: essenceItem, x: essX, y: essY, spawnTime: Date.now() };
  }

  // Orb drop: Gólem COMÚN tiene 25% de chance de tirar una orbe aleatoria
  if (mob.type === 'golem' && !mob.isElite && Math.random() < 0.25) {
    const GOLEM_ORBS = [
      { id: 'orb_red',    name: 'Orbe Roja',     color: '#ef4444', description: 'Una resplandeciente orbe de fuego.' },
      { id: 'orb_blue',   name: 'Orbe Azul',     color: '#3b82f6', description: 'Una resplandeciente orbe de agua.' },
      { id: 'orb_green',  name: 'Orbe Verde',    color: '#22c55e', description: 'Una resplandeciente orbe de naturaleza.' },
      { id: 'orb_yellow', name: 'Orbe Amarilla', color: '#eab308', description: 'Una resplandeciente orbe de luz.' },
      { id: 'orb_violet', name: 'Orbe Violeta',  color: '#a855f7', description: 'Una resplandeciente orbe arcana.' },
    ];
    const picked = GOLEM_ORBS[Math.floor(Math.random() * GOLEM_ORBS.length)];
    const orbItem = { ...picked, slot: 'orb', type: 'orb', rarity: 1, rarityName: 'normal', amount: 1 };
    let orbX = mob.x, orbY = mob.y;
    for (let tries = 0; tries < 10; tries++) {
      const angle = Math.random() * Math.PI * 2;
      const dist  = 15 + Math.random() * 25;
      const tx = mob.x + Math.cos(angle) * dist;
      const ty = mob.y + Math.sin(angle) * dist;
      if (isWalkable(tx, ty, 10) && isNotBlockedByObjects(tx, ty)) { orbX = tx; orbY = ty; break; }
    }
    const orbDropId = 'drop_' + nextDropId++;
    state.droppedItems[orbDropId] = { id: orbDropId, item: orbItem, x: orbX, y: orbY, spawnTime: Date.now() };
  }

  // Procedural item drops
  let shouldDropItem = false;
  let eliteRarity = null;
  if (mob.isElite) {
    shouldDropItem = true;
    const eliteRoll = Math.random();
    if (eliteRoll < 0.50) eliteRarity = 'magic';
    else if (eliteRoll < 0.85) eliteRarity = 'rare';
    else eliteRarity = 'legendary';
  } else {
    const dropChance = Math.min(0.80, 0.10 + ((mob.level || 1) - 1) * 0.07);
    shouldDropItem = Math.random() < dropChance;
  }
  if (shouldDropItem) {
    const proceduralItem = generateProceduralItem(mob.type, null, eliteRarity);
    let lootX = mob.x;
    let lootY = mob.y;
    for (let tries = 0; tries < 10; tries++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = 15 + Math.random() * 25;
      const tx = mob.x + Math.cos(angle) * dist;
      const ty = mob.y + Math.sin(angle) * dist;
      if (isWalkable(tx, ty, 10) && isNotBlockedByObjects(tx, ty)) { lootX = tx; lootY = ty; break; }
    }
    const lootDropId = 'drop_' + nextDropId++;
    state.droppedItems[lootDropId] = { id: lootDropId, item: proceduralItem, x: lootX, y: lootY, spawnTime: Date.now() };
  }

  // Respawn queue (preservar región y origen)
  const respawnDelay = mob.type === 'golem' ? SLIME_RESPAWN_TIME * 3 : SLIME_RESPAWN_TIME;
  respawnQueue.push({
    mobId: mob.id,
    mobType: mob.type,
    region: mob.region || getRegionAt(mob.x, mob.y),
    originX: mob.originX !== undefined ? mob.originX : mob.x,
    originY: mob.originY !== undefined ? mob.originY : mob.y,
    deathX: mob.x,
    deathY: mob.y,
    homeZone: mob.homeZone,
    respawnTime: Date.now() + respawnDelay
  });
  respawnQueue.sort((a, b) => b.respawnTime - a.respawnTime);
}

// Spawn initial mobs (respetando MAX_MOBS global)

// Spawn initial golems FIRST: 2-3 per building zone, so they are guaranteed
let golemCountTotal = 0;
for (let i = 0; i < golemZones.length; i++) {
  const zone = golemZones[i];
  const zoneRegion = getRegionAt(zone.x, zone.y);
  const golemCount = 2 + Math.floor(Math.random() * 2); // 2 or 3
  for (let j = 0; j < golemCount; j++) {
    if (state.mobs.length >= MAX_MOBS) break;
    const gx = zone.x + (Math.random() * 60 - 30);
    const gy = zone.y + (Math.random() * 60 - 30);
    const g = spawnGolem(null, null, gx, gy, zoneRegion);
    ensureMobOnLand(g, zone.x, zone.y);
    // Assign a fixed zone so it always respawns here
    g.homeZone = { x: zone.x, y: zone.y };
    state.mobs.push(g);
    golemCountTotal++;
  }
}

// Distribución sobre los slots restantes (descontando golems): ~30% slimes, ~18% zombies, ~26% skeletons, ~14% arqueros, ~12% magos
const remainingMobSlots = Math.max(0, MAX_MOBS - golemCountTotal);
const initialSlimeCount = Math.min(Math.floor(remainingMobSlots * 0.30), Math.floor(SLIME_COUNT * (WORLD_WIDTH / 1000) * 5));
for (let i = 0; i < initialSlimeCount; i++) {
  if (state.mobs.length >= MAX_MOBS) break;
  state.mobs.push(spawnSlime('slime_' + (i + 1)));
  nextMobId = initialSlimeCount + 1;
}

// Spawn initial zombies
const initialGhostCount = Math.min(Math.floor(remainingMobSlots * 0.18), Math.floor((WORLD_WIDTH / 1000) * 10));
for (let i = 0; i < initialGhostCount; i++) {
  if (state.mobs.length >= MAX_MOBS) break;
  state.mobs.push(spawnGhost());
}

// Spawn initial skeletons
const initialSkeletonCount = Math.min(Math.floor(remainingMobSlots * 0.26), Math.floor((WORLD_WIDTH / 1000) * 15));
for (let i = 0; i < initialSkeletonCount; i++) {
  if (state.mobs.length >= MAX_MOBS) break;
  state.mobs.push(spawnSkeleton());
}

// Spawn initial archer skeletons
const initialArcherCount = Math.min(Math.floor(remainingMobSlots * 0.14), Math.floor((WORLD_WIDTH / 1000) * 8));
for (let i = 0; i < initialArcherCount; i++) {
  if (state.mobs.length >= MAX_MOBS) break;
  state.mobs.push(spawnArcherSkeleton());
}

// Spawn initial mage skeletons
const initialMageCount = Math.min(Math.floor(remainingMobSlots * 0.12), Math.floor((WORLD_WIDTH / 1000) * 6));
let spawnedMageCount = 0;
for (let i = 0; i < initialMageCount; i++) {
  if (state.mobs.length >= MAX_MOBS) break;
  state.mobs.push(spawnMageSkeleton());
  spawnedMageCount++;
}

console.log(`[MOBS] Spawneados: ${state.mobs.length} mobs iniciales (cap: ${MAX_MOBS})`);
console.log(`  Slimes: ${initialSlimeCount} | Zombies: ${initialGhostCount} | Skeletons: ${initialSkeletonCount} | Arqueros: ${initialArcherCount} | Magos: ${spawnedMageCount} | Golems: ${golemCountTotal}`);

// --- SHOP ITEMS ---
const SHOP_ITEMS = [
  { id: 'sword',        name: 'Espada',               slot: 'weapon',     type: 'weapon',     price: 100, stats: { attack: 8,  critChance: 0.05, critDamage: 0.2  }, rarity: 3, rarityName: 'rare' },
  { id: 'axe',         name: 'Hacha',                slot: 'weapon',     type: 'weapon',     price: 120, stats: { attack: 12, critChance: 0.02, critDamage: 0.3  }, rarity: 3, rarityName: 'rare' },
  { id: 'spear',       name: 'Lanza',                slot: 'weapon',     type: 'weapon',     price: 80,  stats: { attack: 5,  critChance: 0.10, critDamage: 0.1  }, rarity: 3, rarityName: 'rare' },
  { id: 'dagger',      name: 'Daga',                 slot: 'weapon',     type: 'weapon',     price: 60,  stats: { attack: 3,  critChance: 0.15, critDamage: 0.15 }, rarity: 3, rarityName: 'rare' },
  { id: 'leather_armor',name: 'Armadura de Cuero',   slot: 'chestplate', type: 'chestplate', price: 80,  stats: { defense: 3,  maxHp: 10 }, rarity: 2, rarityName: 'magic' },
  { id: 'chainmail',   name: 'Cota de Malla',        slot: 'chestplate', type: 'chestplate', price: 150, stats: { defense: 6,  maxHp: 20 }, rarity: 2, rarityName: 'magic' },
  { id: 'plate_armor', name: 'Armadura de Placas',   slot: 'chestplate', type: 'chestplate', price: 250, stats: { defense: 10, maxHp: 30 }, rarity: 2, rarityName: 'magic' },
  { id: 'leather_helmet',name: 'Casco de Cuero',     slot: 'helmet',     type: 'helmet',     price: 50,  stats: { defense: 2  }, rarity: 1, rarityName: 'normal' },
  { id: 'iron_helmet', name: 'Casco de Hierro',      slot: 'helmet',     type: 'helmet',     price: 100, stats: { defense: 4  }, rarity: 1, rarityName: 'normal' },
  { id: 'steel_helmet',name: 'Casco de Acero',       slot: 'helmet',     type: 'helmet',     price: 180, stats: { defense: 7  }, rarity: 1, rarityName: 'normal' },
  { id: 'ring_str',    name: 'Anillo de Fuerza',     slot: 'ring',       type: 'ring',       price: 120, stats: { attack: 4   }, rarity: 1, rarityName: 'normal' },
  { id: 'ring_def',    name: 'Anillo de Defensa',    slot: 'ring',       type: 'ring',       price: 120, stats: { defense: 3  }, rarity: 1, rarityName: 'normal' },
  { id: 'ring_hp',     name: 'Anillo de Vida',       slot: 'ring',       type: 'ring',       price: 150, stats: { maxHp: 15   }, rarity: 1, rarityName: 'normal' },
  { id: 'ring_crit',   name: 'Anillo de Crítico',   slot: 'ring',       type: 'ring',       price: 200, stats: { critChance: 0.05, critDamage: 0.1 }, rarity: 2, rarityName: 'magic' },
  { id: 'ring_regen',  name: 'Anillo de Regeneración', slot: 'ring',    type: 'ring',       price: 350, stats: { regen: 2    }, rarity: 1, rarityName: 'normal' },
  { id: 'ring_speed',  name: 'Anillo de Velocidad',  slot: 'ring',       type: 'ring',       price: 300, stats: { speed: 0.15 }, rarity: 1, rarityName: 'normal' },
  { id: 'ring_speed_ex',name:'Anillo de Velocidad Extrema', slot:'ring', type: 'ring',       price: 600, stats: { speed: 0.33 }, rarity: 1, rarityName: 'normal' },
];

function getRandomColor() {
  const letters = '0123456789ABCDEF';
  let color = '#';
  for (let i = 0; i < 6; i++) {
    color += letters[Math.floor(Math.random() * 16)];
  }
  return color;
}

// XP necesaria para subir de nivel (curva moderada)
// Lvl 1->2: 125 XP | Lvl 5->6: ~305 XP | Lvl 9->10: ~745 XP | Total a lvl10: ~2800 XP
// A 20 XP por slime base → ~140 slimes para llegar a lvl 10 jugando solo
function calculateExpToNext(level) {
  // 500 → 1000 → 2000 → 4000 ... doubles each level
  return 500 * Math.pow(2, level - 1);
}

// ======================= LOOT GENERATOR v1.1 =======================
const crypto = require('crypto');

const RARITIES = {
  normal: { color: 'white', statCount: 1, range: [1, 10] },
  magic: { color: 'blue', statCount: 2, range: [11, 19] },
  rare: { color: 'yellow', statCount: 3, range: [20, 28] },
  legendary: { color: 'violet', statCount: 4, range: [28, 33] }
};

const SPECIAL_STATS_RANGES = {
  maxHp: { normal: [1, 100], magic: [101, 199], rare: [200, 280], legendary: [281, 333] },
  speed: { normal: [0.03, 0.10], magic: [0.11, 0.18], rare: [0.19, 0.26], legendary: [0.27, 0.33] },
  regen: { normal: [0.1, 1], magic: [1.1, 1.9], rare: [2.0, 2.8], legendary: [2.8, 3.3] }
};

const STATS_CAPS = {
  attack: 33, defense: 33, maxHp: 333, speed: 0.33,
  critChance: 0.33, critDamage: 0.33, regen: 3.3, penetration: 0.33,
  magicDamage: 33, magicCastSpeed: 0.33, magicCritChance: 0.33, magicCritDamage: 0.33
};

const ITEM_TYPES = ['weapon', 'staff', 'chestplate', 'helmet', 'ring', 'amulet'];

const ALLOWED_STATS = {
  resortera: ['attack', 'critChance', 'critDamage', 'penetration'],
  bow: ['attack', 'critChance', 'critDamage', 'penetration'],
  staff: ['magicDamage', 'magicCastSpeed', 'magicCritChance', 'magicCritDamage'],
  weapon: ['attack', 'critChance', 'critDamage', 'penetration'],
  chestplate: ['maxHp', 'defense', 'regen', 'speed'],
  helmet: ['maxHp', 'defense', 'regen', 'speed'],
  ring: ['attack', 'defense', 'maxHp', 'speed', 'critChance', 'critDamage', 'regen', 'penetration'],
  amulet: ['attack', 'defense', 'maxHp', 'speed', 'critChance', 'critDamage', 'regen', 'penetration']
};

const LEGENDARY_POOL = {
  resortera: [
    { name: "La Tirachinas Legendaria", stats: { attack:28, critChance:0.33, critDamage:0.33, penetration:0.30 }, description: "Tensada con tendones de titán, dispara piedras con fuerza de cañón." },
    { name: "Resortera del Cazador Furtivo", stats: { attack:30, critChance:0.30, critDamage:0.33, penetration:0.33 }, description: "Ningún pájaro o bestia la vio venir jamás." }
  ],
  bow: [
    { name: "Canto de Viento", stats: { attack:28, critChance:0.33, critDamage:0.33, penetration:0.30 }, description: "Dispara con el silbido de los vientos ancestrales." },
    { name: "Susurro Silvano", stats: { attack:30, critChance:0.30, critDamage:0.33, penetration:0.33 }, description: "Tensado con las lianas más antiguas de la Isla." },
    { name: "Aliento de Halcón", stats: { attack:33, critChance:0.33, critDamage:0.28, penetration:0.31 }, description: "La letal precisión del depredador de las alturas." }
  ],
  staff: [
    { name: "Báculo del Orbe Eterno", stats: { magicDamage:33, magicCastSpeed:0.33, magicCritChance:0.30, magicCritDamage:0.33 }, description: "Un báculo ancestral coronado por un orbe que canaliza magia pura." },
    { name: "Cetro del Vacío Arcano", stats: { magicDamage:30, magicCastSpeed:0.33, magicCritChance:0.33, magicCritDamage:0.31 }, description: "Acelera los conjuros hasta desafiar el propio tiempo." },
    { name: "Vara de la Tormenta Astral", stats: { magicDamage:33, magicCastSpeed:0.29, magicCritChance:0.33, magicCritDamage:0.33 }, description: "Cada destello de su orbe desata golpes críticos devastadores." }
  ],
  weapon: [
    { name: "Filo del Rey Perdido", stats: { attack:33, critChance:0.30, critDamage:0.33, penetration:0.31 }, description: "El último rey de la Isla murió empuñando esta espada." },
    { name: "Rompealmas", stats: { attack:33, critChance:0.33, critDamage:0.25, penetration:0.33 }, description: "En la Isla, ninguna alma escapa a su filo." },
    { name: "Colmillo de Dragón", stats: { attack:30, critChance:0.33, critDamage:0.33, penetration:0.28 }, description: "Forjada con el colmillo del último dragón que caminó estas tierras." }
  ],
  chestplate: [
    { name: "Coraza del Titán", stats: { maxHp:333, defense:33, regen:3.3, speed:0.28 }, description: "Los titanes juraron defender la Isla con esta coraza." },
    { name: "Manto de Sombras", stats: { maxHp:281, defense:28, regen:2.8, speed:0.33 }, description: "Solo las sombras más antiguas conocen a su verdadero dueño." },
    { name: "Armadura Estelar", stats: { maxHp:333, defense:30, regen:3.0, speed:0.30 }, description: "Una estrella cayó sobre la Isla para darle origen." }
  ],
  helmet: [
    { name: "Corona del Rey Loco", stats: { maxHp:300, defense:33, regen:3.3, speed:0.28 }, description: "La Isla jamás volvió a ser la misma desde que la llevó un rey." },
    { name: "Yelmo del Abismo", stats: { maxHp:333, defense:28, regen:2.8, speed:0.33 }, description: "Extraído del abismo oculto bajo la Isla." },
    { name: "Visión Verdadera", stats: { maxHp:281, defense:33, regen:3.3, speed:0.30 }, description: "La Isla revela sus secretos solo ante esta mirada." }
  ],
  ring: [
    { name: "Anillo de los Antiguos Reyes", stats: { attack:33, maxHp:333, critChance:0.33, speed:0.33 }, description: "Los primeros reyes sellaron aquí el destino de la Isla." },
    { name: "Bucle Temporal", stats: { speed:0.33, regen:3.3, defense:33, penetration:0.33 }, description: "El tiempo dejó de avanzar en un rincón olvidado de la Isla." },
    { name: "Sello de Sangre", stats: { attack:33, critDamage:0.33, maxHp:333, regen:3.3 }, description: "Los últimos sobrevivientes juraron con este sello no abandonar la Isla." }
  ],
  amulet: [
    { name: "Ojo de la Tormenta", stats: { attack:33, speed:0.33, critChance:0.33, penetration:0.33 }, description: "Toda tormenta nace donde la Isla toca el horizonte." },
    { name: "Corazón de Hielo", stats: { defense:33, maxHp:333, regen:3.3, critDamage:0.33 }, description: "Bajo los glaciares eternos de la Isla aún sigue latiendo." },
    { name: "Amuleto del Caos", stats: { attack:33, penetration:0.33, critChance:0.33, critDamage:0.33 }, description: "Existía antes de que la Isla tuviera nombre." }
  ]
};

function getRandomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function getRandomFloat(min, max) {
  return Math.random() * (max - min) + min;
}

function generateProceduralItem(mobType = null, forcedType = null, forcedRarity = null, superiorCount = 0, baseEquipStats = null) {
  let rarity = 'normal';
  
  if (forcedRarity) {
    rarity = forcedRarity;
  } else {
    const roll = Math.random() * 100;
    if (mobType === 'golem') {
      if (roll < 85) rarity = 'magic';
      else if (roll < 95) rarity = 'rare';
      else rarity = 'legendary';
    } else {
      if (roll < 70) rarity = 'normal';
      else if (roll < 85) rarity = 'magic';
      else if (roll < 95) rarity = 'rare';
      else rarity = 'legendary';
    }
  }

  const type = forcedType || ITEM_TYPES[Math.floor(Math.random() * ITEM_TYPES.length)];
  
  if (rarity === 'legendary') {
    const pool = LEGENDARY_POOL[type];
    const unique = pool[Math.floor(Math.random() * pool.length)];
    return {
      id: type + '_' + Math.random().toString(36).substring(2, 10),
      name: unique.name,
      type: type,
      slot: (type === 'bow' || type === 'resortera' || type === 'staff') ? 'weapon' : type,
      rarityName: rarity,
      color: RARITIES.legendary.color,
      stats: { ...unique.stats },
      description: unique.description,
      amount: 1,
      price: 1000
    };
  }

  const rarityInfo = RARITIES[rarity];
  const possibleStats = [...ALLOWED_STATS[type]];
  
  for (let i = possibleStats.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [possibleStats[i], possibleStats[j]] = [possibleStats[j], possibleStats[i]];
  }

  let selectedStats = [];
  if (baseEquipStats) {
    // Keep the old stats first
    const oldStats = Object.keys(baseEquipStats);
    selectedStats = [...oldStats];
    // Fill the rest if rarity allows more stats
    if (selectedStats.length < rarityInfo.statCount) {
      for (const st of possibleStats) {
        if (!selectedStats.includes(st)) {
          selectedStats.push(st);
          if (selectedStats.length >= rarityInfo.statCount) break;
        }
      }
    }
    // Truncate if new rarity is smaller than old one
    if (selectedStats.length > rarityInfo.statCount) {
      selectedStats = selectedStats.slice(0, rarityInfo.statCount);
    }
  } else {
    selectedStats = possibleStats.slice(0, rarityInfo.statCount);
  }

  const stats = {};

  for (const stat of selectedStats) {
    let min, max, isFloat = false, isPercentage = false;

    if (SPECIAL_STATS_RANGES[stat]) {
       min = SPECIAL_STATS_RANGES[stat][rarity][0];
       max = SPECIAL_STATS_RANGES[stat][rarity][1];
       if (stat === 'speed' || stat === 'regen') isFloat = true;
    } else {
       min = rarityInfo.range[0];
       max = rarityInfo.range[1];
       if (stat === 'critChance' || stat === 'critDamage' || stat === 'penetration' || stat === 'magicCastSpeed' || stat === 'magicCritChance' || stat === 'magicCritDamage') {
         isPercentage = true;
       }
    }

    let bestValue = baseEquipStats && baseEquipStats[stat] !== undefined ? baseEquipStats[stat] : -Infinity;
    const rollsCount = 1 + superiorCount;
    for (let r = 0; r < rollsCount; r++) {
      let rolled;
      if (isPercentage) {
        rolled = Math.min(getRandomInt(min, max) / 100, STATS_CAPS[stat]);
      } else if (isFloat) {
        rolled = Math.min(parseFloat(getRandomFloat(min, max).toFixed(2)), STATS_CAPS[stat]);
      } else {
        rolled = Math.min(getRandomInt(min, max), STATS_CAPS[stat]);
      }
      
      if (rolled > bestValue) bestValue = rolled;
      
      // Stop early if max is reached
      let currentMax;
      if (isPercentage) currentMax = Math.min(max / 100, STATS_CAPS[stat]);
      else if (isFloat) currentMax = Math.min(max, STATS_CAPS[stat]);
      else currentMax = Math.min(max, STATS_CAPS[stat]);
      
      if (bestValue >= currentMax) break;
    }
    stats[stat] = bestValue;
  }

  const typeNames = {
    resortera: ['Resortera', 'Resortera Rústica', 'Resortera de Caza', 'Resortera Clásica', 'Gomera'],
    bow: ['Arco Compuesto', 'Arco Rústico', 'Arco de Caza', 'Arco Corto', 'Arco de Madera'],
    staff: ['Báculo con Orbe', 'Bastón Arcano', 'Cetro con Orbe', 'Vara Mística', 'Báculo Elemental'],
    weapon: ['Espada', 'Hacha', 'Daga', 'Maza', 'Lanza'],
    chestplate: ['Armadura', 'Pechera', 'Cota', 'Manto'],
    helmet: ['Casco', 'Yelmo', 'Capucha', 'Corona'],
    ring: ['Anillo', 'Aro', 'Sortija'],
    amulet: ['Amuleto', 'Collar', 'Talismán']
  };
  const adjs = ['Antiguo(a)', 'Místico(a)', 'Desgastado(a)', 'Brillante', 'Oscuro(a)'];
  
  const baseName = typeNames[type][Math.floor(Math.random() * typeNames[type].length)];
  const adj = adjs[Math.floor(Math.random() * adjs.length)];
  
  return {
    id: type + '_' + Math.random().toString(36).substring(2, 10),
    name: `${baseName} ${adj}`,
    type: type,
    slot: (type === 'bow' || type === 'resortera' || type === 'staff') ? 'weapon' : type,
    icon: type === 'resortera' ? '/sprites/resortera.png' : undefined,
    rarityName: rarity,
    color: rarityInfo.color,
    stats: stats,
    amount: 1,
    price: rarityInfo.statCount * 50
  };
}
// ===================================================================

function getOrbElementClass(orb) {
  if (!orb) return null;
  if (orb.id === 'orb_violet' || orb.color === '#a855f7' || (orb.name && orb.name.toLowerCase().includes('violeta'))) return 'Mago';
  if (orb.id === 'orb_green'  || orb.color === '#22c55e' || (orb.name && orb.name.toLowerCase().includes('verde')))   return 'Arquero';
  if (orb.id === 'orb_yellow' || orb.color === '#eab308' || (orb.name && orb.name.toLowerCase().includes('amarill'))) return 'Lightning';
  if (orb.id === 'orb_blue'   || orb.color === '#3b82f6' || (orb.name && orb.name.toLowerCase().includes('azul')))    return 'Ice';
  if (orb.id === 'orb_red'    || orb.color === '#ef4444' || (orb.name && orb.name.toLowerCase().includes('rojo')))    return 'Fire';
  return null;
}

function getEffectiveClass(player) {
  if (!player || !player.equipment) {
    return 'Guerrero';
  }
  const orbClass = getOrbElementClass(player.equipment.orb);
  if (orbClass) return orbClass;

  // Si no tiene orbe pero tiene un arco o resortera en el slot de arma -> Clase Arquero
  const weapon = player.equipment.weapon;
  if (weapon && (weapon.type === 'bow' || weapon.type === 'resortera' || weapon.id?.startsWith('bow') || weapon.id?.startsWith('resortera') || (weapon.name && (weapon.name.toLowerCase().includes('arco') || weapon.name.toLowerCase().includes('resortera') || weapon.name.toLowerCase().includes('gomera'))))) {
    return 'Arquero';
  }

  return 'Guerrero';
}

function getOrbStats(player) {
  const base = { rangeBonus: 0, cooldownBonus: 0, speedBonus: 0, damageBonus: 0 };
  if (!player || !player.equipment || !player.equipment.orb) return base;
  const orb = player.equipment.orb;
  if (!orb.orbStats) return base;
  return {
    rangeBonus: orb.orbStats.rangeBonus || 0,
    cooldownBonus: orb.orbStats.cooldownBonus || 0,
    speedBonus: orb.orbStats.speedBonus || 0,
    damageBonus: orb.orbStats.damageBonus || 0
  };
}

/**
 * Calcula los parámetros efectivos del orbe equipado (rango, daño base D, velocidad y radio GOD TIER).
 * Mantiene la fórmula exacta de las 5 clases elementales, incluyendo stats normales y ASCENDED.
 */
function getOrbCombatParams(player) {
  if (!player || !player.equipment || !player.equipment.orb) return null;
  const orbClass = getOrbElementClass(player.equipment.orb);
  if (!orbClass) return null;

  const orbStats = getOrbStats(player);
  const atk = (player.statsTotal?.attack || player.statsBase?.attack || 10) + (player.statsTotal?.magicDamage || 0);

  let baseRange = ARCHER_RANGE;
  let baseDamageMult = 1.0;
  let baseSpeed = ARROW_SPEED;

  if (orbClass === 'Arquero') {
    baseRange = ARCHER_RANGE;
    baseDamageMult = 1.0;
    baseSpeed = ARROW_SPEED;
  } else if (orbClass === 'Mago') {
    baseRange = MAGO_RANGE;
    baseDamageMult = 1.5;
    baseSpeed = ORB_SPEED;
  } else if (orbClass === 'Lightning') {
    baseRange = LIGHTNING_RANGE;
    baseDamageMult = 1.3;
    baseSpeed = 0;
  } else if (orbClass === 'Ice') {
    baseRange = ICE_RANGE;
    baseDamageMult = 1.1;
    baseSpeed = ICE_SHARD_SPEED;
  } else if (orbClass === 'Fire') {
    baseRange = FIRE_RANGE;
    baseDamageMult = 1.2;
    baseSpeed = FIRE_ORB_SPEED;
  }

  const effRange = baseRange + orbStats.rangeBonus;
  const effDamage = Math.max(1, Math.floor(atk * (baseDamageMult + orbStats.damageBonus)));
  const effSpeed = baseSpeed + orbStats.speedBonus;
  const godRadius = Math.floor(effRange * 1.5);

  return { orbClass, effRange, effDamage, effSpeed, godRadius };
}

function getMagicCooldown(player, baseCooldown, orbCooldownBonus) {
  const raw = baseCooldown - Math.abs(orbCooldownBonus || 0);
  const castSpeed = Math.min(0.50, Math.max(0, player.statsTotal?.magicCastSpeed || 0));
  return Math.max(100, Math.floor(raw * (1 - castSpeed)));
}

function getMagicBaseAttack(player) {
  return (player.statsTotal?.attack || 0) + (player.statsTotal?.magicDamage || 0);
}

function rollMagicCritDamage(player, baseDamage) {
  const mCritChance = Math.max(0, player.statsTotal?.magicCritChance || 0);
  if (mCritChance > 0 && Math.random() < mCritChance) {
    const mCritMult = 1.5 + Math.max(0, player.statsTotal?.magicCritDamage || 0);
    return { damage: Math.max(1, Math.floor(baseDamage * mCritMult)), isCrit: true };
  }
  return { damage: Math.max(1, Math.floor(baseDamage)), isCrit: false };
}

/**
 * Aplica daño a un mob siguiendo el orden oficial:
 * 1) Daño del atacante -> 2) Defensa del mob -> 3) Vulnerabilidad x2 si está congelado -> 4) Restar HP.
 * Retorna el daño final aplicado.
 */
function applyDamageToMob(mob, rawDamage, attackerSocketId, options = {}) {
  if (!mob || !mob.alive) return 0;
  const now = options.now || Date.now();
  let finalDmg = Math.max(1, Math.floor(rawDamage) - Math.floor((mob.defense || 0) * 0.5));
  if (mob.frozenUntil && now < mob.frozenUntil) {
    finalDmg *= 2;
  }
  mob.hp -= finalDmg;

  if (attackerSocketId && !options.skipAggro) {
    mob.targetId = attackerSocketId;
    mob.lastDamagedBy = attackerSocketId;
  }

  if (mob.hp <= 0 && mob.alive && !options.skipKill) {
    killMob(mob, attackerSocketId);
  }
  return finalDmg;
}

function applyDamageToPlayer(targetPlayer, rawDamage, attackerSocketId, options = {}) {
  if (!targetPlayer || targetPlayer.hp <= 0) return 0;
  const now = options.now || Date.now();
  const def = targetPlayer.statsTotal?.defense || 0;
  let finalDmg = Math.max(1, Math.floor(rawDamage) - Math.floor(def * 0.5));
  if (targetPlayer.frozenUntil && now < targetPlayer.frozenUntil) {
    finalDmg *= 2;
  }
  targetPlayer.hp -= finalDmg;

  if (targetPlayer.hp <= 0 && !options.skipKill) {
    killPlayerByPlayer(targetPlayer.id, attackerSocketId);
  }
  return finalDmg;
}

function getMobsInRadius(cx, cy, radius) {
  const result = [];
  const rSq = radius * radius;
  for (const mob of state.mobs) {
    if (!mob.alive) continue;
    const mWidth = mob.isElite ? MOB_WIDTH * 1.5 : MOB_WIDTH;
    const mHeight = mob.isElite ? MOB_HEIGHT * 1.5 : MOB_HEIGHT;
    const mcx = mob.x + mWidth / 2;
    const mcy = mob.y + mHeight / 2;
    const dx = mcx - cx;
    const dy = mcy - cy;
    if (dx * dx + dy * dy <= rSq) {
      result.push({ mob, mcx, mcy, distSq: dx * dx + dy * dy });
    }
  }
  return result;
}

/**
 * Retorna todos los objetivos vivos dentro del radio: mobs + otros jugadores (PvP), excluyendo al atacante.
 */
function getTargetsInRadius(cx, cy, radius, ownerSocketId) {
  const result = [];
  const rSq = radius * radius;

  for (const mob of state.mobs) {
    if (!mob.alive) continue;
    const mWidth = mob.isElite ? MOB_WIDTH * 1.5 : MOB_WIDTH;
    const mHeight = mob.isElite ? MOB_HEIGHT * 1.5 : MOB_HEIGHT;
    const tx = mob.x + mWidth / 2;
    const ty = mob.y + mHeight / 2;
    const dx = tx - cx;
    const dy = ty - cy;
    if (dx * dx + dy * dy <= rSq) {
      result.push({ entity: mob, isPlayer: false, id: mob.id, cx: tx, cy: ty, distSq: dx * dx + dy * dy });
    }
  }

  for (const pid in state.players) {
    if (pid === ownerSocketId) continue;
    const p = state.players[pid];
    if (!p || p.hp <= 0) continue;
    const tx = p.x + PLAYER_SIZE / 2;
    const ty = p.y + PLAYER_SIZE / 2;
    const dx = tx - cx;
    const dy = ty - cy;
    if (dx * dx + dy * dy <= rSq) {
      result.push({ entity: p, isPlayer: true, id: pid, cx: tx, cy: ty, distSq: dx * dx + dy * dy });
    }
  }

  return result;
}

function spawnArcherGodWave(ownerId, player, waveIndex, speed, damage, maxDistance) {
  if (!player || player.hp <= 0) return;
  const pcx = player.x + PLAYER_SIZE / 2;
  const pcy = player.y + PLAYER_SIZE / 2;
  // Oleadas impares (humanas 1,3,5,7 -> waveIndex 0,2,4,6): 0°. Pares (2,4,6,8 -> 1,3,5,7): 7.5°.
  const offsetDeg = (waveIndex % 2 === 1) ? 7.5 : 0;
  const waveHitMobs = new Set(); // Máximo 1 impacto por enemigo por oleada
  const now = Date.now();

  for (let i = 0; i < 24; i++) {
    const angleRad = ((i * 15) + offsetDeg) * (Math.PI / 180);
    const projId = 'proj_' + nextProjectileId++;
    state.projectiles[projId] = {
      id: projId,
      type: 'god_arrow',
      isStraight: true,
      x: pcx,
      y: pcy,
      vx: Math.cos(angleRad) * speed,
      vy: Math.sin(angleRad) * speed,
      speed,
      ownerId,
      damage,
      distanceTraveled: 0,
      maxDistance,
      pierceLeft: 3,
      hitMobIds: new Set(),
      waveHitMobs,
      spawnTime: now
    };
  }
}

function cancelPlayerGodEffects(socketId) {
  if (!socketId) return;
  let removed = false;
  if (Array.isArray(state.activeGodEffects)) {
    for (let i = state.activeGodEffects.length - 1; i >= 0; i--) {
      if (state.activeGodEffects[i].ownerId === socketId) {
        state.activeGodEffects.splice(i, 1);
        removed = true;
      }
    }
  }
  for (const projId in state.projectiles) {
    const proj = state.projectiles[projId];
    if (proj && proj.ownerId === socketId && proj.type === 'god_arrow') {
      delete state.projectiles[projId];
      removed = true;
    }
  }
  if (removed) {
    io.emit('godSkillCancel', { ownerId: socketId });
  }
}

function executeGodTierSkill(socketId, player) {
  const orb = player?.equipment?.orb;
  if (!orb || (orb.orbLevel || 1) < 7) return { ok: false, reason: 'not_level_7' };

  const params = getOrbCombatParams(player);
  if (!params) return { ok: false, reason: 'invalid_orb' };

  const { orbClass, effDamage: D, effSpeed, godRadius } = params;
  const godSkill = GOD_TIER_SKILLS[orbClass];
  if (!godSkill) return { ok: false, reason: 'no_skill' };

  const upgrades = Array.isArray(orb.orbUpgrades) ? orb.orbUpgrades : [];
  if (!upgrades.includes(godSkill.id)) return { ok: false, reason: 'not_unlocked' };

  const now = Date.now();
  if (orb.godTierCooldownUntil && now < orb.godTierCooldownUntil) {
    return { ok: false, reason: 'cooldown', remainingMs: orb.godTierCooldownUntil - now };
  }

  // Iniciar cooldown independiente de 30 segundos en la orbe
  orb.godTierCooldownUntil = now + GOD_TIER_COOLDOWN_MS;
  const pcx = player.x + PLAYER_SIZE / 2;
  const pcy = player.y + PLAYER_SIZE / 2;

  if (orbClass === 'Arquero') {
    // 🟢 NATURE'S APOCALYPSE: 8 oleadas x 24 flechas (192 total), 500ms intervalo, 0.40D, pierce 3
    const arrowDmg = Math.max(1, Math.floor(D * 0.40));
    const arrowSpeed = Math.max(1, effSpeed);
    spawnArcherGodWave(socketId, player, 0, arrowSpeed, arrowDmg, godRadius);
    state.activeGodEffects.push({
      id: 'godeff_' + nextGodEffectId++,
      type: 'natures_apocalypse',
      orbClass: 'Arquero',
      ownerId: socketId,
      nextWaveIndex: 1,
      totalWaves: 8,
      nextWaveAt: now + 500,
      intervalMs: 500,
      arrowSpeed,
      arrowDmg,
      maxDistance: godRadius
    });
    io.emit('godSkillVfx', {
      type: 'natures_apocalypse',
      x: pcx,
      y: pcy,
      radius: godRadius,
      ownerId: socketId,
      duration: 4000
    });
  } else if (orbClass === 'Mago') {
    // 🟣 ABSOLUTE ANNIHILATION: 3D inicial a mobs y jugadores (PvP), ejecución débiles, máx 8% élites, 0% jefes
    const targets = getTargetsInRadius(pcx, pcy, godRadius, socketId);
    const executedTargets = [];
    const hitTargets = [];

    for (const { entity, isPlayer, cx: mcx, cy: mcy } of targets) {
      if (isPlayer) {
        applyDamageToPlayer(entity, 3 * D, socketId, { now });
        hitTargets.push({ x: mcx, y: mcy });
      } else if (entity.isBoss) {
        applyDamageToMob(entity, 3 * D, socketId, { now });
        hitTargets.push({ x: mcx, y: mcy });
      } else if (entity.isElite) {
        applyDamageToMob(entity, 3 * D, socketId, { now, skipKill: true });
        if (entity.hp <= 0) {
          killMob(entity, socketId);
          hitTargets.push({ x: mcx, y: mcy });
        } else {
          const execChance = Math.min(0.08, (0.4 * D) / entity.hp);
          if (Math.random() < execChance) {
            entity.hp = 0;
            killMob(entity, socketId);
            executedTargets.push({ x: mcx, y: mcy, isElite: true });
            io.to(socketId).emit('floatingText', { x: entity.x, y: entity.y - 12, text: '💀 ANNIHILATED!', color: '#d946ef' });
          } else {
            hitTargets.push({ x: mcx, y: mcy });
          }
        }
      } else {
        // Enemigo normal: ejecuta si nivel <= player.level - 3 Y maxHp <= 4 * D
        if ((entity.level || 1) <= (player.level || 1) - 3 && (entity.maxHp || 0) <= 4 * D) {
          entity.hp = 0;
          killMob(entity, socketId);
          executedTargets.push({ x: mcx, y: mcy, isElite: false });
          io.to(socketId).emit('floatingText', { x: entity.x, y: entity.y - 12, text: '☠️ ANNIHILATED', color: '#a855f7' });
        } else {
          applyDamageToMob(entity, 3 * D, socketId, { now });
          hitTargets.push({ x: mcx, y: mcy });
        }
      }
    }

    io.emit('godSkillVfx', {
      type: 'absolute_annihilation',
      ownerId: socketId,
      x: pcx,
      y: pcy,
      radius: godRadius,
      executedTargets,
      hitTargets
    });
  } else if (orbClass === 'Lightning') {
    // 🟡 DIVINE CATACLYSM: 3.2D inicial a mobs y PvP, 33% cadena de 0.8D (máx 8 saltos), 20% stun
    const targets = getTargetsInRadius(pcx, pcy, godRadius, socketId);
    const stunResolved = new Set();
    const stunnedTargets = [];
    const strikes = [];
    const arcs = [];

    const tryStun = (targetEntity, isPlayer, tx, ty) => {
      const tid = targetEntity.id;
      if (stunResolved.has(tid)) return;
      stunResolved.add(tid);
      if (!isPlayer && targetEntity.isBoss) return; // Jefes inmunes al stun
      if (Math.random() < 0.20) {
        const stunDur = (!isPlayer && targetEntity.isElite) ? 350 : 700;
        targetEntity.stunnedUntil = Math.max(targetEntity.stunnedUntil || 0, now + stunDur);
        stunnedTargets.push({ x: tx, y: ty });
        io.to(socketId).emit('floatingText', { x: targetEntity.x, y: targetEntity.y - 12, text: '⚡ STUN', color: '#fde047' });
      }
    };

    for (const { entity, isPlayer, id: tid, cx: mcx, cy: mcy } of targets) {
      if (isPlayer ? entity.hp <= 0 : !entity.alive) continue;
      if (isPlayer) applyDamageToPlayer(entity, 3.2 * D, socketId, { now });
      else applyDamageToMob(entity, 3.2 * D, socketId, { now });
      strikes.push({ x: mcx, y: mcy });
      tryStun(entity, isPlayer, mcx, mcy);

      // 33% chance independiente de iniciar cadena (salta entre mobs y jugadores PvP)
      if (Math.random() < 0.33) {
        const visited = new Set([tid]);
        let currX = mcx;
        let currY = mcy;
        let jumps = 0;

        while (jumps < 8) {
          let bestCand = null;
          let bestIsPlayer = false;
          let bestDistSq = Infinity;
          let bestX = 0;
          let bestY = 0;

          const allCandidates = getTargetsInRadius(pcx, pcy, godRadius, socketId);
          for (const cand of allCandidates) {
            if (visited.has(cand.id)) continue;
            const jdx = cand.cx - currX;
            const jdy = cand.cy - currY;
            const dSq = jdx * jdx + jdy * jdy;
            if (dSq < bestDistSq) {
              bestDistSq = dSq;
              bestCand = cand.entity;
              bestIsPlayer = cand.isPlayer;
              bestX = cand.cx;
              bestY = cand.cy;
            }
          }

          if (!bestCand) break;

          if (bestIsPlayer) applyDamageToPlayer(bestCand, 0.8 * D, socketId, { now });
          else applyDamageToMob(bestCand, 0.8 * D, socketId, { now });
          tryStun(bestCand, bestIsPlayer, bestX, bestY);
          arcs.push({ fromX: currX, fromY: currY, toX: bestX, toY: bestY });
          visited.add(bestCand.id);
          currX = bestX;
          currY = bestY;
          jumps++;

          if (Math.random() >= 0.33) break;
        }
      }
    }

    io.emit('godSkillVfx', {
      type: 'divine_cataclysm',
      ownerId: socketId,
      x: pcx,
      y: pcy,
      radius: godRadius,
      strikes,
      arcs,
      stunnedTargets
    });
  } else if (orbClass === 'Ice') {
    // 🔵 ABSOLUTE ZERO: congela mobs y PvP (x2 vuln) + 4 oleadas de 0.35D
    const targets = getTargetsInRadius(pcx, pcy, godRadius, socketId);
    const frozenTargets = [];
    for (const { entity, isPlayer, cx: mcx, cy: mcy } of targets) {
      const freezeDur = (!isPlayer && entity.isBoss) ? 500 : ((!isPlayer && entity.isElite) ? 1000 : 2000);
      entity.frozenUntil = Math.max(entity.frozenUntil || 0, now + freezeDur);
      frozenTargets.push({ x: mcx, y: mcy });
      io.to(socketId).emit('floatingText', { x: entity.x, y: entity.y - 12, text: '❄️ FROZEN x2', color: '#60a5fa' });
    }

    state.activeGodEffects.push({
      id: 'godeff_' + nextGodEffectId++,
      type: 'absolute_zero_storm',
      orbClass: 'Ice',
      ownerId: socketId,
      centerX: pcx,
      centerY: pcy,
      radius: godRadius,
      waveDamage: 0.35 * D,
      waveTimes: [now + 250, now + 750, now + 1250, now + 1750],
      nextWaveIndex: 0
    });

    io.emit('godSkillVfx', {
      type: 'absolute_zero',
      ownerId: socketId,
      x: pcx,
      y: pcy,
      radius: godRadius,
      frozenTargets
    });
  } else if (orbClass === 'Fire') {
    // 🔴 INFERNAL APOCALYPSE: meteoritos sobre mobs y PvP (2.6D directo) + zonas de fuego 4s (0.25D/s, máx 1D)
    const targets = getTargetsInRadius(pcx, pcy, godRadius, socketId);
    const meteors = targets.map(({ cx, cy }) => ({ x: cx, y: cy }));
    // Si no hay objetivos en rango, igualmente cae un meteorito visual en el centro del área
    if (meteors.length === 0) {
      meteors.push({ x: pcx, y: pcy });
    }

    state.activeGodEffects.push({
      id: 'godeff_' + nextGodEffectId++,
      type: 'infernal_apocalypse',
      orbClass: 'Fire',
      ownerId: socketId,
      centerX: pcx,
      centerY: pcy,
      radius: godRadius,
      directDamage: 2.6 * D,
      dotPerSec: 0.25 * D,
      maxDotTotal: 1.0 * D,
      meteors,
      impactAt: now + 300,
      impacted: false,
      zones: [],
      directHitMobIds: new Set(),
      fireDmgByMob: {},
      nextTickAt: now + 800,
      endTime: now + 4650
    });

    io.emit('godSkillVfx', {
      type: 'infernal_apocalypse_start',
      ownerId: socketId,
      x: pcx,
      y: pcy,
      radius: godRadius,
      meteors
    });
  }

  io.to(socketId).emit('inventoryUpdate', { equipment: player.equipment, gold: player.gold });
  saveCharacter(socketId);
  return { ok: true, godSkill, cooldownUntil: orb.godTierCooldownUntil };
}

function processActiveGodEffects(now) {
  if (!state.activeGodEffects || state.activeGodEffects.length === 0) return;

  for (let i = state.activeGodEffects.length - 1; i >= 0; i--) {
    const eff = state.activeGodEffects[i];

    // Doble seguridad: si el dueño se quitó/cambió la orbe, murió o se desconectó, detener al instante
    const effOwner = state.players[eff.ownerId];
    const currentOrbClass = effOwner?.equipment?.orb ? getOrbElementClass(effOwner.equipment.orb) : null;
    if (!effOwner || effOwner.hp <= 0 || !currentOrbClass || (eff.orbClass && currentOrbClass !== eff.orbClass)) {
      cancelPlayerGodEffects(eff.ownerId);
      continue;
    }

    if (eff.type === 'natures_apocalypse') {
      const owner = state.players[eff.ownerId];
      if (!owner || owner.hp <= 0) {
        state.activeGodEffects.splice(i, 1);
        continue;
      }
      if (now >= eff.nextWaveAt) {
        spawnArcherGodWave(eff.ownerId, owner, eff.nextWaveIndex, eff.arrowSpeed, eff.arrowDmg, eff.maxDistance);
        eff.nextWaveIndex++;
        if (eff.nextWaveIndex >= eff.totalWaves) {
          state.activeGodEffects.splice(i, 1);
        } else {
          eff.nextWaveAt += eff.intervalMs;
        }
      }
    } else if (eff.type === 'absolute_zero_storm') {
      if (now >= eff.waveTimes[eff.nextWaveIndex]) {
        const targets = getTargetsInRadius(eff.centerX, eff.centerY, eff.radius, eff.ownerId);
        for (const { entity, isPlayer } of targets) {
          if (isPlayer) applyDamageToPlayer(entity, eff.waveDamage, eff.ownerId, { now });
          else applyDamageToMob(entity, eff.waveDamage, eff.ownerId, { now });
        }
        io.emit('godSkillVfx', {
          type: 'absolute_zero_wave',
          ownerId: eff.ownerId,
          x: eff.centerX,
          y: eff.centerY,
          radius: eff.radius,
          waveIndex: eff.nextWaveIndex
        });
        eff.nextWaveIndex++;
        if (eff.nextWaveIndex >= eff.waveTimes.length) {
          state.activeGodEffects.splice(i, 1);
        }
      }
    } else if (eff.type === 'infernal_apocalypse') {
      if (!eff.impacted && now >= eff.impactAt) {
        eff.impacted = true;
        for (const m of eff.meteors) {
          // Evitar apilar zonas visuales redundantes a <35px para mantener alto FPS
          const tooClose = eff.zones.some(z => {
            const dx = z.x - m.x;
            const dy = z.y - m.y;
            return (dx * dx + dy * dy) < (35 * 35);
          });
          if (!tooClose) {
            // Forma irregular estilo Meteoro de Diablo 2 (núcleo + 4 lóbulos asimétricos)
            const lobes = [{ dx: 0, dy: 0, r: 42 }];
            const baseAng = Math.random() * Math.PI * 2;
            for (let li = 0; li < 4; li++) {
              const ang = baseAng + (li * Math.PI * 0.5) + (Math.random() - 0.5) * 0.45;
              const dist = 24 + Math.random() * 14;
              lobes.push({
                dx: Math.round(Math.cos(ang) * dist),
                dy: Math.round(Math.sin(ang) * dist * 0.72), // achatado 2.5D
                r: Math.round(26 + Math.random() * 10)
              });
            }
            eff.zones.push({ x: m.x, y: m.y, radius: 65, lobes });
          }
          const impactTargets = getTargetsInRadius(m.x, m.y, 55, eff.ownerId);
          for (const { entity, isPlayer, id: tid } of impactTargets) {
            if (eff.directHitMobIds.has(tid)) continue;
            eff.directHitMobIds.add(tid);
            if (isPlayer) applyDamageToPlayer(entity, eff.directDamage, eff.ownerId, { now });
            else applyDamageToMob(entity, eff.directDamage, eff.ownerId, { now });
          }
        }
        io.emit('godSkillVfx', {
          type: 'infernal_apocalypse_impact',
          ownerId: eff.ownerId,
          x: eff.centerX,
          y: eff.centerY,
          zones: eff.zones,
          duration: Math.max(500, eff.endTime - now)
        });
      }

      if (eff.impacted && now >= eff.nextTickAt && now <= eff.endTime) {
        // Tick cada 500ms (0.125D por tick = 0.25D/s, tope 1D) para que pisar el fuego sea súper responsivo
        eff.nextTickAt += 500;
        const tickAmount = eff.dotPerSec * 0.5;
        const hitThisTick = new Set();
        const allCandidates = [];
        for (const mob of state.mobs) {
          if (!mob.alive) continue;
          const mw = mob.isElite ? MOB_WIDTH * 1.5 : MOB_WIDTH;
          const mh = mob.isElite ? MOB_HEIGHT * 1.5 : MOB_HEIGHT;
          allCandidates.push({ entity: mob, isPlayer: false, id: mob.id, cx: mob.x + mw / 2, cy: mob.y + mh / 2 });
        }
        for (const pid in state.players) {
          if (pid === eff.ownerId) continue;
          const p = state.players[pid];
          if (!p || p.hp <= 0) continue;
          allCandidates.push({ entity: p, isPlayer: true, id: pid, cx: p.x + PLAYER_SIZE / 2, cy: p.y + PLAYER_SIZE / 2 });
        }

        for (const { entity, isPlayer, id: tid, cx: tcx, cy: tcy } of allCandidates) {
          if (hitThisTick.has(tid)) continue;
          const prevDot = eff.fireDmgByMob[tid] || 0;
          if (prevDot >= eff.maxDotTotal) continue;

          // Hitbox real por lóbulos irregulares (coincide con el fuego dibujado en el suelo)
          let inFire = false;
          for (const z of eff.zones) {
            const lobes = z.lobes || [{ dx: 0, dy: 0, r: z.radius }];
            for (const l of lobes) {
              const dx = tcx - (z.x + l.dx);
              const dy = tcy - (z.y + l.dy);
              if (dx * dx + dy * dy <= l.r * l.r) {
                inFire = true;
                break;
              }
            }
            if (inFire) break;
          }

          if (inFire) {
            hitThisTick.add(tid);
            const rawTick = Math.min(tickAmount, eff.maxDotTotal - prevDot);
            if (rawTick > 0) {
              eff.fireDmgByMob[tid] = prevDot + rawTick;
              const applied = isPlayer
                ? applyDamageToPlayer(entity, rawTick, eff.ownerId, { now })
                : applyDamageToMob(entity, rawTick, eff.ownerId, { now });
              if (eff.ownerId && applied > 0) {
                io.to(eff.ownerId).emit('floatingText', { x: entity.x + 11, y: entity.y - 10, text: `-${applied} 🔥`, color: '#fb923c' });
              }
            }
          }
        }
      }

      if (now >= eff.endTime) {
        state.activeGodEffects.splice(i, 1);
      }
    }
  }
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
    penetration: player.statsBase.penetration || 0,
    magicDamage: 0,
    magicCastSpeed: 0,
    magicCritChance: 0,
    magicCritDamage: 0,
  };

  const equipSlots = ['helmet', 'chestplate', 'weapon', 'ring1', 'ring2', 'amulet', 'orb'];
  for (const slot of equipSlots) {
    const item = player.equipment[slot];
    if (item && item.stats) {
      for (const stat in item.stats) {
        if (total[stat] !== undefined) {
          total[stat] += item.stats[stat];
        } else if (stat === 'penetration') {
          // Fallback just in case penetration wasn't initialized
          total[stat] = item.stats[stat];
        }
      }
    }
  }
  return total;
}

function canPlayerPickUpItem(player, item) {
  if (!player || !player.equipment || !item) return false;
  
  const slot = item.slot;

  // Frutas: se consumen directamente al pisarlas (curación/estamina)
  if (slot === 'fruit') return true;

  // Oro: se acumula en player.gold directamente, no usa slots
  if (slot === 'gold') return true;

  // Recursos: pueden apilarse hasta 24 por slot o ocupar un slot vacío
  if (slot === 'resource') {
    // 1. Stack existente con espacio
    for (let i = 0; i < 20; i++) {
      const cur = player.equipment[`inv${i}`];
      if (cur && cur.id === item.id && cur.amount < 24) {
        return true;
      }
    }
    // 2. Slot de inventario vacío
    for (let i = 0; i < 20; i++) {
      if (!player.equipment[`inv${i}`]) {
        return true;
      }
    }
    return false;
  }

  // Equipamiento (weapon, helmet, chestplate, ring, amulet, orb, etc.)
  if (slot === 'ring') {
    // Si alguno de los 2 anillos está libre, se equipa directo
    if (!player.equipment.ring1 || !player.equipment.ring2) {
      return true;
    }
  } else if (!player.equipment[slot]) {
    // Si el slot correspondiente está libre, se equipa directo
    return true;
  }

  // Si el slot de equipamiento ya está ocupado, necesita un slot libre en la mochila
  for (let i = 0; i < 20; i++) {
    if (!player.equipment[`inv${i}`]) {
      return true;
    }
  }

  return false;
}

function killPlayerByPlayer(victimId, killerId) {
  const victim = state.players[victimId];
  const killer = state.players[killerId];
  
  if (!victim || !killer) return;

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

  const keepRPG = {
    level: victim.level, exp: victim.exp, expToNext: victim.expToNext,
    gold: victim.gold || 0, statsBase: { ...victim.statsBase },
    characterId: victim.characterId, name: victim.name, charClass: victim.charClass, color: victim.color,
    skin: victim.skin || victim.equipment?.skin || 'default',
    equipment: { ...(victim.equipment || {}) }
  };
  const s = victim.score;
  delete state.players[victimId];
  io.to(victimId).emit('forceCloseShop');
  io.to(victimId).emit('playerDied', { respawnTime: RESPAWN_TIME });
  if (respawnTimers[victimId]) clearTimeout(respawnTimers[victimId]);
  respawnTimers[victimId] = setTimeout(() => spawnPlayer(victimId, s, keepRPG), RESPAWN_TIME);
}

function getTargetEntity(targetId) {
  if (!targetId) return null;
  const mob = state.mobs.find(m => m.id === targetId);
  if (mob) return mob;
  const player = state.players[targetId];
  if (player && player.hp > 0) return player;
  return null;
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
    // Velocidad NO sube con el nivel — solo mediante items de equipo
    
    leveledUp = true;
  }

  if (leveledUp) {
    player.statsTotal = calculateTotalStats(player);
    player.hp = player.statsTotal.maxHp; 
    io.to(socketId).emit('levelUp', { level: player.level, newStats: player.statsTotal });
    io.emit('notification', { message: `⬆️ ¡${player.name || socketId.substring(0,4)} subió al nivel ${player.level}!`, type: 'levelup' });
    updatePlayerLevelBounds();
  }
}

function addOrbExp(socketId, amount) {
  const player = state.players[socketId];
  if (!player || !player.equipment || !player.equipment.orb) return;
  const orb = player.equipment.orb;
  
  if (orb.orbLevel === undefined) orb.orbLevel = 1;
  if (orb.orbXP === undefined) orb.orbXP = 0;
  if (orb.orbXPToNext === undefined) orb.orbXPToNext = ORB_XP_BASE;
  if (!orb.orbUpgrades) orb.orbUpgrades = [];
  if (!orb.orbStats) orb.orbStats = { rangeBonus: 0, cooldownBonus: 0, speedBonus: 0, damageBonus: 0 };

  if (orb.orbLevel >= ORB_MAX_LEVEL) return;

  orb.orbXP += amount;
  if (orb.orbXP >= orb.orbXPToNext) {
    orb.orbXP -= orb.orbXPToNext;
    if (orb.orbLevel + 1 < ORB_MAX_LEVEL) {
      orb.orbXPToNext = Math.floor(orb.orbXPToNext * 2);
    }
    orbLevelUp(socketId, orb);
  }
  
  io.to(socketId).emit('inventoryUpdate', { equipment: player.equipment, gold: player.gold });
}

function orbLevelUp(socketId, orb) {
  orb.orbLevel++;

  // Nivel 7 GOD TIER: desbloqueo automático de la definitiva exclusiva del orbe (sin cartas de elección)
  if (orb.orbLevel === 7) {
    if (!Array.isArray(orb.orbUpgrades)) orb.orbUpgrades = [];
    const orbClass = getOrbElementClass(orb);
    const godSkill = orbClass ? GOD_TIER_SKILLS[orbClass] : null;

    if (godSkill && !orb.orbUpgrades.includes(godSkill.id)) {
      orb.orbUpgrades.push(godSkill.id);
    }

    const unlockPayload = godSkill ? {
      orbName: orb.name,
      orbColor: orb.color,
      orbClass,
      level: 7,
      skill: godSkill
    } : null;

    saveCharacter(socketId);

    // Compatibilidad con ASCENDED: si aún hay mejoras pendientes (ej. Mega Stat nivel 6),
    // respetar el orden: resolver ASCENDED primero y luego presentar GOD TIER.
    if (Array.isArray(orb.pendingUpgrades) && orb.pendingUpgrades.length > 0) {
      if (unlockPayload) orb.pendingGodUnlock = unlockPayload;
    } else if (unlockPayload) {
      io.to(socketId).emit('orbGodTierUnlocked', unlockPayload);
    }
    return;
  }

  let choices;
  const isAscendedLevel = orb.orbLevel === 6;

  if (isAscendedLevel) {
    // Nivel 6 ASCENDED: 3 cartas únicas aleatorias entre 4 Mega Stats
    const megaStats = [
      {
        id: 'stat_range_mega',
        label: 'Rango Ascendido',
        bonusText: '+100 px',
        icon: '🎯',
        isAscended: true,
        description: 'Incrementa permanentemente el rango de tu orbe en +100 px.'
      },
      {
        id: 'stat_cooldown_mega',
        label: 'Velocidad de Ataque Ascendida',
        bonusText: '-200 ms',
        icon: '⚡',
        isAscended: true,
        description: 'Reduce el cooldown de ataque en 200 ms (mínimo 100 ms).'
      },
      {
        id: 'stat_speed_mega',
        label: 'Velocidad de Proyectil Ascendida',
        bonusText: '+8 px/tick',
        icon: '☄️',
        isAscended: true,
        description: 'Aumenta permanentemente la velocidad de tus proyectiles en +8 px/tick.'
      },
      {
        id: 'stat_damage_mega',
        label: 'Daño Ascendido',
        bonusText: '+50%',
        icon: '💥',
        isAscended: true,
        description: 'Incrementa permanentemente el daño de impacto en un +50%.'
      }
    ];

    // Fisher-Yates shuffle para seleccionar exactamente 3 opciones únicas
    for (let i = megaStats.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [megaStats[i], megaStats[j]] = [megaStats[j], megaStats[i]];
    }
    choices = megaStats.slice(0, 3);
  } else {
    const allStats = [
      { id: 'stat_range', label: '+ Rango', description: `+${ORB_STAT_RANGE_BONUS}px de rango.` },
      { id: 'stat_cooldown', label: '+ Velocidad de Ataque', description: `-${ORB_STAT_COOLDOWN_BONUS}ms de cooldown.` },
      { id: 'stat_speed', label: '+ Velocidad de Proyectil', description: `+${ORB_STAT_SPEED_BONUS}px/tick.` },
      { id: 'stat_damage', label: '+ Daño de Impacto', description: `+${ORB_STAT_DAMAGE_BONUS * 100}% de daño.` }
    ];
    
    const shuffledStats = allStats.sort(() => 0.5 - Math.random());
    const stat1 = shuffledStats[0];
    const stat2 = shuffledStats[1];
    
    // Helper: returns the skill definition for this orb type
    const getBaseSkill = () => {
      if (orb.id === 'orb_green'  || orb.color === '#22c55e' || (orb.name && orb.name.toLowerCase().includes('verde')))
        return { id: 'skill_net',      label: 'Red Enraizadora',  description: 'Cada 6 impactos rootea al enemigo.' };
      if (orb.id === 'orb_violet' || orb.color === '#a855f7' || (orb.name && orb.name.toLowerCase().includes('violeta')))
        return { id: 'skill_deathray', label: 'Rayo Mortal',      description: '3% de chance de matar instantáneamente.' };
      if (orb.id === 'orb_yellow' || orb.color === '#eab308' || (orb.name && orb.name.toLowerCase().includes('amarill')))
        return { id: 'skill_chain',    label: 'Rayo en Cadena',   description: 'El rayo salta a 2 enemigos cercanos.' };
      if (orb.id === 'orb_blue'   || orb.color === '#3b82f6' || (orb.name && orb.name.toLowerCase().includes('azul')))
        return { id: 'skill_slow',     label: 'Escarcha',         description: 'Ralentiza un 50% al objetivo por 2s.' };
      if (orb.id === 'orb_red'    || orb.color === '#ef4444' || (orb.name && orb.name.toLowerCase().includes('rojo')))
        return { id: 'skill_burn',     label: 'Quemadura',        description: 'Deja quemando al objetivo por 3.5s.' };
      return null;
    };
    const tier2Skills = {
      skill_net:      { id: 'skill_net_2',      label: 'Red Avanzada',               description: 'Aumenta la duración de root +500ms.' },
      skill_deathray: { id: 'skill_deathray_2', label: 'Rayo Mortal Avanzado',        description: 'Aumenta la chance a 5%.' },
      skill_chain:    { id: 'skill_chain_2',    label: 'Rayo en Cadena Avanzado',     description: 'El rayo salta a 3 enemigos.' },
      skill_slow:     { id: 'skill_slow_2',     label: 'Escarcha Avanzada',           description: 'Aumenta la duración de ralentización a 3s.' },
      skill_burn:     { id: 'skill_burn_2',     label: 'Quemadura Avanzada',          description: 'Aumenta el daño de quemadura x1.5.' },
    };

    const baseSkill = getBaseSkill();
    const hasBase   = baseSkill && orb.orbUpgrades.includes(baseSkill.id);
    const hasTier2  = baseSkill && orb.orbUpgrades.includes(baseSkill.id + '_2');

    let skillChoice = null;

    // Decide which skill slot to offer at this level:
    if (orb.orbLevel <= 3) {
      if (!hasBase) {
        // Didn't take the base skill yet — offer it again
        skillChoice = baseSkill;
      } else if (!hasTier2) {
        // Has base, offer tier-2 upgrade
        skillChoice = tier2Skills[baseSkill.id] || null;
      }
      // If both taken, no skill slot this level
    } else if (orb.orbLevel === 4 || orb.orbLevel === 5) {
      // Level 4 & 5: 3 stats to choose from — no skill
      skillChoice = null;
    }

    choices = (orb.orbLevel === 4 || orb.orbLevel === 5)
      ? [shuffledStats[0], shuffledStats[1], shuffledStats[2]]
      : [stat1, stat2];
    if (skillChoice) choices.push(skillChoice);
  }

  if (!Array.isArray(orb.pendingUpgrades)) orb.pendingUpgrades = [];
  orb.pendingUpgrades.push({
    level: orb.orbLevel,
    isAscended: isAscendedLevel,
    choices
  });

  const currentPending = orb.pendingUpgrades[0];
  io.to(socketId).emit('orbLevelUpChoices', {
    orbName: orb.name,
    orbColor: orb.color,
    level: currentPending.level,
    isAscended: !!currentPending.isAscended || currentPending.level === 6,
    pendingCount: orb.pendingUpgrades.length,
    choices: currentPending.choices
  });
}

function spawnPlayer(socketId, initialScore = 0, keepRPG = null) {
  let rpgData = keepRPG;
  if (!rpgData) {
    rpgData = {
      level: 1,
      exp: 0,
      expToNext: calculateExpToNext(1),
      gold: 0,
      statsBase: {
        maxHp: 50,
        attack: 5,
        defense: 0,
        speed: 4.5,
        critChance: 0.05,
        critDamage: 1.5
      }
    };
  }

  // Si viene una posicion forzada del bootstrap la usamos, sino buscamos una valida
  const spawn = keepRPG?.forceSpawn || getValidSpawnPoint(true);
  const fallbackSkinColor = Math.abs(hashCode(socketId)) % 10;
  const fallbackClothesColor = Math.abs(hashCode(socketId + '_c')) % 10;
  const skinColor = keepRPG?.skinColor !== undefined
    ? keepRPG.skinColor
    : (keepRPG?.equipment?.skinColor !== undefined ? keepRPG.equipment.skinColor : fallbackSkinColor);
  const clothesColor = keepRPG?.clothesColor !== undefined
    ? keepRPG.clothesColor
    : (keepRPG?.equipment?.clothesColor !== undefined ? keepRPG.equipment.clothesColor : fallbackClothesColor);

  const newPlayer = {
    id: socketId,
    characterId: keepRPG?.characterId || null,
    name: keepRPG?.name || state.players[socketId]?.name || 'Aventurero_' + socketId.substring(0, 4),
    charClass: keepRPG?.charClass || 'Guerrero',
    skin: keepRPG?.skin || keepRPG?.equipment?.skin || 'default',
    skinColor,
    clothesColor,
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
      weapon: null, helmet: null, chestplate: null, amulet: null, ring1: null, ring2: null, orb: null,
      ...Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`inv${i}`, null])),
      ...Object.fromEntries(Array.from({ length: 4 }, (_, i) => [`craft${i}`, null])),
      ...(keepRPG?.equipment || {}),
      skinColor,
      clothesColor,
    },
    statsTotal: {}
  };

  newPlayer.statsTotal = calculateTotalStats(newPlayer);
  newPlayer.hp = newPlayer.statsTotal.maxHp;
  newPlayer.stamina = 100;
  newPlayer.maxStamina = 100;
  newPlayer.exhausted = false;

  state.players[socketId] = newPlayer;
  updatePlayerLevelBounds();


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
      stats_base:  { ...(p.statsBase || {}), skin: (p.skin || p.equipment?.skin || 'default'), skinColor: p.skinColor ?? 0, clothesColor: p.clothesColor ?? 0 },
      equipment:   { ...(p.equipment || {}), skin: (p.skin || p.equipment?.skin || 'default'), skinColor: p.skinColor ?? 0, clothesColor: p.clothesColor ?? 0 },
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
  const { name, char_class, skin, skinColor, clothesColor } = req.body || {};
  if (!name || name.trim().length < 2)
    return res.status(400).json({ error: 'Nombre de al menos 2 caracteres' });

  const finalClass = 'Guerrero';
  const selectedSkin = (skin === 'recruit_female' || skin === 'base1') ? skin : 'recruit';

  // Si no se especifica, elegir aleatoriamente entre 0 y 9 para piel y vestimenta (10 variantes de cada uno)
  const finalSkinColor = (typeof skinColor === 'number' && skinColor >= 0 && skinColor <= 9)
    ? Math.floor(skinColor)
    : Math.floor(Math.random() * 10);
  const finalClothesColor = (typeof clothesColor === 'number' && clothesColor >= 0 && clothesColor <= 9)
    ? Math.floor(clothesColor)
    : Math.floor(Math.random() * 10);

  // Máximo 3 personajes
  const { count } = await supabase
    .from('characters')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', req.user.id);
  if (count >= 3)
    return res.status(400).json({ error: 'Máximo 3 personajes por cuenta' });

  const initialEquipment = {
    skin: selectedSkin,
    skinColor: finalSkinColor,
    clothesColor: finalClothesColor,
    weapon: null, helmet: null, chestplate: null, amulet: null, ring1: null, ring2: null, orb: null,
    inv0: { id: 'orb_red', name: 'Orbe Roja', slot: 'orb', type: 'orb', color: '#ef4444', rarity: 1, rarityName: 'normal', description: 'Una resplandeciente orbe de fuego.' },
    inv1: { id: 'orb_blue', name: 'Orbe Azul', slot: 'orb', type: 'orb', color: '#3b82f6', rarity: 1, rarityName: 'normal', description: 'Una resplandeciente orbe de agua.' },
    inv2: { id: 'orb_green', name: 'Orbe Verde', slot: 'orb', type: 'orb', color: '#22c55e', rarity: 1, rarityName: 'normal', description: 'Una resplandeciente orbe de naturaleza.' },
    inv3: { id: 'orb_yellow', name: 'Orbe Amarilla', slot: 'orb', type: 'orb', color: '#eab308', rarity: 1, rarityName: 'normal', description: 'Una resplandeciente orbe de luz.' },
    inv4: { id: 'orb_violet', name: 'Orbe Violeta', slot: 'orb', type: 'orb', color: '#a855f7', rarity: 1, rarityName: 'normal', description: 'Una resplandeciente orbe arcana.' },
    ...Object.fromEntries(Array.from({ length: 15 }, (_, i) => [`inv${i + 5}`, null])),
    ...Object.fromEntries(Array.from({ length: 4 }, (_, i) => [`craft${i}`, null]))
  };

  const { data, error } = await supabase
    .from('characters')
    .insert({
      user_id: req.user.id,
      name: name.trim().substring(0, 16),
      char_class: finalClass,
      gold: 0,
      equipment: initialEquipment,
      stats_base: { skin: selectedSkin, skinColor: finalSkinColor, clothesColor: finalClothesColor, maxHp: 80, attack: 10, defense: 2, speed: 4.5 }
    })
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

function getItemSellPrice(item) {
  if (!item) return 0;

  let basePrice = (typeof item.price === 'number' && item.price > 0) ? item.price : 0;

  const RESOURCE_PRICES = {
    superior_essence: 300,
    essence: 50,
    ore1: 20,
    ore2: 15,
    wood: 5,
    stone: 10,
    fiber: 15,
    resortera: 120,
    bow: 120,
    staff: 120,
    sword: 100,
    axe: 120,
    spear: 80,
    dagger: 60,
    leather_armor: 80,
    chainmail: 150,
    plate_armor: 250,
    leather_helmet: 50,
    iron_helmet: 100,
    steel_helmet: 180,
    ring_str: 120,
    ring_def: 120,
    ring_hp: 150,
    ring_crit: 200,
    ring_regen: 350,
    ring_speed: 300,
    ring_speed_ex: 600,
    orb_red: 250,
    orb_blue: 250,
    orb_green: 250,
    orb_yellow: 250,
    orb_violet: 250,
  };

  if (!basePrice && item.id && RESOURCE_PRICES[item.id]) {
    basePrice = RESOURCE_PRICES[item.id];
  }

  // Fallback para equipamiento o armas creadas/looteadas
  if (!basePrice) {
    if (item.rarityName === 'legendary') basePrice = 1000;
    else if (item.rarityName === 'rare' || item.rarity === 3) basePrice = 200;
    else if (item.rarityName === 'magic' || item.rarity === 2) basePrice = 100;
    else if (item.rarityName === 'normal' || item.rarity === 1) basePrice = 50;
    else if (item.stats || item.type || item.slot) basePrice = 50;
    else basePrice = 10;
  }

  const unitSellPrice = Math.max(1, Math.floor(basePrice * 0.5));
  const amount = item.amount || 1;
  return unitSellPrice * amount;
}

function validateShopAccess(socketId, notify = true) {
  const p = state.players[socketId];
  if (!p || p.hp <= 0) {
    if (notify) io.to(socketId).emit('forceCloseShop');
    return { ok: false, reason: 'dead_or_missing' };
  }
  const npcs = Object.values(state.npcs);
  if (npcs.length === 0) return { ok: false, reason: 'no_merchant' };
  const px = p.x + PLAYER_SIZE / 2;
  const py = p.y + PLAYER_SIZE / 2;
  let inRange = false;
  for (const npc of npcs) {
    if (npc.type !== 'merchant') continue;
    const dx = px - npc.x;
    const dy = py - npc.y;
    if (dx * dx + dy * dy <= MERCHANT_INTERACT_RANGE * MERCHANT_INTERACT_RANGE) {
      inRange = true;
      break;
    }
  }
  if (!inRange) {
    if (notify) {
      io.to(socketId).emit('forceCloseShop');
      io.to(socketId).emit('notification', { message: 'Debes acercarte al Mercader Fronterizo para usar la tienda.', type: 'error' });
    }
    return { ok: false, reason: 'out_of_range' };
  }
  return { ok: true, player: p };
}

function handleBuyItem(socketId, { itemId, slot }) {
  const access = validateShopAccess(socketId, true);
  if (!access.ok) return { ok: false, reason: access.reason };
  const p = access.player;

  const itemDef = SHOP_ITEMS.find(i => i.id === itemId);
  if (!itemDef) return { ok: false, reason: 'invalid_item' };

  if (itemDef.slot !== slot && !(itemDef.slot === 'ring' && (slot === 'ring1' || slot === 'ring2'))) {
    io.to(socketId).emit('notification', { message: 'Slot incorrecto para este objeto.', type: 'error' });
    return { ok: false, reason: 'invalid_slot' };
  }

  if (!p.gold || isNaN(p.gold)) p.gold = 0;
  if (p.gold < itemDef.price) {
    io.to(socketId).emit('notification', { message: 'Oro insuficiente.', type: 'error' });
    return { ok: false, reason: 'insufficient_gold' };
  }

  let targetSlot = slot;
  if (p.equipment[targetSlot] !== null) {
    let freeInv = null;
    for (let i = 0; i < 20; i++) {
      if (!p.equipment['inv' + i]) {
        freeInv = 'inv' + i;
        break;
      }
    }
    if (!freeInv) {
      io.to(socketId).emit('notification', { message: 'Inventario lleno. Vende o libera espacio primero.', type: 'error' });
      return { ok: false, reason: 'inventory_full' };
    }
    targetSlot = freeInv;
  }

  p.gold -= itemDef.price;
  p.equipment[targetSlot] = { ...itemDef };

  if (p.equipment[targetSlot] && p.equipment[targetSlot].slot === 'orb') {
    const orb = p.equipment[targetSlot];
    if (orb.orbLevel === undefined) orb.orbLevel = 1;
    if (orb.orbXP === undefined) orb.orbXP = 0;
    if (orb.orbXPToNext === undefined) orb.orbXPToNext = ORB_XP_BASE;
    if (!orb.orbUpgrades) orb.orbUpgrades = [];
    if (!orb.orbStats) orb.orbStats = { rangeBonus: 0, cooldownBonus: 0, speedBonus: 0, damageBonus: 0 };
  }

  p.statsTotal = calculateTotalStats(p);
  if (p.hp > p.statsTotal.maxHp) p.hp = p.statsTotal.maxHp;

  syncInventory(socketId);
  saveCharacter(socketId);
  const destMsg = targetSlot !== slot ? ` (guardado en mochila)` : '';
  io.to(socketId).emit('notification', { message: `Compraste ${itemDef.name}${destMsg}`, type: 'success' });
  return { ok: true, targetSlot, gold: p.gold };
}

function handleSellItem(socketId, slot) {
  const access = validateShopAccess(socketId, true);
  if (!access.ok) return { ok: false, reason: access.reason };
  const p = access.player;
  if (typeof slot !== 'string' || !p.equipment[slot]) return { ok: false, reason: 'empty_slot' };

  if (!p.gold || isNaN(p.gold)) p.gold = 0;

  const item = p.equipment[slot];
  const sellPrice = getItemSellPrice(item);

  if (sellPrice <= 0) {
    io.to(socketId).emit('notification', { message: `${item.name || 'Ítem'} no se puede vender.`, type: 'error' });
    return { ok: false, reason: 'unsellable' };
  }

  p.gold += sellPrice;
  p.equipment[slot] = null;
  if (slot === 'orb') {
    cancelPlayerGodEffects(socketId);
  }
  p.statsTotal = calculateTotalStats(p);
  if (p.hp > p.statsTotal.maxHp) p.hp = p.statsTotal.maxHp;
  syncInventory(socketId);
  saveCharacter(socketId);
  io.to(socketId).emit('notification', { message: `Vendiste ${item.name || 'ítem'} por ${sellPrice}g 💰`, type: 'gold' });
  return { ok: true, sellPrice, gold: p.gold };
}

function handleSellAll(socketId) {
  const access = validateShopAccess(socketId, true);
  if (!access.ok) return { ok: false, reason: access.reason };
  const p = access.player;
  if (!p.gold || isNaN(p.gold)) p.gold = 0;

  let totalEarned = 0;
  let itemsSold = 0;

  for (let i = 0; i < 20; i++) {
    const slotKey = `inv${i}`;
    const it = p.equipment[slotKey];
    if (!it) continue;
    const sp = getItemSellPrice(it);
    if (sp > 0) {
      p.gold += sp;
      totalEarned += sp;
      itemsSold++;
      p.equipment[slotKey] = null;
    }
  }

  if (itemsSold > 0) {
    p.statsTotal = calculateTotalStats(p);
    if (p.hp > p.statsTotal.maxHp) p.hp = p.statsTotal.maxHp;
    syncInventory(socketId);
    saveCharacter(socketId);
    io.to(socketId).emit('notification', { message: `Vendiste ${itemsSold} ítems por ${totalEarned}g 💰`, type: 'gold' });
  } else {
    io.to(socketId).emit('notification', { message: 'No hay nada que vender en la mochila.', type: 'info' });
  }
  return { ok: true, itemsSold, totalEarned, gold: p.gold };
}

io.on('connection', async (socket) => {
  // --- Auth + character load ---
  const token       = socket.handshake.auth?.token;
  const characterId = socket.handshake.auth?.characterId;

  // Helper para buscar datos en BD y formatear stats sin spawnear (World Bootstrap Phase 2)
  async function fetchCharacterRPG(tok, charId) {
    const { data: userData, error: authErr } = await supabase.auth.getUser(tok);
    if (!authErr && userData.user) {
      const { data: charData, error: charErr } = await supabase
        .from('characters')
        .select('*')
        .eq('id', charId)
        .eq('user_id', userData.user.id)
        .single();

      console.log('Socket connect char fetch:', { charId, userId: userData.user.id, charData, charErr });

      if (charData) {
        const pClass = charData.char_class || 'Guerrero';
        const lvl = charData.level || 1;
        
        let baseHp = 80, baseAttack = 10, baseDefense = 2, baseSpeed = 4.5;
        if (pClass === 'Arquero') {
          baseHp = 35; baseAttack = 6; baseDefense = 0; baseSpeed = 4.8;
        } else if (pClass === 'Mago') {
          baseHp = 40; baseAttack = 7; baseDefense = 0; baseSpeed = 4.3;
        }

        const calculatedStats = {
          maxHp: baseHp + (lvl - 1) * 10,
          attack: baseAttack + (lvl - 1) * 2,
          defense: baseDefense + (lvl - 1) * 1,
          speed: baseSpeed,
          critChance: 0.05,
          critDamage: 1.5
        };

        const fallbackSkinColor = Math.abs(hashCode(charData.id || 'char')) % 10;
        const fallbackClothesColor = Math.abs(hashCode((charData.id || 'char') + '_c')) % 10;
        const charSkinColor = charData.equipment?.skinColor !== undefined
          ? charData.equipment.skinColor
          : (charData.stats_base?.skinColor !== undefined ? charData.stats_base.skinColor : fallbackSkinColor);
        const charClothesColor = charData.equipment?.clothesColor !== undefined
          ? charData.equipment.clothesColor
          : (charData.stats_base?.clothesColor !== undefined ? charData.stats_base.clothesColor : fallbackClothesColor);

        const keepRPG = {
          level:     charData.level,
          exp:       charData.exp,
          expToNext: calculateExpToNext(charData.level || 1), // always recalculate from formula
          gold:      (charData.gold && !isNaN(charData.gold)) ? charData.gold : 0,
          statsBase: calculatedStats,
          equipment: {
            weapon: null, helmet: null, chestplate: null, amulet: null, ring1: null, ring2: null, orb: null,
            ...Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`inv${i}`, null])),
            ...Object.fromEntries(Array.from({ length: 4 }, (_, i) => [`craft${i}`, null])),
            ...(charData.equipment || {}),
            skin: charData.equipment?.skin || charData.stats_base?.skin || charData.skin || 'default',
            skinColor: charSkinColor,
            clothesColor: charClothesColor
          },
          skin: charData.equipment?.skin || charData.stats_base?.skin || charData.skin || 'default',
          skinColor: charSkinColor,
          clothesColor: charClothesColor,
          kills:     charData.kills || 0,
          score:     charData.score || 0,
          name:      charData.name,
          charClass: charData.char_class || 'Guerrero',
          characterId: charData.id,
        };
        
        return { success: true, keepRPG };
      } else {
        return { success: false, error: 'Personaje no encontrado' };
      }
    } else {
      return { success: false, error: 'Token inválido' };
    }
  }

  // Funcion central de spawn (compartida por conexion normal y joinWithCharacter)
  async function doSpawnWithCharacter(tok, charId) {
    const res = await fetchCharacterRPG(tok, charId);
    if (res.success) {
      // Usar spawn pre-calculado del bootstrap o generar uno nuevo si es conexión directa
      const spawnPos = socket.bootstrapSpawn || getValidSpawnPoint(true);
      
      // Enviamos minimapa solo si no lo pre-enviamos en bootstrap (para conexion directa)
      if (!socket.bootstrapSpawn) {
        socket.emit('initMap', generateMinimapData());
      }
      
      // Inyectamos la posicion forzada antes de llamar a spawnPlayer
      // spawnPlayer actualmente llama a getValidSpawnPoint internamente,
      // asi que le pasamos el spawn precalculado dentro de keepRPG
      res.keepRPG.forceSpawn = spawnPos; 
      spawnPlayer(socket.id, 0, res.keepRPG);
      socket.emit('yourId', socket.id);
      syncInventory(socket.id);
      return true;
    } else {
      socket.emit('authError', res.error);
      socket.disconnect();
      return false;
    }
  }

  if (token && characterId) {
    // Flujo normal: conexion con characterId en el handshake
    await doSpawnWithCharacter(token, characterId);
  } else if (token && !characterId) {
    // Flujo Bootstrap: socket pre-conectado sin characterId.
    // El cliente enviará 'prepareWorld' y luego 'joinWithCharacter'.
    console.log(`[Bootstrap] Socket ${socket.id} pre-conectado, esperando eventos...`);
    
    socket.on('prepareWorld', async ({ token: tok, characterId: charId }) => {
      if (!charId) return;
      
      try {
        const res = tok ? await fetchCharacterRPG(tok, charId) : { success: false };
        socket.bootstrapSpawn = getValidSpawnPoint(true);
        socket.emit('worldPrepared', {
          spawn: socket.bootstrapSpawn,
          minimapData: generateMinimapData()
        });
        if (res.success) {
          console.log(`[Bootstrap] prepareWorld listo para ${charId}`);
        } else {
          console.warn(`[Bootstrap] prepareWorld fallback para ${charId}: ${res.error || 'sin sesión'}`);
        }
      } catch (err) {
        console.error('[Bootstrap] Error en prepareWorld:', err);
        socket.bootstrapSpawn = getValidSpawnPoint(true);
        socket.emit('worldPrepared', {
          spawn: socket.bootstrapSpawn,
          minimapData: generateMinimapData()
        });
      }
    });

    socket.on('joinWithCharacter', async ({ token: tok, characterId: charId }) => {
      if (!tok || !charId) {
        socket.emit('authError', 'Datos de personaje faltantes');
        return;
      }
      await doSpawnWithCharacter(tok, charId);
    });
  } else {
    // Modo invitado (sin login) — permite jugar sin cuenta
    socket.emit('initMap', generateMinimapData());
    spawnPlayer(socket.id);
    socket.emit('yourId', socket.id);
  }

  socket.on('openShop', () => {
    const access = validateShopAccess(socket.id, true);
    if (!access.ok) return;
    socket.emit('shopItems', SHOP_ITEMS);
  });

  // Chunk streaming: el cliente pide los tiles de los chunks cercanos
  // Recibe un array de { cx, cy } y el servidor responde con los tiles
  socket.on('requestChunks', (chunkList) => {
    if (!Array.isArray(chunkList)) return;
    const response = [];
    for (const { cx, cy } of chunkList) {
      if (cx < 0 || cy < 0 || cx >= CHUNK_COLS || cy >= CHUNK_ROWS) continue;
      response.push(getChunkTiles(cx, cy));
    }
    socket.emit('chunkData', response);
  });

  socket.on('buyItem', (payload) => {
    if (!payload || typeof payload !== 'object') return;
    handleBuyItem(socket.id, payload);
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
      const equipSlots = ['weapon', 'helmet', 'chestplate', 'amulet', 'ring1', 'ring2', 'orb'];
      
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

    // Initialize orb leveling fields when equipping an orb
    if (p.equipment.orb && p.equipment.orb.slot === 'orb') {
      const orb = p.equipment.orb;
      if (orb.orbLevel === undefined) orb.orbLevel = 1;
      if (orb.orbXP === undefined) orb.orbXP = 0;
      if (orb.orbXPToNext === undefined) orb.orbXPToNext = ORB_XP_BASE;
      if (!orb.orbUpgrades) orb.orbUpgrades = [];
      if (!orb.orbStats) orb.orbStats = { rangeBonus: 0, cooldownBonus: 0, speedBonus: 0, damageBonus: 0 };
    }

    // Si se quitó o cambió la orbe equipada, detener de inmediato cualquier habilidad GOD TIER activa
    if (sourceSlot === 'orb' || targetSlot === 'orb') {
      cancelPlayerGodEffects(socket.id);
    }

    p.statsTotal = calculateTotalStats(p);
    if (p.hp > p.statsTotal.maxHp) p.hp = p.statsTotal.maxHp;
    
    syncInventory(socket.id);
  });

  socket.on('sellItem', (payload) => {
    if (!payload || typeof payload !== 'object') return;
    handleSellItem(socket.id, payload.slot);
  });

  socket.on('sellAll', () => {
    handleSellAll(socket.id);
  });

  // CRAFTING v1.0
  const CRAFT_RECIPES = {
    resortera:  { wood: 2, stone: 1, fiber: 1 }, // 2 madera + 1 piedra + 1 fibra vegetal (hilo)
    resortera2: { wood: 2, ore2: 1, fiber: 1 },  // Alternativa con mineral de hierro
    bow:        { wood: 2, fiber: 2 }, // 2 madera + 2 fibra vegetal
    weapon:     { wood: 2, ore2: 3 },  // ore2 = hierro
    chestplate: { ore2: 5 },
    helmet:     { ore2: 2 },
    ring:       { ore2: 1, ore1: 2 },  // ore1 = oro
    amulet:     { ore1: 3 }
  };

  // Tabla de probabilidades con esencias comunes
  const COMMON_ESSENCE_TABLE = [
    { normal: 100, magic: 0,  rare: 0,  legendary: 0  }, // 0
    { normal:  90, magic: 10, rare: 0,  legendary: 0  }, // 1
    { normal:  85, magic: 15, rare: 0,  legendary: 0  }, // 2
    { normal:  75, magic: 22, rare: 3,  legendary: 0  }, // 3
    { normal:  68, magic: 27, rare: 5,  legendary: 0  }, // 4
    { normal:  60, magic: 35, rare: 5,  legendary: 0  }, // 5
    { normal:  45, magic: 40, rare: 13, legendary: 2  }, // 6
    { normal:  30, magic: 40, rare: 23, legendary: 7  }, // 7
    { normal:  15, magic: 35, rare: 35, legendary: 15 }, // 8
  ];

  socket.on('craftRequest', () => {
    const p = state.players[socket.id];
    if (!p) return;

    // Leer los 4 slots de crafting
    const craftSlots = ['craft0', 'craft1', 'craft2', 'craft3'];
    const craftItems = craftSlots.map(s => p.equipment[s]).filter(Boolean);

    if (craftItems.length === 0) {
      socket.emit('craftResult', { success: false, error: 'No hay ingredientes en el área de crafting.' });
      return;
    }

    // Separar: equipo base, esencias comunes, esencias superiores, materiales
    let baseEquip = null;
    let commonCount = 0;
    let superiorCount = 0;
    const materialCounts = {}; // { ore1: 2, ore2: 3, wood: 2, ... }

    for (const item of craftItems) {
      if (item.id === 'essence') {
        commonCount += (item.amount || 1);
      } else if (item.id === 'superior_essence') {
        superiorCount += (item.amount || 1);
      } else if (item.slot === 'resource') {
        materialCounts[item.id] = (materialCounts[item.id] || 0) + (item.amount || 1);
      } else if (item.slot !== 'gold') {
        // Es un objeto equipable (base para upgrade)
        if (baseEquip) {
          socket.emit('craftResult', { success: false, error: 'Solo puede haber un objeto equipable en el área de crafting.' });
          return;
        }
        baseEquip = item;
      }
    }

    // Capear esencias a 8 (si hay más en el stack, se usan solo 8)
    const usedCommon = Math.min(commonCount, 8);
    const usedSuperior = Math.min(superiorCount, 8);
    commonCount = usedCommon;
    superiorCount = usedSuperior;

    // Transmutación especial: 4 Esencias Comunes -> 1 Esencia Superior (cuesta 1.000g)
    if (!baseEquip && commonCount >= 4 && Object.keys(materialCounts).length === 0 && superiorCount === 0) {
      const transGold = 1000;
      if ((p.gold || 0) < transGold) {
        socket.emit('craftResult', {
          success: false,
          error: `Oro insuficiente. Transmutar a Esencia Superior requiere ${transGold.toLocaleString()}g 🪙 (tienes ${(p.gold || 0).toLocaleString()}g).`
        });
        return;
      }
      p.gold = Math.max(0, (p.gold || 0) - transGold);
      io.to(socket.id).emit('floatingText', { x: p.x, y: p.y - 30, text: `-${transGold} 🪙`, color: '#eab308' });

      // Consumir 4 esencias comunes
      let toConsume = 4;
      for (const slot of craftSlots) {
        const it = p.equipment[slot];
        if (it && it.id === 'essence') {
          if (it.amount > toConsume) { it.amount -= toConsume; toConsume = 0; }
          else { toConsume -= it.amount; p.equipment[slot] = null; }
          if (toConsume <= 0) break;
        }
      }

      const newSuperior = { id: 'superior_essence', name: 'Esencia Mágica Superior', slot: 'resource', amount: 1 };
      let placed = false;
      for (const slot of craftSlots) {
        if (!p.equipment[slot]) { p.equipment[slot] = newSuperior; placed = true; break; }
      }
      if (!placed) {
        for (let i = 0; i < 20; i++) {
          if (!p.equipment[`inv${i}`]) { p.equipment[`inv${i}`] = newSuperior; placed = true; break; }
        }
      }
      if (!placed) {
        const dropId = 'drop_' + nextDropId++;
        state.droppedItems[dropId] = { id: dropId, x: p.x, y: p.y, item: newSuperior, spawnTime: Date.now() };
      }

      syncInventory(socket.id);
      saveCharacter(socket.id);
      socket.emit('craftResult', { success: true, item: newSuperior });
      return;
    }

    // Determinar el tipo de objeto a craftear y sus costos
    let targetType = null;
    let requiredWood = 0;
    let requiredIron = 0;
    let requiredGold = 0;
    let requiredFiber = 0;
    let requiredStone = 0;
    let baseEquipSlot = null;

    if (baseEquip) {
      targetType = baseEquip.type || baseEquip.slot;
      for (const slot of craftSlots) {
        if (p.equipment[slot] === baseEquip) baseEquipSlot = slot;
      }
    } else {
      // Detectar receta: materiales deben coincidir EXACTAMENTE (sin extras no pedidos)
      for (const [recipeType, required] of Object.entries(CRAFT_RECIPES)) {
        let matches = true;
        // Verificar que todos los ingredientes requeridos estén en cantidad suficiente
        for (const [matId, matQty] of Object.entries(required)) {
          if ((materialCounts[matId] || 0) < matQty) { matches = false; break; }
        }
        // Verificar que NO haya materiales extra no pedidos
        if (matches) {
          for (const matId of Object.keys(materialCounts)) {
            if (!required[matId]) { matches = false; break; }
          }
        }
        if (matches) {
          targetType = (recipeType === 'resortera2') ? 'resortera' : recipeType;
          requiredWood = required.wood || 0;
          requiredIron = required.ore2 || 0;
          requiredGold = required.ore1 || 0;
          requiredFiber = required.fiber || 0;
          requiredStone = required.stone || 0;
          break;
        }
      }
      if (!targetType) {
        socket.emit('craftResult', { success: false, error: 'Materiales insuficientes o receta inválida.' });
        return;
      }
    }

    // Costo en oro para crafteos con esencias:
    // Esencia Superior: 3.000g
    // Esencia Común: 1.000g
    let requiredGoldCoins = 0;
    if (usedSuperior > 0) {
      requiredGoldCoins = 3000;
    } else if (usedCommon > 0) {
      requiredGoldCoins = 1000;
    }

    if (requiredGoldCoins > 0 && (p.gold || 0) < requiredGoldCoins) {
      const essLabel = usedSuperior > 0 ? 'Esencia Superior' : 'Esencia Común';
      socket.emit('craftResult', {
        success: false,
        error: `Oro insuficiente. Craftear con ${essLabel} requiere ${requiredGoldCoins.toLocaleString()}g 🪙 (tienes ${(p.gold || 0).toLocaleString()}g).`
      });
      return;
    }

    // ESENCIAS:
    // superior_essence -> sube rareza (tabla de probabilidades)
    // essence (comun)  -> mejora stats (tiradas extra por stat = commonCount)
    let forcedRarity = 'normal';
    if (superiorCount > 0) {
      const table = COMMON_ESSENCE_TABLE[Math.min(superiorCount, 8)];
      const roll = Math.random() * 100;
      if (roll < table.legendary) forcedRarity = 'legendary';
      else if (roll < table.legendary + table.rare) forcedRarity = 'rare';
      else if (roll < table.legendary + table.rare + table.magic) forcedRarity = 'magic';
      else forcedRarity = 'normal';
    }

    // Asegurar que no baje la rareza si es upgrade
    if (baseEquip && baseEquip.rarityName) {
      const rarityRank = { 'normal': 0, 'magic': 1, 'rare': 2, 'legendary': 3 };
      const currentRank = rarityRank[baseEquip.rarityName] || 0;
      const newRank = rarityRank[forcedRarity] || 0;
      if (newRank < currentRank) {
        forcedRarity = baseEquip.rarityName;
      }
    }

    // usedCommon = tiradas extra por stat, usedSuperior ya fue usado para rareza
    const newItem = generateProceduralItem(null, targetType, forcedRarity, usedCommon, baseEquip ? baseEquip.stats : null);

    // Descontar oro si se usaron esencias
    if (requiredGoldCoins > 0) {
      p.gold = Math.max(0, (p.gold || 0) - requiredGoldCoins);
      io.to(socket.id).emit('floatingText', { x: p.x, y: p.y - 30, text: `-${requiredGoldCoins} 🪙`, color: '#eab308' });
      saveCharacter(socket.id);
    }

    // Consumir materiales, esencias y objeto base
    let toConsumeCommon = usedCommon;
    let toConsumeSuperior = usedSuperior;
    for (const slot of craftSlots) {
      const item = p.equipment[slot];
      if (!item) continue;

      if (item === baseEquip) {
        p.equipment[slot] = null;
      } else if (item.id === 'essence' && toConsumeCommon > 0) {
        // Descontar solo las usadas
        if (item.amount > toConsumeCommon) { item.amount -= toConsumeCommon; toConsumeCommon = 0; }
        else { toConsumeCommon -= item.amount; p.equipment[slot] = null; }
      } else if (item.id === 'superior_essence' && toConsumeSuperior > 0) {
        // Descontar solo las usadas
        if (item.amount > toConsumeSuperior) { item.amount -= toConsumeSuperior; toConsumeSuperior = 0; }
        else { toConsumeSuperior -= item.amount; p.equipment[slot] = null; }
      } else if (item.id === 'wood' && requiredWood > 0) {
        if (item.amount > requiredWood) { item.amount -= requiredWood; requiredWood = 0; }
        else { requiredWood -= item.amount; p.equipment[slot] = null; }
      } else if (item.id === 'ore2' && requiredIron > 0) {
        if (item.amount > requiredIron) { item.amount -= requiredIron; requiredIron = 0; }
        else { requiredIron -= item.amount; p.equipment[slot] = null; }
      } else if (item.id === 'ore1' && requiredGold > 0) {
        if (item.amount > requiredGold) { item.amount -= requiredGold; requiredGold = 0; }
        else { requiredGold -= item.amount; p.equipment[slot] = null; }
      } else if (item.id === 'fiber' && requiredFiber > 0) {
        if (item.amount > requiredFiber) { item.amount -= requiredFiber; requiredFiber = 0; }
        else { requiredFiber -= item.amount; p.equipment[slot] = null; }
      } else if (item.id === 'stone' && requiredStone > 0) {
        if (item.amount > requiredStone) { item.amount -= requiredStone; requiredStone = 0; }
        else { requiredStone -= item.amount; p.equipment[slot] = null; }
      }
    }

    // Colocar el nuevo objeto en un slot de craft libre, idealmente craft0, o si es upgrade en su lugar anterior
    let placed = false;
    if (baseEquipSlot && !p.equipment[baseEquipSlot]) {
      p.equipment[baseEquipSlot] = newItem;
      placed = true;
    }
    
    if (!placed) {
      for (const slot of craftSlots) {
        if (!p.equipment[slot]) {
          p.equipment[slot] = newItem;
          placed = true;
          break;
        }
      }
    }
    
    if (!placed) {
      for (let i = 0; i < 20; i++) {
        if (!p.equipment[`inv${i}`]) {
          p.equipment[`inv${i}`] = newItem;
          placed = true;
          break;
        }
      }
    }
    
    if (!placed) {
      const dropId = 'drop_' + nextDropId++;
      state.droppedItems[dropId] = { id: dropId, x: p.x, y: p.y, item: newItem, spawnTime: Date.now() };
    }

    p.statsTotal = calculateTotalStats(p);
    syncInventory(socket.id);

    socket.emit('craftResult', { success: true, item: newItem });
  });

  // Llenar automáticamente la mesa de crafteo con los ingredientes de una receta
  socket.on('fillCraftRecipe', ({ recipeKey }) => {
    const p = state.players[socket.id];
    if (!p) return;

    const RECIPE_DEFS = {
      resortera:  { name: 'Resortera', requirements: { wood: 2, stone: 1, fiber: 1 } },
      resortera2: { name: 'Resortera (Hierro)', requirements: { wood: 2, ore2: 1, fiber: 1 } },
      bow:        { name: 'Arco de Caza', requirements: { wood: 2, fiber: 2 } },
      weapon:     { name: 'Espada de Hierro', requirements: { wood: 2, ore2: 3 } },
      chestplate: { name: 'Pechera de Hierro', requirements: { ore2: 5 } },
      helmet:     { name: 'Casco de Hierro', requirements: { ore2: 2 } },
      ring:       { name: 'Anillo Forjado', requirements: { ore2: 1, ore1: 2 } },
      amulet:     { name: 'Amuleto de Oro', requirements: { ore1: 3 } },
      superior_essence: { name: 'Esencia Superior', requirements: { essence: 4 } }
    };

    const recipe = RECIPE_DEFS[recipeKey];
    if (!recipe) {
      socket.emit('notification', { message: 'Receta desconocida.', type: 'error' });
      return;
    }

    const craftSlots = ['craft0', 'craft1', 'craft2', 'craft3'];
    const invSlots = Array.from({ length: 20 }, (_, i) => `inv${i}`);
    const allSlots = [...invSlots, ...craftSlots];

    // Contar materiales disponibles en inventario y mesa de crafteo
    const availableCounts = {};
    for (const s of allSlots) {
      const it = p.equipment[s];
      if (it && it.slot === 'resource') {
        availableCounts[it.id] = (availableCounts[it.id] || 0) + (it.amount || 1);
      }
    }

    // Verificar si el jugador tiene todos los ingredientes
    for (const [matId, reqQty] of Object.entries(recipe.requirements)) {
      if ((availableCounts[matId] || 0) < reqQty) {
        socket.emit('notification', {
          message: `Faltan materiales para ${recipe.name}.`,
          type: 'error'
        });
        return;
      }
    }

    // Metadatos de recursos para recrear los stacks exactos en la mesa
    const RESOURCE_METAS = {
      wood:  { name: 'Madera', emoji: '🪵', price: 5 },
      stone: { name: 'Piedra', emoji: '🪨', price: 10 },
      fiber: { name: 'Fibra Vegetal', emoji: '🧵', price: 15 },
      ore2:  { name: 'Mineral de Hierro', emoji: '⛏️', price: 15 },
      ore1:  { name: 'Mineral de Oro', emoji: '🪙', price: 20 },
      essence: { name: 'Esencia Mágica', emoji: '✨', price: 50 },
      superior_essence: { name: 'Esencia Mágica Superior', emoji: '💎', price: 300 }
    };

    // 1. Extraer las cantidades requeridas de los slots del jugador
    const gatheredItems = [];
    for (const [matId, reqQty] of Object.entries(recipe.requirements)) {
      let needed = reqQty;
      // Primero buscar en craftSlots, luego en invSlots
      for (const s of [...craftSlots, ...invSlots]) {
        const it = p.equipment[s];
        if (it && it.slot === 'resource' && it.id === matId) {
          const itAmt = it.amount || 1;
          if (itAmt > needed) {
            it.amount -= needed;
            needed = 0;
            break;
          } else {
            needed -= itAmt;
            p.equipment[s] = null;
            if (needed <= 0) break;
          }
        }
      }
      const meta = RESOURCE_METAS[matId] || { name: matId, emoji: '📦', price: 10 };
      gatheredItems.push({
        id: matId,
        name: meta.name,
        slot: 'resource',
        amount: reqQty,
        emoji: meta.emoji,
        price: meta.price
      });
    }

    // 2. Mover cualquier ítem restante en craftSlots a la mochila
    function putInBackpack(item) {
      if (!item) return;
      if (item.slot === 'resource') {
        for (const s of invSlots) {
          const ex = p.equipment[s];
          if (ex && ex.id === item.id) {
            const space = 24 - (ex.amount || 1);
            if (space > 0) {
              const toAdd = Math.min(space, item.amount || 1);
              ex.amount = (ex.amount || 1) + toAdd;
              item.amount -= toAdd;
              if (item.amount <= 0) return;
            }
          }
        }
      }
      for (const s of invSlots) {
        if (!p.equipment[s]) {
          p.equipment[s] = item;
          return;
        }
      }
      // Si la mochila estuviera llena, dropear en el piso
      const dropId = 'drop_' + nextDropId++;
      state.droppedItems[dropId] = { id: dropId, x: p.x, y: p.y, item, spawnTime: Date.now() };
    }

    for (const s of craftSlots) {
      if (p.equipment[s]) {
        const leftover = p.equipment[s];
        p.equipment[s] = null;
        putInBackpack(leftover);
      }
    }

    // 3. Colocar los ítems recolectados en craft0..craft3
    for (let i = 0; i < gatheredItems.length && i < craftSlots.length; i++) {
      p.equipment[craftSlots[i]] = gatheredItems[i];
    }

    p.statsTotal = calculateTotalStats(p);
    syncInventory(socket.id);
    saveCharacter(socket.id);
    socket.emit('notification', {
      message: `📥 Ingredientes de ${recipe.name} colocados en la mesa.`,
      type: 'success'
    });
  });

  socket.on('clientMetrics', (data) => {
    console.log(`\n[CLIENT PROFILER - ${socket.id}]`);
    console.log(data);
    console.log("=========================================\n");
  });

  socket.on('setTarget', (mobId) => {
    if (state.players[socket.id]) {
      state.players[socket.id].targetId = mobId;
    }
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

  socket.on('orbUpgradeChoice', ({ choiceId }) => {
    const p = state.players[socket.id];
    if (!p || !p.equipment || !p.equipment.orb || typeof choiceId !== 'string') return;
    const orb = p.equipment.orb;
    if (!orb.orbStats) orb.orbStats = { rangeBonus: 0, cooldownBonus: 0, speedBonus: 0, damageBonus: 0 };
    if (!orb.orbUpgrades) orb.orbUpgrades = [];

    // Validar estrictamente contra las mejoras pendientes ofrecidas por el servidor
    if (!Array.isArray(orb.pendingUpgrades) || orb.pendingUpgrades.length === 0) return;
    const currentPending = orb.pendingUpgrades[0];
    const offeredChoice = Array.isArray(currentPending.choices)
      ? currentPending.choices.find(c => c.id === choiceId)
      : null;
    if (!offeredChoice) return;

    const isMegaChoice = choiceId.endsWith('_mega');
    if (isMegaChoice) {
      // Garantizar que solo se pueda elegir una Mega Stat ASCENDED por orbe
      if (orb.orbUpgrades.some(u => u.endsWith('_mega'))) {
        orb.pendingUpgrades.shift();
        return;
      }
      if (choiceId === 'stat_range_mega') orb.orbStats.rangeBonus += ORB_MEGA_RANGE_BONUS;
      else if (choiceId === 'stat_cooldown_mega') orb.orbStats.cooldownBonus += ORB_MEGA_COOLDOWN_BONUS;
      else if (choiceId === 'stat_speed_mega') orb.orbStats.speedBonus += ORB_MEGA_SPEED_BONUS;
      else if (choiceId === 'stat_damage_mega') orb.orbStats.damageBonus += ORB_MEGA_DAMAGE_BONUS;
      orb.orbUpgrades.push(choiceId);
    } else if (choiceId === 'stat_range') {
      orb.orbStats.rangeBonus += ORB_STAT_RANGE_BONUS;
    } else if (choiceId === 'stat_cooldown') {
      orb.orbStats.cooldownBonus += ORB_STAT_COOLDOWN_BONUS;
    } else if (choiceId === 'stat_speed') {
      orb.orbStats.speedBonus += ORB_STAT_SPEED_BONUS;
    } else if (choiceId === 'stat_damage') {
      orb.orbStats.damageBonus += ORB_STAT_DAMAGE_BONUS;
    } else if (choiceId.startsWith('skill_')) {
      if (!orb.orbUpgrades.includes(choiceId)) {
        orb.orbUpgrades.push(choiceId);
      }
    }

    orb.pendingUpgrades.shift();

    io.to(socket.id).emit('inventoryUpdate', { equipment: p.equipment, gold: p.gold });
    saveCharacter(socket.id);

    // Si quedaron mejoras pendientes (de niveles anteriores saltados), mostrar la siguiente de inmediato
    if (orb.pendingUpgrades.length > 0) {
      const nextPending = orb.pendingUpgrades[0];
      io.to(socket.id).emit('orbLevelUpChoices', {
        orbName: orb.name,
        orbColor: orb.color,
        level: nextPending.level,
        isAscended: !!nextPending.isAscended || nextPending.level === 6,
        pendingCount: orb.pendingUpgrades.length,
        choices: nextPending.choices
      });
    } else if (orb.pendingGodUnlock) {
      const unlockPayload = orb.pendingGodUnlock;
      delete orb.pendingGodUnlock;
      saveCharacter(socket.id);
      io.to(socket.id).emit('orbGodTierUnlocked', unlockPayload);
    }
  });

  socket.on('activateGodTier', () => {
    const p = state.players[socket.id];
    if (!p || p.hp <= 0) return;
    executeGodTierSkill(socket.id, p);
  });

  socket.on('disconnect', async () => {
    await saveCharacter(socket.id); // Guardar al desconectar
    if (state.players[socket.id]) {
      io.emit('notification', { message: `👋 ${state.players[socket.id].name || socket.id.substring(0,4)} se ha desconectado.`, type: 'info' });
      delete state.players[socket.id];
      updatePlayerLevelBounds();
    }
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

let lastServerTickMs = 0;
let playerHitCounter = 0;

setInterval(() => {
  if (playerHitCounter > 0) {
    console.log(`[Metrics] playerHit broadcasts in last 5s: ${playerHitCounter}`);
    playerHitCounter = 0;
  }
}, 5000);

setInterval(() => {
  const tickStart = performance.now();
  let phaseStart = tickStart;

  // --- Fase 0: Procesar Respawn Queue ---
  let respawnsProcessed = 0;
  const tickNow = Date.now();
  for (let i = respawnQueue.length - 1; i >= 0; i--) {
    if (respawnsProcessed >= MAX_RESPAWNS_PER_TICK) break;
    const req = respawnQueue[i];
    if (tickNow >= req.respawnTime) {
      respawnQueue.pop(); // Remove from end (O(1))
      
      const aliveMobs = state.mobs.filter(m => m.alive).length;
      if (aliveMobs < MAX_MOBS) {
        const idx = state.mobs.findIndex(m => m.id === req.mobId);
        if (idx !== -1) {
          // Fix: if the mob was resurrected (e.g. slime puddle), don't overwrite it!
          if (state.mobs[idx].alive) continue;

          const targetRegion = req.region || getRegionAt(req.deathX, req.deathY);
          let spawnPos = getLocalSpawnPoint(req.deathX, req.deathY, MOB_RESPAWN_RADIUS, targetRegion);
          if (req.homeZone) {
            spawnPos = getLocalSpawnPoint(req.homeZone.x, req.homeZone.y, 80, targetRegion);
          }
          
          let newMob;
          if (req.mobType === 'slime') newMob = spawnSlime(req.mobId, null, spawnPos.x, spawnPos.y, targetRegion);
          else if (req.mobType === 'ghost') newMob = spawnGhost(req.mobId, null, spawnPos.x, spawnPos.y, targetRegion);
          else if (req.mobType === 'skeleton') newMob = spawnSkeleton(req.mobId, null, spawnPos.x, spawnPos.y, targetRegion);
          else if (req.mobType === 'skeleton_archer') newMob = spawnArcherSkeleton(req.mobId, null, spawnPos.x, spawnPos.y, targetRegion);
          else if (req.mobType === 'skeleton_mage') newMob = spawnMageSkeleton(req.mobId, null, spawnPos.x, spawnPos.y, targetRegion);
          else if (req.mobType === 'golem') {
            newMob = spawnGolem(req.mobId, null, spawnPos.x, spawnPos.y, targetRegion);
            newMob.homeZone = req.homeZone;
          }
          
          if (newMob) {
            if (req.originX !== undefined) newMob.originX = req.originX;
            if (req.originY !== undefined) newMob.originY = req.originY;
            state.mobs[idx] = newMob;
          }
        }
      }
      respawnsProcessed++;
    } else {
      // Como está ordenado de mayor a menor (los vencidos al final),
      // si el del final no está vencido, ninguno de los anteriores lo estará.
      break;
    }
  }

  const playerIds = Object.keys(state.players);

  // --- Poblar los Spatial Hash Grids al inicio de cada tick ---
  playerGrid.clear();
  for (const id of playerIds) {
    const p = state.players[id];
    if (p) playerGrid.insert(p, p.x, p.y); // Guardamos la ref directa del jugador
  }
  
  mobGrid.clear();
  for (const mob of state.mobs) {
    if (mob.alive) mobGrid.insert(mob, mob.x, mob.y); // Ref directa al mob
  }

  let phaseEnd = performance.now();
  profiler.GridUpdate.sum += (phaseEnd - phaseStart);
  profiler.GridUpdate.max = Math.max(profiler.GridUpdate.max, phaseEnd - phaseStart);
  profiler.GridUpdate.count++;
  phaseStart = phaseEnd;

  // Fase 1: Movimiento con slow por paredes y proximidad
  for (let id of playerIds) {
    const player = state.players[id];
    const baseSpd = player.statsTotal?.speed || PLAYER_SPEED;
    // Slow multiplicador: 1.0 = normal, <1.0 = más lento
    let slowMult = player.proximitySlowMult ?? 1.0;
    player.proximitySlowMult = 1.0;

    const moving = player.inputs.x !== 0 || player.inputs.y !== 0;
    if (player.stamina === undefined) player.stamina = 100;
    if (player.maxStamina === undefined) player.maxStamina = 100;

    const wantsSprint = moving && !!(player.inputs && player.inputs.sprint);
    let isSprinting = false;
    const tickSec = 0.05;

    if (wantsSprint && player.stamina > 0 && !player.exhausted) {
      isSprinting = true;
      player.stamina = Math.max(0, player.stamina - 24 * tickSec);
      if (player.stamina <= 0) {
        player.exhausted = true;
        isSprinting = false;
      }
    } else {
      isSprinting = false;
      if (moving) {
        // Camina normal: recarga un poco (+7/seg)
        player.stamina = Math.min(player.maxStamina, player.stamina + 7 * tickSec);
      } else {
        // Quieto: recarga mejor (+22/seg)
        player.stamina = Math.min(player.maxStamina, player.stamina + 22 * tickSec);
      }
      if (player.stamina >= 15) {
        player.exhausted = false;
      }
    }
    player.isSprinting = isSprinting;

    const sprintMult = isSprinting ? 1.4 : 1.0;
    const isPlayerCC = (player.frozenUntil && Date.now() < player.frozenUntil) || (player.stunnedUntil && Date.now() < player.stunnedUntil);
    const spd = isPlayerCC ? 0 : (baseSpd * slowMult * sprintMult);

    // Movimiento X con detección de choque con pared
    let collidedTile = false;
    let nextX = player.x + player.inputs.x * spd;
    if (isWalkable(nextX, player.y, PLAYER_SIZE)) {
      player.x = nextX;
    } else if (player.inputs.x !== 0) {
      collidedTile = true;
    }
    
    // Movimiento Y con detección de choque con pared
    let nextY = player.y + player.inputs.y * spd;
    if (isWalkable(player.x, nextY, PLAYER_SIZE)) {
      player.y = nextY;
    } else if (player.inputs.y !== 0) {
      collidedTile = true;
    }

    if (collidedTile) {
      player.stamina = Math.max(0, player.stamina - 0.4);
      if (player.stamina <= 0) player.exhausted = true;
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
    
    // Actualizar clase dinámica según la orbe equipada (Violeta -> Mago, Verde -> Arquero, Sin orbe/otra -> Guerrero)
    player.charClass = getEffectiveClass(player);

    // HP Regen (applied every tick, rate is HP/second, game loop is 50ms)
    const regenRate = player.statsTotal.regen || 0;
    if (regenRate > 0 && player.hp < player.statsTotal.maxHp) {
      player.hp = Math.min(player.statsTotal.maxHp, player.hp + regenRate * (50 / 1000));
    }

    const orbStats = getOrbStats(player);

    // --- Archer Auto-Fire ---
    if (player.charClass === 'Arquero') {
      const isResortera = player.equipment.weapon && (player.equipment.weapon.type === 'resortera' || player.equipment.weapon.id?.startsWith('resortera') || (player.equipment.weapon.name && (player.equipment.weapon.name.toLowerCase().includes('resortera') || player.equipment.weapon.name.toLowerCase().includes('gomera'))));
      const isBowWeapon = player.equipment.weapon && (player.equipment.weapon.type === 'bow' || player.equipment.weapon.id?.startsWith('bow') || (player.equipment.weapon.name && player.equipment.weapon.name.toLowerCase().includes('arco')));
      const isRangedWeapon = isBowWeapon || isResortera;
      const hasGreenOrb = player.equipment.orb && (player.equipment.orb.id === 'orb_green' || player.equipment.orb.color === '#22c55e' || (player.equipment.orb.name && player.equipment.orb.name.toLowerCase().includes('verde')));

      // Ajustes específicos de rango, cadencia y daño según el arma a distancia
      let baseRange = ARCHER_RANGE;
      let baseDamageMult = 1.0;
      let baseCooldown = ARCHER_ATTACK_COOLDOWN;
      let baseSpeed = ARROW_SPEED;

      if (isBowWeapon) {
        // Arco: cadencia reducida (mayor tiempo entre disparos), menor daño y proyectil más medido
        if (!hasGreenOrb) {
          baseRange = 175;
          baseDamageMult = 0.45; // Daño reducido a 45% del ataque
          baseCooldown = 950;    // Disparo más pausado (~1 disparo por seg)
          baseSpeed = 13;
        } else {
          baseRange = ARCHER_RANGE;
          baseDamageMult = 0.75; // Daño reducido a 75% del ataque con orbe verde
          baseCooldown = 850;    // Cooldown aumentado con orbe verde
          baseSpeed = 14;
        }
      } else if (isResortera && !hasGreenOrb) {
        baseRange = 175;
        baseDamageMult = 0.65;
        baseCooldown = 600;
        baseSpeed = 16;
      }

      const effRange = baseRange + orbStats.rangeBonus;
      const effCooldown = getMagicCooldown(player, baseCooldown, orbStats.cooldownBonus);
      const effSpeed = baseSpeed + orbStats.speedBonus;
      const magicRoll = rollMagicCritDamage(player, getMagicBaseAttack(player) * (baseDamageMult + orbStats.damageBonus));
      const effDamage = magicRoll.damage;
      const pcx = player.x + PLAYER_SIZE / 2;
      const pcy = player.y + PLAYER_SIZE / 2;

      // Auto-target: buscar mob O jugador válido
      const currentTarget = getTargetEntity(player.targetId);
      const isMobTarget = currentTarget && currentTarget.id && currentTarget.type;
      
      const currentTargetValid = currentTarget && (() => {
        // Must be alive
        const isMobAlive = isMobTarget ? currentTarget.alive : currentTarget.hp > 0;
        if (!isMobAlive) return false;
        const targetX = currentTarget.x + (isMobTarget ? MOB_WIDTH / 2 : PLAYER_SIZE / 2);
        const targetY = currentTarget.y + (isMobTarget ? MOB_HEIGHT / 2 : PLAYER_SIZE / 2);
        const dx = targetX - pcx;
        const dy = targetY - pcy;
        return Math.sqrt(dx * dx + dy * dy) <= effRange;
      })();

      if (!currentTargetValid) {
        // Buscar el enemigo más cercano dentro del rango
        let closestDist = effRange;
        let closestId = null;
        
        for (const mob of state.mobs) {
          if (!mob.alive) continue;
          const dx = (mob.x + MOB_WIDTH / 2) - pcx;
          const dy = (mob.y + MOB_HEIGHT / 2) - pcy;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist <= closestDist) {
            closestDist = dist;
            closestId = mob.id;
          }
        }
        
        // También buscar jugadores cercanos
        for (const pid of playerIds) {
          if (pid === id) continue; // no atacarse a si mismo
          const p = state.players[pid];
          if (!p || p.hp <= 0) continue;
          const dx = (p.x + PLAYER_SIZE / 2) - pcx;
          const dy = (p.y + PLAYER_SIZE / 2) - pcy;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist <= closestDist) {
            closestDist = dist;
            closestId = pid;
          }
        }
        
        if (closestId !== null) {
          player.targetId = closestId;
        } else {
          // Ningún mob en rango — limpiar target
          player.targetId = null;
        }
      }

      if (player.targetId) {
        const targetEntity = getTargetEntity(player.targetId);
        if (targetEntity) {
          const isMob = targetEntity.type !== undefined;
          const isValidAlive = isMob ? targetEntity.alive : targetEntity.hp > 0;
          
          if (isValidAlive) {
            const tx = targetEntity.x + (isMob ? MOB_WIDTH / 2 : PLAYER_SIZE / 2);
            const ty = targetEntity.y + (isMob ? MOB_HEIGHT / 2 : PLAYER_SIZE / 2);
            const dx = tx - pcx;
            const dy = ty - pcy;
            const dist = Math.sqrt(dx * dx + dy * dy);

            if (dist <= effRange) {
              const now = Date.now();
              if (!player.lastShot || now - player.lastShot >= effCooldown) {
                player.lastShot = now;
                const angle = Math.atan2(dy, dx);
                const projId = 'proj_' + nextProjectileId++;
                state.projectiles[projId] = {
                  id: projId,
                  x: pcx,
                  y: pcy,
                  vx: Math.cos(angle) * effSpeed,
                  vy: Math.sin(angle) * effSpeed,
                  speed: effSpeed,
                  ownerId: id,
                  targetId: player.targetId,
                  damage: effDamage,
                  distanceTraveled: 0,
                  type: isResortera ? 'pebble' : 'arrow'
                };
              }
            }
          }
        }
      }
    }

    // --- Mago Auto-Fire ---
    if (player.charClass === 'Mago') {
      const effRange = MAGO_RANGE + orbStats.rangeBonus;
      const effCooldown = getMagicCooldown(player, MAGO_ATTACK_COOLDOWN, orbStats.cooldownBonus);
      const effSpeed = ORB_SPEED + orbStats.speedBonus;
      const magicRoll = rollMagicCritDamage(player, getMagicBaseAttack(player) * (1.5 + orbStats.damageBonus));
      const effDamage = magicRoll.damage;
      const pcx = player.x + PLAYER_SIZE / 2;
      const pcy = player.y + PLAYER_SIZE / 2;

      // Auto-target: buscar mob O jugador válido
      const currentTargetM = getTargetEntity(player.targetId);
      const isMobTarget = currentTargetM && currentTargetM.id && currentTargetM.type;
      
      const currentTargetMValid = currentTargetM && (() => {
        // Must be alive
        const isMobAlive = isMobTarget ? currentTargetM.alive : currentTargetM.hp > 0;
        if (!isMobAlive) return false;
        const targetX = currentTargetM.x + (isMobTarget ? MOB_WIDTH / 2 : PLAYER_SIZE / 2);
        const targetY = currentTargetM.y + (isMobTarget ? MOB_HEIGHT / 2 : PLAYER_SIZE / 2);
        const dx = targetX - pcx;
        const dy = targetY - pcy;
        return Math.sqrt(dx * dx + dy * dy) <= effRange;
      })();

      if (!currentTargetMValid) {
        let closestDist = effRange;
        let closestId = null;
        
        // Buscar el mob vivo más cercano
        for (const mob of state.mobs) {
          if (!mob.alive) continue;
          const dx = (mob.x + MOB_WIDTH / 2) - pcx;
          const dy = (mob.y + MOB_HEIGHT / 2) - pcy;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist <= closestDist) {
            closestDist = dist;
            closestId = mob.id;
          }
        }
        
        // También buscar jugadores cercanos
        for (const pid of playerIds) {
          if (pid === id) continue; // no atacarse a si mismo
          const p = state.players[pid];
          if (!p || p.hp <= 0) continue;
          const dx = (p.x + PLAYER_SIZE / 2) - pcx;
          const dy = (p.y + PLAYER_SIZE / 2) - pcy;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist <= closestDist) {
            closestDist = dist;
            closestId = pid;
          }
        }
        
        player.targetId = closestId;
      }

      if (player.targetId) {
        const targetEntity = getTargetEntity(player.targetId);
        if (targetEntity) {
          const isMob = targetEntity.type !== undefined;
          const isValidAlive = isMob ? targetEntity.alive : targetEntity.hp > 0;
          
          if (isValidAlive) {
            const tx = targetEntity.x + (isMob ? MOB_WIDTH / 2 : PLAYER_SIZE / 2);
            const ty = targetEntity.y + (isMob ? MOB_HEIGHT / 2 : PLAYER_SIZE / 2);
            const dx = tx - pcx;
            const dy = ty - pcy;
            const dist = Math.sqrt(dx * dx + dy * dy);

            if (dist <= effRange) {
              const now = Date.now();
              if (!player.lastShot || now - player.lastShot >= effCooldown) {
                player.lastShot = now;
                const angle = Math.atan2(dy, dx);
                const projId = 'proj_' + nextProjectileId++;
                state.projectiles[projId] = {
                  id: projId,
                  type: 'orb',
                  x: pcx,
                  y: pcy,
                  vx: Math.cos(angle) * effSpeed,
                  vy: Math.sin(angle) * effSpeed,
                  speed: effSpeed,
                  ownerId: id,
                  targetId: player.targetId,
                  damage: effDamage, // Pega un 50% más fuerte
                  distanceTraveled: 0
                };
              }
            }
          }
        }
      }
    }

    // --- Lightning Auto-Fire (Orbe Amarilla) ---
    if (player.charClass === 'Lightning') {
      const effRange = LIGHTNING_RANGE + orbStats.rangeBonus;
      const effCooldown = getMagicCooldown(player, LIGHTNING_ATTACK_COOLDOWN, orbStats.cooldownBonus);
      const effSpeed = 0;
      const magicRoll = rollMagicCritDamage(player, getMagicBaseAttack(player) * (1.3 + orbStats.damageBonus));
      const effDamage = magicRoll.damage;
      const pcx = player.x + PLAYER_SIZE / 2;
      const pcy = player.y + PLAYER_SIZE / 2;

      const currentTargetL = getTargetEntity(player.targetId);
      const isMobTarget = currentTargetL && currentTargetL.id && currentTargetL.type;
      
      const currentTargetLValid = currentTargetL && (() => {
        const isMobAlive = isMobTarget ? currentTargetL.alive : currentTargetL.hp > 0;
        if (!isMobAlive) return false;
        const targetX = currentTargetL.x + (isMobTarget ? MOB_WIDTH / 2 : PLAYER_SIZE / 2);
        const targetY = currentTargetL.y + (isMobTarget ? MOB_HEIGHT / 2 : PLAYER_SIZE / 2);
        const dx = targetX - pcx;
        const dy = targetY - pcy;
        return Math.sqrt(dx * dx + dy * dy) <= effRange;
      })();

      if (!currentTargetLValid) {
        let closestDist = effRange;
        let closestId = null;
        
        for (const mob of state.mobs) {
          if (!mob.alive) continue;
          const dx = (mob.x + MOB_WIDTH / 2) - pcx;
          const dy = (mob.y + MOB_HEIGHT / 2) - pcy;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist <= closestDist) {
            closestDist = dist;
            closestId = mob.id;
          }
        }
        
        for (const pid of playerIds) {
          if (pid === id) continue;
          const p = state.players[pid];
          if (!p || p.hp <= 0) continue;
          const dx = (p.x + PLAYER_SIZE / 2) - pcx;
          const dy = (p.y + PLAYER_SIZE / 2) - pcy;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist <= closestDist) {
            closestDist = dist;
            closestId = pid;
          }
        }
        
        player.targetId = closestId;
      }

      if (player.targetId) {
        const targetEntity = getTargetEntity(player.targetId);
        if (targetEntity) {
          const isMob = targetEntity.type !== undefined;
          const isValidAlive = isMob ? targetEntity.alive : targetEntity.hp > 0;
          
          if (isValidAlive) {
            const tx = targetEntity.x + (isMob ? MOB_WIDTH / 2 : PLAYER_SIZE / 2);
            const ty = targetEntity.y + (isMob ? MOB_HEIGHT / 2 : PLAYER_SIZE / 2);
            const dx = tx - pcx;
            const dy = ty - pcy;
            const dist = Math.sqrt(dx * dx + dy * dy);

            if (dist <= effRange) {
              const now = Date.now();
              if (!player.lastShot || now - player.lastShot >= effCooldown) {
                player.lastShot = now;
                const projId = 'proj_' + nextProjectileId++;
                state.projectiles[projId] = {
                  id: projId,
                  type: 'lightning',
                  ownerId: id,
                  targetId: player.targetId,
                  startX: pcx,
                  startY: pcy,
                  targetX: tx,
                  targetY: ty,
                  x: pcx,
                  y: pcy,
                  damage: effDamage,
                  spawnTime: now,
                  duration: LIGHTNING_DURATION,
                  hitApplied: false
                };
              }
            }
          }
        }
      }
    }

    // --- Ice Auto-Fire (Orbe Azul) ---
    if (player.charClass === 'Ice') {
      const effRange = ICE_RANGE + orbStats.rangeBonus;
      const effCooldown = getMagicCooldown(player, ICE_ATTACK_COOLDOWN, orbStats.cooldownBonus);
      const effSpeed = ICE_SHARD_SPEED + orbStats.speedBonus;
      const magicRoll = rollMagicCritDamage(player, getMagicBaseAttack(player) * (1.1 + orbStats.damageBonus));
      const effDamage = magicRoll.damage;
      const pcx = player.x + PLAYER_SIZE / 2;
      const pcy = player.y + PLAYER_SIZE / 2;

      const currentTargetI = getTargetEntity(player.targetId);
      const isMobTarget = currentTargetI && currentTargetI.id && currentTargetI.type;
      
      const currentTargetIValid = currentTargetI && (() => {
        const isMobAlive = isMobTarget ? currentTargetI.alive : currentTargetI.hp > 0;
        if (!isMobAlive) return false;
        const targetX = currentTargetI.x + (isMobTarget ? MOB_WIDTH / 2 : PLAYER_SIZE / 2);
        const targetY = currentTargetI.y + (isMobTarget ? MOB_HEIGHT / 2 : PLAYER_SIZE / 2);
        const dx = targetX - pcx;
        const dy = targetY - pcy;
        return Math.sqrt(dx * dx + dy * dy) <= effRange;
      })();

      if (!currentTargetIValid) {
        let closestDist = effRange;
        let closestId = null;
        
        for (const mob of state.mobs) {
          if (!mob.alive) continue;
          const dx = (mob.x + MOB_WIDTH / 2) - pcx;
          const dy = (mob.y + MOB_HEIGHT / 2) - pcy;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist <= closestDist) {
            closestDist = dist;
            closestId = mob.id;
          }
        }
        
        for (const pid of playerIds) {
          if (pid === id) continue;
          const p = state.players[pid];
          if (!p || p.hp <= 0) continue;
          const dx = (p.x + PLAYER_SIZE / 2) - pcx;
          const dy = (p.y + PLAYER_SIZE / 2) - pcy;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist <= closestDist) {
            closestDist = dist;
            closestId = pid;
          }
        }
        
        player.targetId = closestId;
      }

      if (player.targetId) {
        const targetEntity = getTargetEntity(player.targetId);
        if (targetEntity) {
          const isMob = targetEntity.type !== undefined;
          const isValidAlive = isMob ? targetEntity.alive : targetEntity.hp > 0;
          
          if (isValidAlive) {
            const tx = targetEntity.x + (isMob ? MOB_WIDTH / 2 : PLAYER_SIZE / 2);
            const ty = targetEntity.y + (isMob ? MOB_HEIGHT / 2 : PLAYER_SIZE / 2);
            const dx = tx - pcx;
            const dy = ty - pcy;
            const dist = Math.sqrt(dx * dx + dy * dy);

            if (dist <= effRange) {
              const now = Date.now();
              if (!player.lastShot || now - player.lastShot >= effCooldown) {
                player.lastShot = now;
                const angle = Math.atan2(dy, dx);
                const projId = 'proj_' + nextProjectileId++;
                state.projectiles[projId] = {
                  id: projId,
                  type: 'ice_shard',
                  x: pcx,
                  y: pcy,
                  vx: Math.cos(angle) * effSpeed,
                  vy: Math.sin(angle) * effSpeed,
                  speed: effSpeed,
                  ownerId: id,
                  targetId: player.targetId,
                  damage: effDamage,
                  distanceTraveled: 0
                };
              }
            }
          }
        }
      }
    }

    // --- Fire Auto-Fire (Orbe Rojo) ---
    if (player.charClass === 'Fire') {
      const effRange = FIRE_RANGE + orbStats.rangeBonus;
      const effCooldown = getMagicCooldown(player, FIRE_ATTACK_COOLDOWN, orbStats.cooldownBonus);
      const effSpeed = FIRE_ORB_SPEED + orbStats.speedBonus;
      const magicRoll = rollMagicCritDamage(player, getMagicBaseAttack(player) * (1.2 + orbStats.damageBonus));
      const effDamage = magicRoll.damage;
      const pcx = player.x + PLAYER_SIZE / 2;
      const pcy = player.y + PLAYER_SIZE / 2;

      const currentTargetF = getTargetEntity(player.targetId);
      const isMobTargetF = currentTargetF && currentTargetF.id && currentTargetF.type;

      const currentTargetFValid = currentTargetF && (() => {
        const isMobAlive = isMobTargetF ? currentTargetF.alive : currentTargetF.hp > 0;
        if (!isMobAlive) return false;
        const targetX = currentTargetF.x + (isMobTargetF ? MOB_WIDTH / 2 : PLAYER_SIZE / 2);
        const targetY = currentTargetF.y + (isMobTargetF ? MOB_HEIGHT / 2 : PLAYER_SIZE / 2);
        const dx = targetX - pcx;
        const dy = targetY - pcy;
        return Math.sqrt(dx * dx + dy * dy) <= effRange;
      })();

      if (!currentTargetFValid) {
        let closestDist = effRange;
        let closestId = null;

        for (const mob of state.mobs) {
          if (!mob.alive) continue;
          const dx = (mob.x + MOB_WIDTH / 2) - pcx;
          const dy = (mob.y + MOB_HEIGHT / 2) - pcy;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist <= closestDist) {
            closestDist = dist;
            closestId = mob.id;
          }
        }

        for (const pid of playerIds) {
          if (pid === id) continue;
          const p = state.players[pid];
          if (!p || p.hp <= 0) continue;
          const dx = (p.x + PLAYER_SIZE / 2) - pcx;
          const dy = (p.y + PLAYER_SIZE / 2) - pcy;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist <= closestDist) {
            closestDist = dist;
            closestId = pid;
          }
        }

        player.targetId = closestId;
      }

      if (player.targetId) {
        const targetEntity = getTargetEntity(player.targetId);
        if (targetEntity) {
          const isMob = targetEntity.type !== undefined;
          const isValidAlive = isMob ? targetEntity.alive : targetEntity.hp > 0;

          if (isValidAlive) {
            const tx = targetEntity.x + (isMob ? MOB_WIDTH / 2 : PLAYER_SIZE / 2);
            const ty = targetEntity.y + (isMob ? MOB_HEIGHT / 2 : PLAYER_SIZE / 2);
            const dx = tx - pcx;
            const dy = ty - pcy;
            const dist = Math.sqrt(dx * dx + dy * dy);

            if (dist <= effRange) {
              const now = Date.now();
              if (!player.lastShot || now - player.lastShot >= effCooldown) {
                player.lastShot = now;
                const angle = Math.atan2(dy, dx);
                const projId = 'proj_' + nextProjectileId++;
                state.projectiles[projId] = {
                  id: projId,
                  type: 'fire_orb',
                  x: pcx,
                  y: pcy,
                  vx: Math.cos(angle) * effSpeed,
                  vy: Math.sin(angle) * effSpeed,
                  speed: effSpeed,
                  ownerId: id,
                  targetId: player.targetId,
                  damage: effDamage,
                  burnDamage: Math.floor(player.statsTotal.attack * FIRE_BURN_DPS),
                  distanceTraveled: 0
                };
              }
            }
          }
        }
      }
    }

    // --- GOD TIER Auto-Activation (Nivel 7: se activa sola cada 5s si hay al menos 1 enemigo o jugador PvP en rango) ---
    if (player.hp > 0 && player.equipment?.orb && (player.equipment.orb.orbLevel || 1) >= 7) {
      const godOrb = player.equipment.orb;
      const nowGodCheck = Date.now();
      if (!godOrb.godTierCooldownUntil || nowGodCheck >= godOrb.godTierCooldownUntil) {
        const godParams = getOrbCombatParams(player);
        if (godParams) {
          const pcx = player.x + PLAYER_SIZE / 2;
          const pcy = player.y + PLAYER_SIZE / 2;
          if (getTargetsInRadius(pcx, pcy, godParams.godRadius, id).length > 0) {
            executeGodTierSkill(id, player);
          }
        }
      }
    }

    // --- Colisión con Cofres (mismo patrón 2.5D que los árboles) ---
    for (const cid in state.chests) {
      const chest = state.chests[cid];
      // Hitbox 2.5D: solo la mitad inferior del sprite del cofre para permitir profundidad
      const CHEST_HB_HW = 12;
      const CHEST_HB_HH = 6;
      const hbCX = chest.x;
      const hbCY = chest.y + 6;
      
      const playerCX = player.x + PLAYER_SIZE / 2;
      const playerCY = player.y + PLAYER_SIZE / 2;
      const dx = playerCX - hbCX;
      const dy = playerCY - hbCY;
      
      const inPushRange = Math.abs(dx) < CHEST_HB_HW + PLAYER_SIZE/2 &&
                          Math.abs(dy) < CHEST_HB_HH + PLAYER_SIZE/2;
      
      if (inPushRange) {
        const penX = (CHEST_HB_HW + PLAYER_SIZE/2) - Math.abs(dx);
        const penY = (CHEST_HB_HH + PLAYER_SIZE/2) - Math.abs(dy);
        
        if (penX < penY) {
          const pushX = player.x + (dx > 0 ? penX : -penX);
          if (isWalkable(pushX, player.y, PLAYER_SIZE)) player.x = pushX;
        } else {
          const pushY = player.y + (dy > 0 ? penY : -penY);
          if (isWalkable(player.x, pushY, PLAYER_SIZE)) player.y = pushY;
        }
      }
      
      // Zona de interacción (ligeramente mayor, para registrar golpes)
      const HIT_MARGIN = 6;
      const inHitRange = Math.abs(dx) < CHEST_HB_HW + PLAYER_SIZE/2 + HIT_MARGIN &&
                         Math.abs(dy) < CHEST_HB_HH + PLAYER_SIZE/2 + HIT_MARGIN;
      
      if (inHitRange) {
        const tickNow = Date.now();
        if (!chest.lastHitBy) chest.lastHitBy = {};
        
        // Añadir cooldown para que tome 3 golpes reales
        if (!chest.lastHitBy[player.id] || tickNow - chest.lastHitBy[player.id] > 500) {
          chest.lastHitBy[player.id] = tickNow;
          chest.hp -= 1;
        }
        
        if (chest.hp <= 0) {
          io.emit('staticUpdate', { type: 'delete', category: 'chests', id: cid });
          staticGrid.remove(chest, chest.x, chest.y);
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
      const isOak = (tree.variant === 'tree1' || tree.variant === 'oak');
      const is3DTree = isOak;
      // Hitbox solo en la mitad inferior del tronco visible (copa no bloquea paso)
      const TREE_HB_HW = isWall ? 22 : (is3DTree ? 16 : 12);
      const TREE_HB_HH = isWall ? 6 : (is3DTree ? 7 : 7);
      const hbCX = tree.x;
      // 3D Tree (Roble / Pino): centro del tronco inferior
      const hbCY = is3DTree ? tree.y - 1 : tree.y + 22;
      
      const playerCX = player.x + PLAYER_SIZE / 2;
      const playerCY = player.y + PLAYER_SIZE / 2;
      
      const dx = playerCX - hbCX;
      const dy = playerCY - hbCY;

      // Zona de detección ampliada para tala (más generosa que el pushback)
      const CHOP_MARGIN = 6;
      const inChopRange = Math.abs(dx) < TREE_HB_HW + PLAYER_SIZE/2 + CHOP_MARGIN &&
                          Math.abs(dy) < TREE_HB_HH + PLAYER_SIZE/2 + CHOP_MARGIN;
      const inPushRange = Math.abs(dx) < TREE_HB_HW + PLAYER_SIZE/2 &&
                          Math.abs(dy) < TREE_HB_HH + PLAYER_SIZE/2;
      
      if (inPushRange) {
        const penX = (TREE_HB_HW + PLAYER_SIZE/2) - Math.abs(dx);
        const penY = (TREE_HB_HH + PLAYER_SIZE/2) - Math.abs(dy);
        
        if (penX < penY) {
          const pushX = player.x + (dx > 0 ? penX : -penX);
          if (isWalkable(pushX, player.y, PLAYER_SIZE)) player.x = pushX;
        } else {
          const pushY = player.y + (dy > 0 ? penY : -penY);
          if (isWalkable(player.x, pushY, PLAYER_SIZE)) player.y = pushY;
        }
      }

      if (inChopRange) {
        if (!tree.lastHitBy) tree.lastHitBy = {};
        const now = Date.now();
        if (!tree.lastHitBy[player.id] || now - tree.lastHitBy[player.id] > 500) {
          tree.lastHitBy[player.id] = now;
          
          // Chance de soltar fruta al chocar con el árbol (no btree)
          if (!(tree.variant && tree.variant === 'btree1') && Math.random() < FRUIT_DROP_CHANCE) {
            const dropItem = createFruitDrop();
            const fruitAngle = Math.random() * Math.PI * 2;
            const fruitDist = 20 + Math.random() * 25;
            let fruitX = tree.x + Math.cos(fruitAngle) * fruitDist;
            let fruitY = tree.y + Math.sin(fruitAngle) * fruitDist;
            const fruitId = 'drop_' + nextDropId++;
            state.droppedItems[fruitId] = {
              id: fruitId,
              x: fruitX, y: fruitY,
              spawnX: tree.x, spawnY: tree.y - 20,
              item: dropItem,
              spawnTime: Date.now()
            };
          }
          
          tree.hp = (tree.hp || 3) - 1; // Árboles rompen en 3 golpes (antes 5)
          if (tree.hp <= 0) {
            const dropCount = 1 + Math.floor(Math.random() * 3);
            for (let i = 0; i < dropCount; i++) {
              const dropId = 'drop_' + nextDropId++;
              let finalX = tree.x;
              let finalY = tree.y;
              for(let tries=0; tries<10; tries++) {
                const angle = Math.random() * Math.PI * 2;
                const dist = 15 + Math.random() * 20;
                const tx = tree.x + Math.cos(angle)*dist;
                const ty = tree.y + Math.sin(angle)*dist;
                if (isWalkable(tx, ty, 5)) { finalX = tx; finalY = ty; break; }
              }
              state.droppedItems[dropId] = {
                id: dropId,
                x: finalX,
                y: finalY,
                item: { id: 'wood', name: 'Madera', slot: 'resource', amount: 1 },
                spawnTime: Date.now(),
                spawnX: tree.x,
                spawnY: tree.y
              };
            }
            // Turn into btree1
            const oid = 'obs_' + Math.random().toString(36).substring(2,9);
            state.obstacles[oid] = { id: oid, x: tree.x, y: tree.y, variant: 'btree1' };
            io.emit('staticUpdate', { type: 'delete', category: 'trees', id: tid });
            io.emit('staticUpdate', { type: 'add', category: 'obstacles', id: oid, data: state.obstacles[oid] });
            delete state.trees[tid];
            staticGrid.remove(tree, tree.x, tree.y);
          }
        }
      }
    }

    // --- Colisión con Obstáculos (stone1, stone2, btree1, cactus1, walls) ---
    for (const oid in state.obstacles) {
      const obs = state.obstacles[oid];
      // Walls tienen hitbox más ancho
      const isWall = obs.variant && obs.variant.startsWith('wall');
      const isCactus3D = (obs.variant === 'cactus1' || obs.variant === 'cactus');
      const isStump3D = (obs.variant === 'btree1' || obs.variant === 'stump');
      const isVein3D = (obs.variant === 'vetaoro' || obs.variant === 'vetahierro');
      const OB_HB_HW = isWall ? 18 : (isCactus3D ? 13 : (isStump3D ? 16 : (isVein3D ? 19 : 12)));
      const OB_HB_HH = isWall ? 6 : (isVein3D ? 10 : 7);
      const hbCX = obs.x;
      // Hitbox en base: cactus tallo bajo (obs.y + 2), tocón 3D base roble (obs.y - 1), vetas 3D centradas en roca (obs.y - 1)
      const hbCY = isCactus3D ? obs.y + 2 : (isStump3D ? obs.y - 1 : (isVein3D ? obs.y - 1 : obs.y + 22));

      const playerCX = player.x + PLAYER_SIZE / 2;
      const playerCY = player.y + PLAYER_SIZE / 2;
      const dx = playerCX - hbCX;
      const dy = playerCY - hbCY;

      // Zona de detección ampliada para minería (más generosa que el pushback)
      const MINE_MARGIN = 6;
      const inMineRange = Math.abs(dx) < OB_HB_HW + PLAYER_SIZE/2 + MINE_MARGIN &&
                          Math.abs(dy) < OB_HB_HH + PLAYER_SIZE/2 + MINE_MARGIN;
      const inPushRange = Math.abs(dx) < OB_HB_HW + PLAYER_SIZE/2 &&
                          Math.abs(dy) < OB_HB_HH + PLAYER_SIZE/2;

      if (inPushRange) {
        player.stamina = Math.max(0, player.stamina - 0.3);
        if (player.stamina <= 0) player.exhausted = true;

        const penX = (OB_HB_HW + PLAYER_SIZE/2) - Math.abs(dx);
        const penY = (OB_HB_HH + PLAYER_SIZE/2) - Math.abs(dy);
        
        if (penX < penY) {
          const pushX = player.x + (dx > 0 ? penX : -penX);
          if (isWalkable(pushX, player.y, PLAYER_SIZE)) player.x = pushX;
        } else {
          const pushY = player.y + (dy > 0 ? penY : -penY);
          if (isWalkable(player.x, pushY, PLAYER_SIZE)) player.y = pushY;
        }
      }

      if (inMineRange) {
        if (!obs.lastHitBy) obs.lastHitBy = {};
        const now = Date.now();
        if (!obs.lastHitBy[player.id] || now - obs.lastHitBy[player.id] > 500) {
          obs.lastHitBy[player.id] = now;
          
          if (obs.variant && obs.variant.startsWith('veta')) {
            obs.hp = (obs.hp || 2) - 1; // Vetas rompen en 2 golpes (antes 3)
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

              io.emit('staticUpdate', { type: 'delete', category: 'obstacles', id: oid });
              delete state.obstacles[oid];
              staticGrid.remove(obs, obs.x, obs.y);
              continue;
            }
          } else if (obs.variant && (obs.variant.startsWith('stone') || obs.variant.startsWith('wall') || obs.variant.startsWith('column'))) {
            obs.hp = (obs.hp || 2) - 1; // Piedras rompen en 2 golpes
            if (obs.hp <= 0) {
              const dropCount = 1 + Math.floor(Math.random() * 2); // 1 a 2 piedras
              for (let i = 0; i < dropCount; i++) {
                const dropId = 'drop_' + nextDropId++;
                let finalX = obs.x;
                let finalY = obs.y;
                for (let tries = 0; tries < 10; tries++) {
                  const angle = Math.random() * Math.PI * 2;
                  const dist = 15 + Math.random() * 20;
                  const tx = obs.x + Math.cos(angle) * dist;
                  const ty = obs.y + Math.sin(angle) * dist;
                  if (isWalkable(tx, ty, 10)) { finalX = tx; finalY = ty; break; }
                }
                state.droppedItems[dropId] = {
                  id: dropId,
                  item: { id: 'stone', name: 'Piedra', slot: 'resource', emoji: '🪨', amount: 1, price: 10 },
                  x: finalX,
                  y: finalY,
                  spawnX: obs.x,
                  spawnY: obs.y,
                  spawnTime: Date.now() + i * 150
                };
              }
              io.emit('staticUpdate', { type: 'delete', category: 'obstacles', id: oid });
              delete state.obstacles[oid];
              staticGrid.remove(obs, obs.x, obs.y);

              // Respawn de piedra tras 45s
              setTimeout(() => {
                const newOid = 'obs_' + Math.random().toString(36).substring(2, 9);
                const newObs = { id: newOid, x: obs.x, y: obs.y, variant: obs.variant || 'wall1', isCactus: false, lastHitBy: {} };
                state.obstacles[newOid] = newObs;
                staticGrid.insert(newObs, newObs.x, newObs.y);
                io.emit('staticUpdate', { type: 'add', category: 'obstacles', id: newOid, data: newObs });
              }, 45000);
              continue;
            }
          } else if (obs.isCactus) {
            obs.hp = (obs.hp || 2) - 1; // Cactus rompe en 2 golpes
            if (obs.hp <= 0) {
              const dropCount = 1 + Math.floor(Math.random() * 2); // 1 a 2 fibras
              for (let i = 0; i < dropCount; i++) {
                const dropId = 'drop_' + nextDropId++;
                let finalX = obs.x;
                let finalY = obs.y;
                for (let tries = 0; tries < 10; tries++) {
                  const angle = Math.random() * Math.PI * 2;
                  const dist = 15 + Math.random() * 20;
                  const tx = obs.x + Math.cos(angle) * dist;
                  const ty = obs.y + Math.sin(angle) * dist;
                  if (isWalkable(tx, ty, 10)) { finalX = tx; finalY = ty; break; }
                }
                state.droppedItems[dropId] = {
                  id: dropId,
                  item: {
                    id: 'fiber',
                    name: 'Fibra Vegetal',
                    slot: 'resource',
                    emoji: '🧵',
                    amount: 1,
                    price: 15
                  },
                  x: finalX,
                  y: finalY,
                  spawnX: obs.x,
                  spawnY: obs.y,
                  spawnTime: Date.now() + i * 150
                };
              }
              io.emit('staticUpdate', { type: 'delete', category: 'obstacles', id: oid });
              delete state.obstacles[oid];
              staticGrid.remove(obs, obs.x, obs.y);

              // Respawn de cactus a los 45s para mantener recursos en la arena
              setTimeout(() => {
                const newOid = 'obs_' + Math.random().toString(36).substring(2, 9);
                const newObs = { id: newOid, x: obs.x, y: obs.y, variant: 'cactus1', isCactus: true, lastHitBy: {} };
                state.obstacles[newOid] = newObs;
                staticGrid.insert(newObs, newObs.x, newObs.y);
                io.emit('staticUpdate', { type: 'add', category: 'obstacles', id: newOid, data: newObs });
              }, 45000);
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
    
    // --- Autoloot (Items en el piso con Imán / Magnet) ---
    for (const did in state.droppedItems) {
      const drop = state.droppedItems[did];

      // Delay pickup if recently spawned (for animation)
      if (Date.now() - (drop.spawnTime || 0) < 350) continue;

      const pCenterX = player.x + PLAYER_SIZE / 2;
      const pCenterY = player.y + PLAYER_SIZE / 2;
      const dx = pCenterX - drop.x;
      const dy = pCenterY - drop.y;
      const distSq = dx * dx + dy * dy;
      
      // Radio de Imán y Radio de Recolección ajustados (casi 1 sola casilla)
      const MAGNET_RADIUS = 35; // imán solo a 1 casilla de distancia (~32-35px)
      const MAGNET_RADIUS_SQ = MAGNET_RADIUS * MAGNET_RADIUS;
      const PICKUP_RADIUS = 8;  // levantar casi encima del ítem
      const PICKUP_RADIUS_SQ = PICKUP_RADIUS * PICKUP_RADIUS;

      // Si está fuera del rango del imán, ignorar
      if (distSq > MAGNET_RADIUS_SQ) continue;

      // Si el jugador no tiene espacio para este ítem: NO hacer magnet ni atraerlo
      if (!canPlayerPickUpItem(player, drop.item)) {
        if (distSq < PICKUP_RADIUS_SQ) {
          const now = Date.now();
          if (!player.lastInvFullWarn || now - player.lastInvFullWarn > 3000) {
            player.lastInvFullWarn = now;
            io.to(id).emit('floatingText', { x: player.x, y: player.y - 20, text: '🎒 ¡Inventario Lleno!', color: '#ef4444' });
          }
        }
        continue;
      }

      const dist = Math.sqrt(distSq);

      if (dist < MAGNET_RADIUS && dist > 1) {
        // Atracción magnética continua hacia el jugador
        const pullSpeed = Math.min(dist, Math.max(9, (MAGNET_RADIUS - dist) * 0.28));
        drop.x += (dx / dist) * pullSpeed;
        drop.y += (dy / dist) * pullSpeed;
      }

      // Radio de recolección
      if (dist < PICKUP_RADIUS) {
        // Recoger
        const slot = drop.item.slot;

        if (slot === 'fruit') {
          // Frutas curan vida y estamina
          const isGolden = !!(drop.item.isGolden || drop.item.id === 'golden_fruit' || (drop.item.id && drop.item.id.startsWith('golden_')) || (drop.item.name && drop.item.name.toLowerCase().includes('dorad')));
          const healAmount = drop.item.heal || 10;
          const staminaAmount = drop.item.stamina || Math.round(healAmount * 1.5);

          const oldHp = player.hp;
          player.hp = Math.min(player.statsTotal.maxHp, player.hp + healAmount);
          const actualHeal = Math.floor(player.hp - oldHp);

          const maxStam = player.maxStamina || 100;
          const oldStamina = player.stamina !== undefined ? player.stamina : 100;
          player.stamina = Math.min(maxStam, oldStamina + staminaAmount);
          if (player.stamina >= 15) {
            player.exhausted = false;
          }
          const actualStamina = Math.floor(player.stamina - oldStamina);

          if (actualHeal > 0) {
            const healColor = isGolden ? '#fbbf24' : '#22c55e';
            const healLabel = isGolden ? `+${actualHeal} ❤️ (DORADA x2)` : `+${actualHeal} ❤️`;
            io.to(id).emit('floatingText', { x: player.x, y: player.y - 20, text: healLabel, color: healColor });
          }
          if (actualStamina > 0) {
            io.to(id).emit('floatingText', { x: player.x, y: player.y - (actualHeal > 0 ? 36 : 20), text: `+${actualStamina} ⚡`, color: '#38bdf8' });
          }
          // Anuncio especial para fruta dorada
          if (isGolden) {
            const fruitName = drop.item.name || 'Fruta Dorada';
            io.to(id).emit('floatingText', { x: player.x, y: player.y - 54, text: `🌟 ¡${fruitName.toUpperCase()}! 🌟`, color: '#fbbf24' });
            io.to(id).emit('notification', { message: `🌟 ¡Consumiste ${fruitName}! Cura x2 (+${healAmount} HP)`, type: 'success' });
          }
          delete state.droppedItems[did];
        } else if (slot === 'gold') {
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

  phaseEnd = performance.now();
  profiler.Movement.sum += (phaseEnd - phaseStart);
  profiler.Movement.max = Math.max(profiler.Movement.max, phaseEnd - phaseStart);
  profiler.Movement.count++;
  phaseStart = phaseEnd;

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

        const p1Dead = p1.hp <= 0;
        const p2Dead = p2.hp <= 0;

        if (p1Dead && state.players[p1.id]) {
          killPlayerByPlayer(p1.id, p2.id);
        }

        if (p2Dead && state.players[p2.id]) {
          killPlayerByPlayer(p2.id, p1.id);
        }

        playerHitCounter++;
        io.emit('playerHit', { px: (c1.x+c2.x)/2, py: (c1.y+c2.y)/2 });
      }
    }
  }

  phaseEnd = performance.now();
  profiler.PlayerCollisions.sum += (phaseEnd - phaseStart);
  profiler.PlayerCollisions.max = Math.max(profiler.PlayerCollisions.max, phaseEnd - phaseStart);
  profiler.PlayerCollisions.count++;
  phaseStart = phaseEnd;

  // --- Fase 3: IA y Combate de Mobs ---
  mobFrameTick++;
  const shouldAdvanceFrame = (mobFrameTick % MOB_FRAME_TICKS === 0);

  for (let i = 0; i < state.mobs.length; i++) {
    const mob = state.mobs[i];
    if (!mob.alive) continue;

    // === CEREBRO (Brain Update) - Staggering por Niveles de Simulación ===
    let brainTick = false;
    const lastDist = mob.lastDist !== undefined ? mob.lastDist : 0;
    
    if (lastDist > 1500) {
       brainTick = (mobFrameTick + i) % 40 === 0;
    } else if (lastDist > 500) {
       brainTick = (mobFrameTick + i) % 20 === 0;
    } else {
       brainTick = (mobFrameTick + i) % 4 === 0;
    }

    if (brainTick) {
      const mWidth = mob.isElite ? MOB_WIDTH * 1.5 : MOB_WIDTH;
      const mHeight = mob.isElite ? MOB_HEIGHT * 1.5 : MOB_HEIGHT;
      const nearbyPlayers = playerGrid.queryRadius(mob.x + mWidth/2, mob.y + mHeight/2, 1500);
      let closestPlayer = null;
      let closestDist = Infinity;
      for (const p of nearbyPlayers) {
        if (!p) continue;
        const dx = (p.x + PLAYER_SIZE / 2) - (mob.x + mWidth / 2);
        const dy = (p.y + PLAYER_SIZE / 2) - (mob.y + mHeight / 2);
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < closestDist) { closestDist = dist; closestPlayer = p; }
      }

      if (closestPlayer) {
        mob.lastDist = closestDist;
        if (closestDist > 1500) {
          mob.state = 'sleep';
          mob.targetPlayerId = null;
        } else if (closestDist < (mob.chaseRange || SLIME_CHASE_RANGE)) {
          mob.state = 'chase';
          mob.targetPlayerId = closestPlayer.id;
        } else {
          mob.state = 'idle';
          mob.targetPlayerId = null;
        }
      } else {
        mob.lastDist = Infinity;
        mob.state = 'sleep';
        mob.targetPlayerId = null;
      }
    }

    if (mob.state === 'sleep') continue;

    let moving = false;
    const oldX = mob.x;
    const oldY = mob.y;
    const tickNow = Date.now();

    // === MOTOR (Movement Update) ===
    const isSlowed = (mob.slowedUntil && tickNow < mob.slowedUntil);
    const isRooted = (mob.rootedUntil && tickNow < mob.rootedUntil);
    const isFrozen = (mob.frozenUntil && tickNow < mob.frozenUntil);
    const isStunned = (mob.stunnedUntil && tickNow < mob.stunnedUntil);
    let mChaseSpeed = isSlowed ? mob.chaseSpeed * 0.5 : mob.chaseSpeed;
    let mSpeed = isSlowed ? mob.speed * 0.5 : mob.speed;
    if (isRooted || isFrozen || isStunned) {
      mChaseSpeed = 0;
      mSpeed = 0;
    }

    // === BURN DAMAGE TICK (Orbe Rojo) ===
    if (mob.burningUntil && tickNow < mob.burningUntil) {
      if (!mob.lastBurnTick || tickNow - mob.lastBurnTick >= 1000) {
        mob.lastBurnTick = tickNow;
        let burnDmg = mob.burnDamage || 3;
        if (isFrozen) burnDmg *= 2;
        mob.hp -= burnDmg;
        // Feedback visual de quemadura
        if (mob.burnKillerId) {
          io.to(mob.burnKillerId).emit('floatingText', { x: mob.x + 11, y: mob.y - 10, text: `-${burnDmg} 🔥`, color: '#f97316' });
        }
        if (mob.hp <= 0 && mob.alive) {
          killMob(mob, mob.burnKillerId || null);
          continue;
        }
      }
    }

    const mWidth = mob.isElite ? MOB_WIDTH * 1.5 : MOB_WIDTH;
    const mHeight = mob.isElite ? MOB_HEIGHT * 1.5 : MOB_HEIGHT;

    if (mob.isShooting && tickNow > mob.shootingUntil) {
      mob.isShooting = false;
    }

    // === IA ESPECIAL: ARQUERO Y MAGO ESQUELETO (RANGED) ===
    if (mob.type === 'skeleton_archer' || (mob.type === 'skeleton_mage' && mob.targetPlayerId)) {
      const isMage = mob.type === 'skeleton_mage';
      const safeDist = isMage ? MAGE_MOB_SAFE_DIST : ARCHER_MOB_SAFE_DIST;
      const baseAttackRange = isMage ? MAGE_MOB_ATTACK_RANGE : ARCHER_MOB_ATTACK_RANGE;
      const cooldownMs = isMage ? MAGE_MOB_COOLDOWN : ARCHER_MOB_COOLDOWN;
      const lastShotKey = isMage ? 'lastOrbTime' : 'lastArrowTime';
      const projSpeed = isMage ? MAGE_MOB_ORB_SPEED : ARCHER_MOB_ARROW_SPEED;
      const projType = isMage ? 'mob_saturn_orb' : 'mob_arrow';
      const shootAnimMs = isMage ? 720 : 600;

      const p = mob.targetPlayerId ? state.players[mob.targetPlayerId] : null;
      if (p) {
        const mcx = mob.x + mWidth / 2;
        const mcy = mob.y + mHeight / 2;
        const pcx = p.x + PLAYER_SIZE / 2;
        const pcy = p.y + PLAYER_SIZE / 2;
        const dx = pcx - mcx;
        const dy = pcy - mcy;
        const dist = Math.sqrt(dx * dx + dy * dy);

        // Actualizar dirección visual hacia el jugador
        if (Math.abs(dx) > Math.abs(dy)) {
          mob.direction = dx > 0 ? 'right' : 'left';
        } else {
          mob.direction = dy > 0 ? 'down' : 'up';
        }

        // Si el jugador está demasiado cerca, retroceder
        if (dist < safeDist && !isRooted) {
          const nx = dx / (dist || 1);
          const ny = dy / (dist || 1);
          const rx = mob.x - nx * mChaseSpeed;
          const ry = mob.y - ny * mChaseSpeed;
          if (isMobClear(rx, ry, mWidth, mHeight)) { mob.x = rx; mob.y = ry; moving = true; }
          else if (isMobClear(rx, mob.y, mWidth, mHeight)) { mob.x = rx; moving = true; }
          else if (isMobClear(mob.x, ry, mWidth, mHeight)) { mob.y = ry; moving = true; }
        }

        // Disparar si está en rango de ataque y el cooldown lo permite (no si está congelado o aturdido)
        const effRange = mob.isElite ? baseAttackRange * 1.3 : baseAttackRange;
        if (dist <= effRange && !isRooted && !isFrozen && !isStunned && (tickNow - (mob[lastShotKey] || 0)) >= cooldownMs) {
          mob[lastShotKey] = tickNow;
          mob.isShooting = true;
          mob.shootingUntil = tickNow + shootAnimMs;

          const angle = Math.atan2(dy, dx);
          const effDamage = mob.isElite ? mob.attack * 2 : mob.attack;
          const projId = (isMage ? 'mmproj_' : 'maproj_') + nextProjectileId++;
          state.projectiles[projId] = {
            id: projId,
            x: mcx,
            y: mcy,
            vx: Math.cos(angle) * projSpeed,
            vy: Math.sin(angle) * projSpeed,
            ownerId: mob.id,          // ID del mob, no de un jugador
            mobOwner: true,           // flag para distinguir de proyectiles de jugador
            targetId: p.id,
            damage: effDamage,
            distanceTraveled: 0,
            type: projType,
            spawnTime: tickNow,
          };
        }

        // Actualizar flag visual de disparo / casteo
        if (mob.isShooting && tickNow > mob.shootingUntil) {
          mob.isShooting = false;
        }

        mob.moving = moving;
      } else {
        // Sin target: wander lentísimo
        mob.moveTimer = (mob.moveTimer || 0) - 1;
        if (mob.moveTimer <= 0) {
          const dirs = [[-1,0],[1,0],[0,-1],[0,1],[0,0],[0,0]]; // 2 de 6 parado
          const chosen = dirs[Math.floor(Math.random() * dirs.length)];
          mob.moveDirX = chosen[0];
          mob.moveDirY = chosen[1];
          mob.moveTimer = 80 + Math.floor(Math.random() * 120);
        }
        if ((mob.moveDirX !== 0 || mob.moveDirY !== 0) && !isRooted) {
          const wx = mob.x + mob.moveDirX * mSpeed;
          const wy = mob.y + mob.moveDirY * mSpeed;
          if (isMobClear(wx, wy, mWidth, mHeight)) { mob.x = wx; mob.y = wy; moving = true; }
        }
        mob.isShooting = false;
        mob.moving = moving;
      }

      // Fin de IA especial del arquero; continúa al clamp, animación y colisiones compartidas
    } else if (mob.state === 'chase' && mob.targetPlayerId) {
      const p = state.players[mob.targetPlayerId];
      if (p) {
        const dx = (p.x + PLAYER_SIZE / 2) - (mob.x + mWidth / 2);
        const dy = (p.y + PLAYER_SIZE / 2) - (mob.y + mHeight / 2);
        const dist = Math.sqrt(dx * dx + dy * dy);
        
        if (dist > 1) {
          if (mob.path_recovery > 0) {
             // Wall Sliding (Recuperación de atasco)
             mob.path_recovery--;
             const nx = mob.x + mob.recoveryDirX * mChaseSpeed;
             const ny = mob.y + mob.recoveryDirY * mChaseSpeed;
             if (isMobClear(nx, ny, mWidth, mHeight)) {
               mob.x = nx;
               mob.y = ny;
               moving = true;
               mob.direction = Math.abs(mob.recoveryDirX) > Math.abs(mob.recoveryDirY) 
                 ? (mob.recoveryDirX > 0 ? 'right' : 'left') 
                 : (mob.recoveryDirY > 0 ? 'down' : 'up');
             } else {
               mob.path_recovery = 0; // Chocó también en recovery, cancelar
             }
          } else {
            // Steering normal
            const nx = dx / dist;
            const ny = dy / dist;

            if (mob.steerAngle === undefined) mob.steerAngle = 0;
            if (mob.steerDir === undefined) mob.steerDir = 1;

            const baseAngle = Math.atan2(ny, nx);
            const testAngle = baseAngle + mob.steerAngle;
            const steerNx = Math.cos(testAngle);
            const steerNy = Math.sin(testAngle);
            const nXPos = mob.x + steerNx * mChaseSpeed;
            const nYPos = mob.y + steerNy * mChaseSpeed;

            const pathClear = isMobClear(nXPos, nYPos, mWidth, mHeight);

            if (pathClear) {
              mob.x = nXPos;
              mob.y = nYPos;
              mob.steerAngle *= 0.80;
              if (Math.abs(mob.steerAngle) < 0.04) mob.steerAngle = 0;
              mob.stuckFrames = 0;
            } else {
              mob.stuckFrames = (mob.stuckFrames || 0) + 1;
              if (mob.stuckFrames > 20) {
                 // Iniciar Wall Sliding (Fallback inteligente de pathfinding)
                 mob.stuckFrames = 0;
                 mob.path_recovery = 10 + Math.floor(Math.random() * 20); // 10 a 30 ticks
                 const escapeAngle = baseAngle + (Math.random() > 0.5 ? Math.PI/2 : -Math.PI/2);
                 mob.recoveryDirX = Math.cos(escapeAngle);
                 mob.recoveryDirY = Math.sin(escapeAngle);
              } else {
                 mob.steerAngle += mob.steerDir * 0.20;
                 if (Math.abs(mob.steerAngle) > Math.PI) {
                   mob.steerDir *= -1;
                   mob.steerAngle = mob.steerDir * 0.15;
                 }
                 const sa = baseAngle + mob.steerAngle;
                 const sx = mob.x + Math.cos(sa) * mChaseSpeed;
                 const sy = mob.y + Math.sin(sa) * mChaseSpeed;
                 if (isMobClear(sx, sy, mWidth, mHeight)) { mob.x = sx; mob.y = sy; }
                 else if (isMobClear(sx, mob.y, mWidth, mHeight)) { mob.x = sx; }
                 else if (isMobClear(mob.x, sy, mWidth, mHeight)) { mob.y = sy; }
               }
            }
            moving = true;
          }
        }
      } else {
        mob.state = 'idle';
        mob.targetPlayerId = null;
      }
    } else {
      // IDLE / WANDER
      mob.state = 'idle';
      mob.targetPlayerId = null;
      mob.moveTimer--;
      if (mob.moveTimer <= 0) {
        const dirs = [[-1,0,'left'],[1,0,'right'],[0,-1,'up'],[0,1,'down']];
        const chosen = dirs[Math.floor(Math.random() * dirs.length)];
        mob.moveDirX = chosen[0];
        mob.moveDirY = chosen[1];
        mob.moveTimer = 50 + Math.floor(Math.random() * 100);
      }
      if (mob.moveDirX !== 0 || mob.moveDirY !== 0) {
        const nXPos = mob.x + mob.moveDirX * mSpeed;
        const nYPos = mob.y + mob.moveDirY * mSpeed;
        
        if (!isMobClear(nXPos, nYPos, mWidth, mHeight)) {
          mob.moveTimer = 0;
          mob.stuckFrames = (mob.stuckFrames || 0) + 1;
          if (mob.stuckFrames > 30) {
            // Wall Sliding Recovery en lugar de teletransporte
            mob.stuckFrames = 0;
            mob.path_recovery = 15;
            const escapeAngle = (Math.random() * Math.PI * 2);
            mob.recoveryDirX = Math.cos(escapeAngle);
            mob.recoveryDirY = Math.sin(escapeAngle);
          }
        } else {
          mob.stuckFrames = 0;
          mob.x = nXPos;
          mob.y = nYPos;
          moving = true;
        }
        
        // Ejecutar wall sliding de Wander
        if (mob.path_recovery > 0) {
          mob.path_recovery--;
          const rx = mob.x + mob.recoveryDirX * mSpeed;
          const ry = mob.y + mob.recoveryDirY * mSpeed;
          if (isMobClear(rx, ry, mWidth, mHeight)) {
            mob.x = rx;
            mob.y = ry;
            moving = true;
          }
        }
      }
    }

    mob.x = Math.max(0, Math.min(WORLD_WIDTH - mWidth, mob.x));
    mob.y = Math.max(0, Math.min(WORLD_HEIGHT - mHeight, mob.y));
    ensureMobOnLand(mob, oldX, oldY);

    // === DIRECCIÓN VISUAL Y ANIMACIÓN ===
    // La dirección depende estrictamente del movimiento real físico que acaba de ocurrir
    const realDx = mob.x - oldX;
    const realDy = mob.y - oldY;
    
    // Solo actualizamos dirección si realmente se movió (evita jitter y permite mantener la última dirección)
    if (Math.abs(realDx) > 0.001 || Math.abs(realDy) > 0.001) {
       moving = true;
       mob.moving = true;
       if ((mob.type !== 'skeleton_archer' && mob.type !== 'skeleton_mage') || !mob.targetPlayerId) {
         if (Math.abs(realDx) > Math.abs(realDy)) {
           mob.direction = realDx > 0 ? 'right' : 'left';
         } else {
           mob.direction = realDy > 0 ? 'down' : 'up';
         }
       }
    } else {
       moving = false;
       mob.moving = false;
    }

    if (shouldAdvanceFrame) {
      if (moving) {
        mob.frame++;
        if (mob.frame > 3 || mob.frame < 1) mob.frame = 1;
      } else {
        mob.frame = 0; // Animación Idle
      }
    }

    // Colision con jugadores (doble hitbox: imán exterior + colisión interior)
    for (const pid of playerIds) {
      const player = state.players[pid];
      if (!player) continue;

      const mc = { x: mob.x + mWidth / 2, y: mob.y + mHeight / 2 };
      const pc = { x: player.x + PLAYER_SIZE / 2, y: player.y + PLAYER_SIZE / 2 };
      const dx = pc.x - mc.x;
      const dy = pc.y - mc.y;
      const dist = Math.sqrt(dx * dx + dy * dy);

      // Zona imán (ATTRACT): reduce velocidad y empuja suavemente hacia la colisión
      const attractDist = (Math.max(mWidth, mHeight) + PLAYER_ATTRACT_SIZE) / 2;
      const hardDist = (Math.max(mWidth, mHeight) + PLAYER_SIZE) / 2;

      if (dist < attractDist) {
        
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
        player.stamina = Math.max(0, player.stamina - 0.4);
        if (player.stamina <= 0) player.exhausted = true;

        // Knockback exactamente opuesto al ángulo de colisión
        const angle = Math.atan2(dy, dx);
        const pushPx = player.x + Math.cos(angle) * KNOCKBACK_FORCE;
        const pushPy = player.y + Math.sin(angle) * KNOCKBACK_FORCE;
        if (isWalkable(pushPx, player.y, PLAYER_SIZE)) player.x = pushPx;
        if (isWalkable(player.x, pushPy, PLAYER_SIZE)) player.y = pushPy;
        
        const pushMx = mob.x - Math.cos(angle) * KNOCKBACK_FORCE;
        const pushMy = mob.y - Math.sin(angle) * KNOCKBACK_FORCE;
        if (mob.type !== 'golem') {
          if (isMobClear(pushMx, mob.y, mWidth, mHeight)) mob.x = pushMx;
          if (isMobClear(mob.x, pushMy, mWidth, mHeight)) mob.y = pushMy;
        }
        
        const dmgToPlayer = (isFrozen || isStunned) ? 0 : Math.max(1, mob.attack - Math.floor(player.statsTotal.defense * 0.5));
        
        // Penalización de daño melee para clases de rango
        let effectiveMeleeAttack = player.statsTotal.attack;
        if (player.charClass === 'Arquero' || player.charClass === 'Mago' || player.charClass === 'Lightning') {
          effectiveMeleeAttack = Math.max(1, Math.floor(effectiveMeleeAttack * 0.2));
        }
        let dmgToMob = Math.max(1, effectiveMeleeAttack - Math.floor(mob.defense * 0.5));
        if (isFrozen) dmgToMob *= 2;

        player.hp -= dmgToPlayer;
        mob.hp -= dmgToMob;

        playerHitCounter++;
        io.emit('playerHit', { px: (mc.x + pc.x) / 2, py: (mc.y + pc.y) / 2 });

        // Muerte del jugador por mob
        if (player.hp <= 0 && state.players[pid]) {
          const keepRPG = {
            level: player.level, exp: player.exp, expToNext: player.expToNext,
            gold: player.gold || 0, statsBase: { ...player.statsBase },
            characterId: player.characterId,
            name: player.name,
            charClass: player.charClass,
            color: player.color,
            skin: player.skin || player.equipment?.skin || 'default',
            equipment: { ...(player.equipment || {}) }
          };
          const s = player.score;
          delete state.players[pid];
          io.to(pid).emit('forceCloseShop');
          io.to(pid).emit('playerDied', { respawnTime: RESPAWN_TIME });
          const mobName = mob.type === 'ghost' ? 'zombie' : mob.type === 'golem' ? 'gólem' : mob.type === 'skeleton' ? 'esqueleto' : mob.type === 'skeleton_archer' ? 'arquero esqueleto' : mob.type === 'skeleton_mage' ? 'mago esqueleto' : 'slime';
          io.emit('notification', { message: `💀 Un ${mobName} mató a ${player.name || pid.substring(0,4)}`, type: 'error' });
          if (respawnTimers[pid]) clearTimeout(respawnTimers[pid]);
          respawnTimers[pid] = setTimeout(() => spawnPlayer(pid, s, keepRPG), RESPAWN_TIME);
        }

        // Muerte del mob
        if (mob.hp <= 0 && mob.alive) {
          killMob(mob, pid);
        }

        break; // Un slime solo choca con un jugador por tick
      }
    }
  }

  phaseEnd = performance.now();
  profiler.MobAI.sum += (phaseEnd - phaseStart);
  profiler.MobAI.max = Math.max(profiler.MobAI.max, phaseEnd - phaseStart);
  profiler.MobAI.count++;
  phaseStart = phaseEnd;

  // --- Fase 4: Colisiones entre Mobs ---
  for (let i = 0; i < state.mobs.length; i++) {
    const m1 = state.mobs[i];
    if (!m1.alive || m1.state === 'sleep') continue;

    const m1W = m1.isElite ? MOB_WIDTH * 1.5 : MOB_WIDTH;
    const m1H = m1.isElite ? MOB_HEIGHT * 1.5 : MOB_HEIGHT;

    // Buscar vecinos cercanos usando el Spatial Hash en lugar de iterar todos los mobs (O(1) vs O(N))
    const neighbors = mobGrid.queryRadius(m1.x + m1W/2, m1.y + m1H/2, Math.max(m1W, m1H));
    
    for (const m2 of neighbors) {
      if (!m2 || !m2.alive || m2.id <= m1.id) continue; // id <= m1.id evita aplicar doble fuerza

      const m2W = m2.isElite ? MOB_WIDTH * 1.5 : MOB_WIDTH;
      const m2H = m2.isElite ? MOB_HEIGHT * 1.5 : MOB_HEIGHT;

      const c1 = { x: m1.x + m1W / 2, y: m1.y + m1H / 2 };
      const c2 = { x: m2.x + m2W / 2, y: m2.y + m2H / 2 };
      const dx = c2.x - c1.x;
      const dy = c2.y - c1.y;
      const distance = Math.sqrt(dx * dx + dy * dy);

      if (distance < (Math.max(m1W, m1H) + Math.max(m2W, m2H)) / 2) {
        const nx = distance === 0 ? 1 : dx / distance;
        const ny = distance === 0 ? 0 : dy / distance;
        const pushForce = 2; // Repulsión suave para que no se superpongan

        const m1nx = m1.x - nx * pushForce;
        const m1ny = m1.y - ny * pushForce;
        if (isMobClear(m1nx, m1.y, m1W, m1H)) m1.x = m1nx;
        if (isMobClear(m1.x, m1ny, m1W, m1H)) m1.y = m1ny;

        const m2nx = m2.x + nx * pushForce;
        const m2ny = m2.y + ny * pushForce;
        if (isMobClear(m2nx, m2.y, m2W, m2H)) m2.x = m2nx;
        if (isMobClear(m2.x, m2ny, m2W, m2H)) m2.y = m2ny;
      }
    }
  }

  phaseEnd = performance.now();
  profiler.MobCollisions.sum += (phaseEnd - phaseStart);
  profiler.MobCollisions.max = Math.max(profiler.MobCollisions.max, phaseEnd - phaseStart);
  profiler.MobCollisions.count++;
  phaseStart = phaseEnd;

  // --- Limpieza de Drops Antiguos (Desaparecen después de 45 segundos) ---
  const now = Date.now();
  for (const did in state.droppedItems) {
    if (now - (state.droppedItems[did].spawnTime || now) > 45000) {
      delete state.droppedItems[did];
    }
  }

  phaseEnd = performance.now();
  profiler.DropsCleanup.sum += (phaseEnd - phaseStart);
  profiler.DropsCleanup.max = Math.max(profiler.DropsCleanup.max, phaseEnd - phaseStart);
  profiler.DropsCleanup.count++;
  phaseStart = phaseEnd;

  const nowMs = Date.now();
  processActiveGodEffects(nowMs);
  for (const projId in state.projectiles) {
    const proj = state.projectiles[projId];

    if (proj.type === 'lightning') {
      const owner = state.players[proj.ownerId];
      if (owner) {
        proj.startX = owner.x + PLAYER_SIZE / 2;
        proj.startY = owner.y + PLAYER_SIZE / 2;
      }
      const targetEntity = getTargetEntity(proj.targetId);
      if (targetEntity) {
        const isMob = targetEntity.type !== undefined;
        const isValidAlive = isMob ? targetEntity.alive : targetEntity.hp > 0;
        if (isValidAlive) {
          proj.targetX = targetEntity.x + (isMob ? MOB_WIDTH / 2 : PLAYER_SIZE / 2);
          proj.targetY = targetEntity.y + (isMob ? MOB_HEIGHT / 2 : PLAYER_SIZE / 2);
        }
      }

      // Aplicar daño del rayo al instante
      if (!proj.hitApplied) {
        proj.hitApplied = true;
        if (targetEntity) {
          const isMob = targetEntity.type !== undefined;
          if (isMob && targetEntity.alive) {
            const defVal = targetEntity.defense || 0;
            let dmgToMob = Math.max(1, (proj.damage || 10) - Math.floor(defVal * 0.5));
            if (targetEntity.frozenUntil && nowMs < targetEntity.frozenUntil) dmgToMob *= 2;
            targetEntity.hp -= dmgToMob;
            if (targetEntity.hp <= 0) {
              killMob(targetEntity, proj.ownerId);
            }
            
            const shooterPlayer = state.players[proj.ownerId];
            const shooterOrb = shooterPlayer?.equipment?.orb;
            if (shooterOrb?.orbUpgrades?.includes('skill_chain') || shooterOrb?.orbUpgrades?.includes('skill_chain_2')) {
              let maxChains = shooterOrb.orbUpgrades.includes('skill_chain_2') ? 3 : 2;
              let chained = 0;
              for (const mob of state.mobs) {
                if (chained >= maxChains) break;
                if (!mob.alive || mob.id === targetEntity.id) continue;
                const dx = mob.x - targetEntity.x;
                const dy = mob.y - targetEntity.y;
                if (Math.sqrt(dx * dx + dy * dy) <= ORB_CHAIN_RADIUS) {
                  let chainDmg = Math.max(1, Math.floor(dmgToMob * 0.6) - Math.floor((mob.defense || 0) * 0.5));
                  if (mob.frozenUntil && nowMs < mob.frozenUntil) chainDmg *= 2;
                  mob.hp -= chainDmg;
                  if (mob.hp <= 0) killMob(mob, proj.ownerId);
                  chained++;
                  // Store visual on mob state (same pattern as burn/root - guaranteed delivery)
                  mob.chainLightningFrom = { x: targetEntity.x + MOB_WIDTH / 2, y: targetEntity.y + MOB_HEIGHT / 2 };
                  mob.chainLightningUntil = Date.now() + LIGHTNING_DURATION;
                }
              }
            }
          } else if (!isMob && targetEntity.hp > 0 && targetEntity.id !== proj.ownerId) {
            const defVal = targetEntity.statsTotal?.defense || 0;
            targetEntity.hp -= Math.max(1, (proj.damage || 10) - Math.floor(defVal * 0.5));
          }
        }
      }

      if (nowMs - proj.spawnTime > (proj.duration || LIGHTNING_DURATION)) {
        delete state.projectiles[projId];
      }
      continue;
    }

    // Visual-only projectiles: chain_lightning and net - just cleanup by duration
    if (proj.type === 'chain_lightning' || proj.type === 'net') {
      if (nowMs - proj.spawnTime > (proj.duration || 500)) {
        delete state.projectiles[projId];
      }
      continue;
    }

    // Per-type physics constants
    const baseProjSpeed = proj.type === 'orb' ? ORB_SPEED : (proj.type === 'ice_shard' ? ICE_SHARD_SPEED : (proj.type === 'fire_orb' ? FIRE_ORB_SPEED : (proj.type === 'mob_arrow' ? ARCHER_MOB_ARROW_SPEED : (proj.type === 'mob_saturn_orb' ? MAGE_MOB_ORB_SPEED : ARROW_SPEED))));
    const projSpeed    = (typeof proj.speed === 'number' && proj.speed > 0) ? proj.speed : baseProjSpeed;
    const projHoming   = proj.type === 'orb' ? ORB_HOMING_STRENGTH : (proj.type === 'ice_shard' ? ARROW_HOMING_STRENGTH * 1.2 : (proj.type === 'fire_orb' ? ORB_HOMING_STRENGTH * 0.9 : (proj.type === 'mob_saturn_orb' ? MAGE_MOB_ORB_HOMING : ARROW_HOMING_STRENGTH)));
    const projLifetime = proj.type === 'orb' ? ORB_LIFETIME : (proj.type === 'ice_shard' ? ICE_SHARD_LIFETIME : (proj.type === 'fire_orb' ? FIRE_ORB_LIFETIME : (proj.type === 'mob_arrow' ? ARCHER_MOB_ARROW_LIFETIME : (proj.type === 'mob_saturn_orb' ? MAGE_MOB_ORB_LIFETIME : ARROW_LIFETIME))));

    // Homing: si el target sigue vivo, corregir dirección suavemente (las flechas de mob y GOD TIER son rectas)
    if (proj.type !== 'mob_arrow' && !proj.isStraight) {
      const targetEntity = getTargetEntity(proj.targetId);
      const isMob = targetEntity && targetEntity.type !== undefined;
      const isValidAlive = targetEntity && (isMob ? targetEntity.alive : targetEntity.hp > 0);

      if (isValidAlive) {
        const tx = targetEntity.x + (isMob ? MOB_WIDTH / 2 : PLAYER_SIZE / 2);
        const ty = targetEntity.y + (isMob ? MOB_HEIGHT / 2 : PLAYER_SIZE / 2);
        const dx = tx - proj.x;
        const dy = ty - proj.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist > 0) {
          const desiredVx = (dx / dist) * projSpeed;
          const desiredVy = (dy / dist) * projSpeed;
          proj.vx += (desiredVx - proj.vx) * projHoming;
          proj.vy += (desiredVy - proj.vy) * projHoming;
          // Renormalizar para mantener velocidad constante
          const curSpeed = Math.sqrt(proj.vx * proj.vx + proj.vy * proj.vy);
          if (curSpeed > 0) {
            proj.vx = (proj.vx / curSpeed) * projSpeed;
            proj.vy = (proj.vy / curSpeed) * projSpeed;
          }
        }
      }
    }

    // Mover proyectil
    proj.x += proj.vx;
    proj.y += proj.vy;
    proj.distanceTraveled += projSpeed;

    // Max distance check (usado por Nature's Apocalypse para limpiar al salir del radio)
    if (proj.maxDistance && proj.distanceTraveled >= proj.maxDistance) {
      delete state.projectiles[projId];
      continue;
    }

    // Lifetime check
    if (!proj.spawnTime) proj.spawnTime = nowMs;
    if (nowMs - proj.spawnTime > projLifetime) {
      delete state.projectiles[projId];
      continue;
    }

    // Colisión con mobs usando mobGrid
    let hit = false;

    // Proyectiles de enemigos (flechas de arquero y orbe saturno del mago) solo golpean a jugadores
    if (proj.type === 'mob_arrow' || proj.type === 'mob_saturn_orb') {
      const isSaturnOrb = proj.type === 'mob_saturn_orb';
      const fallbackDmg = isSaturnOrb ? MAGE_MOB_ORB_DAMAGE : ARCHER_MOB_ARROW_DAMAGE;
      for (const pid of playerIds) {
        const p = state.players[pid];
        if (!p || p.hp <= 0) continue;
        let isHit = false;
        if (isSaturnOrb) {
          // Hitbox ajustada al cuerpo visual del jugador y al radio real del orbe Saturno (14px)
          const clampedDx = Math.max(0, Math.abs(proj.x - (p.x + PLAYER_SIZE / 2)) - PLAYER_SIZE / 2);
          const clampedDy = Math.max(0, Math.abs(proj.y - (p.y + 5)) - 9);
          isHit = Math.hypot(clampedDx, clampedDy) < 14;
        } else {
          const pcx = p.x + PLAYER_SIZE / 2;
          const pcy = p.y + PLAYER_SIZE / 2;
          isHit = Math.hypot(proj.x - pcx, proj.y - pcy) < (PLAYER_SIZE + 4);
        }
        if (isHit) {
          const defVal = p.statsTotal?.defense || 0;
          const dmg = Math.max(1, (proj.damage || fallbackDmg) - Math.floor(defVal * 0.5));
          p.hp -= dmg;
          io.to(pid).emit('floatingText', { x: p.x, y: p.y - 10, text: `-${dmg}`, color: isSaturnOrb ? '#c084fc' : '#ef4444' });
          io.emit('playerHit', { px: proj.x, py: proj.y, type: 'projectile' });
          if (p.hp <= 0 && state.players[pid]) {
            const keepRPG = {
              level: p.level, exp: p.exp, expToNext: p.expToNext,
              gold: p.gold || 0, statsBase: { ...p.statsBase },
              characterId: p.characterId, name: p.name, charClass: p.charClass,
              color: p.color,
              skin: p.skin || p.equipment?.skin || 'default',
              equipment: { ...(p.equipment || {}) }
            };
            const s = p.score;
            delete state.players[pid];
            io.to(pid).emit('forceCloseShop');
          io.to(pid).emit('playerDied', { respawnTime: RESPAWN_TIME });
            io.emit('notification', { message: isSaturnOrb ? `🔮 Un mago esqueleto mató a ${p.name || pid.substring(0,4)}` : `🏹 Un arquero esqueleto mató a ${p.name || pid.substring(0,4)}`, type: 'error' });
            if (respawnTimers[pid]) clearTimeout(respawnTimers[pid]);
            respawnTimers[pid] = setTimeout(() => spawnPlayer(pid, s, keepRPG), RESPAWN_TIME);
          }
          delete state.projectiles[projId];
          hit = true;
          break;
        }
      }
      // También eliminarse si golpea pared (tiles check abajo aplica)
      if (hit) continue;
    }

    const nearbyMobs = mobGrid.query(proj.x, proj.y);
    for (const mob of nearbyMobs) {
      if (!mob.alive) continue;
      if (proj.type === 'mob_arrow' || proj.type === 'mob_saturn_orb') continue; // proyectiles de mobs no golpean mobs
      const mcx = mob.x + MOB_WIDTH / 2;
      const mcy = mob.y + MOB_HEIGHT / 2;
      const dx = proj.x - mcx;
      const dy = proj.y - mcy;
      const collisionRadius = (MOB_WIDTH + MOB_HEIGHT) / 4 + 4;
      if (Math.sqrt(dx * dx + dy * dy) < collisionRadius) {
        // Caso especial: flecha penetrante GOD TIER (Nature's Apocalypse)
        if (proj.type === 'god_arrow') {
          if (proj.hitMobIds && proj.hitMobIds.has(mob.id)) continue;
          if (proj.waveHitMobs && proj.waveHitMobs.has(mob.id)) continue;

          if (!proj.hitMobIds) proj.hitMobIds = new Set();
          proj.hitMobIds.add(mob.id);
          if (proj.waveHitMobs) proj.waveHitMobs.add(mob.id);

          applyDamageToMob(mob, proj.damage, proj.ownerId, { now: nowMs });
          io.to(proj.ownerId).emit('playerHit', { px: proj.x, py: proj.y, type: 'projectile' });

          proj.pierceLeft = (proj.pierceLeft ?? 1) - 1;
          if (proj.pierceLeft <= 0) {
            delete state.projectiles[projId];
            hit = true;
            break;
          }
          continue;
        }

        // Aplicar daño con la misma fórmula del melee (respetando vulnerabilidad x2 si está congelado)
        let dmg = Math.max(1, proj.damage - Math.floor(mob.defense * 0.5));
        if (mob.frozenUntil && nowMs < mob.frozenUntil) dmg *= 2;
        mob.hp -= dmg;
        
        const shooterPlayer = state.players[proj.ownerId];
        const shooterOrb = shooterPlayer?.equipment?.orb;
        const upgrades = shooterOrb?.orbUpgrades || [];

        if (upgrades.includes('skill_slow_2')) {
          mob.slowedUntil = Date.now() + 3000;
        } else if (upgrades.includes('skill_slow')) {
          mob.slowedUntil = Date.now() + 2000;
        }

        if (upgrades.includes('skill_burn')) {
          mob.burningUntil = Date.now() + FIRE_BURN_DURATION;
          let burnMult = upgrades.includes('skill_burn_2') ? 1.5 : 1;
          mob.burnDamage = proj.burnDamage || Math.floor(shooterPlayer.statsTotal.attack * FIRE_BURN_DPS * burnMult);
          mob.burnKillerId = proj.ownerId;
          mob.lastBurnTick = null;
        }

        if (upgrades.includes('skill_deathray')) {
          if (Math.random() < 0.03) {
            mob.hp = 0;
            io.to(proj.ownerId).emit('floatingText', { x: mob.x, y: mob.y, text: '☠️ DEATHRAY', color: '#a855f7' });
          }
        }

        if (upgrades.includes('skill_chain') || upgrades.includes('skill_chain_2')) {
          let maxChains = upgrades.includes('skill_chain_2') ? 3 : 2;
          let chained = 0;
          for (const cmob of state.mobs) {
            if (chained >= maxChains) break;
            if (!cmob.alive || cmob.id === mob.id) continue;
            const cdx = cmob.x - mob.x;
            const cdy = cmob.y - mob.y;
            if (Math.sqrt(cdx * cdx + cdy * cdy) <= ORB_CHAIN_RADIUS) {
              let chainDmg = Math.max(1, Math.floor(dmg * 0.6) - Math.floor((cmob.defense || 0) * 0.5));
              if (cmob.frozenUntil && nowMs < cmob.frozenUntil) chainDmg *= 2;
              cmob.hp -= chainDmg;
              if (cmob.hp <= 0) killMob(cmob, proj.ownerId);
              chained++;
              
              cmob.chainLightningFrom = { x: mob.x + MOB_WIDTH / 2, y: mob.y + MOB_HEIGHT / 2 };
              cmob.chainLightningUntil = Date.now() + LIGHTNING_DURATION;
            }
          }
        }

        if (upgrades.includes('skill_net') || upgrades.includes('skill_net_2')) {
          if (!shooterPlayer.archerHitCount) shooterPlayer.archerHitCount = 0;
          shooterPlayer.archerHitCount++;
          if (shooterPlayer.archerHitCount % 6 === 0) {
            const rootDur = upgrades.includes('skill_net_2') ? ORB_NET_ROOT_DURATION + 500 : ORB_NET_ROOT_DURATION;
            mob.rootedUntil = Date.now() + rootDur;
            io.to(proj.ownerId).emit('floatingText', { x: mob.x, y: mob.y, text: '🕸️ ROOTED', color: '#22c55e' });
            const netProjId = 'proj_' + nextProjectileId++;
            state.projectiles[netProjId] = {
              id: netProjId, type: 'net', ownerId: proj.ownerId,
              startX: shooterPlayer.x + PLAYER_SIZE / 2, startY: shooterPlayer.y + PLAYER_SIZE / 2,
              targetX: mob.x + MOB_WIDTH / 2,
              targetY: mob.y + MOB_HEIGHT / 2,
              spawnTime: Date.now(), duration: 500
            };
          }
        }

        // Actualizar target lock del mob hacia el shooter (igual que el melee)
        if (shooterPlayer) {
          mob.targetId = proj.ownerId;
          mob.lastDamagedBy = proj.ownerId;
        }

        // Muerte del mob por proyectil
        if (mob.hp <= 0 && mob.alive) {
          killMob(mob, proj.ownerId);
        }

        // Emitir feedback visual al owner del proyectil (flecha / orbe)
        io.to(proj.ownerId).emit('playerHit', { px: proj.x, py: proj.y, type: 'projectile' });

        delete state.projectiles[projId];
        hit = true;
        break;
      }
    }
    if (hit) continue;

    // Colisión con jugadores (PvP) — no aplica para mob_arrow ni mob_saturn_orb (ya procesado arriba)
    if (proj.type !== 'mob_arrow' && proj.type !== 'mob_saturn_orb') for (const pid of playerIds) {
      if (pid === proj.ownerId) continue;
      const p = state.players[pid];
      if (!p || p.hp <= 0) continue;
      
      const pcx = p.x + PLAYER_SIZE / 2;
      const pcy = p.y + PLAYER_SIZE / 2;
      const dx = proj.x - pcx;
      const dy = proj.y - pcy;
      const collisionRadius = PLAYER_SIZE / 2 + 4;
      
      if (Math.sqrt(dx * dx + dy * dy) < collisionRadius) {
        if (proj.type === 'god_arrow') {
          if (proj.hitMobIds && proj.hitMobIds.has(pid)) continue;
          if (proj.waveHitMobs && proj.waveHitMobs.has(pid)) continue;

          if (!proj.hitMobIds) proj.hitMobIds = new Set();
          proj.hitMobIds.add(pid);
          if (proj.waveHitMobs) proj.waveHitMobs.add(pid);

          applyDamageToPlayer(p, proj.damage, proj.ownerId, { now: nowMs });
          io.to(proj.ownerId).emit('playerHit', { px: proj.x, py: proj.y, type: 'projectile' });

          proj.pierceLeft = (proj.pierceLeft ?? 1) - 1;
          if (proj.pierceLeft <= 0) {
            delete state.projectiles[projId];
            hit = true;
            break;
          }
          continue;
        }

        let dmg = Math.max(1, proj.damage - Math.floor(p.statsTotal.defense * 0.5));
        if (p.frozenUntil && nowMs < p.frozenUntil) dmg *= 2;
        p.hp -= dmg;
        
        io.to(proj.ownerId).emit('playerHit', { px: proj.x, py: proj.y, type: 'projectile' });
        
        if (p.hp <= 0) {
          killPlayerByPlayer(p.id, proj.ownerId);
        }
        
        delete state.projectiles[projId];
        hit = true;
        break;
      }
    }
    if (hit) continue;

    // Colisión con paredes (tiles no caminables)
    const tileCol = Math.floor(proj.x / TILE_SIZE);
    const tileRow = Math.floor(proj.y / TILE_SIZE);
    if (tileRow >= 0 && tileRow < ROWS && tileCol >= 0 && tileCol < COLS) {
      const tile = worldMap[tileRow][tileCol];
      if (tile === 0 || tile === 3 || tile === 5) {
        delete state.projectiles[projId];
      }
    }
  }

  // --- Fase PuddlesUpdate ---
  for (const pid in state.puddles) {
    const puddle = state.puddles[pid];
    
    // Verificar si algún jugador pisa el charco
    let steppedOn = false;
    for (const playerId of playerIds) {
      const p = state.players[playerId];
      if (p) {
        const dx = puddle.x - p.x;
        const dy = puddle.y - p.y;
        if ((dx * dx + dy * dy) < 400) { // Radio ~20px
          steppedOn = true;
          break;
        }
      }
    }
    
    if (steppedOn) {
      // El jugador pisó el charco, se destruye y no revive el slime
      delete state.puddles[pid];
      continue;
    }

    if (now - puddle.spawnTime > 4000) {
      // Spawnea slime en lugar del charco preservando su región y origen
      const pRegion = puddle.region || getRegionAt(puddle.x, puddle.y);
      const newSlime = spawnSlime(puddle.mobId, null, puddle.x, puddle.y, pRegion);
      if (puddle.originX !== undefined) newSlime.originX = puddle.originX;
      if (puddle.originY !== undefined) newSlime.originY = puddle.originY;
      
      const idx = state.mobs.findIndex(m => m.id === puddle.mobId);
      if (idx !== -1) {
        state.mobs[idx] = newSlime;
      } else {
        state.mobs.push(newSlime);
      }
      
      delete state.puddles[pid];
    }
  }

  // --- FOV (Field of View) Culling Espacial ---
  // Tamaño máximo de la pantalla + margen. 1200px es suficiente para resoluciones anchas.
  const VIEW_DIST = 1200;

  const VIEW_DIST_SQ = VIEW_DIST * VIEW_DIST;

  for (const pid of playerIds) {
    const p = state.players[pid];
    if (!p) continue;
    if (p._prevHp !== undefined && p.hp < p._prevHp) {
      io.to(pid).emit('forceCloseShop');
    }
    p._prevHp = p.hp;

    // Filtrar mobs visibles y aplicar Delta Compression
    const localMobs = [];
    for (let i = 0; i < state.mobs.length; i++) {
      const m = state.mobs[i];
      if (!m.alive) continue;
      const dx = m.x - p.x;
      const dy = m.y - p.y;
      if ((dx * dx + dy * dy) < VIEW_DIST_SQ) {
        localMobs.push({
          id: m.id,
          alive: true,
          type: m.type,
          x: Math.round(m.x),
          y: Math.round(m.y),
          direction: m.direction,
          frame: m.frame,
          moving: !!m.moving,
          isChasing: m.state === 'chase',
          isShooting: !!m.isShooting,
          hp: m.hp,
          maxHp: m.maxHp,
          isElite: m.isElite,
          level: m.level,
          chainLightningUntil: m.chainLightningUntil,
          chainLightningFrom: m.chainLightningFrom,
          frozenUntil: m.frozenUntil,
          stunnedUntil: m.stunnedUntil,
          burnUntil: m.burnUntil,
          rootedUntil: m.rootedUntil
        });
      }
    }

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
            characterId: op.characterId,
            name: op.name,
            charClass: op.charClass,
            skin: op.skin || op.equipment?.skin || 'default',
            skinColor: op.skinColor !== undefined ? op.skinColor : (op.equipment?.skinColor ?? 0),
            clothesColor: op.clothesColor !== undefined ? op.clothesColor : (op.equipment?.clothesColor ?? 0),
            x: op.x,
            y: op.y,
            hp: op.hp,
            maxHp: op.statsTotal?.maxHp || 100,
            level: op.level,
            color: op.color,
            direction: op.direction,
            frame: op.frame,
            isSprinting: !!op.isSprinting,
            stamina: Math.round(op.stamina ?? 100),
            maxStamina: op.maxStamina ?? 100,
            hasWeapon: !!(op.equipment && op.equipment.weapon),
            isBow: !!(op.equipment?.weapon && (op.equipment.weapon.type === 'bow' || op.equipment.weapon.id?.startsWith('bow') || (op.equipment.weapon.name && op.equipment.weapon.name.toLowerCase().includes('arco')))),
            isStaff: !!(op.equipment?.weapon && (op.equipment.weapon.type === 'staff' || op.equipment.weapon.id?.startsWith('staff') || (op.equipment.weapon.name && (op.equipment.weapon.name.toLowerCase().includes('báculo') || op.equipment.weapon.name.toLowerCase().includes('bastón') || op.equipment.weapon.name.toLowerCase().includes('cetro') || op.equipment.weapon.name.toLowerCase().includes('vara'))))),
            orbColor: op.equipment?.orb?.color || null,
            hasHelmet: !!(op.equipment && op.equipment.helmet),
            hasChestplate: !!(op.equipment && op.equipment.chestplate),
          };
        }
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

    // Filtrar charcos (puddles) visibles
    const localPuddles = {};
    for (const pudId in state.puddles) {
      const puddle = state.puddles[pudId];
      const dx = puddle.x - p.x;
      const dy = puddle.y - p.y;
      if ((dx * dx + dy * dy) < VIEW_DIST_SQ) {
        localPuddles[pudId] = puddle;
      }
    }

    // Filtrar proyectiles visibles
    const localProjectiles = {};
    for (const projId in state.projectiles) {
      const proj = state.projectiles[projId];
      const dx = proj.x - p.x;
      const dy = proj.y - p.y;
      if ((dx * dx + dy * dy) < VIEW_DIST_SQ) {
        localProjectiles[projId] = proj;
      }
    }

    const localState = {
      players: localPlayers,
      mobs: localMobs,
      droppedItems: localDrops,
      puddles: localPuddles,
      projectiles: localProjectiles,
      chat: state.chat,
      debug: {
        tickMs: lastServerTickMs,
        totalMobs: state.mobs.filter(m => m.alive).length,
        visibleMobs: localMobs.length
      }
    };

    const payload = JSON.stringify(localState);
    profiler.NetworkBytes.sum += payload.length;
    profiler.NetworkBytes.max = Math.max(profiler.NetworkBytes.max, payload.length);
    profiler.NetworkBytes.count++;

    io.to(pid).emit('world', localState);
  }

  phaseEnd = performance.now();
  profiler.VisibilityNetwork.sum += (phaseEnd - phaseStart);
  profiler.VisibilityNetwork.max = Math.max(profiler.VisibilityNetwork.max, phaseEnd - phaseStart);
  profiler.VisibilityNetwork.count++;

  const totalTime = performance.now() - tickStart;
  lastServerTickMs = totalTime;
  profiler.TotalTick.sum += totalTime;
  profiler.TotalTick.max = Math.max(profiler.TotalTick.max, totalTime);
  profiler.TotalTick.count++;
  if (totalTime > 40) {
    console.warn(`[WARNING] TICK LAG SPIKE: ${totalTime.toFixed(2)}ms`);
  }
}, 50);

// ==========================================
// TEST UNITARIOS DE CRAFTING v1.0
// ==========================================
function runCraftingTests() {
  console.log("=== INICIANDO TESTS DE CRAFTING v1.0 ===");
  
  // Test 1: Esencias Comunes escalan rareza correctamente (Verificar tabla)
  let legendaryCount = 0;
  for (let i = 0; i < 10000; i++) {
    // 8 esencias comunes tienen 15% de legendario
    const testItem = generateProceduralItem(null, 'weapon', null, 0); // No probaremos la tabla completa aquí porque la rareza forzada ocurre en el socket.
  }
  
  // Test 2: Esencias Superiores retienen el mejor stat
  const testAmulet = generateProceduralItem(null, 'amulet', 'rare', 8);
  console.log("TEST Esencias Superiores (Amulet Raro, 8 esencias):", testAmulet.stats);
  let maxHit = false;
  for (const [stat, val] of Object.entries(testAmulet.stats)) {
    const range = SPECIAL_STATS_RANGES[stat] ? SPECIAL_STATS_RANGES[stat]['rare'] : RARITIES['rare'].range;
    let max = range[1];
    if (stat === 'speed' || stat === 'regen') max = max;
    else if (stat === 'critChance' || stat === 'critDamage' || stat === 'penetration') max = max / 100;
    
    if (val >= max) maxHit = true;
  }
  console.log("¿Alcanzó el máximo en algún stat con 8 tiradas?", maxHit ? "SÍ" : "NO");

  // Test 3: Upgrade de items conserva el tipo
  const upgradeTest = generateProceduralItem(null, 'ring', 'magic', 0);
  console.assert(upgradeTest.type === 'ring', "FALLO: El upgrade no conservó el tipo ring.");

  console.log("=== TESTS DE CRAFTING v1.0 FINALIZADOS ===");
}

if (require.main === module) {
  runCraftingTests();

  const PORT = process.env.PORT || 3000;
  server.listen(PORT, () => {
    console.log(`Servidor escuchando en el puerto ${PORT}`);
  });
}

module.exports = {
  generateIsland,
  getRegionAt,
  getRegionStats,
  getRegionLevelRange,
  applyMobScaling,
  spawnSlime,
  spawnGhost,
  spawnSkeleton,
  spawnArcherSkeleton,
  spawnMageSkeleton,
  spawnGolem,
  killMob,
  dropPuddle,
  getLocalSpawnPoint,
  ensureMobOnLand,
  getValidSpawnPoint,
  updatePlayerLevelBounds,
  validateShopAccess,
  handleBuyItem,
  handleSellItem,
  handleSellAll,
  getItemSellPrice,
  SHOP_ITEMS,
  getWorldSnapshot: () => ({
    worldMap,
    regionMap,
    state,
    respawnQueue,
    COLS,
    ROWS,
    WORLD_WIDTH,
    WORLD_HEIGHT,
    TILE_SIZE
  })
};
