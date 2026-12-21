import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';

/**
 * Renderizador 3D para mobs esqueleto (normal y elite/knight).
 * - Esqueleto normal: skeleton-animations.glb con animación 'walkRelax'
 * - Esqueleto elite: skeleton-knight-animations.glb con animación 'walk'
 * - Cuando están quietos usan 'idle' (los esqueletos no sprintean)
 * - Comparten 1 único WebGLRenderer para evitar el límite de contextos del navegador
 */

const gltfCache = {};
const gltfPromises = {};

// Materiales Lambert compartidos de alto rendimiento (sin costo de PBR GGX por píxel)
const sharedSkeletonBodyMat = new THREE.MeshLambertMaterial({
  vertexColors: true,
});
const sharedSkeletonEyeMat = new THREE.MeshBasicMaterial({
  color: 0xff1e0a,
});

export function loadSkeletonModel(isElite = false) {
  const key = isElite ? 'elite' : 'normal';
  if (gltfCache[key]) return Promise.resolve(gltfCache[key]);
  if (gltfPromises[key]) return gltfPromises[key];

  const file = isElite
    ? '/sprites/lite-skeleton-knight-animations.glb?v=4'
    : '/sprites/lite-skeleton-animations.glb?v=4';

  gltfPromises[key] = new Promise((resolve, reject) => {
    const loader = new GLTFLoader();
    loader.load(
      file,
      (gltf) => {
        gltfCache[key] = gltf;
        console.log(`[SkeletonRenderer] ${file} cargado con éxito. Animaciones:`,
          gltf.animations.map(a => a.name));
        resolve(gltf);
      },
      undefined,
      (err) => {
        console.error(`[SkeletonRenderer] Error cargando ${file}:`, err);
        reject(err);
      }
    );
  });

  return gltfPromises[key];
}

// Precargar ambos modelos inmediatamente
loadSkeletonModel(false).catch(() => {});
loadSkeletonModel(true).catch(() => {});

