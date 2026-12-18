// --- GAME STATE ---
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
  playerConfig: { name: 'Sparky McGee', hat: '#ffca28', shirt: '#1e88e5', skin: '#e0ac69', stache: 'stache' },
  activeJob: null,
  currentWiringBox: null,
  selectedWire: null
};

let THREE = null;
let scene, camera, renderer, previewAvatar, viewModel, van, pcScreen, pcTower, screenMat, clientNPC;
let houses = [];

// --- 16 UNIQUE RAGEBAIT HOMEOWNER QUESTIONS (1-IN-15 CHANCE) ---
const ragebaitQuestions = [
  { q: "My cousin watched a 30-second video and said copper wire is a scam by Big Electric. Can't you just use heavy-duty Reynolds Wrap?", a: ["Sir, aluminum foil will turn your drywall into a campfire.", "I charge $185/hr to argue with TikTok. Step back.", "Only if your homeowner's insurance covers arson."] },
  { q: "Why are you turning the breaker off? Can't you just move your hands super fast so the electricity doesn't catch you?", a: ["Electricity travels near the speed of light, Dale.", "Please take four steps back, you're breathing on my neck.", "You're welcome to hold the bare copper wire first."] },
  { q: "Is that a Red Brand screwdriver? My neighbor uses Yellow Brand and said Red Brand voids my roof warranty.", a: ["Your neighbor has no idea how electricity works.", "It's a flathead screwdriver. It turns screws.", "Keep hovering and I'm adding a 'backseat driver' surcharge."] },
  { q: "Do you think if I plug a power strip into itself it gives me infinite free electricity?", a: ["No. Please never try that.", "Congratulations, you broke thermodynamics. Now step back.", "I'm not legally allowed to answer that without laughing."] },
  { q: "I already tried fixing this outlet with a butter knife and electrical tape. Why didn't that pass inspection?", a: ["Because a butter knife is not a UL-listed busbar.", "I'm amazed you're still standing here asking me that.", "Let's just focus on keeping your house from exploding."] },
  { q: "Why do outlets need three prongs? Two worked fine in 1954 and nobody died.", a: ["Plenty of people got shocked in 1954, actually.", "The third prong is the ground wire so your toaster doesn't bite you.", "Would you like me to remove your seatbelts too?"] },
  { q: "Are you sure the white wire doesn't go on the gold screw? White and gold look way nicer together.", a: ["Electrical code doesn't care about interior design.", "Put white on brass and you create a reverse-polarity hazard.", "Please let the licensed guy pick the colors."] },
  { q: "You've been kneeling there for forty seconds. Are you milking the clock?", a: ["I'm stripping 12-gauge Romex without nicking the copper.", "Every time you talk to me, I lose count of my turns.", "I'm charging flat-rate, not hourly, so relax."] },
  { q: "Can you wire my hot tub into this bedroom light switch? Seems way easier than running a new line.", a: ["A hot tub pulls 50 amps; this switch handles 15.", "That's a great way to melt your bedroom wall.", "No. Absolutely not."] },
  { q: "My uncle said ground wires are optional if your house sits on dry dirt.", a: ["Tell your uncle to stay away from breaker panels.", "Dirt is literally what we ground the entire system into.", "I'm pretending I didn't hear that."] },
  { q: "Why don't they just make electricity wireless like Wi-Fi so I don't have to pay you?", a: ["Tesla tried that over a century ago. It didn't pan out.", "Because 240 volts flying through the air would fry your cat.", "Sign the work order and I'll be out of your hair."] },
  { q: "If a breaker keeps tripping, can't we just tape the handle so it stays ON?", a: ["Breakers are built internally to trip even if taped.", "Taping a breaker defeats the only thing stopping a fire.", "Please never touch your panel again."] },
  { q: "Do you get paid extra to use those little twisty plastic caps instead of masking tape?", a: ["Wire nuts are mandatory by National Electrical Code.", "Masking tape dries out, falls off, and arcs.", "I'm begging you to go watch TV in the other room."] },
  { q: "Could you check my microwave while you're here? For free? Since you're already in the neighborhood?", a: ["I'm an electrician, not an appliance repairman.", "My diagnostic fee starts at $95.", "Let's finish this outlet before adding side quests."] },
  { q: "Why does copper cost so much? It's literally just orange metal from the ground.", a: ["Feel free to go mine and refine it yourself.", "I don't set global commodities prices, buddy.", "Almost done—give me two feet of breathing room."] },
  { q: "I bought a 'voltage optimizer' plug off an ad that cuts my power bill by 90%. Where should I plug it in?", a: ["Directly into the trash can.", "Those boxes are just a capacitor and an LED.", "Let's keep our eyes on the actual wiring."] }
];

