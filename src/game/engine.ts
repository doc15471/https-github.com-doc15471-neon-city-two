import { SoundEngine } from './audio';
import { generateCity, getDistrictAt, isSolidTile } from './cityGen';
import {
  DISTRICT_NAMES,
  GANGS,
  MAX_PEDS,
  MAX_POLICE_CARS,
  MAX_TRAFFIC_CARS,
  PED_RADIUS,
  PLAYER_RADIUS,
  PLAYER_SPRINT_SPEED,
  PLAYER_WALK_SPEED,
  SPRAY_SHOP_COST,
  VEHICLES,
  WEAPON_ORDER,
  WEAPONS
} from './constants';
import type {
  ActiveMission,
  BannerMessage,
  CareerSave,
  CityMap,
  FloatingText,
  GangId,
  HudSnapshot,
  InputState,
  MissionType,
  Particle,
  Ped,
  PlayerState,
  Projectile,
  ScorchMark,
  SkidMark,
  Vehicle,
  VehicleTypeId,
  WeaponId
} from './types';

const SAVE_KEY = 'neon_city_2_save_v1';

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function wrapAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function dist(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(bx - ax, by - ay);
}

export class GameEngine {
  public map: CityMap;
  public audio: SoundEngine;
  public player: PlayerState;
  public vehicles: Vehicle[] = [];
  public peds: Ped[] = [];
  public projectiles: Projectile[] = [];
  public particles: Particle[] = [];
  public skidMarks: SkidMark[] = [];
  public scorchMarks: ScorchMark[] = [];
  public floatingTexts: FloatingText[] = [];
  public mission: ActiveMission | null = null;
  public banner: BannerMessage | null = null;

  public camX = 0;
  public camY = 0;
  public camZoom = 1.0;
  public shakeTime = 0;
  public shakeMag = 0;
  public time = 0;
  public paused = false;
  public started = false;

  public save: CareerSave;
  private nextId = 1;
  private spawnAccum = 0;
  private driftSoundCooldown = 0;
  private payphoneHoverId: number | null = null;
  private payphoneHoldTimer = 0;
  private missionCounter = 1;
  private contextPrompt = '';

  constructor() {
    this.map = generateCity();
    this.audio = new SoundEngine();
    this.save = this.loadSave();
    this.audio.muted = this.save.muted;
    this.audio.radioIndex = this.save.radioIndex;
    this.player = this.createFreshPlayer();
    this.resetWorld(true);
  }

