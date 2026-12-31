import { Scene } from '@babylonjs/core/scene';
import { UniversalCamera } from '@babylonjs/core/Cameras/universalCamera';
import { SpotLight } from '@babylonjs/core/Lights/spotLight';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Ray } from '@babylonjs/core/Culling/ray';
import type { CameraMode, InputState, TraumaState, TraumaType } from '../core/Types';
import type { LevelBuilder } from '../level/LevelBuilder';
import type { GoreSystem } from '../entities/GoreSystem';
import type { SoundEngine } from '../audio/SoundEngine';
import { PlayerModel } from './PlayerModel';

export interface PlayerDamageResult {
  died: boolean;
  reason: string;
  appliedTrauma?: TraumaType;
}

export class PlayerController {
  private readonly scene: Scene;
  private readonly level: LevelBuilder;
  private readonly gore: GoreSystem;
  private readonly sound: SoundEngine;

  public readonly camera: UniversalCamera;
  public readonly model: PlayerModel;
  public readonly flashlight: SpotLight;
  private readonly lightCone: Mesh;

  // Spatial state
  public readonly position = new Vector3(0, 0, -6.5);
  public yaw = 0;
  public pitch = 0;
  public cameraMode: CameraMode = 'FPS';
  public crouched = false;
  public adsFactor = 0; // 0 = hip, 1 = ADS

  // Recoil & camera shake
  private recoilPitch = 0;
  private recoilYaw = 0;
  private shakeTime = 0;
  private shakeMag = 0;
  private flashlightFlicker = 0;

  // Visceral Body Management (3 real-time traumas)
  public bloodVolume = 100;
  public bandages = 2;
  public readonly trauma: TraumaState = {
    bleeding: false,
    leg: false,
    arm: false,
  };

  // Real-time healing (2.5s hold, NO pause)
  public isHealing = false;
  public healProgress = 0; // 0..1
  public healingTargetLabel = '';
  private readonly healDuration = 2.5;

  // Aim sway (Arm Trauma)
  public aimSwayX = 0;
  public aimSwayY = 0;
  private swayClock = 0;

  // Footstep & blood trail cadence
  private stepAccum = 0;
  private bleedDropAccum = 0;
  private bleedStationaryTimer = 0;
  private limpSide = false;
  private currentEyeHeight = 1.66;

  // Callback for sprint footsteps noise
  public onEmitNoise?: (pos: Vector3, radius: number, type: 'sprint') => void;

  constructor(
    scene: Scene,
    level: LevelBuilder,
    gore: GoreSystem,
    sound: SoundEngine
  ) {
    this.scene = scene;
    this.level = level;
    this.gore = gore;
    this.sound = sound;

    this.camera = new UniversalCamera('main_camera', new Vector3(0, 1.66, -6.5), this.scene);
    this.camera.minZ = 0.08;
    this.camera.maxZ = 75;
    this.camera.fov = 1.05; // ~60 deg vertical FOV
    this.camera.inputs.clear(); // Driven cleanly by unified touch + desktop InputState

    // Player body + FPS weapon viewmodel
    this.model = new PlayerModel(this.scene);
    this.model.fpsRoot.parent = this.camera;
    this.model.setMode('FPS');

    // Narrow high-contrast survival horror Flashlight (calibrated for Babylon PBR falloff)
    this.flashlight = new SpotLight(
      'player_flashlight',
      this.camera.position.clone(),
      Vector3.Forward(),
      Math.PI * 0.31,
      3.2,
      this.scene
    );
    this.flashlight.diffuse = new Color3(1.0, 0.96, 0.88);
    this.flashlight.specular = new Color3(1.0, 0.95, 0.9);
    this.flashlight.intensity = 22.0;
    this.flashlight.range = 34;

    // Subtle volumetric translucent cone attached to camera/flashlight
    const coneMat = new PBRMaterial('mat_flashlight_cone', this.scene);
    coneMat.albedoColor = new Color3(0.85, 0.88, 0.92);
    coneMat.emissiveColor = new Color3(0.28, 0.29, 0.26);
    coneMat.alpha = 0.045;
    coneMat.unlit = true;
    coneMat.backFaceCulling = false;

    this.lightCone = MeshBuilder.CreateCylinder(
      'flashlight_volumetric_cone',
      { height: 6.0, diameterTop: 0.14, diameterBottom: 2.35, tessellation: 14 },
      this.scene
    );
    this.lightCone.material = coneMat;
    this.lightCone.isPickable = false;
    this.lightCone.parent = this.camera;
    this.lightCone.rotation.x = -Math.PI * 0.5;
    this.lightCone.position.set(0.14, -0.1, 3.2);
  }

