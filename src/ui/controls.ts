import type { InputState } from '../game/types';

export class InputController {
  private stickZone: HTMLElement;
  private stickBase: HTMLElement;
  private stickKnob: HTMLElement;
  private btnFire: HTMLButtonElement;
  private btnAlt: HTMLButtonElement;
  private btnJack: HTMLButtonElement;
  private btnWeapon: HTMLButtonElement;
  private btnDriveby: HTMLButtonElement;
  private touchLayer: HTMLElement;

  private stickPointerId: number | null = null;
  private stickOriginX = 0;
  private stickOriginY = 0;
  private stickDx = 0;
  private stickDy = 0;
  private readonly stickMaxRadius = 48;

  private touchFire = false;
  private touchAlt = false;
  private touchDriveby = false;
  private queuedJack = false;
  private queuedWeapon = false;

  private keys = new Set<string>();
  private inVehicle = false;
  public steerMode: 'directional' | 'classic' = 'directional';
  public touchMode: 'auto' | 'always' | 'off' = 'auto';

  private onUnlockAudio: () => void;
  private onTogglePause: () => void;
  private onCycleRadio: () => void;
  private onToggleMute: () => void;

  constructor(opts: {
    onUnlockAudio: () => void;
    onTogglePause: () => void;
    onCycleRadio: () => void;
    onToggleMute: () => void;
  }) {
    this.onUnlockAudio = opts.onUnlockAudio;
    this.onTogglePause = opts.onTogglePause;
    this.onCycleRadio = opts.onCycleRadio;
    this.onToggleMute = opts.onToggleMute;

    this.stickZone = document.getElementById('stick-zone')!;
    this.stickBase = document.getElementById('stick-base')!;
    this.stickKnob = document.getElementById('stick-knob')!;
    this.btnFire = document.getElementById('btn-fire') as HTMLButtonElement;
    this.btnAlt = document.getElementById('btn-alt') as HTMLButtonElement;
    this.btnJack = document.getElementById('btn-jack') as HTMLButtonElement;
    this.btnWeapon = document.getElementById('btn-weapon') as HTMLButtonElement;
    this.btnDriveby = document.getElementById('btn-driveby') as HTMLButtonElement;
    this.touchLayer = document.getElementById('touch-layer')!;

    this.bindTouchStick();
    this.bindTouchButtons();
    this.bindKeyboard();
    this.updateTouchVisibility();
  }

  public setVehicleMode(inVehicle: boolean, vehicleNear: boolean): void {
    this.inVehicle = inVehicle;
    const fireLabel = document.getElementById('btn-fire-label')!;
    const fireIcon = document.getElementById('btn-fire-icon')!;
    const altLabel = document.getElementById('btn-alt-label')!;
    const altIcon = document.getElementById('btn-alt-icon')!;
    const jackLabel = document.getElementById('btn-jack-label')!;

    if (inVehicle) {
      fireLabel.textContent = 'GAS';
      fireIcon.textContent = '▲';
      this.btnFire.classList.add('mode-gas');
      altLabel.textContent = 'DRIFT';
      altIcon.textContent = '↺';
      this.btnAlt.classList.add('mode-drift');
      jackLabel.textContent = 'EXIT';
      this.btnJack.classList.remove('highlight-near');
      this.btnDriveby.classList.remove('hidden');
    } else {
      fireLabel.textContent = 'FIRE';
      fireIcon.textContent = '◎';
      this.btnFire.classList.remove('mode-gas');
      altLabel.textContent = 'SPRINT';
      altIcon.textContent = '⚡';
      this.btnAlt.classList.remove('mode-drift');
      jackLabel.textContent = vehicleNear ? 'JACK' : 'CAR';
      this.btnJack.classList.toggle('highlight-near', vehicleNear);
      this.btnDriveby.classList.add('hidden');
      this.touchDriveby = false;
    }
  }

  public updateTouchVisibility(): void {
    const isCoarse =
      window.matchMedia('(pointer: coarse)').matches ||
      'ontouchstart' in window ||
      navigator.maxTouchPoints > 0;
    const show =
      this.touchMode === 'always' || (this.touchMode === 'auto' && isCoarse);
    this.touchLayer.classList.toggle('touch-hidden', !show);
  }

