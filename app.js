import * as THREE from 'three';

const $ = selector => document.querySelector(selector);
const viewport = $('#viewport');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x080e18);
scene.fog = new THREE.Fog(0x080e18, 18, 48);

let camera = new THREE.PerspectiveCamera(55, 1, 0.1, 100);
let orthographic = false;
let cameraPreset = 0;
const cameraViews = ['PERSPECTIVE VIEW', 'TOP VIEW', 'FRONT VIEW', 'SIDE VIEW'];
const cameraState = { target: new THREE.Vector3(1.5, 1.25, -1.5), theta: Math.PI / 4, phi: 0.9, radius: 30 };
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
viewport.appendChild(renderer.domElement);

const hemi = new THREE.HemisphereLight(0xb9dfff, 0x253244, 2);
scene.add(hemi);
const keyLight = new THREE.DirectionalLight(0xffffff, 3.1);
keyLight.position.set(5, 10, 6);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(2048, 2048);
scene.add(keyLight);
const rimLight = new THREE.PointLight(0x26c9ed, 32, 20);
rimLight.position.set(-5, 5, -4);
scene.add(rimLight);
const grid = new THREE.GridHelper(40, 40, 0x29465d, 0x1b2c3d);
grid.position.y = -0.015;
scene.add(grid);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshStandardMaterial({ color: 0x0c1521, roughness: 0.9 }));
floor.rotation.x = -Math.PI / 2;
floor.position.y = -0.03;
floor.receiveShadow = true;
scene.add(floor);

const workcell = new THREE.Group();
scene.add(workcell);
const materials = {
  dark: new THREE.MeshStandardMaterial({ color: 0x182b3b, metalness: 0.65, roughness: 0.45 }),
  steel: new THREE.MeshStandardMaterial({ color: 0x9eafbd, metalness: 0.7, roughness: 0.3 }),
  cyan: new THREE.MeshStandardMaterial({ color: 0x1bbbd0, metalness: 0.45, roughness: 0.28 }),
  yellow: new THREE.MeshStandardMaterial({ color: 0xe4b928, metalness: 0.35 }),
  black: new THREE.MeshStandardMaterial({ color: 0x111923, metalness: 0.4 }),
  orange: new THREE.MeshStandardMaterial({ color: 0xff9d48, metalness: 0.25 }),
  purple: new THREE.MeshStandardMaterial({ color: 0x9873dc, metalness: 0.25 }),
  red: new THREE.MeshStandardMaterial({ color: 0xff5264, emissive: 0x690b18, roughness: 0.3 }),
  green: new THREE.MeshStandardMaterial({ color: 0x40e9ac, emissive: 0x075238, roughness: 0.3 })
};
const selectable = [];
const byId = new Map();
const selectionHelpers = [];
let nextId = 1;
let selected = [];
let tool = 'select';
let snapEnabled = false;
let dirty = true;
let running = false;
let elapsed = 0;
let simulationSpeed = 1;
let pickPiece = null;
let pickStart = null;
let pickTarget = null;
let initialJointValues;
let drag = null;
let orbit = null;
let history = [];
let historyIndex = -1;
let historyLock = false;

function box(parent, w, h, d, material, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function cylinder(parent, r1, r2, h, material, x = 0, y = 0, z = 0, segments = 32) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, segments), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}

function allocateObjectId() {
  let id;
  do { id = `object-${nextId++}`; } while (byId.has(id));
  return id;
}

function register(object, type, label, options = {}) {
  const id = options.id ?? allocateObjectId();
  if (typeof id !== 'string' || !id.trim() || byId.has(id)) {
    throw new Error(`Cannot register scene object with duplicate or invalid ID "${id}".`);
  }
  const record = {
    id,
    type,
    label,
    object,
    base: Boolean(options.base),
    removable: options.removable !== false
  };
  object.userData.selectableRoot = record.id;
  byId.set(record.id, record);
  selectable.push(record);
  workcell.add(object);
  renderTree();
  return record;
}

function recordByObject(object) {
  let node = object;
  while (node && node !== workcell) {
    if (node.userData.selectableRoot) return byId.get(node.userData.selectableRoot);
    node = node.parent;
  }
  return null;
}

function createWorktable() {
  const group = new THREE.Group();
  box(group, 2.3, 0.12, 1.4, materials.steel, -0.1, 1, -0.3);
  for (const x of [-1.05, 1.05]) for (const z of [-0.9, 0.3]) box(group, 0.08, 1, 0.08, materials.dark, -0.1 + x, 0.48, z);
  box(group, 1.2, 0.06, 0.85, materials.black, -0.1, 1.1, -0.3);
  return group;
}

function createConveyor() {
  const group = new THREE.Group();
  box(group, 2.2, 0.18, 0.75, materials.dark, -2.65, 0.7, -0.1);
  for (let i = 0; i < 9; i++) {
    const roller = cylinder(group, 0.07, 0.07, 0.7, materials.steel, -3.55 + i * 0.23, 0.84, -0.1, 16);
    roller.rotation.x = Math.PI / 2;
  }
  for (const x of [-3.6, -1.7]) for (const z of [-0.42, 0.22]) box(group, 0.08, 0.55, 0.08, materials.steel, x, 0.42, z);
  return group;
}

function createSensor(cameraType = false) {
  const group = new THREE.Group();
  box(group, cameraType ? 0.34 : 0.28, 0.2, 0.28, cameraType ? materials.purple : materials.black, 0, 1.8, 0);
  cylinder(group, 0.08, 0.08, 0.18, materials.cyan, 0, 1.65, 0);
  if (cameraType) {
    const lens = cylinder(group, 0.1, 0.1, 0.06, materials.black, 0, 1.65, 0);
    lens.rotation.x = Math.PI / 2;
  }
  return group;
}

function createLineConveyor(length = 4, width = 0.82) {
  const group = new THREE.Group();
  box(group, length, 0.18, width, materials.dark, 0, 0.72, 0);
  for (const z of [-width * 0.46, width * 0.46]) {
    box(group, length, 0.08, 0.07, materials.steel, 0, 0.86, z);
    box(group, length, 0.025, 0.025, materials.cyan, 0, 0.91, z);
  }
  const count = Math.max(5, Math.floor(length / 0.28));
  for (let i = 0; i < count; i++) {
    const x = -length / 2 + 0.12 + i * (length - 0.24) / (count - 1);
    const roller = cylinder(group, 0.065, 0.065, width - 0.12, materials.steel, x, 0.84, 0, 16);
    roller.rotation.x = Math.PI / 2;
  }
  for (const x of [-length * 0.38, length * 0.38]) {
    for (const z of [-width * 0.36, width * 0.36]) {
      box(group, 0.08, 0.62, 0.08, materials.dark, x, 0.36, z);
    }
  }
  return group;
}

function createControlPanel() {
  const group = new THREE.Group();
  box(group, 0.42, 0.08, 0.34, materials.dark, 0, 0.06, 0);
  box(group, 0.08, 0.72, 0.08, materials.steel, 0, 0.43, 0);
  box(group, 0.58, 0.72, 0.2, materials.dark, 0, 1.12, 0);
  box(group, 0.42, 0.3, 0.035, materials.cyan, 0, 1.18, 0.12);
  for (let i = 0; i < 3; i++) {
    const indicator = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 8), [materials.green, materials.orange, materials.red][i]);
    indicator.position.set(-0.15 + i * 0.15, 0.76, 0.12);
    group.add(indicator);
  }
  return group;
}

function createSafetyTower() {
  const group = new THREE.Group();
  box(group, 0.28, 0.08, 0.28, materials.dark, 0, 0.04, 0);
  cylinder(group, 0.045, 0.045, 0.72, materials.steel, 0, 0.43, 0, 12);
  for (const [y, material] of [[0.82, materials.green], [0.98, materials.orange], [1.14, materials.red]]) {
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.105, 12, 8), material);
    lamp.position.y = y;
    group.add(lamp);
  }
  return group;
}