  public toggleCameraMode(): CameraMode {
    this.cameraMode = this.cameraMode === 'FPS' ? 'TPS' : 'FPS';
    this.model.setMode(this.cameraMode);
    this.lightCone.setEnabled(this.cameraMode === 'FPS');
    return this.cameraMode;
  }

  public getReloadSpeedMultiplier(): number {
    return this.trauma.arm ? 0.5 : 1.0;
  }

  public addRecoil(pitchKick: number, yawKick: number, shakeMag: number): void {
    this.recoilPitch += pitchKick;
    this.recoilYaw += yawKick;
    this.shakeMag = Math.max(this.shakeMag, shakeMag);
    this.shakeTime = Math.max(this.shakeTime, 0.18);
  }

  public triggerFlashlightFlicker(duration = 0.28): void {
    this.flashlightFlicker = Math.max(this.flashlightFlicker, duration);
  }

  public triggerScreenShake(mag: number, duration = 0.28): void {
    this.shakeMag = Math.max(this.shakeMag, mag);
    this.shakeTime = Math.max(this.shakeTime, duration);
  }

  public applyMaulDamage(
    bloodLoss: number,
    instantKill: boolean,
    nowSeconds: number
  ): PlayerDamageResult {
    this.triggerFlashlightFlicker(0.45);
    this.triggerScreenShake(instantKill ? 0.18 : 0.11, 0.35);

    // Spray blood on floor under player
    this.gore.spawnFloorBlood(this.position, instantKill ? 1.85 : 1.2, true, nowSeconds);
    this.gore.spawnArterialBurst(
      new Vector3(this.position.x, 1.25, this.position.z),
      new Vector3(Math.random() - 0.5, 0.3, Math.random() - 0.5),
      14,
      4.5
    );

    if (instantKill) {
      this.bloodVolume = 0;
      return {
        died: true,
        reason: 'Obliterated in a single strike by The Beast’s True Form.',
      };
    }

    this.bloodVolume = Math.max(0, this.bloodVolume - bloodLoss);
    if (this.bloodVolume <= 0) {
      return {
        died: true,
        reason: 'Mauled to death in Sector-09.',
      };
    }

    // Apply physical trauma (prioritize traumas not yet active)
    const missing: TraumaType[] = [];
    if (!this.trauma.bleeding) missing.push('bleeding');
    if (!this.trauma.leg) missing.push('leg');
    if (!this.trauma.arm) missing.push('arm');

    let applied: TraumaType | undefined;
    if (missing.length > 0) {
      // Bias slightly toward Severe Bleeding on first hit so blood tracking shines
      applied =
        !this.trauma.bleeding && Math.random() < 0.58
          ? 'bleeding'
          : missing[Math.floor(Math.random() * missing.length)];
      this.trauma[applied] = true;
    }

    return { died: false, reason: '', appliedTrauma: applied };
  }

  public getNextTraumaToHeal(): TraumaType | null {
    if (this.trauma.bleeding) return 'bleeding';
    if (this.trauma.leg) return 'leg';
    if (this.trauma.arm) return 'arm';
    return null;
  }

  public hasAnyTrauma(): boolean {
    return this.trauma.bleeding || this.trauma.leg || this.trauma.arm;
  }

