import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';

/**
 * Renderizador 3D para Arquero Esqueleto (skeleton-archer-animations.glb).
 * - Bow incluido (materiales bow-wood, bow-gold, bow-steel, bow-fletch visibles)
 * - Caminar: 'walkGolem' a 0.9x (lento, perezoso)
 * - Reposo:  'idle'
 * - Disparo: 'disparo' (one-shot, activado por mob.isShooting)
 * - Colisión melee (si el jugador se acerca demasiado): 'thrust'
 * - Canvas 80x80, Lambert, sin antialiasing
 */

let gltfCache = null;
let gltfPromise = null;

export function loadArcherModel() {
  if (gltfCache) return Promise.resolve(gltfCache);
  if (gltfPromise) return gltfPromise;

  const file = '/sprites/skeleton-archer-animations.glb?v=1';

  gltfPromise = new Promise((resolve, reject) => {
    const loader = new GLTFLoader();
    loader.load(
      file,
      (gltf) => {
        gltfCache = gltf;
        console.log('[ArcherRenderer] cargado. Animaciones:', gltf.animations.map(a => a.name));
        resolve(gltf);
      },
      undefined,
      (err) => {
        console.error('[ArcherRenderer] Error:', err);
        reject(err);
      }
    );
  });

  return gltfPromise;
}

loadArcherModel().catch(() => {});

// Materiales compartidos Lambert (zero GGX cost)
const sharedBodyMat = new THREE.MeshLambertMaterial({ vertexColors: true });
const sharedPlainMat = new THREE.MeshLambertMaterial({ color: 0xdddddd });
const sharedEyeMat  = new THREE.MeshBasicMaterial({ color: 0xff1e0a });
const sharedBowMat  = new THREE.MeshLambertMaterial({ vertexColors: true });

const sharedEliteBodyMat = new THREE.MeshLambertMaterial({ vertexColors: true, color: 0xd4a800 }); // tinte dorado elite
const sharedElitePlainMat = new THREE.MeshLambertMaterial({ color: 0xd4a800 });
const sharedEliteEyeMat  = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
const sharedEliteBowMat  = new THREE.MeshLambertMaterial({ vertexColors: true, color: 0xd97706 });

