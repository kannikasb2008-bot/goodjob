(() => {
  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  // UI Elements
  const scoreVal = document.getElementById("scoreVal");
  const bestVal = document.getElementById("bestVal");
  const comboVal = document.getElementById("comboVal");
  const speedVal = document.getElementById("speedVal");
  const livesVal = document.getElementById("livesVal");
  const boostFill = document.getElementById("boostFill");
  const boostPct = document.getElementById("boostPct");
  const muteBtn = document.getElementById("muteBtn");

  const startOverlay = document.getElementById("startOverlay");
  const instructionsOverlay = document.getElementById("instructionsOverlay");
  const gameOverOverlay = document.getElementById("gameOverOverlay");
  const startBtn = document.getElementById("startBtn");
  const instructionsBtn = document.getElementById("instructionsBtn");
  const backToMenuBtn = document.getElementById("backToMenuBtn");
  const restartBtn = document.getElementById("restartBtn");
  const levelBtns = Array.from(document.querySelectorAll(".level-btn"));

  const LEVELS = {
    easy:   { baseSpeed: 330, maxSpeed: 620, spawnMin: 0.55, spawnBase: 1.05, label: "EASY" },
    medium: { baseSpeed: 420, maxSpeed: 740, spawnMin: 0.40, spawnBase: 0.85, label: "MEDIUM" },
    hard:   { baseSpeed: 510, maxSpeed: 860, spawnMin: 0.28, spawnBase: 0.68, label: "HARD" },
  };
  let selectedLevel = "easy";

  const finalScore = document.getElementById("finalScore");
  const finalBest = document.getElementById("finalBest");
  const finalDist = document.getElementById("finalDist");
  const finalCombo = document.getElementById("finalCombo");

  const colorBtns = Array.from(document.querySelectorAll(".color-btn"));
  const leftBtn = document.getElementById("leftBtn");
  const rightBtn = document.getElementById("rightBtn");

  // Color Palette (Red, Blue, Green, Yellow)
  const COLORS = [
    { name: "RED", hex: "#ff3b5c", glow: "rgba(255, 59, 92, 0.55)" },
    { name: "BLUE", hex: "#2e8bff", glow: "rgba(46, 139, 255, 0.55)" },
    { name: "GREEN", hex: "#2ed573", glow: "rgba(46, 213, 115, 0.55)" },
    { name: "YELLOW", hex: "#ffd43b", glow: "rgba(255, 212, 59, 0.55)" },
  ];

  // Audio (Web Audio API)
  let audioCtx = null;
  let muted = false;

  function ensureAudio() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume();
    }
  }

  function playTone(freq, duration, type = "sine", gainVal = 0.08, endFreq = null) {
    if (muted || !audioCtx) return;
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);
    }
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  function sfxSwitch() { playTone(520, 0.08, "triangle", 0.05, 760); }
  function sfxBoost(combo) {
    const base = 420 + Math.min(combo, 10) * 40;
    playTone(base, 0.18, "sawtooth", 0.07, base * 1.9);
    setTimeout(() => playTone(base * 1.5, 0.16, "sine", 0.06, base * 2.2), 55);
  }
  function sfxHit() {
    playTone(170, 0.28, "sawtooth", 0.12, 48);
    playTone(95, 0.22, "square", 0.08, 35);
  }

  // Game Dimensions & Road
  let W = 800;
  let H = 560;
  const LANES = 4;
  let roadX = 140;
  let roadW = 520;
  let laneW = roadW / LANES;

  // Road & Background Scenery Props
  let props = [];

  function initProps() {
    props = [];
    for (let y = -60; y < H + 80; y += 110) {
      props.push({ side: -1, y, kind: Math.random() < 0.65 ? "tree" : "lamp", hue: Math.random() * 60 });
      props.push({ side: 1, y: y + 40, kind: Math.random() < 0.65 ? "tree" : "lamp", hue: Math.random() * 60 });
    }
  }

  function resize() {
    const rect = canvas.parentElement.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = Math.max(320, Math.floor(rect.width));
    H = Math.max(360, Math.floor(rect.height));
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    roadW = Math.min(W * 0.72, 540);
    roadX = (W - roadW) / 2;
    laneW = roadW / LANES;

    if (player) {
      player.y = H - 105;
      player.x = Math.max(roadX + player.w / 2 + 8, Math.min(roadX + roadW - player.w / 2 - 8, player.x));
    }
    initProps();
  }

  // State
  let running = false;
  let rafId = null;
  let lastTime = 0;

  let score = 0;
  let bestScore = Number(localStorage.getItem("colorBoostBest") || 0);
  let distance = 0;
  let combo = 1;
  let maxCombo = 1;
  let lives = 3;
  let baseSpeed = 360;
  let speed = 360;
  let boostTimer = 0;
  let superBoostTimer = 0;
  let invulnTimer = 0;
  let shakeTimer = 0;
  let mismatchFlash = 0;
  let roadOffset = 0;

  let spawnTimer = 0;
  let gateTimer = 0;

  let entities = [];
  let particles = [];
  let popups = [];
  let speedLines = [];

  const player = {
    x: W / 2,
    y: H - 105,
    w: 44,
    h: 74,
    vx: 0,
    vy: 0,
    colorIdx: 0,
    tilt: 0,
  };

  // Input
  const keys = { left: false, right: false, up: false, down: false };

  function setColor(idx) {
    if (idx === player.colorIdx) return;
    player.colorIdx = ((idx % COLORS.length) + COLORS.length) % COLORS.length;
    colorBtns.forEach((btn, i) => btn.classList.toggle("active", i === player.colorIdx));
    if (running) {
      sfxSwitch();
      spawnBurst(player.x, player.y, COLORS[player.colorIdx].hex, 10, 120);
    }
  }

  function activateSuperBoost() {
    if (!running || superBoostTimer > 0) return;
    if (boostTimer < 2.2) return; // Must be fully charged (100%)
    superBoostTimer = 3.0;
    boostTimer = 0;
    shakeTimer = 0.2;
    sfxBoost(12);
    spawnBurst(player.x, player.y, "#ffffff", 32, 340);
    addPopup(player.x, player.y - 34, "HYPER BOOST!", "#ffd43b");
  }

  window.addEventListener("keydown", (e) => {
    const code = e.code;
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space"].includes(code)) {
      e.preventDefault();
    }
    if (code === "ArrowLeft" || code === "KeyA") keys.left = true;
    if (code === "ArrowRight" || code === "KeyD") keys.right = true;
    if (code === "ArrowUp" || code === "KeyW") keys.up = true;
    if (code === "ArrowDown" || code === "KeyS") keys.down = true;

    if (running) {
      if (code === "Space" || code === "KeyE") setColor(player.colorIdx + 1);
      if (code === "KeyQ") setColor(player.colorIdx - 1);
      if (code === "KeyB" || code === "ShiftLeft" || code === "ShiftRight") activateSuperBoost();
      if (code === "Digit1" || code === "KeyZ") setColor(0);
      if (code === "Digit2" || code === "KeyX") setColor(1);
      if (code === "Digit3" || code === "KeyC") setColor(2);
      if (code === "Digit4" || code === "KeyV") setColor(3);
    } else if (code === "Enter" || code === "Space") {
      startGame();
    }
  });

  window.addEventListener("keyup", (e) => {
    const code = e.code;
    if (code === "ArrowLeft" || code === "KeyA") keys.left = false;
    if (code === "ArrowRight" || code === "KeyD") keys.right = false;
    if (code === "ArrowUp" || code === "KeyW") keys.up = false;
    if (code === "ArrowDown" || code === "KeyS") keys.down = false;
  });

  // Touch & Button Controls
  function bindHold(el, prop) {
    el.addEventListener("pointerdown", (e) => { e.preventDefault(); keys[prop] = true; });
    el.addEventListener("pointerup", () => { keys[prop] = false; });
    el.addEventListener("pointerleave", () => { keys[prop] = false; });
    el.addEventListener("pointercancel", () => { keys[prop] = false; });
  }
  bindHold(leftBtn, "left");
  bindHold(rightBtn, "right");

  colorBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      ensureAudio();
      setColor(Number(btn.dataset.color));
    });
  });

  muteBtn.addEventListener("click", () => {
    muted = !muted;
    muteBtn.textContent = muted ? "🔇" : "🔊";
  });

  boostFill.parentElement.addEventListener("click", activateSuperBoost);

  levelBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      selectedLevel = btn.dataset.level;
      levelBtns.forEach((b) => b.classList.toggle("active", b === btn));
    });
  });

  instructionsBtn.addEventListener("click", () => {
    startOverlay.classList.remove("visible");
    instructionsOverlay.classList.add("visible");
  });

  backToMenuBtn.addEventListener("click", () => {
    instructionsOverlay.classList.remove("visible");
    startOverlay.classList.add("visible");
  });

  startBtn.addEventListener("click", startGame);
  restartBtn.addEventListener("click", startGame);

  // Helpers
  function laneCenter(lane) {
    return roadX + laneW * lane + laneW / 2;
  }

  function spawnBurst(x, y, color, count = 18, force = 220) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (0.35 + Math.random() * 0.75) * force;
      particles.push({
        x, y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: 0.35 + Math.random() * 0.3,
        maxLife: 0.65,
        size: 2.5 + Math.random() * 3.5,
        color,
      });
    }
  }

  function addPopup(x, y, text, color) {
    popups.push({ x, y, text, color, life: 0.9, maxLife: 0.9 });
  }

  function spawnEntity() {
    const lane = Math.floor(Math.random() * LANES);
    const x = laneCenter(lane);
    const roll = Math.random();

    if (roll < 0.48) {
      // Rival car
      const rivalColors = ["#ff4757", "#ffa502", "#9c88ff", "#eccc68", "#a4b0be"];
      entities.push({
        type: "car",
        lane,
        x,
        y: -90,
        w: 42,
        h: 72,
        speedOffset: 90 + Math.random() * 110,
        color: rivalColors[Math.floor(Math.random() * rivalColors.length)],
      });
    } else {
      // Color Orb (Boost pickup)
      const colorIdx = Math.floor(Math.random() * COLORS.length);
      entities.push({
        type: "orb",
        lane,
        x,
        y: -50,
        r: 20,
        colorIdx,
        pulse: Math.random() * Math.PI * 2,
      });
    }
  }

  function spawnGate() {
    // Spawn a full row of shuffled Red, Blue, Green, and Yellow gates across the 4 lanes
    const order = [0, 1, 2, 3].sort(() => Math.random() - 0.5);
    for (let lane = 0; lane < LANES; lane++) {
      entities.push({
        type: "gate",
        lane,
        x: laneCenter(lane),
        y: -36,
        w: laneW - 14,
        h: 24,
        colorIdx: order[lane],
        hit: false,
      });
    }
  }

  function resetGame() {
    score = 0;
    distance = 0;
    combo = 1;
    maxCombo = 1;
    lives = 3;
    const lvl = LEVELS[selectedLevel] || LEVELS.easy;
    baseSpeed = lvl.baseSpeed;
    speed = lvl.baseSpeed;
    boostTimer = 0;
    superBoostTimer = 0;
    invulnTimer = 0;
    shakeTimer = 0;
    roadOffset = 0;
    spawnTimer = 0.5;
    gateTimer = 2.6;
    entities = [];
    particles = [];
    popups = [];
    speedLines = [];

    player.x = laneCenter(1) + laneW / 2;
    player.y = H - 105;
    player.vx = 0;
    player.vy = 0;
    player.tilt = 0;
    setColor(0);
    updateHUD();
  }

  function startGame() {
    ensureAudio();
    resize();
    resetGame();
    running = true;
    startOverlay.classList.remove("visible");
    gameOverOverlay.classList.remove("visible");
    lastTime = performance.now();
    cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(loop);
  }

  function endGame() {
    running = false;
    if (score > bestScore) {
      bestScore = Math.floor(score);
      localStorage.setItem("colorBoostBest", String(bestScore));
    }
    finalScore.textContent = Math.floor(score).toLocaleString();
    finalBest.textContent = bestScore.toLocaleString();
    finalDist.textContent = `${Math.floor(distance)} m`;
    finalCombo.textContent = `x${maxCombo}`;
    updateHUD();
    gameOverOverlay.classList.add("visible");
  }

  function updateHUD() {
    scoreVal.textContent = Math.floor(score).toLocaleString();
    bestVal.textContent = bestScore.toLocaleString();
    comboVal.textContent = `x${combo}`;
    speedVal.innerHTML = `${Math.round(speed * 0.42)} <small>km/h</small>`;
    livesVal.textContent = "♥".repeat(Math.max(0, lives)) + "♡".repeat(Math.max(0, 3 - lives));
    const pct = Math.round(Math.min(100, (boostTimer / 2.2) * 100));
    boostFill.style.width = `${superBoostTimer > 0 ? Math.round((superBoostTimer / 3.0) * 100) : pct}%`;
    if (boostPct) {
      boostPct.textContent = superBoostTimer > 0 ? "HYPER!" : pct >= 100 ? "READY (B)" : `${pct}%`;
    }
    boostFill.parentElement.classList.toggle("ready", pct >= 100 && superBoostTimer <= 0);
  }

  function rectOverlap(ax, ay, aw, ah, bx, by, bw, bh) {
    return (
      Math.abs(ax - bx) * 2 < aw + bw &&
      Math.abs(ay - by) * 2 < ah + bh
    );
  }

  function applyBoost(x, y, points, label) {
    boostTimer = Math.min(2.2, boostTimer + 1.15);
    combo = Math.min(12, combo + 1);
    maxCombo = Math.max(maxCombo, combo);
    const gained = points * combo;
    score += gained;
    sfxBoost(combo);
    spawnBurst(x, y, COLORS[player.colorIdx].hex, 24, 280);
    addPopup(x, y - 24, `+${gained} ${label}`, COLORS[player.colorIdx].hex);
  }

  function applyDamage(x, y, reason) {
    if (invulnTimer > 0) return;
    lives -= 1;
    combo = 1;
    boostTimer = 0;
    invulnTimer = 1.4;
    shakeTimer = 0.28;
    mismatchFlash = 0.35;
    sfxHit();
    spawnBurst(x, y, "#ff4757", 26, 260);
    addPopup(x, y - 24, reason, "#ff4757");
    if (lives <= 0) {
      updateHUD();
      endGame();
    }
  }

  // Update Loop
  function update(dt) {
    // Difficulty ramp
    const lvl = LEVELS[selectedLevel] || LEVELS.easy;
    baseSpeed = Math.min(lvl.maxSpeed, lvl.baseSpeed + distance * 0.08);
    const gasMod = keys.up ? 110 : keys.down ? -140 : 0;
    const boostMod = superBoostTimer > 0 ? 380 : boostTimer > 0 ? 230 : 0;
    const targetSpeed = Math.max(200, baseSpeed + gasMod + boostMod);
    speed += (targetSpeed - speed) * Math.min(1, dt * 6);

    if (superBoostTimer > 0) {
      superBoostTimer = Math.max(0, superBoostTimer - dt);
      if (Math.random() < 0.85) {
        const c = COLORS[Math.floor(Math.random() * COLORS.length)].hex;
        particles.push({
          x: player.x + (Math.random() - 0.5) * 28,
          y: player.y + player.h / 2,
          vx: (Math.random() - 0.5) * 90,
          vy: 180 + Math.random() * 140,
          life: 0.45,
          maxLife: 0.45,
          size: 3.5 + Math.random() * 3.5,
          color: c,
        });
      }
    }
    if (boostTimer > 0) boostTimer = Math.max(0, boostTimer - dt);
    if (invulnTimer > 0) invulnTimer = Math.max(0, invulnTimer - dt);
    if (shakeTimer > 0) shakeTimer = Math.max(0, shakeTimer - dt);
    if (mismatchFlash > 0) mismatchFlash = Math.max(0, mismatchFlash - dt);

    distance += (speed * dt) / 10;
    score += (speed * dt) * (boostTimer > 0 ? 0.08 : 0.04);
    roadOffset = (roadOffset + speed * dt) % 80;

    // Scroll roadside scenery props
    for (const p of props) {
      p.y += speed * dt;
      if (p.y > H + 80) {
        p.y = -80 - Math.random() * 40;
        p.kind = Math.random() < 0.65 ? "tree" : "lamp";
      }
    }

    // Player steering (left/right & forward/backward)
    const steerAccel = 1900;
    const maxVx = 460;
    const maxVy = 360;
    if (keys.left) player.vx -= steerAccel * dt;
    else if (keys.right) player.vx += steerAccel * dt;
    else player.vx *= Math.pow(0.001, dt);

    if (keys.up) player.vy -= steerAccel * dt;
    else if (keys.down) player.vy += steerAccel * dt;
    else player.vy *= Math.pow(0.001, dt);

    player.vx = Math.max(-maxVx, Math.min(maxVx, player.vx));
    player.vy = Math.max(-maxVy, Math.min(maxVy, player.vy));
    player.x += player.vx * dt;
    player.y += player.vy * dt;
    player.tilt = (player.vx / maxVx) * 0.14;

    const minX = roadX + player.w / 2 + 8;
    const maxX = roadX + roadW - player.w / 2 - 8;
    const minY = player.h / 2 + 18;
    const maxY = H - player.h / 2 - 18;
    if (player.x < minX) { player.x = minX; player.vx = 0; }
    if (player.x > maxX) { player.x = maxX; player.vx = 0; }
    if (player.y < minY) { player.y = minY; player.vy = 0; }
    if (player.y > maxY) { player.y = maxY; player.vy = 0; }

    // Spawning
    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnEntity();
      const pace = Math.max(0.42, 0.95 - distance * 0.00018);
      spawnTimer = pace + Math.random() * 0.35;
    }

    gateTimer -= dt;
    if (gateTimer <= 0) {
      spawnGate();
      gateTimer = Math.max(2.2, 4.0 - distance * 0.0004);
    }

    // Speed lines during boost
    if (boostTimer > 0 && Math.random() < 0.7) {
      speedLines.push({
        x: roadX + Math.random() * roadW,
        y: -40,
        len: 40 + Math.random() * 65,
        color: COLORS[player.colorIdx].hex,
      });
    }
    for (let i = speedLines.length - 1; i >= 0; i--) {
      speedLines[i].y += speed * 1.9 * dt;
      if (speedLines[i].y > H + 80) speedLines.splice(i, 1);
    }

    // Update entities & collisions
    for (let i = entities.length - 1; i >= 0; i--) {
      const e = entities[i];
      if (e.type === "car") {
        e.y += (speed - e.speedOffset) * dt;
        if (rectOverlap(player.x, player.y, player.w - 8, player.h - 10, e.x, e.y, e.w - 6, e.h - 8)) {
          applyDamage(player.x, player.y, "CRASH!");
          entities.splice(i, 1);
          continue;
        }
      } else if (e.type === "orb") {
        e.y += speed * dt;
        e.pulse += dt * 7;
        if (rectOverlap(player.x, player.y, player.w, player.h, e.x, e.y, e.r * 1.8, e.r * 1.8)) {
          if (e.colorIdx === player.colorIdx) {
            applyBoost(e.x, e.y, 150, "BOOST!");
          } else {
            combo = 1;
            score = Math.max(0, score - 50);
            addPopup(e.x, e.y - 20, "WRONG COLOR", "#ffd166");
            spawnBurst(e.x, e.y, COLORS[e.colorIdx].hex, 10, 140);
          }
          entities.splice(i, 1);
          continue;
        }
      } else if (e.type === "gate") {
        e.y += speed * dt;
        if (!e.hit && rectOverlap(player.x, player.y, player.w, player.h * 0.6, e.x, e.y, e.w, e.h)) {
          e.hit = true;
          if (e.colorIdx === player.colorIdx) {
            applyBoost(e.x, e.y, 250, "GATE BOOST!");
          } else {
            applyDamage(e.x, e.y, "MISMATCH!");
          }
        }
      }

      if (e.y > H + 120) entities.splice(i, 1);
    }

    // Particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) particles.splice(i, 1);
    }

    // Popups
    for (let i = popups.length - 1; i >= 0; i--) {
      const pop = popups[i];
      pop.y -= 55 * dt;
      pop.life -= dt;
      if (pop.life <= 0) popups.splice(i, 1);
    }

    updateHUD();
  }

  // Rendering
  function drawRoad() {
    // Colorful gradient background (vibrant emerald-teal terrain to horizon glow)
    const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
    bgGrad.addColorStop(0, "#1d1145");
    bgGrad.addColorStop(0.28, "#0f4c5c");
    bgGrad.addColorStop(1, "#137a55");
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // Scrolling turf stripes for speed sensation
    const stripeH = 40;
    const stripeOffset = (roadOffset * 1.0) % (stripeH * 2);
    ctx.fillStyle = "rgba(255, 255, 255, 0.06)";
    for (let y = -stripeH * 2 + stripeOffset; y < H + stripeH; y += stripeH * 2) {
      ctx.fillRect(0, y, roadX, stripeH);
      ctx.fillRect(roadX + roadW, y, W - (roadX + roadW), stripeH);
    }

    // Main asphalt road
    const roadGrad = ctx.createLinearGradient(roadX, 0, roadX + roadW, 0);
    roadGrad.addColorStop(0, "#232a3d");
    roadGrad.addColorStop(0.5, "#2f3852");
    roadGrad.addColorStop(1, "#232a3d");
    ctx.fillStyle = roadGrad;
    ctx.fillRect(roadX, 0, roadW, H);

    // Alternating racing curbs along both road edges
    const curbW = 12;
    const curbH = 40;
    const curbOffset = (roadOffset) % (curbH * 2);
    for (let y = -curbH * 2 + curbOffset; y < H + curbH; y += curbH) {
      const idx = Math.floor((y - curbOffset) / curbH);
      ctx.fillStyle = idx % 2 === 0 ? "#ff4757" : "#f8fafc";
      ctx.fillRect(roadX - curbW, y, curbW, curbH);
      ctx.fillRect(roadX + roadW, y, curbW, curbH);
    }

    // Thin active-color neon trim inside the curbs
    const activeColor = COLORS[player.colorIdx].hex;
    ctx.fillStyle = activeColor;
    ctx.globalAlpha = 0.85;
    ctx.fillRect(roadX, 0, 4, H);
    ctx.fillRect(roadX + roadW - 4, 0, 4, H);
    ctx.globalAlpha = 1;

    // Dashed lane dividers
    ctx.strokeStyle = "rgba(255, 255, 255, 0.45)";
    ctx.lineWidth = 4;
    ctx.setLineDash([36, 44]);
    ctx.lineDashOffset = -roadOffset;
    for (let l = 1; l < LANES; l++) {
      const lx = roadX + laneW * l;
      ctx.beginPath();
      ctx.moveTo(lx, 0);
      ctx.lineTo(lx, H);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Roadside trees & glowing lamps
    for (const p of props) {
      const margin = Math.max(24, Math.min(54, roadX * 0.45));
      const px = p.side === -1 ? roadX - margin - 8 : roadX + roadW + margin + 8;
      if (px < -30 || px > W + 30) continue;

      if (p.kind === "tree") {
        // Tree shadow
        ctx.fillStyle = "rgba(0, 0, 0, 0.25)";
        ctx.beginPath();
        ctx.ellipse(px + 6, p.y + 8, 18, 12, 0, 0, Math.PI * 2);
        ctx.fill();
        // Colorful canopy
        ctx.fillStyle = p.hue > 30 ? "#2ed573" : "#1dd1a1";
        ctx.beginPath();
        ctx.arc(px, p.y, 18, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#7bed9f";
        ctx.beginPath();
        ctx.arc(px - 5, p.y - 5, 9, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Glowing trackside lamp post
        ctx.fillStyle = "#94a3b8";
        ctx.fillRect(px - 3, p.y - 3, 6, 16);
        ctx.save();
        ctx.shadowColor = activeColor;
        ctx.shadowBlur = 16;
        ctx.fillStyle = activeColor;
        ctx.beginPath();
        ctx.arc(px, p.y, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  }

  function drawPlayerCar(x, y, w, h, color, tilt = 0) {
    const t = performance.now() * 0.001;
    const isBoost = boostTimer > 0;
    const steerAngle = tilt * 1.4;

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(tilt);

    // Soft ground shadow
    ctx.fillStyle = "rgba(0, 0, 0, 0.42)";
    ctx.beginPath();
    ctx.roundRect(-w / 2 + 5, -h / 2 + 8, w, h, 12);
    ctx.fill();

    // Headlight cones
    const beamLen = isBoost ? 140 : 95;
    const beamGrad = ctx.createLinearGradient(0, -h / 2, 0, -h / 2 - beamLen);
    beamGrad.addColorStop(0, "rgba(255, 250, 205, 0.32)");
    beamGrad.addColorStop(1, "rgba(255, 250, 205, 0)");
    ctx.fillStyle = beamGrad;
    [-w * 0.3, w * 0.3].forEach((hx) => {
      ctx.beginPath();
      ctx.moveTo(hx - 4, -h / 2 + 2);
      ctx.lineTo(hx - 22, -h / 2 - beamLen);
      ctx.lineTo(hx + 22, -h / 2 - beamLen);
      ctx.lineTo(hx + 4, -h / 2 + 2);
      ctx.closePath();
      ctx.fill();
    });

    // Twin animated exhaust flames
    const flameBase = isBoost ? 28 : 10;
    const flicker = Math.sin(t * 48) * 5 + Math.random() * (isBoost ? 14 : 6);
    [-w * 0.22, w * 0.22].forEach((ex) => {
      const fl = flameBase + flicker;
      const fGrad = ctx.createLinearGradient(ex, h / 2 - 2, ex, h / 2 + fl);
      fGrad.addColorStop(0, "#ffffff");
      fGrad.addColorStop(0.4, color);
      fGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
      ctx.fillStyle = fGrad;
      ctx.beginPath();
      ctx.moveTo(ex - 5, h / 2 - 2);
      ctx.lineTo(ex, h / 2 + fl);
      ctx.lineTo(ex + 5, h / 2 - 2);
      ctx.closePath();
      ctx.fill();
    });

    // Boost energy aura
    if (isBoost) {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.45 + Math.sin(t * 18) * 0.2;
      ctx.lineWidth = 3;
      ctx.shadowColor = color;
      ctx.shadowBlur = 24;
      ctx.beginPath();
      ctx.roundRect(-w / 2 - 7, -h / 2 - 7, w + 14, h + 14, 16);
      ctx.stroke();
      ctx.restore();
    }

    // Wheels (front wheels turn with steering)
    const wheelW = 8;
    const wheelH = 16;
    ctx.fillStyle = "#0b0f1a";
    // Rear wheels
    ctx.fillRect(-w / 2 - 3, h * 0.14, wheelW, wheelH);
    ctx.fillRect(w / 2 - wheelW + 3, h * 0.14, wheelW, wheelH);
    // Front wheels
    [-w / 2 + 1, w / 2 - 1].forEach((wx) => {
      ctx.save();
      ctx.translate(wx, -h * 0.24);
      ctx.rotate(steerAngle);
      ctx.fillRect(-wheelW / 2, -wheelH / 2, wheelW, wheelH);
      ctx.restore();
    });

    // Main sculpted chassis with metallic gradient
    ctx.save();
    ctx.shadowColor = color;
    ctx.shadowBlur = isBoost ? 28 : 16;
    const bodyGrad = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
    bodyGrad.addColorStop(0, "#101828");
    bodyGrad.addColorStop(0.22, color);
    bodyGrad.addColorStop(0.5, "#ffffff");
    bodyGrad.addColorStop(0.78, color);
    bodyGrad.addColorStop(1, "#101828");
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.moveTo(-w * 0.34, -h / 2);
    ctx.quadraticCurveTo(0, -h / 2 - 7, w * 0.34, -h / 2);
    ctx.lineTo(w / 2, -h * 0.16);
    ctx.lineTo(w / 2, h * 0.38);
    ctx.quadraticCurveTo(w * 0.45, h / 2, w * 0.28, h / 2);
    ctx.lineTo(-w * 0.28, h / 2);
    ctx.quadraticCurveTo(-w * 0.45, h / 2, -w / 2, h * 0.38);
    ctx.lineTo(-w / 2, -h * 0.16);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Center racing stripe
    ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
    ctx.fillRect(-3.5, -h / 2 + 2, 7, h - 6);

    // Side air intakes
    ctx.fillStyle = "rgba(10, 14, 28, 0.72)";
    ctx.fillRect(-w * 0.42, -4, 6, 22);
    ctx.fillRect(w * 0.42 - 6, -4, 6, 22);

    // Tinted panoramic cockpit & specular shine
    ctx.fillStyle = "rgba(8, 13, 26, 0.92)";
    ctx.beginPath();
    ctx.roundRect(-w * 0.31, -h * 0.24, w * 0.62, h * 0.44, 9);
    ctx.fill();

    ctx.fillStyle = "rgba(255, 255, 255, 0.28)";
    ctx.beginPath();
    ctx.roundRect(-w * 0.22, -h * 0.19, w * 0.18, h * 0.18, 4);
    ctx.fill();

    // Rear spoiler wing
    ctx.fillStyle = "#0b1120";
    ctx.beginPath();
    ctx.roundRect(-w / 2 - 2, h / 2 - 12, w + 4, 8, 3);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.fillRect(-w / 2, h / 2 - 10, w, 2.5);

    // Headlights & Taillights
    ctx.fillStyle = "#fff9c4";
    ctx.fillRect(-w * 0.34, -h / 2 + 2, 9, 4.5);
    ctx.fillRect(w * 0.34 - 9, -h / 2 + 2, 9, 4.5);

    ctx.fillStyle = "#ff4757";
    ctx.fillRect(-w * 0.36, h / 2 - 3, 10, 3);
    ctx.fillRect(w * 0.36 - 10, h / 2 - 3, 10, 3);

    ctx.restore();
  }

  function drawCar(x, y, w, h, color, tilt = 0, isPlayer = false) {
    if (isPlayer) {
      drawPlayerCar(x, y, w, h, color, tilt);
      return;
    }
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(tilt);

    if (isPlayer) {
      ctx.shadowColor = color;
      ctx.shadowBlur = boostTimer > 0 ? 28 : 16;
    }

    // Body
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(-w / 2, -h / 2, w, h, 10);
    ctx.fill();

    // Windshield & cabin
    ctx.shadowBlur = 0;
    ctx.fillStyle = "rgba(10, 14, 28, 0.88)";
    ctx.beginPath();
    ctx.roundRect(-w * 0.34, -h * 0.22, w * 0.68, h * 0.48, 6);
    ctx.fill();

    // Headlights
    ctx.fillStyle = "#fff9c4";
    ctx.fillRect(-w * 0.36, -h / 2 + 2, w * 0.2, 5);
    ctx.fillRect(w * 0.16, -h / 2 + 2, w * 0.2, 5);

    // Boost exhaust flame
    if (isPlayer && boostTimer > 0) {
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.moveTo(-10, h / 2);
      ctx.lineTo(0, h / 2 + 26 + Math.random() * 14);
      ctx.lineTo(10, h / 2);
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();
  }

  function render() {
    ctx.save();
    if (shakeTimer > 0) {
      const mag = shakeTimer * 24;
      ctx.translate((Math.random() - 0.5) * mag, (Math.random() - 0.5) * mag);
    }

    drawRoad();

    // Speed lines
    ctx.lineWidth = 2;
    for (const s of speedLines) {
      ctx.strokeStyle = s.color;
      ctx.globalAlpha = 0.35;
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(s.x, s.y + s.len);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Entities
    for (const e of entities) {
      if (e.type === "gate") {
        const c = COLORS[e.colorIdx];
        ctx.save();
        ctx.shadowColor = c.hex;
        ctx.shadowBlur = 18;
        ctx.fillStyle = e.hit ? "rgba(255,255,255,0.2)" : c.hex;
        ctx.globalAlpha = e.hit ? 0.35 : 0.85;
        ctx.beginPath();
        ctx.roundRect(e.x - e.w / 2, e.y - e.h / 2, e.w, e.h, 8);
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.fillStyle = "#080c18";
        ctx.font = "bold 11px Segoe UI, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(c.name, e.x, e.y);
        ctx.restore();
      } else if (e.type === "orb") {
        const c = COLORS[e.colorIdx];
        const r = e.r + Math.sin(e.pulse) * 2.5;
        ctx.save();
        ctx.shadowColor = c.hex;
        ctx.shadowBlur = 20;
        ctx.fillStyle = c.hex;
        ctx.beginPath();
        ctx.arc(e.x, e.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.globalAlpha = 0.7;
        ctx.beginPath();
        ctx.arc(e.x - r * 0.25, e.y - r * 0.25, r * 0.28, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (e.type === "car") {
        drawCar(e.x, e.y, e.w, e.h, e.color, 0, false);
      }
    }

    // Player car (blink when invulnerable)
    if (!(invulnTimer > 0 && Math.floor(invulnTimer * 14) % 2 === 0)) {
      drawCar(player.x, player.y, player.w, player.h, COLORS[player.colorIdx].hex, player.tilt, true);
    }

    // Particles
    for (const p of particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Popups
    ctx.font = "900 16px Segoe UI, sans-serif";
    ctx.textAlign = "center";
    for (const pop of popups) {
      ctx.globalAlpha = Math.max(0, pop.life / pop.maxLife);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, pop.x, pop.y);
    }
    ctx.globalAlpha = 1;

    // Red flash vignette on mismatch / crash
    if (mismatchFlash > 0) {
      ctx.fillStyle = `rgba(255, 59, 92, ${mismatchFlash * 0.55})`;
      ctx.fillRect(0, 0, W, H);
    }

    ctx.restore();
  }

  function loop(now) {
    if (!running) return;
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;
    update(dt);
    render();
    rafId = requestAnimationFrame(loop);
  }

  // Initial setup
  window.addEventListener("resize", resize);
  resize();
  bestVal.textContent = bestScore.toLocaleString();
  player.x = laneCenter(1) + laneW / 2;
  render();
})();
