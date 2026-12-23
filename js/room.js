// Room Designer & Fit Engine for SlotTrack v0.1.0
// Conceptually modeled after luuke42/omegasim src/60b-raum.js (raumFreiKarte + raumEinpassen).
import { t } from './i18n.js';

const STORAGE_KEY = 'slottrack.room';
const CELL_CM = 10;
const WALL_MARGIN_CM = 3;

export function createDefaultRoom(widthM = 3.5, depthM = 2.5) {
  const cols = Math.max(5, Math.round((widthM * 100) / CELL_CM));
  const rows = Math.max(5, Math.round((depthM * 100) / CELL_CM));
  return {
    widthM,
    depthM,
    cellCm: CELL_CM,
    cols,
    rows,
    grid: new Uint8Array(cols * rows), // 0 = free floor, 1 = obstacle/furniture
    offsetXmm: 0,
    offsetYmm: 0,
    rotationDeg: 0,
  };
}

export function loadRoom() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (raw && raw.widthM > 0 && raw.depthM > 0) {
      const r = createDefaultRoom(raw.widthM, raw.depthM);
      if (Array.isArray(raw.grid) && raw.grid.length === r.cols * r.rows) {
        r.grid = Uint8Array.from(raw.grid);
      } else if (typeof raw.gridB64 === 'string') {
        const bin = atob(raw.gridB64);
        if (bin.length === r.cols * r.rows) {
          for (let i = 0; i < bin.length; i++) r.grid[i] = bin.charCodeAt(i) ? 1 : 0;
        }
      }
      r.offsetXmm = Number(raw.offsetXmm) || 0;
      r.offsetYmm = Number(raw.offsetYmm) || 0;
      r.rotationDeg = Number(raw.rotationDeg) || 0;
      return r;
    }
  } catch (_) { /* ignore */ }
  return createDefaultRoom(3.5, 2.5);
}

export function saveRoom(room) {
  try {
    let bin = '';
    for (let i = 0; i < room.grid.length; i++) bin += room.grid[i] ? '1' : '\0';
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      widthM: room.widthM,
      depthM: room.depthM,
      gridB64: btoa(bin),
      offsetXmm: room.offsetXmm,
      offsetYmm: room.offsetYmm,
      rotationDeg: room.rotationDeg,
    }));
  } catch (_) { /* ignore */ }
}

export function resizeRoom(room, widthM, depthM) {
  const w = Math.max(0, Math.min(20, Math.round(widthM * 10) / 10));
  const d = Math.max(0, Math.min(20, Math.round(depthM * 10) / 10));
  const cols = Math.max(5, Math.round((w * 100) / CELL_CM));
  const rows = Math.max(5, Math.round((d * 100) / CELL_CM));
  const next = new Uint8Array(cols * rows);
  const copyC = Math.min(room.cols, cols);
  const copyR = Math.min(room.rows, rows);
  for (let r = 0; r < copyR; r++) {
    for (let c = 0; c < copyC; c++) {
      next[r * cols + c] = room.grid[r * room.cols + c];
    }
  }
  room.widthM = w;
  room.depthM = d;
  room.cols = cols;
  room.rows = rows;
  room.grid = next;
  saveRoom(room);
}

export function roomHasObstacles(room) {
  for (let i = 0; i < room.grid.length; i++) if (room.grid[i]) return true;
  return false;
}

export function roomFreeAreaSqm(room) {
  let free = 0;
  for (let i = 0; i < room.grid.length; i++) if (!room.grid[i]) free++;
  return (free * room.cellCm * room.cellCm) / 10000;
}

export function applyRoomTemplate(room, tpl) {
  room.grid.fill(0);
  const { cols, rows } = room;
  if (tpl === 'l-room') {
    const cCut = Math.floor(cols * 0.58);
    const rCut = Math.floor(rows * 0.52);
    for (let r = 0; r < rCut; r++) {
      for (let c = cCut; c < cols; c++) room.grid[r * cols + c] = 1;
    }
  } else if (tpl === 'u-table') {
    const c0 = Math.floor(cols * 0.35);
    const c1 = Math.ceil(cols * 0.65);
    const r0 = Math.floor(rows * 0.36);
    for (let r = r0; r < rows; r++) {
      for (let c = c0; c < c1; c++) room.grid[r * cols + c] = 1;
    }
  } else if (tpl === 'pillar') {
    const c0 = Math.floor(cols * 0.46);
    const c1 = Math.max(c0 + 2, Math.ceil(cols * 0.54));
    const r0 = Math.floor(rows * 0.46);
    const r1 = Math.max(r0 + 2, Math.ceil(rows * 0.54));
    for (let r = r0; r < r1; r++) {
      for (let c = c0; c < c1; c++) room.grid[r * cols + c] = 1;
    }
  }
  saveRoom(room);
}

