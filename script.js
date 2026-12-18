// --- GAME & MULTIPLAYER STATE ---
const state = {
  started: false,
  paused: false,
  driving: false,
  cash: 50,
  vanSupplies: 4,
  carryingKit: false,
  pcBroken: false,
  tool: 'screwdriver',
  owned: { screwdriver: true, pliers: false, impact: false, tester: false },
  playerConfig: { name: 'Tyler', hat: '#ffca28', shirt: '#1e88e5', skin: '#e0ac69', stache: 'stache' },
  activeJob: null,
  currentWiringBox: null,
  selectedWire: null,
  peerId: null,
  targetJoinId: ''
};

let THREE = null;
let scene, camera, renderer, previewAvatar, viewModel, van, pcScreen, pcTower, screenMat, clientNPC;
const houses = [];
const colliders = []; // Solid AABB wall boxes { minX, maxX, minZ, maxZ }
const remotePlayers = new Map(); // peerId -> { group, targetPos, targetYaw, cfg }
let peer = null;
const connections = [];

// --- 16 UNIQUE RAGEBAIT HOMEOWNER QUESTIONS (1-IN-15 CHANCE) ---
const ragebaitQuestions = [
  { q: "My cousin watched a 30-second video and said copper wire is a scam by Big Electric. Can't you just use Reynolds Wrap?", a: ["Sir, aluminum foil will turn your drywall into a campfire.", "I charge $185/hr to argue with TikTok. Step back.", "Only if your insurance covers arson."] },
  { q: "Why are you turning the breaker off? Can't you just move your hands super fast so the electricity doesn't catch you?", a: ["Electricity travels near the speed of light, Dale.", "Please take four steps back, you're breathing on my neck.", "You're welcome to hold the bare copper wire first."] },
  { q: "Is that a Red Brand screwdriver? My neighbor uses Yellow Brand and said Red Brand voids my roof warranty.", a: ["Your neighbor has no idea how electricity works.", "It's a flathead screwdriver. It turns screws.", "Keep hovering and I'm adding a backseat-driver surcharge."] },
  { q: "Do you think if I plug a power strip into itself it gives me infinite free electricity?", a: ["No. Please never try that.", "Congratulations, you broke thermodynamics. Now step back.", "I'm not legally allowed to answer that without laughing."] },
  { q: "I already tried fixing this outlet with a butter knife and electrical tape. Why didn't that pass inspection?", a: ["Because a butter knife is not a UL-listed busbar.", "I'm amazed you're still standing here asking me that.", "Let's just focus on keeping your house from exploding."] },
  { q: "Why do outlets need three prongs? Two worked fine in 1954 and nobody died.", a: ["Plenty of people got shocked in 1954, actually.", "The third prong grounds your toaster so it doesn't bite you.", "Would you like me to remove your seatbelts too?"] },
  { q: "Are you sure the white wire doesn't go on the gold screw? White and gold look way nicer together.", a: ["Electrical code doesn't care about interior design.", "White on brass creates a reverse-polarity hazard.", "Please let the licensed guy pick the colors."] },
  { q: "You've been kneeling there for forty seconds. Are you milking the clock?", a: ["I'm stripping 12-gauge Romex without nicking the copper.", "Every time you talk to me, I lose count of my turns.", "I'm charging flat-rate, not hourly, so relax."] },
  { q: "Can you wire my hot tub into this bedroom light switch? Seems way easier than running a new line.", a: ["A hot tub pulls 50 amps; this switch handles 15.", "That's a great way to melt your bedroom wall.", "No. Absolutely not."] },
  { q: "My uncle said ground wires are optional if your house sits on dry dirt.", a: ["Tell your uncle to stay away from breaker panels.", "Dirt is literally what we ground the entire system into.", "I'm pretending I didn't hear that."] },
  { q: "Why don't they just make electricity wireless like Wi-Fi so I don't have to pay you?", a: ["Tesla tried that over a century ago. It didn't pan out.", "Because 240 volts flying through the air would fry your cat.", "Sign the work order and I'll be out of your hair."] },
  { q: "If a breaker keeps tripping, can't we just tape the handle so it stays ON?", a: ["Breakers are built internally to trip even if taped.", "Taping a breaker defeats the only thing stopping a fire.", "Please never touch your panel again."] }
];

// --- UI BINDINGS (ATTACH IMMEDIATELY) ---
['hat-color', 'shirt-color', 'skin-color', 'char-stache'].forEach(id => {
  document.getElementById(id).addEventListener('input', () => {
    state.playerConfig.hat = document.getElementById('hat-color').value;
    state.playerConfig.shirt = document.getElementById('shirt-color').value;
    state.playerConfig.skin = document.getElementById('skin-color').value;
    state.playerConfig.stache = document.getElementById('char-stache').value;
    if (THREE && previewAvatar) buildCharacterWithFace(previewAvatar, state.playerConfig, false);
  });
});

