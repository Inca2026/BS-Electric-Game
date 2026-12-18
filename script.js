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
  peerId: null
};

let THREE = null;
let scene, camera, renderer, previewAvatar, viewModel, van, pcScreen, pcTower, screenMat, clientNPC;
let vanWheels = [], brakeLightMat = null;
const houses = [];
const doors = []; // Hinged interactive doors { pivot, open, collider }
const colliders = [];
const remotePlayers = new Map();
let peer = null;
const connections = new Map(); // peerId -> DataConnection

// --- 12 UNIQUE RAGEBAIT HOMEOWNER QUESTIONS (1-IN-15 CHANCE) ---
const ragebaitQuestions = [
  { q: "My cousin watched a 30-second video and said copper wire is a scam by Big Electric. Can't you just use Reynolds Wrap?", a: ["Sir, aluminum foil will turn your drywall into a campfire.", "I charge $185/hr to argue with TikTok. Step back.", "Only if your insurance covers arson."] },
  { q: "Why are you turning the breaker off? Can't you just move your hands super fast so the electricity doesn't catch you?", a: ["Electricity travels near the speed of light, Dale.", "Please take four steps back, you're breathing on my neck.", "You're welcome to hold the bare copper wire first."] },
  { q: "Is that a Red Brand screwdriver? My neighbor uses Yellow Brand and said Red Brand voids my roof warranty.", a: ["Your neighbor has no idea how electricity works.", "It's a flathead screwdriver. It turns screws.", "Keep hovering and I'm adding a backseat-driver surcharge."] },
  { q: "Do you think if I plug a power strip into itself it gives me infinite free electricity?", a: ["No. Please never try that.", "Congratulations, you broke thermodynamics. Now step back.", "I'm not legally allowed to answer that without laughing."] },
  { q: "I already tried fixing this outlet with a butter knife and electrical tape. Why didn't that pass inspection?", a: ["Because a butter knife is not a UL-listed busbar.", "I'm amazed you're still standing here asking me that.", "Let's just focus on keeping your house from exploding."] },
  { q: "Why do outlets need three prongs? Two worked fine in 1954 and nobody died.", a: ["Plenty of people got shocked in 1954, actually.", "The third prong grounds your toaster so it doesn't bite you.", "Would you like me to remove your seatbelts too?"] },
  { q: "Are you sure the white wire doesn't go on the gold screw? White and gold look way nicer together.", a: ["Electrical code doesn't care about interior design.", "White on brass creates a reverse-polarity hazard.", "Please let the licensed guy pick the colors."] },
  { q: "Can you wire my hot tub into this bedroom light switch? Seems way easier than running a new line.", a: ["A hot tub pulls 50 amps; this switch handles 15.", "That's a great way to melt your bedroom wall.", "No. Absolutely not."] }
];

// --- BULLETPROOF PEERJS INITIALIZATION (RUNS IMMEDIATELY ON LOAD) ---
async function initPeerJS() {
  const peerUrl = ['https://', 'esm.sh/', 'peerjs@1.5.4'].join('');
  try {
    const mod = await import(peerUrl);
    const PeerClass = mod.Peer || mod.default;
    const roomSlug = 'bse-' + Math.random().toString(36).substring(2, 7);

    peer = new PeerClass(roomSlug, {
      config: {
        iceServers: [
          { urls: 'stun:https://google.com' },
          { urls: 'stun:https://google.com' }
        ]
      }
    });

    peer.on('open', id => {
      state.peerId = id;
      document.getElementById('my-peer-id').value = id;
      const badge = document.getElementById('peer-badge');
      badge.textContent = 'ONLINE';
      badge.className = 'peer-ready';
      updateCrewCount();
    });

    peer.on('connection', conn => bindPeerConnection(conn));
    peer.on('error', err => {
      document.getElementById('mp-lobby-status').textContent = `Network note: ${err.type}`;
    });
  } catch (err) {
    document.getElementById('peer-badge').textContent = 'SOLO MODE';
  }
}