function createStationSign(title, accent = '#38d9ed') {
  const group = new THREE.Group();
  box(group, 0.07, 0.9, 0.07, materials.steel, 0, 0.45, 0);
  box(group, 1.72, 0.58, 0.12, materials.dark, 0, 1.0, 0);
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const context = canvas.getContext('2d');
  context.fillStyle = '#0a1422';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.strokeStyle = accent;
  context.lineWidth = 8;
  context.strokeRect(7, 7, canvas.width - 14, canvas.height - 14);
  context.fillStyle = accent;
  context.fillRect(20, 26, 10, 140);
  context.fillStyle = '#e9f4ff';
  context.font = '700 40px Arial';
  context.textBaseline = 'middle';
  context.fillText(title.toUpperCase(), 52, 94, 430);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(1.54, 0.46),
    new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide })
  );
  face.position.set(0, 1.0, 0.066);
  group.add(face);
  return group;
}

function createRobot(type) {
  const group = new THREE.Group();
  const joints = [];
  const base = cylinder(group, type === 'mobile' ? 0.48 : 0.42, 0.48, 0.22, materials.dark, 0, 0.15, 0);
  if (type === 'mobile') {
    box(group, 0.75, 0.25, 0.58, materials.cyan, 0, 0.35, 0);
    for (const x of [-0.32, 0.32]) for (const z of [-0.25, 0.25]) {
      const wheel = cylinder(group, 0.12, 0.12, 0.1, materials.black, x, 0.15, z, 20);
      wheel.rotation.z = Math.PI / 2;
    }
    box(group, 0.48, 0.08, 0.4, materials.steel, 0, 0.52, 0);
    box(group, 0.36, 0.32, 0.34, materials.orange, 0, 0.72, 0);
    box(group, 0.08, 0.08, 0.08, materials.cyan, 0, 0.92, 0);
    cylinder(group, 0.045, 0.045, 0.24, materials.purple, 0, 0.62, -0.22, 16);
    for (const x of [-0.28, 0.28]) {
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), materials.green);
      lamp.position.set(x, 0.39, 0.3);
      group.add(lamp);
    }
    return { group, joints };
  }
  if (type === 'cartesian') {
    box(group, 0.12, 2.3, 0.12, materials.steel, -0.8, 1.35, 0);
    box(group, 0.12, 2.3, 0.12, materials.steel, 0.8, 1.35, 0);
    box(group, 1.8, 0.12, 0.12, materials.cyan, 0, 2.5, 0);
    box(group, 0.18, 0.8, 0.18, materials.yellow, 0, 2.1, 0);
    box(group, 0.32, 0.12, 0.3, materials.cyan, 0, 1.68, 0);
    joints.push(group.children[group.children.length - 2]);
    return { group, joints };
  }
  if (type === 'delta') {
    cylinder(group, 0.78, 0.78, 0.14, materials.dark, 0, 2.45, 0);
    for (let i = 0; i < 3; i++) {
      const angle = i * Math.PI * 2 / 3;
      const arm = box(group, 0.08, 1.55, 0.08, materials.cyan, Math.cos(angle) * 0.48, 1.55, Math.sin(angle) * 0.48);
      arm.rotation.z = Math.cos(angle) * 0.28;
      arm.rotation.x = Math.sin(angle) * 0.28;
    }
    cylinder(group, 0.24, 0.24, 0.14, materials.orange, 0, 0.78, 0);
    return { group, joints };
  }
  if (type === 'scara') {
    cylinder(group, 0.3, 0.3, 0.62, materials.cyan, 0, 0.55, 0);
    const shoulder = new THREE.Group();
    shoulder.position.set(0, 0.9, 0);
    group.add(shoulder);
    cylinder(shoulder, 0.22, 0.22, 0.16, materials.dark);
    const link1 = box(shoulder, 1.05, 0.12, 0.16, materials.yellow, 0.5, 0, 0);
    link1.position.x = 0.5;
    const elbow = new THREE.Group();
    elbow.position.x = 1;
    shoulder.add(elbow);
    cylinder(elbow, 0.18, 0.18, 0.16, materials.cyan);
    box(elbow, 0.8, 0.1, 0.14, materials.yellow, 0.4, 0, 0);
    const wrist = new THREE.Group();
    wrist.position.x = 0.8;
    elbow.add(wrist);
    box(wrist, 0.12, 0.65, 0.12, materials.steel, 0, -0.32, 0);
    box(wrist, 0.28, 0.1, 0.2, materials.cyan, 0, -0.68, 0);
    joints.push(shoulder, elbow, wrist);
    return { group, joints };
  }
  const collaborative = type === 'cobot';
  const arm = new THREE.Group();
  arm.position.y = 0.28;
  group.add(arm);
  cylinder(arm, 0.35, 0.4, 0.24, materials.cyan, 0, 0.05, 0);
  const axes = ['y', 'z', 'z', 'y', 'z', 'y'];
  const values = [0, -18, 32, 0, 15, 0];
  const linkMaterial = collaborative ? materials.steel : materials.yellow;
  function makeJoint(parent, radius, y, index) {
    const pivot = new THREE.Group();
    pivot.position.y = y;
    parent.add(pivot);
    cylinder(pivot, radius, radius, 0.16, materials.dark);
    cylinder(pivot, radius * 0.72, radius * 0.72, 0.18, collaborative ? materials.cyan : materials.yellow);
    joints.push(pivot);
    return pivot;
  }
  const j1 = makeJoint(arm, 0.3, 0.35, 0);
  cylinder(j1, 0.23, 0.23, 0.55, linkMaterial, 0, 0.34, 0);
  const j2 = makeJoint(j1, 0.25, 0.62, 1);
  const upper = box(j2, 0.28, 0.95, 0.28, linkMaterial, 0, 0.45, 0);
  upper.rotation.z = -0.12;
  const j3 = makeJoint(j2, 0.19, 0.92, 2);
  box(j3, 0.22, 0.76, 0.22, linkMaterial, 0, 0.35, 0);
  const j4 = makeJoint(j3, 0.16, 0.75, 3);
  cylinder(j4, 0.15, 0.15, 0.34, materials.cyan, 0, 0.1, 0);
  const j5 = makeJoint(j4, 0.14, 0.3, 4);
  box(j5, 0.16, 0.48, 0.16, materials.steel, 0, 0.22, 0);
  const j6 = makeJoint(j5, 0.12, 0.48, 5);
  box(j6, 0.34, 0.13, 0.18, materials.cyan, 0, 0.13, 0);
  const jaws = [];
  for (const x of [-1, 1]) jaws.push(box(j6, 0.06, 0.24, 0.07, materials.steel, x * 0.14, 0.28, 0));
  group.userData.joints = joints;
  group.userData.axes = axes;
  group.userData.jointValues = values;
  group.userData.jaws = jaws;
  return { group, joints };
}

