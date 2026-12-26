// Full Three.js 3D Slotcar Driving Viewport for SlotTrack v0.3.0
// Features:
// - Real Vulture V5.R mesh with swiveling guide blade, solid rear axle, free front wheels
// - 7 Camera modes (chase, close, hood, driver, overhead, tv, orbit) + full camera settings
// - Studio PMREM procedural reflection environment + soft PCF shadows + ACES tone mapping
// - PC keyboard + Gamepad API + Mobile touch proportional hand-controller integration
import * as THREE from '../lib/three.module.min.js';
import { createV5RSlotcar } from './v5r-loader.js';
import { buildTrack3D } from './track3d.js';
import { SlotcarPhysics, DEFAULT_CAR_PARAMS } from './physics.js';
import { SlotcarAudio } from './audio.js';

export const CAMERA_MODES = ['chase', 'close', 'hood', 'driver', 'overhead', 'tv', 'orbit'];

export const DEFAULT_CAM_SETTINGS = {
  mode: 'chase',
  fov: 52,
  distance: 1.0,    // multiplier 0.5..2.0
  height: 1.0,      // multiplier 0.5..2.0
  smoothing: 0.14,  // seconds
  dynamicFov: true,
  floorMode: 'laminate',
};

function createStudioEnvironment(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x22262e);

  // Overhead warm-white lightboxes (mimic indoor room lighting reflecting off clearcoat & steel rails!)
  const boxGeo = new THREE.PlaneGeometry(8, 3);
  const makePanel = (color, intensity, pos, rot) => {
    const m = new THREE.Mesh(
      boxGeo,
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide })
    );
    m.position.set(...pos);
    m.rotation.set(...rot);
    envScene.add(m);
  };
  makePanel(0xfff6e5, 3.2, [0, 5, 0], [Math.PI * 0.5, 0, 0]);
  makePanel(0xdceaff, 2.0, [5, 3, 4], [0, -Math.PI * 0.7, 0]);
  makePanel(0xffe0c2, 1.6, [-5, 2.5, -4], [0, Math.PI * 0.25, 0]);

  const floorPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(20, 20),
    new THREE.MeshBasicMaterial({ color: 0x6b533b })
  );
  floorPanel.rotation.x = -Math.PI * 0.5;
  floorPanel.position.y = -2;
  envScene.add(floorPanel);

  const envRT = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  return envRT.texture;
}

export class Drive3DController {
  constructor(canvas, callbacks) {
    this.canvas = canvas;
    this.cb = callbacks; // { onTelemetry, onReady, onError, onCameraModeChange }
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.envTex = null;
    this.trackWorld = null;
    this.car = null;
    this.physics = null;
    this.audio = new SlotcarAudio();

    this.running = false;
    this.rafId = 0;
    this.lastFrameTime = 0;
    this.carParams = { ...DEFAULT_CAR_PARAMS };
    this.camSettings = { ...DEFAULT_CAM_SETTINGS };
    this.camPos = new THREE.Vector3(0, 0.4, 0.5);
    this.camLook = new THREE.Vector3(0, 0.05, 0);
    this.camYaw = 0;
    this.camInitialized = false;

    // Free Orbit state
    this.orbitYaw = 0.75;
    this.orbitPitch = 0.45;
    this.orbitDist = 0.34;
    this.orbitDragging = false;
    this.orbitLast = null;

    // TV camera posts along track
    this.tvPosts = [];
    this.driverPos = new THREE.Vector3(0, 0.85, 1.8);

    // Controls
    this.keys = { throttle: false, brake: false, lane: false };
    this.touchThrottle = 0;
    this.touchLane = false;
    this.padThrottle = 0;
    this.padBrake = 0;
    this.padLane = false;
    this.lastPadCam = false;
    this.lastPadReset = false;

    // External override for screenshot inspection close-up camera
    this.manualPose = null;

    this._resizeObserver = null;
    this._tickErrorLogged = false;
    this._wasRunningBeforeLoss = false;

    this._initRenderer();
    this._bindEvents();
  }

