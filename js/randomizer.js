// Inventory & Track Randomizer for SlotTrack v0.1.0
// Architecture modeled directly after luuke42/omegasim (src/60-track.js: trackZufall*):
// - Builds curve-run backbones summing to ±360° (even bridge count) or 0° (odd / figure-8)
// - Injects counter-turns (Gegenlauf) and net-0 S-bend chicanes (Wiggle)
// - Solves straight gap lengths linearly (End = C + sum(gap_g * v_g)) without building splines
// - Validates strict closure, exact bridge count (automatically raising overpass to level 1),
//   room boundaries + painted obstacles via fitTrackInRoom, and remembers last 12 track codes!
import { getPart, makePiece } from './catalog.js';
import { buildTrackGeometry, autoApplyBorders } from './geometry.js';
import { fitTrackInRoom } from './room.js';

const INV_KEY = 'slottrack.inventory';
const RECENT_MAX = 12;
const recentCodes = [];

function trackSignature(pieces) {
  return pieces.map((p) => `${p.partId}:${p.dir > 0 ? 'R' : 'L'}:${p.level || 0}`).join('|');
}

function rememberCode(code) {
  const idx = recentCodes.indexOf(code);
  if (idx >= 0) recentCodes.splice(idx, 1);
  recentCodes.push(code);
  if (recentCodes.length > RECENT_MAX) recentCodes.shift();
}

export function loadInventory(sys) {
  try {
    const all = JSON.parse(localStorage.getItem(INV_KEY) || '{}');
    if (all && all[sys.id]) return { ...all[sys.id] };
  } catch (_) { /* ignore */ }
  return { ...sys.starterInventory };
}

export function saveInventory(sys, inv) {
  try {
    const all = JSON.parse(localStorage.getItem(INV_KEY) || '{}');
    all[sys.id] = { ...inv };
    localStorage.setItem(INV_KEY, JSON.stringify(all));
  } catch (_) { /* ignore */ }
}

export function isInventoryEmpty(sys, inv) {
  if (!inv) return true;
  for (const p of sys.parts) {
    if ((Number(inv[p.id]) || 0) > 0) return false;
  }
  return true;
}

export function getInventoryTotal(sys, inv) {
  let sum = 0;
  for (const p of sys.parts) sum += Math.max(0, Math.floor(Number(inv[p.id]) || 0));
  return sum;
}

export function computeInventoryUsage(geom, sys, inv) {
  const used = {};
  for (const row of geom.bom) {
    used[row.id] = (used[row.id] || 0) + row.count;
  }
  let restTotal = 0;
  for (const p of sys.parts) {
    const owned = Math.max(0, Math.floor(Number(inv[p.id]) || 0));
    restTotal += Math.max(0, owned - (used[p.id] || 0));
  }
  return { used, restTotal };
}

// ---------- Randomizer helpers (OmegaSim-inspired) ----------
function getCurvePool(sys, inv, laneCount) {
  const P = Math.max(1, Math.round(laneCount / 2));
  const pool = [];
  for (const p of sys.parts) {
    if (p.kind !== 'curve' || p.category !== 'curves') continue;
    // For multi-lane tracks, check all concentric radii are available
    let maxSets = Math.floor(Number(inv[p.id]) || 0);
    if (P > 1) {
      for (let t = 0; t < P; t++) {
        const tier = p.radiusTier + t;
        const match = sys.parts.find((sp) => sp.kind === 'curve' && sp.radiusTier === tier && sp.angleDeg === p.angleDeg && sp.category === 'curves');
        if (!match) { maxSets = 0; break; }
        maxSets = Math.min(maxSets, Math.floor(Number(inv[match.id]) || 0));
      }
    }
    if (maxSets > 0) {
      pool.push({ part: p, avail: maxSets });
    }
  }
  return pool;
}

function gcdAngleStep(curvePool) {
  if (!curvePool.length) return 45;
  const angles = curvePool.map((c) => c.part.angleDeg);
  const minA = Math.min(...angles);
  if (minA <= 15) return 15;
  if (minA <= 22.5) return 22.5;
  if (minA <= 30) return 30;
  return 45;
}

