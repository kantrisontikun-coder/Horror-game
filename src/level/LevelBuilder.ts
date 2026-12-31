import { Scene } from '@babylonjs/core/scene';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { PointLight } from '@babylonjs/core/Lights/pointLight';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { MaterialBank } from '../core/ProceduralTextures';
import type { BoxCollider2D, InteractableItem, ObjectiveMarkerData } from '../core/Types';
import type { GoreSystem } from '../entities/GoreSystem';

export interface WoodenBarricade {
  id: string;
  position: Vector3;
  hp: number;
  maxHp: number;
  broken: boolean;
  collider: BoxCollider2D;
  planks: Mesh[];
}

export interface NavWaypoint {
  id: number;
  position: Vector3;
  neighbors: number[];
  barricadeId?: string;
  isSafeRoom?: boolean;
}

interface FlickerLight {
  light: PointLight;
  baseIntensity: number;
  phase: number;
  speed: number;
}

export interface LevelCallbacks {
  onOpenClipboard: () => void;
  onToggleSafeDoor: () => void;
  onTryExtraction: () => void;
  onPickupFuse: (fuseIndex: 1 | 2) => void;
  onPickupShotgun: () => void;
  onPickupAmmo: (type: 'pistol' | 'shotgun', amount: number) => void;
  onPickupBandage: (amount: number) => void;
  onPickupTrap: () => void;
  onPickupDecoy: () => void;
}

export class LevelBuilder {
  private readonly scene: Scene;
  private readonly materials: MaterialBank;
  private readonly gore: GoreSystem;
  private readonly callbacks: LevelCallbacks;

  public readonly colliders: BoxCollider2D[] = [];
  public readonly barricades: WoodenBarricade[] = [];
  public readonly interactables: InteractableItem[] = [];
  public readonly waypoints: NavWaypoint[] = [];
  public readonly objectiveMarkers: ObjectiveMarkerData[] = [];

  private readonly flickerLights: FlickerLight[] = [];
  private readonly pickupNodes: Map<string, TransformNode> = new Map();

  // Safe Room blast door state
  public safeDoorLocked = true;
  public safeDoorBreached = false;
  public safeDoorHp = 3; // True Form breaches in 3 heavy impacts
  private safeDoorMesh!: Mesh;
  private safeDoorCollider!: BoxCollider2D;
  private safeDoorLedMat!: PBRMaterial;
  private safeDoorTargetX = 0;

  // Extraction panel visual slots
  private fuseSlot1Mat!: PBRMaterial;
  private fuseSlot2Mat!: PBRMaterial;
  private extractionReadyMat!: PBRMaterial;

  // Static environmental blood streaks outside Safe Room (outside decal pool so always visible)
  private readonly staticMeshes: Mesh[] = [];

  constructor(
    scene: Scene,
    materials: MaterialBank,
    gore: GoreSystem,
    callbacks: LevelCallbacks
  ) {
    this.scene = scene;
    this.materials = materials;
    this.gore = gore;
    this.callbacks = callbacks;

    this.buildArchitecture();
    this.buildSafeRoomProps();
    this.buildCorpseClue();
    this.buildCablesAndSigns();
    this.buildBarricades();
    this.buildPickups();
    this.buildEmergencyLights();
    this.buildNavGraph();
    this.buildObjectiveMarkers();
  }

  private addWall(
    id: string,
    x1: number,
    z1: number,
    x2: number,
    z2: number,
    height = 3.4
  ): void {
    const minX = Math.min(x1, x2);
    const maxX = Math.max(x1, x2);
    const minZ = Math.min(z1, z2);
    const maxZ = Math.max(z1, z2);
    const w = maxX - minX;
    const d = maxZ - minZ;

    const wall = MeshBuilder.CreateBox(
      `wall_${id}`,
      { width: w, height, depth: d },
      this.scene
    );
    wall.position.set((minX + maxX) * 0.5, height * 0.5, (minZ + maxZ) * 0.5);
    wall.material = this.materials.concreteWall;
    wall.receiveShadows = true;
    wall.checkCollisions = false;
    wall.isPickable = true;
    wall.metadata = { surface: 'wall' };
    this.staticMeshes.push(wall);

    this.colliders.push({
      id: `wall_${id}`,
      minX,
      maxX,
      minZ,
      maxZ,
      active: true,
      tag: 'wall',
    });
  }

  private addCrateProp(id: string, x: number, z: number, w: number, h: number, d: number): void {
    const box = MeshBuilder.CreateBox(`prop_${id}`, { width: w, height: h, depth: d }, this.scene);
    box.position.set(x, h * 0.5, z);
    box.material = this.materials.crateMat;
    box.isPickable = true;
    box.metadata = { surface: 'prop' };
    this.staticMeshes.push(box);

    this.colliders.push({
      id: `prop_${id}`,
      minX: x - w * 0.5,
      maxX: x + w * 0.5,
      minZ: z - d * 0.5,
      maxZ: z + d * 0.5,
      active: true,
      tag: 'prop',
    });
  }