document.getElementById('join-btn').addEventListener('click', () => {
  const code = document.getElementById('join-code-input').value.trim();
  if (!code) return;
  state.targetJoinId = code;
  document.getElementById('mp-lobby-status').textContent = `Will join room: ${code}`;
  document.getElementById('start-btn').textContent = 'Clock In & Join Crew';
});

document.getElementById('copy-id-btn').addEventListener('click', () => {
  if (!state.peerId) return;
  navigator.clipboard?.writeText(state.peerId);
  document.getElementById('copy-id-btn').textContent = 'Copied Room ID!';
  setTimeout(() => {
    document.getElementById('copy-id-btn').textContent = `Room ID: ${state.peerId}`;
  }, 1800);
});

document.getElementById('start-btn').addEventListener('click', () => {
  state.playerConfig.name = document.getElementById('char-name').value.trim() || 'Tyler';
  document.getElementById('hud-player-name').textContent = state.playerConfig.name;
  document.getElementById('creator-screen').classList.add('hidden');
  document.getElementById('hud').classList.remove('hidden');
  state.started = true;

  if (THREE && scene && previewAvatar) {
    scene.remove(previewAvatar);
    updateViewModel();
  }
  initPeerJS();
  if (renderer?.domElement?.requestPointerLock) {
    try { renderer.domElement.requestPointerLock(); } catch (e) {}
  }
});
// --- PEERJS MULTIPLAYER NETCODE ---
async function initPeerJS() {
  const peerUrl = ['https://', 'esm.sh/', 'peerjs@1.5.4'].join('');
  try {
    const mod = await import(peerUrl);
    const PeerClass = mod.Peer || mod.default;
    peer = new PeerClass();

    peer.on('open', id => {
      state.peerId = id;
      document.getElementById('copy-id-btn').textContent = `Room ID: ${id}`;
      if (state.targetJoinId) {
        const conn = peer.connect(state.targetJoinId);
        setupPeerConnection(conn);
      }
    });

    peer.on('connection', conn => setupPeerConnection(conn));
  } catch (err) {
    document.getElementById('copy-id-btn').textContent = 'Offline Solo Mode';
  }
}

function setupPeerConnection(conn) {
  connections.push(conn);
  conn.on('open', () => {
    conn.send({ type: 'hello', id: state.peerId, cfg: state.playerConfig });
  });
  conn.on('data', data => {
    if (!THREE || !scene) return;
    if (data.type === 'hello' || data.type === 'move') {
      let rp = remotePlayers.get(data.id);
      if (!rp) {
        const grp = new THREE.Group();
        buildCharacterWithFace(grp, data.cfg || state.playerConfig, false);
        scene.add(grp);
        rp = { group: grp, targetPos: new THREE.Vector3(0, 0, 2), targetYaw: 0 };
        remotePlayers.set(data.id, rp);
      }
      if (data.pos) rp.targetPos.set(data.pos.x, data.pos.y, data.pos.z);
      if (typeof data.yaw === 'number') rp.targetYaw = data.yaw;
      if (data.vanPos && van && !state.driving) {
        van.position.set(data.vanPos.x, 0, data.vanPos.z);
        van.rotation.y = data.vanYaw || 0;
      }
    } else if (data.type === 'job_done') {
      state.cash += data.pay;
      updateHUD();
      setObjective(`Co-op teammate finished ${data.address}! +$${data.pay}`);
    }
  });
}

function broadcastNet(payload) {
  for (const c of connections) {
    if (c.open) c.send(payload);
  }
}

// --- ASYNC THREE.JS ENGINE LOADER ---
async function initEngine() {
  const urls = [
    ['https://', 'cdn.jsdelivr.net/', 'npm/', 'three@0.170.0/', 'build/', 'three.module.js'].join(''),
    ['https://', 'https://unpkg.com', 'three@0.170.0/', 'build/', 'three.module.js'].join('')
  ];
  for (const url of urls) {
    try {
      THREE = await import(url);
      break;
    } catch (e) {}
  }
  if (!THREE) return;
  setupWorld();
}

