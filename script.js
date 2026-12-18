// Assemble CDN segments dynamically to prevent URL truncation
const threeModuleUrl = [
  'https://',
  'cdn.jsdelivr.net/',
  'npm/',
  'three@0.170.0/',
  'build/',
  'three.module.js'
].join('');

const THREE = await import(threeModuleUrl);

// --- GAME STATE ---
const state = {
  started: false,
  paused: false,
  cash: 0,
  jobCount: 1,
  progress: 0,
  nextQuestionThreshold: 15,
  questionsAnswered: 0,
  tool: 'screwdriver',
  owned: { screwdriver: true, pliers: false, impact: false, tester: false },
  playerConfig: { name: 'Sparky McGee', hat: '#ffca28', shirt: '#1e88e5', skin: '#e0ac69', stache: 'stache' }
};

// --- RAGEBAIT CLIENT QUESTIONS ---
const ragebaitQuestions = [
  {
    q: "Hey buddy, quick question—my cousin watched a 40-second TikTok and said copper wires are actually a scam by Big Electric. Can't you just use tin foil?",
    a: [
      "Sir, tin foil will literally burn your house down in four seconds.",
      "I charge $200/hr to explain basic physics. Let me work.",
      "Sure, if you want your toaster to double as a flamethrower."
    ]
  },
  {
    q: "Wait, why are you turning the breaker off? Can't you just work super fast so the electricity doesn't notice you're touching it?",
    a: [
      "Electricity moves at the speed of light, Dale.",
      "Please take three steps back, you're fogging up my safety glasses.",
      "Only if you hold the bare copper wire for me first."
    ]
  },
  {
    q: "Is that a Red Brand screwdriver? My neighbor's brother-in-law uses Yellow Brand and he said Red Brand voids my homeowner's insurance.",
    a: [
      "Your neighbor's brother-in-law has no idea what he's talking about.",
      "It's a flathead screwdriver, Dale. It turns screws.",
      "If you keep hovering over my shoulder, I'm doubling the invoice."
    ]
  },
  {
    q: "Hold on, you've been staring at that panel for two minutes. Are you even doing anything or are you just milking the clock?",
    a: [
      "I'm rewiring a 200-amp busbar you tried to fix with duct tape.",
      "Every time you talk to me, I have to restart counting the circuits.",
      "Almost done—please go check if your fridge is running."
    ]
  },
  {
    q: "Do you think if I plug a power strip into itself it'll give me infinite free electricity?",
    a: [
      "No. Please never attempt that.",
      "Congratulations, you just solved the global energy crisis. Now step back.",
      "Job's practically done, step away from the panel!"
    ]
  }
];

// --- PROCEDURAL TEXTURE GENERATOR ---
function createProceduralTexture(type) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  if (type === 'concrete') {
    ctx.fillStyle = '#5c6166';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 18000; i++) {
      const v = 75 + Math.random() * 45;
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(Math.random() * 512, Math.random() * 512, 3, 3);
    }
  } else if (type === 'drywall') {
    ctx.fillStyle = '#dcd7c9';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 9000; i++) {
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.05)';
      ctx.fillRect(Math.random() * 512, Math.random() * 512, 4, 4);
    }
  } else if (type === 'metal') {
    ctx.fillStyle = '#454d54';
    ctx.fillRect(0, 0, 512, 512);
    for (let y = 0; y < 512; y += 2) {
      ctx.fillStyle = y % 4 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.08)';
      ctx.fillRect(0, y, 512, 1);
    }
  } else if (type === 'hazard') {
    ctx.fillStyle = '#ffca28';
    ctx.fillRect(0, 0, 512, 512);
    ctx.fillStyle = '#111';
    for (let i = -512; i < 1024; i += 64) {
      ctx.beginPath();
      ctx.moveTo(i, 0); ctx.lineTo(i + 32, 0);
      ctx.lineTo(i - 224, 512); ctx.lineTo(i - 256, 512);
      ctx.closePath(); ctx.fill();
    }
  } else if (type === 'wood') {
    ctx.fillStyle = '#6d4c41';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 120; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(40,20,10,0.2)' : 'rgba(140,95,70,0.15)';
      ctx.fillRect(0, Math.random() * 512, 512, 2 + Math.random() * 5);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

// --- THREE.JS SETUP ---
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x181c22);
scene.fog = new THREE.FogExp2(0x181c22, 0.035);

