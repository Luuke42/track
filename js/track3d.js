// Film-Reference Procedural 3D Slotcar Track & Room Builder for SlotTrack v0.1.0
// Modeled directly after real SCX reference photos:
// - Pebbled stippled molded plastic deck (albedo + normal + roughness PBR maps)
// - Physically recessed 3D slot channels with raised brushed-steel conductor rails
// - Transverse track piece joints & connector tabs
// - Pebbled burgundy/grey outer & inner borders (Randstreifen) with 3D raised red/white curb blocks
// - 3D tapered triangular entry/exit ramp wedges at border transitions
// - 3D hollow double-ribbed clip-on guardrails (Leitplanken) with mounting posts
// - 3D red power base box with molded cable leads, checkered start/finish line, lane numbers
// - 3D bridge support piers & warm oak laminate room floor + obstacle blocks
import * as THREE from '../lib/three.module.min.js';

// Simple deterministic pseudo-random generator for clean PBR textures
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function createPebbledPlasticMaps(baseHex, grainStrength = 0.22, seed = 42, repeatScale = 1, maxAniso = 4) {
  const size = 256;
  const rand = mulberry32(seed);
  const [br, bg, bb] = hexToRgb(baseHex);

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size; albedoCanvas.height = size;
  const aCtx = albedoCanvas.getContext('2d');
  const aImg = aCtx.createImageData(size, size);

  const height = new Float32Array(size * size);
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size; roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d');
  const rImg = rCtx.createImageData(size, size);

  // Fine molded plastic pebble noise (two octaves for realistic stippled grain matching SCX Photo 4)
  const low = new Float32Array(64 * 64);
  for (let i = 0; i < low.length; i++) low[i] = rand();

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      const nFine = rand();
      const lx = Math.floor(x / 4);
      const ly = Math.floor(y / 4);
      const nCoarse = low[ly * 64 + lx];
      const pebble = nFine * 0.65 + nCoarse * 0.35;
      height[idx] = pebble;

      const shade = 1 + (pebble - 0.5) * grainStrength * 1.45;
      // Subtle molded plastic scuffing speckles
      const speck = rand() > 0.992 ? 1.16 : 1.0;
      const o = idx * 4;
      aImg.data[o] = Math.min(255, Math.max(0, Math.round(br * shade * speck)));
      aImg.data[o + 1] = Math.min(255, Math.max(0, Math.round(bg * shade * speck)));
      aImg.data[o + 2] = Math.min(255, Math.max(0, Math.round(bb * shade * speck)));
      aImg.data[o + 3] = 255;

      const rVal = Math.min(255, Math.max(105, Math.round(170 + (0.5 - pebble) * 70)));
      rImg.data[o] = rVal;
      rImg.data[o + 1] = rVal;
      rImg.data[o + 2] = rVal;
      rImg.data[o + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Derive tangent-space normal map from pebble heightfield
  const normCanvas = document.createElement('canvas');
  normCanvas.width = size; normCanvas.height = size;
  const nCtx = normCanvas.getContext('2d');
  const nImg = nCtx.createImageData(size, size);
  const strength = 2.6;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const hL = height[y * size + ((x - 1 + size) % size)];
      const hR = height[y * size + ((x + 1) % size)];
      const hD = height[((y - 1 + size) % size) * size + x];
      const hU = height[((y + 1) % size) * size + x];
      const dx = (hL - hR) * strength;
      const dy = (hD - hU) * strength;
      const dz = 1.0;
      const inv = 1 / Math.hypot(dx, dy, dz);
      const o = (y * size + x) * 4;
      nImg.data[o] = Math.round((dx * inv * 0.5 + 0.5) * 255);
      nImg.data[o + 1] = Math.round((dy * inv * 0.5 + 0.5) * 255);
      nImg.data[o + 2] = Math.round((dz * inv * 0.5 + 0.5) * 255);
      nImg.data[o + 3] = 255;
    }
  }
  nCtx.putImageData(nImg, 0, 0);

  const wrap = (cv, isColor) => {
    const tx = new THREE.CanvasTexture(cv);
    tx.wrapS = THREE.RepeatWrapping;
    tx.wrapT = THREE.RepeatWrapping;
    tx.repeat.set(repeatScale, repeatScale);
    tx.anisotropy = Math.min(8, maxAniso);
    if (isColor) tx.colorSpace = THREE.SRGBColorSpace;
    return tx;
  };

  return {
    map: wrap(albedoCanvas, true),
    normalMap: wrap(normCanvas, false),
    roughnessMap: wrap(roughCanvas, false),
  };
}

