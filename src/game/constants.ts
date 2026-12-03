import type { DistrictId, GangId, VehicleSpec, VehicleTypeId, WeaponId, WeaponSpec } from './types';

export const TILE_SIZE = 104;
export const MAP_COLS = 34;
export const MAP_ROWS = 34;

export const PLAYER_RADIUS = 13;
export const PED_RADIUS = 12;
export const PLAYER_WALK_SPEED = 185;
export const PLAYER_SPRINT_SPEED = 275;

export const MAX_TRAFFIC_CARS = 22;
export const MAX_PEDS = 34;
export const MAX_POLICE_CARS = 6;
export const SPRAY_SHOP_COST = 500;

export const GANGS: Record<
  GangId,
  { name: string; short: string; color: string; glow: string; turfName: string; carType: VehicleTypeId }
> = {
  yakuza: {
    name: 'YAKUZA',
    short: 'YAK',
    color: '#22e5ff',
    glow: 'rgba(34, 229, 255, 0.45)',
    turfName: 'YAKUZA WATERFRONT',
    carType: 'miara'
  },
  zaibatsu: {
    name: 'ZAIBATSU',
    short: 'ZAI',
    color: '#ffb82e',
    glow: 'rgba(255, 184, 46, 0.45)',
    turfName: 'ZAIBATSU PLAZA',
    carType: 'ztype'
  },
  loonies: {
    name: 'LOONIES',
    short: 'LOO',
    color: '#ff3b9a',
    glow: 'rgba(255, 59, 154, 0.45)',
    turfName: 'LOONIES DOCKS',
    carType: 'dementia'
  }
};

export const DISTRICT_NAMES: Record<DistrictId, string> = {
  yakuza: 'YAKUZA BAY',
  zaibatsu: 'ZAIBATSU',
  loonies: 'LOONIES',
  central: 'NEON CENTRAL'
};

export const WEAPON_ORDER: WeaponId[] = ['pistol', 'uzi', 'shotgun', 'rocket', 'fists'];

export const WEAPONS: Record<WeaponId, WeaponSpec> = {
  fists: {
    id: 'fists',
    name: 'STUN BATON',
    damage: 34,
    fireRate: 0.32,
    speed: 360,
    spread: 0.12,
    pellets: 1,
    range: 42,
    splashRadius: 0,
    infinite: true,
    color: '#6bf4ff'
  },
  pistol: {
    id: 'pistol',
    name: '9MM PISTOL',
    damage: 30,
    fireRate: 0.24,
    speed: 780,
    spread: 0.05,
    pellets: 1,
    range: 430,
    splashRadius: 0,
    infinite: true,
    color: '#ffe27a'
  },
  uzi: {
    id: 'uzi',
    name: 'DUAL UZI',
    damage: 19,
    fireRate: 0.085,
    speed: 820,
    spread: 0.14,
    pellets: 1,
    range: 410,
    splashRadius: 0,
    color: '#ff9f43'
  },
  shotgun: {
    id: 'shotgun',
    name: 'STREET SWEEPER',
    damage: 20,
    fireRate: 0.62,
    speed: 740,
    spread: 0.28,
    pellets: 6,
    range: 310,
    splashRadius: 0,
    color: '#ff5252'
  },
  rocket: {
    id: 'rocket',
    name: 'ROCKET LAUNCHER',
    damage: 165,
    fireRate: 1.05,
    speed: 520,
    spread: 0.02,
    pellets: 1,
    range: 560,
    splashRadius: 112,
    color: '#ff4757'
  }
};

export const VEHICLES: Record<VehicleTypeId, VehicleSpec> = {
  miara: {
    id: 'miara',
    name: 'MIARA GT',
    length: 56,
    width: 28,
    maxSpeed: 540,
    accel: 470,
    brake: 560,
    turnRate: 3.45,
    grip: 7.4,
    driftGrip: 2.3,
    maxHp: 135,
    mass: 1.05,
    colors: ['#00d2ff', '#ff2e63', '#00f5a0', '#f5f6fa'],
    accent: '#111827'
  },
  ztype: {
    id: 'ztype',
    name: 'Z-TYPE V8',
    length: 62,
    width: 30,
    maxSpeed: 505,
    accel: 425,
    brake: 520,
    turnRate: 3.15,
    grip: 6.8,
    driftGrip: 2.1,
    maxHp: 170,
    mass: 1.35,
    colors: ['#f59e0b', '#6d28d9', '#e11d48', '#1e293b'],
    accent: '#fbbf24'
  },
  dementia: {
    id: 'dementia',
    name: 'DEMENTIA TURBO',
    length: 48,
    width: 26,
    maxSpeed: 445,
    accel: 410,
    brake: 520,
    turnRate: 3.7,
    grip: 7.8,
    driftGrip: 2.5,
    maxHp: 120,
    mass: 0.9,
    colors: ['#ec4899', '#a3e635', '#fb923c', '#38bdf8'],
    accent: '#fef08a'
  },
  taxi: {
    id: 'taxi',
    name: 'METRO CAB',
    length: 56,
    width: 28,
    maxSpeed: 430,
    accel: 370,
    brake: 490,
    turnRate: 3.25,
    grip: 7.2,
    driftGrip: 2.4,
    maxHp: 150,
    mass: 1.2,
    colors: ['#facc15'],
    accent: '#111827'
  },
  police: {
    id: 'police',
    name: 'INTERCEPTOR',
    length: 58,
    width: 28,
    maxSpeed: 520,
    accel: 455,
    brake: 560,
    turnRate: 3.4,
    grip: 7.5,
    driftGrip: 2.35,
    maxHp: 180,
    mass: 1.35,
    colors: ['#111827'],
    accent: '#f8fafc',
    isPolice: true
  },
  swat: {
    id: 'swat',
    name: 'ENFORCER SWAT',
    length: 68,
    width: 34,
    maxSpeed: 435,
    accel: 340,
    brake: 450,
    turnRate: 2.55,
    grip: 6.4,
    driftGrip: 2.6,
    maxHp: 320,
    mass: 2.4,
    colors: ['#1e293b'],
    accent: '#38bdf8',
    isPolice: true,
    isSwat: true
  },
  truck: {
    id: 'truck',
    name: 'BENSON RIG',
    length: 76,
    width: 35,
    maxSpeed: 375,
    accel: 265,
    brake: 400,
    turnRate: 2.25,
    grip: 6.0,
    driftGrip: 2.8,
    maxHp: 340,
    mass: 2.8,
    colors: ['#64748b', '#b91c1c', '#0f766e', '#ca8a04'],
    accent: '#e2e8f0'
  },
  ambulance: {
    id: 'ambulance',
    name: 'MED-EVAC',
    length: 64,
    width: 32,
    maxSpeed: 450,
    accel: 370,
    brake: 480,
    turnRate: 2.9,
    grip: 6.8,
    driftGrip: 2.5,
    maxHp: 210,
    mass: 1.7,
    colors: ['#f8fafc'],
    accent: '#ef4444',
    isAmbulance: true
  }
};

export const RADIO_STATIONS = [
  { name: 'OFF', short: 'FM: OFF', bpm: 0 },
  { name: 'HEAD FM', short: 'HEAD FM', bpm: 124 },
  { name: 'K-NEON', short: 'K-NEON', bpm: 108 },
  { name: 'LOONIEZ', short: 'LOONIEZ', bpm: 136 }
] as const;
