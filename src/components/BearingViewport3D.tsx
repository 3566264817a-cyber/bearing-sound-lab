import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Pause, Play, Eye, RotateCcw } from 'lucide-react';
import {
  BearingSpec,
  CharacteristicFrequencies,
  FaultType,
} from '../dsp/bearingModels';

interface BearingViewport3DProps {
  bearing: BearingSpec;
  faultType: FaultType;
  frequencies: CharacteristicFrequencies;
  severity: number;
  audioActive: boolean;
}

type CameraPreset = 'cutaway' | 'front' | 'isometric';

interface RippleSlot {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  maxAge: number;
  active: boolean;
}

function wrapAngleDiff(a: number, b: number): number {
  return Math.atan2(Math.sin(a - b), Math.cos(a - b));
}

function disposeObjectTree(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        for (const val of Object.values(m)) {
          if (val instanceof THREE.Texture) {
            val.dispose();
          }
        }
        m.dispose();
      }
    }
  });
}

export const BearingViewport3D: React.FC<BearingViewport3DProps> = ({
  bearing,
  faultType,
  frequencies,
  severity,
  audioActive,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [paused, setPaused] = useState(false);
  const [slowMoScale, setSlowMoScale] = useState<number>(0.045);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('cutaway');
  const [impactCount, setImpactCount] = useState(0);
  const [webglError, setWebglError] = useState<string | null>(null);

  // Live animation refs so slider tweaks never reconstruct WebGL context
  const liveRef = useRef({
    faultType,
    frequencies,
    severity,
    paused,
    slowMoScale,
  });
  liveRef.current = { faultType, frequencies, severity, paused, slowMoScale };

  const cameraActionRef = useRef<((preset: CameraPreset) => void) | null>(null);
  const pulseFaultRef = useRef<((ft: FaultType) => void) | null>(null);

  useEffect(() => {
    pulseFaultRef.current?.(faultType);
  }, [faultType]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError('当前浏览器环境未启用 WebGL 渲染，3D 剖切视口已降级。');
      return;
    }

    setWebglError(null);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth || 640, container.clientHeight || 380);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    // Controlled studio exposure prevents white blowout on machined chrome steel
    renderer.toneMappingExposure = 0.96;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0a101b');

    // Precision studio IBL reflections (RoomEnvironment + PMREMGenerator)
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.62;
    roomEnv.dispose();
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(
      36,
      (container.clientWidth || 640) / Math.max(1, container.clientHeight || 380),
      0.1,
      100
    );
    camera.position.set(1.95, 1.05, 5.05);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.minDistance = 2.6;
    controls.maxDistance = 9.0;
    controls.target.set(0, -0.02, 0);
    controls.update();

    cameraActionRef.current = (preset: CameraPreset) => {
      if (preset === 'cutaway') {
        camera.position.set(1.95, 1.05, 5.05);
        controls.target.set(0, -0.02, 0);
      } else if (preset === 'front') {
        camera.position.set(0, -0.04, 5.15);
        controls.target.set(0, -0.04, 0);
      } else {
        camera.position.set(3.5, 2.2, 3.8);
        controls.target.set(0, -0.02, 0);
      }
      controls.update();
    };

    // Balanced 3-point metrology studio lighting (restrained intensity, crisp specular bevels)
    const hemiLight = new THREE.HemisphereLight('#cbd5e1', '#0f172a', 0.42);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#f8fafc', 1.48);
    keyLight.position.set(4.2, 5.4, 4.8);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 1024;
    keyLight.shadow.mapSize.height = 1024;
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#38bdf8', 0.68);
    rimLight.position.set(-4.5, 2.2, -3.5);
    scene.add(rimLight);

    const warmFill = new THREE.PointLight('#f59e0b', 0.48, 12);
    warmFill.position.set(1.8, -2.8, 2.4);
    scene.add(warmFill);

    // Subtle dark matte metrology workbench plinth (clean clearance below radial load indicator)
    const plinthGroup = new THREE.Group();
    const plinthGeo = new THREE.CylinderGeometry(2.65, 2.85, 0.22, 64);
    const plinthMat = new THREE.MeshStandardMaterial({
      color: '#111927',
      roughness: 0.84,
      metalness: 0.16,
    });
    const plinthMesh = new THREE.Mesh(plinthGeo, plinthMat);
    plinthMesh.position.set(0, -2.32, 0);
    plinthMesh.receiveShadow = true;
    plinthGroup.add(plinthMesh);

    const plinthRingGeo = new THREE.TorusGeometry(2.66, 0.015, 8, 96);
    const plinthRingMat = new THREE.MeshStandardMaterial({
      color: '#1e2f47',
      roughness: 0.55,
      metalness: 0.45,
    });
    const plinthRing = new THREE.Mesh(plinthRingGeo, plinthRingMat);
    plinthRing.rotation.x = Math.PI * 0.5;
    plinthRing.position.set(0, -2.21, 0);
    plinthGroup.add(plinthRing);
    scene.add(plinthGroup);

    // Normalize physical bearing dimensions to hero display radius ~1.65 units
    const scale = 3.3 / bearing.outerDiameterMm;
    const rOut = bearing.outerDiameterMm * 0.5 * scale;
    const rPitch = bearing.pitchDiameterMm * 0.5 * scale;
    const rBall = Math.max(0.16, bearing.ballDiameterMm * 0.5 * scale);
    const rBore = Math.max(0.42, bearing.boreMm * 0.5 * scale);
    const width = Math.max(0.68, Math.min(1.15, bearing.widthMm * scale));
    const halfW = width * 0.5;
    const rOuterInnerWall = Math.min(rOut - 0.14, rPitch + rBall * 0.62);
    const rInnerOuterWall = Math.max(rBore + 0.14, rPitch - rBall * 0.62);

    // Master bearing assembly (sits upright in XY plane, shaft axis = Z)
    const bearingRoot = new THREE.Group();
    bearingRoot.position.y = 0.08;
    scene.add(bearingRoot);

    // Materials
    const outerSteelMat = new THREE.MeshStandardMaterial({
      color: '#8f9eb3',
      metalness: 0.88,
      roughness: 0.25,
      envMapIntensity: 0.9,
    });
    const cutawaySectionMat = new THREE.MeshStandardMaterial({
      color: '#5b6c82',
      metalness: 0.72,
      roughness: 0.42,
      side: THREE.DoubleSide,
    });
    const innerSteelMat = new THREE.MeshStandardMaterial({
      color: '#c4d0e0',
      metalness: 0.91,
      roughness: 0.19,
      envMapIntensity: 1.0,
    });
    const shaftSteelMat = new THREE.MeshStandardMaterial({
      color: '#475569',
      metalness: 0.78,
      roughness: 0.36,
    });
    const ballChromeMat = new THREE.MeshStandardMaterial({
      color: '#dde6f2',
      metalness: 0.95,
      roughness: 0.11,
      envMapIntensity: 1.1,
    });
    const ballBandMat = new THREE.MeshStandardMaterial({
      color: '#1e3a5f',
      metalness: 0.5,
      roughness: 0.42,
    });
    const brassCageMat = new THREE.MeshStandardMaterial({
      color: '#c79948',
      metalness: 0.84,
      roughness: 0.28,
      envMapIntensity: 0.95,
    });

    // Crisp orange-red spall material (vivid, restrained emissive — NEVER blown-out white)
    const outerSpallMat = new THREE.MeshStandardMaterial({
      color: '#f43f5e',
      emissive: '#be123c',
      emissiveIntensity: 0.72,
      roughness: 0.48,
      metalness: 0.15,
    });
    const innerSpallMat = new THREE.MeshStandardMaterial({
      color: '#fb923c',
      emissive: '#c2410c',
      emissiveIntensity: 0.72,
      roughness: 0.48,
      metalness: 0.15,
    });
    const ballSpallMat = new THREE.MeshStandardMaterial({
      color: '#facc15',
      emissive: '#a16207',
      emissiveIntensity: 0.75,
      roughness: 0.42,
      metalness: 0.15,
    });

    // 1. Cutaway Outer Ring (stationary, 255 deg lathe rotated into XY plane, exposing front-right/bottom balls)
    // Lathe rotates around Y axis -> rotateX(PI/2) aligns shaft with Z!
    // After rotateX(PI/2), lathe angle phi maps to XY angle = -phi.
    // Let's keep cutaway open in upper-front-right [0.15 rad .. 1.95 rad] so bottom 6 o'clock (-PI/2) outer spall is solid & clearly visible!
    const outerProfile: THREE.Vector2[] = [];
    const grooveDepth = rBall * 0.28;
    const grooveHalfW = rBall * 0.72;
    outerProfile.push(new THREE.Vector2(rOuterInnerWall, -halfW));
    outerProfile.push(new THREE.Vector2(rOut - 0.04, -halfW));
    outerProfile.push(new THREE.Vector2(rOut, -halfW + 0.04));
    outerProfile.push(new THREE.Vector2(rOut, halfW - 0.04));
    outerProfile.push(new THREE.Vector2(rOut - 0.04, halfW));
    outerProfile.push(new THREE.Vector2(rOuterInnerWall, halfW));
    outerProfile.push(new THREE.Vector2(rOuterInnerWall, grooveHalfW));
    // Deep-groove concave raceway arc
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      const z = grooveHalfW * (1 - 2 * t);
      const r = rOuterInnerWall + grooveDepth * Math.sin(t * Math.PI);
      outerProfile.push(new THREE.Vector2(r, z));
    }
    outerProfile.push(new THREE.Vector2(rOuterInnerWall, -grooveHalfW));
    outerProfile.push(new THREE.Vector2(rOuterInnerWall, -halfW));

    // After rotateX(PI/2), Lathe angle phi maps to XY point (r*sin(phi), -r*cos(phi)):
    //   phi=0 -> 6 o'clock (bottom), phi=PI/2 -> 3 o'clock (right), phi=PI -> 12 o'clock (top)
    // Keep solid outer ring across [1.02*PI .. 2.38*PI] (245 deg) so 6 o'clock (phi=2*PI) is SOLID
    // and open a clean 115 deg cutaway window across upper-right [0.38*PI .. 1.02*PI]!
    const outerStartPhi = Math.PI * 1.02;
    const outerSweepPhi = Math.PI * 1.36;
    const outerLatheGeo = new THREE.LatheGeometry(outerProfile, 72, outerStartPhi, outerSweepPhi);
    outerLatheGeo.rotateX(Math.PI * 0.5);
    const outerRingGroup = new THREE.Group();
    const outerRingMesh = new THREE.Mesh(outerLatheGeo, outerSteelMat);
    outerRingMesh.castShadow = true;
    outerRingMesh.receiveShadow = true;
    outerRingGroup.add(outerRingMesh);

    // Solid CNC-sectioned end-caps flush with both cutaway faces of the outer ring
    const capShape = new THREE.Shape();
    capShape.moveTo(outerProfile[0].x, outerProfile[0].y);
    for (let i = 1; i < outerProfile.length; i++) {
      capShape.lineTo(outerProfile[i].x, outerProfile[i].y);
    }
    const capGeo = new THREE.ShapeGeometry(capShape);
    const placeCutawayCap = (phi: number) => {
      const capMesh = new THREE.Mesh(capGeo, cutawaySectionMat);
      capMesh.rotation.set(Math.PI * 0.5, 0, 0);
      const holder = new THREE.Group();
      holder.add(capMesh);
      holder.rotation.z = phi - Math.PI * 0.5;
      outerRingGroup.add(holder);
    };
    placeCutawayCap(outerStartPhi);
    placeCutawayCap(outerStartPhi + outerSweepPhi);

    // Outer race spall notch embedded solidly at 6 o'clock (0, -outerSpallRadius, 0)
    const outerSpallRadius = rOuterInnerWall + grooveDepth * 0.72;
    const outerSpallGeo = new THREE.BoxGeometry(0.24, 0.095, width * 0.56);
    const outerSpallMesh = new THREE.Mesh(outerSpallGeo, outerSpallMat);
    outerSpallMesh.position.set(0, -outerSpallRadius + 0.01, width * 0.08);
    outerRingGroup.add(outerSpallMesh);

    // Crisp front-face indicator chevron aligned directly below outer race spall
    const outerSpallPinGeo = new THREE.BoxGeometry(0.11, 0.22, 0.045);
    const outerSpallPin = new THREE.Mesh(outerSpallPinGeo, outerSpallMat);
    outerSpallPin.position.set(0, -(rOuterInnerWall + rOut) * 0.5, halfW + 0.02);
    outerRingGroup.add(outerSpallPin);

    bearingRoot.add(outerRingGroup);

    // 2. Rotating Inner Ring + Shaft Assembly (rotates around +Z at exact shaft angular velocity)
    const innerRingGroup = new THREE.Group();
    const innerProfile: THREE.Vector2[] = [];
    innerProfile.push(new THREE.Vector2(rBore, -halfW));
    innerProfile.push(new THREE.Vector2(rInnerOuterWall, -halfW));
    innerProfile.push(new THREE.Vector2(rInnerOuterWall, -grooveHalfW));
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      const z = -grooveHalfW + 2 * grooveHalfW * t;
      const r = rInnerOuterWall - grooveDepth * Math.sin(t * Math.PI);
      innerProfile.push(new THREE.Vector2(r, z));
    }
    innerProfile.push(new THREE.Vector2(rInnerOuterWall, grooveHalfW));
    innerProfile.push(new THREE.Vector2(rInnerOuterWall, halfW));
    innerProfile.push(new THREE.Vector2(rBore, halfW));
    innerProfile.push(new THREE.Vector2(rBore, -halfW));

    const innerLatheGeo = new THREE.LatheGeometry(innerProfile, 64);
    innerLatheGeo.rotateX(Math.PI * 0.5);
    const innerRingMesh = new THREE.Mesh(innerLatheGeo, innerSteelMat);
    innerRingMesh.castShadow = true;
    innerRingMesh.receiveShadow = true;
    innerRingGroup.add(innerRingMesh);

    // Drive shaft stub with keyway bar so rotation is visually unmistakable
    const shaftGeo = new THREE.CylinderGeometry(rBore * 0.96, rBore * 0.96, width * 1.48, 36);
    shaftGeo.rotateX(Math.PI * 0.5);
    const shaftMesh = new THREE.Mesh(shaftGeo, shaftSteelMat);
    shaftMesh.position.z = -width * 0.12;
    innerRingGroup.add(shaftMesh);

    const keyBarGeo = new THREE.BoxGeometry(rBore * 0.2, rBore * 0.2, width * 1.04);
    const keyBarMat = new THREE.MeshStandardMaterial({
      color: '#334e6f',
      metalness: 0.72,
      roughness: 0.38,
      emissive: '#0c4a6e',
      emissiveIntensity: 0.12,
    });
    const keyBarMesh = new THREE.Mesh(keyBarGeo, keyBarMat);
    keyBarMesh.position.set(0, rBore * 0.86, width * 0.02);
    innerRingGroup.add(keyBarMesh);

    // Laser-etched index ticks on front face of inner ring
    const tickGeo = new THREE.BoxGeometry(0.025, 0.1, 0.015);
    const tickMat = new THREE.MeshStandardMaterial({
      color: '#334155',
      roughness: 0.7,
      metalness: 0.2,
    });
    const tickR = (rBore + rInnerOuterWall) * 0.5;
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      const tick = new THREE.Mesh(tickGeo, tickMat);
      tick.position.set(tickR * Math.cos(ang), tickR * Math.sin(ang), halfW + 0.008);
      tick.rotation.z = ang - Math.PI * 0.5;
      innerRingGroup.add(tick);
    }

    // Inner race spall crater (rotates with inner ring; initial local angle = -PI/2)
    const innerSpallRadius = rInnerOuterWall - grooveDepth * 0.74;
    const innerSpallGeo = new THREE.BoxGeometry(0.18, 0.08, width * 0.44);
    const innerSpallMesh = new THREE.Mesh(innerSpallGeo, innerSpallMat);
    innerSpallMesh.position.set(0, -innerSpallRadius - 0.01, 0);
    innerRingGroup.add(innerSpallMesh);

    // High-contrast orange indicator tab on inner ring front face aligned with the spall
    const innerSpallTabGeo = new THREE.BoxGeometry(0.09, 0.16, 0.04);
    const innerSpallTab = new THREE.Mesh(innerSpallTabGeo, innerSpallMat);
    innerSpallTab.position.set(0, -innerSpallRadius + 0.09, halfW + 0.02);
    innerRingGroup.add(innerSpallTab);

    bearingRoot.add(innerRingGroup);

    // 3. Brass Cage + Rolling Balls Group (orbits at exact FTF!)
    const cageGroup = new THREE.Group();
    const ballGroups: THREE.Group[] = [];
    const ballGeo = new THREE.SphereGeometry(rBall, 28, 20);
    const bandGeo = new THREE.TorusGeometry(rBall * 1.006, rBall * 0.055, 8, 28);

    // Back & front slim brass retainer rings (recessed slightly so balls gleam prominently)
    const cageRingGeo = new THREE.TorusGeometry(rPitch, rBall * 0.16, 12, 64);
    const backCageRing = new THREE.Mesh(cageRingGeo, brassCageMat);
    backCageRing.position.z = -rBall * 0.78;
    cageGroup.add(backCageRing);

    const frontCageRing = new THREE.Mesh(cageRingGeo, brassCageMat);
    frontCageRing.position.z = rBall * 0.78;
    cageGroup.add(frontCageRing);

    const pillarGeo = new THREE.CylinderGeometry(rBall * 0.14, rBall * 0.14, rBall * 1.56, 10);
    pillarGeo.rotateX(Math.PI * 0.5);

    let ballSpallMesh: THREE.Mesh | null = null;

    for (let i = 0; i < bearing.ballCount; i++) {
      const ang = (i / bearing.ballCount) * Math.PI * 2;
      const bGroup = new THREE.Group();
      bGroup.position.set(rPitch * Math.cos(ang), rPitch * Math.sin(ang), 0);

      const sphere = new THREE.Mesh(ballGeo, ballChromeMat);
      sphere.castShadow = true;
      bGroup.add(sphere);

      // Meridian spin-indicator ring so ball self-spin (BSF) is unmistakable
      const band = new THREE.Mesh(bandGeo, ballBandMat);
      band.rotation.y = Math.PI * 0.5;
      bGroup.add(band);

      if (i === 0) {
        const bSpallGeo = new THREE.SphereGeometry(rBall * 0.34, 14, 12);
        ballSpallMesh = new THREE.Mesh(bSpallGeo, ballSpallMat);
        ballSpallMesh.position.set(0, -rBall * 0.84, 0);
        bGroup.add(ballSpallMesh);
      }

      cageGroup.add(bGroup);
      ballGroups.push(bGroup);

      // Brass cage separator post halfway between adjacent balls
      const midAng = ((i + 0.5) / bearing.ballCount) * Math.PI * 2;
      const pillar = new THREE.Mesh(pillarGeo, brassCageMat);
      pillar.position.set(rPitch * Math.cos(midAng), rPitch * Math.sin(midAng), 0);
      cageGroup.add(pillar);
    }

    bearingRoot.add(cageGroup);

    // 4. Radial Load-Zone Indicator Arc at bottom (6 o'clock, explaining f_r AM!)
    const loadZoneGeo = new THREE.TorusGeometry(rOut + 0.14, 0.022, 8, 36, Math.PI * 0.56);
    const loadZoneMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.55,
    });
    const loadZoneArc = new THREE.Mesh(loadZoneGeo, loadZoneMat);
    loadZoneArc.rotation.z = -Math.PI * 0.78;
    bearingRoot.add(loadZoneArc);

    // Radial downward load arrow at top pointing down toward load zone
    const loadConeGeo = new THREE.ConeGeometry(0.085, 0.22, 16);
    const loadConeMat = new THREE.MeshStandardMaterial({
      color: '#38bdf8',
      emissive: '#0284c7',
      emissiveIntensity: 0.35,
      roughness: 0.35,
    });
    const loadArrow = new THREE.Mesh(loadConeGeo, loadConeMat);
    loadArrow.rotation.z = Math.PI;
    loadArrow.position.set(0, -rOut - 0.34, 0);
    bearingRoot.add(loadArrow);

    // 5. Pool of crisp, restrained 3D Stress Ripple Rings (zero white bloom overexposure!)
    const ripplePool: RippleSlot[] = [];
    const sharedRippleGeo = new THREE.TorusGeometry(1.0, 0.045, 10, 48);
    for (let i = 0; i < 10; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#fb923c',
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(sharedRippleGeo, mat);
      mesh.visible = false;
      bearingRoot.add(mesh);
      ripplePool.push({ mesh, mat, age: 0, maxAge: 0.48, active: false });
    }
    let nextRippleIdx = 0;

    const spawnStressRipple = (x: number, y: number, z: number, colorHex: string, strength = 1.0) => {
      const slot = ripplePool[nextRippleIdx];
      nextRippleIdx = (nextRippleIdx + 1) % ripplePool.length;
      slot.mesh.position.set(x, y, z);
      slot.mesh.scale.setScalar(0.14);
      slot.mat.color.set(colorHex);
      slot.mat.opacity = Math.min(0.84, 0.52 + 0.32 * strength);
      slot.age = 0;
      slot.maxAge = 0.44;
      slot.active = true;
      slot.mesh.visible = true;
    };

    // Kinematic state
    let shaftAngle = 0.25;
    let cageAngle = 0;
    let ballSpinAngle = 0;
    let housingRecoil = 0;
    let impactLocalCounter = 0;
    let lastCounterCommit = performance.now();

    // Per-ball contact latches so each ball-defect crossing fires cleanly once
    const outerLatches = new Array<boolean>(bearing.ballCount).fill(false);
    const innerLatches = new Array<boolean>(bearing.ballCount).fill(false);
    let ballOuterLatch = false;
    let ballInnerLatch = false;

    let rafId = 0;
    let prevTime = performance.now();

    // Expose immediate ripple cue when user switches fault preset
    pulseFaultRef.current = (ft: FaultType) => {
      if (ft === 'inner' || ft === 'combined') {
        const ang = -Math.PI * 0.5 + shaftAngle;
        spawnStressRipple(
          innerSpallRadius * Math.cos(ang),
          innerSpallRadius * Math.sin(ang),
          halfW * 0.28,
          '#fb923c',
          0.92
        );
      }
      if (ft === 'outer' || ft === 'combined') {
        spawnStressRipple(0, -outerSpallRadius, halfW * 0.28, '#f43f5e', 0.92);
      }
      if (ft === 'ball') {
        const bAng = cageAngle;
        spawnStressRipple(
          rPitch * Math.cos(bAng),
          rPitch * Math.sin(bAng),
          halfW * 0.28,
          '#facc15',
          0.88
        );
      }
    };

    // Spawn one initial subtle demonstration ripple so even first static frame shows crisp stress signature
    const initFault = liveRef.current.faultType;
    pulseFaultRef.current(initFault);
    if (ripplePool[0].active) {
      ripplePool[0].age = 0.13;
      ripplePool[0].mesh.scale.setScalar(0.36);
      ripplePool[0].mat.opacity = 0.68;
    }

    const animate = (now: number) => {
      rafId = window.requestAnimationFrame(animate);
      const dt = Math.min(0.05, (now - prevTime) / 1000);
      prevTime = now;

      const {
        faultType: curFault,
        frequencies: curFreqs,
        severity: curSeverity,
        paused: isPaused,
        slowMoScale: speedScale,
      } = liveRef.current;

      // Toggle visibility of fault spall markers cleanly
      const showOuter = curFault === 'outer' || curFault === 'combined';
      const showInner = curFault === 'inner' || curFault === 'combined';
      const showBall = curFault === 'ball';
      outerSpallMesh.visible = showOuter;
      outerSpallPin.visible = showOuter;
      innerSpallMesh.visible = showInner;
      innerSpallTab.visible = showInner;
      if (ballSpallMesh) {
        ballSpallMesh.visible = showBall;
      }

      if (!isPaused) {
        const simDt = dt * speedScale;
        shaftAngle += 2 * Math.PI * curFreqs.shaftHz * simDt;
        cageAngle += 2 * Math.PI * curFreqs.ftfHz * simDt;
        ballSpinAngle += 2 * Math.PI * curFreqs.bsfHz * simDt;

        innerRingGroup.rotation.z = shaftAngle;
        cageGroup.rotation.z = cageAngle;

        for (let i = 0; i < ballGroups.length; i++) {
          ballGroups[i].rotation.z = -ballSpinAngle;
        }

        // Exact kinematic coincidence detection -> spawn restrained 3D stress ripples!
        const outerDefectWorldAngle = -Math.PI * 0.5;
        const innerDefectWorldAngle = -Math.PI * 0.5 + shaftAngle;

        for (let i = 0; i < bearing.ballCount; i++) {
          const ballWorldAngle = cageAngle + (i / bearing.ballCount) * Math.PI * 2;
          const bx = rPitch * Math.cos(ballWorldAngle);
          const by = rPitch * Math.sin(ballWorldAngle);

          if (showOuter) {
            const diffOut = Math.abs(wrapAngleDiff(ballWorldAngle, outerDefectWorldAngle));
            if (diffOut < 0.14 && !outerLatches[i]) {
              outerLatches[i] = true;
              spawnStressRipple(0, -outerSpallRadius, halfW * 0.25, '#f43f5e', curSeverity);
              housingRecoil = Math.min(0.028, 0.012 + 0.014 * curSeverity);
              impactLocalCounter++;
            } else if (diffOut > 0.25) {
              outerLatches[i] = false;
            }
          }

          if (showInner) {
            const diffIn = Math.abs(wrapAngleDiff(ballWorldAngle, innerDefectWorldAngle));
            if (diffIn < 0.15 && !innerLatches[i]) {
              innerLatches[i] = true;
              // Load-zone strength peaks when inner defect is near 6 o'clock (-PI/2)
              const loadFactor =
                0.35 + 0.65 * Math.max(0, Math.cos(wrapAngleDiff(innerDefectWorldAngle, -Math.PI * 0.5)));
              const ix = innerSpallRadius * Math.cos(innerDefectWorldAngle);
              const iy = innerSpallRadius * Math.sin(innerDefectWorldAngle);
              spawnStressRipple(ix, iy, halfW * 0.25, '#fb923c', curSeverity * loadFactor);
              housingRecoil = Math.min(0.03, (0.01 + 0.016 * curSeverity) * loadFactor);
              impactLocalCounter++;
            } else if (diffIn > 0.26) {
              innerLatches[i] = false;
            }
          }

          // Ball #0 spall striking outer or inner race twice per ball spin
          if (showBall && i === 0) {
            const spallDir = -ballSpinAngle;
            const dOut = Math.abs(wrapAngleDiff(spallDir, 0));
            const dIn = Math.abs(wrapAngleDiff(spallDir, Math.PI));
            if (dOut < 0.22 && !ballOuterLatch) {
              ballOuterLatch = true;
              spawnStressRipple(bx, by, halfW * 0.24, '#facc15', curSeverity * 0.9);
              housingRecoil = 0.015 * curSeverity;
              impactLocalCounter++;
            } else if (dOut > 0.45) {
              ballOuterLatch = false;
            }
            if (dIn < 0.22 && !ballInnerLatch) {
              ballInnerLatch = true;
              spawnStressRipple(bx * 0.9, by * 0.9, halfW * 0.24, '#facc15', curSeverity * 0.72);
              impactLocalCounter++;
            } else if (dIn > 0.45) {
              ballInnerLatch = false;
            }
          }
        }
      }

      // Advance stress ripple animations smoothly
      for (const slot of ripplePool) {
        if (!slot.active) continue;
        slot.age += dt;
        const progress = slot.age / slot.maxAge;
        if (progress >= 1) {
          slot.active = false;
          slot.mesh.visible = false;
        } else {
          const eased = 1 - Math.pow(1 - progress, 2.2);
          slot.mesh.scale.setScalar(0.14 + 0.72 * eased);
          slot.mat.opacity = 0.78 * Math.pow(1 - progress, 1.5);
        }
      }

      // Subtle micro-vibration recoil on outer housing
      if (housingRecoil > 0.0005) {
        outerRingGroup.position.y = -housingRecoil * Math.sin(now * 0.09);
        housingRecoil *= Math.exp(-dt * 18);
      } else {
        outerRingGroup.position.y = 0;
      }

      // Throttle React state impact counter updates to ~4 Hz
      if (impactLocalCounter > 0 && now - lastCounterCommit > 260) {
        const delta = impactLocalCounter;
        impactLocalCounter = 0;
        lastCounterCommit = now;
        setImpactCount((c) => c + delta);
      }

      controls.update();
      renderer.render(scene, camera);
    };

    rafId = window.requestAnimationFrame(animate);

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(240, Math.floor(entry.contentRect.width));
        const h = Math.max(220, Math.floor(entry.contentRect.height));
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      }
    });
    resizeObserver.observe(container);

    return () => {
      window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      controls.dispose();
      disposeObjectTree(scene);
      envTarget.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      cameraActionRef.current = null;
      pulseFaultRef.current = null;
    };
  }, [bearing]);

  const handleCameraPreset = (preset: CameraPreset) => {
    setCameraPreset(preset);
    cameraActionRef.current?.(preset);
  };

  return (
    <div className="relative h-full min-h-[340px] w-full overflow-hidden rounded-xl border border-slate-800/90 bg-[#0a101b]">
      {/* Subtle Top HUD Bar */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center justify-between gap-2 px-3 py-2">
        <div className="pointer-events-auto flex items-center gap-2 rounded-lg border border-slate-700/70 bg-slate-950/80 px-2.5 py-1 backdrop-blur-md">
          <span className="h-2 w-2 rounded-full bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.85)]" />
          <span className="text-xs font-semibold text-slate-100 whitespace-nowrap">
            3D 剖切数字孪生 · {bearing.name}
          </span>
          <span className="text-[11px] font-mono-num text-slate-400 whitespace-nowrap">
            Z={bearing.ballCount} · FTF {frequencies.ftfHz.toFixed(1)}Hz
          </span>
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5">
          {audioActive && (
            <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-300 whitespace-nowrap">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
              听诊声同步中
            </span>
          )}
          <span className="rounded-md border border-slate-700/70 bg-slate-950/80 px-2 py-0.5 text-[11px] font-mono-num text-amber-300 whitespace-nowrap">
            撞击脉冲 {impactCount}
          </span>
        </div>
      </div>

      {/* Three.js Canvas Mount (absolute inset-0 immune to Tailwind v4 height collapse) */}
      {webglError ? (
        <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-slate-400">
          {webglError}
        </div>
      ) : (
        <div
          ref={mountRef}
          className="absolute inset-0 h-full w-full cursor-grab active:cursor-grabbing"
        />
      )}

      {/* Bottom Compact Control Overlay */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex flex-wrap items-center justify-between gap-2 px-3 py-2">
        {/* Legend */}
        <div className="pointer-events-auto flex items-center gap-2.5 rounded-lg border border-slate-800/80 bg-slate-950/80 px-2.5 py-1 text-[11px] text-slate-300 backdrop-blur-md">
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <span className="h-2 w-2 rounded-full bg-[#fb923c]" />
            点蚀缺口/应力涟漪
          </span>
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <span className="h-2 w-2 rounded-full bg-[#c79948]" />
            黄铜保持架(FTF)
          </span>
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <span className="h-2 w-2 rounded-full bg-[#38bdf8]" />
            6点钟径向承载区
          </span>
        </div>

        {/* Playback & Camera Controls */}
        <div className="pointer-events-auto flex items-center gap-1 rounded-lg border border-slate-800/80 bg-slate-950/85 p-1 backdrop-blur-md">
          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            aria-label={paused ? '继续 3D 轴承运转动画' : '暂停 3D 轴承运转动画'}
            className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-slate-200 transition hover:bg-slate-800 whitespace-nowrap"
          >
            {paused ? <Play className="h-3 w-3 text-emerald-400" /> : <Pause className="h-3 w-3 text-sky-400" />}
            {paused ? '运行' : '暂停'}
          </button>

          <div className="mx-0.5 h-3.5 w-px bg-slate-700/80" />

          {[
            { val: 0.025, label: '0.02× 慢镜' },
            { val: 0.045, label: '0.05× 教学' },
            { val: 0.12, label: '0.12× 动感' },
          ].map((item) => (
            <button
              key={item.val}
              type="button"
              onClick={() => setSlowMoScale(item.val)}
              className={`rounded px-1.5 py-0.5 text-[11px] font-mono-num transition whitespace-nowrap ${
                slowMoScale === item.val
                  ? 'bg-sky-500/25 text-sky-200 border border-sky-500/40'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
              }`}
            >
              {item.label}
            </button>
          ))}

          <div className="mx-0.5 h-3.5 w-px bg-slate-700/80" />

          {(
            [
              { id: 'cutaway', label: '剖切' },
              { id: 'front', label: '正视' },
              { id: 'isometric', label: '轴测' },
            ] as const
          ).map((cam) => (
            <button
              key={cam.id}
              type="button"
              onClick={() => handleCameraPreset(cam.id)}
              className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] transition whitespace-nowrap ${
                cameraPreset === cam.id
                  ? 'bg-slate-700 text-white'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
              }`}
              title={`切换至${cam.label}视角`}
            >
              {cam.id === 'cutaway' ? <Eye className="h-3 w-3" /> : null}
              {cam.label}
            </button>
          ))}

          <button
            type="button"
            onClick={() => {
              setImpactCount(0);
              handleCameraPreset('cutaway');
            }}
            aria-label="重置视角与撞击计数"
            title="重置视角"
            className="rounded p-1 text-slate-400 transition hover:bg-slate-800 hover:text-slate-200"
          >
            <RotateCcw className="h-3 w-3" />
          </button>
        </div>
      </div>
    </div>
  );
};
