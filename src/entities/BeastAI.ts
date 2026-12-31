import { Scene } from '@babylonjs/core/scene';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Ray } from '@babylonjs/core/Culling/ray';
import type {
  BeastAIState,
  BeastForm,
  HitZoneResult,
  NoiseEvent,
} from '../core/Types';
import type { MaterialBank } from '../core/ProceduralTextures';
import type { LevelBuilder } from '../level/LevelBuilder';
import type { GoreSystem } from './GoreSystem';
import type { SoundEngine } from '../audio/SoundEngine';
import {
  EnemyModelFactory,
  type EnemyModelHandle,
} from './EnemyModelFactory';

export interface BeastCallbacks {
  onTaunt: (line: string, durationSec?: number) => void;
  onTrueFormAwaken: () => void;
  onAttackPlayer: (bloodLoss: number, instantKill: boolean) => void;
  onSafeDoorBang: (breached: boolean) => void;
  onBeastDowned: () => void;
  onLimbHit: (isHead: boolean) => void;
}

const TAUNTS = {
  prowl: [
    "Come out, little rat... I'm getting bored.",
    "Hiding in the dark won't save your skin.",
    "I can hear your heart pounding from here.",
  ],
  spotted: [
    "Running already? Pathetic.",
    "Found you. Don't die too fast!",
    "Oh? Pointing a toy at me?",
  ],
  bloodTrack: [
    "I smell blood... don't hide from me.",
    "Leaving a crimson trail? How generous.",
    "Fresh blood... you're practically begging to be hunted.",
  ],
  trapped: [
    "Tch—a cheap trap?! I'll rip you apart!",
    "You think scrap iron can hold ME?!",
  ],
  crippled: [
    "Tch—my leg?! I'll still tear your throat out!",
    "Dirty shot! Come closer so I can break you!",
  ],
  safeRoomBase: [
    "Hiding behind steel? Coward.",
    "Stay in your cage, rat. You have to come out eventually.",
  ],
  trueFormAwaken: [
    "Enough playing around... let's see you survive THIS.",
  ],
  trueFormHunt: [
    "NOWHERE TO RUN. ONE STRIKE IS ALL I NEED.",
    "That door won't save you anymore.",
  ],
};

function pickRandom(arr: string[]): string {
  return arr[Math.floor(Math.random() * arr.length)];
}

/**
 * "The Beast" — Feral, Arrogant, Short-Tempered Predator AI (Guideau-inspired).
 * States: PROWL -> INVESTIGATE -> BLOOD_TRACK -> CHARGE_AND_MAUL -> TRAPPED_ENRAGED -> DOWNED -> TRUE_FORM
 */
export class BeastAI {
  private readonly scene: Scene;
  private readonly level: LevelBuilder;
  private readonly gore: GoreSystem;
  private readonly sound: SoundEngine;
  private readonly callbacks: BeastCallbacks;
  public readonly model: EnemyModelHandle;

  public readonly position = new Vector3(0, 0, 21.5);
  public yaw = Math.PI;
  public form: BeastForm = 'BASE';
  public state: BeastAIState = 'PROWL';

  // Combat & Limb Health (Base Form)
  public hp = 260;
  public readonly maxHp = 260;
  public downCount = 0;
  private leftLegHp = 55;
  private rightLegHp = 55;
  private leftArmHp = 50;
  private rightArmHp = 50;
  public leftLegCrippled = false;
  public rightLegCrippled = false;
  public leftArmCrippled = false;
  public rightArmCrippled = false;

  // Timers & movement
  private stateTimer = 0;
  private enragedTimer = 0;
  private staggerTimer = 0;
  private staggerAmount = 0;
  private attackCooldown = 0;
  private attackSwingTimer = 0;
  private attackDidHit = false;
  private decoyDivertTimer = 0;

  // Safe Room door banging state
  private doorBangTimer = 0;
  private baseDoorBangs = 0;

  // Pathing & acoustic memory
  private path: Vector3[] = [];
  private repathTimer = 0;
  private targetPos = new Vector3(0, 0, 14);
  private stepAccum = 0;
  private snarlTimer = 4.5;
  private tauntCooldown = 0;
  private sightLostTimer = 0;
  private knockbackVel = Vector3.Zero();