function createFactoryObject(type, options = {}) {
  let object;
  let label = options.label;
  if (['arm', 'scara', 'cartesian', 'delta', 'cobot', 'mobile'].includes(type)) {
    const robot = createRobot(type);
    object = robot.group;
    if (type === 'arm' && !label) label = 'Industrial Arm';
    const names = { scara: 'SCARA Robot', cartesian: 'Cartesian Robot', delta: 'Delta Robot', cobot: 'Collaborative Arm', mobile: 'Mobile Robot' };
    label ||= names[type];
    object.position.set(-2.2, 0, 1.5);
    object.userData.robotJoints = robot.joints;
    object.userData.robotType = type;
  } else if (type === 'table') {
    object = createWorktable();
    label ||= 'Worktable';
  } else if (type === 'box') {
    object = new THREE.Group();
    box(object, 0.42, 0.42, 0.42, materials.orange, 0, 0.21, 0);
    label ||= 'Workpiece';
  } else if (type === 'conveyor') {
    object = createConveyor();
    label ||= 'Conveyor';
  } else if (type === 'sensor' || type === 'camera') {
    object = createSensor(type === 'camera');
    label ||= type === 'camera' ? 'Vision Camera' : 'Proximity Sensor';
  } else if (type === 'rack') {
    object = new THREE.Group();
    for (const y of [0.35, 1.1, 1.85]) box(object, 1.7, 0.1, 0.55, materials.steel, 0, y, 0);
    for (const x of [-0.78, 0.78]) for (const z of [-0.22, 0.22]) box(object, 0.08, 2.1, 0.08, materials.dark, x, 1.05, z);
    label ||= 'Storage Rack';
  } else if (type === 'barrier') {
    object = new THREE.Group();
    for (const x of [-1.1, 1.1]) {
      box(object, 0.09, 1.1, 0.09, materials.orange, x, 0.55, 0);
      cylinder(object, 0.12, 0.12, 0.08, materials.dark, x, 0.05, 0);
    }
    box(object, 2.2, 0.65, 0.06, materials.orange, 0, 0.67, 0);
    for (let x = -0.85; x < 0.9; x += 0.42) box(object, 0.12, 0.65, 0.07, materials.black, x, 0.67, -0.01);
    label ||= 'Safety Barrier';
  } else {
    throw new Error(`Unsupported scene component: ${type}`);
  }
  if (!options.position) {
    object.position.x += (Math.random() - 0.5) * 2.4;
    object.position.z += (Math.random() - 0.5) * 1.8;
  }
  if (options.position) object.position.fromArray(options.position);
  if (options.rotation) object.rotation.fromArray(options.rotation);
  if (options.scale) object.scale.fromArray(options.scale);
  const record = register(object, type, label, { id: options.id, removable: true });
  if (type === 'arm' && options.base) record.base = true;
  return record;
}

box(workcell, 18, 0.18, 12, new THREE.MeshStandardMaterial({ color: 0x1b2835, metalness: 0.5, roughness: 0.65 }), 0, 0.08, 0);
box(workcell, 16.8, 0.13, 10.8, new THREE.MeshStandardMaterial({ color: 0x344452, metalness: 0.45, roughness: 0.62 }), 0, 0.23, 0);
for (const x of [-7.8, 0, 7.8]) for (const z of [-5, 5]) box(workcell, 0.16, 0.55, 0.16, materials.dark, x, -0.22, z);
const baseTable = register(createWorktable(), 'table', 'Worktable', { id: 'base-table', base: true, removable: false });
const basePiece = createFactoryObject('box', { id: 'base-workpiece', label: 'Workpiece', position: [1.25, 1.24, -0.25] });
basePiece.base = true;
basePiece.removable = false;
const baseConveyor = register(createConveyor(), 'conveyor', 'Conveyor', { id: 'base-conveyor', base: true, removable: false });
const baseSensor = register(createSensor(), 'sensor', 'Proximity Sensor', { id: 'base-sensor', base: true, removable: false });
const armRecord = createFactoryObject('arm', { id: 'base-arm', label: 'Industrial Arm', position: [0.25, 1.18, 0.35] });
armRecord.base = true;
armRecord.removable = false;
const armGroup = armRecord.object;

const factoryRobots = [
  { id: 'factory-welder', type: 'arm', label: 'Welding Arm', position: [-6.25, 0.255, -1.3], rotation: [0, Math.PI / 2, 0], scale: [0.78, 0.78, 0.78] },
  { id: 'factory-sorter', type: 'scara', label: 'SCARA Package Sorter', position: [-6.25, 0.255, 1.3], rotation: [0, Math.PI / 2, 0], scale: [0.82, 0.82, 0.82] },
  { id: 'factory-assembler', type: 'cobot', label: 'Collaborative Assembly Arm', position: [6.25, 0.255, -1.3], rotation: [0, -Math.PI / 2, 0], scale: [0.8, 0.8, 0.8] },
  { id: 'factory-inspector', type: 'delta', label: 'Delta Quality Inspector', position: [6.25, 0.255, 1.3], rotation: [0, -Math.PI / 2, 0], scale: [0.82, 0.82, 0.82] }
].map(config => {
  const record = createFactoryObject(config.type, {
    id: config.id,
    label: config.label,
    position: config.position,
    rotation: config.rotation,
    scale: config.scale
  });
  record.base = true;
  record.removable = false;
  return record;
});

const welderTool = new THREE.Group();
cylinder(welderTool, 0.035, 0.09, 0.34, materials.steel, 0, -0.17, 0, 12);
cylinder(welderTool, 0.025, 0.025, 0.1, materials.orange, 0, -0.39, 0, 12);
const weldingArc = new THREE.Mesh(
  new THREE.SphereGeometry(0.075, 12, 8),
  new THREE.MeshStandardMaterial({ color: 0xffc15c, emissive: 0xff7a19, emissiveIntensity: 1.5 })
);
weldingArc.position.set(0, -0.48, 0);
welderTool.add(weldingArc);
factoryRobots[0].object.userData.robotJoints.at(-1).add(welderTool);
factoryRobots[0].object.userData.jaws.forEach(jaw => jaw.visible = false);

function registerFactoryAsset(type, id, label, position, options = {}) {
  const object = options.object || (type === 'sign' ? createStationSign(label, options.accent) :
    type === 'control' ? createControlPanel() :
      type === 'safety' ? createSafetyTower() :
        createLineConveyor(options.length, options.width));
  object.position.set(...position);
  if (options.rotation) object.rotation.set(...options.rotation);
  const record = register(object, options.recordType || 'sensor', label, { id, base: true, removable: false });
  record.base = true;
  record.removable = false;
  return record;
}

for (const [id, label, x, z, length] of [
  ['factory-main-line', 'Main Transfer Line', 0, 2.35, 10.2],
  ['factory-return-line', 'Return Transfer Line', 0, -2.35, 10.2]
]) {
  registerFactoryAsset('belt', id, label, [x, 0.25, z], { length, recordType: 'conveyor' });
}
registerFactoryAsset('belt', 'factory-west-connector', 'West Conveyor Link', [-5.0, 0.25, 0], {
  length: 4.7, rotation: [0, Math.PI / 2, 0], recordType: 'conveyor'
});
registerFactoryAsset('belt', 'factory-east-connector', 'East Conveyor Link', [5.0, 0.25, 0], {
  length: 4.7, rotation: [0, Math.PI / 2, 0], recordType: 'conveyor'
});
registerFactoryAsset('belt', 'factory-feed-connector', 'Workpiece Feed Conveyor', [-2.6, 0.25, 1.0], {
  length: 2.5, rotation: [0, Math.PI / 2, 0], recordType: 'conveyor'
});

registerFactoryAsset('sign', 'station-pick-sign', 'PICK & PLACE', [0.25, 0.3, 1.35], { accent: '#38d9ed' });
registerFactoryAsset('sign', 'station-weld-sign', 'WELD CELL', [-6.25, 0.3, -2.35], { accent: '#ff9d48' });
registerFactoryAsset('sign', 'station-sort-sign', 'PACKAGE SORT', [-6.25, 0.3, 2.35], { accent: '#38d9ed' });
registerFactoryAsset('sign', 'station-assembly-sign', 'ASSEMBLY', [6.25, 0.3, -2.35], { accent: '#62a8ff' });
registerFactoryAsset('sign', 'station-inspection-sign', 'QUALITY CHECK', [6.25, 0.3, 2.35], { accent: '#a78bfa' });

registerFactoryAsset('control', 'panel-pick', 'Pick Cell Control Panel', [1.65, 0.3, 0.1]);
registerFactoryAsset('control', 'panel-weld', 'Welding Control Panel', [-7.65, 0.3, -1.3]);
registerFactoryAsset('control', 'panel-sort', 'Sorting Control Panel', [-7.65, 0.3, 1.3]);
registerFactoryAsset('control', 'panel-assembly', 'Assembly Control Panel', [7.65, 0.3, -1.3]);
registerFactoryAsset('control', 'panel-inspection', 'Inspection Control Panel', [7.65, 0.3, 1.3]);

