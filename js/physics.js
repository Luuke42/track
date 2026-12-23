// First-Principles 1000 Hz Fixed-Timestep Slotcar Physics Engine for SlotTrack v0.1.0
// Models:
// - Guide blade (Leitkiel) constrained inside the track slot at user-adjustable fore/aft position
// - Single solid rear axle (RWD) with shared angular velocity, DC motor torque & dynamic braking
// - Independent free-rolling front wheels with minimal lateral grip
// - Realistic lateral magnetic attraction decay over steel rails
// - Surface-aware grip on deck vs. borders (Randstreifen) vs. unbordered drop-off edge
// - Grade (bridge elevation) & curve banking forces
// - Guide-stop / rollover / front-lift deslot physics & free-body guardrail bounce + auto-recovery
// - Digital lane changing across switch pieces + lap timing
import { sampleLaneAt } from './geometry.js';

const G = 9.81;
const SUB_DT = 0.001; // 1000 Hz physics step
const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

export const DEFAULT_CAR_PARAMS = {
  magnetForce: 45,    // 0..100 %
  weightGrams: 88,    // 55..150 g
  topSpeedPct: 75,    // 30..100 %
  maxDriftDeg: 42,    // 10..65 deg
  disableDeslot: false,
  guidePosMm: 0,      // -15..+15 mm relative to default guide position
};

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export class SlotcarPhysics {
  constructor(geom, carStats) {
    this.geom = geom;
    this.carStats = carStats;
    this.params = { ...DEFAULT_CAR_PARAMS };
    this.activeLane = 0;
    this.accum = 0;

    // Input state
    this.throttle = 0;
    this.brake = 0;
    this.laneChangeReq = false;

    // Events emitted per update frame for audio/VFX
    this.events = {
      deslotted: false,
      guardrailHit: 0,
      onCurb: false,
      lapCompleted: false,
      laneSwitched: false,
    };

    this.reset(0);
  }

  setTrack(geom, carStats) {
    this.geom = geom;
    if (carStats) this.carStats = carStats;
    this.activeLane = clamp(this.activeLane, 0, Math.max(0, geom.laneCount - 1));
    this.reset(this.activeLane);
  }

  setParams(next) {
    Object.assign(this.params, next);
  }

  setLane(laneIdx) {
    const clamped = clamp(laneIdx | 0, 0, Math.max(0, this.geom.laneCount - 1));
    if (clamped !== this.activeLane) {
      this.activeLane = clamped;
      this.targetLane = clamped;
      this.switching = false;
      this.reset(clamped);
    }
  }

  reset(laneIdx = this.activeLane) {
    this.activeLane = clamp(laneIdx, 0, Math.max(0, this.geom.laneCount - 1));
    this.targetLane = this.activeLane;
    this.laneBlend = 1.0;
    this.switching = false;
    this.lastSwitchPiece = -1;

    this.state = 'slotted'; // 'slotted' | 'deslotted'
    this.deslotTimer = 0;
    this.sM = 0.08;        // arc-length along lane in meters
    this.vMps = 0;         // guide blade forward speed along slot (m/s)
    this.psi = 0;          // yaw drift angle relative to slot tangent (rad, + = tail swung out LEFT on right turn)
    this.psiDot = 0;       // drift angular rate (rad/s)

    // Wheel spins (rad) & angular velocities (rad/s)
    this.omegaRear = 0;
    this.angleRear = 0;
    this.omegaFL = 0;
    this.omegaFR = 0;
    this.angleFL = 0;
    this.angleFR = 0;

    // Derived kinematics / telemetry
    this.worldX = 0;
    this.worldY = 0;       // elevation (m, Y-up)
    this.worldZ = 0;
    this.headingRad = 0;   // world yaw of car body (2D angle in XZ plane)
    this.guideWorldX = 0;
    this.guideWorldY = 0;
    this.guideWorldZ = 0;
    this.bankRad = 0;
    this.gradeRad = 0;
    this.rollRad = 0;
    this.pitchRad = 0;
    this.latG = 0;
    this.rearSlipMag = 0;
    this.onBorder = false;
    this.offEdge = false;
    this.magEffPct = this.params.magnetForce;

    // Free-body deslot state (meters, Y-up)
    this.fbVx = 0;
    this.fbVy = 0;
    this.fbVz = 0;
    this.fbOmega = 0;
    this.fbRollVel = 0;

    // Lap timing
    this.lap = 0;
    this.lapStartTime = 0;
    this.simTime = 0;
    this.currentLapS = 0;
    this.lastLapS = null;
    this.bestLapS = null;
    this.prevS = this.sM;

    this._syncWorldFromSlot();
  }

  _getGeometryParams() {
    const scaleDenom = this.carStats?.scaleDenom || this.geom?.sys?.scale || 32;
    const s = 1 / scaleDenom;
    // Guide distance ahead of CG (shifted by guidePosMm!)
    const baseGuideM = this.carStats?.baseGuideZM ?? 1.645 * s;
    const guideShiftM = (this.params.guidePosMm || 0) * 0.001;
    const dGuideM = Math.max(0.015, baseGuideM + guideShiftM);
    const rearAxleM = Math.abs(this.carStats?.rearAxleZM ?? 1.416 * s);
    const frontAxleM = this.carStats?.frontAxleZM ?? 1.225 * s;
    const rRearM = this.carStats?.wheelRadiusRM ?? 0.3433 * s;
    const rFrontM = this.carStats?.wheelRadiusFM ?? 0.3278 * s;
    const trackWidthRM = 1.56 * s;
    const trackWidthFM = 1.60 * s;
    const cgHeightM = 0.35 * s; // slightly realistic slotcar CG height including chassis & body
    const baseMassKg = (this.params.weightGrams || 88) * 0.001;
    const iz = baseMassKg * (this.carStats?.lengthM ? (this.carStats.lengthM * this.carStats.lengthM * 0.095) : 0.0020);
    return {
      s, scaleDenom, dGuideM, rearAxleM, frontAxleM,
      rRearM, rFrontM, trackWidthRM, trackWidthFM,
      cgHeightM, m: baseMassKg, iz,
    };
  }

  _laneSample(sM) {
    const lenM = (this.geom.laneLengthsMm[this.activeLane] || 1000) * 0.001;
    const cur = sampleLaneAt(this.geom, this.activeLane, sM * 1000);
    if (this.switching && this.targetLane !== this.activeLane) {
      const tgt = sampleLaneAt(this.geom, this.targetLane, sM * 1000);
      const b = this.laneBlend * this.laneBlend * (3 - 2 * this.laneBlend);
      cur.x = cur.x + (tgt.x - cur.x) * b;
      cur.y = cur.y + (tgt.y - cur.y) * b;
      cur.z = cur.z + (tgt.z - cur.z) * b;
      cur.offsetMm = cur.offsetMm + (tgt.offsetMm - cur.offsetMm) * b;
    }
    return { cur, lenM };
  }

  step(dtRaw) {
    this.events.deslotted = false;
    this.events.guardrailHit = 0;
    this.events.onCurb = false;
    this.events.lapCompleted = false;
    this.events.laneSwitched = false;

    const dt = Math.min(0.05, Math.max(0, dtRaw));
    this.accum += dt;
    while (this.accum >= SUB_DT) {
      this._substep(SUB_DT);
      this.accum -= SUB_DT;
      this.simTime += SUB_DT;
    }
  }

  _substep(dt) {
    const gp = this._getGeometryParams();

    if (this.state === 'deslotted') {
      this._stepDeslotted(dt, gp);
      return;
    }

    const { cur: smp, lenM } = this._laneSample(this.sM);

    // Handle digital lane switching
    if (smp.isDigitalSwitch && this.laneChangeReq && !this.switching && smp.pieceIdx !== this.lastSwitchPiece && this.geom.laneCount >= 2) {
      let nextLane = this.activeLane;
      if (smp.switchType === 'left' && this.activeLane > 0) nextLane = this.activeLane - 1;
      else if (smp.switchType === 'right' && this.activeLane < this.geom.laneCount - 1) nextLane = this.activeLane + 1;
      else if (smp.switchType === 'double' || smp.switchType === 'pit') {
        nextLane = (this.activeLane % 2 === 0 && this.activeLane + 1 < this.geom.laneCount)
          ? this.activeLane + 1
          : Math.max(0, this.activeLane - 1);
      }
      if (nextLane !== this.activeLane) {
        this.targetLane = nextLane;
        this.switching = true;
        this.laneBlend = 0;
        this.lastSwitchPiece = smp.pieceIdx;
        this.events.laneSwitched = true;
      }
    }
    if (this.switching) {
      this.laneBlend += dt * Math.max(2.2, this.vMps * 3.8);
      if (this.laneBlend >= 1) {
        this.activeLane = this.targetLane;
        this.switching = false;
        this.laneBlend = 1;
      }
    }

    const curv = smp.curvature * 1000; // 1/mm -> 1/m (+ = right turn)
    const maxDriftRad = (this.params.maxDriftDeg || 42) * DEG2RAD;
    const hSlotRad = smp.headingDeg * DEG2RAD;
    const omegaSlot = curv * this.vMps;
    const omegaCar = omegaSlot + this.psiDot;

    const L_GR = gp.dGuideM + gp.rearAxleM; // total distance from guide blade to solid rear axle
    const L_GF = gp.dGuideM - gp.frontAxleM;

    const cosPsi = Math.cos(this.psi);
    const sinPsi = Math.sin(this.psi);

    // Velocity of guide blade in car body frame (+f forward, +r right)
    const vgF = this.vMps * cosPsi;
    const vgR = -this.vMps * sinPsi;

    // CG velocity in car body frame
    const vcgF = vgF;
    const vcgR = vgR - omegaCar * gp.dGuideM;

    // Solid rear axle center velocity in car body frame
    const vrF = vgF;
    const vrR = vgR - omegaCar * L_GR;

    // Check lateral position of BOTH rear wheels relative to track centerline (deck / Randstreifen / drop-off!)
    const trackCenterLatM = smp.offsetMm * 0.001;
    const rearLatFromSlotM = L_GR * sinPsi; // positive when tail swings LEFT (-r) in right turn!
    // In track frame, car's rear axle right-offset relative to lane slot is -rearLatFromSlotM
    const rLeftLatMm = smp.offsetMm + (-rearLatFromSlotM - gp.trackWidthRM * 0.5 * cosPsi) * 1000;
    const rRightLatMm = smp.offsetMm + (-rearLatFromSlotM + gp.trackWidthRM * 0.5 * cosPsi) * 1000;
    const hw = smp.halfWidthMm;

    const surfaceMu = (latMm) => {
      const a = Math.abs(latMm);
      if (a <= hw) return { mu: 1.08, border: false, off: false };
      if (latMm < 0 && smp.borderLeft && a <= smp.widthLeftMm) return { mu: 0.90, border: true, off: false };
      if (latMm > 0 && smp.borderRight && a <= smp.widthRightMm) return { mu: 0.90, border: true, off: false };
      return { mu: 0.34, border: false, off: true };
    };
    const surfRL = surfaceMu(rLeftLatMm);
    const surfRR = surfaceMu(rRightLatMm);
    this.onBorder = surfRL.border || surfRR.border;
    this.offEdge = surfRL.off || surfRR.off;
    if (this.onBorder && Math.abs(this.vMps) > 0.6) this.events.onCurb = true;

    // Lateral magnetic downforce decay over steel rails!
    const dMagM = (gp.dGuideM + gp.rearAxleM * 0.45) * Math.abs(sinPsi);
    const magScale = (this.params.magnetForce || 0) / 100;
    const baseMagN = magScale * 4.4 * (0.088 * G);
    const magDecay = 1 / (1 + Math.pow(dMagM / 0.011, 2));
    const fMagRearN = baseMagN * 0.72 * magDecay;
    const fMagFrontN = baseMagN * 0.28 * (1 / (1 + Math.pow(gp.dGuideM * Math.abs(sinPsi) / 0.018, 2)));
    this.magEffPct = Math.round(magScale * 100 * magDecay);

    // Effective normal loads (gravity + banking cos + magnetic pull!)
    const bankCos = Math.cos(smp.bankRad || 0);
    const nTotalRear = Math.max(0.05, gp.m * G * bankCos * 0.54 + fMagRearN);
    const nRL = nTotalRear * 0.5;
    const nRR = nTotalRear * 0.5;
    const nFront = Math.max(0.02, gp.m * G * bankCos * 0.46 + fMagFrontN);

    // DC Slotcar Motor Torque on ONE Solid Rear Axle (with realistic electromagnetic off-throttle braking!)
    const vMaxScale = (this.params.topSpeedPct || 75) / 100;
    const scaleFactor = gp.scaleDenom === 43 ? 0.85 : 1.0;
    const maxNoLoadSpeed = 5.4 * vMaxScale * scaleFactor; // m/s real scale (~173 m/s / 620 km/h scaled, feels blazing fast!)
    const omegaMax = maxNoLoadSpeed / gp.rRearM;
    const motorPowerTorque = 0.0155 * (0.45 + 0.55 * vMaxScale) * scaleFactor;
    const uCmd = clamp(this.throttle, 0, 1);

    let motorTorque = 0;
    if (uCmd > 0.02) {
      const targetOmega = uCmd * omegaMax;
      motorTorque = motorPowerTorque * (targetOmega - this.omegaRear) / omegaMax * 4.2;
      if (this.omegaRear > targetOmega && motorTorque < 0) motorTorque *= 0.65;
    } else {
      // Dynamic electromagnetic slotcar brake when releasing trigger or pressing Brake!
      const brakeStrength = 1.0 + clamp(this.brake, 0, 1) * 2.2;
      motorTorque = -Math.sign(this.omegaRear) * Math.min(Math.abs(this.omegaRear) * 0.0018, motorPowerTorque * 0.65) * brakeStrength;
    }

    // Individual left/right rear wheel longitudinal speeds (SOLID AXLE coupling!)
    const vRL_f = vrF + omegaCar * (gp.trackWidthRM * 0.5);
    const vRR_f = vrF - omegaCar * (gp.trackWidthRM * 0.5);
    const vWheelSurface = this.omegaRear * gp.rRearM;

    const tireForces = (vLong, vLat, nLoad, muSurf) => {
      const vRef = Math.max(0.25, Math.abs(vLong), Math.abs(vWheelSurface));
      const slipX = clamp((vWheelSurface - vLong) / vRef, -2.5, 2.5);
      const slipY = clamp(-vLat / vRef, -2.5, 2.5);
      const sMag = Math.hypot(slipX, slipY);
      if (sMag < 1e-4) return { fx: 0, fy: 0, sMag: 0 };
      const muEff = muSurf * Math.min(1, 0.92 * Math.tanh(sMag * 3.1));
      const fMax = muEff * nLoad;
      return {
        fx: (slipX / sMag) * fMax,
        fy: (slipY / sMag) * fMax,
        sMag,
      };
    };

    const fRL = tireForces(vRL_f, vrR, nRL, surfRL.mu);
    const fRR = tireForces(vRR_f, vrR, nRR, surfRR.mu);
    this.rearSlipMag = Math.max(fRL.sMag, fRR.sMag);

    // Solid rear axle angular acceleration
    const iRearAxle = 0.000018;
    const roadLoadTorque = (fRL.fx + fRR.fx) * gp.rRearM;
    this.omegaRear += ((motorTorque - roadLoadTorque) / iRearAxle) * dt;
    if (this.omegaRear < 0 && this.vMps < 0.05) this.omegaRear = 0;

    // Independent free-rolling front wheels (minimal grip — do NOT fight the guide blade!)
    const muFront = 0.14;
    const vFL_f = vgF + omegaCar * (gp.trackWidthFM * 0.5);
    const vFR_f = vgF - omegaCar * (gp.trackWidthFM * 0.5);
    const vF_r = vgR - omegaCar * L_GF;
    const fFrontLat = -clamp(vF_r / Math.max(0.35, Math.abs(vgF)), -1, 1) * muFront * nFront;
    this.omegaFL += ((vFL_f / gp.rFrontM) - this.omegaFL) * Math.min(1, dt * 45);
    this.omegaFR += ((vFR_f / gp.rFrontM) - this.omegaFR) * Math.min(1, dt * 45);

    // Total tire forces in car frame
    const fRearX = fRL.fx + fRR.fx;
    const fRearY = fRL.fy + fRR.fy;
    // Solid-axle differential scrub yaw torque (subtle authentic rear-axle bite!)
    const scrubTorque = (fRL.fx - fRR.fx) * (gp.trackWidthRM * 0.5);

    // Longitudinal aero drag, rolling resistance, grade & banking forces along slot
    const drag = 0.016 * this.vMps * Math.abs(this.vMps);
    const rollRes = 0.032 * (gp.m * G + fMagRearN + fMagFrontN) * Math.sign(this.vMps || 0);
    const gradeForce = -gp.m * G * Math.sin(smp.gradeRad || 0);

    // Drive force projected onto slot tangent
    const fDriveSlot = fRearX * cosPsi - (fRearY + fFrontLat) * sinPsi;
    // Centrifugal coupling into guide blade along slot
    const fCentriSlot = -gp.m * gp.dGuideM * omegaCar * omegaCar * sinPsi;
    const aSlot = (fDriveSlot + fCentriSlot - drag - rollRes + gradeForce) / gp.m;

    this.vMps = Math.max(0, this.vMps + aSlot * dt);

    // Yaw moment equation around guide blade pivot (exact rigid body constraint!)
    const iPivot = gp.iz + gp.m * gp.dGuideM * gp.dGuideM;
    const fCentriLat = gp.m * (this.vMps * omegaSlot); // outward force on CG (+ = right turn pulls LEFT)
    const bankAssistLat = gp.m * G * Math.sin(smp.bankRad || 0);
    // Outward moment tending to swing tail out (increases psi for curv > 0)
    const tauCentri = (fCentriLat - bankAssistLat) * gp.dGuideM * cosPsi;
    // Rear tire lateral force restoring tail back in line
    const tauRear = fRearY * L_GR;
    // Front wheel slight lateral damping
    const tauFront = fFrontLat * Math.max(0.004, L_GF);
    // Unbordered lip drop bump impulse
    const tauEdge = this.offEdge ? Math.sign(this.psi || curv || 1) * 0.0065 : 0;
    // Subtle rotational damping from braids & slot friction
    const tauDamp = -this.psiDot * 0.0022;

    const psiDD = (tauCentri + tauRear + tauFront + scrubTorque * 0.45 + tauEdge + tauDamp) / iPivot;
    this.psiDot += psiDD * dt;
    this.psi += this.psiDot * dt;

    // Guide blade swivel stop enforcement!
    let hitStop = false;
    if (this.psi > maxDriftRad) {
      this.psi = maxDriftRad;
      if (this.psiDot > 0) { hitStop = true; this.psiDot *= -0.18; }
    } else if (this.psi < -maxDriftRad) {
      this.psi = -maxDriftRad;
      if (this.psiDot < 0) { hitStop = true; this.psiDot *= -0.18; }
    }

    // Compute lateral acceleration & body roll
    const aLatRaw = this.vMps * this.vMps * curv - G * Math.sin(smp.bankRad || 0);
    this.latG = aLatRaw / G;
    const rollTarget = clamp(aLatRaw * 0.011, -0.16, 0.16);
    this.rollRad += (rollTarget - this.rollRad) * Math.min(1, dt * 18);
    this.pitchRad += (clamp(-aSlot * 0.014, -0.07, 0.07) - this.pitchRad) * Math.min(1, dt * 14);

    // Check Deslot conditions (when NOT disabled!)
    if (!this.params.disableDeslot && this.vMps > 0.75) {
      const fLatTotal = Math.abs(fCentriLat - bankAssistLat);
      // Rollover moment vs. gravity + magnet hold-down
      const tippingTorque = fLatTotal * gp.cgHeightM;
      const stabilizingTorque = (gp.m * G * bankCos + fMagRearN + fMagFrontN) * (gp.trackWidthRM * 0.48);
      // Guide blade lateral pry force vs. front hold-down
      const guidePryLimit = (gp.m * G * 0.45 + fMagFrontN) * 1.45;
      const offEdgePenalty = this.offEdge ? 0.62 : 1.0;

      const overTip = tippingTorque > stabilizingTorque * 1.15 * offEdgePenalty;
      const overStop = hitStop && fLatTotal > guidePryLimit * 1.35 * offEdgePenalty;
      const overGuide = fLatTotal > guidePryLimit * 1.95 * offEdgePenalty;

      if (overTip || overStop || overGuide) {
        this._triggerDeslot(hSlotRad, omegaCar, gp);
        return;
      }
    }

    // Advance arc-length s & detect start/finish lap crossing
    this.prevS = this.sM;
    this.sM += this.vMps * dt;
    if (this.geom.closed && lenM > 0.5) {
      if (this.sM >= lenM) {
        this.sM -= lenM;
        this.lap++;
        if (this.lap >= 1 && this.simTime - this.lapStartTime > 1.2) {
          this.lastLapS = this.simTime - this.lapStartTime;
          if (this.bestLapS === null || this.lastLapS < this.bestLapS) {
            this.bestLapS = this.lastLapS;
          }
          this.events.lapCompleted = true;
        }
        this.lapStartTime = this.simTime;
      }
    } else if (this.sM >= lenM) {
      this.sM = lenM;
      this.vMps = 0;
    }

    this.currentLapS = Math.max(0, this.simTime - this.lapStartTime);

    // Advance wheel rotations
    this.angleRear += this.omegaRear * dt;
    this.angleFL += this.omegaFL * dt;
    this.angleFR += this.omegaFR * dt;

    this._syncWorldFromSlot();
  }

  _triggerDeslot(hSlotRad, omegaCar, gp) {
    this.state = 'deslotted';
    this.deslotTimer = 1.85;
    this.events.deslotted = true;

    const fx = Math.cos(hSlotRad);
    const fz = Math.sin(hSlotRad);
    const rx = -Math.sin(hSlotRad);
    const rz = Math.cos(hSlotRad);
    // Conserve linear velocity at deslot + slight tangential kick from guide pin pop-out
    this.fbVx = fx * this.vMps - rx * this.psiDot * gp.dGuideM * 0.4;
    this.fbVz = fz * this.vMps - rz * this.psiDot * gp.dGuideM * 0.4;
    this.fbVy = Math.min(0.45, Math.abs(this.vMps) * 0.14);
    this.fbOmega = omegaCar * 1.35 + (this.psi >= 0 ? 1.8 : -1.8);
    this.fbRollVel = Math.sign(this.latG || 1) * 3.5;
  }

  _stepDeslotted(dt, gp) {
    this.deslotTimer -= dt;
    const deckTopY = this.geom.sys.deckThicknessMm * 0.001;

    // Gravity + ballistic vertical motion
    this.fbVy -= G * dt;
    this.worldX += this.fbVx * dt;
    this.worldY += this.fbVy * dt;
    this.worldZ += this.fbVz * dt;
    this.headingRad += this.fbOmega * dt;
    this.rollRad += this.fbRollVel * dt;

    // Check guardrail bounce or floor drop
    const { cur: smp } = this._laneSample(this.sM);
    const dxMm = (this.worldX * 1000) - smp.x;
    const dyMm = (this.worldZ * 1000) - smp.y;
    const latMm = dxMm * smp.rnx + dyMm * smp.rny;
    const deckY = (smp.z * 0.001) + deckTopY;
    const inTrackBounds = (latMm >= -smp.widthLeftMm && latMm <= smp.widthRightMm);

    // Bounce off 3D guardrails if present!
    if (smp.railLeft && latMm < -smp.widthLeftMm + 16 && this.worldY < deckY + 0.04) {
      const vn = this.fbVx * smp.rnx + this.fbVz * smp.rny;
      if (vn < 0) {
        this.fbVx -= 1.5 * vn * smp.rnx;
        this.fbVz -= 1.5 * vn * smp.rny;
        this.fbVx *= 0.72;
        this.fbVz *= 0.72;
        this.events.guardrailHit = Math.min(1, Math.abs(vn));
      }
    }
    if (smp.railRight && latMm > smp.widthRightMm - 16 && this.worldY < deckY + 0.04) {
      const vn = this.fbVx * smp.rnx + this.fbVz * smp.rny;
      if (vn > 0) {
        this.fbVx -= 1.5 * vn * smp.rnx;
        this.fbVz -= 1.5 * vn * smp.rny;
        this.fbVx *= 0.72;
        this.fbVz *= 0.72;
        this.events.guardrailHit = Math.min(1, Math.abs(vn));
      }
    }

    const groundY = inTrackBounds ? deckY : 0;
    if (this.worldY <= groundY) {
      this.worldY = groundY;
      if (this.fbVy < -0.15) this.fbVy = -this.fbVy * 0.25;
      else this.fbVy = 0;

      // Sliding plastic/tire friction
      const spd = Math.hypot(this.fbVx, this.fbVz);
      if (spd > 0.01) {
        const drop = Math.min(spd, 4.8 * dt);
        this.fbVx *= (spd - drop) / spd;
        this.fbVz *= (spd - drop) / spd;
      }
      this.fbOmega *= Math.max(0, 1 - dt * 5.0);
      this.fbRollVel *= Math.max(0, 1 - dt * 6.0);
      this.rollRad *= Math.max(0, 1 - dt * 3.5);
    }

    this.vMps = Math.hypot(this.fbVx, this.fbVz);
    this.omegaRear *= Math.max(0, 1 - dt * 6);
    this.angleRear += this.omegaRear * dt;

    if (this.deslotTimer <= 0) {
      this.state = 'slotted';
      this.vMps = 0;
      this.psi = 0;
      this.psiDot = 0;
      this.rollRad = 0;
      this.pitchRad = 0;
      this.omegaRear = 0;
      this.omegaFL = 0;
      this.omegaFR = 0;
      this._syncWorldFromSlot();
    }
  }

  _syncWorldFromSlot() {
    const gp = this._getGeometryParams();
    const { cur: smp } = this._laneSample(this.sM);
    const deckTopY = this.geom.sys.deckThicknessMm * 0.001;

    const hSlotRad = smp.headingDeg * DEG2RAD;
    this.headingRad = hSlotRad + this.psi;
    this.bankRad = smp.bankRad || 0;
    this.gradeRad = smp.gradeRad || 0;

    // Guide pin exact world position on the slot spline
    this.guideWorldX = smp.x * 0.001;
    this.guideWorldZ = smp.y * 0.001;
    this.guideWorldY = smp.z * 0.001 + deckTopY;

    // Car CG is behind the guide pin along car's forward axis by `dGuideM`
    const fx = Math.cos(this.headingRad);
    const fz = Math.sin(this.headingRad);
    this.worldX = this.guideWorldX - fx * gp.dGuideM;
    this.worldZ = this.guideWorldZ - fz * gp.dGuideM;
    this.worldY = this.guideWorldY;
  }

  getTelemetry() {
    const scaleSpeedKmh = this.vMps * (this.geom?.sys?.scale || 32) * 3.6;
    return {
      speedMps: this.vMps,
      speedKmh: Math.round(scaleSpeedKmh),
      driftDeg: this.psi * RAD2DEG,
      latG: this.latG,
      lap: this.lap,
      currentLapS: this.currentLapS,
      lastLapS: this.lastLapS,
      bestLapS: this.bestLapS,
      lane: this.activeLane + 1,
      deslotted: this.state === 'deslotted',
      onBorder: this.onBorder,
      offEdge: this.offEdge,
      magEffPct: this.magEffPct,
      sM: this.sM,
      rearAngle: this.angleRear,
      flAngle: this.angleFL,
      frAngle: this.angleFR,
      omegaRear: this.omegaRear,
    };
  }
}