/**
 * Compute cell-wise distance field (in mm) to the nearest wall or painted obstacle.
 * Fast chamfer distance transform (matches OmegaSim's raumFreiKarte concept).
 */
export function buildFreeSpaceMap(room) {
  const { cols, rows, cellCm } = room;
  const INF = 1e6;
  const d = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      d[r * cols + c] = room.grid[r * cols + c] ? 0 : INF;
    }
  }
  // Forward pass
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      let v = d[i];
      if (r > 0) v = Math.min(v, d[(r - 1) * cols + c] + 1);
      if (c > 0) v = Math.min(v, d[r * cols + c - 1] + 1);
      if (r > 0 && c > 0) v = Math.min(v, d[(r - 1) * cols + c - 1] + 1.414);
      if (r > 0 && c < cols - 1) v = Math.min(v, d[(r - 1) * cols + c + 1] + 1.414);
      d[i] = v;
    }
  }
  // Backward pass
  for (let r = rows - 1; r >= 0; r--) {
    for (let c = cols - 1; c >= 0; c--) {
      const i = r * cols + c;
      let v = d[i];
      if (r < rows - 1) v = Math.min(v, d[(r + 1) * cols + c] + 1);
      if (c < cols - 1) v = Math.min(v, d[r * cols + c + 1] + 1);
      if (r < rows - 1 && c < cols - 1) v = Math.min(v, d[(r + 1) * cols + c + 1] + 1.414);
      if (r < rows - 1 && c > 0) v = Math.min(v, d[(r + 1) * cols + c - 1] + 1.414);
      d[i] = v;
    }
  }
  // Convert to mm clearance from cell center
  const mmPerCell = cellCm * 10;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      const wallDistMm = Math.min(
        (c + 0.5) * mmPerCell,
        (cols - c - 0.5) * mmPerCell,
        (r + 0.5) * mmPerCell,
        (rows - r - 0.5) * mmPerCell
      );
      const obsDistMm = d[i] === 0 ? 0 : Math.max(0, (d[i] - 0.5) * mmPerCell);
      d[i] = Math.min(wallDistMm, obsDistMm);
    }
  }
  return d;
}

/**
 * Test if the full track (including active outer/inner borders & guardrails!) fits in the room.
 * Tests rotation angles (0, 15, 30, ..., 345) and finds optimal centered translation.
 */
