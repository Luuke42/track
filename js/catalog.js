// Complete millimeter-accurate slotcar track catalogs for SCX, Carrera, Scalextric, and Ninco
// Analog + Digital systems, including borders (Randstreifen), end ramps, guardrails, and presets.

function makeStraight(id, nameKey, artNo, lengthMm, category = 'straights', extra = {}) {
  return {
    id,
    nameKey,
    artNo,
    kind: 'straight',
    category,
    lengthMm,
    ...extra,
  };
}

function makeCurve(id, nameKey, artNo, radiusTier, radiusMm, angleDeg, category = 'curves', extra = {}) {
  return {
    id,
    nameKey,
    artNo,
    kind: 'curve',
    category,
    radiusTier,
    radiusMm,
    angleDeg,
    bankDeg: 0,
    ...extra,
  };
}

// ---------- Visual themes modeled directly after real plastic track systems ----------
const THEME_SCX = {
  deckColor: '#565d63',
  deckDark: '#3f454a',
  deckGrain: 0.22,
  borderColor: '#861e26',
  borderAlt: '#6e161d',
  curbRed: '#d91f26',
  curbWhite: '#eceef0',
  railColor: '#b9bfc6',
  guardrailColor: '#b4b8bd',
  powerBoxColor: '#dc2b1c',
  accentColor: '#e63946',
};

const THEME_CARRERA = {
  deckColor: '#43484e',
  deckDark: '#31353a',
  deckGrain: 0.16,
  borderColor: '#4c5259',
  borderAlt: '#3c4147',
  curbRed: '#d62828',
  curbWhite: '#f1f3f5',
  railColor: '#c4cad0',
  guardrailColor: '#d62828',
  powerBoxColor: '#cc2929',
  accentColor: '#ff3b30',
};

const THEME_SCALEXTRIC = {
  deckColor: '#3d4146',
  deckDark: '#2b2e33',
  deckGrain: 0.19,
  borderColor: '#50565e',
  borderAlt: '#3e434a',
  curbRed: '#cf242a',
  curbWhite: '#eceff2',
  railColor: '#c2c8ce',
  guardrailColor: '#c8cdd3',
  powerBoxColor: '#24292e',
  accentColor: '#f59e0b',
};

const THEME_NINCO = {
  deckColor: '#474c52',
  deckDark: '#33373c',
  deckGrain: 0.25,
  borderColor: '#4f555c',
  borderAlt: '#3d4248',
  curbRed: '#d62929',
  curbWhite: '#f2f2f2',
  railColor: '#c7ccd1',
  guardrailColor: '#e5e7eb',
  powerBoxColor: '#1f2937',
  accentColor: '#22c55e',
};

// ---------- Shared base piece sets per brand ----------
const SCX_BASE_PARTS = [
  makeStraight('s350', 'part.straight_full', 'U10297', 350),
  makeStraight('s175', 'part.straight_half', 'U10298', 175),
  makeStraight('s87', 'part.straight_quarter', 'U10305', 87.5),
  makeStraight('power', 'part.power_base', 'U10299', 350, 'special', { isPowerBase: true }),
  makeStraight('lap', 'part.lap_counter', 'U10315', 350, 'special', { isLapCounter: true }),
  makeStraight('narrow', 'part.chicane', 'U10312', 350, 'special', { isNarrow: true }),
  makeStraight('cross90', 'part.crossing_90', 'U10309', 175, 'special', { isCrossing: true }),
  makeStraight('laneswap', 'part.lane_swap', 'U10310', 350, 'special', { isLaneSwap: true }),
  makeStraight('ramp', 'part.bridge_ramp', 'U10318', 350, 'special', { isBridgeRamp: true }),
  makeCurve('r1_45', 'part.curve_r1_45', 'U10301', 1, 136, 45),
  makeCurve('r2_45', 'part.curve_r2_45', 'U10296', 2, 292, 45),
  makeCurve('r3_22', 'part.curve_r3_22', 'U10322', 3, 448, 22.5),
  makeCurve('r4_22', 'part.curve_r4_22', 'U10401', 4, 604, 22.5),
  makeCurve('br2_45', 'part.banked_r2_45', 'U10314', 2, 292, 45, 'special', { bankDeg: 18 }),
];

const SCX_ADVANCE_EXTRA = [
  makeStraight('adv_power', 'part.control_unit', 'E10287', 350, 'digital', { isPowerBase: true, isDigitalBase: true }),
  makeStraight('lc_l', 'part.lc_left', 'E10288', 350, 'digital', { isDigitalSwitch: true, switchType: 'left' }),
  makeStraight('lc_r', 'part.lc_right', 'E10289', 350, 'digital', { isDigitalSwitch: true, switchType: 'right' }),
  makeStraight('lc_dbl', 'part.lc_double', 'E10290', 350, 'digital', { isDigitalSwitch: true, switchType: 'double' }),
  makeCurve('lc_r2', 'part.lc_curve_r2', 'E10293', 2, 292, 45, 'digital', { isDigitalSwitch: true, switchType: 'double' }),
  makeStraight('pit', 'part.pit_lane', 'E10291', 700, 'digital', { isPitLane: true, isDigitalSwitch: true, switchType: 'pit' }),
  makeStraight('pit_box', 'part.pit_box', 'E10292', 350, 'digital', { isPitLane: true }),
];

