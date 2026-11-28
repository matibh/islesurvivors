import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';

// --- SPRITE CACHING (Fase 2) ---
// Pre-renderizamos emojis en canvas ocultos para evitar la asfixiante rasterización de fuentes en cada frame.
const emojiCache = {};
function getEmojiSprite(emoji, size = 18) {
  if (emojiCache[emoji]) return emojiCache[emoji];
  const cvs = document.createElement('canvas');
  cvs.width = size * 2;
  cvs.height = size * 2;
  const c = cvs.getContext('2d');
  c.font = `${size}px Arial`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = 'white';
  // Dibujamos en el centro exacto del canvas offscreen
  c.fillText(emoji, size, size);
  emojiCache[emoji] = cvs;
  return cvs;
}

const SLOT_LABELS = {
  weapon: '⚔️ Arma',
  helmet: '⛑️ Casco',
  chestplate: '🛡️ Pecho',
  ring1: '💍 Anillo 1',
  ring2: '💍 Anillo 2',
  amulet: '🧿 Amuleto',
  orb: '🔮 Orbe',
};

const ITEM_EMOJIS = {
  weapon: '⚔️', chestplate: '🛡️', helmet: '🪖', ring: '💍', amulet: '🧿', orb: '🔮'
};

const RESOURCE_SELL_PRICES = { superior_essence: 300, essence: 50, ore1: 20, ore2: 15, wood: 5 };

function FloatingItemTooltip({ activeTooltip, inventory }) {
  if (!activeTooltip) return null;
  const item = activeTooltip.slot ? inventory[activeTooltip.slot] : activeTooltip.item;
  if (!item) return null;
  const { rect } = activeTooltip;
  if (!rect) return null;

  const tooltipWidth = 220;
  const padding = 10;
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;

  let left = rect.left + rect.width / 2 - tooltipWidth / 2;
  if (left < padding) left = padding;
  if (left + tooltipWidth > viewportWidth - padding) {
    left = viewportWidth - padding - tooltipWidth;
  }

  const estimatedHeight = 150;
  let top = rect.top - estimatedHeight - 8;

  // Flip below slot if too close to top of screen
  if (top < padding) {
    top = rect.bottom + 8;
  }

  if (top + estimatedHeight > viewportHeight - padding) {
    top = Math.max(padding, viewportHeight - padding - estimatedHeight);
  }

  const basePrice = item.price ?? RESOURCE_SELL_PRICES[item.id] ?? 0;
  const amount = item.amount || 1;
  const totalSell = Math.floor(basePrice * 0.5) * amount;

  return (
    <div
      className="inv-item-tooltip-floating"
      style={{
        left: `${left}px`,
        top: `${top}px`,
        width: `${tooltipWidth}px`,
      }}
    >
      <div className={`inv-item-name rarity-${item.rarityName || 'normal'}`}>{item.name}</div>
      
      {item.rarityName && (
        <div style={{fontSize: '10px', color: '#94a3b8', marginBottom: '6px', textTransform: 'uppercase', textAlign: 'center'}}>
          Rareza: {item.rarityName === 'normal' ? 'Normal' : item.rarityName === 'magic' ? 'Mágico' : item.rarityName === 'rare' ? 'Raro' : 'Legendario'}
        </div>
      )}
      
      {item.stats && (
        <div className="inv-item-stats">
          {Object.entries(item.stats).map(([k, v]) => (
            <span key={k} className="stat-badge">
              +{typeof v === 'number' && v < 1 ? (v * 100).toFixed(0) + '%' : v} {k}
            </span>
          ))}
        </div>
      )}
      
      {item.description && (
        <div className="item-desc" style={item.rarityName === 'legendary' ? { color: '#fbbf24', fontStyle: 'italic', textShadow: '0 0 6px rgba(251,191,36,0.4)' } : {}}>
          "{item.description}"
        </div>
      )}
      
      {totalSell > 0 && (
        <div style={{ marginTop: '6px', fontSize: '10px', color: '#fbbf24', borderTop: '1px solid rgba(255,255,255,0.15)', paddingTop: '4px', textAlign: 'center' }}>
          🪙 Vender: <strong>{totalSell}g</strong>{amount > 1 ? ` (${amount}×${Math.floor(basePrice * 0.5)}g)` : ''}
        </div>
      )}
    </div>
  );
}