function randomRunTurns(dir, nc, step) {
  let rem = dir * 360;
  const turns = [];
  for (let i = 0; i < nc - 1; i++) {
    const left = nc - 1 - i;
    const lo = step;
    const hi = Math.abs(rem) - left * step;
    if (hi < lo) return null;
    const choices = [];
    for (let v = lo; v <= hi + 0.01; v += step) {
      // Snap to step multiples to avoid floating drift
      const val = Math.round(v / step) * step;
      if (val >= lo && val <= hi + 0.01) choices.push(val);
    }
    if (!choices.length) return null;
    const pick = choices[Math.floor(Math.random() * choices.length)] * dir;
    turns.push(pick);
    rem -= pick;
  }
  if (Math.abs(rem) < step - 0.1) return null;
  turns.push(Math.round(rem / step) * step);
  return turns;
}

function injectCounterTurn(turns, dir, curvePool) {
  if (Math.random() < 0.25) return;
  const totalAvail = curvePool.reduce((s, c) => s + c.avail, 0);
  if (totalAvail < 6) return;
  const mag = totalAvail >= 12 && Math.random() < 0.65 ? 180 : 90;
  const posA = Math.floor(Math.random() * (turns.length + 1));
  turns.splice(posA, 0, dir * mag);
  const posB = Math.floor(Math.random() * (turns.length + 1));
  turns.splice(posB, 0, -dir * mag);
}

function buildRunPieces(targetDeg, pool, usedMap, sys) {
  const dir = targetDeg >= 0 ? 1 : -1;
  const absTarget = Math.abs(targetDeg);
  const avail = (id) => {
    const item = pool.find((c) => c.part.id === id);
    return item ? Math.max(0, item.avail - (usedMap[id] || 0)) : 0;
  };
  const sameOrder = pool.slice().sort(() => Math.random() - 0.5);
  // Prefer building runs from matching-radius curves (cleaner corners!)
  const rec = (rem, list, prefTier) => {
    if (Math.abs(rem) < 0.5) return list.slice();
    if (list.length >= 10 || rem < 10) return null;
    let cands = sameOrder.filter((c) => avail(c.part.id) > 0 && c.part.angleDeg <= rem + 0.5);
    if (!cands.length) return null;
    if (prefTier !== null) {
      cands.sort((a, b) => (a.part.radiusTier === prefTier ? -1 : 1) - (b.part.radiusTier === prefTier ? -1 : 1));
    }
    for (const c of cands) {
      usedMap[c.part.id] = (usedMap[c.part.id] || 0) + 1;
      const res = rec(rem - c.part.angleDeg, list.concat({ partId: c.part.id, dir, part: c.part }), prefTier ?? c.part.radiusTier);
      if (res) return res;
      usedMap[c.part.id]--;
    }
    return null;
  };
  return rec(absTarget, [], null);
}

function computeSpineInfo(runs, startLen, unitLen, laneCount, sys) {
  const P = Math.max(1, Math.round(laneCount / 2));
  let x = 0, y = 0, hDeg = 0;
  const headings = [0];
  const DEG2RAD = Math.PI / 180;

  for (const run of runs) {
    for (const seg of run) {
      const p = seg.part;
      const r0 = sys.curveRadiiMm[p.radiusTier] ?? p.radiusMm;
      const r1 = sys.curveRadiiMm[p.radiusTier + P - 1] ?? (r0 + (P - 1) * sys.trackWidthMm);
      const R = (r0 + r1) * 0.5;
      const rad = hDeg * DEG2RAD;
      const cx = x - Math.sin(rad) * R * seg.dir;
      const cy = y + Math.cos(rad) * R * seg.dir;
      const a0 = Math.atan2(y - cy, x - cx);
      const a1 = a0 + p.angleDeg * seg.dir * DEG2RAD;
      x = cx + Math.cos(a1) * R;
      y = cy + Math.sin(a1) * R;
      hDeg += p.angleDeg * seg.dir;
    }
    headings.push(hDeg);
  }

  const vs = headings.map((h) => {
    const r = h * DEG2RAD;
    return { x: Math.cos(r) * unitLen, y: Math.sin(r) * unitLen };
  });
  return {
    C: { x: x + startLen, y },
    vs,
  };
}