export class ArcherMobRenderer {
  constructor(canvasSize = 80) {
    this.canvasSize = canvasSize;
    this.instances = new Map();

    this.canvas = document.createElement('canvas');
    this.canvas.width = canvasSize;
    this.canvas.height = canvasSize;

    this.scene = new THREE.Scene();

    this.camera = new THREE.PerspectiveCamera(44, 1.0, 0.1, 50);
    this.camera.position.set(0, 4.2, 4.4);
    this.camera.lookAt(0, 1.6, 0);

    this.ambientLight = new THREE.AmbientLight(0xffffff, 1.4);
    this.scene.add(this.ambientLight);
    this.dirLight = new THREE.DirectionalLight(0xffffff, 1.6);
    this.dirLight.position.set(3, 8, 4);
    this.scene.add(this.dirLight);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      alpha: true,
      antialias: false,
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
      console.warn('[ArcherMobRenderer] WebGL context lost');
    });
  }

  getOrCreateInstance(mob) {
    let inst = this.instances.get(mob.id);
    const isElite = !!mob.isElite;

    if (inst && inst.isElite !== isElite) {
      if (inst.thrustTimeout) clearTimeout(inst.thrustTimeout);
      if (inst.shootTimeout) clearTimeout(inst.shootTimeout);
      if (inst.mixer) inst.mixer.stopAllAction();
      this.instances.delete(mob.id);
      inst = null;
    }

    if (!inst) {
      if (!gltfCache) return null;

      const model = cloneSkeleton(gltfCache.scene);
      const bodyMat  = isElite ? sharedEliteBodyMat : sharedBodyMat;
      const plainMat = isElite ? sharedElitePlainMat : sharedPlainMat;
      const eyeMat   = isElite ? sharedEliteEyeMat  : sharedEyeMat;
      const bowMat   = isElite ? sharedEliteBowMat  : sharedBowMat;

      model.traverse((child) => {
        if (!child.isMesh) return;
        const matName = child.material?.name || '';
        if (matName === 'eye') {
          child.material = eyeMat;
        } else if (!child.geometry.attributes.color) {
          child.material = plainMat;
        } else if (matName.startsWith('bow')) {
          child.material = bowMat;
        } else {
          child.material = bodyMat;
        }
      });

      const mixer = new THREE.AnimationMixer(model);
      const actions = {};
      gltfCache.animations.forEach((clip) => {
        actions[clip.name] = mixer.clipAction(clip);
      });

      // Animación de caminar: walkGolem (lento)
      const walkAnimName = actions['walkGolem'] ? 'walkGolem' : (actions['walk'] ? 'walk' : 'idle');

      // Animación de disparo
      const shootAnimName = actions['disparo'] ? 'disparo' : (actions['attack'] ? 'attack' : 'idle');

      // Animación de colisión melee
      const thrustAnimName = actions['thrust'] ? 'thrust' : (actions['attack'] ? 'attack' : 'idle');

      // Configurar one-shots
      for (const name of [shootAnimName, thrustAnimName]) {
        if (actions[name]) {
          actions[name].setLoop(THREE.LoopOnce, 1);
          actions[name].clampWhenFinished = true;
        }
      }

      if (actions['idle']) actions['idle'].play();

      inst = {
        id: mob.id,
        isElite,
        model,
        mixer,
        actions,
        walkAnimName,
        shootAnimName,
        thrustAnimName,
        currentAnim: 'idle',
        isShooting: false,
        isThrusting: false,
        shootTimeout: null,
        thrustTimeout: null,
        shootEndTime: 0,
        thrustEndTime: 0,
        currentAngle: 0,
        targetAngle: 0,
        lastTime: performance.now(),
        lastX: mob.x,
        lastY: mob.y,
        lastMoveTime: 0,
        lastShootingState: false,
      };

      this.instances.set(mob.id, inst);
    }

    return inst;
  }

  _playOneShot(inst, animName, timeScale = 1.0, onDone) {
    const action = inst.actions[animName];
    if (!action) { if (onDone) onDone(); return; }

    const prevAction = inst.currentAnim ? inst.actions[inst.currentAnim] : null;
    action.reset();
    action.enabled = true;
    action.paused = false;
    action.time = 0;
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.setEffectiveTimeScale(timeScale);
    action.setEffectiveWeight(1.0);
    if (prevAction && prevAction !== action) action.crossFadeFrom(prevAction, 0.08, true);
    action.play();
    inst.currentAnim = animName;

    const duration = (action.getClip().duration / timeScale) * 1000;
    return setTimeout(() => { if (onDone) onDone(); }, duration);
  }

  setAnim(inst, animName, timeScale = 1.0) {
    if (inst.isShooting || inst.isThrusting) return;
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
    if (prevAction && prevAction !== action) action.crossFadeFrom(prevAction, 0.2, true);
    action.play();
    inst.currentAnim = animName;
  }

  /**
   * @param {CanvasRenderingContext2D} ctx
   * @param {Object} mob - { id, x, y, direction, moving, isElite, isShooting }
   * @param {number} scale
   * @param {Object} opts - { isColliding, targetAngle }
   */
  draw(ctx, mob, scale = 1.0, opts = {}) {
    const inst = this.getOrCreateInstance(mob);
    if (!inst) return false;

    const now = performance.now();
    const delta = Math.min((now - inst.lastTime) / 1000, 0.1);
    inst.lastTime = now;

    // --- Disparo (animación 'disparo') activado por flag del servidor ---
    const serverShooting = !!mob.isShooting;
    if (serverShooting && !inst.lastShootingState && !inst.isShooting && !inst.isThrusting) {
      inst.isShooting = true;
      if (inst.shootTimeout) clearTimeout(inst.shootTimeout);
      inst.shootTimeout = this._playOneShot(inst, inst.shootAnimName, 1.0, () => {
        inst.isShooting = false;
        inst.shootEndTime = performance.now();
        inst.currentAnim = null;
      });
    }
    inst.lastShootingState = serverShooting;

    // --- Colisión melee (thrust) si el jugador se acercó demasiado ---
    const isColliding = !!opts.isColliding;
    if (isColliding && !inst.isThrusting && !inst.isShooting && (now - inst.thrustEndTime > 300)) {
      inst.isThrusting = true;
      if (inst.thrustTimeout) clearTimeout(inst.thrustTimeout);
      inst.thrustTimeout = this._playOneShot(inst, inst.thrustAnimName, 1.3, () => {
        inst.isThrusting = false;
        inst.thrustEndTime = performance.now();
        inst.currentAnim = null;
      });
    }

    // --- Animación base ---
    const dx = mob.x - inst.lastX;
    const dy = mob.y - inst.lastY;
    inst.lastX = mob.x;
    inst.lastY = mob.y;

    if (mob.moving || (dx * dx + dy * dy) > 0.0001 || (mob.frame && mob.frame > 0)) {
      inst.lastMoveTime = now;
    }
    const isMoving = (now - inst.lastMoveTime) < 350;

    if (!inst.isShooting && !inst.isThrusting) {
      if (isMoving) {
        this.setAnim(inst, inst.walkAnimName, 0.9);
      } else {
        this.setAnim(inst, 'idle', 0.8);
      }
    }

    // --- Orientación ---
    if (!inst.isShooting && !inst.isThrusting) {
      if (mob.direction) {
        switch (mob.direction) {
          case 'down':  inst.targetAngle = 0; break;
          case 'up':    inst.targetAngle = Math.PI; break;
          case 'right': inst.targetAngle = Math.PI * 0.5; break;
          case 'left':  inst.targetAngle = -Math.PI * 0.5; break;
        }
      }
    } else if (typeof opts.targetAngle === 'number' && Number.isFinite(opts.targetAngle)) {
      inst.targetAngle = opts.targetAngle;
    }

    if (Number.isFinite(inst.targetAngle) && Number.isFinite(inst.currentAngle)) {
      let diff = (inst.targetAngle - inst.currentAngle) % (Math.PI * 2);
      if (diff < -Math.PI) diff += Math.PI * 2;
      if (diff > Math.PI) diff -= Math.PI * 2;
      inst.currentAngle += diff * Math.min(delta * 12, 1.0);
      if (Number.isFinite(inst.currentAngle)) inst.model.rotation.y = inst.currentAngle;
    }

    inst.mixer.update(delta);

    this.scene.add(inst.model);
    this.renderer.render(this.scene, this.camera);
    this.scene.remove(inst.model);

    const drawSize = (inst.isElite ? 64 : 50) * scale;
    const drawX = mob.x + 11 - drawSize * 0.5;
    const drawY = mob.y + 7 - drawSize * 0.72;

    ctx.drawImage(this.canvas, drawX, drawY, drawSize, drawSize);
    return true;
  }

  cleanup(activeMobIds) {
    const idSet = activeMobIds instanceof Set ? activeMobIds : new Set(activeMobIds);
    for (const [id, inst] of this.instances.entries()) {
      if (!idSet.has(id)) {
        if (inst.shootTimeout) clearTimeout(inst.shootTimeout);
        if (inst.thrustTimeout) clearTimeout(inst.thrustTimeout);
        if (inst.mixer) inst.mixer.stopAllAction();
        this.instances.delete(id);
      }
    }
  }

  destroy() {
    for (const inst of this.instances.values()) {
      if (inst.shootTimeout) clearTimeout(inst.shootTimeout);
      if (inst.thrustTimeout) clearTimeout(inst.thrustTimeout);
      if (inst.mixer) inst.mixer.stopAllAction();
    }
    this.instances.clear();
    if (this.renderer) this.renderer.dispose();
  }
}

export const archerMobRenderer = new ArcherMobRenderer(80);