export function fitTrackInRoom(geom, room, options = {}) {
  const roomW = room.widthM * 1000;
  const roomH = room.depthM * 1000;
  if (roomW <= 0 || roomH <= 0) {
    return { fits: true, rotDeg: 0, offsetXmm: 0, offsetYmm: 0, overflowCount: 0 };
  }

  const samples = geom.samples || [];
  if (samples.length === 0) {
    return { fits: true, rotDeg: 0, offsetXmm: roomW * 0.5, offsetYmm: roomH * 0.5, overflowCount: 0 };
  }

  const marginMm = WALL_MARGIN_CM * 10;
  const hasObs = roomHasObstacles(room);
  const freeMap = hasObs ? buildFreeSpaceMap(room) : null;
  const mmPerCell = room.cellCm * 10;

  // Subsample boundary points (center + left/right outer edges) for fast accurate check
  const stride = Math.max(1, Math.floor(samples.length / 180));
  const checkPts = [];
  for (let i = 0; i < samples.length; i += stride) {
    const s = samples[i];
    const padL = s.widthLeftMm + (s.railLeft ? 10 : 0);
    const padR = s.widthRightMm + (s.railRight ? 10 : 0);
    checkPts.push({ x: s.x, y: s.y, r: Math.max(padL, padR) });
    checkPts.push({ x: s.x - s.rnx * padL, y: s.y - s.rny * padL, r: marginMm });
    checkPts.push({ x: s.x + s.rnx * padR, y: s.y + s.rny * padR, r: marginMm });
  }

  const stepDeg = options.fine ? 15 : 45;
  const rots = [];
  for (let deg = 0; deg < 360; deg += stepDeg) rots.push(deg);
  // Prioritize 0° and 90°
  rots.sort((a, b) => {
    const pa = a % 90 === 0 ? 0 : (a % 45 === 0 ? 1 : 2);
    const pb = b % 90 === 0 ? 0 : (b % 45 === 0 ? 1 : 2);
    return pa - pb || a - b;
  });

  for (const rotDeg of rots) {
    const rad = (rotDeg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const rotated = checkPts.map((p) => {
      const rx = p.x * cos - p.y * sin;
      const ry = p.x * sin + p.y * cos;
      if (rx - p.r < minX) minX = rx - p.r;
      if (ry - p.r < minY) minY = ry - p.r;
      if (rx + p.r > maxX) maxX = rx + p.r;
      if (ry + p.r > maxY) maxY = ry + p.r;
      return { x: rx, y: ry, r: p.r };
    });

    const w = maxX - minX;
    const h = maxY - minY;
    if (w > roomW - marginMm * 2 || h > roomH - marginMm * 2) continue;

    if (!hasObs) {
      // Rectangular room: center cleanly!
      return {
        fits: true,
        rotDeg,
        offsetXmm: (roomW - w) * 0.5 - minX,
        offsetYmm: (roomH - h) * 0.5 - minY,
        overflowCount: 0,
      };
    }

    // Room with obstacles: search translations in 100mm grid steps
    const txMin = marginMm - minX;
    const txMax = roomW - marginMm - maxX;
    const tyMin = marginMm - minY;
    const tyMax = roomH - marginMm - maxY;
    const step = 100;

    for (let tx = txMin; tx <= txMax + 1; tx += step) {
      for (let ty = tyMin; ty <= tyMax + 1; ty += step) {
        let ok = true;
        for (let k = 0; k < rotated.length; k++) {
          const p = rotated[k];
          const wx = p.x + tx;
          const wy = p.y + ty;
          const col = Math.floor(wx / mmPerCell);
          const row = Math.floor(wy / mmPerCell);
          if (col < 0 || row < 0 || col >= room.cols || row >= room.rows) {
            ok = false; break;
          }
          if (room.grid[row * room.cols + col]) {
            ok = false; break;
          }
          if (p.r > marginMm && freeMap[row * room.cols + col] < p.r - mmPerCell * 0.5) {
            ok = false; break;
          }
        }
        if (ok) {
          return { fits: true, rotDeg, offsetXmm: tx, offsetYmm: ty, overflowCount: 0 };
        }
      }
    }
  }

  // Does not fit: center at 0° anyway for visual preview
  return {
    fits: false,
    rotDeg: 0,
    offsetXmm: roomW * 0.5 - geom.bounds.cx,
    offsetYmm: roomH * 0.5 - geom.bounds.cy,
    overflowCount: 1,
  };
}

/**
 * Check if track in its CURRENT user rotation/offset fits inside the room.
 */
export function checkPlacedTrackInRoom(geom, room) {
  const roomW = room.widthM * 1000;
  const roomH = room.depthM * 1000;
  if (roomW <= 0 || roomH <= 0) return { fits: true, overflowCount: 0 };
  const samples = geom.samples || [];
  if (samples.length === 0) return { fits: true, overflowCount: 0 };

  const rad = ((room.rotationDeg || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const tx = room.offsetXmm || 0;
  const ty = room.offsetYmm || 0;
  const mmPerCell = room.cellCm * 10;

  let overflow = 0;
  const stride = Math.max(1, Math.floor(samples.length / 200));
  for (let i = 0; i < samples.length; i += stride) {
    const s = samples[i];
    const padL = s.widthLeftMm + (s.railLeft ? 10 : 0);
    const padR = s.widthRightMm + (s.railRight ? 10 : 0);
    const edges = [
      [s.x - s.rnx * padL, s.y - s.rny * padL],
      [s.x + s.rnx * padR, s.y + s.rny * padR],
    ];
    for (const [ex, ey] of edges) {
      const wx = ex * cos - ey * sin + tx;
      const wy = ex * sin + ey * cos + ty;
      if (wx < 0 || wy < 0 || wx > roomW || wy > roomH) {
        overflow++;
        continue;
      }
      const c = Math.min(room.cols - 1, Math.max(0, Math.floor(wx / mmPerCell)));
      const r = Math.min(room.rows - 1, Math.max(0, Math.floor(wy / mmPerCell)));
      if (room.grid[r * room.cols + c]) overflow++;
    }
  }
  return { fits: overflow === 0, overflowCount: overflow };
}

/**
 * Interactive Room Designer canvas controller.
 */
export class RoomDesignerUI {
  constructor(canvas, getRoom, onChange) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.getRoom = getRoom;
    this.onChange = onChange;
    this.mode = 'obstacle'; // 'obstacle' | 'floor'
    this.tool = 'brush'; // 'brush' | 'rect'
    this.brushCm = 20;
    this.history = [];
    this.dragging = false;
    this.anchor = null;
    this.hoverCell = null;
    this.lastFitResult = null;
    this.currentGeom = null;

    this._bindEvents();
  }

  _bindEvents() {
    const c = this.canvas;
    const toCell = (e) => {
      const rect = c.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const px = (e.clientX - rect.left) * dpr;
      const py = (e.clientY - rect.top) * dpr;
      const room = this.getRoom();
      const vp = this._viewport(room);
      const col = Math.floor((px - vp.ox) / vp.cellPx);
      const row = Math.floor((py - vp.oy) / vp.cellPx);
      if (col < 0 || row < 0 || col >= room.cols || row >= room.rows) return null;
      return { col, row };
    };

    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      const cell = toCell(e);
      if (!cell) return;
      this.pushUndo();
      this.dragging = true;
      if (this.tool === 'rect') {
        this.anchor = cell;
      } else {
        this._paintBrush(cell.col, cell.row);
      }
      this.hoverCell = cell;
      this.render();
    });

    c.addEventListener('pointermove', (e) => {
      const cell = toCell(e);
      this.hoverCell = cell;
      if (this.dragging && cell && this.tool === 'brush') {
        this._paintBrush(cell.col, cell.row);
      }
      this.render();
    });

    const endDrag = () => {
      if (!this.dragging) return;
      if (this.tool === 'rect' && this.anchor && this.hoverCell) {
        this._paintRect(this.anchor, this.hoverCell);
      }
      this.dragging = false;
      this.anchor = null;
      const room = this.getRoom();
      saveRoom(room);
      if (this.currentGeom) {
        this.lastFitResult = fitTrackInRoom(this.currentGeom, room);
      }
      this.onChange();
      this.render();
    };
    c.addEventListener('pointerup', endDrag);
    c.addEventListener('pointercancel', endDrag);
    c.addEventListener('pointerleave', () => { if (!this.dragging) { this.hoverCell = null; this.render(); } });
  }

  pushUndo() {
    const room = this.getRoom();
    this.history.push(new Uint8Array(room.grid));
    if (this.history.length > 25) this.history.shift();
  }

  undo() {
    if (!this.history.length) return;
    const room = this.getRoom();
    const prev = this.history.pop();
    if (prev.length === room.grid.length) room.grid = prev;
    saveRoom(room);
    this.onChange();
    this.render();
  }

  _paintBrush(col, row) {
    const room = this.getRoom();
    const val = this.mode === 'obstacle' ? 1 : 0;
    const radCells = Math.max(0, Math.floor((this.brushCm / room.cellCm - 1) / 2));
    for (let r = row - radCells; r <= row + radCells; r++) {
      for (let c = col - radCells; c <= col + radCells; c++) {
        if (r >= 0 && r < room.rows && c >= 0 && c < room.cols) {
          room.grid[r * room.cols + c] = val;
        }
      }
    }
  }

  _paintRect(a, b) {
    const room = this.getRoom();
    const val = this.mode === 'obstacle' ? 1 : 0;
    const c0 = Math.min(a.col, b.col), c1 = Math.max(a.col, b.col);
    const r0 = Math.min(a.row, b.row), r1 = Math.max(a.row, b.row);
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        room.grid[r * room.cols + c] = val;
      }
    }
  }

  setTrackGeometry(geom) {
    this.currentGeom = geom;
    this.lastFitResult = geom ? fitTrackInRoom(geom, this.getRoom()) : null;
  }

  _viewport(room) {
    const w = this.canvas.width;
    const h = this.canvas.height;
    const pad = 44 * (window.devicePixelRatio || 1);
    const cellPx = Math.max(2, Math.min((w - pad * 2) / room.cols, (h - pad * 2) / room.rows));
    const rw = room.cols * cellPx;
    const rh = room.rows * cellPx;
    return { ox: (w - rw) * 0.5, oy: (h - rh) * 0.5, cellPx, rw, rh };
  }

  render() {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    const dpr = window.devicePixelRatio || 1;
    const targetW = Math.round(rect.width * dpr);
    const targetH = Math.round(rect.height * dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    const ctx = this.ctx;
    const room = this.getRoom();
    ctx.clearRect(0, 0, targetW, targetH);
    ctx.fillStyle = '#14181f';
    ctx.fillRect(0, 0, targetW, targetH);

    const vp = this._viewport(room);

    // Floor base
    ctx.fillStyle = '#242a34';
    ctx.fillRect(vp.ox, vp.oy, vp.rw, vp.rh);

    // Cells
    for (let r = 0; r < room.rows; r++) {
      for (let c = 0; c < room.cols; c++) {
        if (room.grid[r * room.cols + c]) {
          ctx.fillStyle = 'rgba(217, 56, 56, 0.55)';
          ctx.fillRect(vp.ox + c * vp.cellPx, vp.oy + r * vp.cellPx, vp.cellPx, vp.cellPx);
        }
      }
    }

    // 10 cm / 50 cm grid
    ctx.lineWidth = 1;
    for (let c = 0; c <= room.cols; c++) {
      ctx.strokeStyle = c % 5 === 0 ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.06)';
      ctx.beginPath();
      ctx.moveTo(vp.ox + c * vp.cellPx, vp.oy);
      ctx.lineTo(vp.ox + c * vp.cellPx, vp.oy + vp.rh);
      ctx.stroke();
    }
    for (let r = 0; r <= room.rows; r++) {
      ctx.strokeStyle = r % 5 === 0 ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.06)';
      ctx.beginPath();
      ctx.moveTo(vp.ox, vp.oy + r * vp.cellPx);
      ctx.lineTo(vp.ox + vp.rw, vp.oy + r * vp.cellPx);
      ctx.stroke();
    }

    // Room wall border
    ctx.strokeStyle = '#9aa4b2';
    ctx.lineWidth = 2.5 * dpr;
    ctx.strokeRect(vp.ox, vp.oy, vp.rw, vp.rh);

    // Preview rectangle tool drag
    if (this.dragging && this.tool === 'rect' && this.anchor && this.hoverCell) {
      const c0 = Math.min(this.anchor.col, this.hoverCell.col);
      const c1 = Math.max(this.anchor.col, this.hoverCell.col);
      const r0 = Math.min(this.anchor.row, this.hoverCell.row);
      const r1 = Math.max(this.anchor.row, this.hoverCell.row);
      ctx.fillStyle = this.mode === 'obstacle' ? 'rgba(230,57,70,0.4)' : 'rgba(34,197,94,0.35)';
      ctx.fillRect(vp.ox + c0 * vp.cellPx, vp.oy + r0 * vp.cellPx, (c1 - c0 + 1) * vp.cellPx, (r1 - r0 + 1) * vp.cellPx);
    }

    // Overlay fitted current track preview
    if (this.currentGeom && this.lastFitResult) {
      const mmToPx = vp.cellPx / (room.cellCm * 10);
      const fit = this.lastFitResult;
      const rad = (fit.rotDeg * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      ctx.save();
      ctx.beginPath();
      for (let i = 0; i < this.currentGeom.samples.length; i++) {
        const s = this.currentGeom.samples[i];
        const wx = s.x * cos - s.y * sin + fit.offsetXmm;
        const wy = s.x * sin + s.y * cos + fit.offsetYmm;
        const sx = vp.ox + wx * mmToPx;
        const sy = vp.oy + wy * mmToPx;
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      if (this.currentGeom.closed) ctx.closePath();
      ctx.lineWidth = Math.max(2, this.currentGeom.totalWidthMm * mmToPx);
      ctx.strokeStyle = fit.fits ? 'rgba(34, 197, 94, 0.35)' : 'rgba(239, 68, 68, 0.45)';
      ctx.stroke();
      ctx.lineWidth = 1.5 * dpr;
      ctx.strokeStyle = fit.fits ? '#4ade80' : '#f87171';
      ctx.stroke();
      ctx.restore();
    }

    // Rulers
    ctx.fillStyle = '#cbd5e1';
    ctx.font = `${12 * dpr}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(`${room.widthM.toFixed(1)} m`, vp.ox + vp.rw * 0.5, vp.oy - 12 * dpr);
    ctx.save();
    ctx.translate(vp.ox - 16 * dpr, vp.oy + vp.rh * 0.5);
    ctx.rotate(-Math.PI * 0.5);
    ctx.fillText(`${room.depthM.toFixed(1)} m`, 0, 0);
    ctx.restore();

    // Status pill bottom
    if (this.lastFitResult) {
      const msg = this.lastFitResult.fits
        ? t('room.fitStatusOk', { rot: this.lastFitResult.rotDeg })
        : t('room.fitStatusFail');
      ctx.fillStyle = this.lastFitResult.fits ? '#4ade80' : '#f87171';
      ctx.font = `${12 * dpr}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(msg, targetW * 0.5, vp.oy + vp.rh + 24 * dpr);
    }
  }
}
