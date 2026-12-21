import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HAIR_PARTS } from './playerHairData.js';
import { getSkinPalette, getClothesPalette } from './playerPaletteData.js';

/**
 * Gestor de renderizado 3D para el modelo Recruit en Isle Survivors.
 * Renderiza el modelo 3D en offscreen canvases para integrarlo directamente
 * con el canvas 2D principal del juego y en los previews de UI.
 */

const gltfPromises = {};
const cachedGltfs = {};

export function loadPlayerModel(skin = 'recruit') {
  let modelFile = '/sprites/base-animations-v2.glb';
  if (skin === 'base1') {
    modelFile = '/sprites/base1-animations.glb?v=1';
  } else if (skin === 'recruit_female') {
    modelFile = '/sprites/recruit_female-animations-v3.glb';
  }

  if (cachedGltfs[skin]) return Promise.resolve(cachedGltfs[skin]);
  if (gltfPromises[skin]) return gltfPromises[skin];

  gltfPromises[skin] = new Promise((resolve, reject) => {
    const loader = new GLTFLoader();
    loader.load(
      modelFile,
      (gltf) => {
        cachedGltfs[skin] = gltf;
        console.log(`[ThreePlayerRenderer] ${modelFile} cargado. Animaciones:`, 
          gltf.animations.map(a => a.name));
        resolve(gltf);
      },
      undefined,
      (err) => {
        console.error(`[ThreePlayerRenderer] Error cargando ${modelFile}:`, err);
        reject(err);
      }
    );
  });

  return gltfPromises[skin];
}

export function loadArmorEquipment(skin = 'recruit') {
  const armorFile = (skin === 'recruit_female')
    ? '/sprites/recruit_female_armor.glb'
    : '/sprites/base1-animations.glb';
  const key = 'armor_' + (skin === 'recruit_female' ? 'female' : 'male');
  if (cachedGltfs[key]) return Promise.resolve(cachedGltfs[key]);
  if (gltfPromises[key]) return gltfPromises[key];

  gltfPromises[key] = new Promise((resolve, reject) => {
    const loader = new GLTFLoader();
    loader.load(
      armorFile,
      (gltf) => {
        cachedGltfs[key] = gltf;
        delete gltfPromises[key];
        resolve(gltf);
      },
      undefined,
      (err) => {
        delete gltfPromises[key];
        console.error(`[ThreePlayerRenderer] Error cargando equipamiento de armadura ${armorFile}:`, err);
        reject(err);
      }
    );
  });

  return gltfPromises[key];
}


export function loadRecruitModel() {
  return loadPlayerModel('recruit');
}