function createTex(type) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const ctx = c.getContext('2d');

  if (type === 'asphalt') {
    ctx.fillStyle = '#23272e';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 16000; i++) {
      const v = 28 + Math.random() * 24;
      ctx.fillStyle = `rgb(${v},${v},${v + 3})`;
      ctx.fillRect(Math.random() * 512, Math.random() * 512, 3, 3);
    }
    ctx.fillStyle = '#facc15';
    ctx.fillRect(248, 0, 14, 180);
    ctx.fillRect(248, 280, 14, 180);
  } else if (type === 'grass') {
    ctx.fillStyle = '#2f522d';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 14000; i++) {
      ctx.fillStyle = Math.random() > 0.5 ? '#3a6337' : '#254223';
      ctx.fillRect(Math.random() * 512, Math.random() * 512, 4, 4);
    }
  } else if (type === 'wall') {
    ctx.fillStyle = '#e5e0d5';
    ctx.fillRect(0, 0, 512, 512);
  } else if (type === 'wood') {
    ctx.fillStyle = '#785338';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 90; i++) {
      ctx.fillStyle = i % 2 ? 'rgba(30,15,5,0.2)' : 'rgba(160,115,80,0.14)';
      ctx.fillRect(0, Math.random() * 512, 512, 3 + Math.random() * 5);
    }
  } else if (type === 'brick') {
    ctx.fillStyle = '#8a3319';
    ctx.fillRect(0, 0, 512, 512);
    ctx.fillStyle = '#cbd5e1';
    for (let y = 0; y < 512; y += 32) {
      ctx.fillRect(0, y, 512, 3);
      const off = (y / 32) % 2 ? 32 : 0;
      for (let x = off; x < 512; x += 64) ctx.fillRect(x, y, 3, 32);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}
function buildCharacterWithFace(group, cfg, isClient = false) {
  group.clear();
  const skinM = new THREE.MeshStandardMaterial({ color: cfg.skin });
  const shirtM = new THREE.MeshStandardMaterial({ color: cfg.shirt });
  const pantsM = new THREE.MeshStandardMaterial({ color: 0x1e293b });

  const legs = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.82, 0.24), pantsM);
  legs.position.y = 0.41;
  group.add(legs);

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.74, 0.28), shirtM);
  torso.position.y = 1.19;
  group.add(torso);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.38, 0.36), skinM);
  head.position.y = 1.78;
  group.add(head);

  const whiteM = new THREE.MeshStandardMaterial({ color: 0xffffff });
  const pupilM = new THREE.MeshStandardMaterial({ color: 0x111111 });
  const hairM = new THREE.MeshStandardMaterial({ color: 0x2b1b12 });

  [-0.08, 0.08].forEach(ex => {
    const eye = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 0.02), whiteM);
    eye.position.set(ex, 1.82, 0.185);
    group.add(eye);

    const pupil = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.025), pupilM);
    pupil.position.set(ex, 1.82, 0.19);
    group.add(pupil);

    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.02, 0.025), hairM);
    brow.position.set(ex, 1.86, 0.19);
    group.add(brow);
  });

  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.07, 0.06), skinM);
  nose.position.set(0, 1.77, 0.20);
  group.add(nose);

  const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.025, 0.02), new THREE.MeshStandardMaterial({ color: 0x991b1b }));
  mouth.position.set(0, 1.68, 0.185);
  group.add(mouth);

  if (!isClient) {
    const hatM = new THREE.MeshStandardMaterial({ color: cfg.hat, roughness: 0.25 });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.23, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2), hatM);
    dome.position.y = 1.95;
    group.add(dome);
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.03, 16), hatM);
    brim.position.y = 1.95;
    group.add(brim);

    if (cfg.stache === 'stache' || cfg.stache === 'beard') {
      const stache = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.045, 0.04), hairM);
      stache.position.set(0, 1.72, 0.195);
      group.add(stache);
    }
    if (cfg.stache === 'beard') {
      const beard = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.12), hairM);
      beard.position.set(0, 1.65, 0.14);
      group.add(beard);
    }
  } else {
    const hair = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.09, 0.38), hairM);
    hair.position.y = 1.98;
    group.add(hair);
  }
}

function updateViewModel() {
  if (!viewModel) return;
  viewModel.clear();
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.11, 0.45), new THREE.MeshStandardMaterial({ color: state.playerConfig.shirt }));
  arm.position.set(0, -0.05, 0.15);
  viewModel.add(arm);

  const redM = new THREE.MeshStandardMaterial({ color: 0xd32f2f, roughness: 0.35 });
  const darkM = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.8 });
  const chromeM = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.9, roughness: 0.15 });

  if (state.tool === 'impact') {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.08, 0.18), redM);
    body.position.set(0, 0.04, -0.16);
    viewModel.add(body);
    const batt = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, 0.11), darkM);
    batt.position.set(0, -0.07, -0.13);
    viewModel.add(batt);
  } else {
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.022, 0.16, 12), redM);
    handle.rotation.x = Math.PI / 2;
    handle.position.set(0, 0.01, -0.14);
    viewModel.add(handle);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.18, 8), chromeM);
    shaft.rotation.x = Math.PI / 2;
    shaft.position.set(0, 0.01, -0.30);
    viewModel.add(shaft);
  }
}

