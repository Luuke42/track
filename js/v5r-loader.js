// Vulture V5.R 3D Model Loader + Authentic Slotcar Undercarriage (Guide Blade, Solid Rear Axle, Free Front Wheels)
// Model source: Speed Dreams (data/cars/models/v5r_dl) via luuke42/omegasim, Free Art License 1.3.
// Includes procedural multi-layer beveled GT fallback car if external assets cannot be fetched.
import * as THREE from '../lib/three.module.min.js';

const BASE_PATH = new URL('../assets/cars/v5r/', import.meta.url).href;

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
function buildFallbackGTCar(scaleDenom = 32) {
  const s = 1 / scaleDenom;
  const root = new THREE.Group();
  root.name = 'FallbackGT_Slotcar';

  const scaledCar = new THREE.Group();
  scaledCar.scale.set(s, s, s);
  root.add(scaledCar);

  const lengthM = 4.643;
  const widthM = 1.999;
  const frontZ = 1.225;
  const rearZ = -1.416;
  const wheelRF = 0.3278;
  const wheelRR = 0.3433;
  const trackF = 1.6;
  const trackR = 1.56;
  const baseGuideZ = frontZ + 0.42;

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: 0x162b5c, roughness: 0.24, metalness: 0.28, clearcoat: 0.95, clearcoatRoughness: 0.08,
  });
  const stripeMat = new THREE.MeshPhysicalMaterial({
    color: 0xf1f5f9, roughness: 0.28, metalness: 0.1, clearcoat: 0.9,
  });
  const accentMat = new THREE.MeshPhysicalMaterial({
    color: 0xd93838, roughness: 0.26, metalness: 0.15, clearcoat: 0.9,
  });
  const carbonMat = new THREE.MeshPhysicalMaterial({
    color: 0x191d24, roughness: 0.32, metalness: 0.25, clearcoat: 0.7,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0f172a, roughness: 0.08, metalness: 0.15, clearcoat: 1.0, transparent: true, opacity: 0.84,
  });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x1b1e23, roughness: 0.88, metalness: 0.04 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xc8d0da, roughness: 0.24, metalness: 0.88 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0xd0d6dc, metalness: 0.92, roughness: 0.22 });
  const absDarkMat = new THREE.MeshStandardMaterial({ color: 0x181b20, roughness: 0.72, metalness: 0.1 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xd9a441, metalness: 0.88, roughness: 0.32 });
  const magnetMat = new THREE.MeshStandardMaterial({ color: 0x7b8794, metalness: 0.95, roughness: 0.18, emissive: 0x102840, emissiveIntensity: 0.25 });
  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626, emissive: new THREE.Color(0xff1a12), emissiveIntensity: 0.65, roughness: 0.22,
  });
  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xfff8eb, emissive: new THREE.Color(0xfff4d6), emissiveIntensity: 1.4, roughness: 0.18,
  });

  // Sculpted beveled GT side silhouette extruded across body width
  const bodyGroup = new THREE.Group();
  bodyGroup.name = 'BodyGroup';
  const prof = new THREE.Shape();
  prof.moveTo(-2.18, 0.22);
  prof.lineTo(2.12, 0.18);
  prof.quadraticCurveTo(2.30, 0.26, 2.26, 0.44);
  prof.quadraticCurveTo(2.05, 0.68, 1.35, 0.74);
  prof.lineTo(0.82, 0.80);
  prof.quadraticCurveTo(0.32, 1.18, -0.35, 1.18);
  prof.quadraticCurveTo(-1.05, 1.12, -1.62, 0.86);
  prof.lineTo(-2.16, 0.84);
  prof.quadraticCurveTo(-2.28, 0.64, -2.24, 0.28);
  prof.closePath();
  const bodyGeo = new THREE.ExtrudeGeometry(prof, {
    depth: 1.66, bevelEnabled: true, bevelThickness: 0.14, bevelSize: 0.08, bevelSegments: 5, curveSegments: 16,
  });
  bodyGeo.rotateY(-Math.PI * 0.5);
  bodyGeo.translate(0.83, 0, 0);
  const bodyMesh = new THREE.Mesh(bodyGeo, paintMat);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  bodyGroup.add(bodyMesh);

  // Center white + red racing stripes hugging hood, roof & rear deck
  const roofStripe = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.025, 1.56), stripeMat);
  roofStripe.position.set(0, 1.26, -0.18);
  const roofTrim = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.029, 1.58), accentMat);
  roofTrim.position.set(0, 1.262, -0.18);
  const hoodStripe = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.025, 1.05), stripeMat);
  hoodStripe.position.set(0, 0.81, 1.48);
  hoodStripe.rotation.x = 0.14;
  const deckStripe = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.025, 0.88), stripeMat);
  deckStripe.position.set(0, 0.97, -1.78);
  deckStripe.rotation.x = -0.1;
  bodyGroup.add(roofStripe, roofTrim, hoodStripe, deckStripe);

  // Tinted cockpit canopy + carbon splitter + diffuser + twin-pylon GT rear wing
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.76, 24, 16), glassMat);
  canopy.scale.set(0.95, 0.44, 1.5);
  canopy.position.set(0, 0.95, -0.14);
  bodyGroup.add(canopy);

  const splitter = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.06, 0.48), carbonMat);
  splitter.position.set(0, 0.13, 2.08);
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.16, 0.36), carbonMat);
  diffuser.position.set(0, 0.22, -2.2);
  bodyGroup.add(splitter, diffuser);
  for (const fx of [-0.55, -0.18, 0.18, 0.55]) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.18, 0.36), carbonMat);
    fin.position.set(fx, 0.18, -2.22);
    bodyGroup.add(fin);
  }
  const wingBlade = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.055, 0.38), carbonMat);
  wingBlade.position.set(0, 1.16, -2.12);
  wingBlade.rotation.x = 0.12;
  wingBlade.castShadow = true;
  bodyGroup.add(wingBlade);
  for (const sx of [-0.62, 0.62]) {
    const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.36, 0.22), carbonMat);
    pylon.position.set(sx, 0.98, -2.08);
    bodyGroup.add(pylon);
  }
  for (const sx of [-0.94, 0.94]) {
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.24, 0.46), accentMat);
    plate.position.set(sx, 1.14, -2.12);
    bodyGroup.add(plate);
  }
  // Twin round headlights & taillights flush outside rear bevel
  for (const sx of [-0.68, 0.68]) {
    const hl = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.06, 24), headlightMat);
    hl.rotation.x = Math.PI * 0.5;
    hl.position.set(sx, 0.52, 2.34);
    bodyGroup.add(hl);
  }
  for (const sx of [-0.64, -0.36, 0.36, 0.64]) {
    const tl = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.06, 24), brakeLightMat);
    tl.rotation.x = Math.PI * 0.5;
    tl.position.set(sx, 0.62, -2.35);
    bodyGroup.add(tl);
  }
  scaledCar.add(bodyGroup);

  // 24-segment detailed wheels & rims
  const makeWheel = (radius, width) => {
    const wg = new THREE.Group();
    const tire = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, width, 24), tireMat);
    tire.rotation.z = Math.PI * 0.5;
    tire.castShadow = true;
    tire.receiveShadow = true;
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.66, radius * 0.66, width + 0.015, 24), rimMat);
    rim.rotation.z = Math.PI * 0.5;
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.22, radius * 0.22, width + 0.035, 16), accentMat);
    hub.rotation.z = Math.PI * 0.5;
    wg.add(tire, rim, hub);
    return wg;
  };

  const frontLeftWheel = makeWheel(wheelRF, 0.3);
  frontLeftWheel.position.set(trackF * 0.5, wheelRF, frontZ);
  const frontRightWheel = makeWheel(wheelRF, 0.3);
  frontRightWheel.position.set(-trackF * 0.5, wheelRF, frontZ);
  scaledCar.add(frontLeftWheel, frontRightWheel);

  const rearAxleGroup = new THREE.Group();
  rearAxleGroup.name = 'SolidRearAxle';
  rearAxleGroup.position.set(0, wheelRR, rearZ);
  const rearLeftWheel = makeWheel(wheelRR, 0.34);
  rearLeftWheel.position.set(trackR * 0.5, 0, 0);
  const rearRightWheel = makeWheel(wheelRR, 0.34);
  rearRightWheel.position.set(-trackR * 0.5, 0, 0);
  const rearShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, trackR + 0.05, 24), steelMat);
  rearShaft.rotation.z = Math.PI * 0.5;
  const crownGear = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.08, 24), new THREE.MeshStandardMaterial({ color: 0xe6e0d4, roughness: 0.55 }));
  crownGear.rotation.z = Math.PI * 0.5;
  crownGear.position.x = 0.2;
  rearAxleGroup.add(rearLeftWheel, rearRightWheel, rearShaft, crownGear);
  scaledCar.add(rearAxleGroup);

  const chassisGroup = new THREE.Group();
  chassisGroup.name = 'SlotcarChassis';
  const chassisPan = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.07, 3.65), absDarkMat);
  chassisPan.position.set(0, 0.1, -0.05);
  const magnetPlate = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.045, 0.28), magnetMat);
  magnetPlate.position.set(0, 0.055, rearZ + 0.72);
  chassisGroup.add(chassisPan, magnetPlate);

  const guidePivot = new THREE.Group();
  guidePivot.name = 'GuideBladePivot';
  guidePivot.position.set(0, 0.05, baseGuideZ);
  const guidePost = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.14, 24), absDarkMat);
  guidePost.position.y = 0.02;
  const guideBlade = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.17, 0.46), absDarkMat);
  guideBlade.position.set(0, -0.095, -0.03);
  const braidGeo = new THREE.BoxGeometry(0.095, 0.014, 0.38);
  const braidL = new THREE.Mesh(braidGeo, brassMat);
  braidL.position.set(0.085, -0.032, -0.06);
  const braidR = new THREE.Mesh(braidGeo, brassMat);
  braidR.position.set(-0.085, -0.032, -0.06);
  guidePivot.add(guidePost, guideBlade, braidL, braidR);
  chassisGroup.add(guidePivot);
  scaledCar.add(chassisGroup);

  const shadowMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(widthM * 1.16, lengthM * 1.06),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.36, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })
  );
  shadowMesh.rotation.x = -Math.PI * 0.5;
  shadowMesh.position.y = 0.008;
  scaledCar.add(shadowMesh);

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
    isProceduralFallback: true,
    stats: {
      scale: s,
      scaleDenom,
      bodyVertCount: 0,
      wheelbaseM: (frontZ - rearZ) * s,
      lengthM: lengthM * s,
      widthM: widthM * s,
      heightM: 1.25 * s,
      frontAxleZM: frontZ * s,
      rearAxleZM: rearZ * s,
      baseGuideZM: baseGuideZ * s,
      wheelRadiusFM: wheelRF * s,
      wheelRadiusRM: wheelRR * s,
      hoodOffsetM: { forward: 0.8 * s, height: 0.92 * s },
    },
    setGuideOffset(offsetMm) {
      guidePivot.position.z = baseGuideZ + (offsetMm * 0.001) / s;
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

export async function createV5RSlotcar(renderer, scaleDenom = 32) {
  let assets;
  try {
    assets = await fetchV5RAssets();
  } catch (err) {
    console.warn('Vulture V5.R assets unavailable, using procedural GT fallback slotcar:', err);
    return buildFallbackGTCar(scaleDenom);
  }
  const { meta, verts, indices } = assets;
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
