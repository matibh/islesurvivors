import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';

export default function App() {
  const canvasRef = useRef(null);
  const [isConnected, setIsConnected] = useState(false);
  const [ping, setPing] = useState(0);

  useEffect(() => {
    const socket = io(window.location.hostname === 'localhost' ? 'http://localhost:3000' : '/');

    let myId = null;
    let serverWorld = { players: {} };
    // Mantenemos una versión local interpolada para suavizar 20 FPS a 60 FPS
    let renderPlayers = {}; 
    let inputs = { x: 0, y: 0 }; // Vector normalizado de input

    let targetPos = null; // Para control táctil

    socket.on('connect', () => setIsConnected(true));
    socket.on('disconnect', () => setIsConnected(false));

    socket.on('yourId', (id) => {
      myId = id;
    });

    socket.on('world', (world) => {
      serverWorld = world;
    });

    let deadUntil = 0;
    socket.on('playerDied', (data) => {
      deadUntil = Date.now() + data.respawnTime;
    });

    // --- Lógica de Ping Simple ---
    const pingInterval = setInterval(() => {
      socket.emit('ping', Date.now());
    }, 1000);

    socket.on('pong', (timestamp) => {
      setPing(Date.now() - timestamp);
    });
    // ----------------------------

    // --- Efectos Visuales (Partículas de Golpe) ---
    let hits = [];
    socket.on('playerHit', (hit) => {
      // Guardamos la posición y un timestamp de creación para la animación
      hits.push({ ...hit, time: Date.now() });
    });

    // --- Controles de Teclado (PC) ---
    const keys = { w: false, a: false, s: false, d: false, ArrowUp: false, ArrowDown: false, ArrowLeft: false, ArrowRight: false };

    const updateInputsFromKeys = () => {
      targetPos = null; // Si se usa teclado, cancelar touch target
      let x = 0;
      let y = 0;
      if (keys.w || keys.ArrowUp) y -= 1;
      if (keys.s || keys.ArrowDown) y += 1;
      if (keys.a || keys.ArrowLeft) x -= 1;
      if (keys.d || keys.ArrowRight) x += 1;

      // Normalizar
      if (x !== 0 || y !== 0) {
        const mag = Math.sqrt(x*x + y*y);
        inputs.x = x / mag;
        inputs.y = y / mag;
      } else {
        inputs.x = 0;
        inputs.y = 0;
      }
      socket.emit('input', inputs);
    };

    const handleKey = (e, isDown) => {
      if (keys.hasOwnProperty(e.key)) {
        keys[e.key] = isDown;
        updateInputsFromKeys();
      }
    };

    const onKeyDown = (e) => handleKey(e, true);
    const onKeyUp = (e) => handleKey(e, false);

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    // --- Controles Táctiles (Móviles/Mouse Click) ---
    const updateTargetInput = () => {
      if (!targetPos || !myId || !serverWorld.players[myId]) {
        if (targetPos) { // Si soltaron el dedo
          inputs.x = 0;
          inputs.y = 0;
          socket.emit('input', inputs);
          targetPos = null;
        }
        return;
      }

      const player = serverWorld.players[myId];
      // Usar posición central del jugador
      const px = player.x + 10;
      const py = player.y + 10;

      const dx = targetPos.x - px;
      const dy = targetPos.y - py;
      const dist = Math.sqrt(dx*dx + dy*dy);

      if (dist > 5) {
        inputs.x = dx / dist;
        inputs.y = dy / dist;
      } else {
        inputs.x = 0;
        inputs.y = 0;
      }
      socket.emit('input', inputs);
    };

    const handlePointer = (e) => {
      if (!canvasRef.current) return;
      const rect = canvasRef.current.getBoundingClientRect();
      const scaleX = canvasRef.current.width / rect.width;
      const scaleY = canvasRef.current.height / rect.height;

      targetPos = {
        x: (e.clientX - rect.left) * scaleX,
        y: (e.clientY - rect.top) * scaleY
      };
      updateTargetInput();
    };

    const handlePointerUp = () => {
      targetPos = null;
      inputs.x = 0;
      inputs.y = 0;
      socket.emit('input', inputs);
    };

    const handlePointerMove = (e) => {
      if (targetPos) handlePointer(e);
    };

    const canvas = canvasRef.current;
    if (canvas) {
      canvas.addEventListener('pointerdown', handlePointer);
      canvas.addEventListener('pointermove', handlePointerMove);
      canvas.addEventListener('pointerup', handlePointerUp);
      canvas.addEventListener('pointerleave', handlePointerUp);
    }

    // --- Bucle de Renderizado Principal (60 FPS) ---
    let animationFrameId;

    const render = () => {
      if (!canvasRef.current) return;
      const ctx = canvasRef.current.getContext('2d');
      ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);

      // Dibujar fondo tropical simple
      ctx.fillStyle = '#f4e4b5'; // Arena
      ctx.fillRect(0, 0, canvasRef.current.width, canvasRef.current.height);
      ctx.strokeStyle = '#4da3ff'; // Borde mar
      ctx.lineWidth = 15;
      ctx.strokeRect(0, 0, canvasRef.current.width, canvasRef.current.height);

      // Actualizar target si estamos manteniendo pulsado
      if (targetPos) {
        updateTargetInput();
      }

      // Interpolación (Lerp visual pasivo sin predicción local de colisiones)
      const lerpFactor = 0.3;

      for (const id in serverWorld.players) {
        const sPlayer = serverWorld.players[id];
        
        // Inicializar render local si no existe
        if (!renderPlayers[id]) {
          renderPlayers[id] = { x: sPlayer.x, y: sPlayer.y };
        }

        const rPlayer = renderPlayers[id];

        // Mover posición visual hacia posición real (Lerp)
        rPlayer.x += (sPlayer.x - rPlayer.x) * lerpFactor;
        rPlayer.y += (sPlayer.y - rPlayer.y) * lerpFactor;

        // Dibujar jugador
        ctx.fillStyle = sPlayer.color;
        ctx.beginPath();
        ctx.roundRect(rPlayer.x, rPlayer.y, 20, 20, 5);
        ctx.fill();

        ctx.strokeStyle = '#000';
        ctx.lineWidth = 2;
        ctx.stroke();

        // Identificador "Tú"
        if (id === myId) {
          ctx.fillStyle = '#333';
          ctx.font = 'bold 12px Arial';
          ctx.textAlign = 'center';
          ctx.fillText('Tú', rPlayer.x + 10, rPlayer.y - 12);
        }

        // Barra de Vida
        const hpPercent = Math.max(0, sPlayer.hp / sPlayer.maxHp);
        ctx.fillStyle = '#ff0000';
        ctx.fillRect(rPlayer.x, rPlayer.y - 8, 20, 4);
        ctx.fillStyle = '#00ff00';
        ctx.fillRect(rPlayer.x, rPlayer.y - 8, 20 * hpPercent, 4);
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 1;
        ctx.strokeRect(rPlayer.x, rPlayer.y - 8, 20, 4);
      }

      // Dibujar efectos de golpes
      const now = Date.now();
      for (let i = hits.length - 1; i >= 0; i--) {
        const hit = hits[i];
        const age = now - hit.time;
        if (age > 200) {
          hits.splice(i, 1); // Remover después de 200ms
        } else {
          // Destello rojo
          const radius = 10 + (age / 200) * 15;
          ctx.beginPath();
          ctx.arc(hit.px, hit.py, radius, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(255, 0, 0, ${1 - age / 200})`;
          ctx.fill();
          
          ctx.font = 'bold 16px Arial';
          ctx.fillStyle = `rgba(255, 255, 255, ${1 - age / 200})`;
          ctx.textAlign = 'center';
          ctx.fillText('BAM!', hit.px, hit.py - age/10);
        }
      }

      // Limpiar jugadores desconectados
      for (const id in renderPlayers) {
        if (!serverWorld.players[id]) {
          delete renderPlayers[id];
        }
      }

      // Dibujar overlay de muerte
      if (Date.now() < deadUntil) {
        const remaining = ((deadUntil - Date.now()) / 1000).toFixed(1);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.75)';
        ctx.fillRect(0, 0, canvasRef.current.width, canvasRef.current.height);

        ctx.fillStyle = '#ff3333';
        ctx.font = 'bold 48px Arial';
        ctx.textAlign = 'center';
        ctx.shadowColor = 'black';
        ctx.shadowBlur = 10;
        ctx.fillText('¡ESTÁS MUERTO!', canvasRef.current.width / 2, canvasRef.current.height / 2 - 20);

        ctx.fillStyle = '#ffffff';
        ctx.font = '24px Arial';
        ctx.shadowBlur = 0;
        ctx.fillText(`Reapareciendo en ${remaining}s...`, canvasRef.current.width / 2, canvasRef.current.height / 2 + 30);
      }

      animationFrameId = requestAnimationFrame(render);
    };

    render();

    return () => {
      socket.disconnect();
      clearInterval(pingInterval);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      if (canvas) {
        canvas.removeEventListener('pointerdown', handlePointer);
        canvas.removeEventListener('pointermove', handlePointerMove);
        canvas.removeEventListener('pointerup', handlePointerUp);
        canvas.removeEventListener('pointerleave', handlePointerUp);
      }
      cancelAnimationFrame(animationFrameId);
    };
  }, []);

  const getPingColor = () => {
    if (ping < 100) return '#4ade80'; // Verde
    if (ping < 200) return '#facc15'; // Amarillo
    return '#ef4444'; // Rojo
  };

  return (
    <div className="container">
      <div className="header">
        <h2>IsleSurvivors Melee Update</h2>
        <div className="info-bar">
          <p>Estado: {isConnected ? '🟢' : '🔴'}</p>
          <p style={{ color: getPingColor(), fontWeight: 'bold' }}>Ping: {ping} ms</p>
        </div>
      </div>
      <canvas 
        ref={canvasRef} 
        width="800" 
        height="600"
        style={{ touchAction: 'none' }}
      ></canvas>
      <div className="instructions">
        <p><b>PC:</b> Usa WASD. <b>Móvil:</b> Toca y arrastra.</p>
        <p>¡Choca contra otros para atacar!</p>
      </div>
    </div>
  );
}
