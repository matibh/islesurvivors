import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';

/**
 * Renderizador 3D para mobs Gólem (normal y élite).
 * - Modelo: /sprites/golem-animations.glb
 * - Animación para caminar: 'walkGolem' (fallback a 'walk')
 * - Animación para colisión/ataque: 'thrust' (estocada)
 * - Animación de reposo: 'idle'
 * - Comparte 1 único WebGLRenderer para evitar el límite de contextos del navegador
 */

let gltfCache = null;
let gltfPromise = null;

export function loadGolemModel() {
  if (gltfCache) return Promise.resolve(gltfCache);
  if (gltfPromise) return gltfPromise;

  const file = '/sprites/golem-animations.glb?v=2';

  gltfPromise = new Promise((resolve, reject) => {
    const loader = new GLTFLoader();
    loader.load(
      file,
      (gltf) => {
        gltfCache = gltf;
        console.log(`[GolemRenderer] ${file} cargado con éxito. Animaciones:`,
          gltf.animations.map(a => a.name));
        resolve(gltf);
      },
      undefined,
      (err) => {
        console.error(`[GolemRenderer] Error cargando ${file}:`, err);
        reject(err);
      }
    );
  });

  return gltfPromise;
}

// Precargar modelo inmediatamente
loadGolemModel().catch(() => {});

export class GolemMobRenderer {
  constructor(canvasSize = 256) {
    this.canvasSize = canvasSize;
    this.instances = new Map(); // mobId -> instance data

    // Canvas y renderer WebGL compartido
    this.canvas = document.createElement('canvas');
    this.canvas.width = canvasSize;
    this.canvas.height = canvasSize;

    this.scene = new THREE.Scene();

    // El gólem mide ~5.6 unidades de alto y ~7.0 de ancho con brazos extendidos.
    // Centro del torso y masa está alrededor de Y=2.5.
    // Cámara isométrica con distancia y encuadre suficiente para que
    // ninguna animación (caminata, giros, estocada o golpes) sufra recorte lateral ni vertical.
    this.camera = new THREE.PerspectiveCamera(44, 1.0, 0.1, 50);
    this.camera.position.set(0, 10.5, 14.5);
    this.camera.lookAt(0, 2.5, 0);

    // Iluminación blanca neutra para reflejar con total fidelidad los colores originales del GLB
    this.ambientLight = new THREE.AmbientLight(0xffffff, 1.3);
    this.scene.add(this.ambientLight);

    this.dirLight = new THREE.DirectionalLight(0xffffff, 1.6);
    this.dirLight.position.set(4, 9, 5);
    this.scene.add(this.dirLight);

    this.fillLight = new THREE.DirectionalLight(0xffffff, 0.7);
    this.fillLight.position.set(-4, 4, -3);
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
      console.warn('[GolemMobRenderer] WebGL context lost');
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

      model.traverse((child) => {
        if (child.isMesh) {
          child.castShadow = true;
          child.receiveShadow = true;
          if (child.material) {
            child.material = child.material.clone();
            // Mantener textura y propiedades PBR del gólem
            if (isElite) {
              // Gólem élite: aspecto más imponente y rojizo
              if (child.material.name === 'eye') {
                child.material.emissive = new THREE.Color(0xff1100);
                child.material.emissiveIntensity = 4.0;
              } else {
                child.material.color = new THREE.Color(0xd97766);
              }
            }
          }
        }
      });

      const mixer = new THREE.AnimationMixer(model);
      const actions = {};
      gltfCache.animations.forEach((clip) => {
        actions[clip.name] = mixer.clipAction(clip);
      });

      // Animaciones solicitadas por el usuario:
      // Caminar: 'walkGolem' (fallback a 'walk')
      // Colisión (estocada): 'thrust' (fallback a 'estocada' o 'attack')
      const walkAnimName = actions['walkGolem'] ? 'walkGolem' : (actions['walk'] ? 'walk' : 'idle');
      const sprintAnimName = actions['sprint'] ? 'sprint' : (actions['run'] ? 'run' : walkAnimName);
      const thrustAnimName = actions['thrust'] ? 'thrust' : (actions['estocada'] ? 'estocada' : (actions['attack'] ? 'attack' : 'idle'));

      // Configurar acción de estocada (one-shot clamp)
      if (actions[sprintAnimName]) {
        actions[sprintAnimName].setLoop(THREE.LoopRepeat, Infinity);
      }
      if (actions[walkAnimName]) {
        actions[walkAnimName].setLoop(THREE.LoopRepeat, Infinity);
      }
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
        sprintAnimName,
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

    // Velocidad de la estocada (1.2x para una estocada contundente y rápida)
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
      // Mantener inst.currentAnim = inst.thrustAnimName para que crossFadeFrom haga transición fluida al volver a sprint/walk/idle
    }, clipDuration);
  }

  setInstanceAnimation(inst, animName, timeScale = 1.0) {
    if (inst.isStriking) return; // La estocada no se interrumpe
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
   * Dibuja un gólem en el contexto 2D del canvas principal.
   * @param {CanvasRenderingContext2D} ctx - Contexto del canvas del juego
   * @param {Object} mob - Objeto mob { id, x, y, direction, frame, isElite }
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

    // Detectar movimiento: frame de animación del mob o cambio de coordenadas
    const dx = mob.x - inst.lastX;
    const dy = mob.y - inst.lastY;
    const posChanged = (dx * dx + dy * dy) > 0.04;
    inst.lastX = mob.x;
    inst.lastY = mob.y;

    if (mob.moving || posChanged || (mob.frame && mob.frame > 0)) {
      inst.lastMoveTime = now;
    }

    // Ventana suave de 280ms para evitar cortes/parpadeos entre sprint e idle
    const isMoving = !!mob.moving || (now - inst.lastMoveTime) < 280;

    if (!inst.isStriking) {
      if (isMoving) {
        if (inst.isElite && mob.isChasing) {
          const ts = inst.sprintAnimName === inst.walkAnimName ? 1.55 : 1.0;
          this.setInstanceAnimation(inst, inst.sprintAnimName, ts);
        } else {
          // Usar animación 'walkGolem'
          this.setInstanceAnimation(inst, inst.walkAnimName, 1.1);
        }
      } else {
        // Usar 'idle'
        this.setInstanceAnimation(inst, 'idle', 1.0);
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
    // Con la cámara ampliada para evitar cortes, drawSize escala el canvas
    // para que el gólem mantenga su presencia imponente en pantalla (~40px normal, ~50px élite).
    const drawSize = (inst.isElite ? 128 : 104) * scale;
    const drawX = mob.x + 11 - drawSize * 0.5;
    const drawY = mob.y + 12 - drawSize * 0.66;

    ctx.drawImage(this.canvas, drawX, drawY, drawSize, drawSize);
    return true;
  }

  /**
   * Limpia instancias de gólems que ya no están en el mundo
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

// Instancia singleton compartida
export const golemMobRenderer = new GolemMobRenderer(128);
