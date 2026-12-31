import { Scene } from '@babylonjs/core/scene';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { CameraMode, WeaponType } from '../core/Types';

/**
 * Dual-perspective Survivor Visual Rig:
 * - TPS Mode: Articulated Containment Survivor body + shoulder flashlight + visible crimson Laser Sight.
 * - FPS Mode: First-person 3D weapon viewmodel (Heavy Service Pistol & Pump-Action Shotgun) attached to camera.
 */
export class PlayerModel {
  private readonly scene: Scene;

  // TPS articulated body
  public readonly tpsRoot: TransformNode;
  private readonly tpsUpperBody: TransformNode;
  private readonly tpsLeftLeg: Mesh;
  private readonly tpsRightLeg: Mesh;
  private readonly tpsRightArm: TransformNode;
  private readonly tpsPistol: Mesh;
  private readonly tpsShotgun: Mesh;

  // TPS Laser Sight (beam + dot)
  private readonly laserBeam: Mesh;
  private readonly laserDot: Mesh;

  // FPS Viewmodel (attached to camera externally)
  public readonly fpsRoot: TransformNode;
  private readonly fpsPistolRoot: TransformNode;
  private readonly fpsPistolSlide: Mesh;
  private readonly fpsShotgunRoot: TransformNode;
  private readonly fpsShotgunPump: Mesh;
  private readonly muzzleSmoke: Mesh;
  private readonly muzzleSmokeMat: PBRMaterial;

  private walkCycle = 0;
  private recoilAmount = 0;
  private smokeAlpha = 0;
  private pumpAnim = 0;

