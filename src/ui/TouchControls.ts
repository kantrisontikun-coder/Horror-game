import type { InputState, WeaponType } from '../core/Types';

/**
 * Unified Mobile-First Multi-Touch + Desktop (PointerLock + Keyboard) Input Manager.
 * Isolates pointerIds so left floating analog joystick, right drag look, and action buttons
 * work simultaneously without interference.
 */
export class TouchControls {
  private readonly canvas: HTMLCanvasElement;
  private readonly onFirstGesture: () => void;

  // Touch state
  private joyPointerId: number | null = null;
  private joyOriginX = 0;
  private joyOriginY = 0;
  private joyVecX = 0;
  private joyVecY = 0;
  private readonly joyMaxRadius = 54;

  private lookPointerId: number | null = null;
  private lastLookX = 0;
  private lastLookY = 0;

  private lookAccumX = 0;
  private lookAccumY = 0;

  // Touch button states
  private touchAdsToggled = false;
  private touchFireHeld = false;
  private touchHealHeld = false;

  // Desktop keyboard & mouse state
  private readonly keys = new Set<string>();
  private mouseFireHeld = false;
  private mouseAdsHeld = false;
  private gameplayActive = false;

  // One-frame edge-triggered actions
  private firePressed = false;
  private crouchToggle = false;
  private reloadPressed = false;
  private weaponSwapPressed = false;
  private selectWeapon?: WeaponType;
  private gadgetUsePressed = false;
  private gadgetSwapPressed = false;
  private interactPressed = false;
  private cameraTogglePressed = false;

  // DOM Elements
  private readonly leftZone: HTMLElement;
  private readonly rightZone: HTMLElement;
  private readonly joyBase: HTMLElement;
  private readonly joyKnob: HTMLElement;
  private readonly btnAds: HTMLButtonElement;
  private readonly btnCrouch: HTMLButtonElement;

  constructor(canvas: HTMLCanvasElement, onFirstGesture: () => void) {
    this.canvas = canvas;
    this.onFirstGesture = onFirstGesture;

    this.leftZone = document.getElementById('touch-left-zone')!;
    this.rightZone = document.getElementById('touch-right-zone')!;
    this.joyBase = document.getElementById('joystick-base')!;
    this.joyKnob = document.getElementById('joystick-knob')!;
    this.btnAds = document.getElementById('btn-ads') as HTMLButtonElement;
    this.btnCrouch = document.getElementById('btn-crouch') as HTMLButtonElement;

    this.bindTouchZones();
    this.bindActionButtons();
    this.bindDesktopControls();
  }

  public setGameplayActive(active: boolean): void {
    this.gameplayActive = active;
    if (!active) {
      this.touchFireHeld = false;
      this.touchHealHeld = false;
      this.mouseFireHeld = false;
      this.mouseAdsHeld = false;
      this.joyPointerId = null;
      this.lookPointerId = null;
      this.joyVecX = 0;
      this.joyVecY = 0;
      this.joyBase.classList.add('hidden');
      if (document.pointerLockElement === this.canvas) {
        document.exitPointerLock?.();
      }
    }
  }

  public setCrouchVisual(crouched: boolean): void {
    this.btnCrouch.classList.toggle('active', crouched);
  }

  public resetToggles(): void {
    this.touchAdsToggled = false;
    this.btnAds.classList.remove('active');
    this.btnCrouch.classList.remove('active');
  }

