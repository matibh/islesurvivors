import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';

/**
 * Renderizador 3D para Mago Esqueleto (skeleton-mage-animations.glb).
 * - Palo del staff alargado hacia la punta del orbe para evitar separación visual.
 * - Desplazamiento/caminar: siempre usa animación procedural 'levitar' (levitando hacia adelante).
 * - Ataque: siempre usa animación procedural 'mage_attack' (one-shot, activado por mob.isShooting).
 * - Daño recibido: siempre usa animación procedural 'mage_hit' (one-shot al bajar mob.hp).
 * - Canvas 80x80, Lambert, sin antialiasing.
 */

let gltfCache = null;
let gltfPromise = null;

export function loadMageModel() {
  if (gltfCache) return Promise.resolve(gltfCache);
  if (gltfPromise) return gltfPromise;

  const file = '/sprites/skeleton-mage-animations.glb?v=1';

  gltfPromise = new Promise((resolve, reject) => {
    const loader = new GLTFLoader();
    loader.load(
      file,
      (gltf) => {
        gltfCache = gltf;
        console.log('[MageRenderer] cargado. Animaciones:', gltf.animations.map(a => a.name));
        resolve(gltf);
      },
      undefined,
      (err) => {
        console.error('[MageRenderer] Error:', err);
        reject(err);
      }
    );
  });

  return gltfPromise;
}

loadMageModel().catch(() => {});

// Materiales compartidos Lambert (zero GGX cost)
const sharedBodyMat = new THREE.MeshLambertMaterial({ vertexColors: true });
const sharedPlainMat = new THREE.MeshLambertMaterial({ color: 0xdddddd });
const sharedEyeMat  = new THREE.MeshBasicMaterial({ color: 0xc084fc }); // ojos violeta arcano

const sharedEliteBodyMat  = new THREE.MeshLambertMaterial({ vertexColors: true, color: 0xd4a800 });
const sharedElitePlainMat = new THREE.MeshLambertMaterial({ color: 0xd4a800 });
const sharedEliteEyeMat   = new THREE.MeshBasicMaterial({ color: 0xf59e0b });

function makeRotTrack(boneName, times, eulers) {
  const quatArray = [];
  eulers.forEach(([x, y, z]) => {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z));
    quatArray.push(q.x, q.y, q.z, q.w);
  });
  return new THREE.QuaternionKeyframeTrack(boneName + '.quaternion', times, quatArray);
}

/**
 * Animación 'levitar': el mago flota en el aire inclinado hacia adelante,
 * con las piernas ligeramente arrastradas hacia atrás y el báculo apuntando al frente.
 */
function createLevitarClip() {
  const times = [0, 0.5, 1.0];
  const tracks = [
    // Flotación vertical suave en bucle
    new THREE.VectorKeyframeTrack('skeleton-mage.position', times, [
      0, 0.36, 0,
      0, 0.48, 0,
      0, 0.36, 0,
    ]),
    // Inclinación hacia adelante (+X en Three.js = inclinar torso hacia +Z)
    makeRotTrack('skeleton-mage', times, [
      [0.26, 0, 0],
      [0.30, 0, 0],
      [0.26, 0, 0],
    ]),
    // Piernas flotando hacia atrás
    makeRotTrack('LegL', times, [
      [0.30, 0, -0.05],
      [0.38, 0, -0.07],
      [0.30, 0, -0.05],
    ]),
    makeRotTrack('KneeL', times, [
      [-0.36, 0, 0],
      [-0.44, 0, 0],
      [-0.36, 0, 0],
    ]),
    makeRotTrack('LegR', times, [
      [0.24, 0, 0.05],
      [0.32, 0, 0.07],
      [0.24, 0, 0.05],
    ]),
    makeRotTrack('KneeR', times, [
      [-0.28, 0, 0],
      [-0.38, 0, 0],
      [-0.28, 0, 0],
    ]),
    // Brazo izquierdo ligeramente hacia atrás en equilibrio
    makeRotTrack('ArmL', times, [
      [0.35, 0, -0.18],
      [0.42, 0, -0.24],
      [0.35, 0, -0.18],
    ]),
    makeRotTrack('ElbowL', times, [
      [-0.25, 0, 0],
      [-0.32, 0, 0],
      [-0.25, 0, 0],
    ]),
    // Brazo derecho sosteniendo el báculo hacia adelante
    makeRotTrack('ArmR', times, [
      [-0.55, -0.12, 0.12],
      [-0.65, -0.12, 0.16],
      [-0.55, -0.12, 0.12],
    ]),
    makeRotTrack('ElbowR', times, [
      [-0.35, 0, 0],
      [-0.42, 0, 0],
      [-0.35, 0, 0],
    ]),
    // Cabeza mirando al frente compensando la inclinación del torso
    makeRotTrack('Head', times, [
      [-0.18, 0, 0],
      [-0.22, 0, 0],
      [-0.18, 0, 0],
    ]),
  ];
  return new THREE.AnimationClip('levitar', 1.0, tracks);
}