  private buildArchitecture(): void {
    // Main floor & ceiling covering [-20.2, 20.2] x [-10.2, 25.2]
    const floor = MeshBuilder.CreateGround(
      'floor_main',
      { width: 41, height: 36 },
      this.scene
    );
    floor.position.set(0, 0, 7.5);
    floor.material = this.materials.concreteFloor;
    floor.receiveShadows = true;
    floor.isPickable = true;
    floor.metadata = { surface: 'floor' };

    const ceiling = MeshBuilder.CreatePlane(
      'ceiling_main',
      { width: 41, height: 36 },
      this.scene
    );
    ceiling.position.set(0, 3.4, 7.5);
    ceiling.rotation.x = -Math.PI * 0.5;
    ceiling.material = this.materials.ceiling;
    ceiling.isPickable = false;

    const T = 0.6; // Wall thickness

    // Outer perimeter walls
    this.addWall('sr_south', -4.8, -10.1, 4.8, -9.5);
    this.addWall('sr_west', -5.1, -10.1, -4.5, -1.2);
    this.addWall('sr_east', 4.5, -10.1, 5.1, -1.2);

    this.addWall('outer_south_l', -20.1, -2.1, -4.5, -1.5);
    this.addWall('outer_south_r', 4.5, -2.1, 20.1, -1.5);
    this.addWall('outer_west', -20.1, -2.1, -19.5, 25.1);
    this.addWall('outer_east', 19.5, -2.1, 20.1, 25.1);
    this.addWall('outer_north', -20.1, 24.5, 20.1, 25.1);

    // Safe Room North Wall with 2.6m doorway [-1.3, +1.3]
    this.addWall('sr_north_l', -4.8, -1.8, -1.3, -1.2);
    this.addWall('sr_north_r', 1.3, -1.8, 4.8, -1.2);

    // Main Hub North Wall (Z = 4.5) with 3.0m doorway [-1.5, +1.5] (Barricade #1)
    this.addWall('hub_north_l', -12.3, 4.5 - T * 0.5, -1.5, 4.5 + T * 0.5);
    this.addWall('hub_north_r', 1.5, 4.5 - T * 0.5, 12.3, 4.5 + T * 0.5);

    // Wing A / Central Divider (X = -12.0): gaps at [0.2, 3.2] (open) & [9.5, 12.5] (Barricade #3)
    this.addWall('wingA_div_s', -12.0 - T * 0.5, -1.8, -12.0 + T * 0.5, 0.2);
    this.addWall('wingA_div_m', -12.0 - T * 0.5, 3.2, -12.0 + T * 0.5, 9.5);
    this.addWall('wingA_div_n', -12.0 - T * 0.5, 12.5, -12.0 + T * 0.5, 15.8);

    // Wing B / Central Divider (X = +12.0): gaps at [0.2, 3.2] (open) & [9.5, 12.5] (Barricade #2)
    this.addWall('wingB_div_s', 12.0 - T * 0.5, -1.8, 12.0 + T * 0.5, 0.2);
    this.addWall('wingB_div_m', 12.0 - T * 0.5, 3.2, 12.0 + T * 0.5, 9.5);
    this.addWall('wingB_div_n', 12.0 - T * 0.5, 12.5, 12.0 + T * 0.5, 15.8);

    // Wing A Armory -> Generator Bay A partial archway (Z = 13.5)
    this.addWall('wingA_arch_w', -19.8, 13.2, -17.6, 13.8);
    this.addWall('wingA_arch_e', -13.4, 13.2, -11.7, 13.8);

    // Wing B Medical -> Substation B partial archway (Z = 13.5)
    this.addWall('wingB_arch_w', 11.7, 13.2, 13.4, 13.8);
    this.addWall('wingB_arch_e', 17.6, 13.2, 19.8, 13.8);

    // North Junction South Wall (Z = 15.5) with 4.0m central chokepoint [-2.0, +2.0]
    this.addWall('nj_south_l', -12.3, 15.2, -2.0, 15.8);
    this.addWall('nj_south_r', 2.0, 15.2, 12.3, 15.8);

    // North Junction West & East Dividers (X = ±10.0) with open passages at Z ∈ [19.0, 22.5]
    this.addWall('nj_west_s', -10.3, 15.2, -9.7, 19.0);
    this.addWall('nj_west_n', -10.3, 22.5, -9.7, 24.8);
    this.addWall('nj_east_s', 9.7, 15.2, 10.3, 19.0);
    this.addWall('nj_east_n', 9.7, 22.5, 10.3, 24.8);

    // Central Bypass sightline pillars (creates tense industrial cover & loop lanes)
    this.addWall('pillar_c_w', -5.4, 8.0, -2.8, 12.2);
    this.addWall('pillar_c_e', 2.8, 8.0, 5.4, 12.2);

    // Industrial crates & cover props
    this.addCrateProp('hub_crate_1', -6.8, 2.8, 1.4, 1.3, 1.2);
    this.addCrateProp('hub_crate_2', 7.2, 2.6, 1.6, 1.2, 1.2);
    this.addCrateProp('armory_table', -16.8, 3.2, 1.3, 0.85, 2.8);
    this.addCrateProp('med_table', 17.2, 4.4, 1.3, 0.85, 3.4);
    this.addCrateProp('gen_machinery', -14.8, 21.8, 2.2, 2.1, 1.8);
    this.addCrateProp('sub_machinery', 14.8, 21.8, 2.2, 2.1, 1.8);
    this.addCrateProp('nj_crate', 0.0, 19.8, 2.0, 1.2, 1.3);
  }

