// SlotTrack v0.1.0 — Exact multi-lane concentric track geometry engine, elevation ramps,
// tapered border end-ramp detection, closure & bridge collision checks, BOM, and URL sharing.
import { getPart, getConcentricRadius, makePiece } from './catalog.js';

const DEG2RAD = Math.PI / 180;
const CLOSURE_GAP_MM = 25;
const CLOSURE_DEG = 5;
const BRIDGE_CLEARANCE_MM = 55;

function normDeg(d) {
  let a = d % 360;
  if (a > 180) a -= 360;
  if (a <= -180) a += 360;
  return a;
}

function smoothstep(u) {
  const t = Math.max(0, Math.min(1, u));
  return t * t * (3 - 2 * t);
}

function sideFlagsForPiece(piece, part) {
  const dir = part.kind === 'curve' ? (piece.dir === -1 ? -1 : 1) : 1;
  // On a right curve (dir=+1): outer = LEFT (-1), inner = RIGHT (+1)
  // On a left curve (dir=-1):  outer = RIGHT (+1), inner = LEFT (-1)
  // On a straight:             borderOuter -> LEFT, borderInner -> RIGHT
  if (dir === 1) {
    return {
      borderLeft: Boolean(piece.borderOuter),
      borderRight: Boolean(piece.borderInner),
      railLeft: Boolean(piece.guardrailOuter),
      railRight: Boolean(piece.guardrailInner),
    };
  }
  return {
    borderLeft: Boolean(piece.borderInner),
    borderRight: Boolean(piece.borderOuter),
    railLeft: Boolean(piece.guardrailInner),
    railRight: Boolean(piece.guardrailOuter),
  };
}

/**
 * Evaluate full track geometry in mm (2D: x right, y down; z elevation up).
 * Optional transform (rotDeg, offsetXmm, offsetYmm) is applied only at render/fit time;
 * geometry samples themselves are in track-local coordinates starting at (0, 0), heading 0°.
 */
