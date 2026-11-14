import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Shield, Sparkles, Navigation, Activity } from 'lucide-react';

interface AmbulanceIntroProps {
  onComplete: () => void;
}

export const AmbulanceIntro: React.FC<AmbulanceIntroProps> = ({ onComplete }) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const [isFadingOut, setIsFadingOut] = useState(false);
  const [subtitleVisible, setSubtitleVisible] = useState(false);
  const [taglineVisible, setTaglineVisible] = useState(false);
  const [telemetrySpeed, setTelemetrySpeed] = useState(0);

  useEffect(() => {
    // Check prefers-reduced-motion
    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (mediaQuery.matches) {
      const quickTimer = setTimeout(() => {
        onComplete();
      }, 600);
      return () => clearTimeout(quickTimer);
    }

    const container = mountRef.current;
    if (!container) return;

    // --- TIMELINE STATES ---
    const tSubtitle = setTimeout(() => setSubtitleVisible(true), 1100);
    const tTagline = setTimeout(() => setTaglineVisible(true), 3000);
    const tFadeOut = setTimeout(() => setIsFadingOut(true), 4700);
    const tDone = setTimeout(() => onComplete(), 5400);

    // Keyboard listener for skip
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === ' ' || e.key === 'Enter') {
        setIsFadingOut(true);
        setTimeout(() => onComplete(), 300);
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    // --- THREE.JS SCENE SETUP ---
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x040812);
    scene.fog = new THREE.FogExp2(0x040812, 0.024);

    const camera = new THREE.PerspectiveCamera(
      45,
      window.innerWidth / window.innerHeight,
      0.1,
      260
    );

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.2;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    // --- LIGHTING ---
    const ambientLight = new THREE.AmbientLight(0x1e293b, 1.0);
    scene.add(ambientLight);

    const moonLight = new THREE.DirectionalLight(0x38bdf8, 1.4);
    moonLight.position.set(25, 45, -15);
    scene.add(moonLight);

    // Dynamic Emergency Rooftop Strobes
    const redStrobe = new THREE.PointLight(0xff1133, 0, 45, 2);
    scene.add(redStrobe);

    const blueStrobe = new THREE.PointLight(0x0077ff, 0, 45, 2);
    scene.add(blueStrobe);

    // Horizon Ambient Glow Light
    const horizonGlow = new THREE.PointLight(0x059669, 3, 120, 2);
    horizonGlow.position.set(0, 10, -75);
    scene.add(horizonGlow);

    // --- PROCEDURAL DECALS CANVAS TEXTURE ---
    const createSideDecalTexture = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 1024;
      canvas.height = 256;
      const ctx = canvas.getContext('2d');
      if (!ctx) return new THREE.CanvasTexture(canvas);

      // Base white
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Fluorescent Chevron Stripe
      ctx.fillStyle = '#059669';
      ctx.beginPath();
      ctx.moveTo(0, 160);
      ctx.lineTo(820, 160);
      ctx.lineTo(860, 200);
      ctx.lineTo(0, 200);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#10B981';
      ctx.beginPath();
      ctx.moveTo(0, 205);
      ctx.lineTo(870, 205);
      ctx.lineTo(890, 220);
      ctx.lineTo(0, 220);
      ctx.closePath();
      ctx.fill();

      // Bold Fleet Text
      ctx.fillStyle = '#0F172A';
      ctx.font = 'bold 48px system-ui, -apple-system, sans-serif';
      ctx.fillText('PulseCorridorex', 40, 120);

      ctx.fillStyle = '#DC2626';
      ctx.font = '900 36px monospace';
      ctx.fillText('EMERGENCY 108', 650, 120);

      // Medical Star of Life / Cross
      ctx.fillStyle = '#10B981';
      ctx.fillRect(520, 60, 20, 70);
      ctx.fillRect(495, 85, 70, 20);

      const texture = new THREE.CanvasTexture(canvas);
      texture.anisotropy = 8;
      return texture;
    };

    const sideDecalTex = createSideDecalTexture();

    // --- MATERIALS ---
    const bodyPaint = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.16,
      metalness: 0.2,
      map: sideDecalTex,
    });

    const plainWhitePaint = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.18,
      metalness: 0.12,
    });

    const darkTrim = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.5,
      metalness: 0.3,
    });

    const chromeTrim = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.04,
      metalness: 0.96,
    });

    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x090d16,
      roughness: 0.04,
      metalness: 0.92,
      transparent: true,
      opacity: 0.88,
    });

    const headlightGlass = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xfffbeb,
      emissiveIntensity: 3.5,
      roughness: 0.08,
    });

    const redLightMat = new THREE.MeshStandardMaterial({
      color: 0xff2222,
      emissive: 0xff0000,
      emissiveIntensity: 0,
      roughness: 0.2,
    });

    const blueLightMat = new THREE.MeshStandardMaterial({
      color: 0x2266ff,
      emissive: 0x0044ff,
      emissiveIntensity: 0,
      roughness: 0.2,
    });

    const tireMat = new THREE.MeshStandardMaterial({
      color: 0x0f131a,
      roughness: 0.88,
      metalness: 0.04,
    });

    const rimMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.18,
      metalness: 0.88,
    });

    // --- 3D AMBULANCE HIERARCHY ---
    const ambulanceGroup = new THREE.Group();
    scene.add(ambulanceGroup);

    // 1. Main Patient Cabin (Rear Box)
    const cabinGeo = new THREE.BoxGeometry(2.15, 2.05, 3.8);
    const cabinMesh = new THREE.Mesh(cabinGeo, bodyPaint);
    cabinMesh.position.set(0, 1.45, -0.2);
    cabinMesh.castShadow = true;
    ambulanceGroup.add(cabinMesh);

    // Aerodynamic High Roof cap
    const roofGeo = new THREE.BoxGeometry(2.1, 0.45, 4.6);
    const roofMesh = new THREE.Mesh(roofGeo, plainWhitePaint);
    roofMesh.position.set(0, 2.5, 0.2);
    roofMesh.castShadow = true;
    ambulanceGroup.add(roofMesh);

    // 2. Driver Cab (Front Section)
    const cabGeo = new THREE.BoxGeometry(2.1, 1.6, 1.6);
    const cabMesh = new THREE.Mesh(cabGeo, plainWhitePaint);
    cabMesh.position.set(0, 1.25, 2.3);
    cabMesh.castShadow = true;
    ambulanceGroup.add(cabMesh);

    // Sloped Hood Nose
    const hoodGeo = new THREE.BoxGeometry(2.08, 0.75, 1.1);
    const hoodMesh = new THREE.Mesh(hoodGeo, plainWhitePaint);
    hoodMesh.position.set(0, 0.85, 3.4);
    hoodMesh.castShadow = true;
    ambulanceGroup.add(hoodMesh);

    // Front Bumper
    const bumperGeo = new THREE.BoxGeometry(2.18, 0.45, 0.35);
    const bumperMesh = new THREE.Mesh(bumperGeo, darkTrim);
    bumperMesh.position.set(0, 0.45, 3.9);
    bumperMesh.castShadow = true;
    ambulanceGroup.add(bumperMesh);

    // Front Radiator Grille
    const grilleGeo = new THREE.BoxGeometry(1.4, 0.38, 0.08);
    const grilleMesh = new THREE.Mesh(grilleGeo, darkTrim);
    grilleMesh.position.set(0, 0.82, 3.96);
    ambulanceGroup.add(grilleMesh);

    // Chrome Grille Slat
    const slatGeo = new THREE.BoxGeometry(1.3, 0.06, 0.1);
    const slatMesh = new THREE.Mesh(slatGeo, chromeTrim);
    slatMesh.position.set(0, 0.82, 3.97);
    ambulanceGroup.add(slatMesh);

    // Indian Registration Plate
    const plateCanvas = document.createElement('canvas');
    plateCanvas.width = 256;
    plateCanvas.height = 64;
    const pctx = plateCanvas.getContext('2d');
    if (pctx) {
      pctx.fillStyle = '#FBBF24';
      pctx.fillRect(0, 0, 256, 64);
      pctx.fillStyle = '#0F172A';
      pctx.font = 'bold 30px monospace';
      pctx.fillText('KA-09-EM-108', 28, 44);
    }
    const plateTex = new THREE.CanvasTexture(plateCanvas);
    const plateMat = new THREE.MeshBasicMaterial({ map: plateTex });
    const plateMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.65, 0.18), plateMat);
    plateMesh.position.set(0, 0.45, 4.08);
    ambulanceGroup.add(plateMesh);

    // 3. Windshield & Windows
    const windshieldGeo = new THREE.PlaneGeometry(1.85, 0.95);
    const windshieldMesh = new THREE.Mesh(windshieldGeo, glassMat);
    windshieldMesh.position.set(0, 1.72, 3.02);
    windshieldMesh.rotation.x = -Math.PI / 4.8;
    ambulanceGroup.add(windshieldMesh);

    // Side Windows
    const sideWindowGeo = new THREE.PlaneGeometry(1.1, 0.55);
    const leftCabWindow = new THREE.Mesh(sideWindowGeo, glassMat);
    leftCabWindow.position.set(1.06, 1.65, 2.3);
    leftCabWindow.rotation.y = Math.PI / 2;
    ambulanceGroup.add(leftCabWindow);

    const rightCabWindow = leftCabWindow.clone();
    rightCabWindow.position.set(-1.06, 1.65, 2.3);
    rightCabWindow.rotation.y = -Math.PI / 2;
    ambulanceGroup.add(rightCabWindow);

    // Patient Cabin Windows
    const cabinWindowGeo = new THREE.PlaneGeometry(2.4, 0.65);
    const leftCabinWindow = new THREE.Mesh(cabinWindowGeo, glassMat);
    leftCabinWindow.position.set(1.08, 1.65, -0.2);
    leftCabinWindow.rotation.y = Math.PI / 2;
    ambulanceGroup.add(leftCabinWindow);

    const rightCabinWindow = leftCabinWindow.clone();
    rightCabinWindow.position.set(-1.08, 1.65, -0.2);
    rightCabinWindow.rotation.y = -Math.PI / 2;
    ambulanceGroup.add(rightCabinWindow);

    // 4. Side Mirrors
    const mirrorStemGeo = new THREE.BoxGeometry(0.18, 0.05, 0.05);
    const mirrorHeadGeo = new THREE.BoxGeometry(0.1, 0.28, 0.18);

    const leftMirror = new THREE.Group();
    leftMirror.add(new THREE.Mesh(mirrorStemGeo, darkTrim));
    const leftHead = new THREE.Mesh(mirrorHeadGeo, darkTrim);
    leftHead.position.set(0.12, 0.05, 0);
    leftMirror.add(leftHead);
    leftMirror.position.set(1.12, 1.55, 2.75);
    ambulanceGroup.add(leftMirror);

    const rightMirror = new THREE.Group();
    rightMirror.add(new THREE.Mesh(mirrorStemGeo, darkTrim));
    const rightHead = new THREE.Mesh(mirrorHeadGeo, darkTrim);
    rightHead.position.set(-0.12, 0.05, 0);
    rightMirror.add(rightHead);
    rightMirror.position.set(-1.12, 1.55, 2.75);
    ambulanceGroup.add(rightMirror);

    // 5. Headlights & Beams
    const headlightGeo = new THREE.BoxGeometry(0.35, 0.22, 0.1);
    const leftHeadlight = new THREE.Mesh(headlightGeo, headlightGlass);
    leftHeadlight.position.set(0.75, 0.82, 3.96);
    ambulanceGroup.add(leftHeadlight);

    const rightHeadlight = new THREE.Mesh(headlightGeo, headlightGlass);
    rightHeadlight.position.set(-0.75, 0.82, 3.96);
    ambulanceGroup.add(rightHeadlight);

    // Left Headlight Cone Light
    const leftLight = new THREE.SpotLight(0xfff5ea, 5.5, 48, Math.PI / 6, 0.6);
    leftLight.position.set(0.75, 0.85, 4.0);
    const leftTarget = new THREE.Object3D();
    leftTarget.position.set(0.6, 0, 25);
    scene.add(leftTarget);
    leftLight.target = leftTarget;
    ambulanceGroup.add(leftLight);

    // Right Headlight Cone Light
    const rightLight = new THREE.SpotLight(0xfff5ea, 5.5, 48, Math.PI / 6, 0.6);
    rightLight.position.set(-0.75, 0.85, 4.0);
    const rightTarget = new THREE.Object3D();
    rightTarget.position.set(-0.6, 0, 25);
    scene.add(rightTarget);
    rightLight.target = rightTarget;
    ambulanceGroup.add(rightLight);

    // 6. Rooftop Emergency Light Bar
    const lightBarBase = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.12, 0.35), darkTrim);
    lightBarBase.position.set(0, 2.78, 1.6);
    ambulanceGroup.add(lightBarBase);

    // Red Dome (Left)
    const redDome = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.14, 0.32), redLightMat);
    redDome.position.set(0.42, 2.82, 1.6);
    ambulanceGroup.add(redDome);

    // Blue Dome (Right)
    const blueDome = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.14, 0.32), blueLightMat);
    blueDome.position.set(-0.42, 2.82, 1.6);
    ambulanceGroup.add(blueDome);

    redStrobe.position.set(0.45, 2.9, 1.6);
    ambulanceGroup.add(redStrobe);

    blueStrobe.position.set(-0.45, 2.9, 1.6);
    ambulanceGroup.add(blueStrobe);

    // 7. Wheels
    const createWheel = () => {
      const wheel = new THREE.Group();
      const tireGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.28, 24);
      const tire = new THREE.Mesh(tireGeo, tireMat);
      tire.rotation.z = Math.PI / 2;
      tire.castShadow = true;
      wheel.add(tire);

      const rimGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.29, 16);
      const rim = new THREE.Mesh(rimGeo, rimMat);
      rim.rotation.z = Math.PI / 2;
      wheel.add(rim);

      for (let i = 0; i < 5; i++) {
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.24, 0.3), chromeTrim);
        spoke.rotation.x = (i * Math.PI) / 2.5;
        wheel.add(spoke);
      }

      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.31, 12), darkTrim);
      hub.rotation.z = Math.PI / 2;
      wheel.add(hub);

      return wheel;
    };

    const frontLeftWheel = createWheel();
    frontLeftWheel.position.set(1.08, 0.42, 2.4);
    ambulanceGroup.add(frontLeftWheel);

    const frontRightWheel = createWheel();
    frontRightWheel.position.set(-1.08, 0.42, 2.4);
    ambulanceGroup.add(frontRightWheel);

    const rearLeftWheel = createWheel();
    rearLeftWheel.position.set(1.08, 0.42, -1.1);
    ambulanceGroup.add(rearLeftWheel);

    const rearRightWheel = createWheel();
    rearRightWheel.position.set(-1.08, 0.42, -1.1);
    ambulanceGroup.add(rearRightWheel);

    const wheels = [frontLeftWheel, frontRightWheel, rearLeftWheel, rearRightWheel];

    // Contact Shadow Plane
    const shadowCanvas = document.createElement('canvas');
    shadowCanvas.width = 128;
    shadowCanvas.height = 256;
    const sctx = shadowCanvas.getContext('2d');
    if (sctx) {
      const grad = sctx.createRadialGradient(64, 128, 10, 64, 128, 120);
      grad.addColorStop(0, 'rgba(0,0,0,0.85)');
      grad.addColorStop(0.6, 'rgba(0,0,0,0.5)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      sctx.fillStyle = grad;
      sctx.fillRect(0, 0, 128, 256);
    }
    const shadowTex = new THREE.CanvasTexture(shadowCanvas);
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(3.2, 6.2),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.75 })
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.set(0, 0.02, 0.6);
    ambulanceGroup.add(shadowPlane);

    // --- CYBER-CITY HIGHWAY ENVIRONMENT ---
    const roadGroup = new THREE.Group();
    scene.add(roadGroup);

    // Wet reflective asphalt highway
    const roadGeo = new THREE.PlaneGeometry(18, 260);
    const roadMat = new THREE.MeshStandardMaterial({
      color: 0x090d16,
      roughness: 0.22,
      metalness: 0.45,
    });
    const roadMesh = new THREE.Mesh(roadGeo, roadMat);
    roadMesh.rotation.x = -Math.PI / 2;
    roadMesh.position.set(0, 0, 0);
    roadMesh.receiveShadow = true;
    roadGroup.add(roadMesh);

    // Outer Neon Speed Guide Rails (Left: Cyan, Right: Emerald)
    const cyanRailMat = new THREE.MeshStandardMaterial({
      color: 0x06b6d4,
      emissive: 0x06b6d4,
      emissiveIntensity: 2.2,
      roughness: 0.1,
    });
    const emeraldRailMat = new THREE.MeshStandardMaterial({
      color: 0x10b981,
      emissive: 0x10b981,
      emissiveIntensity: 2.2,
      roughness: 0.1,
    });

    const leftRail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 260), cyanRailMat);
    leftRail.position.set(5.5, 0.06, 0);
    roadGroup.add(leftRail);

    const rightRail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 260), emeraldRailMat);
    rightRail.position.set(-5.5, 0.06, 0);
    roadGroup.add(rightRail);

    // Road Markings (Solid Edges)
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const greenLineMat = new THREE.MeshBasicMaterial({ color: 0x10b981 });

    const leftEdge = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 260), lineMat);
    leftEdge.rotation.x = -Math.PI / 2;
    leftEdge.position.set(4.8, 0.015, 0);
    roadGroup.add(leftEdge);

    const rightEdge = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 260), lineMat);
    rightEdge.rotation.x = -Math.PI / 2;
    rightEdge.position.set(-4.8, 0.015, 0);
    roadGroup.add(rightEdge);

    // Dashed Green Priority Lane Markings
    const dashes: THREE.Mesh[] = [];
    for (let z = -120; z <= 120; z += 6) {
      const dash = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 3.4), greenLineMat);
      dash.rotation.x = -Math.PI / 2;
      dash.position.set(0, 0.02, z);
      roadGroup.add(dash);
      dashes.push(dash);
    }

    // Street Light Poles along highway
    for (let z = -90; z <= 90; z += 36) {
      const poleGeo = new THREE.CylinderGeometry(0.08, 0.1, 7.5, 8);
      const pole = new THREE.Mesh(poleGeo, darkTrim);
      pole.position.set(6.4, 3.75, z);
      roadGroup.add(pole);

      const lampArm = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.1, 0.1), darkTrim);
      lampArm.position.set(5.6, 7.4, z);
      roadGroup.add(lampArm);

      const lampLight = new THREE.PointLight(0xdbeafe, 1.5, 28, 2);
      lampLight.position.set(4.8, 7.2, z);
      roadGroup.add(lampLight);
    }

    // --- SMART CLEARANCE ARCHWAY PORTAL (At z = -20) ---
    const portalGroup = new THREE.Group();
    portalGroup.position.set(0, 0, -20);
    scene.add(portalGroup);

    const archMat = new THREE.MeshStandardMaterial({
      color: 0x10b981,
      emissive: 0x10b981,
      emissiveIntensity: 3.0,
      roughness: 0.1,
    });

    // Arch Pillars
    const archPillarGeo = new THREE.BoxGeometry(0.4, 6.5, 0.4);
    const archLeft = new THREE.Mesh(archPillarGeo, archMat);
    archLeft.position.set(5.6, 3.25, 0);
    portalGroup.add(archLeft);

    const archRight = new THREE.Mesh(archPillarGeo, archMat);
    archRight.position.set(-5.6, 3.25, 0);
    portalGroup.add(archRight);

    // Arch Crossbar
    const archTopGeo = new THREE.BoxGeometry(11.6, 0.4, 0.4);
    const archTop = new THREE.Mesh(archTopGeo, archMat);
    archTop.position.set(0, 6.5, 0);
    portalGroup.add(archTop);

    // Arch Signal Light
    const portalLight = new THREE.PointLight(0x10b981, 4, 30, 2);
    portalLight.position.set(0, 6.2, 0);
    portalGroup.add(portalLight);

    // --- CYBER-CITY SKYLINE SILHOUETTES IN DISTANCE ---
    const cityBuildingMat = new THREE.MeshStandardMaterial({
      color: 0x070c18,
      roughness: 0.6,
      metalness: 0.4,
    });
    const windowGlowMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
    });

    const buildingCount = 20;
    for (let i = 0; i < buildingCount; i++) {
      const bHeight = 16 + Math.random() * 32;
      const bWidth = 6 + Math.random() * 8;
      const bDepth = 6 + Math.random() * 8;
      const bGeo = new THREE.BoxGeometry(bWidth, bHeight, bDepth);
      const bMesh = new THREE.Mesh(bGeo, cityBuildingMat);

      const side = i % 2 === 0 ? 1 : -1;
      const xPos = side * (24 + Math.random() * 35);
      const zPos = -100 + (i / buildingCount) * 200;

      bMesh.position.set(xPos, bHeight / 2 - 2, zPos);
      scene.add(bMesh);

      // Rooftop warning strobe on taller buildings
      if (bHeight > 30) {
        const beacon = new THREE.Mesh(
          new THREE.SphereGeometry(0.25, 8, 8),
          new THREE.MeshBasicMaterial({ color: 0xef4444 })
        );
        beacon.position.set(xPos, bHeight - 1.8, zPos);
        scene.add(beacon);
      }
    }

    // --- SPEED TELEMETRY PARTICLES / DATA STREAM ---
    const particleCount = 350;
    const particleGeo = new THREE.BufferGeometry();
    const particlePositions = new Float32Array(particleCount * 3);
    const particleSpeeds = new Float32Array(particleCount);

    for (let i = 0; i < particleCount; i++) {
      particlePositions[i * 3] = (Math.random() - 0.5) * 40;
      particlePositions[i * 3 + 1] = 0.5 + Math.random() * 10;
      particlePositions[i * 3 + 2] = -90 + Math.random() * 130;
      particleSpeeds[i] = 1.0 + Math.random() * 2.5;
    }

    particleGeo.setAttribute('position', new THREE.BufferAttribute(particlePositions, 3));
    const particleMat = new THREE.PointsMaterial({
      color: 0x34d399,
      size: 0.18,
      transparent: true,
      opacity: 0.75,
      blending: THREE.AdditiveBlending,
    });
    const particleSystem = new THREE.Points(particleGeo, particleMat);
    scene.add(particleSystem);

    // --- ANIMATION LOOP & CINEMATIC CAMERA PATH ---
    let animationFrameId: number;
    const startTime = performance.now();

    const animate = (currentTime: number) => {
      animationFrameId = requestAnimationFrame(animate);

      const elapsed = (currentTime - startTime) / 1000; // in seconds

      // 1. Strobe Flashing Logic
      const flashFreq = elapsed * 13;
      const isRedPhase = Math.sin(flashFreq) > 0.05;
      const isBluePhase = Math.sin(flashFreq + Math.PI) > 0.05;

      if (isRedPhase) {
        redStrobe.intensity = 9;
        redLightMat.emissiveIntensity = 5;
      } else {
        redStrobe.intensity = 0.2;
        redLightMat.emissiveIntensity = 0.1;
      }

      if (isBluePhase) {
        blueStrobe.intensity = 9;
        blueLightMat.emissiveIntensity = 5;
      } else {
        blueStrobe.intensity = 0.2;
        blueLightMat.emissiveIntensity = 0.1;
      }

      // 2. Ambulance Position & Movement Curve
      let vehicleZ = -65;
      let vehicleX = 0;
      let vehicleRotY = 0;
      let wheelSpeed = 0;

      if (elapsed < 1.4) {
        const p = elapsed / 1.4;
        vehicleZ = -65 + p * 38;
        wheelSpeed = 24;
        setTelemetrySpeed(Math.round(85 + p * 12));
      } else if (elapsed < 3.4) {
        const p = (elapsed - 1.4) / 2.0;
        const easeOut = 1 - Math.pow(1 - p, 3);
        vehicleZ = -27 + easeOut * 25.5;
        vehicleX = Math.sin(p * Math.PI) * 0.42;
        vehicleRotY = -Math.sin(p * Math.PI) * 0.04;
        wheelSpeed = 24 * (1 - easeOut * 0.88);
        setTelemetrySpeed(Math.round(97 * (1 - easeOut)));
      } else {
        vehicleZ = -1.5;
        vehicleX = 0;
        wheelSpeed = 0.3;
        setTelemetrySpeed(0);
      }

      // Suspension subtle road vibration
      const bounce = Math.sin(elapsed * 24) * 0.007 * (wheelSpeed > 2 ? 1 : 0.1);
      ambulanceGroup.position.set(vehicleX, bounce, vehicleZ);
      ambulanceGroup.rotation.y = vehicleRotY;

      // Wheel Rotation
      wheels.forEach((w) => {
        w.rotation.x += wheelSpeed * 0.025;
      });

      // Front wheel steer
      const steer = Math.cos(elapsed * 2) * 0.05 * (wheelSpeed > 5 ? 1 : 0);
      frontLeftWheel.rotation.y = steer;
      frontRightWheel.rotation.y = steer;

      // 3. Move Speed Particles past the camera
      const posArr = particlePositions;
      for (let i = 0; i < particleCount; i++) {
        const speed = particleSpeeds[i] * (wheelSpeed > 5 ? 0.7 : 0.08);
        posArr[i * 3 + 2] += speed;
        if (posArr[i * 3 + 2] > 35) {
          posArr[i * 3 + 2] = -90;
        }
      }
      particleGeo.attributes.position.needsUpdate = true;

      // Arch Portal Pulse as vehicle crosses
      if (Math.abs(vehicleZ - (-20)) < 8) {
        portalLight.intensity = 8 + Math.sin(elapsed * 20) * 3;
        archMat.emissiveIntensity = 4.5;
      } else {
        portalLight.intensity = 3.5;
        archMat.emissiveIntensity = 2.5;
      }

      // 4. Cinematic Camera Director Track
      if (elapsed < 1.8) {
        const p = elapsed / 1.8;
        camera.position.set(3.0 - p * 0.5, 1.45, vehicleZ + 14 - p * 3);
        camera.lookAt(vehicleX, 1.25, vehicleZ + 4);
      } else if (elapsed < 3.8) {
        const p = (elapsed - 1.8) / 2.0;
        const ease = 1 - Math.pow(1 - p, 2);
        camera.position.set(2.5 + ease * 1.7, 1.45 + ease * 0.45, vehicleZ + 8 - ease * 2.8);
        camera.lookAt(vehicleX, 1.35, vehicleZ + 2);
      } else {
        const p = elapsed - 3.8;
        camera.position.set(4.2 + p * 0.14, 1.85 + Math.sin(p) * 0.04, vehicleZ + 5.2 + p * 0.1);
        camera.lookAt(vehicleX, 1.35, vehicleZ + 1);
      }

      renderer.render(scene, camera);
    };

    animationFrameId = requestAnimationFrame(animate);

    const handleResize = () => {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    };

    window.addEventListener('resize', handleResize);

    return () => {
      clearTimeout(tSubtitle);
      clearTimeout(tTagline);
      clearTimeout(tFadeOut);
      clearTimeout(tDone);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleResize);
      cancelAnimationFrame(animationFrameId);

      sideDecalTex.dispose();
      plateTex.dispose();
      shadowTex.dispose();
      particleGeo.dispose();
      particleMat.dispose();
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry?.dispose();
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => m.dispose());
          } else {
            obj.material?.dispose();
          }
        }
      });
      renderer.dispose();
      if (container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [onComplete]);

  const handleSkip = () => {
    setIsFadingOut(true);
    setTimeout(() => {
      onComplete();
    }, 300);
  };

  return (
    <div
      role="region"
      aria-label="3D Cinematic Ambulance Arrival"
      className={`fixed inset-0 z-[10000] flex flex-col justify-between overflow-hidden bg-[#040812] select-none transition-opacity duration-700 ease-out ${
        isFadingOut ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Three.js 3D Canvas Mounting Container */}
      <div ref={mountRef} className="absolute inset-0 z-0" />

      {/* Cyber Grid Mask Overlay */}
      <div 
        className="absolute inset-0 z-10 pointer-events-none opacity-20"
        style={{
          backgroundImage: 'linear-gradient(rgba(16,185,129,0.06) 1px, transparent 1px), linear-gradient(90deg, rgba(6,182,212,0.06) 1px, transparent 1px)',
          backgroundSize: '40px 40px',
        }}
      />

      {/* Top Header / Live Telemetry HUD & Skip Button */}
      <div className="relative z-20 w-full max-w-7xl mx-auto px-6 py-6 flex items-center justify-between pointer-events-none">
        <div className="flex items-center gap-3 px-4 py-2 rounded-full bg-slate-900/85 border border-emerald-500/40 backdrop-blur-xl shadow-[0_0_25px_rgba(16,185,129,0.25)] pointer-events-auto">
          <span className="relative flex h-2.5 w-2.5">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-400 shadow-[0_0_8px_#10B981]" />
          </span>
          <div className="flex items-center gap-2 font-mono text-[11px] font-semibold tracking-wider text-slate-200">
            <span className="text-emerald-400 font-bold uppercase">CORRIDOR CLEARED</span>
            <span className="text-slate-600 hidden sm:inline">•</span>
            <span className="text-slate-300 hidden sm:inline flex items-center gap-1">
              <Activity className="h-3 w-3 text-cyan-400 inline" /> {telemetrySpeed > 0 ? `${telemetrySpeed} KM/H` : 'STATIONED'}
            </span>
            <span className="text-slate-600 hidden md:inline">•</span>
            <span className="text-cyan-400 hidden md:inline">18ms LORA-SYNC</span>
          </div>
        </div>

        <button
          onClick={handleSkip}
          className="pointer-events-auto group px-4 py-2 rounded-full text-xs font-semibold tracking-wider text-slate-200 hover:text-white bg-slate-900/85 hover:bg-slate-800 border border-slate-700 hover:border-emerald-500/60 backdrop-blur-xl transition-all duration-200 cursor-pointer shadow-lg active:scale-95 flex items-center gap-2"
        >
          <span>Skip Intro</span>
          <span className="text-[10px] text-slate-400 font-mono group-hover:text-emerald-300 transition-colors">[ESC]</span>
          <span className="group-hover:translate-x-0.5 transition-transform">→</span>
        </button>
      </div>

      {/* Cinematic Center Branding HUD */}
      <div className="relative z-20 w-full max-w-4xl mx-auto px-6 mb-12 flex flex-col items-center text-center pointer-events-none">
        <div
          className={`flex flex-col items-center transition-all duration-1000 ${
            subtitleVisible
              ? 'opacity-100 translate-y-0 scale-100'
              : 'opacity-0 translate-y-6 scale-95'
          }`}
        >
          {/* High-Tech Shield Icon with Animated Glow */}
          <div className="relative inline-flex items-center justify-center p-3 rounded-2xl bg-gradient-to-br from-emerald-500/25 via-cyan-500/15 to-transparent border border-emerald-500/40 shadow-[0_0_35px_rgba(16,185,129,0.35)] mb-3">
            <Shield className="h-9 w-9 text-emerald-400 drop-shadow-[0_0_12px_rgba(16,185,129,0.7)]" />
          </div>

          <h1 className="text-3xl sm:text-6xl font-black tracking-wider text-transparent bg-clip-text bg-gradient-to-r from-white via-slate-100 to-slate-300 drop-shadow-[0_4px_16px_rgba(0,0,0,0.9)]">
            PulseCorridorex
          </h1>

          <p className="mt-2 text-xs sm:text-sm font-extrabold tracking-[0.28em] text-emerald-400 uppercase drop-shadow-[0_0_10px_rgba(16,185,129,0.5)]">
            SMART AMBULANCE TRAFFIC MANAGEMENT SYSTEM
          </p>
        </div>

        {/* Emotional Tagline */}
        <div
          className={`mt-4 transition-all duration-1000 ${
            taglineVisible
              ? 'opacity-100 translate-y-0'
              : 'opacity-0 translate-y-4'
          }`}
        >
          <div className="px-5 py-2 rounded-full bg-slate-900/70 border border-slate-700/50 backdrop-blur-md shadow-md">
            <p className="text-sm sm:text-base font-medium tracking-wide text-slate-200 italic flex items-center justify-center gap-2">
              <Sparkles className="h-4 w-4 text-emerald-400 shrink-0" />
              &ldquo;Every Second Matters. Every Life Counts.&rdquo;
            </p>
          </div>
        </div>
      </div>

      {/* Bottom Progress Bar */}
      <div className="relative z-20 w-full bg-slate-900/80 h-1.5 pointer-events-none">
        <div className="h-full bg-gradient-to-r from-emerald-500 via-cyan-400 to-emerald-400 shadow-[0_0_12px_#10B981] animate-intro-progress" />
      </div>

      <style>{`
        @keyframes introProgress {
          from {
            width: 0%;
          }
          to {
            width: 100%;
          }
        }
        .animate-intro-progress {
          animation: introProgress 5.1s linear forwards;
        }
      `}</style>
    </div>
  );
};

export default AmbulanceIntro;

