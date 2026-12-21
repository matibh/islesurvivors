import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * Renderizador 3D para el modelo de Pino (pine-animations.glb).
 * Pre-renderiza el pino en offscreen canvases con Three.js desde la misma
 * perspectiva isométrica del juego, generando 8 rotaciones fijas y frames de impacto (shake).
 * Cero overhead en el loop de 60 FPS del juego.
 */

let pineModelPromise = null;
let cachedPineGltf = null;

export function loadPineModel() {
  if (cachedPineGltf) return Promise.resolve(cachedPineGltf);
  if (pineModelPromise) return pineModelPromise;

  const file = '/sprites/pine-animations.glb';
  pineModelPromise = new Promise((resolve, reject) => {
    const loader = new GLTFLoader();
    loader.load(
      file,
      (gltf) => {
        cachedPineGltf = gltf;
        console.log('[PineRenderer] pine-animations.glb cargado con éxito.');
        resolve(gltf);
      },
      undefined,
      (err) => {
        console.error('[PineRenderer] Error cargando pine-animations.glb:', err);
        reject(err);
      }
    );
  });

  return pineModelPromise;
}

export class PineTreeRenderer {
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
    const scaleFactor = 1.35;
    this.camera = new THREE.PerspectiveCamera(42, 1.0, 0.1, 50);
    this.camera.position.set(0, 3.1 + 5.3 * scaleFactor, 7.2 * scaleFactor);
    this.camera.lookAt(0, 3.1, 0);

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
      const gltf = await loadPineModel();
      this.model = gltf.scene.clone(true);

      // Respetar estrictamente los colores originales del GLB (vertexColors y materiales nativos)
      this.model.traverse((child) => {
        if (child.isMesh) {
          child.castShadow = true;
          child.receiveShadow = true;
          if (child.material) {
            child.material = child.material.clone();
            // Asegurar que use los vertex colors nativos definidos en la herramienta de modelado
            child.material.vertexColors = true;
          }
        }
      });

      // Proporciones del pino: tronco ancho, visible y largo por abajo, sin sobresalir por la copa
      const trunk = this.model.getObjectByName('Trunk');
      if (trunk) {
        // Tronco grueso (1.5x) y altura acotada (0.8x) para que quede 100% oculto dentro del follaje superior
        trunk.scale.set(1.5, 0.8, 1.5);
      }
      const crown = this.model.getObjectByName('Crown');
      if (crown) {
        // Copa más esbelta / estilizada (menos copa a lo ancho) y elevada para mostrar un tronco largo
        crown.scale.set(0.85, 0.95, 0.85);
        crown.position.y += 0.65;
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
      console.error('[PineRenderer] Error en init:', err);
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

      // 2. Frame con shake / impacto (ligera inclinación y temblor al ser talado)
      this.model.rotation.set(0.04, angle, -0.05);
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
   * Obtiene el canvas pre-renderizado del pino según id o posición.
   * @param {string|number} seed Identificador único del árbol
   * @param {boolean} isHit Si el árbol está siendo golpeado/talado
   * @returns {HTMLCanvasElement|null}
   */
  getPineCanvas(seed, isHit = false) {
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
export const pineTreeRenderer = new PineTreeRenderer(160);