  constructor(
    scene: Scene,
    materials: MaterialBank,
    level: LevelBuilder,
    gore: GoreSystem,
    sound: SoundEngine,
    callbacks: BeastCallbacks
  ) {
    this.scene = scene;
    this.level = level;
    this.gore = gore;
    this.sound = sound;
    this.callbacks = callbacks;

    this.model = EnemyModelFactory.create(this.scene, materials);
    this.model.root.position.copyFrom(this.position);
    this.model.root.rotation.y = this.yaw;
  }

  private emitTaunt(line: string, force = false, duration = 3.8): void {
    if (!force && this.tauntCooldown > 0) return;
    this.tauntCooldown = force ? 4.0 : 7.5;
    this.callbacks.onTaunt(line, duration);
  }

  /** Hybrid True Form Escalation Trigger (2/2 Fuses OR 2 Downs OR 6-min timer) */
  public triggerTrueForm(): void {
    if (this.form === 'TRUE') return;
    this.form = 'TRUE';
    this.state = 'TRUE_FORM';
    this.stateTimer = 1.65; // Dramatic awakening lock before apex chase begins
    this.leftLegCrippled = false;
    this.rightLegCrippled = false;
    this.leftArmCrippled = false;
    this.rightArmCrippled = false;
    this.staggerTimer = 0;
    this.staggerAmount = 0;
    this.model.setForm('TRUE');
    this.sound.playTrueFormAwaken();
    this.emitTaunt(TAUNTS.trueFormAwaken[0], true, 5.2);
    this.callbacks.onTrueFormAwaken();
  }

  public onNoiseEvent(ev: NoiseEvent): void {
    if (this.state === 'DOWNED' || this.state === 'TRAPPED_ENRAGED') return;
    const dist = Vector3.Distance(this.position, ev.position);
    if (dist > ev.radius) return;

    if (this.form === 'TRUE') {
      // Sound Decoy briefly diverts True Form for ~1.6s so player can slip past!
      if (ev.type === 'decoy') {
        this.decoyDivertTimer = 1.65;
        this.targetPos.copyFrom(ev.position);
        this.path = this.level.findPath(this.position, this.targetPos, false);
        this.sound.playBeastSnarl(dist, true, true);
      }
      return;
    }

    // Base Form snaps immediately toward gunshots, decoys, or loud sprinting
    if (this.state !== 'CHARGE_AND_MAUL' || ev.type === 'decoy') {
      this.state = 'INVESTIGATE';
      this.stateTimer = ev.type === 'decoy' ? 5.5 : 8.0;
      this.targetPos.copyFrom(ev.position);
      this.path = this.level.findPath(this.position, this.targetPos, false);
      if (ev.type === 'gunshot' || ev.type === 'decoy') {
        this.sound.playBeastSnarl(dist, false, false);
      }
    }
  }

  public triggerBearTrap(trapPos: Vector3): void {
    if (this.state === 'DOWNED') return;

    this.gore.spawnFloorBlood(trapPos, 1.45);
    this.gore.spawnArterialBurst(
      new Vector3(trapPos.x, 0.45, trapPos.z),
      Vector3.Up(),
      14,
      4.2
    );

    if (this.form === 'TRUE') {
      // True Form snags briefly (1.2s) before ripping the steel trap apart!
      this.state = 'TRAPPED_ENRAGED';
      this.stateTimer = 1.25;
      this.sound.playBeastSnarl(4, true, true);
      this.emitTaunt("SCRAP IRON?! DON'T MAKE ME LAUGH!", true, 3.2);
      return;
    }

    // Base Form pinned furiously for 3.5 seconds!
    this.state = 'TRAPPED_ENRAGED';
    this.stateTimer = 3.5;
    this.enragedTimer = 12.0;
    this.hp = Math.max(1, this.hp - 22);
    this.sound.playBoneSnap();
    this.sound.playBeastSnarl(3, true, false);
    this.emitTaunt(pickRandom(TAUNTS.trapped), true, 3.8);
  }