function bindPeerConnection(conn) {
  conn.on('open', () => {
    connections.set(conn.peer, conn);
    updateCrewCount();
    conn.send({ type: 'hello', id: state.peerId, cfg: state.playerConfig });
  });

  conn.on('close', () => {
    connections.delete(conn.peer);
    const rp = remotePlayers.get(conn.peer);
    if (rp && scene) scene.remove(rp.group);
    remotePlayers.delete(conn.peer);
    updateCrewCount();
  });

  conn.on('data', data => {
    if (data.type === 'hello' || data.type === 'move') {
      if (!THREE || !scene) return;
      let rp = remotePlayers.get(data.id);
      if (!rp) {
        const grp = new THREE.Group();
        buildCharacterWithFace(grp, data.cfg || state.playerConfig, false, data.cfg?.name || 'Crew');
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
      setObjective(`Teammate finished ${data.address}! +$${data.pay}`);
    } else if (data.type === 'door') {
      const d = doors[data.idx];
      if (d) toggleDoorState(d, data.open, false);
    }
  });
}

function updateCrewCount() {
  const count = 1 + connections.size;
  document.getElementById('mp-lobby-status').textContent = `Crew Connected: ${count} Electrician(s)`;
  document.getElementById('copy-id-btn').textContent = state.peerId ? `Crew: ${count} (${state.peerId})` : `Crew: ${count}`;
}

function broadcastNet(payload) {
  for (const conn of connections.values()) {
    if (conn.open) conn.send(payload);
  }
}

// --- BIND LOBBY & CREATOR CONTROLS ---
['hat-color', 'shirt-color', 'skin-color', 'char-stache'].forEach(id => {
  document.getElementById(id).addEventListener('input', () => {
    state.playerConfig.hat = document.getElementById('hat-color').value;
    state.playerConfig.shirt = document.getElementById('shirt-color').value;
    state.playerConfig.skin = document.getElementById('skin-color').value;
    state.playerConfig.stache = document.getElementById('char-stache').value;
    if (THREE && previewAvatar) buildCharacterWithFace(previewAvatar, state.playerConfig, false);
  });
});

document.getElementById('copy-lobby-btn').addEventListener('click', () => {
  if (!state.peerId) return;
  navigator.clipboard?.writeText(state.peerId);
  document.getElementById('copy-lobby-btn').textContent = 'Copied!';
  setTimeout(() => document.getElementById('copy-lobby-btn').textContent = 'Copy', 1500);
});

document.getElementById('join-btn').addEventListener('click', () => {
  const targetId = document.getElementById('join-code-input').value.trim();
  if (!targetId || !peer) return;
  document.getElementById('mp-lobby-status').textContent = `Connecting to ${targetId}...`;
  const conn = peer.connect(targetId, { reliable: true });
  bindPeerConnection(conn);
});

document.getElementById('copy-id-btn').addEventListener('click', () => {
  if (!state.peerId) return;
  navigator.clipboard?.writeText(state.peerId);
  document.getElementById('copy-id-btn').textContent = 'Copied Room ID!';
  setTimeout(updateCrewCount, 1500);
});

document.getElementById('start-btn').addEventListener('click', () => {
  state.playerConfig.name = document.getElementById('char-name').value.trim() || 'Tyler';
  document.getElementById('hud-player-name').textContent = state.playerConfig.name;
  document.getElementById('creator-screen').classList.add('hidden');
  document.getElementById('hud').classList.remove('hidden');
  state.started = true;
  updateCrewCount();

  if (THREE && scene && previewAvatar) {
    scene.remove(previewAvatar);
    updateViewModel();
  }
  broadcastNet({ type: 'hello', id: state.peerId, cfg: state.playerConfig });
  if (renderer?.domElement?.requestPointerLock) {
    try { renderer.domElement.requestPointerLock(); } catch (e) {}
  }
});

// --- ASYNC THREE.JS LOADER & PBR TEXTURE GENERATOR ---
async function initEngine() {
  const urls = [
    ['https://', 'cdn.jsdelivr.net/', 'npm/', 'three@0.170.0/', 'build/', 'three.module.js'].join(''),
    ['https://', 'unpkg.com/', 'three@0.170.0/', 'build/', 'three.module.js'].join('')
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
    ctx.fillStyle = '#20242b';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 20000; i++) {
      const v = 24 + Math.random() * 26;
      ctx.fillStyle = `rgb(${v},${v},${v + 3})`;
      ctx.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
    }
    ctx.fillStyle = '#facc15';
    ctx.fillRect(246, 0, 8, 512);
    ctx.fillRect(258, 0, 8, 512);
  } else if (type === 'sidewalk') {
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 4;
    for (let y = 0; y < 512; y += 128) ctx.strokeRect(0, y, 512, 128);
  } else if (type === 'grass') {
    ctx.fillStyle = '#2d5228';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 18000; i++) {
      ctx.fillStyle = Math.random() > 0.5 ? '#396633' : '#22401e';
      ctx.fillRect(Math.random() * 512, Math.random() * 512, 3, 3);
    }
  } else if (type === 'siding') {
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(0, 0, 512, 512);
    for (let y = 0; y < 512; y += 32) {
      ctx.fillStyle = 'rgba(15,23,42,0.14)';
      ctx.fillRect(0, y, 512, 4);
    }
  } else if (type === 'wood') {
    ctx.fillStyle = '#785032';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 110; i++) {
      ctx.fillStyle = i % 2 ? 'rgba(30,15,5,0.22)' : 'rgba(165,115,75,0.14)';
      ctx.fillRect(0, Math.random() * 512, 512, 3 + Math.random() * 5);
    }
  } else if (type === 'brick') {
    ctx.fillStyle = '#8c3219';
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
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
function makeNameSprite(text) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
  ctx.fillRect(16, 12, 224, 40);
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 3;
  ctx.strokeRect(16, 12, 224, 40);
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 22px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(text, 128, 39);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c) }));
  sprite.scale.set(1.4, 0.35, 1);
  sprite.position.y = 2.35;
  return sprite;
}

