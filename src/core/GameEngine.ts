import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import '@babylonjs/core/Culling/ray';
import { createProceduralMaterials } from './ProceduralTextures';
import { SoundEngine } from '../audio/SoundEngine';
import { GoreSystem } from '../entities/GoreSystem';
import { LevelBuilder } from '../level/LevelBuilder';
import { PlayerController } from '../player/PlayerController';
import { WeaponSystem } from '../weapons/WeaponSystem';
import { GadgetSystem } from '../weapons/GadgetSystem';
import { BeastAI } from '../entities/BeastAI';
import { TouchControls } from '../ui/TouchControls';
import { HUDController } from '../ui/HUDController';
import type { GameStats, InteractableItem, NoiseType } from './Types';

type GamePhase = 'TITLE' | 'CLIPBOARD' | 'PLAYING' | 'DEAD' | 'VICTORY';

export class GameEngine {
  private readonly canvas: HTMLCanvasElement;
  private readonly engine: Engine;
  private readonly scene: Scene;

  private readonly sound: SoundEngine;
  private readonly gore: GoreSystem;
  private readonly level: LevelBuilder;
  private readonly player: PlayerController;
  private readonly weapons: WeaponSystem;
  private readonly gadgets: GadgetSystem;
  private readonly beast: BeastAI;
  private readonly input: TouchControls;
  private readonly hud: HUDController;

  private phase: GamePhase = 'TITLE';
  private elapsedTime = 0;
  private hitStopRemaining = 0;

  private fuse1Collected = false;
  private fuse2Collected = false;
  private firstClipboardShown = false;

  private readonly stats: GameStats = {
    timeSeconds: 0,
    shotsFired: 0,
    limbHits: 0,
    headshots: 0,
    trapsTriggered: 0,
    beastDowns: 0,
    trueFormTriggered: false,
  };

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;

    // Performance-safe mobile Babylon engine config
    this.engine = new Engine(this.canvas, true, {
      preserveDrawingBuffer: false,
      stencil: false,
      powerPreference: 'high-performance',
    });
    // Cap pixel ratio to 1.5x so high-DPI mobile GPUs stay locked at 60fps
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.engine.setHardwareScalingLevel(1 / dpr);

    this.scene = new Scene(this.engine);
    this.scene.clearColor = new Color4(0.015, 0.016, 0.02, 1);
    this.scene.ambientColor = new Color3(0.025, 0.025, 0.03);
    this.scene.fogMode = Scene.FOGMODE_EXP2;
    this.scene.fogColor = new Color3(0.015, 0.016, 0.02);
    this.scene.fogDensity = 0.068;

    // Very faint ambient bounce so flashlight beam dominates the pitch-black sector
    const dimHemi = new HemisphericLight('dim_ambient', new Vector3(0, 1, 0), this.scene);
    dimHemi.intensity = 0.12;
    dimHemi.diffuse = new Color3(0.32, 0.35, 0.42);
    dimHemi.groundColor = new Color3(0.04, 0.03, 0.04);

    const materials = createProceduralMaterials(this.scene);
    this.sound = new SoundEngine();
    this.gore = new GoreSystem(this.scene, materials);

    this.level = new LevelBuilder(this.scene, materials, this.gore, {
      onOpenClipboard: () => this.openClipboard(),
      onToggleSafeDoor: () => this.toggleSafeDoor(),
      onTryExtraction: () => this.tryExtraction(),
      onPickupFuse: (idx) => this.collectFuse(idx),
      onPickupShotgun: () => this.collectShotgun(),
      onPickupAmmo: (type, amt) => {
        this.weapons.addAmmo(type, amt);
        this.sound.playPickup();
        this.hud.showAlert(
          type === 'pistol' ? `+${amt} 9MM ROUNDS` : `+${amt} SHOTGUN SHELLS`,
          2.2
        );
      },
      onPickupBandage: (amt) => {
        this.player.bandages += amt;
        this.sound.playPickup();
        this.hud.showAlert(`+${amt} TRAUMA BANDAGE${amt > 1 ? 'S' : ''}`, 2.2);
      },
      onPickupTrap: () => {
        this.gadgets.trapCount++;
        this.sound.playPickup();
        this.hud.showAlert('+1 BEAR TRAP', 2.2);
      },
      onPickupDecoy: () => {
        this.gadgets.decoyCount++;
        this.sound.playPickup();
        this.hud.showAlert('+1 SOUND DECOY CANISTER', 2.2);
      },
    });

    this.player = new PlayerController(this.scene, this.level, this.gore, this.sound);
    this.scene.activeCamera = this.player.camera;

