import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';

export default function App() {
  const canvasRef = useRef(null);
  const [isConnected, setIsConnected] = useState(false);

  useEffect(() => {
    // Conectar al backend (Socket.io). 
    // En desarrollo conecta al puerto 3000 (Node), en producción al mismo host.
    const socket = io(window.location.hostname === 'localhost' ? 'http://localhost:3000' : '/');

    let myId = null;
    let world = { players: {}, bullets: [] };
    const inputs = { up: false, down: false, left: false, right: false };

    socket.on('connect', () => setIsConnected(true));
    socket.on('disconnect', () => setIsConnected(false));

    socket.on('yourId', (id) => {
      myId = id;
    });

    socket.on('world', (serverWorld) => {
      world = serverWorld;
      draw();
    });

    const handleKey = (e, isDown) => {
      let changed = false;
      if (['w', 'W', 'ArrowUp'].includes(e.key)) { inputs.up = isDown; changed = true; }
      if (['s', 'S', 'ArrowDown'].includes(e.key)) { inputs.down = isDown; changed = true; }
      if (['a', 'A', 'ArrowLeft'].includes(e.key)) { inputs.left = isDown; changed = true; }
      if (['d', 'D', 'ArrowRight'].includes(e.key)) { inputs.right = isDown; changed = true; }

      if (changed) {
        socket.emit('input', inputs);
      }
    };

    const onKeyDown = (e) => handleKey(e, true);
    const onKeyUp = (e) => handleKey(e, false);

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    const onMouseDown = (e) => {
      if (e.button === 0 && myId && world.players[myId] && canvasRef.current) {
        const canvas = canvasRef.current;
        const rect = canvas.getBoundingClientRect();
        const mouseX = e.clientX - rect.left;
        const mouseY = e.clientY - rect.top;

        const player = world.players[myId];
        const playerCenterX = player.x + 10;
        const playerCenterY = player.y + 10;

        const angle = Math.atan2(mouseY - playerCenterY, mouseX - playerCenterX);
        socket.emit('shoot', angle);
      }
    };

    const canvas = canvasRef.current;
    if (canvas) {
      canvas.addEventListener('mousedown', onMouseDown);
    }

    const draw = () => {
      if (!canvasRef.current) return;
      const ctx = canvasRef.current.getContext('2d');
      ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);

      for (const id in world.players) {
        const player = world.players[id];
        ctx.fillStyle = player.color;
        ctx.fillRect(player.x, player.y, 20, 20);

        ctx.strokeStyle = '#000';
        ctx.lineWidth = 1;
        ctx.strokeRect(player.x, player.y, 20, 20);

        if (id === myId) {
          ctx.fillStyle = 'white';
          ctx.font = 'bold 12px Arial';
          ctx.textAlign = 'center';
          ctx.fillText('Tú', player.x + 10, player.y - 8);
        }
      }

      for (const bullet of world.bullets) {
        ctx.beginPath();
        ctx.arc(bullet.x, bullet.y, 5, 0, Math.PI * 2);
        ctx.fillStyle = '#ff3333';
        ctx.fill();
        ctx.closePath();
      }
    };

    return () => {
      socket.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      if (canvas) canvas.removeEventListener('mousedown', onMouseDown);
    };
  }, []);

  return (
    <>
      <h2>IsleSurvivors 2.0 (React + Vite)</h2>
      <p>Estado: {isConnected ? '🟢 Conectado' : '🔴 Desconectado'}</p>
      <canvas ref={canvasRef} width="800" height="600"></canvas>
    </>
  );
}