registerFactoryAsset('safety', 'safety-west', 'West Safety Stack Light', [-4.65, 0.3, 0]);
registerFactoryAsset('safety', 'safety-east', 'East Safety Stack Light', [4.65, 0.3, 0]);
registerFactoryAsset('safety', 'safety-weld', 'Welding Cell Indicator', [-7.7, 0.3, -3.8]);
registerFactoryAsset('safety', 'safety-inspection', 'Inspection Cell Indicator', [7.7, 0.3, 3.8]);
registerFactoryAsset('sensor', 'sensor-sort-belt', 'Package Detection Sensor', [-4.9, 0.25, 2.35], {
  object: createSensor(false), recordType: 'sensor'
});
registerFactoryAsset('camera', 'camera-inspection', 'Quality Vision Camera', [4.9, 0.25, 2.35], {
  object: createSensor(true), recordType: 'camera'
});

for (const [id, label, x, rotation] of [
  ['factory-agv-west', 'AGV 01 · Loaded Transfer', -7.35, Math.PI / 2],
  ['factory-agv-east', 'AGV 02 · Box Transport', 7.35, -Math.PI / 2]
]) {
  const agv = createFactoryObject('mobile', { id, label, position: [x, 0.255, 0] });
  agv.object.rotation.y = rotation;
  agv.base = true;
  agv.removable = false;
}

for (const [index, x, z, material] of [
  [1, -3.6, 2.35, materials.orange], [2, -1.7, 2.35, materials.steel],
  [3, 0.4, 2.35, materials.orange], [4, 2.7, -2.35, materials.steel],
  [5, 0.8, -2.35, materials.orange], [6, -2.2, -2.35, materials.steel]
]) {
  const packageRecord = createFactoryObject('box', {
    id: `factory-package-${index}`,
    label: `Transfer Package ${index}`,
    position: [x, 1.18, z]
  });
  packageRecord.object.children[0].material = material;
  packageRecord.base = true;
  packageRecord.removable = false;
}

const joints = armGroup.userData.robotJoints;
const jointAxes = armGroup.userData.axes;
const jointNames = ['J1 · Base rotation', 'J2 · Shoulder', 'J3 · Elbow', 'J4 · Wrist roll', 'J5 · Wrist pitch', 'J6 · Tool rotation'];
const jointValues = armGroup.userData.jointValues;
initialJointValues = [...jointValues];

function applyJoints() {
  joints.forEach((joint, i) => { joint.rotation[jointAxes[i]] = THREE.MathUtils.degToRad(jointValues[i]); });
}
applyJoints();

function updateCamera() {
  const { target, theta, phi, radius } = cameraState;
  camera.position.set(
    target.x + radius * Math.sin(phi) * Math.sin(theta),
    target.y + radius * Math.cos(phi),
    target.z + radius * Math.sin(phi) * Math.cos(theta)
  );
  camera.lookAt(target);
}
updateCamera();