  constructor(scene: Scene) {
    this.scene = scene;

    // Shared materials
    const suitMat = new PBRMaterial('mat_player_suit', this.scene);
    suitMat.albedoColor = new Color3(0.18, 0.21, 0.24);
    suitMat.roughness = 0.72;
    suitMat.metallic = 0.1;

    const armorMat = new PBRMaterial('mat_player_armor', this.scene);
    armorMat.albedoColor = new Color3(0.11, 0.12, 0.14);
    armorMat.roughness = 0.55;
    armorMat.metallic = 0.35;

    const visorMat = new PBRMaterial('mat_player_visor', this.scene);
    visorMat.albedoColor = new Color3(0.08, 0.16, 0.2);
    visorMat.emissiveColor = new Color3(0.06, 0.18, 0.22);
    visorMat.roughness = 0.15;
    visorMat.metallic = 0.8;

    const gunMetal = new PBRMaterial('mat_gun_metal', this.scene);
    gunMetal.albedoColor = new Color3(0.16, 0.17, 0.19);
    gunMetal.metallic = 0.82;
    gunMetal.roughness = 0.35;

    const gunWood = new PBRMaterial('mat_gun_wood', this.scene);
    gunWood.albedoColor = new Color3(0.32, 0.18, 0.1);
    gunWood.metallic = 0.05;
    gunWood.roughness = 0.72;

    // --- TPS SURVIVOR RIG ---
    this.tpsRoot = new TransformNode('player_tps_root', this.scene);
    this.tpsUpperBody = new TransformNode('player_tps_upper', this.scene);
    this.tpsUpperBody.parent = this.tpsRoot;
    this.tpsUpperBody.position.set(0, 0.92, 0);

    const torso = MeshBuilder.CreateBox(
      'p_torso',
      { width: 0.44, height: 0.58, depth: 0.25 },
      this.scene
    );
    torso.parent = this.tpsUpperBody;
    torso.position.set(0, 0.28, 0);
    torso.material = suitMat;
    torso.isPickable = false;

    const vest = MeshBuilder.CreateBox(
      'p_vest',
      { width: 0.47, height: 0.42, depth: 0.29 },
      this.scene
    );
    vest.parent = this.tpsUpperBody;
    vest.position.set(0, 0.32, 0);
    vest.material = armorMat;
    vest.isPickable = false;

    const pack = MeshBuilder.CreateBox(
      'p_pack',
      { width: 0.32, height: 0.4, depth: 0.18 },
      this.scene
    );
    pack.parent = this.tpsUpperBody;
    pack.position.set(0, 0.32, -0.2);
    pack.material = armorMat;
    pack.isPickable = false;

    const head = MeshBuilder.CreateSphere('p_head', { diameter: 0.28 }, this.scene);
    head.parent = this.tpsUpperBody;
    head.position.set(0, 0.72, 0.02);
    head.material = armorMat;
    head.isPickable = false;

    const visor = MeshBuilder.CreateBox(
      'p_visor',
      { width: 0.22, height: 0.1, depth: 0.12 },
      this.scene
    );
    visor.parent = head;
    visor.position.set(0, 0.01, 0.1);
    visor.material = visorMat;
    visor.isPickable = false;

    const leftArm = MeshBuilder.CreateBox(
      'p_left_arm',
      { width: 0.13, height: 0.48, depth: 0.13 },
      this.scene
    );
    leftArm.parent = this.tpsUpperBody;
    leftArm.position.set(-0.28, 0.34, 0.16);
    leftArm.rotation.x = Math.PI * 0.35;
    leftArm.rotation.y = 0.32;
    leftArm.material = suitMat;
    leftArm.isPickable = false;

    this.tpsRightArm = new TransformNode('p_right_arm_node', this.scene);
    this.tpsRightArm.parent = this.tpsUpperBody;
    this.tpsRightArm.position.set(0.28, 0.46, 0.06);

    const rightArmMesh = MeshBuilder.CreateBox(
      'p_right_arm',
      { width: 0.13, height: 0.13, depth: 0.48 },
      this.scene
    );
    rightArmMesh.parent = this.tpsRightArm;
    rightArmMesh.position.set(0, -0.02, 0.22);
    rightArmMesh.material = suitMat;
    rightArmMesh.isPickable = false;

    this.tpsPistol = MeshBuilder.CreateBox(
      'tps_pistol',
      { width: 0.05, height: 0.11, depth: 0.26 },
      this.scene
    );
    this.tpsPistol.parent = this.tpsRightArm;
    this.tpsPistol.position.set(-0.02, 0.02, 0.5);
    this.tpsPistol.material = gunMetal;
    this.tpsPistol.isPickable = false;

    this.tpsShotgun = MeshBuilder.CreateBox(
      'tps_shotgun',
      { width: 0.07, height: 0.11, depth: 0.78 },
      this.scene
    );
    this.tpsShotgun.parent = this.tpsRightArm;
    this.tpsShotgun.position.set(-0.04, 0.02, 0.58);
    this.tpsShotgun.material = gunMetal;
    this.tpsShotgun.isPickable = false;
    this.tpsShotgun.setEnabled(false);

    this.tpsLeftLeg = MeshBuilder.CreateBox(
      'p_left_leg',
      { width: 0.16, height: 0.86, depth: 0.17 },
      this.scene
    );
    this.tpsLeftLeg.parent = this.tpsRoot;
    this.tpsLeftLeg.position.set(-0.13, 0.43, 0);
    this.tpsLeftLeg.material = suitMat;
    this.tpsLeftLeg.isPickable = false;

    this.tpsRightLeg = MeshBuilder.CreateBox(
      'p_right_leg',
      { width: 0.16, height: 0.86, depth: 0.17 },
      this.scene
    );
    this.tpsRightLeg.parent = this.tpsRoot;
    this.tpsRightLeg.position.set(0.13, 0.43, 0);
    this.tpsRightLeg.material = suitMat;
    this.tpsRightLeg.isPickable = false;

    // --- TPS LASER SIGHT ---
    const laserMat = new PBRMaterial('mat_laser', this.scene);
    laserMat.albedoColor = new Color3(1, 0.08, 0.08);
    laserMat.emissiveColor = new Color3(1, 0.06, 0.06);
    laserMat.alpha = 0.42;
    laserMat.unlit = true;

    this.laserBeam = MeshBuilder.CreateCylinder(
      'tps_laser_beam',
      { height: 1, diameter: 0.008, tessellation: 6 },
      this.scene
    );
    this.laserBeam.material = laserMat;
    this.laserBeam.isPickable = false;
    this.laserBeam.setEnabled(false);

    const dotMat = new PBRMaterial('mat_laser_dot', this.scene);
    dotMat.albedoColor = new Color3(1, 0.15, 0.15);
    dotMat.emissiveColor = new Color3(1, 0.12, 0.12);
    dotMat.unlit = true;

    this.laserDot = MeshBuilder.CreateSphere('tps_laser_dot', { diameter: 0.055 }, this.scene);
    this.laserDot.material = dotMat;
    this.laserDot.isPickable = false;
    this.laserDot.setEnabled(false);

    // --- FPS 3D WEAPON VIEWMODEL ---
    this.fpsRoot = new TransformNode('fps_viewmodel_root', this.scene);

    // Heavy Service Pistol viewmodel
    this.fpsPistolRoot = new TransformNode('fps_pistol_root', this.scene);
    this.fpsPistolRoot.parent = this.fpsRoot;

    const pGrip = MeshBuilder.CreateBox(
      'fps_p_grip',
      { width: 0.044, height: 0.13, depth: 0.065 },
      this.scene
    );
    pGrip.parent = this.fpsPistolRoot;
    pGrip.position.set(0, -0.07, -0.05);
    pGrip.rotation.x = 0.22;
    pGrip.material = armorMat;
    pGrip.isPickable = false;

    const pFrame = MeshBuilder.CreateBox(
      'fps_p_frame',
      { width: 0.046, height: 0.04, depth: 0.24 },
      this.scene
    );
    pFrame.parent = this.fpsPistolRoot;
    pFrame.position.set(0, -0.005, 0.04);
    pFrame.material = armorMat;
    pFrame.isPickable = false;

    this.fpsPistolSlide = MeshBuilder.CreateBox(
      'fps_p_slide',
      { width: 0.048, height: 0.048, depth: 0.25 },
      this.scene
    );
    this.fpsPistolSlide.parent = this.fpsPistolRoot;
    this.fpsPistolSlide.position.set(0, 0.032, 0.042);
    this.fpsPistolSlide.material = gunMetal;
    this.fpsPistolSlide.isPickable = false;

    // Iron sight glowing front dot
    const sightMat = new PBRMaterial('mat_ironsight', this.scene);
    sightMat.albedoColor = new Color3(0.2, 1.0, 0.45);
    sightMat.emissiveColor = new Color3(0.2, 1.0, 0.45);
    sightMat.unlit = true;

    const frontSight = MeshBuilder.CreateBox(
      'fps_p_sight',
      { width: 0.008, height: 0.012, depth: 0.01 },
      this.scene
    );
    frontSight.parent = this.fpsPistolSlide;
    frontSight.position.set(0, 0.028, 0.115);
    frontSight.material = sightMat;
    frontSight.isPickable = false;

    // Pump-Action Shotgun viewmodel
    this.fpsShotgunRoot = new TransformNode('fps_shotgun_root', this.scene);
    this.fpsShotgunRoot.parent = this.fpsRoot;
    this.fpsShotgunRoot.setEnabled(false);

    const sReceiver = MeshBuilder.CreateBox(
      'fps_s_recv',
      { width: 0.068, height: 0.088, depth: 0.34 },
      this.scene
    );
    sReceiver.parent = this.fpsShotgunRoot;
    sReceiver.position.set(0, -0.01, -0.04);
    sReceiver.material = gunMetal;
    sReceiver.isPickable = false;

    const sBarrel = MeshBuilder.CreateCylinder(
      'fps_s_barrel',
      { height: 0.56, diameter: 0.036, tessellation: 10 },
      this.scene
    );
    sBarrel.parent = this.fpsShotgunRoot;
    sBarrel.rotation.x = Math.PI * 0.5;
    sBarrel.position.set(0, 0.024, 0.38);
    sBarrel.material = gunMetal;
    sBarrel.isPickable = false;

    const sTube = MeshBuilder.CreateCylinder(
      'fps_s_tube',
      { height: 0.46, diameter: 0.032, tessellation: 10 },
      this.scene
    );
    sTube.parent = this.fpsShotgunRoot;
    sTube.rotation.x = Math.PI * 0.5;
    sTube.position.set(0, -0.014, 0.33);
    sTube.material = armorMat;
    sTube.isPickable = false;

    this.fpsShotgunPump = MeshBuilder.CreateBox(
      'fps_s_pump',
      { width: 0.064, height: 0.062, depth: 0.2 },
      this.scene
    );
    this.fpsShotgunPump.parent = this.fpsShotgunRoot;
    this.fpsShotgunPump.position.set(0, -0.018, 0.34);
    this.fpsShotgunPump.material = gunWood;
    this.fpsShotgunPump.isPickable = false;

    const sBead = MeshBuilder.CreateSphere('fps_s_bead', { diameter: 0.012 }, this.scene);
    sBead.parent = this.fpsShotgunRoot;
    sBead.position.set(0, 0.046, 0.64);
    sBead.material = sightMat;
    sBead.isPickable = false;

    // Shotgun muzzle smoke puff
    this.muzzleSmokeMat = new PBRMaterial('mat_muzzle_smoke', this.scene);
    this.muzzleSmokeMat.albedoColor = new Color3(0.68, 0.68, 0.72);
    this.muzzleSmokeMat.alpha = 0;
    this.muzzleSmokeMat.unlit = true;

    this.muzzleSmoke = MeshBuilder.CreateSphere(
      'fps_muzzle_smoke',
      { diameter: 0.22, segments: 6 },
      this.scene
    );
    this.muzzleSmoke.parent = this.fpsRoot;
    this.muzzleSmoke.position.set(0, 0.05, 0.78);
    this.muzzleSmoke.material = this.muzzleSmokeMat;
    this.muzzleSmoke.isPickable = false;
    this.muzzleSmoke.setEnabled(false);
  }