// --- BIND START & CREATOR UI IMMEDIATELY ---
['hat-color', 'shirt-color', 'skin-color', 'char-stache'].forEach(id => {
  const el = document.getElementById(id);
  if (el) {
    el.addEventListener('input', () => {
      state.playerConfig.hat = document.getElementById('hat-color').value;
      state.playerConfig.shirt = document.getElementById('shirt-color').value;
      state.playerConfig.skin = document.getElementById('skin-color').value;
      state.playerConfig.stache = document.getElementById('char-stache').value;
      if (THREE && previewAvatar) buildCharacterWithFace(previewAvatar, state.playerConfig, false);
    });
  }
});

document.getElementById('start-btn').addEventListener('click', () => {
  state.playerConfig.name = document.getElementById('char-name').value.trim() || 'Sparky McGee';
  document.getElementById('hud-player-name').textContent = state.playerConfig.name;
  document.getElementById('creator-screen').classList.add('hidden');
  document.getElementById('hud').classList.remove('hidden');
  state.started = true;

  if (THREE && scene && previewAvatar) {
    scene.remove(previewAvatar);
    updateViewModel();
  }
  if (renderer && renderer.domElement && renderer.domElement.requestPointerLock) {
    try { renderer.domElement.requestPointerLock(); } catch (e) {}
  }
});
// --- SAFE THREE.JS LOADER WITH FALLBACK ---
async function initEngine() {
  const urls = [
    ['https://', 'cdn.jsdelivr.net/', 'npm/', 'three@0.170.0/', 'build/', 'three.module.js'].join(''),
    ['https://', 'https://unpkg.com', 'three@0.170.0/', 'build/', 'three.module.js'].join('')
  ];
  for (const url of urls) {
    try {
      THREE = await import(url);
      break;
    } catch (err) {
      console.warn('Retrying Three.js CDN...', err);
    }
  }
  if (!THREE) return;
  setupWorld();
}

function createTex(type) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const ctx = c.getContext('2d');

  if (type === 'asphalt') {
    ctx.fillStyle = '#26292e';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 16000; i++) {
      const v = 30 + Math.random() * 28;
      ctx.fillStyle = `rgb(${v},${v},${v + 2})`;
      ctx.fillRect(Math.random() * 512, Math.random() * 512, 3, 3);
    }
    ctx.fillStyle = '#eab308';
    ctx.fillRect(248, 0, 16, 180);
    ctx.fillRect(248, 280, 16, 180);
  } else if (type === 'grass') {
    ctx.fillStyle = '#2d4c2b';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 14000; i++) {
      ctx.fillStyle = Math.random() > 0.5 ? '#365933' : '#233d21';
      ctx.fillRect(Math.random() * 512, Math.random() * 512, 4, 4);
    }
  } else if (type === 'wall') {
    ctx.fillStyle = '#e2ddd2';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 7000; i++) {
      ctx.fillStyle = 'rgba(0,0,0,0.04)';
      ctx.fillRect(Math.random() * 512, Math.random() * 512, 4, 4);
    }
  } else if (type === 'wood') {
    ctx.fillStyle = '#78553a';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 90; i++) {
      ctx.fillStyle = i % 2 ? 'rgba(35,20,10,0.22)' : 'rgba(160,115,80,0.15)';
      ctx.fillRect(0, Math.random() * 512, 512, 3 + Math.random() * 5);
    }
  } else if (type === 'brick') {
    ctx.fillStyle = '#7c2d12';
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
    if (isClient) brow.rotation.z = ex < 0 ? -0.2 : 0.2;
    group.add(brow);
  });

  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.07, 0.06), skinM);
  nose.position.set(0, 1.77, 0.20);
  group.add(nose);

  const mouth = new THREE.Mesh(
    new THREE.BoxGeometry(0.11, 0.025, 0.02),
    new THREE.MeshStandardMaterial({ color: isClient ? 0x7f1d1d : 0x991b1b })
  );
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
  const chromeM = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.9, roughness: 0.15 });
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.022, 0.16, 12), redM);
  handle.rotation.x = Math.PI / 2;
  handle.position.set(0, 0.01, -0.14);
  viewModel.add(handle);

  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.18, 8), chromeM);
  shaft.rotation.x = Math.PI / 2;
  shaft.position.set(0, 0.01, -0.30);
  viewModel.add(shaft);
}
const houseConfigs = [
  { id: 0, address: "104 Maple St", x: 0, z: -32, pay: 85, desc: "Living Room Outlet & Hall Switch" },
  { id: 1, address: "218 Oak Ave", x: 0, z: -64, pay: 115, desc: "Den Receptacle & Lamp Switch" }
];

