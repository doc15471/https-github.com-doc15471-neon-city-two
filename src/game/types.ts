export type GangId = 'yakuza' | 'zaibatsu' | 'loonies';
export type DistrictId = GangId | 'central';
export type WeaponId = 'fists' | 'pistol' | 'uzi' | 'shotgun' | 'rocket';
export type VehicleTypeId =
  | 'miara'
  | 'ztype'
  | 'dementia'
  | 'taxi'
  | 'police'
  | 'swat'
  | 'truck'
  | 'ambulance';

export type TileType = 'road' | 'sidewalk' | 'building' | 'park' | 'spray' | 'alley';

export interface Building {
  id: number;
  gx: number;
  gy: number;
  gw: number;
  gh: number;
  x: number;
  y: number;
  w: number;
  h: number;
  height: number; // 0.14 - 0.34 parallax extrusion factor
  roofColor: string;
  wallColor: string;
  wallShade: string;
  neonColor: string;
  neonSign?: string;
  district: DistrictId;
  hasHelipad?: boolean;
  hasAcUnits?: boolean;
  windowSeed: number;
}

export interface SprayShop {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
  name: string;
  cooldown: number;
}

export interface Payphone {
  id: number;
  x: number;
  y: number;
  gang: GangId;
  ringing: boolean;
  cooldown: number;
  label: string;
}

export interface Pickup {
  id: number;
  x: number;
  y: number;
  kind: 'cash' | 'health' | 'armor' | 'uzi' | 'shotgun' | 'rocket';
  amount: number;
  active: boolean;
  respawnTimer: number;
  temporary?: boolean;
}

export interface Barrel {
  id: number;
  x: number;
  y: number;
  hp: number;
  exploded: boolean;
  respawnTimer: number;
}

export interface StreetLamp {
  x: number;
  y: number;
  color: string;
}

export interface CityMap {
  cols: number;
  rows: number;
  tileSize: number;
  width: number;
  height: number;
  tiles: TileType[][];
  buildings: Building[];
  sprayShops: SprayShop[];
  payphones: Payphone[];
  pickups: Pickup[];
  barrels: Barrel[];
  lamps: StreetLamp[];
  roadTiles: { gx: number; gy: number }[];
  sidewalkTiles: { gx: number; gy: number }[];
  spawnPoint: { x: number; y: number };
}

export interface WeaponSpec {
  id: WeaponId;
  name: string;
  damage: number;
  fireRate: number; // seconds between shots
  speed: number;
  spread: number; // radians
  pellets: number;
  range: number;
  splashRadius: number;
  infinite?: boolean;
  color: string;
}

export interface VehicleSpec {
  id: VehicleTypeId;
  name: string;
  length: number;
  width: number;
  maxSpeed: number;
  accel: number;
  brake: number;
  turnRate: number;
  grip: number;
  driftGrip: number;
  maxHp: number;
  mass: number;
  colors: string[];
  accent: string;
  isPolice?: boolean;
  isSwat?: boolean;
  isAmbulance?: boolean;
}

export interface Vehicle {
  id: number;
  type: VehicleTypeId;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  angularVel: number;
  speed: number;
  length: number;
  width: number;
  color: string;
  accent: string;
  hp: number;
  maxHp: number;
  driverId: number | null; // -1 = player, >0 = ped id, null = parked
  sirenOn: boolean;
  sirenPhase: number;
  braking: boolean;
  drifting: boolean;
  alarmTimer: number;
  fireTimer: number;
  exploded: boolean;
  despawnTimer: number;
  aiDirX: number;
  aiDirY: number;
  aiTurnCooldown: number;
  aiStuckTimer: number;
  aiRole: 'traffic' | 'police' | 'gang' | 'parked' | 'convoy' | 'missionTarget';
  missionTag?: string;
}

export interface Ped {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  hp: number;
  maxHp: number;
  role: 'civilian' | 'cop' | 'swat' | 'gang' | 'target' | 'courier';
  gang?: GangId;
  weapon: WeaponId;
  fireCooldown: number;
  state: 'walk' | 'flee' | 'chase' | 'shoot' | 'follow';
  walkAngle: number;
  walkTimer: number;
  inVehicleId: number | null;
  color: string;
  accent: string;
  animPhase: number;
  dead: boolean;
  deathTimer: number;
  missionTag?: string;
}

export interface PlayerState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  hp: number;
  maxHp: number;
  armor: number;
  maxArmor: number;
  cash: number;
  multiplier: number;
  multTimer: number;
  wantedLevel: number; // 0..5
  wantedHeat: number; // 0..500
  wantedCooldown: number;
  inVehicleId: number | null;
  weapon: WeaponId;
  ammo: Record<WeaponId, number>;
  fireCooldown: number;
  animPhase: number;
  dead: boolean;
  busted: boolean;
  bustTimer: number;
  invulnTimer: number;
  respect: Record<GangId, number>; // -100..100
  jobsDone: number;
  kills: number;
}

export interface Projectile {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  damage: number;
  splashRadius: number;
  ownerIsPlayer: boolean;
  ownerId: number;
  kind: 'bullet' | 'pellet' | 'rocket' | 'melee';
  life: number;
  color: string;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  endSize: number;
  life: number;
  maxLife: number;
  color: string;
  alpha: number;
  kind: 'spark' | 'smoke' | 'fire' | 'ring' | 'blood' | 'casing' | 'debris';
}

export interface SkidMark {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  alpha: number;
}

export interface ScorchMark {
  x: number;
  y: number;
  radius: number;
  alpha: number;
}

export interface FloatingText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

export type MissionType = 'hit' | 'hotwire' | 'frenzy' | 'getaway' | 'convoy';

export interface ActiveMission {
  id: number;
  type: MissionType;
  gang: GangId;
  title: string;
  desc: string;
  timeLeft: number;
  maxTime: number;
  targetX: number;
  targetY: number;
  dropoffX: number;
  dropoffY: number;
  targetVehicleId?: number;
  targetPedIds: number[];
  stage: number;
  progress: number;
  goal: number;
  reward: number;
}

export interface BannerMessage {
  title: string;
  sub: string;
  color: string;
  timer: number;
  maxTimer: number;
}

export interface InputState {
  moveX: number;
  moveY: number;
  stickMag: number;
  fire: boolean;
  alt: boolean; // Sprint on foot, Brake/Drift/Reverse in car
  driveBy: boolean; // Dedicated shoot button while driving
  jackPressed: boolean;
  weaponNextPressed: boolean;
  steerMode: 'directional' | 'classic';
}

export interface CareerSave {
  bestCash: number;
  totalJobs: number;
  steerMode: 'directional' | 'classic';
  radioIndex: number;
  muted: boolean;
  touchMode: 'auto' | 'always' | 'off';
}

export interface HudSnapshot {
  cash: number;
  multiplier: number;
  wantedLevel: number;
  hp: number;
  maxHp: number;
  armor: number;
  maxArmor: number;
  weapon: WeaponId;
  weaponName: string;
  ammoText: string;
  inVehicle: boolean;
  vehicleName: string;
  vehicleSpeedMph: number;
  vehicleNear: boolean;
  districtName: string;
  respect: Record<GangId, number>;
  mission: ActiveMission | null;
  contextPrompt: string;
  banner: BannerMessage | null;
  dead: boolean;
  busted: boolean;
  jobsDone: number;
  bestCash: number;
}