const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.1, 100);
camera.position.set(0, 1.7, 4);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.getElementById('canvas-container').appendChild(renderer.domElement);

const ambientLight = new THREE.AmbientLight(0xffffff, 0.45);
scene.add(ambientLight);

const bulbLight = new THREE.PointLight(0xfff3e0, 22, 18);
bulbLight.position.set(0, 3.6, 0);
bulbLight.castShadow = true;
scene.add(bulbLight);

const concreteMat = new THREE.MeshStandardMaterial({ map: createProceduralTexture('concrete'), roughness: 0.9 });
const wallMat = new THREE.MeshStandardMaterial({ map: createProceduralTexture('drywall'), roughness: 0.85 });
const metalMat = new THREE.MeshStandardMaterial({ map: createProceduralTexture('metal'), metalness: 0.75, roughness: 0.3 });
const hazardMat = new THREE.MeshStandardMaterial({ map: createProceduralTexture('hazard'), roughness: 0.5 });
const woodMat = new THREE.MeshStandardMaterial({ map: createProceduralTexture('wood'), roughness: 0.7 });

// --- BUILD BASEMENT / GARAGE ENVIRONMENT ---
const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), concreteMat);
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), woodMat);
ceiling.rotation.x = Math.PI / 2;
ceiling.position.y = 4;
scene.add(ceiling);

function addWall(w, h, x, y, z, ry = 0) {
  const wall = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.25), wallMat);
  wall.position.set(x, y, z);
  wall.rotation.y = ry;
  wall.receiveShadow = true;
  scene.add(wall);
}
addWall(14, 4, 0, 2, -6);
addWall(14, 4, 0, 2, 6);
addWall(14, 4, -6, 2, 0, Math.PI / 2);
addWall(14, 4, 6, 2, 0, Math.PI / 2);

const bench = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.9, 1.1), woodMat);
bench.position.set(-3.5, 0.45, -4.8);
bench.castShadow = true;
bench.receiveShadow = true;
scene.add(bench);

// --- BREAKER PANEL (INTERACTABLE TARGET) ---
const panelGroup = new THREE.Group();
panelGroup.position.set(0, 1.65, -5.82);

const panelBox = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.35, 0.18), metalMat);
panelBox.castShadow = true;
panelGroup.add(panelBox);

const hazardStrip = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.1, 0.19), hazardMat);
hazardStrip.position.y = 0.72;
panelGroup.add(hazardStrip);

const copperMat = new THREE.MeshStandardMaterial({ color: 0xd87a4a, metalness: 0.9, roughness: 0.2 });
const busLeft = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.95, 0.04), copperMat);
busLeft.position.set(-0.08, 0, 0.09);
panelGroup.add(busLeft);

const busRight = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.95, 0.04), copperMat);
busRight.position.set(0.08, 0, 0.09);
panelGroup.add(busRight);

const breakerMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.4 });
for (let i = 0; i < 6; i++) {
  const bL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.1, 0.08), breakerMat);
  bL.position.set(-0.24, 0.35 - i * 0.14, 0.1);
  panelGroup.add(bL);

  const bR = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.1, 0.08), breakerMat);
  bR.position.set(0.24, 0.35 - i * 0.14, 0.1);
  panelGroup.add(bR);
}

const sparkLight = new THREE.PointLight(0x4fc3f7, 4, 3);
sparkLight.position.set(0, 0.1, 0.35);
panelGroup.add(sparkLight);
scene.add(panelGroup);

// --- 3D CHARACTER PREVIEW & FIRST-PERSON VIEWMODEL ---
const previewAvatar = new THREE.Group();
previewAvatar.position.set(1.6, 1.35, 1.6);
scene.add(previewAvatar);