function viewportRay(event) {
  const rect = renderer.domElement.getBoundingClientRect();
  const ndc = new THREE.Vector2((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1);
  const raycaster = new THREE.Raycaster();
  raycaster.setFromCamera(ndc, camera);
  return raycaster;
}

function renderTree() {
  const tree = $('#sceneTree');
  if (!tree) return;
  tree.replaceChildren();
  const root = document.createElement('div');
  root.className = 'tree-row';
  root.innerHTML = '<span>⌄</span><span class="tree-cube">▦</span><span>Workcell</span>';
  tree.append(root);
  for (const record of selectable) {
    const row = document.createElement('div');
    row.className = `tree-row indent${selected.includes(record) ? ' selected' : ''}`;
    row.dataset.objectId = record.id;
    row.title = record.label;
    const glyph = record.type === 'box' ? '▣' : ['arm', 'scara', 'cartesian', 'delta', 'cobot', 'mobile'].includes(record.type) ? '⌘' : '▤';
    row.innerHTML = `<span>•</span><span class="tree-cube ${record.type === 'box' ? 'orange' : ''}">${glyph}</span><span></span>`;
    row.lastElementChild.textContent = record.label;
    row.addEventListener('click', event => selectRecord(record, event.ctrlKey || event.metaKey));
    tree.append(row);
  }
}

function setSelection(records) {
  selected = [...new Set(records)].filter(record => byId.has(record.id));
  selectionHelpers.forEach(helper => {
    scene.remove(helper);
    helper.geometry.dispose();
    helper.material.dispose();
  });
  selectionHelpers.length = 0;
  for (const record of selected) {
    const helper = new THREE.BoxHelper(record.object, 0x38d9ed);
    scene.add(helper);
    selectionHelpers.push(helper);
  }
  renderTree();
  const selectedRecord = selected[0];
  if (selectedRecord) {
    const robotType = selectedRecord.object.userData.robotType;
    $('.robot-card b').textContent = selectedRecord.label;
    $('.robot-card small').textContent = robotType ? `${robotType.toUpperCase()} · visual model` : `${selectedRecord.type.toUpperCase()} · scene object`;
  } else {
    $('.robot-card b').textContent = 'No selection';
    $('.robot-card small').textContent = 'Select an object in the scene';
  }
  const canControlDefaultArm = !selectedRecord || selectedRecord.id === 'base-arm';
  jointUI.querySelectorAll('input').forEach(slider => { slider.disabled = !canControlDefaultArm; });
  $('#jointNotice').textContent = canControlDefaultArm
    ? 'Joint sliders control the default Industrial Arm.'
    : 'Joint controls are currently available only for the default Industrial Arm.';
}

function selectRecord(record, additive = false) {
  setSelection(additive ? (selected.includes(record) ? selected.filter(item => item !== record) : [...selected, record]) : [record]);
}

function markDirty() {
  dirty = true;
  $('.status-pill').textContent = 'UNSAVED CHANGES';
}

function snapshot() {
  return {
    joints: [...jointValues],
    objects: selectable.map(record => ({
      id: record.id,
      type: record.type,
      label: record.label,
      position: record.object.position.toArray(),
      rotation: record.object.rotation.toArray(),
      scale: record.object.scale.toArray(),
      base: record.base,
      ...(record.type === 'model' ? { modelData: record.object.userData.modelData } : {})
    }))
  };
}

const initialSceneState = snapshot();

function pushHistory() {
  if (historyLock) return;
  history = history.slice(0, historyIndex + 1);
  history.push(snapshot());
  if (history.length > 50) history.shift();
  historyIndex = history.length - 1;
}

async function restoreSnapshot(state) {
  historyLock = true;
  try {
    const wantedIds = new Set(state.objects.map(item => item.id));
    const preparedModels = new Map();
    for (const item of state.objects) {
      if (item.type === 'model' && !byId.has(item.id)) {
        preparedModels.set(item.id, await loadGlb(decodeBase64(item.modelData)));
      }
    }
    for (const record of [...selectable]) {
      if (record.removable && !wantedIds.has(record.id)) removeRecord(record, false);
    }
    for (const item of state.objects) {
      let record = byId.get(item.id);
      if (!record && item.base) continue;
      if (!record) record = item.type === 'model'
        ? await createImportedModel(item, preparedModels.get(item.id))
        : createFactoryObject(item.type, item);
      record.label = item.label;
      record.object.position.fromArray(item.position);
      record.object.rotation.fromArray(item.rotation);
      record.object.scale.fromArray(item.scale);
    }
    state.joints.forEach((value, i) => {
      jointValues[i] = value;
      const slider = $(`#joint${i}`);
      if (slider) {
        slider.value = String(value);
        $(`#val${i}`).textContent = `${value}°`;
      }
    });
    applyJoints();
    setSelection([]);
    renderTree();
  } finally {
    historyLock = false;
  }
}

async function undo() {
  if (historyIndex <= 0) return;
  const targetIndex = historyIndex - 1;
  await restoreSnapshot(history[targetIndex]);
  historyIndex = targetIndex;
  markDirty();
}
async function redo() {
  if (historyIndex >= history.length - 1) return;
  const targetIndex = historyIndex + 1;
  await restoreSnapshot(history[targetIndex]);
  historyIndex = targetIndex;
  markDirty();
}
function reportHistoryFailure(action) {
  action().catch(error => { $('#simulationMessage').textContent = `Undo/redo failed: ${error.message}`; });
}

function addObject(type) {
  const record = createFactoryObject(type);
  if (type !== 'box' && !['arm', 'scara', 'cartesian', 'delta', 'cobot', 'mobile'].includes(type)) {
    record.object.position.x = (Math.random() - 0.5) * 3;
    record.object.position.z = (Math.random() - 0.5) * 2;
  }
  setSelection([record]);
  markDirty();
  pushHistory();
}

function removeRecord(record, addHistory = true) {
  if (!record.removable) return;
  if (pickPiece === record) {
    running = false;
    elapsed = 0;
    pickPiece = null;
    pickStart = null;
    pickTarget = null;
    $('#simTime').textContent = '00:00';
    $('#simTimeline').value = '0';
    updateSimulationUI('IDLE', 'Cycle stopped because its workpiece was removed.');
  }
  record.object.parent?.remove(record.object);
  record.object.traverse(child => {
    if (!child.isMesh) return;
    child.geometry.dispose();
    if (record.type === 'model' || record.object.userData.ownsMaterials) {
      const ownedMaterials = Array.isArray(child.material) ? child.material : [child.material];
      ownedMaterials.forEach(material => material.dispose());
    }
  });
  byId.delete(record.id);
  const index = selectable.indexOf(record);
  if (index >= 0) selectable.splice(index, 1);
  selected = selected.filter(item => item !== record);
  renderTree();
  if (addHistory) {
    markDirty();
    pushHistory();
  }
}

function deleteSelection() {
  const removable = selected.filter(record => record.removable);
  if (!removable.length) {
    $('#simulationMessage').textContent = 'The default workcell objects cannot be deleted.';
    return;
  }
  removable.forEach(record => removeRecord(record, false));
  setSelection([]);
  markDirty();
  pushHistory();
}

function duplicateSelection() {
  if (!selected.length) return;
  const clones = selected.map(record => {
    const clone = record.object.clone(true);
    clone.traverse(child => {
      if (child.isMesh) {
        child.geometry = child.geometry.clone();
        child.material = Array.isArray(child.material) ? child.material.map(material => material.clone()) : child.material.clone();
      }
    });
    clone.position.x += 0.5;
    clone.position.z += 0.35;
    clone.userData.ownsMaterials = true;
    const duplicate = register(clone, record.type, `${record.label} Copy`, { removable: true });
    if (record.object.userData.robotType) {
      clone.userData.robotType = record.object.userData.robotType;
      clone.userData.jointValues = record.object.userData.jointValues ? [...record.object.userData.jointValues] : undefined;
      clone.userData.axes = record.object.userData.axes ? [...record.object.userData.axes] : undefined;
    }
    return duplicate;
  });
  setSelection(clones);
  markDirty();
  pushHistory();
}

function setTool(nextTool) {
  tool = nextTool;
  document.querySelectorAll('.tool-btn').forEach(button => button.classList.toggle('active', button.dataset.tool === tool));
  renderer.domElement.style.cursor = tool === 'select' ? 'default' : tool === 'move' ? 'move' : tool === 'rotate' ? 'alias' : 'nwse-resize';
}

const jointUI = $('#jointControls');
jointNames.forEach((name, i) => {
  const row = document.createElement('div');
  row.className = 'joint-row';
  row.innerHTML = `<div class="joint-label"><span>${name}</span><output id="val${i}">${jointValues[i]}°</output></div><input aria-label="${name}" id="joint${i}" type="range" min="-120" max="120" value="${jointValues[i]}">`;
  jointUI.appendChild(row);
  row.querySelector('input').addEventListener('input', event => {
    jointValues[i] = Number(event.target.value);
    $(`#val${i}`).textContent = `${jointValues[i]}°`;
    applyJoints();
    markDirty();
  });
  row.querySelector('input').addEventListener('change', pushHistory);
});

document.querySelectorAll('[data-add]').forEach(button => button.addEventListener('click', () => addObject(button.dataset.add)));
$('#librarySearch').addEventListener('input', event => {
  const query = event.target.value.toLowerCase();
  document.querySelectorAll('.library-item').forEach(button => button.classList.toggle('hidden', !button.textContent.toLowerCase().includes(query)));
});
document.querySelectorAll('.tool-btn').forEach(button => button.addEventListener('click', () => setTool(button.dataset.tool)));
$('#snapToggle').addEventListener('change', event => { snapEnabled = event.target.checked; });
$('#duplicateBtn').addEventListener('click', duplicateSelection);
$('#deleteBtn').addEventListener('click', deleteSelection);
$('#undoBtn').addEventListener('click', () => reportHistoryFailure(undo));
$('#redoBtn').addEventListener('click', () => reportHistoryFailure(redo));

function snap(value, interval) { return snapEnabled ? Math.round(value / interval) * interval : value; }
renderer.domElement.addEventListener('pointerdown', event => {
  if (event.button !== 0) {
    orbit = { x: event.clientX, y: event.clientY, pan: event.button === 2 || event.shiftKey };
    renderer.domElement.setPointerCapture(event.pointerId);
    return;
  }
  const ray = viewportRay(event);
  const hits = ray.intersectObjects(selectable.flatMap(record => record.object.children.length ? record.object.children : [record.object]), true);
  const record = hits.map(hit => recordByObject(hit.object)).find(Boolean);
  if (!event.shiftKey && record) {
    if (event.ctrlKey || event.metaKey) selectRecord(record, true);
    else if (!selected.includes(record)) selectRecord(record);
    if (tool !== 'select' || record) {
      const first = selected[0];
      const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -first.object.position.y);
      const point = new THREE.Vector3();
      ray.ray.intersectPlane(plane, point);
      drag = { x: event.clientX, y: event.clientY, point, plane, positions: selected.map(item => item.object.position.clone()), rotations: selected.map(item => item.object.rotation.clone()), scales: selected.map(item => item.object.scale.clone()), moved: false };
    }
  } else if (!event.ctrlKey && !event.metaKey) {
    setSelection([]);
    orbit = { x: event.clientX, y: event.clientY, pan: event.shiftKey };
  }
  renderer.domElement.setPointerCapture(event.pointerId);
});
renderer.domElement.addEventListener('contextmenu', event => event.preventDefault());
renderer.domElement.addEventListener('pointermove', event => {
  const rect = renderer.domElement.getBoundingClientRect();
  const ray = viewportRay(event);
  const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const point = new THREE.Vector3();
  if (ray.ray.intersectPlane(ground, point)) $('#coordinates').textContent = `X ${point.x.toFixed(2)}   Y 0.00   Z ${point.z.toFixed(2)}`;
  if (drag && selected.length) {
    const deltaX = (event.clientX - drag.x) / Math.max(rect.width, 1);
    const deltaY = (event.clientY - drag.y) / Math.max(rect.height, 1);
    const intersection = new THREE.Vector3();
    ray.ray.intersectPlane(drag.plane, intersection);
    selected.forEach((record, i) => {
      const object = record.object;
      if (tool === 'rotate') {
        object.rotation.y = drag.rotations[i].y - deltaX * Math.PI * 2;
      } else if (tool === 'scale') {
        const scale = THREE.MathUtils.clamp(1 + (drag.y - event.clientY) / 180, 0.15, 4);
        object.scale.copy(drag.scales[i]).multiplyScalar(scale);
      } else if (drag.point && intersection) {
        object.position.x = snap(drag.positions[i].x + intersection.x - drag.point.x, 0.25);
        object.position.z = snap(drag.positions[i].z + intersection.z - drag.point.z, 0.25);
        if (tool === 'move') object.position.y = snap(drag.positions[i].y + (drag.y - event.clientY) / 100, 0.25);
      }
    });
    drag.moved = true;
    renderTree();
  } else if (orbit) {
    const dx = event.clientX - orbit.x;
    const dy = event.clientY - orbit.y;
    orbit.x = event.clientX;
    orbit.y = event.clientY;
    if (orbit.pan) {
      cameraState.target.x -= dx * 0.012;
      cameraState.target.z += dy * 0.012;
    } else {
      cameraState.theta -= dx * 0.006;
      cameraState.phi = THREE.MathUtils.clamp(cameraState.phi + dy * 0.006, 0.08, 1.52);
    }
    updateCamera();
  }
});
function finishPointer() {
  if (drag?.moved) {
    markDirty();
    pushHistory();
  }
  drag = null;
  orbit = null;
}
renderer.domElement.addEventListener('pointerup', finishPointer);
renderer.domElement.addEventListener('pointercancel', finishPointer);
renderer.domElement.addEventListener('wheel', event => {
  cameraState.radius = THREE.MathUtils.clamp(cameraState.radius + event.deltaY * 0.012, 5, 30);
  updateCamera();
}, { passive: true });