  private buildSafeRoomProps(): void {
    // Heavy sliding blast door at X = 0, Z = -1.5
    this.safeDoorMesh = MeshBuilder.CreateBox(
      'safe_room_door',
      { width: 2.7, height: 3.1, depth: 0.34 },
      this.scene
    );
    this.safeDoorMesh.position.set(0, 1.55, -1.5);
    this.safeDoorMesh.material = this.materials.safeDoorMetal;
    this.safeDoorMesh.isPickable = true;
    this.safeDoorMesh.metadata = { surface: 'door' };

    this.safeDoorCollider = {
      id: 'safe_door_col',
      minX: -1.35,
      maxX: 1.35,
      minZ: -1.8,
      maxZ: -1.2,
      active: true,
      tag: 'safeDoor',
    };
    this.colliders.push(this.safeDoorCollider);

    // Door Lock LED indicator (both sides)
    this.safeDoorLedMat = new PBRMaterial('mat_door_led', this.scene);
    this.safeDoorLedMat.albedoColor = new Color3(0.9, 0.12, 0.12);
    this.safeDoorLedMat.emissiveColor = new Color3(0.9, 0.12, 0.12);
    this.safeDoorLedMat.roughness = 0.25;

    for (const zSide of [-1.95, -1.05]) {
      const panel = MeshBuilder.CreateBox(
        `door_panel_${zSide}`,
        { width: 0.3, height: 0.45, depth: 0.12 },
        this.scene
      );
      panel.position.set(1.65, 1.35, zSide);
      panel.material = this.materials.rustedMetal;

      const led = MeshBuilder.CreateSphere(`door_led_${zSide}`, { diameter: 0.12 }, this.scene);
      led.position.set(1.65, 1.46, zSide + (zSide < -1.5 ? -0.07 : 0.07));
      led.material = this.safeDoorLedMat;
    }

    this.interactables.push({
      id: 'safe_door_control',
      label: 'UNLOCK & OPEN SAFE ROOM DOOR',
      position: new Vector3(1.5, 1.3, -1.5),
      radius: 2.35,
      active: true,
      kind: 'safeDoor',
      onInteract: () => this.callbacks.onToggleSafeDoor(),
    });

    // Safe Room desk + Diegetic Clipboard prop
    this.addCrateProp('sr_desk', -2.6, -5.0, 1.8, 0.85, 0.9);
    const clip = MeshBuilder.CreateBox(
      'clipboard_prop',
      { width: 0.34, height: 0.04, depth: 0.44 },
      this.scene
    );
    clip.position.set(-2.5, 0.88, -5.0);
    clip.rotation.y = 0.28;
    const clipMat = new PBRMaterial('mat_clipboard', this.scene);
    clipMat.albedoColor = new Color3(0.84, 0.82, 0.74);
    clipMat.emissiveColor = new Color3(0.18, 0.16, 0.12);
    clipMat.roughness = 0.75;
    clip.material = clipMat;

    this.interactables.push({
      id: 'sr_clipboard',
      label: 'READ LOCKDOWN CLIPBOARD',
      position: new Vector3(-2.5, 0.9, -5.0),
      radius: 2.2,
      active: true,
      kind: 'clipboard',
      onInteract: () => this.callbacks.onOpenClipboard(),
    });

    // Safe Room Extraction Lift Switch & Dual Fuse Slots on South Wall
    const extBox = MeshBuilder.CreateBox(
      'extraction_panel',
      { width: 1.5, height: 1.7, depth: 0.35 },
      this.scene
    );
    extBox.position.set(2.2, 1.35, -9.28);
    extBox.material = this.materials.rustedMetal;

    this.fuseSlot1Mat = new PBRMaterial('mat_slot_1', this.scene);
    this.fuseSlot1Mat.albedoColor = new Color3(0.25, 0.06, 0.06);
    this.fuseSlot1Mat.emissiveColor = new Color3(0.35, 0.04, 0.04);
    this.fuseSlot1Mat.roughness = 0.3;

    this.fuseSlot2Mat = new PBRMaterial('mat_slot_2', this.scene);
    this.fuseSlot2Mat.albedoColor = new Color3(0.25, 0.06, 0.06);
    this.fuseSlot2Mat.emissiveColor = new Color3(0.35, 0.04, 0.04);
    this.fuseSlot2Mat.roughness = 0.3;

    this.extractionReadyMat = new PBRMaterial('mat_ext_ready', this.scene);
    this.extractionReadyMat.albedoColor = new Color3(0.45, 0.08, 0.08);
    this.extractionReadyMat.emissiveColor = new Color3(0.45, 0.06, 0.06);
    this.extractionReadyMat.roughness = 0.3;

    const slot1 = MeshBuilder.CreateCylinder(
      'fuse_slot_1',
      { height: 0.36, diameter: 0.14 },
      this.scene
    );
    slot1.position.set(1.85, 1.55, -9.08);
    slot1.material = this.fuseSlot1Mat;

    const slot2 = MeshBuilder.CreateCylinder(
      'fuse_slot_2',
      { height: 0.36, diameter: 0.14 },
      this.scene
    );
    slot2.position.set(2.55, 1.55, -9.08);
    slot2.material = this.fuseSlot2Mat;

    const switchBeacon = MeshBuilder.CreateBox(
      'extraction_beacon',
      { width: 0.65, height: 0.22, depth: 0.16 },
      this.scene
    );
    switchBeacon.position.set(2.2, 2.02, -9.08);
    switchBeacon.material = this.extractionReadyMat;

    this.interactables.push({
      id: 'sr_extraction',
      label: 'EXTRACTION SWITCH (REQUIRES 2/2 FUSES)',
      position: new Vector3(2.2, 1.3, -8.8),
      radius: 2.5,
      active: true,
      kind: 'extraction',
      onInteract: () => this.callbacks.onTryExtraction(),
    });

    // Warm dim amber Safe Room ceiling light (calibrated for Babylon PBR)
    const srLight = new PointLight('light_saferoom', new Vector3(0, 2.95, -5.6), this.scene);
    srLight.diffuse = new Color3(0.95, 0.78, 0.48);
    srLight.specular = new Color3(0.8, 0.68, 0.45);
    srLight.intensity = 4.8;
    srLight.range = 12.5;
  }

