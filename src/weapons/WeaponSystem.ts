import { Scene } from '@babylonjs/core/scene';
import { PointLight } from '@babylonjs/core/Lights/pointLight';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Ray } from '@babylonjs/core/Culling/ray';
import type { HitZoneName, HitZoneResult, WeaponType } from '../core/Types';
import type { PlayerController } from '../player/PlayerController';
import type { LevelBuilder } from '../level/LevelBuilder';
import type { SoundEngine } from '../audio/SoundEngine';

export interface WeaponCallbacks {
  onBeastHit: (hit: HitZoneResult) => void;
  onEmitNoise: (pos: Vector3, radius: number, type: 'gunshot') => void;
  onHitStop: (durationMs: number) => void;
  onShotFired: () => void;
  onHitMarker: (critical: boolean) => void;
  onBarricadeBroken: (pos: Vector3) => void;
}

export class WeaponSystem {
  private readonly scene: Scene;
  private readonly player: PlayerController;
  private readonly level: LevelBuilder;
  private readonly sound: SoundEngine;
  private readonly callbacks: WeaponCallbacks;

  public activeWeapon: WeaponType = 'pistol';
  public hasShotgun = false;

  // Heavy Service Pistol (7-round mag)
  public pistolMag = 7;
  public readonly pistolMagSize = 7;
  public pistolReserve = 14;

  // Pump-Action Shotgun (5-shell tube, 1-by-1 interruptible reload)
  public shotgunMag = 0;
  public readonly shotgunMagSize = 5;
  public shotgunReserve = 0;

  private fireCooldown = 0;
  public isReloading = false;
  private reloadTimer = 0;

  // Muzzle flash light
  private readonly muzzleLight: PointLight;
  private muzzleTimer = 0;

  constructor(
    scene: Scene,
    player: PlayerController,
    level: LevelBuilder,
    sound: SoundEngine,
    callbacks: WeaponCallbacks
  ) {
    this.scene = scene;
    this.player = player;
    this.level = level;
    this.sound = sound;
    this.callbacks = callbacks;

    this.muzzleLight = new PointLight('muzzle_flash', Vector3.Zero(), this.scene);
    this.muzzleLight.diffuse = new Color3(1.0, 0.72, 0.34);
    this.muzzleLight.intensity = 0;
    this.muzzleLight.range = 11;
  }

  public unlockShotgun(): void {
    this.hasShotgun = true;
    this.shotgunMag = 5;
    this.shotgunReserve += 3;
    this.switchWeapon('shotgun');
  }

  public addAmmo(type: WeaponType, amount: number): void {
    if (type === 'pistol') this.pistolReserve += amount;
    else this.shotgunReserve += amount;
  }

  public switchWeapon(target?: WeaponType): boolean {
    const desired: WeaponType = target ?? (this.activeWeapon === 'pistol' ? 'shotgun' : 'pistol');
    if (desired === 'shotgun' && !this.hasShotgun) return false;
    if (desired === this.activeWeapon) return false;
    this.activeWeapon = desired;
    this.isReloading = false;
    this.reloadTimer = 0;
    this.fireCooldown = 0.22;
    this.player.model.setWeapon(this.activeWeapon);
    return true;
  }

  public startReload(): void {
    if (this.player.isHealing || this.isReloading) return;

    const speedMult = this.player.getReloadSpeedMultiplier();
    if (this.activeWeapon === 'pistol') {
      if (this.pistolMag >= this.pistolMagSize || this.pistolReserve <= 0) return;
      this.isReloading = true;
      this.reloadTimer = 1.9 / speedMult; // 50% slower when Arm Trauma active
      this.sound.playReloadPistol();
    } else {
      if (this.shotgunMag >= this.shotgunMagSize || this.shotgunReserve <= 0) return;
      this.isReloading = true;
      this.reloadTimer = 0.62 / speedMult; // 1-by-1 shell reload
    }
  }