function buildDetailedVan() {
  van = new THREE.Group();
  van.position.set(11.5, 0, 2);
  scene.add(van);

  const whiteM = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.25 });
  const redM = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.3 });
  const glassM = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.1, metalness: 0.8 });
  const tireM = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.85 });
  const rimM = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.8 });

  // Main Cargo Box + Sloped Cab Hood
  const cargo = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.95, 3.6), whiteM);
  cargo.position.set(0, 1.38, 0.6);
  cargo.castShadow = true;
  van.add(cargo);

  const cab = new THREE.Mesh(new THREE.BoxGeometry(2.26, 1.65, 1.3), whiteM);
  cab.position.set(0, 1.23, -1.8);
  cab.castShadow = true;
  van.add(cab);

  const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.34, 0.32, 4.92), redM);
  stripe.position.set(0, 1.15, -0.02);
  van.add(stripe);

  // Windshield, Headlights, Roof Ladder & Rear Doors
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.72, 0.08), glassM);
  windshield.position.set(0, 1.65, -2.44);
  windshield.rotation.x = -0.22;
  van.add(windshield);

  const ladder = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.08, 3.2), rimM);
  ladder.position.set(-0.55, 2.4, 0.6);
  van.add(ladder);

  const rearDoors = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.55, 0.08), rimM);
  rearDoors.position.set(0, 1.35, 2.41);
  van.add(rearDoors);

  [-0.8, 0.8].forEach(hx => {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.18, 0.08), new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xfacc15, emissiveIntensity: 0.8 }));
    hl.position.set(hx, 0.85, -2.45);
    van.add(hl);
  });

  // 4 Wheels with Rims
  const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.3, 18);
  const rimGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.32, 12);
  [[-1.12, -1.55], [1.12, -1.55], [-1.12, 1.55], [1.12, 1.55]].forEach(([wx, wz]) => {
    const tire = new THREE.Mesh(wheelGeo, tireM);
    tire.rotation.z = Math.PI / 2;
    tire.position.set(wx, 0.42, wz);
    van.add(tire);
    const rim = new THREE.Mesh(rimGeo, rimM);
    rim.rotation.z = Math.PI / 2;
    rim.position.set(wx, 0.42, wz);
    van.add(rim);
  });
}
const houseConfigs = [
  { id: 0, address: "104 Maple St", x: 0, z: -32, pay: 85, desc: "Living Room Outlet & Hall Switch" },
  { id: 1, address: "218 Oak Ave", x: 0, z: -64, pay: 115, desc: "Den Receptacle & Lamp Switch" }
];

function addSolidWall(parent, w, h, d, x, y, z, mat) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);

  // Register world-space AABB collider
  const wp = new THREE.Vector3();
  m.getWorldPosition(wp);
  colliders.push({
    minX: wp.x - w / 2 - 0.35,
    maxX: wp.x + w / 2 + 0.35,
    minZ: wp.z - d / 2 - 0.35,
    maxZ: wp.z + d / 2 + 0.35
  });
}

function resolveCollisions(pos, radius = 0.4) {
  for (const c of colliders) {
    const minX = c.minX - radius, maxX = c.maxX + radius;
    const minZ = c.minZ - radius, maxZ = c.maxZ + radius;
    if (pos.x > minX && pos.x < maxX && pos.z > minZ && pos.z < maxZ) {
      const penL = pos.x - minX, penR = maxX - pos.x;
      const penT = pos.z - minZ, penB = maxZ - pos.z;
      const m = Math.min(penL, penR, penT, penB);
      if (m === penL) pos.x = minX;
      else if (m === penR) pos.x = maxX;
      else if (m === penT) pos.z = minZ;
      else pos.z = maxZ;
    }
  }
}

