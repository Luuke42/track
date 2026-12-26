// SlotTrack v0.3.0 — Main Application Controller
import { APP_VERSION } from './version.js';
import { t, getLang, setLang, applyI18n, onLangChange } from './i18n.js';
import { SYSTEMS, SYSTEM_LIST, PRESETS, FALLBACK_PRESET_ID, getSystem, getPart, makePiece } from './catalog.js';
import {
  buildTrackGeometry,
  autoApplyBorders,
  autoCloseTrack,
  encodeTrackShare,
  decodeTrackShare,
} from './geometry.js';
import {
  loadRoom,
  saveRoom,
  resizeRoom,
  roomFreeAreaSqm,
  applyRoomTemplate,
  fitTrackInRoom,
  checkPlacedTrackInRoom,
  RoomDesignerUI,
} from './room.js';
import {
  loadInventory,
  saveInventory,
  isInventoryEmpty,
  getInventoryTotal,
  computeInventoryUsage,
  generateRandomTrack,
} from './randomizer.js';
import { TrackEditor2D } from './editor2d.js';
import { Drive3DController, CAMERA_MODES, DEFAULT_CAM_SETTINGS } from './drive3d.js';
import { DEFAULT_CAR_PARAMS } from './physics.js';

const STATE_KEY = 'slottrack.state';
const CAR_KEY = 'slottrack.carParams';
const CAM_KEY = 'slottrack.camSettings';

// Application State
const state = {
  view: 'editor',
  systemId: 'scx-analog',
  laneCount: 2,
  presetId: FALLBACK_PRESET_ID,
  pieces: [],
  selectedIdx: -1,
  paletteCat: 'straights',
  room: loadRoom(),
  inventory: {},
  carParams: { ...DEFAULT_CAR_PARAMS },
  camSettings: { ...DEFAULT_CAM_SETTINGS },
  undoStack: [],
  redoStack: [],
  geom: null,
};

let editor2d = null;
let roomUI = null;
let drive3d = null;
let toastTimer = 0;

// Helpers
const $ = (id) => document.getElementById(id);

function showToast(msg, ms = 2600) {
  const el = $('toast');
  if (!el) return;
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, ms);
}

function showModal(title, msg, buttons) {
  $('modal-title').textContent = title;
  $('modal-msg').textContent = msg;
  const host = $('modal-actions');
  host.innerHTML = '';
  for (const [label, cls, cb] of buttons) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `tool-btn ${cls || ''}`;
    b.textContent = label;
    b.addEventListener('click', () => {
      $('modal-backdrop').hidden = true;
      if (cb) cb();
    });
    host.appendChild(b);
  }
  $('modal-backdrop').hidden = false;
}

function pushUndo() {
  state.undoStack.push(JSON.stringify({ pieces: state.pieces, systemId: state.systemId, laneCount: state.laneCount }));
  if (state.undoStack.length > 40) state.undoStack.shift();
  state.redoStack = [];
}

function saveState() {
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify({
      systemId: state.systemId,
      laneCount: state.laneCount,
      presetId: state.presetId,
      pieces: state.pieces,
    }));
    localStorage.setItem(CAR_KEY, JSON.stringify(state.carParams));
    localStorage.setItem(CAM_KEY, JSON.stringify(state.camSettings));
  } catch (_) { /* ignore */ }
}

function loadInitialState() {
  try {
    const cp = JSON.parse(localStorage.getItem(CAR_KEY) || 'null');
    if (cp) Object.assign(state.carParams, cp);
    const cs = JSON.parse(localStorage.getItem(CAM_KEY) || 'null');
    if (cs) Object.assign(state.camSettings, cs);
  } catch (_) { /* ignore */ }

  // Priority 1: URL hash share link
  if (location.hash && location.hash.startsWith('#track=')) {
    const decoded = decodeTrackShare(location.hash.slice(7));
    if (decoded && SYSTEMS[decoded.systemId]) {
      const sys = getSystem(decoded.systemId);
      const validPieces = sanitizePieces(sys, decoded.pieces);
      if (validPieces.length > 0) {
        state.systemId = decoded.systemId;
        state.laneCount = decoded.laneCount || 2;
        state.presetId = '';
        state.pieces = validPieces;
        if (decoded.roomDims) resizeRoom(state.room, decoded.roomDims.widthM, decoded.roomDims.depthM);
        state.inventory = loadInventory(sys);
        recomputeGeometry(true);
        if (isGeomDriveable(state.geom)) return;
      }
    }
  }

  // Priority 2: localStorage
  try {
    const saved = JSON.parse(localStorage.getItem(STATE_KEY) || 'null');
    if (saved && SYSTEMS[saved.systemId] && Array.isArray(saved.pieces) && saved.pieces.length > 0) {
      const sys = getSystem(saved.systemId);
      const validPieces = sanitizePieces(sys, saved.pieces);
      if (validPieces.length > 0) {
        state.systemId = saved.systemId;
        state.laneCount = saved.laneCount || 2;
        state.presetId = saved.presetId || '';
        state.pieces = validPieces;
        state.inventory = loadInventory(sys);
        recomputeGeometry(true);
        if (isGeomDriveable(state.geom)) return;
      }
    }
  } catch (_) { /* ignore */ }

  // Priority 3: Photo-matched SCX fallback circuit (33224.jpg)
  loadPreset(FALLBACK_PRESET_ID, false);
}

function sanitizePieces(sys, pieces) {
  if (!sys || !Array.isArray(pieces)) return [];
  return pieces.filter((p) => p && typeof p.partId === 'string' && Boolean(getPart(sys, p.partId)));
}

function isGeomDriveable(geom) {
  return Boolean(
    geom &&
    geom.sys &&
    Array.isArray(geom.placedPieces) &&
    geom.placedPieces.length > 0 &&
    Array.isArray(geom.laneSamples?.[0]) &&
    geom.laneSamples[0].length >= 2
  );
}

function loadPreset(presetId, saveAndRefresh = true) {
  const preset = PRESETS.find((p) => p.id === presetId) || PRESETS[0];
  state.presetId = preset.id;
  state.systemId = preset.systemId;
  state.laneCount = preset.laneCount;
  state.pieces = preset.build();
  state.selectedIdx = -1;
  state.inventory = loadInventory(getSystem(state.systemId));

  recomputeGeometry(true);
  // Auto-fit track nicely inside room if room is big enough
  const fit = fitTrackInRoom(state.geom, state.room);
  if (fit.fits) {
    state.room.rotationDeg = fit.rotDeg;
    state.room.offsetXmm = fit.offsetXmm;
    state.room.offsetYmm = fit.offsetYmm;
  } else {
    state.room.rotationDeg = 0;
    state.room.offsetXmm = state.room.widthM * 500 - state.geom.bounds.cx;
    state.room.offsetYmm = state.room.depthM * 500 - state.geom.bounds.cy;
  }
  saveRoom(state.room);
  if (saveAndRefresh) {
    syncControls();
    renderAll();
    if (editor2d) editor2d.fitToView();
    saveState();
  }
}