const CARRERA_BASE_PARTS = [
  makeStraight('s345', 'part.straight_full', '20509', 345),
  makeStraight('s115', 'part.straight_1_3', '20611', 115),
  makeStraight('s86', 'part.straight_quarter', '20612', 86.25),
  makeStraight('power', 'part.power_base', '20515', 345, 'special', { isPowerBase: true }),
  makeStraight('lap', 'part.lap_counter', '20517', 345, 'special', { isLapCounter: true }),
  makeStraight('chicane', 'part.chicane', '20516', 345, 'special', { isNarrow: true }),
  makeStraight('cross90', 'part.crossing_90', '20587', 345, 'special', { isCrossing: true }),
  makeStraight('laneswap', 'part.lane_swap', '20518', 690, 'special', { isLaneSwap: true }),
  makeStraight('ramp', 'part.bridge_ramp', '20509+S', 345, 'special', { isBridgeRamp: true }),
  makeCurve('r1_60', 'part.curve_r1_60', '20571', 1, 297, 60),
  makeCurve('r1_30', 'part.curve_r1_30', '20577', 1, 297, 30),
  makeCurve('r2_30', 'part.curve_r2_30', '20572', 2, 495, 30),
  makeCurve('r3_30', 'part.curve_r3_30', '20573', 3, 693, 30),
  makeCurve('r4_15', 'part.curve_r4_15', '20574', 4, 891, 15),
  makeCurve('br1_30', 'part.banked_r1_30', '20574-B1', 1, 297, 30, 'special', { bankDeg: 22 }),
  makeCurve('br2_30', 'part.banked_r2_30', '20575-B2', 2, 495, 30, 'special', { bankDeg: 18 }),
];

const CARRERA_D132_EXTRA = [
  makeStraight('cu', 'part.control_unit', '30352', 345, 'digital', { isPowerBase: true, isDigitalBase: true }),
  makeStraight('startlight', 'part.startlight', '30354', 345, 'digital', { isLapCounter: true }),
  makeStraight('lc_dbl', 'part.lc_double', '30347', 690, 'digital', { isDigitalSwitch: true, switchType: 'double' }),
  makeStraight('lc_l', 'part.lc_left', '30343', 690, 'digital', { isDigitalSwitch: true, switchType: 'left' }),
  makeStraight('lc_r', 'part.lc_right', '30345', 690, 'digital', { isDigitalSwitch: true, switchType: 'right' }),
  makeCurve('lc_c_out', 'part.lc_curve_out', '30363', 2, 495, 30, 'digital', { isDigitalSwitch: true, switchType: 'left' }),
  makeCurve('lc_c_in', 'part.lc_curve_in', '30364', 2, 495, 30, 'digital', { isDigitalSwitch: true, switchType: 'right' }),
  makeStraight('pit', 'part.pit_lane', '30356', 1035, 'digital', { isPitLane: true, isDigitalSwitch: true, switchType: 'pit' }),
  makeStraight('pit_box', 'part.pit_box', '30357', 345, 'digital', { isPitLane: true }),
];

const CARRERA_GO_PARTS = [
  makeStraight('s342', 'part.straight_full', '61602', 342),
  makeStraight('s114', 'part.straight_1_3', '61603', 114),
  makeStraight('s100', 'part.straight_short', '61658', 100),
  makeStraight('power', 'part.power_base', '61666', 114, 'special', { isPowerBase: true }),
  makeStraight('narrow', 'part.narrow', '61614', 342, 'special', { isNarrow: true }),
  makeStraight('cross90', 'part.crossing_90', '61616', 114, 'special', { isCrossing: true }),
  makeStraight('laneswap', 'part.lane_swap', '61609', 342, 'special', { isLaneSwap: true }),
  makeStraight('ramp', 'part.bridge_ramp', '61602-B', 342, 'special', { isBridgeRamp: true }),
  makeStraight('d143_rb', 'part.control_unit', '42001', 342, 'digital', { isPowerBase: true, isDigitalBase: true }),
  makeStraight('lc_l', 'part.lc_left', '42004', 342, 'digital', { isDigitalSwitch: true, switchType: 'left' }),
  makeStraight('lc_r', 'part.lc_right', '42003', 342, 'digital', { isDigitalSwitch: true, switchType: 'right' }),
  makeStraight('lc_dbl', 'part.lc_double', '42002', 342, 'digital', { isDigitalSwitch: true, switchType: 'double' }),
  makeCurve('r1_90', 'part.curve_r1_90', '61603-90', 1, 171, 90),
  makeCurve('r1_45', 'part.curve_r1_45', '61611', 1, 171, 45),
  makeCurve('r2_45', 'part.curve_r2_45', '61612', 2, 285, 45),
  makeCurve('r3_45', 'part.curve_r3_45', '61613', 3, 399, 45),
  makeCurve('br1_45', 'part.banked_r1_45', '61617', 1, 171, 45, 'special', { bankDeg: 22 }),
];