function setupWorld() {
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x87b5d6);
  scene.fog = new THREE.Fog(0x87b5d6, 35, 130);

  camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.1, 160);
  camera.position.set(0, 1.7, 2);

  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  document.getElementById('canvas-container').appendChild(renderer.domElement);

  renderer.domElement.addEventListener('click', () => {
    if (state.started && !state.paused) renderer.domElement.requestPointerLock();
  });

  scene.add(new THREE.AmbientLight(0xffffff, 0.65));
  const sun = new THREE.DirectionalLight(0xfffbeb, 1.4);
  sun.position.set(25, 45, 20);
  sun.castShadow = true;
  scene.add(sun);

  const grassTex = createTex('grass'); grassTex.repeat.set(24, 24);
  const roadTex = createTex('asphalt'); roadTex.repeat.set(1, 22);
  const wallMat = new THREE.MeshStandardMaterial({ map: createTex('wall'), roughness: 0.85 });
  const woodMat = new THREE.MeshStandardMaterial({ map: createTex('wood'), roughness: 0.7 });
  const brickMat = new THREE.MeshStandardMaterial({ map: createTex('brick'), roughness: 0.8 });

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(160, 160), new THREE.MeshStandardMaterial({ map: grassTex }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  const road = new THREE.Mesh(new THREE.PlaneGeometry(10, 150), new THREE.MeshStandardMaterial({ map: roadTex }));
  road.rotation.x = -Math.PI / 2;
  road.position.set(14, 0.02, -30);
  scene.add(road);

  // HQ Building & Glitchy Computer
  const hqFloor = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), woodMat);
  hqFloor.rotation.x = -Math.PI / 2;
  hqFloor.position.y = 0.03;
  scene.add(hqFloor);

  const makeWall = (w, h, x, y, z, ry = 0, mat = wallMat) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.25), mat);
    m.position.set(x, y, z);
    m.rotation.y = ry;
    scene.add(m);
  };
  makeWall(10, 3.6, 0, 1.8, -5);
  makeWall(10, 3.6, -5, 1.8, 0, Math.PI / 2);
  makeWall(3.5, 3.6, 5, 1.8, -3.25, Math.PI / 2);
  makeWall(3.5, 3.6, 5, 1.8, 3.25, Math.PI / 2);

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

  // Driveable Work Van
  van = new THREE.Group();
  van.position.set(11.5, 0, 2);
  scene.add(van);

  const vanBody = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.9, 4.8), new THREE.MeshStandardMaterial({ color: 0xf8fafc }));
  vanBody.position.y = 1.35;
  van.add(vanBody);

  const vanStripe = new THREE.Mesh(new THREE.BoxGeometry(2.34, 0.35, 4.82), new THREE.MeshStandardMaterial({ color: 0xd32f2f }));
  vanStripe.position.y = 1.25;
  van.add(vanStripe);

  // Red Tool Shack
  const shack = new THREE.Mesh(new THREE.BoxGeometry(8, 4, 8), new THREE.MeshStandardMaterial({ color: 0xb91c1c }));
  shack.position.set(26, 2, -22);
  scene.add(shack);

  buildHousesAndNPCs(woodMat, brickMat);
}
function buildHousesAndNPCs(woodMat, brickMat) {
  houseConfigs.forEach(cfg => {
    const group = new THREE.Group();
    group.position.set(cfg.x, 0, cfg.z);
    scene.add(group);

    const fl = new THREE.Mesh(new THREE.PlaneGeometry(11, 11), woodMat);
    fl.rotation.x = -Math.PI / 2;
    fl.position.y = 0.03;
    group.add(fl);

    const addHWall = (w, h, x, y, z, ry = 0) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.25), brickMat);
      m.position.set(x, y, z);
      m.rotation.y = ry;
      group.add(m);
    };
    addHWall(11, 3.6, 0, 1.8, -5.5);
    addHWall(11, 3.6, 0, 1.8, 5.5);
    addHWall(11, 3.6, -5.5, 1.8, 0, Math.PI / 2);
    addHWall(3.8, 3.6, 5.5, 1.8, -3.6, Math.PI / 2);
    addHWall(3.8, 3.6, 5.5, 1.8, 3.6, Math.PI / 2);

    // Furniture
    const couch = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.85, 2.8), new THREE.MeshStandardMaterial({ color: 0x334155 }));
    couch.position.set(-3.8, 0.42, 0.5);
    group.add(couch);

    const table = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.45, 1.6), woodMat);
    table.position.set(-1.8, 0.22, 0.5);
    group.add(table);

    const breakerMesh = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.9, 0.15), new THREE.MeshStandardMaterial({ color: 0xef4444 }));
    breakerMesh.position.set(-2.5, 1.5, -5.3);
    group.add(breakerMesh);

    const outletBox = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.34, 0.1), new THREE.MeshStandardMaterial({ color: 0xfacc15 }));
    outletBox.position.set(0.5, 0.75, -5.32);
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
function handleInteract() {
  if (!camera || !van) return;
  if (state.driving) {
    state.driving = false;
    viewModel.visible = true;
    camera.position.set(van.position.x - 2.2, 1.7, van.position.z);
    document.getElementById('hud-mode').textContent = 'ON FOOT';
    return;
  }

  const p = camera.position;

  // 1. HQ Old Computer & Tower
  if (p.distanceTo(pcScreen.position) < 2.4 || p.distanceTo(pcTower.position) < 2.4) {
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
      setObjective('OLD PC CRASHED! Walk up to the PC Tower & Press [E] to Smack & Reboot it!');
      return;
    }
    openDispatchPC();
    return;
  }

  // 2. Van Rear Cargo vs Van Cab
  const rearWorld = van.localToWorld(new THREE.Vector3(0, 1.2, 2.7));
  if (p.distanceTo(rearWorld) < 2.4) {
    if (!state.carryingKit && state.vanSupplies > 0) {
      state.vanSupplies--;
      state.carryingKit = true;
      updateHUD();
    }
    return;
  }
  if (p.distanceTo(van.position) < 3.4) {
    state.driving = true;
    viewModel.visible = false;
    document.getElementById('hud-mode').textContent = 'DRIVING VAN (WASD)';
    return;
  }

  // 3. Red Tool Shack Entrance
  if (p.distanceTo(new THREE.Vector3(26, 1.7, -17.5)) < 3.5) {
    openModal('shop-modal');
    document.getElementById('shop-cash').textContent = `$${state.cash}`;
    return;
  }

  // 4. Customer House Breaker & Wall Boxes
  if (state.activeJob) {
    const h = houses[state.activeJob.id];
    const bWorld = new THREE.Vector3();
    h.breakerMesh.getWorldPosition(bWorld);
    if (p.distanceTo(bWorld) < 2.4) {
      h.powerOn = !h.powerOn;
      h.breakerMesh.material.color.setHex(h.powerOn ? 0xef4444 : 0x22c55e);
      setObjective(h.powerOn ? 'WARNING: House Power Turned ON' : 'Breaker OFF (Safe to Wire!)');
      return;
    }

    for (const box of h.boxes) {
      const boxPos = new THREE.Vector3();
      box.mesh.getWorldPosition(boxPos);
      if (p.distanceTo(boxPos) < 2.3 && !box.done) {
        if (!state.carryingKit) {
          setObjective('Grab an Outlet/Switch Kit from the back of your van first!');
          return;
        }
        openWiringMiniGame(h, box);
        return;
      }
    }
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

  // 1-in-15 chance for annoying homeowner interruption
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
  document.getElementById(`buy-${key}`).disabled = true;
  document.getElementById(`buy-${key}`).textContent = 'Owned';
  document.getElementById('shop-cash').textContent = `$${state.cash}`;
  updateHUD();
};

