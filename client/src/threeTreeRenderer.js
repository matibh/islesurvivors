import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * Renderizador 3D para el modelo de árbol Roble (oak-animations.glb).
 * Pre-renderiza el árbol en offscreen canvases con Three.js desde la perspectiva
 * isométrica del juego, generando 8 rotaciones fijas y frames de impacto (shake).
 * Esto garantiza CERO overhead en el loop de 60fps del juego.
 */

let oakModelPromise = null;
let cachedOakGltf = null;

export function loadOakModel() {
  if (cachedOakGltf) return Promise.resolve(cachedOakGltf);
  if (oakModelPromise) return oakModelPromise;

  const file = '/sprites/oak.glb';
  oakModelPromise = new Promise((resolve, reject) => {
    const loader = new GLTFLoader();
    loader.load(
      file,
      (gltf) => {
        cachedOakGltf = gltf;
        console.log('[TreeRenderer] oak.glb cargado con éxito.');
        resolve(gltf);
      },
      undefined,
      (err) => {
        console.error('[TreeRenderer] Error cargando oak.glb:', err);
        reject(err);
      }
    );
  });

  return oakModelPromise;
}

export class OakTreeRenderer {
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

    // Perspectiva isométrica sutil (sólo ligeramente cenital) para que el tronco sea claramente visible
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
      const gltf = await loadOakModel();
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

      // Tronco más ancho y notorio
      const trunk = this.model.getObjectByName('Trunk');
      if (trunk) {
        trunk.scale.set(1.35, 1.05, 1.35);
      }
      const canopy = this.model.getObjectByName('Canopy');
      if (canopy) {
        canopy.position.y += 0.2;
      }

      this.scene.add(this.model);

      // Pre-renderizar las 8 rotaciones normales y con shake de tala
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
      console.error('[TreeRenderer] Error en init:', err);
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

      // 2. Frame con shake / impacto (ligera inclinación y temblor)
      this.model.rotation.set(0.04, angle, -0.06);
      this.renderer.render(this.scene, this.camera);
      const hitCanvas = document.createElement('canvas');
      hitCanvas.width = this.canvasSize;
      hitCanvas.height = this.canvasSize;
      const ctxHit = hitCanvas.getContext('2d');
      ctxHit.drawImage(this.canvas, 0, 0);
      this.cachedHitCanvases.set(i, hitCanvas);
    }
    // Restaurar rotación
    this.model.rotation.set(0, 0, 0);
  }

  /**
   * Obtiene el canvas pre-renderizado del roble según id o posición.
   * @param {string|number} seed Identificador único del árbol
   * @param {boolean} isHit Si el árbol está siendo golpeado/talado
   * @returns {HTMLCanvasElement|null}
   */
  getTreeCanvas(seed, isHit = false) {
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
export const oakTreeRenderer = new OakTreeRenderer(160);