  private loadSave(): CareerSave {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<CareerSave>;
        return {
          bestCash: typeof parsed.bestCash === 'number' ? parsed.bestCash : 0,
          totalJobs: typeof parsed.totalJobs === 'number' ? parsed.totalJobs : 0,
          steerMode: parsed.steerMode === 'classic' ? 'classic' : 'directional',
          radioIndex: typeof parsed.radioIndex === 'number' ? parsed.radioIndex % 4 : 1,
          muted: Boolean(parsed.muted),
          touchMode:
            parsed.touchMode === 'always' || parsed.touchMode === 'off' ? parsed.touchMode : 'auto'
        };
      }
    } catch {
      // ignore storage errors
    }
    return {
      bestCash: 0,
      totalJobs: 0,
      steerMode: 'directional',
      radioIndex: 1,
      muted: false,
      touchMode: 'auto'
    };
  }

  public persistSave(): void {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(this.save));
    } catch {
      // ignore storage errors
    }
  }

  private createFreshPlayer(): PlayerState {
    return {
      x: this.map.spawnPoint.x,
      y: this.map.spawnPoint.y,
      vx: 0,
      vy: 0,
      angle: -Math.PI * 0.5,
      hp: 100,
      maxHp: 100,
      armor: 25,
      maxArmor: 100,
      cash: 500,
      multiplier: 1,
      multTimer: 0,
      wantedLevel: 0,
      wantedHeat: 0,
      wantedCooldown: 0,
      inVehicleId: null,
      weapon: 'pistol',
      ammo: {
        fists: 999,
        pistol: 999,
        uzi: 60,
        shotgun: 12,
        rocket: 3
      },
      fireCooldown: 0,
      animPhase: 0,
      dead: false,
      busted: false,
      bustTimer: 0,
      invulnTimer: 1.5,
      respect: {
        yakuza: 20,
        zaibatsu: 20,
        loonies: 20
      },
      jobsDone: 0,
      kills: 0
    };
  }

  public resetWorld(fullReset: boolean): void {
    this.vehicles = [];
    this.peds = [];
    this.projectiles = [];
    this.particles = [];
    this.skidMarks = [];
    this.scorchMarks = [];
    this.floatingTexts = [];
    this.mission = null;
    this.payphoneHoverId = null;
    this.payphoneHoldTimer = 0;

    if (fullReset) {
      this.player = this.createFreshPlayer();
    } else {
      // Respawn after Wasted/Busted keeping career progress & cash penalty
      this.player.x = this.map.spawnPoint.x;
      this.player.y = this.map.spawnPoint.y;
      this.player.vx = 0;
      this.player.vy = 0;
      this.player.hp = 100;
      this.player.armor = 0;
      this.player.wantedLevel = 0;
      this.player.wantedHeat = 0;
      this.player.inVehicleId = null;
      this.player.dead = false;
      this.player.busted = false;
      this.player.bustTimer = 0;
      this.player.invulnTimer = 2.0;
      this.player.multiplier = 1;
      this.player.weapon = 'pistol';
      this.player.ammo.uzi = Math.max(this.player.ammo.uzi, 40);
      this.player.cash = Math.max(0, Math.floor(this.player.cash * 0.85));
    }

    this.camX = this.player.x;
    this.camY = this.player.y;
    this.camZoom = 1.05;

    // Reset payphones & pickups
    for (const p of this.map.payphones) {
      p.ringing = true;
      p.cooldown = 0;
    }
    for (const pk of this.map.pickups) {
      pk.active = true;
      pk.respawnTimer = 0;
    }
    for (const b of this.map.barrels) {
      b.exploded = false;
      b.hp = 30;
      b.respawnTimer = 0;
    }

    // Spawn hero starter rides right beside the spawn intersection!
    this.spawnVehicle('miara', 16.5 * this.map.tileSize, 15.8 * this.map.tileSize, 0, 'parked', '#00d2ff');
    this.spawnVehicle('ztype', 16.5 * this.map.tileSize, 17.2 * this.map.tileSize, Math.PI, 'parked', '#f59e0b');
    this.spawnVehicle('police', 17.5 * this.map.tileSize, 14.5 * this.map.tileSize, Math.PI * 0.5, 'parked');

    // Populate initial traffic & pedestrians around the city
    for (let i = 0; i < 16; i++) {
      this.spawnRandomTraffic(false);
    }
    for (let i = 0; i < 24; i++) {
      this.spawnRandomPed(false);
    }

    if (this.started) {
      this.showBanner('RESPECT IS EVERYTHING', 'Answer ringing payphones or hijack a ride!', '#22e5ff', 3.0);
    }
  }

  public showBanner(title: string, sub: string, color = '#ffe047', duration = 2.6): void {
    this.banner = {
      title,
      sub,
      color,
      timer: duration,
      maxTimer: duration
    };
  }

  public addFloatingText(x: number, y: number, text: string, color = '#4ade80'): void {
    this.floatingTexts.push({
      x,
      y,
      text,
      color,
      life: 1.25,
      maxLife: 1.25
    });
  }

  public addShake(mag: number, duration: number): void {
    this.shakeMag = Math.max(this.shakeMag, mag);
    this.shakeTime = Math.max(this.shakeTime, duration);
  }

  private spawnVehicle(
    type: VehicleTypeId,
    x: number,
    y: number,
    angle: number,
    aiRole: Vehicle['aiRole'],
    overrideColor?: string,
    missionTag?: string
  ): Vehicle {
    const spec = VEHICLES[type];
    const color =
      overrideColor || spec.colors[Math.floor(Math.random() * spec.colors.length)];
    const dirX = Math.round(Math.cos(angle));
    const dirY = Math.round(Math.sin(angle));

    const v: Vehicle = {
      id: this.nextId++,
      type,
      x,
      y,
      vx: 0,
      vy: 0,
      angle,
      angularVel: 0,
      speed: 0,
      length: spec.length,
      width: spec.width,
      color,
      accent: spec.accent,
      hp: spec.maxHp,
      maxHp: spec.maxHp,
      driverId: aiRole === 'parked' ? null : this.nextId++,
      sirenOn: Boolean(spec.isPolice && aiRole === 'police'),
      sirenPhase: Math.random() * Math.PI * 2,
      braking: false,
      drifting: false,
      alarmTimer: 0,
      fireTimer: 0,
      exploded: false,
      despawnTimer: 0,
      aiDirX: dirX === 0 && dirY === 0 ? 1 : dirX,
      aiDirY: dirY,
      aiTurnCooldown: 0.8 + Math.random() * 1.4,
      aiStuckTimer: 0,
      aiRole,
      missionTag
    };
    this.vehicles.push(v);
    return v;
  }

  private spawnRandomTraffic(nearPlayerOnly: boolean, forcePolice = false): Vehicle | null {
    const pool = this.map.roadTiles;
    for (let tries = 0; tries < 24; tries++) {
      const tile = pool[Math.floor(Math.random() * pool.length)];
      const x = (tile.gx + 0.5) * this.map.tileSize;
      const y = (tile.gy + 0.5) * this.map.tileSize;
      const d = dist(x, y, this.player.x, this.player.y);
      if (d < 340) continue;
      if (nearPlayerOnly && d > 1150) continue;

      let overlaps = false;
      for (const v of this.vehicles) {
        if (dist(x, y, v.x, v.y) < 120) {
          overlaps = true;
          break;
        }
      }
      if (overlaps) continue;

      // Determine valid road direction along this lane
      const dirs: [number, number][] = [];
      if (this.map.tiles[tile.gy]?.[tile.gx + 1] === 'road') dirs.push([1, 0]);
      if (this.map.tiles[tile.gy]?.[tile.gx - 1] === 'road') dirs.push([-1, 0]);
      if (this.map.tiles[tile.gy + 1]?.[tile.gx] === 'road') dirs.push([0, 1]);
      if (this.map.tiles[tile.gy - 1]?.[tile.gx] === 'road') dirs.push([0, -1]);
      if (dirs.length === 0) continue;
      const [dx, dy] = dirs[Math.floor(Math.random() * dirs.length)];
      const angle = Math.atan2(dy, dx);

      let type: VehicleTypeId;
      let role: Vehicle['aiRole'] = 'traffic';
      if (forcePolice) {
        type = this.player.wantedLevel >= 3 && Math.random() < 0.42 ? 'swat' : 'police';
        role = 'police';
      } else {
        const r = Math.random();
        const district = getDistrictAt(x, y);
        if (r < 0.22) type = 'taxi';
        else if (r < 0.42) type = district === 'yakuza' ? 'miara' : district === 'zaibatsu' ? 'ztype' : 'dementia';
        else if (r < 0.58) type = 'ztype';
        else if (r < 0.72) type = 'miara';
        else if (r < 0.84) type = 'dementia';
        else if (r < 0.92) type = 'truck';
        else if (r < 0.96) type = 'ambulance';
        else {
          type = 'police';
          role = this.player.wantedLevel > 0 ? 'police' : 'traffic';
        }
      }

      const v = this.spawnVehicle(type, x, y, angle, role);
      v.aiDirX = dx;
      v.aiDirY = dy;
      return v;
    }
    return null;
  }

  private spawnRandomPed(nearPlayerOnly: boolean): Ped | null {
    const pool = this.map.sidewalkTiles;
    for (let tries = 0; tries < 20; tries++) {
      const tile = pool[Math.floor(Math.random() * pool.length)];
      const x = (tile.gx + 0.2 + Math.random() * 0.6) * this.map.tileSize;
      const y = (tile.gy + 0.2 + Math.random() * 0.6) * this.map.tileSize;
      const d = dist(x, y, this.player.x, this.player.y);
      if (d < 260) continue;
      if (nearPlayerOnly && d > 950) continue;

      const district = getDistrictAt(x, y);
      const isGang = district !== 'central' && Math.random() < 0.34;
      const isCop = !isGang && Math.random() < (this.player.wantedLevel > 0 ? 0.22 : 0.08);

      let role: Ped['role'] = 'civilian';
      let gang: GangId | undefined;
      let color = ['#cbd5e1', '#93c5fd', '#fca5a5', '#fcd34d', '#c4b5fd', '#86efac'][
        Math.floor(Math.random() * 6)
      ];
      let accent = '#1e293b';
      let weapon: WeaponId = 'fists';
      let hp = 45;

      if (isGang) {
        role = 'gang';
        gang = district as GangId;
        color = GANGS[gang].color;
        accent = '#0f172a';
        weapon = Math.random() < 0.55 ? 'pistol' : 'uzi';
        hp = 65;
      } else if (isCop) {
        role = 'cop';
        color = '#1d4ed8';
        accent = '#f8fafc';
        weapon = 'pistol';
        hp = 75;
      }

      const ped: Ped = {
        id: this.nextId++,
        x,
        y,
        vx: 0,
        vy: 0,
        angle: Math.random() * Math.PI * 2,
        hp,
        maxHp: hp,
        role,
        gang,
        weapon,
        fireCooldown: 0.4 + Math.random() * 0.6,
        state: 'walk',
        walkAngle: Math.floor(Math.random() * 4) * (Math.PI * 0.5),
        walkTimer: 1.5 + Math.random() * 3,
        inVehicleId: null,
        color,
        accent,
        animPhase: Math.random() * Math.PI * 2,
        dead: false,
        deathTimer: 0
      };
      this.peds.push(ped);
      return ped;
    }
    return null;
  }

  public update(dtRaw: number, input: InputState): void {
    const dt = Math.min(dtRaw, 0.05);
    if (this.paused || !this.started) {
      this.audio.updateContinuous(dt, false, 0, false, 0, true);
      return;
    }

    this.time += dt;
    this.driftSoundCooldown = Math.max(0, this.driftSoundCooldown - dt);

    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
      if (this.shakeTime === 0) this.shakeMag = 0;
    }

    if (this.banner) {
      this.banner.timer -= dt;
      if (this.banner.timer <= 0) this.banner = null;
    }

    if (this.player.dead || this.player.busted) {
      this.updateParticles(dt);
      this.updateFloatingTexts(dt);
      this.audio.updateContinuous(dt, false, 0, false, 0, false);
      return;
    }

    // Multiplier decay
    if (this.player.multTimer > 0) {
      this.player.multTimer -= dt;
      if (this.player.multTimer <= 0) {
        this.player.multiplier = 1;
      }
    }
    if (this.player.invulnTimer > 0) {
      this.player.invulnTimer -= dt;
    }

    // Weapon cycle button
    if (input.weaponNextPressed) {
      this.cycleWeapon();
    }

    // Enter / Exit / Hijack vehicle button
    if (input.jackPressed) {
      this.tryToggleVehicle();
    }

    // Update player movement (on foot or driving)
    this.updatePlayer(dt, input);

    // Update all vehicles (AI traffic, police pursuit, explosions)
    this.updateVehicles(dt);

    // Update all peds (civilians, cops, gangs, mission targets)
    this.updatePeds(dt);

    // Update projectiles & collisions
    this.updateProjectiles(dt);

    // Update pickups, barrels, payphones, spray shops
    this.updateWorldInteractables(dt, input);

    // Update active mission
    this.updateMission(dt);

    // Update Wanted Level & dynamic spawning
    this.updateWantedAndSpawns(dt);

    // Update particles & floating texts
    this.updateParticles(dt);
    this.updateFloatingTexts(dt);

    // Update smooth dynamic GTA2 camera (zooms out with vehicle speed!)
    this.updateCamera(dt);

    // Update continuous engine / siren / car radio synth
    const playerCar = this.getPlayerVehicle();
    const speedNorm = playerCar
      ? clamp(Math.abs(playerCar.speed) / VEHICLES[playerCar.type].maxSpeed, 0, 1)
      : 0;
    this.audio.updateContinuous(
      dt,
      Boolean(playerCar),
      speedNorm,
      Boolean(playerCar?.drifting),
      this.player.wantedLevel,
      false
    );
  }

  public getPlayerVehicle(): Vehicle | null {
    if (this.player.inVehicleId === null) return null;
    return this.vehicles.find((v) => v.id === this.player.inVehicleId && !v.exploded) || null;
  }

  public findNearestEnterableVehicle(maxRange = 78): Vehicle | null {
    let best: Vehicle | null = null;
    let bestD = maxRange;
    for (const v of this.vehicles) {
      if (v.exploded) continue;
      const d = dist(this.player.x, this.player.y, v.x, v.y);
      if (d < bestD) {
        bestD = d;
        best = v;
      }
    }
    return best;
  }

  public cycleWeapon(): void {
    const idx = WEAPON_ORDER.indexOf(this.player.weapon);
    for (let step = 1; step <= WEAPON_ORDER.length; step++) {
      const next = WEAPON_ORDER[(idx + step) % WEAPON_ORDER.length];
      if (WEAPONS[next].infinite || this.player.ammo[next] > 0) {
        this.player.weapon = next;
        this.addFloatingText(this.player.x, this.player.y - 26, WEAPONS[next].name, '#38bdf8');
        return;
      }
    }
  }

  private tryToggleVehicle(): void {
    // Exit current car
    const current = this.getPlayerVehicle();
    if (current) {
      current.driverId = null;
      current.braking = true;
      current.drifting = false;
      this.player.inVehicleId = null;
      // Place player neatly beside driver's side door (or other side if blocked)
      const sideAngle = current.angle - Math.PI * 0.5;
      const offset = current.width * 0.5 + PLAYER_RADIUS + 8;
      let ex = current.x + Math.cos(sideAngle) * offset;
      let ey = current.y + Math.sin(sideAngle) * offset;
      if (isSolidTile(this.map, ex, ey)) {
        ex = current.x - Math.cos(sideAngle) * offset;
        ey = current.y - Math.sin(sideAngle) * offset;
      }
      if (isSolidTile(this.map, ex, ey)) {
        ex = current.x;
        ey = current.y;
      }
      this.player.x = ex;
      this.player.y = ey;
      this.player.vx = current.vx * 0.3;
      this.player.vy = current.vy * 0.3;
      this.player.angle = current.angle;
      return;
    }

    // Check if player is right beside a ringing payphone and no car is closer — answer immediately!
    if (!this.mission) {
      for (const phone of this.map.payphones) {
        if (phone.ringing && dist(this.player.x, this.player.y, phone.x, phone.y) < 62) {
          this.startMissionFromPayphone(phone);
          return;
        }
      }
    }

    // Enter / Hijack nearest vehicle
    const target = this.findNearestEnterableVehicle(82);
    if (!target) return;

    const wasOccupied = target.driverId !== null && target.driverId !== -1;
    const spec = VEHICLES[target.type];

    // Eject AI driver onto the asphalt!
    if (wasOccupied) {
      const ejectAngle = target.angle + Math.PI * 0.5;
      const ejected: Ped = {
        id: this.nextId++,
        x: target.x + Math.cos(ejectAngle) * 32,
        y: target.y + Math.sin(ejectAngle) * 32,
        vx: Math.cos(ejectAngle) * 90,
        vy: Math.sin(ejectAngle) * 90,
        angle: ejectAngle,
        hp: 45,
        maxHp: 45,
        role: target.aiRole === 'police' ? 'cop' : 'civilian',
        weapon: target.aiRole === 'police' ? 'pistol' : 'fists',
        fireCooldown: 0.7,
        state: target.aiRole === 'police' ? 'shoot' : 'flee',
        walkAngle: ejectAngle,
        walkTimer: 2,
        inVehicleId: null,
        color: target.aiRole === 'police' ? '#1d4ed8' : '#e2e8f0',
        accent: '#0f172a',
        animPhase: 0,
        dead: false,
        deathTimer: 0
      };
      this.peds.push(ejected);
      target.alarmTimer = 2.4;
      this.audio.playJack();
      this.addHeat(spec.isPolice ? 120 : 42);
      this.showBanner('CAR JACKED!', spec.name, '#fbbf24', 1.4);
    } else {
      this.audio.playJack();
      this.addFloatingText(target.x, target.y - 30, spec.name, '#38bdf8');
    }

    if (spec.isAmbulance) {
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + 25);
      this.addFloatingText(target.x, target.y - 46, '+25 HP MEDKIT', '#4ade80');
    }

    target.driverId = -1;
    target.aiRole = 'parked';
    this.player.inVehicleId = target.id;
    this.player.x = target.x;
    this.player.y = target.y;
  }

  private updatePlayer(dt: number, input: InputState): void {
    this.player.fireCooldown = Math.max(0, this.player.fireCooldown - dt);
    const car = this.getPlayerVehicle();

    if (!car) {
      // ON-FOOT MOVEMENT
      const speed = input.alt ? PLAYER_SPRINT_SPEED : PLAYER_WALK_SPEED;
      const mag = clamp(input.stickMag, 0, 1);
      if (mag > 0.08) {
        const dirAngle = Math.atan2(input.moveY, input.moveX);
        this.player.vx = Math.cos(dirAngle) * speed * mag;
        this.player.vy = Math.sin(dirAngle) * speed * mag;
        this.player.angle = dirAngle;
        this.player.animPhase += dt * (input.alt ? 15 : 10) * mag;
      } else {
        this.player.vx *= Math.pow(0.001, dt);
        this.player.vy *= Math.pow(0.001, dt);
      }

      this.moveCircleWithCollision(this.player, PLAYER_RADIUS, dt);

      // On-foot shooting with smart mobile auto-aim assist
      if (input.fire && this.player.fireCooldown <= 0) {
        const aimAngle = this.findAutoAimAngle(this.player.x, this.player.y, this.player.angle);
        this.player.angle = aimAngle;
        this.firePlayerWeapon(aimAngle);
      }
    } else {
      // DRIVING PHYSICS (Crisp GTA2 Arcade + Handbrake Drifting!)
      const spec = VEHICLES[car.type];
      const mag = clamp(input.stickMag, 0, 1);
      const wantReverseOrDrift = input.alt;
      const wantBoostGas = input.fire;

      const fwdX = Math.cos(car.angle);
      const fwdY = Math.sin(car.angle);
      const rightX = -fwdY;
      const rightY = fwdX;

      let forwardSpeed = car.vx * fwdX + car.vy * fwdY;
      let lateralSpeed = car.vx * rightX + car.vy * rightY;

      let throttle = 0;
      let steerInput = 0;
      let drifting = false;

      if (input.steerMode === 'directional') {
        // Intuitive mobile/gamepad directional steering: push stick where you want to go!
        if (mag > 0.1) {
          const targetAngle = Math.atan2(input.moveY, input.moveX);
          const diff = wrapAngle(targetAngle - car.angle);
          steerInput = clamp(diff * 2.2, -1, 1);
          if (!wantReverseOrDrift) {
            // Smooth auto-throttle with stick, or full boost with GAS button
            throttle = wantBoostGas ? 1.08 : clamp(mag * 0.92, 0.3, 0.95);
            // Slightly ease throttle during very sharp U-turns so turning is tight
            if (Math.abs(diff) > 2.2 && forwardSpeed > 180) {
              drifting = true;
            }
          }
        } else if (wantBoostGas) {
          throttle = 1.05;
        }

        if (wantReverseOrDrift) {
          if (forwardSpeed > 95) {
            drifting = true;
            throttle = -0.55;
          } else {
            throttle = -0.75;
          }
        }
      } else {
        // Classic GTA2 steering: left/right rotates car, up/GAS accelerates, down/ALT brakes/reverses
        steerInput = clamp(input.moveX, -1, 1);
        if (wantBoostGas || input.moveY < -0.15) {
          throttle = wantBoostGas ? 1.08 : clamp(-input.moveY, 0, 1);
        }
        if (wantReverseOrDrift || input.moveY > 0.2) {
          if (forwardSpeed > 95 && wantReverseOrDrift) {
            drifting = true;
            throttle = -0.4;
          } else {
            throttle = -0.75;
          }
        }
      }

      car.braking = wantReverseOrDrift || throttle < -0.1;
      car.drifting = drifting && Math.abs(forwardSpeed) > 120;

      // Apply forward acceleration / braking / drag
      if (throttle > 0) {
        forwardSpeed += spec.accel * throttle * dt;
      } else if (throttle < 0) {
        if (forwardSpeed > 25) {
          forwardSpeed -= spec.brake * Math.abs(throttle) * dt;
        } else {
          forwardSpeed += spec.accel * 0.55 * throttle * dt;
        }
      } else {
        // Natural rolling friction
        forwardSpeed *= Math.pow(0.24, dt);
      }

      const maxRev = -spec.maxSpeed * 0.42;
      const topFwd = wantBoostGas ? spec.maxSpeed * 1.08 : spec.maxSpeed;
      forwardSpeed = clamp(forwardSpeed, maxRev, topFwd);

      // Steering turns car proportional to movement speed (can still pivot gently at low speed)
      const speedFactor = clamp(Math.abs(forwardSpeed) / 145, 0.22, 1.0);
      const revSign = forwardSpeed < -15 ? -1 : 1;
      const driftTurnBoost = car.drifting ? 1.38 : 1.0;
      car.angle = wrapAngle(car.angle + steerInput * spec.turnRate * driftTurnBoost * speedFactor * revSign * dt);

      // Lateral tire grip (drifting lets the rear slide deliciously!)
      const grip = car.drifting ? spec.driftGrip : spec.grip;
      lateralSpeed *= Math.exp(-grip * dt);

      // Recompute velocity in world coordinates from new heading
      const nFwdX = Math.cos(car.angle);
      const nFwdY = Math.sin(car.angle);
      const nRightX = -nFwdY;
      const nRightY = nFwdX;

      car.vx = nFwdX * forwardSpeed + nRightX * lateralSpeed;
      car.vy = nFwdY * forwardSpeed + nRightY * lateralSpeed;
      car.speed = forwardSpeed;

      // Tire smoke & rubber skidmarks when drifting or hard cornering!
      if ((car.drifting || Math.abs(lateralSpeed) > 85) && Math.abs(forwardSpeed) > 105) {
        const rearX = car.x - nFwdX * (car.length * 0.36);
        const rearY = car.y - nFwdY * (car.length * 0.36);
        const halfW = car.width * 0.38;
        for (const side of [-1, 1]) {
          const wx = rearX + nRightX * halfW * side;
          const wy = rearY + nRightY * halfW * side;
          this.addSkidMark(wx, wy, wx - car.vx * dt * 1.2, wy - car.vy * dt * 1.2);
          if (Math.random() < 0.55) {
            this.particles.push({
              x: wx,
              y: wy,
              vx: -car.vx * 0.1 + (Math.random() - 0.5) * 30,
              vy: -car.vy * 0.1 + (Math.random() - 0.5) * 30,
              size: 5,
              endSize: 16,
              life: 0.45,
              maxLife: 0.45,
              color: '#cbd5e1',
              alpha: 0.36,
              kind: 'smoke'
            });
          }
        }
        if (this.driftSoundCooldown <= 0) {
          this.audio.playDriftScreech();
          this.driftSoundCooldown = 0.11;
        }
      }

      // Sync player position to vehicle
      this.player.x = car.x;
      this.player.y = car.y;
      this.player.angle = car.angle;

      // Drive-by shooting!
      if (input.driveBy && this.player.fireCooldown <= 0) {
        const aimAngle = this.findAutoAimAngle(car.x, car.y, car.angle, 480);
        this.firePlayerWeapon(aimAngle);
      }
    }
  }

  private findAutoAimAngle(x: number, y: number, fallbackAngle: number, range = 440): number {
    let bestAngle = fallbackAngle;
    let bestScore = Infinity;

    const consider = (tx: number, ty: number, priorityBoost: number) => {
      const d = dist(x, y, tx, ty);
      if (d > range || d < 8) return;
      const a = Math.atan2(ty - y, tx - x);
      const diff = Math.abs(wrapAngle(a - fallbackAngle));
      // Lock onto targets in front cone, or very close threats in any direction
      if (diff < 1.15 || d < 220) {
        const score = d * (0.65 + diff * 0.9) * priorityBoost;
        if (score < bestScore) {
          bestScore = score;
          bestAngle = a;
        }
      }
    };

    for (const p of this.peds) {
      if (p.dead) continue;
      if (p.role === 'target') consider(p.x, p.y, 0.55);
      else if (p.role === 'cop' || p.role === 'swat') consider(p.x, p.y, 0.72);
      else if (p.role === 'gang' && p.gang && this.player.respect[p.gang] < 0) consider(p.x, p.y, 0.78);
      else if (p.state === 'shoot') consider(p.x, p.y, 0.7);
    }

    // Also aim at active convoy/mission target vehicles
    for (const v of this.vehicles) {
      if (v.exploded || v.driverId === -1) continue;
      if (v.aiRole === 'convoy' || (this.mission?.type === 'frenzy' && v.aiRole !== 'parked')) {
        consider(v.x, v.y, 0.65);
      }
    }

    // Explosive barrels nearby
    for (const b of this.map.barrels) {
      if (!b.exploded) consider(b.x, b.y, 1.15);
    }

    return bestAngle;
  }

  private firePlayerWeapon(angle: number): void {
    const spec = WEAPONS[this.player.weapon];
    if (!spec.infinite) {
      if (this.player.ammo[this.player.weapon] <= 0) {
        this.player.weapon = 'pistol';
        return;
      }
      this.player.ammo[this.player.weapon]--;
    }

    this.player.fireCooldown = spec.fireRate;
    this.audio.playWeapon(spec.id);

    const muzzleDist = this.player.inVehicleId ? 28 : 18;
    const mx = this.player.x + Math.cos(angle) * muzzleDist;
    const my = this.player.y + Math.sin(angle) * muzzleDist;

    // Muzzle flash particle
    if (spec.id !== 'fists') {
      this.particles.push({
        x: mx,
        y: my,
        vx: 0,
        vy: 0,
        size: spec.id === 'rocket' ? 14 : 9,
        endSize: 2,
        life: 0.08,
        maxLife: 0.08,
        color: '#fef08a',
        alpha: 1,
        kind: 'spark'
      });
    }

    if (spec.id === 'shotgun' || spec.id === 'rocket') {
      this.addShake(spec.id === 'rocket' ? 7 : 4, 0.14);
    }

    for (let i = 0; i < spec.pellets; i++) {
      const a = angle + (Math.random() - 0.5) * spec.spread;
      const life = spec.range / spec.speed;
      this.projectiles.push({
        id: this.nextId++,
        x: mx,
        y: my,
        vx: Math.cos(a) * spec.speed,
        vy: Math.sin(a) * spec.speed,
        angle: a,
        damage: spec.damage,
        splashRadius: spec.splashRadius,
        ownerIsPlayer: true,
        ownerId: -1,
        kind:
          spec.id === 'rocket'
            ? 'rocket'
            : spec.id === 'fists'
              ? 'melee'
              : spec.id === 'shotgun'
                ? 'pellet'
                : 'bullet',
        life,
        color: spec.color
      });
    }

    // Gunfire attracts police heat slightly & panics nearby peds
    if (spec.id !== 'fists') {
      this.panicNearbyPeds(this.player.x, this.player.y, 290);
      if (this.player.wantedLevel === 0 && Math.random() < 0.22) {
        this.addHeat(16);
      }
    }

    // Auto-switch back to pistol when out of special ammo
    if (!spec.infinite && this.player.ammo[this.player.weapon] <= 0) {
      this.player.weapon = 'pistol';
    }
  }

  private updateVehicles(dt: number): void {
    for (let i = this.vehicles.length - 1; i >= 0; i--) {
      const v = this.vehicles[i];
      if (v.exploded) {
        v.despawnTimer -= dt;
        if (v.despawnTimer <= 0) {
          this.vehicles.splice(i, 1);
        }
        continue;
      }

      if (v.alarmTimer > 0) v.alarmTimer -= dt;
      if (v.sirenOn) v.sirenPhase += dt * 10;

      // Burning vehicle countdown -> BOOM!
      if (v.hp <= v.maxHp * 0.25 && v.hp > 0) {
        v.fireTimer += dt;
        if (Math.random() < 0.55) {
          const fx = v.x + Math.cos(v.angle) * (v.length * 0.25) + (Math.random() - 0.5) * 10;
          const fy = v.y + Math.sin(v.angle) * (v.length * 0.25) + (Math.random() - 0.5) * 10;
          this.particles.push({
            x: fx,
            y: fy,
            vx: (Math.random() - 0.5) * 30,
            vy: -30 - Math.random() * 25,
            size: 7,
            endSize: 16,
            life: 0.4,
            maxLife: 0.4,
            color: v.hp < v.maxHp * 0.14 ? '#ff5722' : '#475569',
            alpha: 0.85,
            kind: v.hp < v.maxHp * 0.14 ? 'fire' : 'smoke'
          });
        }
        if (v.hp < v.maxHp * 0.14) {
          v.hp -= 12 * dt;
        }
      }

      if (v.hp <= 0) {
        this.explodeVehicle(v);
        continue;
      }

      // AI Driving (if not player-driven)
      if (v.driverId !== -1) {
        this.updateVehicleAI(v, dt);
      }

      // Move vehicle & collide against solid buildings
      const prevX = v.x;
      const prevY = v.y;
      const rad = v.width * 0.52;

      v.x += v.vx * dt;
      if (this.hitsBuilding(v.x, v.y, rad)) {
        v.x = prevX;
        const impact = Math.abs(v.vx);
        v.vx *= -0.32;
        if (impact > 165) {
          this.handleWallCrash(v, impact);
        }
      }

      v.y += v.vy * dt;
      if (this.hitsBuilding(v.x, v.y, rad)) {
        v.y = prevY;
        const impact = Math.abs(v.vy);
        v.vy *= -0.32;
        if (impact > 165) {
          this.handleWallCrash(v, impact);
        }
      }

      // Keep in world bounds
      const pad = this.map.tileSize * 1.3;
      v.x = clamp(v.x, pad, this.map.width - pad);
      v.y = clamp(v.y, pad, this.map.height - pad);

      // Sync player coords if driving this car
      if (v.driverId === -1) {
        this.player.x = v.x;
        this.player.y = v.y;
      }

      // Despawn far-away generic traffic
      if (
        v.driverId !== -1 &&
        !v.missionTag &&
        dist(v.x, v.y, this.player.x, this.player.y) > 1550
      ) {
        this.vehicles.splice(i, 1);
      }
    }

    // Vehicle-to-vehicle collisions
    for (let i = 0; i < this.vehicles.length; i++) {
      const a = this.vehicles[i];
      if (a.exploded) continue;
      for (let j = i + 1; j < this.vehicles.length; j++) {
        const b = this.vehicles[j];
        if (b.exploded) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const minD = (a.width + b.width) * 0.62;
        const d = Math.hypot(dx, dy);
        if (d > 0.01 && d < minD) {
          const nx = dx / d;
          const ny = dy / d;
          const overlap = minD - d;
          const ma = VEHICLES[a.type].mass;
          const mb = VEHICLES[b.type].mass;
          const totalM = ma + mb;
          a.x -= nx * overlap * (mb / totalM);
          a.y -= ny * overlap * (mb / totalM);
          b.x += nx * overlap * (ma / totalM);
          b.y += ny * overlap * (ma / totalM);

          const rvx = b.vx - a.vx;
          const rvy = b.vy - a.vy;
          const relNormal = rvx * nx + rvy * ny;
          if (relNormal < 0) {
            const impulse = -(1.35 * relNormal) / (1 / ma + 1 / mb);
            a.vx -= (impulse / ma) * nx;
            a.vy -= (impulse / ma) * ny;
            b.vx += (impulse / mb) * nx;
            b.vy += (impulse / mb) * ny;

            const slam = Math.abs(relNormal);
            if (slam > 140) {
              const dmg = (slam - 110) * 0.14;
              a.hp -= dmg * (mb / ma);
              b.hp -= dmg * (ma / mb);
              this.spawnSparks((a.x + b.x) * 0.5, (a.y + b.y) * 0.5, 8);
              if (a.driverId === -1 || b.driverId === -1) {
                this.audio.playCrash(clamp(slam / 420, 0.2, 1));
                this.addShake(clamp(slam / 65, 2, 7), 0.12);
                // Ramming a police car raises heat!
                const other = a.driverId === -1 ? b : a;
                if (VEHICLES[other.type].isPolice) {
                  this.addHeat(45);
                }
              }
            }
          }
        }
      }
    }
  }

  private handleWallCrash(v: Vehicle, impact: number): void {
    const dmg = (impact - 150) * 0.09;
    v.hp -= dmg;
    this.spawnSparks(v.x + Math.cos(v.angle) * 20, v.y + Math.sin(v.angle) * 20, 6);
    if (v.driverId === -1) {
      this.audio.playCrash(clamp(impact / 420, 0.15, 0.9));
      this.addShake(clamp(impact / 80, 1.5, 6), 0.1);
    }
  }

  private updateVehicleAI(v: Vehicle, dt: number): void {
    if (v.driverId === null) {
      // Parked car coasts to a stop
      v.vx *= Math.pow(0.08, dt);
      v.vy *= Math.pow(0.08, dt);
      v.speed = Math.hypot(v.vx, v.vy);
      v.braking = false;
      return;
    }

    const spec = VEHICLES[v.type];
    const isCopChasing = v.aiRole === 'police' && this.player.wantedLevel >= 1;
    v.sirenOn = isCopChasing;

    if (isCopChasing) {
      const dToPlayer = dist(v.x, v.y, this.player.x, this.player.y);
      const targetAngle = Math.atan2(this.player.y - v.y, this.player.x - v.x);
      const diff = wrapAngle(targetAngle - v.angle);
      v.angle = wrapAngle(v.angle + clamp(diff * 2.8, -1, 1) * spec.turnRate * dt);

      // Slow down slightly when super close to deploy cops or ram cleanly
      const chaseSpeed = spec.maxSpeed * (0.72 + Math.min(this.player.wantedLevel, 4) * 0.065);
      const wantSpeed = dToPlayer < 85 ? chaseSpeed * 0.35 : chaseSpeed;
      v.speed += (wantSpeed - v.speed) * Math.min(1, dt * 3.2);
      v.vx = Math.cos(v.angle) * v.speed;
      v.vy = Math.sin(v.angle) * v.speed;

      // If police car gets close & slow near player, deploy an officer on foot!
      if (dToPlayer < 175 && Math.random() < dt * 0.45 && this.countCopsOnFoot() < 4 + this.player.wantedLevel * 2) {
        this.deployCopFromVehicle(v);
      }

      // If cop hits building while chasing, steer around smoothly
      if (this.hitsBuilding(v.x + Math.cos(v.angle) * 44, v.y + Math.sin(v.angle) * 44, v.width * 0.45)) {
        v.angle = wrapAngle(v.angle + (diff >= 0 ? 1.4 : -1.4) * dt * 2.5);
      }
      return;
    }

    // Standard Traffic & Armored Convoy AI (clean lane-following!)
    const cruiseSpeed = v.aiRole === 'convoy' ? 210 : Math.min(205, spec.maxSpeed * 0.48);
    v.aiTurnCooldown = Math.max(0, v.aiTurnCooldown - dt);

    // Check if another car or player is right ahead -> brake!
    let blockedAhead = false;
    const lookX = v.x + Math.cos(v.angle) * 68;
    const lookY = v.y + Math.sin(v.angle) * 68;
    for (const other of this.vehicles) {
      if (other.id === v.id || other.exploded) continue;
      if (dist(lookX, lookY, other.x, other.y) < 52) {
        blockedAhead = true;
        break;
      }
    }

    // Check tile ahead for road continuity / intersections
    const gx = Math.floor(v.x / this.map.tileSize);
    const gy = Math.floor(v.y / this.map.tileSize);
    const aheadGx = gx + v.aiDirX;
    const aheadGy = gy + v.aiDirY;
    const aheadIsRoad = this.map.tiles[aheadGy]?.[aheadGx] === 'road';

    if (!aheadIsRoad || (v.aiTurnCooldown <= 0 && this.isAtIntersection(gx, gy))) {
      const options: [number, number][] = [];
      const cand: [number, number][] = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1]
      ];
      for (const [dx, dy] of cand) {
        // Avoid instant 180 U-turns unless dead end
        if (dx === -v.aiDirX && dy === -v.aiDirY) continue;
        if (this.map.tiles[gy + dy]?.[gx + dx] === 'road') {
          options.push([dx, dy]);
        }
      }
      if (options.length === 0) {
        options.push([-v.aiDirX, -v.aiDirY]);
      }
      const chosen = options[Math.floor(Math.random() * options.length)];
      v.aiDirX = chosen[0];
      v.aiDirY = chosen[1];
      v.aiTurnCooldown = 1.4 + Math.random() * 1.8;
    }

    const desiredAngle = Math.atan2(v.aiDirY, v.aiDirX);
    const diff = wrapAngle(desiredAngle - v.angle);
    v.angle = wrapAngle(v.angle + clamp(diff * 4, -1, 1) * spec.turnRate * dt);

    const targetSpd = blockedAhead ? 0 : cruiseSpeed;
    v.braking = blockedAhead;
    v.speed += (targetSpd - v.speed) * Math.min(1, dt * (blockedAhead ? 6 : 2.5));
    v.vx = Math.cos(v.angle) * v.speed;
    v.vy = Math.sin(v.angle) * v.speed;
  }

  private isAtIntersection(gx: number, gy: number): boolean {
    let exits = 0;
    if (this.map.tiles[gy]?.[gx + 1] === 'road') exits++;
    if (this.map.tiles[gy]?.[gx - 1] === 'road') exits++;
    if (this.map.tiles[gy + 1]?.[gx] === 'road') exits++;
    if (this.map.tiles[gy - 1]?.[gx] === 'road') exits++;
    return exits >= 3;
  }

  private countCopsOnFoot(): number {
    let n = 0;
    for (const p of this.peds) {
      if (!p.dead && (p.role === 'cop' || p.role === 'swat')) n++;
    }
    return n;
  }

  private deployCopFromVehicle(v: Vehicle): void {
    const isSwat = Boolean(VEHICLES[v.type].isSwat);
    const side = v.angle + (Math.random() < 0.5 ? Math.PI * 0.5 : -Math.PI * 0.5);
    const x = v.x + Math.cos(side) * 32;
    const y = v.y + Math.sin(side) * 32;
    if (isSolidTile(this.map, x, y)) return;

    this.peds.push({
      id: this.nextId++,
      x,
      y,
      vx: 0,
      vy: 0,
      angle: Math.atan2(this.player.y - y, this.player.x - x),
      hp: isSwat ? 110 : 75,
      maxHp: isSwat ? 110 : 75,
      role: isSwat ? 'swat' : 'cop',
      weapon: isSwat ? 'uzi' : 'pistol',
      fireCooldown: 0.5,
      state: 'shoot',
      walkAngle: 0,
      walkTimer: 1,
      inVehicleId: null,
      color: isSwat ? '#0f172a' : '#1d4ed8',
      accent: isSwat ? '#38bdf8' : '#f8fafc',
      animPhase: 0,
      dead: false,
      deathTimer: 0
    });
  }

  private updatePeds(dt: number): void {
    let closestCopDist = Infinity;

    for (let i = this.peds.length - 1; i >= 0; i--) {
      const p = this.peds[i];
      if (p.dead) {
        p.deathTimer -= dt;
        if (p.deathTimer <= 0) this.peds.splice(i, 1);
        continue;
      }

      p.fireCooldown = Math.max(0, p.fireCooldown - dt);
      const dToPlayer = dist(p.x, p.y, this.player.x, this.player.y);

      // Despawn distant non-mission peds
      if (!p.missionTag && dToPlayer > 1250) {
        this.peds.splice(i, 1);
        continue;
      }

      const isCop = p.role === 'cop' || p.role === 'swat';
      const isHostileGang =
        p.role === 'target' ||
        (p.role === 'gang' && p.gang !== undefined && this.player.respect[p.gang] < 0);

      if (isCop && this.player.wantedLevel >= 1) {
        closestCopDist = Math.min(closestCopDist, dToPlayer);
        const angleToP = Math.atan2(this.player.y - p.y, this.player.x - p.x);
        p.angle = angleToP;

        if (dToPlayer > 175) {
          const spd = p.role === 'swat' ? 148 : 138;
          p.vx = Math.cos(angleToP) * spd;
          p.vy = Math.sin(angleToP) * spd;
          p.animPhase += dt * 11;
        } else {
          p.vx *= 0.8;
          p.vy *= 0.8;
        }

        // Shoot at wanted level >= 2 or if player is shooting
        if (this.player.wantedLevel >= 2 && dToPlayer < 360 && p.fireCooldown <= 0) {
          this.firePedWeapon(p, angleToP);
        }
      } else if (isHostileGang && dToPlayer < 380) {
        const angleToP = Math.atan2(this.player.y - p.y, this.player.x - p.x);
        p.angle = angleToP;
        if (dToPlayer > 180) {
          p.vx = Math.cos(angleToP) * 125;
          p.vy = Math.sin(angleToP) * 125;
          p.animPhase += dt * 10;
        } else {
          p.vx *= 0.82;
          p.vy *= 0.82;
        }
        if (dToPlayer < 320 && p.fireCooldown <= 0) {
          this.firePedWeapon(p, angleToP);
        }
      } else if (p.state === 'flee') {
        const fleeAngle = Math.atan2(p.y - this.player.y, p.x - this.player.x);
        p.angle = fleeAngle;
        p.vx = Math.cos(fleeAngle) * 145;
        p.vy = Math.sin(fleeAngle) * 145;
        p.animPhase += dt * 12;
        p.walkTimer -= dt;
        if (p.walkTimer <= 0 && dToPlayer > 360) p.state = 'walk';
      } else {
        // Stroll casually along sidewalks
        p.walkTimer -= dt;
        if (p.walkTimer <= 0) {
          p.walkAngle = Math.floor(Math.random() * 4) * (Math.PI * 0.5);
          p.walkTimer = 1.8 + Math.random() * 3.0;
        }
        const aheadX = p.x + Math.cos(p.walkAngle) * 26;
        const aheadY = p.y + Math.sin(p.walkAngle) * 26;
        if (isSolidTile(this.map, aheadX, aheadY)) {
          p.walkAngle = wrapAngle(p.walkAngle + Math.PI * 0.5);
        }
        p.angle = p.walkAngle;
        p.vx = Math.cos(p.walkAngle) * 58;
        p.vy = Math.sin(p.walkAngle) * 58;
        p.animPhase += dt * 6;
      }

      this.moveCircleWithCollision(p, PED_RADIUS, dt);

      // Check vehicle run-over collisions!
      for (const v of this.vehicles) {
        if (v.exploded) continue;
        const spd = Math.hypot(v.vx, v.vy);
        if (spd < 85) continue;
        const d = dist(p.x, p.y, v.x, v.y);
        if (d < v.width * 0.58 + PED_RADIUS) {
          this.damagePed(p, spd * 0.65, v.driverId === -1, v.vx * 0.4, v.vy * 0.4);
          if (v.driverId === -1) {
            this.audio.playCrash(0.35);
          }
          break;
        }
      }
    }

    // Check BUSTED condition: cop right next to player when player is slow/stopped
    const playerCar = this.getPlayerVehicle();
    const playerSpeed = playerCar ? Math.abs(playerCar.speed) : Math.hypot(this.player.vx, this.player.vy);
    if (this.player.wantedLevel >= 1 && closestCopDist < 48 && playerSpeed < 55) {
      this.player.bustTimer += dt;
      if (this.player.bustTimer >= 2.2) {
        this.triggerBusted();
      }
    } else {
      this.player.bustTimer = Math.max(0, this.player.bustTimer - dt * 1.5);
    }
  }

  private firePedWeapon(p: Ped, angle: number): void {
    const spec = WEAPONS[p.weapon];
    p.fireCooldown = Math.max(0.55, spec.fireRate * 2.4);
    const a = angle + (Math.random() - 0.5) * 0.24;
    this.projectiles.push({
      id: this.nextId++,
      x: p.x + Math.cos(a) * 16,
      y: p.y + Math.sin(a) * 16,
      vx: Math.cos(a) * 520,
      vy: Math.sin(a) * 520,
      angle: a,
      damage: p.role === 'swat' ? 11 : 8,
      splashRadius: 0,
      ownerIsPlayer: false,
      ownerId: p.id,
      kind: 'bullet',
      life: 0.72,
      color: '#ff6b6b'
    });
  }

  private updateProjectiles(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      pr.life -= dt;
      pr.x += pr.vx * dt;
      pr.y += pr.vy * dt;

      if (pr.kind === 'rocket' && Math.random() < 0.85) {
        this.particles.push({
          x: pr.x,
          y: pr.y,
          vx: -pr.vx * 0.08 + (Math.random() - 0.5) * 20,
          vy: -pr.vy * 0.08 + (Math.random() - 0.5) * 20,
          size: 5,
          endSize: 14,
          life: 0.35,
          maxLife: 0.35,
          color: '#fb923c',
          alpha: 0.75,
          kind: 'smoke'
        });
      }

      let hit = false;

      // Building hit
      if (isSolidTile(this.map, pr.x, pr.y)) {
        hit = true;
        this.spawnSparks(pr.x, pr.y, 4);
      }

      // Barrel hit
      if (!hit) {
        for (const b of this.map.barrels) {
          if (b.exploded) continue;
          if (dist(pr.x, pr.y, b.x, b.y) < 18) {
            b.hp -= pr.damage;
            hit = true;
            if (b.hp <= 0) {
              b.exploded = true;
              b.respawnTimer = 25;
              this.createExplosion(b.x, b.y, 118, 130, pr.ownerIsPlayer);
            }
            break;
          }
        }
      }

      // Vehicle hit
      if (!hit) {
        for (const v of this.vehicles) {
          if (v.exploded) continue;
          if (pr.ownerIsPlayer && v.driverId === -1) continue;
          if (dist(pr.x, pr.y, v.x, v.y) < v.width * 0.62) {
            v.hp -= pr.damage;
            this.spawnSparks(pr.x, pr.y, 5);
            hit = true;
            if (pr.ownerIsPlayer && VEHICLES[v.type].isPolice) {
              this.addHeat(30);
            }
            if (v.hp <= 0) {
              this.explodeVehicle(v, pr.ownerIsPlayer);
            }
            break;
          }
        }
      }

      // Ped hit
      if (!hit && pr.ownerIsPlayer) {
        for (const p of this.peds) {
          if (p.dead) continue;
          if (dist(pr.x, pr.y, p.x, p.y) < PED_RADIUS + 6) {
            this.damagePed(p, pr.damage, true, pr.vx * 0.15, pr.vy * 0.15);
            hit = true;
            break;
          }
        }
      }

      // Player hit
      if (!hit && !pr.ownerIsPlayer) {
        if (dist(pr.x, pr.y, this.player.x, this.player.y) < PLAYER_RADIUS + 6) {
          this.damagePlayer(pr.damage);
          hit = true;
        }
      }

      if (hit || pr.life <= 0) {
        if (pr.splashRadius > 0) {
          this.createExplosion(pr.x, pr.y, pr.splashRadius, pr.damage, pr.ownerIsPlayer);
        }
        this.projectiles.splice(i, 1);
      }
    }
  }

  private damagePed(p: Ped, dmg: number, byPlayer: boolean, knockVx = 0, knockVy = 0): void {
    if (p.dead) return;
    p.hp -= dmg;
    p.vx += knockVx;
    p.vy += knockVy;

    for (let k = 0; k < 5; k++) {
      this.particles.push({
        x: p.x,
        y: p.y,
        vx: (Math.random() - 0.5) * 110,
        vy: (Math.random() - 0.5) * 110,
        size: 3.5,
        endSize: 1.5,
        life: 0.35,
        maxLife: 0.35,
        color: '#ef4444',
        alpha: 0.9,
        kind: 'blood'
      });
    }

    if (p.hp <= 0) {
      p.dead = true;
      p.deathTimer = 7.0;
      if (byPlayer) {
        this.player.kills++;
        this.bumpMultiplier();
        const base =
          p.role === 'target' ? 750 : p.role === 'swat' ? 400 : p.role === 'cop' ? 250 : p.role === 'gang' ? 200 : 75;
        this.awardCash(base * this.player.multiplier, p.x, p.y);

        // Drop a crisp cash pickup occasionally
        if (Math.random() < 0.45) {
          this.map.pickups.push({
            id: this.nextId++,
            x: p.x + (Math.random() - 0.5) * 16,
            y: p.y + (Math.random() - 0.5) * 16,
            kind: 'cash',
            amount: 150,
            active: true,
            respawnTimer: 0,
            temporary: true
          });
        }

        // Heat & Gang Respect shifts!
        if (p.role === 'cop' || p.role === 'swat') {
          this.addHeat(95);
        } else if (p.role === 'gang' && p.gang) {
          this.shiftRespect(p.gang, -14);
          this.addHeat(38);
        } else {
          this.addHeat(32);
        }

        // Check mission progress
        if (this.mission) {
          if (this.mission.type === 'hit' && p.missionTag === `mission_${this.mission.id}`) {
            this.mission.progress++;
            this.addFloatingText(p.x, p.y - 36, `TARGET DOWN ${this.mission.progress}/${this.mission.goal}`, '#fbbf24');
          } else if (this.mission.type === 'frenzy' && (p.role === 'gang' || p.role === 'cop' || p.role === 'swat')) {
            this.mission.progress++;
          }
        }
      }
    } else if (p.role === 'civilian') {
      p.state = 'flee';
      p.walkTimer = 4;
    }
  }

  private damagePlayer(dmg: number): void {
    if (this.player.invulnTimer > 0 || this.player.dead) return;

    // If driving a car, car absorbs most small-arms fire
    const car = this.getPlayerVehicle();
    if (car) {
      car.hp -= dmg * 0.85;
      dmg *= 0.25;
    }

    if (this.player.armor > 0) {
      const absorbed = Math.min(this.player.armor, dmg * 0.75);
      this.player.armor -= absorbed;
      dmg -= absorbed;
    }
    this.player.hp -= dmg;
    this.addShake(3.5, 0.12);

    if (this.player.hp <= 0) {
      this.player.hp = 0;
      this.player.dead = true;
      this.audio.playFanfare(false);
      this.showBanner('WASTED', 'Anywhere City claims another soul.', '#ff4757', 4.0);
      this.updateBestCareer();
    }
  }

  private triggerBusted(): void {
    this.player.busted = true;
    this.audio.playFanfare(false);
    this.showBanner('BUSTED!', 'ACPD locked you up — bail cost 15% cash.', '#38bdf8', 4.0);
    this.updateBestCareer();
  }

  private explodeVehicle(v: Vehicle, creditPlayer = true): void {
    if (v.exploded) return;
    v.exploded = true;
    v.hp = 0;
    v.despawnTimer = 10;

    if (v.driverId === -1) {
      this.player.inVehicleId = null;
      this.damagePlayer(85);
    }

    this.createExplosion(v.x, v.y, 130, 145, creditPlayer);

    if (creditPlayer) {
      this.bumpMultiplier();
      const bonus = v.aiRole === 'convoy' ? 1500 : VEHICLES[v.type].isPolice ? 600 : 350;
      this.awardCash(bonus * this.player.multiplier, v.x, v.y);
      this.addHeat(VEHICLES[v.type].isPolice ? 120 : 65);

      if (this.mission) {
        if (this.mission.type === 'frenzy') {
          this.mission.progress++;
        } else if (this.mission.type === 'convoy' && v.id === this.mission.targetVehicleId) {
          this.mission.progress = this.mission.goal;
        }
      }
    }
  }

  private createExplosion(x: number, y: number, radius: number, maxDmg: number, byPlayer: boolean): void {
    this.audio.playExplosion();
    this.addShake(11, 0.32);

    // Persistent asphalt scorch mark
    this.scorchMarks.push({ x, y, radius: radius * 0.55, alpha: 0.72 });
    if (this.scorchMarks.length > 45) this.scorchMarks.shift();

    // Expanding shockwave ring
    this.particles.push({
      x,
      y,
      vx: 0,
      vy: 0,
      size: 14,
      endSize: radius * 1.15,
      life: 0.34,
      maxLife: 0.34,
      color: '#ff9f43',
      alpha: 0.9,
      kind: 'ring'
    });

    // Fireball + smoke + sparks
    for (let i = 0; i < 28; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 40 + Math.random() * 240;
      const isFire = i < 16;
      this.particles.push({
        x: x + (Math.random() - 0.5) * 18,
        y: y + (Math.random() - 0.5) * 18,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        size: isFire ? 16 : 10,
        endSize: isFire ? 3 : 24,
        life: isFire ? 0.38 + Math.random() * 0.2 : 0.65 + Math.random() * 0.35,
        maxLife: isFire ? 0.55 : 0.95,
        color: isFire ? (i % 2 === 0 ? '#fef08a' : '#ff5722') : '#334155',
        alpha: 0.95,
        kind: isFire ? 'fire' : 'smoke'
      });
    }

    // Blast damage to peds, vehicles, player, and chain-reaction barrels!
    for (const p of this.peds) {
      if (p.dead) continue;
      const d = dist(x, y, p.x, p.y);
      if (d < radius) {
        const falloff = 1 - d / radius;
        this.damagePed(p, maxDmg * falloff, byPlayer);
      }
    }

    const dPlayer = dist(x, y, this.player.x, this.player.y);
    if (dPlayer < radius) {
      this.damagePlayer(maxDmg * 0.55 * (1 - dPlayer / radius));
    }

    for (const v of this.vehicles) {
      if (v.exploded) continue;
      const d = dist(x, y, v.x, v.y);
      if (d > 4 && d < radius) {
        const falloff = 1 - d / radius;
        v.hp -= maxDmg * 1.15 * falloff;
        const a = Math.atan2(v.y - y, v.x - x);
        v.vx += Math.cos(a) * 260 * falloff;
        v.vy += Math.sin(a) * 260 * falloff;
      }
    }

    for (const b of this.map.barrels) {
      if (b.exploded) continue;
      if (dist(x, y, b.x, b.y) < radius) {
        b.exploded = true;
        b.respawnTimer = 25;
        this.createExplosion(b.x, b.y, 110, 110, byPlayer);
      }
    }

    this.panicNearbyPeds(x, y, 420);
  }

  private updateWorldInteractables(dt: number, _input: InputState): void {
    this.contextPrompt = '';

    // Respawn barrels
    for (const b of this.map.barrels) {
      if (b.exploded) {
        b.respawnTimer -= dt;
        if (b.respawnTimer <= 0) {
          b.exploded = false;
          b.hp = 30;
        }
      }
    }

    // Pickups (weapons, health, armor, cash)
    for (let i = this.map.pickups.length - 1; i >= 0; i--) {
      const pk = this.map.pickups[i];
      if (!pk.active) {
        pk.respawnTimer -= dt;
        if (pk.respawnTimer <= 0) pk.active = true;
        continue;
      }

      if (dist(this.player.x, this.player.y, pk.x, pk.y) < 34) {
        if (pk.kind === 'cash') {
          this.awardCash(pk.amount * this.player.multiplier, pk.x, pk.y);
        } else if (pk.kind === 'health') {
          this.player.hp = Math.min(this.player.maxHp, this.player.hp + pk.amount);
          this.addFloatingText(pk.x, pk.y - 20, `+${pk.amount} HP`, '#4ade80');
          this.audio.playCash();
        } else if (pk.kind === 'armor') {
          this.player.armor = Math.min(this.player.maxArmor, this.player.armor + pk.amount);
          this.addFloatingText(pk.x, pk.y - 20, `+${pk.amount} ARMOR`, '#38bdf8');
          this.audio.playCash();
        } else {
          this.player.ammo[pk.kind] += pk.amount;
          this.player.weapon = pk.kind;
          this.addFloatingText(pk.x, pk.y - 20, `${WEAPONS[pk.kind].name} +${pk.amount}`, '#fbbf24');
          this.audio.playCash();
        }

        if (pk.temporary) {
          this.map.pickups.splice(i, 1);
        } else {
          pk.active = false;
          pk.respawnTimer = 28;
        }
      }
    }

    // MAX PAYNT Spray Shops (drive right in to repair + repaint + clear Wanted Stars!)
    const playerCar = this.getPlayerVehicle();
    for (const shop of this.map.sprayShops) {
      shop.cooldown = Math.max(0, shop.cooldown - dt);
      const inside =
        this.player.x >= shop.x &&
        this.player.x <= shop.x + shop.w &&
        this.player.y >= shop.y &&
        this.player.y <= shop.y + shop.h;
      if (inside && playerCar && shop.cooldown <= 0) {
        const needsService =
          this.player.wantedLevel > 0 || playerCar.hp < playerCar.maxHp * 0.95;
        if (needsService) {
          const cost = this.player.cash >= SPRAY_SHOP_COST ? SPRAY_SHOP_COST : 0;
          this.player.cash -= cost;
          playerCar.hp = playerCar.maxHp;
          const colors = ['#22e5ff', '#ff3b9a', '#fbbf24', '#00f5a0', '#a855f7', '#f8fafc'];
          playerCar.color = colors[Math.floor(Math.random() * colors.length)];
          this.player.wantedLevel = 0;
          this.player.wantedHeat = 0;
          this.player.wantedCooldown = 0;
          shop.cooldown = 6.0;
          this.audio.playSpray();
          this.showBanner(
            'MAX PAYNT COMPLETE!',
            cost > 0 ? `Resprayed & Heat Cleared (-$${cost})` : 'Free Courtesy Respray! Heat Cleared!',
            '#00f5a0',
            2.4
          );
          for (let k = 0; k < 20; k++) {
            this.particles.push({
              x: playerCar.x + (Math.random() - 0.5) * 44,
              y: playerCar.y + (Math.random() - 0.5) * 44,
              vx: (Math.random() - 0.5) * 70,
              vy: (Math.random() - 0.5) * 70,
              size: 10,
              endSize: 28,
              life: 0.65,
              maxLife: 0.65,
              color: playerCar.color,
              alpha: 0.7,
              kind: 'smoke'
            });
          }
        }
      }
    }

    // Ringing Payphones — walk/drive right beside to answer!
    let nearPhone = null;
    for (const phone of this.map.payphones) {
      if (!phone.ringing) {
        phone.cooldown -= dt;
        if (phone.cooldown <= 0) phone.ringing = true;
        continue;
      }
      if (!this.mission && dist(this.player.x, this.player.y, phone.x, phone.y) < 62) {
        nearPhone = phone;
        break;
      }
    }

    if (nearPhone && !this.mission) {
      this.contextPrompt = `ANSWERING ${GANGS[nearPhone.gang].name} PAYPHONE...`;
      if (this.payphoneHoverId === nearPhone.id) {
        this.payphoneHoldTimer += dt;
        if (this.payphoneHoldTimer >= 0.45) {
          this.startMissionFromPayphone(nearPhone);
          this.payphoneHoverId = null;
          this.payphoneHoldTimer = 0;
        }
      } else {
        this.payphoneHoverId = nearPhone.id;
        this.payphoneHoldTimer = 0;
      }
    } else {
      this.payphoneHoverId = null;
      this.payphoneHoldTimer = 0;
      if (!playerCar) {
        const nearCar = this.findNearestEnterableVehicle(80);
        if (nearCar) {
          this.contextPrompt = `TAP CAR TO HIJACK ${VEHICLES[nearCar.type].name}`;
        }
      }
    }
  }

  private startMissionFromPayphone(phone: { id: number; gang: GangId; ringing: boolean; cooldown: number }): void {
    phone.ringing = false;
    phone.cooldown = 35;

    const types: MissionType[] = ['hit', 'hotwire', 'frenzy', 'getaway', 'convoy'];
    const type = types[(this.missionCounter - 1) % types.length];
    const mId = this.missionCounter++;
    const gang = phone.gang;
    const rivalGangs: GangId[] = (['yakuza', 'zaibatsu', 'loonies'] as GangId[]).filter((g) => g !== gang);
    const rival = rivalGangs[Math.floor(Math.random() * rivalGangs.length)];

    const pickFarRoad = (minD = 650, maxD = 1500) => {
      for (let i = 0; i < 40; i++) {
        const t = this.map.roadTiles[Math.floor(Math.random() * this.map.roadTiles.length)];
        const x = (t.gx + 0.5) * this.map.tileSize;
        const y = (t.gy + 0.5) * this.map.tileSize;
        const d = dist(x, y, this.player.x, this.player.y);
        if (d >= minD && d <= maxD) return { x, y };
      }
      return { x: 17 * this.map.tileSize, y: 10 * this.map.tileSize };
    };

    this.audio.playCash();

    if (type === 'hit') {
      const spot = pickFarRoad(520, 1250);
      const ids: number[] = [];
      for (let k = 0; k < 3; k++) {
        const tx = spot.x + (k - 1) * 44;
        const ty = spot.y + (k % 2 === 0 ? -24 : 24);
        const ped: Ped = {
          id: this.nextId++,
          x: tx,
          y: ty,
          vx: 0,
          vy: 0,
          angle: 0,
          hp: 95,
          maxHp: 95,
          role: 'target',
          gang: rival,
          weapon: 'uzi',
          fireCooldown: 0.4,
          state: 'shoot',
          walkAngle: 0,
          walkTimer: 2,
          inVehicleId: null,
          color: GANGS[rival].color,
          accent: '#fef08a',
          animPhase: 0,
          dead: false,
          deathTimer: 0,
          missionTag: `mission_${mId}`
        };
        this.peds.push(ped);
        ids.push(ped.id);
      }

      this.mission = {
        id: mId,
        type,
        gang,
        title: `${GANGS[gang].name} HIT CONTRACT`,
        desc: `Eliminate 3 ${GANGS[rival].name} lieutenants marked on radar`,
        timeLeft: 75,
        maxTime: 75,
        targetX: spot.x,
        targetY: spot.y,
        dropoffX: spot.x,
        dropoffY: spot.y,
        targetPedIds: ids,
        stage: 0,
        progress: 0,
        goal: 3,
        reward: 4500
      };
    } else if (type === 'hotwire') {
      const carSpot = pickFarRoad(460, 1050);
      const dropSpot = pickFarRoad(950, 1800);
      const carType = GANGS[gang].carType;
      const v = this.spawnVehicle(
        carType,
        carSpot.x,
        carSpot.y,
        0,
        'parked',
        GANGS[gang].color,
        `mission_${mId}`
      );
      this.mission = {
        id: mId,
        type,
        gang,
        title: 'HOTWIRE HEIST',
        desc: `Steal the custom ${VEHICLES[carType].name} & bring it to the chop-shop`,
        timeLeft: 80,
        maxTime: 80,
        targetX: carSpot.x,
        targetY: carSpot.y,
        dropoffX: dropSpot.x,
        dropoffY: dropSpot.y,
        targetVehicleId: v.id,
        targetPedIds: [],
        stage: 0,
        progress: 0,
        goal: 1,
        reward: 5000
      };
    } else if (type === 'frenzy') {
      this.player.ammo.rocket += 6;
      this.player.weapon = 'rocket';
      this.mission = {
        id: mId,
        type,
        gang,
        title: 'KILL FRENZY!',
        desc: 'Blow up 4 vehicles or rival gangsters before time expires! (+6 Rockets)',
        timeLeft: 55,
        maxTime: 55,
        targetX: this.player.x,
        targetY: this.player.y,
        dropoffX: this.player.x,
        dropoffY: this.player.y,
        targetPedIds: [],
        stage: 0,
        progress: 0,
        goal: 4,
        reward: 6000
      };
    } else if (type === 'getaway') {
      const safehouse = pickFarRoad(1100, 1950);
      this.addHeat(240);
      this.mission = {
        id: mId,
        type,
        gang,
        title: 'HOT PURSUIT RUN',
        desc: `Reach the ${GANGS[gang].name} safehouse with ACPD on your tail!`,
        timeLeft: 65,
        maxTime: 65,
        targetX: safehouse.x,
        targetY: safehouse.y,
        dropoffX: safehouse.x,
        dropoffY: safehouse.y,
        targetPedIds: [],
        stage: 0,
        progress: 0,
        goal: 1,
        reward: 5500
      };
    } else {
      const convoySpot = pickFarRoad(600, 1200);
      const rig = this.spawnVehicle('truck', convoySpot.x, convoySpot.y, 0, 'convoy', '#ef4444', `mission_${mId}`);
      rig.hp = 290;
      rig.maxHp = 290;
      this.player.ammo.rocket += 4;
      this.mission = {
        id: mId,
        type,
        gang,
        title: 'CONVOY AMBUSH',
        desc: 'Intercept and destroy the armored supply rig (+4 Rockets)',
        timeLeft: 80,
        maxTime: 80,
        targetX: rig.x,
        targetY: rig.y,
        dropoffX: rig.x,
        dropoffY: rig.y,
        targetVehicleId: rig.id,
        targetPedIds: [],
        stage: 0,
        progress: 0,
        goal: 1,
        reward: 6500
      };
    }

    this.showBanner(this.mission.title, this.mission.desc, GANGS[gang].color, 3.0);
  }

  private updateMission(dt: number): void {
    const m = this.mission;
    if (!m) return;

    m.timeLeft -= dt;
    if (m.timeLeft <= 0) {
      this.audio.playFanfare(false);
      this.showBanner('JOB FAILED!', 'Out of time — gang respect dropped.', '#ff4757', 2.8);
      this.shiftRespect(m.gang, -15);
      this.mission = null;
      return;
    }

    if (m.type === 'hit') {
      // Track living target location for compass & radar
      const alive = this.peds.find((p) => !p.dead && m.targetPedIds.includes(p.id));
      if (alive) {
        m.targetX = alive.x;
        m.targetY = alive.y;
      } else {
        m.progress = m.goal;
      }
    } else if (m.type === 'hotwire') {
      const targetCar = this.vehicles.find((v) => v.id === m.targetVehicleId);
      if (!targetCar || targetCar.exploded) {
        this.audio.playFanfare(false);
        this.showBanner('JOB FAILED!', 'You wrecked the hotwire target!', '#ff4757', 2.8);
        this.mission = null;
        return;
      }
      if (this.player.inVehicleId === targetCar.id) {
        m.stage = 1;
        m.targetX = m.dropoffX;
        m.targetY = m.dropoffY;
        m.desc = 'Drive the stolen ride to the glowing chop-shop drop-off!';
        if (dist(targetCar.x, targetCar.y, m.dropoffX, m.dropoffY) < 95) {
          m.progress = 1;
        }
      } else {
        m.stage = 0;
        m.targetX = targetCar.x;
        m.targetY = targetCar.y;
      }
    } else if (m.type === 'getaway') {
      if (dist(this.player.x, this.player.y, m.dropoffX, m.dropoffY) < 92) {
        m.progress = 1;
        this.player.wantedLevel = Math.max(0, this.player.wantedLevel - 2);
        this.player.wantedHeat = this.player.wantedLevel * 90;
      }
    } else if (m.type === 'convoy') {
      const rig = this.vehicles.find((v) => v.id === m.targetVehicleId);
      if (rig && !rig.exploded) {
        m.targetX = rig.x;
        m.targetY = rig.y;
      } else {
        m.progress = m.goal;
      }
    }

    if (m.progress >= m.goal) {
      this.completeMission(m);
    }
  }

  private completeMission(m: ActiveMission): void {
    this.audio.playFanfare(true);
    this.player.jobsDone++;
    this.save.totalJobs++;
    this.bumpMultiplier();
    const totalReward = m.reward * this.player.multiplier;
    this.awardCash(totalReward, this.player.x, this.player.y);
    this.shiftRespect(m.gang, 25);
    this.showBanner(
      'JOB COMPLETE!',
      `+$${totalReward.toLocaleString()} • ${GANGS[m.gang].name} RESPECT UP!`,
      '#00f5a0',
      3.4
    );
    this.mission = null;
    this.updateBestCareer();
  }

  private updateWantedAndSpawns(dt: number): void {
    // Cool down wanted heat if no cop is close
    if (this.player.wantedLevel > 0) {
      let copNearby = false;
      for (const v of this.vehicles) {
        if (!v.exploded && v.aiRole === 'police' && dist(v.x, v.y, this.player.x, this.player.y) < 520) {
          copNearby = true;
          break;
        }
      }
      if (!copNearby) {
        for (const p of this.peds) {
          if (!p.dead && (p.role === 'cop' || p.role === 'swat') && dist(p.x, p.y, this.player.x, this.player.y) < 420) {
            copNearby = true;
            break;
          }
        }
      }

      if (!copNearby) {
        this.player.wantedCooldown += dt;
        if (this.player.wantedCooldown >= 11) {
          this.player.wantedLevel--;
          this.player.wantedHeat = this.player.wantedLevel * 90;
          this.player.wantedCooldown = 0;
          if (this.player.wantedLevel === 0) {
            this.showBanner('HEAT EVADED!', 'ACPD lost your trail.', '#38bdf8', 2.0);
          }
        }
      } else {
        this.player.wantedCooldown = 0;
      }
    }

    // Dynamic ambient spawning (keeps streets alive without overloading mobile CPU!)
    this.spawnAccum += dt;
    if (this.spawnAccum >= 0.75) {
      this.spawnAccum = 0;
      const policeCount = this.vehicles.filter((v) => !v.exploded && v.aiRole === 'police').length;
      const desiredPolice =
        this.player.wantedLevel === 0 ? 0 : Math.min(MAX_POLICE_CARS, 1 + this.player.wantedLevel);
      if (policeCount < desiredPolice) {
        this.spawnRandomTraffic(true, true);
      }

      if (this.vehicles.length < MAX_TRAFFIC_CARS) {
        this.spawnRandomTraffic(true, false);
      }
      if (this.peds.length < MAX_PEDS) {
        this.spawnRandomPed(true);
      }
    }
  }

  private addHeat(amount: number): void {
    const prev = this.player.wantedLevel;
    this.player.wantedHeat = clamp(this.player.wantedHeat + amount, 0, 500);
    this.player.wantedCooldown = 0;
    const lvl =
      this.player.wantedHeat >= 420
        ? 5
        : this.player.wantedHeat >= 310
          ? 4
          : this.player.wantedHeat >= 210
            ? 3
            : this.player.wantedHeat >= 115
              ? 2
              : this.player.wantedHeat >= 40
                ? 1
                : 0;
    this.player.wantedLevel = Math.max(this.player.wantedLevel, lvl);
    if (this.player.wantedLevel > prev) {
      this.showBanner(
        `WANTED ★${this.player.wantedLevel}`,
        this.player.wantedLevel >= 3 ? 'SWAT ENFORCERS DEPLOYED! Hit MAX PAYNT!' : 'ACPD IN PURSUIT!',
        '#ff4757',
        2.0
      );
    }
  }

  private shiftRespect(gang: GangId, delta: number): void {
    this.player.respect[gang] = clamp(this.player.respect[gang] + delta, -100, 100);
  }

  private bumpMultiplier(): void {
    this.player.multiplier = Math.min(8, this.player.multiplier + 1);
    this.player.multTimer = 8.0;
  }

  private awardCash(amount: number, x: number, y: number): void {
    const rounded = Math.round(amount);
    this.player.cash += rounded;
    this.addFloatingText(x, y - 16, `+$${rounded.toLocaleString()}`, '#4ade80');
    this.audio.playCash();
    if (this.player.cash > this.save.bestCash) {
      this.save.bestCash = this.player.cash;
      this.persistSave();
    }
  }

  private updateBestCareer(): void {
    if (this.player.cash > this.save.bestCash) {
      this.save.bestCash = this.player.cash;
    }
    this.persistSave();
  }

  private panicNearbyPeds(x: number, y: number, radius: number): void {
    for (const p of this.peds) {
      if (p.dead || p.role !== 'civilian') continue;
      if (dist(x, y, p.x, p.y) < radius) {
        p.state = 'flee';
        p.walkTimer = 4.5;
      }
    }
  }

  private spawnSparks(x: number, y: number, count: number): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 70 + Math.random() * 190;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        size: 3,
        endSize: 0.5,
        life: 0.22 + Math.random() * 0.14,
        maxLife: 0.36,
        color: i % 2 === 0 ? '#fef08a' : '#fb923c',
        alpha: 1,
        kind: 'spark'
      });
    }
  }

  private addSkidMark(x1: number, y1: number, x2: number, y2: number): void {
    this.skidMarks.push({ x1, y1, x2, y2, alpha: 0.52 });
    if (this.skidMarks.length > 260) {
      this.skidMarks.shift();
    }
  }

  private updateParticles(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= Math.pow(0.25, dt);
      pt.vy *= Math.pow(0.25, dt);
    }
  }

  private updateFloatingTexts(dt: number): void {
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.life -= dt;
      ft.y -= 32 * dt;
      if (ft.life <= 0) this.floatingTexts.splice(i, 1);
    }
  }

  private updateCamera(dt: number): void {
    const car = this.getPlayerVehicle();
    let lookAheadX = 0;
    let lookAheadY = 0;
    let targetZoom = 1.12;

    if (car) {
      const spd = Math.hypot(car.vx, car.vy);
      lookAheadX = car.vx * 0.26;
      lookAheadY = car.vy * 0.26;
      // Signature GTA2 zoom-out as speed increases so corners & traffic are visible!
      targetZoom = clamp(1.02 - (spd / 540) * 0.34, 0.66, 1.02);
    }

    const tx = this.player.x + lookAheadX;
    const ty = this.player.y + lookAheadY;
    const lerp = 1 - Math.exp(-7.5 * dt);
    this.camX += (tx - this.camX) * lerp;
    this.camY += (ty - this.camY) * lerp;
    this.camZoom += (targetZoom - this.camZoom) * (1 - Math.exp(-3.4 * dt));
  }

  private moveCircleWithCollision(ent: { x: number; y: number; vx: number; vy: number }, rad: number, dt: number): void {
    const nx = ent.x + ent.vx * dt;
    if (!this.hitsBuilding(nx, ent.y, rad)) {
      ent.x = nx;
    } else {
      ent.vx = 0;
    }
    const ny = ent.y + ent.vy * dt;
    if (!this.hitsBuilding(ent.x, ny, rad)) {
      ent.y = ny;
    } else {
      ent.vy = 0;
    }
    const pad = this.map.tileSize * 1.15;
    ent.x = clamp(ent.x, pad, this.map.width - pad);
    ent.y = clamp(ent.y, pad, this.map.height - pad);
  }

  private hitsBuilding(x: number, y: number, r: number): boolean {
    return (
      isSolidTile(this.map, x - r, y - r) ||
      isSolidTile(this.map, x + r, y - r) ||
      isSolidTile(this.map, x - r, y + r) ||
      isSolidTile(this.map, x + r, y + r)
    );
  }

  public getHudSnapshot(): HudSnapshot {
    const car = this.getPlayerVehicle();
    const spec = WEAPONS[this.player.weapon];
    const distId = getDistrictAt(this.player.x, this.player.y);

    return {
      cash: this.player.cash,
      multiplier: this.player.multiplier,
      wantedLevel: this.player.wantedLevel,
      hp: Math.ceil(this.player.hp),
      maxHp: this.player.maxHp,
      armor: Math.ceil(this.player.armor),
      maxArmor: this.player.maxArmor,
      weapon: this.player.weapon,
      weaponName: spec.name,
      ammoText: spec.infinite ? '∞' : String(this.player.ammo[this.player.weapon]),
      inVehicle: Boolean(car),
      vehicleName: car ? VEHICLES[car.type].name : '',
      vehicleSpeedMph: car ? Math.round(Math.abs(car.speed) * 0.24) : 0,
      vehicleNear: !car && Boolean(this.findNearestEnterableVehicle(82)),
      districtName: DISTRICT_NAMES[distId],
      respect: { ...this.player.respect },
      mission: this.mission ? { ...this.mission } : null,
      contextPrompt: this.contextPrompt,
      banner: this.banner ? { ...this.banner } : null,
      dead: this.player.dead,
      busted: this.player.busted,
      jobsDone: this.player.jobsDone,
      bestCash: this.save.bestCash
    };
  }
}