function solveStraightGaps(runs, startLen, unitLen, maxG, tolMm, maxUnitsTotal, laneCount, sys) {
  const info = computeSpineInfo(runs, startLen, unitLen, laneCount, sys);
  const tx = -info.C.x;
  const ty = -info.C.y;
  const vs = info.vs;
  const n = runs.length;
  let best = null;
  let nodes = 0;

  const rec = (g, px, py, gaps, total) => {
    if (++nodes > 4500) return;
    if (g === n + 1) {
      const d = Math.hypot(px - tx, py - ty);
      if (d <= tolMm) {
        const dr = Math.round(d * 10) / 10;
        if (!best || dr < best.d || (dr === best.d && total > best.total)) {
          best = { d: dr, total, gaps: gaps.slice() };
        }
      }
      return;
    }
    const maxRemUnits = Math.min((n + 1 - g) * maxG, maxUnitsTotal - total);
    const maxReach = maxRemUnits * unitLen;
    if (Math.hypot(px - tx, py - ty) - maxReach > tolMm) return;
    const vx = vs[g].x;
    const vy = vs[g].y;
    const hi = Math.min(maxG, maxUnitsTotal - total);
    for (let k = 0; k <= hi; k++) {
      gaps.push(k);
      rec(g + 1, px + k * vx, py + k * vy, gaps, total + k);
      gaps.pop();
    }
  };
  rec(0, 0, 0, [], 0);
  return best ? best.gaps : null;
}

function fillStraightGap(targetLen, straightsPool, remainingMap) {
  const seq = [];
  let rem = targetLen;
  // Prefer digital lane changers / pit lane when they fit, then standard straights, then fractions
  const specials = straightsPool.filter((s) => s.part.isPitLane || s.part.isDigitalSwitch).sort(() => Math.random() - 0.5);
  const normals = straightsPool.filter((s) => !s.part.isPitLane && !s.part.isDigitalSwitch).sort((a, b) => b.part.lengthMm - a.part.lengthMm);

  for (const sp of specials) {
    while (rem >= sp.part.lengthMm - 0.5 && (remainingMap[sp.part.id] || 0) > 0) {
      seq.push(sp.part.id);
      remainingMap[sp.part.id]--;
      rem -= sp.part.lengthMm;
    }
  }
  for (const st of normals) {
    while (rem >= st.part.lengthMm - 0.5 && (remainingMap[st.part.id] || 0) > 0) {
      seq.push(st.part.id);
      remainingMap[st.part.id]--;
      rem -= st.part.lengthMm;
    }
  }
  return Math.abs(rem) <= 2 ? seq : null;
}

/**
 * Asynchronous sliced track randomizer (runs in ~40ms slices so animations stay smooth!).
 */