function buildAvatarMesh(group, cfg) {
  group.clear();
  const skinM = new THREE.MeshStandardMaterial({ color: cfg.skin });
  const shirtM = new THREE.MeshStandardMaterial({ color: cfg.shirt });
  const hatM = new THREE.MeshStandardMaterial({ color: cfg.hat, roughness: 0.25 });

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.75, 0.3), shirtM);
  torso.position.y = -0.2;
  group.add(torso);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.38, 0.36), skinM);
  head.position.y = 0.38;
  group.add(head);

  const hatDome = new THREE.Mesh(new THREE.SphereGeometry(0.23, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2), hatM);
  hatDome.position.y = 0.54;
  group.add(hatDome);

  const hatBrim = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.03, 16), hatM);
  hatBrim.position.y = 0.54;
  group.add(hatBrim);

  if (cfg.stache === 'stache') {
    const stache = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.06, 0.06), new THREE.MeshStandardMaterial({ color: 0x3e2723 }));
    stache.position.set(0, 0.31, 0.19);
    group.add(stache);
  }
}
buildAvatarMesh(previewAvatar, state.playerConfig);

const viewModel = new THREE.Group();
viewModel.position.set(0.32, -0.28, -0.55);
camera.add(viewModel);
scene.add(camera);

function updateViewModel() {
  viewModel.clear();
  const arm = new THREE.Mesh(
    new THREE.BoxGeometry(0.12, 0.12, 0.45),
    new THREE.MeshStandardMaterial({ color: state.playerConfig.shirt })
  );
  arm.position.set(0, -0.05, 0.15);
  viewModel.add(arm);

  const hand = new THREE.Mesh(
    new THREE.BoxGeometry(0.11, 0.11, 0.12),
    new THREE.MeshStandardMaterial({ color: state.playerConfig.skin })
  );
  hand.position.set(0, -0.03, -0.08);
  viewModel.add(hand);

  const redPlastic = new THREE.MeshStandardMaterial({ color: 0xd32f2f, roughness: 0.35 });
  const blackRubber = new THREE.MeshStandardMaterial({ color: 0x181818, roughness: 0.8 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xdfe6e9, metalness: 0.9, roughness: 0.15 });

  if (state.tool === 'screwdriver') {
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.024, 0.16, 12), redPlastic);
    handle.rotation.x = Math.PI / 2;
    handle.position.set(0, 0.01, -0.14);
    viewModel.add(handle);

    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.06, 12), blackRubber);
    grip.rotation.x = Math.PI / 2;
    grip.position.set(0, 0.01, -0.14);
    viewModel.add(grip);

    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.18, 8), chrome);
    shaft.rotation.x = Math.PI / 2;
    shaft.position.set(0, 0.01, -0.30);
    viewModel.add(shaft);
  } else if (state.tool === 'pliers') {
    const grip1 = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.04, 0.16), redPlastic);
    grip1.position.set(-0.015, 0.01, -0.14);
    viewModel.add(grip1);
    const grip2 = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.04, 0.16), redPlastic);
    grip2.position.set(0.015, 0.01, -0.14);
    viewModel.add(grip2);
    const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.09), chrome);
    jaw.position.set(0, 0.01, -0.25);
    viewModel.add(jaw);
  } else if (state.tool === 'impact') {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.08, 0.18), redPlastic);
    body.position.set(0, 0.05, -0.16);
    viewModel.add(body);
    const batt = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, 0.11), blackRubber);
    batt.position.set(0, -0.07, -0.13);
    viewModel.add(batt);
    const chuck = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.06, 12), blackRubber);
    chuck.rotation.x = Math.PI / 2;
    chuck.position.set(0, 0.05, -0.27);
    viewModel.add(chuck);
  }
}

// --- ANNOYING CLIENT NPC ---
const clientNPC = new THREE.Group();
clientNPC.position.set(1.2, 0, -3.5);
scene.add(clientNPC);

const clientLegs = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.85, 0.25), new THREE.MeshStandardMaterial({ color: 0x37474f }));
clientLegs.position.y = 0.425;
clientNPC.add(clientLegs);

const clientTorso = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.75, 0.3), new THREE.MeshStandardMaterial({ color: 0x8d6e63 }));
clientTorso.position.y = 1.22;
clientNPC.add(clientTorso);

const clientHead = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.38, 0.35), new THREE.MeshStandardMaterial({ color: 0xf1c27d }));
clientHead.position.y = 1.82;
clientNPC.add(clientHead);

// --- CONTROLS & MOVEMENT ---
const keys = {};
let yaw = 0, pitch = 0;

