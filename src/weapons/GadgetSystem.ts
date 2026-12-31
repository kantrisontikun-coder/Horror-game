import { Scene } from '@babylonjs/core/scene';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { GadgetType } from '../core/Types';
import type { LevelBuilder } from '../level/LevelBuilder';
import type { SoundEngine } from '../audio/SoundEngine';

interface DeployedTrap {
  root: TransformNode;
  jawL: Mesh;
  jawR: Mesh;
  ledMat: PBRMaterial;
  position: Vector3;
  armed: boolean;
  sprung: boolean;
  despawnTimer: number;
}

interface ThrownDecoy {
  mesh: Mesh;
  pulseRing: Mesh;
  position: Vector3;
  velocity: Vector3;
  life: number;
  clatterTimer: number;
  active: boolean;
}

export class GadgetSystem {
  private readonly scene: Scene;
  private readonly level: LevelBuilder;
  private readonly sound: SoundEngine;

  public selectedGadget: GadgetType = 'trap';
  public trapCount = 1;
  public decoyCount = 1;

  private readonly traps: DeployedTrap[] = [];
  private readonly decoys: ThrownDecoy[] = [];

  private readonly steelMat: PBRMaterial;
  private readonly canisterMat: PBRMaterial;
  private readonly pulseMat: PBRMaterial;

  public onEmitNoise?: (pos: Vector3, radius: number, type: 'decoy') => void;

  constructor(scene: Scene, level: LevelBuilder, sound: SoundEngine) {
    this.scene = scene;
    this.level = level;
    this.sound = sound;

    this.steelMat = new PBRMaterial('mat_trap_steel', this.scene);
    this.steelMat.albedoColor = new Color3(0.32, 0.34, 0.36);
    this.steelMat.metallic = 0.85;
    this.steelMat.roughness = 0.42;

    this.canisterMat = new PBRMaterial('mat_decoy_can', this.scene);
    this.canisterMat.albedoColor = new Color3(0.42, 0.58, 0.46);
    this.canisterMat.metallic = 0.65;
    this.canisterMat.roughness = 0.38;

    this.pulseMat = new PBRMaterial('mat_decoy_pulse', this.scene);
    this.pulseMat.albedoColor = new Color3(0.3, 0.95, 0.6);
    this.pulseMat.emissiveColor = new Color3(0.25, 0.9, 0.55);
    this.pulseMat.alpha = 0.45;
    this.pulseMat.unlit = true;
  }

  public swapGadget(): GadgetType {
    this.selectedGadget = this.selectedGadget === 'trap' ? 'decoy' : 'trap';
    return this.selectedGadget;
  }

  public useSelected(playerPos: Vector3, aimDir: Vector3): boolean {
    if (this.selectedGadget === 'trap') {
      return this.placeBearTrap(playerPos, aimDir);
    }
    return this.throwDecoy(playerPos, aimDir);
  }

  private placeBearTrap(playerPos: Vector3, aimDir: Vector3): boolean {
    if (this.trapCount <= 0) {
      this.sound.playDryClick();
      return false;
    }
    this.trapCount--;

    const flatDir = new Vector3(aimDir.x, 0, aimDir.z);
    if (flatDir.lengthSquared() < 0.001) flatDir.set(0, 0, 1);
    flatDir.normalize();

    const pos = new Vector3(
      playerPos.x + flatDir.x * 1.15,
      0.04,
      playerPos.z + flatDir.z * 1.15
    );
    this.level.resolveCircleCollision(pos, 0.45);
    pos.y = 0.04;

    const root = new TransformNode(`bear_trap_${Date.now()}`, this.scene);
    root.position.copyFrom(pos);

    const plate = MeshBuilder.CreateCylinder(
      'trap_plate',
      { height: 0.04, diameter: 0.24, tessellation: 12 },
      this.scene
    );
    plate.parent = root;
    plate.material = this.steelMat;
    plate.isPickable = false;

    const jawL = MeshBuilder.CreateTorus(
      'trap_jaw_l',
      { diameter: 0.54, thickness: 0.06, tessellation: 14 },
      this.scene
    );
    jawL.parent = root;
    jawL.position.y = 0.03;
    jawL.scaling.set(1, 0.7, 0.55);
    jawL.position.z = 0.14;
    jawL.material = this.steelMat;
    jawL.isPickable = false;

    const jawR = jawL.clone('trap_jaw_r');
    jawR.parent = root;
    jawR.position.z = -0.14;

    const ledMat = new PBRMaterial(`trap_led_${Date.now()}`, this.scene);
    ledMat.albedoColor = new Color3(0.95, 0.25, 0.1);
    ledMat.emissiveColor = new Color3(0.95, 0.25, 0.1);
    ledMat.unlit = true;

    const led = MeshBuilder.CreateSphere('trap_led', { diameter: 0.07 }, this.scene);
    led.parent = root;
    led.position.set(0, 0.06, 0);
    led.material = ledMat;
    led.isPickable = false;

    this.sound.playDoorLock(true);

    this.traps.push({
      root,
      jawL,
      jawR,
      ledMat,
      position: pos,
      armed: true,
      sprung: false,
      despawnTimer: 0,
    });
    return true;
  }