  private buildCorpseClue(): void {
    // Gruesome environmental storytelling clue right outside Safe Room door
    const root = new TransformNode('corpse_clue_root', this.scene);
    root.position.set(0.55, 0, 2.15);
    root.rotation.y = 0.42;

    const torso = MeshBuilder.CreateBox(
      'corpse_torso',
      { width: 0.56, height: 0.28, depth: 0.78 },
      this.scene
    );
    torso.parent = root;
    torso.position.set(0, 0.16, 0);
    torso.material = this.materials.corpseSuit;

    const head = MeshBuilder.CreateSphere('corpse_head', { diameter: 0.3 }, this.scene);
    head.parent = root;
    head.position.set(0.06, 0.2, 0.52);
    head.material = this.materials.corpseSuit;

    const armL = MeshBuilder.CreateBox(
      'corpse_arm_l',
      { width: 0.14, height: 0.14, depth: 0.68 },
      this.scene
    );
    armL.parent = root;
    armL.position.set(-0.42, 0.1, 0.24);
    armL.rotation.y = -0.55;
    armL.material = this.materials.corpseSuit;

    const armR = MeshBuilder.CreateBox(
      'corpse_arm_r',
      { width: 0.14, height: 0.14, depth: 0.62 },
      this.scene
    );
    armR.parent = root;
    armR.position.set(0.38, 0.1, -0.15);
    armR.rotation.y = 0.75;
    armR.material = this.materials.corpseSuit;

    const legL = MeshBuilder.CreateBox(
      'corpse_leg_l',
      { width: 0.18, height: 0.18, depth: 0.76 },
      this.scene
    );
    legL.parent = root;
    legL.position.set(-0.16, 0.1, -0.68);
    legL.rotation.y = 0.18;
    legL.material = this.materials.corpseSuit;

    const legR = MeshBuilder.CreateBox(
      'corpse_leg_r',
      { width: 0.18, height: 0.18, depth: 0.76 },
      this.scene
    );
    legR.parent = root;
    legR.position.set(0.18, 0.1, -0.64);
    legR.rotation.y = -0.25;
    legR.material = this.materials.corpseSuit;

    // Permanent glossy blood drag streaks leading from Safe Room threshold to corpse & toward West
    const streakPoints = [
      { x: 0.05, z: -0.35, sx: 0.9, sy: 1.5, yaw: 0.18 },
      { x: 0.25, z: 0.65, sx: 1.15, sy: 1.75, yaw: 0.25 },
      { x: 0.55, z: 1.85, sx: 1.9, sy: 1.95, yaw: 0.7 },
      { x: 0.95, z: 2.55, sx: 1.5, sy: 1.3, yaw: 1.1 },
      { x: -0.45, z: 2.65, sx: 1.3, sy: 1.7, yaw: -0.8 },
    ];
    streakPoints.forEach((s, idx) => {
      const p = MeshBuilder.CreatePlane(
        `clue_blood_${idx}`,
        { width: s.sx, height: s.sy },
        this.scene
      );
      p.position.set(s.x, 0.014 + idx * 0.001, s.z);
      p.rotation.x = Math.PI * 0.5;
      p.rotation.y = s.yaw;
      p.material = this.materials.bloodDecals[idx % this.materials.bloodDecals.length];
      p.isPickable = false;
    });
  }

  private buildCablesAndSigns(): void {
    const addCable = (
      name: string,
      x1: number,
      z1: number,
      x2: number,
      z2: number,
      mat: PBRMaterial
    ) => {
      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      const cable = MeshBuilder.CreateBox(
        `cable_${name}`,
        { width: 0.09, height: 0.035, depth: len },
        this.scene
      );
      cable.position.set((x1 + x2) * 0.5, 0.02, (z1 + z2) * 0.5);
      cable.rotation.y = Math.atan2(dx, dz);
      cable.material = mat;
      cable.isPickable = false;
    };

    // Yellow Cable -> Wing A Generator Bay (Fuse #1)
    addCable('y1', -0.9, -1.2, -0.9, 1.5, this.materials.cableYellow);
    addCable('y2', -0.9, 1.5, -14.8, 1.5, this.materials.cableYellow);
    addCable('y3', -14.8, 1.5, -14.8, 15.2, this.materials.cableYellow);
    addCable('y4', -14.8, 15.2, -17.6, 22.0, this.materials.cableYellow);

    // Cyan Cable -> Wing B Substation (Fuse #2)
    addCable('c1', 0.9, -1.2, 0.9, 1.5, this.materials.cableCyan);
    addCable('c2', 0.9, 1.5, 14.8, 1.5, this.materials.cableCyan);
    addCable('c3', 14.8, 1.5, 14.8, 15.2, this.materials.cableCyan);
    addCable('c4', 14.8, 15.2, 17.6, 22.0, this.materials.cableCyan);

    const addSign = (
      id: string,
      header: string,
      sub: string,
      accent: string,
      pos: Vector3,
      rotY: number
    ) => {
      const sign = MeshBuilder.CreatePlane(`sign_${id}`, { width: 2.2, height: 0.8 }, this.scene);
      sign.position.copyFrom(pos);
      sign.rotation.y = rotY;
      sign.material = this.materials.createSignMaterial(id, header, sub, accent);
      sign.isPickable = false;
    };

    addSign('wingA_dir', '← WING A', 'ARMORY & POWER FUSE #1', '#e0a928', new Vector3(-6.2, 2.35, 4.15), 0);
    addSign('wingB_dir', 'WING B →', 'MEDICAL & POWER FUSE #2', '#26bfd4', new Vector3(6.2, 2.35, 4.15), 0);
    addSign('safe_ext', 'EXTRACTION LIFT', 'INSERT 2 POWER FUSES', '#35c96e', new Vector3(2.2, 2.65, -9.42), Math.PI);
    addSign('safe_out', 'SAFE ROOM', 'HEAVY BLAST LOCK', '#35c96e', new Vector3(0, 2.85, -1.16), Math.PI);
    addSign('fuseA_sign', 'GENERATOR BAY A', 'BACKUP FUSE UNIT #1', '#e0a928', new Vector3(-17.8, 2.35, 24.42), 0);
    addSign('fuseB_sign', 'SUBSTATION B', 'BACKUP FUSE UNIT #2', '#26bfd4', new Vector3(17.8, 2.35, 24.42), 0);
  }

  private buildBarricades(): void {
    const specs = [
      { id: 'barricade_hub', x: 0, z: 4.5, horizontal: true, span: 2.9 },
      { id: 'barricade_wingB', x: 12.0, z: 11.0, horizontal: false, span: 2.9 },
      { id: 'barricade_wingA', x: -12.0, z: 11.0, horizontal: false, span: 2.9 },
    ];

    for (const spec of specs) {
      const planks: Mesh[] = [];
      const heights = [0.65, 1.35, 2.05, 2.65];
      heights.forEach((h, idx) => {
        const plank = MeshBuilder.CreateBox(
          `${spec.id}_plank_${idx}`,
          {
            width: spec.horizontal ? spec.span : 0.16,
            height: 0.34,
            depth: spec.horizontal ? 0.16 : spec.span,
          },
          this.scene
        );
        plank.position.set(spec.x, h, spec.z);
        plank.rotation.z = spec.horizontal ? (idx % 2 === 0 ? 0.04 : -0.05) : 0;
        plank.rotation.x = !spec.horizontal ? (idx % 2 === 0 ? 0.04 : -0.05) : 0;
        plank.material = this.materials.woodBarricade;
        plank.isPickable = true;
        plank.metadata = { surface: 'barricade', barricadeId: spec.id };
        planks.push(plank);
      });

      const halfW = spec.horizontal ? spec.span * 0.5 : 0.32;
      const halfD = spec.horizontal ? 0.32 : spec.span * 0.5;
      const collider: BoxCollider2D = {
        id: spec.id,
        minX: spec.x - halfW,
        maxX: spec.x + halfW,
        minZ: spec.z - halfD,
        maxZ: spec.z + halfD,
        active: true,
        tag: 'barricade',
      };
      this.colliders.push(collider);

      this.barricades.push({
        id: spec.id,
        position: new Vector3(spec.x, 1.3, spec.z),
        hp: 45,
        maxHp: 45,
        broken: false,
        collider,
        planks,
      });
    }
  }