window.addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (!state.started) return;

  if (e.code === 'KeyB') {
    if (document.getElementById('shop-modal').classList.contains('hidden') && !state.paused) {
      openShop();
    } else if (!document.getElementById('shop-modal').classList.contains('hidden')) {
      closeShop();
    }
  }
  if (e.code === 'KeyE' && !state.paused) {
    interactWithPanel();
  }
});
window.addEventListener('keyup', (e) => keys[e.code] = false);

document.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement === renderer.domElement && !state.paused) {
    yaw -= e.movementX * 0.0022;
    pitch -= e.movementY * 0.0022;
    pitch = Math.max(-Math.PI / 2.2, Math.min(Math.PI / 2.2, pitch));
    camera.rotation.order = 'YXZ';
    camera.rotation.y = yaw;
    camera.rotation.x = pitch;
  }
});

renderer.domElement.addEventListener('click', () => {
  if (state.started && !state.paused) {
    renderer.domElement.requestPointerLock();
  }
});

// --- CHARACTER CREATOR LIVE PREVIEW ---
['hat-color', 'shirt-color', 'skin-color', 'char-stache'].forEach(id => {
  document.getElementById(id).addEventListener('input', () => {
    state.playerConfig.hat = document.getElementById('hat-color').value;
    state.playerConfig.shirt = document.getElementById('shirt-color').value;
    state.playerConfig.skin = document.getElementById('skin-color').value;
    state.playerConfig.stache = document.getElementById('char-stache').value;
    buildAvatarMesh(previewAvatar, state.playerConfig);
  });
});

document.getElementById('start-btn').addEventListener('click', () => {
  state.playerConfig.name = document.getElementById('char-name').value.trim() || 'Sparky McGee';
  document.getElementById('hud-player-name').textContent = state.playerConfig.name;
  scene.remove(previewAvatar);
  updateViewModel();

  document.getElementById('creator-screen').classList.add('hidden');
  document.getElementById('hud').classList.remove('hidden');
  document.getElementById('prompt-text').classList.remove('hidden');
  state.started = true;
  renderer.domElement.requestPointerLock();
});

// --- WORK & MANDATORY CLIENT QUESTIONS ---
let toolSwing = 0;

function interactWithPanel() {
  const dist = camera.position.distanceTo(panelGroup.position);
  if (dist > 2.8) return;

  toolSwing = 1.0;

  let speed = 6;
  if (state.tool === 'pliers') speed = 13;
  if (state.tool === 'impact') speed = 26;

  state.progress = Math.min(100, state.progress + speed);
  updateHUD();

  if (state.progress >= state.nextQuestionThreshold && state.progress < 100) {
    triggerClientQuestion();
  } else if (state.progress >= 100) {
    completeJob();
  }
}

function triggerClientQuestion() {
  state.paused = true;
  document.exitPointerLock();

  const qObj = ragebaitQuestions[state.questionsAnswered % ragebaitQuestions.length];
  document.getElementById('client-question').textContent = `"${qObj.q}"`;

  const chatSvg = '<svg class="ui-icon-sm" viewBox="0 0 24 24" fill="currentColor"><path d="M4 4h16v12H5.17L4 17.17V4zm0-2a2 2 0 00-2 2v18l4-4h14a2 2 0 002-2V4a2 2 0 00-2-2H4z"/></svg>';
  const container = document.getElementById('client-answers');
  container.innerHTML = '';

  qObj.a.forEach(ansText => {
    const btn = document.createElement('button');
    btn.className = 'dialog-option';
    btn.innerHTML = `${chatSvg}<span>${ansText}</span>`;
    btn.onclick = () => {
      state.questionsAnswered++;
      state.nextQuestionThreshold += 20;
      state.paused = false;
      document.getElementById('client-modal').classList.add('hidden');
      renderer.domElement.requestPointerLock();
      updateHUD();
    };
    container.appendChild(btn);
  });

  document.getElementById('client-modal').classList.remove('hidden');
}

function completeJob() {
  state.paused = true;
  document.exitPointerLock();
  sparkLight.intensity = 0;

  const payout = 55 + (state.jobCount - 1) * 35;
  state.cash += payout;
  updateHUD();

  document.getElementById('win-summary').textContent =
    `You survived Dale's relentless hovering, answered ${state.questionsAnswered} terrible questions, and fixed the panel! You earned $${payout}.`;
  document.getElementById('win-modal').classList.remove('hidden');
}

