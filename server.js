const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// Servir archivos estáticos del cliente
app.use(express.static('public'));

// Estado global del mundo
const state = {
  players: {},
  bullets: []
};

// Constantes del juego
const WORLD_WIDTH = 800;
const WORLD_HEIGHT = 600;
const PLAYER_SIZE = 20;
const PLAYER_SPEED = 4;
const BULLET_RADIUS = 5;
const BULLET_SPEED = 6;

// Función para asignar color aleatorio a cada jugador
function getRandomColor() {
  const letters = '0123456789ABCDEF';
  let color = '#';
  for (let i = 0; i < 6; i++) {
    color += letters[Math.floor(Math.random() * 16)];
  }
  return color;
}

// Manejo de conexiones
io.on('connection', (socket) => {
  console.log(`Jugador conectado: ${socket.id}`);

  // Inicializar jugador nuevo
  state.players[socket.id] = {
    x: Math.random() * (WORLD_WIDTH - PLAYER_SIZE),
    y: Math.random() * (WORLD_HEIGHT - PLAYER_SIZE),
    color: getRandomColor(),
    inputs: { up: false, down: false, left: false, right: false }
  };

  // Emitirle su ID único
  socket.emit('yourId', socket.id);

  // Actualizar las teclas presionadas
  socket.on('input', (inputs) => {
    if (state.players[socket.id]) {
      state.players[socket.id].inputs = inputs;
    }
  });

  // Procesar disparo
  socket.on('shoot', (angle) => {
    const player = state.players[socket.id];
    if (player) {
      state.bullets.push({
        x: player.x + PLAYER_SIZE / 2,
        y: player.y + PLAYER_SIZE / 2,
        vx: Math.cos(angle) * BULLET_SPEED,
        vy: Math.sin(angle) * BULLET_SPEED,
        ownerId: socket.id
      });
    }
  });

  // Limpiar al desconectar
  socket.on('disconnect', () => {
    console.log(`Jugador desconectado: ${socket.id}`);
    delete state.players[socket.id];
  });
});

// Bucle principal del servidor (Tick Rate: 20 por segundo / cada 50ms)
setInterval(() => {
  // 1. Mover jugadores
  for (const id in state.players) {
    const player = state.players[id];
    if (player.inputs.up) player.y -= PLAYER_SPEED;
    if (player.inputs.down) player.y += PLAYER_SPEED;
    if (player.inputs.left) player.x -= PLAYER_SPEED;
    if (player.inputs.right) player.x += PLAYER_SPEED;

    // Limitar posición dentro del mundo
    player.x = Math.max(0, Math.min(WORLD_WIDTH - PLAYER_SIZE, player.x));
    player.y = Math.max(0, Math.min(WORLD_HEIGHT - PLAYER_SIZE, player.y));
  }

  // 2. Mover balas y verificar colisiones
  for (let i = state.bullets.length - 1; i >= 0; i--) {
    const bullet = state.bullets[i];
    bullet.x += bullet.vx;
    bullet.y += bullet.vy;

    // Destruir bala si sale de la pantalla
    if (bullet.x < 0 || bullet.x > WORLD_WIDTH || bullet.y < 0 || bullet.y > WORLD_HEIGHT) {
      state.bullets.splice(i, 1);
      continue;
    }

    // Colisión de bala contra jugadores
    let hit = false;
    for (const id in state.players) {
      if (id === bullet.ownerId) continue; // Una bala no puede dañar a quien la disparó
      
      const player = state.players[id];
      // Verificación simple de AABB vs Centro del círculo
      if (
        bullet.x > player.x && bullet.x < player.x + PLAYER_SIZE &&
        bullet.y > player.y && bullet.y < player.y + PLAYER_SIZE
      ) {
        // Impacto confirmado: reaparecer al jugador y destruir la bala
        player.x = Math.random() * (WORLD_WIDTH - PLAYER_SIZE);
        player.y = Math.random() * (WORLD_HEIGHT - PLAYER_SIZE);
        hit = true;
        break;
      }
    }

    if (hit) {
      state.bullets.splice(i, 1);
    }
  }

  // 3. Emitir el estado actualizado a todos los clientes
  io.emit('world', state);
}, 50);

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Servidor escuchando en el puerto ${PORT}`);
});