export default function App() {
  const canvasRef = useRef(null);
  const socketRef = useRef(null);
  // Bootstrap Anticipado: assets y socket pre-cargados en pantalla de selección
  const preloadedAssetsRef = useRef(null); // { slime: Image, ghost: Image, ... }
  const preloadedSocketRef = useRef(null); // socket pre-conectado (sin join)
  
  // Cachés globales compartidos entre Bootstrap Phase y Playing Phase
  const minimapDataRef = useRef(null);
  const minimapCanvasRef = useRef(null);
  const chunkCanvasCacheRef = useRef(new Map()); // 'cx_cy' -> canvas 1000x1000
  const loadedChunkKeysRef = useRef(new Set()); // Chunks pedidos al servidor
  const chunkRenderQueueRef = useRef([]); // Cola de chunks por dibujar
  const clientStaticEntitiesRef = useRef({ trees: {}, obstacles: {}, chests: {} });

  // ─── Auth / game phase ───
  const [gamePhase, setGamePhase]     = useState('login'); // 'login' | 'characters' | 'playing'
  const [bootstrapState, setBootstrapState] = useState('IDLE'); // 'IDLE' | 'PREPARING_WORLD' | 'READY'
  const [assetsLoaded, setAssetsLoaded] = useState(false);
  const [authSession, setAuthSession] = useState(null);    // { token, username, userId }
  const [characters, setCharacters]   = useState([]);
  const [selectedChar, setSelectedChar] = useState(null);
  const [authForm, setAuthForm]       = useState({ username: '', password: '', mode: 'login' });
  const [authError, setAuthError]     = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [newCharName, setNewCharName] = useState('');
  const [newCharClass, setNewCharClass] = useState('Guerrero');
  const [showNewChar, setShowNewChar] = useState(false);
  const [isLoadingChars, setIsLoadingChars] = useState(false);
  const [isCreatingChar, setIsCreatingChar] = useState(false);
  const [showDebugHud, setShowDebugHud] = useState(false);

  const CLASS_EMOJIS = { Guerrero: '⚔️', Mago: '🧙', Arquero: '🏹', Lightning: '⚡', Ice: '❄️', Fire: '🔥' };

  const API = import.meta.env.VITE_SERVER_URL || (window.location.hostname === 'localhost' ? 'http://localhost:3000' : '');

  // Recuperar sesión guardada al cargar
  useEffect(() => {
    const saved = localStorage.getItem('isle_session');
    if (saved) {
      try {
        const session = JSON.parse(saved);
        setAuthSession(session);
        fetchCharacters(session.token);
        setGamePhase('characters');
      } catch { localStorage.removeItem('isle_session'); }
    }
  }, []);

  async function fetchCharacters(token) {
    try {
      setIsLoadingChars(true);
      const r = await fetch(`${API}/api/characters`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!r.ok) {
        if (r.status === 401) {
          setAuthError('Tu sesión ha expirado. Por favor, vuelve a iniciar sesión.');
          logout();
        }
        return;
      }
      const data = await r.json();
      if (Array.isArray(data)) setCharacters(data);
    } catch {} finally {
      setIsLoadingChars(false);
    }
  }

  async function handleAuth(e) {
    e.preventDefault();
    setAuthError('');
    setAuthLoading(true);
    const { username, password, mode } = authForm;
    try {
      const r = await fetch(`${API}/api/${mode}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const data = await r.json();
      if (!r.ok) { setAuthError(data.error || 'Error'); setAuthLoading(false); return; }
      const session = { token: data.token, username: data.username, userId: data.userId };
      localStorage.setItem('isle_session', JSON.stringify(session));
      setAuthSession(session);
      await fetchCharacters(data.token);
      setGamePhase('characters');
    } catch { setAuthError('Error de conexión'); }
    setAuthLoading(false);
  }

  async function handleCreateChar(e) {
    e.preventDefault();
    if (!newCharName.trim() || isCreatingChar) return;
    setIsCreatingChar(true);
    try {
      const r = await fetch(`${API}/api/characters`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authSession.token}` },
        body: JSON.stringify({ name: newCharName.trim(), char_class: 'Guerrero' }),
      });
      const data = await r.json();
      if (!r.ok) { alert(data.error); return; }
      setCharacters(prev => [...prev, data]);
      setNewCharName('');
      setShowNewChar(false);
    } finally {
      setIsCreatingChar(false);
    }
  }

  async function handleDeleteChar(id) {
    if (!confirm('¿Eliminar este personaje? ¡Es permanente!')) return;
    await fetch(`${API}/api/characters/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${authSession.token}` },
    });
    setCharacters(prev => prev.filter(c => c.id !== id));
    if (selectedChar?.id === id) setSelectedChar(null);
  }

  function logout() {
    localStorage.removeItem('isle_session');
    setAuthSession(null);
    setGamePhase('login');
    setCharacters([]);
    setSelectedChar(null);
    socketRef.current?.disconnect();
  }

  // ─── Game stats ───
  const [isConnected, setIsConnected] = useState(false);
  const [ping, setPing] = useState(0);
  const [playerStats, setPlayerStats] = useState({
    level: 1, exp: 0, expToNext: 100, gold: 0, hp: 100, maxHp: 100,
    attack: 5, defense: 0, speed: 4.5, critChance: 0.05, critDamage: 1.5
  });
  const [inventory, setInventory] = useState({ weapon: null, helmet: null, chestplate: null, ring1: null, ring2: null, amulet: null, orb: null });
  const [shopItems, setShopItems] = useState([]);
  const [showShop, setShowShop] = useState(false);
  const [showInventory, setShowInventory] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState(null);
  const [activeTooltip, setActiveTooltip] = useState(null);
  const [notifications, setNotifications] = useState([]);
  const [chatMessages, setChatMessages] = useState([]);
  const [chatInput, setChatInput] = useState('');
  const [chatFocused, setChatFocused] = useState(false);
  const [showChatMsgs, setShowChatMsgs] = useState(false);
  const [playersList, setPlayersList] = useState([]);
  const [showPlayersMenu, setShowPlayersMenu] = useState(false);
  const [playerNameInput, setPlayerNameInput] = useState('');
  const [showHelp, setShowHelp] = useState(false);
  const [isCrafting, setIsCrafting] = useState(false);
  const [craftResultItem, setCraftResultItem] = useState(null);
  const [showFullMap, setShowFullMap] = useState(false);
  const [orbLevelUpData, setOrbLevelUpData] = useState(null);
  const chatHideTimer = useRef(null);
  const chatEndRef = useRef(null);
  const floatingTextsRef = useRef([]);

  const addNotification = (message, type = 'info') => {
    const id = Date.now() + Math.random();
    setNotifications(prev => [...prev, { id, message, type }]);
    setTimeout(() => setNotifications(prev => prev.filter(n => n.id !== id)), 3500);
  };

  useEffect(() => {
    if (gamePhase !== 'playing') return; // Solo conectar cuando se elige personaje
    const socketUrl = import.meta.env.VITE_SERVER_URL || (window.location.hostname === 'localhost' ? 'http://localhost:3000' : '/');

    // Reutilizar socket pre-conectado del bootstrap, o crear uno nuevo si no existe
    let socket;
    if (preloadedSocketRef.current && preloadedSocketRef.current.connected) {
      // Bootstrap exitoso: actualizamos el auth con el characterId elegido y reutilizamos
      socket = preloadedSocketRef.current;
      socket.auth = { token: authSession?.token, characterId: selectedChar?.id };
      socket.emit('joinWithCharacter', { token: authSession?.token, characterId: selectedChar?.id });
      console.log('[Bootstrap] Reutilizando socket pre-conectado ✓');
    } else {
      // Fallback: crear socket nuevo (bootstrap no completado a tiempo)
      socket = io(socketUrl, {
        auth: selectedChar ? {
          token: authSession?.token,
          characterId: selectedChar.id,
        } : {}
      });
      console.log('[Bootstrap] Creando socket nuevo (bootstrap no listo).');
    }
    preloadedSocketRef.current = null; // Limpiar ref
    socketRef.current = socket;

    let myId = null;
    let serverWorld = { players: {}, mobs: [] };

    // --- CLIENT-SIDE PREDICTION ---
    // Posición local del jugador, actualizada a 60 FPS con el input actual.
    // Se reconcilia suavemente con cada snapshot autoritativo del servidor.
    const localPrediction = { x: 0, y: 0, initialized: false };
    let localSpeed = 5.5; // Se sincroniza con statsTotal.speed en cada snapshot
    // Buffer circular de historial de posiciones para reconciliación exacta con RTT
    // Circular buffer de historial de posición (O(1) push/read, sin GC)
    const POS_HIST_SIZE = 64;
    const posHistBuf = new Array(POS_HIST_SIZE);
    let posHistHead = 0; // próximo índice de escritura
    let posHistLen = 0;  // cantidad de entradas válidas

    // Mapa local de timestamps de aparición de drops (keyed by drop.id).
    // Desacopla la animación visual del reloj del servidor (evita clock drift).
    const dropLocalSpawnTimes = new Map();
    const puddleLocalSpawnTimes = new Map();
    const clientStaticEntities = clientStaticEntitiesRef.current;

    // --- GAME FEEL: VISUAL OFFSETS ---
    // Capa visual pura, no afecta la física ni la reconciliación con el servidor.
    let visualBump = { active: false, x: 0, y: 0, time: 0 };
    const localEntityBumps = new Map(); // Guarda el timestamp de impacto por ID de entidad

    // --- FUNCIONES UTILITARIAS PARA PREDICCIÓN ---
    // Función ultra-ligera de colisión estática local para evitar predecir entrar en árboles/paredes
    // Opcionalmente recibe `outHit` para reportar contra qué chocamos (solo para feedback visual)
    function isWalkableLocal(x, y, outHit = null) {
      const PLAYER_SIZE = 14;
      const hw = PLAYER_SIZE / 2;
      const hh = PLAYER_SIZE / 2;
      const playerCX = x + hw;
      const playerCY = y + hh;
      const MARGIN = 1; // Un mínimo margen extra en cliente para evitar "pegajosidad"

      // Paredes del mundo
      const WORLD_WIDTH = 25000;
      const WORLD_HEIGHT = 25000;
      if (x - hw < 0 || x + hw > WORLD_WIDTH || y - hh < 0 || y + hh > WORLD_HEIGHT) return false;

      // Árboles y obstáculos (hitbox idéntica a server.js inPushRange)
      if (clientStaticEntities.trees) {
        for (const id in clientStaticEntities.trees) {
          const tree = clientStaticEntities.trees[id];
          const isWallVar = tree.variant && tree.variant.startsWith('wall');
          const TREE_HB_HW = isWallVar ? 22 : 12;
          const TREE_HB_HH = isWallVar ? 6 : 7;
          const ty = tree.y + 22; // Centro Y del tronco
          
          if (Math.abs(playerCX - tree.x) < TREE_HB_HW + hw + MARGIN &&
              Math.abs(playerCY - ty) < TREE_HB_HH + hh + MARGIN) {
            if (outHit) outHit.id = id;
            return false;
          }
        }
      }
      if (clientStaticEntities.obstacles) {
        for (const id in clientStaticEntities.obstacles) {
          const obs = clientStaticEntities.obstacles[id];
          const isWall = obs.variant && obs.variant.startsWith('wall');
          const OB_HB_HW = isWall ? 18 : 12;
          const OB_HB_HH = isWall ? 6 : 7;
          const ty = obs.y + 22;
          
          if (Math.abs(playerCX - obs.x) < OB_HB_HW + hw + MARGIN &&
              Math.abs(playerCY - ty) < OB_HB_HH + hh + MARGIN) {
            if (outHit) outHit.id = id;
            return false;
          }
        }
      }
      
      // Cofres (hitbox idéntica a server.js inPushRange)
      if (clientStaticEntities.chests) {
        for (const id in clientStaticEntities.chests) {
          const chest = clientStaticEntities.chests[id];
          const CHEST_HB_HW = 12;
          const CHEST_HB_HH = 6;
          const ty = chest.y + 6; // base del cofre
          
          if (Math.abs(playerCX - chest.x) < CHEST_HB_HW + hw + MARGIN &&
              Math.abs(playerCY - ty) < CHEST_HB_HH + hh + MARGIN) {
            if (outHit) outHit.id = id;
            return false;
          }
        }
      }
      return true;
    }

    // Variantes mineables (deben mostrar ⛏️ y causar mining)
    const MINEABLE_VARIANTS = new Set(['tree1','tree2','tree3','vetaoro','vetahierro','vetacarbon']);

    // Detecta proximidad con el mismo modelo que el servidor (circular/AABB real),
    // devuelve lista de { id, category, variant } que el jugador está tocando ahora mismo.
    function checkTouchingEntities(px, py) {
      const PLAYER_SIZE = 14;
      const playerCX = px + PLAYER_SIZE / 2;
      const playerCY = py + PLAYER_SIZE / 2;
      const half = PLAYER_SIZE / 2;
      const MINE_MARGIN = 6; // Debe coincidir con el servidor
      const touching = [];

      if (clientStaticEntities.trees) {
        for (const id in clientStaticEntities.trees) {
          const tree = clientStaticEntities.trees[id];
          const isWall = tree.variant && tree.variant.startsWith('wall');
          const HW = isWall ? 22 : 12;
          const HH = isWall ? 6 : 7;
          const hbCY = tree.y + 22;
          const dx = playerCX - tree.x;
          const dy = playerCY - hbCY;
          if (Math.abs(dx) < HW + half + MINE_MARGIN && Math.abs(dy) < HH + half + MINE_MARGIN) {
            touching.push({ id, category: 'trees', variant: tree.variant });
          }
        }
      }
      if (clientStaticEntities.obstacles) {
        for (const id in clientStaticEntities.obstacles) {
          const obs = clientStaticEntities.obstacles[id];
          const isWall = obs.variant && obs.variant.startsWith('wall');
          const HW = isWall ? 18 : 12;
          const HH = isWall ? 6 : 7;
          const hbCY = obs.y + 22;
          const dx = playerCX - obs.x;
          const dy = playerCY - hbCY;
          if (Math.abs(dx) < HW + half + MINE_MARGIN && Math.abs(dy) < HH + half + MINE_MARGIN) {
            touching.push({ id, category: 'obstacles', variant: obs.variant });
          }
        }
      }
      if (clientStaticEntities.chests) {
        for (const id in clientStaticEntities.chests) {
          const chest = clientStaticEntities.chests[id];
          const dx = playerCX - chest.x;
          const dy = playerCY - (chest.y + 6);
          if (Math.abs(dx) < 12 + half + MINE_MARGIN && Math.abs(dy) < 6 + half + MINE_MARGIN) {
            touching.push({ id, category: 'chests', variant: 'chest' });
          }
        }
      }
      return touching;
    }

    // --- CLIENT PROFILER ---
    const clientProfiler = {
      renderFrame: { sum: 0, count: 0, max: 0 },
      renderMap: { sum: 0, count: 0, max: 0 },
      renderDrops: { sum: 0, count: 0, max: 0 },
      renderEntities: { sum: 0, count: 0, max: 0 },
      renderParticles: { sum: 0, count: 0, max: 0 },
      processWorld: { sum: 0, count: 0, max: 0 },
      processChunk: { sum: 0, count: 0, max: 0 }
    };
    function profileBlock(name, startTime) {
      const t = performance.now() - startTime;
      const stat = clientProfiler[name];
      stat.sum += t;
      stat.count++;
      if (t > stat.max) stat.max = t;
    }

    let renderPlayers = {};
    let inputs = { x: 0, y: 0 };
    let lastInputs = { x: 0, y: 0 };
    let lastEmitTime = 0;
    let targetPos = null;
    let isPointerDown = false;
    let pointerScreenPos = { x: 0, y: 0 };
    let deadUntil = 0;
    // Archer target lock
    let localTargetId = null;
    const ARCHER_RANGE_CLIENT = 250;
    const ARROW_SPEED_CLIENT = 12; // must match server
    // --- CHUNK STREAMING SYSTEM ---
    // Reemplaza el mapCanvas gigante. Cada chunk es un canvas de 1000x1000px
    // que se renderiza una sola vez y se descarta cuando el jugador se aleja.
    const TILE_SIZE = 40;
    const CHUNK_SIZE = 1000; // px por chunk (mismo que servidor)
    const chunkCanvasCache = chunkCanvasCacheRef.current;
    const loadedChunkKeys = loadedChunkKeysRef.current;
    const chunkRenderQueue = chunkRenderQueueRef.current;
    let lastPlayerChunk = { cx: -1, cy: -1 }; // Último chunk donde estaba el jugador
    const CHUNK_LOAD_RADIUS = 2; // Cargar chunks en radio de 2 alrededor del jugador

    // --- SPRITES: Reutilizar los del Bootstrap si ya están pre-cargados ---
    const preAssets = preloadedAssetsRef.current || {};
    const getAsset = (name) => {
      if (preAssets[name]) return preAssets[name];
      const img = new Image(); img.src = `${import.meta.env.BASE_URL}sprites/${name}.png`; return img;
    };

    // Load mob sprites
    const slimeImg    = getAsset('slime');
    const ghostImg    = getAsset('ghost');
    const skeletonImg = getAsset('skeleton');
    const golemImg    = getAsset('golem');
    const playerImg   = getAsset('ch002');
    const chestImg    = getAsset('chest');
    const puddleImg   = getAsset('puddle_green');
    let slimeImgReady    = true;
    let ghostImgReady    = true;
    let skeletonImgReady = true;
    let golemImgReady    = true;
    let playerImgReady   = true;
    let chestImgReady    = true;
    let puddleImgReady   = true;

    // Load terrain sprites
    const grassImgs = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => getAsset(`grass${n}`));
    const sandImg  = getAsset('sand');
    const piso1Img = getAsset('piso1');
    const dustImg  = getAsset('dust');
    let sandImgReady  = true;
    let piso1ImgReady = true;
    let dustImgReady  = true;
    const onTerrainLoad = () => {
      chunkCanvasCache.clear();
      loadedChunkKeys.clear();
      lastPlayerChunk = { cx: -1, cy: -1 };
    };
    if (!dustImg.complete) dustImg.onload = onTerrainLoad;
    grassImgs.forEach(img => {
      if (img && !img.complete) img.onload = onTerrainLoad;
    });

    const resourceImgs = {
      pisogold:   getAsset('pisogold'),
      pisohierro: getAsset('pisohierro')
    };

    // Load tree and obstacle sprites
    const treeImgs = {};
    const treeReadyMap = {};
    ['tree1', 'tree2', 'tree3', 'vetaoro', 'vetahierro', 'btree1', 'cactus1',
     'wall1', 'wall2', 'wall3', 'column1', 'column2', 'column3'
    ].forEach(name => {
      const img = getAsset(name);
      treeImgs[name] = img;
      treeReadyMap[name] = true;
    });
    preloadedAssetsRef.current = null; // Liberar ref (ya no necesitamos guardarlos)

    // Spritesheet: 4 rows x 4 cols, 25x25px each (total 100x100)
    // Fila 0 = S (abajo), Fila 1 = W (arriba), Fila 2 = Derecha, Fila 3 = Izquierda
    const DIRECTION_ROW = { down: 0, up: 1, right: 2, left: 3 };

    socket.on('connect', () => setIsConnected(true));
    socket.on('disconnect', () => setIsConnected(false));

    // initMap recibe minimapData (comprimido), NO el worldMap completo
    socket.on('initMap', (data) => {
      minimapDataRef.current = data;
      buildMinimapCanvas();
    });

    // --- TIME BUDGET SETTINGS & METRICS ---
    const CHUNK_BUILD_BUDGET_MS = 2;
    const ENABLE_CHUNK_METRICS = true;
    let chunkMetrics = {
      totalTime: 0,
      maxTime: 0,
      chunksBuilt: 0,
      totalFrameTime: 0,
      maxQueueSize: 0,
      exceededFrames: 0,
      framesProcessed: 0,
      printTimer: performance.now()
    };

    // La cola de chunks es referenciada globalmente para el bootstrap
    // chunkData: el servidor nos manda los tiles de los chunks solicitados
    socket.on('chunkData', (chunks) => {
      for (const chunk of chunks) {
        chunkRenderQueue.push(chunk);
        if (chunkRenderQueue.length > chunkMetrics.maxQueueSize) {
          chunkMetrics.maxQueueSize = chunkRenderQueue.length;
        }
        
        // Agregar entidades estáticas a la memoria local (Phase 2)
        if (chunk.trees) Object.assign(clientStaticEntities.trees, chunk.trees);
        if (chunk.obstacles) Object.assign(clientStaticEntities.obstacles, chunk.obstacles);
        if (chunk.chests) Object.assign(clientStaticEntities.chests, chunk.chests);
      }
    });

    socket.on('staticUpdate', (update) => {
      const categoryMap = clientStaticEntities[update.category];
      if (!categoryMap) return;
      if (update.type === 'delete') {
        delete categoryMap[update.id];
      } else if (update.type === 'add') {
        categoryMap[update.id] = update.data;
      }
    });

    // Dibuja el minimapa estático 1 sola vez a partir de minimapDataRef.current
    const buildMinimapCanvas = () => {
      if (!minimapDataRef.current) return;
      const { rows, cols, data } = minimapDataRef.current;
      minimapCanvasRef.current = document.createElement('canvas');
      minimapCanvasRef.current.width = cols;
      minimapCanvasRef.current.height = rows;
      const mCtx = minimapCanvasRef.current.getContext('2d');
      const TILE_COLORS_MM = { 1:'#2d6a2d', 2:'#c8b560', 3:'#555566', 4:'#7c5c30', 5:'#3a3a4a', 6:'#1c3a1c', 7:'#a68a5c' };
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const color = TILE_COLORS_MM[data[r][c]];
          if (!color) continue; // Agua = fondo oscuro, no dibujamos
          mCtx.fillStyle = color;
          mCtx.fillRect(c, r, 1, 1);
        }
      }
    };

    // Renderiza los tiles de un chunk a su canvas offline
    const renderChunkToCanvas = (chunk) => {
      const { cx, cy, startCol, startRow, tiles } = chunk;
      const key = `${cx}_${cy}`;
      let chunkCanvas = chunkCanvasCache.get(key);
      if (!chunkCanvas) {
        chunkCanvas = document.createElement('canvas');
        chunkCanvas.width = CHUNK_SIZE;
        chunkCanvas.height = CHUNK_SIZE;
        chunkCanvasCache.set(key, chunkCanvas);
      }
      const chunkCtx = chunkCanvas.getContext('2d');
      chunkCtx.fillStyle = '#0d2c4c'; // Agua base
      chunkCtx.fillRect(0, 0, CHUNK_SIZE, CHUNK_SIZE);
      for (let r = 0; r < tiles.length; r++) {
        for (let c = 0; c < tiles[r].length; c++) {
          const tile = tiles[r][c];
          if (tile === 0) continue; // Agua ya es el fondo
          const tx = c * TILE_SIZE;
          const ty = r * TILE_SIZE;
          switch(tile) {
            case 1: { // Pasto (usar aleatoriamente grass1..grass9 de forma determinística por coordenadas)
              const tileX = (startCol !== undefined ? startCol : cx * 25) + c;
              const tileY = (startRow !== undefined ? startRow : cy * 25) + r;
              const gIdx = Math.abs((tileX * 73856093) ^ (tileY * 19349663)) % grassImgs.length;
              const gImg = grassImgs[gIdx];
              if (gImg && (gImg.complete ? gImg.naturalWidth > 0 : true)) {
                chunkCtx.drawImage(gImg, tx, ty, TILE_SIZE, TILE_SIZE);
              } else {
                chunkCtx.fillStyle = (c + r) % 2 === 0 ? '#22c55e' : '#20b55a';
                chunkCtx.fillRect(tx, ty, TILE_SIZE, TILE_SIZE);
              }
              break;
            }
            case 2: // Arena
              if (sandImgReady) { chunkCtx.drawImage(sandImg, tx, ty, TILE_SIZE, TILE_SIZE); }
              else { chunkCtx.fillStyle = '#fde047'; chunkCtx.fillRect(tx, ty, TILE_SIZE, TILE_SIZE); }
              break;
            case 3: // Roca
              chunkCtx.fillStyle = '#4b5563'; chunkCtx.fillRect(tx, ty, TILE_SIZE, TILE_SIZE);
              chunkCtx.fillStyle = '#374151'; chunkCtx.fillRect(tx+2, ty+2, TILE_SIZE-4, TILE_SIZE-4);
              break;
            case 4: { // Puente
              chunkCtx.fillStyle = '#b45309'; chunkCtx.fillRect(tx, ty, TILE_SIZE, TILE_SIZE);
              chunkCtx.fillStyle = '#92400e';
              for (let i = 4; i < TILE_SIZE; i += 8) chunkCtx.fillRect(tx, ty + i, TILE_SIZE, 1);
              break;
            }
            case 5: // Pared
              chunkCtx.fillStyle = '#3f3f46'; chunkCtx.fillRect(tx, ty, TILE_SIZE, TILE_SIZE);
              chunkCtx.fillStyle = '#52525b'; chunkCtx.fillRect(tx+1, ty+1, TILE_SIZE-2, TILE_SIZE-2);
              chunkCtx.fillStyle = '#3f3f46'; chunkCtx.fillRect(tx+4, ty+4, TILE_SIZE-8, TILE_SIZE-8);
              break;
            case 6: // Piso cabaña
              const pImg = piso1ImgReady ? piso1Img : null;
              if (pImg) { chunkCtx.drawImage(pImg, tx, ty, TILE_SIZE, TILE_SIZE); }
              else { chunkCtx.fillStyle = '#78716c'; chunkCtx.fillRect(tx, ty, TILE_SIZE, TILE_SIZE); }
              break;
            case 7: // Camino polvo (dust)
              if (dustImgReady && dustImg.complete && dustImg.naturalWidth > 0) { chunkCtx.drawImage(dustImg, tx, ty, TILE_SIZE, TILE_SIZE); }
              else { chunkCtx.fillStyle = '#d4b483'; chunkCtx.fillRect(tx, ty, TILE_SIZE, TILE_SIZE); }
              break;
          }
        }
      }
    };

    // Solicita al servidor los chunks visibles alrededor del jugador
    const requestVisibleChunks = (playerX, playerY) => {
      const pcx = Math.floor(playerX / CHUNK_SIZE);
      const pcy = Math.floor(playerY / CHUNK_SIZE);
      if (pcx === lastPlayerChunk.cx && pcy === lastPlayerChunk.cy) return; // No cambió de chunk
      lastPlayerChunk = { cx: pcx, cy: pcy };
      const needed = [];
      for (let dy = -CHUNK_LOAD_RADIUS; dy <= CHUNK_LOAD_RADIUS; dy++) {
        for (let dx = -CHUNK_LOAD_RADIUS; dx <= CHUNK_LOAD_RADIUS; dx++) {
          const cx = pcx + dx;
          const cy = pcy + dy;
          if (cx < 0 || cy < 0) continue;
          const key = `${cx}_${cy}`;
          if (!loadedChunkKeys.has(key)) {
            needed.push({ cx, cy });
            loadedChunkKeys.add(key); // Pre-marcar para evitar requests duplicados
          }
        }
      }
      if (needed.length > 0) socket.emit('requestChunks', needed);
    };

    socket.on('yourId', (id) => { myId = id; });
    socket.on('authError', (msg) => {
      alert('Error: ' + msg);
      setGamePhase('characters');
      setIsConnected(false);
    });

    socket.on('floatingText', (data) => {
      floatingTextsRef.current.push({ ...data, life: 1.0 });
    });

    socket.on('world', (world) => {
      const t0 = performance.now();
      
      const packetKb = (JSON.stringify(world).length / 1024).toFixed(2);
      const sTick = world.debug?.tickMs?.toFixed(2) || '0.00';
      const totalMobs = world.debug?.totalMobs ?? '?';
      const visibleMobs = world.debug?.visibleMobs ?? '?';
      const debugHud = document.getElementById('debug-hud-stats');
      if (debugHud) {
        debugHud.innerText = `World Packet: ${packetKb} KB | Server Tick: ${sTick} ms`;
      }
      const mobHud = document.getElementById('debug-hud-mobs');
      if (mobHud) {
        mobHud.innerText = `👾 Mobs: ${visibleMobs} visibles / ${totalMobs} total`;
      }

      serverWorld.players = world.players;
      serverWorld.mobs = world.mobs;
      // Debug: verify chain lightning fields arrive
      const chainMobs = (world.mobs || []).filter(m => m.chainLightningUntil);
      serverWorld.droppedItems = world.droppedItems;
      serverWorld.puddles = world.puddles;
      
      // Keep track of client-side spawn time to avoid clock desync issues
      if (world.projectiles) {
        for (const pid in world.projectiles) {
          if (!serverWorld.projectiles || !serverWorld.projectiles[pid] || !serverWorld.projectiles[pid].clientSpawnTime) {
            world.projectiles[pid].clientSpawnTime = Date.now();
          } else {
            world.projectiles[pid].clientSpawnTime = serverWorld.projectiles[pid].clientSpawnTime;
          }
        }
      }
      serverWorld.projectiles = world.projectiles || {};
      serverWorld.floatingTexts = world.floatingTexts || [];

      // Invalidate target lock if mob is dead/gone
      if (localTargetId) {
        const targetMob = (serverWorld.mobs || []).find(m => m.id === localTargetId);
        if (!targetMob || !targetMob.alive) {
          localTargetId = null;
          socket.emit('setTarget', null);
        }
      }
      
      // Sync localTargetId with server-authoritative targetId (for auto-targeting)
      // When the server assigns a new target (e.g. auto-retarget after kill), re-emit
      // the current inputs immediately so there's no 1-tick movement gap (stutter fix).
      if (myId && world.players[myId]) {
        const serverTargetId = world.players[myId].targetId || null;
        if (serverTargetId !== localTargetId) {
          localTargetId = serverTargetId;
          // Re-emit current inputs immediately to avoid the server seeing a gap
          socket.emit('input', inputs);
        }
      }

      if (myId && world.players[myId]) {
        const me = world.players[myId];
        setPlayerStats(prev => {
          const next = {
            level: me.level || 1,
            exp: me.exp || 0,
            expToNext: me.expToNext || 100,
            gold: me.gold || 0,
            hp: me.hp || 0,
            maxHp: (me.statsTotal && me.statsTotal.maxHp) || me.maxHp || 100,
            attack: (me.statsTotal && me.statsTotal.attack) || 5,
            defense: (me.statsTotal && me.statsTotal.defense) || 0,
            speed: me.statsTotal ? parseFloat(me.statsTotal.speed.toFixed(2)) : 4.5,
            critChance: me.statsTotal ? parseFloat((me.statsTotal.critChance * 100).toFixed(1)) : 5,
            critDamage: me.statsTotal ? parseFloat(me.statsTotal.critDamage.toFixed(2)) : 1.5,
            
            baseMaxHp: (me.statsBase && me.statsBase.maxHp) || 100,
            baseAttack: (me.statsBase && me.statsBase.attack) || 5,
            baseDefense: (me.statsBase && me.statsBase.defense) || 0,
            baseSpeed: me.statsBase ? parseFloat(me.statsBase.speed.toFixed(2)) : 4.5,
            baseCritChance: me.statsBase ? parseFloat((me.statsBase.critChance * 100).toFixed(1)) : 5,
            baseCritDamage: me.statsBase ? parseFloat(me.statsBase.critDamage.toFixed(2)) : 1.5,
          };
          // Evitar re-renders masivos si los stats no cambiaron
          if (JSON.stringify(prev) === JSON.stringify(next)) return prev;
          return next;
        });
      }
      // Actualizar velocidad local con la velocidad autoritativa del servidor
      if (myId && world.players[myId]) {
        const spd = world.players[myId].statsTotal?.speed;
        if (spd) localSpeed = spd;
      }
      profileBlock('processWorld', t0);
    });

    socket.on('inventoryUpdate', ({ equipment, gold }) => {
      setInventory(equipment);
      setPlayerStats(prev => ({ ...prev, gold }));
    });

    socket.on('shopItems', (items) => { setShopItems(items); });
    socket.on('notification', ({ message, type }) => { addNotification(message, type); });
    socket.on('levelUp', ({ level }) => {
      addNotification('⬆️ ¡NIVEL UP! Ahora eres nivel ' + level, 'levelup');
    });
    socket.on('orbLevelUpChoices', (data) => {
      setOrbLevelUpData(data);
    });
    socket.on('playerDied', (data) => { deadUntil = Date.now() + data.respawnTime; });

    socket.on('craftResult', ({ success, item, error }) => {
      setIsCrafting(false);
      if (success && item) {
        setCraftResultItem(item);
        const rarityLabel = item.rarityName === 'legendary' ? 'Legendario' : item.rarityName === 'rare' ? 'Raro' : item.rarityName === 'magic' ? 'Mágico' : 'Normal';
        addNotification(`✅ Crafteaste: ${item.name} (${rarityLabel})`, 'success');
      } else {
        addNotification(`❌ ${error || 'Error al craftear.'}`, 'error');
      }
    });

    const pingInterval = setInterval(() => { socket.emit('ping', Date.now()); }, 1000);
    socket.on('pong', (timestamp) => { setPing(Date.now() - timestamp); });

    const listInterval = setInterval(() => {
      if (serverWorld && serverWorld.players) {
        setPlayersList(Object.values(serverWorld.players).map(p => ({
          id: p.id, name: p.name || p.id.substring(0,4), level: p.level, kills: p.kills
        })));
      }
    }, 1000);

    let hits = [];
    socket.on('playerHit', (hit) => { hits.push({ ...hit, time: Date.now() }); });
    socket.on('chatMessage', (msg) => {
      setChatMessages(prev => {
        const next = [...prev, msg];
        return next.slice(-20);
      });
      setShowChatMsgs(true);
      clearTimeout(chatHideTimer.current);
      chatHideTimer.current = setTimeout(() => {
        setShowChatMsgs(false);
      }, 7000);
    });

    // --- Keyboard controls ---
    const keys = { w: false, a: false, s: false, d: false, ArrowUp: false, ArrowDown: false, ArrowLeft: false, ArrowRight: false };
    const updateInputsFromKeys = () => {
      targetPos = null;
      let x = 0, y = 0;
      if (keys.w || keys.ArrowUp) y -= 1;
      if (keys.s || keys.ArrowDown) y += 1;
      if (keys.a || keys.ArrowLeft) x -= 1;
      if (keys.d || keys.ArrowRight) x += 1;
      if (x !== 0 || y !== 0) { const mag = Math.sqrt(x * x + y * y); inputs.x = x / mag; inputs.y = y / mag; }
      else { inputs.x = 0; inputs.y = 0; }
      socket.emit('input', inputs);
    };
    const handleKey = (e, isDown) => {
      const key = e.key.toLowerCase();
      // Si el usuario está escribiendo en el chat, ignorar las teclas de movimiento
      if (document.activeElement && document.activeElement.tagName === 'INPUT') {
        return;
      }
      if (keys.hasOwnProperty(key)) { keys[key] = isDown; updateInputsFromKeys(); }
    };
      const onKeyDown = (e) => {
        const isInputFocused = document.activeElement && document.activeElement.tagName === 'INPUT';
        if (e.key === 'Escape') { setShowHelp(false); setShowInventory(false); setShowShop(false); setShowFullMap(false); document.activeElement?.blur(); return; }
        if (!isInputFocused && (e.key.toLowerCase() === 'e' || e.key.toLowerCase() === 'i')) {
          setShowInventory(prev => !prev);
          setShowShop(false);
          return;
        }
        if (!isInputFocused && e.key.toLowerCase() === 'm') {
          setShowFullMap(prev => !prev);
          return;
        }
        if (!isInputFocused && e.key.toLowerCase() === 't') {
        e.preventDefault(); // Evitar que la 't' se escriba en el chat
        // Frenar jugador inmediatamente
        keys.w = keys.a = keys.s = keys.d = keys.ArrowUp = keys.ArrowDown = keys.ArrowLeft = keys.ArrowRight = false;
        updateInputsFromKeys();
        
        document.getElementById('chat-input')?.focus();
        setShowChatMsgs(true);
        clearTimeout(chatHideTimer.current);
        chatHideTimer.current = setTimeout(() => setShowChatMsgs(false), 7000);
        return;
      }
      handleKey(e, true);
    };
    const onKeyUp = (e) => handleKey(e, false);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    // --- Touch controls ---
    const updateTargetInput = () => {
      if (!targetPos || !myId || !serverWorld.players[myId]) {
        if (targetPos) { inputs.x = 0; inputs.y = 0; socket.emit('input', inputs); targetPos = null; }
        return;
      }
      const player = renderPlayers[myId] || serverWorld.players[myId];
      const dx = targetPos.x - (player.x + 10);
      const dy = targetPos.y - (player.y + 10);
      const dist = Math.sqrt(dx * dx + dy * dy);
      
      // Detenernos si estamos a menos de 15px (evita rubberband y jitter)
      if (dist > 15) { 
        inputs.x = dx / dist; inputs.y = dy / dist; 
      } else { 
        inputs.x = 0; inputs.y = 0; targetPos = null; 
      }
      
      // Solo emitir si los inputs cambiaron significativamente (evita spam de red) o cada 100ms
      if (Math.abs(inputs.x - lastInputs.x) > 0.15 || Math.abs(inputs.y - lastInputs.y) > 0.15 || Date.now() - lastEmitTime > 100) {
        socket.emit('input', inputs);
        lastInputs.x = inputs.x;
        lastInputs.y = inputs.y;
        lastEmitTime = Date.now();
      }
    };
    const handlePointer = (e) => {
      if (!canvasRef.current) return;
      
      const isMobile = window.innerWidth <= 600;
      const MMAP_SIZE = isMobile ? 120 : 200;
      const MMAP_MARGIN = 10;
      const mapX = window.innerWidth - MMAP_SIZE - MMAP_MARGIN;
      const mapY = window.innerHeight - MMAP_SIZE - MMAP_MARGIN;
      
      if (e.type === 'pointerdown') {
        if (e.clientX >= mapX && e.clientX <= mapX + MMAP_SIZE && e.clientY >= mapY && e.clientY <= mapY + MMAP_SIZE) {
          setShowFullMap(true);
          return; // No mover el jugador
        }
      }
      
      // Si el mapa u otros modales están abiertos, no permitir movimiento
      if (document.getElementById('fullmap-canvas')) return;

      isPointerDown = e.type === 'pointerdown' || e.type === 'pointermove';
      pointerScreenPos = { x: e.clientX, y: e.clientY };
      // Compute world coords using the same formula as movement (proven to work)
      let cx = 0, cy = 0;
      if (myId && serverWorld.players[myId]) {
        const rp = renderPlayers[myId] || serverWorld.players[myId];
        cx = rp.x - canvasRef.current.width / 2;
        cy = rp.y - canvasRef.current.height / 2;
      }
      const worldX = e.clientX + cx;
      const worldY = e.clientY + cy;

      // Ranged Target Lock: tap within MOB_TAP_RADIUS px of a mob to target it
      // If click is not near any mob — falls through to movement as normal
      if (e.type === 'pointerdown' && myId && serverWorld.players[myId]) {
        const myPlayer = serverWorld.players[myId];
        const isRanged = myPlayer.charClass === 'Arquero' || myPlayer.charClass === 'Mago' || myPlayer.charClass === 'Lightning' || myPlayer.charClass === 'Ice' || myPlayer.charClass === 'Fire';
        const mobs = serverWorld.mobs || [];
        if (isRanged) {
          const MOB_TAP_RADIUS = 50; // generous hitbox per mob/player
          let foundTarget = null;
          let closestDist = MOB_TAP_RADIUS;
          
          // Check Mobs
          for (const mob of mobs) {
            if (!mob.alive) continue;
            const mobCX = mob.x + 11;
            const mobCY = mob.y + 7;
            const dx = worldX - mobCX;
            const dy = worldY - mobCY;
            const dist = Math.sqrt(dx * dx + dy * dy);
            if (dist < closestDist) {
              closestDist = dist;
              foundTarget = mob.id;
            }
          }
          
          // Check Players
          if (serverWorld.players) {
            for (const pid in serverWorld.players) {
              if (pid === myId) continue;
              const p = serverWorld.players[pid];
              const pCX = p.x + 7; // PLAYER_SIZE/2
              const pCY = p.y + 7;
              const dx = worldX - pCX;
              const dy = worldY - pCY;
              const dist = Math.sqrt(dx * dx + dy * dy);
              if (dist < closestDist) {
                closestDist = dist;
                foundTarget = pid;
              }
            }
          }
          
          if (foundTarget !== null) {
            // Clicked near a mob or player — target it, do NOT move
            localTargetId = foundTarget;
            socket.emit('setTarget', foundTarget);
            isPointerDown = false;
            return;
          }
          // Clicked on empty space — fall through to move
        }
      }

      // Movement
      targetPos = { x: worldX, y: worldY };
      updateTargetInput();
    };
    const handlePointerUp = () => { 
      isPointerDown = false;
      // Only stop if no WASD keys are held — otherwise clicking to target a mob
      // while walking would send 0,0 and freeze the player for a tick.
      const anyWasdHeld = keys.w || keys.a || keys.s || keys.d || keys.ArrowUp || keys.ArrowDown || keys.ArrowLeft || keys.ArrowRight;
      if (anyWasdHeld) {
        // WASD is still active — re-emit movement so the server doesn't see a gap
        updateInputsFromKeys();
      } else if (!targetPos) {
        inputs.x = 0; inputs.y = 0; socket.emit('input', inputs);
      }
    };
    const handlePointerMove = (e) => { 
      if (isPointerDown) {
        pointerScreenPos = { x: e.clientX, y: e.clientY };
        handlePointer(e);
      }
    };
    const canvas = canvasRef.current;
    if (canvas) {
      canvas.addEventListener('pointerdown', handlePointer);
      canvas.addEventListener('pointermove', handlePointerMove);
      canvas.addEventListener('pointerup', handlePointerUp);
      canvas.addEventListener('pointerleave', handlePointerUp);
    }

    const resizeCanvas = () => {
      if (canvasRef.current) {
        canvasRef.current.width = window.innerWidth;
        canvasRef.current.height = window.innerHeight;
      }
    };
    window.addEventListener('resize', resizeCanvas);
    resizeCanvas();

    // --- Render loop (60 FPS) ---
    let frameCount = 0;
    let lastFpsTime = performance.now();
    let currentFps = 0;
    let lastFrameTime = performance.now(); // Para medir delta real entre frames

    // Camera state (persiste entre frames para el smoothing)
    let cameraX = 0;
    let cameraY = 0;

    let animationFrameId;
    const render = () => {
      const frameStart = performance.now();
      const frameDelta = frameStart - lastFrameTime;
      lastFrameTime = frameStart;

      // --- TIME BUDGET: Procesamiento Dinámico de Chunks ---
      const budgetStart = performance.now();
      let chunksBuiltThisFrame = 0;
      
      while (chunkRenderQueue.length > 0) {
        const timeSpent = performance.now() - budgetStart;
        if (timeSpent >= CHUNK_BUILD_BUDGET_MS) break;

        const t0 = performance.now();
        const chunk = chunkRenderQueue.shift();
        renderChunkToCanvas(chunk);
        loadedChunkKeys.add(`${chunk.cx}_${chunk.cy}`);
        
        const chunkTime = performance.now() - t0;
        chunksBuiltThisFrame++;
        profileBlock('processChunk', t0); // Mantenemos el bloque base para el profiler central

        if (ENABLE_CHUNK_METRICS) {
          chunkMetrics.totalTime += chunkTime;
          chunkMetrics.chunksBuilt++;
          if (chunkTime > chunkMetrics.maxTime) chunkMetrics.maxTime = chunkTime;
        }
      }

      if (ENABLE_CHUNK_METRICS && chunksBuiltThisFrame > 0) {
        const totalFrameSpent = performance.now() - budgetStart;
        chunkMetrics.totalFrameTime += totalFrameSpent;
        chunkMetrics.framesProcessed++;
        if (totalFrameSpent > CHUNK_BUILD_BUDGET_MS) {
          chunkMetrics.exceededFrames++;
        }
      }

      // Imprimir métricas de chunks cada 5s
      if (ENABLE_CHUNK_METRICS && performance.now() - chunkMetrics.printTimer > 5000) {
        if (chunkMetrics.chunksBuilt > 0) {
          console.log(`\n=== CHUNK BUILDER PROFILER (últimos 5s) ===`);
          console.log(`Tiempo Promedio por Chunk : ${(chunkMetrics.totalTime / chunkMetrics.chunksBuilt).toFixed(2)}ms`);
          console.log(`Tiempo Máximo (Pico)      : ${chunkMetrics.maxTime.toFixed(2)}ms`);
          console.log(`Tiempo Promedio por Frame : ${(chunkMetrics.totalFrameTime / chunkMetrics.framesProcessed).toFixed(2)}ms`);
          console.log(`Total Chunks Construidos  : ${chunkMetrics.chunksBuilt}`);
          console.log(`Tamaño Máx de la Cola     : ${chunkMetrics.maxQueueSize}`);
          console.log(`Tamaño Actual de la Cola  : ${chunkRenderQueue.length}`);
          console.log(`Frames que excedieron los ${CHUNK_BUILD_BUDGET_MS}ms : ${chunkMetrics.exceededFrames}`);
          console.log(`===========================================\n`);
        }
        
        chunkMetrics = {
          totalTime: 0, maxTime: 0, chunksBuilt: 0,
          totalFrameTime: 0, maxQueueSize: chunkRenderQueue.length,
          exceededFrames: 0, framesProcessed: 0,
          printTimer: performance.now()
        };
      }

      if (!canvasRef.current) return;
      
      // Calculate FPS
      frameCount++;
      const currentPerformanceNow = performance.now();
      if (currentPerformanceNow - lastFpsTime >= 1000) {
        currentFps = frameCount;
        frameCount = 0;
        lastFpsTime = currentPerformanceNow;
        const fpsEl = document.getElementById('fps-counter');
        if (fpsEl) fpsEl.innerText = `${currentFps} FPS`;
      }

      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d');
      
      const tMap = performance.now();
      // Limpiar con agua profunda
      ctx.fillStyle = '#0d2c4c';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // 1. Interpolar posiciones: predicción local para jugador propio, lerp para remotos
      const lerpFactor = 0.3;
      for (const id in serverWorld.players) {
        const sPlayer = serverWorld.players[id];
        if (!renderPlayers[id]) renderPlayers[id] = { x: sPlayer.x, y: sPlayer.y };
        const rPlayer = renderPlayers[id];

        if (id === myId) {
          // CLIENT-SIDE PREDICTION (Phase 1, 2, 3):
          // Inicializar con la posición del servidor la primera vez
          if (!localPrediction.initialized) {
            localPrediction.x = sPlayer.x;
            localPrediction.y = sPlayer.y;
            localPrediction.initialized = true;
          }

          // FASE 2: RECONCILIACIÓN POR HISTORIAL
          // Si tenemos historial, buscamos dónde estábamos hace (ping/2) ms.
          const snapshotTime = Date.now() - (ping > 0 ? ping / 2 : 20);
          
          let pastPrediction = null;
          // Buscar hacia atrás en el buffer circular
          for (let i = 1; i <= posHistLen; i++) {
            const idx = (posHistHead - i + POS_HIST_SIZE) % POS_HIST_SIZE;
            if (posHistBuf[idx] && posHistBuf[idx].time <= snapshotTime) {
              pastPrediction = posHistBuf[idx];
              break;
            }
          }

          if (pastPrediction) {
            const errX = sPlayer.x - pastPrediction.x;
            const errY = sPlayer.y - pastPrediction.y;
            const errorDist = Math.sqrt(errX * errX + errY * errY);

            if (errorDist > 5) {
              if (errorDist > 80) {
                // Snap inmediato (respawn/lag spike)
                localPrediction.x = sPlayer.x;
                localPrediction.y = sPlayer.y;
                posHistLen = 0; posHistHead = 0;
              } else {
                // Corrección suave aplicada a nuestra posición *actual*
                localPrediction.x += errX * 0.15;
                localPrediction.y += errY * 0.15;
              }
            }
          }

          // FASE 1: MATEMÁTICA DE VELOCIDAD UNIFICADA
          // El servidor avanza `localSpeed` píxeles por tick (20Hz).
          // Velocidad en pixeles por segundo:
          const speed_pps = localSpeed * 20; 
          const dt = Math.min(frameDelta / 1000, 0.05); // Segundos, max 50ms
          
          let nextX = localPrediction.x + inputs.x * speed_pps * dt;
          let nextY = localPrediction.y + inputs.y * speed_pps * dt;

          // FASE 3: COLISIÓN VISUAL LOCAL (Con Game Feel)
          // Evaluamos colisiones por eje (slide) - para bloquear movimiento
          const hitInfoX = { id: null };
          const hitInfoY = { id: null };

          if (isWalkableLocal(nextX, localPrediction.y, hitInfoX)) {
            localPrediction.x = nextX;
          }
          if (isWalkableLocal(localPrediction.x, nextY, hitInfoY)) {
            localPrediction.y = nextY;
          }

          // Detección de proximidad real (mismo modelo que servidor) para feedback visual
          // Se dispara en cualquier ángulo de contacto, no solo cuando bloquea eje
          if (inputs.x !== 0 || inputs.y !== 0) {
            const touching = checkTouchingEntities(localPrediction.x, localPrediction.y);
            if (touching.length > 0) {
              // Knockback visual del jugador
              if (!visualBump.active || Date.now() - visualBump.time > 250) {
                visualBump = { active: true, x: -inputs.x * 4, y: -inputs.y * 4, time: Date.now() };
              }
              // Feedback visual por entidad tocada
              for (const hit of touching) {
                // Cooldown de 500ms para el feedback local (igual que el servidor)
                const lastBump = localEntityBumps.get(hit.id);
                if (!lastBump || Date.now() - lastBump > 500) {
                  localEntityBumps.set(hit.id, Date.now());
                }
              }
            }
          }

          // Guardar posición actual en el buffer circular (O(1), sin GC)
          posHistBuf[posHistHead] = { time: Date.now(), x: localPrediction.x, y: localPrediction.y };
          posHistHead = (posHistHead + 1) % POS_HIST_SIZE;
          if (posHistLen < POS_HIST_SIZE) posHistLen++;

          // Calcular coordenadas de render finales (Predicción + Visual Bump temporal)
          let renderX = localPrediction.x;
          let renderY = localPrediction.y;
          
          if (visualBump.active) {
            const age = Date.now() - visualBump.time;
            if (age < 120) {
              const progress = Math.sin((age / 120) * Math.PI); // Onda seno de 0 a 1 a 0
              renderX += visualBump.x * progress;
              renderY += visualBump.y * progress;
            } else {
              visualBump.active = false;
            }
          }

          rPlayer.x = renderX;
          rPlayer.y = renderY;
        } else {
          // Otros jugadores: lerp normal para suavizar snapshots de 20Hz
          rPlayer.x += (sPlayer.x - rPlayer.x) * lerpFactor;
          rPlayer.y += (sPlayer.y - rPlayer.y) * lerpFactor;
        }
      }

      // 2. Calcular cámara con smoothing (FASE 4: ajustado a 0.25 para mejor feel)
      // La cámara persiste entre frames y suaviza los movimientos
      if (myId && renderPlayers[myId]) {
        const p = renderPlayers[myId];
        const targetCameraX = p.x - canvas.width / 2;
        const targetCameraY = p.y - canvas.height / 2;
        cameraX += (targetCameraX - cameraX) * 0.25;
        cameraY += (targetCameraY - cameraY) * 0.25;
      }

      ctx.save();
      ctx.translate(-cameraX, -cameraY);

      // 3. Dibujar mapa por chunks con Viewport Culling (solo chunks visibles)
      // Solicitar chunks si el jugador cambió de chunk
      if (myId && serverWorld.players[myId]) {
        const p = serverWorld.players[myId];
        requestVisibleChunks(p.x, p.y);
      }

      // Calcular qué chunks están en pantalla
      const viewLeft   = cameraX;
      const viewTop    = cameraY;
      const viewRight  = cameraX + canvas.width;
      const viewBottom = cameraY + canvas.height;

      const isVisible = (x, y, margin = 80) => {
        return x >= viewLeft - margin && x <= viewRight + margin &&
               y >= viewTop - margin && y <= viewBottom + margin;
      };

      const chunkStartX = Math.floor(viewLeft   / CHUNK_SIZE);
      const chunkStartY = Math.floor(viewTop    / CHUNK_SIZE);
      const chunkEndX   = Math.floor(viewRight  / CHUNK_SIZE);
      const chunkEndY   = Math.floor(viewBottom / CHUNK_SIZE);

      for (let cy = chunkStartY; cy <= chunkEndY; cy++) {
        for (let cx = chunkStartX; cx <= chunkEndX; cx++) {
          if (cx < 0 || cy < 0) continue;
          const key = `${cx}_${cy}`;
          const chunkCanvas = chunkCanvasCache.get(key);
          if (chunkCanvas) {
            ctx.drawImage(chunkCanvas, cx * CHUNK_SIZE, cy * CHUNK_SIZE);
          }
        }
      }
      profileBlock('renderMap', tMap);

      const tDrops = performance.now();

      // Charcos (suelo) - Siempre debajo de items y entidades
      if (serverWorld.puddles) {
        for (const pid in serverWorld.puddles) {
          const puddle = serverWorld.puddles[pid];
          if (!isVisible(puddle.x, puddle.y)) continue;
          
          if (!puddleLocalSpawnTimes.has(pid)) {
            puddleLocalSpawnTimes.set(pid, Date.now());
          }
          const localSpawnTime = puddleLocalSpawnTimes.get(pid);
          const age = Date.now() - localSpawnTime;
          
          let scale = 1;
          let alpha = 1;
          let offsetY = 0;
          
          if (age < 300) {
            const progress = age / 300;
            offsetY = -30 * (1 - progress); 
            scale = 0.2 + 0.8 * progress;
          } else if (age > 2500) {
            scale = 1 + Math.sin(age * 0.02) * 0.15;
            alpha = 0.7 + Math.sin(age * 0.03) * 0.3;
          }

          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.translate(puddle.x, puddle.y + offsetY);
          ctx.scale(scale, scale);
          if (puddleImgReady) {
            ctx.drawImage(puddleImg, -12, -12, 24, 24); // Tamaño reducido (antes 32x32)
          } else {
            ctx.fillStyle = 'rgba(34, 197, 94, 0.5)';
            ctx.beginPath();
            ctx.arc(0, 0, 12, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }
      }

      // 2.5 Drops en el suelo (se dibujan encima de charcos, pero debajo de entidades)
      ctx.textAlign = 'center';

      if (serverWorld.droppedItems) {
        ctx.font = '18px Arial';
        for (const did in serverWorld.droppedItems) {
          const drop = serverWorld.droppedItems[did];
          if (!drop || !drop.item) continue;
          
          let emoji;
          const slot = drop.item.slot;
          if (slot === 'fruit') {
            emoji = drop.item.emoji || '🍎';
          } else if (slot === 'gold') {
            emoji = '🪙';
          } else if (slot === 'resource') {
            if (drop.item.id === 'superior_essence') emoji = '💎';
            else if (drop.item.id === 'essence') emoji = '✨';
            else if (drop.item.id === 'ore1') emoji = '🟡'; // mineral oro
            else if (drop.item.id === 'ore2') emoji = '🔩'; // mineral hierro
            else if (drop.item.id === 'wood') emoji = '🪵';
            else emoji = '📦';
          } else if (slot === 'weapon') emoji = '⚔️';
          else if (slot === 'chestplate') emoji = '🛡️';
          else if (slot === 'helmet') emoji = '🪖';
          else if (slot === 'ring') emoji = '💍';
          else if (slot === 'amulet') emoji = '📿';
          else if (slot === 'orb') emoji = '🔮';
          else emoji = '📦';
          
          // Usar timestamp LOCAL del cliente para evitar clock drift con el VPS.
          // La primera vez que vemos este drop ID, guardamos Date.now() del cliente.
          if (!dropLocalSpawnTimes.has(did)) {
            dropLocalSpawnTimes.set(did, Date.now());
          }
          const localSpawnTime = dropLocalSpawnTimes.get(did);
          const age = Date.now() - localSpawnTime; // siempre >= 0, sin riesgo de skip
          
          // Edad real desde el servidor (para calcular cuándo titila)
          const DROP_LIFETIME = 45000;
          const serverAge = drop.spawnTime ? (Date.now() - drop.spawnTime) : age;
          const timeLeft = DROP_LIFETIME - serverAge;
          
          let renderX = drop.x;
          let renderY = drop.y;
          let scale = 1;
          let alpha = 1;

          if (timeLeft < 3000 && timeLeft > 0) {
             // Titila SOLO en los últimos 3 segundos de vida
             alpha = 0.3 + 0.7 * Math.abs(Math.sin(Date.now() * 0.012));
          }

          if (age < 500 && drop.spawnX) {
             const progress = age / 500;
             renderX = drop.spawnX + (drop.x - drop.spawnX) * progress;
             renderY = drop.spawnY + (drop.y - drop.spawnY) * progress - Math.sin(progress * Math.PI) * 40;
             scale = 0.5 + progress * 0.5;
          } else {
             renderY += Math.sin(Date.now() / 200 + drop.x) * 3;
          }
          
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.translate(renderX, renderY + 6);
          ctx.scale(scale, scale);
          if ((slot === 'resource') && (drop.item.id === 'ore1' || drop.item.id === 'ore2')) {
            const img = drop.item.id === 'ore1' ? resourceImgs.pisogold : resourceImgs.pisohierro;
            if (img && img.complete && img.naturalWidth > 0) {
              ctx.drawImage(img, -14, -14, 28, 28);
            } else {
              // fallback mientras carga
              const oreEmoji = drop.item.id === 'ore1' ? '🟡' : '🔩';
              ctx.drawImage(getEmojiSprite(oreEmoji, 18), -18, -18);
            }
          } else {
            ctx.drawImage(getEmojiSprite(emoji, 18), -18, -18);
            if (drop.item.name && slot !== 'resource' && slot !== 'gold') {
              ctx.font = 'bold 11px Arial';
              const rColor = drop.item.rarityName === 'legendary' ? '#fbbf24' : // Dorado
                             drop.item.rarityName === 'rare' ? '#c084fc' : // Violeta
                             drop.item.rarityName === 'magic' ? '#60a5fa' : '#ffffff';
              ctx.fillStyle = rColor;
              ctx.shadowColor = rColor;
              ctx.shadowBlur = 5;
              ctx.fillText(drop.item.name, 0, -20);
              ctx.shadowBlur = 0;
              ctx.font = '18px Arial';
            }
          }
          ctx.restore();
        }
      }
      profileBlock('renderDrops', tDrops);

      // Only update targetPos from pointer while dragging AND no archer target lock is active
      if (isPointerDown && !localTargetId && canvasRef.current && myId && serverWorld.players[myId]) {
        const rp = renderPlayers[myId] || serverWorld.players[myId];
        const cx = rp.x - canvasRef.current.width / 2;
        const cy = rp.y - canvasRef.current.height / 2;
        targetPos = { x: pointerScreenPos.x + cx, y: pointerScreenPos.y + cy };
      }
      if (targetPos) updateTargetInput();

      // Cleanup disconnected players
      for (const id in renderPlayers) { if (!serverWorld.players[id]) delete renderPlayers[id]; }

      const tEnt = performance.now();
      // --- Y-Sort: Dibujar todo ordenado de arriba a abajo (profundidad) ---
      const TREE_RENDER_SIZE = 60;
      const TREE_HB_HW = 12;
      const TREE_HB_HH = 7;

      const entities = [];

      // Cofres
      if (clientStaticEntities.chests) {
        for (const cid in clientStaticEntities.chests) {
          const chest = clientStaticEntities.chests[cid];
          if (!isVisible(chest.x, chest.y)) continue;
          entities.push({ type: 'chest', chest, sortY: chest.y + 12 });
        }
      }

      // Árboles
      if (clientStaticEntities.trees) {
        for (const tid in clientStaticEntities.trees) {
          const tree = clientStaticEntities.trees[tid];
          if (!isVisible(tree.x, tree.y, 60)) continue;
          // sortY = base del tronco (fondo del hitbox)
          entities.push({ type: 'tree', id: tid, tree, sortY: tree.y + 30 });
        }
      }

      // Obstáculos (piedras, cactus) se renderizan igual que los árboles
      if (clientStaticEntities.obstacles) {
        for (const oid in clientStaticEntities.obstacles) {
          const obs = clientStaticEntities.obstacles[oid];
          if (!isVisible(obs.x, obs.y, 60)) continue;
          entities.push({ type: 'tree', id: oid, tree: obs, sortY: obs.y + 30 });
        }
      }

      // Jugadores
      for (const id in serverWorld.players) {
        const sPlayer = serverWorld.players[id];
        const rPlayer = renderPlayers[id];
        if (!rPlayer) continue;
        entities.push({ type: 'player', id, sPlayer, rPlayer, sortY: rPlayer.y + 10 });
      }

      // Mobs
      for (const mob of (serverWorld.mobs || [])) {
        if (!mob.alive) continue;
        entities.push({ type: 'mob', mob, sortY: mob.y + 10 });
      }

      // Ordenar de arriba a abajo (Y menor = se dibuja primero = queda atrás)
      entities.sort((a, b) => a.sortY - b.sortY);

      for (const entity of entities) {
        if (entity.type === 'chest') {
          const { chest } = entity;
          ctx.textAlign = 'center';
          let offsetX = 0;
          let offsetY = 0;
          if (myId && chest.lastHitBy && chest.lastHitBy[myId]) {
            if (Date.now() - chest.lastHitBy[myId] < 200) {
              offsetX = (Math.random() - 0.5) * 4;
              offsetY = (Math.random() - 0.5) * 4;
            }
          }
          if (chestImgReady) {
            ctx.drawImage(chestImg, chest.x - 12 + offsetX, chest.y - 12 + offsetY, 24, 24);
          } else {
            ctx.font = '24px Arial';
            ctx.fillText('🧰', chest.x + offsetX, chest.y + 8 + offsetY);
          }

        } else if (entity.type === 'tree') {
          const { id, tree } = entity;
          ctx.textAlign = 'center';
          let offsetX = 0;
          let offsetY = 0;
          
          // Efecto de hit del servidor (cuando alguien mina de verdad)
          if (myId && tree.lastHitBy && tree.lastHitBy[myId]) {
            if (Date.now() - tree.lastHitBy[myId] < 200) {
              offsetX = (Math.random() - 0.5) * 4;
              offsetY = (Math.random() - 0.5) * 4;
            }
          }

          // FASE 3: GAME FEEL - Feedback de minado visual local
          let isLocalBumping = false;
          const bumpTime = localEntityBumps.get(id);
          const age = bumpTime ? Date.now() - bumpTime : 9999;
          if (age < 150) {
            isLocalBumping = true;
            // Shake horizontal rápido
            offsetX += Math.sin(age / 15) * 2;
          } else if (bumpTime) {
            localEntityBumps.delete(id);
          }

          const VARIANT_SIZES = {
            'tree1': { w: 60, h: 97 },   // 514x825 ratio ~1.61
            'tree2': { w: 60, h: 72 },   // 515x614 ratio ~1.19
            'tree3': { w: 60, h: 69 },   // 521x601 ratio ~1.15
            'vetaoro': { w: 40, h: 36 },
            'vetahierro': { w: 40, h: 35 },
            'btree1': { w: 40, h: 40 },
            'cactus1': { w: 30, h: 40 },
            'wall1': { w: 50, h: 25 },
            'wall2': { w: 45, h: 25 },
            'wall3': { w: 45, h: 30 },
            'column1': { w: 35, h: 60 },
            'column2': { w: 35, h: 53 },
            'column3': { w: 35, h: 54 },
          };
          const size = VARIANT_SIZES[tree.variant] || { w: 60, h: 60 };
          const img = treeImgs[tree.variant];
          const ready = treeReadyMap[tree.variant];
          
          if (ready && img) {
            // Anclar la base (borde inferior del sprite) a tree.y + 30
            ctx.drawImage(img, tree.x - size.w / 2 + offsetX, tree.y + 30 - size.h + offsetY, size.w, size.h);
          } else {
            ctx.font = '36px Arial';
            ctx.fillText('🪵', tree.x + offsetX, tree.y + 8 + offsetY);
          }

          // Dibujar el pickaxe animado solo en obstáculos mineables
          if (isLocalBumping && MINEABLE_VARIANTS.has(tree.variant)) {
            ctx.save();
            ctx.font = '16px Arial';
            ctx.globalAlpha = 1 - (age / 150);
            const riseY = (age / 150) * 10;
            ctx.fillText('⛏️', tree.x, tree.y + 30 - size.h - 10 - riseY);
            ctx.restore();
          }

        } else if (entity.type === 'player') {
          const { id, sPlayer, rPlayer } = entity;

          // ===== TAP HITBOX INDICATOR (visible target zone) =====
          const myClassForHitbox = myId && serverWorld.players[myId] ? serverWorld.players[myId].charClass : null;
          if (id !== myId && (myClassForHitbox === 'Arquero' || myClassForHitbox === 'Mago' || myClassForHitbox === 'Lightning')) {
            const pCX = rPlayer.x + 7;
            const pCY = rPlayer.y + 7;
            const isCurrentTarget = id === localTargetId;
            ctx.save();
            ctx.beginPath();
            ctx.arc(pCX, pCY, 50, 0, Math.PI * 2);
            ctx.fillStyle = isCurrentTarget
              ? 'rgba(255, 80, 80, 0.07)'
              : 'rgba(255, 255, 255, 0.04)';
            ctx.fill();
            ctx.strokeStyle = isCurrentTarget
              ? 'rgba(255, 80, 80, 0.25)'
              : 'rgba(255, 255, 255, 0.12)';
            ctx.lineWidth = 1;
            ctx.setLineDash([4, 5]);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.restore();
          }

          // Sprite del jugador
          if (playerImgReady && playerImg.complete && playerImg.naturalWidth > 0) {
            const PLAYER_DIRECTION_ROW = { down: 0, up: 1, left: 2, right: 3 };
            const row = PLAYER_DIRECTION_ROW[sPlayer.direction || 'down'] ?? 0;
            const col = sPlayer.frame || 0;
            const FRAME_SIZE = 256;
            ctx.drawImage(
              playerImg,
              col * FRAME_SIZE, row * FRAME_SIZE, FRAME_SIZE, FRAME_SIZE,
              rPlayer.x - 9, rPlayer.y - 18, 32, 32
            );
          } else {
            ctx.fillStyle = sPlayer.color;
            ctx.beginPath();
            ctx.roundRect(rPlayer.x, rPlayer.y, 14, 14, 2);
            ctx.fill();
          }

          // Nombre de jugador
          ctx.fillStyle = id === myId ? '#a5b4fc' : '#ffffff';
          ctx.font = id === myId ? 'bold 11px Arial' : '10px Arial';
          ctx.textAlign = 'center';
          const displayName = sPlayer.name || (id === myId ? 'Tú' : id.substring(0, 4));
          ctx.fillText(displayName, rPlayer.x + 7, rPlayer.y - 32);

          // Level badge
          const lvl = sPlayer.level || 1;
          ctx.fillStyle = 'rgba(0,0,0,0.65)';
          ctx.beginPath();
          ctx.roundRect(rPlayer.x + 15, rPlayer.y - 36, 18, 12, 3);
          ctx.fill();
          ctx.fillStyle = '#ffd700';
          ctx.font = 'bold 8px Arial';
          ctx.textAlign = 'center';
          ctx.fillText('L' + lvl, rPlayer.x + 24, rPlayer.y - 26);

          // HP bar
          const maxHp = (sPlayer.statsTotal && sPlayer.statsTotal.maxHp) || sPlayer.maxHp || 100;
          const hpPercent = Math.max(0, sPlayer.hp / maxHp);
          ctx.fillStyle = '#550000';
          ctx.fillRect(rPlayer.x - 5, rPlayer.y - 26, 20, 4);
          ctx.fillStyle = hpPercent > 0.5 ? '#00dd00' : hpPercent > 0.25 ? '#ffaa00' : '#ff2200';
          ctx.fillRect(rPlayer.x - 5, rPlayer.y - 26, 20 * hpPercent, 4);
          ctx.strokeStyle = '#000';
          ctx.lineWidth = 1;
          ctx.strokeRect(rPlayer.x - 5, rPlayer.y - 26, 20, 4);

        } else if (entity.type === 'mob') {
          const { mob } = entity;
          const scale = mob.isElite ? 1.25 : 1.0;

          // ===== TAP HITBOX INDICATOR (visible target zone) =====
          const myClassForHitbox = myId && serverWorld.players[myId] ? serverWorld.players[myId].charClass : null;
          if (myClassForHitbox === 'Arquero' || myClassForHitbox === 'Mago' || myClassForHitbox === 'Lightning' || myClassForHitbox === 'Ice' || myClassForHitbox === 'Fire') {
            const mobCX = mob.x + 11;
            const mobCY = mob.y + 7;
            const isCurrentTarget = mob.id === localTargetId;
            ctx.save();
            ctx.beginPath();
            ctx.arc(mobCX, mobCY, 50, 0, Math.PI * 2);
            ctx.fillStyle = isCurrentTarget
              ? 'rgba(255, 80, 80, 0.07)'
              : 'rgba(255, 255, 255, 0.04)';
            ctx.fill();
            ctx.strokeStyle = isCurrentTarget
              ? 'rgba(255, 80, 80, 0.25)'
              : 'rgba(255, 255, 255, 0.12)';
            ctx.lineWidth = 1;
            ctx.setLineDash([4, 5]);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.restore();
          }

          // ===== SPRITE (scaled for elite) =====
          ctx.save();
          ctx.translate(mob.x + 11, mob.y + 7);
          ctx.scale(scale, scale);
          ctx.translate(-(mob.x + 11), -(mob.y + 7));

          if (mob.type === 'ghost') {
            if (ghostImgReady) {
              const row = DIRECTION_ROW[mob.direction] ?? 0;
              const col = mob.frame || 0;
              const FRAME_SIZE = 32;
              ctx.drawImage(ghostImg,
                col * FRAME_SIZE, row * FRAME_SIZE, FRAME_SIZE, FRAME_SIZE,
                mob.x - 3, mob.y - 15, 28, 28
              );
            } else {
              ctx.fillStyle = '#9333ea';
              ctx.beginPath();
              ctx.arc(mob.x + 11, mob.y + 7, 8, 0, Math.PI * 2);
              ctx.fill();
            }
          } else if (mob.type === 'skeleton') {
            if (skeletonImgReady) {
              const row = DIRECTION_ROW[mob.direction] ?? 0;
              const col = mob.frame || 0;
              const FRAME_SIZE = 256;
              ctx.drawImage(skeletonImg,
                col * FRAME_SIZE, row * FRAME_SIZE, FRAME_SIZE, FRAME_SIZE,
                mob.x - 10, mob.y - 24, 40, 40
              );
            } else {
              ctx.fillStyle = '#d4b896';
              ctx.beginPath();
              ctx.arc(mob.x + 11, mob.y + 7, 8, 0, Math.PI * 2);
              ctx.fill();
            }
          } else if (mob.type === 'golem') {
            if (golemImgReady) {
              const row = DIRECTION_ROW[mob.direction] ?? 0;
              const col = mob.frame || 0;
              const FRAME_SIZE = 32;
              ctx.drawImage(golemImg,
                col * FRAME_SIZE, row * FRAME_SIZE, FRAME_SIZE, FRAME_SIZE,
                mob.x - 12, mob.y - 26, 48, 48
              );
            } else {
              ctx.fillStyle = '#dc2626';
              ctx.beginPath();
              ctx.arc(mob.x + 11, mob.y + 7, 14, 0, Math.PI * 2);
              ctx.fill();
            }
          } else {
            if (slimeImgReady) {
              const row = DIRECTION_ROW[mob.direction] ?? 0;
              const col = mob.frame || 0;
              const FRAME_SIZE = 25;
              ctx.drawImage(slimeImg,
                col * FRAME_SIZE, row * FRAME_SIZE, FRAME_SIZE, FRAME_SIZE,
                mob.x - 4, mob.y - 16, 30, 30
              );
            } else {
              ctx.fillStyle = '#22c55e';
              ctx.beginPath();
              ctx.arc(mob.x + 11, mob.y + 7, 8, 0, Math.PI * 2);
              ctx.fill();
            }
          }
          ctx.restore();
          // ===== NET ROOT AURA =====
          if (mob.rootedUntil && Date.now() < mob.rootedUntil) {
            const mcx = mob.x + 11;
            const mcy = mob.y + 7;
            const rootT = Date.now();
            
            ctx.save();
            ctx.translate(mcx, mcy);
            
            // Halo sutil en el suelo
            const haloGrad = ctx.createRadialGradient(0, 5 * scale, 0, 0, 5 * scale, 28 * scale);
            haloGrad.addColorStop(0, 'rgba(34, 197, 94, 0.4)');
            haloGrad.addColorStop(1, 'rgba(34, 197, 94, 0)');
            ctx.beginPath();
            ctx.ellipse(0, 5 * scale, 28 * scale, 14 * scale, 0, 0, Math.PI * 2);
            ctx.fillStyle = haloGrad;
            ctx.fill();

            // Dibujar líneas entrelazadas de red sobre el mob
            ctx.strokeStyle = 'rgba(74, 222, 128, 0.9)';
            ctx.lineWidth = 1.5;
            ctx.shadowColor = '#22c55e';
            ctx.shadowBlur = 4;
            
            // Movimiento muy leve de forcejeo
            const struggle = Math.sin(rootT / 40) * 1;
            
            const lines = 8;
            const expandR = 24 * scale;
            for (let li = 0; li < lines; li++) {
              const angle = (Math.PI * 2 / lines) * li + (struggle * 0.1);
              ctx.beginPath();
              ctx.moveTo(0, 0);
              ctx.lineTo(Math.cos(angle) * expandR, Math.sin(angle) * expandR * 0.7); // achatado
              ctx.stroke();
            }
            
            // Círculos de la red (telaraña)
            for (let ci = 1; ci <= 3; ci++) {
              ctx.beginPath();
              ctx.ellipse(0, 0, expandR * (ci / 3), expandR * 0.7 * (ci / 3), 0, 0, Math.PI * 2);
              ctx.strokeStyle = `rgba(74, 222, 128, ${1.0 / ci})`;
              ctx.stroke();
            }
            
            ctx.restore();
          }

          // ===== CHAIN LIGHTNING VISUAL =====
          if (mob.chainLightningUntil && Date.now() < mob.chainLightningUntil && mob.chainLightningFrom) {
            const fx = mob.chainLightningFrom.x;
            const fy = mob.chainLightningFrom.y;
            const tx = mob.x + 11;
            const ty = mob.y + 7;
            const alpha = Math.max(0, Math.min(1.0, (mob.chainLightningUntil - Date.now()) / 150));
            const dx = tx - fx;
            const dy = ty - fy;
            const dist = Math.sqrt(dx * dx + dy * dy);
            if (dist > 2) {
              ctx.save();
              ctx.globalAlpha = alpha;
              const segments = Math.max(4, Math.floor(dist / 14));
              const nx = -dy / dist;
              const ny = dx / dist;
              ctx.beginPath();
              ctx.moveTo(fx, fy);
              for (let i = 1; i < segments; i++) {
                const t2 = i / segments;
                const bx = fx + dx * t2;
                const by = fy + dy * t2;
                const jitter = Math.sin(t2 * Math.PI) * (6 + Math.random() * 8);
                const off = (Math.random() - 0.5) * jitter;
                ctx.lineTo(bx + nx * off, by + ny * off);
              }
              ctx.lineTo(tx, ty);
              ctx.strokeStyle = 'rgba(74, 222, 128, 0.9)';
              ctx.lineWidth = 6;
              ctx.shadowColor = '#22c55e';
              ctx.shadowBlur = 20;
              ctx.stroke();
              ctx.strokeStyle = '#bbf7d0';
              ctx.lineWidth = 3;
              ctx.shadowBlur = 6;
              ctx.stroke();
              ctx.strokeStyle = '#ffffff';
              ctx.lineWidth = 1.5;
              ctx.shadowBlur = 0;
              ctx.stroke();
              ctx.beginPath();
              ctx.arc(tx, ty, 8 + Math.random() * 4, 0, Math.PI * 2);
              ctx.fillStyle = 'rgba(134, 239, 172, 0.7)';
              ctx.shadowColor = '#22c55e';
              ctx.shadowBlur = 16;
              ctx.fill();
              ctx.restore();
            }
          }

          // ===== ICE SLOW AURA =====
          if (mob.slowedUntil && Date.now() < mob.slowedUntil) {
            const mcx = mob.x + 11;
            const mcy = mob.y + 7;
            const auraT = Date.now();
            const auraPulse = 0.35 + Math.sin(auraT / 80) * 0.15;
            ctx.save();
            // Outer frost glow
            const frozenGrad = ctx.createRadialGradient(mcx, mcy, 0, mcx, mcy, 18 * scale);
            frozenGrad.addColorStop(0, `rgba(125, 211, 252, ${auraPulse})`);
            frozenGrad.addColorStop(0.6, `rgba(56, 189, 248, ${auraPulse * 0.5})`);
            frozenGrad.addColorStop(1, 'rgba(14, 165, 233, 0)');
            ctx.beginPath();
            ctx.arc(mcx, mcy, 18 * scale, 0, Math.PI * 2);
            ctx.fillStyle = frozenGrad;
            ctx.fill();
            // Snowflake icon above mob
            ctx.font = `bold ${8 * scale}px Arial`;
            ctx.textAlign = 'center';
            ctx.fillStyle = `rgba(186, 230, 253, ${auraPulse + 0.2})`;
            ctx.shadowColor = '#7dd3fc';
            ctx.shadowBlur = 6;
            ctx.fillText('❄', mcx, mcy - 20 * scale);
            ctx.shadowBlur = 0;
            ctx.restore();
          }

          // ===== FIRE BURN AURA =====
          if (mob.burningUntil && Date.now() < mob.burningUntil) {
            const mcx = mob.x + 11;
            const mcy = mob.y + 7;
            const fireT = Date.now();
            const firePulse = 0.4 + Math.sin(fireT / 60) * 0.2;
            ctx.save();

            // Outer fire glow (ondulante)
            const burnGrad = ctx.createRadialGradient(mcx, mcy, 0, mcx, mcy, 20 * scale);
            burnGrad.addColorStop(0, `rgba(251, 146, 60, ${firePulse + 0.1})`);
            burnGrad.addColorStop(0.5, `rgba(220, 38, 38, ${firePulse * 0.6})`);
            burnGrad.addColorStop(1, 'rgba(127, 29, 29, 0)');
            ctx.beginPath();
            ctx.arc(mcx, mcy, 20 * scale, 0, Math.PI * 2);
            ctx.fillStyle = burnGrad;
            ctx.fill();

            // Llamas animadas (pequeños arcos sobre el mob)
            const numFlames = 4;
            for (let f = 0; f < numFlames; f++) {
              const fAngle = (fireT / 180 + (f * Math.PI * 2) / numFlames) % (Math.PI * 2);
              const fr = (13 + Math.sin(fireT / 80 + f) * 3) * scale;
              const fx = mcx + Math.cos(fAngle) * fr * 0.6;
              const fy = mcy + Math.sin(fAngle) * fr * 0.4 - 4 * scale; // ligeramente arriba
              ctx.beginPath();
              ctx.arc(fx, fy, (2 + Math.sin(fireT / 50 + f * 1.3)) * scale, 0, Math.PI * 2);
              ctx.fillStyle = f % 2 === 0
                ? `rgba(251, 191, 36, ${firePulse + 0.3})`
                : `rgba(239, 68, 68, ${firePulse + 0.2})`;
              ctx.fill();
            }

            // Icono 🔥 sobre el mob
            ctx.font = `bold ${9 * scale}px Arial`;
            ctx.textAlign = 'center';
            ctx.shadowColor = '#f97316';
            ctx.shadowBlur = 8;
            ctx.fillStyle = `rgba(255, 200, 50, ${firePulse + 0.4})`;
            ctx.fillText('\uD83D\uDD25', mcx, mcy - 22 * scale);
            ctx.shadowBlur = 0;
            ctx.restore();
          }

          // ===== ELITE NAME in RED above everything =====
          if (mob.isElite) {
            const eliteNames = { slime: 'ELITE SLIME', ghost: 'ELITE GHOST', skeleton: 'ELITE SKELETON', golem: 'ELITE GOLEM' };
            const eName = eliteNames[mob.type] || 'ELITE';
            ctx.font = 'bold 9px Arial';
            ctx.textAlign = 'center';
            const nameW = ctx.measureText(eName).width + 8;
            
            // Red background pill
            ctx.fillStyle = 'rgba(180, 0, 0, 0.8)';
            ctx.beginPath();
            ctx.roundRect(mob.x + 11 - nameW / 2, mob.y - 58, nameW, 14, 4);
            ctx.fill();
            
            // Name text
            ctx.fillStyle = '#ffffff';
            ctx.fillText(eName, mob.x + 11, mob.y - 47);
          }

          // ===== LEVEL BADGE =====
          const mLvl = mob.level || 1;
          const myPlayer = serverWorld.players[socketRef.current?.id] || {};
          const pLvl = myPlayer.level || 1;
          const lvlDiff = mLvl - pLvl;
          
          let lvlColor = '#ffffff';
          if (mob.isElite) lvlColor = '#ff4444';
          else if (lvlDiff >= 5) lvlColor = '#ef4444';
          else if (lvlDiff <= -5) lvlColor = '#9ca3af';
          else if (lvlDiff >= 2) lvlColor = '#f97316';
          
          const txt = (mob.isElite ? '⚔ L' : 'L') + mLvl;
          ctx.font = 'bold 8px Arial';
          const txtWidth = ctx.measureText(txt).width + 10;
          
          ctx.fillStyle = mob.isElite ? 'rgba(100,0,0,0.75)' : 'rgba(0,0,0,0.65)';
          ctx.beginPath();
          ctx.roundRect(mob.x + 11 - txtWidth/2, mob.y - 46, txtWidth, 12, 3);
          ctx.fill();
          
          ctx.fillStyle = lvlColor;
          ctx.textAlign = 'center';
          ctx.fillText(txt, mob.x + 11, mob.y - 36);

          // ===== HP BAR =====
          const mobHpPct = Math.max(0, mob.hp / mob.maxHp);
          const barW = 24 * scale;
          ctx.fillStyle = '#550000';
          ctx.fillRect(mob.x + 11 - barW/2, mob.y - 32, barW, 4);
          ctx.fillStyle = mobHpPct > 0.5 ? '#00dd00' : mobHpPct > 0.25 ? '#ffaa00' : '#ff2200';
          ctx.fillRect(mob.x + 11 - barW/2, mob.y - 32, barW * mobHpPct, 4);
          ctx.strokeStyle = '#000';
          ctx.lineWidth = 1;
          ctx.strokeRect(mob.x + 11 - barW/2, mob.y - 32, barW, 4);
        }
      }

      // Hit effects
      const now = Date.now();
      for (let i = hits.length - 1; i >= 0; i--) {
        const hit = hits[i];
        const age = now - hit.time;
        if (age > 350) { hits.splice(i, 1); }
        else if (typeof hit.px === 'number' && typeof hit.py === 'number' && !isNaN(hit.px) && !isNaN(hit.py)) {
          const alpha = 1 - age / 350;
          const radius = 8 + (age / 350) * 20;
          ctx.beginPath();
          ctx.arc(hit.px, hit.py, radius, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(255,80,0,' + alpha + ')';
          ctx.fill();
          ctx.font = 'bold ' + Math.floor(14 + age / 25) + 'px Arial';
          ctx.fillStyle = 'rgba(255,255,0,' + alpha + ')';
          ctx.textAlign = 'center';
          ctx.fillText('💥', hit.px, hit.py - age / 9);
        } else {
          hits.splice(i, 1); // Remove invalid hits to prevent memory leaks
        }
      }

      // Dibujar marcador de tap-to-move si existe targetPos y no estamos manteniendo apretado
      if (targetPos && !isPointerDown) {
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        const pulse = Math.sin(Date.now() / 150) * 2;
        ctx.arc(targetPos.x, targetPos.y, 8 + pulse, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
        ctx.fill();
        // Crucecita interna
        ctx.beginPath();
        ctx.moveTo(targetPos.x - 4, targetPos.y);
        ctx.lineTo(targetPos.x + 4, targetPos.y);
        ctx.moveTo(targetPos.x, targetPos.y - 4);
        ctx.lineTo(targetPos.x, targetPos.y + 4);
        ctx.stroke();
        ctx.restore();
      }

      // --- RANGED CLASS: Range Indicator & Target Reticle ---
      const myClass = myId && serverWorld.players[myId] ? serverWorld.players[myId].charClass : null;
      const isRangedClass = myClass === 'Arquero' || myClass === 'Mago' || myClass === 'Lightning' || myClass === 'Ice' || myClass === 'Fire';
      const classRange = myClass === 'Mago' ? 180 : (myClass === 'Lightning' || myClass === 'Ice') ? 220 : myClass === 'Fire' ? 230 : 250;

      if (isRangedClass && myId && serverWorld.players[myId]) {
        const p = serverWorld.players[myId];
        const pcx = p.x + 10;
        const pcy = p.y + 10;

        // Range circle
        ctx.save();
        ctx.beginPath();
        ctx.arc(pcx, pcy, classRange, 0, Math.PI * 2);
        ctx.fillStyle = myClass === 'Mago' ? 'rgba(160, 40, 255, 0.04)' : myClass === 'Lightning' ? 'rgba(234, 179, 8, 0.05)' : 'rgba(255, 255, 255, 0.03)';
        ctx.fill();
        ctx.strokeStyle = myClass === 'Mago' ? 'rgba(180, 60, 255, 0.35)' : myClass === 'Lightning' ? 'rgba(250, 204, 21, 0.5)' : 'rgba(255, 255, 255, 0.3)';
        ctx.setLineDash([5, 5]);
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();

        // Target reticle
        if (localTargetId) {
          const targetMob = (serverWorld.mobs || []).find(m => m.id === localTargetId);
          if (targetMob && targetMob.alive) {
            const mcx = targetMob.x + 11;
            const mcy = targetMob.y + 7;
            const dist = Math.sqrt(Math.pow(mcx - pcx, 2) + Math.pow(mcy - pcy, 2));
            const inRange = dist <= classRange;
            const t = Date.now();
            const pulse = Math.sin(t / 200) * 3;
            const rotAngle = (t / 800) % (Math.PI * 2);

            ctx.save();
            ctx.translate(mcx, mcy);
            ctx.rotate(rotAngle);

            if (myClass === 'Mago') {
              ctx.strokeStyle = inRange ? 'rgba(200, 80, 255, 0.95)' : 'rgba(255, 80, 80, 0.95)';
              ctx.lineWidth = 2;
              ctx.beginPath();
              ctx.arc(0, 0, 14 + pulse, 0, Math.PI * 2);
              ctx.stroke();
              ctx.fillStyle = inRange ? 'rgba(180, 60, 255, 0.12)' : 'rgba(255, 80, 80, 0.08)';
              ctx.fill();
            } else if (myClass === 'Lightning') {
              ctx.strokeStyle = inRange ? 'rgba(250, 204, 21, 0.95)' : 'rgba(255, 80, 80, 0.95)';
              ctx.lineWidth = 2;
              ctx.beginPath();
              ctx.arc(0, 0, 14 + pulse, 0, Math.PI * 2);
              ctx.stroke();
              ctx.fillStyle = inRange ? 'rgba(250, 204, 21, 0.15)' : 'rgba(255, 80, 80, 0.08)';
              ctx.fill();
            } else {
              ctx.strokeStyle = inRange ? 'rgba(34, 197, 94, 0.95)' : 'rgba(255, 80, 80, 0.95)';
              ctx.lineWidth = 2;
              ctx.beginPath();
              ctx.arc(0, 0, 14 + pulse, 0, Math.PI * 2);
              ctx.stroke();
            }

            const r = 14 + pulse;
            const tick = 5;
            for (let i = 0; i < 4; i++) {
              const a = (Math.PI / 2) * i;
              ctx.beginPath();
              ctx.moveTo(Math.cos(a) * (r - tick), Math.sin(a) * (r - tick));
              ctx.lineTo(Math.cos(a) * (r + tick), Math.sin(a) * (r + tick));
              ctx.stroke();
            }
            ctx.restore();
          }
        }
      }

      // --- PROJECTILE RENDERING (Archer arrows + Mage orbs) ---
      if (serverWorld.projectiles) {
        for (const projId in serverWorld.projectiles) {
          const proj = serverWorld.projectiles[projId];
          if (!proj) continue;

          if (proj.type === 'lightning') {
            // === LIGHTNING BEAM: Rayo amarillo eléctrico que se estira y desvanece ===
            const now = Date.now();
            const elapsed = now - (proj.clientSpawnTime || proj.spawnTime || now);
            const duration = proj.duration || 250;
            if (elapsed > duration) continue;

            const progress = Math.min(1.0, elapsed / 70); // se estira al 100% en 70ms
            const alpha = Math.max(0, Math.min(1.0, (duration - elapsed) / 120)); // desvanece en los últimos 120ms

            const sx = proj.startX !== undefined ? proj.startX : proj.x;
            const sy = proj.startY !== undefined ? proj.startY : proj.y;
            const tx = proj.targetX !== undefined ? proj.targetX : proj.x;
            const ty = proj.targetY !== undefined ? proj.targetY : proj.y;

            const curTx = sx + (tx - sx) * progress;
            const curTy = sy + (ty - sy) * progress;

            const dx = curTx - sx;
            const dy = curTy - sy;
            const dist = Math.sqrt(dx * dx + dy * dy);

            if (dist > 2) {
              ctx.save();
              ctx.globalAlpha = alpha;

              const segments = Math.max(4, Math.floor(dist / 18));
              const nx = -dy / dist;
              const ny = dx / dist;

              ctx.beginPath();
              ctx.moveTo(sx, sy);

              for (let i = 1; i < segments; i++) {
                const t = i / segments;
                const basePx = sx + dx * t;
                const basePy = sy + dy * t;
                const jitterMag = Math.sin(t * Math.PI) * (10 + Math.random() * 12);
                const offset = (Math.random() - 0.5) * jitterMag;
                const px = basePx + nx * offset;
                const py = basePy + ny * offset;
                ctx.lineTo(px, py);
              }
              ctx.lineTo(curTx, curTy);

              // Brillo exterior amarillo
              ctx.strokeStyle = 'rgba(250, 204, 21, 0.7)';
              ctx.lineWidth = 6;
              ctx.shadowColor = '#fbbf24';
              ctx.shadowBlur = 12;
              ctx.stroke();

              // Línea media amarilla brillante
              ctx.strokeStyle = '#fef08a';
              ctx.lineWidth = 3;
              ctx.stroke();

              // Núcleo blanco
              ctx.strokeStyle = '#ffffff';
              ctx.lineWidth = 1.5;
              ctx.stroke();

              // Destello de impacto al llegar al objetivo
              if (progress >= 0.95) {
                ctx.beginPath();
                ctx.arc(curTx, curTy, 10 + Math.random() * 6, 0, Math.PI * 2);
                ctx.fillStyle = 'rgba(254, 240, 138, 0.6)';
                ctx.shadowColor = '#facc15';
                ctx.shadowBlur = 16;
                ctx.fill();

                for (let sp = 0; sp < 4; sp++) {
                  const sa = Math.random() * Math.PI * 2;
                  const sl = 8 + Math.random() * 10;
                  ctx.beginPath();
                  ctx.moveTo(curTx, curTy);
                  ctx.lineTo(curTx + Math.cos(sa) * sl, curTy + Math.sin(sa) * sl);
                  ctx.strokeStyle = '#ffffff';
                  ctx.lineWidth = 1.5;
                  ctx.stroke();
                }
              }

              ctx.restore();
            }
            continue;
          }

          if (proj.type === 'chain_lightning') {
            // === CHAIN LIGHTNING: rayo verde-amarillo que salta de mob a mob ===
            const now = Date.now();
            const elapsed = now - (proj.clientSpawnTime || proj.spawnTime || now);
            const duration = proj.duration || 250;
            if (elapsed > duration) continue;

            const progress = Math.min(1.0, elapsed / 80);
            const alpha = Math.max(0, Math.min(1.0, (duration - elapsed) / 100));

            const sx = proj.startX;
            const sy = proj.startY;
            const tx = proj.targetX;
            const ty = proj.targetY;
            if (sx === undefined || tx === undefined) continue;

            const curTx = sx + (tx - sx) * progress;
            const curTy = sy + (ty - sy) * progress;
            const dx = curTx - sx;
            const dy = curTy - sy;
            const dist = Math.sqrt(dx * dx + dy * dy);

            if (dist > 2) {
              ctx.save();
              ctx.globalAlpha = alpha;

              const segments = Math.max(4, Math.floor(dist / 14));
              const nx = -dy / dist;
              const ny = dx / dist;

              ctx.beginPath();
              ctx.moveTo(sx, sy);
              for (let i = 1; i < segments; i++) {
                const t2 = i / segments;
                const basePx = sx + dx * t2;
                const basePy = sy + dy * t2;
                const jitter = Math.sin(t2 * Math.PI) * (8 + Math.random() * 10);
                const offset = (Math.random() - 0.5) * jitter;
                ctx.lineTo(basePx + nx * offset, basePy + ny * offset);
              }
              ctx.lineTo(curTx, curTy);

              // Glow exterior verde
              ctx.strokeStyle = 'rgba(74, 222, 128, 0.7)';
              ctx.lineWidth = 5;
              ctx.shadowColor = '#22c55e';
              ctx.shadowBlur = 14;
              ctx.stroke();

              // Línea interior amarillo-verde
              ctx.strokeStyle = '#bbf7d0';
              ctx.lineWidth = 2.5;
              ctx.stroke();

              // Núcleo blanco
              ctx.strokeStyle = '#ffffff';
              ctx.lineWidth = 1;
              ctx.stroke();

              if (progress >= 0.9) {
                ctx.beginPath();
                ctx.arc(curTx, curTy, 8 + Math.random() * 5, 0, Math.PI * 2);
                ctx.fillStyle = 'rgba(134, 239, 172, 0.6)';
                ctx.shadowColor = '#22c55e';
                ctx.shadowBlur = 14;
                ctx.fill();
              }

              ctx.restore();
            }
            continue;
          }

          if (proj.type === 'net') {
            // === NET: red verde que vuela y se expande al impactar ===
            const now = Date.now();
            const elapsed = now - (proj.clientSpawnTime || proj.spawnTime || now);
            const duration = proj.duration || 500;
            if (elapsed > duration) continue;

            const sx = proj.startX;
            const sy = proj.startY;
            const tx = proj.targetX;
            const ty = proj.targetY;
            if (sx === undefined || tx === undefined) continue;

            const flyDuration = duration * 0.5; // primera mitad: vuela
            const expandDuration = duration * 0.5; // segunda mitad: se expande

            if (elapsed < flyDuration) {
              // FASE 1: red viajando como proyectil
              const t2 = elapsed / flyDuration;
              const cx = sx + (tx - sx) * t2;
              const cy = sy + (ty - sy) * t2;
              const alpha = 0.9;

              ctx.save();
              ctx.globalAlpha = alpha;
              ctx.translate(cx, cy);

              // Nodo central
              ctx.beginPath();
              ctx.arc(0, 0, 3, 0, Math.PI * 2);
              ctx.fillStyle = '#22c55e';
              ctx.shadowColor = '#4ade80';
              ctx.shadowBlur = 8;
              ctx.fill();

              // Hilos de la red
              const lines = 8;
              const lineLen = 9;
              ctx.strokeStyle = 'rgba(74, 222, 128, 0.9)';
              ctx.lineWidth = 1.5;
              for (let li = 0; li < lines; li++) {
                const angle = (Math.PI * 2 / lines) * li;
                ctx.beginPath();
                ctx.moveTo(0, 0);
                ctx.lineTo(Math.cos(angle) * lineLen, Math.sin(angle) * lineLen);
                ctx.stroke();
              }
              // Círculos concéntricos
              for (let ci = 1; ci <= 3; ci++) {
                ctx.beginPath();
                ctx.arc(0, 0, lineLen * (ci / 2), 0, Math.PI * 2);
                ctx.strokeStyle = `rgba(74, 222, 128, ${0.6 / ci})`;
                ctx.lineWidth = 1;
                ctx.stroke();
              }

              ctx.restore();
            } else {
              // FASE 2: red expandiéndose en el objetivo
              const t2 = (elapsed - flyDuration) / expandDuration;
              const expandR = 4 + t2 * 20;
              const alpha = Math.max(0, 1 - t2);

              ctx.save();
              ctx.globalAlpha = alpha;
              ctx.translate(tx, ty);

              // Red expandida: líneas radiales
              const lines = 8;
              ctx.strokeStyle = 'rgba(74, 222, 128, 0.85)';
              ctx.lineWidth = 1.5;
              ctx.shadowColor = '#22c55e';
              ctx.shadowBlur = 6;
              for (let li = 0; li < lines; li++) {
                const angle = (Math.PI * 2 / lines) * li;
                ctx.beginPath();
                ctx.moveTo(0, 0);
                ctx.lineTo(Math.cos(angle) * expandR, Math.sin(angle) * expandR);
                ctx.stroke();
              }
              // Círculos de la red
              for (let ci = 1; ci <= 3; ci++) {
                ctx.beginPath();
                ctx.arc(0, 0, expandR * (ci / 3), 0, Math.PI * 2);
                ctx.strokeStyle = `rgba(74, 222, 128, ${alpha * 0.7})`;
                ctx.lineWidth = 1;
                ctx.stroke();
              }

              ctx.restore();
            }
            continue;
          }

          if (proj.type === 'orb') {
            // === MAGE ORB: bola mágica violeta con glow ===
            const t = Date.now();
            const pulse = Math.sin(t / 120) * 1.5;
            const orbR = 6 + pulse;

            ctx.save();
            ctx.translate(proj.x, proj.y);

            // Outer glow
            const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, orbR * 2.8);
            glow.addColorStop(0, 'rgba(180, 60, 255, 0.55)');
            glow.addColorStop(0.5, 'rgba(120, 20, 200, 0.25)');
            glow.addColorStop(1, 'rgba(80, 0, 160, 0)');
            ctx.beginPath();
            ctx.arc(0, 0, orbR * 2.8, 0, Math.PI * 2);
            ctx.fillStyle = glow;
            ctx.fill();

            // Core orb
            const core = ctx.createRadialGradient(-orbR * 0.3, -orbR * 0.3, 0, 0, 0, orbR);
            core.addColorStop(0, '#f0aaff');
            core.addColorStop(0.4, '#c050ff');
            core.addColorStop(1, '#6a00cc');
            ctx.beginPath();
            ctx.arc(0, 0, orbR, 0, Math.PI * 2);
            ctx.fillStyle = core;
            ctx.fill();

            // Highlight shine
            ctx.beginPath();
            ctx.arc(-orbR * 0.3, -orbR * 0.35, orbR * 0.28, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(255,255,255,0.55)';
            ctx.fill();

            // Sparkle particles orbiting
            const numSparks = 4;
            const sparkAngle = (t / 300) % (Math.PI * 2);
            for (let s = 0; s < numSparks; s++) {
              const sa = sparkAngle + (Math.PI * 2 / numSparks) * s;
              const sr = orbR * 1.6;
              const sx = Math.cos(sa) * sr;
              const sy = Math.sin(sa) * sr;
              ctx.beginPath();
              ctx.arc(sx, sy, 1.5, 0, Math.PI * 2);
              ctx.fillStyle = 'rgba(220, 140, 255, 0.9)';
              ctx.fill();
            }

            ctx.restore();

          } else if (proj.type === 'ice_shard') {
            // === ICE SHARD: fragmento de hielo cristalino azul ===
            const angle = Math.atan2(proj.vy, proj.vx);
            const tIce = Date.now();
            const iceGlow = 0.7 + Math.sin(tIce / 90) * 0.3; // pulso suave

            ctx.save();
            ctx.translate(proj.x, proj.y);
            ctx.rotate(angle);

            // Halo exterior (glow de hielo)
            ctx.beginPath();
            ctx.arc(0, 0, 10, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(100, 200, 255, ${iceGlow * 0.25})`;
            ctx.shadowColor = '#7dd3fc';
            ctx.shadowBlur = 14;
            ctx.fill();
            ctx.shadowBlur = 0;

            // Cuerpo del cristal (rombo alargado)
            ctx.beginPath();
            ctx.moveTo(11, 0);      // punta delantera
            ctx.lineTo(4, -3.5);
            ctx.lineTo(-9, 0);      // cola
            ctx.lineTo(4, 3.5);
            ctx.closePath();
            const shardGrad = ctx.createLinearGradient(-9, 0, 11, 0);
            shardGrad.addColorStop(0, '#bfefff');
            shardGrad.addColorStop(0.4, '#7dd3fc');
            shardGrad.addColorStop(1, '#38bdf8');
            ctx.fillStyle = shardGrad;
            ctx.fill();

            // Borde cristalino
            ctx.strokeStyle = 'rgba(224, 247, 255, 0.9)';
            ctx.lineWidth = 1;
            ctx.stroke();

            // Destello central (línea reflejo)
            ctx.beginPath();
            ctx.moveTo(9, -1);
            ctx.lineTo(1, -2);
            ctx.strokeStyle = 'rgba(255,255,255,0.85)';
            ctx.lineWidth = 1.2;
            ctx.stroke();

            // Partícula de escarcha al frente
            ctx.beginPath();
            ctx.arc(11, 0, 2.2, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(224, 247, 255, ${iceGlow})`;
            ctx.fill();

            ctx.restore();

          } else if (proj.type === 'fire_orb') {
            // === FIRE ORB: bola de fuego cálida con glow naranja/rojo ===
            const tFire = Date.now();
            const firePulse = 0.85 + Math.sin(tFire / 70) * 0.15;
            const fireR = 6 * firePulse;

            ctx.save();
            ctx.translate(proj.x, proj.y);

            // Halo exterior (fuego difuso)
            const fireHalo = ctx.createRadialGradient(0, 0, 0, 0, 0, fireR * 3.5);
            fireHalo.addColorStop(0, `rgba(255, 120, 20, ${0.55 * firePulse})`);
            fireHalo.addColorStop(0.4, `rgba(220, 60, 0, ${0.3 * firePulse})`);
            fireHalo.addColorStop(1, 'rgba(180, 0, 0, 0)');
            ctx.beginPath();
            ctx.arc(0, 0, fireR * 3.5, 0, Math.PI * 2);
            ctx.fillStyle = fireHalo;
            ctx.shadowColor = '#f97316';
            ctx.shadowBlur = 18;
            ctx.fill();
            ctx.shadowBlur = 0;

            // Núcleo (gradiente rojo-naranja-amarillo)
            const fireCore = ctx.createRadialGradient(-fireR * 0.25, -fireR * 0.25, 0, 0, 0, fireR);
            fireCore.addColorStop(0, '#fff7aa');   // centro amarillo caliente
            fireCore.addColorStop(0.3, '#fb923c');  // naranja
            fireCore.addColorStop(0.7, '#dc2626');  // rojo
            fireCore.addColorStop(1, '#7f1d1d');    // rojo oscuro
            ctx.beginPath();
            ctx.arc(0, 0, fireR, 0, Math.PI * 2);
            ctx.fillStyle = fireCore;
            ctx.fill();

            // Reflejo (brillo interno)
            ctx.beginPath();
            ctx.arc(-fireR * 0.3, -fireR * 0.3, fireR * 0.3, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(255,255,200,0.6)';
            ctx.fill();

            // Chispas orbitando
            const numSparks = 5;
            const sparkAngle = (tFire / 200) % (Math.PI * 2);
            for (let s = 0; s < numSparks; s++) {
              const sa = sparkAngle + (Math.PI * 2 / numSparks) * s;
              const sr = fireR * 2.0;
              const sx = Math.cos(sa) * sr;
              const sy = Math.sin(sa) * sr;
              const sparkSize = 1.2 + Math.sin(tFire / 60 + s) * 0.6;
              ctx.beginPath();
              ctx.arc(sx, sy, sparkSize, 0, Math.PI * 2);
              ctx.fillStyle = s % 2 === 0 ? 'rgba(255, 200, 50, 0.95)' : 'rgba(255, 100, 20, 0.8)';
              ctx.fill();
            }

            ctx.restore();

          } else {
            // === ARCHER ARROW: flecha compacta y rápida ===
            const angle = Math.atan2(proj.vy, proj.vx);
            ctx.save();
            ctx.translate(proj.x, proj.y);
            ctx.rotate(angle);

            // Shaft
            ctx.strokeStyle = '#a0720a';
            ctx.lineWidth = 2.5;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(-7, 0);
            ctx.lineTo(3, 0);
            ctx.stroke();

            // Arrowhead
            ctx.fillStyle = '#d4a017';
            ctx.strokeStyle = '#7a4e00';
            ctx.lineWidth = 0.8;
            ctx.beginPath();
            ctx.moveTo(9, 0);       // punta
            ctx.lineTo(3, -3);      // ala izquierda
            ctx.lineTo(4, 0);       // muesca central
            ctx.lineTo(3, 3);       // ala derecha
            ctx.closePath();
            ctx.fill();
            ctx.stroke();

            // Fletching
            ctx.strokeStyle = 'rgba(220, 235, 255, 0.85)';
            ctx.lineWidth = 1.5;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(-7, 0);
            ctx.lineTo(-11, -3.5);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(-7, 0);
            ctx.lineTo(-11, 3.5);
            ctx.stroke();

            ctx.restore();
          }
        }
      }

      ctx.restore(); // Restaurar translate de cámara

      // ─────────── MAPA (ZOOM Y COMPLETO) ───────────
      if (minimapDataRef.current && minimapCanvasRef.current) {
        const isMobile = window.innerWidth <= 600;
        const MMAP_ROWS   = minimapDataRef.current.rows;
        const MMAP_COLS   = minimapDataRef.current.cols;
        const WORLD_W     = minimapDataRef.current.worldWidth || (MMAP_COLS * 40);
        const WORLD_H     = minimapDataRef.current.worldHeight || (MMAP_ROWS * 40);
        
        let pWorldX = 0, pWorldY = 0;
        if (serverWorld.players[myId]) {
          pWorldX = serverWorld.players[myId].x;
          pWorldY = serverWorld.players[myId].y;
        }

        const fullMapCanvas = document.getElementById('fullmap-canvas');

        if (fullMapCanvas) {
          // MAPA COMPLETO CENTRADO (Renderizado en el DOM Modal)
          // Configuramos la resolución real del canvas del modal si no está seteada
          const dpr = window.devicePixelRatio || 1;
          const rect = fullMapCanvas.getBoundingClientRect();
          if (fullMapCanvas.width !== rect.width * dpr || fullMapCanvas.height !== rect.height * dpr) {
            fullMapCanvas.width = rect.width * dpr;
            fullMapCanvas.height = rect.height * dpr;
          }
          const fCtx = fullMapCanvas.getContext('2d');
          fCtx.clearRect(0, 0, fullMapCanvas.width, fullMapCanvas.height);
          
          // Ajustamos tamaño para que mantenga proporción cuadrada
          const mapSize = Math.min(fullMapCanvas.width, fullMapCanvas.height);
          const mapX = (fullMapCanvas.width - mapSize) / 2;
          const mapY = (fullMapCanvas.height - mapSize) / 2;
          
          // Dibujar el canvas original completo
          fCtx.drawImage(minimapCanvasRef.current, mapX, mapY, mapSize, mapSize);
          
          // --- DIBUJAR ENTIDADES EN EL MODAL ---
          const drawDotFull = (worldX, worldY, color, size, shape = 'square') => {
            const cx2 = mapX + (worldX / WORLD_W) * mapSize;
            const cy2 = mapY + (worldY / WORLD_H) * mapSize;
            
            fCtx.fillStyle = color;
            if (shape === 'circle') {
              fCtx.beginPath();
              fCtx.arc(cx2, cy2, size * dpr, 0, Math.PI * 2);
              fCtx.fill();
              if (color === '#ffffff') {
                fCtx.strokeStyle = '#60a5fa';
                fCtx.lineWidth = 1.5 * dpr;
                fCtx.stroke();
              }
            } else {
              fCtx.fillRect(cx2 - (size*dpr)/2, cy2 - (size*dpr)/2, size*dpr, size*dpr);
            }
          };

          if (clientStaticEntities.chests) {
            for (const cid in clientStaticEntities.chests) {
              const ch = clientStaticEntities.chests[cid];
              drawDotFull(ch.x, ch.y, '#ffd700', 3, 'square');
            }
          }
          for (const mob of serverWorld.mobs || []) {
            if (!mob.alive) continue;
            const color = mob.type === 'ghost' ? '#c084fc' : mob.type === 'golem' ? '#ef4444' : mob.type === 'skeleton' ? '#d4b896' : '#22c55e';
            drawDotFull(mob.x, mob.y, color, 2, 'square');
          }
          for (const pid in serverWorld.players) {
            const p = serverWorld.players[pid];
            const isMe = pid === myId;
            const pColor = isMe ? '#ffffff' : (p.color || '#ff8844');
            drawDotFull(p.x, p.y, pColor, 4, 'circle');
          }
          
        } else {
          // MINIMAPA ZOOMEADO (En el canvas principal)
          const mapSize = isMobile ? 120 : 200;
          const MMAP_MARGIN = 10;
          const mapX = canvas.width - mapSize - MMAP_MARGIN;
          const mapY = canvas.height - mapSize - MMAP_MARGIN;
          
          ctx.fillStyle   = 'rgba(0,0,0,0.7)';
          ctx.strokeStyle = 'rgba(255,255,255,0.3)';
          ctx.lineWidth   = 1.5;
          ctx.beginPath();
          ctx.roundRect(mapX - 2, mapY - 2, mapSize + 4, mapSize + 4, 6);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#0d2c4c';
          ctx.fillRect(mapX, mapY, mapSize, mapSize);

          const zoomTiles = isMobile ? 50 : 80;
          const pCol = pWorldX / 40;
          const pRow = pWorldY / 40;
          const srcX = pCol - (zoomTiles / 2);
          const srcY = pRow - (zoomTiles / 2);
          
          ctx.drawImage(
            minimapCanvasRef.current, 
            srcX, srcY, zoomTiles, zoomTiles, 
            mapX, mapY, mapSize, mapSize
          );
          
          ctx.fillStyle = 'rgba(255,255,255,0.7)';
          ctx.font = 'bold 9px Arial';
          ctx.textAlign = 'left';
          ctx.fillText('MAPA (M)', mapX + 3, mapY - 3);

          // --- DIBUJAR ENTIDADES EN EL MINIMAPA ---
          const drawDotZoom = (worldX, worldY, color, size, shape = 'square') => {
            const pxOffset = (worldX - pWorldX) / 40;
            const pyOffset = (worldY - pWorldY) / 40;
            
            if (Math.abs(pxOffset) > zoomTiles/2 || Math.abs(pyOffset) > zoomTiles/2) return;
            
            const scale = mapSize / zoomTiles;
            const cx2 = mapX + (mapSize / 2) + (pxOffset * scale);
            const cy2 = mapY + (mapSize / 2) + (pyOffset * scale);
            
            ctx.fillStyle = color;
            if (shape === 'circle') {
              ctx.beginPath();
              ctx.arc(cx2, cy2, size, 0, Math.PI * 2);
              ctx.fill();
              if (color === '#ffffff') {
                ctx.strokeStyle = '#60a5fa';
                ctx.lineWidth = 1.5;
                ctx.stroke();
              }
            } else {
              ctx.fillRect(cx2 - size/2, cy2 - size/2, size, size);
            }
          };

          if (clientStaticEntities.chests) {
            for (const cid in clientStaticEntities.chests) {
              const ch = clientStaticEntities.chests[cid];
              drawDotZoom(ch.x, ch.y, '#ffd700', 4, 'square');
            }
          }
          for (const mob of serverWorld.mobs || []) {
            if (!mob.alive) continue;
            const color = mob.type === 'ghost' ? '#c084fc' : mob.type === 'golem' ? '#ef4444' : mob.type === 'skeleton' ? '#d4b896' : '#22c55e';
            drawDotZoom(mob.x, mob.y, color, 3, 'square');
          }
          for (const pid in serverWorld.players) {
            const p = serverWorld.players[pid];
            const isMe = pid === myId;
            const pColor = isMe ? '#ffffff' : (p.color || '#ff8844');
            drawDotZoom(p.x, p.y, pColor, isMe ? 5 : 4, 'circle');
          }
        }
      }
      // ────────────────────────────────

      // Floating Texts
      const tPart = performance.now();
      for (let i = floatingTextsRef.current.length - 1; i >= 0; i--) {
        const ft = floatingTextsRef.current[i];
        ft.life -= 0.015;
        ft.y -= 0.5;
        
        if (ft.life <= 0) {
          floatingTextsRef.current.splice(i, 1);
          continue;
        }
        
        // ft.x and ft.y are in world coords; canvas is already translated
        ctx.fillStyle = ft.color || '#ffffff';
        ctx.globalAlpha = Math.max(0, ft.life);
        ctx.font = 'bold 14px Arial';
        ctx.textAlign = 'center';
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 1.5;
        ctx.strokeText(ft.text, ft.x, ft.y);
        ctx.fillText(ft.text, ft.x, ft.y);
      }
      ctx.globalAlpha = 1.0;
      profileBlock('renderParticles', tPart);

      // Death overlay
      if (Date.now() < deadUntil) {
        const remaining = ((deadUntil - Date.now()) / 1000).toFixed(1);
        ctx.fillStyle = 'rgba(0,0,0,0.82)';
        ctx.fillRect(0, 0, canvasRef.current.width, canvasRef.current.height);
        ctx.fillStyle = '#ff3333';
        ctx.font = 'bold 52px Arial';
        ctx.textAlign = 'center';
        ctx.shadowColor = '#ff0000';
        ctx.shadowBlur = 24;
        ctx.fillText('💀 ¡HAS MUERTO! 💀', canvasRef.current.width / 2, canvasRef.current.height / 2 - 25);
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#ffffff';
        ctx.font = '26px Arial';
        ctx.fillText('Reapareciendo en ' + remaining + 's...', canvasRef.current.width / 2, canvasRef.current.height / 2 + 35);
      }

      // Garbage Collection de Chunks (cada 60 frames, ~1s)
      if (frameCount % 60 === 0 && myId && serverWorld.players[myId]) {
        const p = serverWorld.players[myId];
        const pcx = Math.floor(p.x / 1000);
        const pcy = Math.floor(p.y / 1000);
        for (const key of loadedChunkKeys) {
          const [strCx, strCy] = key.split('_');
          const cx = parseInt(strCx);
          const cy = parseInt(strCy);
          if (Math.abs(cx - pcx) > 3 || Math.abs(cy - pcy) > 3) {
            loadedChunkKeys.delete(key);
            chunkCanvasCache.delete(key);
          }
        }

        // Garbage Collection de staticEntities para evitar fugas de memoria y lag
        for (const category of ['trees', 'obstacles', 'chests']) {
          if (clientStaticEntities[category]) {
            for (const id in clientStaticEntities[category]) {
              const e = clientStaticEntities[category][id];
              const dx = e.x - p.x;
              const dy = e.y - p.y;
              // Borramos si está a más de 4000px (~4 chunks)
              if (dx * dx + dy * dy > 4000 * 4000) {
                delete clientStaticEntities[category][id];
              }
            }
          }
        }
      }

      profileBlock('renderFrame', frameStart);

      // HUD de objetos y render time (actualiza cada ~10 frames para no sobrecargar DOM)
      if (frameCount % 10 === 0) {
        const renderTime = performance.now() - frameStart;
        const hudEl = document.getElementById('debug-hud-objects');
        if (hudEl) {
          const numPlayers = Object.keys(serverWorld.players || {}).length;
          const numMobs    = (serverWorld.mobs || []).filter(m => m.alive).length;
          const numDrops   = Object.keys(serverWorld.droppedItems || {}).length;
          const numChunks  = chunkCanvasCache.size;
          hudEl.innerText =
            `Render: ${renderTime.toFixed(1)}ms | Obj: P${numPlayers} M${numMobs} D${numDrops} C${numChunks}`;
        }
      }

      animationFrameId = requestAnimationFrame(render);
    };
    render();

    // Telemetry Emit Interval
    const telemetryInterval = setInterval(() => {
      const stats = {};
      let hasData = false;
      for (const k in clientProfiler) {
        if (clientProfiler[k].count > 0) {
          hasData = true;
          stats[k] = {
             avg: (clientProfiler[k].sum / clientProfiler[k].count).toFixed(2) + 'ms',
             max: clientProfiler[k].max.toFixed(2) + 'ms'
          };
          // Reset
          clientProfiler[k].sum = 0;
          clientProfiler[k].count = 0;
          clientProfiler[k].max = 0;
        }
      }
      if (hasData && socket) {
        socket.emit('clientMetrics', stats);
      }
    }, 5000);

    return () => {
      // CRÍTICO: remover todos los listeners ANTES de desconectar.
      // socket.disconnect() NO limpia listeners en Socket.IO.
      // Sin esto, cada re-ejecución del useEffect acumula handlers duplicados
      // (pong, world, etc.), lo que causa el falso "300-500ms" en el indicador MS.
      socket.removeAllListeners();
      socket.disconnect();
      clearInterval(pingInterval);
      clearInterval(listInterval);
      clearInterval(telemetryInterval);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('resize', resizeCanvas);
      if (canvas) {
        canvas.removeEventListener('pointerdown', handlePointer);
        canvas.removeEventListener('pointermove', handlePointerMove);
        canvas.removeEventListener('pointerup', handlePointerUp);
        canvas.removeEventListener('pointerleave', handlePointerUp);
      }
      cancelAnimationFrame(animationFrameId);
    };
  }, [gamePhase, selectedChar, authSession]);

  // ─── LOADING BOOTSTRAP ANTICIPADO ───────────────────────────────────────────
  // Mientras el jugador mira la pantalla de selección de personaje, pre-calentamos
  // silenciosamente la conexión socket y todos los sprites del juego.
  // Esto elimina el "cold start" de ~100-400ms que ocurría al presionar JUGAR.
  useEffect(() => {
    if (gamePhase !== 'characters') return;

    // 1. Pre-cargar todos los sprites del mundo
    const SPRITE_NAMES = [
      'slime', 'ghost', 'golem', 'skeleton', 'ch002', 'chest', 'puddle_green',
      'grass1', 'grass2', 'grass3', 'grass4', 'grass5', 'grass6', 'grass7', 'grass8', 'grass9',
      'sand', 'piso1', 'pisogold', 'pisohierro',
      'tree1', 'tree2', 'tree3', 'vetaoro', 'vetahierro',
      'btree1', 'cactus1', 'wall1', 'wall2', 'wall3',
      'column1', 'column2', 'column3'
    ];
    const imgs = {};
    let loadedCount = 0;
    setAssetsLoaded(false);
    
    SPRITE_NAMES.forEach(name => {
      const img = new Image();
      const onImageReady = () => {
        loadedCount++;
        if (loadedCount === SPRITE_NAMES.length) {
          setAssetsLoaded(true);
          console.log('[Bootstrap] Todos los sprites cargados ✓');
        }
      };
      img.onload = onImageReady;
      img.onerror = onImageReady; // Si falla, lo contamos igual para no bloquear
      img.src = `${import.meta.env.BASE_URL}sprites/${name}.png`;
      imgs[name] = img;
    });
    preloadedAssetsRef.current = imgs;
    console.log('[Bootstrap] Sprites pre-cargando en segundo plano...');

    // 2. Warmup del emoji sprite cache (los emojis más frecuentes del juego)
    ['🪙','💎','🌿','🧱','⚔️','🛡️','🔥','❤️','🍄','🪨'].forEach(e => getEmojiSprite(e));
    console.log('[Bootstrap] Emoji cache pre-calentado ✓');

    // 3. Pre-conexión socket (sin join) para eliminar el handshake TCP/WebSocket
    // El join real con characterId ocurre solo al presionar JUGAR.
    const socketUrl = import.meta.env.VITE_SERVER_URL || (window.location.hostname === 'localhost' ? 'http://localhost:3000' : '/');
    const preSocket = io(socketUrl, {
      auth: { token: authSession?.token } // Solo token, sin characterId todavía
    });
    preSocket.on('connect', () => console.log('[Bootstrap] Socket pre-conectado ✓'));
    preloadedSocketRef.current = preSocket;

    return () => {
      // Limpieza: si el usuario hace logout sin jugar, desconectar el socket
      if (preloadedSocketRef.current && preloadedSocketRef.current !== socketRef.current) {
        preloadedSocketRef.current.disconnect();
        preloadedSocketRef.current = null;
        console.log('[Bootstrap] Socket pre-conectado limpiado.');
      }
    };
  }, [gamePhase]); // eslint-disable-line react-hooks/exhaustive-deps

  // ─── WORLD BOOTSTRAP (Fase 2) ───────────────────────────────────────────
  // Cuando el jugador selecciona un personaje, pedimos al servidor su punto de spawn
  // y generamos los chunks iniciales en silencio ANTES de entrar al mundo.
  useEffect(() => {
    if (gamePhase !== 'characters' || !selectedChar || !preloadedSocketRef.current) return;
    const preSocket = preloadedSocketRef.current;
    
    setBootstrapState('PREPARING_WORLD');
    
    // Limpiar cachés por si cambió de personaje
    chunkRenderQueueRef.current.length = 0;
    loadedChunkKeysRef.current.clear();
    chunkCanvasCacheRef.current.clear();
    clientStaticEntitiesRef.current = { trees: {}, obstacles: {}, chests: {} };
    
    const handleWorldPrepared = (data) => {
      // 1. Guardar minimapa y prepararlo
      minimapDataRef.current = data.minimapData;
      const { rows, cols } = data.minimapData;
      minimapCanvasRef.current = document.createElement('canvas');
      minimapCanvasRef.current.width = cols;
      minimapCanvasRef.current.height = rows;
      const mCtx = minimapCanvasRef.current.getContext('2d');
      const TILE_COLORS_MM = { 1:'#2d6a2d', 2:'#c8b560', 3:'#555566', 4:'#7c5c30', 5:'#3a3a4a', 6:'#1c3a1c' };
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          mCtx.fillStyle = TILE_COLORS_MM[data.minimapData.data[r][c]] || '#0d2c4c';
          mCtx.fillRect(c, r, 1, 1);
        }
      }

      // 2. Pedir chunks iniciales al rededor del spawn
      const pcx = Math.floor(data.spawn.x / 1000);
      const pcy = Math.floor(data.spawn.y / 1000);
      const needed = [];
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          if (pcx + dx < 0 || pcy + dy < 0) continue;
          needed.push({ cx: pcx + dx, cy: pcy + dy });
        }
      }
      if (needed.length > 0) preSocket.emit('requestChunks', needed);
      else setBootstrapState('READY');
    };
    
    const handleChunkData = (chunks) => {
      for (const chunk of chunks) {
        chunkRenderQueueRef.current.push(chunk);
        if (chunk.trees) Object.assign(clientStaticEntitiesRef.current.trees, chunk.trees);
        if (chunk.obstacles) Object.assign(clientStaticEntitiesRef.current.obstacles, chunk.obstacles);
        if (chunk.chests) Object.assign(clientStaticEntitiesRef.current.chests, chunk.chests);
      }
    };
    
    preSocket.on('worldPrepared', handleWorldPrepared);
    preSocket.on('chunkData', handleChunkData);
    preSocket.emit('prepareWorld', { token: authSession?.token, characterId: selectedChar.id });
    
    // 3. Mini-bucle Time Budget para rasterizar chunks de forma silenciosa
    let rafId;
    const processChunks = () => {
      const queue = chunkRenderQueueRef.current;
      if (queue.length > 0) {
        const budgetStart = performance.now();
        while (queue.length > 0) {
          if (performance.now() - budgetStart >= 2) break; // 2ms budget
          const chunk = queue.shift();
          const key = `${chunk.cx}_${chunk.cy}`;
          let chunkCanvas = chunkCanvasCacheRef.current.get(key);
          if (!chunkCanvas) {
            chunkCanvas = document.createElement('canvas');
            chunkCanvas.width = 1000;
            chunkCanvas.height = 1000;
            chunkCanvasCacheRef.current.set(key, chunkCanvas);
          }
          const chunkCtx = chunkCanvas.getContext('2d');
          chunkCtx.fillStyle = '#0d2c4c'; 
          chunkCtx.fillRect(0, 0, 1000, 1000);
          const TILE_COLORS = { 1:'#2d6a2d', 2:'#c8b560', 3:'#555566', 4:'#7c5c30', 5:'#3a3a4a', 6:'#1c3a1c' };
          for (let r = 0; r < chunk.tiles.length; r++) {
            for (let c = 0; c < chunk.tiles[r].length; c++) {
              if (chunk.tiles[r][c] === 0) continue;
              chunkCtx.fillStyle = TILE_COLORS[chunk.tiles[r][c]];
              chunkCtx.fillRect(c * 40, r * 40, 40, 40);
            }
          }
          loadedChunkKeysRef.current.add(key);
        }
      }
      
      // Si ya hay chunks cargados y la cola está vacía, estamos listos para entrar
      if (loadedChunkKeysRef.current.size > 0 && queue.length === 0 && bootstrapState !== 'READY') {
        setBootstrapState('READY');
      }
      rafId = requestAnimationFrame(processChunks);
    };
    rafId = requestAnimationFrame(processChunks);
    
    return () => {
      preSocket.off('worldPrepared', handleWorldPrepared);
      preSocket.off('chunkData', handleChunkData);
      cancelAnimationFrame(rafId);
      setBootstrapState('IDLE');
    };
  }, [gamePhase, selectedChar, authSession]);

  useEffect(() => {
    if (chatEndRef.current) {
      chatEndRef.current.scrollTop = chatEndRef.current.scrollHeight;
    }
  }, [chatMessages, showChatMsgs]);

  const getPingColor = () => {
    if (ping < 100) return '#4ade80';
    if (ping < 200) return '#facc15';
    return '#ef4444';
  };

  const openShop = () => {
    socketRef.current?.emit('openShop');
    setShowShop(true);
    setShowInventory(false);
  };

  const closeAll = () => {
    setShowShop(false);
    setShowInventory(false);
  };

  const buyItem = (itemId, slot) => { socketRef.current?.emit('buyItem', { itemId, slot }); };
  const sellItem = (slot) => { socketRef.current?.emit('sellItem', { slot }); };

  const renderSlot = (slot, label, slotClass = '') => {
    const item = inventory[slot];
    const isSelected = selectedSlot === slot;

    const handleMouseEnter = (e) => {
      if (item) {
        const rect = e.currentTarget.getBoundingClientRect();
        setActiveTooltip({ item, slot, rect });
      }
    };

    const handleMouseLeave = () => {
      if (!selectedSlot || selectedSlot !== slot) {
        setActiveTooltip(null);
      }
    };

    return (
      <div 
        key={slot} 
        className={`inv-slot-wrapper ${slotClass} ${isSelected ? 'is-selected' : ''}`}
        style={{ position: 'relative' }}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
      >
        <div 
          className={`inv-slot ${item ? `has-item rarity-${item.rarityName || 'normal'}` : 'empty'} ${isSelected ? 'selected-slot' : ''}`}
          onClick={(e) => {
            e.stopPropagation();
            const rect = e.currentTarget.getBoundingClientRect();
            if (selectedSlot === slot) {
              setSelectedSlot(null);
              setActiveTooltip(null);
            } else if (item) {
              setSelectedSlot(slot);
              setActiveTooltip({ item, slot, rect });
            } else {
              setSelectedSlot(null);
              setActiveTooltip(null);
            }
          }}
          draggable={!!item}
          onDragStart={(e) => {
            setActiveTooltip(null);
            e.dataTransfer.setData('text/plain', slot);
            document.body.classList.add('is-dragging-global');
          }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            document.body.classList.remove('is-dragging-global');
            const source = e.dataTransfer.getData('text/plain');
            if (source && source !== slot) {
              socketRef.current?.emit('moveItem', { sourceSlot: source, targetSlot: slot });
            }
          }}
          onDragEnd={() => {
            document.body.classList.remove('is-dragging-global');
          }}
        >
          <div className="inv-slot-label">{label}</div>
          {item ? (
            <>
              <div className="inv-item-icon">
                  {item.slot === 'resource' ? (
                    item.id === 'superior_essence' ? <span className="essence-glow" style={{color: '#a855f7', textShadow: '0 0 8px #a855f7'}}>💎</span> :
                    item.id === 'essence' ? <span className="essence-glow">✨</span> : 
                    item.id === 'ore1' ? <img src={`${import.meta.env.BASE_URL}sprites/pisogold.png`} style={{width: '32px', height: '32px', imageRendering: 'pixelated'}} /> : 
                    item.id === 'ore2' ? <img src={`${import.meta.env.BASE_URL}sprites/pisohierro.png`} style={{width: '32px', height: '32px', imageRendering: 'pixelated'}} /> :
                    item.id === 'wood' ? '🪵' : '📦'
                  ) : item.slot === 'orb' ? (
                    <span className="orb-icon-glow" style={{
                      display: 'inline-block',
                      filter: `drop-shadow(0 0 6px ${item.color || '#a855f7'})`,
                      textShadow: `0 0 10px ${item.color || '#a855f7'}`
                    }}>
                      🔮
                    </span>
                  ) : ITEM_EMOJIS[item.slot] || '📦'}
              </div>
              {item.amount > 1 && <div className="item-amount-badge">{item.amount}</div>}
            </>
          ) : null}
        </div>
      </div>
    );
  };

  const weapons = shopItems.filter(i => i.type === 'weapon');
  const armors = shopItems.filter(i => i.type === 'chestplate');
  const helmets = shopItems.filter(i => i.type === 'helmet');
  const rings = shopItems.filter(i => i.type === 'ring');
  const amulets = shopItems.filter(i => i.type === 'amulet');
  const orbs = shopItems.filter(i => i.type === 'orb');

  const shopSections = [
    ['⚔️ Armas', weapons, 'weapon'],
    ['🛡️ Armaduras', armors, 'chestplate'],
    ['⛑️ Cascos', helmets, 'helmet'],
    ['💍 Anillos (Slot 1)', rings, 'ring1'],
    ['💍 Anillos (Slot 2)', rings, 'ring2'],
    ['🧿 Amuletos', amulets, 'amulet'],
    ['🔮 Orbes', orbs, 'orb']
  ];

  return (
    <div className="game-wrapper">

      {/* ── PANTALLA LOGIN ── */}
      {gamePhase === 'login' && (
        <div style={{
          position:'fixed', inset:0, display:'flex', alignItems:'center', justifyContent:'center',
          background:'linear-gradient(135deg,#0d1b2a 0%,#1a2a4a 50%,#0d2c4c 100%)'
        }}>
          <div style={{
            background:'rgba(255,255,255,0.05)', border:'1px solid rgba(255,255,255,0.15)',
            borderRadius:16, padding:'40px 36px', width:340, backdropFilter:'blur(12px)',
            boxShadow:'0 20px 60px rgba(0,0,0,0.5)'
          }}>
            <h1 style={{ textAlign:'center', color:'#fff', marginBottom:8, fontSize:26 }}>⚔️ IsleSurvivors</h1>
            <p style={{ textAlign:'center', color:'#94a3b8', marginBottom:28, fontSize:13 }}>
              {authForm.mode === 'login' ? 'Inicia sesión para continuar' : 'Crea tu cuenta gratis'}
            </p>
            <form onSubmit={handleAuth}>
              <input
                placeholder="Nombre de usuario"
                value={authForm.username}
                onChange={e => setAuthForm(f => ({...f, username: e.target.value}))}
                style={{ width:'100%', padding:'10px 12px', borderRadius:8, border:'1px solid rgba(255,255,255,0.2)',
                  background:'rgba(0,0,0,0.3)', color:'#fff', fontSize:14, marginBottom:12, boxSizing:'border-box' }}
                autoFocus required
              />
              <input
                type="password" placeholder="Contraseña (mín. 6)"
                value={authForm.password}
                onChange={e => setAuthForm(f => ({...f, password: e.target.value}))}
                style={{ width:'100%', padding:'10px 12px', borderRadius:8, border:'1px solid rgba(255,255,255,0.2)',
                  background:'rgba(0,0,0,0.3)', color:'#fff', fontSize:14, marginBottom:16, boxSizing:'border-box' }}
                required
              />
              {authError && <p style={{ color:'#f87171', fontSize:13, marginBottom:12, textAlign:'center' }}>{authError}</p>}
              <button type="submit" disabled={authLoading} style={{
                width:'100%', padding:'11px', borderRadius:8, border:'none', cursor:'pointer',
                background: authLoading ? '#374151' : (authForm.mode==='login' ? '#4f46e5' : '#059669'),
                color:'#fff', fontSize:15, fontWeight:'bold', transition:'background 0.2s'
              }}>
                {authLoading ? 'Cargando...' : (authForm.mode==='login' ? 'Iniciar Sesión' : 'Registrarse')}
              </button>
            </form>
            <p style={{ textAlign:'center', marginTop:16, color:'#94a3b8', fontSize:13 }}>
              {authForm.mode === 'login' ? '¿No tenés cuenta? ' : '¿Ya tenés cuenta? '}
              <span
                onClick={() => setAuthForm(f => ({...f, mode: f.mode==='login'?'register':'login'}))}
                style={{ color:'#818cf8', cursor:'pointer', textDecoration:'underline' }}
              >
                {authForm.mode === 'login' ? 'Registrate' : 'Inicia sesión'}
              </span>
            </p>
          </div>
        </div>
      )}

      {/* ── PANTALLA SELECCIÓN DE PERSONAJE ── */}
      {gamePhase === 'characters' && (
        <div style={{
          position:'fixed', inset:0, display:'flex', flexDirection:'column', alignItems:'center', 
          justifyContent:'flex-start', overflowY:'auto', padding:'40px 20px',
          background:'linear-gradient(135deg,#0d1b2a 0%,#1a2a4a 50%,#0d2c4c 100%)'
        }}>
          <h1 style={{ color:'#fff', marginBottom:4 }}>⚔️ IsleSurvivors</h1>
          <p style={{ color:'#94a3b8', marginBottom:28 }}>Hola, <strong style={{color:'#a5b4fc'}}>{authSession?.username}</strong> — Elige tu personaje</p>

          <div style={{ display:'flex', gap:16, flexWrap:'wrap', justifyContent:'center', marginBottom:24 }}>
            {isLoadingChars && characters.length === 0 && (
              <div style={{ color: '#94a3b8', fontSize: 16, padding: '40px 0' }}>
                ⏳ Cargando personajes...
              </div>
            )}
            
            {!isLoadingChars && characters.map(char => (
              <div key={char.id} style={{
                background: selectedChar?.id===char.id ? 'rgba(79,70,229,0.3)' : 'rgba(255,255,255,0.05)',
                border: selectedChar?.id===char.id ? '2px solid #4f46e5' : '2px solid rgba(255,255,255,0.1)',
                borderRadius:12, padding:'20px 22px', width:180, cursor:'pointer',
                backdropFilter:'blur(8px)', transition:'all 0.2s',
                boxShadow: selectedChar?.id===char.id ? '0 0 20px rgba(79,70,229,0.5)' : 'none'
              }}
                onClick={() => setSelectedChar(char)}
              >
                <div style={{ fontSize:40, textAlign:'center', marginBottom:8 }}>
                  {CLASS_EMOJIS[char.char_class] || '⚔️'}
                </div>
                <h3 style={{ color:'#fff', margin:'0 0 4px', textAlign:'center' }}>{char.name}</h3>
                <p style={{ color:'#a5b4fc', fontSize:11, textAlign:'center', margin:'0 0 4px 0', textTransform:'uppercase', fontWeight:'bold' }}>{char.char_class || 'Guerrero'}</p>
                <p style={{ color:'#94a3b8', fontSize:12, textAlign:'center', margin:0 }}>Nivel {char.level}</p>
                <p style={{ color:'#fbbf24', fontSize:12, textAlign:'center', margin:'2px 0 10px' }}>🪙 {char.gold}</p>
                <p style={{ color:'#6b7280', fontSize:11, textAlign:'center', margin:0 }}>{char.kills} kills</p>
                <button
                  onClick={e => { e.stopPropagation(); handleDeleteChar(char.id); }}
                  style={{ marginTop:12, width:'100%', padding:'5px', borderRadius:6, border:'1px solid #ef4444',
                    background:'transparent', color:'#ef4444', cursor:'pointer', fontSize:12 }}
                >Eliminar</button>
              </div>
            ))}

            {characters.length < 3 && !showNewChar && (
              <div
                onClick={() => setShowNewChar(true)}
                style={{
                  background:'rgba(255,255,255,0.03)', border:'2px dashed rgba(255,255,255,0.15)',
                  borderRadius:12, padding:'20px 22px', width:180, cursor:'pointer',
                  display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', gap:8
                }}
              >
                <span style={{ fontSize:36, color:'#4f46e5' }}>+</span>
                <span style={{ color:'#94a3b8', fontSize:13 }}>Nueva Aventura</span>
              </div>
            )}

            {showNewChar && (
              <form onSubmit={handleCreateChar} style={{
                background:'rgba(255,255,255,0.05)', border:'2px solid #4f46e5',
                borderRadius:12, padding:'20px 22px', width:180,
                display:'flex', flexDirection:'column', gap:8
              }}>
                <span style={{ color:'#fff', fontSize:13, fontWeight:'bold' }}>Nuevo personaje</span>
                <input
                  placeholder="Nombre..."
                  value={newCharName}
                  onChange={e => setNewCharName(e.target.value)}
                  style={{ padding:'6px 8px', borderRadius:6, border:'1px solid #4f46e5',
                    background:'rgba(0,0,0,0.4)', color:'#fff', fontSize:13 }}
                  autoFocus maxLength={16} required disabled={isCreatingChar}
                />
                <div style={{ padding:'6px 8px', borderRadius:6, border:'1px solid rgba(79,70,229,0.5)',
                  background:'rgba(79,70,229,0.15)', color:'#a5b4fc', fontSize:13, fontWeight:'bold', textAlign:'center' }}>
                  ⚔️ Guerrero
                </div>
                <button type="submit" disabled={isCreatingChar} style={{
                  padding:'7px', borderRadius:6, border:'none', background: isCreatingChar ? '#374151' : '#4f46e5',
                  color:'#fff', cursor: isCreatingChar ? 'wait' : 'pointer', fontWeight:'bold' }}>
                    {isCreatingChar ? 'Creando...' : 'Crear'}
                </button>
                <button type="button" onClick={() => setShowNewChar(false)} disabled={isCreatingChar} style={{
                  padding:'5px', borderRadius:6, border:'1px solid #374151',
                  background:'transparent', color:'#94a3b8', cursor:'pointer', fontSize:12 }}>Cancelar</button>
              </form>
            )}
          </div>

          <div style={{ display:'flex', gap:12 }}>
            <button
              disabled={!selectedChar || bootstrapState !== 'READY' || !assetsLoaded}
              onClick={() => { 
                if (selectedChar && bootstrapState === 'READY' && assetsLoaded) {
                  chunkCanvasCacheRef.current.clear();
                  loadedChunkKeysRef.current.clear();
                  setGamePhase('playing'); 
                }
              }}
              style={{
                padding:'12px 32px', borderRadius:10, border:'none', fontSize:16, fontWeight:'bold',
                background: (selectedChar && bootstrapState === 'READY' && assetsLoaded) ? '#4f46e5' : '#374151', 
                color:'#fff', cursor: (selectedChar && bootstrapState === 'READY' && assetsLoaded) ? 'pointer' : 'not-allowed',
                transition:'background 0.2s', boxShadow: (selectedChar && bootstrapState === 'READY' && assetsLoaded) ? '0 4px 20px rgba(79,70,229,0.4)' : 'none'
              }}
            >
              {!selectedChar ? 'Selecciona un Personaje' : 
               !assetsLoaded ? 'Cargando texturas...' :
               bootstrapState === 'PREPARING_WORLD' ? 'Preparando mundo...' : 
               '▶ Jugar'}
            </button>
            <button onClick={logout} style={{
              padding:'12px 20px', borderRadius:10, border:'1px solid rgba(255,255,255,0.15)',
              background:'transparent', color:'#94a3b8', cursor:'pointer', fontSize:14
            }}>Cerrar sesión</button>
          </div>
        </div>
      )}

      {/* ── JUEGO (solo se muestra en fase 'playing') ── */}
      {gamePhase === 'playing' && (
        <div className="hud-container">

      {/* ── TOP HUD ── */}
      <div className="hud-top">
        <div className="hud-left">
          <div style={{ display: 'flex', alignItems: 'center', marginBottom: '8px' }}>
            <button 
              onClick={() => setShowDebugHud(!showDebugHud)}
              style={{
                background: 'rgba(0,0,0,0.6)', color: '#4ade80', border: '1px solid #4ade80',
                borderRadius: '4px', padding: '4px 8px', fontSize: '12px', fontWeight: 'bold',
                cursor: 'pointer', marginRight: '10px'
              }}
            >
              {showDebugHud ? '[-]' : '[+]'} FPS/Ping
            </button>
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <span className="hud-title">⚔️ IsleSurvivors</span>
              <span className="hud-status" style={{ color: isConnected ? '#4ade80' : '#ef4444' }}>
                {isConnected ? '🟢 Online' : '🔴 Offline'}
              </span>
            </div>
          </div>
          
          {showDebugHud && (
            <div id="debug-hud" style={{ background: 'rgba(0,0,0,0.8)', padding: '6px 10px', borderRadius: '6px', color: '#4ade80', fontWeight: 'bold', fontSize: '12px', fontFamily: 'monospace', border: '1px solid #4ade80', boxShadow: '0 0 8px rgba(74,222,128,0.4)', lineHeight: '1.4' }}>
              <div id="fps-counter">60 FPS</div>
              <div style={{ color: getPingColor() }}>RTT: {ping} ms</div>
              <div id="debug-hud-frame" style={{ color: '#facc15' }}>Frame Delta: 0.0 ms</div>
              <div id="debug-hud-stats">Pkt: 0.00 KB | Tick: 0.00 ms</div>
              <div id="debug-hud-mobs" style={{ color: '#f97316', fontWeight: 'bold' }}>👾 Mobs: 0 visibles / 0 total</div>
              <div id="debug-hud-objects" style={{ color: '#60a5fa' }}>Render: 0ms | Obj: P0 M0 D0 C0</div>
            </div>
          )}
        </div>

        <div className="hud-center">
          <div className="hud-level">
            <span className="level-badge">⭐ Nv. {playerStats.level}</span>
            <div className="exp-bar-container">
              <div className="exp-bar-fill" style={{ width: Math.min(100, (playerStats.exp / (playerStats.expToNext || 1)) * 100) + '%' }}></div>
            </div>
            <span className="exp-text">{playerStats.exp}/{playerStats.expToNext} EXP</span>

            {inventory.orb && (
              <div style={{ marginTop: '6px', width: '200px', margin: '6px auto 0' }}>
                <span style={{ color: inventory.orb.color || '#a855f7', fontWeight: 'bold', fontSize: '12px' }}>
                  {inventory.orb.name} (Nv. {inventory.orb.orbLevel || 1})
                </span>
                <div className="exp-bar-container" style={{ height: '6px', background: 'rgba(0,0,0,0.5)', marginTop: '2px' }}>
                  <div 
                    className="exp-bar-fill" 
                    style={{ 
                      background: inventory.orb.color || '#a855f7',
                      width: Math.min(100, ((inventory.orb.orbXP || 0) / (inventory.orb.orbXPToNext || 150)) * 100) + '%' 
                    }}
                  ></div>
                </div>
                <span className="exp-text" style={{ fontSize: '10px', marginTop: '1px' }}>
                  {Math.floor(inventory.orb.orbXP || 0)}/{inventory.orb.orbXPToNext || 150} EXP
                </span>
              </div>
            )}
          </div>
          <div className="hud-hp">
            ❤️ {Math.ceil(playerStats.hp)}/{playerStats.maxHp}
          </div>
        </div>

        <div className="hud-right">
          <span className="gold-display">🪙 {playerStats.gold}</span>
          <button 
            className="hud-btn shop-btn"
            style={{ background: '#4f46e5' }}
            onClick={() => {
              setShowPlayersMenu(true);
              const me = playersList.find(p => p.id === socketRef.current?.id);
              if (me && !playerNameInput) setPlayerNameInput(me.name);
            }}
          >👥 Jugadores ({playersList.length})</button>
          <button className="hud-btn shop-btn" onClick={openShop}>🛒 Tienda</button>
          <button className="hud-btn inv-btn" onClick={() => { setShowInventory(true); setShowShop(false); }}>🎒 Equipo</button>
          <button className="hud-btn" style={{ background: '#0f766e' }} onClick={() => setShowHelp(h => !h)}>❓</button>
          <button className="hud-btn" style={{ background: '#ef4444' }} onClick={() => {
            if (socketRef.current) socketRef.current.disconnect();
            setGamePhase('characters');
            setSelectedChar(null);
          }}>Salir</button>
        </div>

        {/* ── TOAST NOTIFICATIONS ── */}
        <div className="toast-container">
          {notifications.map(n => (
            <div key={n.id} className={'toast toast-' + n.type}>{n.message}</div>
          ))}
        </div>
      </div>

      {/* ── HELP PANEL ── */}
      {showHelp && (
        <>
          {/* overlay transparente cierra el panel */}
          <div onClick={() => setShowHelp(false)} style={{ position:'fixed', inset:0, zIndex:200 }} />
          <div className="help-panel" onClick={e => e.stopPropagation()}>
            <h4>
              ❓ Controles
              <button className="help-close-btn" onClick={() => setShowHelp(false)}>✕</button>
            </h4>
            <p>🖥️ <b>PC:</b> WASD o flechas para moverse</p>
            <p>📱 <b>Móvil:</b> Toca y arrastra en el mapa</p>
            <p>⚔️ <b>Atacar:</b> Choca contra un enemigo</p>
            <p>💬 <b>Chat:</b> Presioná <b>T</b> para escribir</p>
            <p>❌ <b>Cerrar:</b> ESC o click fuera</p>
          </div>
        </>
      )}

      {/* ── CANVAS ── */}
      <canvas ref={canvasRef} width="800" height="600" style={{ touchAction: 'none' }} />

        {/* Modal Mapa Completo */}
        {showFullMap && (
          <div className="modal-overlay" style={{ alignItems: 'center', padding: 0 }} onPointerDown={() => setShowFullMap(false)}>
            <div className="modal-box" style={{ width: '95vmin', height: '95vmin', maxWidth: '1000px', maxHeight: '1000px', display: 'flex', flexDirection: 'column' }} onPointerDown={e => e.stopPropagation()}>
              <div className="modal-header">
                <h2>🗺️ Atlas de la Isla</h2>
                <button className="modal-close" onClick={() => setShowFullMap(false)}>✖</button>
              </div>
              <div className="modal-body" style={{ flex: 1, padding: 0, position: 'relative', background: '#0d2c4c' }}>
                <canvas id="fullmap-canvas" style={{ width: '100%', height: '100%' }}></canvas>
              </div>
            </div>
          </div>
        )}

        {/* Modal Tienda */}
        {showShop && (
        <div className="modal-overlay" onClick={() => setShowShop(false)}>
          <div className="modal-box" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>🛒 Tienda</h2>
              <span className="gold-display">🪙 {playerStats.gold}</span>
              <button className="modal-close" onClick={() => setShowShop(false)}>✕</button>
            </div>
            <div className="modal-body">
              {shopSections.map(([label, items, slot]) => (
                <div key={slot} className="shop-section">
                  <h3>{label}</h3>
                  <div className="shop-grid">
                    {items.map(item => {
                      const equipped = inventory[slot] && inventory[slot].id === item.id;
                      const full = inventory[slot] !== null;
                      const canAfford = playerStats.gold >= item.price;
                      const cls = 'shop-item' + (equipped ? ' equipped' : '') + (!canAfford ? ' cant-afford' : '');
                      return (
                        <div key={item.id + slot} className={cls}>
                          <div className={`shop-item-name rarity-${item.rarityName || 'normal'}`}>{item.name}</div>
                          <div className="shop-item-stats">
                            {Object.entries(item.stats).map(([k, v]) => (
                              <span key={k} className="stat-badge">
                                +{typeof v === 'number' && v < 1 ? (v * 100).toFixed(0) + '%' : v} {k}
                              </span>
                            ))}
                          </div>
                          <div className="shop-item-footer">
                            <span className="item-price">🪙 {item.price}</span>
                            {equipped
                              ? <span className="equipped-tag">✅ Equipado</span>
                              : (
                                <button
                                  className="buy-btn"
                                  disabled={!canAfford || full}
                                  onClick={() => buyItem(item.id, slot)}
                                >
                                  {!canAfford ? 'Sin oro' : full ? 'Slot lleno' : 'Comprar'}
                                </button>
                              )
                            }
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ── PLAYERS MODAL ── */}
      {showPlayersMenu && (
        <div className="modal-overlay" onClick={() => setShowPlayersMenu(false)}>
          <div className="modal-box" style={{ maxWidth: 400 }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>👥 Jugadores Conectados</h2>
              <button className="modal-close" onClick={() => setShowPlayersMenu(false)}>✕</button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 15 }}>
              
              {/* Cambiar Nombre */}
              <div style={{ background: 'rgba(0,0,0,0.2)', padding: 10, borderRadius: 8 }}>
                <h3 style={{ margin: '0 0 8px 0', fontSize: 14 }}>Tu Nombre</h3>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input 
                    type="text" 
                    value={playerNameInput}
                    onChange={e => setPlayerNameInput(e.target.value)}
                    maxLength={16}
                    placeholder="Escribe tu nombre..."
                    style={{ flex: 1, padding: '6px 10px', borderRadius: 4, border: '1px solid #444', background: '#222', color: '#fff' }}
                  />
                  <button 
                    onClick={() => {
                      if (playerNameInput.trim()) {
                        socketRef.current?.emit('setName', playerNameInput.trim());
                        addNotification('Nombre actualizado', 'success');
                      }
                    }}
                    style={{ padding: '6px 12px', background: '#4f46e5', color: '#fff', border: 'none', borderRadius: 4, cursor: 'pointer', fontWeight: 'bold' }}
                  >Guardar</button>
                </div>
              </div>

              {/* Lista de Jugadores */}
              <div>
                <h3 style={{ margin: '0 0 8px 0', fontSize: 14 }}>Lista ({playersList.length})</h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 200, overflowY: 'auto' }}>
                  {playersList.map(p => (
                    <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', background: 'rgba(255,255,255,0.05)', padding: '6px 10px', borderRadius: 4 }}>
                      <span style={{ fontWeight: 'bold', color: p.id === socketRef.current?.id ? '#a5b4fc' : '#fff' }}>
                        {p.name} {p.id === socketRef.current?.id && '(Tú)'}
                      </span>
                      <span style={{ color: '#aaa', fontSize: 12 }}>Nivel {p.level} | {p.kills} Kills</span>
                    </div>
                  ))}
                </div>
              </div>

            </div>
          </div>
        </div>
      )}

      {/* ── INVENTORY MODAL ── */}
      {showInventory && (
        <div className="modal-overlay" onClick={() => { setShowInventory(false); setSelectedSlot(null); setActiveTooltip(null); }}>
          <div className="modal-box" onClick={(e) => { e.stopPropagation(); setSelectedSlot(null); setActiveTooltip(null); }}>
            <div className="modal-header">
              <h2>🎒 Equipo Actual</h2>
              <span className="gold-display">
                🪙 {playerStats.gold}
                {selectedSlot && inventory[selectedSlot] && (() => {
                  const item = inventory[selectedSlot];
                  const basePrice = item.price ?? RESOURCE_SELL_PRICES[item.id] ?? 0;
                  const sellVal = Math.floor(basePrice * 0.5) * (item.amount || 1);
                  if (sellVal <= 0) return null;
                  return (
                    <span style={{ color: '#4ade80', fontSize: '14px', marginLeft: '8px' }}>
                      +{sellVal}g
                    </span>
                  );
                })()}
              </span>
              <button className="modal-close" onClick={() => setShowInventory(false)}>✕</button>
            </div>
            <div className="modal-body">
              {/* ── STATS PANEL ── */}
              <div className="stats-panel">
                <h3>📊 Stats Totales (Base + Equipo)</h3>
                <div className="stats-grid">
                    <div className="stat-row"><span className="stat-label">⭐ Nivel</span><span className="stat-value">{playerStats.level}</span></div>
                    <div className="stat-row"><span className="stat-label">❤️ HP</span><span className="stat-value">
                      {Math.ceil(playerStats.hp)} / {playerStats.maxHp}
                      {playerStats.maxHp > playerStats.baseMaxHp && <span style={{color:'#34d399', fontSize:'11px', marginLeft:'4px'}}>({playerStats.baseMaxHp}+{playerStats.maxHp - playerStats.baseMaxHp})</span>}
                    </span></div>
                    <div className="stat-row"><span className="stat-label">⚔️ Ataque</span><span className="stat-value">
                      {playerStats.attack}
                      {playerStats.attack > playerStats.baseAttack && <span style={{color:'#34d399', fontSize:'11px', marginLeft:'4px'}}>({playerStats.baseAttack}+{playerStats.attack - playerStats.baseAttack})</span>}
                    </span></div>
                    <div className="stat-row"><span className="stat-label">🛡️ Defensa</span><span className="stat-value">
                      {playerStats.defense}
                      {playerStats.defense > playerStats.baseDefense && <span style={{color:'#34d399', fontSize:'11px', marginLeft:'4px'}}>({playerStats.baseDefense}+{playerStats.defense - playerStats.baseDefense})</span>}
                    </span></div>
                    <div className="stat-row"><span className="stat-label">💨 Velocidad</span><span className="stat-value">
                      {playerStats.speed}
                      {playerStats.speed > playerStats.baseSpeed && <span style={{color:'#34d399', fontSize:'11px', marginLeft:'4px'}}>({playerStats.baseSpeed}+{parseFloat((playerStats.speed - playerStats.baseSpeed).toFixed(2))})</span>}
                    </span></div>
                    <div className="stat-row"><span className="stat-label">🎯 Crit Chance</span><span className="stat-value">
                      {playerStats.critChance}%
                      {playerStats.critChance > playerStats.baseCritChance && <span style={{color:'#34d399', fontSize:'11px', marginLeft:'4px'}}>({playerStats.baseCritChance}%+{parseFloat((playerStats.critChance - playerStats.baseCritChance).toFixed(1))}%)</span>}
                    </span></div>
                    <div className="stat-row"><span className="stat-label">💥 Crit Daño</span><span className="stat-value">
                      x{playerStats.critDamage}
                      {playerStats.critDamage > playerStats.baseCritDamage && <span style={{color:'#34d399', fontSize:'11px', marginLeft:'4px'}}>(x{playerStats.baseCritDamage}+{parseFloat((playerStats.critDamage - playerStats.baseCritDamage).toFixed(2))})</span>}
                    </span></div>
                  </div>
                {/* XP Bar */}
                <div className="stats-exp-section">
                  <div className="stats-exp-label">
                    <span>✨ Experiencia</span>
                    <span>{playerStats.exp} / {playerStats.expToNext} EXP</span>
                  </div>
                  <div className="stats-exp-bar-bg">
                    <div className="stats-exp-bar-fill" style={{ width: Math.min(100, (playerStats.exp / playerStats.expToNext) * 100) + '%' }}></div>
                  </div>
                </div>
              </div>
              <div className="inventory-panels-container">
                <div className="inventory-left-panel">
                  <h3 style={{ color: '#a78bfa', fontSize: '14px', marginTop: '14px', borderBottom: '1px solid rgba(167,139,250,0.3)', paddingBottom: '5px' }}>🎒 Equipo</h3>
                  <div className="equipment-grid">
                    {renderSlot('helmet', '⛑️ Casco', 'eq-helmet')}
                    {renderSlot('amulet', '🧿 Amuleto', 'eq-amulet')}
                    {renderSlot('weapon', '⚔️ Arma', 'eq-weapon')}
                    {renderSlot('chestplate', '🛡️ Pecho', 'eq-chestplate')}
                    {renderSlot('ring1', '💍 Anillo 1', 'eq-ring1')}
                    {renderSlot('ring2', '💍 Anillo 2', 'eq-ring2')}
                    {renderSlot('orb', '🔮 Orbe', 'eq-orb')}
                  </div>
                </div>

                <div className="inventory-right-panel">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '14px', borderBottom: '1px solid rgba(52,211,153,0.3)', paddingBottom: '5px' }}>
                    <h3 style={{ color: '#34d399', fontSize: '14px', margin: 0 }}>🎒 Mochila</h3>
                    <button
                      onClick={() => socketRef.current?.emit('sellAll')}
                      style={{
                        fontSize: '10px', fontWeight: 'bold', padding: '3px 8px',
                        background: 'linear-gradient(135deg, rgba(52,211,153,0.15), rgba(52,211,153,0.05))',
                        border: '1px solid rgba(52,211,153,0.5)', borderRadius: '6px',
                        color: '#34d399', cursor: 'pointer', transition: 'all 0.2s',
                        letterSpacing: '0.3px',
                      }}
                      onMouseEnter={e => { e.target.style.background = 'rgba(52,211,153,0.25)'; e.target.style.boxShadow = '0 0 8px rgba(52,211,153,0.3)'; }}
                      onMouseLeave={e => { e.target.style.background = 'linear-gradient(135deg, rgba(52,211,153,0.15), rgba(52,211,153,0.05))'; e.target.style.boxShadow = 'none'; }}
                    >
                      💰 Vender todo
                    </button>
                  </div>
                  <div className="backpack-grid">
                    {Array.from({length: 20}).map((_, i) => renderSlot(`inv${i}`, `${i+1}`))}
                  </div>
                </div>

                <div className="inventory-crafting-panel">
                  <h3 style={{ color: '#fbbf24', fontSize: '14px', marginTop: '14px', borderBottom: '1px solid rgba(251,191,36,0.3)', paddingBottom: '5px', textAlign: 'center' }}>🛠️ Crafting</h3>

                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: '6px' }}>
                    <div className="crafting-grid">
                      {Array.from({length: 4}).map((_, i) => renderSlot(`craft${i}`, `C${i+1}`))}
                    </div>

                    <button
                      className={`craft-btn ${isCrafting ? 'crafting' : ''}`}
                      disabled={isCrafting}
                      onClick={() => {
                        setIsCrafting(true);
                        setCraftResultItem(null);
                        socketRef.current?.emit('craftRequest');
                        setTimeout(() => setIsCrafting(false), 2000);
                      }}
                    >
                      ⚒️ CRAFT
                    </button>
                  </div>



                  {/* Sell drop-zone */}
                  <div
                    className={`sell-drop-zone${(selectedSlot && inventory[selectedSlot]) ? ' sell-ready' : ''}`}
                    onDragOver={(e) => { e.preventDefault(); e.currentTarget.classList.add('sell-drag-over'); }}
                    onDragLeave={(e) => { e.currentTarget.classList.remove('sell-drag-over'); }}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.currentTarget.classList.remove('sell-drag-over');
                      const source = e.dataTransfer.getData('text/plain');
                      if (source && inventory[source]) {
                        sellItem(source);
                        setSelectedSlot(null);
                      }
                    }}
                    onClick={() => {
                      if (selectedSlot && inventory[selectedSlot]) {
                        sellItem(selectedSlot);
                        setSelectedSlot(null);
                      }
                    }}
                  >
                    <span style={{ fontSize: '20px' }}>🪙</span>
                    <span style={{ fontSize: '10px', color: (selectedSlot && inventory[selectedSlot]) ? '#fbbf24' : '#888', marginTop: '2px' }}>Vender</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── CHAT GLOBAL ── */}
      <div
        id="chat-panel"
        style={{
          position: 'fixed', bottom: 8, left: 8,
          width: 280, zIndex: 50,
          fontFamily: 'Inter, sans-serif',
          userSelect: chatFocused ? 'text' : 'none',
        }}
      >
        {/* Messages */}
        <div style={{
          maxHeight: 130, overflowY: 'auto',
          display: 'flex', flexDirection: 'column', gap: 2,
          marginBottom: 4,
          padding: '4px 6px',
          background: (showChatMsgs || chatFocused) ? 'rgba(0,0,0,0.45)' : 'transparent',
          borderRadius: 6,
          opacity: (showChatMsgs || chatFocused) ? 1 : 0,
          transition: 'opacity 0.3s ease',
          pointerEvents: (showChatMsgs || chatFocused) ? 'auto' : 'none'
        }} ref={chatEndRef}>
          {chatMessages.map((m, i) => (
            <div key={i} style={{ fontSize: 12, color: '#e2e8f0', lineHeight: '1.4' }}>
              <span style={{ color: '#a5b4fc', fontWeight: 700 }}>{m.name}: </span>
              <span>{m.text}</span>
            </div>
          ))}
        </div>
        {/* Input */}
        <div style={{ display: 'flex', gap: 4, opacity: chatFocused ? 1 : 0.6, transition: 'opacity 0.2s ease' }}>
          <input
            id="chat-input"
            type="text"
            placeholder="Presioná T para chatear..."
            value={chatInput}
            onFocus={() => {
              setChatFocused(true);
              setShowChatMsgs(true);
              clearTimeout(chatHideTimer.current);
            }}
            onBlur={() => {
              setChatFocused(false);
              chatHideTimer.current = setTimeout(() => setShowChatMsgs(false), 7000);
            }}
            onChange={e => setChatInput(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && chatInput.trim()) {
                socketRef.current?.emit('chat', { text: chatInput.trim() });
                setChatInput('');
                e.target.blur();
              }
              if (e.key === 'Escape') { e.target.blur(); }
            }}
            style={{
              flex: 1, padding: '4px 8px', borderRadius: 5,
              border: '1px solid rgba(255,255,255,0.2)',
              background: 'rgba(15,15,30,0.85)', color: '#fff',
              fontSize: 12, outline: 'none',
            }}
          />
          <button
            onClick={() => {
              if (chatInput.trim()) {
                socketRef.current?.emit('chat', { text: chatInput.trim() });
                setChatInput('');
                document.getElementById('chat-input')?.blur();
              }
            }}
            style={{
              padding: '4px 10px', borderRadius: 5, border: 'none',
              background: '#4f46e5', color: '#fff', fontSize: 12,
              cursor: 'pointer', fontWeight: 700,
            }}
          >↩</button>
        </div>
      </div>

      {/* ── CHAT GLOBAL ── */}
      {showInventory && (
        <FloatingItemTooltip activeTooltip={activeTooltip} inventory={inventory} />
      )}

      {/* ── ORB LEVEL UP MODAL ── */}
      {orbLevelUpData && (
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          background: 'rgba(0,0,0,0.85)', backdropFilter: 'blur(10px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          zIndex: 100000,
          animation: 'fadeIn 0.3s ease-out'
        }}>
          <div style={{
            background: 'linear-gradient(135deg, #1e293b, #0f172a)',
            padding: '30px', borderRadius: '16px',
            border: `2px solid ${orbLevelUpData.orbColor || '#a855f7'}`,
            width: '90%', maxWidth: '600px',
            boxShadow: `0 0 40px ${orbLevelUpData.orbColor || '#a855f7'}40`,
            textAlign: 'center', color: '#fff'
          }}>
            <h2 style={{ fontSize: '28px', marginBottom: '10px', textShadow: `0 0 10px ${orbLevelUpData.orbColor || '#a855f7'}` }}>
              ¡{orbLevelUpData.orbName || 'Tu Orbe'} subió de nivel!
            </h2>
            <p style={{ color: '#cbd5e1', marginBottom: '30px', fontSize: '16px' }}>
              Elige una mejora para tu orbe. Esta decisión es permanente.
            </p>
            
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '15px' }}>
              {orbLevelUpData.choices && orbLevelUpData.choices.map((choice, idx) => (
                <div 
                  key={idx}
                  onClick={() => {
                    socketRef.current?.emit('orbUpgradeChoice', { choiceId: choice.id });
                    setOrbLevelUpData(null);
                  }}
                  style={{
                    background: 'rgba(255,255,255,0.05)',
                    border: '1px solid rgba(255,255,255,0.1)',
                    borderRadius: '12px',
                    padding: '20px 15px',
                    cursor: 'pointer',
                    transition: 'all 0.2s ease',
                    display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center'
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = 'rgba(255,255,255,0.1)';
                    e.currentTarget.style.transform = 'translateY(-3px)';
                    e.currentTarget.style.borderColor = orbLevelUpData.orbColor || '#a855f7';
                    e.currentTarget.style.boxShadow = `0 5px 15px ${orbLevelUpData.orbColor || '#a855f7'}40`;
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = 'rgba(255,255,255,0.05)';
                    e.currentTarget.style.transform = 'translateY(0)';
                    e.currentTarget.style.borderColor = 'rgba(255,255,255,0.1)';
                    e.currentTarget.style.boxShadow = 'none';
                  }}
                >
                  <div style={{ 
                    fontSize: '32px', marginBottom: '10px',
                    textShadow: choice.id.startsWith('skill_') ? `0 0 15px ${orbLevelUpData.orbColor}` : 'none'
                  }}>
                    {choice.id.startsWith('skill_') ? '🌟' : '📈'}
                  </div>
                  <h3 style={{ fontSize: '18px', marginBottom: '8px', color: choice.id.startsWith('skill_') ? orbLevelUpData.orbColor : '#fff' }}>
                    {choice.label}
                  </h3>
                  <p style={{ fontSize: '13px', color: '#94a3b8', margin: 0, lineHeight: 1.4 }}>
                    {choice.description}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div> // end game-wrapper playing
      )}
    </div>
  );
}
