const fs = require('fs');
const THREE = require('./client/node_modules/three');

// Load GLB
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

// Build a simple Three.js KeyframeTrack and AnimationClip for 'attack'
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
const action = mixer.clipAction(clip);

console.log('Testing animation execution...');
// Simulate prepare
action.reset();
action.enabled = true;
action.setLoop(THREE.LoopOnce, 1);
action.clampWhenFinished = true;
action.time = 0.14;
action.paused = true;
action.play();

console.log('After prepare: action.time =', action.time, 'paused =', action.paused);
mixer.update(0.016);
console.log('After mixer.update: action.time =', action.time, 'paused =', action.paused);

// Now execute strike
action.enabled = true;
action.paused = false;
action.time = 0.14;
action.setLoop(THREE.LoopOnce, 1);
action.clampWhenFinished = false;
action.setEffectiveTimeScale(1.8);
action.play();

console.log('Simulating frames during strike:');
for (let frame = 1; frame <= 30; frame++) {
  mixer.update(0.016);
  console.log(`Frame ${frame} (t=${(frame*0.016).toFixed(3)}s): action.time = ${action.time.toFixed(3)}, enabled=${action.enabled}, isRunning=${action.isRunning()}`);
}