  public tryFire(): void {
    if (this.player.isHealing || this.fireCooldown > 0) return;

    // Pump Shotgun 1-by-1 reload can be interrupted to fire in panic!
    if (this.isReloading) {
      if (this.activeWeapon === 'shotgun' && this.shotgunMag > 0) {
        this.isReloading = false;
        this.reloadTimer = 0;
      } else {
        return;
      }
    }

    if (this.activeWeapon === 'pistol') {
      if (this.pistolMag <= 0) {
        this.sound.playDryClick();
        this.fireCooldown = 0.28;
        this.startReload();
        return;
      }
      this.firePistol();
    } else {
      if (this.shotgunMag <= 0) {
        this.sound.playDryClick();
        this.fireCooldown = 0.35;
        this.startReload();
        return;
      }
      this.fireShotgun();
    }
  }

  private firePistol(): void {
    this.pistolMag--;
    this.fireCooldown = 0.31;
    this.callbacks.onShotFired();
    this.sound.playPistolShot();
    this.triggerMuzzleFlash(false);

    // Noticeable vertical muzzle flip + camera kick
    const adsDamp = this.player.adsFactor > 0.5 ? 0.62 : 1.0;
    this.player.addRecoil(0.085 * adsDamp, (Math.random() - 0.5) * 0.025, 0.024);
    this.player.model.triggerRecoil(false);

    // Acoustic consequence: immediately draws the Beast
    this.callbacks.onEmitNoise(this.player.position.clone(), 25, 'gunshot');

    const baseRay = this.player.getAimRay();
    const spread = this.player.adsFactor > 0.5 ? 0.004 : 0.022;
    this.castBulletRay(baseRay.origin, baseRay.direction, spread, 30, false);
  }

  private fireShotgun(): void {
    this.shotgunMag--;
    this.fireCooldown = 0.88;
    this.callbacks.onShotFired();
    this.sound.playShotgunBlast();
    this.triggerMuzzleFlash(true);

    // Heavy shotgun recoil, directional kick & flashlight flicker
    this.player.addRecoil(0.18, (Math.random() - 0.5) * 0.055, 0.072);
    this.player.triggerFlashlightFlicker(0.18);
    this.player.model.triggerRecoil(true);

    // Huge acoustic signature
    this.callbacks.onEmitNoise(this.player.position.clone(), 34, 'gunshot');

    const baseRay = this.player.getAimRay();
    const spread = this.player.adsFactor > 0.5 ? 0.045 : 0.068;
    let closeBeastHit = false;

    for (let pellet = 0; pellet < 7; pellet++) {
      const res = this.castBulletRay(baseRay.origin, baseRay.direction, spread, 19, true);
      if (res && res.distance < 6.2) {
        closeBeastHit = true;
      }
    }

    // Brief micro hit-stop (48ms) on devastating close-range shotgun blasts!
    if (closeBeastHit) {
      this.callbacks.onHitStop(48);
    }
  }

