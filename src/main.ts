import './styles.css';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { createGroundMesh } from './ground';
import { createBuildings } from './buildings';
import { createProps, createSkyDome } from './props';
import { createLiveTraffic } from './traffic';
import { buildLabelItems, LabelOverlay } from './labels';
import type { BuildingData, LightingMode, SceneData } from './types';

interface LightingPreset {
  bg: string;
  fog: string;
  fogNear: number;
  fogFar: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  sunColor: string;
  sunIntensity: number;
  sunPos: [number, number, number];
  exposure: number;
}

const LIGHTING: Record<LightingMode, LightingPreset> = {
  day: {
    bg: '#d9d3c4',
    fog: '#d9d3c4',
    fogNear: 1350,
    fogFar: 2600,
    hemiSky: '#f4f7fb',
    hemiGround: '#b5ab94',
    hemiIntensity: 1.05,
    sunColor: '#fff6e3',
    sunIntensity: 1.65,
    sunPos: [-280, 290, 180],
    exposure: 1.0,
  },
  dusk: {
    bg: '#2c3042',
    fog: '#2c3042',
    fogNear: 1150,
    fogFar: 2300,
    hemiSky: '#7d8db5',
    hemiGround: '#3d3430',
    hemiIntensity: 0.72,
    sunColor: '#ffaa72',
    sunIntensity: 1.25,
    sunPos: [-360, 150, 210],
    exposure: 0.95,
  },
  night: {
    bg: '#121826',
    fog: '#121826',
    fogNear: 1050,
    fogFar: 2150,
    hemiSky: '#5a73a6',
    hemiGround: '#323846',
    hemiIntensity: 0.92,
    sunColor: '#9abcf2',
    sunIntensity: 0.78,
    sunPos: [210, 260, 190],
    exposure: 1.05,
  },
};

const DEFAULT_TARGET = new THREE.Vector3(-155, 4, 115);
const DEFAULT_CAM_POS = new THREE.Vector3(-80, 680, 910);
const HERO_TARGET = new THREE.Vector3(-18, 10, 26);
const HERO_CAM_POS = new THREE.Vector3(104, 68, 112);
const TOP_CAM_POS = new THREE.Vector3(-135, 1120, 120);

function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