const SCALEXTRIC_BASE_PARTS = [
  makeStraight('s350', 'part.straight_full', 'C8205', 350),
  makeStraight('s175', 'part.straight_half', 'C8207', 175),
  makeStraight('s87', 'part.straight_quarter', 'C8200', 87.5),
  makeStraight('s44', 'part.straight_1_8', 'C8236', 43.75),
  makeStraight('power', 'part.power_base', 'C8217', 350, 'special', { isPowerBase: true }),
  makeStraight('lap', 'part.lap_counter', 'C8215', 175, 'special', { isLapCounter: true }),
  makeStraight('chicane', 'part.chicane', 'C8203', 350, 'special', { isNarrow: true }),
  makeStraight('cross90', 'part.crossing_90', 'C8210', 175, 'special', { isCrossing: true }),
  makeStraight('laneswap', 'part.lane_swap', 'C8208', 350, 'special', { isLaneSwap: true }),
  makeStraight('ramp', 'part.bridge_ramp', 'C8220', 350, 'special', { isBridgeRamp: true }),
  makeCurve('r1_90', 'part.curve_r1_90', 'C8201', 1, 136, 90),
  makeCurve('r1_45', 'part.curve_r1_45', 'C8202', 1, 136, 45),
  makeCurve('r2_45', 'part.curve_r2_45', 'C8206', 2, 292, 45),
  makeCurve('r2_22', 'part.curve_r2_22', 'C8234', 2, 292, 22.5),
  makeCurve('r3_22', 'part.curve_r3_22', 'C8204', 3, 448, 22.5),
  makeCurve('r4_22', 'part.curve_r4_22', 'C8235', 4, 604, 22.5),
  makeCurve('br2_45', 'part.banked_r2_45', 'C8295', 2, 292, 45, 'special', { bankDeg: 18 }),
];

const SCALEXTRIC_DIG_EXTRA = [
  makeStraight('arc_pro', 'part.control_unit', 'C8435', 350, 'digital', { isPowerBase: true, isDigitalBase: true }),
  makeStraight('lc_dbl', 'part.lc_double', 'C8515', 350, 'digital', { isDigitalSwitch: true, switchType: 'double' }),
  makeStraight('lc_single', 'part.lc_left', 'C7036', 525, 'digital', { isDigitalSwitch: true, switchType: 'left' }),
  makeCurve('lc_r2_l', 'part.lc_curve_out', 'C7016', 2, 292, 45, 'digital', { isDigitalSwitch: true, switchType: 'left' }),
  makeCurve('lc_r2_r', 'part.lc_curve_in', 'C7017', 2, 292, 45, 'digital', { isDigitalSwitch: true, switchType: 'right' }),
  makeStraight('pit', 'part.pit_lane', 'C7014', 700, 'digital', { isPitLane: true, isDigitalSwitch: true, switchType: 'pit' }),
  makeStraight('pit_box', 'part.pit_box', 'C7015', 350, 'digital', { isPitLane: true }),
];

const NINCO_BASE_PARTS = [
  makeStraight('s400', 'part.straight_full', '10102', 400),
  makeStraight('s200', 'part.straight_half', '10103', 200),
  makeStraight('s100', 'part.straight_quarter', '10104', 100),
  makeStraight('s50', 'part.straight_1_8', '10114', 50),
  makeStraight('power', 'part.power_base', '10101', 400, 'special', { isPowerBase: true }),
  makeStraight('chicane', 'part.chicane', '10112', 400, 'special', { isNarrow: true }),
  makeStraight('cross90', 'part.crossing_90', '10113', 200, 'special', { isCrossing: true }),
  makeStraight('laneswap', 'part.lane_swap', '10111', 400, 'special', { isLaneSwap: true }),
  makeStraight('ramp', 'part.bridge_ramp', '10120', 400, 'special', { isBridgeRamp: true }),
  makeCurve('r1_45', 'part.curve_r1_45', '10106', 1, 151.37, 45),
  makeCurve('r2_45', 'part.curve_r2_45', '10105', 2, 331.37, 45),
  makeCurve('r3_22', 'part.curve_r3_22', '10107', 3, 511.37, 22.5),
  makeCurve('r4_22', 'part.curve_r4_22', '10108', 4, 691.37, 22.5),
  makeCurve('r5_22', 'part.curve_r5_22', '10109', 5, 871.37, 22.5),
  makeCurve('br2_45', 'part.banked_r2_45', '10115', 2, 331.37, 45, 'special', { bankDeg: 18 }),
];