export function buildTrackGeometry(track, sys) {
  const pieces = track.pieces || [];
  const laneCount = Math.max(2, Math.min(sys.maxParallelTracks * 2, (track.laneCount || 2) | 0));
  const parallelTracks = Math.max(1, Math.round(laneCount / 2));
  const totalWidthMm = parallelTracks * sys.trackWidthMm;
  const halfWidthMm = totalWidthMm * 0.5;
  const borderWidthMm = sys.borderWidthMm;

  // Resolve piece levels so elevation ramps smoothly across neighbors
  const n = pieces.length;
  const levels = pieces.map((p) => Math.max(0, Math.min(2, p.level | 0)));

  // Determine left/right border & guardrail flags for every piece
  const sides = pieces.map((p) => {
    const part = getPart(sys, p.partId);
    if (!part) return { borderLeft: false, borderRight: false, railLeft: false, railRight: false };
    return sideFlagsForPiece(p, part);
  });

  // Auto-detect tapered border entry/exit end ramps
  // (where a border starts or ends without an adjacent border on the same side!)
  const endRamps = sides.map(() => ({ leftStart: false, leftEnd: false, rightStart: false, rightEnd: false }));

  let x = 0;
  let y = 0;
  let headingDeg = 0;
  let totalCenterLen = 0;

  const placedPieces = [];
  const samples = []; // centerline samples with complete metadata
  const laneSamples = Array.from({ length: laneCount }, () => []);
  const laneLengthsMm = new Array(laneCount).fill(0);

  for (let i = 0; i < n; i++) {
    const piece = pieces[i];
    const part = getPart(sys, piece.partId);
    if (!part) continue;

    const dir = part.kind === 'curve' ? (piece.dir === -1 ? -1 : 1) : 1;
    const prevIdx = (i - 1 + n) % n;
    const nextIdx = (i + 1) % n;
    const lvlHere = levels[i];
    const lvlPrev = n > 1 ? levels[prevIdx] : lvlHere;
    const lvlNext = n > 1 ? levels[nextIdx] : lvlHere;
    const zHere = lvlHere * sys.levelHeightMm;
    const zStart = (lvlPrev + lvlHere) * 0.5 * sys.levelHeightMm;
    const zEnd = (lvlHere + lvlNext) * 0.5 * sys.levelHeightMm;

    let pieceLen = 0;
    let groupRadiusMm = 0;
    let cx = 0;
    let cy = 0;
    let a0 = 0;
    let segs = 10;

    if (part.kind === 'straight') {
      pieceLen = part.lengthMm;
      segs = Math.max(6, Math.round(pieceLen / 35));
    } else {
      // Multi-lane concentric group radius
      const rFirst = getConcentricRadius(sys, part.radiusTier, 0);
      const rLast = getConcentricRadius(sys, part.radiusTier, parallelTracks - 1);
      groupRadiusMm = (rFirst + rLast) * 0.5;
      pieceLen = groupRadiusMm * part.angleDeg * DEG2RAD;
      segs = Math.max(8, Math.round(part.angleDeg / 4));
      const hRad = headingDeg * DEG2RAD;
      cx = x - Math.sin(hRad) * groupRadiusMm * dir;
      cy = y + Math.cos(hRad) * groupRadiusMm * dir;
      a0 = Math.atan2(y - cy, x - cx);
    }

    const startPose = { x, y, z: zStart, headingDeg };
    const startDist = totalCenterLen;
    const pieceSamples = [];
    const side = sides[i];

    const stepCount = segs;
    for (let s = 0; s <= stepCount; s++) {
      // Avoid duplicating interior junction samples except for per-piece geometry
      const u = s / stepCount;
      let px, py, hDeg, curv = 0;
      if (part.kind === 'straight') {
        const hRad = headingDeg * DEG2RAD;
        px = x + Math.cos(hRad) * pieceLen * u;
        py = y + Math.sin(hRad) * pieceLen * u;
        hDeg = headingDeg;
      } else {
        const dAng = part.angleDeg * dir * u;
        const a = a0 + dAng * DEG2RAD;
        px = cx + Math.cos(a) * groupRadiusMm;
        py = cy + Math.sin(a) * groupRadiusMm;
        hDeg = headingDeg + dAng;
        curv = dir / groupRadiusMm; // positive = right turn (1/mm)
      }

      // Smooth cubic elevation profile entering & leaving this piece
      let pz;
      if (u < 0.5) {
        pz = zStart + (zHere - zStart) * smoothstep(u * 2);
      } else {
        pz = zHere + (zEnd - zHere) * smoothstep((u - 0.5) * 2);
      }

      // Bank angle (curves with bankDeg > 0 tilt inward: right turn drops right side, raises left)
      const bankRad = (part.bankDeg || 0) * DEG2RAD * dir * Math.sin(Math.PI * Math.min(1, Math.max(0, u)));

      const hRad = hDeg * DEG2RAD;
      const tx = Math.cos(hRad);
      const ty = Math.sin(hRad);
      // Right normal in 2D (x right, y down): (-sin h, cos h)
      const rnx = -Math.sin(hRad);
      const rny = Math.cos(hRad);

      const sample = {
        x: px,
        y: py,
        z: pz,
        tx,
        ty,
        rnx,
        rny,
        headingDeg: hDeg,
        curvature: curv,
        bankRad,
        dist: startDist + pieceLen * u,
        pieceIdx: i,
        u,
        halfWidthMm,
        borderLeft: side.borderLeft,
        borderRight: side.borderRight,
        railLeft: side.railLeft,
        railRight: side.railRight,
        widthLeftMm: halfWidthMm + (side.borderLeft ? borderWidthMm : 0),
        widthRightMm: halfWidthMm + (side.borderRight ? borderWidthMm : 0),
        isDigitalSwitch: Boolean(part.isDigitalSwitch),
        switchType: part.switchType || null,
        isPitLane: Boolean(part.isPitLane),
        isPowerBase: Boolean(part.isPowerBase),
        isLapCounter: Boolean(part.isLapCounter),
      };
      pieceSamples.push(sample);

      // Push into global spline samples (skip u=0 if i>0 to prevent zero-length segments)
      if (s > 0 || i === 0) {
        samples.push(sample);
        for (let k = 0; k < laneCount; k++) {
          const offset = (k - (laneCount - 1) * 0.5) * sys.laneSpacingMm;
          const lx = px + rnx * offset;
          const ly = py + rny * offset;
          const lz = pz - Math.sin(bankRad) * offset;
          const larr = laneSamples[k];
          if (larr.length > 0) {
            const prev = larr[larr.length - 1];
            laneLengthsMm[k] += Math.hypot(lx - prev.x, ly - prev.y, lz - prev.z);
          }
          larr.push({
            x: lx,
            y: ly,
            z: lz,
            offsetMm: offset,
            tx,
            ty,
            rnx,
            rny,
            headingDeg: hDeg,
            curvature: curv === 0 ? 0 : (dir / (groupRadiusMm - dir * offset)),
            bankRad,
            dist: laneLengthsMm[k],
            pieceIdx: i,
            u,
            halfWidthMm,
            borderLeft: side.borderLeft,
            borderRight: side.borderRight,
            railLeft: side.railLeft,
            railRight: side.railRight,
            widthLeftMm: sample.widthLeftMm,
            widthRightMm: sample.widthRightMm,
            isDigitalSwitch: sample.isDigitalSwitch,
            switchType: sample.switchType,
            isPitLane: sample.isPitLane,
          });
        }
      }
    }

    // Advance end pose
    if (part.kind === 'straight') {
      const hRad = headingDeg * DEG2RAD;
      x += Math.cos(hRad) * pieceLen;
      y += Math.sin(hRad) * pieceLen;
    } else {
      const a1 = a0 + part.angleDeg * dir * DEG2RAD;
      x = cx + Math.cos(a1) * groupRadiusMm;
      y = cy + Math.sin(a1) * groupRadiusMm;
      headingDeg += part.angleDeg * dir;
    }
    totalCenterLen += pieceLen;

    placedPieces.push({
      index: i,
      piece,
      part,
      dir,
      level: lvlHere,
      startPose,
      endPose: { x, y, z: zEnd, headingDeg },
      centerX: cx,
      centerY: cy,
      groupRadiusMm,
      lengthMm: pieceLen,
      halfWidthMm,
      totalWidthMm,
      parallelTracks,
      borderLeft: side.borderLeft,
      borderRight: side.borderRight,
      railLeft: side.railLeft,
      railRight: side.railRight,
      samples: pieceSamples,
    });
  }

  // Closure calculation
  const gapMm = n > 0 ? Math.hypot(x, y) : 0;
  const gapDeg = n > 0 ? Math.abs(normDeg(headingDeg)) : 0;
  const closed = n >= 4 && gapMm <= CLOSURE_GAP_MM && gapDeg <= CLOSURE_DEG;

  // Populate tapered border end-ramp flags
  for (let i = 0; i < placedPieces.length; i++) {
    const cur = sides[i];
    const hasPrev = i > 0 || closed;
    const hasNext = i < placedPieces.length - 1 || closed;
    const prev = hasPrev ? sides[(i - 1 + n) % n] : null;
    const next = hasNext ? sides[(i + 1) % n] : null;
    if (cur.borderLeft) {
      if (!prev || !prev.borderLeft) endRamps[i].leftStart = true;
      if (!next || !next.borderLeft) endRamps[i].leftEnd = true;
    }
    if (cur.borderRight) {
      if (!prev || !prev.borderRight) endRamps[i].rightStart = true;
      if (!next || !next.borderRight) endRamps[i].rightEnd = true;
    }
    placedPieces[i].endRamps = endRamps[i];
  }

  // Add closing segment length for closed tracks (tiny 0–25mm residual)
  if (closed && laneCount > 0) {
    for (let k = 0; k < laneCount; k++) {
      const larr = laneSamples[k];
      if (larr.length >= 2) {
        const a = larr[larr.length - 1];
        const b = larr[0];
        laneLengthsMm[k] += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
      }
    }
  }

  // Bounding box including full track deck, active borders, guardrails, and tapered end ramps
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const expand = (px, py) => {
    if (px < minX) minX = px;
    if (py < minY) minY = py;
    if (px > maxX) maxX = px;
    if (py > maxY) maxY = py;
  };
  for (const s of samples) {
    const padL = s.widthLeftMm + (s.railLeft ? 10 : 0);
    const padR = s.widthRightMm + (s.railRight ? 10 : 0);
    expand(s.x - s.rnx * padL, s.y - s.rny * padL);
    expand(s.x + s.rnx * padR, s.y + s.rny * padR);
  }
  if (!Number.isFinite(minX)) {
    minX = 0; minY = 0; maxX = 350; maxY = 156;
  }

  // Bridge crossings vs. flat self-collisions
  const crossings = [];
  let hasFlatCollision = false;
  let bridgeCount = 0;
  for (let i = 0; i < samples.length - 1; i++) {
    const a1 = samples[i];
    const a2 = samples[i + 1];
    for (let j = i + 6; j < samples.length - 1; j++) {
      if (Math.abs(a1.pieceIdx - samples[j].pieceIdx) <= 2) continue;
      if (closed && Math.min(Math.abs(a1.pieceIdx - samples[j].pieceIdx), n - Math.abs(a1.pieceIdx - samples[j].pieceIdx)) <= 2) continue;
      const b1 = samples[j];
      const b2 = samples[j + 1];
      const hit = segIntersect(a1.x, a1.y, a2.x, a2.y, b1.x, b1.y, b2.x, b2.y);
      if (hit) {
        // Avoid duplicate reports within the same piece pair
        if (crossings.some((c) => Math.abs(c.pi - a1.pieceIdx) <= 1 && Math.abs(c.pj - b1.pieceIdx) <= 1)) continue;
        const zA = a1.z + (a2.z - a1.z) * hit.t;
        const zB = b1.z + (b2.z - b1.z) * hit.u;
        const dz = Math.abs(zA - zB);
        const isBridge = dz >= BRIDGE_CLEARANCE_MM;
        if (isBridge) bridgeCount++;
        else hasFlatCollision = true;
        crossings.push({
          x: hit.x,
          y: hit.y,
          zA,
          zB,
          dz,
          isBridge,
          pi: a1.pieceIdx,
          pj: b1.pieceIdx,
        });
      }
    }
  }

  // Compute elevation slope (tz) & normalized tangent on every sample
  for (let k = 0; k < laneCount; k++) {
    const arr = laneSamples[k];
    for (let i = 0; i < arr.length; i++) {
      const prev = arr[Math.max(0, i - 1)];
      const next = arr[Math.min(arr.length - 1, i + 1)];
      const ds2d = Math.hypot(next.x - prev.x, next.y - prev.y) || 1;
      arr[i].slope = (next.z - prev.z) / ds2d;
      arr[i].gradeRad = Math.atan(arr[i].slope);
    }
  }

  // Compute BOM (Stückliste) — properly splits multi-lane concentric curves!
  const bomMap = new Map();
  let totalTrackPieces = 0;
  let totalBorders = 0;
  let totalEndRamps = 0;
  let totalRails = 0;
  let bridgePiers = 0;

  const addBom = (key, row) => {
    const prev = bomMap.get(key);
    if (prev) prev.count += row.count;
    else bomMap.set(key, { ...row });
  };

  for (const pp of placedPieces) {
    if (pp.part.kind === 'straight') {
      addBom(`track:${pp.part.id}`, {
        id: pp.part.id,
        kind: 'track',
        nameKey: pp.part.nameKey,
        artNo: pp.part.artNo,
        category: pp.part.category,
        count: pp.parallelTracks,
      });
      totalTrackPieces += pp.parallelTracks;
    } else {
      for (let tIdx = 0; tIdx < pp.parallelTracks; tIdx++) {
        const tier = pp.part.radiusTier + tIdx;
        const rMm = getConcentricRadius(sys, pp.part.radiusTier, tIdx);
        const match = sys.parts.find((sp) => sp.kind === 'curve' && sp.radiusTier === tier && sp.angleDeg === pp.part.angleDeg && sp.category === 'curves');
        const id = match ? match.id : `${pp.part.id}_r${tier}`;
        addBom(`track:${id}`, {
          id,
          kind: 'track',
          nameKey: match ? match.nameKey : pp.part.nameKey,
          extraLabel: match ? '' : `R${tier} (${Math.round(rMm)} mm / ${pp.part.angleDeg}°)`,
          artNo: match ? match.artNo : `${pp.part.artNo}+`,
          category: match ? match.category : pp.part.category,
          count: 1,
        });
        totalTrackPieces += 1;
      }
    }

    if (pp.borderLeft) {
      const isOuter = pp.dir === 1;
      addBom(`border:${isOuter ? 'outer' : 'inner'}:${pp.part.id}`, {
        id: isOuter ? '__borderOuter' : '__borderInner',
        kind: 'border',
        sideKey: isOuter ? 'bom.sideOuter' : 'bom.sideInner',
        partNameKey: pp.part.nameKey,
        artNo: isOuter ? sys.borderArt.outer : sys.borderArt.inner,
        category: 'borders',
        count: 1,
      });
      totalBorders += 1;
    }
    if (pp.borderRight) {
      const isOuter = pp.dir === -1;
      addBom(`border:${isOuter ? 'outer' : 'inner'}:${pp.part.id}`, {
        id: isOuter ? '__borderOuter' : '__borderInner',
        kind: 'border',
        sideKey: isOuter ? 'bom.sideOuter' : 'bom.sideInner',
        partNameKey: pp.part.nameKey,
        artNo: isOuter ? sys.borderArt.outer : sys.borderArt.inner,
        category: 'borders',
        count: 1,
      });
      totalBorders += 1;
    }
    const ramps = (pp.endRamps.leftStart ? 1 : 0) + (pp.endRamps.leftEnd ? 1 : 0) + (pp.endRamps.rightStart ? 1 : 0) + (pp.endRamps.rightEnd ? 1 : 0);
    if (ramps > 0) {
      addBom('border:endramp', {
        id: '__borderEnd',
        kind: 'endRamp',
        nameKey: 'bom.endRamps',
        artNo: sys.borderArt.end,
        category: 'borders',
        count: ramps,
      });
      totalEndRamps += ramps;
    }
    if (pp.railLeft || pp.railRight) {
      const segCnt = (pp.railLeft ? 1 : 0) + (pp.railRight ? 1 : 0);
      addBom('border:rail', {
        id: '__guardrail',
        kind: 'guardrail',
        nameKey: pp.railLeft && !pp.railRight ? 'bom.guardrailOuter' : 'bom.guardrailInner',
        artNo: sys.borderArt.guardrail,
        category: 'borders',
        count: segCnt,
      });
      totalRails += segCnt;
    }
    if (pp.level > 0) {
      const piers = Math.max(1, Math.round(pp.lengthMm / 350));
      addBom('support:pier', {
        id: '__bridgePier',
        kind: 'support',
        nameKey: 'bom.bridgePier',
        artNo: 'SUP',
        category: 'special',
        count: piers,
      });
      bridgePiers += piers;
    }
  }

  return {
    sys,
    laneCount,
    parallelTracks,
    totalWidthMm,
    halfWidthMm,
    borderWidthMm,
    placedPieces,
    samples,
    laneSamples,
    laneLengthsMm,
    avgLengthMm: laneLengthsMm.reduce((a, b) => a + b, 0) / Math.max(1, laneCount),
    laneDeltaMm: laneCount > 1 ? Math.max(...laneLengthsMm) - Math.min(...laneLengthsMm) : 0,
    closed,
    gapMm,
    gapDeg,
    endPose: { x, y, headingDeg },
    bounds: {
      minX, minY, maxX, maxY,
      widthMm: maxX - minX,
      heightMm: maxY - minY,
      cx: (minX + maxX) * 0.5,
      cy: (minY + maxY) * 0.5,
    },
    crossings,
    bridgeCount,
    hasFlatCollision,
    bom: Array.from(bomMap.values()),
    bomTotals: { totalTrackPieces, totalBorders, totalEndRamps, totalRails, bridgePiers },
  };
}