function buildCharacterWithFace(group, cfg, isClient = false, labelName = '') {
  group.clear();
  const skinM = new THREE.MeshStandardMaterial({ color: cfg.skin, roughness: 0.65 });
  const shirtM = new THREE.MeshStandardMaterial({ color: cfg.shirt, roughness: 0.7 });
  const pantsM = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.8 });

  const legs = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.82, 0.24), pantsM);
  legs.position.y = 0.41;
  legs.castShadow = true;
  group.add(legs);

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.74, 0.28), shirtM);
  torso.position.y = 1.19;
  torso.castShadow = true;
  group.add(torso);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.38, 0.36), skinM);
  head.position.y = 1.78;
  head.castShadow = true;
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
    const hatM = new THREE.MeshStandardMaterial({ color: cfg.hat, roughness: 0.25, metalness: 0.15 });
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
  if (labelName) group.add(makeNameSprite(labelName));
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

  const whiteM = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.22, metalness: 0.15 });
  const redM = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.3 });
  const glassM = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.08, metalness: 0.9 });
  const tireM = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.85 });
  const rimM = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.85, roughness: 0.2 });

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
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.18, 0.08), new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xfacc15, emissiveIntensity: 1.2 }));
    hl.position.set(hx, 0.85, -2.45);
    van.add(hl);
  });

  brakeLightMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, emissive: 0xef4444, emissiveIntensity: 0.2 });
  [-0.85, 0.85].forEach(bx => {
    const bl = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.32, 0.08), brakeLightMat);
    bl.position.set(bx, 1.0, 2.42);
    van.add(bl);
  });

  vanWheels = [];
  const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.3, 18);
  const rimGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.32, 12);
  [[-1.12, -1.55], [1.12, -1.55], [-1.12, 1.55], [1.12, 1.55]].forEach(([wx, wz]) => {
    const wGrp = new THREE.Group();
    wGrp.position.set(wx, 0.42, wz);
    const tire = new THREE.Mesh(wheelGeo, tireM);
    tire.rotation.z = Math.PI / 2;
    wGrp.add(tire);
    const rim = new THREE.Mesh(rimGeo, rimM);
    rim.rotation.z = Math.PI / 2;
    wGrp.add(rim);
    van.add(wGrp);
    vanWheels.push(wGrp);
  });
}

