import { Scene } from '@babylonjs/core/scene';
import { SceneLoader } from '@babylonjs/core/Loading/sceneLoader';
import '@babylonjs/loaders/glTF';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { PointLight } from '@babylonjs/core/Lights/pointLight';
import type { BeastAIState, BeastForm, HitZoneName } from '../core/Types';
import type { MaterialBank } from '../core/ProceduralTextures';

/**
 * ============================================================================
 * OC BLENDER .GLB MODEL SWAP CONFIGURATION
 * ============================================================================
 * To replace the procedural Beast placeholders with your custom Blender .glb OC:
 * 1. Place your exported files in `public/models/` (e.g. `beast_base.glb`, `beast_true.glb`).
 * 2. Set `baseFormGlbUrl` and/or `trueFormGlbUrl` below.
 * 3. Choose `mappingMode`:
 *    - 'bone': Single skinned mesh with Blender/Mixamo Armature; invisible hit-zone
 *      capsules automatically attach to the bone names listed in `boneMap`.
 *    - 'submesh': Separate named sub-meshes matching `submeshMap`.
 * Zero changes required in BeastAI.ts or WeaponSystem.ts!
 */
export interface EnemyModelConfig {
  baseFormGlbUrl?: string;
  trueFormGlbUrl?: string;
  mappingMode: 'submesh' | 'bone';
  submeshMap: Record<HitZoneName, string>;
  boneMap: Record<HitZoneName, string>;
}

export const DEFAULT_ENEMY_MODEL_CONFIG: EnemyModelConfig = {
  baseFormGlbUrl: undefined, // e.g. './models/beast_base.glb'
  trueFormGlbUrl: undefined, // e.g. './models/beast_true.glb'
  mappingMode: 'bone',
  submeshMap: {
    Head: 'Head',
    Torso: 'Torso',
    LeftArm: 'LeftArm',
    RightArm: 'RightArm',
    LeftLeg: 'LeftLeg',
    RightLeg: 'RightLeg',
  },
  boneMap: {
    Head: 'mixamorig:Head',
    Torso: 'mixamorig:Spine2',
    LeftArm: 'mixamorig:LeftArm',
    RightArm: 'mixamorig:RightArm',
    LeftLeg: 'mixamorig:LeftUpLeg',
    RightLeg: 'mixamorig:RightUpLeg',
  },
};

export interface EnemyAnimationInput {
  dt: number;
  state: BeastAIState;
  form: BeastForm;
  moveSpeed: number;
  leftLegCrippled: boolean;
  rightLegCrippled: boolean;
  leftArmCrippled: boolean;
  rightArmCrippled: boolean;
  attackSwingProgress: number; // 0..1
  staggerAmount: number; // 0..1
}

export interface EnemyModelHandle {
  root: TransformNode;
  setForm: (form: BeastForm) => void;
  showWound: (zone: HitZoneName) => void;
  clearWounds: () => void;
  updateAnimation: (input: EnemyAnimationInput) => void;
  dispose: () => void;
}

interface ProceduralRigParts {
  rigRoot: TransformNode;
  pelvis: TransformNode;
  torsoNode: TransformNode;
  headNode: TransformNode;
  leftArmNode: TransformNode;
  rightArmNode: TransformNode;
  leftLegNode: TransformNode;
  rightLegNode: TransformNode;
  wounds: Partial<Record<HitZoneName, Mesh>>;
  hitMeshes: AbstractMesh[];
  auraLight?: PointLight;
}

function tagHitZone(mesh: AbstractMesh, zone: HitZoneName): void {
  mesh.isPickable = true;
  mesh.metadata = {
    isHitZone: true,
    hitZone: zone,
  };
}