  private createPickupVisual(
    id: string,
    pos: Vector3,
    color: Color3,
    shape: 'fuse' | 'gun' | 'box' | 'med' | 'trap' | 'decoy'
  ): TransformNode {
    const root = new TransformNode(`pickup_${id}`, this.scene);
    root.position.copyFrom(pos);

    const mat = new PBRMaterial(`mat_pickup_${id}`, this.scene);
    mat.albedoColor = color;
    mat.emissiveColor = color.scale(0.65);
    mat.roughness = 0.32;
    mat.metallic = 0.4;

    if (shape === 'fuse') {
      const cyl = MeshBuilder.CreateCylinder(
        `vis_${id}`,
        { height: 0.48, diameter: 0.16 },
        this.scene
      );
      cyl.parent = root;
      cyl.material = mat;
    } else if (shape === 'gun') {
      const barrel = MeshBuilder.CreateBox(
        `vis_${id}_b`,
        { width: 0.1, height: 0.12, depth: 0.95 },
        this.scene
      );
      barrel.parent = root;
      barrel.material = mat;
    } else if (shape === 'med') {
      const pack = MeshBuilder.CreateBox(
        `vis_${id}`,
        { width: 0.34, height: 0.14, depth: 0.24 },
        this.scene
      );
      pack.parent = root;
      pack.material = mat;
    } else if (shape === 'trap') {
      const ring = MeshBuilder.CreateTorus(
        `vis_${id}`,
        { diameter: 0.42, thickness: 0.06, tessellation: 14 },
        this.scene
      );
      ring.parent = root;
      ring.material = mat;
    } else if (shape === 'decoy') {
      const can = MeshBuilder.CreateCylinder(
        `vis_${id}`,
        { height: 0.24, diameter: 0.12 },
        this.scene
      );
      can.parent = root;
      can.material = mat;
    } else {
      const ammo = MeshBuilder.CreateBox(
        `vis_${id}`,
        { width: 0.28, height: 0.18, depth: 0.22 },
        this.scene
      );
      ammo.parent = root;
      ammo.material = mat;
    }

    this.pickupNodes.set(id, root);
    return root;
  }

  private buildPickups(): void {
    const addPickup = (
      id: string,
      label: string,
      pos: Vector3,
      color: Color3,
      shape: 'fuse' | 'gun' | 'box' | 'med' | 'trap' | 'decoy',
      kind: InteractableItem['kind'],
      action: () => void
    ) => {
      this.createPickupVisual(id, pos, color, shape);
      const item: InteractableItem = {
        id,
        label,
        position: pos.clone(),
        radius: 2.25,
        active: true,
        kind,
        onInteract: () => {
          if (!item.active) return;
          item.active = false;
          const node = this.pickupNodes.get(id);
          if (node) node.setEnabled(false);
          action();
        },
      };
      this.interactables.push(item);
    };

    // Power Fuse #1 (Wing A Generator Bay)
    addPickup(
      'fuse_1',
      'TAKE POWER FUSE #1 (WING A)',
      new Vector3(-17.8, 1.05, 22.2),
      new Color3(0.95, 0.72, 0.15),
      'fuse',
      'fuse',
      () => this.callbacks.onPickupFuse(1)
    );

    // Power Fuse #2 (Wing B Substation)
    addPickup(
      'fuse_2',
      'TAKE POWER FUSE #2 (WING B)',
      new Vector3(17.8, 1.05, 22.2),
      new Color3(0.18, 0.85, 0.95),
      'fuse',
      'fuse',
      () => this.callbacks.onPickupFuse(2)
    );

    // Pump-Action Shotgun (Wing A Armory table)
    addPickup(
      'pickup_shotgun',
      'TAKE PUMP-ACTION SHOTGUN (+5 SHELLS)',
      new Vector3(-16.8, 1.02, 2.5),
      new Color3(0.88, 0.36, 0.14),
      'gun',
      'shotgun',
      () => this.callbacks.onPickupShotgun()
    );

    // Shotgun Shells (Wing A Armory, Central Bypass, Substation B)
    addPickup(
      'shells_1',
      'TAKE SHOTGUN SHELLS (+6)',
      new Vector3(-16.8, 1.0, 4.0),
      new Color3(0.85, 0.18, 0.14),
      'box',
      'ammo_shotgun',
      () => this.callbacks.onPickupAmmo('shotgun', 6)
    );
    addPickup(
      'shells_2',
      'TAKE SHOTGUN SHELLS (+5)',
      new Vector3(0.0, 0.35, 10.2),
      new Color3(0.85, 0.18, 0.14),
      'box',
      'ammo_shotgun',
      () => this.callbacks.onPickupAmmo('shotgun', 5)
    );
    addPickup(
      'shells_3',
      'TAKE SHOTGUN SHELLS (+5)',
      new Vector3(14.5, 0.35, 18.8),
      new Color3(0.85, 0.18, 0.14),
      'box',
      'ammo_shotgun',
      () => this.callbacks.onPickupAmmo('shotgun', 5)
    );

    // Pistol Ammo Boxes
    addPickup(
      'pistol_ammo_1',
      'TAKE 9MM AMMO (+14)',
      new Vector3(17.2, 1.0, 5.4),
      new Color3(0.82, 0.72, 0.25),
      'box',
      'ammo_pistol',
      () => this.callbacks.onPickupAmmo('pistol', 14)
    );
    addPickup(
      'pistol_ammo_2',
      'TAKE 9MM AMMO (+14)',
      new Vector3(-14.5, 0.35, 18.5),
      new Color3(0.82, 0.72, 0.25),
      'box',
      'ammo_pistol',
      () => this.callbacks.onPickupAmmo('pistol', 14)
    );

    // Bandages / Tourniquets (Wing B Medical, Wing A Gen Bay, Central Bypass)
    addPickup(
      'med_1',
      'TAKE TRAUMA BANDAGES (+2)',
      new Vector3(17.2, 1.0, 3.3),
      new Color3(0.92, 0.92, 0.95),
      'med',
      'bandage',
      () => this.callbacks.onPickupBandage(2)
    );
    addPickup(
      'med_2',
      'TAKE TRAUMA BANDAGE (+1)',
      new Vector3(-18.2, 0.35, 16.5),
      new Color3(0.92, 0.92, 0.95),
      'med',
      'bandage',
      () => this.callbacks.onPickupBandage(1)
    );
    addPickup(
      'med_3',
      'TAKE TRAUMA BANDAGE (+1)',
      new Vector3(18.2, 0.35, 16.2),
      new Color3(0.92, 0.92, 0.95),
      'med',
      'bandage',
      () => this.callbacks.onPickupBandage(1)
    );

    // Extra Tactical Gadgets
    addPickup(
      'trap_pickup_1',
      'TAKE BEAR TRAP (+1)',
      new Vector3(15.2, 0.22, 9.5),
      new Color3(0.62, 0.66, 0.7),
      'trap',
      'trap',
      () => this.callbacks.onPickupTrap()
    );
    addPickup(
      'trap_pickup_2',
      'TAKE BEAR TRAP (+1)',
      new Vector3(-2.5, 0.22, 21.8),
      new Color3(0.62, 0.66, 0.7),
      'trap',
      'trap',
      () => this.callbacks.onPickupTrap()
    );
    addPickup(
      'decoy_pickup_1',
      'TAKE SOUND DECOY (+1)',
      new Vector3(17.4, 0.35, 10.8),
      new Color3(0.45, 0.82, 0.55),
      'decoy',
      'decoy',
      () => this.callbacks.onPickupDecoy()
    );
    addPickup(
      'decoy_pickup_2',
      'TAKE SOUND DECOY (+1)',
      new Vector3(-15.5, 0.35, 10.2),
      new Color3(0.45, 0.82, 0.55),
      'decoy',
      'decoy',
      () => this.callbacks.onPickupDecoy()
    );
  }