const houseConfigs = [
  { id: 0, address: "104 Maple St", x: -16, z: -28, pay: 110, desc: "Living Room Outlet & Hall Switch" },
  { id: 1, address: "218 Oak Ave", x: -16, z: -62, pay: 145, desc: "Den Receptacle & Lamp Switch" },
  { id: 2, address: "305 Pine Rd", x: 34, z: -48, pay: 175, desc: "Kitchen GFCI & Dining Switch" },
  { id: 3, address: "412 Cedar Ln", x: 34, z: -82, pay: 210, desc: "Master Suite Outlet & Fan Switch" }
];

function addSolidWall(parent, w, h, d, x, y, z, mat) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);

  parent.updateMatrixWorld(true);
  const wp = new THREE.Vector3();
  m.getWorldPosition(wp);
  colliders.push({
    minX: wp.x - w / 2,
    maxX: wp.x + w / 2,
    minZ: wp.z - d / 2,
    maxZ: wp.z + d / 2
  });
}

function resolveCollisions(pos, radius = 0.45) {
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

function buildDetailedVan() {
  van = new THREE.Group();
  van.position.set(8.5, 0, 4);
  scene.add(van);

  const bodyMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.25, metalness: 0.2 });
  const redMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.3, metalness: 0.15 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.08, metalness: 0.9 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.85 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.85, roughness: 0.2 });

  const cargo = new THREE.Mesh(new THREE.BoxGeometry(2.35, 2.0, 3.7), bodyMat);
  cargo.position.set(0, 1.4, 0.65);
  cargo.castShadow = true;
  van.add(cargo);

  const cab = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.65, 1.35), bodyMat);
  cab.position.set(0, 1.23, -1.85);
  cab.castShadow = true;
  van.add(cab);

  const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.39, 0.34, 5.06), redMat);
  stripe.position.set(0, 1.15, -0.02);
  van.add(stripe);

  const windshield = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.74, 0.08), glassMat);
  windshield.position.set(0, 1.66, -2.51);
  windshield.rotation.x = -0.22;
  van.add(windshield);

  const rack = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.1, 3.3), rimMat);
  rack.position.set(0, 2.45, 0.65);
  van.add(rack);

  const rearDoors = new THREE.Mesh(new THREE.BoxGeometry(1.95, 1.6, 0.08), rimMat);
  rearDoors.position.set(0, 1.38, 2.51);
  van.add(rearDoors);

  [-0.82, 0.82].forEach(hx => {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.18, 0.08), new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xfacc15, emissiveIntensity: 0.9 }));
    hl.position.set(hx, 0.85, -2.52);
    van.add(hl);
  });

  const wheelGeo = new THREE.CylinderGeometry(0.44, 0.44, 0.32, 20);
  const rimGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.34, 14);
  [[-1.14, -1.6], [1.14, -1.6], [-1.14, 1.6], [1.14, 1.6]].forEach(([wx, wz]) => {
    const tire = new THREE.Mesh(wheelGeo, tireMat);
    tire.rotation.z = Math.PI / 2;
    tire.position.set(wx, 0.44, wz);
    van.add(tire);
    const rim = new THREE.Mesh(rimGeo, rimMat);
    rim.rotation.z = Math.PI / 2;
    rim.position.set(wx, 0.44, wz);
    van.add(rim);
  });
}