/**
 * Animación 'mage_attack': alza el báculo canalizando energía y proyecta el orbe Saturno hacia adelante.
 */
function createMageAttackClip() {
  const times = [0, 0.20, 0.40, 0.55, 0.72];
  const tracks = [
    new THREE.VectorKeyframeTrack('skeleton-mage.position', times, [
      0, 0.36, 0,
      0, 0.52, -0.08,
      0, 0.44, 0.14,
      0, 0.40, 0.06,
      0, 0.36, 0,
    ]),
    makeRotTrack('skeleton-mage', times, [
      [0.10, 0, 0],
      [-0.12, -0.15, 0],
      [0.30, 0.10, 0],
      [0.20, 0.04, 0],
      [0.10, 0, 0],
    ]),
    makeRotTrack('ArmR', times, [
      [-0.55, -0.10, 0.10],
      [-2.10, -0.25, 0.25],
      [-1.35, 0.05, -0.05],
      [-1.10, 0.0, 0.0],
      [-0.55, -0.10, 0.10],
    ]),
    makeRotTrack('ElbowR', times, [
      [-0.35, 0, 0],
      [-0.45, 0, 0],
      [-0.10, 0, 0],
      [-0.18, 0, 0],
      [-0.35, 0, 0],
    ]),
    makeRotTrack('ArmL', times, [
      [-0.20, 0.15, -0.10],
      [-1.05, 0.40, -0.28],
      [-0.80, 0.25, -0.18],
      [-0.45, 0.20, -0.12],
      [-0.20, 0.15, -0.10],
    ]),
    makeRotTrack('Head', times, [
      [0, 0, 0],
      [-0.14, 0, 0],
      [0.06, 0, 0],
      [0.02, 0, 0],
      [0, 0, 0],
    ]),
  ];
  return new THREE.AnimationClip('mage_attack', 0.72, tracks);
}

/**
 * Animación 'mage_hit': retroceso al recibir daño.
 */
function createMageHitClip() {
  const times = [0, 0.12, 0.26, 0.42];
  const tracks = [
    new THREE.VectorKeyframeTrack('skeleton-mage.position', times, [
      0, 0.30, 0,
      0, 0.22, -0.18,
      0, 0.28, -0.08,
      0, 0.30, 0,
    ]),
    makeRotTrack('skeleton-mage', times, [
      [0, 0, 0],
      [-0.32, 0, 0.08],
      [-0.14, 0, -0.04],
      [0, 0, 0],
    ]),
    makeRotTrack('Head', times, [
      [0, 0, 0],
      [-0.38, 0.15, 0],
      [-0.15, 0.05, 0],
      [0, 0, 0],
    ]),
    makeRotTrack('ArmL', times, [
      [0, 0, 0],
      [-0.60, 0, -0.55],
      [-0.25, 0, -0.25],
      [0, 0, 0],
    ]),
    makeRotTrack('ArmR', times, [
      [-0.40, 0, 0],
      [-0.95, 0, 0.45],
      [-0.60, 0, 0.20],
      [-0.40, 0, 0],
    ]),
  ];
  return new THREE.AnimationClip('mage_hit', 0.42, tracks);
}