$('#homeView').addEventListener('click', () => {
  cameraState.target.set(1.5, 1.25, -1.5);
  cameraState.theta = Math.PI / 4;
  cameraState.phi = 0.9;
  cameraState.radius = 30;
  cameraPreset = 0;
  $('#cameraLabel').textContent = cameraViews[cameraPreset];
  updateCamera();
});
$('#gridToggle').addEventListener('click', () => { grid.visible = !grid.visible; });
$('#fullscreenBtn').addEventListener('click', async () => {
  try {
    if (!document.fullscreenElement) await $('.viewport-wrap').requestFullscreen();
    else await document.exitFullscreen();
  } catch (error) {
    $('#simulationMessage').textContent = `Fullscreen unavailable: ${error.message}`;
  }
});
$('#cameraView').addEventListener('click', () => {
  const rect = viewport.getBoundingClientRect();
  if (!orthographic) {
    camera = new THREE.OrthographicCamera(-8 * rect.width / rect.height, 8 * rect.width / rect.height, 8, -8, 0.1, 100);
    orthographic = true;
    $('#cameraView').textContent = '▣';
    $('#cameraView').title = 'Switch to perspective camera';
  } else {
    camera = new THREE.PerspectiveCamera(45, rect.width / rect.height, 0.1, 100);
    orthographic = false;
    $('#cameraView').textContent = '◇';
    $('#cameraView').title = 'Switch to orthographic camera';
  }
  updateCamera();
  $('#cameraLabel').textContent = orthographic ? 'ORTHOGRAPHIC VIEW' : cameraViews[cameraPreset];
});
$('#viewPreset').addEventListener('click', () => {
  cameraPreset = (cameraPreset + 1) % cameraViews.length;
  if (cameraPreset === 1) { cameraState.theta = 0; cameraState.phi = 0.08; }
  else if (cameraPreset === 2) { cameraState.theta = 0; cameraState.phi = Math.PI / 2; }
  else if (cameraPreset === 3) { cameraState.theta = Math.PI / 2; cameraState.phi = Math.PI / 2; }
  else { cameraState.theta = Math.PI / 4; cameraState.phi = 1.05; }
  $('#cameraLabel').textContent = orthographic ? 'ORTHOGRAPHIC · ' + cameraViews[cameraPreset] : cameraViews[cameraPreset];
  updateCamera();
});

function projectData() {
  return {
    version: 2,
    name: $('#projectName').value.trim() || 'Untitled Workcell',
    savedAt: new Date().toISOString(),
    joints: [...jointValues],
    objects: selectable.map(record => ({
      id: record.id, type: record.type, label: record.label, base: record.base,
      position: record.object.position.toArray(), rotation: record.object.rotation.toArray(), scale: record.object.scale.toArray(),
      ...(record.type === 'model' ? { modelData: record.object.userData.modelData } : {})
    }))
  };
}
async function loadGlb(buffer) {
  const { GLTFLoader } = await import('https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/loaders/GLTFLoader.js');
  return new Promise((resolve, reject) => {
    new GLTFLoader().parse(buffer, '', result => resolve(result.scene), reject);
  });
}

function decodeBase64(value) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