function setupWorld() {
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x60a5fa);
  scene.fog = new THREE.FogExp2(0x93c5fd, 0.0065);

  camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.1, 220);
  camera.position.set(0, 1.7, 2);

  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  document.getElementById('canvas-container').appendChild(renderer.domElement);

  renderer.domElement.addEventListener('click', () => {
    if (state.started && !state.paused) renderer.domElement.requestPointerLock();
  });

  // Realistic Hemisphere + Sunlight Shadows
  const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x365314, 0.75);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfffbeb, 1.65);
  sun.position.set(45, 75, 35);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 5;
  sun.shadow.camera.far = 180;
  const d = 85;
  sun.shadow.camera.left = -d; sun.shadow.camera.right = d;
  sun.shadow.camera.top = d; sun.shadow.camera.bottom = -d;
  scene.add(sun);

  const grassTex = createTex('grass'); grassTex.repeat.set(36, 36);
  const roadTex = createTex('asphalt'); roadTex.repeat.set(1, 32);
  const wallMat = new THREE.MeshStandardMaterial({ map: createTex('wall'), roughness: 0.85 });
  const woodMat = new THREE.MeshStandardMaterial({ map: createTex('wood'), roughness: 0.65 });
  const brickMat = new THREE.MeshStandardMaterial({ map: createTex('brick'), roughness: 0.82 });
  const sidingMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.7 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85 });

  // Town Terrain & Main Boulevard + Cross Street
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(240, 240), new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.95 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  const mainRoad = new THREE.Mesh(new THREE.PlaneGeometry(11, 200), new THREE.MeshStandardMaterial({ map: roadTex, roughness: 0.8 }));
  mainRoad.rotation.x = -Math.PI / 2;
  mainRoad.position.set(11, 0.02, -45);
  mainRoad.receiveShadow = true;
  scene.add(mainRoad);

  const crossRoad = new THREE.Mesh(new THREE.PlaneGeometry(110, 10), new THREE.MeshStandardMaterial({ map: roadTex, roughness: 0.8 }));
  crossRoad.rotation.x = -Math.PI / 2;
  crossRoad.position.set(11, 0.025, -45);
  crossRoad.receiveShadow = true;
  scene.add(crossRoad);

  // Sidewalks
  const walkMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.9 });
  [4.5, 17.5].forEach(sx => {
    const sw = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.08, 200), walkMat);
    sw.position.set(sx, 0.04, -45);
    sw.receiveShadow = true;
    scene.add(sw);
  });

  // BS Electric HQ Building
  const hqFloor = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), woodMat);
  hqFloor.rotation.x = -Math.PI / 2;
  hqFloor.position.y = 0.03;
  hqFloor.receiveShadow = true;
  scene.add(hqFloor);

  const hqRoof = new THREE.Mesh(new THREE.BoxGeometry(10.8, 0.4, 10.8), roofMat);
  hqRoof.position.set(0, 3.8, 0);
  hqRoof.castShadow = true;
  scene.add(hqRoof);

  addSolidWall(scene, 10, 3.6, 0.3, 0, 1.8, -5, wallMat);
  addSolidWall(scene, 10, 3.6, 0.3, 0, 1.8, 5, wallMat);
  addSolidWall(scene, 0.3, 3.6, 10, -5, 1.8, 0, wallMat);
  addSolidWall(scene, 0.3, 3.6, 3.3, 5, 1.8, -3.35, wallMat);
  addSolidWall(scene, 0.3, 3.6, 3.3, 5, 1.8, 3.35, wallMat);

  // HQ Desk & Glitchy Computer
  const desk = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.8, 1.0), woodMat);
  desk.position.set(-2.5, 0.4, -3.5);
  desk.castShadow = true;
  scene.add(desk);

  const beigeMat = new THREE.MeshStandardMaterial({ color: 0xd6d3c9, roughness: 0.55 });
  pcTower = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.55, 0.55), beigeMat);
  pcTower.position.set(-3.1, 1.08, -3.5);
  scene.add(pcTower);

  const monitor = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.48, 0.45), beigeMat);
  monitor.position.set(-2.3, 1.05, -3.5);
  scene.add(monitor);

  screenMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x16a34a, emissiveIntensity: 0.8 });
  pcScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.36), screenMat);
  pcScreen.position.set(-2.3, 1.06, -3.27);
  scene.add(pcScreen);

  // Red Tool Shack Hardware Storefront (X: 25, Z: -18)
  addSolidWall(scene, 9, 4.4, 9, 25, 2.2, -18, new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.6 }));
  const shackRoof = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.4, 9.6), roofMat);
  shackRoof.position.set(25, 4.5, -18);
  scene.add(shackRoof);

  const awning = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.45, 7.6), new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.4 }));
  awning.position.set(20.1, 3.1, -18);
  scene.add(awning);

  buildDetailedVan();
  buildHousesAndTownProps(woodMat, brickMat, sidingMat, roofMat);
}

