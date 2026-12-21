import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';

/**
 * Renderizador 3D Ultra High FPS para mobs Slime (slime_zombie-animations.glb).
 * - Modelo: /sprites/slime_zombie-animations.glb (14 mallas, 866 triángulos, vertex colors)
 * - Materiales compartidos Lambert (sin costo de fragment PBR)
 * - Canvas 64x64 de alto rendimiento
 * - Animación de caminata: 'walkGolem'
 * - Animación de colisión / ataque: 'thrust'
 * - Animación de reposo: 'idle'
 */

let gltfCache = null;
let gltfPromise = null;

export function loadSlimeModel() {
  if (gltfCache) return Promise.resolve(gltfCache);
  if (gltfPromise) return gltfPromise;

  const file = '/sprites/slime_zombie-animations.glb?v=1';

  gltfPromise = new Promise((resolve, reject) => {
    const loader = new GLTFLoader();
    loader.load(
      file,
      (gltf) => {
        gltfCache = gltf;
        console.log(`[SlimeRenderer] ${file} cargado con éxito. Animaciones:`,
          gltf.animations.map(a => a.name));
        resolve(gltf);
      },
      undefined,
      (err) => {
        console.error(`[SlimeRenderer] Error cargando ${file}:`, err);
        reject(err);
      }
    );
  });

  return gltfPromise;
}

loadSlimeModel().catch(() => {});

const sharedNormalBodyMat = new THREE.MeshLambertMaterial({
  vertexColors: true,
});
const sharedNormalEyeMat = new THREE.MeshBasicMaterial({
  vertexColors: true,
});
const sharedEliteBodyMat = new THREE.MeshLambertMaterial({
  vertexColors: true,
  color: 0xc084fc,
});
const sharedEliteEyeMat = new THREE.MeshBasicMaterial({
  color: 0xf43f5e,
});

export class SlimeMobRenderer {
  constructor(canvasSize = 64) {
    this.canvasSize = canvasSize;
    this.instances = new Map();

    this.canvas = document.createElement('canvas');
    this.canvas.width = canvasSize;
    this.canvas.height = canvasSize;

    this.scene = new THREE.Scene();

    this.camera = new THREE.PerspectiveCamera(44, 1.0, 0.1, 50);
    this.camera.position.set(0, 4.2, 4.4);
    this.camera.lookAt(0, 1.35, 0);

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
      console.warn('[SlimeMobRenderer] WebGL context lost');
    });
  }

  getOrCreateInstance(mob) {
    let inst = this.instances.get(mob.id);
    const isElite = !!mob.isElite;

    if (inst && inst.isElite !== isElite) {
      if (inst.strikeTimeout) clearTimeout(inst.strikeTimeout);
      if (inst.mixer) inst.mixer.stopAllAction();
      this.instances.delete(mob.id);
      inst = null;
    }

    if (!inst) {
      if (!gltfCache) return null;

      const model = cloneSkeleton(gltfCache.scene);
      const bodyMat = isElite ? sharedEliteBodyMat : sharedNormalBodyMat;
      const eyeMat = isElite ? sharedEliteEyeMat : sharedNormalEyeMat;

      model.traverse((child) => {
        if (child.isMesh) {
          if (child.material?.name === 'eye') {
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

      if (actions[thrustAnimName]) {
        actions[thrustAnimName].setLoop(THREE.LoopOnce, 1);
        actions[thrustAnimName].clampWhenFinished = true;
      }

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
    if (inst.isStriking) return;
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
      action.crossFadeFrom(prevAction, 0.2, true);
    }
    action.play();
    inst.currentAnim = animName;
  }

  draw(ctx, mob, scale = 1.0, collisionOpts = {}) {
    const inst = this.getOrCreateInstance(mob);
    if (!inst) return false;

    const now = performance.now();
    const delta = Math.min((now - inst.lastTime) / 1000, 0.1);
    inst.lastTime = now;

    const isColliding = !!collisionOpts.isColliding;
    if (isColliding && !inst.isStriking && (now - inst.strikeEndTime > 200)) {
      this.executeStrike(inst, collisionOpts.targetAngle);
    }

    const dx = mob.x - inst.lastX;
    const dy = mob.y - inst.lastY;
    const distSq = dx * dx + dy * dy;
    inst.lastX = mob.x;
    inst.lastY = mob.y;

    if (mob.moving || distSq > 0.0001 || (mob.frame && mob.frame > 0)) {
      inst.lastMoveTime = now;
    }

    const isMoving = (now - inst.lastMoveTime) < 350;

    if (!inst.isStriking) {
      if (isMoving) {
        this.setInstanceAnimation(inst, inst.walkAnimName, 1.4);
      } else {
        this.setInstanceAnimation(inst, 'idle', 0.8);
      }
    }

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

    this.scene.add(inst.model);
    this.renderer.render(this.scene, this.camera);
    this.scene.remove(inst.model);

    const drawSize = (inst.isElite ? 54 : 42) * scale;
    const drawX = mob.x + 11 - drawSize * 0.5;
    const drawY = mob.y + 7 - drawSize * 0.72;

    ctx.drawImage(this.canvas, drawX, drawY, drawSize, drawSize);
    return true;
  }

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

export const slimeMobRenderer = new SlimeMobRenderer(64);
