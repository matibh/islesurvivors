import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * Renderizador 3D para el tocón / árbol roto (stump-animations.glb).
 * Pre-renderiza el tocón en offscreen canvases con Three.js desde la misma
 * perspectiva isométrica e iluminación del roble 3D, generando 8 rotaciones fijas
 * y frames de impacto (shake). Cero overhead en el game loop de 60 FPS.
 */

let stumpModelPromise = null;
let cachedStumpGltf = null;

export function loadStumpModel() {
  if (cachedStumpGltf) return Promise.resolve(cachedStumpGltf);
  if (stumpModelPromise) return stumpModelPromise;

  const file = '/sprites/stump-animations.glb';
  stumpModelPromise = new Promise((resolve, reject) => {
    const loader = new GLTFLoader();
    loader.load(
      file,
      (gltf) => {
        cachedStumpGltf = gltf;
        console.log('[StumpRenderer] stump-animations.glb cargado con éxito.');
        resolve(gltf);
      },
      undefined,
      (err) => {
        console.error('[StumpRenderer] Error cargando stump-animations.glb:', err);
        reject(err);
      }
    );
  });

  return stumpModelPromise;
}

export class StumpRenderer {
  constructor(canvasSize = 160) {
    this.canvasSize = canvasSize;
    this.isReady = false;
    this.anglesCount = 8;
    this.cachedCanvases = new Map(); // angleIndex -> HTMLCanvasElement
    this.cachedHitCanvases = new Map(); // angleIndex -> HTMLCanvasElement

    // Configuración 3D
    this.canvas = document.createElement('canvas');
    this.canvas.width = canvasSize;
    this.canvas.height = canvasSize;

    this.scene = new THREE.Scene();

    // Misma cámara que el roble para alineación angular y de altura perfecta
    this.camera = new THREE.PerspectiveCamera(42, 1.0, 0.1, 50);
    this.camera.position.set(0, 7.4, 7.2);
    this.camera.lookAt(0, 2.1, 0);

    // Iluminación blanca neutra para reflejar con total fidelidad los colores originales del GLB
    const ambientLight = new THREE.AmbientLight(0xffffff, 1.3);
    this.scene.add(ambientLight);

    const dirLight = new THREE.DirectionalLight(0xffffff, 1.6);
    dirLight.position.set(3, 8, 4);
    this.scene.add(dirLight);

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
      const gltf = await loadStumpModel();
      this.model = gltf.scene.clone(true);

      // Respetar estrictamente los colores originales del GLB (vertexColors y materiales nativos)
      this.model.traverse((child) => {
        if (child.isMesh) {
          child.castShadow = true;
          child.receiveShadow = true;
          if (child.material) {
            child.material = child.material.clone();
            child.material.vertexColors = true;
          }
        }
      });

      // Tronco más ancho acorde al roble
      const stump = this.model.getObjectByName('Stump');
      if (stump) {
        stump.scale.set(1.35, 1.0, 1.35);
      }

      this.scene.add(this.model);

      // Pre-renderizar las 8 rotaciones fijas y frames de impacto
      this.bakeCanvases();
      this.isReady = true;

      // Liberar el contexto WebGL inmediatamente tras hornear los sprites 2D
      if (this.renderer) {
        this.renderer.dispose();
        this.renderer.forceContextLoss();
        this.renderer = null;
        this.canvas = null;
      }
    } catch (err) {
      console.error('[StumpRenderer] Error en init:', err);
    }
  }

  bakeCanvases() {
    for (let i = 0; i < this.anglesCount; i++) {
      const angle = (i * (Math.PI * 2)) / this.anglesCount;

      // 1. Frame normal
      this.model.rotation.set(0, angle, 0);
      this.renderer.render(this.scene, this.camera);
      const normalCanvas = document.createElement('canvas');
      normalCanvas.width = this.canvasSize;
      normalCanvas.height = this.canvasSize;
      const ctxNorm = normalCanvas.getContext('2d');
      ctxNorm.drawImage(this.canvas, 0, 0);
      this.cachedCanvases.set(i, normalCanvas);

      // 2. Frame con shake / impacto (pequeña vibración en el eje)
      this.model.rotation.set(0.04, angle, -0.05);
      this.renderer.render(this.scene, this.camera);
      const hitCanvas = document.createElement('canvas');
      hitCanvas.width = this.canvasSize;
      hitCanvas.height = this.canvasSize;
      const ctxHit = hitCanvas.getContext('2d');
      ctxHit.drawImage(this.canvas, 0, 0);
      this.cachedHitCanvases.set(i, hitCanvas);
    }
    // Restaurar rotación original
    this.model.rotation.set(0, 0, 0);
  }

  /**
   * Obtiene el canvas pre-renderizado del tocón según id o seed.
   * @param {string|number} seed Identificador único del árbol roto
   * @param {boolean} isHit Si el tocón está siendo golpeado
   * @returns {HTMLCanvasElement|null}
   */
  getStumpCanvas(seed, isHit = false) {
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

    if (isHit) {
      return this.cachedHitCanvases.get(angleIndex) || this.cachedCanvases.get(angleIndex);
    }
    return this.cachedCanvases.get(angleIndex) || null;
  }
}

// Instancia singleton compartida
export const stumpRenderer = new StumpRenderer(160);