async function createImportedModel(item, preparedModel) {
  const model = preparedModel || await loadGlb(decodeBase64(item.modelData));
  model.position.fromArray(item.position);
  if (item.rotation) model.rotation.fromArray(item.rotation);
  if (item.scale) model.scale.fromArray(item.scale);
  model.traverse(child => {
    if (child.isMesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
  model.userData.modelData = item.modelData;
  const record = register(model, 'model', item.label || 'Imported Model', { id: item.id, removable: true });
  record.base = false;
  return record;
}

async function applyProject(project) {
  if (project?.version === 1 && Array.isArray(project.extras) && Array.isArray(project.joints)) {
    const defaults = snapshot().objects.filter(item => item.base);
    project = {
      version: 2,
      name: $('#projectName').value,
      joints: project.joints,
      objects: [
        ...defaults,
        ...project.extras.map((item, index) => ({
          id: `legacy-extra-${index}`,
          type: 'box',
          label: `Recovered legacy object ${index + 1}`,
          position: Array.isArray(item.position) && item.position.length === 3 ? item.position : [0, 0.3, 0],
          rotation: [0, 0, 0, 'XYZ'],
          scale: [1, 1, 1],
          base: false
        }))
      ]
    };
  }
  if (!project || !Array.isArray(project.objects) || !Array.isArray(project.joints) || project.joints.length !== 6) {
    throw new Error('This file is not a supported CyberWave project.');
  }
  const validTypes = new Set(['arm', 'scara', 'cartesian', 'delta', 'cobot', 'mobile', 'table', 'box', 'conveyor', 'sensor', 'camera', 'rack', 'barrier', 'model']);
  const ids = new Set();
  const validEulerOrders = new Set(['XYZ', 'YXZ', 'ZXY', 'ZYX', 'YZX', 'XZY']);
  for (const item of project.objects) {
    if (!item || typeof item !== 'object' || typeof item.id !== 'string' || !item.id.trim() || ids.has(item.id)) {
      throw new Error('The project contains an invalid or duplicate scene object ID.');
    }
    ids.add(item.id);
    if (!validTypes.has(item.type) ||
      !Array.isArray(item.position) || item.position.length !== 3 || !item.position.every(Number.isFinite) ||
      (item.rotation && (!Array.isArray(item.rotation) || item.rotation.length < 3 || item.rotation.length > 4 ||
        !item.rotation.slice(0, 3).every(Number.isFinite) ||
        (item.rotation[3] && !validEulerOrders.has(item.rotation[3])))) ||
      (item.scale && (!Array.isArray(item.scale) || item.scale.length !== 3 || !item.scale.every(Number.isFinite))) ||
      (item.type === 'model' && typeof item.modelData !== 'string')) {
      throw new Error(`The project contains an unsupported or malformed scene object "${item.id}".`);
    }
    const existing = byId.get(item.id);
    if (existing && existing.type !== item.type) {
      throw new Error(`Scene object ID "${item.id}" conflicts with an existing ${existing.type} object.`);
    }
  }
  if (project.joints.some(value => !Number.isFinite(value))) throw new Error('Project joint values must be numeric.');
  const preparedModels = new Map();
  for (const item of project.objects) {
    if (item.type === 'model') {
      preparedModels.set(item.id, await loadGlb(decodeBase64(item.modelData)));
    }
  }
  running = false;
  elapsed = 0;
  pickPiece = null;
  pickStart = null;
  pickTarget = null;
  $('#simTime').textContent = '00:00';
  $('#simTimeline').value = '0';
  updateSimulationUI('IDLE', 'Project loaded — local visual simulation.');
  for (const record of [...selectable]) if (record.removable) removeRecord(record, false);
  for (const item of project.objects) {
    const existing = byId.get(item.id);
    if (existing) {
      existing.object.position.fromArray(item.position);
      if (item.rotation) existing.object.rotation.fromArray(item.rotation);
      if (item.scale) existing.object.scale.fromArray(item.scale);
      existing.label = item.label || existing.label;
    } else {
      if (item.type === 'model') await createImportedModel(item, preparedModels.get(item.id));
      else createFactoryObject(item.type, item);
    }
  }
  project.joints.forEach((value, i) => {
    jointValues[i] = THREE.MathUtils.clamp(value, -120, 120);
    $(`#joint${i}`).value = String(jointValues[i]);
    $(`#val${i}`).textContent = `${jointValues[i]}°`;
  });
  applyJoints();
  if (typeof project.name === 'string') $('#projectName').value = project.name;
  setSelection([]);
  markDirty();
  pushHistory();
}
function storageSet(key, value) {
  try { localStorage.setItem(key, value); }
  catch (error) {
    $('#simulationMessage').textContent = `Could not save locally: ${error.message}`;
    throw error;
  }
}
function saveProject(autosave = false) {
  storageSet('cyberwave-project', JSON.stringify(projectData()));
  dirty = false;
  $('.status-pill').textContent = autosave ? 'AUTOSAVED' : 'SAVED LOCALLY';
}
$('#saveBtn').addEventListener('click', () => {
  try { saveProject(); }
  catch { /* The storage helper has already displayed the failure in the simulation status. */ }
});
$('#loadBtn').addEventListener('click', async () => {
  const data = localStorage.getItem('cyberwave-project');
  if (!data) { $('#simulationMessage').textContent = 'No saved CyberWave project was found in this browser.'; return; }
  try { await applyProject(JSON.parse(data)); $('.status-pill').textContent = 'PROJECT LOADED'; }
  catch (error) { $('#simulationMessage').textContent = `Could not load project: ${error.message}`; }
});
$('#exportBtn').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(projectData(), null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${($('#projectName').value.trim() || 'cyberwave-workcell').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
$('#importBtn').addEventListener('click', () => $('#projectFile').click());
$('#projectFile').addEventListener('change', async event => {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    const project = JSON.parse(await file.text());
    await applyProject(project);
    $('#simulationMessage').textContent = `Imported ${file.name}. Save to keep changes in this browser.`;
  } catch (error) {
    $('#simulationMessage').textContent = `Import failed: ${error.message}`;
  } finally { event.target.value = ''; }
});
$('#importModelBtn').addEventListener('click', () => $('#modelFile').click());
$('#modelFile').addEventListener('change', async event => {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    $('#simulationMessage').textContent = `Loading ${file.name}…`;
    if (!file.name.toLowerCase().endsWith('.glb')) throw new Error('Choose a binary .glb model file.');
    const buffer = await file.arrayBuffer();
    const model = await loadGlb(buffer);
    model.traverse(child => {
      if (child.isMesh) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });
    const bytes = new Uint8Array(buffer);
    let binary = '';
    const chunkSize = 0x8000;
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length)));
    }
    model.userData.modelData = btoa(binary);
    model.position.set(0, 0, 0);
    const record = register(model, 'model', file.name.replace(/\.glb$/i, ''), { removable: true });
    setSelection([record]);
    markDirty();
    pushHistory();
    $('#simulationMessage').textContent = `Imported ${file.name}. Its GLB data will be embedded in project JSON.`;
  } catch (error) {
    $('#simulationMessage').textContent = `3D model import failed: ${error.message}`;
  } finally { event.target.value = ''; }
});
$('#exportModelBtn')?.addEventListener('click', async () => {
  const record = selected[0];
  if (!record) { $('#simulationMessage').textContent = 'Select an object to export as GLB.'; return; }
  try {
    $('#simulationMessage').textContent = `Exporting ${record.label}…`;
    const { GLTFExporter } = await import('https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/exporters/GLTFExporter.js');
    const exporter = new GLTFExporter();
    const result = await new Promise((resolve, reject) => {
      exporter.parse(record.object, resolve, reject, { binary: true });
    });
    const url = URL.createObjectURL(new Blob([result], { type: 'model/gltf-binary' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${record.label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.glb`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    $('#simulationMessage').textContent = `Exported ${record.label} as a GLB model.`;
  } catch (error) {
    $('#simulationMessage').textContent = `3D model export failed: ${error.message}`;
  }
});
$('#newBtn').addEventListener('click', () => {
  if (dirty && !confirm('Start a new workcell? Unsaved changes will be lost.')) return;
  for (const record of [...selectable]) if (record.removable) removeRecord(record, false);
  for (const item of initialSceneState.objects) {
    const record = byId.get(item.id);
    if (!record) continue;
    record.object.position.fromArray(item.position);
    record.object.rotation.fromArray(item.rotation);
    record.object.scale.fromArray(item.scale);
  }
  jointValues.splice(0, 6, ...initialSceneState.joints);
  jointValues.forEach((value, i) => { $(`#joint${i}`).value = String(value); $(`#val${i}`).textContent = `${value}°`; });
  applyJoints();
  running = false;
  elapsed = 0;
  pickPiece = null;
  pickStart = null;
  pickTarget = null;
  $('#simTimeline').value = '0';
  $('#simTime').textContent = '00:00';
  updateSimulationUI('IDLE', 'New workcell ready — local visual simulation.');
  $('#projectName').value = 'Arm Workcell';
  setSelection([]);
  markDirty();
  pushHistory();
});
$('#projectName').addEventListener('input', markDirty);

function buildPrompt(instruction) {
  const prompt = instruction.toLowerCase();
  const types = [
    ['conveyor', 'conveyor'], ['workpiece', 'box'], ['box', 'box'], ['sensor', 'sensor'], ['arm', 'arm'], ['mobile', 'mobile'],
    ['table', 'table'], ['camera', 'camera'], ['rack', 'rack'], ['barrier', 'barrier'],
    ['scara', 'scara'], ['cartesian', 'cartesian'], ['delta', 'delta'], ['cobot', 'cobot']
  ];
  const numberWords = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };
  let created = 0;
  for (const [word, type] of types) {
    if (!prompt.includes(word)) continue;
    const plural = word === 'box' ? 'box(?:es)?' : `${word}s?`;
    const match = prompt.match(new RegExp(`(\\d+|one|two|three|four|five|six|seven|eight)\\s+${plural}`));
    const countValue = match ? numberWords[match[1]] ?? Number(match[1]) : 1;
    const count = Math.max(1, Math.min(countValue, 8));
    for (let i = 0; i < count; i++) { addObject(type); created++; }
  }
  return created;
}
$('#generateBtn').addEventListener('click', () => {
  const prompt = $('#scenePrompt').value.trim();
  if (!prompt) { $('#simulationMessage').textContent = 'Describe components to add, for example: "Add a conveyor, a camera and two workpieces."'; return; }
  const count = buildPrompt(prompt);
  $('#simulationMessage').textContent = count
    ? `Added ${count} component${count === 1 ? '' : 's'} using local keyword rules. No AI service is connected.`
    : 'No supported component found. Try: conveyor, workpiece, arm, mobile robot, sensor, table, camera, rack, barrier, SCARA, Cartesian, delta or cobot.';
});

function updateSimulationUI(state, message) {
  $('#simState').textContent = state;
  $('#simulationMessage').textContent = message;
  $('#runBtn').textContent = running ? 'Ⅱ  Pause cycle' : elapsed > 0 && elapsed < 12 ? '▶  Resume cycle' : '▶  Run pick & place';
}
function startSimulation(replay = false) {
  const previousPiece = pickPiece;
  const previousStart = pickStart?.clone();
  if (replay || elapsed >= 12) {
    elapsed = 0;
    pickPiece = selectable.find(record => record.type === 'box');
    if (!pickPiece) {
      updateSimulationUI('ERROR', 'Add a workpiece before running pick & place.');
      return;
    }
    if (replay && previousPiece === pickPiece && previousStart) pickPiece.object.position.copy(previousStart);
    pickStart = pickPiece.object.position.clone();
    pickTarget = new THREE.Vector3(-1.25, pickStart.y, -1.1);
  }
  if (!pickPiece) {
    pickPiece = selectable.find(record => record.type === 'box');
    if (!pickPiece) { updateSimulationUI('ERROR', 'Add a workpiece before running pick & place.'); return; }
    pickStart = pickPiece.object.position.clone();
    pickTarget = new THREE.Vector3(-1.25, pickStart.y, -1.1);
  }
  running = true;
  $('#simTimeline').value = String(elapsed);
  updateSimulationUI('RUNNING', 'Robot is executing a visual pick-and-place cycle.');
}
$('#runBtn').addEventListener('click', () => {
  if (running) {
    running = false;
    updateSimulationUI('PAUSED', 'Cycle paused. Resume to continue.');
  } else startSimulation();
});
$('#replayBtn').addEventListener('click', () => startSimulation(true));
$('#stopBtn').addEventListener('click', () => {
  running = false;
  elapsed = 0;
  $('#simTime').textContent = '00:00';
  $('#simTimeline').value = '0';
  applyCycle(0);
  jointValues.forEach((value, i) => { $(`#joint${i}`).value = String(value); $(`#val${i}`).textContent = `${value}°`; });
  updateSimulationUI('IDLE', 'Cycle stopped and robot returned to home position.');
});
$('#simSpeed').addEventListener('input', event => {
  simulationSpeed = Number(event.target.value);
  $('#speedValue').textContent = `${simulationSpeed.toFixed(1)}×`;
});
$('#simTimeline').addEventListener('input', event => {
  running = false;
  if (!pickPiece) {
    pickPiece = selectable.find(record => record.type === 'box');
    if (pickPiece) {
      pickStart = pickPiece.object.position.clone();
      pickTarget = new THREE.Vector3(-1.25, pickStart.y, -1.1);
    }
  }
  elapsed = Number(event.target.value);
  applyCycle(elapsed);
  $('#simTime').textContent = `${String(Math.floor(elapsed / 60)).padStart(2, '0')}:${String(Math.floor(elapsed % 60)).padStart(2, '0')}`;
  updateSimulationUI(elapsed === 0 ? 'IDLE' : 'PAUSED', 'Timeline seek — local visual simulation.');
});
document.querySelectorAll('.tab').forEach(button => button.addEventListener('click', () => {
  document.querySelectorAll('.tab').forEach(tab => tab.classList.toggle('active', tab === button));
  const mode = button.dataset.mode;
  $('#modeLabel').textContent = `${mode.toUpperCase()} MODE`;
  if (mode === 'simulate') startSimulation();
  else if (running) { running = false; updateSimulationUI(mode === 'live' ? 'UNAVAILABLE' : 'PAUSED', mode === 'live' ? 'Hardware connection is unavailable; this is a local visual simulation.' : 'Simulation paused.'); }
  if (mode === 'replay') startSimulation(true);
  if (mode === 'live') $('#simulationMessage').textContent = 'LIVE hardware connection unavailable. No equipment is connected.';
}));

document.addEventListener('keydown', event => {
  if (event.target.matches('input,textarea,select')) return;
  if (event.key.toLowerCase() === 'q') setTool('select');
  if (event.key.toLowerCase() === 'w') setTool('move');
  if (event.key.toLowerCase() === 'e') setTool('rotate');
  if (event.key.toLowerCase() === 'r') setTool('scale');
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); reportHistoryFailure(undo); }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') { event.preventDefault(); reportHistoryFailure(redo); }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'd') { event.preventDefault(); duplicateSelection(); }
  if (event.key === 'Delete' || event.key === 'Backspace') deleteSelection();
  if (event.key === 'Escape') setSelection([]);
});

function applyCycle(t) {
  const poses = [
    [0, [...initialJointValues]],
    [2, [0, -35, 48, 0, 8, 0]],
    [4, [15, -28, 55, 0, 12, 0]],
    [6, [-22, -32, 52, 0, 10, 0]],
    [8, [-22, -18, 38, 0, 15, 0]],
    [10, [...initialJointValues]],
    [12, [...initialJointValues]]
  ];
  let segment = 0;
  while (segment < poses.length - 2 && t > poses[segment + 1][0]) segment++;
  const [startTime, startPose] = poses[segment];
  const [endTime, endPose] = poses[segment + 1];
  const blend = THREE.MathUtils.smoothstep((t - startTime) / (endTime - startTime), 0, 1);
  jointValues.forEach((_, i) => { jointValues[i] = THREE.MathUtils.lerp(startPose[i], endPose[i], blend); });
  applyJoints();
  jointValues.forEach((value, i) => {
    $(`#joint${i}`).value = String(Math.round(value));
    $(`#val${i}`).textContent = `${Math.round(value)}°`;
  });
  const grip = t >= 3.5 && t <= 8.7 ? 1 : 0;
  armGroup.userData.jaws.forEach((jaw, i) => {
    jaw.position.x = (i === 0 ? -1 : 1) * THREE.MathUtils.lerp(0.14, 0.045, grip);
  });
  if (pickPiece && pickStart && pickTarget) {
    if (t < 3) pickPiece.object.position.copy(pickStart);
    else if (t < 4) {
      const lift = THREE.MathUtils.smoothstep((t - 3) / 1, 0, 1);
      pickPiece.object.position.copy(pickStart).add(new THREE.Vector3(0, lift * 0.55, 0));
    } else if (t < 8) {
      const move = THREE.MathUtils.smoothstep((t - 4) / 4, 0, 1);
      pickPiece.object.position.copy(pickStart).lerp(pickTarget, move).add(new THREE.Vector3(0, 0.55, 0));
    } else {
      const release = THREE.MathUtils.smoothstep((t - 8) / 0.7, 0, 1);
      pickPiece.object.position.copy(pickTarget).add(new THREE.Vector3(0, (1 - release) * 0.55, 0));
    }
  }
}

let autosaveAt = 0;
const clock = new THREE.Clock();
function animate() {
  requestAnimationFrame(animate);
  const dt = clock.getDelta();
  if (running) {
    elapsed += dt * simulationSpeed;
    const t = Math.min(elapsed, 12);
    applyCycle(t);
    $('#simTimeline').value = String(t);
    $('#simTime').textContent = `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    if (t >= 12) {
      running = false;
      elapsed = 12;
      updateSimulationUI('COMPLETE', 'Pick-and-place cycle completed. Replay to run it again.');
    }
  }
  selectionHelpers.forEach(helper => helper.update());
  if (dirty && performance.now() - autosaveAt > 15000) {
    autosaveAt = performance.now();
    try { saveProject(true); } catch { /* The visible status already reports storage errors. */ }
  }
  renderer.render(scene, camera);
}

function resize() {
  const width = Math.max(1, viewport.clientWidth);
  const height = Math.max(1, viewport.clientHeight);
  renderer.setSize(width, height);
  if (orthographic) {
    const viewHeight = 16;
    camera.left = -viewHeight * width / height / 2;
    camera.right = viewHeight * width / height / 2;
    camera.top = viewHeight / 2;
    camera.bottom = -viewHeight / 2;
  } else {
    camera.aspect = width / height;
  }
  camera.updateProjectionMatrix();
  updateCamera();
}
new ResizeObserver(resize).observe(viewport);
resize();
renderTree();
pushHistory();
animate();
