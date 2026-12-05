import * as THREE from 'three';

export interface WizardRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  rightArm: THREE.Group;
  leftArm: THREE.Group;
  crystal: THREE.Mesh;
  crystalLight: THREE.PointLight;
  wardMesh: THREE.Mesh;
  setSpellColor: (hex: string) => void;
  setWardActive: (active: boolean) => void;
  updateAnimation: (dt: number, speed: number, grounded: boolean, castPulse: number, elapsed: number) => void;
}

export function createWizardRig(robeHex = '#234a3d', trimHex = '#d8b45c'): WizardRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const robeMat = new THREE.MeshStandardMaterial({ color: robeHex, roughness: 0.85, flatShading: true });
  const trimMat = new THREE.MeshStandardMaterial({ color: trimHex, roughness: 0.45, metalness: 0.35 });
  const skinMat = new THREE.MeshStandardMaterial({ color: '#ecc8a6', roughness: 0.8 });
  const woodMat = new THREE.MeshStandardMaterial({ color: '#6b4528', roughness: 0.85 });

  // Flowing robe cone
  const robe = new THREE.Mesh(new THREE.ConeGeometry(0.46, 1.38, 8), robeMat);
  robe.position.y = 0.69;
  robe.castShadow = true;
  robe.receiveShadow = true;
  bodyGroup.add(robe);

  // Mantle / shoulder cape
  const mantle = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.48, 8), robeMat);
  mantle.position.y = 1.24;
  mantle.castShadow = true;
  bodyGroup.add(mantle);

  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.3, 0.1, 8), trimMat);
  belt.position.y = 0.92;
  bodyGroup.add(belt);

  // Head
  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.22, 1), skinMat);
  head.position.y = 1.56;
  head.castShadow = true;
  bodyGroup.add(head);

  // Beard
  const beard = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.28, 6), new THREE.MeshStandardMaterial({ color: '#ebe6da', roughness: 0.9 }));
  beard.position.set(0, 1.4, -0.14);
  beard.rotation.x = Math.PI + 0.2;
  bodyGroup.add(beard);

  // Pointed wizard hat
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.44, 0.05, 10), robeMat);
  brim.position.y = 1.72;
  brim.castShadow = true;
  bodyGroup.add(brim);

  const hatBand = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.24, 0.08, 10), trimMat);
  hatBand.position.y = 1.76;
  bodyGroup.add(hatBand);

  const hatCone = new THREE.Mesh(new THREE.ConeGeometry(0.23, 0.62, 8), robeMat);
  hatCone.position.set(0, 2.05, 0.03);
  hatCone.rotation.x = 0.14;
  hatCone.castShadow = true;
  bodyGroup.add(hatCone);

  // Left arm
  const leftArm = new THREE.Group();
  leftArm.position.set(-0.34, 1.32, 0);
  const leftSleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 0.56, 6), robeMat);
  leftSleeve.position.y = -0.24;
  leftSleeve.castShadow = true;
  leftArm.add(leftSleeve);
  bodyGroup.add(leftArm);

  // Right arm + Staff (facing -Z forward)
  const rightArm = new THREE.Group();
  rightArm.position.set(0.34, 1.32, 0);
  const rightSleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 0.56, 6), robeMat);
  rightSleeve.position.y = -0.24;
  rightSleeve.castShadow = true;
  rightArm.add(rightSleeve);

  // Staff held in right hand
  const staffGroup = new THREE.Group();
  staffGroup.position.set(0.05, -0.42, -0.16);
  staffGroup.rotation.x = 0.28;

  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.04, 1.85, 6), woodMat);
  shaft.position.y = 0.28;
  shaft.castShadow = true;
  staffGroup.add(shaft);

  const crook = new THREE.Mesh(
    new THREE.TorusGeometry(0.14, 0.028, 6, 12, Math.PI * 1.45),
    woodMat
  );
  crook.position.set(0, 1.24, -0.05);
  crook.rotation.y = Math.PI / 2;
  staffGroup.add(crook);

  const crystalMat = new THREE.MeshStandardMaterial({
    color: '#ff6e24',
    emissive: '#ff6e24',
    emissiveIntensity: 1.6,
    roughness: 0.15,
    metalness: 0.1,
    flatShading: true,
  });
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), crystalMat);
  crystal.position.set(0, 1.24, -0.05);
  staffGroup.add(crystal);

  const crystalLight = new THREE.PointLight('#ff6e24', 1.6, 5.5);
  crystalLight.position.copy(crystal.position);
  staffGroup.add(crystalLight);

  rightArm.add(staffGroup);
  bodyGroup.add(rightArm);

  // Ward shield dome in front of wizard (-Z)
  const wardGeo = new THREE.SphereGeometry(1.15, 20, 16, 0, Math.PI * 2, 0, Math.PI * 0.58);
  const wardMat = new THREE.MeshBasicMaterial({
    color: '#9ee8ff',
    transparent: true,
    opacity: 0.0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const wardMesh = new THREE.Mesh(wardGeo, wardMat);
  wardMesh.rotation.x = -Math.PI / 2;
  wardMesh.position.set(0, 1.1, -0.25);
  wardMesh.visible = false;
  root.add(wardMesh);

  let walkPhase = 0;

  return {
    root,
    bodyGroup,
    rightArm,
    leftArm,
    crystal,
    crystalLight,
    wardMesh,
    setSpellColor(hex: string) {
      crystalMat.color.set(hex);
      crystalMat.emissive.set(hex);
      crystalLight.color.set(hex);
    },
    setWardActive(active: boolean) {
      wardMesh.visible = active;
      (wardMesh.material as THREE.MeshBasicMaterial).opacity = active ? 0.34 : 0;
    },
    updateAnimation(dt: number, speed: number, grounded: boolean, castPulse: number, elapsed: number) {
      crystal.rotation.y += dt * 2.2;
      crystal.position.y = 1.24 + Math.sin(elapsed * 3.5) * 0.025;

      if (speed > 0.4 && grounded) {
        walkPhase += dt * (4.5 + speed * 0.65);
        bodyGroup.position.y = Math.abs(Math.sin(walkPhase)) * 0.06;
        leftArm.rotation.x = Math.sin(walkPhase) * 0.45;
        rightArm.rotation.x = -Math.sin(walkPhase) * 0.25 - castPulse * 0.85;
      } else {
        bodyGroup.position.y = Math.sin(elapsed * 2.0) * 0.015;
        leftArm.rotation.x = THREE.MathUtils.lerp(leftArm.rotation.x, grounded ? 0 : -0.35, dt * 8);
        rightArm.rotation.x = THREE.MathUtils.lerp(rightArm.rotation.x, -castPulse * 0.9, dt * 10);
      }

      if (wardMesh.visible) {
        const pulse = 0.28 + Math.sin(elapsed * 8) * 0.06;
        (wardMesh.material as THREE.MeshBasicMaterial).opacity = pulse;
      }
    },
  };
}

export interface FirstPersonStaff {
  group: THREE.Group;
  crystal: THREE.Mesh;
  chargeOrb: THREE.Mesh;
  wardMesh: THREE.Mesh;
  getTipWorldPosition: (out: THREE.Vector3) => THREE.Vector3;
  setSpellColor: (hex: string) => void;
  update: (
    dt: number,
    elapsed: number,
    moveSpeed: number,
    chargeRatio: number,
    recoil: number,
    wardActive: boolean
  ) => void;
}

export function createFirstPersonStaff(): FirstPersonStaff {
  const group = new THREE.Group();

  const staffRoot = new THREE.Group();
  staffRoot.position.set(0.36, -0.32, -0.58);
  staffRoot.rotation.set(0.24, -0.18, 0.14);
  group.add(staffRoot);

  const woodMat = new THREE.MeshStandardMaterial({ color: '#6b4528', roughness: 0.85 });
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.03, 1.05, 7), woodMat);
  shaft.position.y = -0.18;
  staffRoot.add(shaft);

  // Curved wooden crook at top
  const crook = new THREE.Mesh(
    new THREE.TorusGeometry(0.095, 0.02, 7, 14, Math.PI * 1.48),
    woodMat
  );
  crook.position.set(0, 0.36, -0.04);
  crook.rotation.y = Math.PI / 2;
  staffRoot.add(crook);

  const crystalMat = new THREE.MeshStandardMaterial({
    color: '#ff6e24',
    emissive: '#ff6e24',
    emissiveIntensity: 2.0,
    roughness: 0.15,
    flatShading: true,
  });
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.068, 0), crystalMat);
  crystal.position.set(0, 0.36, -0.04);
  staffRoot.add(crystal);

  const crystalLight = new THREE.PointLight('#ff6e24', 1.4, 4.5);
  crystalLight.position.copy(crystal.position);
  staffRoot.add(crystalLight);

  // Expanding charge orb right in front of the staff tip
  const chargeMat = new THREE.MeshBasicMaterial({
    color: '#ff6e24',
    transparent: true,
    opacity: 0.85,
  });
  const chargeOrb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 12), chargeMat);
  chargeOrb.position.set(0, 0.44, -0.16);
  chargeOrb.visible = false;
  staffRoot.add(chargeOrb);

  // First-person translucent ward shield in front of camera
  const wardGeo = new THREE.RingGeometry(0.15, 0.65, 24);
  const wardMat = new THREE.MeshBasicMaterial({
    color: '#9ee8ff',
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const wardMesh = new THREE.Mesh(wardGeo, wardMat);
  wardMesh.position.set(0, -0.04, -0.9);
  wardMesh.visible = false;
  group.add(wardMesh);

  let bobTime = 0;

  return {
    group,
    crystal,
    chargeOrb,
    wardMesh,
    getTipWorldPosition(out: THREE.Vector3) {
      crystal.getWorldPosition(out);
      return out;
    },
    setSpellColor(hex: string) {
      crystalMat.color.set(hex);
      crystalMat.emissive.set(hex);
      crystalLight.color.set(hex);
      chargeMat.color.set(hex);
    },
    update(
      dt: number,
      elapsed: number,
      moveSpeed: number,
      chargeRatio: number,
      recoil: number,
      wardActive: boolean
    ) {
      crystal.rotation.y += dt * 2.4;
      crystal.rotation.x = Math.sin(elapsed * 2.1) * 0.2;

      bobTime += dt * (moveSpeed > 0.5 ? 7.5 : 2.0);
      const bobAmp = moveSpeed > 0.5 ? 0.016 : 0.004;

      staffRoot.position.x = 0.36 + Math.cos(bobTime * 0.5) * bobAmp;
      staffRoot.position.y = -0.32 + Math.sin(bobTime) * bobAmp + recoil * 0.05;
      staffRoot.position.z = -0.58 + chargeRatio * 0.08 + recoil * 0.14;
      staffRoot.rotation.x = 0.24 - chargeRatio * 0.22 + recoil * 0.35;

      if (chargeRatio > 0.04) {
        chargeOrb.visible = true;
        const s = 0.35 + chargeRatio * 1.45 + Math.sin(elapsed * 18) * 0.08;
        chargeOrb.scale.setScalar(s);
      } else {
        chargeOrb.visible = false;
      }

      wardMesh.visible = wardActive;
      if (wardActive) {
        wardMat.opacity = 0.22 + Math.sin(elapsed * 9) * 0.05;
        wardMesh.rotation.z += dt * 0.8;
      }
    },
  };
}