  public handleHitZone(hit: HitZoneResult, playerPos: Vector3): void {
    // Visceral gore splatter on EVERY hit (both Base & True Form)
    this.sound.playFleshImpact(hit.isShotgun);
    this.gore.spawnArterialBurst(
      hit.hitPoint,
      hit.shotDirection.scale(-0.45).add(new Vector3(0, 0.45, 0)),
      hit.isShotgun ? 10 : 7,
      hit.isShotgun ? 5.2 : 4.0
    );
    this.gore.spawnFloorBlood(this.position, hit.isShotgun ? 1.15 : 0.78);

    // Spray blood onto nearest wall behind Beast
    const behindRay = new Ray(hit.hitPoint, hit.shotDirection, 4.5);
    const wallHit = this.scene.pickWithRay(
      behindRay,
      (m) => m.isPickable && m.metadata?.surface === 'wall'
    );
    if (wallHit && wallHit.hit && wallHit.pickedPoint) {
      const wn = wallHit.getNormal(true) ?? hit.shotDirection.scale(-1);
      this.gore.spawnSurfaceBlood(wallHit.pickedPoint, wn, hit.isShotgun ? 1.3 : 0.85);
    }

    if (hit.hitZone === 'Head') {
      this.callbacks.onLimbHit(true);
    } else if (hit.hitZone !== 'Torso') {
      this.callbacks.onLimbHit(false);
    }

    // True Form shrugs off bullets completely (cannot stagger, cripple, or down!)
    if (this.form === 'TRUE') {
      if (hit.hitZone === 'Torso' && hit.isShotgun && hit.distance < 5.5) {
        this.model.showWound('Torso');
      }
      return;
    }

    if (this.state === 'DOWNED') return;

    // Alert & lock onto shooter immediately
    if (this.state === 'PROWL' || this.state === 'INVESTIGATE' || this.state === 'BLOOD_TRACK') {
      this.state = 'CHARGE_AND_MAUL';
      this.targetPos.copyFrom(playerPos);
      this.emitTaunt(pickRandom(TAUNTS.spotted), false);
    }

    let dmgMult = 1.0;

    switch (hit.hitZone) {
      case 'Head': {
        dmgMult = 2.4;
        this.model.showWound('Head');
        this.sound.playBoneSnap();
        // Brief headshot stun (1.1s)
        this.staggerTimer = Math.max(this.staggerTimer, 1.1);
        this.staggerAmount = 1.0;
        this.attackSwingTimer = 0; // Interrupt incoming lunge
        break;
      }
      case 'LeftLeg':
      case 'RightLeg': {
        dmgMult = 1.15;
        if (hit.hitZone === 'LeftLeg') {
          this.leftLegHp -= hit.damage;
          if (!this.leftLegCrippled && this.leftLegHp <= 0) {
            this.leftLegCrippled = true;
            this.onLimbCrippled('LeftLeg');
          }
        } else {
          this.rightLegHp -= hit.damage;
          if (!this.rightLegCrippled && this.rightLegHp <= 0) {
            this.rightLegCrippled = true;
            this.onLimbCrippled('RightLeg');
          }
        }
        break;
      }
      case 'LeftArm':
      case 'RightArm': {
        dmgMult = 1.0;
        if (hit.hitZone === 'LeftArm') {
          this.leftArmHp -= hit.damage;
          if (!this.leftArmCrippled && this.leftArmHp <= 0) {
            this.leftArmCrippled = true;
            this.onLimbCrippled('LeftArm');
          }
        } else {
          this.rightArmHp -= hit.damage;
          if (!this.rightArmCrippled && this.rightArmHp <= 0) {
            this.rightArmCrippled = true;
            this.onLimbCrippled('RightArm');
          }
        }
        break;
      }
      case 'Torso': {
        dmgMult = 1.0;
        if (hit.isShotgun && hit.distance < 6.5) {
          // Close shotgun blasts open crimson chest wound + shoves Beast violently backward!
          this.model.showWound('Torso');
          this.staggerTimer = Math.max(this.staggerTimer, 0.85);
          this.staggerAmount = 1.0;
          this.attackSwingTimer = 0; // Interrupt lunge
          const pushDir = new Vector3(hit.shotDirection.x, 0, hit.shotDirection.z).normalize();
          this.knockbackVel.copyFrom(pushDir.scale(8.5));
        }
        break;
      }
    }

    this.hp -= hit.damage * dmgMult;
    if (this.hp <= 0) {
      this.enterDownedState();
    }
  }