  private buildEmergencyLights(): void {
    // Dim flickering red emergency lights at key junctions (unshadowed for locked mobile FPS)
    const positions = [
      new Vector3(0, 3.05, 1.5), // Main Hub corpse area
      new Vector3(-15.5, 3.05, 7.5), // Wing A Armory
      new Vector3(-16.5, 3.05, 20.5), // Generator Bay A
      new Vector3(15.5, 3.05, 7.5), // Wing B Medical
      new Vector3(16.5, 3.05, 20.5), // Substation B
      new Vector3(0, 3.05, 10.0), // Central Bypass
      new Vector3(0, 3.05, 21.5), // North Junction
    ];

    const bulbMat = new PBRMaterial('mat_red_bulb', this.scene);
    bulbMat.albedoColor = new Color3(0.95, 0.08, 0.08);
    bulbMat.emissiveColor = new Color3(1.0, 0.08, 0.08);
    bulbMat.roughness = 0.2;

    positions.forEach((pos, idx) => {
      const light = new PointLight(`red_emerg_${idx}`, pos, this.scene);
      light.diffuse = new Color3(0.9, 0.08, 0.08);
      light.specular = new Color3(0.7, 0.12, 0.12);
      const baseIntensity = idx === 0 ? 3.4 : 2.4;
      light.intensity = baseIntensity;
      light.range = 12.5;

      const bulb = MeshBuilder.CreateSphere(`bulb_${idx}`, { diameter: 0.2 }, this.scene);
      bulb.position.set(pos.x, 3.3, pos.z);
      bulb.material = bulbMat;
      bulb.isPickable = false;

      this.flickerLights.push({
        light,
        baseIntensity,
        phase: idx * 1.9,
        speed: 3.5 + (idx % 3) * 2.2,
      });
    });
  }

  private buildNavGraph(): void {
    // 14 clean corridor center waypoints forming full multi-loop navigation
    const raw: Array<{ id: number; x: number; z: number; neighbors: number[]; isSafeRoom?: boolean }> = [
      { id: 0, x: 0, z: -4.5, neighbors: [1], isSafeRoom: true }, // Safe Room center
      { id: 1, x: 0, z: 1.5, neighbors: [0, 2, 3, 6] }, // Main Hub center
      { id: 2, x: -9.5, z: 1.7, neighbors: [1, 4] }, // Hub West approach
      { id: 3, x: 9.5, z: 1.7, neighbors: [1, 8] }, // Hub East approach
      { id: 4, x: -15.2, z: 1.7, neighbors: [2, 5] }, // Armory South
      { id: 5, x: -15.2, z: 11.0, neighbors: [4, 7, 10] }, // Armory North (Barricade #3 to 7)
      { id: 6, x: 0, z: 6.4, neighbors: [1, 7, 12] }, // Central South (Barricade #1 to 1)
      { id: 7, x: -8.5, z: 11.0, neighbors: [5, 6, 12] }, // Central West lane
      { id: 8, x: 15.2, z: 1.7, neighbors: [3, 9] }, // Medical South
      { id: 9, x: 15.2, z: 11.0, neighbors: [8, 13, 11] }, // Medical North (Barricade #2 to 13)
      { id: 10, x: -15.2, z: 20.5, neighbors: [5, 14] }, // Generator Bay A
      { id: 11, x: 15.2, z: 20.5, neighbors: [9, 15] }, // Substation B
      { id: 12, x: 0, z: 14.0, neighbors: [6, 7, 13, 16] }, // Central North exit
      { id: 13, x: 8.5, z: 11.0, neighbors: [9, 6, 12] }, // Central East lane
      { id: 14, x: -6.5, z: 21.0, neighbors: [10, 16] }, // North Junction West
      { id: 15, x: 6.5, z: 21.0, neighbors: [11, 16] }, // North Junction East
      { id: 16, x: 0, z: 17.5, neighbors: [12, 14, 15] }, // North Junction Center
    ];

    for (const w of raw) {
      this.waypoints.push({
        id: w.id,
        position: new Vector3(w.x, 0, w.z),
        neighbors: w.neighbors,
        isSafeRoom: w.isSafeRoom,
      });
    }
  }

