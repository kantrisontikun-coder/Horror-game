import { Scene } from '@babylonjs/core/scene';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface MaterialBank {
  concreteWall: PBRMaterial;
  concreteFloor: PBRMaterial;
  ceiling: PBRMaterial;
  rustedMetal: PBRMaterial;
  safeDoorMetal: PBRMaterial;
  woodBarricade: PBRMaterial;
  cableYellow: PBRMaterial;
  cableCyan: PBRMaterial;
  bloodDecals: PBRMaterial[];
  woundOverlay: PBRMaterial;
  corpseSuit: PBRMaterial;
  crateMat: PBRMaterial;
  createSignMaterial: (
    name: string,
    header: string,
    sub: string,
    accentHex: string
  ) => PBRMaterial;
}

export function createProceduralMaterials(scene: Scene): MaterialBank {
  // 1. Grimy industrial concrete wall
  const wallTex = new DynamicTexture('tex_wall', 512, scene, true);
  const wCtx = wallTex.getContext();
  const rngW = mulberry32(101);
  wCtx.fillStyle = '#2d3033';
  wCtx.fillRect(0, 0, 512, 512);

  // Subtle vertical grime streaks & concrete pores
  for (let i = 0; i < 4200; i++) {
    const x = rngW() * 512;
    const y = rngW() * 512;
    const v = Math.floor(32 + rngW() * 34);
    wCtx.fillStyle = `rgba(${v},${v + 2},${v + 3},0.35)`;
    wCtx.fillRect(x, y, 2 + rngW() * 5, 2 + rngW() * 5);
  }
  // Concrete panel seams
  wCtx.strokeStyle = 'rgba(12,13,15,0.75)';
  wCtx.lineWidth = 3;
  wCtx.strokeRect(2, 2, 508, 252);
  wCtx.strokeRect(2, 256, 508, 254);
  // Water & rust stains near bottom
  for (let i = 0; i < 38; i++) {
    const x = rngW() * 512;
    const len = 80 + rngW() * 240;
    const grad = wCtx.createLinearGradient(x, 0, x, len);
    grad.addColorStop(0, 'rgba(18,12,10,0.48)');
    grad.addColorStop(1, 'rgba(18,12,10,0)');
    wCtx.fillStyle = grad;
    wCtx.fillRect(x, 0, 3 + rngW() * 10, len);
  }
  // Caution stripe band near lower wall
  wCtx.fillStyle = 'rgba(95,72,18,0.32)';
  wCtx.fillRect(0, 415, 512, 18);
  wallTex.uScale = 1.5;
  wallTex.vScale = 1.0;
  wallTex.update();

  const concreteWall = new PBRMaterial('mat_concrete_wall', scene);
  concreteWall.albedoTexture = wallTex;
  concreteWall.metallic = 0.04;
  concreteWall.roughness = 0.9;
  concreteWall.ambientColor = new Color3(0.05, 0.05, 0.06);

  // 2. Concrete floor with moisture & industrial tiles
  const floorTex = new DynamicTexture('tex_floor', 512, scene, true);
  const fCtx = floorTex.getContext();
  const rngF = mulberry32(202);
  fCtx.fillStyle = '#242629';
  fCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 5000; i++) {
    const v = Math.floor(22 + rngF() * 32);
    fCtx.fillStyle = `rgba(${v},${v + 1},${v + 3},0.35)`;
    fCtx.fillRect(rngF() * 512, rngF() * 512, 2 + rngF() * 6, 2 + rngF() * 6);
  }
  fCtx.strokeStyle = 'rgba(8,9,10,0.8)';
  fCtx.lineWidth = 3;
  for (let gx = 0; gx <= 512; gx += 128) {
    fCtx.beginPath();
    fCtx.moveTo(gx, 0);
    fCtx.lineTo(gx, 512);
    fCtx.stroke();
    fCtx.beginPath();
    fCtx.moveTo(0, gx);
    fCtx.lineTo(512, gx);
    fCtx.stroke();
  }
  floorTex.uScale = 14;
  floorTex.vScale = 12;
  floorTex.update();

  const concreteFloor = new PBRMaterial('mat_concrete_floor', scene);
  concreteFloor.albedoTexture = floorTex;
  concreteFloor.metallic = 0.06;
  concreteFloor.roughness = 0.82;

  // 3. Ceiling
  const ceiling = new PBRMaterial('mat_ceiling', scene);
  ceiling.albedoColor = new Color3(0.09, 0.095, 0.105);
  ceiling.metallic = 0.1;
  ceiling.roughness = 0.94;

  // 4. Rusted industrial steel
  const metalTex = new DynamicTexture('tex_metal', 512, scene, true);
  const mCtx = metalTex.getContext();
  const rngM = mulberry32(303);
  mCtx.fillStyle = '#363b40';
  mCtx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 32) {
    mCtx.fillStyle = y % 64 === 0 ? 'rgba(0,0,0,0.22)' : 'rgba(255,255,255,0.05)';
    mCtx.fillRect(0, y, 512, 16);
  }
  for (let i = 0; i < 650; i++) {
    const x = rngM() * 512;
    const y = rngM() * 512;
    mCtx.fillStyle = `rgba(${78 + Math.floor(rngM() * 40)},${36 + Math.floor(rngM() * 20)},${18},0.28)`;
    mCtx.beginPath();
    mCtx.arc(x, y, 4 + rngM() * 18, 0, Math.PI * 2);
    mCtx.fill();
  }
  metalTex.update();

  const rustedMetal = new PBRMaterial('mat_rusted_metal', scene);
  rustedMetal.albedoTexture = metalTex;
  rustedMetal.metallic = 0.72;
  rustedMetal.roughness = 0.56;

  // 5. Heavy Safe Room blast door
  const doorTex = new DynamicTexture('tex_safedoor', 512, scene, true);
  const dCtx = doorTex.getContext() as unknown as CanvasRenderingContext2D;
  dCtx.fillStyle = '#2d3338';
  dCtx.fillRect(0, 0, 512, 512);
  dCtx.strokeStyle = '#14171a';
  dCtx.lineWidth = 14;
  dCtx.strokeRect(18, 18, 476, 476);
  // Hazard chevrons at bottom
  dCtx.fillStyle = '#a07918';
  dCtx.fillRect(24, 420, 464, 54);
  dCtx.fillStyle = '#151515';
  for (let x = -40; x < 520; x += 48) {
    dCtx.beginPath();
    dCtx.moveTo(x, 420);
    dCtx.lineTo(x + 24, 420);
    dCtx.lineTo(x + 4, 474);
    dCtx.lineTo(x - 20, 474);
    dCtx.closePath();
    dCtx.fill();
  }
  dCtx.fillStyle = '#cfd6db';
  dCtx.font = 'bold 42px monospace';
  dCtx.textAlign = 'center';
  dCtx.fillText('SAFE ROOM', 256, 170);
  dCtx.fillStyle = '#cc2c2c';
  dCtx.font = 'bold 26px monospace';
  dCtx.fillText('BLAST LOCK // SEC-09', 256, 215);
  doorTex.update();

  const safeDoorMetal = new PBRMaterial('mat_safedoor', scene);
  safeDoorMetal.albedoTexture = doorTex;
  safeDoorMetal.metallic = 0.78;
  safeDoorMetal.roughness = 0.44;

  // 6. Splintered wood planks (Wooden Barricades)
  const woodTex = new DynamicTexture('tex_wood', 512, scene, true);
  const wdCtx = woodTex.getContext() as unknown as CanvasRenderingContext2D;
  const rngWd = mulberry32(404);
  wdCtx.fillStyle = '#4e3522';
  wdCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 420; i++) {
    const y = rngWd() * 512;
    wdCtx.fillStyle = rngWd() > 0.5 ? 'rgba(28,16,8,0.38)' : 'rgba(110,78,48,0.22)';
    wdCtx.fillRect(0, y, 512, 2 + rngWd() * 5);
  }
  wdCtx.strokeStyle = '#1d120a';
  wdCtx.lineWidth = 4;
  for (let y = 0; y < 512; y += 128) {
    wdCtx.beginPath();
    wdCtx.moveTo(0, y);
    wdCtx.lineTo(512, y);
    wdCtx.stroke();
  }
  woodTex.update();

  const woodBarricade = new PBRMaterial('mat_wood_barricade', scene);
  woodBarricade.albedoTexture = woodTex;
  woodBarricade.metallic = 0.02;
  woodBarricade.roughness = 0.88;

  // 7. Colored floor cables for environmental wayfinding
  const cableYellow = new PBRMaterial('mat_cable_yellow', scene);
  cableYellow.albedoColor = new Color3(0.85, 0.65, 0.1);
  cableYellow.emissiveColor = new Color3(0.18, 0.13, 0.02);
  cableYellow.metallic = 0.1;
  cableYellow.roughness = 0.45;

  const cableCyan = new PBRMaterial('mat_cable_cyan', scene);
  cableCyan.albedoColor = new Color3(0.12, 0.72, 0.82);
  cableCyan.emissiveColor = new Color3(0.02, 0.15, 0.18);
  cableCyan.metallic = 0.1;
  cableCyan.roughness = 0.45;

  // 8. Four high-gloss wet blood splatter decal materials (roughness: 0.12)
  const bloodDecals: PBRMaterial[] = [];
  for (let variant = 0; variant < 4; variant++) {
    const bTex = new DynamicTexture(`tex_blood_${variant}`, 256, scene, true);
    bTex.hasAlpha = true;
    const bCtx = bTex.getContext() as unknown as CanvasRenderingContext2D;
    const rngB = mulberry32(900 + variant * 77);
    bCtx.clearRect(0, 0, 256, 256);

    // Core crimson pool
    const cx = 128 + (rngB() - 0.5) * 20;
    const cy = 128 + (rngB() - 0.5) * 20;
    const coreR = 38 + rngB() * 24;
    const grad = bCtx.createRadialGradient(cx, cy, coreR * 0.15, cx, cy, coreR * 1.45);
    grad.addColorStop(0, 'rgba(65, 2, 4, 0.98)');
    grad.addColorStop(0.65, 'rgba(105, 5, 8, 0.92)');
    grad.addColorStop(1, 'rgba(85, 4, 6, 0)');
    bCtx.fillStyle = grad;
    bCtx.beginPath();
    bCtx.arc(cx, cy, coreR * 1.45, 0, Math.PI * 2);
    bCtx.fill();

    // Irregular arterial lobes and directional droplets
    for (let j = 0; j < 26; j++) {
      const ang = rngB() * Math.PI * 2;
      const dist = coreR * (0.45 + rngB() * 1.55);
      const px = cx + Math.cos(ang) * dist;
      const py = cy + Math.sin(ang) * dist;
      const rx = 4 + rngB() * 16;
      const ry = 2 + rngB() * 8;
      bCtx.save();
      bCtx.translate(px, py);
      bCtx.rotate(ang);
      bCtx.fillStyle = `rgba(${72 + Math.floor(rngB() * 48)}, 3, 6, ${0.7 + rngB() * 0.28})`;
      bCtx.beginPath();
      bCtx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      bCtx.fill();
      bCtx.restore();
    }
    bTex.update();

    const bloodMat = new PBRMaterial(`mat_blood_decal_${variant}`, scene);
    bloodMat.albedoTexture = bTex;
    bloodMat.useAlphaFromAlbedoTexture = true;
    bloodMat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
    bloodMat.metallic = 0.08;
    bloodMat.roughness = 0.12; // Wet glossy specular catches flashlight beam
    bloodMat.reflectivityColor = new Color3(0.95, 0.35, 0.35);
    bloodMat.clearCoat.isEnabled = true;
    bloodMat.clearCoat.intensity = 0.85;
    bloodMat.clearCoat.roughness = 0.08;
    bloodMat.backFaceCulling = false;
    bloodMat.zOffset = -2;
    bloodDecals.push(bloodMat);
  }

  // 9. Dark crimson exposed flesh / torso wound overlay
  const woundOverlay = new PBRMaterial('mat_wound_overlay', scene);
  woundOverlay.albedoColor = new Color3(0.32, 0.015, 0.02);
  woundOverlay.emissiveColor = new Color3(0.08, 0.004, 0.006);
  woundOverlay.metallic = 0.06;
  woundOverlay.roughness = 0.12;
  woundOverlay.clearCoat.isEnabled = true;
  woundOverlay.clearCoat.intensity = 0.9;
  woundOverlay.clearCoat.roughness = 0.08;

  // 10. Corpse hazmat suit & industrial crates
  const corpseSuit = new PBRMaterial('mat_corpse_suit', scene);
  corpseSuit.albedoColor = new Color3(0.34, 0.33, 0.26);
  corpseSuit.metallic = 0.05;
  corpseSuit.roughness = 0.78;

  const crateMat = new PBRMaterial('mat_crate', scene);
  crateMat.albedoColor = new Color3(0.18, 0.21, 0.22);
  crateMat.metallic = 0.35;
  crateMat.roughness = 0.65;

  const createSignMaterial = (
    name: string,
    header: string,
    sub: string,
    accentHex: string
  ): PBRMaterial => {
    const tex = new DynamicTexture(`tex_sign_${name}`, { width: 512, height: 192 }, scene, true);
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    ctx.fillStyle = '#121518';
    ctx.fillRect(0, 0, 512, 192);
    ctx.fillStyle = accentHex;
    ctx.fillRect(0, 0, 512, 18);
    ctx.fillRect(0, 174, 512, 18);
    ctx.fillStyle = '#dfe5ea';
    ctx.font = 'bold 54px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(header, 256, 92);
    ctx.fillStyle = accentHex;
    ctx.font = 'bold 28px monospace';
    ctx.fillText(sub, 256, 144);
    tex.update();

    const mat = new PBRMaterial(`mat_sign_${name}`, scene);
    mat.albedoTexture = tex;
    mat.emissiveTexture = tex;
    mat.emissiveIntensity = 0.35;
    mat.metallic = 0.2;
    mat.roughness = 0.55;
    return mat;
  };

  return {
    concreteWall,
    concreteFloor,
    ceiling,
    rustedMetal,
    safeDoorMetal,
    woodBarricade,
    cableYellow,
    cableCyan,
    bloodDecals,
    woundOverlay,
    corpseSuit,
    crateMat,
    createSignMaterial,
  };
}