window.openModal = id => { state.paused = true; if (document.exitPointerLock) document.exitPointerLock(); document.getElementById(id).classList.remove('hidden'); };
window.closeModal = id => { state.paused = false; document.getElementById(id).classList.add('hidden'); if (renderer) try { renderer.domElement.requestPointerLock(); } catch (e) {} };
function setObjective(t) { document.getElementById('hud-objective').textContent = `Objective: ${t}`; }

function updateHUD() {
  document.getElementById('hud-cash').textContent = `$${state.cash}`;
  document.getElementById('hud-carry').textContent = state.carryingKit ? 'Hands: Outlet/Switch Kit' : 'Hands: Empty';
  document.getElementById('van-stock').textContent = `${state.vanSupplies}x Outlet/Switch Kits`;
  const names = { screwdriver: 'Red Flathead Screwdriver', pliers: 'Red Linesman Pliers', impact: 'Red M18 Impact Driver' };
  document.getElementById('tool-name').textContent = names[state.tool];
}

let lastTime = performance.now();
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
      camera.position.set(van.position.x + Math.sin(vanHeading) * 7, 4.2, van.position.z + Math.cos(vanHeading) * 7);
      camera.lookAt(van.position.x, 1.4, van.position.z);
    } else {
      const spd = 4.8 * dt;
      const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
      const rgt = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
      if (keys['KeyW']) camera.position.addScaledVector(fwd, spd);
      if (keys['KeyS']) camera.position.addScaledVector(fwd, -spd);
      if (keys['KeyD']) camera.position.addScaledVector(rgt, spd);
      if (keys['KeyA']) camera.position.addScaledVector(rgt, -spd);
    }
    if (clientNPC && clientNPC.visible && state.activeJob) clientNPC.lookAt(camera.position.x, 0, camera.position.z);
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