function createFloorTextures(mode, maxAniso = 4) {
  const size = 512;
  const cv = document.createElement('canvas');
  cv.width = size; cv.height = size;
  const ctx = cv.getContext('2d');
  const rand = mulberry32(101);

  if (mode === 'table') {
    ctx.fillStyle = '#214e35';
    ctx.fillRect(0, 0, size, size);
    const img = ctx.getImageData(0, 0, size, size);
    for (let i = 0; i < img.data.length; i += 4) {
      const n = (rand() - 0.5) * 20;
      img.data[i] = Math.max(0, Math.min(255, img.data[i] + n));
      img.data[i + 1] = Math.max(0, Math.min(255, img.data[i + 1] + n));
      img.data[i + 2] = Math.max(0, Math.min(255, img.data[i + 2] + n));
    }
    ctx.putImageData(img, 0, 0);
  } else if (mode === 'studio') {
    ctx.fillStyle = '#1b2028';
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 2;
    for (let p = 0; p <= size; p += 64) {
      ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, size); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(size, p); ctx.stroke();
    }
  } else {
    // Warm Oak Laminate Planks matching the user's SCX reference photos 0-3!
    const plankCount = 8;
    const plankH = size / plankCount;
    for (let p = 0; p < plankCount; p++) {
      const y0 = p * plankH;
      const tone = 0.88 + rand() * 0.24;
      const r = Math.round(168 * tone);
      const g = Math.round(134 * tone);
      const b = Math.round(98 * tone);
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(0, y0, size, plankH);

      // Subtle wood grain fibers
      for (let gy = 0; gy < plankH; gy += 2) {
        const alpha = 0.03 + rand() * 0.08;
        ctx.fillStyle = rand() > 0.5 ? `rgba(92,62,34,${alpha})` : `rgba(218,186,144,${alpha * 0.8})`;
        ctx.fillRect(0, y0 + gy, size, 1.5);
      }

      // Plank stagger joint
      const jointX = ((p * 173 + 90) % size);
      ctx.fillStyle = 'rgba(72,48,26,0.5)';
      ctx.fillRect(jointX, y0, 2, plankH);
      ctx.fillRect(0, y0, size, 1.5);

      // Subtle wood knot
      if (rand() > 0.55) {
        const kx = rand() * size;
        const ky = y0 + plankH * (0.25 + rand() * 0.5);
        ctx.fillStyle = 'rgba(84,54,28,0.22)';
        ctx.beginPath();
        ctx.ellipse(kx, ky, 9, 3.5, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  const tx = new THREE.CanvasTexture(cv);
  tx.wrapS = THREE.RepeatWrapping;
  tx.wrapT = THREE.RepeatWrapping;
  tx.anisotropy = Math.min(8, maxAniso);
  tx.colorSpace = THREE.SRGBColorSpace;
  return tx;
}

function createCheckeredTex() {
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 64;
  const ctx = cv.getContext('2d');
  const cols = 16;
  const rows = 4;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#f4f6f8' : '#17191c';
      ctx.fillRect((c * 256) / cols, (r * 64) / rows, 256 / cols, 64 / rows);
    }
  }
  const tx = new THREE.CanvasTexture(cv);
  tx.colorSpace = THREE.SRGBColorSpace;
  return tx;
}

// Helper to append a CCW quad (v0=left-back, v1=right-back, v2=right-front, v3=left-front)
// Verified: (v1 - v0) x (v2 - v0) = Right x Forward = +Y UP!
class MeshBuilder {
  constructor() {
    this.pos = [];
    this.nrm = [];
    this.uv = [];
    this.idx = [];
  }
  addQuad(a, b, c, d, n, u0, v0, u1, v1) {
    const base = this.pos.length / 3;
    this.pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], d[0], d[1], d[2]);
    this.nrm.push(n[0], n[1], n[2], n[0], n[1], n[2], n[0], n[1], n[2], n[0], n[1], n[2]);
    this.uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  addTri(a, b, c, n) {
    const base = this.pos.length / 3;
    this.pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    this.nrm.push(n[0], n[1], n[2], n[0], n[1], n[2], n[0], n[1], n[2]);
    this.uv.push(0, 0, 1, 0, 0.5, 1);
    this.idx.push(base, base + 1, base + 2);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

// Compute 3D world point (meters, Y-up) from sample + lateral offset `r` (mm, +right) + vertical offset `h` (mm, +up)
function samplePt3D(s, latMm, upMm = 0) {
  const sinB = Math.sin(s.bankRad || 0);
  const cosB = Math.cos(s.bankRad || 0);
  const wx = (s.x + s.rnx * latMm * cosB) * 0.001;
  const wz = (s.y + s.rny * latMm * cosB) * 0.001;
  const wy = (s.z - latMm * sinB + upMm) * 0.001;
  return [wx, wy, wz];
}

/**
 * Build complete film-reference 3D track group & room environment in meters (Y-up).
 */
export function buildTrack3D(geom, room, renderer, floorMode = 'laminate') {
  const root = new THREE.Group();
  root.name = 'SlotTrack3DWorld';
  const sys = geom.sys;
  const theme = sys.theme;
  const maxAniso = renderer ? renderer.capabilities.getMaxAnisotropy() : 4;

  // Materials
  const deckMaps = createPebbledPlasticMaps(theme.deckColor, theme.deckGrain, 42, 1.0, maxAniso);
  const deckMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: deckMaps.map,
    normalMap: deckMaps.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: deckMaps.roughnessMap,
    roughness: 0.78,
    metalness: 0.06,
  });

  const borderMaps = createPebbledPlasticMaps(theme.borderColor, theme.deckGrain * 1.15, 77, 1.0, maxAniso);
  const borderMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: borderMaps.map,
    normalMap: borderMaps.normalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughnessMap: borderMaps.roughnessMap,
    roughness: 0.74,
    metalness: 0.05,
  });

  const sideMat = new THREE.MeshStandardMaterial({ color: 0x262a2e, roughness: 0.82, metalness: 0.08 });
  const slotBottomMat = new THREE.MeshStandardMaterial({ color: 0x090b0e, roughness: 0.95, metalness: 0.05 });
  const railMetalMat = new THREE.MeshStandardMaterial({ color: theme.railColor, metalness: 0.9, roughness: 0.24 });
  const curbRedMat = new THREE.MeshStandardMaterial({ color: theme.curbRed, roughness: 0.45, metalness: 0.05 });
  const curbWhiteMat = new THREE.MeshStandardMaterial({ color: theme.curbWhite, roughness: 0.48, metalness: 0.03 });
  const guardrailMat = new THREE.MeshStandardMaterial({ color: theme.guardrailColor, roughness: 0.42, metalness: 0.14 });
  const guardrailGrooveMat = new THREE.MeshStandardMaterial({ color: 0x52575e, roughness: 0.65, metalness: 0.08 });
  const powerBoxMat = new THREE.MeshStandardMaterial({ color: theme.powerBoxColor, roughness: 0.35, metalness: 0.08 });
  const pierMat = new THREE.MeshStandardMaterial({ color: 0x2c323b, roughness: 0.65, metalness: 0.12 });
  const jointClipMat = new THREE.MeshStandardMaterial({ color: 0x8b1e24, roughness: 0.45, metalness: 0.2 });

  const deckT = sys.deckThicknessMm; // mm (e.g. 8)
  const slotW = sys.slotWidthMm;     // mm (e.g. 3.0)
  const slotD = sys.slotDepthMm;     // mm (e.g. 4.5)
  const railW = 2.6;                 // metallic conductor strip width beside each slot
  const railUp = 0.45;               // flush-proud brushed steel strip height above deck

  const mbDeck = new MeshBuilder();
  const mbSide = new MeshBuilder();
  const mbSlot = new MeshBuilder();
  const mbRail = new MeshBuilder();
  const mbBorder = new MeshBuilder();
  const mbCurbR = new MeshBuilder();
  const mbCurbW = new MeshBuilder();
  const mbGuard = new MeshBuilder();
  const mbGuardGroove = new MeshBuilder();
  const mbSwitch = new MeshBuilder();

  // Offset arrays defining flat top ribbons between recessed slots!
  const hw = geom.halfWidthMm;
  const slotCenters = [];
  for (let k = 0; k < geom.laneCount; k++) {
    slotCenters.push((k - (geom.laneCount - 1) * 0.5) * sys.laneSpacingMm);
  }
  const deckBands = [];
  let cursor = -hw;
  for (const sc of slotCenters) {
    const lEdge = sc - slotW * 0.5;
    const rEdge = sc + slotW * 0.5;
    if (lEdge > cursor) deckBands.push([cursor, lEdge]);
    cursor = rEdge;
  }
  if (hw > cursor) deckBands.push([cursor, hw]);

  // Helper to emit a hollow double-ribbed clip-on guardrail matching real SCX Photo 4!
  const emitGuardrail = (s0, s1, edgeLatMm, sideSign, u0, u1) => {
    const thick = 6.2;
    const hBase = 1.0;
    const hMid = 13.5;
    const hTop = 26.5;
    const iOff = edgeLatMm + sideSign * 1.0;
    const rOff = edgeLatMm + sideSign * 3.0; // recessed center groove
    const oOff = edgeLatMm + sideSign * (1.0 + thick);

    const aIL = samplePt3D(s0, iOff, hBase);
    const bIL = samplePt3D(s1, iOff, hBase);
    const aIT = samplePt3D(s0, iOff, hTop);
    const bIT = samplePt3D(s1, iOff, hTop);
    const aOL = samplePt3D(s0, oOff, hBase);
    const bOL = samplePt3D(s1, oOff, hBase);
    const aOT = samplePt3D(s0, oOff, hTop);
    const bOT = samplePt3D(s1, oOff, hTop);

    // Lower & upper overhanging ribs facing the track + recessed middle shadow groove
    const aIM1 = samplePt3D(s0, iOff, hMid - 3.5);
    const bIM1 = samplePt3D(s1, iOff, hMid - 3.5);
    const aIM2 = samplePt3D(s0, iOff, hMid + 3.5);
    const bIM2 = samplePt3D(s1, iOff, hMid + 3.5);
    const aRM1 = samplePt3D(s0, rOff, hMid - 3.5);
    const bRM1 = samplePt3D(s1, rOff, hMid - 3.5);
    const aRM2 = samplePt3D(s0, rOff, hMid + 3.5);
    const bRM2 = samplePt3D(s1, rOff, hMid + 3.5);

    if (sideSign > 0) {
      mbGuard.addQuad(aIL, aIM1, bIM1, bIL, [0, 0, -1], u0, 0, u1, 0.4);
      mbGuard.addQuad(aIM2, aIT, bIT, bIM2, [0, 0, -1], u0, 0.6, u1, 1);
      mbGuardGroove.addQuad(aRM1, aRM2, bRM2, bRM1, [0, 0, -1], u0, 0, u1, 0.25);
      mbGuard.addQuad(aIM1, aRM1, bRM1, bIM1, [0, 1, 0], u0, 0, u1, 0.1);
      mbGuard.addQuad(aRM2, aIM2, bIM2, bRM2, [0, -1, 0], u0, 0, u1, 0.1);
      mbGuard.addQuad(bOL, bOT, aOT, aOL, [0, 0, 1], u0, 0, u1, 1);
      // Hollow recessed top lip channel
      mbGuard.addQuad(aIT, aOT, bOT, bIT, [0, 1, 0], u0, 0, u1, 1);
      // Vertical divider rib at segment start
      mbGuard.addQuad(aIL, aOL, aOT, aIT, [-1, 0, 0], 0, 0, 0.2, 1);
    } else {
      mbGuard.addQuad(bIL, bIM1, aIM1, aIL, [0, 0, 1], u0, 0, u1, 0.4);
      mbGuard.addQuad(bIM2, bIT, aIT, aIM2, [0, 0, 1], u0, 0.6, u1, 1);
      mbGuardGroove.addQuad(bRM1, bRM2, aRM2, aRM1, [0, 0, 1], u0, 0, u1, 0.25);
      mbGuard.addQuad(bIM1, bRM1, aRM1, aIM1, [0, 1, 0], u0, 0, u1, 0.1);
      mbGuard.addQuad(bRM2, bIM2, aIM2, aRM2, [0, -1, 0], u0, 0, u1, 0.1);
      mbGuard.addQuad(aOL, aOT, bOT, bOL, [0, 0, -1], u0, 0, u1, 1);
      mbGuard.addQuad(aOT, aIT, bIT, bOT, [0, 1, 0], u0, 0, u1, 1);
      mbGuard.addQuad(bIL, bOL, bOT, bIT, [1, 0, 0], 0, 0, 0.2, 1);
    }

    // Solid dark molded inner support clip post every segment
    const postW = 0.0022;
    const pMid = samplePt3D(s0, edgeLatMm + sideSign * (1.0 + thick * 0.5), hTop * 0.5);
    const postBar = new THREE.BoxGeometry(postW, (hTop - hBase) * 0.001, thick * 0.001);
    const pm = new THREE.Mesh(postBar, guardrailMat);
    pm.position.set(pMid[0], pMid[1], pMid[2]);
    pm.rotation.y = (-s0.headingDeg * Math.PI) / 180;
    pm.castShadow = true;
    jointGroups.add(pm);
  };

  // Emit tapered triangular border entry/exit ramp (exact match to SCX Photos 1, 2, 4!)
  const emitTaperRamp = (sample, sideSign, bw, dirSign) => {
    const rampLen = Math.min(130, bw * 2.2);
    const tx = sample.tx * dirSign;
    const ty = sample.ty * dirSign;
    const makePt = (lat, fwd, up) => [
      (sample.x + sample.rnx * lat + tx * fwd) * 0.001,
      (sample.z + up) * 0.001,
      (sample.y + sample.rny * lat + ty * fwd) * 0.001,
    ];
    const latIn = sideSign * hw;
    const latOut = sideSign * (hw + bw);
    const latMid = sideSign * (hw + bw * 0.25);

    const a = makePt(latIn, 0, -0.2);
    const b = makePt(latOut, 0, -0.2);
    const c = makePt(latMid, rampLen * 0.72, -0.2);
    const d = makePt(latIn, rampLen, -0.2);
    const aB = makePt(latIn, 0, -deckT);
    const bB = makePt(latOut, 0, -deckT);
    const cB = makePt(latMid, rampLen * 0.72, -deckT);
    const dB = makePt(latIn, rampLen, -deckT);

    // Top wedge surface (flip winding based on sideSign * dirSign) with isotropic meter UVs
    const uvScale = 0.01;
    const flip = (sideSign * dirSign) < 0;
    if (!flip) {
      mbBorder.addQuad(a, b, c, d, [0, 1, 0], 0, 0, bw * uvScale, rampLen * uvScale * 0.6);
      mbSide.addQuad(b, bB, cB, c, [1, 0, 0], 0, 0, 1, 0.2);
      mbSide.addQuad(c, cB, dB, d, [1, 0, 0], 0, 0, 1, 0.2);
    } else {
      mbBorder.addQuad(d, c, b, a, [0, 1, 0], 0, 0, bw * uvScale, rampLen * uvScale * 0.6);
      mbSide.addQuad(c, cB, bB, b, [1, 0, 0], 0, 0, 1, 0.2);
      mbSide.addQuad(d, dB, cB, c, [1, 0, 0], 0, 0, 1, 0.2);
    }
  };

  // Track joint markers & piers
  const jointGroups = new THREE.Group();
  const pierGroup = new THREE.Group();
  const checkerGroup = new THREE.Group();
  const powerBoxGroup = new THREE.Group();

  let distAccumM = 0;

  for (const pp of geom.placedPieces) {
    const s = pp.samples;
    if (s.length < 2) continue;

    // 1. Track piece deck ribbons + recessed slots + steel rails + side walls + bottom
    for (let i = 0; i < s.length - 1; i++) {
      const a = s[i];
      const b = s[i + 1];
      const segM = Math.hypot(b.x - a.x, b.y - a.y) * 0.001;
      const TEX_M = 8.5; // isotropic real-world UV scale (fine stippled plastic pebbles!)
      const v0 = distAccumM * TEX_M;
      const v1 = (distAccumM + segM) * TEX_M;
      distAccumM += segM;

      // Top deck bands (between slot cuts -> genuine recessed 3D slot channels!)
      for (const [latL, latR] of deckBands) {
        const u0 = (latL + hw) * 0.001 * TEX_M;
        const u1 = (latR + hw) * 0.001 * TEX_M;
        mbDeck.addQuad(
          samplePt3D(a, latL, 0),
          samplePt3D(a, latR, 0),
          samplePt3D(b, latR, 0),
          samplePt3D(b, latL, 0),
          [0, 1, 0],
          u0, v0, u1, v1
        );
      }

      // Recessed 3D slot channels + dual brushed steel conductor rails!
      for (const sc of slotCenters) {
        const slL = sc - slotW * 0.5;
        const slR = sc + slotW * 0.5;
        // Slot floor
        mbSlot.addQuad(
          samplePt3D(a, slL, -slotD),
          samplePt3D(a, slR, -slotD),
          samplePt3D(b, slR, -slotD),
          samplePt3D(b, slL, -slotD),
          [0, 1, 0],
          0, v0, 1, v1
        );
        // Slot vertical side walls
        mbSlot.addQuad(
          samplePt3D(a, slL, 0),
          samplePt3D(a, slL, -slotD),
          samplePt3D(b, slL, -slotD),
          samplePt3D(b, slL, 0),
          [1, 0, 0],
          0, v0, 1, v1
        );
        mbSlot.addQuad(
          samplePt3D(a, slR, -slotD),
          samplePt3D(a, slR, 0),
          samplePt3D(b, slR, 0),
          samplePt3D(b, slR, -slotD),
          [-1, 0, 0],
          0, v0, 1, v1
        );

        // Raised brushed-steel conductor rails flanking every slot!
        mbRail.addQuad(
          samplePt3D(a, slL - railW, railUp),
          samplePt3D(a, slL, railUp),
          samplePt3D(b, slL, railUp),
          samplePt3D(b, slL - railW, railUp),
          [0, 1, 0],
          0, v0, 1, v1
        );
        mbRail.addQuad(
          samplePt3D(a, slR, railUp),
          samplePt3D(a, slR + railW, railUp),
          samplePt3D(b, slR + railW, railUp),
          samplePt3D(b, slR, railUp),
          [0, 1, 0],
          0, v0, 1, v1
        );
      }

      // Deck side skirts (left & right outer edges of molded track slab)
      mbSide.addQuad(
        samplePt3D(a, -hw, -deckT),
        samplePt3D(a, -hw, 0),
        samplePt3D(b, -hw, 0),
        samplePt3D(b, -hw, -deckT),
        [-1, 0, 0], 0, v0, 1, v1
      );
      mbSide.addQuad(
        samplePt3D(a, hw, 0),
        samplePt3D(a, hw, -deckT),
        samplePt3D(b, hw, -deckT),
        samplePt3D(b, hw, 0),
        [1, 0, 0], 0, v0, 1, v1
      );

      // Deck underside (visible when looking under bridges!)
      mbSide.addQuad(
        samplePt3D(a, hw, -deckT),
        samplePt3D(a, -hw, -deckT),
        samplePt3D(b, -hw, -deckT),
        samplePt3D(b, hw, -deckT),
        [0, -1, 0], 0, v0, 1, v1
      );

      // Borders (Randstreifen) with 3D raised alternating red/white curb blocks!
      const emitBorder = (sideSign) => {
        const bw = geom.borderWidthMm;
        const curbW = Math.min(18, bw * 0.34);
        const curbH = 1.6;
        const latIn = sideSign * hw;
        const latCurb = sideSign * (hw + curbW);
        const latOut = sideSign * (hw + bw);
        const l0 = Math.min(latCurb, latOut);
        const l1 = Math.max(latCurb, latOut);
        const c0 = Math.min(latIn, latCurb);
        const c1 = Math.max(latIn, latCurb);

        // Pebbled burgundy/grey drift apron (isotropic real-world UV scale — zero stretching!)
        const bu0 = l0 * 0.001 * TEX_M;
        const bu1 = l1 * 0.001 * TEX_M;
        mbBorder.addQuad(
          samplePt3D(a, l0, -0.15),
          samplePt3D(a, l1, -0.15),
          samplePt3D(b, l1, -0.15),
          samplePt3D(b, l0, -0.15),
          [0, 1, 0], bu0, v0, bu1, v1
        );
        // Border outer vertical skirt
        const outE = sideSign > 0 ? l1 : l0;
        if (sideSign > 0) {
          mbSide.addQuad(samplePt3D(a, outE, -0.15), samplePt3D(a, outE, -deckT), samplePt3D(b, outE, -deckT), samplePt3D(b, outE, -0.15), [1, 0, 0], 0, v0, 1, v1);
        } else {
          mbSide.addQuad(samplePt3D(a, outE, -deckT), samplePt3D(a, outE, -0.15), samplePt3D(b, outE, -0.15), samplePt3D(b, outE, -deckT), [-1, 0, 0], 0, v0, 1, v1);
        }
        // Curb block alternating red/white (raised 1.6mm like molded SCX curbs!)
        const target = (i + pp.index) % 2 === 0 ? mbCurbW : mbCurbR;
        target.addQuad(
          samplePt3D(a, c0, curbH),
          samplePt3D(a, c1, curbH),
          samplePt3D(b, c1, curbH),
          samplePt3D(b, c0, curbH),
          [0, 1, 0], 0, v0, 1, v1
        );
        // Curb side lips facing track & apron (solid 3D molded block!)
        const inLip = sideSign > 0 ? c0 : c1;
        const outLip = sideSign > 0 ? c1 : c0;
        if (sideSign > 0) {
          target.addQuad(samplePt3D(a, inLip, 0), samplePt3D(a, inLip, curbH), samplePt3D(b, inLip, curbH), samplePt3D(b, inLip, 0), [-1, 0, 0], 0, v0, 1, v1);
          target.addQuad(samplePt3D(a, outLip, curbH), samplePt3D(a, outLip, 0), samplePt3D(b, outLip, 0), samplePt3D(b, outLip, curbH), [1, 0, 0], 0, v0, 1, v1);
        } else {
          target.addQuad(samplePt3D(a, inLip, curbH), samplePt3D(a, inLip, 0), samplePt3D(b, inLip, 0), samplePt3D(b, inLip, curbH), [1, 0, 0], 0, v0, 1, v1);
          target.addQuad(samplePt3D(a, outLip, 0), samplePt3D(a, outLip, curbH), samplePt3D(b, outLip, curbH), samplePt3D(b, outLip, 0), [-1, 0, 0], 0, v0, 1, v1);
        }
      };

      if (pp.borderLeft) emitBorder(-1);
      if (pp.borderRight) emitBorder(1);

      // Guardrails (Leitplanken) clipped to outer edge of track or active border!
      if (pp.railLeft) emitGuardrail(a, b, -(hw + (pp.borderLeft ? geom.borderWidthMm : 0)), -1, v0, v1);
      if (pp.railRight) emitGuardrail(a, b, hw + (pp.borderRight ? geom.borderWidthMm : 0), 1, v0, v1);
    }

    // Tapered triangular border entry/exit ramps
    if (pp.borderLeft && pp.endRamps.leftStart) emitTaperRamp(s[0], -1, geom.borderWidthMm, -1);
    if (pp.borderLeft && pp.endRamps.leftEnd) emitTaperRamp(s[s.length - 1], -1, geom.borderWidthMm, 1);
    if (pp.borderRight && pp.endRamps.rightStart) emitTaperRamp(s[0], 1, geom.borderWidthMm, -1);
    if (pp.borderRight && pp.endRamps.rightEnd) emitTaperRamp(s[s.length - 1], 1, geom.borderWidthMm, 1);

    // Hairline molded track-piece joint seam matching SCX Photo 4
    const js = s[0];
    const seamMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.0008, 0.00035, (hw * 2) * 0.001),
      new THREE.MeshStandardMaterial({ color: 0x22262b, roughness: 0.9 })
    );
    const sp = samplePt3D(js, 0, 0.12);
    seamMesh.position.set(sp[0], sp[1], sp[2]);
    seamMesh.rotation.y = (-js.headingDeg * Math.PI) / 180;
    jointGroups.add(seamMesh);

    // Tiny molded red connector tab under each rail seam (exact SCX photo detail!)
    for (const sc of slotCenters) {
      const clip = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.0015, 0.008), jointClipMat);
      const cp = samplePt3D(js, sc, -slotD + 1.2);
      clip.position.set(cp[0], cp[1], cp[2]);
      clip.rotation.y = (-js.headingDeg * Math.PI) / 180;
      jointGroups.add(clip);
    }

    // Digital lane-changer diagonal slot indicator rails!
    if (pp.part.isDigitalSwitch && geom.laneCount >= 2) {
      const sa = s[Math.floor(s.length * 0.14)];
      const sb = s[Math.floor(s.length * 0.86)];
      const off0 = -0.5 * sys.laneSpacingMm;
      const off1 = 0.5 * sys.laneSpacingMm;
      const emitDiag = (oA, oB) => {
        const pA = samplePt3D(sa, oA, 0.55);
        const pB = samplePt3D(sb, oB, 0.55);
        const dx = pB[0] - pA[0], dz = pB[2] - pA[2];
        const len = Math.hypot(dx, dz);
        const bar = new THREE.Mesh(
          new THREE.BoxGeometry(len, 0.0012, 0.0038),
          new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0b4a6e, emissiveIntensity: 0.4, roughness: 0.35 })
        );
        bar.position.set((pA[0] + pB[0]) * 0.5, (pA[1] + pB[1]) * 0.5, (pA[2] + pB[2]) * 0.5);
        bar.rotation.y = -Math.atan2(dz, dx);
        mbSwitch.addTri([0, -1, 0], [0, -1, 0], [0, -1, 0], [0, 1, 0]);
        jointGroups.add(bar);
      };
      if (pp.part.switchType === 'left' || pp.part.switchType === 'double') emitDiag(off1, off0);
      if (pp.part.switchType === 'right' || pp.part.switchType === 'double') emitDiag(off0, off1);
    }

    // Checkered Start/Finish line + Power Base Red Side Box (exact SCX Photo 0!)
    if (pp.part.isPowerBase) {
      const mid = s[Math.floor(s.length * 0.5)];
      const checker = new THREE.Mesh(
        new THREE.PlaneGeometry(0.048, (hw * 2 - 4) * 0.001),
        new THREE.MeshStandardMaterial({ map: createCheckeredTex(), roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -1 })
      );
      const mp = samplePt3D(mid, 0, 0.7);
      checker.position.set(mp[0], mp[1], mp[2]);
      checker.rotation.x = -Math.PI * 0.5;
      checker.rotation.z = (-mid.headingDeg * Math.PI) / 180;
      checkerGroup.add(checker);

      // Molded 3D Power Base side box + dual cable leads!
      const boxGroup = new THREE.Group();
      const boxPos = samplePt3D(mid, hw + 28, -deckT * 0.5 + 14);
      boxGroup.position.set(boxPos[0], boxPos[1], boxPos[2]);
      boxGroup.rotation.y = (-mid.headingDeg * Math.PI) / 180;

      const boxMain = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.028, 0.056), powerBoxMat);
      boxMain.castShadow = true;
      boxMain.receiveShadow = true;
      boxGroup.add(boxMain);

      const boxLogo = new THREE.Mesh(
        new THREE.BoxGeometry(0.036, 0.002, 0.02),
        new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.35 })
      );
      boxLogo.position.y = 0.0145;
      boxGroup.add(boxLogo);

      // Molded black plug ports + cable stubs
      const cableMat = new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.75 });
      for (const ox of [-0.024, 0, 0.024]) {
        const stub = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.045, 10), cableMat);
        stub.rotation.x = Math.PI * 0.5;
        stub.position.set(ox, -0.004, 0.045);
        boxGroup.add(stub);
      }
      powerBoxGroup.add(boxGroup);
    }

    // Bridge trestle support piers for elevated sections!
    if (pp.level > 0) {
      const mid = s[Math.floor(s.length * 0.5)];
      const hM = (mid.z - deckT) * 0.001;
      if (hM > 0.015) {
        const pier = new THREE.Group();
        const mp = samplePt3D(mid, 0, -deckT);
        pier.position.set(mp[0], 0, mp[2]);
        pier.rotation.y = (-mid.headingDeg * Math.PI) / 180;

        const colOffset = (hw * 0.72) * 0.001;
        for (const cz of [-colOffset, colOffset]) {
          const col = new THREE.Mesh(new THREE.BoxGeometry(0.022, hM, 0.018), pierMat);
          col.position.set(0, hM * 0.5, cz);
          col.castShadow = true;
          col.receiveShadow = true;
          pier.add(col);
        }
        const beam = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.01, (hw * 1.9) * 0.001), pierMat);
        beam.position.set(0, hM - 0.005, 0);
        pier.add(beam);
        const foot = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.007, (hw * 1.95) * 0.001), pierMat);
        foot.position.set(0, 0.0035, 0);
        pier.add(foot);

        pierGroup.add(pier);
      }
    }
  }

  // Build final meshes & attach to track assembly
  const trackGroup = new THREE.Group();
  trackGroup.name = 'TrackMeshAssembly';
  const addMesh = (mb, mat, cast = false, recv = true) => {
    if (mb.idx.length === 0) return;
    const m = new THREE.Mesh(mb.build(), mat);
    m.castShadow = cast;
    m.receiveShadow = recv;
    trackGroup.add(m);
  };
  addMesh(mbDeck, deckMat, false, true);
  addMesh(mbSide, sideMat, true, true);
  addMesh(mbSlot, slotBottomMat, false, true);
  addMesh(mbRail, railMetalMat, false, true);
  addMesh(mbBorder, borderMat, true, true);
  addMesh(mbCurbR, curbRedMat, true, true);
  addMesh(mbCurbW, curbWhiteMat, true, true);
  addMesh(mbGuard, guardrailMat, true, true);
  addMesh(mbGuardGroove, guardrailGrooveMat, false, true);

  trackGroup.add(jointGroups, pierGroup, checkerGroup, powerBoxGroup);

  // Lift track slightly above room floor (deck underside sits flush on floor at y=0!)
  trackGroup.position.y = deckT * 0.001;
  root.add(trackGroup);

  // Room floor + walls + painted obstacles (centered around the track bounds if room is unbounded)
  const roomW = room && room.widthM > 0 ? room.widthM : Math.max(4, geom.bounds.widthMm * 0.001 + 2.0);
  const roomD = room && room.depthM > 0 ? room.depthM : Math.max(3, geom.bounds.heightMm * 0.001 + 2.0);

  // Align room coordinate frame relative to track (track local origin stays at 0,0,0 for physics simplicity!)
  const rad = ((room?.rotationDeg || 0) * Math.PI) / 180;
  const invRad = -rad;
  const roomGroup = new THREE.Group();
  roomGroup.name = 'RoomEnvironment';

  const floorTex = createFloorTextures(floorMode, maxAniso);
  const texRepeat = floorMode === 'studio' ? 4 : Math.max(2, Math.round(Math.max(roomW, roomD) * 1.1));
  floorTex.repeat.set(texRepeat, texRepeat);
  const floorMat = new THREE.MeshStandardMaterial({
    map: floorTex,
    roughness: floorMode === 'table' ? 0.94 : (floorMode === 'studio' ? 0.68 : 0.56),
    metalness: floorMode === 'studio' ? 0.12 : 0.04,
  });

  // Infinite-ish subtle outer surround plane
  const outerPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(40, 40),
    new THREE.MeshStandardMaterial({ color: floorMode === 'laminate' ? 0x26201a : 0x11151b, roughness: 0.95 })
  );
  outerPlane.rotation.x = -Math.PI * 0.5;
  outerPlane.position.y = -0.002;
  outerPlane.receiveShadow = true;
  root.add(outerPlane);

  const floorMesh = new THREE.Mesh(new THREE.PlaneGeometry(roomW, roomD), floorMat);
  floorMesh.rotation.x = -Math.PI * 0.5;
  floorMesh.position.set(roomW * 0.5, 0, roomD * 0.5);
  floorMesh.receiveShadow = true;
  roomGroup.add(floorMesh);

  // Low wooden/metal baseboard walls marking room edges
  const wallH = 0.06;
  const wallT = 0.025;
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x3a4048, roughness: 0.72, metalness: 0.1 });
  const wNorth = new THREE.Mesh(new THREE.BoxGeometry(roomW + wallT * 2, wallH, wallT), wallMat);
  wNorth.position.set(roomW * 0.5, wallH * 0.5, -wallT * 0.5);
  const wSouth = new THREE.Mesh(new THREE.BoxGeometry(roomW + wallT * 2, wallH, wallT), wallMat);
  wSouth.position.set(roomW * 0.5, wallH * 0.5, roomD + wallT * 0.5);
  const wWest = new THREE.Mesh(new THREE.BoxGeometry(wallT, wallH, roomD), wallMat);
  wWest.position.set(-wallT * 0.5, wallH * 0.5, roomD * 0.5);
  const wEast = new THREE.Mesh(new THREE.BoxGeometry(wallT, wallH, roomD), wallMat);
  wEast.position.set(roomW + wallT * 0.5, wallH * 0.5, roomD * 0.5);
  roomGroup.add(wNorth, wSouth, wWest, wEast);

  // Painted obstacle blocks from Room Designer
  if (room && room.grid) {
    const obsMat = new THREE.MeshStandardMaterial({ color: 0x6b2c2c, roughness: 0.78, metalness: 0.08, transparent: true, opacity: 0.78 });
    const cellM = room.cellCm * 0.01;
    const obsGeo = new THREE.BoxGeometry(cellM, 0.12, cellM);
    for (let r = 0; r < room.rows; r++) {
      for (let c = 0; c < room.cols; c++) {
        if (room.grid[r * room.cols + c]) {
          const b = new THREE.Mesh(obsGeo, obsMat);
          b.position.set((c + 0.5) * cellM, 0.06, (r + 0.5) * cellM);
          b.castShadow = true;
          b.receiveShadow = true;
          roomGroup.add(b);
        }
      }
    }
  }

  // Place room relative to track local frame
  if (room && room.widthM > 0 && room.depthM > 0) {
    const ox = -(room.offsetXmm || 0) * 0.001;
    const oz = -(room.offsetYmm || 0) * 0.001;
    const cosI = Math.cos(invRad), sinI = Math.sin(invRad);
    roomGroup.position.set(ox * cosI - oz * sinI, 0, ox * sinI + oz * cosI);
    roomGroup.rotation.y = -invRad;
  } else {
    roomGroup.position.set(
      geom.bounds.cx * 0.001 - roomW * 0.5,
      0,
      geom.bounds.cy * 0.001 - roomD * 0.5
    );
  }
  root.add(roomGroup);

  return {
    root,
    trackGroup,
    roomGroup,
    deckTopY: deckT * 0.001,
    setFloorMode(mode) {
      const next = createFloorTextures(mode, maxAniso);
      next.repeat.set(mode === 'studio' ? 4 : Math.max(2, Math.round(Math.max(roomW, roomD) * 1.1)), mode === 'studio' ? 4 : Math.max(2, Math.round(Math.max(roomW, roomD) * 1.1)));
      floorMat.map.dispose();
      floorMat.map = next;
      floorMat.roughness = mode === 'table' ? 0.94 : (mode === 'studio' ? 0.68 : 0.56);
      floorMat.needsUpdate = true;
    },
    dispose() {
      root.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) {
            if (m.map) m.map.dispose();
            if (m.normalMap) m.normalMap.dispose();
            if (m.roughnessMap) m.roughnessMap.dispose();
            m.dispose();
          }
        }
      });
    },
  };
}
