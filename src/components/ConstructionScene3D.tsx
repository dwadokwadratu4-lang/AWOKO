import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type {
  BuildingAlertLevel,
  BuildingId,
  BuildingMetrics,
  BuildingSphereStage,
  SiteSimulationState,
  TradeKey,
} from '../types/construction';
import { BUILDING_ORDER, TRADE_BAR_ORDER, TRADE_COLORS } from '../utils/scheduleMapping';

interface ConstructionScene3DProps {
  simState: SiteSimulationState;
  selectedBuilding: BuildingId | null;
  resetCameraNonce: number;
  onSelectBuilding: (building: BuildingId) => void;
  onSphereStageTrigger?: (stage: BuildingSphereStage) => void;
}

interface BuildingSpec {
  id: BuildingId;
  x: number;
  z: number;
  width: number;
  depth: number;
}

// Target height for 100% of every building equals the shorter side of Building A's base (3.6 units).
const TARGET_HEIGHT = 3.6;
const SPHERE_SKY_DROP_Y = TARGET_HEIGHT * 3.1;
const SPHERE_BASE_RADIUS = 0.42;

const BUILDING_SPECS: Record<BuildingId, BuildingSpec> = {
  A: { id: 'A', x: -8.3, z: -0.2, width: 4.1, depth: 3.6 },
  B: { id: 'B', x: -3.4, z: -0.2, width: 3.8, depth: 3.6 },
  C: { id: 'C', x: 1.4, z: -0.2, width: 3.8, depth: 3.6 },
  D: { id: 'D', x: 8.1, z: -0.2, width: 7.4, depth: 4.1 },
};

const DEFAULT_CAM_TARGET = new THREE.Vector3(0.4, 1.1, 0.7);
const DEFAULT_CAM_OFFSET = new THREE.Vector3(7.5, 13.8, 19.8);
const BASE_FRUSTUM_HEIGHT = 18.0;

// Reusable scratch math objects (zero GC in animation loop)
const _projVec = new THREE.Vector3();
const _padGrayColor = new THREE.Color('#cbd5e1');
const _padGreenColor = new THREE.Color('#4ade80');

function createSiteGroundTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#dde4ed';
  ctx.fillRect(0, 0, 512, 512);

  ctx.strokeStyle = 'rgba(100, 116, 139, 0.14)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 512; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(71, 85, 105, 0.22)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i <= 512; i += 128) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 16);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createFacadeTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(0, 0, 256, 256);

  ctx.fillStyle = 'rgba(148, 163, 184, 0.25)';
  for (let y = 0; y < 256; y += 64) {
    ctx.fillRect(0, y, 256, 4);
  }

  ctx.strokeStyle = 'rgba(71, 85, 105, 0.22)';
  ctx.lineWidth = 2;
  for (let x = 0; x <= 256; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 256);
    ctx.stroke();
  }

  ctx.fillStyle = 'rgba(51, 65, 85, 0.28)';
  for (let y = 16; y < 256; y += 64) {
    for (let x = 10; x < 256; x += 64) {
      ctx.fillRect(x, y, 44, 22);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 10, 64, 64, 62);
  grad.addColorStop(0, 'rgba(15, 23, 42, 0.34)');
  grad.addColorStop(0.65, 'rgba(15, 23, 42, 0.14)');
  grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function detectSoftwareWebGL(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

interface BuildingRig {
  spec: BuildingSpec;
  root: THREE.Group;
  bodyMesh: THREE.Mesh;
  bodyMat: THREE.MeshStandardMaterial;
  roofGroup: THREE.Group;
  rooftopDetail: THREE.Group;
  plinthMat: THREE.MeshStandardMaterial;
  selectionRing: THREE.LineSegments;
  bars: Record<TradeKey, THREE.Mesh>;
  sphereMesh: THREE.Mesh;
  sphereMat: THREE.MeshPhysicalMaterial;
  sphereStage: BuildingSphereStage;
  sphereY: number;
  sphereVelY: number;
  sphereScale: number;
  spherePulse: number;
  hitbox: THREE.Mesh;
  currentCivil: number;
  currentDesign: number;
  currentTech: number;
  currentElectrical: number;
  currentColdStart: number;
  currentHotStart: number;
}

export const ConstructionScene3D: React.FC<ConstructionScene3DProps> = ({
  simState,
  selectedBuilding,
  resetCameraNonce,
  onSelectBuilding,
  onSphereStageTrigger,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const labelRefs = useRef<Record<BuildingId, HTMLButtonElement | null>>({
    A: null,
    B: null,
    C: null,
    D: null,
  });
  const alertRefs = useRef<Record<BuildingId, HTMLButtonElement | null>>({
    A: null,
    B: null,
    C: null,
    D: null,
  });
  const powerLabelRef = useRef<HTMLDivElement | null>(null);

  const simStateRef = useRef(simState);
  simStateRef.current = simState;

  const selectedBuildingRef = useRef(selectedBuilding);
  selectedBuildingRef.current = selectedBuilding;

  const onSelectRef = useRef(onSelectBuilding);
  onSelectRef.current = onSelectBuilding;

  const onSphereStageTriggerRef = useRef(onSphereStageTrigger);
  onSphereStageTriggerRef.current = onSphereStageTrigger;

  const cameraResetRequestedRef = useRef(false);
  const requestRenderRef = useRef<() => void>(() => {});

  useEffect(() => {
    if (resetCameraNonce > 0) {
      cameraResetRequestedRef.current = true;
      requestRenderRef.current();
    }
  }, [resetCameraNonce]);

  useEffect(() => {
    requestRenderRef.current();
  }, [simState, selectedBuilding]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'none';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#E8EEF5');
    scene.fog = new THREE.Fog('#E8EEF5', 42, 92);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmremGenerator.dispose();

    const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();

    const camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 150);

    const updateCameraFrustum = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      const aspect = w / Math.max(1, h);

      const desiredWorldWidth = 26.5;
      const frustumH =
        aspect < 1.35
          ? Math.max(BASE_FRUSTUM_HEIGHT, desiredWorldWidth / aspect)
          : BASE_FRUSTUM_HEIGHT;

      camera.left = (-frustumH * aspect) / 2;
      camera.right = (frustumH * aspect) / 2;
      camera.top = frustumH / 2;
      camera.bottom = -frustumH / 2;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };

    camera.position.copy(DEFAULT_CAM_TARGET).add(DEFAULT_CAM_OFFSET);
    camera.lookAt(DEFAULT_CAM_TARGET);
    camera.zoom = 1;
    updateCameraFrustum();

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(DEFAULT_CAM_TARGET);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.minPolarAngle = THREE.MathUtils.degToRad(18);
    controls.maxPolarAngle = THREE.MathUtils.degToRad(78);
    controls.minZoom = 0.6;
    controls.maxZoom = 2.6;
    controls.enablePan = true;
    controls.screenSpacePanning = true;
    controls.update();

    controls.addEventListener('start', () => {
      cameraResetRequestedRef.current = false;
    });

    // 3-Point Warm/Cool Architectural Lighting Rig
    const hemiLight = new THREE.HemisphereLight('#dbeafe', '#cbd5e1', 0.85);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#fff7ed', 1.65);
    keyLight.position.set(16, 26, 18);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 65;
    keyLight.shadow.camera.left = -18;
    keyLight.shadow.camera.right = 18;
    keyLight.shadow.camera.top = 14;
    keyLight.shadow.camera.bottom = -14;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#bae6fd', 0.65);
    rimLight.position.set(-18, 12, -16);
    scene.add(rimLight);

    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];
    const textures: THREE.Texture[] = [];

    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      geometries.push(g);
      return g;
    };
    const trackMat = <T extends THREE.Material>(m: T): T => {
      materials.push(m);
      return m;
    };
    const trackTex = <T extends THREE.Texture>(t: T): T => {
      textures.push(t);
      return t;
    };

    // Extended Ground Terrain
    const groundTex = trackTex(createSiteGroundTexture(maxAnisotropy));
    const groundGeo = trackGeo(new THREE.PlaneGeometry(160, 160));
    groundGeo.rotateX(-Math.PI / 2);
    const groundMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: groundTex,
        roughness: 0.94,
        metalness: 0.02,
      }),
    );
    const groundMesh = new THREE.Mesh(groundGeo, groundMat);
    groundMesh.receiveShadow = true;
    scene.add(groundMesh);

    // Concrete Site Pad under buildings
    const sitePadGeo = trackGeo(new THREE.BoxGeometry(26.5, 0.06, 7.6));
    const sitePadMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#cbd5e1',
        roughness: 0.88,
        metalness: 0.04,
      }),
    );
    const sitePad = new THREE.Mesh(sitePadGeo, sitePadMat);
    sitePad.position.set(0.4, 0.03, -0.3);
    sitePad.receiveShadow = true;
    scene.add(sitePad);

    // Gray Access Road ("DROGA") + T-junction branch on the right
    const roadMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#475569',
        roughness: 0.85,
        metalness: 0.05,
      }),
    );
    const curbMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#94a3b8',
        roughness: 0.78,
        metalness: 0.05,
      }),
    );

    const mainRoadGeo = trackGeo(new THREE.BoxGeometry(36, 0.08, 2.8));
    const mainRoad = new THREE.Mesh(mainRoadGeo, roadMat);
    mainRoad.position.set(0.5, 0.04, 5.05);
    mainRoad.receiveShadow = true;
    scene.add(mainRoad);

    const northCurbGeo = trackGeo(new THREE.BoxGeometry(36, 0.11, 0.16));
    const northCurb = new THREE.Mesh(northCurbGeo, curbMat);
    northCurb.position.set(0.5, 0.055, 3.65);
    scene.add(northCurb);

    const southCurbLeftGeo = trackGeo(new THREE.BoxGeometry(24.6, 0.11, 0.16));
    const southCurbLeft = new THREE.Mesh(southCurbLeftGeo, curbMat);
    southCurbLeft.position.set(-5.2, 0.055, 6.45);
    scene.add(southCurbLeft);

    const southCurbRightGeo = trackGeo(new THREE.BoxGeometry(8.6, 0.11, 0.16));
    const southCurbRight = new THREE.Mesh(southCurbRightGeo, curbMat);
    southCurbRight.position.set(14.2, 0.055, 6.45);
    scene.add(southCurbRight);

    const branchRoadGeo = trackGeo(new THREE.BoxGeometry(2.8, 0.08, 12));
    const branchRoad = new THREE.Mesh(branchRoadGeo, roadMat);
    branchRoad.position.set(8.5, 0.04, 12.4);
    branchRoad.receiveShadow = true;
    scene.add(branchRoad);

    // Dashed centerline markings on main road (InstancedMesh)
    const dashGeo = trackGeo(new THREE.BoxGeometry(0.85, 0.015, 0.1));
    const dashMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.7 }),
    );
    const dashCount = 18;
    const dashInst = new THREE.InstancedMesh(dashGeo, dashMat, dashCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < dashCount; i++) {
      dummy.position.set(-15.5 + i * 1.9, 0.09, 5.05);
      dummy.updateMatrix();
      dashInst.setMatrixAt(i, dummy.matrix);
    }
    dashInst.instanceMatrix.needsUpdate = true;
    dashInst.computeBoundingSphere();
    scene.add(dashInst);

    const facadeTex = trackTex(createFacadeTexture(maxAnisotropy));
    const shadowTex = trackTex(createContactShadowTexture());

    // Build 4 Composite Buildings + 5 Vertical Trade Bars each + Roof Status Spheres
    const buildingRigs = {} as Record<BuildingId, BuildingRig>;
    const hitboxes: THREE.Mesh[] = [];

    const plinthGeo = trackGeo(new THREE.BoxGeometry(1, 0.14, 1));
    const unitBoxGeo = trackGeo(new THREE.BoxGeometry(1, 1, 1));
    unitBoxGeo.translate(0, 0.5, 0);

    const sphereGeo = trackGeo(new THREE.SphereGeometry(SPHERE_BASE_RADIUS, 28, 24));

    // Consistent 6-bar chronological order: Blue (Design), Gray (Civil), Orange, Yellow, Cyan, Red (HotStart)
    const tradeOrder: readonly TradeKey[] = TRADE_BAR_ORDER;

    for (const bId of BUILDING_ORDER) {
      const spec = BUILDING_SPECS[bId];
      const root = new THREE.Group();
      root.position.set(spec.x, 0.06, spec.z);
      scene.add(root);

      // 1. Contact shadow under plinth
      const cShadowGeo = trackGeo(new THREE.PlaneGeometry(spec.width + 1.4, spec.depth + 1.4));
      cShadowGeo.rotateX(-Math.PI / 2);
      const cShadowMat = trackMat(
        new THREE.MeshBasicMaterial({
          map: shadowTex,
          transparent: true,
          depthWrite: false,
          opacity: 0.7,
        }),
      );
      const cShadow = new THREE.Mesh(cShadowGeo, cShadowMat);
      cShadow.position.y = 0.01;
      root.add(cShadow);

      // 2. Foundation plinth
      const plinthMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: '#94a3b8',
          roughness: 0.88,
          metalness: 0.06,
        }),
      );
      const plinth = new THREE.Mesh(plinthGeo, plinthMat);
      plinth.scale.set(spec.width + 0.36, 1, spec.depth + 0.36);
      plinth.position.y = 0.07;
      plinth.castShadow = true;
      plinth.receiveShadow = true;
      root.add(plinth);

      // 3. 100% Target Envelope Wireframe Ghost
      const ghostBox = trackGeo(new THREE.BoxGeometry(spec.width, TARGET_HEIGHT, spec.depth));
      const ghostEdges = trackGeo(new THREE.EdgesGeometry(ghostBox));
      const ghostMat = trackMat(
        new THREE.LineBasicMaterial({
          color: '#64748b',
          transparent: true,
          opacity: 0.36,
        }),
      );
      const ghostWire = new THREE.LineSegments(ghostEdges, ghostMat);
      ghostWire.position.y = 0.14 + TARGET_HEIGHT / 2;
      root.add(ghostWire);

      // Selection highlight ring around plinth
      const selBox = trackGeo(
        new THREE.BoxGeometry(spec.width + 0.56, 0.18, spec.depth + 0.56),
      );
      const selEdges = trackGeo(new THREE.EdgesGeometry(selBox));
      const selMat = trackMat(
        new THREE.LineBasicMaterial({ color: '#0f172a' }),
      );
      const selectionRing = new THREE.LineSegments(selEdges, selMat);
      selectionRing.position.y = 0.09;
      selectionRing.visible = false;
      root.add(selectionRing);

      // 4. Growing Structural Body (Prace Budowlane)
      const bodyMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: '#e2e8f0',
          map: facadeTex,
          roughness: 0.52,
          metalness: 0.18,
        }),
      );
      const bodyMesh = new THREE.Mesh(unitBoxGeo, bodyMat);
      bodyMesh.position.y = 0.14;
      bodyMesh.scale.set(spec.width, 0.001, spec.depth);
      bodyMesh.castShadow = true;
      bodyMesh.receiveShadow = true;
      root.add(bodyMesh);

      // 5. Moving Roof Parapet + Rooftop Technical Units
      const roofGroup = new THREE.Group();
      roofGroup.position.y = 0.14;
      const parapetGeo = trackGeo(
        new THREE.BoxGeometry(spec.width + 0.1, 0.1, spec.depth + 0.1),
      );
      const parapetMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: '#475569',
          roughness: 0.42,
          metalness: 0.45,
        }),
      );
      const parapet = new THREE.Mesh(parapetGeo, parapetMat);
      parapet.position.y = 0.05;
      parapet.castShadow = true;
      roofGroup.add(parapet);

      const rooftopDetail = new THREE.Group();
      const hvacGeo = trackGeo(
        new THREE.BoxGeometry(spec.width * 0.28, 0.24, spec.depth * 0.26),
      );
      const hvacMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: '#64748b',
          roughness: 0.35,
          metalness: 0.65,
        }),
      );
      const hvac = new THREE.Mesh(hvacGeo, hvacMat);
      hvac.position.set(-spec.width * 0.18, 0.22, -spec.depth * 0.15);
      hvac.castShadow = true;
      rooftopDetail.add(hvac);

      const skylightGeo = trackGeo(
        new THREE.BoxGeometry(spec.width * 0.32, 0.12, spec.depth * 0.24),
      );
      const skylightMat = trackMat(
        new THREE.MeshPhysicalMaterial({
          color: '#93c5fd',
          roughness: 0.12,
          metalness: 0.1,
          clearcoat: 1,
        }),
      );
      const skylight = new THREE.Mesh(skylightGeo, skylightMat);
      skylight.position.set(spec.width * 0.16, 0.16, spec.depth * 0.12);
      rooftopDetail.add(skylight);

      roofGroup.add(rooftopDetail);
      root.add(roofGroup);

      // 6. Six Thin Vertical Trade Bars (Design, Civil, Tech, Electrical, ColdStart, HotStart)
      const barsPanelZ = spec.depth / 2 + 0.5;
      const barSpacing = 0.34;
      const barsStartX = -((tradeOrder.length - 1) * barSpacing) / 2;

      const barBaseGeo = trackGeo(
        new THREE.BoxGeometry(tradeOrder.length * barSpacing + 0.34, 0.1, 0.4),
      );
      const barBaseMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: '#334155',
          roughness: 0.6,
          metalness: 0.3,
        }),
      );
      const barBase = new THREE.Mesh(barBaseGeo, barBaseMat);
      barBase.position.set(0, 0.05, barsPanelZ);
      barBase.castShadow = true;
      root.add(barBase);

      const trackGeoRef = trackGeo(new THREE.BoxGeometry(0.15, TARGET_HEIGHT, 0.15));
      const barTrackMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: '#cbd5e1',
          transparent: true,
          opacity: 0.28,
          roughness: 0.5,
        }),
      );

      const bars = {} as Record<TradeKey, THREE.Mesh>;

      tradeOrder.forEach((trade, idx) => {
        const bx = barsStartX + idx * barSpacing;

        const trackMesh = new THREE.Mesh(trackGeoRef, barTrackMat);
        trackMesh.position.set(bx, 0.1 + TARGET_HEIGHT / 2, barsPanelZ);
        root.add(trackMesh);

        const barMat = trackMat(
          new THREE.MeshStandardMaterial({
            color: TRADE_COLORS[trade],
            roughness: 0.32,
            metalness: 0.15,
            emissive: TRADE_COLORS[trade],
            emissiveIntensity: 0.08,
          }),
        );
        const barMesh = new THREE.Mesh(unitBoxGeo, barMat);
        barMesh.position.set(bx, 0.1, barsPanelZ);
        barMesh.scale.set(0.17, 0.001, 0.17);
        barMesh.castShadow = true;
        root.add(barMesh);
        bars[trade] = barMesh;
      });

      // 7. Animated Status Sphere above Roof Center (Yellow=ColdStart, Red=HotStart, Green 2x=Handover)
      const sphereMat = trackMat(
        new THREE.MeshPhysicalMaterial({
          color: '#eab308',
          emissive: '#ca8a04',
          emissiveIntensity: 0.35,
          roughness: 0.18,
          metalness: 0.15,
          clearcoat: 0.9,
          clearcoatRoughness: 0.12,
        }),
      );
      const sphereMesh = new THREE.Mesh(sphereGeo, sphereMat);
      sphereMesh.position.set(0, SPHERE_SKY_DROP_Y, 0);
      sphereMesh.visible = false;
      sphereMesh.castShadow = true;
      root.add(sphereMesh);

      // 8. Raycast Hitbox Proxy (Layer 1) covering full 100% envelope + bars
      const hitGeo = trackGeo(
        new THREE.BoxGeometry(spec.width + 0.5, TARGET_HEIGHT + 1.4, spec.depth + 1.2),
      );
      const hitMat = trackMat(new THREE.MeshBasicMaterial({ visible: false }));
      const hitbox = new THREE.Mesh(hitGeo, hitMat);
      hitbox.position.set(0, (TARGET_HEIGHT + 1.4) / 2, 0.25);
      hitbox.layers.set(1);
      hitbox.userData.buildingId = bId;
      root.add(hitbox);
      hitboxes.push(hitbox);

      buildingRigs[bId] = {
        spec,
        root,
        bodyMesh,
        bodyMat,
        roofGroup,
        rooftopDetail,
        plinthMat,
        selectionRing,
        bars,
        sphereMesh,
        sphereMat,
        sphereStage: 'NONE',
        sphereY: SPHERE_SKY_DROP_Y,
        sphereVelY: 0,
        sphereScale: 1,
        spherePulse: 0,
        hitbox,
        currentCivil: 0,
        currentDesign: 0,
        currentTech: 0,
        currentElectrical: 0,
        currentColdStart: 0,
        currentHotStart: 0,
      };
    }

    // Power Feeder Line ("Moc elektryczna") feeding Building D
    const powerGroup = new THREE.Group();
    scene.add(powerGroup);

    const powerCurve = new THREE.CurvePath<THREE.Vector3>();
    powerCurve.add(
      new THREE.LineCurve3(
        new THREE.Vector3(-13.8, 1.85, -3.9),
        new THREE.Vector3(8.1, 1.85, -3.9),
      ),
    );
    powerCurve.add(
      new THREE.LineCurve3(
        new THREE.Vector3(8.1, 1.85, -3.9),
        new THREE.Vector3(8.1, 1.85, -2.25),
      ),
    );
    powerCurve.add(
      new THREE.LineCurve3(
        new THREE.Vector3(8.1, 1.85, -2.25),
        new THREE.Vector3(8.1, 0.55, -2.25),
      ),
    );

    const powerTubeGeo = trackGeo(new THREE.TubeGeometry(powerCurve, 48, 0.085, 10, false));
    const powerLineMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ef4444',
        emissive: '#ef4444',
        emissiveIntensity: 0.25,
        roughness: 0.3,
        metalness: 0.4,
      }),
    );
    const powerLineMesh = new THREE.Mesh(powerTubeGeo, powerLineMat);
    powerLineMesh.castShadow = true;
    powerGroup.add(powerLineMesh);

    const pylonPoleGeo = trackGeo(new THREE.CylinderGeometry(0.06, 0.08, 1.9, 10));
    const pylonCrossGeo = trackGeo(new THREE.BoxGeometry(0.5, 0.06, 0.08));
    const pylonMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#475569',
        roughness: 0.45,
        metalness: 0.6,
      }),
    );
    [-12.5, -6.2, 0.5, 8.1].forEach((px) => {
      const pole = new THREE.Mesh(pylonPoleGeo, pylonMat);
      pole.position.set(px, 0.95, -3.9);
      pole.castShadow = true;
      powerGroup.add(pole);

      const cross = new THREE.Mesh(pylonCrossGeo, pylonMat);
      cross.position.set(px, 1.82, -3.9);
      powerGroup.add(cross);
    });

    const termGeo = trackGeo(new THREE.BoxGeometry(0.75, 0.65, 0.55));
    const termMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#334155',
        roughness: 0.4,
        metalness: 0.55,
      }),
    );
    const termBox = new THREE.Mesh(termGeo, termMat);
    termBox.position.set(8.1, 0.38, -2.4);
    termBox.castShadow = true;
    powerGroup.add(termBox);

    // Common "Rozruch na gorąco (6.2)" Overhead Commissioning Collector Bridge linking A, B, C, D
    const hotStartMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#64748b',
        emissive: '#000000',
        emissiveIntensity: 0,
        roughness: 0.35,
        metalness: 0.5,
      }),
    );
    const bridgeY = TARGET_HEIGHT + 0.52;
    const bridgeZ = -1.65;
    const bridgeBarGeo = trackGeo(new THREE.CylinderGeometry(0.08, 0.08, 16.4, 12));
    bridgeBarGeo.rotateZ(Math.PI / 2);
    const bridgeBar = new THREE.Mesh(bridgeBarGeo, hotStartMat);
    bridgeBar.position.set(-0.1, bridgeY, bridgeZ);
    scene.add(bridgeBar);

    const dropGeo = trackGeo(new THREE.CylinderGeometry(0.045, 0.045, 0.65, 10));
    BUILDING_ORDER.forEach((bId) => {
      const spec = BUILDING_SPECS[bId];
      const drop = new THREE.Mesh(dropGeo, hotStartMat);
      drop.position.set(spec.x, bridgeY - 0.32, bridgeZ);
      scene.add(drop);

      const nodeGeo = trackGeo(new THREE.SphereGeometry(0.13, 14, 14));
      const node = new THREE.Mesh(nodeGeo, hotStartMat);
      node.position.set(spec.x, bridgeY, bridgeZ);
      scene.add(node);
    });

    // Raycasting for clicking / tapping buildings
    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    const pointer = new THREE.Vector2();
    let pointerDownPos = { x: 0, y: 0 };

    const handlePointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };

    const handlePointerUp = (e: PointerEvent) => {
      const dx = e.clientX - pointerDownPos.x;
      const dy = e.clientY - pointerDownPos.y;
      if (dx * dx + dy * dy > 64) return;

      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(hitboxes, false);
      if (hits.length > 0) {
        const bId = hits[0].object.userData.buildingId as BuildingId | undefined;
        if (bId) {
          onSelectRef.current(bId);
        }
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(hitboxes, false);
      renderer.domElement.style.cursor = hits.length > 0 ? 'pointer' : 'grab';
    };

    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    renderer.domElement.addEventListener('pointerup', handlePointerUp);
    renderer.domElement.addEventListener('pointermove', handlePointerMove);

    // Project 3D positions to HTML overlays
    const updateProjectedOverlays = () => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w === 0 || h === 0) return;

      for (const bId of BUILDING_ORDER) {
        const spec = BUILDING_SPECS[bId];
        const rig = buildingRigs[bId];

        // Position label forward on the gray access road (z = 4.95) so all 5 bars & buildings are 100% clear
        _projVec.set(spec.x, 0.06, 4.95);
        _projVec.project(camera);
        const lx = ((_projVec.x + 1) / 2) * w;
        const ly = ((-_projVec.y + 1) / 2) * h;

        const labelEl = labelRefs.current[bId];
        if (labelEl) {
          labelEl.style.transform = `translate3d(${lx.toFixed(1)}px, ${ly.toFixed(1)}px, 0) translate(-50%, -50%)`;
          labelEl.style.opacity = _projVec.z <= 1 ? '1' : '0';
        }

        // Alert badge positioned cleanly off to the upper-right of roof center so it doesn't overlap the status sphere
        const crownY = Math.max(1.2, 0.35 + (rig.currentCivil / 100) * TARGET_HEIGHT);
        const alertOffsetY = rig.sphereStage !== 'NONE' ? 1.45 : 0.7;
        _projVec.set(spec.x + spec.width * 0.28, crownY + alertOffsetY, spec.z);
        _projVec.project(camera);
        const ax = ((_projVec.x + 1) / 2) * w;
        const ay = ((-_projVec.y + 1) / 2) * h;

        const alertEl = alertRefs.current[bId];
        if (alertEl) {
          alertEl.style.left = `${ax.toFixed(1)}px`;
          alertEl.style.top = `${ay.toFixed(1)}px`;
        }
      }

      // Power line label
      _projVec.set(-2.6, 2.25, -3.9);
      _projVec.project(camera);
      const px = ((_projVec.x + 1) / 2) * w;
      const py = ((-_projVec.y + 1) / 2) * h;
      if (powerLabelRef.current) {
        powerLabelRef.current.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0) translate(-50%, -50%)`;
      }
    };

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let lastTime = performance.now();

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      gl.flush();
      const poll = () => {
        const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const stepScene = (dt: number): boolean => {
      const state = simStateRef.current;
      const sel = selectedBuildingRef.current;
      const lambda = isSoftwareGl ? 32 : 12;
      let stillAnimating = false;
      let chimeToTrigger: BuildingSphereStage | null = null;

      if (cameraResetRequestedRef.current) {
        const targetPos = DEFAULT_CAM_TARGET;
        const desiredCamPos = DEFAULT_CAM_TARGET.clone().add(DEFAULT_CAM_OFFSET);

        controls.target.x = THREE.MathUtils.damp(controls.target.x, targetPos.x, 9, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, targetPos.y, 9, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, targetPos.z, 9, dt);

        camera.position.x = THREE.MathUtils.damp(camera.position.x, desiredCamPos.x, 9, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, desiredCamPos.y, 9, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, desiredCamPos.z, 9, dt);
        camera.zoom = THREE.MathUtils.damp(camera.zoom, 1, 9, dt);
        camera.updateProjectionMatrix();

        const dist =
          camera.position.distanceTo(desiredCamPos) +
          controls.target.distanceTo(targetPos) +
          Math.abs(camera.zoom - 1);
        if (dist < 0.02) {
          camera.position.copy(desiredCamPos);
          controls.target.copy(targetPos);
          camera.zoom = 1;
          camera.updateProjectionMatrix();
          cameraResetRequestedRef.current = false;
        } else {
          stillAnimating = true;
        }
      }

      for (const bId of BUILDING_ORDER) {
        const rig = buildingRigs[bId];
        const m: BuildingMetrics = state.buildings[bId];

        const nextCivil = THREE.MathUtils.damp(rig.currentCivil, m.civil, lambda, dt);
        const nextDesign = THREE.MathUtils.damp(rig.currentDesign, m.design, lambda, dt);
        const nextTech = THREE.MathUtils.damp(rig.currentTech, m.tech, lambda, dt);
        const nextElec = THREE.MathUtils.damp(rig.currentElectrical, m.electrical, lambda, dt);
        const nextCold = THREE.MathUtils.damp(rig.currentColdStart, m.coldStart, lambda, dt);
        const nextHot = THREE.MathUtils.damp(
          rig.currentHotStart,
          state.hotStartPercent,
          lambda,
          dt,
        );

        if (
          Math.abs(nextCivil - m.civil) > 0.08 ||
          Math.abs(nextDesign - m.design) > 0.08 ||
          Math.abs(nextTech - m.tech) > 0.08 ||
          Math.abs(nextElec - m.electrical) > 0.08 ||
          Math.abs(nextCold - m.coldStart) > 0.08 ||
          Math.abs(nextHot - state.hotStartPercent) > 0.08
        ) {
          stillAnimating = true;
        }

        rig.currentCivil = Math.abs(nextCivil - m.civil) <= 0.08 ? m.civil : nextCivil;
        rig.currentDesign = Math.abs(nextDesign - m.design) <= 0.08 ? m.design : nextDesign;
        rig.currentTech = Math.abs(nextTech - m.tech) <= 0.08 ? m.tech : nextTech;
        rig.currentElectrical =
          Math.abs(nextElec - m.electrical) <= 0.08 ? m.electrical : nextElec;
        rig.currentColdStart =
          Math.abs(nextCold - m.coldStart) <= 0.08 ? m.coldStart : nextCold;
        rig.currentHotStart =
          Math.abs(nextHot - state.hotStartPercent) <= 0.08
            ? state.hotStartPercent
            : nextHot;

        const bodyH = Math.max(0.002, (rig.currentCivil / 100) * TARGET_HEIGHT);
        rig.bodyMesh.scale.y = bodyH;
        rig.bodyMesh.visible = rig.currentCivil > 0.2;

        rig.roofGroup.position.y = 0.14 + bodyH;
        rig.roofGroup.visible = rig.currentCivil > 2;
        rig.rooftopDetail.visible = rig.currentCivil > 82;

        rig.selectionRing.visible = sel === bId;
        rig.plinthMat.color.set(sel === bId ? '#475569' : '#94a3b8');

        const setBar = (mesh: THREE.Mesh, pct: number) => {
          const h = Math.max(0.002, (pct / 100) * TARGET_HEIGHT);
          mesh.scale.y = h;
          mesh.visible = pct > 0.2;
        };
        setBar(rig.bars.design, rig.currentDesign);
        setBar(rig.bars.civil, rig.currentCivil);
        setBar(rig.bars.tech, rig.currentTech);
        setBar(rig.bars.electrical, rig.currentElectrical);
        setBar(rig.bars.coldStart, rig.currentColdStart);
        setBar(rig.bars.hotStart, rig.currentHotStart);

        // Status Sphere Stage Detection & Sky-Drop Spring Animation
        if (m.sphereStage !== rig.sphereStage) {
          const prevStage = rig.sphereStage;
          rig.sphereStage = m.sphereStage;

          if (m.sphereStage === 'NONE') {
            rig.sphereMesh.visible = false;
            rig.sphereY = SPHERE_SKY_DROP_Y;
            rig.sphereVelY = 0;
            rig.spherePulse = 0;
          } else {
            // Drop from sky height (~3x building height) on every new stage activation
            rig.sphereMesh.visible = true;
            rig.sphereY = SPHERE_SKY_DROP_Y;
            rig.sphereVelY = -4.5;
            rig.spherePulse = 0.28;
            stillAnimating = true;

            if (m.sphereStage === 'COLD_START') {
              rig.sphereMat.color.set('#eab308');
              rig.sphereMat.emissive.set('#ca8a04');
              rig.sphereMat.emissiveIntensity = 0.36;
            } else if (m.sphereStage === 'HOT_START') {
              rig.sphereMat.color.set('#ef4444');
              rig.sphereMat.emissive.set('#dc2626');
              rig.sphereMat.emissiveIntensity = 0.44;
            } else {
              rig.sphereMat.color.set('#22c55e');
              rig.sphereMat.emissive.set('#16a34a');
              rig.sphereMat.emissiveIntensity = 0.48;
            }

            if (prevStage !== m.sphereStage) {
              chimeToTrigger = m.sphereStage;
            }
          }
        }

        if (rig.sphereStage !== 'NONE') {
          const targetScale = rig.sphereStage === 'HANDOVER' ? 2.0 : 1.0;
          const roofRefY = Math.max(0.14 + bodyH, TARGET_HEIGHT * 0.45);
          const hoverY = roofRefY + (rig.sphereStage === 'HANDOVER' ? 1.25 : 0.85);

          if (isSoftwareGl) {
            rig.sphereY = hoverY;
            rig.sphereVelY = 0;
            rig.sphereScale = targetScale;
            rig.spherePulse = 0;
          } else {
            // Second-order underdamped spring for smooth sky-drop + subtle bounce
            const stiffness = 135;
            const damping = 13;
            const accel = (hoverY - rig.sphereY) * stiffness - rig.sphereVelY * damping;
            rig.sphereVelY += accel * dt;
            rig.sphereY += rig.sphereVelY * dt;

            rig.sphereScale = THREE.MathUtils.damp(rig.sphereScale, targetScale, 12, dt);
            rig.spherePulse = THREE.MathUtils.damp(rig.spherePulse, 0, 10, dt);

            if (
              Math.abs(rig.sphereY - hoverY) > 0.01 ||
              Math.abs(rig.sphereVelY) > 0.02 ||
              Math.abs(rig.sphereScale - targetScale) > 0.01 ||
              rig.spherePulse > 0.01
            ) {
              stillAnimating = true;
            } else {
              rig.sphereY = hoverY;
              rig.sphereVelY = 0;
              rig.sphereScale = targetScale;
              rig.spherePulse = 0;
            }
          }

          rig.sphereMesh.position.y = rig.sphereY;
          const s = rig.sphereScale + rig.spherePulse;
          rig.sphereMesh.scale.set(s, s, s);
          rig.sphereMesh.visible = true;
        }
      }

      if (chimeToTrigger) {
        onSphereStageTriggerRef.current?.(chimeToTrigger);
      }

      // Site pad color: light neutral gray -> soft light green after building permit 3.4 (17.07.2027)
      const targetPadColor = state.permitGranted ? _padGreenColor : _padGrayColor;
      const padColorAlpha = isSoftwareGl ? 1 : 1 - Math.exp(-7 * dt);
      sitePadMat.color.lerp(targetPadColor, padColorAlpha);
      const padDiff =
        Math.abs(sitePadMat.color.r - targetPadColor.r) +
        Math.abs(sitePadMat.color.g - targetPadColor.g) +
        Math.abs(sitePadMat.color.b - targetPadColor.b);
      if (padDiff > 0.004) {
        stillAnimating = true;
      } else {
        sitePadMat.color.copy(targetPadColor);
      }

      // Power feeder color (Red -> Green when Podanie napięcia = 100%)
      if (state.powerEnergized) {
        powerLineMat.color.set('#22c55e');
        powerLineMat.emissive.set('#16a34a');
        powerLineMat.emissiveIntensity = 0.55;
      } else {
        powerLineMat.color.set('#ef4444');
        powerLineMat.emissive.set('#dc2626');
        powerLineMat.emissiveIntensity = 0.22;
      }

      // Rozruch na gorąco (6.2) common collector indicator (Red while active -> Green when handover/done)
      if (state.handoverComplete || state.hotStartPercent >= 100) {
        hotStartMat.color.set('#10b981');
        hotStartMat.emissive.set('#059669');
        hotStartMat.emissiveIntensity = 0.45;
      } else if (state.hotStartStarted) {
        hotStartMat.color.set('#ef4444');
        hotStartMat.emissive.set('#dc2626');
        hotStartMat.emissiveIntensity = 0.48;
      } else {
        hotStartMat.color.set('#64748b');
        hotStartMat.emissive.set('#000000');
        hotStartMat.emissiveIntensity = 0;
      }

      return stillAnimating;
    };

    const requestRender = () => {
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame((now) => {
        renderDirty = false;
        const dt = Math.min(0.1, Math.max(0.001, (now - lastTime) / 1000));
        lastTime = now;

        const dampingMoved = controls.update();
        const animNeedsMore = stepScene(dt);
        updateProjectedOverlays();
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (renderDirty || animNeedsMore || dampingMoved) {
            requestRender();
          }
        };

        if (isSoftwareGl) {
          afterDraw(done);
        } else {
          done();
        }
      });
    };

    requestRenderRef.current = requestRender;
    controls.addEventListener('change', requestRender);

    const handleResize = () => {
      updateCameraFrustum();
      requestRender();
    };
    window.addEventListener('resize', handleResize);

    requestRender();

    return () => {
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', handleResize);
      controls.removeEventListener('change', requestRender);
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      renderer.domElement.removeEventListener('pointerup', handlePointerUp);
      renderer.domElement.removeEventListener('pointermove', handlePointerMove);
      controls.dispose();
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
      envTarget.dispose();
      renderer.dispose();
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  const renderAlertBadge = (bId: BuildingId, level: BuildingAlertLevel) => {
    if (level === 'NONE') return null;

    const config =
      level === 'CRITICAL_DELAY'
        ? {
            bg: 'bg-red-600 border-white text-white',
            symbol: '!',
            title: `Budynek ${bId}: opóźnienie na ścieżce krytycznej`,
          }
        : level === 'NON_CRITICAL_DELAY'
          ? {
              bg: 'bg-orange-500 border-white text-white',
              symbol: '!',
              title: `Budynek ${bId}: opóźnienie zadań niekrytycznych`,
            }
          : {
              bg: 'bg-blue-600 border-white text-white',
              symbol: '±',
              title: `Budynek ${bId}: zmiany zakresu (nowe lub wykreślone zadania)`,
            };

    return (
      <button
        key={`alert-${bId}`}
        ref={(el) => {
          alertRefs.current[bId] = el;
        }}
        type="button"
        onClick={() => onSelectBuilding(bId)}
        aria-label={config.title}
        title={config.title}
        className={`building-alert-pulse pointer-events-auto absolute z-20 flex h-10 w-10 items-center justify-center rounded-full border-2 text-lg font-bold shadow-lg transition-transform active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${config.bg}`}
      >
        {config.symbol}
      </button>
    );
  };

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#E8EEF5]">
      <div ref={mountRef} className="h-full w-full" />

      <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
        {/* Power Feeder Floating Label */}
        <div
          ref={powerLabelRef}
          className="absolute left-0 top-0 rounded-md border px-2 py-0.5 text-[11px] font-semibold tracking-tight shadow-sm whitespace-nowrap"
          style={{
            backgroundColor: simState.powerEnergized
              ? 'rgba(240, 253, 244, 0.94)'
              : 'rgba(254, 242, 242, 0.94)',
            borderColor: simState.powerEnergized ? '#22c55e' : '#ef4444',
            color: simState.powerEnergized ? '#15803d' : '#b91c1c',
          }}
        >
          Moc elektryczna · {simState.powerEnergized ? 'ZASILONA' : 'BRAK NAPIĘCIA'}
        </div>

        {/* Building Interactive Labels positioned forward over the gray access road */}
        {BUILDING_ORDER.map((bId) => {
          const metrics = simState.buildings[bId];
          const isSelected = selectedBuilding === bId;
          return (
            <button
              key={`label-${bId}`}
              ref={(el) => {
                labelRefs.current[bId] = el;
              }}
              type="button"
              onClick={() => onSelectBuilding(bId)}
              className={`pointer-events-auto absolute left-0 top-0 min-h-[40px] min-w-[76px] rounded-lg border px-2.5 py-1 text-left shadow-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                isSelected
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-300 bg-white/95 text-slate-900 hover:border-slate-400'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs font-bold leading-tight whitespace-nowrap">
                <span>Bud. {bId}</span>
                <span className="font-mono-tabular text-[11px] opacity-90">
                  {Math.round(metrics.totalConstruction)}%
                </span>
              </div>
              <div
                className={`mt-0.5 text-[10px] leading-tight whitespace-nowrap ${
                  isSelected ? 'text-slate-300' : 'text-slate-500'
                }`}
              >
                {bId === 'D' ? 'Elektryczny' : 'Technologiczny'}
              </div>
            </button>
          );
        })}

        {/* Pulsing Alert Icons over Buildings */}
        {BUILDING_ORDER.map((bId) =>
          renderAlertBadge(bId, simState.buildings[bId].alertLevel),
        )}
      </div>
    </div>
  );
};
