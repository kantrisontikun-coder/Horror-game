# SECTOR-09 — Mobile-First 3D Gore & Survival Horror Demo

A fully playable, mobile-first 3D Gore & Survival Horror web demo built strictly with **Babylon.js + Vite + TypeScript** (zero external runtime assets — 100% procedural 3D meshes, procedural canvas PBR textures, and procedural Web Audio API sound design).

## Features
- **Safe Room Extraction Loop (5–10 min):** Start in the lockable Safe Room, read the diegetic lockdown clipboard, uncover the blood-dragged corpse clue outside, recover **2 Power Fuses** from opposite wings (Wing A Armory/Generator & Wing B Medical/Substation), and trigger the Safe Room Extraction Switch.
- **Dual Camera Modes (FPS ↔ TPS Over-the-Shoulder):** Switch anytime with the on-screen `CAM` button or `V` key. TPS mode features a stylized articulated Survivor rig, RE2-style right-shoulder ADS zoom, spring-arm wall collision, and a crimson Laser Sight for surgical limb/head targeting.
- **Heavy Firearms & Tactical Gadgets:**
  - **9mm Heavy Service Pistol** (7-round mag, high precision, deliberate mag reload)
  - **12ga Pump-Action Shotgun** (Wing A Armory pickup, heavy knockback/stagger, 48ms micro hit-stop, **interruptible 1-by-1 shell reload**)
  - **Bear Trap** (3.5s Base Form pin / 1.2s True Form snag) & **Sound Decoy Canister** (throwable acoustic lure)
- **Tactical Disabling & Visceral Gore:** Articulated hit-zones (`Head`, `Torso`, `LeftArm`, `RightArm`, `LeftLeg`, `RightLeg`), pooled glossy wet blood decals (`roughness: 0.12`, cap 40), crimson chest/limb wound overlays, arterial spray, and limping/crawling behavioral consequences.
- **3 Real-Time Player Trauma States:** Severe Bleeding (leaves trackable blood trail), Leg Trauma (disables sprint + limp), Arm Trauma (aim sway + 50% slower reload). Hold `HEAL` (2.5s, drops weapon, no pause) to treat wounds in priority order.
- **The Beast — Base Form & True Form Escalation (Guideau-Inspired):**
  - *Base Form:* Feral, arrogant predator with glowing golden eyes (`PROWL`, `INVESTIGATE`, `BLOOD_TRACK`, `CHARGE_AND_MAUL`, `TRAPPED_ENRAGED`, `DOWNED`). Smashes through wooden barricades.
  - *True Form:* Awakens on **2/2 Fuses collected**, **2 Base Form downs**, or **6-minute timer** — towering masked apex predator with an oversized beastly Right Arm capable of a **one-punch instant kill** that can breach even the locked Safe Room blast door after 3 impacts.

## Swapping in Your Custom Blender `.glb` OC Model
All enemy geometry and hit-zone wiring live cleanly in [`src/entities/EnemyModelFactory.ts`](src/entities/EnemyModelFactory.ts):
1. Export your Base Form and/or True Form from Blender as `.glb` into `public/models/`.
2. Set `baseFormGlbUrl` / `trueFormGlbUrl` inside `DEFAULT_ENEMY_MODEL_CONFIG`.
3. Select `mappingMode`:
   - `'bone'` — Single skinned mesh with Blender/Mixamo Armature; hit-zone capsules attach automatically via `boneMap`.
   - `'submesh'` — Separate named sub-meshes (`Head`, `Torso`, `LeftArm`, `RightArm`, `LeftLeg`, `RightLeg`) via `submeshMap`.

## Run Locally
```bash
npm install
npm run dev
```
Build for production:
```bash
npm run build
```