export class MageMobRenderer {
  constructor(canvasSize = 80) {
    this.canvasSize = canvasSize;
    this.instances = new Map();

    this.canvas = document.createElement('canvas');
    this.canvas.width = canvasSize;
    this.canvas.height = canvasSize;

    this.scene = new THREE.Scene();

    this.camera = new THREE.PerspectiveCamera(48, 1.0, 0.1, 50);
    this.camera.position.set(0, 4.4, 5.0);
    this.camera.lookAt(0, 1.85, 0);

    this.ambientLight = new THREE.AmbientLight(0xffffff, 1.45);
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
      console.warn('[MageMobRenderer] WebGL context lost');
    });
  }

  getOrCreateInstance(mob) {
    let inst = this.instances.get(mob.id);
    const isElite = !!mob.isElite;

    if (inst && inst.isElite !== isElite) {
      if (inst.attackTimeout) clearTimeout(inst.attackTimeout);
      if (inst.hitTimeout) clearTimeout(inst.hitTimeout);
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

      model.traverse((child) => {
        if (!child.isMesh) return;
        const matName = child.material?.name || '';
        if (matName === 'eye') {
          child.material = eyeMat;
        } else if (!child.geometry.attributes.color) {
          // Conservar el color propio de mallas sin vertexColors (palo, orbe y anillo del staff)
          if (child.material && child.material.color) {
            const col = child.material.color.clone();
            const isStaffOrbOrRing = child.parent && child.parent.name === 'Group' && child.position.y > 0.9;
            child.material = new THREE.MeshLambertMaterial({
              color: col,
              emissive: isStaffOrbOrRing ? new THREE.Color(0x7c3aed) : new THREE.Color(0x000000),
              emissiveIntensity: isStaffOrbOrRing ? 0.55 : 0,
            });
          } else {
            child.material = plainMat;
          }
        } else {
          child.material = bodyMat;
        }
      });

      // Alargar el palo del staff hacia la punta del orbe para eliminar cualquier separación
      const elbowR = model.getObjectByName('ElbowR');
      if (elbowR) {
        const staffGroup = elbowR.children.find(c => c.name === 'Group' && c.children.length >= 3);
        if (staffGroup) {
          const poleMesh = staffGroup.children.find(c => c.isMesh && c.position.y < 0.8);
          if (poleMesh) {
            poleMesh.scale.y = 1.12;
            poleMesh.position.y += 0.10;
          }
        }
      }

      const mixer = new THREE.AnimationMixer(model);
      const actions = {};
      gltfCache.animations.forEach((clip) => {
        actions[clip.name] = mixer.clipAction(clip);
      });

      // Registrar clips procedurales requeridos para el Mago Esqueleto
      const levitarClip = createLevitarClip();
      actions['levitar'] = mixer.clipAction(levitarClip);

      const attackClip = createMageAttackClip();
      actions['mage_attack'] = mixer.clipAction(attackClip);
      actions['mage_attack'].setLoop(THREE.LoopOnce, 1);
      actions['mage_attack'].clampWhenFinished = true;

      const hitClip = createMageHitClip();
      actions['mage_hit'] = mixer.clipAction(hitClip);
      actions['mage_hit'].setLoop(THREE.LoopOnce, 1);
      actions['mage_hit'].clampWhenFinished = true;

      if (actions['idle']) actions['idle'].play();

      inst = {
        id: mob.id,
        isElite,
        model,
        mixer,
        actions,
        currentAnim: 'idle',
        isAttacking: false,
        isHit: false,
        attackTimeout: null,
        hitTimeout: null,
        hitEndTime: 0,
        currentAngle: 0,
        targetAngle: 0,
        lastTime: performance.now(),
        lastX: mob.x,
        lastY: mob.y,
        lastMoveTime: 0,
        lastShootingState: false,
        lastHp: mob.hp,
      };

      this.instances.set(mob.id, inst);
    }

    return inst;
  }

  _playOneShot(inst, animName, timeScale = 1.0, onDone) {
    const action = inst.actions[animName];
    if (!action) { if (onDone) onDone(); return null; }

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
    if (inst.isAttacking || inst.isHit) return;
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
    if (prevAction && prevAction !== action) action.crossFadeFrom(prevAction, 0.16, true);
    action.play();
    inst.currentAnim = animName;
  }

  /**
   * @param {CanvasRenderingContext2D} ctx
   * @param {Object} mob - { id, x, y, hp, direction, moving, isElite, isShooting }
   * @param {number} scale
   * @param {Object} opts - { targetAngle }
   */
  draw(ctx, mob, scale = 1.0, opts = {}) {
    const inst = this.getOrCreateInstance(mob);
    if (!inst) return false;

    const now = performance.now();
    const delta = Math.min((now - inst.lastTime) / 1000, 0.1);
    inst.lastTime = now;

    // --- Detectar daño recibido -> reproducir 'mage_hit' ---
    if (typeof mob.hp === 'number' && typeof inst.lastHp === 'number' && mob.hp < inst.lastHp && mob.hp > 0) {
      if (!inst.isHit && (now - inst.hitEndTime > 200)) {
        inst.isHit = true;
        if (inst.hitTimeout) clearTimeout(inst.hitTimeout);
        inst.hitTimeout = this._playOneShot(inst, 'mage_hit', 1.0, () => {
          inst.isHit = false;
          inst.hitEndTime = performance.now();
          inst.currentAnim = null;
        });
      }
    }
    inst.lastHp = mob.hp;

    // --- Ataque ('mage_attack') activado por flag del servidor ---
    const serverShooting = !!mob.isShooting;
    if (serverShooting && !inst.lastShootingState && !inst.isAttacking && !inst.isHit) {
      inst.isAttacking = true;
      if (inst.attackTimeout) clearTimeout(inst.attackTimeout);
      inst.attackTimeout = this._playOneShot(inst, 'mage_attack', 1.0, () => {
        inst.isAttacking = false;
        inst.currentAnim = null;
      });
    }
    inst.lastShootingState = serverShooting;

    // --- Animación base: al caminar/desplazarse siempre usa 'levitar' ---
    const dx = mob.x - inst.lastX;
    const dy = mob.y - inst.lastY;
    inst.lastX = mob.x;
    inst.lastY = mob.y;

    if (mob.moving || (dx * dx + dy * dy) > 0.0001 || (mob.frame && mob.frame > 0)) {
      inst.lastMoveTime = now;
    }
    const isMoving = (now - inst.lastMoveTime) < 350;

    if (!inst.isAttacking && !inst.isHit) {
      if (isMoving) {
        this.setAnim(inst, 'levitar', 1.0);
      } else {
        this.setAnim(inst, 'idle', 0.8);
      }
    }

    // --- Orientación ---
    if (!inst.isAttacking && !inst.isHit) {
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

    const drawSize = (inst.isElite ? 74 : 58) * scale;
    const drawX = mob.x + 11 - drawSize * 0.5;
    const drawY = mob.y + 7 - drawSize * 0.70;

    // Sombra en el suelo donde está realmente posicionado el mago que levita
    const shadowX = mob.x + 11;
    const shadowY = mob.y + 9;
    const hoverPulse = isMoving ? (Math.sin(now / 160) * 0.08) : 0;
    const shadowRx = (inst.isElite ? 15 : 11.5) * scale * (1 - hoverPulse);
    const shadowRy = (inst.isElite ? 6.5 : 5) * scale * (1 - hoverPulse);
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
    ctx.beginPath();
    ctx.ellipse(shadowX, shadowY, shadowRx, shadowRy, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.drawImage(this.canvas, drawX, drawY, drawSize, drawSize);
    return true;
  }

  cleanup(activeMobIds) {
    const idSet = activeMobIds instanceof Set ? activeMobIds : new Set(activeMobIds);
    for (const [id, inst] of this.instances.entries()) {
      if (!idSet.has(id)) {
        if (inst.attackTimeout) clearTimeout(inst.attackTimeout);
        if (inst.hitTimeout) clearTimeout(inst.hitTimeout);
        if (inst.mixer) inst.mixer.stopAllAction();
        this.instances.delete(id);
      }
    }
  }

  destroy() {
    for (const inst of this.instances.values()) {
      if (inst.attackTimeout) clearTimeout(inst.attackTimeout);
      if (inst.hitTimeout) clearTimeout(inst.hitTimeout);
      if (inst.mixer) inst.mixer.stopAllAction();
    }
    this.instances.clear();
    if (this.renderer) this.renderer.dispose();
  }
}

export const mageMobRenderer = new MageMobRenderer(80);
