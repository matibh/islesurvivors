import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';

/**
 * Renderizador 3D Ultra High FPS para mobs Fantasma / Zombie.
 * - Modelo: /sprites/lite-zombie-animations.glb (11 mallas optimizadas, sin armas ni armaduras)
 * - Materiales compartidos Lambert (sin costo de fragment PBR, colores horneados en vértices)
 * - Canvas 64x64 de ultra bajo costo para coincidir 1:1 con el tamaño en pantalla (48px)
 * - Animación de caminata lenta: 'walkGolem' a 0.65x
 * - Animación de colisión / ataque: 'thrust' a 1.25x
 * - Animación de reposo: 'idle'
 */

let gltfCache = null;
let gltfPromise = null;

export function loadGhostModel() {
  if (gltfCache) return Promise.resolve(gltfCache);
  if (gltfPromise) return gltfPromise;

  const file = '/sprites/lite-zombie-animations.glb?v=2';

  gltfPromise = new Promise((resolve, reject) => {
    const loader = new GLTFLoader();
    loader.load(
      file,
      (gltf) => {
        gltfCache = gltf;
        console.log(`[GhostRenderer] ${file} (High FPS) cargado con éxito. Animaciones:`,
          gltf.animations.map(a => a.name));
        resolve(gltf);
      },
      undefined,
      (err) => {
        console.error(`[GhostRenderer] Error cargando ${file}:`, err);
        reject(err);
      }
    );
  });

  return gltfPromise;
}

// Precargar modelo inmediatamente
loadGhostModel().catch(() => {});

// Materiales compartidos globales de ultra alto rendimiento (cero clonación en tiempo de ejecución)
const sharedNormalBodyMat = new THREE.MeshLambertMaterial({
  vertexColors: true,
});
const sharedNormalEyeMat = new THREE.MeshBasicMaterial({
  color: 0xff1100,
});
const sharedEliteBodyMat = new THREE.MeshLambertMaterial({
  vertexColors: true,
  color: 0xc084fc, // Tinte púrpura para zombi élite
});
const sharedEliteEyeMat = new THREE.MeshBasicMaterial({
  color: 0xf43f5e,
});

