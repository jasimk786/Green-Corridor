import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Shield, Sparkles } from 'lucide-react';

interface AmbulanceIntroProps {
  onComplete: () => void;
}

export const AmbulanceIntro: React.FC<AmbulanceIntroProps> = ({ onComplete }) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const [isFadingOut, setIsFadingOut] = useState(false);
  const [subtitleVisible, setSubtitleVisible] = useState(false);
  const [taglineVisible, setTaglineVisible] = useState(false);

  useEffect(() => {
    // Check prefers-reduced-motion
    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (mediaQuery.matches) {
      const quickTimer = setTimeout(() => {
        onComplete();
      }, 800);
      return () => clearTimeout(quickTimer);
    }

    const container = mountRef.current;
    if (!container) return;

    // --- TIMELINE STATES ---
    const tSubtitle = setTimeout(() => setSubtitleVisible(true), 1200);
    const tTagline = setTimeout(() => setTaglineVisible(true), 3200);
    const tFadeOut = setTimeout(() => setIsFadingOut(true), 4600);
    const tDone = setTimeout(() => onComplete(), 5300);

    // --- THREE.JS SCENE SETUP ---
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x060911);
    scene.fog = new THREE.FogExp2(0x060911, 0.028);

    const camera = new THREE.PerspectiveCamera(
      45,
      window.innerWidth / window.innerHeight,
      0.1,
      200
    );

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    // --- LIGHTING ---
    const ambientLight = new THREE.AmbientLight(0x334155, 0.8);
    scene.add(ambientLight);

    const moonLight = new THREE.DirectionalLight(0x60a5fa, 1.2);
    moonLight.position.set(20, 40, -10);
    scene.add(moonLight);

    // Dynamic Emergency Rooftop Strobes
    const redStrobe = new THREE.PointLight(0xff1133, 0, 40, 2);
    scene.add(redStrobe);

    const blueStrobe = new THREE.PointLight(0x0066ff, 0, 40, 2);
    scene.add(blueStrobe);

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
      ctx.font = 'bold 52px system-ui, -apple-system, sans-serif';
      ctx.fillText('GREEN CORRIDOR', 40, 120);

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
      roughness: 0.18,
      metalness: 0.15,
      map: sideDecalTex,
    });

    const plainWhitePaint = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.2,
      metalness: 0.1,
    });

    const darkTrim = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.6,
      metalness: 0.2,
    });

    const chromeTrim = new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      roughness: 0.05,
      metalness: 0.95,
    });

    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x0f172a,
      roughness: 0.05,
      metalness: 0.9,
      transparent: true,
      opacity: 0.82,
    });

    const headlightGlass = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xfffbeb,
      emissiveIntensity: 3,
      roughness: 0.1,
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
      color: 0x141820,
      roughness: 0.85,
      metalness: 0.05,
    });

    const rimMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.2,
      metalness: 0.85,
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
    // Windshield (Angled)
    const windshieldGeo = new THREE.PlaneGeometry(1.85, 0.95);
    const windshieldMesh = new THREE.Mesh(windshieldGeo, glassMat);
    windshieldMesh.position.set(0, 1.72, 3.02);
    windshieldMesh.rotation.x = -Math.PI / 4.8;
    ambulanceGroup.add(windshieldMesh);

    // Side Windows (Driver & Passenger)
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
    const leftLight = new THREE.SpotLight(0xfff5ea, 5, 45, Math.PI / 6, 0.6);
    leftLight.position.set(0.75, 0.85, 4.0);
    const leftTarget = new THREE.Object3D();
    leftTarget.position.set(0.6, 0, 25);
    scene.add(leftTarget);
    leftLight.target = leftTarget;
    ambulanceGroup.add(leftLight);

    // Right Headlight Cone Light
    const rightLight = new THREE.SpotLight(0xfff5ea, 5, 45, Math.PI / 6, 0.6);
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

    // Position light sources at lightbar
    redStrobe.position.set(0.45, 2.9, 1.6);
    ambulanceGroup.add(redStrobe);

    blueStrobe.position.set(-0.45, 2.9, 1.6);
    ambulanceGroup.add(blueStrobe);

    // 7. Detailed 3D Wheels
    const createWheel = () => {
      const wheel = new THREE.Group();
      // Rubber tire
      const tireGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.28, 24);
      const tire = new THREE.Mesh(tireGeo, tireMat);
      tire.rotation.z = Math.PI / 2;
      tire.castShadow = true;
      wheel.add(tire);

      // Alloy rim
      const rimGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.29, 16);
      const rim = new THREE.Mesh(rimGeo, rimMat);
      rim.rotation.z = Math.PI / 2;
      wheel.add(rim);

      // Spokes
      for (let i = 0; i < 5; i++) {
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.24, 0.3), chromeTrim);
        spoke.rotation.x = (i * Math.PI) / 2.5;
        wheel.add(spoke);
      }

      // Center Hub Cap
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

    // --- REALISTIC ROAD & HIGHWAY ENVIRONMENT ---
    const roadGroup = new THREE.Group();
    scene.add(roadGroup);

    // Asphalt surface
    const roadGeo = new THREE.PlaneGeometry(16, 240);
    const roadMat = new THREE.MeshStandardMaterial({
      color: 0x111622,
      roughness: 0.4,
      metalness: 0.15,
    });
    const roadMesh = new THREE.Mesh(roadGeo, roadMat);
    roadMesh.rotation.x = -Math.PI / 2;
    roadMesh.position.set(0, 0, 0);
    roadMesh.receiveShadow = true;
    roadGroup.add(roadMesh);

    // Road Markings (Solid Edges & Dashed Green Corridor Lanes)
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const greenLineMat = new THREE.MeshBasicMaterial({ color: 0x10b981 });

    // Left Edge Solid White Line
    const leftEdge = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 240), lineMat);
    leftEdge.rotation.x = -Math.PI / 2;
    leftEdge.position.set(4.8, 0.01, 0);
    roadGroup.add(leftEdge);

    // Right Edge Solid White Line
    const rightEdge = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 240), lineMat);
    rightEdge.rotation.x = -Math.PI / 2;
    rightEdge.position.set(-4.8, 0.01, 0);
    roadGroup.add(rightEdge);

    // Dashed Green Priority Lane Markings
    const dashes: THREE.Mesh[] = [];
    for (let z = -100; z <= 100; z += 6) {
      const dash = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 3.2), greenLineMat);
      dash.rotation.x = -Math.PI / 2;
      dash.position.set(0, 0.015, z);
      roadGroup.add(dash);
      dashes.push(dash);
    }

    // Street Light Poles along highway
    for (let z = -80; z <= 80; z += 40) {
      const poleGeo = new THREE.CylinderGeometry(0.08, 0.1, 7, 8);
      const pole = new THREE.Mesh(poleGeo, darkTrim);
      pole.position.set(6.2, 3.5, z);
      roadGroup.add(pole);

      const lampArm = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.1, 0.1), darkTrim);
      lampArm.position.set(5.4, 6.9, z);
      roadGroup.add(lampArm);

      const lampLight = new THREE.PointLight(0xffeedd, 1.2, 25, 2);
      lampLight.position.set(4.6, 6.7, z);
      roadGroup.add(lampLight);
    }

    // --- ANIMATION LOOP & CINEMATIC CAMERA PATH ---
    let animationFrameId: number;
    const startTime = performance.now();

    const animate = (currentTime: number) => {
      animationFrameId = requestAnimationFrame(animate);

      const elapsed = (currentTime - startTime) / 1000; // in seconds

      // 1. Strobe Flashing Logic (Emergency flash cycle)
      const flashFreq = elapsed * 12; // 12Hz rapid pulse
      const isRedPhase = Math.sin(flashFreq) > 0.1;
      const isBluePhase = Math.sin(flashFreq + Math.PI) > 0.1;

      if (isRedPhase) {
        redStrobe.intensity = 8;
        redLightMat.emissiveIntensity = 4;
      } else {
        redStrobe.intensity = 0.2;
        redLightMat.emissiveIntensity = 0.1;
      }

      if (isBluePhase) {
        blueStrobe.intensity = 8;
        blueLightMat.emissiveIntensity = 4;
      } else {
        blueStrobe.intensity = 0.2;
        blueLightMat.emissiveIntensity = 0.1;
      }

      // 2. Ambulance Position & Movement Curve
      // Moves from deep distance (z = -65) into close-up hero spot (z = -1.5)
      let vehicleZ = -65;
      let vehicleX = 0;
      let vehicleRotY = 0;
      let wheelSpeed = 0;

      if (elapsed < 1.4) {
        // Fast approach from distance
        const p = elapsed / 1.4;
        vehicleZ = -65 + p * 38; // reaches -27
        wheelSpeed = 22;
      } else if (elapsed < 3.4) {
        // Smooth deceleration into hero framing
        const p = (elapsed - 1.4) / 2.0;
        const easeOut = 1 - Math.pow(1 - p, 3);
        vehicleZ = -27 + easeOut * 25.5; // reaches -1.5
        vehicleX = Math.sin(p * Math.PI) * 0.45; // subtle realistic lane alignment
        vehicleRotY = -Math.sin(p * Math.PI) * 0.05;
        wheelSpeed = 22 * (1 - easeOut * 0.85);
      } else {
        // Hero rest with subtle suspension idle breathing
        vehicleZ = -1.5;
        vehicleX = 0;
        wheelSpeed = 0.4;
      }

      // Suspension subtle road vibration
      const bounce = Math.sin(elapsed * 24) * 0.008 * (wheelSpeed > 2 ? 1 : 0.1);
      ambulanceGroup.position.set(vehicleX, bounce, vehicleZ);
      ambulanceGroup.rotation.y = vehicleRotY;

      // Wheel Rotation proportional to movement
      wheels.forEach((w) => {
        w.rotation.x += wheelSpeed * 0.025;
      });

      // Front wheel subtle steer when aligning
      const steer = Math.cos(elapsed * 2) * 0.06 * (wheelSpeed > 5 ? 1 : 0);
      frontLeftWheel.rotation.y = steer;
      frontRightWheel.rotation.y = steer;

      // 3. Cinematic Camera Director Track
      if (elapsed < 1.8) {
        // Low angle wide down the highway
        const p = elapsed / 1.8;
        camera.position.set(3.2 - p * 0.6, 1.4, vehicleZ + 14 - p * 3);
        camera.lookAt(vehicleX, 1.2, vehicleZ + 4);
      } else if (elapsed < 3.8) {
        // Swoop closer into 3/4 hero front perspective
        const p = (elapsed - 1.8) / 2.0;
        const ease = 1 - Math.pow(1 - p, 2);
        camera.position.set(2.6 + ease * 1.6, 1.4 + ease * 0.4, vehicleZ + 8 - ease * 2.8);
        camera.lookAt(vehicleX, 1.35, vehicleZ + 2);
      } else {
        // Slow cinematic drift around hero ambulance
        const p = elapsed - 3.8;
        camera.position.set(4.2 + p * 0.15, 1.8 + Math.sin(p) * 0.05, vehicleZ + 5.2 + p * 0.1);
        camera.lookAt(vehicleX, 1.35, vehicleZ + 1);
      }

      renderer.render(scene, camera);
    };

    animationFrameId = requestAnimationFrame(animate);

    // --- RESIZE LISTENER ---
    const handleResize = () => {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    };

    window.addEventListener('resize', handleResize);

    // --- CLEANUP & RESOURCE DISPOSAL ---
    return () => {
      clearTimeout(tSubtitle);
      clearTimeout(tTagline);
      clearTimeout(tFadeOut);
      clearTimeout(tDone);
      window.removeEventListener('resize', handleResize);
      cancelAnimationFrame(animationFrameId);

      // Dispose Three.js objects
      sideDecalTex.dispose();
      plateTex.dispose();
      shadowTex.dispose();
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
    }, 350);
  };

  return (
    <div
      role="region"
      aria-label="3D Cinematic Ambulance Arrival"
      className={`fixed inset-0 z-[10000] flex flex-col justify-between overflow-hidden bg-[#060911] select-none transition-opacity duration-700 ease-out ${
        isFadingOut ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Three.js 3D Canvas Mounting Container */}
      <div ref={mountRef} className="absolute inset-0 z-0" />

      {/* Top Header / Status Pill & Skip Button */}
      <div className="relative z-20 w-full max-w-7xl mx-auto px-6 py-6 flex items-center justify-between pointer-events-none">
        <div className="flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-slate-900/80 border border-emerald-500/30 backdrop-blur-md shadow-lg pointer-events-auto">
          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shadow-[0_0_10px_#10B981]" />
          <span className="text-emerald-400 font-mono text-[11px] font-semibold tracking-wider uppercase">
            Priority Corridor • Automated Clearance
          </span>
        </div>

        <button
          onClick={handleSkip}
          className="pointer-events-auto px-4 py-1.5 rounded-full text-xs font-semibold tracking-wider text-slate-200 hover:text-white bg-slate-900/80 hover:bg-slate-800 border border-slate-700/80 hover:border-slate-500 backdrop-blur-md transition-all duration-200 cursor-pointer shadow-lg active:scale-95"
        >
          Skip Intro →
        </button>
      </div>

      {/* Cinematic Title & Tagline HUD */}
      <div className="relative z-20 w-full max-w-4xl mx-auto px-6 mb-12 flex flex-col items-center text-center pointer-events-none">
        {/* Project Branding */}
        <div
          className={`flex flex-col items-center transition-all duration-1000 ${
            subtitleVisible
              ? 'opacity-100 translate-y-0 scale-100'
              : 'opacity-0 translate-y-6 scale-95'
          }`}
        >
          <div className="inline-flex items-center justify-center p-2.5 rounded-2xl bg-gradient-to-br from-emerald-500/20 via-blue-500/10 to-transparent border border-emerald-500/30 shadow-[0_0_24px_rgba(16,185,129,0.3)] mb-3">
            <Shield className="h-8 w-8 text-emerald-400 drop-shadow-[0_0_10px_rgba(16,185,129,0.6)]" />
          </div>

          <h1 className="text-3xl sm:text-5xl font-black tracking-widest text-transparent bg-clip-text bg-gradient-to-r from-white via-slate-100 to-slate-300 drop-shadow-[0_4px_12px_rgba(0,0,0,0.8)] uppercase">
            GREEN CORRIDOR
          </h1>

          <p className="mt-1.5 text-xs sm:text-sm font-bold tracking-[0.25em] text-emerald-400 uppercase drop-shadow-md">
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
          <p className="text-sm sm:text-lg font-medium tracking-wide text-slate-300 italic flex items-center justify-center gap-2 drop-shadow-md">
            <Sparkles className="h-4 w-4 text-emerald-400 shrink-0" />
            &ldquo;Every Second Matters. Every Life Counts.&rdquo;
          </p>
        </div>
      </div>

      {/* Bottom Subtle Progress Bar */}
      <div className="relative z-20 w-full bg-slate-900/60 h-1 pointer-events-none">
        <div className="h-full bg-gradient-to-r from-emerald-500 via-blue-500 to-emerald-400 animate-intro-progress" />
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
