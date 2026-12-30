import fs from 'fs';
import * as THREE from '../client/node_modules/three/build/three.module.js';

const glbBuf = fs.readFileSync('client/public/sprites/recruit-animations.glb');
const jsonLen = glbBuf.readUInt32LE(12);
const gltf = JSON.parse(glbBuf.toString('utf8', 20, 20 + jsonLen));
const binOffset = 20 + jsonLen + 8;

function getAccessorData(accIdx) {
  const acc = gltf.accessors[accIdx];
  const bv = gltf.bufferViews[acc.bufferView];
  const byteOffset = binOffset + (bv.byteOffset || 0) + (acc.byteOffset || 0);
  const count = acc.count;
  const numComponents = acc.type === 'SCALAR' ? 1 : acc.type === 'VEC3' ? 3 : acc.type === 'VEC4' ? 4 : 1;
  const res = [];
  for (let i = 0; i < count * numComponents; i++) {
    res.push(glbBuf.readFloatLE(byteOffset + i * 4));
  }
  return { count, numComponents, data: res };
}

const attackGltf = gltf.animations.find(a => a.name === 'attack');
const tracks = [];
attackGltf.channels.forEach(ch => {
  const node = gltf.nodes[ch.target.node];
  const sampler = attackGltf.samplers[ch.sampler];
  const times = getAccessorData(sampler.input).data;
  const values = getAccessorData(sampler.output).data;
  const trackName = `${node.name}.${ch.target.path}`;
  if (ch.target.path === 'rotation') {
    tracks.push(new THREE.QuaternionKeyframeTrack(trackName, times, values));
  } else if (ch.target.path === 'translation') {
    tracks.push(new THREE.VectorKeyframeTrack(trackName, times, values));
  } else if (ch.target.path === 'scale') {
    tracks.push(new THREE.VectorKeyframeTrack(trackName, times, values));
  }
});

const clip = new THREE.AnimationClip('attack', 0.7, tracks);
const root = new THREE.Object3D();
const mixer = new THREE.AnimationMixer(root);

class MockRenderer {
  constructor() {
    this.mixer = mixer;
    this.actions = { attack: mixer.clipAction(clip) };
    this.attackState = null;
    this.hasStruckThisCollision = false;
    this.strikeCount = 0;
    this.currentAnim = null;
  }

  prepareAttack() {
    if (this.attackState === 'striking') return;
    if (this.attackState === 'preparing') return;

    const action = this.actions['attack'];
    this.attackState = 'preparing';
    action.reset();
    action.enabled = true;
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.setEffectiveTimeScale(1.3);
    action.paused = false;
    action.setEffectiveWeight(1);
    action.play();
    this.currentAnim = 'attack';
    console.log('-> PREPARE ATTACK (raising sword)');
  }

  executeStrike() {
    if (this.hasStruckThisCollision) return;
    this.hasStruckThisCollision = true;
    this.strikeCount++;

    const action = this.actions['attack'];
    this.attackState = 'striking';

    action.enabled = true;
    action.paused = false;
    if (action.time < 0.14 || action.time >= 0.65) {
      action.time = 0.14;
    }
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.setEffectiveTimeScale(1.8);
    action.setEffectiveWeight(1);
    action.play();
    this.currentAnim = 'attack';
    console.log(`-> EXECUTE STRIKE #${this.strikeCount} (downward swing) from time=${action.time.toFixed(3)}s`);

    setTimeout(() => {
      this.attackState = null;
      this.currentAnim = null;
      action.stop();
      console.log('-> STRIKE COMPLETED & RECOVERED (action stopped)');
    }, 330);
  }

  cancelPrepare() {
    if (this.attackState !== 'preparing') return;
    this.attackState = null;
    this.currentAnim = null;
    this.actions['attack'].stop();
    console.log('-> CANCEL PREPARE (lowered sword)');
  }

  update(opts) {
    if (!opts.isColliding) {
      this.hasStruckThisCollision = false;
    }

    if (opts.isColliding) {
      this.executeStrike();
    } else if (opts.isApproaching) {
      this.prepareAttack();
    } else if (this.attackState === 'preparing') {
      this.cancelPrepare();
    }

    if (this.attackState === 'preparing') {
      const action = this.actions['attack'];
      if (action && action.time >= 0.14) {
        action.time = 0.14;
        action.paused = true;
      }
    }

    this.mixer.update(0.016);
  }
}

const r = new MockRenderer();
console.log('--- Phase 1: Approaching for 10 frames ---');
for (let i = 0; i < 10; i++) {
  r.update({ isApproaching: true, isColliding: false });
}

console.log('\n--- Phase 2: Colliding for 30 frames (pushing obstacle for 500ms) ---');
for (let i = 0; i < 30; i++) {
  r.update({ isApproaching: true, isColliding: true });
}

// Wait for setTimeout to resolve
await new Promise(res => setTimeout(res, 400));

console.log('\n--- Phase 3: Still colliding after timeout (frames 31-40) ---');
for (let i = 0; i < 10; i++) {
  r.update({ isApproaching: true, isColliding: true });
}

console.log('\n--- Phase 4: Backing away ---');
r.update({ isApproaching: false, isColliding: false });

console.log('\nTotal strikes fired during collision:', r.strikeCount);