export class RecruitRenderer {
  constructor(canvasWidth = 128, canvasHeight = 128, isPreview = false, skin = 'recruit', skinColor = 0, clothesColor = 0) {
    this.width = canvasWidth;
    this.height = canvasHeight;
    this.isPreview = isPreview;
    this.skin = skin;
    this.initialSkinColor = skinColor;
    this.initialClothesColor = clothesColor;
    this.currentSkinColor = null;
    this.currentClothesColor = null;
    this.skinBaseParts = [];
    this.skinShadowParts = [];
    this.shirtParts = [];
    this.pantsParts = [];
    this.isReady = false;

    this.canvas = document.createElement('canvas');
    this.canvas.width = canvasWidth;
    this.canvas.height = canvasHeight;

    this.scene = new THREE.Scene();

    const aspect = canvasWidth / canvasHeight;
    this.camera = new THREE.PerspectiveCamera(44, aspect, 0.1, 50);
    if (isPreview) {
      this.camera.position.set(0, 2.0, 4.8);
      this.camera.lookAt(0, 1.55, 0);
    } else {
      this.camera.position.set(0, 4.2, 4.4);
      this.camera.lookAt(0, 1.45, 0);
    }

    const ambientLight = new THREE.AmbientLight(0xffffff, 2.0);
    this.scene.add(ambientLight);

    const dirLight = new THREE.DirectionalLight(0xffffff, 2.2);
    dirLight.position.set(3, 8, 4);
    this.scene.add(dirLight);

    const rimLight = new THREE.DirectionalLight(0xa5b4fc, 1.2);
    rimLight.position.set(-3, 3, -2);
    this.scene.add(rimLight);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      alpha: true,
      antialias: isPreview,
      powerPreference: 'high-performance',
      precision: 'mediump',
      stencil: false,
    });
    this.renderer.setSize(canvasWidth, canvasHeight, false);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.mixer = null;
    this.actions = {};
    this.currentAnim = null;
    this.model = null;
    this.weaponNode = null;
    this.swordMeshes = [];
    this.bowNode = null;
    this.helmetNodes = [];
    this.chestplateNodes = [];
    this.shoulderShirtNodes = [];
    this.hairNodes = [];
    this.hairGroup = null;
    this.lastTime = performance.now();
    this.currentAngle = 0;
    this.targetAngle = 0;
    this.isStriking = false;
    this.isShootingBow = false;
    this.isCastingOrb = false;
    this.hasStruckThisCollision = false;
    this.hasSetInitialDirection = false;
    this.lastStrikeEndTime = 0;
    this.attackTimeout = null;
    this.shootTimeout = null;
    this.orbTimeout = null;
    this.lastHasWeapon = false;
    this.lastIsBow = false;
    this.lastIsStaff = false;
    this.staffNode = null;
    this.staffOrbMesh = null;
    this.lastIsOrb = false;
    this.lastHasHelmet = false;
    this.lastHasChestplate = false;

    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      console.warn('[RecruitRenderer] WebGL context lost en canvas');
    });

    this.init();
  }

  createHairGroup() {
    const hair = new THREE.Group();
    hair.name = 'PlayerHair';

    HAIR_PARTS.forEach(part => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(part.vertices, 3));
      if (part.normals) geo.setAttribute('normal', new THREE.Float32BufferAttribute(part.normals, 3));
      if (part.indices) geo.setIndex(part.indices);

      const mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(part.color),
        roughness: part.roughness ?? 0.9,
        metalness: part.metalness ?? 0.05
      });

      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = 'HairPart';
      mesh.position.fromArray(part.position);
      mesh.scale.fromArray(part.scale);
      mesh.rotation.set(part.rotation[0], part.rotation[1], part.rotation[2]);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      hair.add(mesh);
    });

    return hair;
  }

  createBowMesh() {
    const bow = new THREE.Group();
    bow.name = 'ProceduralBow';

    // Curva de la pala superior
    const upperCurve = new THREE.CubicBezierCurve3(
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0.45, -0.15),
      new THREE.Vector3(0, 0.75, -0.05),
      new THREE.Vector3(0, 0.85, 0.08)
    );
    const upperGeo = new THREE.TubeGeometry(upperCurve, 12, 0.034, 6, false);

    // Curva de la pala inferior
    const lowerCurve = new THREE.CubicBezierCurve3(
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, -0.45, -0.15),
      new THREE.Vector3(0, -0.75, -0.05),
      new THREE.Vector3(0, -0.85, 0.08)
    );
    const lowerGeo = new THREE.TubeGeometry(lowerCurve, 12, 0.034, 6, false);

    const woodMat = new THREE.MeshStandardMaterial({
      color: 0x854d0e,
      roughness: 0.6,
      metalness: 0.1
    });

    bow.add(new THREE.Mesh(upperGeo, woodMat));
    bow.add(new THREE.Mesh(lowerGeo, woodMat));

    // Empuñadura / Cuero central
    const gripGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.24, 8);
    const gripMat = new THREE.MeshStandardMaterial({
      color: 0x451a03,
      roughness: 0.8
    });
    bow.add(new THREE.Mesh(gripGeo, gripMat));

    // Cuerda del arco
    const stringGeo = new THREE.CylinderGeometry(0.006, 0.006, 1.7, 4);
    const stringMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
    const stringMesh = new THREE.Mesh(stringGeo, stringMat);
    stringMesh.position.set(0, 0, 0.08);
    bow.add(stringMesh);

    // Flecha cargada
    const arrowGroup = new THREE.Group();
    arrowGroup.name = 'RestingArrow';
    const shaftGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.95, 4);
    const shaftMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.7 });
    const shaftMesh = new THREE.Mesh(shaftGeo, shaftMat);
    shaftMesh.rotation.x = Math.PI / 2;
    arrowGroup.add(shaftMesh);

    const headGeo = new THREE.ConeGeometry(0.038, 0.11, 4);
    const headMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.8, roughness: 0.3 });
    const headMesh = new THREE.Mesh(headGeo, headMat);
    headMesh.rotation.x = -Math.PI / 2;
    headMesh.position.set(0, 0, -0.52);
    arrowGroup.add(headMesh);

    const fletchMat = new THREE.MeshBasicMaterial({ color: 0x22c55e });
    const fletchGeo = new THREE.BoxGeometry(0.08, 0.002, 0.14);
    const fletchMesh = new THREE.Mesh(fletchGeo, fletchMat);
    fletchMesh.position.set(0, 0, 0.38);
    arrowGroup.add(fletchMesh);

    bow.add(arrowGroup);

    // Orientación anatómica en la mano derecha
    bow.rotation.y = Math.PI / 2;
    bow.rotation.z = 0.15;
    bow.position.set(0, 0, 0);

    return bow;
  }

  /**
   * Crea un báculo (Staff) 3D procedural con vara de madera, engarce dorado y orbe brillante.
   */
  createStaffMesh() {
    const staff = new THREE.Group();
    staff.name = 'ProceduralStaff';

    const woodMat = new THREE.MeshStandardMaterial({
      color: 0x5c3317,
      roughness: 0.65,
      metalness: 0.1
    });
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      roughness: 0.3,
      metalness: 0.75
    });
    const orbMat = new THREE.MeshStandardMaterial({
      color: 0xc084fc,
      emissive: 0xa855f7,
      emissiveIntensity: 0.9,
      roughness: 0.15,
      metalness: 0.2
    });

    // Vara principal
    const poleGeo = new THREE.CylinderGeometry(0.038, 0.032, 1.85, 8);
    const poleMesh = new THREE.Mesh(poleGeo, woodMat);
    poleMesh.position.set(0, 0.28, 0);
    staff.add(poleMesh);

    // Anillo dorado superior debajo del orbe
    const collarGeo = new THREE.CylinderGeometry(0.068, 0.048, 0.12, 8);
    const collarMesh = new THREE.Mesh(collarGeo, goldMat);
    collarMesh.position.set(0, 1.22, 0);
    staff.add(collarMesh);

    // Aro dorado que envuelve el orbe
    const ringGeo = new THREE.TorusGeometry(0.16, 0.022, 6, 16);
    const ringMesh = new THREE.Mesh(ringGeo, goldMat);
    ringMesh.position.set(0, 1.42, 0);
    ringMesh.rotation.y = Math.PI / 4;
    staff.add(ringMesh);

    // Orbe mágico en la punta
    const orbGeo = new THREE.SphereGeometry(0.115, 12, 10);
    const orbMesh = new THREE.Mesh(orbGeo, orbMat);
    orbMesh.position.set(0, 1.42, 0);
    staff.add(orbMesh);
    this.staffOrbMesh = orbMesh;

    // Alinear en la mano apuntando ligeramente hacia arriba y adelante
    staff.rotation.x = 1.12;
    staff.position.set(0, 0.05, 0.08);

    return staff;
  }

  syncWeaponVisibility(hasWeapon, isBow, isStaff, orbColor = null) {
    if (!this.weaponNode) return;
    if (!hasWeapon) {
      this.weaponNode.visible = false;
      return;
    }
    this.weaponNode.visible = true;
    if (isStaff) {
      this.swordMeshes.forEach(m => m.visible = false);
      if (this.bowNode) this.bowNode.visible = false;
      if (this.staffNode) this.staffNode.visible = true;
      if (this.staffOrbMesh && orbColor) {
        this.staffOrbMesh.material.color.set(orbColor);
        this.staffOrbMesh.material.emissive.set(orbColor);
      }
    } else if (isBow) {
      this.swordMeshes.forEach(m => m.visible = false);
      if (this.bowNode) this.bowNode.visible = true;
      if (this.staffNode) this.staffNode.visible = false;
    } else {
      this.swordMeshes.forEach(m => m.visible = true);
      if (this.bowNode) this.bowNode.visible = false;
      if (this.staffNode) this.staffNode.visible = false;
    }
  }

  createSprintSwordClip() {
    // Tomar el clip sprintArmed y reemplazar los tracks de ArmR y ElbowR
    // para que la espada quede detrás del cuerpo (estilo ninja/acción)
    const baseClip = this.actions['sprintArmed']?.getClip();
    if (!baseClip) return null;

    const newTracks = [];
    for (const track of baseClip.tracks) {
      if (track.name === 'ArmR.quaternion') {
        // Brazo derecho extendido hacia atrás y hacia afuera en diagonal
        // para que la espada sobresalga claramente al correr y no se tape con el torso
        const times = baseClip.duration > 0 ? [0, baseClip.duration * 0.5, baseClip.duration] : [0, 0.3, 0.6];
        const eulers = [
          [0.85, -0.20, 0.72],
          [0.92, -0.22, 0.68],
          [0.85, -0.20, 0.72]
        ];
        const quatArray = [];
        eulers.forEach(([x, y, z]) => {
          const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z));
          quatArray.push(q.x, q.y, q.z, q.w);
        });
        newTracks.push(new THREE.QuaternionKeyframeTrack('ArmR.quaternion', times, quatArray));
      } else if (track.name === 'ElbowR.quaternion') {
        // Codo flexionado naturalmente hacia atrás-afuera
        const times = baseClip.duration > 0 ? [0, baseClip.duration * 0.5, baseClip.duration] : [0, 0.3, 0.6];
        const eulers = [
          [-0.22, 0, 0],
          [-0.26, 0, 0],
          [-0.22, 0, 0]
        ];
        const quatArray = [];
        eulers.forEach(([x, y, z]) => {
          const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z));
          quatArray.push(q.x, q.y, q.z, q.w);
        });
        newTracks.push(new THREE.QuaternionKeyframeTrack('ElbowR.quaternion', times, quatArray));
      } else {
        // Mantener todos los demás tracks tal cual (piernas, cabeza, etc.)
        newTracks.push(track.clone());
      }
    }

    return new THREE.AnimationClip('sprintSword', baseClip.duration, newTracks);
  }

  createDisparoClip() {
    const times = [0, 0.25, 0.45, 0.50, 0.75];

    function makeRotTrack(boneName, eulers) {
      const quatArray = [];
      eulers.forEach(([x, y, z]) => {
        const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z));
        quatArray.push(q.x, q.y, q.z, q.w);
      });
      return new THREE.QuaternionKeyframeTrack(boneName + '.quaternion', times, quatArray);
    }

    const tracks = [
      // ArmR (brazo derecho con arco: levanta y apunta firme hacia el frente)
      makeRotTrack('ArmR', [
        [-0.55, -0.50, 0],
        [-1.40, -0.28, 0.15],
        [-1.48, -0.30, 0.18],
        [-1.55, -0.25, 0.22],
        [-0.55, -0.50, 0]
      ]),
      // ElbowR (codo derecho: estira el brazo hacia el frente con apoyo firme)
      makeRotTrack('ElbowR', [
        [-0.65, 0, 0],
        [-0.15, 0, 0],
        [-0.10, 0, 0],
        [-0.05, 0, 0],
        [-0.65, 0, 0]
      ]),
      // ArmL (brazo izquierdo: jala la cuerda y flecha hacia el pecho/hombro)
      makeRotTrack('ArmL', [
        [-0.15, 0.15, 0],
        [-0.80, 0.55, -0.15],
        [-1.00, 0.65, -0.20],
        [-0.55, 0.80, -0.25],
        [-0.15, 0.15, 0]
      ]),
      // ElbowL (codo izquierdo: se dobla fuertemente tensando la cuerda y suelta)
      makeRotTrack('ElbowL', [
        [-0.35, 0, 0],
        [-1.35, 0, 0],
        [-1.70, 0, 0],
        [-1.05, 0, 0],
        [-0.35, 0, 0]
      ]),
      // Head (cabeza: gira y apunta con la mirada a la diana)
      makeRotTrack('Head', [
        [0, 0, 0],
        [0, -0.20, 0.05],
        [0, -0.25, 0.05],
        [0, -0.10, 0.02],
        [0, 0, 0]
      ])
    ];

    return new THREE.AnimationClip('disparo', 0.75, tracks);
  }

  createCastOrbClip() {
    // Animación de casteo / lanzamiento mágico con orbe:
    // El personaje canaliza energía, extiende el brazo derecho hacia el objetivo con un empuje mágico y la mano izquierda en guardia mística
    const times = [0, 0.10, 0.22, 0.30, 0.45];

    function makeRotTrack(boneName, eulers) {
      const quatArray = [];
      eulers.forEach(([x, y, z]) => {
        const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z));
        quatArray.push(q.x, q.y, q.z, q.w);
      });
      return new THREE.QuaternionKeyframeTrack(boneName + '.quaternion', times, quatArray);
    }

    const tracks = [
      // ArmR (brazo derecho: acumula poder mágico y lanza hacia el frente)
      makeRotTrack('ArmR', [
        [-0.55, -0.20, 0],
        [-1.10, -0.40, 0.25],
        [-1.65, 0.05, -0.05],
        [-1.50, 0.02, 0],
        [-0.55, -0.20, 0]
      ]),
      // ElbowR (codo derecho: dobla para cargar y proyecta extendiendo el brazo)
      makeRotTrack('ElbowR', [
        [-0.40, 0, 0],
        [-1.15, 0, 0],
        [-0.10, 0, 0],
        [-0.15, 0, 0],
        [-0.40, 0, 0]
      ]),
      // ArmL (brazo izquierdo: pose de canalización / equilibrio místico)
      makeRotTrack('ArmL', [
        [-0.30, 0.20, 0],
        [-0.75, 0.45, -0.20],
        [-0.50, 0.55, -0.30],
        [-0.40, 0.40, -0.15],
        [-0.30, 0.20, 0]
      ]),
      // ElbowL (codo izquierdo: postura de apoyo)
      makeRotTrack('ElbowL', [
        [-0.35, 0, 0],
        [-0.85, 0, 0],
        [-0.55, 0, 0],
        [-0.40, 0, 0],
        [-0.35, 0, 0]
      ]),
      // Head (cabeza: fija la mirada hacia el objetivo de la magia)
      makeRotTrack('Head', [
        [0, 0, 0],
        [0.08, 0, 0],
        [-0.08, 0, 0],
        [-0.03, 0, 0],
        [0, 0, 0]
      ])
    ];

    return new THREE.AnimationClip('castOrb', 0.45, tracks);
  }

  /**
   * Animación sutil de lanzamiento mágico cuando el jugador tiene un arma equipada (espada o staff):
   * Mueve suavemente el brazo derecho hacia adelante con el arma sin abrir los brazos.
   */
  createCastOrbArmedClip() {
    const times = [0, 0.09, 0.17, 0.25, 0.34];

    function makeRotTrack(boneName, eulers) {
      const quatArray = [];
      eulers.forEach(([x, y, z]) => {
        const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z));
        quatArray.push(q.x, q.y, q.z, q.w);
      });
      return new THREE.QuaternionKeyframeTrack(boneName + '.quaternion', times, quatArray);
    }

    const tracks = [
      makeRotTrack('ArmR', [
        [-0.45, -0.05, 0],
        [-0.70, -0.08, 0.04],
        [-0.95, 0.0, 0.0],
        [-0.72, -0.04, 0],
        [-0.45, -0.05, 0]
      ]),
      makeRotTrack('ElbowR', [
        [-0.35, 0, 0],
        [-0.52, 0, 0],
        [-0.18, 0, 0],
        [-0.28, 0, 0],
        [-0.35, 0, 0]
      ]),
      makeRotTrack('ArmL', [
        [0.08, 0.06, 0.06],
        [-0.10, 0.08, 0.05],
        [-0.20, 0.08, 0.04],
        [-0.08, 0.06, 0.05],
        [0.08, 0.06, 0.06]
      ]),
      makeRotTrack('ElbowL', [
        [-0.25, 0, 0],
        [-0.35, 0, 0],
        [-0.28, 0, 0],
        [-0.25, 0, 0],
        [-0.25, 0, 0]
      ])
    ];

    return new THREE.AnimationClip('castOrbArmed', 0.34, tracks);
  }

  executeStrike(strikeMode = null) {
    const isOrb = strikeMode === 'orb' || (strikeMode === null && this.lastIsOrb);
    const useBow = strikeMode === true || strikeMode === 'bow' || (strikeMode === null && this.lastIsBow && !isOrb);

    if (isOrb) {
      if (this.isCastingOrb) return;
      const now = performance.now();
      if (now - this.lastStrikeEndTime < 150) return;

      const castAction = (this.lastHasWeapon && this.actions['castOrbArmed'])
        ? this.actions['castOrbArmed']
        : this.actions['castOrb'];
      if (!castAction) return;

      this.isCastingOrb = true;
      if (this.orbTimeout) clearTimeout(this.orbTimeout);

      // Si tiene arma equipada (espada, arco o staff), mantenerla visible en la mano
      this.syncWeaponVisibility(!!this.lastHasWeapon, !!this.lastIsBow, !!this.lastIsStaff, this.lastOrbColor);

      // Si la animación base actual es de cuerpo completo, cambiar a _lower para que las piernas no se traben
      if (this.currentAnim && !this.currentAnim.endsWith('_lower')) {
        const lowerAnim = this.currentAnim + '_lower';
        if (this.actions[lowerAnim]) {
          const lowerAction = this.actions[lowerAnim];
          const currAction = this.actions[this.currentAnim];
          lowerAction.reset();
          lowerAction.time = currAction ? currAction.time : 0;
          lowerAction.enabled = true;
          lowerAction.setEffectiveWeight(1.0);
          lowerAction.play();
          if (currAction) currAction.crossFadeTo(lowerAction, 0.08, true);
          this.currentAnim = lowerAnim;
        }
      }

      castAction.reset();
      castAction.enabled = true;
      castAction.paused = false;
      castAction.time = 0;
      castAction.setLoop(THREE.LoopOnce, 1);
      castAction.clampWhenFinished = true;
      castAction.setEffectiveTimeScale(1.15);
      castAction.setEffectiveWeight(1.0);
      castAction.play();

      const clipDuration = (castAction.getClip().duration / 1.15) * 1000;
      this.orbTimeout = setTimeout(() => {
        this.onOrbCastFinished();
      }, clipDuration);
      return;
    }

    if (useBow) {
      if (this.isShootingBow) return;
      const now = performance.now();
      if (now - this.lastStrikeEndTime < 180) return;

      const shootAction = this.actions['disparo'];
      if (!shootAction) return;

      this.isShootingBow = true;
      if (this.shootTimeout) clearTimeout(this.shootTimeout);

      // Mostrar arco y ocultar espada
      if (this.weaponNode) {
        this.weaponNode.visible = !!this.lastHasWeapon;
        this.swordMeshes.forEach(m => m.visible = false);
        if (this.bowNode) this.bowNode.visible = !!this.lastHasWeapon;
      }

      // Si la animación base actual es de cuerpo completo, cambiar a _lower para liberar los brazos
      if (this.currentAnim && !this.currentAnim.endsWith('_lower')) {
        const lowerAnim = this.currentAnim + '_lower';
        if (this.actions[lowerAnim]) {
          const lowerAction = this.actions[lowerAnim];
          const currAction = this.actions[this.currentAnim];
          lowerAction.reset();
          lowerAction.time = currAction ? currAction.time : 0;
          lowerAction.enabled = true;
          lowerAction.setEffectiveWeight(1.0);
          lowerAction.play();
          if (currAction) currAction.crossFadeTo(lowerAction, 0.08, true);
          this.currentAnim = lowerAnim;
        }
      }

      shootAction.reset();
      shootAction.enabled = true;
      shootAction.paused = false;
      shootAction.time = 0;
      shootAction.setLoop(THREE.LoopOnce, 1);
      shootAction.clampWhenFinished = true;
      shootAction.setEffectiveTimeScale(1.05);
      shootAction.setEffectiveWeight(1.0);
      shootAction.play();

      const clipDuration = (shootAction.getClip().duration / 1.05) * 1000;
      this.shootTimeout = setTimeout(() => {
        this.onBowShootFinished();
      }, clipDuration);
      return;
    }

    // Ataque melee estándar (cuerpo completo con espada)
    if (this.isStriking) return;
    const now = performance.now();
    if (now - this.lastStrikeEndTime < 220) return;

    const animName = this.actions['attack'] ? 'attack' : (this.actions['slash'] ? 'slash' : 'thrust');
    const strikeAction = this.actions[animName];
    if (!strikeAction) return;

    this.isStriking = true;
    if (this.attackTimeout) clearTimeout(this.attackTimeout);

    if (this.weaponNode) {
      this.weaponNode.visible = !!this.lastHasWeapon;
      this.swordMeshes.forEach(m => m.visible = true);
      if (this.bowNode) this.bowNode.visible = false;
    }

    const prevAction = this.currentAnim ? this.actions[this.currentAnim] : null;

    strikeAction.reset();
    strikeAction.enabled = true;
    strikeAction.paused = false;
    strikeAction.time = 0;
    strikeAction.setLoop(THREE.LoopOnce, 1);
    strikeAction.clampWhenFinished = true;
    strikeAction.setEffectiveTimeScale(1.3);
    strikeAction.setEffectiveWeight(1.0);

    if (prevAction && prevAction !== strikeAction) {
      strikeAction.crossFadeFrom(prevAction, 0.08, true);
    }
    strikeAction.play();
    this.currentAnim = animName;

    const clipDuration = (strikeAction.getClip().duration / 1.3) * 1000;
    this.attackTimeout = setTimeout(() => {
      this.onStrikeFinished();
    }, clipDuration);
  }

  triggerShoot(shootAngle, projType = 'arrow') {
    if (typeof shootAngle === 'number' && Number.isFinite(shootAngle)) {
      this.targetAngle = shootAngle;
      this.currentAngle = shootAngle;
      if (this.model) this.model.rotation.y = shootAngle;
    }
    const isOrb = projType === 'orb' || projType === 'ice_shard' || projType === 'fire_orb' || projType === 'lightning' || (this.lastIsStaff && !this.lastIsBow) || (this.lastIsOrb && !this.lastIsBow);
    this.executeStrike(isOrb ? 'orb' : true);
  }

  onOrbCastFinished() {
    if (!this.isCastingOrb) return;
    this.isCastingOrb = false;
    this.lastStrikeEndTime = performance.now();

    if (this.orbTimeout) {
      clearTimeout(this.orbTimeout);
      this.orbTimeout = null;
    }

    // Restaurar transición a la animación completa si estaba en _lower
    if (this.currentAnim && this.currentAnim.endsWith('_lower')) {
      const fullAnim = this.currentAnim.replace('_lower', '');
      if (this.actions[fullAnim]) {
        const fullAction = this.actions[fullAnim];
        const lowerAction = this.actions[this.currentAnim];
        fullAction.reset();
        fullAction.time = lowerAction ? lowerAction.time : 0;
        fullAction.enabled = true;
        fullAction.setEffectiveWeight(1.0);
        fullAction.play();
        if (lowerAction) lowerAction.crossFadeTo(fullAction, 0.12, true);
        this.currentAnim = fullAnim;
      }
    }
  }

  onBowShootFinished() {
    if (!this.isShootingBow) return;
    this.isShootingBow = false;
    this.lastStrikeEndTime = performance.now();

    if (this.shootTimeout) {
      clearTimeout(this.shootTimeout);
      this.shootTimeout = null;
    }

    // Restaurar transición a la animación completa correspondiente
    if (this.currentAnim && this.currentAnim.endsWith('_lower')) {
      const baseAnimName = this.currentAnim.replace('_lower', '');
      if (this.actions[baseAnimName]) {
        const fullAction = this.actions[baseAnimName];
        const lowerAction = this.actions[this.currentAnim];
        fullAction.reset();
        fullAction.time = lowerAction ? lowerAction.time : 0;
        fullAction.enabled = true;
        fullAction.setEffectiveWeight(1.0);
        fullAction.play();
        if (lowerAction) lowerAction.crossFadeTo(fullAction, 0.12, true);
        this.currentAnim = baseAnimName;
      }
    }

    const shootAction = this.actions['disparo'];
    if (shootAction) {
      shootAction.fadeOut(0.12);
    }
  }

  onStrikeFinished() {
    if (!this.isStriking) return;
    this.isStriking = false;
    this.lastStrikeEndTime = performance.now();
    this.hasStruckThisCollision = false;

    // Restaurar visibilidad regular del arma
    this.syncWeaponVisibility(!!this.lastHasWeapon, !!this.lastIsBow, !!this.lastIsStaff, this.lastOrbColor);

    if (this.attackTimeout) {
      clearTimeout(this.attackTimeout);
      this.attackTimeout = null;
    }

    // Desvanecer las acciones de ataque para que no queden congeladas con peso 1.0
    // compitiendo con la pose de sprintSword o walk
    ['attack', 'slash', 'thrust'].forEach(name => {
      const act = this.actions[name];
      if (act) {
        act.fadeOut(0.12);
      }
    });

    this.currentAnim = null;
  }

  async init() {
    try {
      const gltf = await loadPlayerModel(this.skin);
      this.model = gltf.scene.clone(true);

      this.helmetNodes = [];
      this.chestplateNodes = [];
      this.swordMeshes = [];

      // Ocultar espada por defecto y acoplar el arco
      this.weaponNode = this.model.getObjectByName('Weapon');
      if (this.weaponNode) {
        this.weaponNode.children.forEach(child => {
          this.swordMeshes.push(child);
        });
        this.bowNode = this.createBowMesh();
        this.bowNode.visible = false;
        this.weaponNode.add(this.bowNode);
        this.staffNode = this.createStaffMesh();
        this.staffNode.visible = false;
        this.weaponNode.add(this.staffNode);
        this.weaponNode.visible = false;
      }

      // Hombreras
      const pauldronL = this.model.getObjectByName('PauldronL');
      const pauldronR = this.model.getObjectByName('PauldronR');
      if (pauldronL) this.chestplateNodes.push(pauldronL);
      if (pauldronR) this.chestplateNodes.push(pauldronR);

      this.model.traverse((child) => {
        if (child.isMesh) {
          child.castShadow = true;
          child.receiveShadow = true;
          if (child.material) {
            child.material = child.material.clone();
            child.material.roughness = 0.5;
            child.material.metalness = 0.1;
          }

          const matName = child.material?.name;
          if (matName === 'plate' || matName === 'trim') {
            let p = child.parent;
            let isUnderHead = false;
            while (p && p !== this.model) {
              if (p.name === 'Head') {
                isUnderHead = true;
                break;
              }
              p = p.parent;
            }
            if (isUnderHead) {
              this.helmetNodes.push(child);
            } else if (child.parent !== pauldronL && child.parent !== pauldronR) {
              this.chestplateNodes.push(child);
            }
          }
        }
      });

      // Si el modelo base no incluye casco o pechera (ej: recruit base o recruit_female v4), acoplamos el equipamiento modular de armadura
      if (this.helmetNodes.length === 0 || this.chestplateNodes.length === 0) {
        try {
          const armorGltf = await loadArmorEquipment(this.skin);
          const armorScene = armorGltf.scene.clone(true);
          const headNode = this.model.getObjectByName('Head');
          const bodyNode = this.model.getObjectByName(
            this.skin === 'recruit_female' 
              ? 'recruit_female' 
              : (this.model.getObjectByName('base') ? 'base' : (this.model.getObjectByName('recruit') || this.model.children[0]))
          );
          const targetParent = bodyNode || this.model;

          // 1. Acoplar Casco si no existe
          if (this.helmetNodes.length === 0 && headNode) {
            const armorHead = armorScene.getObjectByName('Head');
            if (armorHead) {
              const helmetParts = armorHead.children.filter(c => {
                const mn = c.material?.name;
                return mn === 'plate' || mn === 'trim';
              });
              helmetParts.forEach(part => {
                const cloned = part.clone(true);
                headNode.add(cloned);
                this.helmetNodes.push(cloned);
              });
            }
          }

          // 2. Acoplar Pechera y Hombreras si no existen
          if (this.chestplateNodes.length === 0) {
            // Hombreras
            const pauldronL = armorScene.getObjectByName('PauldronL');
            const pauldronR = armorScene.getObjectByName('PauldronR');
            if (pauldronL) {
              const clL = pauldronL.clone(true);
              clL.scale.set(1.15, 1.10, 1.15);
              targetParent.add(clL);
              this.chestplateNodes.push(clL);
            }
            if (pauldronR) {
              const clR = pauldronR.clone(true);
              clR.scale.set(1.15, 1.10, 1.15);
              targetParent.add(clR);
              this.chestplateNodes.push(clR);
            }
            // Pechera (mallas con plate/trim fuera de Head y Pauldrons)
            armorScene.traverse(child => {
              if (child.isMesh) {
                const mn = child.material?.name;
                if (mn === 'plate' || mn === 'trim') {
                  let p = child.parent;
                  let isHeadOrPauldron = false;
                  while (p && p !== armorScene) {
                    if (p.name === 'Head' || p.name === 'PauldronL' || p.name === 'PauldronR') {
                      isHeadOrPauldron = true;
                      break;
                    }
                    p = p.parent;
                  }
                  if (!isHeadOrPauldron) {
                    const clChest = child.clone(true);
                    targetParent.add(clChest);
                    this.chestplateNodes.push(clChest);
                  }
                }
              }
            });
          }

          // Aplicar materiales metálicos a las piezas inyectadas
          [...this.helmetNodes, ...this.chestplateNodes].forEach(node => {
            node.traverse(c => {
              if (c.isMesh) {
                c.castShadow = true;
                c.receiveShadow = true;
                if (c.material) {
                  c.material = c.material.clone();
                  c.material.roughness = 0.5;
                  c.material.metalness = 0.1;
                }
              }
            });
          });
        } catch (e) {
          console.warn('[ThreePlayerRenderer] No se pudo cargar armadura modular:', e);
        }
      }

      // Detectar piezas de pelo existentes o adjuntar pelo 3D auténtico
      this.hairNodes = [];
      const headNode = this.model.getObjectByName('Head');
      if (headNode) {
        if (this.skin === 'recruit_female') {
          // recruit_female tiene su propio peinado femenino modelado (coleta, mechones, flequillo)
          headNode.children.forEach(child => {
            if (!this.helmetNodes.includes(child)) {
              const p = child.position;
              // Pelo femenino: nodo Group (coleta/nuca), o mallas en parte superior/laterales/nuca
              const isFemaleHair = (child.name === 'Group') || (p.y > 0.4) || (Math.abs(p.x) > 0.42) || (p.z < -0.1);
              if (isFemaleHair) {
                this.hairNodes.push(child);
              }
            }
          });
        } else {
          // Detectar si el modelo ya tiene piezas de pelo nativas bajo Head
          headNode.children.forEach(child => {
            if (child.isMesh && !this.helmetNodes.includes(child)) {
              const p = child.position;
              // Las piezas de pelo masculinas originales:
              const isNativeHair = (Math.abs(p.y - 0.5) < 0.06 && Math.abs(p.z) < 0.06) ||
                                   (Math.abs(p.y - 0.48) < 0.05 && Math.abs(p.z + 0.01) < 0.05) ||
                                   (Math.abs(p.y - 0.2) < 0.06 && (Math.abs(p.z + 0.44) < 0.06 || Math.abs(p.z + 0.45) < 0.06 || Math.abs(p.z - 0.45) < 0.06)) ||
                                   (Math.abs(Math.abs(p.x) - 0.46) < 0.05) ||
                                   (Math.abs(p.y - 0.35) < 0.06 || Math.abs(p.y - 0.38) < 0.06 || Math.abs(p.y - 0.4) < 0.06);
              if (isNativeHair) {
                this.hairNodes.push(child);
              }
            }
          });

          // Si el modelo no tiene pelo (como base1 al que le exportaron casco), agregar el pelo 3D auténtico
          if (this.hairNodes.length === 0) {
            this.hairGroup = this.createHairGroup();
            headNode.add(this.hairGroup);
            this.hairGroup.children.forEach(child => this.hairNodes.push(child));
          }
        }
      }

      // Identificar hombros de tela de la remera para ocultarlos cuando se vista la armadura
      this.shoulderShirtNodes = [];
      const bodyForShoulders = this.model.getObjectByName(
        this.skin === 'recruit_female' 
          ? 'recruit_female' 
          : (this.model.getObjectByName('base') ? 'base' : (this.model.getObjectByName('recruit') || this.model.children[0]))
      ) || this.model;
      if (bodyForShoulders && bodyForShoulders.children) {
        bodyForShoulders.children.forEach(child => {
          if (child.isMesh && !this.chestplateNodes.includes(child) && !this.helmetNodes.includes(child)) {
            const p = child.position;
            if (p && Math.abs(p.x) > 0.4 && p.y > 1.7 && p.y < 2.15) {
              this.shoulderShirtNodes.push(child);
            }
          }
        });
      }

      // Ocultar armadura y casco hasta que se equipen en inventario; pelo y hombros de ropa visibles por defecto
      this.helmetNodes.forEach(node => node.visible = false);
      this.chestplateNodes.forEach(node => node.visible = false);
      this.shoulderShirtNodes.forEach(node => node.visible = true);
      this.hairNodes.forEach(node => node.visible = true);

      // Identificar partes para la paleta de piel y vestimenta
      this.skinBaseParts = [];
      this.skinShadowParts = [];
      this.shirtParts = [];
      this.pantsParts = [];

      this.model.traverse((child) => {
        if (!child.isMesh) return;
        if (this.swordMeshes.includes(child) || (this.bowNode && (child === this.bowNode || this.bowNode.children.includes(child))) || (this.staffNode && (child === this.staffNode || this.staffNode.children.includes(child)))) return;
        if (this.helmetNodes.includes(child) || this.chestplateNodes.includes(child) || this.hairNodes.includes(child)) return;

        let p = child.parent;
        let isUnderHead = false;
        let isUnderLeg = false;
        let isUnderWeapon = false;
        while (p && p !== this.model) {
          if (p.name === 'Head') isUnderHead = true;
          if (p.name && (p.name.startsWith('Leg') || p.name.startsWith('Knee'))) isUnderLeg = true;
          if (p.name === 'Weapon') isUnderWeapon = true;
          p = p.parent;
        }
        if (isUnderWeapon) return;

        const col = child.material?.color;
        if (!col) return;
        const { r, g, b } = col;

        // Ojos / pupilas
        if (isUnderHead && (r > 0.85 && g > 0.8 && b > 0.7)) return;
        if (isUnderHead && (r < 0.03 && g < 0.03 && b < 0.03)) return;
        // Pelo residual
        if (isUnderHead && (r < 0.25 && g < 0.15 && b < 0.08)) return;

        // Piel (matices cálidos)
        const isSkin = (r > 0.48 && g > 0.24 && b < 0.45 && (r - b) > 0.2);
        if (isSkin) {
          if (r > 0.65) {
            this.skinBaseParts.push(child);
          } else {
            this.skinShadowParts.push(child);
          }
          return;
        }

        // Pantalones
        if (isUnderLeg) {
          this.pantsParts.push(child);
          return;
        }

        // Camisa / Torso
        this.shirtParts.push(child);
      });

      this.applyPalette(this.initialSkinColor, this.initialClothesColor);

      this.scene.add(this.model);

      this.mixer = new THREE.AnimationMixer(this.model);
      gltf.animations.forEach((clip) => {
        this.actions[clip.name] = this.mixer.clipAction(clip);

        // Crear versión de piernas (lower-body) para caminar/correr mientras dispara con arco
        const lowerTracks = clip.tracks.filter(t => 
          !t.name.startsWith('Arm') && 
          !t.name.startsWith('Elbow') && 
          !t.name.startsWith('Head') && 
          !t.name.startsWith('Weapon') && 
          !t.name.startsWith('Pauldron')
        );
        if (lowerTracks.length > 0) {
          const lowerClip = new THREE.AnimationClip(clip.name + '_lower', clip.duration, lowerTracks);
          this.actions[clip.name + '_lower'] = this.mixer.clipAction(lowerClip);
        }
      });

      // Registrar animación procedural "disparo" (tiro con arco)
      if (!this.actions['disparo']) {
        const disparoClip = this.createDisparoClip();
        this.actions['disparo'] = this.mixer.clipAction(disparoClip);
      }

      // Registrar animación procedural "castOrb" y "castOrbArmed" (lanzamiento mágico con orbe)
      if (!this.actions['castOrb']) {
        const castOrbClip = this.createCastOrbClip();
        this.actions['castOrb'] = this.mixer.clipAction(castOrbClip);
      }
      if (!this.actions['castOrbArmed']) {
        const castOrbArmedClip = this.createCastOrbArmedClip();
        this.actions['castOrbArmed'] = this.mixer.clipAction(castOrbArmedClip);
      }

      // Registrar animación procedural "sprintSword" (sprint con espada detrás)
      if (this.actions['sprintArmed'] && !this.actions['sprintSword']) {
        const sprintSwordClip = this.createSprintSwordClip();
        this.actions['sprintSword'] = this.mixer.clipAction(sprintSwordClip);
        // También crear versión _lower
        const lowerTracks = sprintSwordClip.tracks.filter(t => 
          !t.name.startsWith('Arm') && 
          !t.name.startsWith('Elbow') && 
          !t.name.startsWith('Head') && 
          !t.name.startsWith('Weapon') && 
          !t.name.startsWith('Pauldron')
        );
        if (lowerTracks.length > 0) {
          const lowerClip = new THREE.AnimationClip('sprintSword_lower', sprintSwordClip.duration, lowerTracks);
          this.actions['sprintSword_lower'] = this.mixer.clipAction(lowerClip);
        }
      }

      this.setAnimation('idle', 1.0);
      this.isReady = true;
    } catch (err) {
      console.error('[RecruitRenderer] Error al inicializar:', err);
    }
  }

  applyPalette(skinColorIndex = 0, clothesColorIndex = 0) {
    const skinPal = getSkinPalette(skinColorIndex);
    const clothesPal = getClothesPalette(clothesColorIndex);

    const baseCol = new THREE.Color(skinPal.base);
    const shadowCol = new THREE.Color(skinPal.shadow);
    const shirtCol = new THREE.Color(clothesPal.shirt);
    const pantsCol = new THREE.Color(clothesPal.pants);

    this.skinBaseParts.forEach(mesh => {
      if (mesh.material) mesh.material.color.copy(baseCol);
    });
    this.skinShadowParts.forEach(mesh => {
      if (mesh.material) mesh.material.color.copy(shadowCol);
    });
    this.shirtParts.forEach(mesh => {
      if (mesh.material) mesh.material.color.copy(shirtCol);
    });
    this.pantsParts.forEach(mesh => {
      if (mesh.material) mesh.material.color.copy(pantsCol);
    });

    this.currentSkinColor = skinColorIndex;
    this.currentClothesColor = clothesColorIndex;
  }

  setAnimation(animName, timeScale = 1.0) {
    // Si está ejecutando ataque melee de cuerpo completo, esperar
    if (this.isStriking) return;
    if (!this.actions[animName]) return;

    // Si está disparando arco, usar la versión _lower para que las patitas sigan caminando
    const targetAnimName = (this.isShootingBow && this.actions[animName + '_lower'])
      ? (animName + '_lower')
      : animName;

    const action = this.actions[targetAnimName];
    if (!action) return;

    action.setEffectiveTimeScale(timeScale);

    if (this.currentAnim === targetAnimName) return;

    const prevAction = this.currentAnim ? this.actions[this.currentAnim] : null;
    action.reset();
    action.enabled = true;
    action.setEffectiveWeight(1);
    if (prevAction && prevAction !== action) {
      action.crossFadeFrom(prevAction, 0.12, true);
    }
    action.play();
    this.currentAnim = targetAnimName;
  }

  /**
   * @param {Object} opts { isMoving, isSprinting, isColliding, direction, inputVector, hasWeapon, isBow, hasHelmet, hasChestplate }
   */
  update(opts = {}) {
    if (!this.isReady || !this.mixer || !this.model) return;

    const now = performance.now();
    const delta = Math.min((now - this.lastTime) / 1000, 0.1);
    this.lastTime = now;

    const hasWeapon = !!opts.hasWeapon;
    const isBow = !!opts.isBow;
    const isStaff = !!opts.isStaff;
    const orbColor = opts.orbColor || null;
    const isOrb = !!opts.isOrb;
    const hasHelmet = !!opts.hasHelmet;
    const hasChestplate = !!opts.hasChestplate;

    this.lastHasWeapon = hasWeapon;
    this.lastIsBow = isBow;
    this.lastIsStaff = isStaff;
    this.lastOrbColor = orbColor;
    this.lastIsOrb = isOrb;
    this.lastHasHelmet = hasHelmet;
    this.lastHasChestplate = hasChestplate;

    // Actualizar visibilidad de Casco, Pelo y Armadura
    this.helmetNodes.forEach(node => {
      node.visible = hasHelmet;
    });
    // Pelo visible solo si NO tiene casco equipado
    this.hairNodes.forEach(node => {
      node.visible = !hasHelmet;
    });
    this.chestplateNodes.forEach(node => {
      node.visible = hasChestplate;
    });
    // Ocultar los hombros de tela de la remera cuando la armadura de placas está equipada
    this.shoulderShirtNodes.forEach(node => {
      node.visible = !hasChestplate;
    });

    // Actualizar paleta de piel y vestimenta si cambió dinámicamente
    if (opts.skinColor !== undefined || opts.clothesColor !== undefined) {
      const targetSkin = opts.skinColor ?? 0;
      const targetClothes = opts.clothesColor ?? 0;
      if (this.currentSkinColor !== targetSkin || this.currentClothesColor !== targetClothes) {
        this.applyPalette(targetSkin, targetClothes);
      }
    }

    if (this.isPreview) {
      if (this.weaponNode) this.weaponNode.visible = false;
      this.setAnimation('idle', 1.0);
      this.model.rotation.y += delta * 0.9;
    } else {
      // Mostrar arma correspondiente según equipo en todo momento (incluso con orbe equipado)
      if (this.weaponNode) {
        this.syncWeaponVisibility(hasWeapon, isBow, isStaff, orbColor);
      }
      // Si está atacando pero ya no tiene arma, cancelar la animación
      if (this.isStriking && !hasWeapon) {
        this.onStrikeFinished();
      }

      // Resetear flag cuando el jugador se separa
      if (!opts.isColliding) {
        this.hasStruckThisCollision = false;
      }

      // Orientación:
      const hasValidTargetAngle = typeof opts.collisionTargetAngle === 'number' && Number.isFinite(opts.collisionTargetAngle);
      if (hasValidTargetAngle) {
        this.targetAngle = opts.collisionTargetAngle;
        this.currentAngle = this.targetAngle;
        this.model.rotation.y = this.targetAngle;
      } else if (!this.isStriking && !this.isShootingBow) {
        if (opts.inputVector && Number.isFinite(opts.inputVector.x) && Number.isFinite(opts.inputVector.y) && (opts.inputVector.x !== 0 || opts.inputVector.y !== 0)) {
          this.targetAngle = Math.atan2(opts.inputVector.x, opts.inputVector.y);
        } else if (!this.hasSetInitialDirection && opts.direction) {
          this.hasSetInitialDirection = true;
          switch (opts.direction) {
            case 'down':  this.targetAngle = 0; break;
            case 'up':    this.targetAngle = Math.PI; break;
            case 'right': this.targetAngle = Math.PI * 0.5; break;
            case 'left':  this.targetAngle = -Math.PI * 0.5; break;
          }
        }
      }

      // Si hay colisión cuerpo a cuerpo, ejecutar golpe (no con arco ni staff)
      if (opts.isColliding && !isBow && !isStaff) {
        this.executeStrike(false);
      }

      // Animación base (solo cuando NO está golpeando, garantizando que el corte jamás se corte)
      if (!this.isStriking) {
        const isMoving = opts.isMoving || false;
        const isSprinting = opts.isSprinting || false;

        if (isMoving) {
          if (isSprinting) {
            let sprintAnim = 'sprint';
            if (hasWeapon) {
              // Espada: brazo detrás; Arco y Staff: animación armada normal
              sprintAnim = (!isBow && !isStaff && this.actions['sprintSword']) ? 'sprintSword' : 'sprintArmed';
            }
            this.setAnimation(sprintAnim, 1.25);
          } else {
            const walkAnim = this.actions['walkRelax'] ? 'walkRelax' : 'walk';
            this.setAnimation(walkAnim, 1.35);
          }
        } else {
          this.setAnimation('idle', 1.0);
        }

        // Suavizado de rotación solo cuando se mueve libremente sin atacar
        if (!hasValidTargetAngle) {
          if (Number.isFinite(this.targetAngle) && Number.isFinite(this.currentAngle)) {
            let diff = (this.targetAngle - this.currentAngle) % (Math.PI * 2);
            if (diff < -Math.PI) diff += Math.PI * 2;
            if (diff > Math.PI) diff -= Math.PI * 2;
            this.currentAngle += diff * Math.min(delta * 14, 1.0);
            if (Number.isFinite(this.currentAngle)) {
              this.model.rotation.y = this.currentAngle;
            }
          }
        }
      }

      // Protección absoluta contra NaN para que el modelo NUNCA se corrompa ni desaparezca
      if (!Number.isFinite(this.model.rotation.y)) {
        this.model.rotation.y = 0;
        this.currentAngle = 0;
        this.targetAngle = 0;
      }
    }

    this.mixer.update(delta);

    // Levantar el báculo cuando camina o corre para compensar la inclinación del brazo
    if (isStaff && this.staffNode) {
      if (opts.isSprinting) {
        this.staffNode.rotation.x = 0.72;
      } else if (opts.isMoving) {
        this.staffNode.rotation.x = 0.85;
      } else {
        this.staffNode.rotation.x = 1.12;
      }
    }

    this.renderer.render(this.scene, this.camera);
  }

  getCanvas() {
    return this.canvas;
  }

  destroy() {
    if (this.attackTimeout) clearTimeout(this.attackTimeout);
    if (this.shootTimeout) clearTimeout(this.shootTimeout);
    if (this.renderer) {
      try {
        const gl = this.renderer.getContext();
        if (gl) {
          const ext = gl.getExtension('WEBGL_lose_context');
          if (ext) ext.loseContext();
        }
      } catch (e) {}
      this.renderer.dispose();
    }
  }
}