function segIntersect(x1, y1, x2, y2, x3, y3, x4, y4) {
  const denom = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
  if (Math.abs(denom) < 1e-6) return null;
  const t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / denom;
  const u = -((x1 - x2) * (y1 - y3) - (y1 - y2) * (x1 - x3)) / denom;
  if (t > 0.05 && t < 0.95 && u > 0.05 && u < 0.95) {
    return { x: x1 + t * (x2 - x1), y: y1 + t * (y2 - y1), t, u };
  }
  return null;
}

/**
 * Sample a lane polyline at arc-length `s` (wrapping cleanly on closed loops).
 */
export function sampleLaneAt(geom, laneIdx, sMm) {
  const arr = geom.laneSamples[Math.max(0, Math.min(geom.laneCount - 1, laneIdx))];
  const len = geom.laneLengthsMm[Math.max(0, Math.min(geom.laneCount - 1, laneIdx))] || 1;
  if (!arr || arr.length === 0) {
    return { x: 0, y: 0, z: 0, offsetMm: 0, tx: 1, ty: 0, rnx: 0, rny: 1, headingDeg: 0, curvature: 0, bankRad: 0, gradeRad: 0, dist: 0, pieceIdx: 0, halfWidthMm: geom.halfWidthMm, widthLeftMm: geom.halfWidthMm, widthRightMm: geom.halfWidthMm, borderLeft: false, borderRight: false, railLeft: false, railRight: false };
  }
  let s = geom.closed ? ((sMm % len) + len) % len : Math.max(0, Math.min(len, sMm));
  // Binary search
  let lo = 0, hi = arr.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid].dist <= s) lo = mid;
    else hi = mid;
  }
  const a = arr[lo];
  const b = arr[hi];
  const span = b.dist - a.dist;
  const t = span > 1e-4 ? Math.max(0, Math.min(1, (s - a.dist) / span)) : 0;
  let dh = b.headingDeg - a.headingDeg;
  if (dh > 180) dh -= 360;
  if (dh < -180) dh += 360;
  const hDeg = a.headingDeg + dh * t;
  const hRad = hDeg * DEG2RAD;
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
    offsetMm: a.offsetMm + (b.offsetMm - a.offsetMm) * t,
    tx: Math.cos(hRad),
    ty: Math.sin(hRad),
    rnx: -Math.sin(hRad),
    rny: Math.cos(hRad),
    headingDeg: hDeg,
    curvature: a.curvature + (b.curvature - a.curvature) * t,
    bankRad: a.bankRad + (b.bankRad - a.bankRad) * t,
    gradeRad: a.gradeRad + (b.gradeRad - a.gradeRad) * t,
    dist: s,
    pieceIdx: a.pieceIdx,
    halfWidthMm: a.halfWidthMm,
    widthLeftMm: a.widthLeftMm,
    widthRightMm: a.widthRightMm,
    borderLeft: a.borderLeft,
    borderRight: a.borderRight,
    railLeft: a.railLeft,
    railRight: a.railRight,
    isDigitalSwitch: a.isDigitalSwitch,
    switchType: a.switchType,
    isPitLane: a.isPitLane,
  };
}

