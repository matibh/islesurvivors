const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
});

app.use(express.static(path.join(__dirname, 'client/dist')));

// --- GAME CONSTANTS ---
const WORLD_WIDTH = 800;
const WORLD_HEIGHT = 600;
const PLAYER_SIZE = 20;
const PLAYER_SPEED = 4.5;
const KNOCKBACK_FORCE = 15;
const RESPAWN_TIME = 3000;

const state = {
  players: {},
};

const respawnTimers = {};

// --- SHOP ITEMS ---
const SHOP_ITEMS = [
  { id: 'sword', name: 'Espada', slot: 'weapon', type: 'weapon', price: 100, stats: { attack: 8, critChance: 0.05, critDamage: 0.2 }, rarity: 1 },
  { id: 'axe', name: 'Hacha', slot: 'weapon', type: 'weapon', price: 120, stats: { attack: 12, critChance: 0.02, critDamage: 0.3 }, rarity: 1 },
  { id: 'spear', name: 'Lanza', slot: 'weapon', type: 'weapon', price: 80, stats: { attack: 5, critChance: 0.10, critDamage: 0.1 }, rarity: 1 },
  { id: 'dagger', name: 'Daga', slot: 'weapon', type: 'weapon', price: 60, stats: { attack: 3, critChance: 0.15, critDamage: 0.15 }, rarity: 1 },
  { id: 'bow', name: 'Arco Corto', slot: 'weapon', type: 'weapon', price: 90, stats: { attack: 6, critChance: 0.08, critDamage: 0.2 }, rarity: 1 },
  { id: 'leather_armor', name: 'Armadura de Cuero', slot: 'chestplate', type: 'chestplate', price: 80, stats: { defense: 3, maxHp: 10 }, rarity: 1 },
  { id: 'chainmail', name: 'Cota de Malla', slot: 'chestplate', type: 'chestplate', price: 150, stats: { defense: 6, maxHp: 20 }, rarity: 1 },
  { id: 'plate_armor', name: 'Armadura de Placas', slot: 'chestplate', type: 'chestplate', price: 250, stats: { defense: 10, maxHp: 30 }, rarity: 1 },
  { id: 'leather_helmet', name: 'Casco de Cuero', slot: 'helmet', type: 'helmet', price: 50, stats: { defense: 2 }, rarity: 1 },
  { id: 'iron_helmet', name: 'Casco de Hierro', slot: 'helmet', type: 'helmet', price: 100, stats: { defense: 4 }, rarity: 1 },
  { id: 'steel_helmet', name: 'Casco de Acero', slot: 'helmet', type: 'helmet', price: 180, stats: { defense: 7 }, rarity: 1 },
  { id: 'ring_str', name: 'Anillo de Fuerza', slot: 'ring', type: 'ring', price: 120, stats: { attack: 4 }, rarity: 1 },
  { id: 'ring_def', name: 'Anillo de Defensa', slot: 'ring', type: 'ring', price: 120, stats: { defense: 3 }, rarity: 1 },
  { id: 'ring_hp', name: 'Anillo de Vida', slot: 'ring', type: 'ring', price: 150, stats: { maxHp: 15 }, rarity: 1 },
  { id: 'ring_crit', name: 'Anillo de Crítico', slot: 'ring', type: 'ring', price: 200, stats: { critChance: 0.05, critDamage: 0.1 }, rarity: 1 },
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
  };

  for (const slot in player.equipment) {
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
    io.emit('notification', { message: `¡NIVEL UP! El jugador ${socketId.substring(0,4)} ahora es nivel ${player.level}`, type: 'success' });
  } else {
    io.to(socketId).emit('notification', { message: `+${amount} EXP`, type: 'info' });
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

  const newPlayer = {
    id: socketId,
    x: Math.random() * (WORLD_WIDTH - PLAYER_SIZE),
    y: Math.random() * (WORLD_HEIGHT - PLAYER_SIZE),
    color: state.players[socketId]?.color || getRandomColor(),
    inputs: { x: 0, y: 0 },
    score: state.players[socketId]?.score || initialScore,
    kills: state.players[socketId]?.kills || 0,
    
    level: rpgData.level,
    exp: rpgData.exp,
    expToNext: rpgData.expToNext,
    gold: rpgData.gold,
    statsBase: rpgData.statsBase,
    equipment: {
      weapon: null,
      helmet: null,
      chestplate: null,
      ring1: null,
      ring2: null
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

io.on('connection', (socket) => {
  spawnPlayer(socket.id);
  socket.emit('yourId', socket.id);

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

  socket.on('sellItem', ({ slot }) => {
    const p = state.players[socket.id];
    if (!p || !p.equipment[slot]) return;

    const item = p.equipment[slot];
    const sellPrice = Math.floor(item.price * 0.5);
    
    p.gold += sellPrice;
    p.equipment[slot] = null;
    p.statsTotal = calculateTotalStats(p);

    if (p.hp > p.statsTotal.maxHp) p.hp = p.statsTotal.maxHp;

    syncInventory(socket.id);
    socket.emit('notification', { message: `Vendiste ${item.name} por ${sellPrice}g`, type: 'info' });
  });

  socket.on('input', (inputs) => {
    if (state.players[socket.id]) {
      state.players[socket.id].inputs = inputs;
    }
  });

  socket.on('ping', (timestamp) => {
    socket.emit('pong', timestamp);
  });

  socket.on('disconnect', () => {
    delete state.players[socket.id];
    if (respawnTimers[socket.id]) {
      clearTimeout(respawnTimers[socket.id]);
      delete respawnTimers[socket.id];
    }
  });
});

setInterval(() => {
  const playerIds = Object.keys(state.players);

  // Fase 1: Movimiento
  for (let id of playerIds) {
    const player = state.players[id];
    const spd = player.statsTotal.speed || PLAYER_SPEED;
    
    player.x += player.inputs.x * spd;
    player.y += player.inputs.y * spd;

    player.x = Math.max(0, Math.min(WORLD_WIDTH - PLAYER_SIZE, player.x));
    player.y = Math.max(0, Math.min(WORLD_HEIGHT - PLAYER_SIZE, player.y));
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
          io.to(killer.id).emit('notification', { message: `¡Mataste a ${victim.id.substring(0,4)}! +${goldGained}g`, type: 'success' });
          syncInventory(killer.id);
          addExp(killer.id, expGained);

          io.emit('notification', { message: `💀 ${victim.id.substring(0,4)} murió y perdió su equipo.`, type: 'error' });
        };

        const p1Dead = p1.hp <= 0;
        const p2Dead = p2.hp <= 0;

        if (p1Dead && state.players[p1.id]) {
          handleDeath(p1, p2);
          
          const keepRPG = {
            level: p1.level, exp: p1.exp, expToNext: p1.expToNext, gold: 0, statsBase: { ...p1.statsBase }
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
            level: p2.level, exp: p2.exp, expToNext: p2.expToNext, gold: 0, statsBase: { ...p2.statsBase }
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

  io.emit('world', state);
}, 50);

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Servidor escuchando en el puerto ${PORT}`);
});