  private buildObjectiveMarkers(): void {
    this.objectiveMarkers.push(
      {
        id: 'marker_fuse_1',
        label: 'FUSE A',
        position: new Vector3(-17.8, 1.5, 22.2),
        color: '#e6b235',
        active: true,
      },
      {
        id: 'marker_fuse_2',
        label: 'FUSE B',
        position: new Vector3(17.8, 1.5, 22.2),
        color: '#34d1e6',
        active: true,
      },
      {
        id: 'marker_extract',
        label: 'EXTRACTION',
        position: new Vector3(2.2, 1.6, -8.8),
        color: '#3de07e',
        active: false,
      }
    );
  }

  public setSafeDoorLocked(locked: boolean): void {
    if (this.safeDoorBreached) return;
    this.safeDoorLocked = locked;
    this.safeDoorTargetX = locked ? 0 : -2.55;
    this.safeDoorCollider.active = locked;

    const col = locked ? new Color3(0.95, 0.14, 0.14) : new Color3(0.18, 0.9, 0.42);
    this.safeDoorLedMat.albedoColor = col;
    this.safeDoorLedMat.emissiveColor = col;

    const doorInteract = this.interactables.find((i) => i.id === 'safe_door_control');
    if (doorInteract) {
      doorInteract.label = locked ? 'UNLOCK & OPEN SAFE ROOM DOOR' : 'CLOSE & LOCK SAFE ROOM DOOR';
    }
  }

  public damageSafeDoor(): boolean {
    if (this.safeDoorBreached || !this.safeDoorLocked) return false;
    this.safeDoorHp--;
    if (this.safeDoorHp <= 0) {
      this.safeDoorBreached = true;
      this.safeDoorLocked = false;
      this.safeDoorCollider.active = false;
      this.safeDoorMesh.rotation.z = 0.28;
      this.safeDoorMesh.position.set(-2.35, 1.25, -0.95);
      const doorInteract = this.interactables.find((i) => i.id === 'safe_door_control');
      if (doorInteract) doorInteract.active = false;
      return true;
    }
    return false;
  }

  public damageBarricade(barricadeId: string, amount: number): boolean {
    const b = this.barricades.find((item) => item.id === barricadeId);
    if (!b || b.broken) return false;
    b.hp -= amount;
    if (b.hp <= 0) {
      this.breakBarricade(b);
      return true;
    }
    // Shake remaining planks slightly on hit
    for (const p of b.planks) {
      p.rotation.z += (Math.random() - 0.5) * 0.08;
    }
    return false;
  }

  public breakBarricade(b: WoodenBarricade): void {
    if (b.broken) return;
    b.broken = true;
    b.hp = 0;
    b.collider.active = false;
    b.planks.forEach((p, idx) => {
      p.position.y = 0.14;
      p.position.x += (idx - 1.5) * 0.35;
      p.position.z += (idx % 2 === 0 ? 0.55 : -0.55);
      p.rotation.x = Math.PI * 0.45;
      p.rotation.y = (idx - 1) * 0.7;
      p.isPickable = false;
    });
  }

  public findBarricadeNear(pos: Vector3, radius: number): WoodenBarricade | null {
    for (const b of this.barricades) {
      if (b.broken) continue;
      const dx = b.position.x - pos.x;
      const dz = b.position.z - pos.z;
      if (dx * dx + dz * dz <= radius * radius) {
        return b;
      }
    }
    return null;
  }

  public updateFuseIndicators(fuse1: boolean, fuse2: boolean): void {
    const on = new Color3(0.2, 0.95, 0.45);
    const off = new Color3(0.35, 0.04, 0.04);
    this.fuseSlot1Mat.emissiveColor = fuse1 ? on : off;
    this.fuseSlot2Mat.emissiveColor = fuse2 ? on : off;

    const ready = fuse1 && fuse2;
    this.extractionReadyMat.emissiveColor = ready
      ? new Color3(0.15, 1.0, 0.42)
      : new Color3(0.45, 0.06, 0.06);

    const extInteract = this.interactables.find((i) => i.id === 'sr_extraction');
    if (extInteract) {
      const count = (fuse1 ? 1 : 0) + (fuse2 ? 1 : 0);
      extInteract.label = ready
        ? 'ACTIVATE EXTRACTION LIFT — ESCAPE!'
        : `EXTRACTION SWITCH (${count}/2 FUSES)`;
    }

    const m1 = this.objectiveMarkers.find((m) => m.id === 'marker_fuse_1');
    const m2 = this.objectiveMarkers.find((m) => m.id === 'marker_fuse_2');
    const mExt = this.objectiveMarkers.find((m) => m.id === 'marker_extract');
    if (m1) m1.active = !fuse1;
    if (m2) m2.active = !fuse2;
    if (mExt) mExt.active = ready;
  }

  public isInsideSafeRoom(pos: Vector3): boolean {
    return pos.x >= -4.7 && pos.x <= 4.7 && pos.z <= -1.55;
  }