    this.weapons = new WeaponSystem(this.scene, this.player, this.level, this.sound, {
      onBeastHit: (hit) => this.beast.handleHitZone(hit, this.player.position),
      onEmitNoise: (pos, radius, type) => this.broadcastNoise(pos, radius, type),
      onHitStop: (ms) => {
        this.hitStopRemaining = Math.max(this.hitStopRemaining, ms / 1000);
      },
      onShotFired: () => {
        this.stats.shotsFired++;
      },
      onHitMarker: (critical) => this.hud.flashHitMarker(critical),
      onBarricadeBroken: (pos) => this.broadcastNoise(pos, 22, 'barricade'),
    });

    this.gadgets = new GadgetSystem(this.scene, this.level, this.sound);
    this.gadgets.onEmitNoise = (pos, radius, type) => this.broadcastNoise(pos, radius, type);
    this.player.onEmitNoise = (pos, radius, type) => this.broadcastNoise(pos, radius, type);

    this.beast = new BeastAI(this.scene, materials, this.level, this.gore, this.sound, {
      onTaunt: (line, dur) => this.hud.showSubtitle(line, dur),
      onTrueFormAwaken: () => {
        this.stats.trueFormTriggered = true;
        this.player.triggerScreenShake(0.14, 0.85);
        this.player.triggerFlashlightFlicker(0.95);
        this.hud.showAlert(
          '⚠ APEX BREACH: TRUE FORM AWAKENED — RUN TO SAFE ROOM!',
          5.8,
          true
        );
      },
      onAttackPlayer: (bloodLoss, instantKill) => {
        this.hud.flashDamage();
        const res = this.player.applyMaulDamage(bloodLoss, instantKill, this.elapsedTime);
        if (res.died) {
          this.triggerDeath(res.reason);
        } else if (res.appliedTrauma) {
          const msg =
            res.appliedTrauma === 'bleeding'
              ? 'SEVERE BLEEDING! HOLD [HEAL] — IT SMELLS YOUR BLOOD!'
              : res.appliedTrauma === 'leg'
                ? 'LEG TRAUMA! SPRINT DISABLED — HOLD [HEAL] TO SPLINT!'
                : 'ARM TRAUMA! AIM SWAY & SLOW RELOAD — HOLD [HEAL]!';
          this.hud.showAlert(msg, 4.2, true);
        }
      },
      onSafeDoorBang: (breached) => {
        this.player.triggerScreenShake(breached ? 0.16 : 0.08, 0.45);
        this.player.triggerFlashlightFlicker(0.45);
        if (breached) {
          this.hud.showAlert('SAFE ROOM DOOR BREACHED!!', 4.5, true);
        } else if (this.beast.form === 'TRUE') {
          this.hud.showAlert(
            `SAFE ROOM DOOR BENDING! (${this.level.safeDoorHp} STRIKES LEFT)`,
            3.0,
            true
          );
        }
      },
      onBeastDowned: () => {
        this.stats.beastDowns++;
        this.hud.showAlert('THE BEAST IS DOWNED — MOVE NOW! (~30s)', 4.0, false);
      },
      onLimbHit: (isHead) => {
        if (isHead) this.stats.headshots++;
        else this.stats.limbHits++;
      },
    });

    this.input = new TouchControls(this.canvas, () => this.sound.unlock());
    this.hud = new HUDController({
      onStart: () => this.startGame(),
      onCloseClipboard: () => this.closeClipboard(),
      onRestart: () => this.restartGame(),
    });

    this.exposeDebugHook();