  private bindTouchZones(): void {
    // Left half: Floating virtual analog joystick
    this.leftZone.addEventListener(
      'pointerdown',
      (e) => {
        if (!this.gameplayActive) return;
        this.onFirstGesture();
        if (this.joyPointerId !== null) return;
        e.preventDefault();
        this.joyPointerId = e.pointerId;
        this.leftZone.setPointerCapture(e.pointerId);
        this.joyOriginX = e.clientX;
        this.joyOriginY = e.clientY;
        this.joyVecX = 0;
        this.joyVecY = 0;

        this.joyBase.style.left = `${e.clientX}px`;
        this.joyBase.style.top = `${e.clientY}px`;
        this.joyKnob.style.transform = 'translate(-50%, -50%)';
        this.joyBase.classList.remove('hidden');
      },
      { passive: false }
    );

    this.leftZone.addEventListener(
      'pointermove',
      (e) => {
        if (e.pointerId !== this.joyPointerId) return;
        e.preventDefault();
        const dx = e.clientX - this.joyOriginX;
        const dy = e.clientY - this.joyOriginY;
        const dist = Math.hypot(dx, dy);
        const clamped = Math.min(dist, this.joyMaxRadius);
        const ang = Math.atan2(dy, dx);
        const kx = Math.cos(ang) * clamped;
        const ky = Math.sin(ang) * clamped;

        this.joyKnob.style.transform = `translate(calc(-50% + ${kx}px), calc(-50% + ${ky}px))`;
        this.joyVecX = kx / this.joyMaxRadius;
        this.joyVecY = -ky / this.joyMaxRadius; // Up is +forward
      },
      { passive: false }
    );

    const endJoy = (e: PointerEvent) => {
      if (e.pointerId !== this.joyPointerId) return;
      this.joyPointerId = null;
      this.joyVecX = 0;
      this.joyVecY = 0;
      this.joyBase.classList.add('hidden');
    };
    this.leftZone.addEventListener('pointerup', endJoy);
    this.leftZone.addEventListener('pointercancel', endJoy);

    // Right half: Smooth touch-drag look/aim (and click-to-PointerLock on desktop mouse)
    this.rightZone.addEventListener(
      'pointerdown',
      (e) => {
        if (!this.gameplayActive) return;
        this.onFirstGesture();
        if (e.pointerType === 'mouse') {
          if (e.button === 0) {
            if (document.pointerLockElement !== this.canvas) {
              this.canvas.requestPointerLock?.();
            } else {
              this.mouseFireHeld = true;
              this.firePressed = true;
            }
          } else if (e.button === 2) {
            this.mouseAdsHeld = true;
          }
          return;
        }

        if (this.lookPointerId !== null) return;
        e.preventDefault();
        this.lookPointerId = e.pointerId;
        this.rightZone.setPointerCapture(e.pointerId);
        this.lastLookX = e.clientX;
        this.lastLookY = e.clientY;
      },
      { passive: false }
    );

    this.rightZone.addEventListener(
      'pointermove',
      (e) => {
        if (e.pointerId !== this.lookPointerId) return;
        e.preventDefault();
        const dx = e.clientX - this.lastLookX;
        const dy = e.clientY - this.lastLookY;
        this.lastLookX = e.clientX;
        this.lastLookY = e.clientY;

        this.lookAccumX += dx * 0.0052;
        this.lookAccumY += dy * 0.0044;
      },
      { passive: false }
    );

    const endLook = (e: PointerEvent) => {
      if (e.pointerId !== this.lookPointerId) return;
      this.lookPointerId = null;
    };
    this.rightZone.addEventListener('pointerup', endLook);
    this.rightZone.addEventListener('pointercancel', endLook);
  }

  private bindActionButtons(): void {
    const bindTap = (id: string, cb: () => void) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener(
        'pointerdown',
        (e) => {
          e.stopPropagation();
          e.preventDefault();
          this.onFirstGesture();
          if (!this.gameplayActive) return;
          cb();
        },
        { passive: false }
      );
    };

    // FIRE button (supports drag-aim while holding or crisp tap)
    const btnFire = document.getElementById('btn-fire');
    if (btnFire) {
      btnFire.addEventListener(
        'pointerdown',
        (e) => {
          e.stopPropagation();
          e.preventDefault();
          this.onFirstGesture();
          if (!this.gameplayActive) return;
          this.touchFireHeld = true;
          this.firePressed = true;
          btnFire.classList.add('active');
        },
        { passive: false }
      );
      const endFire = () => {
        this.touchFireHeld = false;
        btnFire.classList.remove('active');
      };
      btnFire.addEventListener('pointerup', endFire);
      btnFire.addEventListener('pointercancel', endFire);
      btnFire.addEventListener('pointerleave', endFire);
    }

    // ADS button (tap toggle on mobile so thumb can immediately aim & fire!)
    bindTap('btn-ads', () => {
      this.touchAdsToggled = !this.touchAdsToggled;
      this.btnAds.classList.toggle('active', this.touchAdsToggled);
    });

    // HEAL button (real-time HOLD for 2.5s)
    const btnHeal = document.getElementById('btn-heal');
    if (btnHeal) {
      btnHeal.addEventListener(
        'pointerdown',
        (e) => {
          e.stopPropagation();
          e.preventDefault();
          this.onFirstGesture();
          if (!this.gameplayActive) return;
          this.touchHealHeld = true;
          btnHeal.classList.add('active');
        },
        { passive: false }
      );
      const endHeal = () => {
        this.touchHealHeld = false;
        btnHeal.classList.remove('active');
      };
      btnHeal.addEventListener('pointerup', endHeal);
      btnHeal.addEventListener('pointercancel', endHeal);
      btnHeal.addEventListener('pointerleave', endHeal);
    }

