import type { Vector3 } from '@babylonjs/core/Maths/math.vector';

export type HitZoneName =
  | 'Head'
  | 'Torso'
  | 'LeftArm'
  | 'RightArm'
  | 'LeftLeg'
  | 'RightLeg';

export type CameraMode = 'FPS' | 'TPS';
export type WeaponType = 'pistol' | 'shotgun';
export type GadgetType = 'trap' | 'decoy';
export type TraumaType = 'bleeding' | 'leg' | 'arm';
export type BeastForm = 'BASE' | 'TRUE';

export type BeastAIState =
  | 'PROWL'
  | 'INVESTIGATE'
  | 'BLOOD_TRACK'
  | 'CHARGE_AND_MAUL'
  | 'TRAPPED_ENRAGED'
  | 'DOWNED'
  | 'TRUE_FORM';

export type NoiseType = 'gunshot' | 'decoy' | 'sprint' | 'barricade' | 'door';

export interface NoiseEvent {
  position: Vector3;
  radius: number;
  type: NoiseType;
  timestamp: number;
}

export interface TraumaState {
  bleeding: boolean;
  leg: boolean;
  arm: boolean;
}

export interface BoxCollider2D {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  active: boolean;
  tag?: 'wall' | 'barricade' | 'safeDoor' | 'prop';
}

export type InteractKind =
  | 'clipboard'
  | 'safeDoor'
  | 'extraction'
  | 'fuse'
  | 'shotgun'
  | 'ammo_pistol'
  | 'ammo_shotgun'
  | 'bandage'
  | 'trap'
  | 'decoy';

export interface InteractableItem {
  id: string;
  label: string;
  position: Vector3;
  radius: number;
  active: boolean;
  kind: InteractKind;
  onInteract: () => void;
}

export interface InputState {
  moveX: number;
  moveY: number;
  lookDeltaX: number;
  lookDeltaY: number;
  sprint: boolean;
  crouchToggle: boolean;
  fireHeld: boolean;
  firePressed: boolean;
  adsHeld: boolean;
  reloadPressed: boolean;
  weaponSwapPressed: boolean;
  selectWeapon?: WeaponType;
  gadgetUsePressed: boolean;
  gadgetSwapPressed: boolean;
  healHeld: boolean;
  interactPressed: boolean;
  cameraTogglePressed: boolean;
}

export interface ObjectiveMarkerData {
  id: string;
  label: string;
  position: Vector3;
  color: string;
  active: boolean;
}

export interface GameStats {
  timeSeconds: number;
  shotsFired: number;
  limbHits: number;
  headshots: number;
  trapsTriggered: number;
  beastDowns: number;
  trueFormTriggered: boolean;
}

export interface HitZoneResult {
  hitZone: HitZoneName;
  damage: number;
  distance: number;
  isShotgun: boolean;
  hitPoint: Vector3;
  hitNormal: Vector3;
  shotDirection: Vector3;
}