export class EnemyModelFactory {
  public static create(
    scene: Scene,
    materials: MaterialBank,
    config: EnemyModelConfig = DEFAULT_ENEMY_MODEL_CONFIG
  ): EnemyModelHandle {
    const root = new TransformNode('beast_entity_root', scene);

    const baseParts = EnemyModelFactory.buildProceduralBaseForm(scene, materials, root);
    const trueParts = EnemyModelFactory.buildProceduralTrueForm(scene, materials, root);
    trueParts.rigRoot.setEnabled(false);

    let currentForm: BeastForm = 'BASE';
    let animClock = 0;

    // Optional async .glb override hook (zero runtime blocking when undefined)
    if (config.baseFormGlbUrl) {
      void EnemyModelFactory.loadCustomGlb(scene, config.baseFormGlbUrl, baseParts, config);
    }
    if (config.trueFormGlbUrl) {
      void EnemyModelFactory.loadCustomGlb(scene, config.trueFormGlbUrl, trueParts, config);
    }

    const setForm = (form: BeastForm) => {
      currentForm = form;
      const isTrue = form === 'TRUE';
      baseParts.rigRoot.setEnabled(!isTrue);
      trueParts.rigRoot.setEnabled(isTrue);
      if (trueParts.auraLight) {
        trueParts.auraLight.setEnabled(isTrue);
      }
    };

    const showWound = (zone: HitZoneName) => {
      const wBase = baseParts.wounds[zone];
      if (wBase) wBase.setEnabled(true);
      const wTrue = trueParts.wounds[zone];
      if (wTrue) wTrue.setEnabled(true);
    };

    const clearWounds = () => {
      for (const rig of [baseParts, trueParts]) {
        for (const key of Object.keys(rig.wounds) as HitZoneName[]) {
          rig.wounds[key]?.setEnabled(false);
        }
      }
    };

    const updateAnimation = (inp: EnemyAnimationInput) => {
      const rig = currentForm === 'TRUE' ? trueParts : baseParts;
      const isTrue = currentForm === 'TRUE';
      animClock += inp.dt * (inp.state === 'CHARGE_AND_MAUL' || isTrue ? 11.5 : 6.2);

      const bothLegsCrippled = !isTrue && inp.leftLegCrippled && inp.rightLegCrippled;
      const oneLegCrippled = !isTrue && (inp.leftLegCrippled || inp.rightLegCrippled) && !bothLegsCrippled;

      // Reset default posture
      const basePelvisY = isTrue ? 1.18 : 0.94;
      rig.pelvis.position.set(0, basePelvisY, 0);
      rig.pelvis.rotation.set(0, 0, 0);
      rig.torsoNode.rotation.set(isTrue ? 0.08 : 0.18, 0, 0);
      rig.headNode.rotation.set(0, 0, 0);

      if (inp.state === 'DOWNED') {
        // Collapsed face-down twitching
        rig.pelvis.position.y = 0.24;
        rig.pelvis.rotation.x = Math.PI * 0.48;
        rig.headNode.rotation.y = Math.sin(animClock * 1.4) * 0.15;
        rig.leftArmNode.rotation.set(-0.6, 0, -0.45);
        rig.rightArmNode.rotation.set(-0.5, 0, 0.45);
        rig.leftLegNode.rotation.set(0.1, 0, -0.1);
        rig.rightLegNode.rotation.set(-0.1, 0, 0.1);
        return;
      }

      if (inp.state === 'TRAPPED_ENRAGED') {
        // Violently thrashing & snarling to rip free from Bear Trap
        const thrash = Math.sin(animClock * 4.5);
        rig.pelvis.position.y = basePelvisY - 0.18;
        rig.torsoNode.rotation.set(0.32 + Math.abs(thrash) * 0.15, thrash * 0.35, thrash * 0.16);
        rig.headNode.rotation.set(-0.25, -thrash * 0.45, thrash * 0.2);
        rig.leftArmNode.rotation.set(-1.1 + thrash * 0.7, 0, -0.45);
        rig.rightArmNode.rotation.set(-1.1 - thrash * 0.7, 0, 0.45);
        rig.leftLegNode.rotation.set(0.25, 0, -0.15);
        rig.rightLegNode.rotation.set(-0.25, 0, 0.15);
        return;
      }

      if (bothLegsCrippled) {
        // Furious low crawl/lunge state
        const crawl = Math.sin(animClock * 1.25);
        rig.pelvis.position.y = 0.34;
        rig.pelvis.rotation.x = 1.18;
        rig.torsoNode.rotation.set(-0.35, crawl * 0.25, crawl * 0.12);
        rig.headNode.rotation.set(-0.75, -crawl * 0.2, 0);
        rig.leftArmNode.rotation.set(-1.6 + crawl * 0.85, 0, -0.25);
        rig.rightArmNode.rotation.set(-1.6 - crawl * 0.85, 0, 0.25);
        rig.leftLegNode.rotation.set(0.35, 0, -0.2);
        rig.rightLegNode.rotation.set(0.25, 0, 0.2);
      } else {
        const stride = inp.moveSpeed > 0.2 ? Math.sin(animClock) : Math.sin(animClock * 0.35) * 0.08;
        const amp = inp.moveSpeed > 3.5 ? 0.72 : inp.moveSpeed > 0.2 ? 0.45 : 0.08;

        if (oneLegCrippled) {
          rig.pelvis.position.y = basePelvisY - 0.12 - Math.abs(stride) * 0.08;
          rig.torsoNode.rotation.z = (inp.leftLegCrippled ? -0.24 : 0.24) + stride * 0.1;
          rig.leftLegNode.rotation.x = inp.leftLegCrippled ? -0.25 : stride * amp;
          rig.rightLegNode.rotation.x = inp.rightLegCrippled ? -0.25 : -stride * amp;
        } else {
          rig.pelvis.position.y = basePelvisY + Math.abs(stride) * 0.06;
          rig.leftLegNode.rotation.x = stride * amp;
          rig.rightLegNode.rotation.x = -stride * amp;
        }

        // Aggressive forward lean + head lock
        rig.torsoNode.rotation.x =
          (inp.state === 'CHARGE_AND_MAUL' || isTrue ? 0.34 : 0.16) - inp.staggerAmount * 0.55;
        rig.torsoNode.rotation.y = stride * 0.14;
        rig.headNode.rotation.x = -rig.torsoNode.rotation.x * 0.7;

        // Arm swing or brutal attack slash / True Form Right-Arm Obliteration Punch
        if (inp.attackSwingProgress > 0) {
          const swing = Math.sin(inp.attackSwingProgress * Math.PI);
          if (isTrue) {
            // Signature Guideau True Form monstrous Right Arm windup -> devastating haymaker
            rig.torsoNode.rotation.y = -0.65 + swing * 1.45;
            rig.rightArmNode.rotation.set(-1.65 * swing - 0.35, 0, 0.35 - swing * 0.65);
            rig.leftArmNode.rotation.set(-0.4, 0, -0.35);
          } else {
            rig.leftArmNode.rotation.set(-1.45 * swing - 0.2, 0, -0.3 + swing * 0.45);
            rig.rightArmNode.rotation.set(-1.55 * swing - 0.2, 0, 0.3 - swing * 0.45);
          }
        } else {
          const lArmDamp = inp.leftArmCrippled && !isTrue ? 0.25 : 1;
          const rArmDamp = inp.rightArmCrippled && !isTrue ? 0.25 : 1;
          rig.leftArmNode.rotation.set(
            (-stride * amp * 0.85 - (inp.state === 'CHARGE_AND_MAUL' ? 0.55 : 0.15)) * lArmDamp,
            0,
            inp.leftArmCrippled && !isTrue ? -0.45 : -0.18
          );
          rig.rightArmNode.rotation.set(
            (stride * amp * 0.85 - (inp.state === 'CHARGE_AND_MAUL' || isTrue ? 0.55 : 0.15)) * rArmDamp,
            0,
            inp.rightArmCrippled && !isTrue ? 0.45 : 0.18
          );
        }
      }

      // Stagger recoil jolt
      if (inp.staggerAmount > 0.01) {
        rig.torsoNode.rotation.x -= inp.staggerAmount * 0.48;
        rig.headNode.rotation.x -= inp.staggerAmount * 0.35;
      }
    };

    const dispose = () => {
      root.dispose();
    };

    return {
      root,
      setForm,
      showWound,
      clearWounds,
      updateAnimation,
      dispose,
    };
  }

