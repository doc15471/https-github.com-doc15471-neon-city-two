import './styles.css';
import { RADIO_STATIONS } from './game/constants';
import { GameEngine } from './game/engine';
import { GameRenderer } from './game/renderer';
import type { HudSnapshot } from './game/types';
import { InputController } from './ui/controls';

function isStandaloneMode(): boolean {
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    Boolean(nav.standalone) ||
    window.matchMedia('(display-mode: standalone)').matches
  );
}

// Register PWA Service Worker for instant offline iPhone Home Screen launch
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

const gameCanvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const radarCanvas = document.getElementById('radar-canvas') as HTMLCanvasElement;

const engine = new GameEngine();
const renderer = new GameRenderer(gameCanvas, radarCanvas);

// DOM elements
const hudEl = document.getElementById('hud')!;
const titleScreen = document.getElementById('title-screen')!;
const installModal = document.getElementById('install-modal')!;
const pauseModal = document.getElementById('pause-modal')!;
const gameoverModal = document.getElementById('gameover-modal')!;

const districtLabel = document.getElementById('district-label')!;
const hudCash = document.getElementById('hud-cash')!;
const hudMult = document.getElementById('hud-mult')!;
const hudHp = document.getElementById('hud-hp')!;
const hudHpText = document.getElementById('hud-hp-text')!;
const hudArmor = document.getElementById('hud-armor')!;
const hudArmorText = document.getElementById('hud-armor-text')!;
const hudWeaponName = document.getElementById('hud-weapon-name')!;
const hudWeaponAmmo = document.getElementById('hud-weapon-ammo')!;
const hudRadioLabel = document.getElementById('hud-radio-label')!;
const wantedStars = Array.from(document.querySelectorAll('#wanted-row .star'));

const respectYak = document.getElementById('respect-yakuza')!;
const respectZai = document.getElementById('respect-zaibatsu')!;
const respectLoo = document.getElementById('respect-loonies')!;

const missionPill = document.getElementById('mission-pill')!;
const missionTitle = document.getElementById('mission-title')!;
const missionDesc = document.getElementById('mission-desc')!;
const missionProgress = document.getElementById('mission-progress')!;
const missionTimer = document.getElementById('mission-timer')!;
const vehiclePill = document.getElementById('vehicle-pill')!;
const vehicleNameEl = document.getElementById('vehicle-name')!;
const vehicleSpeedEl = document.getElementById('vehicle-speed')!;

const bannerWrap = document.getElementById('banner-wrap')!;
const bannerTitle = document.getElementById('banner-title')!;
const bannerSub = document.getElementById('banner-sub')!;
const contextPrompt = document.getElementById('context-prompt')!;

const statBestCash = document.getElementById('stat-best-cash')!;
const statJobs = document.getElementById('stat-jobs')!;
const statMode = document.getElementById('stat-mode')!;
const standaloneStatus = document.getElementById('standalone-status')!;

const btnToggleMute = document.getElementById('btn-toggle-mute')!;
const btnPauseRadio = document.getElementById('btn-pause-radio')!;
const btnToggleSteer = document.getElementById('btn-toggle-steer')!;
const btnToggleTouch = document.getElementById('btn-toggle-touch')!;

const gameoverTitle = document.getElementById('gameover-title')!;
const gameoverSub = document.getElementById('gameover-sub')!;
const goCash = document.getElementById('go-cash')!;
const goJobs = document.getElementById('go-jobs')!;
const goBest = document.getElementById('go-best')!;

let gameoverShown = false;

const input = new InputController({
  onUnlockAudio: () => engine.audio.unlock(),
  onTogglePause: () => {
    if (!engine.started || engine.player.dead || engine.player.busted) return;
    setPaused(!engine.paused);
  },
  onCycleRadio: () => {
    engine.audio.unlock();
    const idx = engine.audio.cycleRadio();
    engine.save.radioIndex = idx;
    engine.persistSave();
    syncSettingsUI();
    engine.showBanner(RADIO_STATIONS[idx].name, 'TUNING CAR RADIO', '#22e5ff', 1.2);
  },
  onToggleMute: () => {
    engine.audio.setMuted(!engine.audio.muted);
    engine.save.muted = engine.audio.muted;
    engine.persistSave();
    syncSettingsUI();
  }
});

input.steerMode = engine.save.steerMode;
input.touchMode = engine.save.touchMode;
input.updateTouchVisibility();

function syncCareerTitleUI(): void {
  statBestCash.textContent = `$${engine.save.bestCash.toLocaleString()}`;
  statJobs.textContent = String(engine.save.totalJobs);
  const standalone = isStandaloneMode();
  statMode.textContent = standalone ? 'APP MODE' : 'SAFARI';
  standaloneStatus.classList.toggle('hidden', !standalone);
}