async function init(): Promise<void> {
  const [response, orthoImg] = await Promise.all([
    fetch('./data/neighborhood.json'),
    loadImage('./data/ortho.jpg'),
  ]);
  if (!response.ok) {
    throw new Error(`Failed to load scene data: ${response.status}`);
  }
  const data = (await response.json()) as SceneData;

  const glCanvas = document.getElementById('gl') as HTMLCanvasElement;
  const labelCanvas = document.getElementById('labels') as HTMLCanvasElement;
  const tooltip = document.getElementById('tooltip') as HTMLDivElement;

  const renderer = new THREE.WebGLRenderer({
    canvas: glCanvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.localClippingEnabled = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = LIGHTING.day.exposure;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(LIGHTING.day.bg);
  scene.fog = new THREE.Fog(LIGHTING.day.fog, LIGHTING.day.fogNear, LIGHTING.day.fogFar);

  // Low-FOV perspective camera compresses perspective for a tabletop diorama look
  const camera = new THREE.PerspectiveCamera(30, window.innerWidth / window.innerHeight, 2, 6500);
  camera.position.copy(DEFAULT_CAM_POS);

  const controls = new OrbitControls(camera, glCanvas);
  controls.target.copy(DEFAULT_TARGET);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = true;
  controls.screenSpacePanning = false; // Pan smoothly across ground plane (X, Z)
  controls.panSpeed = 1.2;
  controls.minDistance = 55;
  controls.maxDistance = 1650;
  controls.maxPolarAngle = Math.PI * 0.44;
  controls.minPolarAngle = 0.04;
  controls.update();

  // Lighting
  const hemiLight = new THREE.HemisphereLight(
    LIGHTING.day.hemiSky,
    LIGHTING.day.hemiGround,
    LIGHTING.day.hemiIntensity
  );
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(LIGHTING.day.sunColor, LIGHTING.day.sunIntensity);
  sunLight.position.set(...LIGHTING.day.sunPos);
  sunLight.target.position.copy(DEFAULT_TARGET);
  scene.add(sunLight.target);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  const b = data.meta.bounds;
  const shadowExtent = Math.max(b.maxX - b.minX, b.maxZ - b.minZ) * 0.6 + 40;
  sunLight.shadow.camera.left = -shadowExtent;
  sunLight.shadow.camera.right = shadowExtent;
  sunLight.shadow.camera.top = shadowExtent;
  sunLight.shadow.camera.bottom = -shadowExtent;
  sunLight.shadow.camera.near = 20;
  sunLight.shadow.camera.far = 1100;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.06;
  scene.add(sunLight);

  // Subtle cool opposite fill light so shaded brick & plaster wings retain warm/cool depth
  const fillLight = new THREE.DirectionalLight('#a8c4e6', 0.42);
  fillLight.position.set(240, 140, 220);
  scene.add(fillLight);

  // Atmospheric vertical sky gradient dome
  const skyDome = createSkyDome();
  scene.add(skyDome.mesh);

  // Scene layers
  const ground = createGroundMesh(data, orthoImg);
  scene.add(ground);

  const builtBuildings = createBuildings(data.buildings, data.meta.bounds, orthoImg);
  scene.add(builtBuildings.group);

  const builtProps = createProps(data, orthoImg);
  scene.add(builtProps.group);

  const liveTraffic = createLiveTraffic(data);
  scene.add(liveTraffic.group);

  const labelOverlay = new LabelOverlay(labelCanvas, buildLabelItems(data));

  // Clamp panning target neatly inside diorama bounds so user never gets lost
  const clampTarget = () => {
    const prevX = controls.target.x;
    const prevZ = controls.target.z;
    const nx = THREE.MathUtils.clamp(prevX, b.minX, b.maxX);
    const nz = THREE.MathUtils.clamp(prevZ, b.minZ, b.maxZ);
    if (nx !== prevX || nz !== prevZ) {
      camera.position.x += nx - prevX;
      camera.position.z += nz - prevZ;
      controls.target.x = nx;
      controls.target.z = nz;
    }
  };

  // Smooth camera transition helper
  let camAnim: {
    startPos: THREE.Vector3;
    endPos: THREE.Vector3;
    startTarget: THREE.Vector3;
    endTarget: THREE.Vector3;
    startTime: number;
    duration: number;
  } | null = null;
  let isTopView = false;

  const animateCameraTo = (pos: THREE.Vector3, target: THREE.Vector3, duration = 550) => {
    camAnim = {
      startPos: camera.position.clone(),
      endPos: pos.clone(),
      startTarget: controls.target.clone(),
      endTarget: target.clone(),
      startTime: performance.now(),
      duration,
    };
  };

  controls.addEventListener('start', () => {
    camAnim = null;
  });

  // Lighting mode switcher
  const applyLighting = (mode: LightingMode) => {
    const preset = LIGHTING[mode];
    document.documentElement.classList.remove('mode-day', 'mode-dusk', 'mode-night');
    document.documentElement.classList.add(`mode-${mode}`);
    scene.background = new THREE.Color(preset.bg);
    scene.fog = new THREE.Fog(preset.fog, preset.fogNear, preset.fogFar);
    hemiLight.color.set(preset.hemiSky);
    hemiLight.groundColor.set(preset.hemiGround);
    hemiLight.intensity = preset.hemiIntensity;
    sunLight.color.set(preset.sunColor);
    sunLight.intensity = preset.sunIntensity;
    sunLight.position.set(...preset.sunPos);
    renderer.toneMappingExposure = preset.exposure;
    builtBuildings.setLightingMode(mode);
    builtProps.setLightingMode(mode);
    liveTraffic.setLightingMode(mode);
    labelOverlay.setMode(mode);
    skyDome.update(mode);
    fillLight.intensity = mode === 'day' ? 0.42 : mode === 'dusk' ? 0.32 : 0.25;

    document.querySelectorAll('.mode-btn').forEach((btn) => {
      btn.classList.toggle('active', (btn as HTMLButtonElement).dataset.mode === mode);
    });
  };

  // Controls bindings
  const btnPan = document.getElementById('btn-pan') as HTMLButtonElement;
  const btnTop = document.getElementById('btn-top') as HTMLButtonElement;
  const btnLabels = document.getElementById('btn-labels') as HTMLButtonElement;
  const btnMotion = document.getElementById('btn-motion') as HTMLButtonElement;
  let showLabels = true;
  let isPaused = false;
  let isPanMode = false;

  btnPan.addEventListener('click', () => {
    isPanMode = !isPanMode;
    btnPan.classList.toggle('active', isPanMode);
    controls.mouseButtons.LEFT = isPanMode ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
    controls.mouseButtons.RIGHT = isPanMode ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN;
    glCanvas.style.cursor = isPanMode ? 'move' : 'grab';
  });

  // WASD / Arrow keys free ground-plane movement
  const keysPressed = new Set<string>();
  window.addEventListener('keydown', (e) => {
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
      keysPressed.add(e.code);
    }
  });
  window.addEventListener('keyup', (e) => {
    keysPressed.delete(e.code);
  });
  window.addEventListener('blur', () => keysPressed.clear());
  const forwardVec = new THREE.Vector3();
  const rightVec = new THREE.Vector3();
  const moveDelta = new THREE.Vector3();

  document.getElementById('btn-zoom-in')!.addEventListener('click', () => {
    const dir = camera.position.clone().sub(controls.target);
    dir.multiplyScalar(0.76);
    if (dir.length() < controls.minDistance) dir.setLength(controls.minDistance);
    animateCameraTo(controls.target.clone().add(dir), controls.target.clone(), 280);
  });

  document.getElementById('btn-zoom-out')!.addEventListener('click', () => {
    const dir = camera.position.clone().sub(controls.target);
    dir.multiplyScalar(1.32);
    if (dir.length() > controls.maxDistance) dir.setLength(controls.maxDistance);
    animateCameraTo(controls.target.clone().add(dir), controls.target.clone(), 280);
  });

  document.getElementById('btn-reset')!.addEventListener('click', () => {
    isTopView = false;
    btnTop.classList.remove('active');
    animateCameraTo(DEFAULT_CAM_POS, DEFAULT_TARGET, 550);
  });

  document.getElementById('btn-hero')!.addEventListener('click', () => {
    isTopView = false;
    btnTop.classList.remove('active');
    animateCameraTo(HERO_CAM_POS, HERO_TARGET, 600);
  });

  btnTop.addEventListener('click', () => {
    isTopView = !isTopView;
    btnTop.classList.toggle('active', isTopView);
    animateCameraTo(isTopView ? TOP_CAM_POS : DEFAULT_CAM_POS, DEFAULT_TARGET, 550);
  });

  document.querySelectorAll('.mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = (btn as HTMLButtonElement).dataset.mode as LightingMode;
      applyLighting(mode);
    });
  });

  btnLabels.addEventListener('click', () => {
    showLabels = !showLabels;
    btnLabels.classList.toggle('active', showLabels);
    labelOverlay.setVisible(showLabels);
  });

  btnMotion.addEventListener('click', () => {
    isPaused = !isPaused;
    liveTraffic.setPaused(isPaused);
    btnMotion.textContent = isPaused ? '▶' : '⏸';
    btnMotion.classList.toggle('active', !isPaused);
  });

  // Hover raycasting tooltip
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2(-2, -2);

  glCanvas.addEventListener('pointermove', (ev) => {
    const rect = glCanvas.getBoundingClientRect();
    pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;

    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(builtBuildings.hitMeshes, false);
    if (hits.length > 0) {
      const b = hits[0].object.userData.building as BuildingData;
      builtBuildings.setHovered(b.id);
      glCanvas.style.cursor = 'pointer';
      const title = b.isAnchor
        ? 'Młynarska 2'
        : b.label || b.type.charAt(0).toUpperCase() + b.type.slice(1);
      const entText = b.entrances.length > 0 ? `<div>Entrances: ${b.entrances.length}</div>` : '';
      const flText =
        b.parts && b.parts.length > 1
          ? `${Math.min(...b.parts.map((p) => p.levels))}–${Math.max(...b.parts.map((p) => p.levels))} fl`
          : `~${b.levels} fl`;
      const srcText = b.heightSource ? `<div>Source: ${b.heightSource}</div>` : '';
      tooltip.innerHTML = `<strong>${title}</strong><div>Type: ${b.type}</div><div>Height: ${b.height.toFixed(1)} m (${flText})</div><div>Footprint: ${Math.round(b.area)} m²</div>${srcText}${entText}`;
      tooltip.style.left = `${Math.min(window.innerWidth - 230, ev.clientX + 14)}px`;
      tooltip.style.top = `${Math.min(window.innerHeight - 120, ev.clientY + 14)}px`;
      tooltip.hidden = false;
    } else {
      builtBuildings.setHovered(null);
      glCanvas.style.cursor = isPanMode ? 'move' : 'grab';
      tooltip.hidden = true;
    }
  });

  glCanvas.addEventListener('pointerleave', () => {
    builtBuildings.setHovered(null);
    tooltip.hidden = true;
  });

  // Resize handler
  const resize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    labelOverlay.resize(w, h, dpr);
  };
  window.addEventListener('resize', resize);
  resize();

  applyLighting('day');

  // Render loop
  let lastNow = performance.now();
  const render = (now: number) => {
    requestAnimationFrame(render);
    const dt = Math.min(0.1, Math.max(0, (now - lastNow) / 1000));
    lastNow = now;
    liveTraffic.update(dt);
    if (camAnim) {
      const t = Math.min(1, (now - camAnim.startTime) / camAnim.duration);
      const ease = 1 - Math.pow(1 - t, 3);
      camera.position.lerpVectors(camAnim.startPos, camAnim.endPos, ease);
      controls.target.lerpVectors(camAnim.startTarget, camAnim.endTarget, ease);
      if (t >= 1) camAnim = null;
    }
    if (keysPressed.size > 0) {
      camAnim = null;
      // Move speed scales naturally with camera zoom distance
      const dist = camera.position.distanceTo(controls.target);
      const moveSpeed = Math.max(40, dist * 0.55) * dt;
      camera.getWorldDirection(forwardVec);
      forwardVec.y = 0;
      if (forwardVec.lengthSq() > 1e-6) forwardVec.normalize();
      rightVec.crossVectors(forwardVec, camera.up).normalize();
      moveDelta.set(0, 0, 0);
      if (keysPressed.has('KeyW') || keysPressed.has('ArrowUp')) moveDelta.add(forwardVec);
      if (keysPressed.has('KeyS') || keysPressed.has('ArrowDown')) moveDelta.sub(forwardVec);
      if (keysPressed.has('KeyD') || keysPressed.has('ArrowRight')) moveDelta.add(rightVec);
      if (keysPressed.has('KeyA') || keysPressed.has('ArrowLeft')) moveDelta.sub(rightVec);
      if (moveDelta.lengthSq() > 0) {
        moveDelta.normalize().multiplyScalar(moveSpeed);
        camera.position.add(moveDelta);
        controls.target.add(moveDelta);
      }
    }
    controls.update();
    clampTarget();
    renderer.render(scene, camera);
    labelOverlay.render(camera, window.innerWidth, window.innerHeight);
  };
  requestAnimationFrame(render);
}

init().catch((err) => {
  console.error(err);
});
