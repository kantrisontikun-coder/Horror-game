import { Vector3, Matrix } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { Camera } from '@babylonjs/core/Cameras/camera';
import type {
  CameraMode,
  GameStats,
  GadgetType,
  ObjectiveMarkerData,
  TraumaState,
} from '../core/Types';

export interface HUDUpdateSnapshot {
  bloodVolume: number;
  trauma: TraumaState;
  bandages: number;
  fusesCollected: number;
  weaponName: string;
  mag: number;
  reserve: number;
  isReloading: boolean;
  gadgetLabel: string;
  selectedGadget: GadgetType;
  cameraMode: CameraMode;
  adsFactor: number;
  isHealing: boolean;
  healProgress: number;
  healLabel: string;
  interactLabel: string | null;
  trueFormActive: boolean;
}

export class HUDController {
  private readonly titleOverlay = document.getElementById('title-overlay')!;
  private readonly clipboardOverlay = document.getElementById('clipboard-overlay')!;
  private readonly deathOverlay = document.getElementById('death-overlay')!;
  private readonly victoryOverlay = document.getElementById('victory-overlay')!;
  private readonly rotateOverlay = document.getElementById('rotate-overlay')!;
  private readonly hudRoot = document.getElementById('hud')!;

  private readonly bloodPctEl = document.getElementById('hud-blood-pct')!;
  private readonly bloodBarEl = document.getElementById('hud-blood-bar')!;
  private readonly badgeBleed = document.getElementById('badge-bleed')!;
  private readonly badgeLeg = document.getElementById('badge-leg')!;
  private readonly badgeArm = document.getElementById('badge-arm')!;
  private readonly objectiveEl = document.getElementById('hud-objective')!;

  private readonly weaponNameEl = document.getElementById('hud-weapon-name')!;
  private readonly ammoMagEl = document.getElementById('hud-ammo-mag')!;
  private readonly ammoResEl = document.getElementById('hud-ammo-res')!;
  private readonly gadgetLabelEl = document.getElementById('hud-gadget-label')!;
  private readonly bandageLabelEl = document.getElementById('hud-bandage-label')!;
  private readonly btnCamToggle = document.getElementById('btn-cam-toggle')!;
  private readonly btnGadget = document.getElementById('btn-gadget')!;

  private readonly interactPrompt = document.getElementById('interact-prompt')!;
  private readonly interactText = document.getElementById('interact-text')!;
  private readonly btnInteract = document.getElementById('btn-interact')!;

  private readonly healBox = document.getElementById('heal-progress')!;
  private readonly healLabelEl = document.getElementById('heal-label')!;
  private readonly healFillEl = document.getElementById('heal-bar-fill')!;

  private readonly crosshair = document.getElementById('crosshair')!;
  private readonly hitMarker = document.getElementById('hit-marker')!;
  private readonly vignetteBlood = document.getElementById('vignette-blood')!;
  private readonly vignetteDamage = document.getElementById('vignette-damage')!;
  private readonly vignetteTrueForm = document.getElementById('vignette-trueform')!;

  private readonly alertBanner = document.getElementById('alert-banner')!;
  private readonly subtitleBox = document.getElementById('subtitle-box')!;
  private readonly subtitleText = document.getElementById('subtitle-text')!;
  private readonly markersContainer = document.getElementById('objective-markers')!;

  private readonly deathReasonEl = document.getElementById('death-reason')!;
  private readonly deathStatsEl = document.getElementById('death-stats')!;
  private readonly victoryStatsEl = document.getElementById('victory-stats')!;

  private readonly markerEls = new Map<string, HTMLDivElement>();
  private subtitleTimer = 0;
  private alertTimer = 0;
  private damageFlash = 0;
  private hitMarkerTimer = 0;
  private rotateDismissed = false;

  constructor(callbacks: {
    onStart: () => void;
    onCloseClipboard: () => void;
    onRestart: () => void;
  }) {
    document.getElementById('btn-start-game')?.addEventListener('click', () => {
      callbacks.onStart();
    });
    document.getElementById('btn-close-clipboard')?.addEventListener('click', () => {
      callbacks.onCloseClipboard();
    });
    document.getElementById('btn-restart-death')?.addEventListener('click', () => {
      callbacks.onRestart();
    });
    document.getElementById('btn-restart-victory')?.addEventListener('click', () => {
      callbacks.onRestart();
    });
    document.getElementById('btn-dismiss-rotate')?.addEventListener('click', () => {
      this.rotateDismissed = true;
      this.rotateOverlay.classList.add('hidden');
    });

    const checkOrientation = () => {
      const isMobilePortrait =
        window.innerHeight > window.innerWidth && window.innerWidth < 680 && !this.rotateDismissed;
      this.rotateOverlay.classList.toggle('hidden', !isMobilePortrait);
    };
    window.addEventListener('resize', checkOrientation);
    window.addEventListener('orientationchange', checkOrientation);
    checkOrientation();
  }