  private onLimbCrippled(zone: 'LeftLeg' | 'RightLeg' | 'LeftArm' | 'RightArm'): void {
    this.model.showWound(zone);
    this.sound.playBoneSnap();
    this.sound.playBeastSnarl(4, true, false);
    this.staggerTimer = Math.max(this.staggerTimer, 0.95);
    this.staggerAmount = 1.0;
    this.enragedTimer = 11.0; // Crippling makes it furious, not cowardly!
    this.emitTaunt(pickRandom(TAUNTS.crippled), true, 3.8);
  }

  private enterDownedState(): void {
    this.downCount++;
    this.callbacks.onBeastDowned();

    if (this.downCount >= 2) {
      // 2nd Base Form Down -> Hybrid True Form Escalation!
      this.triggerTrueForm();
      return;
    }

    this.state = 'DOWNED';
    this.stateTimer = 30.0; // Downed for 30s so player can relocate / scavenge
    this.hp = 0;
    this.attackSwingTimer = 0;
    this.sound.playBeastSnarl(3, true, false);
    this.emitTaunt("Ngh... lucky shot... I'll make you bleed for that...", true, 4.5);
  }

  private hasLineOfSight(playerPos: Vector3): boolean {
    const eye = new Vector3(this.position.x, 1.5, this.position.z);
    const target = new Vector3(playerPos.x, 1.35, playerPos.z);
    const diff = target.subtract(eye);
    const dist = diff.length();
    if (dist > 22) return false;

    const ray = new Ray(eye, diff.scale(1 / Math.max(0.001, dist)), dist);
    const hit = this.scene.pickWithRay(
      ray,
      (m) =>
        m.isPickable &&
        (m.metadata?.surface === 'wall' ||
          m.metadata?.surface === 'door' ||
          m.metadata?.surface === 'barricade')
    );
    return !hit || !hit.hit || hit.distance >= dist - 0.35;
  }

