import { GANGS, VEHICLES } from './constants';
import type { GameEngine } from './engine';
import type { Building, Ped, Vehicle } from './types';

export class GameRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private radarCanvas: HTMLCanvasElement;
  private radarCtx: CanvasRenderingContext2D;
  private viewW = 0;
  private viewH = 0;
  private dpr = 1;

  constructor(canvas: HTMLCanvasElement, radarCanvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Could not initialize 2D context');
    this.ctx = ctx;

    this.radarCanvas = radarCanvas;
    const rCtx = radarCanvas.getContext('2d');
    if (!rCtx) throw new Error('Could not initialize radar 2D context');
    this.radarCtx = rCtx;

    this.resize();
  }

  public resize(): void {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.viewW = window.innerWidth;
    this.viewH = window.innerHeight;
    this.canvas.width = Math.max(1, Math.floor(this.viewW * this.dpr));
    this.canvas.height = Math.max(1, Math.floor(this.viewH * this.dpr));
  }

  public render(engine: GameEngine): void {
    const ctx = this.ctx;
    const w = this.viewW;
    const h = this.viewH;
    const dpr = this.dpr;

    // Responsive base zoom so portrait iPhone & wide desktop both see comfortable city streets
    const minDim = Math.min(w, h);
    const responsiveScale = minDim < 520 ? 0.82 : minDim < 760 ? 0.94 : 1.05;
    const zoom = engine.camZoom * responsiveScale;

    let shakeX = 0;
    let shakeY = 0;
    if (engine.shakeTime > 0) {
      shakeX = (Math.random() - 0.5) * 2 * engine.shakeMag;
      shakeY = (Math.random() - 0.5) * 2 * engine.shakeMag;
    }

    const camX = engine.camX + shakeX;
    const camY = engine.camY + shakeY;

    ctx.save();
    ctx.scale(dpr, dpr);

    // Background deep asphalt void
    ctx.fillStyle = '#090c14';
    ctx.fillRect(0, 0, w, h);

    // World camera transform
    ctx.translate(w * 0.5, h * 0.5);
    ctx.scale(zoom, zoom);
    ctx.translate(-camX, -camY);

    const halfW = (w * 0.5) / zoom + 220;
    const halfH = (h * 0.5) / zoom + 220;
    const minX = camX - halfW;
    const maxX = camX + halfW;
    const minY = camY - halfH;
    const maxY = camY + halfH;

    // 1. Tiles: Roads, Sidewalks, Park, Alleys, Spray Shops
    this.drawGroundTiles(ctx, engine, minX, maxX, minY, maxY);

    // 2. Skidmarks & Explosion Scorch Marks
    this.drawMarks(ctx, engine, minX, maxX, minY, maxY);

    // 3. Interactables: Payphones, Pickups, Barrels, Mission Dropoff
    this.drawInteractables(ctx, engine, minX, maxX, minY, maxY);

    // 4. Dead peds on asphalt
    for (const p of engine.peds) {
      if (!p.dead) continue;
      if (p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
      this.drawPed(ctx, p, false);
    }

    // 5. Vehicles (headlights, shadows, bodies, sirens!)
    for (const v of engine.vehicles) {
      if (v.x < minX || v.x > maxX || v.y < minY || v.y > maxY) continue;
      this.drawVehicle(ctx, v, engine.time);
    }

    // 6. Living Peds & Player (when on foot)
    for (const p of engine.peds) {
      if (p.dead) continue;
      if (p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
      this.drawPed(ctx, p, false);
    }

    if (engine.player.inVehicleId === null && !engine.player.dead) {
      this.drawPlayerOnFoot(ctx, engine);
    }

    // 7. Streetlight ambient glow pools
    this.drawStreetLamps(ctx, engine, minX, maxX, minY, maxY);

    // 8. Projectiles
    this.drawProjectiles(ctx, engine);

    // 9. 2.5D EXTRUDED PARALLAX BUILDINGS (THE GTA2 SIGNATURE!)
    this.drawBuildings25D(ctx, engine, camX, camY, minX, maxX, minY, maxY);

    // 10. Particles & Explosions (above buildings for dramatic blast readability)
    this.drawParticles(ctx, engine);

    // 11. GTA2 Directional Mission / Spray Shop Compass Arrow around Player
    this.drawCompassArrow(ctx, engine);

    // 12. Floating Cash & Status Popups
    this.drawFloatingTexts(ctx, engine);

    ctx.restore();

    // Subtle police red/blue vignette flash at screen edges when Wanted >= 2
    if (engine.player.wantedLevel >= 2 && !engine.player.dead && engine.started) {
      const pulse = Math.sin(engine.time * 9);
      const col = pulse > 0 ? 'rgba(255, 42, 85, 0.14)' : 'rgba(30, 144, 255, 0.14)';
      const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.34, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, col);
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }

    // Render Radar Minimap
    this.renderRadar(engine);
  }

  private drawGroundTiles(
    ctx: CanvasRenderingContext2D,
    engine: GameEngine,
    minX: number,
    maxX: number,
    minY: number,
    maxY: number
  ): void {
    const map = engine.map;
    const ts = map.tileSize;
    const startGx = Math.max(0, Math.floor(minX / ts));
    const endGx = Math.min(map.cols - 1, Math.ceil(maxX / ts));
    const startGy = Math.max(0, Math.floor(minY / ts));
    const endGy = Math.min(map.rows - 1, Math.ceil(maxY / ts));

    for (let gy = startGy; gy <= endGy; gy++) {
      for (let gx = startGx; gx <= endGx; gx++) {
        const tile = map.tiles[gy][gx];
        const x = gx * ts;
        const y = gy * ts;

        if (tile === 'road') {
          ctx.fillStyle = '#141925';
          ctx.fillRect(x, y, ts + 0.5, ts + 0.5);

          // Subtle wet asphalt sheen variation
          if ((gx + gy) % 2 === 0) {
            ctx.fillStyle = 'rgba(255,255,255,0.018)';
            ctx.fillRect(x, y, ts, ts);
          }

          const rightRoad = map.tiles[gy]?.[gx + 1] === 'road';
          const leftRoad = map.tiles[gy]?.[gx - 1] === 'road';
          const downRoad = map.tiles[gy + 1]?.[gx] === 'road';
          const upRoad = map.tiles[gy - 1]?.[gx] === 'road';

          // Yellow lane divider along 2-tile-wide roads
          ctx.fillStyle = 'rgba(250, 204, 21, 0.52)';
          if (downRoad && !upRoad && (leftRoad || rightRoad)) {
            // Top lane of horizontal avenue — draw yellow double-line along bottom edge
            ctx.fillRect(x + 12, y + ts - 3, ts - 24, 2.5);
          }
          if (rightRoad && !leftRoad && (upRoad || downRoad)) {
            // Left lane of vertical avenue — draw yellow double-line along right edge
            ctx.fillRect(x + ts - 3, y + 12, 2.5, ts - 24);
          }

          // Crosswalk stripes where roads meet sidewalks
          ctx.fillStyle = 'rgba(226, 232, 240, 0.28)';
          if (!upRoad && downRoad && leftRoad && rightRoad) {
            for (let s = 12; s < ts - 12; s += 16) {
              ctx.fillRect(x + s, y + 4, 8, 12);
            }
          }
          if (!leftRoad && rightRoad && upRoad && downRoad) {
            for (let s = 12; s < ts - 12; s += 16) {
              ctx.fillRect(x + 4, y + s, 12, 8);
            }
          }
        } else if (tile === 'sidewalk') {
          ctx.fillStyle = '#242c3e';
          ctx.fillRect(x, y, ts + 0.5, ts + 0.5);
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
          ctx.lineWidth = 1;
          ctx.strokeRect(x + 2, y + 2, ts - 4, ts - 4);
        } else if (tile === 'alley') {
          ctx.fillStyle = '#181e2c';
          ctx.fillRect(x, y, ts + 0.5, ts + 0.5);
          ctx.fillStyle = 'rgba(34, 229, 255, 0.05)';
          ctx.fillRect(x + 14, y + 14, ts - 28, ts - 28);
        } else if (tile === 'park') {
          ctx.fillStyle = '#0f2924';
          ctx.fillRect(x, y, ts + 0.5, ts + 0.5);
          // Park pathways & glowing central fountain
          if (gx === 13 || gy === 13) {
            ctx.fillStyle = '#253244';
            ctx.fillRect(x + (gx === 13 ? 18 : 0), y + (gy === 13 ? 18 : 0), gx === 13 ? ts - 36 : ts, gy === 13 ? ts - 36 : ts);
          }
          if (gx === 13 && gy === 13) {
            // Neon plaza fountain!
            const pulse = 0.7 + 0.3 * Math.sin(engine.time * 4);
            ctx.fillStyle = '#0ea5e9';
            ctx.beginPath();
            ctx.arc(x + ts * 0.5, y + ts * 0.5, 34, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = `rgba(34, 229, 255, ${pulse})`;
            ctx.lineWidth = 3;
            ctx.stroke();
            ctx.fillStyle = '#bae6fd';
            ctx.beginPath();
            ctx.arc(x + ts * 0.5, y + ts * 0.5, 11 + 3 * pulse, 0, Math.PI * 2);
            ctx.fill();
          } else if ((gx + gy) % 2 === 0) {
            // Stylized cyber-park tree canopy
            ctx.fillStyle = '#134e4a';
            ctx.beginPath();
            ctx.arc(x + ts * 0.5, y + ts * 0.5, 22, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#10b981';
            ctx.beginPath();
            ctx.arc(x + ts * 0.45, y + ts * 0.45, 13, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (tile === 'spray') {
          ctx.fillStyle = '#172334';
          ctx.fillRect(x, y, ts + 0.5, ts + 0.5);
        } else {
          // Building base shadow footprint
          ctx.fillStyle = '#0a0e18';
          ctx.fillRect(x, y, ts + 0.5, ts + 0.5);
        }
      }
    }

    // Draw MAX PAYNT Spray Shop Drive-In Bays
    for (const shop of engine.map.sprayShops) {
      if (shop.x + shop.w < minX || shop.x > maxX || shop.y + shop.h < minY || shop.y > maxY) continue;
      ctx.save();
      ctx.fillStyle = '#111b2a';
      ctx.fillRect(shop.x + 6, shop.y + 6, shop.w - 12, shop.h - 12);
      ctx.strokeStyle = '#00f5a0';
      ctx.lineWidth = 3.5;
      ctx.setLineDash([12, 8]);
      ctx.strokeRect(shop.x + 10, shop.y + 10, shop.w - 20, shop.h - 20);
      ctx.setLineDash([]);

      // Neon label on garage floor
      ctx.fillStyle = '#00f5a0';
      ctx.font = '900 18px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('MAX PAYNT', shop.x + shop.w * 0.5, shop.y + shop.h * 0.46);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '700 11px system-ui, -apple-system, sans-serif';
      ctx.fillText('DRIVE IN • CLEAR HEAT', shop.x + shop.w * 0.5, shop.y + shop.h * 0.62);
      ctx.restore();
    }
  }

  private drawMarks(
    ctx: CanvasRenderingContext2D,
    engine: GameEngine,
    minX: number,
    maxX: number,
    minY: number,
    maxY: number
  ): void {
    // Explosion scorch craters
    for (const s of engine.scorchMarks) {
      if (s.x < minX || s.x > maxX || s.y < minY || s.y > maxY) continue;
      const g = ctx.createRadialGradient(s.x, s.y, 4, s.x, s.y, s.radius);
      g.addColorStop(0, `rgba(5, 6, 10, ${s.alpha})`);
      g.addColorStop(1, 'rgba(5, 6, 10, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.radius, 0, Math.PI * 2);
      ctx.fill();
    }

    // Tire skidmarks
    ctx.strokeStyle = 'rgba(6, 8, 14, 0.55)';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    for (const sk of engine.skidMarks) {
      if (sk.x1 < minX || sk.x1 > maxX || sk.y1 < minY || sk.y1 > maxY) continue;
      ctx.moveTo(sk.x1, sk.y1);
      ctx.lineTo(sk.x2, sk.y2);
    }
    ctx.stroke();
  }

  private drawInteractables(
    ctx: CanvasRenderingContext2D,
    engine: GameEngine,
    minX: number,
    maxX: number,
    minY: number,
    maxY: number
  ): void {
    const t = engine.time;

    // Ringing Payphone Booths
    for (const ph of engine.map.payphones) {
      if (ph.x < minX || ph.x > maxX || ph.y < minY || ph.y > maxY) continue;
      const col = GANGS[ph.gang].color;

      // Booth base
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(ph.x - 13, ph.y - 13, 26, 26);
      ctx.strokeStyle = ph.ringing ? col : '#475569';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(ph.x - 13, ph.y - 13, 26, 26);

      if (ph.ringing && !engine.mission) {
        const ringR = 18 + ((t * 34) % 24);
        const alpha = 1 - ((t * 34) % 24) / 24;
        ctx.strokeStyle = col;
        ctx.globalAlpha = alpha * 0.85;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(ph.x, ph.y, ringR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      ctx.fillStyle = ph.ringing ? col : '#64748b';
      ctx.font = '800 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('☎', ph.x, ph.y + 1);
    }

    // Pickups (floating spinning badges!)
    for (const pk of engine.map.pickups) {
      if (!pk.active) continue;
      if (pk.x < minX || pk.x > maxX || pk.y < minY || pk.y > maxY) continue;

      const bob = Math.sin(t * 5 + pk.id) * 3;
      const col =
        pk.kind === 'cash'
          ? '#4ade80'
          : pk.kind === 'health'
            ? '#ef4444'
            : pk.kind === 'armor'
              ? '#38bdf8'
              : '#fbbf24';

      ctx.save();
      ctx.translate(pk.x, pk.y + bob);
      ctx.fillStyle = col;
      ctx.globalAlpha = 0.24;
      ctx.beginPath();
      ctx.arc(0, 0, 17, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;

      ctx.fillStyle = '#0b1120';
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, 0, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = col;
      ctx.font = '900 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const sym =
        pk.kind === 'cash'
          ? '$'
          : pk.kind === 'health'
            ? '+'
            : pk.kind === 'armor'
              ? '◆'
              : pk.kind === 'uzi'
                ? 'UZ'
                : pk.kind === 'shotgun'
                  ? 'SG'
                  : 'RL';
      ctx.fillText(sym, 0, 0.5);
      ctx.restore();
    }

    // Explosive Barrels
    for (const b of engine.map.barrels) {
      if (b.exploded) continue;
      if (b.x < minX || b.x > maxX || b.y < minY || b.y > maxY) continue;
      ctx.fillStyle = '#dc2626';
      ctx.beginPath();
      ctx.arc(b.x, b.y, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(b.x, b.y, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Active Mission Drop-off / Waypoint Beacon
    const m = engine.mission;
    if (m && ((m.type === 'hotwire' && m.stage === 1) || m.type === 'getaway')) {
      const pulse = 0.5 + 0.5 * Math.sin(t * 7);
      const col = GANGS[m.gang].color;
      ctx.save();
      ctx.strokeStyle = col;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(m.dropoffX, m.dropoffY, 44 + pulse * 14, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = col;
      ctx.globalAlpha = 0.16;
      ctx.beginPath();
      ctx.arc(m.dropoffX, m.dropoffY, 44, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.font = '900 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(m.type === 'getaway' ? 'SAFEHOUSE' : 'DROP-OFF', m.dropoffX, m.dropoffY + 4);
      ctx.restore();
    }
  }

  private drawVehicle(ctx: CanvasRenderingContext2D, v: Vehicle, time: number): void {
    const spec = VEHICLES[v.type];
    const hl = v.length * 0.5;
    const hw = v.width * 0.5;

    ctx.save();
    ctx.translate(v.x, v.y);
    ctx.rotate(v.angle);

    // Headlight glowing beams (only if alive)
    if (!v.exploded) {
      const grad = ctx.createLinearGradient(hl, 0, hl + 125, 0);
      grad.addColorStop(0, 'rgba(254, 249, 195, 0.34)');
      grad.addColorStop(1, 'rgba(254, 249, 195, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(hl - 2, -hw * 0.72);
      ctx.lineTo(hl + 125, -hw * 2.1);
      ctx.lineTo(hl + 125, hw * 2.1);
      ctx.lineTo(hl - 2, hw * 0.72);
      ctx.closePath();
      ctx.fill();
    }

    // Drop shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.48)';
    this.roundRect(ctx, -hl + 3, -hw + 4, v.length, v.width, 6);
    ctx.fill();

    // Main chassis body
    ctx.fillStyle = v.exploded ? '#1c1917' : v.color;
    this.roundRect(ctx, -hl, -hw, v.length, v.width, v.type === 'truck' ? 4 : 7);
    ctx.fill();

    // Chassis outline
    ctx.strokeStyle = v.exploded ? '#44403c' : 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    if (!v.exploded) {
      if (v.type === 'truck') {
        // Cargo trailer + front cab
        ctx.fillStyle = '#cbd5e1';
        this.roundRect(ctx, -hl + 3, -hw + 3, v.length * 0.65, v.width - 6, 3);
        ctx.fill();
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(hl - 16, -hw + 4, 8, v.width - 8);
      } else {
        // Windshield & Rear glass
        ctx.fillStyle = '#0b192c';
        this.roundRect(ctx, -hl * 0.42, -hw + 4, v.length * 0.56, v.width - 8, 4);
        ctx.fill();

        // Roof panel
        ctx.fillStyle = spec.isPolice ? '#f8fafc' : v.color;
        this.roundRect(ctx, -hl * 0.25, -hw + 5.5, v.length * 0.34, v.width - 11, 3);
        ctx.fill();

        // Racing stripes / Taxi sign / Ambulance cross
        if (v.type === 'ztype' || v.type === 'miara') {
          ctx.fillStyle = v.accent;
          ctx.fillRect(hl * 0.14, -2.5, hl * 0.78, 5);
        } else if (v.type === 'taxi') {
          ctx.fillStyle = '#111827';
          ctx.fillRect(-5, -6, 10, 12);
          ctx.fillStyle = '#fde047';
          ctx.fillRect(-3, -4, 6, 8);
        } else if (spec.isAmbulance) {
          ctx.fillStyle = '#ef4444';
          ctx.fillRect(-10, -3, 14, 6);
          ctx.fillRect(-6, -7, 6, 14);
        }
      }

      // Bright headlights
      ctx.fillStyle = '#fef9c3';
      ctx.fillRect(hl - 3, -hw + 3, 3.5, 5);
      ctx.fillRect(hl - 3, hw - 8, 3.5, 5);

      // Red brake / taillights
      ctx.fillStyle = v.braking ? '#ff1744' : '#991b1b';
      ctx.fillRect(-hl, -hw + 3, 3, 5);
      ctx.fillRect(-hl, hw - 8, 3, 5);
      if (v.braking) {
        ctx.fillStyle = 'rgba(255, 23, 68, 0.45)';
        ctx.beginPath();
        ctx.arc(-hl - 2, -hw + 5.5, 8, 0, Math.PI * 2);
        ctx.arc(-hl - 2, hw - 5.5, 8, 0, Math.PI * 2);
        ctx.fill();
      }

      // Flashing Police / SWAT Lightbar + Street Reflection Glow!
      if (spec.isPolice || spec.isAmbulance) {
        const flash = Math.sin(v.sirenPhase + time * 14) > 0;
        const leftCol = flash ? '#ff1744' : '#2979ff';
        const rightCol = flash ? '#2979ff' : '#ff1744';

        ctx.fillStyle = leftCol;
        ctx.fillRect(-3, -hw + 5, 6, (v.width - 10) * 0.5);
        ctx.fillStyle = rightCol;
        ctx.fillRect(-3, 0, 6, (v.width - 10) * 0.5);

        if (v.sirenOn || spec.isAmbulance) {
          const glowCol = flash ? 'rgba(255, 23, 68, 0.34)' : 'rgba(41, 121, 255, 0.34)';
          const g = ctx.createRadialGradient(0, 0, 4, 0, 0, 56);
          g.addColorStop(0, glowCol);
          g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(0, 0, 56, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Highlight mission target vehicle with pulsing ring
      if (v.missionTag) {
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(0, 0, hl + 10 + Math.sin(time * 8) * 4, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  private drawPed(ctx: CanvasRenderingContext2D, p: Ped, isPlayer: boolean): void {
    ctx.save();
    ctx.translate(p.x, p.y);

    if (p.dead) {
      ctx.globalAlpha = Math.min(1, p.deathTimer / 2);
      ctx.fillStyle = 'rgba(185, 28, 28, 0.55)';
      ctx.beginPath();
      ctx.arc(0, 0, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = p.color;
      ctx.fillRect(-7, -4, 14, 8);
      ctx.restore();
      return;
    }

    // Subtle mission target halo
    if (p.role === 'target') {
      ctx.strokeStyle = '#ff3b9a';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, 19, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.rotate(p.angle);
    const swing = Math.sin(p.animPhase) * 4;

    // Shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
    ctx.beginPath();
    ctx.ellipse(2, 3, 10, 12, 0, 0, Math.PI * 2);
    ctx.fill();

    // Arms / Shoulders
    ctx.fillStyle = p.color;
    this.roundRect(ctx, -6, -11 + swing * 0.25, 11, 22, 5);
    ctx.fill();

    // Weapon barrel silhouette if armed
    if (p.weapon !== 'fists') {
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(4, 3, p.weapon === 'rocket' ? 16 : 11, p.weapon === 'rocket' ? 4 : 2.6);
    }

    // Head
    ctx.fillStyle = isPlayer ? '#fde68a' : p.role === 'swat' ? '#1e293b' : '#f5d0a9';
    ctx.beginPath();
    ctx.arc(1, 0, 6.2, 0, Math.PI * 2);
    ctx.fill();

    // Cop hat / gang headband accent
    if (p.role === 'cop' || p.role === 'swat' || isPlayer) {
      ctx.fillStyle = isPlayer ? '#22e5ff' : p.accent;
      ctx.fillRect(-3, -5, 5, 10);
    }

    ctx.restore();
  }

  private drawPlayerOnFoot(ctx: CanvasRenderingContext2D, engine: GameEngine): void {
    const pl = engine.player;
    // Soft glowing locator ring under player for effortless readability on mobile!
    ctx.save();
    ctx.strokeStyle = 'rgba(34, 229, 255, 0.65)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(pl.x, pl.y, 17, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    const fakePed: Ped = {
      id: -1,
      x: pl.x,
      y: pl.y,
      vx: pl.vx,
      vy: pl.vy,
      angle: pl.angle,
      hp: pl.hp,
      maxHp: pl.maxHp,
      role: 'civilian',
      weapon: pl.weapon,
      fireCooldown: 0,
      state: 'walk',
      walkAngle: 0,
      walkTimer: 0,
      inVehicleId: null,
      color: '#f97316',
      accent: '#22e5ff',
      animPhase: pl.animPhase,
      dead: false,
      deathTimer: 0
    };
    this.drawPed(ctx, fakePed, true);
  }

  private drawStreetLamps(
    ctx: CanvasRenderingContext2D,
    engine: GameEngine,
    minX: number,
    maxX: number,
    minY: number,
    maxY: number
  ): void {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const lamp of engine.map.lamps) {
      if (lamp.x < minX || lamp.x > maxX || lamp.y < minY || lamp.y > maxY) continue;
      const g = ctx.createRadialGradient(lamp.x, lamp.y, 2, lamp.x, lamp.y, 58);
      g.addColorStop(0, 'rgba(255, 240, 200, 0.16)');
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(lamp.x, lamp.y, 58, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawProjectiles(ctx: CanvasRenderingContext2D, engine: GameEngine): void {
    for (const pr of engine.projectiles) {
      ctx.save();
      ctx.translate(pr.x, pr.y);
      ctx.rotate(pr.angle);
      if (pr.kind === 'rocket') {
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(-7, -3, 14, 6);
        ctx.fillStyle = '#ff4757';
        ctx.fillRect(4, -3, 4, 6);
      } else if (pr.kind === 'melee') {
        ctx.strokeStyle = '#22e5ff';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, 10, -0.8, 0.8);
        ctx.stroke();
      } else {
        ctx.strokeStyle = pr.color;
        ctx.lineWidth = pr.kind === 'pellet' ? 2.2 : 2.8;
        ctx.beginPath();
        ctx.moveTo(-10, 0);
        ctx.lineTo(6, 0);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawBuildings25D(
    ctx: CanvasRenderingContext2D,
    engine: GameEngine,
    camX: number,
    camY: number,
    minX: number,
    maxX: number,
    minY: number,
    maxY: number
  ): void {
    // Collect visible buildings & sort back-to-front from camera center for crisp 2.5D overlap
    const visible: { b: Building; distSq: number }[] = [];
    for (const b of engine.map.buildings) {
      if (b.x + b.w < minX - 100 || b.x > maxX + 100 || b.y + b.h < minY - 100 || b.y > maxY + 100) {
        continue;
      }
      const cx = b.x + b.w * 0.5;
      const cy = b.y + b.h * 0.5;
      const dx = cx - camX;
      const dy = cy - camY;
      visible.push({ b, distSq: dx * dx + dy * dy });
    }
    visible.sort((a, b) => b.distSq - a.distSq);

    for (const { b } of visible) {
      const bx1 = b.x;
      const by1 = b.y;
      const bx2 = b.x + b.w;
      const by2 = b.y + b.h;

      // Extrude roof corners outward from camera center (authentic GTA2 perspective!)
      const h = b.height;
      const rx1 = bx1 + (bx1 - camX) * h;
      const ry1 = by1 + (by1 - camY) * h;
      const rx2 = bx2 + (bx2 - camX) * h;
      const ry2 = by2 + (by2 - camY) * h;

      // Draw visible side walls facing the camera
      // Left wall visible if camera is to the left of building
      if (camX < bx1) {
        this.drawWallQuad(ctx, bx1, by1, bx1, by2, rx1, ry2, rx1, ry1, b.wallShade, b.neonColor, b.windowSeed + 1);
      }
      // Right wall visible if camera is to the right of building
      if (camX > bx2) {
        this.drawWallQuad(ctx, bx2, by1, bx2, by2, rx2, ry2, rx2, ry1, b.wallColor, b.neonColor, b.windowSeed + 2);
      }
      // Top wall visible if camera is above building
      if (camY < by1) {
        this.drawWallQuad(ctx, bx1, by1, bx2, by1, rx2, ry1, rx1, ry1, b.wallColor, b.neonColor, b.windowSeed + 3);
      }
      // Bottom wall visible if camera is below building
      if (camY > by2) {
        this.drawWallQuad(ctx, bx1, by2, bx2, by2, rx2, ry2, rx1, ry2, b.wallShade, b.neonColor, b.windowSeed + 4);
      }

      // Rooftop slab
      const rw = rx2 - rx1;
      const rh = ry2 - ry1;
      ctx.fillStyle = b.roofColor;
      ctx.fillRect(rx1, ry1, rw, rh);

      // Rooftop recessed inner terrace & neon trim
      ctx.strokeStyle = b.neonColor;
      ctx.lineWidth = 2;
      ctx.globalAlpha = 0.62;
      ctx.strokeRect(rx1 + 3, ry1 + 3, rw - 6, rh - 6);
      ctx.globalAlpha = 1;

      // Inner dark roof bay
      ctx.fillStyle = 'rgba(0, 0, 0, 0.24)';
      ctx.fillRect(rx1 + 10, ry1 + 10, Math.max(0, rw - 20), Math.max(0, rh - 20));

      // Helipad H on tall corporate towers
      if (b.hasHelipad && rw > 95 && rh > 95) {
        const hcx = rx1 + rw * 0.5;
        const hcy = ry1 + rh * 0.5;
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.65)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(hcx, hcy, Math.min(rw, rh) * 0.28, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = 'rgba(250, 204, 21, 0.72)';
        ctx.font = '900 22px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('H', hcx, hcy + 1);
      } else if (b.hasAcUnits && rw > 65 && rh > 65) {
        ctx.fillStyle = '#334155';
        ctx.fillRect(rx1 + 16, ry1 + 16, 20, 14);
        ctx.fillRect(rx1 + 42, ry1 + 16, 16, 14);
      }

      // Glowing Neon Rooftop Sign!
      if (b.neonSign && rw > 110) {
        ctx.save();
        ctx.fillStyle = b.neonColor;
        ctx.font = '900 15px system-ui, -apple-system, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.shadowColor = b.neonColor;
        ctx.shadowBlur = 12;
        ctx.fillText(b.neonSign, rx1 + rw * 0.5, ry1 + rh * 0.5);
        ctx.restore();
      }
    }
  }

  private drawWallQuad(
    ctx: CanvasRenderingContext2D,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    x3: number,
    y3: number,
    x4: number,
    y4: number,
    fill: string,
    neonColor: string,
    seed: number
  ): void {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.lineTo(x3, y3);
    ctx.lineTo(x4, y4);
    ctx.closePath();
    ctx.fill();

    // Subtle illuminated floor bands along the building facade
    ctx.strokeStyle = neonColor;
    ctx.globalAlpha = 0.2;
    ctx.lineWidth = 1.6;
    const floors = 2 + (seed % 2);
    for (let f = 1; f <= floors; f++) {
      const t = f / (floors + 1);
      const ax = x1 + (x4 - x1) * t;
      const ay = y1 + (y4 - y1) * t;
      const bx = x2 + (x3 - x2) * t;
      const by = y2 + (y3 - y2) * t;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x4, y4);
    ctx.moveTo(x2, y2);
    ctx.lineTo(x3, y3);
    ctx.stroke();
  }

  private drawParticles(ctx: CanvasRenderingContext2D, engine: GameEngine): void {
    for (const pt of engine.particles) {
      const progress = 1 - pt.life / pt.maxLife;
      const size = pt.size + (pt.endSize - pt.size) * progress;
      const alpha = pt.alpha * (1 - progress);
      if (alpha <= 0.01) continue;

      ctx.save();
      ctx.globalAlpha = alpha;
      if (pt.kind === 'ring') {
        ctx.strokeStyle = pt.color;
        ctx.lineWidth = 4 * (1 - progress) + 1;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, Math.max(1, size), 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, Math.max(1, size), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private drawCompassArrow(ctx: CanvasRenderingContext2D, engine: GameEngine): void {
    let targetX: number | null = null;
    let targetY: number | null = null;
    let color = '#fde047';

    if (engine.mission && engine.mission.type !== 'frenzy') {
      targetX = engine.mission.targetX;
      targetY = engine.mission.targetY;
      color = GANGS[engine.mission.gang].color;
    } else if (engine.player.wantedLevel >= 2) {
      // Guide player to nearest MAX PAYNT Spray Shop when cops are chasing!
      let bestD = Infinity;
      for (const shop of engine.map.sprayShops) {
        const sx = shop.x + shop.w * 0.5;
        const sy = shop.y + shop.h * 0.5;
        const d = Math.hypot(sx - engine.player.x, sy - engine.player.y);
        if (d < bestD) {
          bestD = d;
          targetX = sx;
          targetY = sy;
          color = '#00f5a0';
        }
      }
    } else if (!engine.mission) {
      // Point gently to nearest ringing payphone
      let bestD = Infinity;
      for (const ph of engine.map.payphones) {
        if (!ph.ringing) continue;
        const d = Math.hypot(ph.x - engine.player.x, ph.y - engine.player.y);
        if (d < bestD) {
          bestD = d;
          targetX = ph.x;
          targetY = ph.y;
          color = GANGS[ph.gang].color;
        }
      }
    }

    if (targetX === null || targetY === null) return;
    const d = Math.hypot(targetX - engine.player.x, targetY - engine.player.y);
    if (d < 95) return;

    const angle = Math.atan2(targetY - engine.player.y, targetX - engine.player.x);
    const orbitR = engine.player.inVehicleId ? 62 : 46;
    const ax = engine.player.x + Math.cos(angle) * orbitR;
    const ay = engine.player.y + Math.sin(angle) * orbitR;

    ctx.save();
    ctx.translate(ax, ay);
    ctx.rotate(angle);
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.moveTo(11, 0);
    ctx.lineTo(-7, -7);
    ctx.lineTo(-3, 0);
    ctx.lineTo(-7, 7);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private drawFloatingTexts(ctx: CanvasRenderingContext2D, engine: GameEngine): void {
    ctx.save();
    ctx.font = '900 15px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    for (const ft of engine.floatingTexts) {
      const alpha = Math.min(1, ft.life / 0.45);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = '#000';
      ctx.fillText(ft.text, ft.x + 1.5, ft.y + 1.5);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
    }
    ctx.restore();
  }

  private renderRadar(engine: GameEngine): void {
    const ctx = this.radarCtx;
    const size = this.radarCanvas.width;
    const half = size * 0.5;
    const scale = 0.055; // world px -> radar px

    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = '#090d17';
    ctx.fillRect(0, 0, size, size);

    ctx.save();
    ctx.translate(half, half);

    const px = engine.player.x;
    const py = engine.player.y;
    const map = engine.map;
    const ts = map.tileSize;

    // Draw road & park grid on minimap
    for (let gy = 0; gy < map.rows; gy++) {
      for (let gx = 0; gx < map.cols; gx++) {
        const tile = map.tiles[gy][gx];
        if (tile === 'building') continue;
        const rx = (gx * ts - px) * scale;
        const ry = (gy * ts - py) * scale;
        const rw = ts * scale + 0.6;
        if (rx + rw < -half || rx > half || ry + rw < -half || ry > half) continue;

        ctx.fillStyle =
          tile === 'road'
            ? '#334155'
            : tile === 'park'
              ? '#0f766e'
              : tile === 'spray'
                ? '#00f5a0'
                : '#1e293b';
        ctx.fillRect(rx, ry, rw, rw);
      }
    }

    const toRadar = (wx: number, wy: number) => ({
      x: Math.max(-half + 5, Math.min(half - 5, (wx - px) * scale)),
      y: Math.max(-half + 5, Math.min(half - 5, (wy - py) * scale))
    });

    // Spray shops (green square)
    for (const shop of map.sprayShops) {
      const pt = toRadar(shop.x + shop.w * 0.5, shop.y + shop.h * 0.5);
      ctx.fillStyle = '#00f5a0';
      ctx.fillRect(pt.x - 3.5, pt.y - 3.5, 7, 7);
    }

    // Ringing Payphones
    if (!engine.mission) {
      for (const ph of map.payphones) {
        if (!ph.ringing) continue;
        const pt = toRadar(ph.x, ph.y);
        ctx.fillStyle = GANGS[ph.gang].color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Police vehicles (flashing red/blue dots)
    const copCol = Math.sin(engine.time * 12) > 0 ? '#ff1744' : '#38bdf8';
    for (const v of engine.vehicles) {
      if (v.exploded || v.aiRole !== 'police') continue;
      const pt = toRadar(v.x, v.y);
      ctx.fillStyle = copCol;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Active mission objective blip (pulsing ring)
    if (engine.mission && engine.mission.type !== 'frenzy') {
      const pt = toRadar(engine.mission.targetX, engine.mission.targetY);
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Player directional chevron in center
    ctx.rotate(engine.player.angle);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(6.5, 0);
    ctx.lineTo(-4.5, -4.2);
    ctx.lineTo(-2.2, 0);
    ctx.lineTo(-4.5, 4.2);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  private roundRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number
  ): void {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }
}