function recomputeGeometry(skipFitUpdate = false) {
  const sys = getSystem(state.systemId);
  state.geom = buildTrackGeometry({ systemId: state.systemId, laneCount: state.laneCount, pieces: state.pieces }, sys);
  if (!skipFitUpdate && roomUI) roomUI.setTrackGeometry(state.geom);
  saveState();
}

function switchSystem(newSystemId) {
  const sys = getSystem(newSystemId);
  pushUndo();
  state.systemId = sys.id;
  if (state.laneCount > sys.maxParallelTracks * 2) state.laneCount = 2;
  state.inventory = loadInventory(sys);

  // If a preset matches this system, load it cleanly; otherwise remap basic pieces
  const preset = PRESETS.find((p) => p.systemId === sys.id);
  if (preset) {
    state.presetId = preset.id;
    state.laneCount = preset.laneCount;
    state.pieces = preset.build();
  } else {
    state.pieces = [makePiece(sys.powerBaseId), makePiece(sys.standardStraightId)];
  }
  state.selectedIdx = -1;
  recomputeGeometry();
  const fit = fitTrackInRoom(state.geom, state.room);
  state.room.rotationDeg = fit.rotDeg;
  state.room.offsetXmm = fit.offsetXmm;
  state.room.offsetYmm = fit.offsetYmm;
  saveRoom(state.room);
  syncControls();
  renderAll();
  if (editor2d) editor2d.fitToView();
}