  private castBulletRay(
    origin: Vector3,
    direction: Vector3,
    spread: number,
    baseDamage: number,
    isShotgun: boolean
  ): { hitBeast: boolean; distance: number } | null {
    const dir = new Vector3(
      direction.x + (Math.random() - 0.5) * spread * 2,
      direction.y + (Math.random() - 0.5) * spread * 2,
      direction.z + (Math.random() - 0.5) * spread * 2
    ).normalize();

    const ray = new Ray(origin, dir, 36);
    const pick = this.scene.pickWithRay(
      ray,
      (mesh) =>
        mesh.isEnabled() &&
        mesh.isPickable &&
        (mesh.metadata?.isHitZone === true ||
          mesh.metadata?.surface === 'wall' ||
          mesh.metadata?.surface === 'barricade' ||
          mesh.metadata?.surface === 'door' ||
          mesh.metadata?.surface === 'prop' ||
          mesh.metadata?.surface === 'floor')
    );

    if (!pick || !pick.hit || !pick.pickedMesh || !pick.pickedPoint) return null;

    const meta = pick.pickedMesh.metadata as
      | { isHitZone?: boolean; hitZone?: HitZoneName; surface?: string; barricadeId?: string }
      | undefined;

    if (meta?.isHitZone && meta.hitZone) {
      // Distance falloff for shotgun pellets
      const falloff = isShotgun ? Math.max(0.32, 1 - pick.distance / 18) : 1.0;
      const normal = pick.getNormal(true) ?? dir.scale(-1);
      this.callbacks.onBeastHit({
        hitZone: meta.hitZone,
        damage: baseDamage * falloff,
        distance: pick.distance,
        isShotgun,
        hitPoint: pick.pickedPoint.clone(),
        hitNormal: normal,
        shotDirection: dir,
      });
      this.callbacks.onHitMarker(meta.hitZone === 'Head');
      return { hitBeast: true, distance: pick.distance };
    }

    if (meta?.surface === 'barricade' && meta.barricadeId) {
      const broken = this.level.damageBarricade(meta.barricadeId, isShotgun ? 16 : 18);
      if (broken) {
        this.sound.playWoodSmash();
        this.callbacks.onBarricadeBroken(pick.pickedPoint.clone());
      }
    }

    return { hitBeast: false, distance: pick.distance };
  }

  private triggerMuzzleFlash(heavy: boolean): void {
    const fwd = this.player.camera.getForwardRay(1).direction;
    this.muzzleLight.position.copyFrom(this.player.camera.position).addInPlace(fwd.scale(0.85));
    this.muzzleLight.intensity = heavy ? 14 : 8.5;
    this.muzzleTimer = heavy ? 0.08 : 0.05;
  }

  public update(dt: number): void {
    if (this.fireCooldown > 0) {
      this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    }

    if (this.muzzleTimer > 0) {
      this.muzzleTimer -= dt;
      if (this.muzzleTimer <= 0) {
        this.muzzleLight.intensity = 0;
      }
    }

    if (this.isReloading) {
      if (this.player.isHealing) {
        this.isReloading = false;
        this.reloadTimer = 0;
        return;
      }
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        if (this.activeWeapon === 'pistol') {
          const needed = this.pistolMagSize - this.pistolMag;
          const load = Math.min(needed, this.pistolReserve);
          this.pistolMag += load;
          this.pistolReserve -= load;
          this.isReloading = false;
        } else {
          // 1-by-1 shotgun shell insertion
          if (this.shotgunMag < this.shotgunMagSize && this.shotgunReserve > 0) {
            this.shotgunMag++;
            this.shotgunReserve--;
            this.sound.playShotgunShellInsert();
          }
          if (this.shotgunMag < this.shotgunMagSize && this.shotgunReserve > 0) {
            const speedMult = this.player.getReloadSpeedMultiplier();
            this.reloadTimer = 0.62 / speedMult;
          } else {
            this.isReloading = false;
          }
        }
      }
    }
  }

  public getCurrentAmmo(): { mag: number; reserve: number; name: string } {
    if (this.activeWeapon === 'pistol') {
      return {
        mag: this.pistolMag,
        reserve: this.pistolReserve,
        name: '9MM HEAVY PISTOL',
      };
    }
    return {
      mag: this.shotgunMag,
      reserve: this.shotgunReserve,
      name: '12GA PUMP SHOTGUN',
    };
  }

  public reset(): void {
    this.activeWeapon = 'pistol';
    this.hasShotgun = false;
    this.pistolMag = 7;
    this.pistolReserve = 14;
    this.shotgunMag = 0;
    this.shotgunReserve = 0;
    this.fireCooldown = 0;
    this.isReloading = false;
    this.reloadTimer = 0;
    this.muzzleLight.intensity = 0;
    this.player.model.setWeapon('pistol');
  }
}
