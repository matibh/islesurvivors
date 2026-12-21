import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * Renderizador 3D para las vetas de minerales:
 * - Veta de Oro (vein_gold-animations.glb)
 * - Veta de Hierro (vein_iron-animations.glb)
 *
 * Pre-renderiza las vetas en offscreen canvases con Three.js desde la perspectiva
 * isométrica del juego, generando 8 rotaciones fijas y frames de impacto/minado (shake).
 * Cero overhead en el game loop de 60 FPS.
 */

let goldModelPromise = null;
let ironModelPromise = null;
let cachedGoldGltf = null;
let cachedIronGltf = null;

export function loadGoldVeinModel() {
  if (cachedGoldGltf) return Promise.resolve(cachedGoldGltf);
  if (goldModelPromise) return goldModelPromise;

  const file = '/sprites/vein_gold-animations.glb';
  goldModelPromise = new Promise((resolve, reject) => {
    const loader = new GLTFLoader();
    loader.load(
      file,
      (gltf) => {
        cachedGoldGltf = gltf;
        console.log('[VeinRenderer] vein_gold-animations.glb cargado con éxito.');
        resolve(gltf);
      },
      undefined,
      (err) => {
        console.error('[VeinRenderer] Error cargando vein_gold-animations.glb:', err);
        reject(err);
      }
    );
  });

  return goldModelPromise;
}

export function loadIronVeinModel() {
  if (cachedIronGltf) return Promise.resolve(cachedIronGltf);
  if (ironModelPromise) return ironModelPromise;

  const file = '/sprites/vein_iron-animations.glb';
  ironModelPromise = new Promise((resolve, reject) => {
    const loader = new GLTFLoader();
    loader.load(
      file,
      (gltf) => {
        cachedIronGltf = gltf;
        console.log('[VeinRenderer] vein_iron-animations.glb cargado con éxito.');
        resolve(gltf);
      },
      undefined,
      (err) => {
        console.error('[VeinRenderer] Error cargando vein_iron-animations.glb:', err);
        reject(err);
      }
    );
  });

  return ironModelPromise;
}