export class SkeletonMobRenderer {
  constructor(canvasSize = 128) {
    this.canvasSize = canvasSize;
    this.instances = new Map(); // mobId -> instance data

    // Canvas y renderer WebGL compartido
    this.canvas = document.createElement('canvas');
    this.canvas.width = canvasSize;
    this.canvas.height = canvasSize;

    this.scene = new THREE.Scene();

    this.camera = new THREE.PerspectiveCamera(44, 1.0, 0.1, 50);
    this.camera.position.set(0, 4.2, 4.4);
    this.camera.lookAt(0, 1.45, 0);

    // Iluminación blanca neutra para reflejar con total fidelidad los colores originales del GLB
    this.ambientLight = new THREE.AmbientLight(0xffffff, 1.3);
    this.scene.add(this.ambientLight);

    this.dirLight = new THREE.DirectionalLight(0xffffff, 1.6);
    this.dirLight.position.set(3, 8, 4);
    this.scene.add(this.dirLight);

    this.fillLight = new THREE.DirectionalLight(0xffffff, 0.7);
    this.fillLight.position.set(-3, 4, -2);
    this.scene.add(this.fillLight);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      alpha: true,
      antialias: false,
      powerPreference: 'high-performance',
      precision: 'mediump',
      stencil: false,
    });
    this.renderer.setSize(canvasSize, canvasSize, false);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      console.warn('[SkeletonMobRenderer] WebGL context lost');
    });
  }

  getOrCreateInstance(mob) {
    let inst = this.instances.get(mob.id);
    const isElite = !!mob.isElite;

    // Si ya existe pero cambió el tipo (elite vs normal), desechar y recrear
    if (inst && inst.isElite !== isElite) {
      if (inst.mixer) inst.mixer.stopAllAction();
      this.instances.delete(mob.id);
      inst = null;
    }

    if (!inst) {
      const gltf = gltfCache[isElite ? 'elite' : 'normal'];
      if (!gltf) return null; // Aún cargando el GLTF

      const model = cloneSkeleton(gltf.scene);

      // Materiales Lambert/Basic compartidos para máximo rendimiento (cero PBR pesado)
      model.traverse((child) => {
        if (child.isMesh && child.material) {
          if (child.material.name === 'eye') {
            child.material = sharedSkeletonEyeMat;
          } else {
            child.material = sharedSkeletonBodyMat;
          }
        }
      });

      const mixer = new THREE.AnimationMixer(model);
      const actions = {};
      gltf.animations.forEach((clip) => {
        actions[clip.name] = mixer.clipAction(clip);
      });

      // Animación de caminar: walkRelax para normal, walk para elite
      const walkAnim = isElite ? 'walk' : 'walkRelax';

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
        walkAnim,
        currentAnim: 'idle',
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

  setInstanceAnimation(inst, animName, timeScale = 1.0) {
    if (!inst.actions[animName]) return;
    const action = inst.actions[animName];
    action.setEffectiveTimeScale(timeScale);

    if (inst.currentAnim === animName) return;

    const prevAction = inst.currentAnim ? inst.actions[inst.currentAnim] : null;
    action.reset();
    action.enabled = true;
    action.setEffectiveWeight(1.0);
    if (prevAction) {
      action.crossFadeFrom(prevAction, 0.15, true);
    }
    action.play();
    inst.currentAnim = animName;
  }

  /**
   * Dibuja un skeleton en el contexto 2D del canvas principal.
   * @param {CanvasRenderingContext2D} ctx - Contexto del canvas del juego
   * @param {Object} mob - Objeto mob { id, x, y, direction, frame, isElite }
   * @param {number} scale - Escala del mob (1.25 para elite, 1.0 para normal)
   * @returns {boolean} true si se renderizó en 3D, false si aún no estaba listo
   */
  draw(ctx, mob, scale = 1.0) {
    const inst = this.getOrCreateInstance(mob);
    if (!inst) return false;

    const now = performance.now();
    const delta = Math.min((now - inst.lastTime) / 1000, 0.1);
    inst.lastTime = now;

    // Detectar movimiento: frame de animación del mob o cambio de coordenadas
    const dx = mob.x - inst.lastX;
    const dy = mob.y - inst.lastY;
    const posChanged = (dx * dx + dy * dy) > 0.04;
    inst.lastX = mob.x;
    inst.lastY = mob.y;

    if (posChanged || (mob.frame && mob.frame > 0)) {
      inst.lastMoveTime = now;
    }

    // Si se movió en los últimos 180ms, está caminando
    const isMoving = (now - inst.lastMoveTime) < 180;

    if (isMoving) {
      this.setInstanceAnimation(inst, inst.walkAnim, 1.15);
    } else {
      this.setInstanceAnimation(inst, 'idle', 1.0);
    }

    // Orientación según dirección
    if (mob.direction) {
      switch (mob.direction) {
        case 'down':  inst.targetAngle = 0; break;
        case 'up':    inst.targetAngle = Math.PI; break;
        case 'right': inst.targetAngle = Math.PI * 0.5; break;
        case 'left':  inst.targetAngle = -Math.PI * 0.5; break;
      }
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
    const drawSize = (inst.isElite ? 58 : 46) * scale;
    const drawX = mob.x + 11 - drawSize * 0.5;
    const drawY = mob.y + 7 - drawSize * 0.72;

    ctx.drawImage(this.canvas, drawX, drawY, drawSize, drawSize);
    return true;
  }

  /**
   * Limpia instancias de esqueletos que ya no están en el mundo
   * @param {Array|Set} activeMobIds - IDs de mobs activos en el frame actual
   */
  cleanup(activeMobIds) {
    const idSet = activeMobIds instanceof Set ? activeMobIds : new Set(activeMobIds);
    for (const [id, inst] of this.instances.entries()) {
      if (!idSet.has(id)) {
        if (inst.mixer) inst.mixer.stopAllAction();
        this.instances.delete(id);
      }
    }
  }

  destroy() {
    for (const inst of this.instances.values()) {
      if (inst.mixer) inst.mixer.stopAllAction();
    }
    this.instances.clear();
    if (this.renderer) {
      this.renderer.dispose();
    }
  }
}

// Instancia singleton compartida
export const skeletonMobRenderer = new SkeletonMobRenderer(80);
