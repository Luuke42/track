// First-Principles 1000 Hz 2-DOF Constrained Lagrangian / Newton-Euler Slotcar Physics Engine
// SlotTrack v0.2.0
//
// Coordinate & Sign Conventions (2D track plane: x right, y down; 3D world: X=x, Z=y, Y=up):
// - Slot heading h: right turn has curvature curv = dh/ds > 0 (h increases clockwise).
// - Slot tangent t = (cos h, sin h), right normal n = (-sin h, cos h).
// - Car world heading theta = h + psi (+psi = nose right / tail swung outward LEFT on right turn).
// - Car body axes: f = cos(psi)*t + sin(psi)*n, r = -sin(psi)*t + cos(psi)*n.
// - World angular velocity omega = d(theta)/dt = curv * v + psiDot; df/dt = omega*r, dr/dt = -omega*f.
// - 2D cross product / torque sign matching +omega: tau = rho_f * F_r - rho_r * F_f.
//   Thus a rear-axle point (-L_GR, 0) with lateral force +Fy produces torque tau = -L_GR * Fy,
//   and left wheel (-L_GR, -W/2) with forward force +Fx produces torque tau = +(W/2) * Fx.
//
// Equations of Motion (exact 2x2 coupled mass matrix eliminating guide-pin constraint force N_G):
//   [ m    M12 ] [ s_dd  ] = [ Q_s  ]
//   [ M12  I_G ] [ alpha ]   [ Q_th ]
// where:
//   I_G  = iz + m * d_g^2
//   M12  = m * d_g * sin(psi)
//   Q_s  = F_f * cos(psi) - F_r * sin(psi) - m * d_g * omega^2 * cos(psi)
//   Q_th = tau_G + m * d_g * curv * v^2 * cos(psi)
import { sampleLaneAt } from './geometry.js';

const G = 9.81;
const SUB_DT = 0.001; // 1000 Hz fixed-timestep physics
const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const TWO_PI = Math.PI * 2;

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