  public showTitle(): void {
    this.titleOverlay.classList.remove('hidden');
    this.clipboardOverlay.classList.add('hidden');
    this.deathOverlay.classList.add('hidden');
    this.victoryOverlay.classList.add('hidden');
    this.hudRoot.classList.add('hidden');
  }

  public showClipboard(show: boolean): void {
    this.titleOverlay.classList.add('hidden');
    this.clipboardOverlay.classList.toggle('hidden', !show);
    this.hudRoot.classList.toggle('hidden', show);
  }

  public showHUD(): void {
    this.titleOverlay.classList.add('hidden');
    this.clipboardOverlay.classList.add('hidden');
    this.deathOverlay.classList.add('hidden');
    this.victoryOverlay.classList.add('hidden');
    this.hudRoot.classList.remove('hidden');
  }

  public showDeath(reason: string, stats: GameStats): void {
    this.hudRoot.classList.add('hidden');
    this.clipboardOverlay.classList.add('hidden');
    this.deathReasonEl.textContent = reason;
    this.deathStatsEl.innerHTML = this.formatStats(stats);
    this.deathOverlay.classList.remove('hidden');
  }

  public showVictory(stats: GameStats): void {
    this.hudRoot.classList.add('hidden');
    this.clipboardOverlay.classList.add('hidden');
    this.victoryStatsEl.innerHTML = this.formatStats(stats);
    this.victoryOverlay.classList.remove('hidden');
  }

  private formatStats(s: GameStats): string {
    const mins = Math.floor(s.timeSeconds / 60);
    const secs = Math.floor(s.timeSeconds % 60)
      .toString()
      .padStart(2, '0');
    return `
      <div><span>TIME SURVIVED</span><strong>${mins}:${secs}</strong></div>
      <div><span>SHOTS FIRED</span><strong>${s.shotsFired}</strong></div>
      <div><span>LIMB / HEAD HITS</span><strong>${s.limbHits} / ${s.headshots}</strong></div>
      <div><span>TRAPS SPRUNG</span><strong>${s.trapsTriggered}</strong></div>
      <div><span>TRUE FORM AWAKENED</span><strong>${s.trueFormTriggered ? 'YES' : 'NO'}</strong></div>
    `;
  }

  public showSubtitle(line: string, durationSec = 3.8): void {
    this.subtitleText.textContent = `"${line}"`;
    this.subtitleBox.classList.remove('hidden');
    this.subtitleTimer = durationSec;
  }

  public showAlert(message: string, durationSec = 4.2, severe = false): void {
    this.alertBanner.textContent = message;
    this.alertBanner.classList.toggle('severe', severe);
    this.alertBanner.classList.remove('hidden');
    this.alertTimer = durationSec;
  }

  public flashDamage(): void {
    this.damageFlash = 1.0;
  }

  public flashHitMarker(critical: boolean): void {
    this.hitMarkerTimer = 0.14;
    this.hitMarker.classList.toggle('critical', critical);
    this.hitMarker.style.opacity = '1';
  }

