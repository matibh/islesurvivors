const socket = io();

const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');

let myId = null;
let world = { players: {}, bullets: [] };

// Estado local de los inputs
const inputs = {
  up: false,
  down: false,
  left: false,
  right: false
};

// 1. Guardar nuestra ID de jugador
socket.on('yourId', (id) => {
  myId = id;
});

// 2. Recibir el estado autoritativo del servidor y redibujar
socket.on('world', (serverWorld) => {
  world = serverWorld;
  draw();
});

// 3. Capturar teclas y enviarlas si hay cambios
function handleKey(e, isDown) {
  let changed = false;
  if (e.key === 'w' || e.key === 'W' || e.key === 'ArrowUp') { inputs.up = isDown; changed = true; }
  if (e.key === 's' || e.key === 'S' || e.key === 'ArrowDown') { inputs.down = isDown; changed = true; }
  if (e.key === 'a' || e.key === 'A' || e.key === 'ArrowLeft') { inputs.left = isDown; changed = true; }
  if (e.key === 'd' || e.key === 'D' || e.key === 'ArrowRight') { inputs.right = isDown; changed = true; }

  if (changed) {
    socket.emit('input', inputs);
  }
}

window.addEventListener('keydown', (e) => handleKey(e, true));
window.addEventListener('keyup', (e) => handleKey(e, false));

// 4. Capturar clic para disparar y enviar ángulo al servidor
canvas.addEventListener('mousedown', (e) => {
  if (e.button === 0 && myId && world.players[myId]) {
    const rect = canvas.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;

    const player = world.players[myId];
    // Calcular el centro de nuestro jugador (20x20)
    const playerCenterX = player.x + 10;
    const playerCenterY = player.y + 10;

    // Calcular el ángulo en radianes hacia el ratón
    const angle = Math.atan2(mouseY - playerCenterY, mouseX - playerCenterX);
    socket.emit('shoot', angle);
  }
});

// 5. Función de dibujo principal
function draw() {
  // Limpiar toda la pantalla
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Dibujar a cada jugador
  for (const id in world.players) {
    const player = world.players[id];
    
    // Cuadrado del jugador
    ctx.fillStyle = player.color;
    ctx.fillRect(player.x, player.y, 20, 20);

    // Borde negro sutil para diferenciar
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 1;
    ctx.strokeRect(player.x, player.y, 20, 20);

    // Identificar a nuestro jugador local
    if (id === myId) {
      ctx.fillStyle = 'white';
      ctx.font = '12px Arial';
      ctx.textAlign = 'center';
      ctx.fillText('Tú', player.x + 10, player.y - 8);
    }
  }

  // Dibujar todas las balas
  for (const bullet of world.bullets) {
    ctx.beginPath();
    ctx.arc(bullet.x, bullet.y, 5, 0, Math.PI * 2);
    ctx.fillStyle = '#ff3333';
    ctx.fill();
    ctx.closePath();
  }
}