  public update(
    dt: number,
    nowSeconds: number,
    input: InputState,
    isReloading: boolean
  ): { died: boolean; reason: string } {
    // 1. Toggle Crouch & Camera Mode
    if (input.crouchToggle) {
      this.crouched = !this.crouched;
    }
    if (input.cameraTogglePressed) {
      this.toggleCameraMode();
    }

    // 2. Look / Aim + Arm Trauma Sway + Recoil Recovery
    this.swayClock += dt;
    const armSwayAmp = this.trauma.arm ? (this.adsFactor > 0.5 ? 0.032 : 0.052) : 0.004;
    this.aimSwayX = Math.sin(this.swayClock * 2.3) * armSwayAmp;
    this.aimSwayY = Math.sin(this.swayClock * 4.6) * armSwayAmp * 0.72;

    const sensMult = this.adsFactor > 0.5 ? 0.52 : 1.0;
    this.yaw += input.lookDeltaX * sensMult + this.recoilYaw * dt * 10;
    this.pitch += input.lookDeltaY * sensMult - this.recoilPitch * dt * 10;
    this.pitch = Math.max(-1.28, Math.min(1.22, this.pitch));

    this.recoilPitch *= Math.exp(-dt * 12);
    this.recoilYaw *= Math.exp(-dt * 12);

    // 3. Real-Time Hold HEAL (2.5s, drops weapon, NO pause)
    const nextTrauma = this.getNextTraumaToHeal();
    const canHeal =
      input.healHeld &&
      this.bandages > 0 &&
      (nextTrauma !== null || this.bloodVolume < 85);

    if (canHeal) {
      this.isHealing = true;
      this.healingTargetLabel =
        nextTrauma === 'bleeding'
          ? 'APPLYING TOURNIQUET (BLEEDING)...'
          : nextTrauma === 'leg'
            ? 'SPLINTING LEG TRAUMA...'
            : nextTrauma === 'arm'
              ? 'WRAPPING ARM TRAUMA...'
              : 'STABILIZING BLOOD LOSS...';
      this.healProgress += dt / this.healDuration;
      if (this.healProgress >= 1) {
        this.healProgress = 0;
        this.isHealing = false;
        this.bandages--;
        if (nextTrauma) {
          this.trauma[nextTrauma] = false;
          this.bloodVolume = Math.min(
            100,
            this.bloodVolume + (nextTrauma === 'bleeding' ? 20 : 12)
          );
        } else {
          this.bloodVolume = Math.min(100, this.bloodVolume + 28);
        }
        this.sound.playHealComplete();
      }
    } else {
      this.isHealing = false;
      this.healProgress = Math.max(0, this.healProgress - dt * 2.5);
    }

    // 4. ADS transition (blocked while healing)
    const targetAds = input.adsHeld && !this.isHealing ? 1 : 0;
    this.adsFactor += (targetAds - this.adsFactor) * Math.min(1, dt * 11);

    // 5. Movement speed (affected by Crouch, Sprint, Leg Trauma, ADS, Healing)
    const forward = new Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const right = new Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

    const moveVec = forward.scale(input.moveY).add(right.scale(input.moveX));
    const mag = Math.min(1, moveVec.length());

    const wantsSprint = input.sprint && !this.crouched && !this.trauma.leg && !this.isHealing && this.adsFactor < 0.3 && input.moveY > 0.35;
    let speed = 3.75;
    if (this.isHealing) speed = 1.25;
    else if (this.crouched) speed = 2.05;
    else if (this.trauma.leg) speed = 2.35;
    else if (wantsSprint) speed = 5.45;

    if (this.adsFactor > 0.45) speed *= 0.68;

    const prevX = this.position.x;
    const prevZ = this.position.z;

    if (mag > 0.02) {
      moveVec.normalize();
      this.position.x += moveVec.x * speed * mag * dt;
      this.position.z += moveVec.z * speed * mag * dt;
      this.level.resolveCircleCollision(this.position, 0.42);
    }

    const movedDist = Math.hypot(this.position.x - prevX, this.position.z - prevZ);
    const actualSpeed = movedDist / Math.max(dt, 0.0001);

    // Footstep audio & sprint noise broadcast
    if (movedDist > 0.001) {
      this.stepAccum += movedDist;
      const stepStride = this.crouched ? 1.4 : this.trauma.leg ? 1.35 : wantsSprint ? 1.95 : 1.65;
      if (this.stepAccum >= stepStride) {
        this.stepAccum = 0;
        this.limpSide = !this.limpSide;
        this.sound.playPlayerFootstep(this.crouched, this.trauma.leg);
        if (wantsSprint && this.onEmitNoise) {
          this.onEmitNoise(this.position.clone(), 16.5, 'sprint');
        }
      }
    }

    // 6. Severe Bleeding drain & trackable blood drops
    if (this.trauma.bleeding) {
      this.bloodVolume = Math.max(0, this.bloodVolume - 2.35 * dt);
      this.bleedDropAccum += movedDist;
      this.bleedStationaryTimer += dt;
      if (this.bleedDropAccum >= 1.75 || this.bleedStationaryTimer >= 3.8) {
        this.bleedDropAccum = 0;
        this.bleedStationaryTimer = 0;
        this.gore.spawnFloorBlood(this.position, 0.72, true, nowSeconds);
      }
      if (this.bloodVolume <= 0) {
        return {
          died: true,
          reason: 'Bled out from untreated arterial trauma.',
        };
      }
    }

    // 7. Camera Positioning (FPS vs TPS Over-the-Shoulder with spring-arm collision)
    const targetEye = this.crouched ? 1.05 : 1.66;
    this.currentEyeHeight += (targetEye - this.currentEyeHeight) * Math.min(1, dt * 9);

    let shakeX = 0;
    let shakeY = 0;
    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
      shakeX = (Math.random() - 0.5) * this.shakeMag;
      shakeY = (Math.random() - 0.5) * this.shakeMag;
    }

