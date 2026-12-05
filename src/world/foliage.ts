import * as THREE from 'three';
import { QualityMode } from '../types';
import { getPathFactor, getTerrainHeight } from './terrain';

export interface FoliageSystem {
  group: THREE.Group;
  update: (dt: number, elapsed: number, impulsePos?: THREE.Vector3, impulseStrength?: number) => void;
  rebuild: (quality: QualityMode) => void;
}

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function createFoliageSystem(initialQuality: QualityMode): FoliageSystem {
  const group = new THREE.Group();

  const swayUniforms = {
    uTime: { value: 0 },
    uImpulsePos: { value: new THREE.Vector3(0, -999, 0) },
    uImpulseStrength: { value: 0 },
  };

  let grassMesh: THREE.InstancedMesh | null = null;
  let flowerMesh: THREE.InstancedMesh | null = null;
  let motesPoints: THREE.Points | null = null;
  let moteBasePositions: Float32Array | null = null;
  let currentImpulse = 0;

  function createGrassBladeGeo(): THREE.BufferGeometry {
    // Simple tapered 5-vertex blade
    const positions = new Float32Array([
      -0.055, 0.0, 0.0,
       0.055, 0.0, 0.0,
      -0.036, 0.28, 0.02,
       0.036, 0.28, 0.02,
       0.0,   0.58, 0.05,
    ]);
    const indices = [0, 1, 2, 1, 3, 2, 2, 3, 4];
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  function build(quality: QualityMode) {
    while (group.children.length > 0) {
      const child = group.children[0];
      group.remove(child);
      if ((child as THREE.Mesh).geometry) (child as THREE.Mesh).geometry.dispose();
    }

    const rand = seededRand(4207);
    const grassCount = quality === 'high' ? 5600 : quality === 'medium' ? 2800 : 600;
    const flowerCount = quality === 'high' ? 420 : quality === 'medium' ? 220 : 80;

    // 1. Swaying Grass
    const bladeGeo = createGrassBladeGeo();
    const grassMat = new THREE.MeshLambertMaterial({
      color: '#ffffff',
      side: THREE.DoubleSide,
    });
    grassMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = swayUniforms.uTime;
      shader.uniforms.uImpulsePos = swayUniforms.uImpulsePos;
      shader.uniforms.uImpulseStrength = swayUniforms.uImpulseStrength;

      shader.vertexShader =
        `
        uniform float uTime;
        uniform vec3 uImpulsePos;
        uniform float uImpulseStrength;
        ` +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `
          #include <begin_vertex>
          float tipFactor = clamp(position.y / 0.58, 0.0, 1.0);
          vec4 instWorld = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          float wave = sin(uTime * 2.1 + instWorld.x * 0.35 + instWorld.z * 0.28) * 0.14
                     + cos(uTime * 3.4 + instWorld.x * 0.7) * 0.05;
          transformed.x += wave * tipFactor * tipFactor;
          transformed.z += wave * 0.65 * tipFactor * tipFactor;

          vec2 toGrass = instWorld.xz - uImpulsePos.xz;
          float d = length(toGrass);
          if (d < 9.0 && uImpulseStrength > 0.01) {
            float push = (1.0 - d / 9.0) * uImpulseStrength * tipFactor;
            vec2 dir = d > 0.001 ? toGrass / d : vec2(1.0, 0.0);
            transformed.x += dir.x * push;
            transformed.z += dir.y * push;
            transformed.y -= push * 0.25;
          }
          `
        );
    };

    grassMesh = new THREE.InstancedMesh(bladeGeo, grassMat, grassCount);
    grassMesh.receiveShadow = false;
    grassMesh.frustumCulled = false;

    const dummy = new THREE.Object3D();
    const colA = new THREE.Color('#5a9838');
    const colB = new THREE.Color('#86be4e');
    const tmpCol = new THREE.Color();

    let placed = 0;
    let attempts = 0;
    while (placed < grassCount && attempts < grassCount * 4) {
      attempts++;
      const r = Math.sqrt(rand()) * 44;
      const theta = rand() * Math.PI * 2;
      const x = Math.cos(theta) * r;
      const z = Math.sin(theta) * r;
      if (getPathFactor(x, z) > 0.42) continue;
      if (Math.hypot(x - 24, z + 16) < 4.2) continue;

      const y = getTerrainHeight(x, z);
      dummy.position.set(x, y, z);
      dummy.rotation.set(0, rand() * Math.PI * 2, (rand() - 0.5) * 0.15);
      const s = 0.75 + rand() * 0.75;
      dummy.scale.set(s, s * (0.8 + rand() * 0.5), s);
      dummy.updateMatrix();
      grassMesh.setMatrixAt(placed, dummy.matrix);

      tmpCol.copy(colA).lerp(colB, rand());
      grassMesh.setColorAt(placed, tmpCol);
      placed++;
    }
    grassMesh.count = placed;
    grassMesh.instanceMatrix.needsUpdate = true;
    if (grassMesh.instanceColor) grassMesh.instanceColor.needsUpdate = true;
    group.add(grassMesh);

    // 2. Wildflowers (red poppies, blue cornflowers, white daisies)
    const flowerGeo = new THREE.OctahedronGeometry(0.085, 0);
    flowerGeo.scale(1.2, 0.55, 1.2);
    const flowerMat = new THREE.MeshLambertMaterial({ color: '#ffffff' });
    flowerMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = swayUniforms.uTime;
      shader.vertexShader =
        `uniform float uTime;\n` +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `
          #include <begin_vertex>
          vec4 fw = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          transformed.x += sin(uTime * 2.1 + fw.x * 0.35 + fw.z * 0.28) * 0.08;
          `
        );
    };

    flowerMesh = new THREE.InstancedMesh(flowerGeo, flowerMat, flowerCount);
    flowerMesh.frustumCulled = false;
    const palette = [
      new THREE.Color('#e3493b'), // poppy
      new THREE.Color('#5b8ef2'), // cornflower
      new THREE.Color('#f7f2dc'), // daisy
      new THREE.Color('#f2c744'), // buttercup
    ];

    let fPlaced = 0;
    let fAttempts = 0;
    while (fPlaced < flowerCount && fAttempts < flowerCount * 5) {
      fAttempts++;
      const r = 3 + Math.sqrt(rand()) * 36;
      const theta = rand() * Math.PI * 2;
      const x = Math.cos(theta) * r;
      const z = Math.sin(theta) * r;
      if (getPathFactor(x, z) > 0.32) continue;

      const y = getTerrainHeight(x, z);
      dummy.position.set(x, y + 0.38 + rand() * 0.14, z);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      const s = 0.8 + rand() * 0.65;
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      flowerMesh.setMatrixAt(fPlaced, dummy.matrix);
      flowerMesh.setColorAt(fPlaced, palette[Math.floor(rand() * palette.length)]);
      fPlaced++;
    }
    flowerMesh.count = fPlaced;
    flowerMesh.instanceMatrix.needsUpdate = true;
    if (flowerMesh.instanceColor) flowerMesh.instanceColor.needsUpdate = true;
    group.add(flowerMesh);

    // 3. Floating sunlit magic motes
    const moteCount = quality === 'low' ? 45 : 95;
    const moteGeo = new THREE.BufferGeometry();
    const motePos = new Float32Array(moteCount * 3);
    moteBasePositions = new Float32Array(moteCount * 3);
    for (let i = 0; i < moteCount; i++) {
      const mx = (rand() - 0.5) * 56;
      const mz = (rand() - 0.5) * 56;
      const my = getTerrainHeight(mx, mz) + 0.6 + rand() * 6.5;
      motePos[i * 3] = mx;
      motePos[i * 3 + 1] = my;
      motePos[i * 3 + 2] = mz;
      moteBasePositions[i * 3] = mx;
      moteBasePositions[i * 3 + 1] = my;
      moteBasePositions[i * 3 + 2] = mz;
    }
    moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
    const moteMat = new THREE.PointsMaterial({
      color: '#fff4c8',
      size: 0.14,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    motesPoints = new THREE.Points(moteGeo, moteMat);
    group.add(motesPoints);
  }

  build(initialQuality);

  return {
    group,
    rebuild: build,
    update(dt: number, elapsed: number, impulsePos?: THREE.Vector3, impulseStrength?: number) {
      swayUniforms.uTime.value = elapsed;
      if (impulsePos && impulseStrength && impulseStrength > currentImpulse) {
        swayUniforms.uImpulsePos.value.copy(impulsePos);
        currentImpulse = impulseStrength;
      }
      currentImpulse = Math.max(0, currentImpulse - dt * 2.2);
      swayUniforms.uImpulseStrength.value = currentImpulse;

      if (motesPoints && moteBasePositions) {
        const attr = motesPoints.geometry.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < attr.count; i++) {
          const bx = moteBasePositions[i * 3];
          const by = moteBasePositions[i * 3 + 1];
          const bz = moteBasePositions[i * 3 + 2];
          attr.setXYZ(
            i,
            bx + Math.sin(elapsed * 0.45 + i) * 0.7,
            by + Math.sin(elapsed * 0.75 + i * 1.3) * 0.45,
            bz + Math.cos(elapsed * 0.4 + i * 0.7) * 0.7
          );
        }
        attr.needsUpdate = true;
      }
    },
  };
}