  /** Fast 2D circle-vs-AABB slide collision solver */
  public resolveCircleCollision(pos: Vector3, radius: number, ignoreSafeDoor = false): void {
    for (let pass = 0; pass < 2; pass++) {
      for (const col of this.colliders) {
        if (!col.active) continue;
        if (ignoreSafeDoor && col.tag === 'safeDoor') continue;

        const closestX = Math.max(col.minX, Math.min(pos.x, col.maxX));
        const closestZ = Math.max(col.minZ, Math.min(pos.z, col.maxZ));
        const dx = pos.x - closestX;
        const dz = pos.z - closestZ;
        const distSq = dx * dx + dz * dz;

        if (distSq < radius * radius) {
          const dist = Math.sqrt(distSq);
          if (dist > 0.0001) {
            const push = radius - dist;
            pos.x += (dx / dist) * push;
            pos.z += (dz / dist) * push;
          } else {
            // Center inside AABB: push out along smallest overlap
            const penLeft = Math.abs(pos.x - col.minX);
            const penRight = Math.abs(col.maxX - pos.x);
            const penBottom = Math.abs(pos.z - col.minZ);
            const penTop = Math.abs(col.maxZ - pos.z);
            const m = Math.min(penLeft, penRight, penBottom, penTop);
            if (m === penLeft) pos.x = col.minX - radius;
            else if (m === penRight) pos.x = col.maxX + radius;
            else if (m === penBottom) pos.z = col.minZ - radius;
            else pos.z = col.maxZ + radius;
          }
        }
      }
    }
  }

  /** Shortest path across the 17-node containment graph using Dijkstra */
  public findPath(from: Vector3, to: Vector3, allowSafeRoom: boolean): Vector3[] {
    const startId = this.getNearestWaypointId(from, allowSafeRoom);
    const goalId = this.getNearestWaypointId(to, allowSafeRoom);
    if (startId === goalId) return [to.clone()];

    const n = this.waypoints.length;
    const dist = new Array<number>(n).fill(Infinity);
    const prev = new Array<number>(n).fill(-1);
    const visited = new Array<boolean>(n).fill(false);

    dist[startId] = 0;

    for (let step = 0; step < n; step++) {
      let u = -1;
      let bestD = Infinity;
      for (let i = 0; i < n; i++) {
        if (!visited[i] && dist[i] < bestD) {
          bestD = dist[i];
          u = i;
        }
      }
      if (u === -1 || u === goalId) break;
      visited[u] = true;

      for (const v of this.waypoints[u].neighbors) {
        if (!allowSafeRoom && this.waypoints[v].isSafeRoom) continue;
        const w = Vector3.Distance(this.waypoints[u].position, this.waypoints[v].position);
        if (dist[u] + w < dist[v]) {
          dist[v] = dist[u] + w;
          prev[v] = u;
        }
      }
    }

    const path: Vector3[] = [];
    let cur = goalId;
    while (cur !== -1 && cur !== startId) {
      path.push(this.waypoints[cur].position.clone());
      cur = prev[cur];
    }
    path.reverse();
    path.push(to.clone());
    return path;
  }

  public getNearestWaypointId(pos: Vector3, allowSafeRoom: boolean): number {
    let bestId = 1;
    let bestDistSq = Infinity;
    for (const wp of this.waypoints) {
      if (!allowSafeRoom && wp.isSafeRoom) continue;
      const dx = wp.position.x - pos.x;
      const dz = wp.position.z - pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestId = wp.id;
      }
    }
    return bestId;
  }

  public update(dt: number, elapsedTime: number): void {
    // Animate heavy Safe Room blast door sliding
    if (!this.safeDoorBreached) {
      const diff = this.safeDoorTargetX - this.safeDoorMesh.position.x;
      if (Math.abs(diff) > 0.005) {
        this.safeDoorMesh.position.x += diff * Math.min(1, dt * 6.5);
      }
    }

    // Flicker red emergency junction lights
    for (const f of this.flickerLights) {
      const wave =
        Math.sin(elapsedTime * f.speed + f.phase) * 0.16 +
        Math.sin(elapsedTime * f.speed * 3.7 + f.phase * 2) * 0.12;
      const glitch = Math.sin(elapsedTime * 19 + f.phase) > 0.96 ? -0.45 : 0;
      f.light.intensity = Math.max(0.15, f.baseIntensity + wave + glitch);
    }

    // Gentle hover/spin on active pickups so they catch flashlight subtly
    for (const [, node] of this.pickupNodes) {
      if (!node.isEnabled()) continue;
      node.rotation.y += dt * 1.15;
    }
  }

  public reset(): void {
    this.safeDoorBreached = false;
    this.safeDoorHp = 3;
    this.safeDoorMesh.rotation.set(0, 0, 0);
    this.safeDoorMesh.position.set(0, 1.55, -1.5);
    this.setSafeDoorLocked(true);

    const doorInteract = this.interactables.find((i) => i.id === 'safe_door_control');
    if (doorInteract) doorInteract.active = true;

    // Reset all wooden barricades
    const origBarricades = [
      { id: 'barricade_hub', x: 0, z: 4.5, horizontal: true },
      { id: 'barricade_wingB', x: 12.0, z: 11.0, horizontal: false },
      { id: 'barricade_wingA', x: -12.0, z: 11.0, horizontal: false },
    ];
    const heights = [0.65, 1.35, 2.05, 2.65];
    for (const b of this.barricades) {
      const spec = origBarricades.find((s) => s.id === b.id)!;
      b.broken = false;
      b.hp = b.maxHp;
      b.collider.active = true;
      b.planks.forEach((p, idx) => {
        p.position.set(spec.x, heights[idx], spec.z);
        p.rotation.set(
          !spec.horizontal ? (idx % 2 === 0 ? 0.04 : -0.05) : 0,
          0,
          spec.horizontal ? (idx % 2 === 0 ? 0.04 : -0.05) : 0
        );
        p.isPickable = true;
      });
    }

    // Re-enable all pickups
    for (const item of this.interactables) {
      item.active = true;
      const node = this.pickupNodes.get(item.id);
      if (node) node.setEnabled(true);
    }

    this.updateFuseIndicators(false, false);
    this.gore.reset();
  }
}