export class VeinRenderer {
  constructor(canvasSize = 160) {
    this.canvasSize = canvasSize;
    this.isReady = false;
    this.anglesCount = 8;

    // Cachés de canvases pre-renderizados
    this.cachedGoldCanvases = new Map();
    this.cachedGoldHitCanvases = new Map();
    this.cachedIronCanvases = new Map();
    this.cachedIronHitCanvases = new Map();

    // Canvas WebGL temporal para pre-baking
    this.canvas = document.createElement('canvas');
    this.canvas.width = canvasSize;
    this.canvas.height = canvasSize;

    this.scene = new THREE.Scene();

    // Cámara isométrica cenital optimizada para objetos de suelo (rocas y vetas)
    this.camera = new THREE.PerspectiveCamera(40, 1.0, 0.1, 50);
    this.camera.position.set(0, 5.0, 4.2);
    this.camera.lookAt(0, 0.75, 0);

    // Iluminación blanca neutra para reflejar con total fidelidad los colores originales del GLB
    const ambientLight = new THREE.AmbientLight(0xffffff, 1.3);
    this.scene.add(ambientLight);

    const sunLight = new THREE.DirectionalLight(0xffffff, 1.6);
    sunLight.position.set(3, 8, 4);
    this.scene.add(sunLight);

    const fillLight = new THREE.DirectionalLight(0xffffff, 0.7);
    fillLight.position.set(-3, 4, -2);
    this.scene.add(fillLight);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      alpha: true,
      antialias: true,
      preserveDrawingBuffer: true,
    });
    this.renderer.setSize(canvasSize, canvasSize, false);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.init();
  }

  async init() {
    try {
      const [goldGltf, ironGltf] = await Promise.all([
        loadGoldVeinModel(),
        loadIronVeinModel()
      ]);

      // 1. Preparar y hornear Veta de Oro (escalado más grande y contorno nítido)
      this.goldModel = goldGltf.scene.clone(true);
      this.goldModel.scale.set(1.35, 1.35, 1.35);
      this.setupMaterials(this.goldModel, 'gold');
      this.scene.add(this.goldModel);
      this.bakeCanvases(this.goldModel, this.cachedGoldCanvases, this.cachedGoldHitCanvases);
      this.scene.remove(this.goldModel);

      // 2. Preparar y hornear Veta de Hierro (escalado más grande y contorno nítido)
      this.ironModel = ironGltf.scene.clone(true);
      this.ironModel.scale.set(1.35, 1.35, 1.35);
      this.setupMaterials(this.ironModel, 'iron');
      this.scene.add(this.ironModel);
      this.bakeCanvases(this.ironModel, this.cachedIronCanvases, this.cachedIronHitCanvases);
      this.scene.remove(this.ironModel);

      this.isReady = true;

      // Liberar el contexto WebGL inmediatamente tras hornear los sprites 2D
      if (this.renderer) {
        this.renderer.dispose();
        this.renderer.forceContextLoss();
        this.renderer = null;
        this.canvas = null;
      }
    } catch (err) {
      console.error('[VeinRenderer] Error en init:', err);
    }
  }

  setupMaterials(model, type) {
    // Respetar estrictamente la geometría, pero hacer que SOLO el mineral (Ore) brille
    // mientras la piedra común (Stone) permanece opaca y mate
    model.traverse((child) => {
      if (child.isMesh) {
        child.castShadow = true;
        child.receiveShadow = true;
        if (child.material) {
          child.material = child.material.clone();
          child.material.vertexColors = true;

          const isOre = child.name === 'Ore' || (child.material.metalness > 0.4) || (child.name && child.name.toLowerCase().includes('ore'));

          if (isOre) {
            if (type === 'gold') {
              // Oro brillante: reflectante, metálico y con resplandor dorado intenso
              child.material.metalness = 0.95;
              child.material.roughness = 0.08;
              child.material.emissive = new THREE.Color(1.0, 0.72, 0.06);
              child.material.emissiveIntensity = 0.9;
            } else {
              // Hierro brillante: reflectante, metálico plateado / azulado
              child.material.metalness = 0.92;
              child.material.roughness = 0.10;
              child.material.emissive = new THREE.Color(0.55, 0.78, 1.0);
              child.material.emissiveIntensity = 0.8;
            }
          } else {
            // Piedra común: sin emisión de luz, acabado rugoso y mate
            child.material.metalness = 0.0;
            child.material.roughness = 0.95;
            child.material.emissive = new THREE.Color(0, 0, 0);
            child.material.emissiveIntensity = 0.0;
          }
        }
      }
    });
  }

  bakeCanvases(model, targetNormalMap, targetHitMap) {
    for (let i = 0; i < this.anglesCount; i++) {
      const angle = (i * (Math.PI * 2)) / this.anglesCount;

      // 1. Frame normal
      model.rotation.set(0, angle, 0);
      this.renderer.render(this.scene, this.camera);
      const normalCanvas = document.createElement('canvas');
      normalCanvas.width = this.canvasSize;
      normalCanvas.height = this.canvasSize;
      const ctxNorm = normalCanvas.getContext('2d');
      ctxNorm.drawImage(this.canvas, 0, 0);
      targetNormalMap.set(i, normalCanvas);

      // 2. Frame con shake / minado (pequeña vibración)
      model.rotation.set(0.03, angle, -0.04);
      this.renderer.render(this.scene, this.camera);
      const hitCanvas = document.createElement('canvas');
      hitCanvas.width = this.canvasSize;
      hitCanvas.height = this.canvasSize;
      const ctxHit = hitCanvas.getContext('2d');
      ctxHit.drawImage(this.canvas, 0, 0);
      targetHitMap.set(i, hitCanvas);
    }
    // Restaurar rotación
    model.rotation.set(0, 0, 0);
  }


  /**
   * Obtiene el canvas pre-renderizado según tipo de veta e ID.
   * @param {'vetaoro'|'vetahierro'} variant
   * @param {string|number} seed
   * @param {boolean} isHit
   * @returns {HTMLCanvasElement|null}
   */
  getVeinCanvas(variant, seed, isHit = false) {
    if (!this.isReady) return null;

    let hash = 0;
    if (typeof seed === 'string') {
      for (let i = 0; i < seed.length; i++) {
        hash = (hash * 31 + seed.charCodeAt(i)) | 0;
      }
    } else if (typeof seed === 'number') {
      hash = seed | 0;
    }
    const angleIndex = Math.abs(hash) % this.anglesCount;

    const isGold = (variant === 'vetaoro' || variant === 'gold');
    const normalMap = isGold ? this.cachedGoldCanvases : this.cachedIronCanvases;
    const hitMap = isGold ? this.cachedGoldHitCanvases : this.cachedIronHitCanvases;

    if (isHit) {
      return hitMap.get(angleIndex) || normalMap.get(angleIndex) || null;
    }
    return normalMap.get(angleIndex) || null;
  }
}

// Instancia singleton compartida
export const veinRenderer = new VeinRenderer(160);