  _initRenderer() {
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        antialias: true,
        powerPreference: 'high-performance',
      });
    } catch (err) {
      console.warn('High-perf WebGL init failed, retrying safe mode:', err);
      renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        antialias: false,
        powerPreference: 'default',
      });
    }
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer = renderer;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x181c24);
    scene.fog = new THREE.Fog(0x181c24, 6.0, 20.0);
    try {
      this.envTex = createStudioEnvironment(renderer);
      scene.environment = this.envTex;
    } catch (envErr) {
      console.warn('PMREM studio env unavailable, using 3-light rig only:', envErr);
      this.envTex = null;
    }
    this.scene = scene;

    // Indoor room lighting rig (warm key sunlight + soft skylight hemisphere + subtle rim)
    const hemi = new THREE.HemisphereLight(0xf6f0e6, 0x5c4632, 0.95);
    scene.add(hemi);

    const key = new THREE.DirectionalLight(0xfff5e4, 2.35);
    key.position.set(2.4, 4.2, 2.0);
    key.castShadow = true;
    const isMobile = (window.innerWidth || 1280) <= 960;
    const shSize = Math.min(isMobile ? 1024 : 2048, renderer.capabilities.maxTextureSize || 1024);
    key.shadow.mapSize.set(shSize, shSize);
    key.shadow.camera.near = 0.5;
    key.shadow.camera.far = 14;
    const d = 3.2;
    key.shadow.camera.left = -d;
    key.shadow.camera.right = d;
    key.shadow.camera.top = d;
    key.shadow.camera.bottom = -d;
    key.shadow.bias = -0.0005;
    key.shadow.normalBias = 0.008;
    scene.add(key);
    this.keyLight = key;

    const rim = new THREE.DirectionalLight(0xbad4ff, 0.65);
    rim.position.set(-2.5, 2.2, -2.5);
    scene.add(rim);

    const camera = new THREE.PerspectiveCamera(52, 16 / 9, 0.008, 45);
    this.camera = camera;
  }

  _bindEvents() {
    this._onKeyDown = (e) => {
      if (!this.running) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
      const k = e.key.toLowerCase();
      if (k === 'w' || e.key === 'ArrowUp') { this.keys.throttle = true; e.preventDefault(); }
      else if (k === 's' || e.key === 'ArrowDown') { this.keys.brake = true; e.preventDefault(); }
      else if (k === ' ' || k === 'e') { this.keys.lane = true; e.preventDefault(); }
      else if (k === 'c' && !e.repeat) { this.cycleCamera(); }
      else if (k === 'r' && !e.repeat) {
        if (e.shiftKey) this.resetCar();
        else this.smartResetCar();
      }
      else if (k === 'v' && !e.repeat) { this.resetOrbit(); }
    };
    this._onKeyUp = (e) => {
      const k = e.key.toLowerCase();
      if (k === 'w' || e.key === 'ArrowUp') this.keys.throttle = false;
      else if (k === 's' || e.key === 'ArrowDown') this.keys.brake = false;
      else if (k === ' ' || k === 'e') this.keys.lane = false;
    };
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);

    // Orbit drag / pinch on canvas
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => {
      if (e.target !== c) return;
      this.orbitDragging = true;
      this.orbitLast = { x: e.clientX, y: e.clientY };
      if (this.camSettings.mode === 'chase' || this.camSettings.mode === 'close') {
        this.manualPose = null;
      }
    });
    window.addEventListener('pointermove', (e) => {
      if (!this.orbitDragging || !this.orbitLast) return;
      const dx = e.clientX - this.orbitLast.x;
      const dy = e.clientY - this.orbitLast.y;
      this.orbitLast = { x: e.clientX, y: e.clientY };
      if (this.camSettings.mode === 'orbit') {
        this.orbitYaw -= dx * 0.008;
        this.orbitPitch = Math.max(0.08, Math.min(1.42, this.orbitPitch + dy * 0.006));
      }
    });
    window.addEventListener('pointerup', () => { this.orbitDragging = false; this.orbitLast = null; });
    this._onContextLost = (e) => {
      e.preventDefault();
      this._wasRunningBeforeLoss = this.running;
      this.stop();
    };
    this._onContextRestored = () => {
      if (this._wasRunningBeforeLoss && this.physics && this.car) {
        this._wasRunningBeforeLoss = false;
        this.resize();
        this._syncCarMesh();
        this._updateCamera(0.016);
        this.start();
      }
    };
    c.addEventListener('webglcontextlost', this._onContextLost);
    c.addEventListener('webglcontextrestored', this._onContextRestored);
    if (typeof ResizeObserver !== 'undefined' && c.parentElement) {
      this._resizeObserver = new ResizeObserver(() => this.resize());
      this._resizeObserver.observe(c.parentElement);
    }
    c.addEventListener('wheel', (e) => {
      if (!this.running) return;
      if (this.camSettings.mode === 'orbit') {
        e.preventDefault();
        this.orbitDist = Math.max(0.11, Math.min(4.5, this.orbitDist * (e.deltaY > 0 ? 1.12 : 1 / 1.12)));
      }
    }, { passive: false });
  }

  async load(geom, room) {
    if (
      !geom ||
      !geom.sys ||
      !Array.isArray(geom.placedPieces) ||
      geom.placedPieces.length === 0 ||
      !Array.isArray(geom.laneSamples?.[0]) ||
      geom.laneSamples[0].length < 2
    ) {
      throw new Error('Track geometry is empty or invalid');
    }
    this.geom = geom;
    this.room = room;

    // Tear down old track mesh
    if (this.trackWorld) {
      this.scene.remove(this.trackWorld.root);
      this.trackWorld.dispose();
      this.trackWorld = null;
    }

    this.trackWorld = buildTrack3D(geom, room, this.renderer, this.camSettings.floorMode);
    this.scene.add(this.trackWorld.root);

    // Reposition shadow frustum around track center
    const cx = geom.bounds.cx * 0.001;
    const cz = geom.bounds.cy * 0.001;
    const span = Math.max(1.8, Math.max(geom.bounds.widthMm, geom.bounds.heightMm) * 0.00065);
    this.keyLight.position.set(cx + span * 1.1, 3.8, cz + span * 0.9);
    this.keyLight.target.position.set(cx, 0, cz);
    this.scene.add(this.keyLight.target);
    this.keyLight.shadow.camera.left = -span * 1.25;
    this.keyLight.shadow.camera.right = span * 1.25;
    this.keyLight.shadow.camera.top = span * 1.25;
    this.keyLight.shadow.camera.bottom = -span * 1.25;
    this.keyLight.shadow.camera.updateProjectionMatrix();

    // Load or rescale Vulture V5.R slotcar
    const desiredScale = geom.sys.scale || 32;
    if (!this.car || this.car.stats.scaleDenom !== desiredScale) {
      if (this.car) this.scene.remove(this.car.root);
      this.car = await createV5RSlotcar(this.renderer, desiredScale);
      this.scene.add(this.car.root);
    }
    this.car.setGuideOffset(this.carParams.guidePosMm);
    this.car.setMagnetVisual(this.carParams.magnetForce);

    // Build TV & Driver camera positions around track
    this.driverPos.set(cx, 0.95, geom.bounds.maxY * 0.001 + 1.05);
    this.tvPosts = [];
    const n = geom.samples.length;
    if (n > 8) {
      const count = 4;
      for (let i = 0; i < count; i++) {
        const s = geom.samples[Math.floor((i * n) / count)];
        this.tvPosts.push({
          pos: new THREE.Vector3((s.x + s.rnx * 460) * 0.001, (s.z + 240) * 0.001, (s.y + s.rny * 460) * 0.001),
          distStart: s.dist * 0.001,
        });
      }
    }

    if (!this.physics) {
      this.physics = new SlotcarPhysics(geom, this.car.stats);
    } else {
      this.physics.setTrack(geom, this.car.stats);
    }
    this.physics.setParams(this.carParams);
    this.camInitialized = false;
    this.manualPose = null;
    this._tickErrorLogged = false;
    this.resize();
    this._syncCarMesh();
    this._updateCamera(0.016);
    this.renderer.render(this.scene, this.camera);
    if (this.cb.onReady) this.cb.onReady({ carStats: this.car.stats });
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.lastFrameTime = performance.now();
    this.resize();
    requestAnimationFrame(() => { if (this.running) this.resize(); });
    const loop = (now) => {
      if (!this.running) return;
      const dt = Math.min(0.05, (now - this.lastFrameTime) * 0.001);
      this.lastFrameTime = now;
      try {
        this._tick(dt);
      } catch (tickErr) {
        if (!this._tickErrorLogged) {
          this._tickErrorLogged = true;
          console.error('3D drive tick error:', tickErr);
        }
      }
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  stop() {
    this.running = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    this.keys.throttle = false;
    this.keys.brake = false;
    this.keys.lane = false;
    this.touchThrottle = 0;
    this.touchLane = false;
    this.audio.setMuted(true);
  }

  resize() {
    const rect = this.canvas.parentElement?.getBoundingClientRect() || this.canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    this.renderer.setSize(rect.width, rect.height, false);
    this.camera.aspect = rect.width / rect.height;
    this.camera.updateProjectionMatrix();
  }

  setCarParams(next) {
    Object.assign(this.carParams, next);
    if (this.physics) this.physics.setParams(this.carParams);
    if (this.car) {
      this.car.setGuideOffset(this.carParams.guidePosMm);
      this.car.setMagnetVisual(this.carParams.magnetForce);
    }
  }

  setCamSettings(next) {
    const floorChanged = next.floorMode && next.floorMode !== this.camSettings.floorMode;
    Object.assign(this.camSettings, next);
    if (next.mode) {
      this.camInitialized = false;
      this.manualPose = null;
      if (this.cb.onCameraModeChange) this.cb.onCameraModeChange(next.mode);
    }
    if (floorChanged && this.trackWorld) {
      this.trackWorld.setFloorMode(this.camSettings.floorMode);
      this.scene.background.set(this.camSettings.floorMode === 'studio' ? 0x101318 : 0x181c24);
    }
  }

  cycleCamera() {
    const idx = CAMERA_MODES.indexOf(this.camSettings.mode);
    const next = CAMERA_MODES[(idx + 1) % CAMERA_MODES.length];
    this.setCamSettings({ mode: next });
  }

  resetOrbit() {
    this.orbitYaw = 0.75;
    this.orbitPitch = 0.45;
    this.orbitDist = 0.34;
    this.manualPose = null;
  }

  setLane(idx) {
    if (this.physics) {
      this.physics.setLane(idx);
      this.camInitialized = false;
    }
  }

  smartResetCar() {
    if (!this.physics) return null;
    let mode;
    if (this.physics.state === 'deslotted') {
      this.physics.reslotInPlace();
      mode = 'reslotted';
    } else {
      this.physics.reset();
      mode = 'reset';
    }
    this.camInitialized = false;
    if (this.cb.onReset) this.cb.onReset(mode);
    return mode;
  }

  resetCar() {
    if (!this.physics) return null;
    this.physics.reset();
    this.camInitialized = false;
    if (this.cb.onReset) this.cb.onReset('reset');
    return 'reset';
  }

  setTouchThrottle(val) {
    this.touchThrottle = Math.max(0, Math.min(1, val));
  }

  setTouchLane(active) {
    this.touchLane = Boolean(active);
  }

  setMuted(muted) {
    this.audio.setMuted(muted);
  }

  _pollGamepad() {
    if (!navigator.getGamepads) return;
    const pads = navigator.getGamepads();
    const gp = pads && Array.from(pads).find(Boolean);
    if (!gp) {
      this.padThrottle = 0; this.padBrake = 0; this.padLane = false;
      this.lastPadCam = false; this.lastPadReset = false;
      return;
    }
    this.padThrottle = gp.buttons[7]?.value || 0;
    this.padBrake = gp.buttons[6]?.value || 0;
    this.padLane = Boolean(gp.buttons[0]?.pressed || gp.buttons[5]?.pressed);
    const camBtn = Boolean(gp.buttons[3]?.pressed);
    if (camBtn && !this.lastPadCam) this.cycleCamera();
    this.lastPadCam = camBtn;
    const resetBtn = Boolean(gp.buttons[1]?.pressed || gp.buttons[8]?.pressed);
    if (resetBtn && !this.lastPadReset) this.smartResetCar();
    this.lastPadReset = resetBtn;
    if (Math.abs(gp.axes[2] || 0) > 0.18 && this.camSettings.mode === 'orbit') {
      this.orbitYaw -= gp.axes[2] * 0.04;
    }
  }

  _tick(dt) {
    if (!this.physics || !this.car) return;
    this._pollGamepad();

    const throttle = Math.max(this.keys.throttle ? 1 : 0, this.touchThrottle, this.padThrottle);
    const brake = Math.max(this.keys.brake ? 1 : 0, this.padBrake);
    const laneReq = this.keys.lane || this.touchLane || this.padLane;

    this.physics.throttle = throttle;
    this.physics.brake = brake;
    this.physics.laneChangeReq = laneReq;
    this.physics.step(dt);

    const tel = this.physics.getTelemetry();
    this.audio.update(tel, throttle, this.physics.rearSlipMag, this.physics.events);
    this._syncCarMesh();
    this._updateCamera(dt);

    this.renderer.render(this.scene, this.camera);
    if (this.cb.onTelemetry) this.cb.onTelemetry(tel);
  }

  _syncCarMesh() {
    const p = this.physics;
    const car = this.car;
    car.root.position.set(p.worldX, p.worldY, p.worldZ);

    // Build orthonormal basis for Vulture V5.R local frame (+Z forward, +Y up, +X left):
    // In XZ plane: forward = (cos h, 0, sin h), left = (sin h, 0, -cos h)
    const up = new THREE.Vector3(0, 1, 0);
    const qDyn = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(p.pitchRad, 0, p.rollRad, 'XYZ')
    );
    if (p.state === 'slotted') {
      // Apply track grade & bank in the SLOT frame first, then yaw around deck normal by -psi
      // so the guide pin stays locked inside the slot on banked/graded drifts!
      const hSlot = p.headingRad - p.psi;
      const chs = Math.cos(hSlot);
      const shs = Math.sin(hSlot);
      const slotM = new THREE.Matrix4().makeBasis(
        new THREE.Vector3(shs, 0, -chs),
        up,
        new THREE.Vector3(chs, 0, shs)
      );
      const qSlot = new THREE.Quaternion().setFromRotationMatrix(slotM);
      const qTrackTilt = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(-p.gradeRad, 0, p.bankRad, 'XYZ')
      );
      const qYaw = new THREE.Quaternion().setFromAxisAngle(up, -p.psi);
      car.root.quaternion.copy(qSlot).multiply(qTrackTilt).multiply(qYaw).multiply(qDyn);
    } else {
      const ch = Math.cos(p.headingRad);
      const sh = Math.sin(p.headingRad);
      const rotM = new THREE.Matrix4().makeBasis(
        new THREE.Vector3(sh, 0, -ch),
        up,
        new THREE.Vector3(ch, 0, sh)
      );
      const qBase = new THREE.Quaternion().setFromRotationMatrix(rotM);
      car.root.quaternion.copy(qBase).multiply(qDyn);
    }

    // Swivel the 3D guide blade opposite to car drift angle ψ so it ALWAYS aligns inside the slot!
    car.guidePivot.rotation.y = p.psi;

    // Spin ONE coupled solid rear axle + TWO independent free-rolling front wheels!
    car.rearAxleGroup.rotation.x = p.angleRear;
    car.frontLeftWheel.rotation.x = p.angleFL;
    car.frontRightWheel.rotation.x = p.angleFR;

    // Dynamic brake lights
    const braking = this.physics.brake > 0.05 || (this.physics.throttle < 0.05 && p.vMps > 0.25);
    car.setBraking(braking);
  }

  _updateCamera(dt) {
    if (this.manualPose) {
      this.camera.position.set(...this.manualPose.pos);
      this.camera.lookAt(...this.manualPose.look);
      if (this.manualPose.fov) {
        this.camera.fov = this.manualPose.fov;
        this.camera.updateProjectionMatrix();
      }
      return;
    }

    const p = this.physics;
    const cs = this.camSettings;
    const s = this.car.stats.scale;
    const fwdX = Math.cos(p.headingRad);
    const fwdZ = Math.sin(p.headingRad);
    const target = new THREE.Vector3(p.worldX, p.worldY + 0.65 * s, p.worldZ);

    let desiredPos = new THREE.Vector3();
    let desiredLook = target.clone();
    let desiredFov = cs.fov;

    if (cs.mode === 'chase' || cs.mode === 'close') {
      const isClose = cs.mode === 'close';
      const dist = (isClose ? 0.23 : 0.36) * cs.distance;
      const height = (isClose ? 0.105 : 0.16) * cs.height;
      // Blend camera heading between slot tangent and car nose so drifts show cleanly!
      const slotH = p.headingRad - p.psi * 0.65;
      if (!this.camInitialized) this.camYaw = slotH;
      let dh = slotH - this.camYaw;
      while (dh > Math.PI) dh -= Math.PI * 2;
      while (dh < -Math.PI) dh += Math.PI * 2;
      const a = 1 - Math.exp(-Math.max(0.001, dt) / Math.max(0.03, cs.smoothing));
      this.camYaw += dh * a;

      const fx = Math.cos(this.camYaw);
      const fz = Math.sin(this.camYaw);
      desiredPos.set(p.worldX - fx * dist, p.worldY + height, p.worldZ - fz * dist);
      desiredLook.set(p.worldX + fx * 0.12, p.worldY + 0.025, p.worldZ + fz * 0.12);
      if (cs.dynamicFov) {
        desiredFov = cs.fov + Math.min(14, p.vMps * 3.8);
      }
    } else if (cs.mode === 'hood') {
      const hb = this.car.stats.hoodOffsetM;
      desiredPos.set(p.worldX + fwdX * hb.forward, p.worldY + hb.height, p.worldZ + fwdZ * hb.forward);
      desiredLook.set(p.worldX + fwdX * 0.65, p.worldY + hb.height * 0.85, p.worldZ + fwdZ * 0.65);
      desiredFov = cs.fov + 8 + (cs.dynamicFov ? Math.min(12, p.vMps * 3.2) : 0);
      this.camPos.copy(desiredPos);
      this.camLook.copy(desiredLook);
      this.camInitialized = true;
    } else if (cs.mode === 'driver') {
      desiredPos.copy(this.driverPos).multiplyScalar(1);
      desiredPos.y = 0.85 * cs.height;
      desiredLook.copy(target);
      desiredFov = Math.max(26, cs.fov - 12);
    } else if (cs.mode === 'overhead') {
      const b = this.geom.bounds;
      const span = Math.max(b.widthMm, b.heightMm) * 0.001;
      desiredPos.set(b.cx * 0.001, span * 0.98 * cs.distance, b.cy * 0.001 + 0.15);
      desiredLook.set(b.cx * 0.001, 0, b.cy * 0.001);
      desiredFov = Math.min(72, cs.fov);
    } else if (cs.mode === 'tv') {
      let bestPost = this.tvPosts[0];
      let bestD = Infinity;
      for (const post of this.tvPosts) {
        const d = post.pos.distanceTo(target);
        if (d < bestD) { bestD = d; bestPost = post; }
      }
      if (bestPost) {
        desiredPos.copy(bestPost.pos);
        desiredLook.copy(target);
        desiredFov = Math.max(28, 52 - Math.min(20, bestD * 7));
      }
    } else if (cs.mode === 'orbit') {
      const r = this.orbitDist * cs.distance;
      desiredPos.set(
        target.x + Math.cos(this.orbitPitch) * Math.sin(this.orbitYaw) * r,
        target.y + Math.sin(this.orbitPitch) * r * cs.height,
        target.z + Math.cos(this.orbitPitch) * Math.cos(this.orbitYaw) * r
      );
      desiredLook.copy(target);
    }

    if (!this.camInitialized || cs.mode === 'hood' || cs.mode === 'tv' || cs.mode === 'orbit') {
      this.camPos.copy(desiredPos);
      this.camLook.copy(desiredLook);
      this.camInitialized = true;
    } else {
      const alpha = 1 - Math.exp(-Math.max(0.001, dt) / Math.max(0.03, cs.smoothing));
      this.camPos.lerp(desiredPos, alpha);
      this.camLook.lerp(desiredLook, alpha * 1.4);
    }

    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
    if (Math.abs(this.camera.fov - desiredFov) > 0.15) {
      this.camera.fov += (desiredFov - this.camera.fov) * 0.18;
      this.camera.updateProjectionMatrix();
    }
  }

  dispose() {
    this.stop();
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    if (this._onContextLost) this.canvas.removeEventListener('webglcontextlost', this._onContextLost);
    if (this._onContextRestored) this.canvas.removeEventListener('webglcontextrestored', this._onContextRestored);
    if (this._resizeObserver) { this._resizeObserver.disconnect(); this._resizeObserver = null; }
    this.audio.dispose();
    if (this.trackWorld) this.trackWorld.dispose();
    if (this.envTex) this.envTex.dispose();
    if (this.renderer) this.renderer.dispose();
  }
}