  public setMode(mode: CameraMode): void {
    const isTps = mode === 'TPS';
    this.tpsRoot.setEnabled(isTps);
    this.fpsRoot.setEnabled(!isTps);
    if (!isTps) {
      this.laserBeam.setEnabled(false);
      this.laserDot.setEnabled(false);
    }
  }

  public setWeapon(weapon: WeaponType): void {
    const isShotgun = weapon === 'shotgun';
    this.fpsPistolRoot.setEnabled(!isShotgun);
    this.fpsShotgunRoot.setEnabled(isShotgun);
    this.tpsPistol.setEnabled(!isShotgun);
    this.tpsShotgun.setEnabled(isShotgun);
  }

  public triggerRecoil(isShotgun: boolean): void {
    this.recoilAmount = isShotgun ? 1.0 : 0.55;
    if (isShotgun) {
      this.smokeAlpha = 0.62;
      this.pumpAnim = 1.0;
      this.muzzleSmoke.setEnabled(true);
      this.muzzleSmoke.scaling.set(0.6, 0.6, 0.6);
    }
  }

  public updateLaser(active: boolean, origin: Vector3, target: Vector3): void {
    if (!active) {
      this.laserBeam.setEnabled(false);
      this.laserDot.setEnabled(false);
      return;
    }
    const diff = target.subtract(origin);
    const len = diff.length();
    if (len < 0.15) {
      this.laserBeam.setEnabled(false);
      this.laserDot.setEnabled(false);
      return;
    }
    this.laserBeam.setEnabled(true);
    this.laserDot.setEnabled(true);

    this.laserBeam.position.copyFrom(origin).addInPlace(diff.scale(0.5));
    this.laserBeam.scaling.set(1, len, 1);
    // Align Y-axis cylinder to diff direction
    const dir = diff.scale(1 / len);
    const up = Vector3.Up();
    const dot = Vector3.Dot(up, dir);
    if (Math.abs(dot) < 0.999) {
      const axis = Vector3.Cross(up, dir).normalize();
      const angle = Math.acos(Math.max(-1, Math.min(1, dot)));
      this.laserBeam.rotationQuaternion = null;
      this.laserBeam.rotation.set(0, 0, 0);
      this.laserBeam.rotate(axis, angle);
    }
    this.laserDot.position.copyFrom(target).subtractInPlace(dir.scale(0.03));
  }