  private bindTouchStick(): void {
    const resetStick = () => {
      this.stickPointerId = null;
      this.stickDx = 0;
      this.stickDy = 0;
      this.stickBase.classList.remove('active');
      this.stickBase.style.transform = '';
      this.stickKnob.style.transform = 'translate3d(0px, 0px, 0px)';
    };

    this.stickZone.addEventListener('pointerdown', (e) => {
      if (this.stickPointerId !== null) return;
      e.preventDefault();
      this.onUnlockAudio();
      this.stickPointerId = e.pointerId;
      this.stickZone.setPointerCapture(e.pointerId);

      const zoneRect = this.stickZone.getBoundingClientRect();
      // Anchor dynamic joystick right where the user's thumb landed (clamped inside zone)
      const relX = Math.max(54, Math.min(zoneRect.width - 54, e.clientX - zoneRect.left));
      const relY = Math.max(54, Math.min(zoneRect.height - 54, e.clientY - zoneRect.top));
      this.stickOriginX = zoneRect.left + relX;
      this.stickOriginY = zoneRect.top + relY;

      const defaultCenterX = zoneRect.left + 76;
      const defaultCenterY = zoneRect.bottom - 76;
      const shiftX = this.stickOriginX - defaultCenterX;
      const shiftY = this.stickOriginY - defaultCenterY;
      this.stickBase.style.transform = `translate3d(${shiftX}px, ${shiftY}px, 0px)`;
      this.stickBase.classList.add('active');
      this.updateStickPos(e.clientX, e.clientY);
    });

    this.stickZone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.stickPointerId) return;
      e.preventDefault();
      this.updateStickPos(e.clientX, e.clientY);
    });

    this.stickZone.addEventListener('pointerup', (e) => {
      if (e.pointerId === this.stickPointerId) resetStick();
    });
    this.stickZone.addEventListener('pointercancel', (e) => {
      if (e.pointerId === this.stickPointerId) resetStick();
    });
  }

  private updateStickPos(clientX: number, clientY: number): void {
    let dx = clientX - this.stickOriginX;
    let dy = clientY - this.stickOriginY;
    const d = Math.hypot(dx, dy);
    if (d > this.stickMaxRadius) {
      dx = (dx / d) * this.stickMaxRadius;
      dy = (dy / d) * this.stickMaxRadius;
    }
    this.stickDx = dx / this.stickMaxRadius;
    this.stickDy = dy / this.stickMaxRadius;
    this.stickKnob.style.transform = `translate3d(${dx}px, ${dy}px, 0px)`;
  }

  private bindTouchButtons(): void {
    const bindHold = (
      btn: HTMLButtonElement,
      onChange: (pressed: boolean) => void
    ) => {
      let activeId: number | null = null;
      const release = () => {
        activeId = null;
        btn.classList.remove('pressed');
        onChange(false);
      };
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.onUnlockAudio();
        activeId = e.pointerId;
        btn.setPointerCapture(e.pointerId);
        btn.classList.add('pressed');
        onChange(true);
      });
      btn.addEventListener('pointerup', (e) => {
        if (e.pointerId === activeId) release();
      });
      btn.addEventListener('pointercancel', (e) => {
        if (e.pointerId === activeId) release();
      });
    };

    bindHold(this.btnFire, (p) => {
      this.touchFire = p;
    });
    bindHold(this.btnAlt, (p) => {
      this.touchAlt = p;
    });
    bindHold(this.btnDriveby, (p) => {
      this.touchDriveby = p;
    });

    const bindTap = (btn: HTMLButtonElement, onTap: () => void) => {
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.onUnlockAudio();
        btn.classList.add('pressed');
        onTap();
      });
      const clear = () => btn.classList.remove('pressed');
      btn.addEventListener('pointerup', clear);
      btn.addEventListener('pointercancel', clear);
    };

    bindTap(this.btnJack, () => {
      this.queuedJack = true;
    });
    bindTap(this.btnWeapon, () => {
      this.queuedWeapon = true;
    });
  }

  private bindKeyboard(): void {
    window.addEventListener('keydown', (e) => {
      this.onUnlockAudio();
      const code = e.code;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
        e.preventDefault();
      }
      if (!e.repeat) {
        if (code === 'KeyF' || code === 'KeyE') this.queuedJack = true;
        if (code === 'KeyQ' || code === 'Tab') {
          e.preventDefault();
          this.queuedWeapon = true;
        }
        if (code === 'KeyP' || code === 'Escape') this.onTogglePause();
        if (code === 'KeyR') this.onCycleRadio();
        if (code === 'KeyM') this.onToggleMute();
      }
      this.keys.add(code);
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
      this.touchFire = false;
      this.touchAlt = false;
      this.touchDriveby = false;
    });
  }

  public sample(): InputState {
    let kx = 0;
    let ky = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) kx -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) kx += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) ky -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) ky += 1;

    const kMag = Math.hypot(kx, ky);
    if (kMag > 1) {
      kx /= kMag;
      ky /= kMag;
    }

    const sMag = Math.hypot(this.stickDx, this.stickDy);
    const useStick = sMag > 0.06;
    const moveX = useStick ? this.stickDx : kx;
    const moveY = useStick ? this.stickDy : ky;
    const stickMag = Math.min(1, useStick ? sMag : kMag);

    const keySpace = this.keys.has('Space');
    const keyShift = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const keyShootAlt = this.keys.has('KeyK') || this.keys.has('KeyX') || this.keys.has('KeyJ');

    // On foot: Space/J/K fires, Shift sprints.
    // In car: Shift/GAS boosts, Space drifts/brakes, J/K/X shoots drive-by!
    const fire = this.inVehicle
      ? this.touchFire || keyShift
      : this.touchFire || keySpace || keyShootAlt;
    const alt = this.inVehicle ? this.touchAlt || keySpace : this.touchAlt || keyShift;
    const driveBy = this.touchDriveby || (this.inVehicle && keyShootAlt);

    const state: InputState = {
      moveX,
      moveY,
      stickMag,
      fire,
      alt,
      driveBy,
      jackPressed: this.queuedJack,
      weaponNextPressed: this.queuedWeapon,
      steerMode: this.steerMode
    };

    this.queuedJack = false;
    this.queuedWeapon = false;
    return state;
  }
}