function setupWorld() {
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x7dd3fc);
  scene.fog = new THREE.Fog(0x7dd3fc, 45, 145);

  camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.1, 160);
  camera.position.set(0, 1.7, 2);

  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  document.getElementById('canvas-container').appendChild(renderer.domElement);

  renderer.domElement.addEventListener('click', () => {
    if (state.started && !state.paused) renderer.domElement.requestPointerLock();
  });

  scene.add(new THREE.AmbientLight(0xffffff, 0.7));
  const sun = new THREE.DirectionalLight(0xfffbeb, 1.3);
  sun.position.set(25, 45, 20);
  sun.castShadow = true;
  scene.add(sun);

  const grassTex = createTex('grass'); grassTex.repeat.set(24, 24);
  const roadTex = createTex('asphalt'); roadTex.repeat.set(1, 24);
  const wallMat = new THREE.MeshStandardMaterial({ map: createTex('wall'), roughness: 0.85 });
  const woodMat = new THREE.MeshStandardMaterial({ map: createTex('wood'), roughness: 0.7 });
  const brickMat = new THREE.MeshStandardMaterial({ map: createTex('brick'), roughness: 0.8 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.9 });

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(180, 180), new THREE.MeshStandardMaterial({ map: grassTex }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  const road = new THREE.Mesh(new THREE.PlaneGeometry(10, 160), new THREE.MeshStandardMaterial({ map: roadTex }));
  road.rotation.x = -Math.PI / 2;
  road.position.set(14, 0.02, -30);
  scene.add(road);

  // HQ Building with Roof & Solid Walls
  const hqFloor = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), woodMat);
  hqFloor.rotation.x = -Math.PI / 2;
  hqFloor.position.y = 0.03;
  scene.add(hqFloor);

  const hqRoof = new THREE.Mesh(new THREE.BoxGeometry(10.6, 0.35, 10.6), roofMat);
  hqRoof.position.set(0, 3.75, 0);
  scene.add(hqRoof);

  addSolidWall(scene, 10, 3.6, 0.3, 0, 1.8, -5, wallMat);
  addSolidWall(scene, 10, 3.6, 0.3, 0, 1.8, 5, wallMat);
  addSolidWall(scene, 0.3, 3.6, 10, -5, 1.8, 0, wallMat);
  addSolidWall(scene, 0.3, 3.6, 3.4, 5, 1.8, -3.3, wallMat);
  addSolidWall(scene, 0.3, 3.6, 3.4, 5, 1.8, 3.3, wallMat);

  // HQ Desk & Computer
  const desk = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.8, 1.0), woodMat);
  desk.position.set(-2.5, 0.4, -3.5);
  scene.add(desk);

  const beigeMat = new THREE.MeshStandardMaterial({ color: 0xd6d3c9, roughness: 0.6 });
  pcTower = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.55, 0.55), beigeMat);
  pcTower.position.set(-3.1, 1.08, -3.5);
  scene.add(pcTower);

  const monitor = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.48, 0.45), beigeMat);
  monitor.position.set(-2.3, 1.05, -3.5);
  scene.add(monitor);

  screenMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x16a34a, emissiveIntensity: 0.7 });
  pcScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.36), screenMat);
  pcScreen.position.set(-2.3, 1.06, -3.27);
  scene.add(pcScreen);

  // Red Tool Shack Storefront
  addSolidWall(scene, 8, 4.2, 8, 26, 2.1, -22, new THREE.MeshStandardMaterial({ color: 0xb91c1c }));
  const awning = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.4, 1.6), new THREE.MeshStandardMaterial({ color: 0xfacc15 }));
  awning.position.set(22, 3.1, -22);
  scene.add(awning);

  buildDetailedVan();
  buildHousesAndProps(woodMat, brickMat, roofMat);
}
function buildHousesAndProps(woodMat, brickMat, roofMat) {
  // Streetlamps & Trees along road
  const poleM = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.8 });
  const trunkM = new THREE.MeshStandardMaterial({ color: 0x5c4033 });
  const leafM = new THREE.MeshStandardMaterial({ color: 0x15803d });

  [-15, -45, -75].forEach(z => {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 5.5), poleM);
    pole.position.set(19.5, 2.75, z);
    scene.add(pole);

    const treeTrunk = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.35, 2.4), trunkM);
    treeTrunk.position.set(-9, 1.2, z - 6);
    scene.add(treeTrunk);
    const foliage = new THREE.Mesh(new THREE.ConeGeometry(2.2, 4.2, 8), leafM);
    foliage.position.set(-9, 4.0, z - 6);
    scene.add(foliage);
  });

  houseConfigs.forEach(cfg => {
    const group = new THREE.Group();
    group.position.set(cfg.x, 0, cfg.z);
    scene.add(group);

    const fl = new THREE.Mesh(new THREE.PlaneGeometry(11, 11), woodMat);
    fl.rotation.x = -Math.PI / 2;
    fl.position.y = 0.03;
    group.add(fl);

    // Pitched Roof
    const roof = new THREE.Mesh(new THREE.ConeGeometry(8.2, 2.6, 4), roofMat);
    roof.position.set(0, 4.9, 0);
    roof.rotation.y = Math.PI / 4;
    group.add(roof);

    addSolidWall(group, 11, 3.6, 0.3, 0, 1.8, -5.5, brickMat);
    addSolidWall(group, 11, 3.6, 0.3, 0, 1.8, 5.5, brickMat);
    addSolidWall(group, 0.3, 3.6, 11, -5.5, 1.8, 0, brickMat);
    addSolidWall(group, 0.3, 3.6, 3.8, 5.5, 1.8, -3.6, brickMat);
    addSolidWall(group, 0.3, 3.6, 3.8, 5.5, 1.8, 3.6, brickMat);

    // Interior Furniture
    const rug = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 3.2), new THREE.MeshStandardMaterial({ color: 0x7f1d1d }));
    rug.rotation.x = -Math.PI / 2;
    rug.position.set(-1.5, 0.04, 0.5);
    group.add(rug);

    const couch = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.85, 2.8), new THREE.MeshStandardMaterial({ color: 0x334155 }));
    couch.position.set(-3.8, 0.42, 0.5);
    group.add(couch);

    const table = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.45, 1.6), woodMat);
    table.position.set(-1.8, 0.22, 0.5);
    group.add(table);

    const breakerMesh = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.9, 0.15), new THREE.MeshStandardMaterial({ color: 0xef4444 }));
    breakerMesh.position.set(-2.5, 1.5, -5.28);
    group.add(breakerMesh);

    const outletBox = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.34, 0.1), new THREE.MeshStandardMaterial({ color: 0xfacc15 }));
    outletBox.position.set(0.5, 0.75, -5.3);
    group.add(outletBox);

    const switchBox = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.34, 0.1), new THREE.MeshStandardMaterial({ color: 0x38bdf8 }));
    switchBox.position.set(4.2, 1.35, -2.2);
    switchBox.rotation.y = -Math.PI / 2;
    group.add(switchBox);

    houses.push({
      ...cfg, group, breakerMesh, powerOn: true,
      boxes: [
        { id: 'outlet', label: '120V Duplex Outlet', mesh: outletBox, wired: { hot: false, neutral: false, ground: false }, done: false },
        { id: 'switch', label: 'Single-Pole Light Switch', mesh: switchBox, wired: { hot: false, neutral: false, ground: false }, done: false }
      ]
    });
  });

  previewAvatar = new THREE.Group();
  previewAvatar.position.set(2.2, 0.2, -1.2);
  scene.add(previewAvatar);
  buildCharacterWithFace(previewAvatar, state.playerConfig, false);

  viewModel = new THREE.Group();
  viewModel.position.set(0.32, -0.28, -0.55);
  camera.add(viewModel);
  scene.add(camera);
  if (state.started) {
    scene.remove(previewAvatar);
    updateViewModel();
  }

  clientNPC = new THREE.Group();
  buildCharacterWithFace(clientNPC, { skin: '#f1c27d', shirt: '#78350f' }, true);
  clientNPC.visible = false;
  scene.add(clientNPC);

  animate();
}