  public getTpsMuzzleWorldPosition(): Vector3 {
    const activeMesh = this.tpsShotgun.isEnabled() ? this.tpsShotgun : this.tpsPistol;
    activeMesh.computeWorldMatrix(true);
    const forward = activeMesh.getDirection(Vector3.Forward());
    return activeMesh.getAbsolutePosition().add(forward.scale(0.25));
  }

  public update(
    dt: number,
    playerPos: Vector3,
    yaw: number,
    pitch: number,
    moveSpeed: number,
    crouched: boolean,
    limping: boolean,
    adsFactor: number,
    healing: boolean,
    reloading: boolean,
    swayX: number,
    swayY: number
  ): void {
    // Decay recoil & shotgun pump animation
    this.recoilAmount = Math.max(0, this.recoilAmount - dt * 6.5);
    this.pumpAnim = Math.max(0, this.pumpAnim - dt * 2.2);

    if (this.smokeAlpha > 0) {
      this.smokeAlpha = Math.max(0, this.smokeAlpha - dt * 1.1);
      this.muzzleSmokeMat.alpha = this.smokeAlpha;
      const sc = 0.6 + (0.62 - this.smokeAlpha) * 2.6;
      this.muzzleSmoke.scaling.set(sc, sc, sc);
      this.muzzleSmoke.position.y = 0.05 + (0.62 - this.smokeAlpha) * 0.28;
      if (this.smokeAlpha <= 0.01) this.muzzleSmoke.setEnabled(false);
    }

    if (moveSpeed > 0.15) {
      this.walkCycle += dt * (crouched ? 5.2 : limping ? 6.5 : 9.4);
    } else {
      this.walkCycle += dt * 1.6;
    }

    // --- Update TPS Body ---
    this.tpsRoot.position.copyFrom(playerPos);
    this.tpsRoot.rotation.y = yaw;
    this.tpsUpperBody.position.y = crouched ? 0.64 : 0.92;
    this.tpsUpperBody.rotation.z = limping ? Math.sin(this.walkCycle) * 0.14 : 0;
    this.tpsRightArm.rotation.x = pitch - this.recoilAmount * 0.35 + (healing ? 0.85 : 0);

    const legSwing = moveSpeed > 0.15 ? Math.sin(this.walkCycle) * (limping ? 0.42 : 0.55) : 0;
    this.tpsLeftLeg.rotation.x = legSwing;
    this.tpsRightLeg.rotation.x = limping ? -Math.abs(legSwing) * 0.35 : -legSwing;

    // --- Update FPS Viewmodel ---
    const hipX = 0.24;
    const hipY = -0.22;
    const hipZ = 0.46;
    const adsX = 0.0;
    const adsY = -0.105;
    const adsZ = 0.36;

    const bobAmp = moveSpeed > 0.15 ? (1 - adsFactor * 0.7) * 0.016 : 0.003;
    const bobX = Math.cos(this.walkCycle) * bobAmp;
    const bobY = Math.abs(Math.sin(this.walkCycle)) * bobAmp;

    const lowerOffset = healing ? -0.34 : reloading ? -0.16 : 0;
    const targetX = hipX + (adsX - hipX) * adsFactor + bobX + swayX * 0.45;
    const targetY = hipY + (adsY - hipY) * adsFactor - bobY + lowerOffset + swayY * 0.45;
    const targetZ = hipZ + (adsZ - hipZ) * adsFactor - this.recoilAmount * 0.07;

    this.fpsRoot.position.set(targetX, targetY, targetZ);
    this.fpsRoot.rotation.set(
      -this.recoilAmount * 0.28 + (healing ? 0.65 : reloading ? 0.28 : 0),
      swayX * 0.35,
      limping ? Math.sin(this.walkCycle) * 0.07 : 0
    );

    // Pistol slide blowback & shotgun pump cycle
    this.fpsPistolSlide.position.z = 0.042 - this.recoilAmount * 0.048;
    const pumpCycle = this.pumpAnim > 0.2 && this.pumpAnim < 0.75 ? Math.sin(((this.pumpAnim - 0.2) / 0.55) * Math.PI) : 0;
    this.fpsShotgunPump.position.z = 0.34 - pumpCycle * 0.11;
  }
}