// --- RED TOOL SHACK SHOP ---
window.openShop = function() {
  state.paused = true;
  document.exitPointerLock();
  document.getElementById('shop-cash').textContent = `$${state.cash}`;
  document.getElementById('shop-modal').classList.remove('hidden');
};

window.closeShop = function() {
  state.paused = false;
  document.getElementById('shop-modal').classList.add('hidden');
  renderer.domElement.requestPointerLock();
};

window.openShopFromWin = function() {
  document.getElementById('win-modal').classList.add('hidden');
  openShop();
};

window.nextJob = function() {
  document.getElementById('win-modal').classList.add('hidden');
  state.jobCount++;
  state.progress = 0;
  state.nextQuestionThreshold = 15;
  state.questionsAnswered = 0;
  sparkLight.intensity = 4;
  state.paused = false;
  updateHUD();
  renderer.domElement.requestPointerLock();
};

window.buyTool = function(toolKey, cost) {
  if (state.owned[toolKey] || state.cash < cost) return;
  state.cash -= cost;
  state.owned[toolKey] = true;

  if (toolKey === 'pliers' || toolKey === 'impact') {
    state.tool = toolKey;
    updateViewModel();
  }

  const btn = document.getElementById(`buy-${toolKey}`);
  btn.textContent = 'Owned';
  btn.disabled = true;

  document.getElementById('shop-cash').textContent = `$${state.cash}`;
  updateHUD();
};

function updateHUD() {
  document.getElementById('hud-cash').textContent = `$${state.cash}`;
  document.getElementById('hud-objective').textContent =
    `Job #${state.jobCount}: Rewire Breaker Panel (${Math.floor(state.progress)}%)`;
  document.getElementById('hud-rage').textContent =
    `Questions Endured: ${state.questionsAnswered}`;

  const names = {
    screwdriver: 'Red Flathead Screwdriver',
    pliers: 'Red Linesman Pliers',
    impact: 'Red M18 Impact Driver'
  };
  document.querySelector('#slot-1 .slot-name').textContent = names[state.tool];
}

// --- MAIN ANIMATION LOOP ---
const clock = new THREE.Clock();

function animate() {
  requestAnimationFrame(animate);
  const dt = clock.getDelta();
  const elapsed = clock.getElapsedTime();

  if (!state.started) {
    previewAvatar.rotation.y = elapsed * 0.8;
  }

  if (state.progress < 100) {
    sparkLight.intensity = Math.random() > 0.82 ? 7 : 0.4;
  }

  if (state.started && !state.paused) {
    const speed = 4.2 * dt;
    const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));

    if (keys['KeyW']) camera.position.addScaledVector(forward, speed);
    if (keys['KeyS']) camera.position.addScaledVector(forward, -speed);
    if (keys['KeyD']) camera.position.addScaledVector(right, speed);
    if (keys['KeyA']) camera.position.addScaledVector(right, -speed);

    camera.position.x = Math.max(-5.3, Math.min(5.3, camera.position.x));
    camera.position.z = Math.max(-5.1, Math.min(5.3, camera.position.z));

    const targetPos = camera.position.clone()
      .addScaledVector(forward, -0.85)
      .addScaledVector(right, 0.75);
    targetPos.y = 0;
    clientNPC.position.lerp(targetPos, 2.5 * dt);
    clientNPC.lookAt(camera.position.x, 0, camera.position.z);

    const distToPanel = camera.position.distanceTo(panelGroup.position);
    const crosshair = document.getElementById('crosshair');
    const prompt = document.getElementById('prompt-text');
    if (distToPanel <= 2.8) {
      crosshair.classList.add('active');
      prompt.textContent = 'Press [E] to Work on Panel | [B] Open Red Tool Shack';
      prompt.classList.remove('hidden');
    } else {
      crosshair.classList.remove('active');
      prompt.textContent = 'Walk to Breaker Panel | WASD Move | [B] Red Tool Shack';
    }

    if (toolSwing > 0) {
      toolSwing = Math.max(0, toolSwing - dt * 4);
      viewModel.rotation.x = Math.sin(toolSwing * Math.PI) * 0.6;
    }
  }

  renderer.render(scene, camera);
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

animate();