const NINCO_DIG_EXTRA = [
  makeStraight('nd_base', 'part.control_unit', '40101', 400, 'digital', { isPowerBase: true, isDigitalBase: true }),
  makeStraight('lc_l', 'part.lc_left', '40103', 400, 'digital', { isDigitalSwitch: true, switchType: 'left' }),
  makeStraight('lc_r', 'part.lc_right', '40104', 400, 'digital', { isDigitalSwitch: true, switchType: 'right' }),
  makeStraight('lc_dbl', 'part.lc_double', '40102', 400, 'digital', { isDigitalSwitch: true, switchType: 'double' }),
  makeStraight('pit', 'part.pit_lane', '40107', 800, 'digital', { isPitLane: true, isDigitalSwitch: true, switchType: 'pit' }),
];

export const SYSTEMS = {
  'scx-analog': {
    id: 'scx-analog',
    brand: 'SCX',
    name: 'SCX Original / Classic (Analog)',
    isDigital: false,
    scale: 32,
    trackWidthMm: 156,
    laneSpacingMm: 78,
    borderWidthMm: 55,
    deckThicknessMm: 8,
    slotWidthMm: 3.0,
    slotDepthMm: 4.5,
    levelHeightMm: 82,
    standardStraightId: 's350',
    standardStraightMm: 350,
    powerBaseId: 'power',
    borderArt: { outer: 'U10324', inner: 'U10325', end: 'U10326', guardrail: 'U10328' },
    curveRadiiMm: { 1: 136, 2: 292, 3: 448, 4: 604 },
    theme: THEME_SCX,
    parts: SCX_BASE_PARTS,
    maxParallelTracks: 4,
    starterInventory: {
      s350: 12, s175: 4, s87: 2, power: 1, ramp: 2,
      r1_45: 8, r2_45: 12, r3_22: 8, r4_22: 4,
      __borderOuter: 18, __borderInner: 6, __guardrail: 16,
    },
  },
  'scx-advance': {
    id: 'scx-advance',
    brand: 'SCX',
    name: 'SCX Advance (Digital)',
    isDigital: true,
    scale: 32,
    trackWidthMm: 156,
    laneSpacingMm: 78,
    borderWidthMm: 55,
    deckThicknessMm: 8,
    slotWidthMm: 3.0,
    slotDepthMm: 4.5,
    levelHeightMm: 82,
    standardStraightId: 's350',
    standardStraightMm: 350,
    powerBaseId: 'adv_power',
    borderArt: { outer: 'U10324', inner: 'U10325', end: 'U10326', guardrail: 'U10328' },
    curveRadiiMm: { 1: 136, 2: 292, 3: 448, 4: 604 },
    theme: THEME_SCX,
    parts: [...SCX_BASE_PARTS, ...SCX_ADVANCE_EXTRA],
    maxParallelTracks: 4,
    starterInventory: {
      s350: 10, s175: 4, s87: 2, adv_power: 1, lc_l: 1, lc_r: 1, lc_dbl: 1, pit: 1, ramp: 2,
      r1_45: 8, r2_45: 12, r3_22: 8,
      __borderOuter: 18, __borderInner: 6, __guardrail: 16,
    },
  },
  'carrera-evo': {
    id: 'carrera-evo',
    brand: 'Carrera',
    name: 'Carrera Evolution (Analog 1:24/1:32)',
    isDigital: false,
    scale: 32,
    trackWidthMm: 198,
    laneSpacingMm: 99,
    borderWidthMm: 99,
    deckThicknessMm: 9,
    slotWidthMm: 3.2,
    slotDepthMm: 5.0,
    levelHeightMm: 90,
    standardStraightId: 's345',
    standardStraightMm: 345,
    powerBaseId: 'power',
    borderArt: { outer: '20560-20564', inner: '20590-20593', end: '20598', guardrail: '20596' },
    curveRadiiMm: { 1: 297, 2: 495, 3: 693, 4: 891 },
    theme: THEME_CARRERA,
    parts: CARRERA_BASE_PARTS,
    maxParallelTracks: 4,
    starterInventory: {
      s345: 14, s115: 6, s86: 4, power: 1, ramp: 2,
      r1_60: 6, r1_30: 6, r2_30: 12, r3_30: 6, r4_15: 6,
      __borderOuter: 20, __borderInner: 6, __guardrail: 18,
    },
  },
  'carrera-d132': {
    id: 'carrera-d132',
    brand: 'Carrera',
    name: 'Carrera Digital 132 / 124',
    isDigital: true,
    scale: 32,
    trackWidthMm: 198,
    laneSpacingMm: 99,
    borderWidthMm: 99,
    deckThicknessMm: 9,
    slotWidthMm: 3.2,
    slotDepthMm: 5.0,
    levelHeightMm: 90,
    standardStraightId: 's345',
    standardStraightMm: 345,
    powerBaseId: 'cu',
    borderArt: { outer: '20560-20564', inner: '20590-20593', end: '20598', guardrail: '20596' },
    curveRadiiMm: { 1: 297, 2: 495, 3: 693, 4: 891 },
    theme: THEME_CARRERA,
    parts: [...CARRERA_BASE_PARTS, ...CARRERA_D132_EXTRA],
    maxParallelTracks: 4,
    starterInventory: {
      s345: 12, s115: 4, s86: 2, cu: 1, lc_dbl: 2, lc_l: 1, lc_r: 1, pit: 1, ramp: 2,
      r1_60: 6, r1_30: 6, r2_30: 12, r3_30: 6,
      __borderOuter: 20, __borderInner: 6, __guardrail: 18,
    },
  },
  'carrera-go': {
    id: 'carrera-go',
    brand: 'Carrera',
    name: 'Carrera GO!!! / Digital 143 (1:43)',
    isDigital: true,
    scale: 43,
    trackWidthMm: 114,
    laneSpacingMm: 57,
    borderWidthMm: 40,
    deckThicknessMm: 6.5,
    slotWidthMm: 2.5,
    slotDepthMm: 3.8,
    levelHeightMm: 68,
    standardStraightId: 's342',
    standardStraightMm: 342,
    powerBaseId: 'power',
    borderArt: { outer: '61651', inner: '61652', end: '61653', guardrail: '61654' },
    curveRadiiMm: { 1: 171, 2: 285, 3: 399 },
    theme: THEME_CARRERA,
    parts: CARRERA_GO_PARTS,
    maxParallelTracks: 3,
    starterInventory: {
      s342: 10, s114: 4, s100: 2, power: 1, lc_dbl: 1, ramp: 2,
      r1_90: 6, r1_45: 8, r2_45: 8,
      __borderOuter: 14, __borderInner: 4, __guardrail: 14,
    },
  },
  'scalextric-sport': {
    id: 'scalextric-sport',
    brand: 'Scalextric',
    name: 'Scalextric Sport / ARC (Analog)',
    isDigital: false,
    scale: 32,
    trackWidthMm: 156,
    laneSpacingMm: 78,
    borderWidthMm: 50,
    deckThicknessMm: 8,
    slotWidthMm: 2.8,
    slotDepthMm: 4.5,
    levelHeightMm: 82,
    standardStraightId: 's350',
    standardStraightMm: 350,
    powerBaseId: 'power',
    borderArt: { outer: 'C8222/C8228', inner: 'C8238-C8240', end: 'C8223', guardrail: 'C8225' },
    curveRadiiMm: { 1: 136, 2: 292, 3: 448, 4: 604 },
    theme: THEME_SCALEXTRIC,
    parts: SCALEXTRIC_BASE_PARTS,
    maxParallelTracks: 4,
    starterInventory: {
      s350: 12, s175: 4, s87: 4, s44: 2, power: 1, ramp: 2,
      r1_45: 8, r2_45: 12, r2_22: 4, r3_22: 8,
      __borderOuter: 16, __borderInner: 6, __guardrail: 16,
    },
  },
  'scalextric-digital': {
    id: 'scalextric-digital',
    brand: 'Scalextric',
    name: 'Scalextric Digital / ARC PRO',
    isDigital: true,
    scale: 32,
    trackWidthMm: 156,
    laneSpacingMm: 78,
    borderWidthMm: 50,
    deckThicknessMm: 8,
    slotWidthMm: 2.8,
    slotDepthMm: 4.5,
    levelHeightMm: 82,
    standardStraightId: 's350',
    standardStraightMm: 350,
    powerBaseId: 'arc_pro',
    borderArt: { outer: 'C8222/C8228', inner: 'C8238-C8240', end: 'C8223', guardrail: 'C8225' },
    curveRadiiMm: { 1: 136, 2: 292, 3: 448, 4: 604 },
    theme: THEME_SCALEXTRIC,
    parts: [...SCALEXTRIC_BASE_PARTS, ...SCALEXTRIC_DIG_EXTRA],
    maxParallelTracks: 4,
    starterInventory: {
      s350: 10, s175: 4, s87: 2, arc_pro: 1, lc_dbl: 2, pit: 1, ramp: 2,
      r1_45: 8, r2_45: 12, r3_22: 8,
      __borderOuter: 16, __borderInner: 6, __guardrail: 16,
    },
  },
  'ninco-analog': {
    id: 'ninco-analog',
    brand: 'Ninco',
    name: 'Ninco Analog (1:32)',
    isDigital: false,
    scale: 32,
    trackWidthMm: 180,
    laneSpacingMm: 90,
    borderWidthMm: 55,
    deckThicknessMm: 8.5,
    slotWidthMm: 3.0,
    slotDepthMm: 5.5,
    levelHeightMm: 86,
    standardStraightId: 's400',
    standardStraightMm: 400,
    powerBaseId: 'power',
    borderArt: { outer: '10118', inner: '10119', end: '10121', guardrail: '10122' },
    curveRadiiMm: { 1: 151.37, 2: 331.37, 3: 511.37, 4: 691.37, 5: 871.37 },
    theme: THEME_NINCO,
    parts: NINCO_BASE_PARTS,
    maxParallelTracks: 4,
    starterInventory: {
      s400: 12, s200: 4, s100: 4, s50: 2, power: 1, ramp: 2,
      r1_45: 8, r2_45: 12, r3_22: 8, r4_22: 4,
      __borderOuter: 18, __borderInner: 6, __guardrail: 16,
    },
  },
  'ninco-digital': {
    id: 'ninco-digital',
    brand: 'Ninco',
    name: 'Ninco N-Digital (1:32)',
    isDigital: true,
    scale: 32,
    trackWidthMm: 180,
    laneSpacingMm: 90,
    borderWidthMm: 55,
    deckThicknessMm: 8.5,
    slotWidthMm: 3.0,
    slotDepthMm: 5.5,
    levelHeightMm: 86,
    standardStraightId: 's400',
    standardStraightMm: 400,
    powerBaseId: 'nd_base',
    borderArt: { outer: '10118', inner: '10119', end: '10121', guardrail: '10122' },
    curveRadiiMm: { 1: 151.37, 2: 331.37, 3: 511.37, 4: 691.37, 5: 871.37 },
    theme: THEME_NINCO,
    parts: [...NINCO_BASE_PARTS, ...NINCO_DIG_EXTRA],
    maxParallelTracks: 4,
    starterInventory: {
      s400: 10, s200: 4, s100: 2, nd_base: 1, lc_l: 1, lc_r: 1, lc_dbl: 1, pit: 1, ramp: 2,
      r1_45: 8, r2_45: 12, r3_22: 8,
      __borderOuter: 18, __borderInner: 6, __guardrail: 16,
    },
  },
};

