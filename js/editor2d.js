// Interactive High-DPI 2D Track Editor Canvas for SlotTrack v0.1.0
import { t } from './i18n.js';

export class TrackEditor2D {
  constructor(canvas, callbacks) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.cb = callbacks; // { getGeom, getRoom, getSelectedIdx, onSelect, onFitChanged }

    // Camera in world mm (track space centered around track bounds or room)
    this.camX = 0;
    this.camY = 0;
    this.zoom = 0.25; // px per mm (logical CSS pixels)
    this.isPanning = false;
    this.panStart = null;
    this.moved = false;
    this.activePointers = new Map();
    this.lastPinchDist = 0;

    this._bindEvents();
  }

  _bindEvents() {
    const c = this.canvas;

    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.activePointers.size === 1) {
        this.isPanning = true;
        this.moved = false;
        this.panStart = { x: e.clientX, y: e.clientY, cx: this.camX, cy: this.camY };
      } else if (this.activePointers.size === 2) {
        this.isPanning = false;
        const pts = Array.from(this.activePointers.values());
        this.lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      }
    });

    c.addEventListener('pointermove', (e) => {
      if (!this.activePointers.has(e.pointerId)) return;
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (this.activePointers.size === 2) {
        const pts = Array.from(this.activePointers.values());
        const d = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        if (this.lastPinchDist > 5) {
          const factor = d / this.lastPinchDist;
          this.zoom = Math.max(0.05, Math.min(2.5, this.zoom * factor));
          this.render();
        }
        this.lastPinchDist = d;
        return;
      }

      if (this.isPanning && this.panStart) {
        const dx = e.clientX - this.panStart.x;
        const dy = e.clientY - this.panStart.y;
        if (Math.hypot(dx, dy) > 4) this.moved = true;
        this.camX = this.panStart.cx - dx / this.zoom;
        this.camY = this.panStart.cy - dy / this.zoom;
        this.render();
      }
    });

    const onUp = (e) => {
      this.activePointers.delete(e.pointerId);
      if (this.activePointers.size === 0) {
        if (this.isPanning && !this.moved) {
          this._handleTap(e.clientX, e.clientY);
        }
        this.isPanning = false;
        this.panStart = null;
      }
    };
    c.addEventListener('pointerup', onUp);
    c.addEventListener('pointercancel', onUp);

    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      const rect = c.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const wxBefore = this.camX + (mx - rect.width * 0.5) / this.zoom;
      const wyBefore = this.camY + (my - rect.height * 0.5) / this.zoom;
      const factor = e.deltaY < 0 ? 1.13 : 1 / 1.13;
      this.zoom = Math.max(0.05, Math.min(2.5, this.zoom * factor));
      this.camX = wxBefore - (mx - rect.width * 0.5) / this.zoom;
      this.camY = wyBefore - (my - rect.height * 0.5) / this.zoom;
      this.render();
    }, { passive: false });
  }

  _screenToRoomMm(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    return {
      x: this.camX + (mx - rect.width * 0.5) / this.zoom,
      y: this.camY + (my - rect.height * 0.5) / this.zoom,
    };
  }

  _roomToTrackMm(rx, ry, room) {
    const dx = rx - (room.offsetXmm || 0);
    const dy = ry - (room.offsetYmm || 0);
    const rad = -((room.rotationDeg || 0) * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    return { x: dx * cos - dy * sin, y: dx * sin + dy * cos };
  }

  _handleTap(clientX, clientY) {
    const geom = this.cb.getGeom();
    const room = this.cb.getRoom();
    if (!geom || !geom.placedPieces.length) return;

    const rw = this._screenToRoomMm(clientX, clientY);
    const pt = this._roomToTrackMm(rw.x, rw.y, room);

    let bestIdx = -1;
    let bestDist = Infinity;
    for (const pp of geom.placedPieces) {
      for (const s of pp.samples) {
        const d = Math.hypot(pt.x - s.x, pt.y - s.y);
        const hitRad = Math.max(pp.halfWidthMm, s.widthLeftMm, s.widthRightMm) + 28;
        if (d < hitRad && d < bestDist) {
          bestDist = d;
          bestIdx = pp.index;
        }
      }
    }
    this.cb.onSelect(bestIdx);
  }

  fitToView() {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    const geom = this.cb.getGeom();
    const room = this.cb.getRoom();

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const exp = (x, y) => {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    };

    if (room && room.widthM > 0 && room.depthM > 0) {
      exp(0, 0);
      exp(room.widthM * 1000, room.depthM * 1000);
    }

    if (geom && geom.samples.length > 0) {
      const rad = ((room?.rotationDeg || 0) * Math.PI) / 180;
      const cos = Math.cos(rad), sin = Math.sin(rad);
      const tx = room?.offsetXmm || 0, ty = room?.offsetYmm || 0;
      const b = geom.bounds;
      for (const [bx, by] of [[b.minX, b.minY], [b.maxX, b.minY], [b.maxX, b.maxY], [b.minX, b.maxY]]) {
        exp(bx * cos - by * sin + tx, bx * sin + by * cos + ty);
      }
    }

    if (!Number.isFinite(minX)) { minX = -500; minY = -500; maxX = 2000; maxY = 1500; }
    const pad = 160;
    const w = maxX - minX + pad * 2;
    const h = maxY - minY + pad * 2;
    this.camX = (minX + maxX) * 0.5;
    this.camY = (minY + maxY) * 0.5;
    this.zoom = Math.max(0.05, Math.min(1.5, Math.min(rect.width / w, rect.height / h)));
    this.render();
  }

  render() {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    const dpr = window.devicePixelRatio || 1;
    const tw = Math.round(rect.width * dpr);
    const th = Math.round(rect.height * dpr);
    if (this.canvas.width !== tw || this.canvas.height !== th) {
      this.canvas.width = tw;
      this.canvas.height = th;
    }

    const ctx = this.ctx;
    const geom = this.cb.getGeom();
    const room = this.cb.getRoom();
    const selIdx = this.cb.getSelectedIdx();
    const theme = geom?.sys?.theme;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#0f1318';
    ctx.fillRect(0, 0, rect.width, rect.height);

    // Camera transform (logical CSS px)
    ctx.translate(rect.width * 0.5, rect.height * 0.5);
    ctx.scale(this.zoom, this.zoom);
    ctx.translate(-this.camX, -this.camY);

    // World background subtle grid (50 cm)
    const gridMinX = Math.floor((this.camX - rect.width / (2 * this.zoom)) / 500) * 500;
    const gridMaxX = Math.ceil((this.camX + rect.width / (2 * this.zoom)) / 500) * 500;
    const gridMinY = Math.floor((this.camY - rect.height / (2 * this.zoom)) / 500) * 500;
    const gridMaxY = Math.ceil((this.camY + rect.height / (2 * this.zoom)) / 500) * 500;
    ctx.strokeStyle = 'rgba(255,255,255,0.035)';
    ctx.lineWidth = 1 / this.zoom;
    ctx.beginPath();
    for (let gx = gridMinX; gx <= gridMaxX; gx += 500) {
      ctx.moveTo(gx, gridMinY); ctx.lineTo(gx, gridMaxY);
    }
    for (let gy = gridMinY; gy <= gridMaxY; gy += 500) {
      ctx.moveTo(gridMinX, gy); ctx.lineTo(gridMaxX, gy);
    }
    ctx.stroke();

    // Room rectangle & painted obstacles
    if (room && room.widthM > 0 && room.depthM > 0) {
      const rw = room.widthM * 1000;
      const rh = room.depthM * 1000;
      // Subtle warm wood-tinted floor inside room
      ctx.fillStyle = 'rgba(138, 108, 76, 0.14)';
      ctx.fillRect(0, 0, rw, rh);

      // 50cm room grid
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.lineWidth = 1 / this.zoom;
      ctx.beginPath();
      for (let gx = 0; gx <= rw; gx += 500) { ctx.moveTo(gx, 0); ctx.lineTo(gx, rh); }
      for (let gy = 0; gy <= rh; gy += 500) { ctx.moveTo(0, gy); ctx.lineTo(rw, gy); }
      ctx.stroke();

      // Painted obstacles
      const cellMm = room.cellCm * 10;
      ctx.fillStyle = 'rgba(220, 53, 69, 0.36)';
      for (let r = 0; r < room.rows; r++) {
        for (let c = 0; c < room.cols; c++) {
          if (room.grid[r * room.cols + c]) {
            ctx.fillRect(c * cellMm, r * cellMm, cellMm, cellMm);
          }
        }
      }

      // Room border
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 3 / this.zoom;
      ctx.setLineDash([12 / this.zoom, 6 / this.zoom]);
      ctx.strokeRect(0, 0, rw, rh);
      ctx.setLineDash([]);

      // Room dimension labels
      ctx.fillStyle = '#94a3b8';
      ctx.font = `600 ${Math.max(10, 12) / this.zoom}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(`${room.widthM.toFixed(2)} m`, rw * 0.5, -14 / this.zoom);
      ctx.save();
      ctx.translate(-16 / this.zoom, rh * 0.5);
      ctx.rotate(-Math.PI * 0.5);
      ctx.fillText(`${room.depthM.toFixed(2)} m`, 0, 0);
      ctx.restore();
    }

    if (geom && geom.placedPieces.length > 0 && theme) {
      // Transform into track local frame
      ctx.save();
      ctx.translate(room?.offsetXmm || 0, room?.offsetYmm || 0);
      ctx.rotate(((room?.rotationDeg || 0) * Math.PI) / 180);

      // Sort by elevation level so bridges draw ON TOP of lower road!
      const ordered = geom.placedPieces.slice().sort((a, b) => a.level - b.level || a.index - b.index);

      // First pass: soft drop shadow for elevated bridges
      for (const pp of ordered) {
        if (pp.level > 0) this._drawDeck(ctx, pp, 'rgba(0,0,0,0.45)', 0, 18 * pp.level, 18 * pp.level);
      }

      // Second pass: borders, tapered end ramps, curbs, deck, slots, steel rails, guardrails
      for (const pp of ordered) {
        const isSel = pp.index === selIdx;
        this._drawPieceBorders(ctx, pp, geom, theme);
        this._drawPieceDeckAndSlots(ctx, pp, geom, theme, isSel);
        this._drawPieceGuardrails(ctx, pp, geom, theme);
      }

      // Start/finish arrow & elevation badges
      for (const pp of ordered) {
        if (pp.level > 0) {
          const mid = pp.samples[Math.floor(pp.samples.length * 0.5)];
          if (mid) {
            const r = 11 / this.zoom;
            ctx.fillStyle = '#0ea5e9';
            ctx.beginPath();
            ctx.arc(mid.x, mid.y, r, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#fff';
            ctx.font = `700 ${9 / this.zoom}px system-ui, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(`+${pp.level}`, mid.x, mid.y);
          }
        }
      }

      // Flat collision warnings
      for (const cr of geom.crossings) {
        if (!cr.isBridge) {
          ctx.strokeStyle = '#ef4444';
          ctx.lineWidth = 3 / this.zoom;
          const sz = 14 / this.zoom;
          ctx.beginPath();
          ctx.moveTo(cr.x - sz, cr.y - sz); ctx.lineTo(cr.x + sz, cr.y + sz);
          ctx.moveTo(cr.x + sz, cr.y - sz); ctx.lineTo(cr.x - sz, cr.y + sz);
          ctx.stroke();
        }
      }

      // Open end connector cursor & dashed closure gap line
      if (!geom.closed) {
        const e = geom.endPose;
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 2.5 / this.zoom;
        ctx.setLineDash([8 / this.zoom, 6 / this.zoom]);
        ctx.beginPath();
        ctx.moveTo(e.x, e.y);
        ctx.lineTo(0, 0);
        ctx.stroke();
        ctx.setLineDash([]);

        // Glowing end dot
        ctx.fillStyle = '#f59e0b';
        ctx.beginPath();
        ctx.arc(e.x, e.y, 10 / this.zoom, 0, Math.PI * 2);
        ctx.fill();
      }

      // Direction arrow at Start
      ctx.save();
      ctx.translate(22, 0);
      ctx.fillStyle = '#22c55e';
      ctx.beginPath();
      ctx.moveTo(28, 0);
      ctx.lineTo(-10, -20);
      ctx.lineTo(-10, 20);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Track footprint subtle dimension label
      ctx.fillStyle = 'rgba(226,232,240,0.65)';
      ctx.font = `600 ${11 / this.zoom}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(
        `${(geom.bounds.widthMm / 1000).toFixed(2)} × ${(geom.bounds.heightMm / 1000).toFixed(2)} m`,
        geom.bounds.cx,
        geom.bounds.maxY + 28 / this.zoom
      );

      ctx.restore();
    }

    ctx.restore();
  }

  _drawDeck(ctx, pp, fillStyle, extraW = 0, ox = 0, oy = 0) {
    const s = pp.samples;
    if (s.length < 2) return;
    const hw = pp.halfWidthMm + extraW;
    ctx.beginPath();
    for (let i = 0; i < s.length; i++) {
      const px = s[i].x - s[i].rnx * hw + ox;
      const py = s[i].y - s[i].rny * hw + oy;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    for (let i = s.length - 1; i >= 0; i--) {
      ctx.lineTo(s[i].x + s[i].rnx * hw + ox, s[i].y + s[i].rny * hw + oy);
    }
    ctx.closePath();
    ctx.fillStyle = fillStyle;
    ctx.fill();
  }

  _drawStrip(ctx, samples, innerOffset, outerOffset, sideSign, fillStyle, curbMode = null, theme = null) {
    if (samples.length < 2) return;
    ctx.beginPath();
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      ctx.lineTo(s.x + s.rnx * sideSign * innerOffset, s.y + s.rny * sideSign * innerOffset);
    }
    for (let i = samples.length - 1; i >= 0; i--) {
      const s = samples[i];
      ctx.lineTo(s.x + s.rnx * sideSign * outerOffset, s.y + s.rny * sideSign * outerOffset);
    }
    ctx.closePath();
    ctx.fillStyle = fillStyle;
    ctx.fill();

    // Red/white curb squares along inner edge!
    if (curbMode && theme) {
      const curbW = Math.min(18, (outerOffset - innerOffset) * 0.34);
      const total = samples.length - 1;
      for (let i = 0; i < total; i++) {
        const a = samples[i];
        const b = samples[i + 1];
        ctx.beginPath();
        ctx.moveTo(a.x + a.rnx * sideSign * innerOffset, a.y + a.rny * sideSign * innerOffset);
        ctx.lineTo(b.x + b.rnx * sideSign * innerOffset, b.y + b.rny * sideSign * innerOffset);
        ctx.lineTo(b.x + b.rnx * sideSign * (innerOffset + curbW), b.y + b.rny * sideSign * (innerOffset + curbW));
        ctx.lineTo(a.x + a.rnx * sideSign * (innerOffset + curbW), a.y + a.rny * sideSign * (innerOffset + curbW));
        ctx.closePath();
        ctx.fillStyle = i % 2 === 0 ? theme.curbWhite : theme.curbRed;
        ctx.fill();
      }
    }
  }

  _drawTaperRamp(ctx, sample, sideSign, hw, bw, dirSign, theme) {
    // Tapered triangular entry/exit ramp matching SCX reference photos!
    const rampLen = Math.min(130, bw * 2.2);
    const tx = sample.tx * dirSign;
    const ty = sample.ty * dirSign;
    const x0 = sample.x + sample.rnx * sideSign * hw;
    const y0 = sample.y + sample.rny * sideSign * hw;
    const x1 = sample.x + sample.rnx * sideSign * (hw + bw);
    const y1 = sample.y + sample.rny * sideSign * (hw + bw);
    const xt = x0 + tx * rampLen;
    const yt = y0 + ty * rampLen;
    const xs = sample.x + sample.rnx * sideSign * (hw + bw * 0.3) + tx * rampLen * 0.7;
    const ys = sample.y + sample.rny * sideSign * (hw + bw * 0.3) + ty * rampLen * 0.7;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.lineTo(xs, ys);
    ctx.lineTo(xt, yt);
    ctx.closePath();
    ctx.fillStyle = theme.borderColor;
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.4)';
    ctx.lineWidth = 1.2 / this.zoom;
    ctx.stroke();
  }

  _drawPieceBorders(ctx, pp, geom, theme) {
    const hw = pp.halfWidthMm;
    const bw = geom.borderWidthMm;
    if (pp.borderLeft) {
      this._drawStrip(ctx, pp.samples, hw, hw + bw, -1, theme.borderColor, true, theme);
      if (pp.endRamps.leftStart) this._drawTaperRamp(ctx, pp.samples[0], -1, hw, bw, -1, theme);
      if (pp.endRamps.leftEnd) this._drawTaperRamp(ctx, pp.samples[pp.samples.length - 1], -1, hw, bw, 1, theme);
    }
    if (pp.borderRight) {
      this._drawStrip(ctx, pp.samples, hw, hw + bw, 1, theme.borderColor, true, theme);
      if (pp.endRamps.rightStart) this._drawTaperRamp(ctx, pp.samples[0], 1, hw, bw, -1, theme);
      if (pp.endRamps.rightEnd) this._drawTaperRamp(ctx, pp.samples[pp.samples.length - 1], 1, hw, bw, 1, theme);
    }
  }

  _drawPieceDeckAndSlots(ctx, pp, geom, theme, isSel) {
    const s = pp.samples;
    if (s.length < 2) return;

    // Deck body
    this._drawDeck(ctx, pp, theme.deckColor);

    // Subtle joint seam border & selection highlight
    const hw = pp.halfWidthMm;
    ctx.beginPath();
    for (let i = 0; i < s.length; i++) {
      const px = s[i].x - s[i].rnx * hw;
      const py = s[i].y - s[i].rny * hw;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    for (let i = s.length - 1; i >= 0; i--) {
      ctx.lineTo(s[i].x + s[i].rnx * hw, s[i].y + s[i].rny * hw);
    }
    ctx.closePath();
    if (isSel) {
      ctx.fillStyle = 'rgba(245, 158, 11, 0.25)';
      ctx.fill();
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = Math.max(3, 3.5 / this.zoom);
      ctx.stroke();
    } else {
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.lineWidth = 1.2 / this.zoom;
      ctx.stroke();
    }

    // Power base red side box (matches SCX reference photo 0!)
    if (pp.part.isPowerBase) {
      const mid = s[Math.floor(s.length * 0.5)];
      const bx = mid.x + mid.rnx * (hw + 22);
      const by = mid.y + mid.rny * (hw + 22);
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate((mid.headingDeg * Math.PI) / 180);
      ctx.fillStyle = theme.powerBoxColor;
      ctx.fillRect(-38, -22, 76, 44);
      ctx.strokeStyle = '#111';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(-38, -22, 76, 44);
      ctx.restore();

      // Checkered start/finish line across deck
      const rows = 2;
      const cols = Math.max(6, Math.round((hw * 2) / 18));
      const sqW = 14;
      const sqH = (hw * 2) / cols;
      ctx.save();
      ctx.translate(mid.x, mid.y);
      ctx.rotate((mid.headingDeg * Math.PI) / 180);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          ctx.fillStyle = (r + c) % 2 === 0 ? '#ffffff' : '#111418';
          ctx.fillRect(-sqW + r * sqW, -hw + c * sqH, sqW, sqH);
        }
      }
      ctx.restore();
    }

    // Pit lane bay apron
    if (pp.part.isPitLane) {
      this._drawStrip(ctx, s, hw, hw + 70, 1, 'rgba(30, 41, 59, 0.92)');
      const mid = s[Math.floor(s.length * 0.5)];
      ctx.save();
      ctx.translate(mid.x + mid.rnx * (hw + 35), mid.y + mid.rny * (hw + 35));
      ctx.rotate((mid.headingDeg * Math.PI) / 180);
      ctx.fillStyle = '#fbbf24';
      ctx.font = `700 ${20}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('PIT', 0, 0);
      ctx.restore();
    }

    // Lane slots & brushed metallic conductor rails
    for (let k = 0; k < geom.laneCount; k++) {
      const off = (k - (geom.laneCount - 1) * 0.5) * geom.sys.laneSpacingMm;
      // Steel rails flanking slot
      ctx.strokeStyle = theme.railColor;
      ctx.lineWidth = Math.max(1.2, 7.5);
      ctx.beginPath();
      for (let i = 0; i < s.length; i++) {
        const px = s[i].x + s[i].rnx * off;
        const py = s[i].y + s[i].rny * off;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();

      // Dark slot groove center
      ctx.strokeStyle = '#0d1014';
      ctx.lineWidth = Math.max(1, geom.sys.slotWidthMm + 1.2);
      ctx.stroke();
    }

    // Digital lane changer crossing X/diagonal slot indicators
    if (pp.part.isDigitalSwitch && geom.laneCount >= 2) {
      const a = s[Math.floor(s.length * 0.15)];
      const b = s[Math.floor(s.length * 0.85)];
      const off0 = (-0.5) * geom.sys.laneSpacingMm;
      const off1 = (0.5) * geom.sys.laneSpacingMm;
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 4;
      ctx.beginPath();
      if (pp.part.switchType === 'left' || pp.part.switchType === 'double') {
        ctx.moveTo(a.x + a.rnx * off1, a.y + a.rny * off1);
        ctx.lineTo(b.x + b.rnx * off0, b.y + b.rny * off0);
      }
      if (pp.part.switchType === 'right' || pp.part.switchType === 'double') {
        ctx.moveTo(a.x + a.rnx * off0, a.y + a.rny * off0);
        ctx.lineTo(b.x + b.rnx * off1, b.y + b.rny * off1);
      }
      ctx.stroke();
    }

    // Subtle analog lane-swap X indicator
    if (pp.part.isLaneSwap && geom.laneCount >= 2) {
      const a = s[0];
      const b = s[s.length - 1];
      const off0 = -0.5 * geom.sys.laneSpacingMm;
      const off1 = 0.5 * geom.sys.laneSpacingMm;
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(a.x + a.rnx * off0, a.y + a.rny * off0);
      ctx.lineTo(b.x + b.rnx * off1, b.y + b.rny * off1);
      ctx.moveTo(a.x + a.rnx * off1, a.y + a.rny * off1);
      ctx.lineTo(b.x + b.rnx * off0, b.y + b.rny * off0);
      ctx.stroke();
    }
  }

  _drawPieceGuardrails(ctx, pp, geom, theme) {
    const s = pp.samples;
    if (s.length < 2) return;
    const hw = pp.halfWidthMm;
    const bw = geom.borderWidthMm;

    const drawRail = (sideSign, offset) => {
      ctx.strokeStyle = theme.guardrailColor;
      ctx.lineWidth = Math.max(2.5, 9);
      ctx.lineCap = 'butt';
      ctx.beginPath();
      for (let i = 0; i < s.length; i++) {
        const px = s[i].x + s[i].rnx * sideSign * offset;
        const py = s[i].y + s[i].rny * sideSign * offset;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    };

    if (pp.railLeft) drawRail(-1, hw + (pp.borderLeft ? bw : 0) + 4);
    if (pp.railRight) drawRail(1, hw + (pp.borderRight ? bw : 0) + 4);
  }
}