/**
 * Automatically apply outer borders + guardrails to all curves, and inner borders to tight R1 curves.
 */
export function autoApplyBorders(track, sys) {
  for (const p of track.pieces) {
    const part = getPart(sys, p.partId);
    if (!part) continue;
    if (part.kind === 'curve') {
      p.borderOuter = true;
      p.guardrailOuter = true;
      p.borderInner = part.radiusTier === 1;
      p.guardrailInner = false;
    } else {
      p.borderOuter = false;
      p.borderInner = false;
      p.guardrailOuter = false;
      p.guardrailInner = false;
    }
  }
}

/**
 * Try finding 1..3 pieces (curves + straights) to close an open track end back to (0,0), heading 0°.
 */
export function autoCloseTrack(track, sys) {
  const geom = buildTrackGeometry(track, sys);
  if (geom.closed) return 0;

  const end = geom.endPose;
  const targetTurn = normDeg(-end.headingDeg);
  const straights = sys.parts.filter((p) => p.kind === 'straight' && p.category === 'straights');
  const curves = sys.parts.filter((p) => p.kind === 'curve' && p.category === 'curves');
  const candidates = [];

  // Single-piece check
  for (const st of straights) candidates.push([makePiece(st.id)]);
  for (const c of curves) {
    if (Math.abs(normDeg(targetTurn - c.angleDeg)) < 6) candidates.push([makePiece(c.id, { dir: 1, borderOuter: true, guardrailOuter: true })]);
    if (Math.abs(normDeg(targetTurn + c.angleDeg)) < 6) candidates.push([makePiece(c.id, { dir: -1, borderOuter: true, guardrailOuter: true })]);
  }

  // Two-piece straight + straight or curve + straight combos
  for (const s1 of straights) {
    for (const s2 of straights) candidates.push([makePiece(s1.id), makePiece(s2.id)]);
  }
  const testClose = (seq) => {
    const trial = { ...track, pieces: [...track.pieces, ...seq] };
    const g = buildTrackGeometry(trial, sys);
    return g;
  };

  let bestSeq = null;
  let bestGap = geom.gapMm;
  for (const seq of candidates) {
    const g = testClose(seq);
    if (g.closed) {
      track.pieces.push(...seq);
      return seq.length;
    }
    if (g.gapDeg <= 6 && g.gapMm < bestGap) {
      bestGap = g.gapMm;
      bestSeq = seq;
    }
  }

  // Greedy straight-fill up to 6 standard straights if heading already matches
  if (Math.abs(targetTurn) <= CLOSURE_DEG) {
    const sorted = [...straights].sort((a, b) => b.lengthMm - a.lengthMm);
    const added = [];
    let cur = end;
    for (let step = 0; step < 8; step++) {
      const rem = Math.hypot(cur.x, cur.y);
      if (rem <= CLOSURE_GAP_MM) {
        track.pieces.push(...added);
        return added.length;
      }
      const rad = cur.headingDeg * DEG2RAD;
      const dot = (-cur.x) * Math.cos(rad) + (-cur.y) * Math.sin(rad);
      if (dot < 30) break;
      const pick = sorted.find((s) => s.lengthMm <= dot + 18) || sorted[sorted.length - 1];
      added.push(makePiece(pick.id));
      cur = {
        x: cur.x + Math.cos(rad) * pick.lengthMm,
        y: cur.y + Math.sin(rad) * pick.lengthMm,
        headingDeg: cur.headingDeg,
      };
    }
    if (added.length) {
      const g = testClose(added);
      if (g.closed) {
        track.pieces.push(...added);
        return added.length;
      }
    }
  }

  // If a curve matches the heading delta, check adding straights after turning
  if (Math.abs(targetTurn) > CLOSURE_DEG && curves.length > 0) {
    const dir = targetTurn > 0 ? 1 : -1;
    const needed = Math.abs(targetTurn);
    const curvePool = curves.filter((c) => c.radiusTier <= 2).sort((a, b) => b.angleDeg - a.angleDeg);
    for (const c of curvePool) {
      let count = Math.round(needed / c.angleDeg);
      if (count >= 1 && count <= 8 && Math.abs(count * c.angleDeg - needed) <= 5) {
        const turnSeq = [];
        for (let i = 0; i < count; i++) turnSeq.push(makePiece(c.id, { dir, borderOuter: true, guardrailOuter: true }));
        const g1 = testClose(turnSeq);
        if (g1.closed) {
          track.pieces.push(...turnSeq);
          return turnSeq.length;
        }
        const sorted = [...straights].sort((a, b) => b.lengthMm - a.lengthMm);
        let cur = g1.endPose;
        const added = [...turnSeq];
        for (let s = 0; s < 6; s++) {
          const rad = cur.headingDeg * DEG2RAD;
          const dot = (-cur.x) * Math.cos(rad) + (-cur.y) * Math.sin(rad);
          if (Math.hypot(cur.x, cur.y) <= CLOSURE_GAP_MM) break;
          if (dot < 25) break;
          const pick = sorted.find((st) => st.lengthMm <= dot + 18) || sorted[sorted.length - 1];
          added.push(makePiece(pick.id));
          cur = { x: cur.x + Math.cos(rad) * pick.lengthMm, y: cur.y + Math.sin(rad) * pick.lengthMm, headingDeg: cur.headingDeg };
        }
        if (testClose(added).closed) {
          track.pieces.push(...added);
          return added.length;
        }
      }
    }
  }

  if (bestSeq && bestGap < 25) {
    track.pieces.push(...bestSeq);
    return bestSeq.length;
  }
  return 0;
}