  /**
   * Procedural Base Form: Sleek, jagged, feral dark humanoid with glowing golden eyes
   * and clearly separated articulated hit-zones (Head, Torso, LeftArm, RightArm, LeftLeg, RightLeg).
   */
  private static buildProceduralBaseForm(
    scene: Scene,
    materials: MaterialBank,
    parent: TransformNode
  ): ProceduralRigParts {
    const rigRoot = new TransformNode('beast_base_rig', scene);
    rigRoot.parent = parent;

    const skinMat = new PBRMaterial('mat_beast_skin', scene);
    skinMat.albedoColor = new Color3(0.16, 0.15, 0.17);
    skinMat.roughness = 0.62;
    skinMat.metallic = 0.12;

    const coatMat = new PBRMaterial('mat_beast_coat', scene);
    coatMat.albedoColor = new Color3(0.06, 0.065, 0.08);
    coatMat.roughness = 0.82;
    coatMat.metallic = 0.08;

    const goldEyeMat = new PBRMaterial('mat_beast_eyes', scene);
    goldEyeMat.albedoColor = new Color3(1.0, 0.78, 0.18);
    goldEyeMat.emissiveColor = new Color3(1.0, 0.72, 0.12);
    goldEyeMat.unlit = true;

    const clawMat = new PBRMaterial('mat_beast_claws', scene);
    clawMat.albedoColor = new Color3(0.08, 0.02, 0.02);
    clawMat.roughness = 0.25;
    clawMat.metallic = 0.4;

    const pelvis = new TransformNode('base_pelvis', scene);
    pelvis.parent = rigRoot;
    pelvis.position.set(0, 0.94, 0);

    const torsoNode = new TransformNode('base_torso_node', scene);
    torsoNode.parent = pelvis;

    const torso = MeshBuilder.CreateBox(
      'Torso',
      { width: 0.46, height: 0.64, depth: 0.28 },
      scene
    );
    torso.parent = torsoNode;
    torso.position.set(0, 0.34, 0);
    torso.material = coatMat;
    tagHitZone(torso, 'Torso');

    // Jagged feral shoulder spikes / torn collar silhouette
    for (const sx of [-0.28, 0.28]) {
      const shard = MeshBuilder.CreateCylinder(
        `base_shard_${sx}`,
        { height: 0.32, diameterTop: 0.02, diameterBottom: 0.16, tessellation: 5 },
        scene
      );
      shard.parent = torso;
      shard.position.set(sx, 0.28, -0.02);
      shard.rotation.z = sx < 0 ? 0.52 : -0.52;
      shard.material = coatMat;
      tagHitZone(shard, 'Torso');
    }

    // Open crimson chest wound overlay (shown on close shotgun blast)
    const torsoWound = MeshBuilder.CreateBox(
      'base_torso_wound',
      { width: 0.32, height: 0.34, depth: 0.32 },
      scene
    );
    torsoWound.parent = torso;
    torsoWound.position.set(0, 0.02, 0.01);
    torsoWound.material = materials.woundOverlay;
    torsoWound.isPickable = false;
    torsoWound.setEnabled(false);

    // Head + Glowing Golden Predator Eyes + Jagged Hair/Mane
    const headNode = new TransformNode('base_head_node', scene);
    headNode.parent = torsoNode;
    headNode.position.set(0, 0.72, 0.05);

    const head = MeshBuilder.CreateBox(
      'Head',
      { width: 0.28, height: 0.32, depth: 0.28 },
      scene
    );
    head.parent = headNode;
    head.position.set(0, 0.16, 0);
    head.material = skinMat;
    tagHitZone(head, 'Head');

    const eyeL = MeshBuilder.CreateBox('base_eye_l', { width: 0.06, height: 0.026, depth: 0.04 }, scene);
    eyeL.parent = head;
    eyeL.position.set(-0.065, 0.03, 0.135);
    eyeL.rotation.z = -0.18;
    eyeL.material = goldEyeMat;
    eyeL.isPickable = false;

    const eyeR = MeshBuilder.CreateBox('base_eye_r', { width: 0.06, height: 0.026, depth: 0.04 }, scene);
    eyeR.parent = head;
    eyeR.position.set(0.065, 0.03, 0.135);
    eyeR.rotation.z = 0.18;
    eyeR.material = goldEyeMat;
    eyeR.isPickable = false;

    const headWound = MeshBuilder.CreateSphere('base_head_wound', { diameter: 0.18 }, scene);
    headWound.parent = head;
    headWound.position.set(0.05, 0.06, 0.1);
    headWound.material = materials.woundOverlay;
    headWound.isPickable = false;
    headWound.setEnabled(false);

    // Arms + Claws
    const makeArm = (zone: 'LeftArm' | 'RightArm', xSign: number) => {
      const node = new TransformNode(`base_${zone}_node`, scene);
      node.parent = torsoNode;
      node.position.set(xSign * 0.33, 0.58, 0);

      const arm = MeshBuilder.CreateBox(
        zone,
        { width: 0.15, height: 0.78, depth: 0.15 },
        scene
      );
      arm.parent = node;
      arm.position.set(0, -0.34, 0);
      arm.material = skinMat;
      tagHitZone(arm, zone);

      const claws = MeshBuilder.CreateCylinder(
        `base_${zone}_claw`,
        { height: 0.24, diameterTop: 0.12, diameterBottom: 0.02, tessellation: 5 },
        scene
      );
      claws.parent = arm;
      claws.position.set(0, -0.45, 0.04);
      claws.rotation.x = 0.25;
      claws.material = clawMat;
      tagHitZone(claws, zone);

      const wound = MeshBuilder.CreateBox(
        `base_${zone}_wound`,
        { width: 0.18, height: 0.24, depth: 0.18 },
        scene
      );
      wound.parent = arm;
      wound.position.set(0, -0.05, 0);
      wound.material = materials.woundOverlay;
      wound.isPickable = false;
      wound.setEnabled(false);

      return { node, mesh: arm, wound };
    };

    const leftArm = makeArm('LeftArm', -1);
    const rightArm = makeArm('RightArm', 1);

    // Legs
    const makeLeg = (zone: 'LeftLeg' | 'RightLeg', xSign: number) => {
      const node = new TransformNode(`base_${zone}_node`, scene);
      node.parent = pelvis;
      node.position.set(xSign * 0.16, 0, 0);

      const leg = MeshBuilder.CreateBox(
        zone,
        { width: 0.18, height: 0.94, depth: 0.2 },
        scene
      );
      leg.parent = node;
      leg.position.set(0, -0.47, 0);
      leg.material = coatMat;
      tagHitZone(leg, zone);

      const wound = MeshBuilder.CreateBox(
        `base_${zone}_wound`,
        { width: 0.21, height: 0.26, depth: 0.23 },
        scene
      );
      wound.parent = leg;
      wound.position.set(0, 0.02, 0);
      wound.material = materials.woundOverlay;
      wound.isPickable = false;
      wound.setEnabled(false);

      return { node, mesh: leg, wound };
    };

    const leftLeg = makeLeg('LeftLeg', -1);
    const rightLeg = makeLeg('RightLeg', 1);

    return {
      rigRoot,
      pelvis,
      torsoNode,
      headNode,
      leftArmNode: leftArm.node,
      rightArmNode: rightArm.node,
      leftLegNode: leftLeg.node,
      rightLegNode: rightLeg.node,
      wounds: {
        Head: headWound,
        Torso: torsoWound,
        LeftArm: leftArm.wound,
        RightArm: rightArm.wound,
        LeftLeg: leftLeg.wound,
        RightLeg: rightLeg.wound,
      },
      hitMeshes: [torso, head, leftArm.mesh, rightArm.mesh, leftLeg.mesh, rightLeg.mesh],
    };
  }