  public update(dt: number, playerPos: Vector3, playerCrouched: boolean): void {
    this.tauntCooldown = Math.max(0, this.tauntCooldown - dt);
    this.enragedTimer = Math.max(0, this.enragedTimer - dt);
    this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    this.staggerTimer = Math.max(0, this.staggerTimer - dt);
    this.staggerAmount = Math.max(0, this.staggerAmount - dt * 2.4);
    this.decoyDivertTimer = Math.max(0, this.decoyDivertTimer - dt);

    const distToPlayer = Vector3.Distance(this.position, playerPos);
    const playerInSafeRoom = this.level.isInsideSafeRoom(playerPos);

    // Apply shotgun knockback velocity decay
    if (this.knockbackVel.lengthSquared() > 0.05) {
      this.position.addInPlaceFromFloats(this.knockbackVel.x * dt, 0, this.knockbackVel.z * dt);
      this.level.resolveCircleCollision(this.position, 0.48);
      this.knockbackVel.scaleInPlace(Math.exp(-dt * 8));
    }

    // Periodic ambient predator growls
    this.snarlTimer -= dt;
    if (this.snarlTimer <= 0 && this.state !== 'DOWNED') {
      this.snarlTimer = this.form === 'TRUE' ? 3.8 : 6.2 + Math.random() * 4.5;
      if (distToPlayer < 24) {
        this.sound.playBeastSnarl(distToPlayer, this.enragedTimer > 0, this.form === 'TRUE');
      }
    }

    let currentSpeed = 0;

    // 1. DOWNED State (30s recovery)
    if (this.state === 'DOWNED') {
      this.stateTimer -= dt;
      if (this.stateTimer <= 0) {
        this.hp = this.maxHp;
        this.leftLegHp = 55;
        this.rightLegHp = 55;
        this.leftArmHp = 50;
        this.rightArmHp = 50;
        this.leftLegCrippled = false;
        this.rightLegCrippled = false;
        this.leftArmCrippled = false;
        this.rightArmCrippled = false;
        this.model.clearWounds();
        this.state = 'PROWL';
        this.enragedTimer = 14.0;
        this.sound.playBeastSnarl(distToPlayer, true, false);
        this.emitTaunt("Miss me?! Now I'm pissed.", true, 4.0);
      }
      this.syncModel(dt, 0);
      return;
    }

    // 2. TRAPPED_ENRAGED (Bear Trap Pin)
    if (this.state === 'TRAPPED_ENRAGED') {
      this.stateTimer -= dt;
      // Face player furiously while thrashing
      const toP = playerPos.subtract(this.position);
      this.yaw = Math.atan2(toP.x, toP.z);
      if (this.stateTimer <= 0) {
        this.state = this.form === 'TRUE' ? 'TRUE_FORM' : 'CHARGE_AND_MAUL';
        this.enragedTimer = 10.0;
        this.sound.playBeastSnarl(distToPlayer, true, this.form === 'TRUE');
      }
      this.syncModel(dt, 0);
      return;
    }

    // 3. Stagger pause (headshot / close torso blast)
    if (this.staggerTimer > 0) {
      this.syncModel(dt, 0);
      return;
    }

    // 4. TRUE FORM Awakening Lock
    if (this.form === 'TRUE' && this.state === 'TRUE_FORM' && this.stateTimer > 0) {
      this.stateTimer -= dt;
      const toP = playerPos.subtract(this.position);
      this.yaw = Math.atan2(toP.x, toP.z);
      this.syncModel(dt, 0);
      return;
    }

    // 5. Vision & Scent Detection (Base Form)
    const detectRange = playerCrouched ? 9.5 : 16.5;
    const canSeePlayer =
      !playerInSafeRoom && distToPlayer < detectRange && this.hasLineOfSight(playerPos);

    if (this.form === 'BASE') {
      if (canSeePlayer) {
        if (this.state !== 'CHARGE_AND_MAUL') {
          this.state = 'CHARGE_AND_MAUL';
          this.sound.playBeastSnarl(distToPlayer, true, false);
          this.emitTaunt(pickRandom(TAUNTS.spotted), false);
        }
        this.sightLostTimer = 0;
        this.targetPos.copyFrom(playerPos);
      } else if (this.state === 'CHARGE_AND_MAUL') {
        this.sightLostTimer += dt;
        if (playerInSafeRoom && this.level.safeDoorLocked) {
          // Chase up to Safe Room door, bang angrily twice, then stalk away
          this.targetPos.set(0, 0, -0.5);
          if (Vector3.Distance(this.position, this.targetPos) < 1.55) {
            this.doorBangTimer -= dt;
            if (this.doorBangTimer <= 0) {
              this.doorBangTimer = 1.85;
              this.baseDoorBangs++;
              this.sound.playDoorBang(false);
              this.callbacks.onSafeDoorBang(false);
              this.emitTaunt(pickRandom(TAUNTS.safeRoomBase), true, 3.8);
              if (this.baseDoorBangs >= 2) {
                this.baseDoorBangs = 0;
                this.pickNewProwlTarget();
                this.state = 'PROWL';
              }
            }
            this.syncModel(dt, 0);
            return;
          }
        } else if (this.sightLostTimer > 5.2) {
          this.state = 'INVESTIGATE';
          this.stateTimer = 5.5;
        }
      } else {
        // Check fresh player blood trail if not already rushing!
        const freshBlood = this.gore.getFreshestTrailNear(this.position, 18);
        if (freshBlood && !this.level.isInsideSafeRoom(freshBlood.position)) {
          if (this.state !== 'BLOOD_TRACK') {
            this.state = 'BLOOD_TRACK';
            this.emitTaunt(pickRandom(TAUNTS.bloodTrack), false);
          }
          this.targetPos.copyFrom(freshBlood.position);
        } else if (this.state === 'BLOOD_TRACK') {
          this.state = 'PROWL';
          this.pickNewProwlTarget();
        }
      }

      if (this.state === 'INVESTIGATE') {
        this.stateTimer -= dt;
        if (this.stateTimer <= 0 || Vector3.Distance(this.position, this.targetPos) < 1.3) {
          this.state = 'PROWL';
          this.pickNewProwlTarget();
        }
      } else if (this.state === 'PROWL') {
        if (Vector3.Distance(this.position, this.targetPos) < 1.4 || this.path.length === 0) {
          this.pickNewProwlTarget();
          if (Math.random() < 0.28 && distToPlayer < 20) {
            this.emitTaunt(pickRandom(TAUNTS.prowl), false);
          }
        }
      }
    } else {
      // TRUE FORM: Relentless apex hunt toward player (unless briefly diverted by Sound Decoy)
      this.state = 'TRUE_FORM';
      if (this.decoyDivertTimer <= 0) {
        if (playerInSafeRoom && this.level.safeDoorLocked && !this.level.safeDoorBreached) {
          // Slam Safe Room blast door and breach after 3 strikes!
          this.targetPos.set(0, 0, -0.5);
          if (Vector3.Distance(this.position, this.targetPos) < 1.65) {
            this.yaw = Math.PI; // Face South toward door
            this.doorBangTimer -= dt;
            if (this.doorBangTimer <= 0) {
              this.doorBangTimer = 2.55;
              const breached = this.level.damageSafeDoor();
              this.sound.playDoorBang(true);
              this.callbacks.onSafeDoorBang(breached);
              if (breached) {
                this.emitTaunt("FOUND YOU. DIE.", true, 4.0);
                this.path = [playerPos.clone()];
              } else {
                this.emitTaunt(pickRandom(TAUNTS.trueFormHunt), true, 3.5);
              }
            }
            this.syncModel(dt, 0);
            return;
          }
        } else {
          this.targetPos.copyFrom(playerPos);
        }
      }
    }

    // 6. Smash Wooden Barricades on contact during aggressive rush or True Form
    if (
      this.form === 'TRUE' ||
      this.state === 'CHARGE_AND_MAUL' ||
      this.state === 'BLOOD_TRACK' ||
      this.enragedTimer > 0
    ) {
      const bar = this.level.findBarricadeNear(this.position, 1.55);
      if (bar) {
        this.level.breakBarricade(bar);
        this.sound.playWoodSmash();
        this.sound.playBeastSnarl(distToPlayer, true, this.form === 'TRUE');
        this.attackSwingTimer = 0.45;
      }
    }

    // 7. Melee Attack Execution
    const armCrippled = this.leftArmCrippled || this.rightArmCrippled;
    const attackRange = this.form === 'TRUE' ? 2.25 : armCrippled ? 1.48 : 1.95;

    if (this.attackSwingTimer > 0) {
      this.attackSwingTimer = Math.max(0, this.attackSwingTimer - dt);
      const progress = 1 - this.attackSwingTimer / 0.48;
      if (!this.attackDidHit && progress >= 0.45) {
        this.attackDidHit = true;
        // Check hit connect (arm injury makes attacks slightly wilder/less accurate)
        const missChance = this.form === 'BASE' && armCrippled ? 0.25 : 0;
        const stillInRange =
          Vector3.Distance(this.position, playerPos) <= attackRange + 0.45 &&
          (!playerInSafeRoom || !this.level.safeDoorLocked);
        if (stillInRange && Math.random() >= missChance) {
          const isTrue = this.form === 'TRUE';
          this.sound.playPlayerDamage(isTrue);
          this.callbacks.onAttackPlayer(isTrue ? 100 : 28, isTrue);
        }
      }
    } else if (
      distToPlayer <= attackRange &&
      this.attackCooldown <= 0 &&
      (!playerInSafeRoom || !this.level.safeDoorLocked)
    ) {
      this.attackSwingTimer = 0.48;
      this.attackDidHit = false;
      this.attackCooldown = this.form === 'TRUE' ? 1.05 : this.enragedTimer > 0 ? 1.15 : 1.45;
      this.sound.playBeastSnarl(distToPlayer, true, this.form === 'TRUE');
    }

    // 8. Compute Movement Speed & Follow Waypoint Path
    if (this.form === 'TRUE') {
      currentSpeed = 4.55; // Slightly slower than full player sprint (5.45) so panic-escape is thrilling & winnable!
    } else if (this.leftLegCrippled && this.rightLegCrippled) {
      currentSpeed = this.enragedTimer > 0 ? 2.35 : 1.85; // Furious low crawl
    } else if (this.leftLegCrippled || this.rightLegCrippled) {
      currentSpeed = this.state === 'CHARGE_AND_MAUL' ? 3.05 : 2.1; // Heavy limp
    } else {
      switch (this.state) {
        case 'CHARGE_AND_MAUL':
          currentSpeed = this.enragedTimer > 0 ? 4.85 : 4.35;
          break;
        case 'BLOOD_TRACK':
          currentSpeed = 3.55;
          break;
        case 'INVESTIGATE':
          currentSpeed = 3.25;
          break;
        default:
          currentSpeed = 2.55;
      }
    }

    const allowSafeRoom = !this.level.safeDoorLocked || this.level.safeDoorBreached;
    this.repathTimer -= dt;
    if (this.repathTimer <= 0) {
      this.repathTimer = 0.45;
      if (canSeePlayer && distToPlayer < 9.5) {
        this.path = [this.targetPos.clone()];
      } else {
        this.path = this.level.findPath(this.position, this.targetPos, allowSafeRoom);
      }
    }

    const nextNode = this.path[0] ?? this.targetPos;
    const dx = nextNode.x - this.position.x;
    const dz = nextNode.z - this.position.z;
    const stepDist = Math.hypot(dx, dz);

    let movedSpeed = 0;
    if (stepDist > 0.35 && this.attackSwingTimer <= 0.1) {
      const dirX = dx / stepDist;
      const dirZ = dz / stepDist;
      const step = Math.min(stepDist, currentSpeed * dt);
      this.position.x += dirX * step;
      this.position.z += dirZ * step;
      this.level.resolveCircleCollision(this.position, 0.48, this.level.safeDoorBreached);

      const targetYaw = Math.atan2(dirX, dirZ);
      let diffYaw = targetYaw - this.yaw;
      while (diffYaw > Math.PI) diffYaw -= Math.PI * 2;
      while (diffYaw < -Math.PI) diffYaw += Math.PI * 2;
      this.yaw += diffYaw * Math.min(1, dt * 10);

      movedSpeed = currentSpeed;
      this.stepAccum += step;
      const stride = this.form === 'TRUE' ? 1.8 : 1.55;
      if (this.stepAccum >= stride) {
        this.stepAccum = 0;
        this.sound.playBeastFootstep(distToPlayer, this.form === 'TRUE');
      }
    } else if (this.path.length > 1) {
      this.path.shift();
    }

    this.syncModel(dt, movedSpeed);
  }

