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

// Servir archivos estáticos del cliente compilado (React)
app.use(express.static(path.join(__dirname, 'client/dist')));

// Estado global del mundo
const state = {
  players: {},
};

const WORLD_WIDTH = 800;
const WORLD_HEIGHT = 600;
const PLAYER_SIZE = 20;
const PLAYER_SPEED = 4.5;
const KNOCKBACK_FORCE = 15;
const RESPAWN_TIME = 3000;

const respawnTimers = {};

function getRandomColor() {
  const letters = '0123456789ABCDEF';
  let color = '#';
  for (let i = 0; i < 6; i++) {
    color += letters[Math.floor(Math.random() * 16)];
  }
  return color;
}

// Tirar N dados de D caras
function rollDice(n, d) {
  let total = 0;
  for (let i = 0; i < n; i++) {
    total += Math.floor(Math.random() * d) + 1;
  }
  return total;
}

function spawnPlayer(socketId, initialScore = 0) {
  const maxHp = rollDice(2, 10) + 10;
  state.players[socketId] = {
    id: socketId,
    x: Math.random() * (WORLD_WIDTH - PLAYER_SIZE),
    y: Math.random() * (WORLD_HEIGHT - PLAYER_SIZE),
    color: state.players[socketId]?.color || getRandomColor(),
    inputs: { x: 0, y: 0 },
    hp: maxHp,
    maxHp: maxHp,
    score: state.players[socketId]?.score || initialScore
  };
}

io.on('connection', (socket) => {
  spawnPlayer(socket.id);
  socket.emit('yourId', socket.id);

  // Manejo de inputs (ahora es analógico {x, y})
  socket.on('input', (inputs) => {
    if (state.players[socket.id]) {
      state.players[socket.id].inputs = inputs;
    }
  });

  // Ping visual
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
    
    // Movimiento directo (instantáneo)
    player.x += player.inputs.x * PLAYER_SPEED;
    player.y += player.inputs.y * PLAYER_SPEED;

    // Límites de mapa
    player.x = Math.max(0, Math.min(WORLD_WIDTH - PLAYER_SIZE, player.x));
    player.y = Math.max(0, Math.min(WORLD_HEIGHT - PLAYER_SIZE, player.y));
  }

  // Fase 2: Colisiones (Combate Melee)
  for (let i = 0; i < playerIds.length; i++) {
    for (let j = i + 1; j < playerIds.length; j++) {
      const p1 = state.players[playerIds[i]];
      const p2 = state.players[playerIds[j]];

      if (!p1 || !p2) continue;

      // Cajas de colisión simples (AABB expandido o usando centros)
      const c1 = { x: p1.x + PLAYER_SIZE / 2, y: p1.y + PLAYER_SIZE / 2 };
      const c2 = { x: p2.x + PLAYER_SIZE / 2, y: p2.y + PLAYER_SIZE / 2 };

      const dx = c2.x - c1.x;
      const dy = c2.y - c1.y;
      const distance = Math.sqrt(dx * dx + dy * dy);

      // Si colisionan (la distancia es menor que el tamaño del jugador)
      if (distance < PLAYER_SIZE) {
        // Calcular dirección de empuje
        const nx = distance === 0 ? 1 : dx / distance;
        const ny = distance === 0 ? 0 : dy / distance;

        // Aplicar Knockback posicional (instantáneo)
        p1.x -= nx * KNOCKBACK_FORCE;
        p1.y -= ny * KNOCKBACK_FORCE;
        p2.x += nx * KNOCKBACK_FORCE;
        p2.y += ny * KNOCKBACK_FORCE;

        // Daño 1d4
        const damage1 = rollDice(1, 4);
        const damage2 = rollDice(1, 4);
        
        p1.hp -= damage2;
        p2.hp -= damage1;

        // Check muertes
        if (p1.hp <= 0) {
          p2.score += 1;
          const s = p1.score;
          delete state.players[p1.id];
          io.to(p1.id).emit('playerDied', { respawnTime: RESPAWN_TIME });
          if (respawnTimers[p1.id]) clearTimeout(respawnTimers[p1.id]);
          respawnTimers[p1.id] = setTimeout(() => spawnPlayer(p1.id, s), RESPAWN_TIME);
        }
        if (p2.hp <= 0) {
          p1.score += 1;
          const s = p2.score;
          delete state.players[p2.id];
          io.to(p2.id).emit('playerDied', { respawnTime: RESPAWN_TIME });
          if (respawnTimers[p2.id]) clearTimeout(respawnTimers[p2.id]);
          respawnTimers[p2.id] = setTimeout(() => spawnPlayer(p2.id, s), RESPAWN_TIME);
        }
        
        // Emitir evento visual de golpe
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