// Compact URL hash share encode/decode
export function encodeTrackShare(state) {
  const payload = {
    v: 1,
    s: state.systemId,
    l: state.laneCount,
    r: [state.room.widthM, state.room.depthM],
    p: state.pieces.map((pc) => [
      pc.partId,
      pc.dir === -1 ? -1 : 1,
      pc.level || 0,
      (pc.borderOuter ? 1 : 0) | (pc.borderInner ? 2 : 0) | (pc.guardrailOuter ? 4 : 0) | (pc.guardrailInner ? 8 : 0),
    ]),
  };
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeTrackShare(hashStr) {
  try {
    let b64 = hashStr.replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const data = JSON.parse(new TextDecoder().decode(bytes));
    if (!data || !Array.isArray(data.p) || !data.s) return null;
    return {
      systemId: String(data.s),
      laneCount: Number(data.l) || 2,
      roomDims: Array.isArray(data.r) && data.r.length === 2 ? { widthM: +data.r[0] || 3.5, depthM: +data.r[1] || 2.5 } : null,
      pieces: data.p.map((arr) => ({
        ...makePiece(String(arr[0]), {
          dir: arr[1] === -1 ? -1 : 1,
          level: Math.max(0, Math.min(2, Number(arr[2]) || 0)),
          borderOuter: Boolean((arr[3] || 0) & 1),
          borderInner: Boolean((arr[3] || 0) & 2),
          guardrailOuter: Boolean((arr[3] || 0) & 4),
          guardrailInner: Boolean((arr[3] || 0) & 8),
        }),
      })),
    };
  } catch (_) {
    return null;
  }
}