  private throwDecoy(playerPos: Vector3, aimDir: Vector3): boolean {
    if (this.decoyCount <= 0) {
      this.sound.playDryClick();
      return false;
    }
    this.decoyCount--;

    const dir = aimDir.normalizeToNew();
    const startPos = new Vector3(playerPos.x, 1.35, playerPos.z).add(dir.scale(0.55));
    const velocity = dir.scale(10.5).add(new Vector3(0, 2.8, 0));

    const mesh = MeshBuilder.CreateCylinder(
      `decoy_${Date.now()}`,
      { height: 0.22, diameter: 0.11, tessellation: 10 },
      this.scene
    );
    mesh.position.copyFrom(startPos);
    mesh.material = this.canisterMat;
    mesh.isPickable = false;

    const pulseRing = MeshBuilder.CreateTorus(
      `decoy_ring_${Date.now()}`,
      { diameter: 0.8, thickness: 0.03, tessellation: 18 },
      this.scene
    );
    pulseRing.position.set(startPos.x, 0.06, startPos.z);
    pulseRing.material = this.pulseMat;
    pulseRing.isPickable = false;
    pulseRing.setEnabled(false);

    this.decoys.push({
      mesh,
      pulseRing,
      position: startPos,
      velocity,
      life: 5.4,
      clatterTimer: 0.15,
      active: true,
    });
    return true;
  }

  /** Checks if the Beast stepped onto an armed Bear Trap */
  public checkBeastTrapTrigger(beastPos: Vector3): Vector3 | null {
    for (const trap of this.traps) {
      if (!trap.armed || trap.sprung) continue;
      const dx = trap.position.x - beastPos.x;
      const dz = trap.position.z - beastPos.z;
      if (dx * dx + dz * dz <= 1.05 * 1.05) {
        trap.armed = false;
        trap.sprung = true;
        trap.despawnTimer = 6.5;
        trap.jawL.rotation.x = 0.85;
        trap.jawR.rotation.x = -0.85;
        trap.jawL.position.z = 0.04;
        trap.jawR.position.z = -0.04;
        trap.ledMat.emissiveColor = new Color3(0.2, 0.02, 0.02);
        this.sound.playBearTrapSnap();
        return trap.position.clone();
      }
    }
    return null;
  }

  public update(dt: number, playerPos: Vector3): void {
    // Update sprung traps despawn
    for (let i = this.traps.length - 1; i >= 0; i--) {
      const t = this.traps[i];
      if (t.sprung) {
        t.despawnTimer -= dt;
        if (t.despawnTimer <= 0) {
          t.root.dispose();
          this.traps.splice(i, 1);
        }
      }
    }

    // Update thrown sound decoys
    for (let i = this.decoys.length - 1; i >= 0; i--) {
      const d = this.decoys[i];
      d.life -= dt;
      if (d.life <= 0) {
        d.mesh.dispose();
        d.pulseRing.dispose();
        this.decoys.splice(i, 1);
        continue;
      }

      // Simple ballistic + bounce physics
      d.velocity.y -= 15.0 * dt;
      const prevX = d.position.x;
      const prevZ = d.position.z;
      d.position.addInPlaceFromFloats(d.velocity.x * dt, d.velocity.y * dt, d.velocity.z * dt);

      if (d.position.y < 0.08) {
        d.position.y = 0.08;
        if (Math.abs(d.velocity.y) > 0.8) {
          d.velocity.y = -d.velocity.y * 0.42;
          d.velocity.x *= 0.65;
          d.velocity.z *= 0.65;
        } else {
          d.velocity.y = 0;
          d.velocity.x *= Math.exp(-dt * 6);
          d.velocity.z *= Math.exp(-dt * 6);
        }
      }

      // Wall bounce check via level collider
      const beforeX = d.position.x;
      const beforeZ = d.position.z;
      this.level.resolveCircleCollision(d.position, 0.16);
      if (Math.abs(d.position.x - beforeX) > 0.005) {
        d.velocity.x = -d.velocity.x * 0.45;
      }
      if (Math.abs(d.position.z - beforeZ) > 0.005) {
        d.velocity.z = -d.velocity.z * 0.45;
      }
      if (Math.hypot(d.position.x - prevX, d.position.z - prevZ) > 0.01) {
        d.mesh.rotation.x += dt * 9;
        d.mesh.rotation.z += dt * 6;
      }
      d.mesh.position.copyFrom(d.position);

      // Periodic acoustic clatter pulses
      d.clatterTimer -= dt;
      if (d.clatterTimer <= 0 && d.position.y <= 0.25) {
        d.clatterTimer = 0.85;
        const dist = Vector3.Distance(playerPos, d.position);
        this.sound.playDecoyClatter(dist);
        d.pulseRing.position.set(d.position.x, 0.06, d.position.z);
        d.pulseRing.scaling.set(0.3, 0.3, 0.3);
        d.pulseRing.setEnabled(true);
        if (this.onEmitNoise) {
          this.onEmitNoise(d.position.clone(), 28, 'decoy');
        }
      }

      if (d.pulseRing.isEnabled()) {
        const s = d.pulseRing.scaling.x + dt * 4.2;
        d.pulseRing.scaling.set(s, 1, s);
        if (s > 3.2) d.pulseRing.setEnabled(false);
      }
    }
  }

  public getStatusLabel(): string {
    return this.selectedGadget === 'trap'
      ? `TRAP x${this.trapCount}`
      : `DECOY x${this.decoyCount}`;
  }

  public reset(): void {
    for (const t of this.traps) t.root.dispose();
    this.traps.length = 0;
    for (const d of this.decoys) {
      d.mesh.dispose();
      d.pulseRing.dispose();
    }
    this.decoys.length = 0;
    this.selectedGadget = 'trap';
    this.trapCount = 1;
    this.decoyCount = 1;
  }
}