    bindTap('btn-reload', () => {
      this.reloadPressed = true;
    });
    bindTap('btn-weapon', () => {
      this.weaponSwapPressed = true;
    });
    bindTap('btn-gadget', () => {
      this.gadgetUsePressed = true;
    });
    bindTap('btn-gadget-swap', () => {
      this.gadgetSwapPressed = true;
    });
    bindTap('btn-crouch', () => {
      this.crouchToggle = true;
    });
    bindTap('btn-interact', () => {
      this.interactPressed = true;
    });
    bindTap('btn-cam-toggle', () => {
      this.cameraTogglePressed = true;
    });
  }

  private bindDesktopControls(): void {
    window.addEventListener('contextmenu', (e) => e.preventDefault());

    window.addEventListener('keydown', (e) => {
      this.onFirstGesture();
      if (!this.gameplayActive) return;
      const code = e.code;
      if (!this.keys.has(code)) {
        if (code === 'KeyC') this.crouchToggle = true;
        if (code === 'KeyR') this.reloadPressed = true;
        if (code === 'Digit1') this.selectWeapon = 'pistol';
        if (code === 'Digit2') this.selectWeapon = 'shotgun';
        if (code === 'KeyQ') this.gadgetSwapPressed = true;
        if (code === 'KeyG') this.gadgetUsePressed = true;
        if (code === 'KeyE') this.interactPressed = true;
        if (code === 'KeyV') this.cameraTogglePressed = true;
      }
      this.keys.add(code);
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
      this.mouseFireHeld = false;
      this.mouseAdsHeld = false;
      this.touchFireHeld = false;
      this.touchHealHeld = false;
    });

    window.addEventListener('mousedown', (e) => {
      if (!this.gameplayActive) return;
      if (document.pointerLockElement !== this.canvas) return;
      this.onFirstGesture();
      if (e.button === 0) {
        this.mouseFireHeld = true;
        this.firePressed = true;
      } else if (e.button === 2) {
        this.mouseAdsHeld = true;
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseFireHeld = false;
      if (e.button === 2) this.mouseAdsHeld = false;
    });

    window.addEventListener('mousemove', (e) => {
      if (!this.gameplayActive) return;
      if (document.pointerLockElement !== this.canvas) return;
      this.lookAccumX += e.movementX * 0.0022;
      this.lookAccumY += e.movementY * 0.002;
    });
  }

  public sampleAndConsume(): InputState {
    let moveX = this.joyVecX;
    let moveY = this.joyVecY;

    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) moveX -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) moveX += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) moveY += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) moveY -= 1;

    const len = Math.hypot(moveX, moveY);
    if (len > 1) {
      moveX /= len;
      moveY /= len;
    }

    // Mobile full-forward joystick (>85%) triggers sprint automatically; desktop uses Shift
    const joySprint = this.joyVecY > 0.85 && Math.hypot(this.joyVecX, this.joyVecY) > 0.88;
    const sprint = joySprint || this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');

    const state: InputState = {
      moveX,
      moveY,
      lookDeltaX: this.lookAccumX,
      lookDeltaY: this.lookAccumY,
      sprint,
      crouchToggle: this.crouchToggle,
      fireHeld: this.touchFireHeld || this.mouseFireHeld,
      firePressed: this.firePressed,
      adsHeld: this.touchAdsToggled || this.mouseAdsHeld,
      reloadPressed: this.reloadPressed,
      weaponSwapPressed: this.weaponSwapPressed,
      selectWeapon: this.selectWeapon,
      gadgetUsePressed: this.gadgetUsePressed,
      gadgetSwapPressed: this.gadgetSwapPressed,
      healHeld: this.touchHealHeld || this.keys.has('KeyH'),
      interactPressed: this.interactPressed,
      cameraTogglePressed: this.cameraTogglePressed,
    };

    // Reset edge-triggered values
    this.lookAccumX = 0;
    this.lookAccumY = 0;
    this.firePressed = false;
    this.crouchToggle = false;
    this.reloadPressed = false;
    this.weaponSwapPressed = false;
    this.selectWeapon = undefined;
    this.gadgetUsePressed = false;
    this.gadgetSwapPressed = false;
    this.interactPressed = false;
    this.cameraTogglePressed = false;

    return state;
  }
}