function switchView(nextView) {
  if (state.view === nextView) return;
  if (state.view === 'drive' && drive3d) drive3d.stop();

  state.view = nextView;
  document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.view === nextView));
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${nextView}`));

  if (nextView === 'editor') {
    setTimeout(() => { if (editor2d) { editor2d.render(); } }, 20);
  } else if (nextView === 'room') {
    if (roomUI) {
      roomUI.setTrackGeometry(state.geom);
      $('inp-room-w').value = state.room.widthM;
      $('inp-room-d').value = state.room.depthM;
      $('room-area').textContent = t('room.area', { area: roomFreeAreaSqm(state.room).toFixed(2) });
      setTimeout(() => roomUI.render(), 20);
    }
  } else if (nextView === 'inventory') {
    renderInventory();
  } else if (nextView === 'bom') {
    renderBOM();
  } else if (nextView === 'drive') {
    openDrive3D();
  }
}

async function openDrive3D() {
  const errEl = $('drive-error');
  const errMsgEl = $('drive-error-msg');
  if (errEl) errEl.hidden = true;
  $('drive-loading').hidden = false;

  if (!isGeomDriveable(state.geom)) {
    loadPreset(FALLBACK_PRESET_ID, true);
    showToast(t('drive.fallbackLoaded'));
  }

  try {
    if (!drive3d) {
      drive3d = new Drive3DController($('drive-canvas'), {
        onTelemetry: updateTelemetryHUD,
        onCameraModeChange: (mode) => {
          state.camSettings.mode = mode;
          $('sel-cam-mode').value = mode;
          saveState();
        },
        onReset: (mode) => {
          showToast(t(mode === 'reslotted' ? 'drive.reslotted' : 'drive.resetDone'), 1400);
        },
        onReady: () => {
          $('drive-loading').hidden = true;
        },
      });
    }
    const touchLaneBtn = $('btn-touch-lane');
    if (touchLaneBtn) touchLaneBtn.hidden = !state.geom?.sys?.isDigital;
    drive3d.setCarParams(state.carParams);
    drive3d.setCamSettings(state.camSettings);
    syncDriveDrawers();

    try {
      await drive3d.load(state.geom, state.room);
    } catch (loadErr) {
      if (state.presetId !== FALLBACK_PRESET_ID) {
        console.warn('3D track load failed, retrying with fallback circuit:', loadErr);
        loadPreset(FALLBACK_PRESET_ID, true);
        if (touchLaneBtn) touchLaneBtn.hidden = !state.geom?.sys?.isDigital;
        await drive3d.load(state.geom, state.room);
        showToast(t('drive.fallbackLoaded'));
      } else {
        throw loadErr;
      }
    }
    drive3d.start();
  } catch (err) {
    console.error(err);
    $('drive-loading').hidden = true;
    const msg = String(err?.message || err);
    if (errMsgEl) errMsgEl.textContent = msg;
    if (errEl) errEl.hidden = false;
    showToast(msg);
  }
}

function updateTelemetryHUD(tel) {
  $('tele-speed').textContent = tel.speedKmh;
  $('tele-lap').textContent = tel.lap;
  $('tele-time').textContent = tel.currentLapS.toFixed(2);
  $('tele-best').textContent = tel.bestLapS !== null ? `${tel.bestLapS.toFixed(2)}s` : '—';
  $('tele-drift').textContent = `${Math.round(tel.driftDeg)}°`;
  $('tele-lane').textContent = tel.lane;
  $('tele-deslot').hidden = !tel.deslotted;
}

// ---------- UI Rendering ----------
function syncControls() {
  const sys = getSystem(state.systemId);
  $('app-version').textContent = `v${APP_VERSION}`;

  const selSys = $('sel-system');
  selSys.innerHTML = SYSTEM_LIST.map((s) => `<option value="${s.id}">${s.name}</option>`).join('');
  selSys.value = state.systemId;

  const selLanes = $('sel-lanes');
  const opts = [];
  for (let p = 1; p <= sys.maxParallelTracks; p++) {
    const n = p * 2;
    opts.push(`<option value="${n}">${t('lanes.n', { n })}</option>`);
  }
  selLanes.innerHTML = opts.join('');
  selLanes.value = String(state.laneCount);

  const selPreset = $('sel-preset');
  selPreset.innerHTML = PRESETS.map((p) => `<option value="${p.id}">${t(p.nameKey)}</option>`).join('');
  selPreset.value = state.presetId;

  document.querySelectorAll('.lang-btn').forEach((b) => b.classList.toggle('active', b.dataset.lang === getLang()));
  renderPalette();
}

function renderPalette() {
  const sys = getSystem(state.systemId);
  const cats = [
    ['straights', 'cat.straights'],
    ['curves', 'cat.curves'],
    ['special', 'cat.special'],
    ...(sys.isDigital ? [['digital', 'cat.digital']] : []),
    ['borders', 'cat.borders'],
  ];
  if (!cats.some(([id]) => id === state.paletteCat)) state.paletteCat = 'straights';

  const catHost = $('palette-cats');
  catHost.innerHTML = cats.map(([id, key]) =>
    `<button type="button" class="cat-tab ${id === state.paletteCat ? 'active' : ''}" data-cat="${id}">${t(key)}</button>`
  ).join('');
  catHost.querySelectorAll('.cat-tab').forEach((b) => {
    b.addEventListener('click', () => { state.paletteCat = b.dataset.cat; renderPalette(); });
  });

  const list = $('palette-list');
  if (state.paletteCat === 'borders') {
    list.innerHTML = `
      <p class="palette-tip">${t('ed.bordersTip')}</p>
      <button type="button" class="tool-btn full-w" data-bulk="curves-on">${t('ed.allBordersOn')}</button>
      <button type="button" class="tool-btn full-w" data-bulk="borders-off">${t('ed.allBordersOff')}</button>
      <button type="button" class="tool-btn full-w" data-bulk="rails-on">${t('ed.allRailsOn')}</button>
      <button type="button" class="tool-btn full-w" data-bulk="rails-off">${t('ed.allRailsOff')}</button>
      <div class="part-card"><div class="part-name">${t('part.border_outer')}</div><div class="part-meta"><span>${sys.borderArt.outer}</span><span>+${sys.borderWidthMm} mm</span></div></div>
      <div class="part-card"><div class="part-name">${t('part.border_inner')}</div><div class="part-meta"><span>${sys.borderArt.inner}</span><span>+${sys.borderWidthMm} mm</span></div></div>
      <div class="part-card"><div class="part-name">${t('part.border_end')}</div><div class="part-meta"><span>${sys.borderArt.end}</span><span>auto</span></div></div>
      <div class="part-card"><div class="part-name">${t('part.guardrail')}</div><div class="part-meta"><span>${sys.borderArt.guardrail}</span><span>clip-on</span></div></div>
    `;
    list.querySelectorAll('[data-bulk]').forEach((b) => {
      b.addEventListener('click', () => {
        pushUndo();
        const mode = b.dataset.bulk;
        if (mode === 'curves-on') autoApplyBorders({ pieces: state.pieces }, sys);
        else if (mode === 'borders-off') state.pieces.forEach((p) => { p.borderOuter = false; p.borderInner = false; });
        else if (mode === 'rails-on') state.pieces.forEach((p) => { const pt = getPart(sys, p.partId); if (pt && pt.kind === 'curve') p.guardrailOuter = true; });
        else if (mode === 'rails-off') state.pieces.forEach((p) => { p.guardrailOuter = false; p.guardrailInner = false; });
        recomputeGeometry();
        renderAll();
      });
    });
    return;
  }

  const parts = sys.parts.filter((p) => p.category === state.paletteCat);
  list.innerHTML = (state.paletteCat === 'curves' ? `<p class="palette-tip">${t('ed.curveHint')}</p>` : '') +
    parts.map((p) => {
      const dim = p.kind === 'straight' ? `${p.lengthMm} mm` : `R${p.radiusTier} (${Math.round(p.radiusMm)} mm) · ${p.angleDeg}°`;
      if (p.kind === 'curve') {
        return `<div class="part-card" data-part="${p.id}">
          <div class="part-card-top"><span class="part-name">${t(p.nameKey)}</span></div>
          <div class="part-meta"><span>${p.artNo}</span><span>${dim}</span></div>
          <div class="part-lr-row">
            <button type="button" class="mini-btn" data-add="${p.id}" data-dir="-1">↶ ${t('ed.left')}</button>
            <button type="button" class="mini-btn" data-add="${p.id}" data-dir="1">${t('ed.right')} ↷</button>
          </div>
        </div>`;
      }
      return `<div class="part-card" data-add="${p.id}" data-dir="1">
        <div class="part-card-top"><span class="part-name">${t(p.nameKey)}</span></div>
        <div class="part-meta"><span>${p.artNo}</span><span>${dim}</span></div>
      </div>`;
    }).join('');

  list.querySelectorAll('[data-add]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const partId = el.dataset.add;
      const dir = Number(el.dataset.dir) || 1;
      const part = getPart(sys, partId);
      if (!part) return;
      pushUndo();
      const isCurve = part.kind === 'curve';
      state.pieces.push(makePiece(partId, {
        dir,
        borderOuter: isCurve,
        guardrailOuter: isCurve,
      }));
      state.selectedIdx = state.pieces.length - 1;
      recomputeGeometry();
      renderAll();
    });
  });
}

function renderInspector() {
  const host = $('inspector-body');
  const idx = state.selectedIdx;
  const geom = state.geom;
  if (!geom || idx < 0 || idx >= state.pieces.length) {
    host.innerHTML = `<p class="palette-tip">${t('ed.noneSelected')}</p>`;
    return;
  }
  const pc = state.pieces[idx];
  const part = getPart(geom.sys, pc.partId);
  if (!part) return;

  const isCurve = part.kind === 'curve';
  const dim = isCurve ? `R${part.radiusTier} · ${part.angleDeg}° (${pc.dir === 1 ? t('ed.right') : t('ed.left')})` : `${part.lengthMm} mm`;

  host.innerHTML = `
    <div class="ins-title">#${idx + 1} · ${t(part.nameKey)}</div>
    <div class="ins-sub">${part.artNo} · ${dim} · ${t('ed.level', { l: pc.level || 0 })}</div>
    <div class="ins-grid">
      ${isCurve ? `<button type="button" class="tool-btn" id="ins-flip">${t('ed.flipDir')}</button>` : '<div></div>'}
      <button type="button" class="tool-btn" id="ins-dup">${t('ed.insertAfter')}</button>
      <button type="button" class="tool-btn" id="ins-elev-dn">${t('ed.elevDown')}</button>
      <button type="button" class="tool-btn" id="ins-elev-up">${t('ed.elevUp')}</button>
      <button type="button" class="tool-btn" id="ins-prev">← ${t('ed.movePrev')}</button>
      <button type="button" class="tool-btn" id="ins-next">${t('ed.moveNext')} →</button>
    </div>
    <label class="toggle-row"><span>${t('ed.borderOuter')}</span><input type="checkbox" id="ins-bo" ${pc.borderOuter ? 'checked' : ''}></label>
    <label class="toggle-row"><span>${t('ed.borderInner')}</span><input type="checkbox" id="ins-bi" ${pc.borderInner ? 'checked' : ''}></label>
    <label class="toggle-row"><span>${t('ed.guardrailOuter')}</span><input type="checkbox" id="ins-ro" ${pc.guardrailOuter ? 'checked' : ''}></label>
    <label class="toggle-row"><span>${t('ed.guardrailInner')}</span><input type="checkbox" id="ins-ri" ${pc.guardrailInner ? 'checked' : ''}></label>
    <button type="button" class="tool-btn danger full-w" id="ins-del">${t('ed.delete')}</button>
  `;

  const apply = (fn) => { pushUndo(); fn(); recomputeGeometry(); renderAll(); };
  $('ins-flip')?.addEventListener('click', () => apply(() => { pc.dir = pc.dir === 1 ? -1 : 1; }));
  $('ins-elev-dn').addEventListener('click', () => apply(() => { pc.level = Math.max(0, (pc.level || 0) - 1); }));
  $('ins-elev-up').addEventListener('click', () => apply(() => { pc.level = Math.min(2, (pc.level || 0) + 1); }));
  $('ins-bo').addEventListener('change', (e) => apply(() => { pc.borderOuter = e.target.checked; }));
  $('ins-bi').addEventListener('change', (e) => apply(() => { pc.borderInner = e.target.checked; }));
  $('ins-ro').addEventListener('change', (e) => apply(() => { pc.guardrailOuter = e.target.checked; }));
  $('ins-ri').addEventListener('change', (e) => apply(() => { pc.guardrailInner = e.target.checked; }));
  $('ins-dup').addEventListener('click', () => apply(() => {
    const copy = makePiece(pc.partId, { ...pc });
    state.pieces.splice(idx + 1, 0, copy);
    state.selectedIdx = idx + 1;
  }));
  $('ins-prev').addEventListener('click', () => apply(() => {
    if (idx > 0) {
      [state.pieces[idx - 1], state.pieces[idx]] = [state.pieces[idx], state.pieces[idx - 1]];
      state.selectedIdx = idx - 1;
    }
  }));
  $('ins-next').addEventListener('click', () => apply(() => {
    if (idx < state.pieces.length - 1) {
      [state.pieces[idx + 1], state.pieces[idx]] = [state.pieces[idx], state.pieces[idx + 1]];
      state.selectedIdx = idx + 1;
    }
  }));
  $('ins-del').addEventListener('click', () => apply(() => {
    state.pieces.splice(idx, 1);
    state.selectedIdx = Math.min(state.pieces.length - 1, idx);
  }));
}

function renderStatsStrip() {
  const g = state.geom;
  if (!g) return;
  const r = state.room;
  const laneSummary = g.laneLengthsMm.map((mm, i) => `L${i + 1}: ${(mm / 1000).toFixed(2)}m`).join(' · ');
  const fitCheck = checkPlacedTrackInRoom(g, r);
  const statusBadge = g.closed
    ? `<span class="stat-val badge-ok">✓ ${t('ed.closed')}</span>`
    : `<span class="stat-val badge-warn">${t('ed.open', { gap: g.gapMm.toFixed(0), deg: g.gapDeg.toFixed(0) })}</span>`;
  const collBadge = g.hasFlatCollision
    ? ` <span class="badge-bad">⚠ ${t('ed.overlap')}</span>`
    : (g.bridgeCount > 0 ? ` <span class="badge-ok">· ${t('ed.bridges', { n: g.bridgeCount })}</span>` : '');
  const roomBadge = (r.widthM > 0 && r.depthM > 0)
    ? `<span class="${fitCheck.fits ? 'badge-ok' : 'badge-bad'}">${fitCheck.fits ? '✓ ' + t('stat.fits') : '✗ ' + t('stat.tooTight')}</span>`
    : `<span>${t('stat.noLimit')}</span>`;

  $('stats-strip').innerHTML = `
    <div class="stat-item"><span class="stat-label">${t('stat.length')}:</span><span class="stat-val">${laneSummary}</span></div>
    <div class="stat-item"><span class="stat-label">${t('stat.laneDelta')}:</span><span class="stat-val">${(g.laneDeltaMm / 10).toFixed(1)} cm</span></div>
    <div class="stat-item"><span class="stat-label">${t('stat.footprint')}:</span><span class="stat-val">${(g.bounds.widthMm / 1000).toFixed(2)} × ${(g.bounds.heightMm / 1000).toFixed(2)} m</span></div>
    <div class="stat-item"><span class="stat-label">${t('stat.room')}:</span><span class="stat-val">${r.widthM.toFixed(1)} × ${r.depthM.toFixed(1)} m</span> ${roomBadge}</div>
    <div class="stat-item"><span class="stat-label">${t('stat.status')}:</span>${statusBadge}${collBadge}</div>
    <div class="stat-item"><span class="stat-label">${t('stat.pieces')}:</span><span class="stat-val">${g.bomTotals.totalTrackPieces} (+${g.bomTotals.totalBorders})</span></div>
  `;
}

function renderInventory() {
  const sys = getSystem(state.systemId);
  const usage = computeInventoryUsage(state.geom, sys, state.inventory);
  const tbody = $('inv-tbody');
  tbody.innerHTML = sys.parts.map((p) => {
    const owned = Math.max(0, Math.floor(Number(state.inventory[p.id]) || 0));
    const used = usage.used[p.id] || 0;
    const rest = owned - used;
    const restCls = rest < 0 ? 'badge-bad' : rest === 0 ? '' : 'badge-ok';
    return `<tr>
      <td>${t(p.nameKey)}</td>
      <td>${p.artNo}</td>
      <td>
        <div class="qty-ctrl">
          <button type="button" data-qdec="${p.id}">−</button>
          <input type="number" min="0" max="200" value="${owned}" data-qinp="${p.id}">
          <button type="button" data-qinc="${p.id}">+</button>
        </div>
      </td>
      <td>${used}</td>
      <td class="${restCls}">${rest}</td>
    </tr>`;
  }).join('');

  tbody.querySelectorAll('[data-qdec]').forEach((b) => {
    b.addEventListener('click', () => {
      const id = b.dataset.qdec;
      state.inventory[id] = Math.max(0, (Number(state.inventory[id]) || 0) - 1);
      saveInventory(sys, state.inventory);
      renderInventory();
    });
  });
  tbody.querySelectorAll('[data-qinc]').forEach((b) => {
    b.addEventListener('click', () => {
      const id = b.dataset.qinc;
      state.inventory[id] = Math.min(200, (Number(state.inventory[id]) || 0) + 1);
      saveInventory(sys, state.inventory);
      renderInventory();
    });
  });
  tbody.querySelectorAll('[data-qinp]').forEach((inp) => {
    inp.addEventListener('change', () => {
      const id = inp.dataset.qinp;
      state.inventory[id] = Math.max(0, Math.min(200, Math.floor(Number(inp.value) || 0)));
      saveInventory(sys, state.inventory);
      renderInventory();
    });
  });

  $('inv-total').textContent = t('inv.totalOwned', { n: getInventoryTotal(sys, state.inventory) });
  const maxSlider = $('rand-max');
  $('val-rand-max').textContent = Number(maxSlider.value) >= 60 ? t('inv.unlimited') : maxSlider.value;
}

function renderBOM() {
  const g = state.geom;
  const sys = getSystem(state.systemId);
  if (!g) return;

  $('bom-kpis').innerHTML = `
    <div class="kpi-card"><div class="kpi-val">${g.bomTotals.totalTrackPieces}</div><div class="kpi-label">${t('bom.totalParts')}</div></div>
    <div class="kpi-card"><div class="kpi-val">${g.bomTotals.totalBorders + g.bomTotals.totalEndRamps}</div><div class="kpi-label">${t('bom.totalBorders')}</div></div>
    <div class="kpi-card"><div class="kpi-val">${g.bomTotals.totalRails}</div><div class="kpi-label">${t('bom.totalRails')}</div></div>
    <div class="kpi-card"><div class="kpi-val">${g.bomTotals.bridgePiers}</div><div class="kpi-label">${t('bom.supports')}</div></div>
  `;

  $('bom-lanes').innerHTML = g.laneLengthsMm.map((mm, i) =>
    `<div class="lane-pill">${t('bom.lane', { i: i + 1 })}: <strong>${(mm / 1000).toFixed(2)} m</strong></div>`
  ).join('') + `<div class="lane-pill">${t('stat.laneDelta')}: <strong>${(g.laneDeltaMm / 10).toFixed(1)} cm</strong></div>`;

  $('bom-tbody').innerHTML = g.bom.map((row) => {
    let label;
    if (row.kind === 'border') label = t('bom.borderItem', { side: t(row.sideKey), part: t(row.partNameKey) });
    else label = t(row.nameKey) + (row.extraLabel ? ` — ${row.extraLabel}` : '');
    const owned = Math.max(0, Math.floor(Number(state.inventory[row.id]) || 0));
    const diff = owned - row.count;
    const cls = row.id.startsWith('__') ? '' : (diff < 0 ? 'badge-bad' : 'badge-ok');
    return `<tr>
      <td>${label}</td>
      <td>${row.artNo}</td>
      <td>${t(`cat.${row.category}`)}</td>
      <td><strong>${row.count}</strong></td>
      <td>${row.id.startsWith('__') ? '—' : owned}</td>
      <td class="${cls}">${row.id.startsWith('__') ? '—' : (diff >= 0 ? `+${diff}` : diff)}</td>
    </tr>`;
  }).join('');
}

function renderAll() {
  renderStatsStrip();
  renderInspector();
  if (editor2d) editor2d.render();
  if (state.view === 'inventory') renderInventory();
  if (state.view === 'bom') renderBOM();
  if (state.view === 'room' && roomUI) {
    roomUI.setTrackGeometry(state.geom);
    roomUI.render();
  }
}

function syncDriveDrawers() {
  const cp = state.carParams;
  $('inp-magnet').value = cp.magnetForce;
  $('val-magnet').textContent = `${cp.magnetForce}%`;
  $('inp-weight').value = cp.weightGrams;
  $('val-weight').textContent = `${cp.weightGrams} g`;
  $('inp-speed').value = cp.topSpeedPct;
  $('val-speed').textContent = `${cp.topSpeedPct}%`;
  $('inp-drift').value = cp.maxDriftDeg;
  $('val-drift').textContent = `${cp.maxDriftDeg}°`;
  $('inp-guide').value = cp.guidePosMm;
  $('val-guide').textContent = `${cp.guidePosMm > 0 ? '+' : ''}${cp.guidePosMm} mm`;
  $('inp-nodeslot').checked = Boolean(cp.disableDeslot);

  const laneSel = $('sel-active-lane');
  const laneOpts = [];
  for (let i = 0; i < state.laneCount; i++) laneOpts.push(`<option value="${i}">${t('bom.lane', { i: i + 1 })}</option>`);
  laneSel.innerHTML = laneOpts.join('');
  laneSel.value = String(drive3d?.physics?.activeLane ?? 0);

  const cs = state.camSettings;
  const camSel = $('sel-cam-mode');
  camSel.innerHTML = CAMERA_MODES.map((m) => `<option value="${m}">${t(`drive.cam.${m}`)}</option>`).join('');
  camSel.value = cs.mode;
  $('inp-fov').value = cs.fov;
  $('val-fov').textContent = `${cs.fov}°`;
  $('inp-cam-dist').value = cs.distance;
  $('val-cam-dist').textContent = `${cs.distance.toFixed(2)}×`;
  $('inp-cam-height').value = cs.height;
  $('val-cam-height').textContent = `${cs.height.toFixed(2)}×`;
  $('inp-cam-smooth').value = cs.smoothing;
  $('val-cam-smooth').textContent = `${cs.smoothing.toFixed(2)}s`;
  $('inp-dyn-fov').checked = Boolean(cs.dynamicFov);
  $('sel-floor-mode').value = cs.floorMode;
}

async function runRandomizerFlow() {
  const sys = getSystem(state.systemId);
  if (isInventoryEmpty(sys, state.inventory)) {
    showModal(t('inv.emptyTitle'), t('inv.emptyMsg'), [
      [t('inv.cancel'), '', null],
      [t('inv.emptyLoadStarter'), 'primary', () => {
        state.inventory = { ...sys.starterInventory };
        saveInventory(sys, state.inventory);
        renderInventory();
        runRandomizerFlow();
      }],
    ]);
    return;
  }

  $('rand-progress').hidden = false;
  $('btn-rand-run').disabled = true;
  const maxVal = Number($('rand-max').value);
  const res = await generateRandomTrack(
    sys,
    state.inventory,
    state.room,
    {
      laneCount: state.laneCount,
      bridges: Number($('rand-bridges').value) || 0,
      maxPieces: maxVal >= 60 ? 0 : maxVal,
      includeDigital: $('rand-digital').checked,
      autoBorders: $('rand-borders').checked,
      respectRoom: $('rand-room').checked,
    },
    (p) => { $('rand-progress-bar').style.width = `${Math.round(p * 100)}%`; }
  );
  $('rand-progress').hidden = true;
  $('btn-rand-run').disabled = false;
  $('rand-progress-bar').style.width = '0%';

  if (!res.ok) {
    if (res.reason === 'roomTooSmall') showToast(t('inv.failRoom'));
    else if (res.reason === 'bridgesFailed') showToast(t('inv.failBridges', { n: $('rand-bridges').value }));
    else showToast(t('inv.failNoCurves'));
    return;
  }

  pushUndo();
  state.pieces = res.pieces;
  state.selectedIdx = -1;
  state.room.rotationDeg = res.rotDeg;
  state.room.offsetXmm = res.offsetXmm;
  state.room.offsetYmm = res.offsetYmm;
  saveRoom(state.room);
  recomputeGeometry();
  renderAll();
  showToast(t('inv.generated', { n: res.pieces.length, rest: res.restTotal, rot: res.rotDeg }));
  switchView('editor');
  if (editor2d) editor2d.fitToView();
}

// ---------- Wire Events ----------
function initUI() {
  applyI18n(document);
  loadInitialState();

  editor2d = new TrackEditor2D($('editor-canvas'), {
    getGeom: () => state.geom,
    getRoom: () => state.room,
    getSelectedIdx: () => state.selectedIdx,
    onSelect: (idx) => { state.selectedIdx = idx; renderInspector(); editor2d.render(); },
  });

  roomUI = new RoomDesignerUI($('room-canvas'), () => state.room, () => {
    $('room-area').textContent = t('room.area', { area: roomFreeAreaSqm(state.room).toFixed(2) });
    renderStatsStrip();
    if (editor2d) editor2d.render();
  });

  // Nav tabs
  document.querySelectorAll('.nav-btn').forEach((b) => {
    b.addEventListener('click', () => switchView(b.dataset.view));
  });

  // Language switcher
  document.querySelectorAll('.lang-btn').forEach((b) => {
    b.addEventListener('click', () => setLang(b.dataset.lang));
  });
  onLangChange(() => {
    syncControls();
    renderAll();
    syncDriveDrawers();
    if (state.view === 'room') {
      $('room-area').textContent = t('room.area', { area: roomFreeAreaSqm(state.room).toFixed(2) });
    }
  });

  // Top share / export / import
  $('btn-share').addEventListener('click', async () => {
    const hash = '#track=' + encodeTrackShare(state);
    history.replaceState(null, '', hash);
    try { await navigator.clipboard.writeText(location.href); } catch (_) { /* ignore */ }
    showToast(t('nav.copied'));
  });
  $('btn-export').addEventListener('click', () => {
    const data = JSON.stringify({
      app: 'SlotTrack', version: APP_VERSION,
      systemId: state.systemId, laneCount: state.laneCount,
      room: { widthM: state.room.widthM, depthM: state.room.depthM },
      pieces: state.pieces,
    }, null, 2);
    const blob = new Blob([data], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `slottrack-${state.systemId}.json`;
    a.click();
    showToast(t('nav.exported'));
  });
  $('btn-import').addEventListener('click', () => $('import-file').click());
  $('import-file').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const obj = JSON.parse(await file.text());
      if (!obj || !SYSTEMS[obj.systemId] || !Array.isArray(obj.pieces)) throw new Error('Invalid');
      pushUndo();
      state.systemId = obj.systemId;
      state.laneCount = obj.laneCount || 2;
      state.pieces = obj.pieces;
      if (obj.room?.widthM) resizeRoom(state.room, obj.room.widthM, obj.room.depthM);
      state.inventory = loadInventory(getSystem(state.systemId));
      recomputeGeometry();
      syncControls();
      renderAll();
      editor2d.fitToView();
      showToast(t('nav.imported'));
    } catch (_) {
      showToast(t('nav.importError'));
    }
    e.target.value = '';
  });

  // Editor toolbar
  $('sel-system').addEventListener('change', (e) => switchSystem(e.target.value));
  $('sel-lanes').addEventListener('change', (e) => {
    pushUndo();
    state.laneCount = Number(e.target.value) || 2;
    recomputeGeometry();
    renderAll();
  });
  $('sel-preset').addEventListener('change', (e) => loadPreset(e.target.value, true));
  $('btn-undo').addEventListener('click', () => {
    if (!state.undoStack.length) return;
    state.redoStack.push(JSON.stringify({ pieces: state.pieces, systemId: state.systemId, laneCount: state.laneCount }));
    const prev = JSON.parse(state.undoStack.pop());
    state.pieces = prev.pieces; state.systemId = prev.systemId; state.laneCount = prev.laneCount;
    recomputeGeometry(); syncControls(); renderAll();
  });
  $('btn-redo').addEventListener('click', () => {
    if (!state.redoStack.length) return;
    state.undoStack.push(JSON.stringify({ pieces: state.pieces, systemId: state.systemId, laneCount: state.laneCount }));
    const next = JSON.parse(state.redoStack.pop());
    state.pieces = next.pieces; state.systemId = next.systemId; state.laneCount = next.laneCount;
    recomputeGeometry(); syncControls(); renderAll();
  });
  $('btn-auto-borders').addEventListener('click', () => {
    pushUndo();
    autoApplyBorders({ pieces: state.pieces }, getSystem(state.systemId));
    recomputeGeometry(); renderAll();
    showToast(t('ed.bordersOn'));
  });
  $('btn-auto-close').addEventListener('click', () => {
    pushUndo();
    const added = autoCloseTrack({ pieces: state.pieces, laneCount: state.laneCount }, getSystem(state.systemId));
    recomputeGeometry(); renderAll();
    showToast(added > 0 ? t('ed.autoClosed', { n: added }) : t('ed.autoCloseFail'));
  });
  $('btn-rotate45').addEventListener('click', () => {
    state.room.rotationDeg = ((state.room.rotationDeg || 0) + 45) % 360;
    const fit = fitTrackInRoom(state.geom, state.room);
    if (fit.fits) {
      state.room.offsetXmm = fit.offsetXmm;
      state.room.offsetYmm = fit.offsetYmm;
    }
    saveRoom(state.room);
    renderAll();
    editor2d.fitToView();
  });
  $('btn-fit-room').addEventListener('click', () => {
    const fit = fitTrackInRoom(state.geom, state.room, { fine: true });
    state.room.rotationDeg = fit.rotDeg;
    state.room.offsetXmm = fit.offsetXmm;
    state.room.offsetYmm = fit.offsetYmm;
    saveRoom(state.room);
    renderAll();
    editor2d.fitToView();
    showToast(fit.fits ? t('ed.fitOk', { rot: fit.rotDeg }) : t('ed.fitFail'));
  });
  $('btn-fit-view').addEventListener('click', () => editor2d.fitToView());
  $('btn-clear').addEventListener('click', () => {
    const sys = getSystem(state.systemId);
    pushUndo();
    state.pieces = [makePiece(sys.powerBaseId)];
    state.selectedIdx = 0;
    recomputeGeometry(); renderAll();
    showToast(t('ed.cleared'));
  });
  $('btn-quick-rand').addEventListener('click', () => {
    switchView('inventory');
    runRandomizerFlow();
  });
  $('btn-drive3d').addEventListener('click', () => switchView('drive'));

  // Inventory & Randomizer buttons
  $('btn-inv-starter').addEventListener('click', () => {
    const sys = getSystem(state.systemId);
    state.inventory = { ...sys.starterInventory };
    saveInventory(sys, state.inventory);
    renderInventory();
  });
  $('btn-inv-from-track').addEventListener('click', () => {
    const sys = getSystem(state.systemId);
    const next = {};
    for (const row of state.geom.bom) {
      if (!row.id.startsWith('__')) next[row.id] = (next[row.id] || 0) + row.count;
    }
    state.inventory = next;
    saveInventory(sys, state.inventory);
    renderInventory();
  });
  $('btn-inv-zero').addEventListener('click', () => {
    const sys = getSystem(state.systemId);
    state.inventory = {};
    saveInventory(sys, state.inventory);
    renderInventory();
  });
  $('rand-max').addEventListener('input', (e) => {
    $('val-rand-max').textContent = Number(e.target.value) >= 60 ? t('inv.unlimited') : e.target.value;
  });
  $('btn-rand-run').addEventListener('click', runRandomizerFlow);

  // Room Designer buttons
  $('inp-room-w').addEventListener('change', (e) => {
    resizeRoom(state.room, Number(e.target.value) || 3.5, state.room.depthM);
    roomUI.setTrackGeometry(state.geom);
    $('room-area').textContent = t('room.area', { area: roomFreeAreaSqm(state.room).toFixed(2) });
    roomUI.render(); renderStatsStrip();
  });
  $('inp-room-d').addEventListener('change', (e) => {
    resizeRoom(state.room, state.room.widthM, Number(e.target.value) || 2.5);
    roomUI.setTrackGeometry(state.geom);
    $('room-area').textContent = t('room.area', { area: roomFreeAreaSqm(state.room).toFixed(2) });
    roomUI.render(); renderStatsStrip();
  });
  document.querySelectorAll('[data-rd-mode]').forEach((b) => {
    b.addEventListener('click', () => {
      document.querySelectorAll('[data-rd-mode]').forEach((x) => x.classList.toggle('active', x === b));
      roomUI.mode = b.dataset.rdMode;
    });
  });
  document.querySelectorAll('[data-rd-tool]').forEach((b) => {
    b.addEventListener('click', () => {
      document.querySelectorAll('[data-rd-tool]').forEach((x) => x.classList.toggle('active', x === b));
      roomUI.tool = b.dataset.rdTool;
    });
  });
  $('sel-rd-size').addEventListener('change', (e) => { roomUI.brushCm = Number(e.target.value) || 20; });
  document.querySelectorAll('[data-rd-tpl]').forEach((b) => {
    b.addEventListener('click', () => {
      roomUI.pushUndo();
      applyRoomTemplate(state.room, b.dataset.rdTpl);
      roomUI.setTrackGeometry(state.geom);
      $('room-area').textContent = t('room.area', { area: roomFreeAreaSqm(state.room).toFixed(2) });
      roomUI.render(); renderStatsStrip();
    });
  });
  $('btn-rd-undo').addEventListener('click', () => roomUI.undo());
  $('btn-rd-clear').addEventListener('click', () => {
    roomUI.pushUndo();
    applyRoomTemplate(state.room, 'rect');
    roomUI.setTrackGeometry(state.geom);
    $('room-area').textContent = t('room.area', { area: roomFreeAreaSqm(state.room).toFixed(2) });
    roomUI.render(); renderStatsStrip();
  });

  // BOM buttons
  $('btn-bom-print').addEventListener('click', () => window.print());
  $('btn-bom-csv').addEventListener('click', async () => {
    const lines = ['Part;Article;Category;Needed;Owned'];
    for (const row of state.geom.bom) {
      const label = row.kind === 'border' ? t('bom.borderItem', { side: t(row.sideKey), part: t(row.partNameKey) }) : t(row.nameKey);
      const owned = row.id.startsWith('__') ? '' : (state.inventory[row.id] || 0);
      lines.push(`${label};${row.artNo};${t(`cat.${row.category}`)};${row.count};${owned}`);
    }
    try { await navigator.clipboard.writeText(lines.join('\n')); } catch (_) { /* ignore */ }
    showToast(t('bom.csvCopied'));
  });

  // 3D Driving HUD buttons & drawers
  $('btn-drive-back').addEventListener('click', () => switchView('editor'));
  $('btn-drive-err-back')?.addEventListener('click', () => switchView('editor'));
  $('btn-drive-fallback')?.addEventListener('click', () => {
    loadPreset(FALLBACK_PRESET_ID, true);
    openDrive3D();
  });
  $('btn-cam-toggle').addEventListener('click', () => {
    const d = $('drawer-cam');
    d.hidden = !d.hidden;
    if (!d.hidden) $('drawer-setup').hidden = true;
  });
  $('btn-setup-toggle').addEventListener('click', () => {
    const d = $('drawer-setup');
    d.hidden = !d.hidden;
    if (!d.hidden) $('drawer-cam').hidden = true;
  });
  document.querySelectorAll('.drawer-close').forEach((b) => {
    b.addEventListener('click', () => { $(b.dataset.close).hidden = true; });
  });
  $('btn-audio-toggle').addEventListener('click', (e) => {
    if (!drive3d) return;
    const nextMuted = !drive3d.audio.muted;
    drive3d.setMuted(nextMuted);
    e.currentTarget.classList.toggle('active', !nextMuted);
  });
  $('btn-car-reset').addEventListener('click', (e) => {
    if (!drive3d) return;
    if (e.shiftKey) drive3d.resetCar();
    else drive3d.smartResetCar();
  });

  // Car parameter sliders
  const bindCar = (id, key, valId, fmt) => {
    $(id).addEventListener('input', (e) => {
      const v = Number(e.target.value);
      state.carParams[key] = v;
      $(valId).textContent = fmt(v);
      if (drive3d) drive3d.setCarParams({ [key]: v });
      saveState();
    });
  };
  bindCar('inp-magnet', 'magnetForce', 'val-magnet', (v) => `${v}%`);
  bindCar('inp-weight', 'weightGrams', 'val-weight', (v) => `${v} g`);
  bindCar('inp-speed', 'topSpeedPct', 'val-speed', (v) => `${v}%`);
  bindCar('inp-drift', 'maxDriftDeg', 'val-drift', (v) => `${v}°`);
  bindCar('inp-guide', 'guidePosMm', 'val-guide', (v) => `${v > 0 ? '+' : ''}${v} mm`);
  $('inp-nodeslot').addEventListener('change', (e) => {
    state.carParams.disableDeslot = e.target.checked;
    if (drive3d) drive3d.setCarParams({ disableDeslot: e.target.checked });
    saveState();
  });
  $('sel-active-lane').addEventListener('change', (e) => {
    if (drive3d) drive3d.setLane(Number(e.target.value) || 0);
  });
  $('btn-params-reset').addEventListener('click', () => {
    state.carParams = { ...DEFAULT_CAR_PARAMS };
    if (drive3d) drive3d.setCarParams(state.carParams);
    syncDriveDrawers();
    saveState();
  });

  // Camera controls
  $('sel-cam-mode').addEventListener('change', (e) => {
    state.camSettings.mode = e.target.value;
    if (drive3d) drive3d.setCamSettings({ mode: e.target.value });
    saveState();
  });
  const bindCam = (id, key, valId, fmt) => {
    $(id).addEventListener('input', (e) => {
      const v = Number(e.target.value);
      state.camSettings[key] = v;
      $(valId).textContent = fmt(v);
      if (drive3d) drive3d.setCamSettings({ [key]: v });
      saveState();
    });
  };
  bindCam('inp-fov', 'fov', 'val-fov', (v) => `${v}°`);
  bindCam('inp-cam-dist', 'distance', 'val-cam-dist', (v) => `${v.toFixed(2)}×`);
  bindCam('inp-cam-height', 'height', 'val-cam-height', (v) => `${v.toFixed(2)}×`);
  bindCam('inp-cam-smooth', 'smoothing', 'val-cam-smooth', (v) => `${v.toFixed(2)}s`);
  $('inp-dyn-fov').addEventListener('change', (e) => {
    state.camSettings.dynamicFov = e.target.checked;
    if (drive3d) drive3d.setCamSettings({ dynamicFov: e.target.checked });
    saveState();
  });
  $('sel-floor-mode').addEventListener('change', (e) => {
    state.camSettings.floorMode = e.target.value;
    if (drive3d) drive3d.setCamSettings({ floorMode: e.target.value });
    saveState();
  });

  // Mobile Touch Hand-Controller Trigger (proportional vertical slide!)
  const trig = $('throttle-trigger');
  const fill = $('throttle-fill');
  let trigActive = false;
  const updateTrig = (clientY) => {
    const r = trig.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (r.bottom - clientY) / r.height));
    fill.style.height = `${Math.round(frac * 100)}%`;
    trig.setAttribute('aria-valuenow', String(Math.round(frac * 100)));
    if (drive3d) drive3d.setTouchThrottle(frac);
  };
  trig.addEventListener('pointerdown', (e) => {
    trig.setPointerCapture(e.pointerId);
    trigActive = true;
    updateTrig(e.clientY);
  });
  trig.addEventListener('pointermove', (e) => { if (trigActive) updateTrig(e.clientY); });
  const endTrig = () => {
    trigActive = false;
    fill.style.height = '0%';
    trig.setAttribute('aria-valuenow', '0');
    if (drive3d) drive3d.setTouchThrottle(0);
  };
  trig.addEventListener('pointerup', endTrig);
  trig.addEventListener('pointercancel', endTrig);

  // Prominent in-drive Reset button (works via touch, mouse & keyboard, even while throttling!)
  const resetTouchBtn = $('btn-touch-reset');
  if (resetTouchBtn) {
    const triggerReset = (shiftKey) => {
      if (!drive3d) return;
      if (shiftKey) drive3d.resetCar();
      else drive3d.smartResetCar();
    };
    resetTouchBtn.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      resetTouchBtn.classList.add('active');
      triggerReset(e.shiftKey);
    });
    const endReset = () => resetTouchBtn.classList.remove('active');
    resetTouchBtn.addEventListener('pointerup', endReset);
    resetTouchBtn.addEventListener('pointercancel', endReset);
    resetTouchBtn.addEventListener('pointerleave', endReset);
    resetTouchBtn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        if (e.repeat) return;
        e.stopPropagation();
        e.preventDefault();
        triggerReset(e.shiftKey);
      }
    });
  }

  // Mobile Lane Change button
  const laneBtn = $('btn-touch-lane');
  laneBtn.addEventListener('pointerdown', (e) => {
    laneBtn.setPointerCapture(e.pointerId);
    laneBtn.classList.add('active');
    if (drive3d) drive3d.setTouchLane(true);
  });
  const endLane = () => {
    laneBtn.classList.remove('active');
    if (drive3d) drive3d.setTouchLane(false);
  };
  laneBtn.addEventListener('pointerup', endLane);
  laneBtn.addEventListener('pointercancel', endLane);

  // Resize handling
  window.addEventListener('resize', () => {
    if (editor2d && state.view === 'editor') editor2d.render();
    if (roomUI && state.view === 'room') roomUI.render();
    if (drive3d && state.view === 'drive') drive3d.resize();
  });

  // Initial render
  syncControls();
  renderAll();
  setTimeout(() => editor2d.fitToView(), 40);

  // Debug / verification hook (read-only state + camera placement helper for visual checks)
  window.__slottrack = {
    version: APP_VERSION,
    state,
    switchView,
    switchSystem,
    loadPreset,
    getDrive: () => drive3d,
    runRandomizer: runRandomizerFlow,
    setManualCamera: (pos, look, fov) => {
      if (drive3d) {
        drive3d.manualPose = { pos, look, fov };
        drive3d.renderer.render(drive3d.scene, drive3d.camera);
      }
    },
    clearManualCamera: () => { if (drive3d) drive3d.manualPose = null; },
  };
}

initUI();
