// Log a message to the console to ensure the script is linked correctly
console.log('JavaScript file is linked correctly.');
// ─── CONFIG ─────────────────────────────────────────────────────────────────
const COLS = 27;
const ROWS = 23;
const CELL = 22;
const W = COLS * CELL;
const H = ROWS * CELL;
const TIME_OPTIONS = [
  { label: '30s', secs: 30 },
  { label: '1 min', secs: 60 },
  { label: '2 min', secs: 120 },
  { label: '5 min', secs: 300 },
];

// ─── STATE ───────────────────────────────────────────────────────────────────
let maze = [], playerPos = {}, starPos = {}, score = 0;
let totalTime = 60, timeLeft = 60;
let timerInterval = null, running = false;
let highScores = JSON.parse(localStorage.getItem('mazr_hs') || '{}');
let selectedSecs = 60;
let collectAnim = 0; // frames for star collect animation
let confettiCleanupTimeout = null;

// ─── CANVAS ──────────────────────────────────────────────────────────────────
const canvas = document.getElementById('mazeCanvas');
const ctx = canvas.getContext('2d');
canvas.width = W;
canvas.height = H;

// Load water can image
const waterCanImg = new Image();
waterCanImg.src = 'img/water-can-transparent.png';
const confettiLayer = document.getElementById('confettiLayer');

// ─── MAZE GENERATION (recursive backtracker) ─────────────────────────────────
function generateMaze() {
  // cells: 0=wall, 1=path
  const grid = Array.from({length: ROWS}, () => new Array(COLS).fill(0));

  function carve(r, c) {
    const dirs = shuffle([[0,2],[2,0],[0,-2],[-2,0]]);
    for (const [dr, dc] of dirs) {
      const nr = r + dr, nc = c + dc;
      if (nr > 0 && nr < ROWS-1 && nc > 0 && nc < COLS-1 && grid[nr][nc] === 0) {
        grid[r + dr/2][c + dc/2] = 1;
        grid[nr][nc] = 1;
        carve(nr, nc);
      }
    }
  }

  // start from odd cell
  grid[1][1] = 1;
  carve(1, 1);

  // ensure border walls
  for (let r = 0; r < ROWS; r++) { grid[r][0] = 0; grid[r][COLS-1] = 0; }
  for (let c = 0; c < COLS; c++) { grid[0][c] = 0; grid[ROWS-1][c] = 0; }

  return grid;
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function getPathCells() {
  const cells = [];
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++)
      if (maze[r][c] === 1) cells.push({r, c});
  return cells;
}

function randomPathCell(exclude) {
  const cells = getPathCells().filter(p => !(p.r === exclude.r && p.c === exclude.c));
  // Pick one with some minimum distance from exclude
  let far = cells.filter(p => Math.abs(p.r - exclude.r) + Math.abs(p.c - exclude.c) > 10);
  if (!far.length) far = cells;
  return far[Math.floor(Math.random() * far.length)];
}

// ─── DRAWING ─────────────────────────────────────────────────────────────────
const WALL_COLOR = '#FF902A';
const PATH_COLOR = '#2E9DF7';
const GRID_COLOR = '#161624';

let starAnimFrame = 0;

function draw() {
  ctx.clearRect(0, 0, W, H);

  // Background
  ctx.fillStyle = PATH_COLOR;
  ctx.fillRect(0, 0, W, H);

  // Walls
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (maze[r][c] === 0) {
        ctx.fillStyle = WALL_COLOR;
        ctx.fillRect(c * CELL, r * CELL, CELL, CELL);
        // subtle edge highlight
        ctx.strokeStyle = '#222234';
        ctx.lineWidth = 0.5;
        ctx.strokeRect(c * CELL + 0.5, r * CELL + 0.5, CELL - 1, CELL - 1);
      }
    }
  }

  // Star glow
  starAnimFrame += 0.04;
  const pulse = Math.sin(starAnimFrame) * 0.3 + 0.7;
  const sx = starPos.c * CELL + CELL / 2;
  const sy = starPos.r * CELL + CELL / 2;
  const glowR = CELL * 1.6 * pulse;

  const grd = ctx.createRadialGradient(sx, sy, 0, sx, sy, glowR);
  grd.addColorStop(0, 'rgba(255,215,0,0.35)');
  grd.addColorStop(1, 'rgba(255,215,0,0)');
  ctx.fillStyle = grd;
  ctx.beginPath();
  ctx.arc(sx, sy, glowR, 0, Math.PI * 2);
  ctx.fill();

  // Draw water can image (no pulse, just glow)
  const imgSize = CELL * 0.9;
  if (waterCanImg.complete) {
    ctx.drawImage(waterCanImg, sx - imgSize, sy - imgSize, imgSize*2, imgSize*2);
  }

  // Player glow
  const px = playerPos.c * CELL + CELL / 2;
  const py = playerPos.r * CELL + CELL / 2;
  const pgrd = ctx.createRadialGradient(px, py, 0, px, py, CELL * 1.2);
  pgrd.addColorStop(0, 'rgba(232,255,71,0.2)');
  pgrd.addColorStop(1, 'rgba(232,255,71,0)');
  ctx.fillStyle = pgrd;
  ctx.beginPath();
  ctx.arc(px, py, CELL * 1.2, 0, Math.PI * 2);
  ctx.fill();

  // Player circle
  ctx.beginPath();
  ctx.arc(px, py, CELL * 0.36, 0, Math.PI * 2);
  ctx.fillStyle = '#e8ff47';
  ctx.fill();
  // Inner dot
  ctx.beginPath();
  ctx.arc(px, py, CELL * 0.14, 0, Math.PI * 2);
  ctx.fillStyle = '#0a0a0f';
  ctx.fill();
}