    const limpRoll = this.trauma.leg && actualSpeed > 0.3 ? (this.limpSide ? 0.055 : -0.025) : 0;
    const effYaw = this.yaw + this.aimSwayX + shakeX;
    const effPitch = Math.max(-1.3, Math.min(1.25, this.pitch + this.aimSwayY + shakeY));

    const lookDir = new Vector3(
      Math.sin(effYaw) * Math.cos(effPitch),
      -Math.sin(effPitch),
      Math.cos(effYaw) * Math.cos(effPitch)
    ).normalize();

    const targetFov = this.cameraMode === 'FPS'
      ? 1.05 - this.adsFactor * 0.34
      : 1.02 - this.adsFactor * 0.28;
    this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 11);

    if (this.cameraMode === 'FPS') {
      const bobY = actualSpeed > 0.2 ? Math.sin(this.swayClock * (wantsSprint ? 13 : 9)) * 0.032 : 0;
      this.camera.position.set(
        this.position.x,
        this.currentEyeHeight + bobY,
        this.position.z
      );
      this.camera.rotation.set(effPitch, effYaw, limpRoll);
    } else {
      // TPS Over-the-Shoulder (RE2 Remake style) + Spring-arm wall collision
      const pivot = new Vector3(
        this.position.x,
        this.currentEyeHeight - 0.08,
        this.position.z
      );
      const shoulderRight = 0.56 - this.adsFactor * 0.14;
      const shoulderBack = 2.05 - this.adsFactor * 0.88;
      const shoulderUp = 0.18 - this.adsFactor * 0.05;

      const camRight = new Vector3(Math.cos(effYaw), 0, -Math.sin(effYaw));
      const desiredOffset = camRight
        .scale(shoulderRight)
        .add(lookDir.scale(-shoulderBack))
        .add(new Vector3(0, shoulderUp, 0));

      const desiredDist = desiredOffset.length();
      const offsetDir = desiredOffset.scale(1 / Math.max(0.001, desiredDist));

      // Raycast from player shoulder pivot to desired camera pos to prevent wall clipping
      const springRay = new Ray(pivot, offsetDir, desiredDist + 0.18);
      const hit = this.scene.pickWithRay(
        springRay,
        (m) =>
          m.isPickable &&
          (m.metadata?.surface === 'wall' ||
            m.metadata?.surface === 'door' ||
            m.metadata?.surface === 'barricade')
      );

      let finalDist = desiredDist;
      if (hit && hit.hit && hit.distance < desiredDist + 0.15) {
        finalDist = Math.max(0.45, hit.distance - 0.22);
      }

      this.camera.position.copyFrom(pivot).addInPlace(offsetDir.scale(finalDist));
      this.camera.rotation.set(effPitch, effYaw, limpRoll * 0.5);
    }

    // 8. Flashlight & Volumetric Cone + TPS Laser Sight update
    const flashOrigin =
      this.cameraMode === 'FPS'
        ? this.camera.position.clone()
        : new Vector3(this.position.x, this.currentEyeHeight - 0.12, this.position.z)
            .add(right.scale(0.28))
            .add(forward.scale(0.2));

    this.flashlight.position.copyFrom(flashOrigin);
    this.flashlight.direction.copyFrom(lookDir);

    if (this.flashlightFlicker > 0) {
      this.flashlightFlicker = Math.max(0, this.flashlightFlicker - dt);
      const flick = Math.sin(nowSeconds * 75) > 0 ? 4.5 : 22.0;
      this.flashlight.intensity = flick;
    } else {
      this.flashlight.intensity = 22.0 + Math.sin(nowSeconds * 5.2) * 0.55;
    }

    // Update TPS Laser Sight targeting exact camera aim point
    if (this.cameraMode === 'TPS' && !this.isHealing) {
      const aimRay = new Ray(this.camera.position, lookDir, 32);
      const aimHit = this.scene.pickWithRay(
        aimRay,
        (m) =>
          m.isPickable &&
          (m.metadata?.isHitZone === true ||
            m.metadata?.surface === 'wall' ||
            m.metadata?.surface === 'barricade' ||
            m.metadata?.surface === 'door' ||
            m.metadata?.surface === 'prop' ||
            m.metadata?.surface === 'floor')
      );
      const targetPt =
        aimHit && aimHit.hit && aimHit.pickedPoint
          ? aimHit.pickedPoint
          : this.camera.position.add(lookDir.scale(20));
      const muzzlePos = this.model.getTpsMuzzleWorldPosition();
      this.model.updateLaser(true, muzzlePos, targetPt);
    } else {
      this.model.updateLaser(false, Vector3.Zero(), Vector3.Zero());
    }

    // 9. Update player visual rig & FPS viewmodel
    this.model.update(
      dt,
      this.position,
      this.yaw,
      effPitch,
      actualSpeed,
      this.crouched,
      this.trauma.leg,
      this.adsFactor,
      this.isHealing,
      isReloading,
      this.aimSwayX,
      this.aimSwayY
    );

    return { died: false, reason: '' };
  }

  public getAimRay(): Ray {
    const dir = this.camera.getForwardRay(40).direction;
    return new Ray(this.camera.position.clone(), dir, 40);
  }

  public reset(): void {
    this.position.set(0, 0, -6.5);
    this.yaw = 0;
    this.pitch = 0;
    this.crouched = false;
    this.adsFactor = 0;
    this.bloodVolume = 100;
    this.bandages = 2;
    this.trauma.bleeding = false;
    this.trauma.leg = false;
    this.trauma.arm = false;
    this.isHealing = false;
    this.healProgress = 0;
    this.recoilPitch = 0;
    this.recoilYaw = 0;
    this.shakeTime = 0;
    this.flashlightFlicker = 0;
    this.stepAccum = 0;
    this.bleedDropAccum = 0;
    this.bleedStationaryTimer = 0;
    this.currentEyeHeight = 1.66;
  }
}