  /**
   * Procedural True Form (Guideau Original Body Reference):
   * - Towering 2.48m broad-shouldered muscular monstrous humanoid
   * - Masked/bandaged face with blazing supernatural golden eyes
   * - Asymmetric obsidian/veined monstrous Right Arm ("Gloved Fist of Doom" — one-punch obliteration)
   */
  private static buildProceduralTrueForm(
    scene: Scene,
    materials: MaterialBank,
    parent: TransformNode
  ): ProceduralRigParts {
    const rigRoot = new TransformNode('beast_true_rig', scene);
    rigRoot.parent = parent;

    const paleBodyMat = new PBRMaterial('mat_true_body', scene);
    paleBodyMat.albedoColor = new Color3(0.24, 0.22, 0.23);
    paleBodyMat.roughness = 0.55;
    paleBodyMat.metallic = 0.15;

    const darkWrapMat = new PBRMaterial('mat_true_wrap', scene);
    darkWrapMat.albedoColor = new Color3(0.05, 0.05, 0.065);
    darkWrapMat.roughness = 0.84;

    const maskMat = new PBRMaterial('mat_true_mask', scene);
    maskMat.albedoColor = new Color3(0.68, 0.65, 0.58);
    maskMat.roughness = 0.45;
    maskMat.metallic = 0.22;

    const beastArmMat = new PBRMaterial('mat_true_right_arm', scene);
    beastArmMat.albedoColor = new Color3(0.08, 0.02, 0.03);
    beastArmMat.emissiveColor = new Color3(0.32, 0.04, 0.02);
    beastArmMat.roughness = 0.22;
    beastArmMat.metallic = 0.45;

    const blazeGoldMat = new PBRMaterial('mat_true_gold', scene);
    blazeGoldMat.albedoColor = new Color3(1.0, 0.82, 0.15);
    blazeGoldMat.emissiveColor = new Color3(1.0, 0.78, 0.08);
    blazeGoldMat.unlit = true;

    const pelvis = new TransformNode('true_pelvis', scene);
    pelvis.parent = rigRoot;
    pelvis.position.set(0, 1.18, 0);

    const torsoNode = new TransformNode('true_torso_node', scene);
    torsoNode.parent = pelvis;

    // Towering muscular broad chest
    const torso = MeshBuilder.CreateBox(
      'Torso',
      { width: 0.78, height: 0.86, depth: 0.44 },
      scene
    );
    torso.parent = torsoNode;
    torso.position.set(0, 0.45, 0);
    torso.material = paleBodyMat;
    tagHitZone(torso, 'Torso');

    // Asymmetric beast-side dark carapace creeping across right chest/shoulder
    const carapace = MeshBuilder.CreateBox(
      'true_carapace',
      { width: 0.44, height: 0.9, depth: 0.48 },
      scene
    );
    carapace.parent = torso;
    carapace.position.set(0.2, 0.04, 0);
    carapace.material = beastArmMat;
    tagHitZone(carapace, 'Torso');

    const torsoWound = MeshBuilder.CreateBox(
      'true_torso_wound',
      { width: 0.36, height: 0.36, depth: 0.5 },
      scene
    );
    torsoWound.parent = torso;
    torsoWound.material = materials.woundOverlay;
    torsoWound.isPickable = false;
    torsoWound.setEnabled(false);

    // Masked Head + Blazing Supernatural Golden Eyes
    const headNode = new TransformNode('true_head_node', scene);
    headNode.parent = torsoNode;
    headNode.position.set(0, 0.92, 0.06);

    const head = MeshBuilder.CreateBox(
      'Head',
      { width: 0.34, height: 0.4, depth: 0.34 },
      scene
    );
    head.parent = headNode;
    head.position.set(0, 0.2, 0);
    head.material = darkWrapMat;
    tagHitZone(head, 'Head');

    const mask = MeshBuilder.CreateBox(
      'true_mask',
      { width: 0.32, height: 0.34, depth: 0.1 },
      scene
    );
    mask.parent = head;
    mask.position.set(0, 0, 0.15);
    mask.material = maskMat;
    tagHitZone(mask, 'Head');

    const eyeL = MeshBuilder.CreateBox('true_eye_l', { width: 0.09, height: 0.036, depth: 0.05 }, scene);
    eyeL.parent = head;
    eyeL.position.set(-0.075, 0.04, 0.19);
    eyeL.rotation.z = -0.22;
    eyeL.material = blazeGoldMat;
    eyeL.isPickable = false;

    const eyeR = MeshBuilder.CreateBox('true_eye_r', { width: 0.09, height: 0.036, depth: 0.05 }, scene);
    eyeR.parent = head;
    eyeR.position.set(0.075, 0.04, 0.19);
    eyeR.rotation.z = 0.22;
    eyeR.material = blazeGoldMat;
    eyeR.isPickable = false;

    // Left Arm (humanoid-proportioned strong arm)
    const leftArmNode = new TransformNode('true_LeftArm_node', scene);
    leftArmNode.parent = torsoNode;
    leftArmNode.position.set(-0.52, 0.78, 0);

    const leftArm = MeshBuilder.CreateBox(
      'LeftArm',
      { width: 0.22, height: 0.98, depth: 0.22 },
      scene
    );
    leftArm.parent = leftArmNode;
    leftArm.position.set(0, -0.44, 0);
    leftArm.material = paleBodyMat;
    tagHitZone(leftArm, 'LeftArm');

    // RIGHT ARM: Monstrous oversized "Gloved Fist of Doom" (One-Punch Instant Kill!)
    const rightArmNode = new TransformNode('true_RightArm_node', scene);
    rightArmNode.parent = torsoNode;
    rightArmNode.position.set(0.56, 0.78, 0);

    const rightArm = MeshBuilder.CreateBox(
      'RightArm',
      { width: 0.34, height: 1.12, depth: 0.34 },
      scene
    );
    rightArm.parent = rightArmNode;
    rightArm.position.set(0.04, -0.5, 0.04);
    rightArm.material = beastArmMat;
    tagHitZone(rightArm, 'RightArm');

    const giantFist = MeshBuilder.CreateBox(
      'true_right_fist',
      { width: 0.42, height: 0.42, depth: 0.44 },
      scene
    );
    giantFist.parent = rightArm;
    giantFist.position.set(0, -0.62, 0.06);
    giantFist.material = beastArmMat;
    tagHitZone(giantFist, 'RightArm');

    const fistVein = MeshBuilder.CreateBox(
      'true_fist_vein',
      { width: 0.44, height: 0.08, depth: 0.46 },
      scene
    );
    fistVein.parent = giantFist;
    fistVein.material = blazeGoldMat;
    fistVein.isPickable = false;

    // Towering Legs
    const makeTrueLeg = (zone: 'LeftLeg' | 'RightLeg', xSign: number) => {
      const node = new TransformNode(`true_${zone}_node`, scene);
      node.parent = pelvis;
      node.position.set(xSign * 0.24, 0, 0);

      const leg = MeshBuilder.CreateBox(
        zone,
        { width: 0.26, height: 1.18, depth: 0.28 },
        scene
      );
      leg.parent = node;
      leg.position.set(0, -0.59, 0);
      leg.material = xSign > 0 ? beastArmMat : darkWrapMat;
      tagHitZone(leg, zone);
      return { node, mesh: leg };
    };

    const leftLeg = makeTrueLeg('LeftLeg', -1);
    const rightLeg = makeTrueLeg('RightLeg', 1);

    // Subtle sinister red-gold predatory aura point light (toggled on only in True Form)
    const auraLight = new PointLight('true_form_aura', new Vector3(0, 1.9, 0.4), scene);
    auraLight.parent = rigRoot;
    auraLight.diffuse = new Color3(1.0, 0.22, 0.08);
    auraLight.intensity = 2.4;
    auraLight.range = 8.5;
    auraLight.setEnabled(false);

    return {
      rigRoot,
      pelvis,
      torsoNode,
      headNode,
      leftArmNode,
      rightArmNode,
      leftLegNode: leftLeg.node,
      rightLegNode: rightLeg.node,
      wounds: {
        Torso: torsoWound,
      },
      hitMeshes: [torso, head, leftArm, rightArm, leftLeg.mesh, rightLeg.mesh],
      auraLight,
    };
  }