function gameLoop() {
  draw();
  requestAnimationFrame(gameLoop);
}

// ─── MOVEMENT ────────────────────────────────────────────────────────────────
const keysHeld = {};
let moveInterval = null;

function tryMove(dr, dc) {
  if (!running) return;
  const nr = playerPos.r + dr;
  const nc = playerPos.c + dc;
  if (nr >= 0 && nr < ROWS && nc >= 0 && nc < COLS && maze[nr][nc] === 1) {
    playerPos = {r: nr, c: nc};
    checkCollect();
  }
}

function checkCollect() {
  if (playerPos.r === starPos.r && playerPos.c === starPos.c) {
    score++;
    document.getElementById('scoreDisplay').textContent = score;
    document.getElementById('mazeContainer').classList.add('flash');
    setTimeout(() => document.getElementById('mazeContainer').classList.remove('flash'), 400);
    // Place star somewhere new (player stays)
    starPos = randomPathCell(playerPos);
    starAnimFrame = 0;
  }
}

window.addEventListener('keydown', e => {
  const map = {
    'ArrowUp': [-1,0], 'w': [-1,0], 'W': [-1,0],
    'ArrowDown': [1,0], 's': [1,0], 'S': [1,0],
    'ArrowLeft': [0,-1], 'a': [0,-1], 'A': [0,-1],
    'ArrowRight': [0,1], 'd': [0,1], 'D': [0,1],
  };
  if (map[e.key]) {
    e.preventDefault();
    if (!keysHeld[e.key]) {
      keysHeld[e.key] = true;
      tryMove(...map[e.key]);
    }
  }
});

window.addEventListener('keyup', e => { keysHeld[e.key] = false; });

// Continuous movement while key held
setInterval(() => {
  const map = {
    'ArrowUp': [-1,0], 'w': [-1,0], 'W': [-1,0],
    'ArrowDown': [1,0], 's': [1,0], 'S': [1,0],
    'ArrowLeft': [0,-1], 'a': [0,-1], 'A': [0,-1],
    'ArrowRight': [0,1], 'd': [0,1], 'D': [0,1],
  };
  for (const [key, delta] of Object.entries(map)) {
    if (keysHeld[key]) { tryMove(...delta); break; }
  }
}, 100);

// ─── TIMER ───────────────────────────────────────────────────────────────────
function startTimer() {
  timeLeft = totalTime;
  updateTimerDisplay();
  timerInterval = setInterval(() => {
    timeLeft -= 0.1;
    if (timeLeft <= 0) { timeLeft = 0; endGame(); }
    updateTimerDisplay();
  }, 100);
}

function updateTimerDisplay() {
  const secs = Math.ceil(timeLeft);
  const mins = Math.floor(secs / 60);
  const s = secs % 60;
  document.getElementById('timerDisplay').textContent = mins > 0
    ? `${mins}:${String(s).padStart(2,'0')}`
    : `${secs}s`;

  const pct = timeLeft / totalTime * 100;
  const bar = document.getElementById('timerBar');
  bar.style.width = pct + '%';
  bar.classList.toggle('low', pct < 20);

  const td = document.getElementById('timerDisplay');
  td.classList.toggle('danger', pct < 20);
}

