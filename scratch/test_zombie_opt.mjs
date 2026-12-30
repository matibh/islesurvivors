import fs from 'fs';
import * as THREE from '../client/node_modules/three/build/three.module.js';
import { GLTFLoader } from '../client/node_modules/three/examples/jsm/loaders/GLTFLoader.js';
import { GLTFExporter } from '../client/node_modules/three/examples/jsm/exporters/GLTFExporter.js';
import * as BufferGeometryUtils from '../client/node_modules/three/examples/jsm/utils/BufferGeometryUtils.js';

class FileReader {
  readAsArrayBuffer(blob) {
    blob.arrayBuffer().then(buf => {
      this.result = buf;
      if (this.onloadend) this.onloadend();
    });
  }
}
global.FileReader = FileReader;

const buf = fs.readFileSync('client/public/sprites/zombie-animations.glb');
const loader = new GLTFLoader();

loader.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '', async (gltf) => {
  console.log('Original gltf loaded. Animations:', gltf.animations.map(a => a.name));

  const scene = gltf.scene;

  // Shared body material with vertex colors
  const bodyMaterial = new THREE.MeshStandardMaterial({
    roughness: 0.8,
    metalness: 0.05,
    vertexColors: true,
    name: 'body'
  });

  // Glowing eye material
  const eyeMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0x2a0a06),
    emissive: new THREE.Color(0xff1100),
    emissiveIntensity: 2.5,
    roughness: 0.5,
    metalness: 0.1,
    name: 'eye'
  });

  function mergeGeometriesFromMeshes(meshesToMerge, targetMaterial, newMeshName) {
    if (!meshesToMerge || meshesToMerge.length === 0) return null;
    const geos = [];
    for (const mesh of meshesToMerge) {
      mesh.updateMatrix();
      const clonedGeo = mesh.geometry.clone();
      clonedGeo.applyMatrix4(mesh.matrix);

      if (!clonedGeo.attributes.color) {
        const count = clonedGeo.attributes.position.count;
        const colorArr = new Float32Array(count * 3);
        const col = (mesh.material && mesh.material.color) ? mesh.material.color : new THREE.Color(0xffffff);
        for (let i = 0; i < count; i++) {
          colorArr[i * 3] = col.r;
          colorArr[i * 3 + 1] = col.g;
          colorArr[i * 3 + 2] = col.b;
        }
        clonedGeo.setAttribute('color', new THREE.BufferAttribute(colorArr, 3));
      }
      geos.push(clonedGeo);
    }
    const merged = BufferGeometryUtils.mergeGeometries(geos, false);
    const newMesh = new THREE.Mesh(merged, targetMaterial);
    newMesh.name = newMeshName;
    return newMesh;
  }

  // Helper to merge all direct meshes under a node
  function mergeDirectMeshes(parentNode, targetMaterial = bodyMaterial, newMeshName = 'Mesh') {
    const meshesToMerge = [];
    const childrenToKeep = [];

    for (const child of parentNode.children) {
      if (child.isMesh) {
        meshesToMerge.push(child);
      } else {
        childrenToKeep.push(child);
      }
    }

    if (meshesToMerge.length === 0) return;

    parentNode.children = childrenToKeep;
    const newMesh = mergeGeometriesFromMeshes(meshesToMerge, targetMaterial, newMeshName);
    if (newMesh) parentNode.add(newMesh);
    return newMesh;
  }

  // 1. Remove Weapon from ElbowR
  const weapon = scene.getObjectByName('Weapon');
  if (weapon && weapon.parent) {
    weapon.parent.remove(weapon);
    console.log('Removed Weapon node successfully');
  }

  // 2. Process LegL and KneeL
  const legL = scene.getObjectByName('LegL');
  if (legL) mergeDirectMeshes(legL, bodyMaterial, 'LegL_Mesh');
  const kneeL = scene.getObjectByName('KneeL');
  if (kneeL) mergeDirectMeshes(kneeL, bodyMaterial, 'KneeL_Mesh');

  // 3. Process LegR and KneeR
  const legR = scene.getObjectByName('LegR');
  if (legR) mergeDirectMeshes(legR, bodyMaterial, 'LegR_Mesh');
  const kneeR = scene.getObjectByName('KneeR');
  if (kneeR) mergeDirectMeshes(kneeR, bodyMaterial, 'KneeR_Mesh');

  // 4. Process ArmL and ElbowL
  const armL = scene.getObjectByName('ArmL');
  if (armL) mergeDirectMeshes(armL, bodyMaterial, 'ArmL_Mesh');
  const elbowL = scene.getObjectByName('ElbowL');
  if (elbowL) mergeDirectMeshes(elbowL, bodyMaterial, 'ElbowL_Mesh');

  // 5. Process ArmR and ElbowR
  const armR = scene.getObjectByName('ArmR');
  if (armR) mergeDirectMeshes(armR, bodyMaterial, 'ArmR_Mesh');
  const elbowR = scene.getObjectByName('ElbowR');
  if (elbowR) mergeDirectMeshes(elbowR, bodyMaterial, 'ElbowR_Mesh');

  // 6. Process Head (and its Group)
  const headGroup = scene.getObjectByName('Group');
  if (headGroup) {
    const eyeMeshes = [];
    const bodyMeshes = [];
    const otherChildren = [];

    for (const child of [...headGroup.children]) {
      if (child.isMesh) {
        if (child.name === 'Mesh_93' || child.name === 'Mesh_94') {
          eyeMeshes.push(child);
        } else {
          bodyMeshes.push(child);
        }
      } else {
        otherChildren.push(child);
      }
    }

    headGroup.children = otherChildren;

    const mergedBodyMesh = mergeGeometriesFromMeshes(bodyMeshes, bodyMaterial, 'Head_BodyMesh');
    if (mergedBodyMesh) headGroup.add(mergedBodyMesh);

    const mergedEyeMesh = mergeGeometriesFromMeshes(eyeMeshes, eyeMaterial, 'Head_EyeMesh');
    if (mergedEyeMesh) headGroup.add(mergedEyeMesh);
  }

  // 7. Process torso (zombie)
  const zombieNode = scene.getObjectByName('zombie');
  if (zombieNode) {
    mergeDirectMeshes(zombieNode, bodyMaterial, 'Torso_Mesh');
  }

  // Count remaining nodes and meshes
  let totalNodes = 0;
  let totalMeshes = 0;
  scene.traverse((obj) => {
    totalNodes++;
    if (obj.isMesh) totalMeshes++;
  });
  console.log(`Optimized scene: Total nodes = ${totalNodes}, Total meshes = ${totalMeshes}`);

  // Clean animation tracks targeting removed Weapon node
  const cleanAnims = gltf.animations.map((clip) => {
    const validTracks = clip.tracks.filter(t => !t.name.startsWith('Weapon.'));
    return new THREE.AnimationClip(clip.name, clip.duration, validTracks);
  });
  console.log('Cleaned animations count:', cleanAnims.length);

  // Export to GLB
  const exporter = new GLTFExporter();
  exporter.parse(
    scene,
    (glbArrayBuffer) => {
      fs.writeFileSync('client/public/sprites/lite-zombie-animations.glb', Buffer.from(glbArrayBuffer));
      fs.writeFileSync('client/dist/sprites/lite-zombie-animations.glb', Buffer.from(glbArrayBuffer));
      console.log('Exported client/public/sprites/lite-zombie-animations.glb successfully! Size:', glbArrayBuffer.byteLength, 'bytes');
    },
    (err) => {
      console.error('Export error:', err);
    },
    {
      binary: true,
      animations: cleanAnims
    }
  );
});