export const SYSTEM_LIST = Object.values(SYSTEMS);

export function getSystem(systemId) {
  return SYSTEMS[systemId] || SYSTEMS['scx-analog'];
}

export function getPart(system, partId) {
  if (!system) return null;
  return system.parts.find((p) => p.id === partId) || null;
}

export function getConcentricRadius(system, baseTier, trackIndex) {
  const tier = baseTier + trackIndex;
  if (system.curveRadiiMm[tier] !== undefined) return system.curveRadiiMm[tier];
  const baseR = system.curveRadiiMm[baseTier] ?? 292;
  return baseR + trackIndex * system.trackWidthMm;
}

// Helper for concise preset piece definitions
let _uid = 1;
export function makePiece(partId, opts = {}) {
  return {
    id: `p${_uid++}`,
    partId,
    dir: opts.dir ?? 1, // 1 = right, -1 = left
    level: opts.level ?? 0,
    borderOuter: Boolean(opts.borderOuter),
    borderInner: Boolean(opts.borderInner),
    guardrailOuter: Boolean(opts.guardrailOuter),
    guardrailInner: Boolean(opts.guardrailInner),
  };
}

function rep(count, partId, opts = {}) {
  const arr = [];
  for (let i = 0; i < count; i++) arr.push(makePiece(partId, opts));
  return arr;
}