  private pickNewProwlTarget(): void {
    // Pick aggressive corridor waypoints outside Safe Room (ids 1..16)
    const id = 1 + Math.floor(Math.random() * (this.level.waypoints.length - 1));
    this.targetPos.copyFrom(this.level.waypoints[id].position);
    this.path = this.level.findPath(this.position, this.targetPos, false);
  }

  private syncModel(dt: number, moveSpeed: number): void {
    this.model.root.position.copyFrom(this.position);
    this.model.root.rotation.y = this.yaw;
    const attackProg = this.attackSwingTimer > 0 ? 1 - this.attackSwingTimer / 0.48 : 0;
    this.model.updateAnimation({
      dt,
      state: this.state,
      form: this.form,
      moveSpeed,
      leftLegCrippled: this.leftLegCrippled,
      rightLegCrippled: this.rightLegCrippled,
      leftArmCrippled: this.leftArmCrippled,
      rightArmCrippled: this.rightArmCrippled,
      attackSwingProgress: attackProg,
      staggerAmount: this.staggerAmount,
    });
  }

  public reset(): void {
    this.position.set(0, 0, 21.5);
    this.yaw = Math.PI;
    this.form = 'BASE';
    this.state = 'PROWL';
    this.hp = this.maxHp;
    this.downCount = 0;
    this.leftLegHp = 55;
    this.rightLegHp = 55;
    this.leftArmHp = 50;
    this.rightArmHp = 50;
    this.leftLegCrippled = false;
    this.rightLegCrippled = false;
    this.leftArmCrippled = false;
    this.rightArmCrippled = false;
    this.stateTimer = 0;
    this.enragedTimer = 0;
    this.staggerTimer = 0;
    this.staggerAmount = 0;
    this.attackCooldown = 0;
    this.attackSwingTimer = 0;
    this.decoyDivertTimer = 0;
    this.doorBangTimer = 0;
    this.baseDoorBangs = 0;
    this.repathTimer = 0;
    this.tauntCooldown = 0;
    this.knockbackVel.set(0, 0, 0);
    this.model.setForm('BASE');
    this.model.clearWounds();
    this.pickNewProwlTarget();
    this.syncModel(0.016, 0);
  }
}