function syncSettingsUI(): void {
  const st = RADIO_STATIONS[engine.audio.radioIndex];
  hudRadioLabel.textContent = st.short;
  btnPauseRadio.textContent = st.name;
  btnToggleMute.textContent = engine.audio.muted ? 'MUTED' : 'ON';
  btnToggleSteer.textContent =
    input.steerMode === 'directional' ? 'DIRECTIONAL' : 'CLASSIC';
  btnToggleTouch.textContent = input.touchMode.toUpperCase();
}

function setPaused(p: boolean): void {
  engine.paused = p;
  if (p) {
    const body = document.getElementById('pause-modal-body');
    if (body) body.scrollTop = 0;
  }
  pauseModal.classList.toggle('hidden', !p);
  syncSettingsUI();
}

// Button handlers
document.getElementById('btn-play')!.addEventListener('click', () => {
  engine.audio.unlock();
  engine.started = true;
  titleScreen.classList.add('hidden');
  hudEl.classList.remove('hidden');
  hudEl.setAttribute('aria-hidden', 'false');
  engine.showBanner(
    'RESPECT IS EVERYTHING',
    'Hijack a Miara GT or answer a glowing payphone!',
    '#22e5ff',
    3.0
  );
});

const openInstallGuide = () => {
  syncCareerTitleUI();
  const body = document.getElementById('install-modal-body');
  if (body) body.scrollTop = 0;
  installModal.classList.remove('hidden');
};
const closeInstallGuide = () => {
  installModal.classList.add('hidden');
};

document.getElementById('btn-install-guide')!.addEventListener('click', openInstallGuide);
document.getElementById('btn-pause-install')!.addEventListener('click', () => {
  pauseModal.classList.add('hidden');
  openInstallGuide();
});
document.getElementById('btn-close-install')!.addEventListener('click', closeInstallGuide);
document.getElementById('btn-install-done')!.addEventListener('click', closeInstallGuide);

document.getElementById('hud-weapon-btn')!.addEventListener('click', () => {
  engine.audio.unlock();
  engine.cycleWeapon();
});

document.getElementById('hud-radio-btn')!.addEventListener('click', () => {
  engine.audio.unlock();
  const idx = engine.audio.cycleRadio();
  engine.save.radioIndex = idx;
  engine.persistSave();
  syncSettingsUI();
  engine.showBanner(RADIO_STATIONS[idx].name, 'CAR RADIO TUNED', '#22e5ff', 1.2);
});

document.getElementById('hud-pause-btn')!.addEventListener('click', () => {
  setPaused(true);
});

document.getElementById('btn-resume')!.addEventListener('click', () => setPaused(false));
document.getElementById('btn-pause-resume')!.addEventListener('click', () => setPaused(false));

document.getElementById('btn-pause-restart')!.addEventListener('click', () => {
  engine.resetWorld(true);
  gameoverShown = false;
  gameoverModal.classList.add('hidden');
  setPaused(false);
});

btnToggleMute.addEventListener('click', () => {
  engine.audio.unlock();
  engine.audio.setMuted(!engine.audio.muted);
  engine.save.muted = engine.audio.muted;
  engine.persistSave();
  syncSettingsUI();
});

btnPauseRadio.addEventListener('click', () => {
  engine.audio.unlock();
  const idx = engine.audio.cycleRadio();
  engine.save.radioIndex = idx;
  engine.persistSave();
  syncSettingsUI();
});

btnToggleSteer.addEventListener('click', () => {
  input.steerMode = input.steerMode === 'directional' ? 'classic' : 'directional';
  engine.save.steerMode = input.steerMode;
  engine.persistSave();
  syncSettingsUI();
});

btnToggleTouch.addEventListener('click', () => {
  const order: ('auto' | 'always' | 'off')[] = ['auto', 'always', 'off'];
  const next = order[(order.indexOf(input.touchMode) + 1) % order.length];
  input.touchMode = next;
  engine.save.touchMode = next;
  engine.persistSave();
  input.updateTouchVisibility();
  syncSettingsUI();
});

document.getElementById('btn-respawn')!.addEventListener('click', () => {
  engine.audio.unlock();
  engine.resetWorld(false);
  gameoverShown = false;
  gameoverModal.classList.add('hidden');
  engine.showBanner('BACK ON THE STREETS', 'Stay sharp — ACPD is watching.', '#22e5ff', 2.2);
});

// Resize & Orientation change handling (iPhone 17 Pro Max portrait <-> landscape)
const handleResize = () => {
  renderer.resize();
  input.updateTouchVisibility();
};
window.addEventListener('resize', handleResize);
window.addEventListener('orientationchange', () => setTimeout(handleResize, 120));