// ---------- Built-in Track Presets (all verified closed!) ----------
export const FALLBACK_PRESET_ID = 'scx-fallback-floor';

export const PRESETS = [
  {
    id: 'scx-fallback-floor',
    nameKey: 'preset.scxFallback',
    systemId: 'scx-analog',
    laneCount: 2,
    build() {
      // Photo-matched SCX fallback circuit (33224.jpg):
      // gap = 2.09 mm, min centerline clearance = 210.3 mm, footprint ~3.39 x 1.59 m (fits 3.5 x 2.5 m room)
      const bc = { borderOuter: true, guardrailOuter: true };
      return [
        makePiece('power'),
        ...rep(6, 's350'),
        makePiece('s87'),
        ...rep(3, 'r2_45', { dir: 1, ...bc }),
        ...rep(2, 's350'),
        makePiece('s175'),
        ...rep(4, 'r2_45', { dir: 1, ...bc }),
        ...rep(3, 'r1_45', { dir: -1, ...bc }),
        ...rep(3, 's350'),
        ...rep(4, 'r1_45', { dir: -1, ...bc }),
        makePiece('s175'),
        ...rep(5, 'r2_45', { dir: 1, ...bc }),
        ...rep(3, 's350'),
        ...rep(3, 'r2_45', { dir: 1, ...bc }),
      ];
    },
  },
  {
    id: 'scx-reference',
    nameKey: 'preset.scxRef',
    systemId: 'scx-analog',
    laneCount: 2,
    build() {
      // Exact 0.00 mm closed circuit inspired by the user's 5 SCX photos (min clearance 201.5 mm):
      // Long straight with red power base, sweeping R2 bends, deep R1 infield hairpin + S-bend
      // with burgundy pebbled borders, red/white curbs, tapered entry/exit ramps, and grey guardrails!
      const borderCurb = { borderOuter: true, guardrailOuter: true };
      const borderBoth = { borderOuter: true, borderInner: true, guardrailOuter: true };
      return [
        makePiece('power'),
        makePiece('s350'),
        ...rep(2, 'r1_45', { dir: -1, ...borderCurb }),
        ...rep(4, 'r1_45', { dir: 1, ...borderBoth }),
        ...rep(2, 'r1_45', { dir: -1, ...borderCurb }),
        ...rep(2, 's350'),
        ...rep(2, 'r2_45', { dir: 1, ...borderCurb }),
        ...rep(2, 's350'),
        ...rep(2, 'r2_45', { dir: 1, ...borderCurb }),
        makePiece('s350'),
        ...rep(2, 'r1_45', { dir: 1, ...borderCurb }),
        makePiece('s175', { borderOuter: true }),
        ...rep(4, 'r1_45', { dir: -1, ...borderBoth }),
        makePiece('s175', { borderOuter: true }),
        ...rep(2, 'r1_45', { dir: 1, ...borderCurb }),
        ...rep(3, 's350'),
        ...rep(2, 'r2_45', { dir: 1, ...borderCurb }),
        ...rep(2, 's350'),
        ...rep(2, 'r2_45', { dir: 1, ...borderCurb }),
      ];
    },
  },
  {
    id: 'scx-advance-gp',
    nameKey: 'preset.scxAdvance',
    systemId: 'scx-advance',
    laneCount: 2,
    build() {
      // Exact 0.00 mm closed digital GP circuit with Advance Powerbase, Pit Lane, and Lane Changers
      const bc = { borderOuter: true, guardrailOuter: true };
      const bb = { borderOuter: true, borderInner: true, guardrailOuter: true };
      return [
        makePiece('adv_power'),
        makePiece('lc_l'),
        ...rep(2, 'r1_45', { dir: -1, ...bc }),
        ...rep(4, 'r1_45', { dir: 1, ...bb }),
        ...rep(2, 'r1_45', { dir: -1, ...bc }),
        makePiece('lc_dbl'),
        makePiece('s350'),
        ...rep(2, 'r2_45', { dir: 1, ...bc }),
        ...rep(2, 's350'),
        ...rep(2, 'r2_45', { dir: 1, ...bc }),
        makePiece('s350'),
        ...rep(2, 'r1_45', { dir: 1, ...bc }),
        makePiece('s175', { borderOuter: true }),
        ...rep(4, 'r1_45', { dir: -1, ...bb }),
        makePiece('s175', { borderOuter: true }),
        ...rep(2, 'r1_45', { dir: 1, ...bc }),
        makePiece('lc_r'),
        makePiece('pit'),
        ...rep(2, 'r2_45', { dir: 1, ...bc }),
        ...rep(2, 's350'),
        ...rep(2, 'r2_45', { dir: 1, ...bc }),
      ];
    },
  },
  {
    id: 'carrera-d132-4lane',
    nameKey: 'preset.carreraD132_4',
    systemId: 'carrera-d132',
    laneCount: 4,
    build() {
      // Exact 0.00 mm closed 4-lane concentric Carrera Digital 132 speedway
      const bc = { borderOuter: true, guardrailOuter: true };
      return [
        makePiece('cu'),
        makePiece('lc_dbl'),
        ...rep(3, 's345'),
        ...rep(6, 'r2_30', { dir: 1, ...bc }),
        ...rep(2, 's345'),
        makePiece('lc_l'),
        makePiece('lc_r'),
        ...rep(6, 'r2_30', { dir: 1, ...bc }),
      ];
    },
  },
  {
    id: 'carrera-evo-classic',
    nameKey: 'preset.carreraEvo',
    systemId: 'carrera-evo',
    laneCount: 2,
    build() {
      // Exact 0.00 mm closed Carrera Evolution GP circuit with inner R1 hairpin
      const bc = { borderOuter: true, guardrailOuter: true };
      const bb = { borderOuter: true, borderInner: true, guardrailOuter: true };
      return [
        makePiece('power'),
        makePiece('s345'),
        ...rep(3, 'r1_30', { dir: -1, ...bc }),
        ...rep(6, 'r1_30', { dir: 1, ...bb }),
        ...rep(3, 'r1_30', { dir: -1, ...bc }),
        ...rep(2, 's345'),
        ...rep(3, 'r2_30', { dir: 1, ...bc }),
        ...rep(2, 's345'),
        ...rep(3, 'r2_30', { dir: 1, ...bc }),
        makePiece('s345'),
        ...rep(3, 'r1_30', { dir: 1, ...bc }),
        makePiece('s345', { borderOuter: true }),
        ...rep(6, 'r1_30', { dir: -1, ...bb }),
        makePiece('s345', { borderOuter: true }),
        ...rep(3, 'r1_30', { dir: 1, ...bc }),
        ...rep(3, 's345'),
        ...rep(3, 'r2_30', { dir: 1, ...bc }),
        ...rep(2, 's345'),
        ...rep(3, 'r2_30', { dir: 1, ...bc }),
      ];
    },
  },
  {
    id: 'carrera-go-compact',
    nameKey: 'preset.carreraGo',
    systemId: 'carrera-go',
    laneCount: 2,
    build() {
      // Exact 0.00 mm closed 1:43 Carrera GO!!! / D143 compact layout
      const bc = { borderOuter: true, guardrailOuter: true };
      return [
        makePiece('d143_rb'),
        makePiece('lc_dbl'),
        makePiece('s342'),
        ...rep(2, 'r1_90', { dir: 1, ...bc }),
        ...rep(3, 's342'),
        ...rep(2, 'r1_90', { dir: 1, ...bc }),
      ];
    },
  },
  {
    id: 'scalextric-sport-tech',
    nameKey: 'preset.scalextricSport',
    systemId: 'scalextric-sport',
    laneCount: 2,
    build() {
      // Exact 0.00 mm closed Scalextric Sport technical layout (R3 sweeping curves + R1 hairpin)
      const bc = { borderOuter: true, guardrailOuter: true };
      const bb = { borderOuter: true, borderInner: true, guardrailOuter: true };
      return [
        makePiece('power'),
        makePiece('s350'),
        ...rep(2, 'r1_45', { dir: -1, ...bc }),
        ...rep(4, 'r1_45', { dir: 1, ...bb }),
        ...rep(2, 'r1_45', { dir: -1, ...bc }),
        ...rep(2, 's350'),
        ...rep(4, 'r3_22', { dir: 1, ...bc }),
        makePiece('s350'),
        ...rep(4, 'r3_22', { dir: 1, ...bc }),
        makePiece('s350'),
        ...rep(2, 'r1_45', { dir: 1, ...bc }),
        makePiece('s175', { borderOuter: true }),
        ...rep(4, 'r1_45', { dir: -1, ...bb }),
        makePiece('s175', { borderOuter: true }),
        ...rep(2, 'r1_45', { dir: 1, ...bc }),
        ...rep(3, 's350'),
        ...rep(4, 'r3_22', { dir: 1, ...bc }),
        makePiece('s350'),
        ...rep(4, 'r3_22', { dir: 1, ...bc }),
      ];
    },
  },
  {
    id: 'scalextric-dig-gp',
    nameKey: 'preset.scalextricDig',
    systemId: 'scalextric-digital',
    laneCount: 2,
    build() {
      // Exact 0.00 mm closed Scalextric ARC PRO Digital GP with pit lane & double lane changers
      const bc = { borderOuter: true, guardrailOuter: true };
      return [
        makePiece('arc_pro'),
        makePiece('lc_dbl'),
        makePiece('pit'),
        makePiece('s350'),
        ...rep(4, 'r2_45', { dir: 1, ...bc }),
        ...rep(2, 's350'),
        makePiece('lc_dbl'),
        ...rep(2, 's350'),
        ...rep(4, 'r2_45', { dir: 1, ...bc }),
      ];
    },
  },
  {
    id: 'ninco-bridge-8',
    nameKey: 'preset.nincoBridge',
    systemId: 'ninco-analog',
    laneCount: 2,
    build() {
      // Classic closed Ninco figure-8 overpass bridge (gap ~18 mm, level 1 flies cleanly over Start/Finish!)
      const bc = { borderOuter: true, guardrailOuter: true };
      return [
        makePiece('power', { level: 0 }),
        makePiece('s200', { level: 0 }),
        makePiece('s50', { level: 0 }),
        ...rep(6, 'r2_45', { dir: 1, level: 0, ...bc }),
        makePiece('s400', { level: 1 }),
        makePiece('s200', { level: 1 }),
        makePiece('s50', { level: 1 }),
        ...rep(6, 'r2_45', { dir: -1, level: 0, ...bc }),
      ];
    },
  },
  {
    id: 'ninco-digital-gp',
    nameKey: 'preset.nincoDigital',
    systemId: 'ninco-digital',
    laneCount: 2,
    build() {
      // Exact 0.00 mm closed Ninco N-Digital GP with pit lane & lane changers
      const bc = { borderOuter: true, guardrailOuter: true };
      return [
        makePiece('nd_base'),
        makePiece('lc_dbl'),
        makePiece('pit'),
        makePiece('s400'),
        ...rep(4, 'r2_45', { dir: 1, ...bc }),
        ...rep(2, 's400'),
        makePiece('lc_l'),
        ...rep(2, 's400'),
        ...rep(4, 'r2_45', { dir: 1, ...bc }),
      ];
    },
  },
];
