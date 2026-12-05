import * as THREE from 'three';

/**
 * Flat central arena (r <= 25) so destructible masonry stacks cleanly at y = 0,
 * transitioning smoothly into rolling hills beyond r = 25.
 */
export function getTerrainHeight(x: number, z: number): number {
  const dist = Math.hypot(x, z);
  if (dist <= 25) return 0;

  const t = Math.min(1, (dist - 25) / 55);
  const smooth = t * t * (3 - 2 * t);
  const hills =
    Math.sin(x * 0.055) * Math.cos(z * 0.05) * 3.8 +
    Math.sin(x * 0.12 + z * 0.09) * 1.4 +
    Math.max(0, (dist - 58) * 0.22);
  return Math.max(0, hills * smooth);
}

/**
 * Returns 0..1 indicating how close (x, z) is to the winding meadow dirt path.
 */
export function getPathFactor(x: number, z: number): number {
  const pathCenterX = Math.sin(z * 0.065) * 4.2 + Math.cos(z * 0.03) * 1.6;
  const distToMain = Math.abs(x - pathCenterX);
  // Secondary spur toward the windmill at (24, -16)
  const spurT = THREE.MathUtils.clamp((x - 1.5) / 22.5, 0, 1);
  const spurZ = THREE.MathUtils.lerp(-3, -15, spurT);
  const distToSpur = x > 0 && x < 25 ? Math.abs(z - spurZ) : 99;

  const d = Math.min(distToMain, distToSpur);
  const width = 2.6;
  if (d >= width + 1.4) return 0;
  if (d <= width * 0.55) return 1;
  return 1 - THREE.MathUtils.smoothstep(d, width * 0.55, width + 1.4);
}

export function createSkyDome(): { mesh: THREE.Mesh; sunDir: THREE.Vector3 } {
  const sunDir = new THREE.Vector3(0.52, 0.54, -0.66).normalize();
  const skyGeo = new THREE.SphereGeometry(240, 32, 24);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uSunDir: { value: sunDir },
      uTimeTint: { value: 0 }, // 0 normal, 1 time-stop
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform float uTimeTint;
      varying vec3 vWorldPos;

      void main() {
        vec3 dir = normalize(vWorldPos);
        float h = clamp(dir.y, -0.1, 1.0);

        vec3 horizonCol = vec3(0.84, 0.91, 0.88);
        vec3 midCol = vec3(0.47, 0.72, 0.90);
        vec3 zenithCol = vec3(0.24, 0.49, 0.79);

        vec3 col = mix(horizonCol, midCol, smoothstep(0.0, 0.28, h));
        col = mix(col, zenithCol, smoothstep(0.25, 0.85, h));

        float sunAmt = max(dot(dir, uSunDir), 0.0);
        col += vec3(1.0, 0.88, 0.62) * pow(sunAmt, 14.0) * 0.35;
        col += vec3(1.0, 0.97, 0.88) * smoothstep(0.9965, 0.9992, sunAmt) * 1.1;

        // Subtle cool shift when time stops
        vec3 stopCol = vec3(dot(col, vec3(0.3, 0.5, 0.2))) * vec3(0.65, 0.76, 1.05);
        col = mix(col, stopCol, uTimeTint * 0.65);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(skyGeo, skyMat);
  return { mesh, sunDir };
}

export function createTerrainMesh(): THREE.Mesh {
  const size = 240;
  const segs = 170;
  const geo = new THREE.PlaneGeometry(size, size, segs, segs);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);

  const grassBright = new THREE.Color('#6ea944');
  const grassDeep = new THREE.Color('#4d8334');
  const dirtColor = new THREE.Color('#b6976c');
  const dirtEdge = new THREE.Color('#8e8554');
  const hillColor = new THREE.Color('#5a8f45');
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = getTerrainHeight(x, z);
    pos.setY(i, y);

    const n =
      Math.sin(x * 0.14) * Math.cos(z * 0.13) * 0.5 +
      Math.sin(x * 0.31 - z * 0.27) * 0.25 +
      0.5;
    tmp.copy(grassDeep).lerp(grassBright, THREE.MathUtils.clamp(n, 0, 1));

    const hillBlend = THREE.MathUtils.smoothstep(y, 1.5, 9.0);
    tmp.lerp(hillColor, hillBlend * 0.55);

    const p = getPathFactor(x, z);
    if (p > 0.01) {
      const pathShade = p > 0.65 ? dirtColor : dirtEdge;
      tmp.lerp(pathShade, p * 0.92);
    }

    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.02,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

export function createDistantMountains(): THREE.Group {
  const group = new THREE.Group();
  const count = 26;
  const mat = new THREE.MeshStandardMaterial({
    color: '#6e89a6',
    roughness: 1,
    metalness: 0,
    flatShading: true,
  });
  const snowMat = new THREE.MeshStandardMaterial({
    color: '#b7cde0',
    roughness: 0.95,
    flatShading: true,
  });

  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2;
    const radius = 128 + (i % 3) * 14;
    const height = 22 + ((i * 17) % 24);
    const base = 18 + ((i * 11) % 14);
    const geo = new THREE.ConeGeometry(base, height, 6);
    const m = new THREE.Mesh(geo, i % 4 === 0 ? snowMat : mat);
    m.position.set(Math.cos(angle) * radius, height * 0.42 - 2, Math.sin(angle) * radius);
    m.rotation.y = i * 0.7;
    group.add(m);
  }
  return group;
}

export interface WindmillHandle {
  group: THREE.Group;
  update: (dt: number) => void;
}

