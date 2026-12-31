import { Scene } from '@babylonjs/core/scene';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { Vector3, Quaternion } from '@babylonjs/core/Maths/math.vector';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { MaterialBank } from '../core/ProceduralTextures';

export interface BloodDropRecord {
  position: Vector3;
  timestamp: number;
}

interface BloodDropletParticle {
  mesh: Mesh;
  vel: Vector3;
  life: number;
  maxLife: number;
  active: boolean;
}

/**
 * Performance-safe object-pooled gore & wet blood decal manager.
 * - Caps persistent floor/wall blood decals at 40 (reuses oldest).
 * - Pools 48 arterial blood spray droplets for zero-allocation hit bursts.
 * - Tracks recent player blood drops for Beast BLOOD_TRACK sniffing AI.
 */
export class GoreSystem {
  private readonly scene: Scene;
  private readonly materials: MaterialBank;
  private readonly maxDecals = 40;
  private readonly decalPool: Mesh[] = [];
  private nextDecalIndex = 0;

  private readonly particles: BloodDropletParticle[] = [];
  private readonly particleMat: PBRMaterial;

  // Recent player blood droplets that the Beast can sniff & track
  public readonly playerBloodTrail: BloodDropRecord[] = [];
  private readonly maxTrailDrops = 24;

  constructor(scene: Scene, materials: MaterialBank) {
    this.scene = scene;
    this.materials = materials;

    // Pre-allocate 40 pooled blood decals
    for (let i = 0; i < this.maxDecals; i++) {
      const plane = MeshBuilder.CreatePlane(
        `blood_decal_${i}`,
        { width: 1, height: 1 },
        this.scene
      );
      plane.material = this.materials.bloodDecals[i % this.materials.bloodDecals.length];
      plane.isPickable = false;
      plane.setEnabled(false);
      plane.rotationQuaternion = Quaternion.Identity();
      this.decalPool.push(plane);
    }

    // Shared wet arterial blood droplet material
    this.particleMat = new PBRMaterial('mat_blood_droplet', this.scene);
    this.particleMat.albedoColor = new Color3(0.45, 0.015, 0.02);
    this.particleMat.emissiveColor = new Color3(0.12, 0.005, 0.008);
    this.particleMat.roughness = 0.12;
    this.particleMat.metallic = 0.05;

    // Pre-allocate 48 blood spray droplets
    for (let i = 0; i < 48; i++) {
      const drop = MeshBuilder.CreateBox(
        `blood_drop_${i}`,
        { width: 0.05, height: 0.05, depth: 0.09 },
        this.scene
      );
      drop.material = this.particleMat;
      drop.isPickable = false;
      drop.setEnabled(false);
      this.particles.push({
        mesh: drop,
        vel: Vector3.Zero(),
        life: 0,
        maxLife: 0.4,
        active: false,
      });
    }
  }

  public spawnFloorBlood(
    position: Vector3,
    scale = 1.0,
    isPlayerTrail = false,
    nowSeconds = 0
  ): void {
    const decal = this.decalPool[this.nextDecalIndex];
    this.nextDecalIndex = (this.nextDecalIndex + 1) % this.maxDecals;

    const yOffset = 0.016 + (this.nextDecalIndex % 7) * 0.0012;
    decal.position.set(position.x, yOffset, position.z);
    const yaw = Math.random() * Math.PI * 2;
    Quaternion.RotationYawPitchRollToRef(yaw, Math.PI * 0.5, 0, decal.rotationQuaternion!);
    const sx = scale * (0.78 + Math.random() * 0.48);
    const sy = scale * (0.78 + Math.random() * 0.48);
    decal.scaling.set(sx, sy, 1);
    decal.setEnabled(true);

    if (isPlayerTrail) {
      this.playerBloodTrail.push({
        position: new Vector3(position.x, 0, position.z),
        timestamp: nowSeconds,
      });
      if (this.playerBloodTrail.length > this.maxTrailDrops) {
        this.playerBloodTrail.shift();
      }
    }
  }