// ─── GAME FLOW ────────────────────────────────────────────────────────────────
function initGame() {
  maze = generateMaze();
  const paths = getPathCells();
  playerPos = paths[Math.floor(Math.random() * paths.length)];
  starPos = randomPathCell(playerPos);
  score = 0;
  starAnimFrame = 0;
  document.getElementById('scoreDisplay').textContent = '0';
}

function startGame() {
  initGame();
  running = true;
  document.getElementById('startOverlay').classList.add('hidden');
  document.getElementById('endOverlay').classList.add('hidden');
  startTimer();
}

function endGame() {
  clearInterval(timerInterval);
  running = false;

  const key = String(selectedSecs);
  const prev = highScores[key] || 0;
  const isNew = score > prev;
  if (isNew) {
    highScores[key] = score;
    localStorage.setItem('mazr_hs', JSON.stringify(highScores));
  }

  document.getElementById('endScore').textContent = score;
  document.getElementById('newHsBadge').classList.toggle('hidden', !isNew);
  document.getElementById('endOverlay').classList.remove('hidden');
  launchConfetti();

  renderHsTable();
  renderHeaderScores();
}

function clearConfetti() {
  if (confettiCleanupTimeout) {
    clearTimeout(confettiCleanupTimeout);
    confettiCleanupTimeout = null;
  }
  confettiLayer.innerHTML = '';
}

function launchConfetti() {
  clearConfetti();

  // Keep this small and readable for beginner students.
  const colors = ['#FFC907', '#2E9DF7', '#8BD1CB', '#4FCB53', '#FF902A', '#F5402C', '#F16061'];
  const pieces = 80;

  for (let i = 0; i < pieces; i++) {
    const piece = document.createElement('span');
    piece.className = 'confetti-piece';
    piece.style.left = `${Math.random() * 100}%`;
    piece.style.background = colors[Math.floor(Math.random() * colors.length)];
    piece.style.setProperty('--delay', `${Math.random() * 450}ms`);
    piece.style.setProperty('--fall', `${1200 + Math.random() * 1200}ms`);
    piece.style.setProperty('--drift', `${-70 + Math.random() * 140}px`);
    confettiLayer.appendChild(piece);
  }

  confettiCleanupTimeout = setTimeout(() => {
    clearConfetti();
  }, 3000);
}

function showStartScreen() {
  clearInterval(timerInterval);
  running = false;
  clearConfetti();

  // Drop held keys so movement does not continue after reset.
  Object.keys(keysHeld).forEach(key => {
    keysHeld[key] = false;
  });

  initGame();
  timeLeft = totalTime;
  updateTimerDisplay();

  document.getElementById('endOverlay').classList.add('hidden');
  document.getElementById('startOverlay').classList.remove('hidden');
}

// ─── HIGH SCORES ──────────────────────────────────────────────────────────────
function renderHsTable() {
  const container = document.getElementById('hsTable');
  container.innerHTML = TIME_OPTIONS.map(opt => {
    const hs = highScores[String(opt.secs)] || 0;
    return `<div class="hs-card">
      <div class="hs-card-label">${opt.label}</div>
      <div class="hs-card-val">${hs}</div>
    </div>`;
  }).join('');
}

function renderHeaderScores() {
  const container = document.getElementById('headerScores');
  const label = TIME_OPTIONS.find(o => o.secs === selectedSecs)?.label || '';
  const hs = highScores[String(selectedSecs)] || 0;
  container.innerHTML = `<div class="hs-item">
    <div class="hs-label">Best (${label})</div>
    <div class="hs-val">${hs}</div>
  </div>`;
}

// ─── UI EVENTS ────────────────────────────────────────────────────────────────
document.querySelectorAll('.time-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.time-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    selectedSecs = parseInt(btn.dataset.secs, 10);
    totalTime = selectedSecs;
    renderHeaderScores();
    if (!running) {
      timeLeft = totalTime;
      updateTimerDisplay();
    }
  });
});

document.getElementById('playBtn').addEventListener('click', () => {
  totalTime = selectedSecs;
  startGame();
});

document.getElementById('restartBtn').addEventListener('click', () => {
  showStartScreen();
});

document.getElementById('backBtn').addEventListener('click', () => {
  showStartScreen();
});

document.getElementById('resetBtn').addEventListener('click', () => {
  showStartScreen();
});

// ─── INIT ────────────────────────────────────────────────────────────────────
initGame();
renderHsTable();
renderHeaderScores();
timeLeft = totalTime;
updateTimerDisplay();
gameLoop();
