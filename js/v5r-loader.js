// Vulture V5.R 3D Model Loader + Authentic Slotcar Undercarriage (Guide Blade, Solid Rear Axle, Free Front Wheels)
// Model source: Speed Dreams (data/cars/models/v5r_dl) via luuke42/omegasim, Free Art License 1.3.
import * as THREE from '../lib/three.module.min.js';

const BASE_PATH = './assets/cars/v5r/';

let cachedAssets = null;

async function fetchV5RAssets() {
  if (cachedAssets) return cachedAssets;
  const [metaRes, binRes] = await Promise.all([
    fetch(`${BASE_PATH}auto.json`),
    fetch(`${BASE_PATH}auto.bin`),
  ]);
  if (!metaRes.ok || !binRes.ok) {
    throw new Error(`Failed to load Vulture V5.R (${metaRes.status}/${binRes.status})`);
  }
  const meta = await metaRes.json();
  const bin = await binRes.arrayBuffer();
  const verts = new Float32Array(bin, 0, meta.ecken * 8);
  const indices = new Uint16Array(bin, meta.indexAb, meta.indizes);
  cachedAssets = { meta, verts, indices };
  return cachedAssets;
}

function buildPartGeometry(verts, indices, teil, mirrorX = false) {
  const e0 = teil.ecke0 || 0;
  const eCount = teil.ecken || 0;
  const i0 = teil.index0 || 0;
  const iCount = teil.indizes || 0;

  const pos = new Float32Array(eCount * 3);
  const nrm = new Float32Array(eCount * 3);
  const uv = new Float32Array(eCount * 2);

  for (let i = 0; i < eCount; i++) {
    const src = (e0 + i) * 8;
    const sx = mirrorX ? -1 : 1;
    pos[i * 3] = verts[src] * sx;
    pos[i * 3 + 1] = verts[src + 1];
    pos[i * 3 + 2] = verts[src + 2];
    nrm[i * 3] = verts[src + 3] * sx;
    nrm[i * 3 + 1] = verts[src + 4];
    nrm[i * 3 + 2] = verts[src + 5];
    uv[i * 2] = verts[src + 6];
    uv[i * 2 + 1] = verts[src + 7];
  }

  const idx = new Uint16Array(iCount);
  if (mirrorX) {
    for (let i = 0; i < iCount; i += 3) {
      idx[i] = indices[i0 + i];
      idx[i + 1] = indices[i0 + i + 2];
      idx[i + 2] = indices[i0 + i + 1];
    }
  } else {
    for (let i = 0; i < iCount; i++) {
      idx[i] = indices[i0 + i];
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeBoundingSphere();
  return geo;
}

function loadTex(loader, file, maxAniso, isColor = true) {
  const tex = loader.load(`${BASE_PATH}${file}`);
  tex.flipY = false;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.min(8, maxAniso || 4);
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Create a scaled Vulture V5.R slotcar rig ready for real-time driving & close-up inspection.
 * Local frame: +Z forward, +Y up, +X left; tire bottom rests at y = 0.
 *
 * Returns {
 *   root, bodyGroup, chassisGroup,
 *   guidePivot, braidMesh, magnetPlate,
 *   frontLeftWheel, frontRightWheel,
 *   rearAxleGroup, rearLeftWheel, rearRightWheel,
 *   brakeLightMat, headlightMat,
 *   stats: { scale, wheelbaseM, lengthM, widthM, wheelRadiusFM, wheelRadiusRM, frontAxleZM, rearAxleZM },
 *   setGuideOffset(offsetMm),
 *   setMagnetVisual(pct),
 *   setBraking(isBraking)
 * }
 */
export async function createV5RSlotcar(renderer, scaleDenom = 32) {
  const { meta, verts, indices } = await fetchV5RAssets();
  const d = meta.physik;
  const s = 1 / scaleDenom; // 1/32 for SCX/Carrera/Scalextric/Ninco; 1/43 for Carrera GO!!!

  const loader = new THREE.TextureLoader();
  const maxAniso = renderer ? renderer.capabilities.getMaxAnisotropy() : 4;

  const texMap = new Map();
  const getTex = (file) => {
    if (!texMap.has(file)) texMap.set(file, loadTex(loader, file, maxAniso, true));
    return texMap.get(file);
  };

  const root = new THREE.Group();
  root.name = 'VultureV5R_Slotcar';

  // Scaled inner model group in real-world meters (1:1 inside, scaled by s)
  const scaledCar = new THREE.Group();
  scaledCar.scale.set(s, s, s);
  root.add(scaledCar);

  const bodyGroup = new THREE.Group();
  bodyGroup.name = 'BodyGroup';
  const groundClearance = (d.reifen.vorn.bodenfreiheit + d.reifen.hinten.bodenfreiheit) * 0.5;
  bodyGroup.position.set(0, groundClearance, 0);
  scaledCar.add(bodyGroup);

  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: getTex('rearlights.jpg'),
    emissive: new THREE.Color(0xff1a12),
    emissiveIntensity: 0.65,
    roughness: 0.25,
    metalness: 0.1,
  });

  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: getTex('frontlights.webp'),
    emissive: new THREE.Color(0xfff4d6),
    emissiveIntensity: 1.4,
    roughness: 0.18,
    metalness: 0.1,
  });

  const matCache = new Map();
  const getMaterial = (teil) => {
    if (teil.rolle === 'ruecklicht') return brakeLightMat;
    if (teil.rolle === 'scheinwerfer') return headlightMat;
    const key = `${teil.rolle}:${teil.tex}`;
    if (matCache.has(key)) return matCache.get(key);

    const tex = getTex(teil.tex);
    let mat;
    if (teil.rolle === 'glas') {
      mat = new THREE.MeshPhysicalMaterial({
        map: tex,
        color: 0x161a20,
        transparent: true,
        opacity: 0.72,
        roughness: 0.08,
        metalness: 0.1,
        clearcoat: 1.0,
        clearcoatRoughness: 0.05,
        depthWrite: false,
      });
    } else if (teil.rolle === 'scheinwerferglas') {
      mat = new THREE.MeshPhysicalMaterial({
        map: tex,
        color: 0xdce4ee,
        transparent: true,
        opacity: 0.34,
        roughness: 0.05,
        metalness: 0.05,
        clearcoat: 1.0,
        depthWrite: false,
      });
    } else if (teil.tex === 'carbon.jpg') {
      mat = new THREE.MeshPhysicalMaterial({
        map: tex,
        roughness: 0.28,
        metalness: 0.25,
        clearcoat: 0.75,
        clearcoatRoughness: 0.15,
      });
    } else if (teil.name.includes('TYRE')) {
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        color: 0xd0d0d0,
        roughness: 0.86,
        metalness: 0.04,
      });
    } else if (teil.name.includes('RIM') || teil.name.includes('NUT')) {
      mat = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.26,
        metalness: 0.86,
      });
    } else {
      // Clearcoat racing livery paint!
      mat = new THREE.MeshPhysicalMaterial({
        map: tex,
        roughness: 0.3,
        metalness: 0.18,
        clearcoat: 0.9,
        clearcoatRoughness: 0.1,
      });
    }
    matCache.set(key, mat);
    return mat;
  };

  // Build body parts
  let bodyVertCount = 0;
  for (const teil of meta.teile) {
    if (teil.gruppe === 'rad') continue;
    const geo = buildPartGeometry(verts, indices, teil, false);
    const mesh = new THREE.Mesh(geo, getMaterial(teil));
    mesh.name = teil.name;
    mesh.castShadow = teil.rolle !== 'glas' && teil.rolle !== 'scheinwerferglas';
    mesh.receiveShadow = true;
    bodyGroup.add(mesh);
    bodyVertCount += teil.ecken;
  }

  // Build wheel template parts (left +x normal, right -x mirrored with flipped winding!)
  const radTeile = meta.teile.filter((t) => t.gruppe === 'rad');
  const buildWheelAssembly = (sideSign, tireInfo) => {
    const g = new THREE.Group();
    const mirror = sideSign < 0;
    for (const teil of radTeile) {
      const geo = buildPartGeometry(verts, indices, teil, mirror);
      const m = new THREE.Mesh(geo, getMaterial(teil));
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
    }
    g.scale.set(tireInfo.breite, tireInfo.radius * 2, tireInfo.radius * 2);
    return g;
  };

  const rf = d.reifen.vorn;
  const rr = d.reifen.hinten;

  // Front wheels: INDEPENDENT spinning wheels (minimal grip, do NOT steer in slotcar!)
  const frontLeftWheel = buildWheelAssembly(1, rf);
  frontLeftWheel.position.set(rf.spur * 0.5, rf.radius, d.vorderachse);
  scaledCar.add(frontLeftWheel);

  const frontRightWheel = buildWheelAssembly(-1, rf);
  frontRightWheel.position.set(-rf.spur * 0.5, rf.radius, d.vorderachse);
  scaledCar.add(frontRightWheel);

  // Rear wheels: ONE SOLID REAR AXLE connecting both hubs!
  const rearAxleGroup = new THREE.Group();
  rearAxleGroup.name = 'SolidRearAxle';
  rearAxleGroup.position.set(0, rr.radius, d.hinterachse);
  scaledCar.add(rearAxleGroup);

  const rearLeftWheel = buildWheelAssembly(1, rr);
  rearLeftWheel.position.set(rr.spur * 0.5, 0, 0);
  rearAxleGroup.add(rearLeftWheel);

  const rearRightWheel = buildWheelAssembly(-1, rr);
  rearRightWheel.position.set(-rr.spur * 0.5, 0, 0);
  rearAxleGroup.add(rearRightWheel);

  // Visible brushed steel solid rear axle shaft + spur gear crown!
  const steelMat = new THREE.MeshStandardMaterial({ color: 0xd0d6dc, metalness: 0.92, roughness: 0.22 });
  const absDarkMat = new THREE.MeshStandardMaterial({ color: 0x181b20, roughness: 0.72, metalness: 0.1 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xd9a441, metalness: 0.88, roughness: 0.32 });
  const magnetMat = new THREE.MeshStandardMaterial({ color: 0x7b8794, metalness: 0.95, roughness: 0.18, emissive: 0x102840, emissiveIntensity: 0.25 });

  const rearShaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.038, 0.038, rr.spur + 0.05, 16),
    steelMat
  );
  rearShaft.rotation.z = Math.PI * 0.5;
  rearAxleGroup.add(rearShaft);

  // White/cream nylon crown gear on the solid rear axle
  const crownGear = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.18, 0.08, 24),
    new THREE.MeshStandardMaterial({ color: 0xe6e0d4, roughness: 0.55, metalness: 0.05 })
  );
  crownGear.rotation.z = Math.PI * 0.5;
  crownGear.position.x = 0.2;
  rearAxleGroup.add(crownGear);

  // Authentic molded slotcar chassis pan & motor pod under the body
  const chassisGroup = new THREE.Group();
  chassisGroup.name = 'SlotcarChassis';
  const chassisPan = new THREE.Mesh(
    new THREE.BoxGeometry(1.15, 0.07, 3.65),
    absDarkMat
  );
  chassisPan.position.set(0, 0.1, -0.05);
  chassisGroup.add(chassisPan);

  const motorPod = new THREE.Mesh(
    new THREE.BoxGeometry(0.58, 0.28, 0.95),
    new THREE.MeshStandardMaterial({ color: 0x3b424c, metalness: 0.65, roughness: 0.35 })
  );
  motorPod.position.set(0, 0.25, d.hinterachse + 0.45);
  chassisGroup.add(motorPod);

  // Visible front independent stub axle mounts
  for (const sx of [-1, 1]) {
    const stub = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.36, 12), steelMat);
    stub.rotation.z = Math.PI * 0.5;
    stub.position.set(sx * (rf.spur * 0.5 - 0.16), rf.radius, d.vorderachse);
    chassisGroup.add(stub);
  }

  // Neodymium traction magnet under chassis (just ahead of rear axle)
  const magnetPlate = new THREE.Mesh(
    new THREE.BoxGeometry(0.75, 0.045, 0.28),
    magnetMat
  );
  magnetPlate.position.set(0, 0.055, d.hinterachse + 0.72);
  chassisGroup.add(magnetPlate);

  // Swiveling 3D Guide Blade (Leitkiel) with twin copper/brass contact braids!
  const guidePivot = new THREE.Group();
  guidePivot.name = 'GuideBladePivot';
  const baseGuideZ = d.vorderachse + 0.42; // ~1.645m in car scale (~51mm ahead of CG at 1:32)
  guidePivot.position.set(0, 0.05, baseGuideZ);

  const guidePost = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.14, 16), absDarkMat);
  guidePost.position.y = 0.02;
  guidePivot.add(guidePost);

  // Keel fin that dips DOWN inside the track slot (negative y!)
  const guideBlade = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.17, 0.46), absDarkMat);
  guideBlade.position.set(0, -0.095, -0.03);
  guidePivot.add(guideBlade);

  // Twin braided copper pickups flanking the guide blade (ride on the steel rails!)
  const braidGeo = new THREE.BoxGeometry(0.095, 0.014, 0.38);
  const braidL = new THREE.Mesh(braidGeo, brassMat);
  braidL.position.set(0.085, -0.032, -0.06);
  const braidR = new THREE.Mesh(braidGeo, brassMat);
  braidR.position.set(-0.085, -0.032, -0.06);
  guidePivot.add(braidL, braidR);

  chassisGroup.add(guidePivot);
  scaledCar.add(chassisGroup);

  // Soft grounded contact shadow underneath car
  const shadowTex = loadTex(loader, 'shadow.png', maxAniso, true);
  const shadowMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(d.breite * 1.18, d.laenge * 1.08),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    })
  );
  shadowMesh.rotation.x = -Math.PI * 0.5;
  shadowMesh.position.y = 0.008;
  scaledCar.add(shadowMesh);

  // Subtle headlight glow sprites (front)
  const frontLightPositions = meta.lichter?.front || [];
  const headGlows = [];
  for (const [lx, ly, lz, lr] of frontLightPositions.slice(0, 2)) {
    const glow = new THREE.Mesh(
      new THREE.SphereGeometry(lr * 0.52, 12, 12),
      new THREE.MeshBasicMaterial({ color: 0xfff6dc, transparent: true, opacity: 0.55 })
    );
    glow.position.set(lx, ly + groundClearance, lz + 0.03);
    scaledCar.add(glow);
    headGlows.push(glow);
  }

  return {
    root,
    bodyGroup,
    chassisGroup,
    guidePivot,
    magnetPlate,
    frontLeftWheel,
    frontRightWheel,
    rearAxleGroup,
    rearLeftWheel,
    rearRightWheel,
    brakeLightMat,
    headlightMat,
    stats: {
      scale: s,
      scaleDenom,
      bodyVertCount,
      wheelbaseM: d.radstand * s,
      lengthM: d.laenge * s,
      widthM: d.breite * s,
      heightM: d.hoehe * s,
      frontAxleZM: d.vorderachse * s,
      rearAxleZM: d.hinterachse * s,
      baseGuideZM: baseGuideZ * s,
      wheelRadiusFM: rf.radius * s,
      wheelRadiusRM: rr.radius * s,
      hoodOffsetM: { forward: (meta.haube?.vor ?? 0.8) * s, height: ((meta.haube?.hoch ?? 0.86) + groundClearance) * s },
    },
    setGuideOffset(offsetMm) {
      // Shift guide blade fore/aft relative to front axle (scaled back into model meters)
      const deltaModelM = (offsetMm * 0.001) / s;
      guidePivot.position.z = baseGuideZ + deltaModelM;
    },
    setMagnetVisual(pct) {
      const k = Math.max(0.2, Math.min(1.4, 0.25 + (pct / 100) * 1.05));
      magnetPlate.scale.set(k, 1, k);
      magnetMat.emissiveIntensity = (pct / 100) * 0.7;
    },
    setBraking(isBraking) {
      brakeLightMat.emissiveIntensity = isBraking ? 3.2 : 0.65;
    },
  };
}