const keys = {};
let yaw = 0, pitch = 0, vanHeading = 0, vanSpeed = 0;

window.addEventListener('keydown', e => {
  keys[e.code] = true;
  if (state.started && e.code === 'KeyE' && !state.paused) handleInteract();
});
window.addEventListener('keyup', e => keys[e.code] = false);

document.addEventListener('mousemove', e => {
  if (renderer && document.pointerLockElement === renderer.domElement && !state.paused && !state.driving) {
    yaw -= e.movementX * 0.0022;
    pitch = Math.max(-1.3, Math.min(1.3, pitch - e.movementY * 0.0022));
    camera.rotation.order = 'YXZ';
    camera.rotation.y = yaw;
    camera.rotation.x = pitch;
  }
});
function getNearbyTarget() {
  if (!camera || !van) return null;
  if (state.driving) return { type: 'exit_van', label: 'Press [E] to Park & Exit Van' };

  const p = camera.position;
  if (p.distanceTo(pcScreen.position) < 2.4 || p.distanceTo(pcTower.position) < 2.4) {
    return {
      type: 'pc',
      label: state.pcBroken ? 'Press [E] to Smack & Reboot Crashed PC' : 'Press [E] to Use Dispatch Computer'
    };
  }

  const rearWorld = van.localToWorld(new THREE.Vector3(0, 1.2, 2.7));
  if (p.distanceTo(rearWorld) < 2.4) {
    return {
      type: 'cargo',
      label: state.carryingKit ? 'Already Carrying Supply Kit' : `Press [E] to Grab Kit (${state.vanSupplies} left)`
    };
  }

  if (p.distanceTo(van.position) < 3.4) {
    return { type: 'drive_van', label: 'Press [E] to Drive BS Electric Van' };
  }

  if (p.distanceTo(new THREE.Vector3(21, 1.7, -22)) < 3.6) {
    return { type: 'shop', label: 'Press [E] to Enter Red Tool Shack' };
  }

  if (state.activeJob) {
    const h = houses[state.activeJob.id];
    const bWorld = new THREE.Vector3();
    h.breakerMesh.getWorldPosition(bWorld);
    if (p.distanceTo(bWorld) < 2.4) {
      return { type: 'breaker', label: `Press [E] to Flip Breaker (${h.powerOn ? 'CURRENTLY ON' : 'OFF'})` };
    }
    for (const box of h.boxes) {
      const boxPos = new THREE.Vector3();
      box.mesh.getWorldPosition(boxPos);
      if (p.distanceTo(boxPos) < 2.3 && !box.done) {
        return {
          type: 'box',
          house: h,
          box,
          label: state.carryingKit ? `Press [E] to Wire ${box.label}` : 'Need Supply Kit from Van Rear!'
        };
      }
    }
  }
  return null;
}

function handleInteract() {
  const target = getNearbyTarget();
  if (!target) return;

  if (target.type === 'exit_van') {
    state.driving = false;
    viewModel.visible = true;
    camera.position.set(van.position.x - 2.3, 1.7, van.position.z);
    document.getElementById('hud-mode').textContent = 'ON FOOT';
  } else if (target.type === 'pc') {
    if (state.pcBroken) {
      state.pcBroken = false;
      screenMat.color.setHex(0x22c55e);
      screenMat.emissive.setHex(0x16a34a);
      setObjective('PC Rebooted! Press [E] on Monitor to Dispatch Job.');
      return;
    }
    if (Math.random() < 0.35) {
      state.pcBroken = true;
      screenMat.color.setHex(0x1d4ed8);
      screenMat.emissive.setHex(0x1e40af);
      setObjective('OLD PC CRASHED! Press [E] on the PC Tower to Reboot it!');
      return;
    }
    openDispatchPC();
  } else if (target.type === 'cargo') {
    if (!state.carryingKit && state.vanSupplies > 0) {
      state.vanSupplies--;
      state.carryingKit = true;
      updateHUD();
    }
  } else if (target.type === 'drive_van') {
    state.driving = true;
    viewModel.visible = false;
    document.getElementById('hud-mode').textContent = 'DRIVING VAN (WASD)';
  } else if (target.type === 'shop') {
    openModal('shop-modal');
    document.getElementById('shop-cash').textContent = `$${state.cash}`;
  } else if (target.type === 'breaker') {
    target.house.powerOn = !target.house.powerOn;
    target.house.breakerMesh.material.color.setHex(target.house.powerOn ? 0xef4444 : 0x22c55e);
  } else if (target.type === 'box' && state.carryingKit) {
    openWiringMiniGame(target.house, target.box);
  }
}