  /**
   * Drop-in async loader for custom Blender `.glb` OC meshes.
   * Supports BOTH bone-attached invisible hit-zone capsules AND named sub-mesh mapping.
   */
  private static async loadCustomGlb(
    scene: Scene,
    glbUrl: string,
    fallbackRig: ProceduralRigParts,
    config: EnemyModelConfig
  ): Promise<void> {
    try {
      const result = await SceneLoader.ImportMeshAsync('', '', glbUrl, scene);
      const customRoot = new TransformNode(`custom_glb_${glbUrl}`, scene);
      customRoot.parent = fallbackRig.rigRoot;

      // Hide procedural placeholder meshes while keeping root transforms intact
      for (const child of fallbackRig.rigRoot.getChildMeshes()) {
        child.setEnabled(false);
      }

      const rootMesh = result.meshes[0];
      if (rootMesh) {
        rootMesh.parent = customRoot;
      }

      const zones: HitZoneName[] = [
        'Head',
        'Torso',
        'LeftArm',
        'RightArm',
        'LeftLeg',
        'RightLeg',
      ];

      if (config.mappingMode === 'submesh') {
        for (const m of result.meshes) {
          for (const zone of zones) {
            if (m.name === config.submeshMap[zone]) {
              tagHitZone(m, zone);
            }
          }
        }
      } else if (result.skeletons.length > 0) {
        const skeleton = result.skeletons[0];
        const primaryMesh = result.meshes.find((m) => m.skeleton === skeleton) ?? result.meshes[0];
        const zoneSizes: Record<HitZoneName, { r: number; h: number }> = {
          Head: { r: 0.16, h: 0.34 },
          Torso: { r: 0.28, h: 0.65 },
          LeftArm: { r: 0.11, h: 0.65 },
          RightArm: { r: 0.13, h: 0.68 },
          LeftLeg: { r: 0.13, h: 0.85 },
          RightLeg: { r: 0.13, h: 0.85 },
        };

        for (const zone of zones) {
          const boneName = config.boneMap[zone];
          const bone = skeleton.bones.find((b) => b.name === boneName);
          if (!bone || !primaryMesh) continue;

          const hitbox = MeshBuilder.CreateCapsule(
            `glb_hitbox_${zone}`,
            { radius: zoneSizes[zone].r, height: zoneSizes[zone].h },
            scene
          );
          hitbox.isVisible = false;
          hitbox.attachToBone(bone, primaryMesh);
          tagHitZone(hitbox, zone);
        }
      }
    } catch (err) {
      console.warn(`[EnemyModelFactory] Failed to load custom GLB "${glbUrl}", using procedural rig.`, err);
    }
  }
}