function buildHousesAndTownProps(woodMat, brickMat, sidingMat, roofMat) {
  // Streetlamps, Trees & Town Decor
  const poleM = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.85, roughness: 0.25 });
  const lampGlowM = new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xfacc15, emissiveIntensity: 1.2 });
  const trunkM = new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.9 });
  const leafM = new THREE.MeshStandardMaterial({ color: 0x166534, roughness: 0.85 });

  [-10, -32, -58, -84].forEach(z => {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 5.8), poleM);
    pole.position.set(17.8, 2.9, z);
    pole.castShadow = true;
    scene.add(pole);

    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 12), lampGlowM);
    bulb.position.set(17.2, 5.7, z);
    scene.add(bulb);

    const treeTrunk = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.38, 2.5), trunkM);
    treeTrunk.position.set(-28, 1.25, z - 5);
    treeTrunk.castShadow = true;
    scene.add(treeTrunk);

    const foliage = new THREE.Mesh(new THREE.DodecahedronGeometry(2.4, 1), leafM);
    foliage.position.set(-28, 3.6, z - 5);
    foliage.castShadow = true;
    scene.add(foliage);
  });

  // Build All 4 Customer Houses
  houseConfigs.forEach((cfg, idx) => {
    const group = new THREE.Group();
    group.position.set(cfg.x, 0, cfg.z);
    if (cfg.x > 11) group.rotation.y = Math.PI; // Face the road on the east side
    scene.add(group);

    const extMat = idx % 2 === 0 ? brickMat : sidingMat;

    // Hardwood Floor & Porch
    const fl = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), woodMat);
    fl.rotation.x = -Math.PI / 2;
    fl.position.y = 0.03;
    fl.receiveShadow = true;
    group.add(fl);

    const porch = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.18, 4.0), new THREE.MeshStandardMaterial({ color: 0x94a3b8 }));
    porch.position.set(6.8, 0.09, 0);
    porch.receiveShadow = true;
    group.add(porch);

    // Gable / Pitched Roof
    const roof = new THREE.Mesh(new THREE.ConeGeometry(9.0, 3.0, 4), roofMat);
    roof.position.set(0, 5.1, 0);
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    group.add(roof);

    // Exterior Walls with Front Doorway on +X
    addSolidWall(group, 12, 3.6, 0.3, 0, 1.8, -6, extMat);
    addSolidWall(group, 12, 3.6, 0.3, 0, 1.8, 6, extMat);
    addSolidWall(group, 0.3, 3.6, 12, -6, 1.8, 0, extMat);
    addSolidWall(group, 0.3, 3.6, 4.4, 6, 1.8, -3.8, extMat);
    addSolidWall(group, 0.3, 3.6, 4.4, 6, 1.8, 3.8, extMat);
    addSolidWall(group, 0.3, 1.1, 3.2, 6, 3.05, 0, extMat); // Header above front door

    // Interactive Hinged Front Door
    const doorPivot = new THREE.Group();
    doorPivot.position.set(6.0, 0, -1.3);
    const doorMesh = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.45, 1.35), new THREE.MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.5 }));
    doorMesh.position.set(0, 1.25, 0.675);
    doorMesh.castShadow = true;
    doorPivot.add(doorMesh);

    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 10), new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.9 }));
    knob.position.set(0.1, 1.15, 1.18);
    doorPivot.add(knob);
    group.add(doorPivot);

    // Windows on Side Walls
    const winMat = new THREE.MeshStandardMaterial({ color: 0xbae6fd, roughness: 0.1, metalness: 0.8 });
    [-2.5, 2.5].forEach(wx => {
      const win = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.2, 0.36), winMat);
      win.position.set(wx, 1.85, -6);
      group.add(win);
    });

    // Rich Interior Furniture (Rug, Sofa, Coffee Table, Bookshelf, Lamp)
    const rug = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 3.4), new THREE.MeshStandardMaterial({ color: 0x7f1d1d, roughness: 0.95 }));
    rug.rotation.x = -Math.PI / 2;
    rug.position.set(-1.5, 0.04, 0.5);
    group.add(rug);

    const sofaMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.8 });
    const sofaBase = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.45, 3.0), sofaMat);
    sofaBase.position.set(-4.2, 0.25, 0.5);
    sofaBase.castShadow = true;
    group.add(sofaBase);

    const sofaBack = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.88, 3.0), sofaMat);
    sofaBack.position.set(-4.6, 0.46, 0.5);
    group.add(sofaBack);

    const table = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.45, 1.8), woodMat);
    table.position.set(-2.0, 0.22, 0.5);
    table.castShadow = true;
    group.add(table);

    const shelf = new THREE.Mesh(new THREE.BoxGeometry(0.55, 2.1, 1.4), woodMat);
    shelf.position.set(-5.3, 1.05, -3.6);
    group.add(shelf);

    // Breaker Box & 3D Realistic Duplex Outlet + Wall Switch
    const breakerMesh = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.9, 0.16), new THREE.MeshStandardMaterial({ color: 0xef4444, metalness: 0.5 }));
    breakerMesh.position.set(-2.6, 1.5, -5.78);
    group.add(breakerMesh);

    const outletGroup = buildRealisticOutlet3D();
    outletGroup.position.set(0.6, 0.72, -5.8);
    group.add(outletGroup);

    const switchGroup = buildRealisticOutlet3D(true);
    switchGroup.position.set(4.5, 1.35, -2.5);
    switchGroup.rotation.y = -Math.PI / 2;
    group.add(switchGroup);

    houses.push({
      ...cfg, group, doorPivot, doorOpen: false, breakerMesh, powerOn: true,
      boxes: [
        { id: 'outlet', label: '120V Duplex Outlet', mesh: outletGroup, wired: { hot: false, neutral: false, ground: false }, done: false },
        { id: 'switch', label: 'Single-Pole Light Switch', mesh: switchGroup, wired: { hot: false, neutral: false, ground: false }, done: false }
      ]
    });
  });

  finalizeSceneActors();
}