    window.addEventListener('resize', () => this.engine.resize());
    this.engine.runRenderLoop(() => this.tick());
  }

  private exposeDebugHook(): void {
    (window as unknown as Record<string, unknown>).__SECTOR09__ = {
      getState: () => ({
        phase: this.phase,
        cameraMode: this.player.cameraMode,
        playerPos: {
          x: Number(this.player.position.x.toFixed(2)),
          z: Number(this.player.position.z.toFixed(2)),
        },
        bloodVolume: Math.round(this.player.bloodVolume),
        fuses: (this.fuse1Collected ? 1 : 0) + (this.fuse2Collected ? 1 : 0),
        safeDoorLocked: this.level.safeDoorLocked,
        beastForm: this.beast.form,
        beastState: this.beast.state,
        activeWeapon: this.weapons.activeWeapon,
        pistolMag: this.weapons.pistolMag,
        trapCount: this.gadgets.trapCount,
      }),
      toggleCamera: () => this.player.toggleCameraMode(),
      triggerTrueForm: () => this.beast.triggerTrueForm(),
    };
  }

  private broadcastNoise(position: Vector3, radius: number, type: NoiseType): void {
    this.beast.onNoiseEvent({
      position,
      radius,
      type,
      timestamp: this.elapsedTime,
    });
  }

  private startGame(): void {
    this.sound.unlock();
    this.resetWorldState();
    // Opening Pacing: start in dim Safe Room with diegetic Clipboard note
    if (!this.firstClipboardShown) {
      this.firstClipboardShown = true;
      this.openClipboard();
    } else {
      this.phase = 'PLAYING';
      this.hud.showHUD();
      this.input.setGameplayActive(true);
    }
  }

  private openClipboard(): void {
    this.phase = 'CLIPBOARD';
    this.input.setGameplayActive(false);
    this.hud.showClipboard(true);
  }

  private closeClipboard(): void {
    this.sound.unlock();
    this.phase = 'PLAYING';
    this.hud.showHUD();
    this.input.setGameplayActive(true);
  }

  private restartGame(): void {
    this.sound.unlock();
    this.resetWorldState();
    this.phase = 'PLAYING';
    this.hud.showHUD();
    this.input.setGameplayActive(true);
    this.hud.showAlert('SAFE ROOM SEALED — RECOVER BOTH POWER FUSES', 3.6);
  }

  private resetWorldState(): void {
    this.elapsedTime = 0;
    this.hitStopRemaining = 0;
    this.fuse1Collected = false;
    this.fuse2Collected = false;

    this.stats.timeSeconds = 0;
    this.stats.shotsFired = 0;
    this.stats.limbHits = 0;
    this.stats.headshots = 0;
    this.stats.trapsTriggered = 0;
    this.stats.beastDowns = 0;
    this.stats.trueFormTriggered = false;

    this.level.reset();
    this.player.reset();
    this.weapons.reset();
    this.gadgets.reset();
    this.beast.reset();
    this.input.resetToggles();
  }

  private toggleSafeDoor(): void {
    if (this.level.safeDoorBreached) return;
    const nextLocked = !this.level.safeDoorLocked;
    this.level.setSafeDoorLocked(nextLocked);
    this.sound.playDoorLock(nextLocked);
    this.broadcastNoise(new Vector3(0, 0, -1.5), 14, 'door');
    this.hud.showAlert(
      nextLocked ? 'SAFE ROOM BLAST DOOR LOCKED' : 'SAFE ROOM DOOR OPEN — WATCH THE CORRIDOR',
      2.4
    );
  }

  private collectFuse(index: 1 | 2): void {
    if (index === 1) this.fuse1Collected = true;
    else this.fuse2Collected = true;
    this.sound.playPickup();
    this.level.updateFuseIndicators(this.fuse1Collected, this.fuse2Collected);

    const count = (this.fuse1Collected ? 1 : 0) + (this.fuse2Collected ? 1 : 0);
    if (count === 1) {
      this.hud.showAlert('POWER FUSE RECOVERED (1/2) — FIND THE SECOND FUSE', 3.8);
    } else {
      // Hybrid True Form Finale Trigger when 2/2 Fuses are collected!
      this.beast.triggerTrueForm();
    }
  }

  private collectShotgun(): void {
    this.weapons.unlockShotgun();
    this.sound.playPickup();
    this.hud.showAlert('PUMP-ACTION SHOTGUN ACQUIRED (DEVASTATING CLOSE IMPACT)', 3.6);
  }

  private tryExtraction(): void {
    if (!this.fuse1Collected || !this.fuse2Collected) {
      this.sound.playDryClick();
      this.hud.showAlert('POWER DEAD — RECOVER BOTH WING A & WING B FUSES FIRST', 3.0);
      return;
    }
    this.sound.playExtractionAlarm();
    this.phase = 'VICTORY';
    this.input.setGameplayActive(false);
    this.hud.showVictory(this.stats);
  }

  private triggerDeath(reason: string): void {
    if (this.phase === 'DEAD') return;
    this.phase = 'DEAD';
    this.input.setGameplayActive(false);
    this.hud.showDeath(reason, this.stats);
  }

  private findClosestInteractable(): InteractableItem | null {
    let best: InteractableItem | null = null;
    let bestDistSq = Infinity;
    for (const item of this.level.interactables) {
      if (!item.active) continue;
      const dx = item.position.x - this.player.position.x;
      const dz = item.position.z - this.player.position.z;
      const d2 = dx * dx + dz * dz;
      if (d2 <= item.radius * item.radius && d2 < bestDistSq) {
        bestDistSq = d2;
        best = item;
      }
    }
    return best;
  }

  private tick(): void {
    const rawDt = Math.min(this.engine.getDeltaTime() / 1000, 0.05);

    if (this.phase === 'PLAYING') {
      // Micro Hit-Stop (40–60ms freeze on close-range shotgun blasts)
      if (this.hitStopRemaining > 0) {
        this.hitStopRemaining -= rawDt;
        this.scene.render();
        return;
      }

      this.elapsedTime += rawDt;
      this.stats.timeSeconds = this.elapsedTime;

      // Hybrid Escalation: 6-minute Doomsday Timer triggers True Form if player stalls too long
      if (this.elapsedTime >= 360 && this.beast.form === 'BASE') {
        this.beast.triggerTrueForm();
      }

      const inp = this.input.sampleAndConsume();

      // Player movement, camera, trauma, healing
      const pRes = this.player.update(rawDt, this.elapsedTime, inp, this.weapons.isReloading);
      this.input.setCrouchVisual(this.player.crouched);
      if (pRes.died) {
        this.triggerDeath(pRes.reason);
        this.scene.render();
        return;
      }

      // Weapons
      if (inp.selectWeapon) {
        this.weapons.switchWeapon(inp.selectWeapon);
      } else if (inp.weaponSwapPressed) {
        if (!this.weapons.switchWeapon()) {
          this.hud.showAlert('SHOTGUN NOT FOUND YET (CHECK WING A ARMORY)', 2.4);
        }
      }
      if (inp.reloadPressed) this.weapons.startReload();
      if (inp.firePressed || inp.fireHeld) this.weapons.tryFire();
      this.weapons.update(rawDt);

      // Gadgets
      if (inp.gadgetSwapPressed) {
        const g = this.gadgets.swapGadget();
        this.hud.showAlert(g === 'trap' ? 'GADGET: BEAR TRAP' : 'GADGET: SOUND DECOY', 1.6);
      }
      if (inp.gadgetUsePressed) {
        const aimDir = this.player.camera.getForwardRay(1).direction;
        this.gadgets.useSelected(this.player.position, aimDir);
      }
      this.gadgets.update(rawDt, this.player.position);

      // Bear Trap collision with Beast
      const trapHitPos = this.gadgets.checkBeastTrapTrigger(this.beast.position);
      if (trapHitPos) {
        this.stats.trapsTriggered++;
        this.beast.triggerBearTrap(trapHitPos);
      }

      // Contextual Interaction
      const closest = this.findClosestInteractable();
      if (inp.interactPressed && closest) {
        closest.onInteract();
      }

      // Level, Gore & Beast AI
      this.level.update(rawDt, this.elapsedTime);
      this.gore.update(rawDt, this.elapsedTime);
      this.beast.update(rawDt, this.player.position, this.player.crouched);

      // Dynamic Web Audio survival feedback
      const beastDist = Vector3.Distance(this.player.position, this.beast.position);
      this.sound.updateAmbient(
        rawDt,
        this.player.bloodVolume,
        this.player.trauma.bleeding,
        beastDist,
        this.beast.form === 'TRUE',
        true
      );

      // HUD & Objective Markers
      const ammo = this.weapons.getCurrentAmmo();
      this.hud.update(rawDt, {
        bloodVolume: this.player.bloodVolume,
        trauma: this.player.trauma,
        bandages: this.player.bandages,
        fusesCollected: (this.fuse1Collected ? 1 : 0) + (this.fuse2Collected ? 1 : 0),
        weaponName: ammo.name,
        mag: ammo.mag,
        reserve: ammo.reserve,
        isReloading: this.weapons.isReloading,
        gadgetLabel: this.gadgets.getStatusLabel(),
        selectedGadget: this.gadgets.selectedGadget,
        cameraMode: this.player.cameraMode,
        adsFactor: this.player.adsFactor,
        isHealing: this.player.isHealing,
        healProgress: this.player.healProgress,
        healLabel: this.player.healingTargetLabel,
        interactLabel: closest ? closest.label : null,
        trueFormActive: this.beast.form === 'TRUE',
      });

      this.hud.updateObjectiveMarkers(
        this.level.objectiveMarkers,
        this.scene,
        this.player.camera,
        this.player.position
      );
    } else {
      // Gentle lighting flicker even behind title/clipboard/end overlays
      this.level.update(rawDt, performance.now() * 0.001);
      this.sound.updateAmbient(rawDt, 100, false, 30, false, false);
    }

    this.scene.render();
  }
}