function openDispatchPC() {
  const list = document.getElementById('job-list');
  list.innerHTML = '';
  houseConfigs.forEach(cfg => {
    const div = document.createElement('div');
    div.className = 'job-card';
    div.innerHTML = `<div><strong>${cfg.address}</strong><br><small>${cfg.desc} — Pay: $${cfg.pay}</small></div>`;
    const btn = document.createElement('button');
    btn.textContent = 'Accept';
    btn.onclick = () => {
      state.activeJob = cfg;
      const h = houses[cfg.id];
      h.powerOn = true;
      h.breakerMesh.material.color.setHex(0xef4444);
      h.boxes.forEach(b => { b.done = false; b.wired = { hot: false, neutral: false, ground: false }; });
      clientNPC.visible = true;
      clientNPC.position.set(h.x - 2, 0, h.z);
      closeModal('pc-modal');
      setObjective(`Grab a Kit from Van Rear, then Drive to ${cfg.address}!`);
    };
    div.appendChild(btn);
    list.appendChild(div);
  });
  openModal('pc-modal');
}
function openWiringMiniGame(house, box) {
  state.currentWiringBox = { house, box };
  state.selectedWire = null;
  document.getElementById('wiring-title').textContent = `DIAGNOSTIC // ${box.label.toUpperCase()}`;
  document.getElementById('device-type-label').textContent = box.id.toUpperCase();

  const badge = document.getElementById('power-badge');
  badge.textContent = house.powerOn ? 'CIRCUIT LIVE (120V)' : 'BREAKER OFF (SAFE)';
  badge.className = house.powerOn ? 'power-live' : 'power-off';

  ['hot', 'neutral', 'ground'].forEach(t => {
    document.getElementById(`term-${t}`).classList.toggle('wired', box.wired[t]);
  });
  document.getElementById('wiring-feedback').textContent = 'Click a wire on the left, then its matching screw.';
  openModal('wiring-modal');
}

window.selectWire = function(wireType) {
  state.selectedWire = wireType;
  document.querySelectorAll('.wire-btn').forEach(b => b.classList.toggle('active-wire', b.dataset.wire === wireType));
  document.getElementById('wiring-feedback').textContent = `Selected ${wireType.toUpperCase()} wire. Click matching terminal!`;
};

window.connectTerminal = function(termType) {
  if (!state.selectedWire || !state.currentWiringBox) return;
  const { house, box } = state.currentWiringBox;

  if (house.powerOn && state.selectedWire === 'hot') {
    state.cash = Math.max(0, state.cash - 15);
    updateHUD();
    document.getElementById('wiring-feedback').textContent = 'ZAP! Touched live 120V! -$15 Medical Tape Penalty. Flip the breaker off!';
    return;
  }

  if (state.selectedWire !== termType) {
    document.getElementById('wiring-feedback').textContent = 'Wrong terminal! Match Black->Brass, White->Silver, Copper->Green.';
    return;
  }

  box.wired[termType] = true;
  document.getElementById(`term-${termType}`).classList.add('wired');
  document.getElementById('wiring-feedback').textContent = `Secured ${termType.toUpperCase()} terminal!`;

  if (Math.floor(Math.random() * 15) === 0) {
    closeModal('wiring-modal');
    const qObj = ragebaitQuestions[Math.floor(Math.random() * ragebaitQuestions.length)];
    document.getElementById('client-question').textContent = `"${qObj.q}"`;
    const boxEl = document.getElementById('client-answers');
    boxEl.innerHTML = '';
    qObj.a.forEach(txt => {
      const b = document.createElement('button');
      b.className = 'dialog-option';
      b.textContent = txt;
      b.onclick = () => closeModal('client-modal');
      boxEl.appendChild(b);
    });
    openModal('client-modal');
    return;
  }

  if (box.wired.hot && box.wired.neutral && box.wired.ground) {
    box.done = true;
    box.mesh.material.color.setHex(0x22c55e);
    state.carryingKit = false;
    updateHUD();
    closeModal('wiring-modal');

    if (house.boxes.every(b => b.done)) {
      state.cash += house.pay;
      updateHUD();
      broadcastNet({ type: 'job_done', address: house.address, pay: house.pay });
      document.getElementById('win-summary').textContent = `Finished ${house.address}! Earned $${house.pay}. Return to HQ PC for more jobs.`;
      state.activeJob = null;
      openModal('win-modal');
    } else {
      setObjective('1 Box Wired! Grab another Kit from your Van for the remaining box.');
    }
  }
};