function updateHud(snap: HudSnapshot): void {
  districtLabel.textContent = snap.districtName;
  hudCash.textContent = `$${String(snap.cash).padStart(7, '0')}`;
  hudMult.textContent = `x${snap.multiplier}`;

  const hpPct = Math.max(0, Math.min(100, (snap.hp / snap.maxHp) * 100));
  const arPct = Math.max(0, Math.min(100, (snap.armor / snap.maxArmor) * 100));
  hudHp.style.width = `${hpPct}%`;
  hudHpText.textContent = String(snap.hp);
  hudArmor.style.width = `${arPct}%`;
  hudArmorText.textContent = String(snap.armor);

  hudWeaponName.textContent = snap.weaponName;
  hudWeaponAmmo.textContent = snap.ammoText;

  wantedStars.forEach((el, idx) => {
    el.classList.toggle('active', idx < snap.wantedLevel);
  });

  // Respect meters (-100..100 mapped to 0%..100%)
  respectYak.style.width = `${(snap.respect.yakuza + 100) * 0.5}%`;
  respectZai.style.width = `${(snap.respect.zaibatsu + 100) * 0.5}%`;
  respectLoo.style.width = `${(snap.respect.loonies + 100) * 0.5}%`;

  // Mission status pill
  if (snap.mission) {
    missionPill.classList.remove('hidden');
    missionTitle.textContent = snap.mission.title;
    missionDesc.textContent = snap.mission.desc;
    missionProgress.textContent = `${snap.mission.progress}/${snap.mission.goal}`;
    const sec = Math.max(0, Math.ceil(snap.mission.timeLeft));
    const mm = String(Math.floor(sec / 60)).padStart(2, '0');
    const ss = String(sec % 60).padStart(2, '0');
    missionTimer.textContent = `${mm}:${ss}`;
  } else {
    missionPill.classList.add('hidden');
  }

  // Vehicle Speedometer pill
  if (snap.inVehicle) {
    vehiclePill.classList.remove('hidden');
    vehicleNameEl.textContent = snap.vehicleName;
    vehicleSpeedEl.textContent = `${snap.vehicleSpeedMph} MPH`;
  } else {
    vehiclePill.classList.add('hidden');
  }

  // Center GTA2 Arcade Banner
  if (snap.banner) {
    bannerWrap.classList.add('visible');
    bannerTitle.textContent = snap.banner.title;
    bannerTitle.style.color = snap.banner.color;
    bannerSub.textContent = snap.banner.sub;
  } else {
    bannerWrap.classList.remove('visible');
  }

  // Context prompt
  if (snap.contextPrompt) {
    contextPrompt.classList.remove('hidden');
    contextPrompt.textContent = snap.contextPrompt;
  } else {
    contextPrompt.classList.add('hidden');
  }

  // Morph touch controls for On-Foot vs Driving
  input.setVehicleMode(snap.inVehicle, snap.vehicleNear);

  // Wasted / Busted overlay
  if ((snap.dead || snap.busted) && !gameoverShown) {
    gameoverShown = true;
    gameoverTitle.textContent = snap.busted ? 'BUSTED' : 'WASTED';
    gameoverTitle.classList.toggle('busted', snap.busted);
    gameoverSub.textContent = snap.busted
      ? 'ACPD booked you downtown. Bail cost 15% of your cash.'
      : 'Anywhere General patched you up. Hospital took 15% of your cash.';
    goCash.textContent = `$${snap.cash.toLocaleString()}`;
    goJobs.textContent = String(snap.jobsDone);
    goBest.textContent = `$${snap.bestCash.toLocaleString()}`;
    setTimeout(() => {
      if (engine.player.dead || engine.player.busted) {
        gameoverModal.classList.remove('hidden');
      }
    }, 1100);
  }
}

syncCareerTitleUI();
syncSettingsUI();

// Main 60/120fps Animation Loop (also renders a live glowing city behind the Title Screen!)
let lastTs = performance.now();
function loop(ts: number): void {
  const dt = Math.min((ts - lastTs) / 1000, 0.05);
  lastTs = ts;

  if (engine.started) {
    const state = input.sample();
    engine.update(dt, state);
    updateHud(engine.getHudSnapshot());
  } else {
    // Gentle atmospheric camera pan across Neon Central behind the title card
    engine.time += dt;
    engine.camX = engine.map.spawnPoint.x + Math.cos(engine.time * 0.22) * 260;
    engine.camY = engine.map.spawnPoint.y + Math.sin(engine.time * 0.18) * 220;
    engine.camZoom = 0.88;
  }

  renderer.render(engine);
  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);