  public spawnSurfaceBlood(position: Vector3, normal: Vector3, scale = 0.9): void {
    const decal = this.decalPool[this.nextDecalIndex];
    this.nextDecalIndex = (this.nextDecalIndex + 1) % this.maxDecals;

    const n = normal.normalizeToNew();
    decal.position.copyFrom(position).addInPlace(n.scale(0.025));

    // Align plane's -Z/+Z face to surface normal
    const forward = new Vector3(0, 0, -1);
    const dot = Vector3.Dot(forward, n);
    if (Math.abs(dot) > 0.995) {
      Quaternion.RotationYawPitchRollToRef(
        dot > 0 ? 0 : Math.PI,
        0,
        Math.random() * Math.PI * 2,
        decal.rotationQuaternion!
      );
    } else {
      const axis = Vector3.Cross(forward, n).normalize();
      const angle = Math.acos(Math.max(-1, Math.min(1, dot)));
      const qAlign = Quaternion.RotationAxis(axis, angle);
      const qSpin = Quaternion.RotationAxis(n, Math.random() * Math.PI * 2);
      qSpin.multiplyToRef(qAlign, decal.rotationQuaternion!);
    }

    const s = scale * (0.85 + Math.random() * 0.4);
    decal.scaling.set(s, s, 1);
    decal.setEnabled(true);
  }

  public spawnArterialBurst(
    origin: Vector3,
    direction: Vector3,
    count = 10,
    speed = 4.6
  ): void {
    const dir = direction.lengthSquared() > 0.001 ? direction.normalizeToNew() : Vector3.Up();
    let spawned = 0;
    for (let i = 0; i < this.particles.length && spawned < count; i++) {
      const p = this.particles[i];
      if (p.active) continue;
      p.active = true;
      p.maxLife = 0.28 + Math.random() * 0.28;
      p.life = p.maxLife;
      p.mesh.position.copyFrom(origin);
      const spread = 0.72;
      p.vel.set(
        (dir.x + (Math.random() - 0.5) * spread * 2) * speed * (0.65 + Math.random() * 0.65),
        (Math.max(0.25, dir.y) + Math.random() * 0.75) * speed * 0.65,
        (dir.z + (Math.random() - 0.5) * spread * 2) * speed * (0.65 + Math.random() * 0.65)
      );
      const sc = 0.7 + Math.random() * 1.1;
      p.mesh.scaling.set(sc, sc, sc * 1.6);
      p.mesh.setEnabled(true);
      spawned++;
    }
  }

  public update(dt: number, nowSeconds: number): void {
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        p.mesh.setEnabled(false);
        continue;
      }
      p.vel.y -= 13.5 * dt;
      p.mesh.position.addInPlaceFromFloats(p.vel.x * dt, p.vel.y * dt, p.vel.z * dt);
      if (p.mesh.position.y < 0.04) {
        p.mesh.position.y = 0.04;
        p.active = false;
        p.mesh.setEnabled(false);
      }
    }

    // Expire player scent trail drops older than 42 seconds
    while (
      this.playerBloodTrail.length > 0 &&
      nowSeconds - this.playerBloodTrail[0].timestamp > 42
    ) {
      this.playerBloodTrail.shift();
    }
  }

  public getFreshestTrailNear(pos: Vector3, maxRange: number): BloodDropRecord | null {
    let best: BloodDropRecord | null = null;
    for (let i = this.playerBloodTrail.length - 1; i >= 0; i--) {
      const drop = this.playerBloodTrail[i];
      const dx = drop.position.x - pos.x;
      const dz = drop.position.z - pos.z;
      if (dx * dx + dz * dz <= maxRange * maxRange) {
        best = drop;
        break; // Freshest matching drop
      }
    }
    return best;
  }

  public reset(): void {
    for (const decal of this.decalPool) {
      decal.setEnabled(false);
    }
    this.nextDecalIndex = 0;
    for (const p of this.particles) {
      p.active = false;
      p.mesh.setEnabled(false);
    }
    this.playerBloodTrail.length = 0;
  }
}