export async function generateRandomTrack(sys, inv, room, options = {}, onProgress = null) {
  const laneCount = Math.max(2, Math.min(sys.maxParallelTracks * 2, options.laneCount || 2));
  const targetBridges = Math.max(0, Math.min(2, options.bridges | 0));
  const maxPieces = options.maxPieces > 0 ? options.maxPieces : Infinity;
  const includeDigital = options.includeDigital !== false && sys.isDigital;
  const doAutoBorders = options.autoBorders !== false;
  const respectRoom = options.respectRoom !== false;

  const curvePool = getCurvePool(sys, inv, laneCount);
  if (curvePool.length === 0) {
    return { ok: false, reason: 'noCurves' };
  }

  // Pick powerbase straight from inventory or fallback to standard straight
  const powerPart = sys.parts.find((p) => p.isPowerBase && (inv[p.id] || 0) > 0)
    || getPart(sys, sys.powerBaseId)
    || getPart(sys, sys.standardStraightId);
  const startId = powerPart ? powerPart.id : sys.standardStraightId;
  const startLen = powerPart ? powerPart.lengthMm : sys.standardStraightMm;
  const unitLen = sys.standardStraightMm;

  // Build straight pool (excluding powerbase copy used at start)
  const straightsBase = sys.parts
    .filter((p) => p.kind === 'straight' && (p.category === 'straights' || (includeDigital && (p.isDigitalSwitch || p.isPitLane))))
    .map((p) => ({
      part: p,
      avail: Math.max(0, Math.floor(Number(inv[p.id]) || 0) - (p.id === startId ? 1 : 0)),
    }))
    .filter((x) => x.avail > 0);

  // If fractional straights exist, allow smaller step unit for better gap solving
  const hasHalf = straightsBase.some((s) => Math.abs(s.part.lengthMm - unitLen * 0.5) < 5);
  const gapUnit = hasHalf ? unitLen * 0.5 : unitLen;

  const maxStraightLenMm = straightsBase.reduce((sum, s) => sum + s.avail * s.part.lengthMm, 0);
  const maxUnitsTotal = Math.floor(maxStraightLenMm / gapUnit);
  const angleStep = gcdAngleStep(curvePool);
  const maxAttempts = targetBridges > 0 ? 900 : 420;
  const budgetMs = 2600;
  const tStart = performance.now();

  let best = null;
  let bestAny = null;
  let sawRoomFail = false;
  let sawBridgeFail = false;

  const scoreCandidate = (cand) => {
    // Prefer higher inventory utilization (fewer unused pieces), slight bonus for variety of turns
    return cand.pieces.length * 10 - cand.restTotal * 3 + (cand.hasDigital ? 15 : 0);
  };

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (attempt % 20 === 0) {
      if (performance.now() - tStart > budgetMs) break;
      if (onProgress) onProgress(Math.min(0.95, attempt / maxAttempts));
      await new Promise((r) => setTimeout(r, 0));
    }

    const dir = Math.random() < 0.5 ? 1 : -1;
    const nc = [2, 2, 3, 3, 4][Math.floor(Math.random() * 5)];
    const turns = randomRunTurns(dir, nc, angleStep);
    if (!turns) continue;

    if (targetBridges === 0) {
      injectCounterTurn(turns, dir, curvePool);
    } else if (targetBridges % 2 === 1) {
      // Whitney theorem: odd crossing count (e.g. figure-8) uses net 0° heading!
      const opp = randomRunTurns(-dir, 1 + Math.floor(Math.random() * 2), angleStep);
      if (!opp) continue;
      turns.splice(Math.floor(Math.random() * (turns.length + 1)), 0, ...opp);
    } else {
      const opp = randomRunTurns(-dir, 1 + Math.floor(Math.random() * 2), angleStep);
      const same = randomRunTurns(dir, 1 + Math.floor(Math.random() * 2), angleStep);
      if (!opp || !same) continue;
      turns.push(...opp, ...same);
    }

    const usedCurves = {};
    const runs = [];
    let okRuns = true;
    for (const deg of turns) {
      const run = buildRunPieces(deg, curvePool, usedCurves, sys);
      if (!run) { okRuns = false; break; }
      runs.push(run);
    }
    if (!okRuns) continue;

    // Optional net-0 chicane wiggle (S-bend!) using remaining curves
    if (targetBridges === 0 && Math.random() < 0.6) {
      const c = curvePool[Math.floor(Math.random() * curvePool.length)];
      if (c && c.avail - (usedCurves[c.part.id] || 0) >= 2) {
        const wig = [
          { partId: c.part.id, dir: 1, part: c.part },
          { partId: c.part.id, dir: -1, part: c.part },
        ];
        const pos = Math.floor(Math.random() * (runs.length + 1));
        const trial = runs.slice();
        trial.splice(pos, 0, wig);
        if (solveStraightGaps(trial, startLen, gapUnit, hasHalf ? 6 : 4, 24, maxUnitsTotal, laneCount, sys)) {
          runs.splice(pos, 0, wig);
          usedCurves[c.part.id] = (usedCurves[c.part.id] || 0) + 2;
        }
      }
    }

    const gaps = solveStraightGaps(runs, startLen, gapUnit, hasHalf ? 6 : 4, 24, maxUnitsTotal, laneCount, sys);
    if (!gaps) continue;

    // Assemble piece list from gaps & curve runs
    const remStraights = {};
    for (const s of straightsBase) remStraights[s.part.id] = s.avail;

    const pieces = [makePiece(startId)];
    let fillOk = true;
    for (let gi = 0; gi <= runs.length; gi++) {
      const gSeq = fillStraightGap(gaps[gi] * gapUnit, straightsBase, remStraights);
      if (!gSeq) { fillOk = false; break; }
      for (const sid of gSeq) pieces.push(makePiece(sid));
      if (gi < runs.length) {
        for (const seg of runs[gi]) pieces.push(makePiece(seg.partId, { dir: seg.dir }));
      }
    }
    if (!fillOk) continue;
    if (pieces.length > maxPieces || pieces.length < 6) continue;

    const trialTrack = { systemId: sys.id, laneCount, pieces };
    if (doAutoBorders) autoApplyBorders(trialTrack, sys);

    // Build initial geometry and elevate bridge crossings if requested
    let geom = buildTrackGeometry(trialTrack, sys);
    if (!geom.closed) continue;

    if (targetBridges === 0 && geom.crossings.length > 0) continue;
    if (targetBridges > 0) {
      if (geom.crossings.length !== targetBridges) {
        sawBridgeFail = true;
        continue;
      }
      // Automatically elevate upper pass around each crossing!
      for (const cr of geom.crossings) {
        const upIdx = cr.pi;
        for (let k = -1; k <= 1; k++) {
          const idx = (upIdx + k + pieces.length) % pieces.length;
          pieces[idx].level = 1;
        }
      }
      geom = buildTrackGeometry(trialTrack, sys);
      if (geom.hasFlatCollision || geom.bridgeCount < targetBridges) {
        // Elevate wider span
        for (const cr of geom.crossings) {
          if (!cr.isBridge) {
            for (let k = -2; k <= 2; k++) {
              pieces[(cr.pi + k + pieces.length) % pieces.length].level = 1;
            }
          }
        }
        geom = buildTrackGeometry(trialTrack, sys);
        if (geom.hasFlatCollision || geom.bridgeCount < targetBridges) {
          sawBridgeFail = true;
          continue;
        }
      }
    } else if (geom.hasFlatCollision) {
      continue;
    }

    // Room check (including full track width + borders!)
    let rotDeg = 0;
    let offsetXmm = 0;
    let offsetYmm = 0;
    if (respectRoom && room && room.widthM > 0 && room.depthM > 0) {
      const fit = fitTrackInRoom(geom, room);
      if (!fit.fits) {
        sawRoomFail = true;
        continue;
      }
      rotDeg = fit.rotDeg;
      offsetXmm = fit.offsetXmm;
      offsetYmm = fit.offsetYmm;
    }

    const usage = computeInventoryUsage(geom, sys, inv);
    const code = trackSignature(pieces);
    const hasDigital = pieces.some((p) => {
      const pt = getPart(sys, p.partId);
      return pt && (pt.isDigitalSwitch || pt.isPitLane);
    });
    const cand = { pieces, geom, rotDeg, offsetXmm, offsetYmm, restTotal: usage.restTotal, code, hasDigital };

    if (!bestAny || scoreCandidate(cand) > scoreCandidate(bestAny)) bestAny = cand;
    if (!recentCodes.includes(code) && (!best || scoreCandidate(cand) > scoreCandidate(best))) best = cand;
  }

  const chosen = best || bestAny;
  if (!chosen) {
    if (sawRoomFail) return { ok: false, reason: 'roomTooSmall' };
    if (sawBridgeFail) return { ok: false, reason: 'bridgesFailed' };
    return { ok: false, reason: 'noCurves' };
  }

  rememberCode(chosen.code);
  return {
    ok: true,
    pieces: chosen.pieces,
    rotDeg: chosen.rotDeg,
    offsetXmm: chosen.offsetXmm,
    offsetYmm: chosen.offsetYmm,
    restTotal: chosen.restTotal,
  };
}