function buildRealisticOutlet3D(isSwitch = false) {
  const g = new THREE.Group();
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.34, 0.04), new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3 }));
  g.add(plate);

  const statusLed = new THREE.Mesh(
    new THREE.BoxGeometry(0.12, 0.22, 0.05),
    new THREE.MeshStandardMaterial({ color: isSwitch ? 0x38bdf8 : 0xfacc15, emissive: isSwitch ? 0x0284c7 : 0xca8a04, emissiveIntensity: 0.4 })
  );
  g.add(statusLed);
  g.userData.faceMat = statusLed.material;
  return g;
}

function finalizeSceneActors() {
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
let yaw = 0, pitch = 0, vanHeading = 0, vanSpeed = 0, vanDriftAngle = 0;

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
  if (state.driving) return { type: 'exit_van', label: 'Press [E] to Park & Exit Van | [SPACE] E-Brake Drift' };

  const p = camera.position;
  if (p.distanceTo(pcScreen.position) < 2.4 || p.distanceTo(pcTower.position) < 2.4) {
    return {
      type: 'pc',
      label: state.pcBroken ? 'Press [E] to Smack & Reboot Crashed PC' : 'Press [E] to Open Dispatch Terminal'
    };
  }

  const rearWorld = van.localToWorld(new THREE.Vector3(0, 1.2, 2.8));
  if (p.distanceTo(rearWorld) < 2.5) {
    return {
      type: 'cargo',
      label: state.carryingKit ? 'Already Carrying Supply Kit' : `Press [E] to Grab Kit (${state.vanSupplies} left)`
    };
  }

  if (p.distanceTo(van.position) < 3.6) {
    return { type: 'drive_van', label: 'Press [E] to Drive BS Electric Van' };
  }

  if (p.distanceTo(new THREE.Vector3(19.5, 1.7, -18)) < 3.8) {
    return { type: 'shop', label: 'Press [E] to Enter Red Tool Shack' };
  }

  // Check House Doors
  for (const h of houses) {
    const dp = new THREE.Vector3();
    h.doorPivot.getWorldPosition(dp);
    if (p.distanceTo(dp) < 2.5) {
      return { type: 'door', house: h, label: `Press [E] to ${h.doorOpen ? 'Close' : 'Open'} Front Door` };
    }
  }

  // Check Active House Breaker & Wall Boxes
  if (state.activeJob) {
    const h = houses[state.activeJob.id];
    const bWorld = new THREE.Vector3();
    h.breakerMesh.getWorldPosition(bWorld);
    if (p.distanceTo(bWorld) < 2.4) {
      return { type: 'breaker', house: h, label: `Press [E] to Flip Breaker (${h.powerOn ? 'LIVE 120V' : 'OFF'})` };
    }
    for (const box of h.boxes) {
      const boxPos = new THREE.Vector3();
      box.mesh.getWorldPosition(boxPos);
      if (p.distanceTo(boxPos) < 2.3 && !box.done) {
        return {
          type: 'box',
          house: h,
          box,
          label: state.carryingKit ? `Press [E] to Wire ${box.label}` : 'Grab Supply Kit from Van Rear First!'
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
    camera.position.set(van.position.x - 2.4, 1.7, van.position.z);
    document.getElementById('hud-mode').textContent = 'ON FOOT';
  } else if (target.type === 'door') {
    target.house.doorOpen = !target.house.doorOpen;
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
    document.getElementById('hud-mode').textContent = 'DRIVING VAN (WASD + SPACE DRIFT)';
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
      h.boxes.forEach(b => {
        b.done = false;
        b.wired = { hot: false, neutral: false, ground: false };
        if (b.mesh.userData.faceMat) b.mesh.userData.faceMat.color.setHex(0xfacc15);
      });
      clientNPC.visible = true;
      clientNPC.position.set(h.x - 1.5, 0, h.z);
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

  if (house.powerOn && state.selectedWire === 'hot' && !state.owned.tester) {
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
    if (box.mesh.userData.faceMat) box.mesh.userData.faceMat.color.setHex(0x22c55e);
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

  // Smooth Hinged Door Swing
  for (const h of houses) {
    const targetRot = h.doorOpen ? -Math.PI * 0.55 : 0;
    h.doorPivot.rotation.y += (targetRot - h.doorPivot.rotation.y) * 8 * dt;
  }

  if (state.started && !state.paused && camera && van) {
    if (state.driving) {
      const eBrake = keys['Space'];
      if (eBrake) {
        vanSpeed *= 0.91;
      } else if (keys['KeyW']) {
        vanSpeed = Math.min(22, vanSpeed + 24 * dt);
      } else if (keys['KeyS']) {
        vanSpeed = Math.max(-9, vanSpeed - 24 * dt);
      } else {
        vanSpeed *= 0.95;
      }

      if (Math.abs(vanSpeed) > 0.3) {
        const dir = vanSpeed > 0 ? 1 : -1;
        const turnRate = eBrake ? 3.4 : 2.1;
        if (keys['KeyA']) { vanHeading += turnRate * dt * dir; if (eBrake) vanDriftAngle = Math.min(0.35, vanDriftAngle + 2.5 * dt); }
        if (keys['KeyD']) { vanHeading -= turnRate * dt * dir; if (eBrake) vanDriftAngle = Math.max(-0.35, vanDriftAngle - 2.5 * dt); }
      }
      vanDriftAngle *= 0.88;

      van.rotation.y = vanHeading + vanDriftAngle;
      van.position.x -= Math.sin(vanHeading) * vanSpeed * dt;
      van.position.z -= Math.cos(vanHeading) * vanSpeed * dt;
      resolveCollisions(van.position, 1.45);

      camera.position.set(van.position.x + Math.sin(vanHeading) * 7.5, 4.4, van.position.z + Math.cos(vanHeading) * 7.5);
      camera.lookAt(van.position.x, 1.4, van.position.z);
    } else {
      const spd = 5.0 * dt;
      const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
      const rgt = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
      if (keys['KeyW']) camera.position.addScaledVector(fwd, spd);
      if (keys['KeyS']) camera.position.addScaledVector(fwd, -spd);
      if (keys['KeyD']) camera.position.addScaledVector(rgt, spd);
      if (keys['KeyA']) camera.position.addScaledVector(rgt, -spd);
      resolveCollisions(camera.position, 0.45);
    }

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