export class GhostMobRenderer {
  constructor(canvasSize = 64) {
    this.canvasSize = canvasSize;
    this.instances = new Map(); // mobId -> instance data

    // Canvas y renderer WebGL compartido (64x64 optimizado para alto framerate)
    this.canvas = document.createElement('canvas');
    this.canvas.width = canvasSize;
    this.canvas.height = canvasSize;

    this.scene = new THREE.Scene();

    // Cámara isométrica para modelo humanoide
    this.camera = new THREE.PerspectiveCamera(44, 1.0, 0.1, 50);
    this.camera.position.set(0, 4.2, 4.4);
    this.camera.lookAt(0, 1.45, 0);

    // Iluminación blanca neutra
    this.ambientLight = new THREE.AmbientLight(0xffffff, 1.4);
    this.scene.add(this.ambientLight);

    this.dirLight = new THREE.DirectionalLight(0xffffff, 1.6);
    this.dirLight.position.set(3, 8, 4);
    this.scene.add(this.dirLight);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      alpha: true,
      antialias: false, // Desactivar MSAA pesado: en 48px es indistinguible y duplica los FPS
      powerPreference: 'high-performance',
      precision: 'mediump',
      depth: true,
      stencil: false,
    });
    this.renderer.setSize(canvasSize, canvasSize, false);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      console.warn('[GhostMobRenderer] WebGL context lost');
    });
  }

  getOrCreateInstance(mob) {
    let inst = this.instances.get(mob.id);
    const isElite = !!mob.isElite;

    // Si ya existe pero cambió el estado elite, desechar y recrear
    if (inst && inst.isElite !== isElite) {
      if (inst.mixer) inst.mixer.stopAllAction();
      this.instances.delete(mob.id);
      inst = null;
    }

    if (!inst) {
      if (!gltfCache) return null; // Aún cargando el GLTF

      const model = cloneSkeleton(gltfCache.scene);

      // Desarmado garantizado (sin armas)
      const weaponNode = model.getObjectByName('Weapon');
      if (weaponNode) weaponNode.visible = false;

      // Asignar materiales compartidos (sin costo de creación de materiales)
      const bodyMat = isElite ? sharedEliteBodyMat : sharedNormalBodyMat;
      const eyeMat = isElite ? sharedEliteEyeMat : sharedNormalEyeMat;

      model.traverse((child) => {
        if (child.isMesh) {
          if (child.name === 'Head_EyeMesh' || child.material?.name === 'eye') {
            child.material = eyeMat;
          } else {
            child.material = bodyMat;
          }
        }
      });

      const mixer = new THREE.AnimationMixer(model);
      const actions = {};
      gltfCache.animations.forEach((clip) => {
        actions[clip.name] = mixer.clipAction(clip);
      });

      // Animaciones: caminar usa 'walkGolem' y colisión usa 'thrust'
      let walkAnimName = 'walkGolem';
      if (!actions[walkAnimName]) {
        const found = Object.keys(actions).find(n => n.toLowerCase() === 'walkgolem');
        walkAnimName = found || (actions['walk'] ? 'walk' : 'idle');
      }

      let thrustAnimName = 'thrust';
      if (!actions[thrustAnimName]) {
        const found = Object.keys(actions).find(n => n.toLowerCase() === 'thrust');
        thrustAnimName = found || (actions['attack'] ? 'attack' : 'idle');
      }

      // Configurar acción de estocada (one-shot clamp)
      if (actions[thrustAnimName]) {
        actions[thrustAnimName].setLoop(THREE.LoopOnce, 1);
        actions[thrustAnimName].clampWhenFinished = true;
      }

      // Iniciar en idle
      if (actions['idle']) {
        actions['idle'].play();
      }

      inst = {
        id: mob.id,
        isElite,
        model,
        mixer,
        actions,
        walkAnimName,
        thrustAnimName,
        currentAnim: 'idle',
        isStriking: false,
        strikeEndTime: 0,
        strikeTimeout: null,
        currentAngle: 0,
        targetAngle: 0,
        lastTime: performance.now(),
        lastX: mob.x,
        lastY: mob.y,
        lastMoveTime: performance.now()
      };

      this.instances.set(mob.id, inst);
    }

    return inst;
  }

  executeStrike(inst, targetAngle = null) {
    if (inst.isStriking) return;

    const action = inst.actions[inst.thrustAnimName];
    if (!action) return;

    inst.isStriking = true;
    if (inst.strikeTimeout) clearTimeout(inst.strikeTimeout);

    if (typeof targetAngle === 'number' && Number.isFinite(targetAngle)) {
      inst.targetAngle = targetAngle;
      inst.currentAngle = targetAngle;
      inst.model.rotation.y = targetAngle;
    }

    const prevAction = inst.currentAnim ? inst.actions[inst.currentAnim] : null;

    action.reset();
    action.enabled = true;
    action.paused = false;
    action.time = 0;
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;

    // Velocidad de la estocada contundente
    const timeScale = 1.25;
    action.setEffectiveTimeScale(timeScale);
    action.setEffectiveWeight(1.0);

    if (prevAction && prevAction !== action) {
      action.crossFadeFrom(prevAction, 0.08, true);
    }
    action.play();
    inst.currentAnim = inst.thrustAnimName;

    const clipDuration = (action.getClip().duration / timeScale) * 1000;
    inst.strikeTimeout = setTimeout(() => {
      inst.isStriking = false;
      inst.strikeEndTime = performance.now();
      inst.currentAnim = null;
    }, clipDuration);
  }

  setInstanceAnimation(inst, animName, timeScale = 1.0) {
    if (inst.isStriking) return; // La estocada no se interrumpe
    if (!inst.actions[animName]) return;
    const action = inst.actions[animName];
    action.setEffectiveTimeScale(timeScale);

    if (inst.currentAnim === animName) {
      if (action.paused) action.paused = false;
      return;
    }

    const prevAction = inst.currentAnim ? inst.actions[inst.currentAnim] : null;
    action.enabled = true;
    action.paused = false;
    action.setEffectiveWeight(1.0);
    if (prevAction && prevAction !== action) {
      // Transición fluida sin resetear el tiempo a cero para no congelar los pasos
      action.crossFadeFrom(prevAction, 0.2, true);
    }
    action.play();
    inst.currentAnim = animName;
  }

  /**
   * Dibuja un fantasma/zombie en el contexto 2D del canvas principal.
   * @param {CanvasRenderingContext2D} ctx - Contexto del canvas del juego
   * @param {Object} mob - Objeto mob { id, x, y, direction, frame, moving, isElite }
   * @param {number} scale - Escala del mob (1.25 para elite, 1.0 para normal)
   * @param {Object} collisionOpts - { isColliding: boolean, targetAngle: number }
   * @returns {boolean} true si se renderizó en 3D, false si aún no estaba listo
   */
  draw(ctx, mob, scale = 1.0, collisionOpts = {}) {
    const inst = this.getOrCreateInstance(mob);
    if (!inst) return false;

    const now = performance.now();
    const delta = Math.min((now - inst.lastTime) / 1000, 0.1);
    inst.lastTime = now;

    // Detectar si está en colisión
    const isColliding = !!collisionOpts.isColliding;
    if (isColliding && !inst.isStriking && (now - inst.strikeEndTime > 200)) {
      this.executeStrike(inst, collisionOpts.targetAngle);
    }

    // Detectar movimiento: señal del servidor (mob.moving) o cambio de coordenadas
    const dx = mob.x - inst.lastX;
    const dy = mob.y - inst.lastY;
    const distSq = dx * dx + dy * dy;
    inst.lastX = mob.x;
    inst.lastY = mob.y;

    if (mob.moving || distSq > 0.0001 || (mob.frame && mob.frame > 0)) {
      inst.lastMoveTime = now;
    }

    // Ventana de 350ms para mantener el paso continuo entre ticks del socket
    const isMoving = (now - inst.lastMoveTime) < 350;

    if (!inst.isStriking) {
      if (isMoving) {
        // Usar animación 'walkGolem' a velocidad lenta zombi (0.65x)
        this.setInstanceAnimation(inst, inst.walkAnimName, 0.65);
      } else {
        // Usar 'idle'
        this.setInstanceAnimation(inst, 'idle', 0.8);
      }
    }

    // Orientación según colisión o dirección del mob
    if (!inst.isStriking) {
      if (mob.direction) {
        switch (mob.direction) {
          case 'down':  inst.targetAngle = 0; break;
          case 'up':    inst.targetAngle = Math.PI; break;
          case 'right': inst.targetAngle = Math.PI * 0.5; break;
          case 'left':  inst.targetAngle = -Math.PI * 0.5; break;
        }
      }
    } else if (typeof collisionOpts.targetAngle === 'number' && Number.isFinite(collisionOpts.targetAngle)) {
      inst.targetAngle = collisionOpts.targetAngle;
    }

    // Suavizar rotación
    if (Number.isFinite(inst.targetAngle) && Number.isFinite(inst.currentAngle)) {
      let diff = (inst.targetAngle - inst.currentAngle) % (Math.PI * 2);
      if (diff < -Math.PI) diff += Math.PI * 2;
      if (diff > Math.PI) diff -= Math.PI * 2;
      inst.currentAngle += diff * Math.min(delta * 12, 1.0);
      if (Number.isFinite(inst.currentAngle)) {
        inst.model.rotation.y = inst.currentAngle;
      }
    }

    inst.mixer.update(delta);

    // Renderizar escena WebGL con este modelo
    this.scene.add(inst.model);
    this.renderer.render(this.scene, this.camera);
    this.scene.remove(inst.model);

    // Dibujar en el canvas 2D del juego
    const drawSize = (inst.isElite ? 60 : 48) * scale;
    const drawX = mob.x + 11 - drawSize * 0.5;
    const drawY = mob.y + 7 - drawSize * 0.72;

    ctx.drawImage(this.canvas, drawX, drawY, drawSize, drawSize);
    return true;
  }

  /**
   * Limpia instancias de fantasmas/zombies que ya no están en el mundo
   * @param {Array|Set} activeMobIds - IDs de mobs activos en el frame actual
   */
  cleanup(activeMobIds) {
    const idSet = activeMobIds instanceof Set ? activeMobIds : new Set(activeMobIds);
    for (const [id, inst] of this.instances.entries()) {
      if (!idSet.has(id)) {
        if (inst.strikeTimeout) clearTimeout(inst.strikeTimeout);
        if (inst.mixer) inst.mixer.stopAllAction();
        this.instances.delete(id);
      }
    }
  }

  destroy() {
    for (const inst of this.instances.values()) {
      if (inst.strikeTimeout) clearTimeout(inst.strikeTimeout);
      if (inst.mixer) inst.mixer.stopAllAction();
    }
    this.instances.clear();
    if (this.renderer) {
      this.renderer.dispose();
    }
  }
}

// Instancia singleton compartida (canvas 64x64 ultra rápido)
export const ghostMobRenderer = new GhostMobRenderer(64);