  public update(dt: number, snap: HUDUpdateSnapshot): void {
    // Blood volume bar & percentage
    const pct = Math.ceil(snap.bloodVolume);
    this.bloodPctEl.textContent = `${pct}%`;
    this.bloodBarEl.style.width = `${Math.max(0, Math.min(100, snap.bloodVolume))}%`;
    this.bloodBarEl.classList.toggle('critical', snap.bloodVolume < 35);

    // 3 Real-time Trauma badges
    this.badgeBleed.classList.toggle('hidden', !snap.trauma.bleeding);
    this.badgeLeg.classList.toggle('hidden', !snap.trauma.leg);
    this.badgeArm.classList.toggle('hidden', !snap.trauma.arm);

    // Objective pill
    this.objectiveEl.textContent =
      snap.fusesCollected >= 2
        ? 'FUSES: 2 / 2 — RETURN TO SAFE ROOM!'
        : `FUSES: ${snap.fusesCollected} / 2`;
    this.objectiveEl.classList.toggle('ready', snap.fusesCollected >= 2);

    // Weapon & gadgets
    this.weaponNameEl.textContent = snap.isReloading
      ? `${snap.weaponName} [RELOADING]`
      : snap.weaponName;
    this.ammoMagEl.textContent = String(snap.mag);
    this.ammoResEl.textContent = String(snap.reserve);
    this.gadgetLabelEl.textContent = snap.gadgetLabel;
    this.bandageLabelEl.textContent = `MED x${snap.bandages}`;
    this.btnCamToggle.textContent = `CAM: ${snap.cameraMode}`;
    this.btnGadget.textContent = snap.selectedGadget === 'trap' ? 'TRAP' : 'DECOY';

    // Contextual Interact prompt
    if (snap.interactLabel) {
      this.interactText.textContent = `[E] ${snap.interactLabel}`;
      this.interactPrompt.classList.remove('hidden');
      this.btnInteract.classList.remove('hidden');
    } else {
      this.interactPrompt.classList.add('hidden');
      this.btnInteract.classList.add('hidden');
    }

    // Hold-to-Heal progress bar
    if (snap.isHealing) {
      this.healBox.classList.remove('hidden');
      this.healLabelEl.textContent = snap.healLabel;
      this.healFillEl.style.width = `${Math.min(100, snap.healProgress * 100)}%`;
    } else {
      this.healBox.classList.add('hidden');
    }

    // Dynamic crosshair spread (tightens on ADS, widens with Arm Trauma)
    const spreadPx = Math.round(
      14 - snap.adsFactor * 9 + (snap.trauma.arm ? 9 : 0)
    );
    this.crosshair.style.setProperty('--spread', `${spreadPx}px`);
    this.crosshair.style.opacity = snap.isHealing ? '0.18' : '0.88';

    // Blood & bleeding pulsing edge vignette
    const lowBlood = Math.max(0, 1 - snap.bloodVolume / 100);
    const pulse = snap.trauma.bleeding ? (Math.sin(performance.now() * 0.007) * 0.5 + 0.5) * 0.35 : 0;
    this.vignetteBlood.style.opacity = String(Math.min(0.92, lowBlood * 0.72 + pulse));

    // Damage flash decay
    if (this.damageFlash > 0) {
      this.damageFlash = Math.max(0, this.damageFlash - dt * 2.8);
      this.vignetteDamage.style.opacity = String(this.damageFlash * 0.78);
    }

    // True Form dread aura border
    this.vignetteTrueForm.style.opacity = snap.trueFormActive ? '0.55' : '0';

    // Hit marker decay
    if (this.hitMarkerTimer > 0) {
      this.hitMarkerTimer -= dt;
      if (this.hitMarkerTimer <= 0) {
        this.hitMarker.style.opacity = '0';
      }
    }

    // Subtitles & alert timers
    if (this.subtitleTimer > 0) {
      this.subtitleTimer -= dt;
      if (this.subtitleTimer <= 0) {
        this.subtitleBox.classList.add('hidden');
      }
    }
    if (this.alertTimer > 0) {
      this.alertTimer -= dt;
      if (this.alertTimer <= 0) {
        this.alertBanner.classList.add('hidden');
      }
    }
  }

  /** Projects subtle faint 3D directional markers for Fuse Boxes & Extraction Switch */
  public updateObjectiveMarkers(
    markers: ObjectiveMarkerData[],
    scene: Scene,
    camera: Camera,
    playerPos: Vector3
  ): void {
    const engine = scene.getEngine();
    const w = engine.getRenderWidth();
    const h = engine.getRenderHeight();
    const viewport = camera.viewport.toGlobal(w, h);
    const transform = scene.getTransformMatrix();
    const camFwd = camera.getForwardRay(1).direction;
    const camPos = camera.position;

    for (const m of markers) {
      let el = this.markerEls.get(m.id);
      if (!el) {
        el = document.createElement('div');
        el.className = 'obj-marker';
        this.markersContainer.appendChild(el);
        this.markerEls.set(m.id, el);
      }

      if (!m.active) {
        el.classList.add('hidden');
        continue;
      }

      const dist = Math.round(Vector3.Distance(playerPos, m.position));
      const toMarker = m.position.subtract(camPos).normalize();
      const inFront = Vector3.Dot(camFwd, toMarker) > 0.08;

      const projected = Vector3.Project(
        m.position,
        Matrix.Identity(),
        transform,
        viewport
      );

      // Convert render pixels to CSS pixels
      const scaleX = window.innerWidth / Math.max(1, w);
      const scaleY = window.innerHeight / Math.max(1, h);
      let sx = projected.x * scaleX;
      let sy = projected.y * scaleY;

      if (!inFront) {
        // Clamp behind-camera markers neatly to left/right screen edge
        sx = sx < window.innerWidth * 0.5 ? window.innerWidth - 52 : 52;
        sy = Math.min(window.innerHeight - 90, Math.max(76, window.innerHeight - sy));
      } else {
        sx = Math.max(46, Math.min(window.innerWidth - 46, sx));
        sy = Math.max(66, Math.min(window.innerHeight - 84, sy));
      }

      el.classList.remove('hidden');
      el.style.left = `${sx}px`;
      el.style.top = `${sy}px`;
      el.style.borderColor = m.color;
      el.style.color = m.color;
      el.textContent = `◆ ${m.label} ${dist}m`;
    }
  }
}