export function createWindmill(x: number, z: number): WindmillHandle {
  const group = new THREE.Group();
  const baseY = getTerrainHeight(x, z);
  group.position.set(x, baseY, z);
  group.rotation.y = -0.65;

  const stoneMat = new THREE.MeshStandardMaterial({ color: '#9c978d', roughness: 0.92, flatShading: true });
  const woodMat = new THREE.MeshStandardMaterial({ color: '#7a5234', roughness: 0.86 });
  const plasterMat = new THREE.MeshStandardMaterial({ color: '#e9dfc8', roughness: 0.9 });
  const roofMat = new THREE.MeshStandardMaterial({ color: '#6b3b2c', roughness: 0.85, flatShading: true });
  const sailClothMat = new THREE.MeshStandardMaterial({
    color: '#f4ebd6',
    roughness: 0.88,
    side: THREE.DoubleSide,
  });

  // Stone foundation
  const base = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.1, 2.2, 8), stoneMat);
  base.position.y = 1.1;
  base.castShadow = true;
  base.receiveShadow = true;
  group.add(base);

  // Tapered plaster tower
  const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 2.45, 5.4, 8), plasterMat);
  tower.position.y = 4.9;
  tower.castShadow = true;
  tower.receiveShadow = true;
  group.add(tower);

  // Timber bands
  for (const h of [2.3, 4.9, 7.5]) {
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(2.45 - (h - 2.3) * 0.13, 2.48 - (h - 2.3) * 0.13, 0.22, 8), woodMat);
    ring.position.y = h;
    group.add(ring);
  }

  // Conical roof
  const roof = new THREE.Mesh(new THREE.ConeGeometry(2.25, 2.5, 8), roofMat);
  roof.position.y = 8.85;
  roof.castShadow = true;
  group.add(roof);

  // Wooden door
  const door = new THREE.Mesh(new THREE.BoxGeometry(1.05, 1.8, 0.25), woodMat);
  door.position.set(0, 0.9, 2.7);
  group.add(door);

  // Rotating sail hub
  const hub = new THREE.Group();
  hub.position.set(0, 6.7, 2.05);
  group.add(hub);

  const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.9, 8), woodMat);
  axle.rotation.x = Math.PI / 2;
  hub.add(axle);

  for (let i = 0; i < 4; i++) {
    const arm = new THREE.Group();
    arm.rotation.z = (i * Math.PI) / 2;

    const spar = new THREE.Mesh(new THREE.BoxGeometry(0.16, 4.7, 0.16), woodMat);
    spar.position.y = 2.35;
    spar.castShadow = true;
    arm.add(spar);

    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(1.05, 3.6), sailClothMat);
    cloth.position.set(0.58, 2.6, 0.04);
    cloth.castShadow = true;
    arm.add(cloth);

    hub.add(arm);
  }

  return {
    group,
    update(dt: number) {
      hub.rotation.z += dt * 0.55;
    },
  };
}

export function createMeadowTrees(): THREE.Group {
  const group = new THREE.Group();
  const trunkMat = new THREE.MeshStandardMaterial({ color: '#6b472b', roughness: 0.92 });
  const leafMats = [
    new THREE.MeshStandardMaterial({ color: '#478238', roughness: 0.85, flatShading: true }),
    new THREE.MeshStandardMaterial({ color: '#58973f', roughness: 0.85, flatShading: true }),
    new THREE.MeshStandardMaterial({ color: '#396b34', roughness: 0.88, flatShading: true }),
  ];

  // Deterministic placement ring around the clearing
  for (let i = 0; i < 38; i++) {
    const angle = (i / 38) * Math.PI * 2 + (i % 3) * 0.08;
    const radius = 31 + ((i * 19) % 34);
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    if (getPathFactor(x, z) > 0.35) continue;
    if (Math.hypot(x - 24, z + 16) < 8) continue; // Keep clear of windmill

    const y = getTerrainHeight(x, z);
    const tree = new THREE.Group();
    tree.position.set(x, y, z);

    const scale = 0.85 + ((i * 7) % 10) * 0.06;
    const isPine = i % 3 === 0;

    if (isPine) {
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.38, 2.6, 6), trunkMat);
      trunk.position.y = 1.3;
      trunk.castShadow = true;
      tree.add(trunk);

      const mat = leafMats[2];
      for (let tier = 0; tier < 3; tier++) {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(2.1 - tier * 0.45, 2.8 - tier * 0.35, 7), mat);
        cone.position.y = 2.9 + tier * 1.55;
        cone.castShadow = true;
        cone.receiveShadow = true;
        tree.add(cone);
      }
    } else {
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.44, 2.8, 6), trunkMat);
      trunk.position.y = 1.4;
      trunk.castShadow = true;
      tree.add(trunk);

      const mat = leafMats[i % 2];
      const crown1 = new THREE.Mesh(new THREE.IcosahedronGeometry(2.1, 1), mat);
      crown1.position.set(0, 3.8, 0);
      crown1.castShadow = true;
      crown1.receiveShadow = true;
      tree.add(crown1);

      const crown2 = new THREE.Mesh(new THREE.IcosahedronGeometry(1.45, 1), mat);
      crown2.position.set(1.0, 3.3, 0.6);
      crown2.castShadow = true;
      tree.add(crown2);

      const crown3 = new THREE.Mesh(new THREE.IcosahedronGeometry(1.35, 1), mat);
      crown3.position.set(-0.9, 3.4, -0.5);
      crown3.castShadow = true;
      tree.add(crown3);
    }

    tree.scale.setScalar(scale);
    tree.rotation.y = i * 1.3;
    group.add(tree);
  }

  return group;
}