function wrapRad(a) {
  let r = (a + Math.PI) % TWO_PI;
  if (r < 0) r += TWO_PI;
  return r - Math.PI;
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
    this.psi = 0;          // body yaw relative to slot tangent (rad)
    this.psiDot = 0;       // relative yaw rate omega - curv * v (rad/s)
    this.omega = 0;        // true world angular velocity d(theta)/dt (rad/s)

    // Smoothed CG accelerations in body frame (for dynamic longitudinal & lateral weight transfer)
    this.aCgF = 0;
    this.aCgR = 0;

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

  /**
   * Immediately re-slot the car straight back into the slot at current arc-length `sM`,
   * preserving lap count and timing (like a marshal placing a deslotted car back on track).
   */
  reslotInPlace() {
    this.targetLane = this.activeLane;
    this.switching = false;
    this.laneBlend = 1.0;
    this.lastSwitchPiece = this.geom ? (this._laneSample(this.sM).cur.pieceIdx ?? -1) : -1;
    this.state = 'slotted';
    this.deslotTimer = 0;
    this.vMps = 0;
    this.psi = 0;
    this.psiDot = 0;
    this.omega = 0;
    this.aCgF = 0;
    this.aCgR = 0;
    this.rollRad = 0;
    this.pitchRad = 0;
    this.latG = 0;
    this.rearSlipMag = 0;
    this.omegaRear = 0;
    this.omegaFL = 0;
    this.omegaFR = 0;
    this.fbVx = 0;
    this.fbVy = 0;
    this.fbVz = 0;
    this.fbOmega = 0;
    this.fbRollVel = 0;
    this.onBorder = false;
    this.offEdge = false;
    this.magEffPct = this.params.magnetForce;
    this._syncWorldFromSlot();
  }

  _getGeometryParams() {
    const scaleDenom = this.carStats?.scaleDenom || this.geom?.sys?.scale || 32;
    const s = 1 / scaleDenom;
    // Guide distance ahead of CG (shifted by guidePosMm!)
    const baseGuideM = this.carStats?.baseGuideZM ?? 1.645 * s;
    const guideShiftM = (this.params.guidePosMm || 0) * 0.001;
    const dGuideM = Math.max(0.012, baseGuideM + guideShiftM);
    const rearAxleM = Math.abs(this.carStats?.rearAxleZM ?? 1.416 * s);
    const frontAxleM = this.carStats?.frontAxleZM ?? 1.225 * s;
    const wheelbaseM = this.carStats?.wheelbaseM ?? (frontAxleM + rearAxleM);
    const lengthM = this.carStats?.lengthM ?? 4.643 * s;
    const widthM = this.carStats?.widthM ?? 1.999 * s;
    const rRearM = this.carStats?.wheelRadiusRM ?? 0.3433 * s;
    const rFrontM = this.carStats?.wheelRadiusFM ?? 0.3278 * s;
    const trackWidthRM = 1.56 * s;
    const trackWidthFM = 1.60 * s;
    const cgHeightM = 0.35 * s; // realistic slotcar CG height including chassis & body
    const baseMassKg = (this.params.weightGrams || 88) * 0.001;
    const iz = baseMassKg * (lengthM * lengthM * 0.095);
    return {
      s, scaleDenom, dGuideM, rearAxleM, frontAxleM, wheelbaseM,
      lengthM, widthM, rRearM, rFrontM, trackWidthRM, trackWidthFM,
      cgHeightM, m: baseMassKg, iz,
    };
  }

  _laneSample(sM) {
    const lenM = (this.geom.laneLengthsMm[this.activeLane] || 1000) * 0.001;
    const cur = sampleLaneAt(this.geom, this.activeLane, sM * 1000);
    if (this.switching && this.targetLane !== this.activeLane) {
      const tgtLenM = (this.geom.laneLengthsMm[this.targetLane] || lenM * 1000) * 0.001;
      const tgtSM = lenM > 1e-4 ? sM * (tgtLenM / lenM) : sM;
      const tgt = sampleLaneAt(this.geom, this.targetLane, tgtSM * 1000);
      const b = this.laneBlend * this.laneBlend * (3 - 2 * this.laneBlend);
      cur.x = cur.x + (tgt.x - cur.x) * b;
      cur.y = cur.y + (tgt.y - cur.y) * b;
      cur.z = cur.z + (tgt.z - cur.z) * b;
      cur.offsetMm = cur.offsetMm + (tgt.offsetMm - cur.offsetMm) * b;
      cur.curvature = cur.curvature + (tgt.curvature - cur.curvature) * b;
      cur.bankRad = cur.bankRad + (tgt.bankRad - cur.bankRad) * b;
      cur.gradeRad = cur.gradeRad + (tgt.gradeRad - cur.gradeRad) * b;
      const dH = ((((tgt.headingDeg - cur.headingDeg) % 360) + 540) % 360) - 180;
      cur.headingDeg = cur.headingDeg + dH * b;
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
    if (!smp.isDigitalSwitch) this.lastSwitchPiece = -1;
    if (
      smp.isDigitalSwitch &&
      this.laneChangeReq &&
      !this.switching &&
      smp.pieceIdx !== this.lastSwitchPiece &&
      this.geom.laneCount >= 2
    ) {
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
        const oldLenM = (this.geom.laneLengthsMm[this.activeLane] || 1000) * 0.001;
        const newLenM = (this.geom.laneLengthsMm[this.targetLane] || oldLenM * 1000) * 0.001;
        if (oldLenM > 1e-4) this.sM = this.sM * (newLenM / oldLenM);
        this.activeLane = this.targetLane;
        this.switching = false;
        this.laneBlend = 1;
      }
    }

    const v = this.vMps;
    const omega = this.omega;
    const curv = smp.curvature * 1000; // 1/mm -> 1/m (+ = right turn)
    const maxDriftRad = (this.params.maxDriftDeg || 42) * DEG2RAD;
    const hSlotRad = smp.headingDeg * DEG2RAD;
    const bankRad = smp.bankRad || 0;
    const gradeRad = smp.gradeRad || 0;
    const bankCos = Math.cos(bankRad);
    const gradeCos = Math.cos(gradeRad);
    const deckNormalG = Math.max(
      0.05 * gp.m * G,
      gp.m * (G * bankCos * gradeCos + curv * v * v * Math.sin(bankRad))
    );

    // Keep psi synchronized with world heading and slot tangent
    const psi = wrapRad(this.headingRad - hSlotRad);
    this.psi = psi;
    const psiDot = omega - curv * v;
    this.psiDot = psiDot;

    const cosPsi = Math.cos(psi);
    const sinPsi = Math.sin(psi);

    // Exact lever arms relative to guide pin G (along -f)
    const L_GR = gp.dGuideM + gp.rearAxleM;             // guide pin -> solid rear axle (> 0)
    const L_GF = gp.dGuideM - gp.frontAxleM;            // signed! (< 0 if guide shifted behind front axle)
    const L_GM = gp.dGuideM + gp.rearAxleM * 0.49;      // guide pin -> traction magnet plate

    // Exact rigid-body kinematics in car body frame (+f forward, +r right)
    const vgF = v * cosPsi;
    const vgR = -v * sinPsi;

    const vcgF = vgF;
    const vcgR = vgR - omega * gp.dGuideM;

    const vrF = vgF;
    const vrR = vgR - omega * L_GR;
    const vfR = vgR - omega * L_GF;

    // Individual wheel longitudinal ground velocities
    const halfWR = gp.trackWidthRM * 0.5;
    const halfWF = gp.trackWidthFM * 0.5;
    const vRL_f = vrF + omega * halfWR;
    const vRR_f = vrF - omega * halfWR;
    const vFL_f = vgF + omega * halfWF;
    const vFR_f = vgF - omega * halfWF;

    // Per-rear-wheel track surface detection (deck / Randstreifen border / unbordered drop-off edge)
    const rearLatFromSlotM = -L_GR * sinPsi; // signed offset along +n (right)
    const rLeftLatMm = smp.offsetMm + (rearLatFromSlotM - halfWR * cosPsi) * 1000;
    const rRightLatMm = smp.offsetMm + (rearLatFromSlotM + halfWR * cosPsi) * 1000;
    const hw = smp.halfWidthMm;

    const surfaceMu = (latMm) => {
      const a = Math.abs(latMm);
      if (a <= hw) return { mu: 1.04, border: false, off: false };
      if (latMm < 0 && smp.borderLeft && a <= smp.widthLeftMm) return { mu: 0.88, border: true, off: false };
      if (latMm > 0 && smp.borderRight && a <= smp.widthRightMm) return { mu: 0.88, border: true, off: false };
      return { mu: 0.34, border: false, off: true };
    };
    const surfRL = surfaceMu(rLeftLatMm);
    const surfRR = surfaceMu(rRightLatMm);
    this.onBorder = surfRL.border || surfRR.border;
    this.offEdge = surfRL.off || surfRR.off;
    if (this.onBorder && Math.abs(v) > 0.6) this.events.onCurb = true;

    // Traction Magnet Model: vertical downforce + lateral steel-rail centering pull
    // Magnet offset along +n from slot center is dMag = -L_GM * sin(psi).
    const magScale = (this.params.magnetForce || 0) / 100;
    const fMagPeak = magScale * 4.2 * (0.088 * G);
    const d0 = 0.012 * (32 / gp.scaleDenom);
    const dMag = -L_GM * sinPsi;
    const dRatio = dMag / d0;
    const denom = 1 + dRatio * dRatio;
    const fMagDown = fMagPeak / denom;
    const fMagRearN = fMagDown * 0.72;
    const fMagFrontN = fMagDown * 0.28;
    // Restoring lateral pull toward rails along +n (opposes dMag)
    const fMagSlotN = -0.35 * fMagPeak * dRatio / (denom * denom);
    // Project slot-normal force into body frame (n = sin(psi)*f + cos(psi)*r)
    const fMagBodyF = fMagSlotN * sinPsi;
    const fMagBodyR = fMagSlotN * cosPsi;
    this.magEffPct = Math.round(magScale * 100 / denom);

    // Gravity forces (grade along +t, banking along +n) projected into car body frame
    // Uphill (gradeRad > 0) pulls backward (-t); banking in right turn (bankRad > 0) pulls inward RIGHT (+n).
    const fGradeSlot = -gp.m * G * Math.sin(gradeRad);
    const fBankSlotN = gp.m * G * Math.sin(bankRad);
    const fGravF = fGradeSlot * cosPsi + fBankSlotN * sinPsi;
    const fGravR = -fGradeSlot * sinPsi + fBankSlotN * cosPsi;

    // Dynamic Longitudinal & Lateral Weight Transfer from smoothed CG accelerations
    // In a right turn (curv > 0, psi = 0), centripetal acceleration aCgR > 0 points RIGHT (+r),
    // so inertial load transfers OUTWARD to the LEFT wheel (nRL increases, nRR decreases).
    const aLatDeckPrev = this.aCgR * bankCos - (fGravR / gp.m);
    const dNLong = clamp(gp.m * this.aCgF * gp.cgHeightM / gp.wheelbaseM, -0.32 * gp.m * G, 0.32 * gp.m * G);
    const nRearTot = Math.max(0.04, deckNormalG * 0.56 + dNLong + fMagRearN);
    const nFront = Math.max(0.02, deckNormalG * 0.44 - dNLong + fMagFrontN);
    const dNLatR = clamp(gp.m * aLatDeckPrev * gp.cgHeightM / gp.trackWidthRM * 0.58, -0.45 * nRearTot, 0.45 * nRearTot);
    const dNLatF = clamp(gp.m * aLatDeckPrev * gp.cgHeightM / gp.trackWidthFM * 0.42, -0.45 * nFront, 0.45 * nFront);
    const nRL = nRearTot * 0.5 + dNLatR;
    const nRR = nRearTot * 0.5 - dNLatR;
    const nFL = nFront * 0.5 + dNLatF;
    const nFR = nFront * 0.5 - dNLatF;

    // Combined-Slip Pacejka / Brush Tire Model (smooth & well-defined down to v = 0)
    const evalTire = (vLong, vLat, vWheelSurf, nLoad, muSurf, radiusM) => {
      const vRef = Math.max(0.18, Math.abs(vLong), Math.abs(vWheelSurf));
      const sx = clamp((vWheelSurf - vLong) / vRef, -3, 3);
      const sy = clamp(-vLat / vRef, -3, 3);
      const sm = Math.hypot(sx, sy);
      if (sm < 1e-5) {
        const slope0 = muSurf * nLoad * 3.6 * radiusM * radiusM / vRef;
        return { fx: 0, fy: 0, sm: 0, kOmega: slope0 };
      }
      const th = Math.tanh(sm * 3.6);
      const drop = 1 - 0.16 * clamp(sm - 0.45, 0, 1);
      const muEff = muSurf * th * drop;
      const fMax = muEff * nLoad;
      const fx = (sx / sm) * fMax;
      const fy = (sy / sm) * fMax;
      // Local spin-damping Jacobian d(fx*r)/d(omega) for unconditionally stable semi-implicit axle step
      const sech2 = Math.max(0.04, 1 - th * th);
      const kOmega = (muSurf * nLoad * 3.6 * sech2 * radiusM * radiusM) / vRef;
      return { fx, fy, sm, kOmega };
    };

    // Solid rear axle tires (shared angular velocity omegaRear)
    const vRearSurf = this.omegaRear * gp.rRearM;
    const fRL = evalTire(vRL_f, vrR, vRearSurf, nRL, surfRL.mu, gp.rRearM);
    const fRR = evalTire(vRR_f, vrR, vRearSurf, nRR, surfRR.mu, gp.rRearM);
    this.rearSlipMag = Math.max(fRL.sm, fRR.sm);

    // DC Slotcar Motor + Shorted-Winding Electromagnetic Dynamic Brake
    const vMaxScale = (this.params.topSpeedPct || 75) / 100;
    const scaleFactor = gp.scaleDenom === 43 ? 0.85 : 1.0;
    const maxNoLoadSpeed = 5.4 * vMaxScale * scaleFactor;
    const omegaMax = maxNoLoadSpeed / gp.rRearM;
    // Realistic 1:32 Mabuchi/SCX rear-axle stall torque (~20-32 mN·m after 3:1 crown gear)
    const motorStallTorque = 0.026 * (0.45 + 0.55 * vMaxScale) * scaleFactor;
    const uCmd = clamp(this.throttle, 0, 1);
    const brakeCmd = clamp(this.brake, 0, 1);

    let motorTorque = 0;
    let kMotor = 0;
    if (uCmd > 0.01 && brakeCmd < 0.05) {
      const rawMotor = motorStallTorque * (uCmd - this.omegaRear / omegaMax);
      if (rawMotor < 0) {
        motorTorque = rawMotor * 0.45;
        kMotor = (motorStallTorque * 0.45) / omegaMax;
      } else {
        motorTorque = rawMotor;
        kMotor = motorStallTorque / omegaMax;
      }
    } else {
      // Shorted-winding electromagnetic dynamic braking (real slotcar hand-controller release / brake)
      const brakeGain = 0.42 + brakeCmd * 0.95;
      motorTorque = -motorStallTorque * brakeGain * (this.omegaRear / omegaMax);
      kMotor = (motorStallTorque * brakeGain) / omegaMax;
    }

    // Semi-implicit solid rear axle integration with true physical reflected armature + wheel inertia
    // (~2.2e-6 kg·m^2 -> ~19 g equivalent translational mass at r=10.7mm; zero high-grip chatter at 1000 Hz)
    const iRearAxle = 0.0000022 * scaleFactor * scaleFactor;
    const roadLoadTorque = (fRL.fx + fRR.fx) * gp.rRearM;
    const kRearTotal = kMotor + fRL.kOmega + fRR.kOmega;
    this.omegaRear += ((motorTorque - roadLoadTorque) * dt) / (iRearAxle + kRearTotal * dt);
    if (this.omegaRear < 0 && v < 0.05) this.omegaRear = 0;

    // Independent free-rolling front wheels (minimal grip muFront = 0.12; outer wheel rolls further!)
    const muFront = 0.12;
    const iFrontWheel = 0.00000025 * scaleFactor * scaleFactor;
    const fFL = evalTire(vFL_f, vfR, this.omegaFL * gp.rFrontM, nFL, muFront, gp.rFrontM);
    const fFR = evalTire(vFR_f, vfR, this.omegaFR * gp.rFrontM, nFR, muFront, gp.rFrontM);
    const fBearL = 0.000004 * Math.tanh(this.omegaFL * 4);
    const fBearR = 0.000004 * Math.tanh(this.omegaFR * 4);
    this.omegaFL += ((-fFL.fx * gp.rFrontM - fBearL) * dt) / (iFrontWheel + fFL.kOmega * dt);
    this.omegaFR += ((-fFR.fx * gp.rFrontM - fBearR) * dt) / (iFrontWheel + fFR.kOmega * dt);

    // Aerodynamic drag opposing CG velocity, tire rolling resistance, and slot braid friction
    const vCgMag = Math.hypot(vcgF, vcgR);
    const fAeroF = -0.018 * vCgMag * vcgF;
    const fAeroR = -0.018 * vCgMag * vcgR;
    const fRollF = -0.020 * (deckNormalG + fMagDown) * Math.tanh(vgF * 12);
    const fBraidSlot = -0.012 * (deckNormalG * 0.44 + fMagFrontN) * Math.tanh(v * 12);
    const fBraidF = fBraidSlot * cosPsi;
    const fBraidR = -fBraidSlot * sinPsi;

    // Total external forces in body frame (f, r)
    const F_f = fRL.fx + fRR.fx + fFL.fx + fFR.fx + fMagBodyF + fGravF + fAeroF + fRollF + fBraidF;
    const F_r = fRL.fy + fRR.fy + fFL.fy + fFR.fy + fMagBodyR + fGravR + fAeroR + fBraidR;

    // Exact torques about guide pin G (tau = rho_f * F_r - rho_r * F_f)
    // Rear axle at (-L_GR, 0); left wheel at (-L_GR, -halfWR), right wheel at (-L_GR, +halfWR):
    const tauRear = -L_GR * (fRL.fy + fRR.fy) + halfWR * (fRL.fx - fRR.fx);
    // Front axle at (-L_GF, 0) — signed L_GF handles rearward guide positions accurately:
    const tauFront = -L_GF * (fFL.fy + fFR.fy) + halfWF * (fFL.fx - fFR.fx);
    // Magnet lateral centering pull at (-L_GM, 0):
    const tauMag = -L_GM * fMagBodyR;
    // Guide braid swivel friction & light centering spring (pure couple at pivot):
    const tauBraid = -0.0012 * psiDot - 0.0018 * psi;
    // CG-applied external forces (grade + banking gravity + aero drag) at (-dGuideM, 0):
    const tauExtCG = -gp.dGuideM * (fGravR + fAeroR);
    // Unbordered deck-edge drop-off lip bump (only while moving; vanishes cleanly at rest)
    let tauEdge = 0;
    if (this.offEdge && v > 0.22) {
      const edgeDir = (surfRL.off && !surfRR.off) ? 1 : (surfRR.off && !surfRL.off) ? -1 : Math.sign(psi || curv || 1);
      tauEdge = edgeDir * 0.0024 * Math.min(1, v / 1.4);
    }

    const tauG = tauRear + tauFront + tauMag + tauBraid + tauExtCG + tauEdge;

    // Exact 2x2 Coupled Mass Matrix Solve:
    //   m * s_dd + M12 * alpha = Q_s
    //   M12 * s_dd + I_G * alpha = Q_th
    const I_G = gp.iz + gp.m * gp.dGuideM * gp.dGuideM;
    const M12 = gp.m * gp.dGuideM * sinPsi;
    const Q_s = F_f * cosPsi - F_r * sinPsi - gp.m * gp.dGuideM * omega * omega * cosPsi - curv * (tauMag + tauBraid);
    const Q_th = tauG + gp.m * gp.dGuideM * curv * v * v * cosPsi;
    const det = gp.m * I_G - M12 * M12;

    const s_dd = (I_G * Q_s - M12 * Q_th) / det;
    const alpha = (-M12 * Q_s + gp.m * Q_th) / det;

    // Exact CG accelerations & guide pin lateral constraint force N_G
    // In a right turn (curv > 0, psi = 0), aCgR_now = +curv * v^2 > 0 (centripetal inward RIGHT +r).
    const aCgF_now = s_dd * cosPsi + curv * v * v * sinPsi + gp.dGuideM * omega * omega;
    const aCgR_now = -s_dd * sinPsi + curv * v * v * cosPsi - gp.dGuideM * alpha;
    const N_G = gp.m * (aCgF_now * sinPsi + aCgR_now * cosPsi) - (F_f * sinPsi + F_r * cosPsi);

    // Smooth CG accelerations for next substep's weight transfer (tau ~ 15 ms)
    const lpAlpha = dt / (0.015 + dt);
    this.aCgF += (aCgF_now - this.aCgF) * lpAlpha;
    this.aCgR += (aCgR_now - this.aCgR) * lpAlpha;

    // Trapezoidal velocity & world-heading integration
    let vNew = v + s_dd * dt;
    if (vNew < 0) vNew = 0;
    let omegaNew = omega + alpha * dt;

    const ds = 0.5 * (v + vNew) * dt;
    const dTheta = 0.5 * (omega + omegaNew) * dt;

    // Advance arc-length s & detect Start/Finish lap crossing
    this.prevS = this.sM;
    this.sM += ds;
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
      vNew = 0;
      omegaNew *= 0.9;
    }

    // Sample new track pose after advancing sM (seamless across straight<->curve transitions!)
    const { cur: smpNew } = this._laneSample(this.sM);
    const hNew = smpNew.headingDeg * DEG2RAD;
    const curvNew = smpNew.curvature * 1000;

    // Integrate true world heading and derive exact relative drift angle psi
    let psiNew = wrapRad((this.headingRad + dTheta) - hNew);

    // Enforce guide-blade swivel stop [-maxDriftRad, +maxDriftRad]
    let hitStop = false;
    if (psiNew > maxDriftRad) {
      psiNew = maxDriftRad;
      const psiDotNew = omegaNew - curvNew * vNew;
      if (psiDotNew > 0) {
        hitStop = true;
        omegaNew = curvNew * vNew - 0.15 * psiDotNew;
      }
    } else if (psiNew < -maxDriftRad) {
      psiNew = -maxDriftRad;
      const psiDotNew = omegaNew - curvNew * vNew;
      if (psiDotNew < 0) {
        hitStop = true;
        omegaNew = curvNew * vNew - 0.15 * psiDotNew;
      }
    }

    // Slotted guardrail (Leitplanke) rear-bumper contact bounce & plastic scrub
    if (smpNew.railLeft || smpNew.railRight) {
      const L_G_tail = gp.dGuideM + gp.lengthM * 0.48;
      const halfBodyW = Math.max(halfWR, gp.widthM * 0.48);
      const R_tail = Math.hypot(L_G_tail, halfBodyW);
      const phiTail = Math.atan2(halfBodyW, L_G_tail);
      const railPadMm = 1.5;

      if (smpNew.railLeft && psiNew > 0) {
        const limitLeftM = (smpNew.widthLeftMm - railPadMm + smpNew.offsetMm) * 0.001;
        if (limitLeftM < R_tail) {
          const psiMaxRail = Math.max(0.035, Math.asin(clamp(limitLeftM / R_tail, -1, 1)) - phiTail);
          if (psiNew > psiMaxRail) {
            psiNew = psiMaxRail;
            const psiDotNew = omegaNew - curvNew * vNew;
            if (psiDotNew > 0) {
              const impact = psiDotNew * L_G_tail;
              omegaNew = curvNew * vNew - 0.22 * psiDotNew;
              vNew *= Math.max(0.86, 1 - 0.05 * Math.min(1, impact * 2.5));
              if (impact > 0.07) {
                this.events.guardrailHit = Math.max(this.events.guardrailHit, clamp(impact * 1.2, 0.08, 1));
              }
            } else {
              vNew *= Math.max(0.985, 1 - 1.2 * dt);
            }
          }
        }
      }

      if (smpNew.railRight && psiNew < 0) {
        const limitRightM = (smpNew.widthRightMm - railPadMm - smpNew.offsetMm) * 0.001;
        if (limitRightM < R_tail) {
          const psiMinRail = -Math.max(0.035, Math.asin(clamp(limitRightM / R_tail, -1, 1)) - phiTail);
          if (psiNew < psiMinRail) {
            psiNew = psiMinRail;
            const psiDotNew = omegaNew - curvNew * vNew;
            if (psiDotNew < 0) {
              const impact = -psiDotNew * L_G_tail;
              omegaNew = curvNew * vNew - 0.22 * psiDotNew;
              vNew *= Math.max(0.86, 1 - 0.05 * Math.min(1, impact * 2.5));
              if (impact > 0.07) {
                this.events.guardrailHit = Math.max(this.events.guardrailHit, clamp(impact * 1.2, 0.08, 1));
              }
            } else {
              vNew *= Math.max(0.985, 1 - 1.2 * dt);
            }
          }
        }
      }
    }

    // Commit kinematic state (re-anchored mod 2pi to prevent unbounded growth over many laps)
    this.psi = psiNew;
    this.headingRad = hNew + psiNew;
    this.vMps = vNew;
    this.omega = omegaNew;
    this.psiDot = omegaNew - curvNew * vNew;

    // Lateral G & dynamic suspension roll/pitch
    // In a right turn (aLatDeckNow > 0), car roof leans outward LEFT -> rollRad < 0 in car's +X-left frame.
    const aLatDeckNow = aCgR_now * bankCos - (fGravR / gp.m);
    this.latG = aLatDeckNow / G;
    const rollTarget = clamp(-aLatDeckNow * 0.0085, -0.14, 0.14);
    this.rollRad += (rollTarget - this.rollRad) * Math.min(1, dt * 18);
    this.pitchRad += (clamp(-aCgF_now * 0.011, -0.06, 0.06) - this.pitchRad) * Math.min(1, dt * 14);

    // Check Deslot conditions (when NOT disabled!)
    if (!this.params.disableDeslot && vNew > 0.65) {
      const offEdgePenalty = this.offEdge ? 0.68 : 1.0;
      const guideHold = Math.max(0.20 * gp.m * G, nFront);
      const tippingTorque = Math.abs(gp.m * aLatDeckNow) * gp.cgHeightM;
      const stabilizingTorque = (deckNormalG + fMagDown) * (gp.trackWidthRM * 0.48);

      const overTip = tippingTorque > stabilizingTorque * 1.15 * offEdgePenalty;
      const overStop = hitStop && Math.abs(N_G) > guideHold * 1.1 * offEdgePenalty;
      const overGuide = Math.abs(N_G) > guideHold * 2.1 * offEdgePenalty;

      if (overTip || overStop || overGuide) {
        this._syncWorldFromSlot();
        this._triggerDeslot(hNew, omegaNew, gp);
        return;
      }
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

    // Exact CG linear velocity at deslot: v_C = v * t - d_g * omega * r
    // where t = (cos h, sin h) and r = (-sin theta, cos theta)
    const ch = Math.cos(hSlotRad);
    const sh = Math.sin(hSlotRad);
    const ct = Math.cos(this.headingRad);
    const st = Math.sin(this.headingRad);

    this.fbVx = this.vMps * ch + gp.dGuideM * omegaCar * st;
    this.fbVz = this.vMps * sh - gp.dGuideM * omegaCar * ct;
    this.fbVy = Math.min(0.45, Math.abs(this.vMps) * 0.14);
    this.fbOmega = omegaCar * 1.15 + (this.psi >= 0 ? 1.5 : -1.5);
    this.fbRollVel = -Math.sign(this.latG || 1) * 3.5;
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

    // Check guardrail bounce or floor drop relative to track centerline
    const { cur: smp } = this._laneSample(this.sM);
    const dxMm = (this.worldX * 1000) - smp.x;
    const dyMm = (this.worldZ * 1000) - smp.y;
    const latMm = smp.offsetMm + dxMm * smp.rnx + dyMm * smp.rny;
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
        this.events.guardrailHit = Math.max(this.events.guardrailHit, Math.min(1, Math.abs(vn)));
      }
    }
    if (smp.railRight && latMm > smp.widthRightMm - 16 && this.worldY < deckY + 0.04) {
      const vn = this.fbVx * smp.rnx + this.fbVz * smp.rny;
      if (vn > 0) {
        this.fbVx -= 1.5 * vn * smp.rnx;
        this.fbVz -= 1.5 * vn * smp.rny;
        this.fbVx *= 0.72;
        this.fbVz *= 0.72;
        this.events.guardrailHit = Math.max(this.events.guardrailHit, Math.min(1, Math.abs(vn)));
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
    this.currentLapS = Math.max(0, this.simTime - this.lapStartTime);

    if (this.deslotTimer <= 0) {
      this.reslotInPlace();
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
    const cosGrade = Math.cos(this.gradeRad);
    this.worldX = this.guideWorldX - fx * gp.dGuideM * cosGrade;
    this.worldZ = this.guideWorldZ - fz * gp.dGuideM * cosGrade;
    this.worldY = this.guideWorldY
      - gp.dGuideM * Math.sin(this.gradeRad) * Math.cos(this.psi)
      + gp.dGuideM * Math.sin(this.psi) * Math.sin(this.bankRad);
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