window.buyRestock = function() {
  if (state.cash < 20) return;
  state.cash -= 20;
  state.vanSupplies += 4;
  document.getElementById('shop-cash').textContent = `$${state.cash}`;
  updateHUD();
};

window.buyTool = function(key, cost) {
  if (state.owned[key] || state.cash < cost) return;
  state.cash -= cost;
  state.owned[key] = true;
  state.tool = key;
  updateViewModel();
  document.getElementById(`buy-${key}`).disabled = true;
  document.getElementById(`buy-${key}`).textContent = 'Owned';
  document.getElementById('shop-cash').textContent = `$${state.cash}`;
  updateHUD();
};

window.openModal = id => { state.paused = true; if (document.exitPointerLock) document.exitPointerLock(); document.getElementById(id).classList.remove('hidden'); };
window.closeModal = id => { state.paused = false; document.getElementById(id).classList.add('hidden'); if (renderer) try { renderer.domElement.requestPointerLock(); } catch (e) {} };
function setObjective(t) { document.getElementById('hud-objective').textContent = t; }

function updateHUD() {
  document.getElementById('hud-cash').textContent = `$${state.cash}`;
  document.getElementById('hud-carry').textContent = state.carryingKit ? 'Hands: Outlet/Switch Kit' : 'Hands: Empty';
  document.getElementById('van-stock').textContent = `${state.vanSupplies}x Outlet/Switch Kits`;
  const names = { screwdriver: 'Red Flathead Screwdriver', pliers: 'Red Linesman Pliers', impact: 'Red M18 Impact Driver' };
  document.getElementById('tool-name').textContent = names[state.tool];
}

let lastTime = performance.now(), netTimer = 0;
function animate(now = performance.now()) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.1, (now - lastTime) / 1000);
  lastTime = now;

  if (!state.started && previewAvatar) previewAvatar.rotation.y += dt * 0.8;

  if (state.started && !state.paused && camera && van) {
    if (state.driving) {
      if (keys['KeyW']) vanSpeed = Math.min(18, vanSpeed + 22 * dt);
      else if (keys['KeyS']) vanSpeed = Math.max(-8, vanSpeed - 22 * dt);
      else vanSpeed *= 0.94;
      if (Math.abs(vanSpeed) > 0.2) {
        const dir = vanSpeed > 0 ? 1 : -1;
        if (keys['KeyA']) vanHeading += 2.1 * dt * dir;
        if (keys['KeyD']) vanHeading -= 2.1 * dt * dir;
      }
      van.rotation.y = vanHeading;
      van.position.x -= Math.sin(vanHeading) * vanSpeed * dt;
      van.position.z -= Math.cos(vanHeading) * vanSpeed * dt;
      resolveCollisions(van.position, 1.35);
      camera.position.set(van.position.x + Math.sin(vanHeading) * 7.2, 4.3, van.position.z + Math.cos(vanHeading) * 7.2);
      camera.lookAt(van.position.x, 1.4, van.position.z);
    } else {
      const spd = 4.8 * dt;
      const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
      const rgt = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
      if (keys['KeyW']) camera.position.addScaledVector(fwd, spd);
      if (keys['KeyS']) camera.position.addScaledVector(fwd, -spd);
      if (keys['KeyD']) camera.position.addScaledVector(rgt, spd);
      if (keys['KeyA']) camera.position.addScaledVector(rgt, -spd);
      resolveCollisions(camera.position, 0.45);
    }

    // Dynamic Context Crosshair & Prompt
    const target = getNearbyTarget();
    const promptEl = document.getElementById('prompt-text');
    const chEl = document.getElementById('crosshair');
    if (target) {
      promptEl.textContent = target.label;
      promptEl.classList.remove('hidden');
      chEl.classList.add('active');
    } else {
      promptEl.classList.add('hidden');
      chEl.classList.remove('active');
    }

    if (clientNPC?.visible && state.activeJob) clientNPC.lookAt(camera.position.x, 0, camera.position.z);

    // Sync Multiplayer Position at 20Hz
    netTimer += dt;
    if (netTimer > 0.05 && connections.length > 0) {
      netTimer = 0;
      broadcastNet({
        type: 'move',
        id: state.peerId,
        pos: { x: camera.position.x, y: 0, z: camera.position.z },
        yaw,
        vanPos: state.driving ? { x: van.position.x, z: van.position.z } : null,
        vanYaw: vanHeading
      });
    }
  }

  for (const rp of remotePlayers.values()) {
    rp.group.position.lerp(rp.targetPos, 10 * dt);
    rp.group.rotation.y = rp.targetYaw;
  }

  if (renderer && scene && camera) renderer.render(scene, camera);
}

window.addEventListener('resize', () => {
  if (!camera || !renderer) return;
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

initEngine();
