const canvas = document.querySelector("#game");
const ctx = canvas.getContext("2d");
const minimap = document.querySelector("#minimap");
const mapCtx = minimap.getContext("2d");
const playerHealthEl = document.querySelector("#playerHealth");
const enemyHealthEl = document.querySelector("#enemyHealth");
const statusTextEl = document.querySelector("#statusText");
const restartButton = document.querySelector("#restart");

const FOV = Math.PI / 3;
const WALL_STEP = 0.025;
const PLAYER_RADIUS = 0.18;
const MOVE_SPEED = 2.55;
const TURN_SPEED = 2.7;
const ENEMY_SPEED = 1.15;
const SHOOT_COOLDOWN = 0.34;
const ENEMY_SHOT_INTERVAL = 1.1;
const ENEMY_DEATH_DURATION = 1.35;
const HEALTH_PICKUP_COUNT = 4;
const HEALTH_PICKUP_AMOUNT = 28;

const arena = [
  "###############",
  "#.............#",
  "#...#.....#...#",
  "#...#.....#...#",
  "#.............#",
  "#.....###.....#",
  "#.............#",
  "#..#.......#..#",
  "#.............#",
  "#.....###.....#",
  "#.............#",
  "#...#.....#...#",
  "#...#.....#...#",
  "#.............#",
  "###############",
];

const keys = new Set();
const depthBuffer = new Array(canvas.width).fill(100);
const hitEffects = [];
const healthPickups = [];

let player;
let enemy;
let gameOver;
let shootTimer;
let lastTime;
let flashTimer;

function resetGame() {
  player = {
    x: 3.5,
    y: 11.5,
    angle: -Math.PI / 2,
    health: 100,
  };

  enemy = {
    x: 11.5,
    y: 3.5,
    angle: Math.PI / 2,
    health: 100,
    shootTimer: ENEMY_SHOT_INTERVAL,
    strafe: 1,
    strafeTimer: 1.4,
    deathTimer: 0,
  };

  gameOver = false;
  shootTimer = 0;
  lastTime = performance.now();
  flashTimer = 0;
  hitEffects.length = 0;
  placeHealthPickups();
  updateHud("Find the opponent");
}

function updateHud(status) {
  playerHealthEl.textContent = Math.max(0, Math.ceil(player.health));
  enemyHealthEl.textContent = Math.max(0, Math.ceil(enemy.health));
  statusTextEl.textContent = status;
}

function isWall(x, y) {
  const gridX = Math.floor(x);
  const gridY = Math.floor(y);

  if (gridY < 0 || gridY >= arena.length || gridX < 0 || gridX >= arena[0].length) {
    return true;
  }

  return arena[gridY][gridX] === "#";
}

function canStandAt(x, y) {
  return (
    !isWall(x - PLAYER_RADIUS, y - PLAYER_RADIUS) &&
    !isWall(x + PLAYER_RADIUS, y - PLAYER_RADIUS) &&
    !isWall(x - PLAYER_RADIUS, y + PLAYER_RADIUS) &&
    !isWall(x + PLAYER_RADIUS, y + PLAYER_RADIUS)
  );
}

function moveActor(actor, dx, dy) {
  const nextX = actor.x + dx;
  const nextY = actor.y + dy;

  if (canStandAt(nextX, actor.y)) {
    actor.x = nextX;
  }

  if (canStandAt(actor.x, nextY)) {
    actor.y = nextY;
  }
}

function normalizeAngle(angle) {
  while (angle < -Math.PI) angle += Math.PI * 2;
  while (angle > Math.PI) angle -= Math.PI * 2;
  return angle;
}

function castRay(angle, maxDistance = 20) {
  const sin = Math.sin(angle);
  const cos = Math.cos(angle);

  for (let distance = WALL_STEP; distance < maxDistance; distance += WALL_STEP) {
    const x = player.x + cos * distance;
    const y = player.y + sin * distance;

    if (isWall(x, y)) {
      return { distance, x, y };
    }
  }

  return { distance: maxDistance, x: player.x + cos * maxDistance, y: player.y + sin * maxDistance };
}

function hasLineOfSight(from, to) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const distance = Math.hypot(dx, dy);
  const steps = Math.max(1, Math.floor(distance / 0.08));

  for (let i = 1; i < steps; i += 1) {
    const t = i / steps;
    if (isWall(from.x + dx * t, from.y + dy * t)) {
      return false;
    }
  }

  return true;
}

function isFarFromActors(x, y) {
  return Math.hypot(x - player.x, y - player.y) > 2.2 && Math.hypot(x - enemy.x, y - enemy.y) > 2.2;
}

function placeHealthPickups() {
  const floorTiles = [];

  for (let y = 1; y < arena.length - 1; y += 1) {
    for (let x = 1; x < arena[y].length - 1; x += 1) {
      if (arena[y][x] === "." && isFarFromActors(x + 0.5, y + 0.5)) {
        floorTiles.push({ x: x + 0.5, y: y + 0.5 });
      }
    }
  }

  healthPickups.length = 0;

  while (healthPickups.length < HEALTH_PICKUP_COUNT && floorTiles.length > 0) {
    const index = Math.floor(Math.random() * floorTiles.length);
    const [tile] = floorTiles.splice(index, 1);
    healthPickups.push({ ...tile, pulse: Math.random() * Math.PI * 2, active: true });
  }
}

function updatePlayer(dt) {
  const isStrafing = keys.has("ShiftLeft") || keys.has("ShiftRight");

  if (keys.has("ArrowLeft") && !isStrafing) {
    player.angle -= TURN_SPEED * dt;
  }

  if (keys.has("ArrowRight") && !isStrafing) {
    player.angle += TURN_SPEED * dt;
  }

  const direction =
    (keys.has("ArrowUp") ? 1 : 0) -
    (keys.has("ArrowDown") ? 1 : 0);
  const strafeDirection =
    isStrafing ? (keys.has("ArrowRight") ? 1 : 0) - (keys.has("ArrowLeft") ? 1 : 0) : 0;

  if (direction !== 0) {
    const distance = direction * MOVE_SPEED * dt;
    moveActor(player, Math.cos(player.angle) * distance, Math.sin(player.angle) * distance);
  }

  if (strafeDirection !== 0) {
    const strafeAngle = player.angle + Math.PI / 2;
    const distance = strafeDirection * MOVE_SPEED * dt;
    moveActor(player, Math.cos(strafeAngle) * distance, Math.sin(strafeAngle) * distance);
  }

  player.angle = normalizeAngle(player.angle);
}

function updateEnemy(dt) {
  if (enemy.health <= 0 || gameOver) {
    return;
  }

  const dx = player.x - enemy.x;
  const dy = player.y - enemy.y;
  const distance = Math.hypot(dx, dy);
  const targetAngle = Math.atan2(dy, dx);
  const canSeePlayer = hasLineOfSight(enemy, player);

  enemy.angle = targetAngle;
  enemy.strafeTimer -= dt;

  if (enemy.strafeTimer <= 0) {
    enemy.strafe *= -1;
    enemy.strafeTimer = 1 + Math.random() * 1.2;
  }

  if (distance > 3.4 || !canSeePlayer) {
    moveActor(enemy, Math.cos(targetAngle) * ENEMY_SPEED * dt, Math.sin(targetAngle) * ENEMY_SPEED * dt);
  } else if (distance < 2.4) {
    moveActor(enemy, -Math.cos(targetAngle) * ENEMY_SPEED * dt, -Math.sin(targetAngle) * ENEMY_SPEED * dt);
  } else {
    const strafeAngle = targetAngle + Math.PI / 2;
    moveActor(
      enemy,
      Math.cos(strafeAngle) * ENEMY_SPEED * enemy.strafe * dt,
      Math.sin(strafeAngle) * ENEMY_SPEED * enemy.strafe * dt,
    );
  }

  enemy.shootTimer -= dt;

  if (enemy.shootTimer <= 0 && canSeePlayer && distance < 9.5) {
    const damage = distance < 4 ? 14 : 10;
    player.health -= damage;
    flashTimer = 0.18;
    enemy.shootTimer = ENEMY_SHOT_INTERVAL + Math.random() * 0.45;
    hitEffects.push({ x: canvas.width / 2, y: canvas.height / 2, life: 0.22, color: "rgba(255,92,131," });

    if (player.health <= 0) {
      gameOver = true;
      updateHud("Defeated");
    }
  }
}

function updateHealthPickups(dt) {
  for (const pickup of healthPickups) {
    if (!pickup.active) {
      continue;
    }

    pickup.pulse += dt * 4;

    if (player.health < 100 && Math.hypot(player.x - pickup.x, player.y - pickup.y) < 0.55) {
      player.health = Math.min(100, player.health + HEALTH_PICKUP_AMOUNT);
      pickup.active = false;
      hitEffects.push({ x: canvas.width / 2, y: canvas.height / 2, life: 0.2, color: "rgba(125,255,159," });
      updateHud("Health restored");
    }
  }
}

function defeatEnemy() {
  enemy.health = 0;
  enemy.deathTimer = ENEMY_DEATH_DURATION;
  updateHud("Opponent collapsing");
}

function shoot() {
  if (gameOver || shootTimer > 0 || enemy.health <= 0) {
    return;
  }

  shootTimer = SHOOT_COOLDOWN;
  const dx = enemy.x - player.x;
  const dy = enemy.y - player.y;
  const distance = Math.hypot(dx, dy);
  const angleToEnemy = Math.atan2(dy, dx);
  const aimOffset = Math.abs(normalizeAngle(angleToEnemy - player.angle));
  const visible = hasLineOfSight(player, enemy);

  hitEffects.push({ x: canvas.width / 2, y: canvas.height / 2, life: 0.16, color: "rgba(98,243,255," });

  if (visible && aimOffset < 0.11 + 0.04 / Math.max(distance, 1) && distance < 11) {
    enemy.health -= distance < 4 ? 34 : 25;
    updateHud(enemy.health <= 0 ? "Opponent down" : "Hit confirmed");

    if (enemy.health <= 0) {
      defeatEnemy();
    }
  } else {
    updateHud("Missed");
  }
}

function update(dt) {
  shootTimer = Math.max(0, shootTimer - dt);
  flashTimer = Math.max(0, flashTimer - dt);

  for (let i = hitEffects.length - 1; i >= 0; i -= 1) {
    hitEffects[i].life -= dt;
    if (hitEffects[i].life <= 0) {
      hitEffects.splice(i, 1);
    }
  }

  if (!gameOver) {
    updatePlayer(dt);
    updateHealthPickups(dt);
    updateEnemy(dt);
  }

  if (enemy.deathTimer > 0) {
    enemy.deathTimer = Math.max(0, enemy.deathTimer - dt);

    if (enemy.deathTimer === 0) {
      gameOver = true;
      updateHud("Victory");
    }
  }

  if (!gameOver && enemy.health > 0) {
    const distance = Math.hypot(enemy.x - player.x, enemy.y - player.y);
    updateHud(distance < 5 && hasLineOfSight(player, enemy) ? "Target acquired" : "Hunting");
  }
}

function renderSkyAndFloor() {
  const width = canvas.width;
  const height = canvas.height;
  const sky = ctx.createLinearGradient(0, 0, 0, height / 2);
  sky.addColorStop(0, "#10182f");
  sky.addColorStop(1, "#273d68");

  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height / 2);

  const floor = ctx.createLinearGradient(0, height / 2, 0, height);
  floor.addColorStop(0, "#141827");
  floor.addColorStop(1, "#050711");

  ctx.fillStyle = floor;
  ctx.fillRect(0, height / 2, width, height / 2);

  ctx.strokeStyle = "rgba(98, 243, 255, 0.08)";
  ctx.lineWidth = 1;

  for (let y = height / 2 + 18; y < height; y += 24) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }
}

function renderWalls() {
  const width = canvas.width;
  const height = canvas.height;
  const center = height / 2;

  for (let x = 0; x < width; x += 1) {
    const rayAngle = player.angle - FOV / 2 + (x / width) * FOV;
    const hit = castRay(rayAngle);
    const correctedDistance = hit.distance * Math.cos(rayAngle - player.angle);
    const wallHeight = Math.min(height * 1.8, height / Math.max(correctedDistance, 0.001));
    const y = center - wallHeight / 2;
    const shade = Math.max(38, 210 - correctedDistance * 30);
    const edgeGlow = Math.abs((hit.x % 1) - 0.5) < 0.035 || Math.abs((hit.y % 1) - 0.5) < 0.035;

    depthBuffer[x] = correctedDistance;
    ctx.fillStyle = edgeGlow
      ? `rgb(${Math.min(255, shade + 30)}, ${Math.min(255, shade + 55)}, 255)`
      : `rgb(${shade * 0.36}, ${shade * 0.47}, ${shade * 0.72})`;
    ctx.fillRect(x, y, 1, wallHeight);
  }
}

function renderHealthPowerups() {
  const visiblePickups = healthPickups
    .filter((pickup) => pickup.active && hasLineOfSight(player, pickup))
    .map((pickup) => ({
      ...pickup,
      distance: Math.hypot(pickup.x - player.x, pickup.y - player.y),
      angle: normalizeAngle(Math.atan2(pickup.y - player.y, pickup.x - player.x) - player.angle),
    }))
    .filter((pickup) => Math.abs(pickup.angle) < FOV * 0.62)
    .sort((a, b) => b.distance - a.distance);

  for (const pickup of visiblePickups) {
    const screenX = canvas.width / 2 + (pickup.angle / (FOV / 2)) * (canvas.width / 2);
    const size = Math.min(canvas.height * 0.22, canvas.height / pickup.distance / 3.2);
    const bob = Math.sin(pickup.pulse) * size * 0.14;
    const x = screenX - size / 2;
    const y = canvas.height / 2 + canvas.height / pickup.distance / 5 - size / 2 + bob;
    const centerColumn = Math.max(0, Math.min(canvas.width - 1, Math.floor(screenX)));

    if (pickup.distance > depthBuffer[centerColumn] + 0.15) {
      continue;
    }

    ctx.fillStyle = "rgba(0, 0, 0, 0.3)";
    ctx.beginPath();
    ctx.ellipse(screenX, y + size * 0.88, size * 0.42, size * 0.1, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowColor = "#7dff9f";
    ctx.shadowBlur = Math.max(8, size * 0.18);
    ctx.fillStyle = "#7dff9f";
    ctx.beginPath();
    ctx.roundRect(x + size * 0.18, y + size * 0.18, size * 0.64, size * 0.64, size * 0.12);
    ctx.fill();
    ctx.shadowBlur = 0;

    ctx.fillStyle = "#082113";
    ctx.fillRect(x + size * 0.43, y + size * 0.28, size * 0.14, size * 0.44);
    ctx.fillRect(x + size * 0.28, y + size * 0.43, size * 0.44, size * 0.14);

    ctx.strokeStyle = "rgba(237, 243, 255, 0.72)";
    ctx.lineWidth = Math.max(1.5, size * 0.035);
    ctx.strokeRect(x + size * 0.18, y + size * 0.18, size * 0.64, size * 0.64);
  }
}

function renderEnemy() {
  if (enemy.health <= 0 && enemy.deathTimer <= 0) {
    return;
  }

  const dx = enemy.x - player.x;
  const dy = enemy.y - player.y;
  const distance = Math.hypot(dx, dy);
  const angle = normalizeAngle(Math.atan2(dy, dx) - player.angle);

  if (Math.abs(angle) > FOV * 0.72 || !hasLineOfSight(player, enemy)) {
    return;
  }

  const screenX = canvas.width / 2 + (angle / (FOV / 2)) * (canvas.width / 2);
  const size = Math.min(canvas.height * 0.86, canvas.height / distance);
  const x = screenX - size / 2;
  const y = canvas.height / 2 - size * 0.48;
  const centerColumn = Math.max(0, Math.min(canvas.width - 1, Math.floor(screenX)));

  if (distance > depthBuffer[centerColumn] + 0.2) {
    return;
  }

  const deathProgress =
    enemy.deathTimer > 0 ? 1 - enemy.deathTimer / ENEMY_DEATH_DURATION : 0;
  const deathTilt = deathProgress * 0.75;
  const deathDrop = size * deathProgress * 0.42;

  ctx.save();
  ctx.globalAlpha = Math.max(0.18, 1 - deathProgress * 0.78);
  ctx.translate(screenX, y + size * 0.58 + deathDrop);
  ctx.rotate(deathTilt);
  ctx.scale(1 + deathProgress * 0.08, 1 - deathProgress * 0.32);
  ctx.translate(-screenX, -(y + size * 0.58));

  const bodyGradient = ctx.createRadialGradient(
    screenX,
    y + size * 0.34,
    size * 0.06,
    screenX,
    y + size * 0.42,
    size * 0.58,
  );
  bodyGradient.addColorStop(0, "#ffc2cf");
  bodyGradient.addColorStop(0.28, "#ff315f");
  bodyGradient.addColorStop(1, "#611327");

  const armorGradient = ctx.createLinearGradient(0, y + size * 0.22, 0, y + size * 0.82);
  armorGradient.addColorStop(0, "#2b3148");
  armorGradient.addColorStop(0.5, "#151a2d");
  armorGradient.addColorStop(1, "#080a13");

  ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
  ctx.beginPath();
  ctx.ellipse(screenX, y + size * 0.92, size * 0.35, size * 0.08, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = bodyGradient;
  ctx.beginPath();
  ctx.roundRect(x + size * 0.2, y + size * 0.26, size * 0.6, size * 0.5, size * 0.1);
  ctx.fill();

  ctx.fillStyle = armorGradient;
  ctx.beginPath();
  ctx.roundRect(x + size * 0.3, y + size * 0.44, size * 0.4, size * 0.28, size * 0.04);
  ctx.fill();

  ctx.strokeStyle = "#62f3ff";
  ctx.lineWidth = Math.max(1.5, size * 0.012);
  ctx.beginPath();
  ctx.moveTo(x + size * 0.36, y + size * 0.49);
  ctx.lineTo(x + size * 0.64, y + size * 0.49);
  ctx.moveTo(x + size * 0.4, y + size * 0.58);
  ctx.lineTo(x + size * 0.6, y + size * 0.58);
  ctx.stroke();

  ctx.fillStyle = "#1a0b16";
  ctx.beginPath();
  ctx.moveTo(x + size * 0.28, y + size * 0.29);
  ctx.lineTo(x + size * 0.18, y + size * 0.08);
  ctx.lineTo(x + size * 0.38, y + size * 0.2);
  ctx.lineTo(x + size * 0.62, y + size * 0.2);
  ctx.lineTo(x + size * 0.82, y + size * 0.08);
  ctx.lineTo(x + size * 0.72, y + size * 0.29);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "#ff5c83";
  ctx.beginPath();
  ctx.roundRect(x + size * 0.31, y + size * 0.22, size * 0.38, size * 0.24, size * 0.06);
  ctx.fill();

  ctx.fillStyle = "#fff4a8";
  ctx.shadowColor = "#ffeb66";
  ctx.shadowBlur = Math.max(6, size * 0.04);
  ctx.fillRect(x + size * 0.37, y + size * 0.31, size * 0.09, size * 0.04);
  ctx.fillRect(x + size * 0.54, y + size * 0.31, size * 0.09, size * 0.04);
  ctx.shadowBlur = 0;

  ctx.strokeStyle = "#0b1020";
  ctx.lineWidth = Math.max(4, size * 0.035);
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x + size * 0.27, y + size * 0.49);
  ctx.lineTo(x + size * 0.08, y + size * 0.64);
  ctx.moveTo(x + size * 0.73, y + size * 0.49);
  ctx.lineTo(x + size * 0.94, y + size * 0.6);
  ctx.stroke();

  ctx.strokeStyle = "#ff5c83";
  ctx.lineWidth = Math.max(2, size * 0.018);
  ctx.beginPath();
  ctx.moveTo(x + size * 0.05, y + size * 0.66);
  ctx.lineTo(x + size * 0.16, y + size * 0.67);
  ctx.moveTo(x + size * 0.91, y + size * 0.6);
  ctx.lineTo(x + size * 1.08, y + size * 0.58);
  ctx.stroke();

  ctx.fillStyle = "#62f3ff";
  ctx.fillRect(x + size * 1.02, y + size * 0.55, size * 0.15, size * 0.04);

  ctx.strokeStyle = "#62f3ff";
  ctx.lineWidth = Math.max(2, size * 0.025);
  ctx.lineCap = "butt";
  ctx.beginPath();
  ctx.moveTo(x + size * 0.36, y + size * 0.7);
  ctx.lineTo(x + size * 0.2, y + size * 0.92);
  ctx.moveTo(x + size * 0.64, y + size * 0.7);
  ctx.lineTo(x + size * 0.8, y + size * 0.92);
  ctx.stroke();

  ctx.fillStyle = "#10172a";
  ctx.fillRect(x + size * 0.18, y + size * 0.91, size * 0.18, size * 0.04);
  ctx.fillRect(x + size * 0.64, y + size * 0.91, size * 0.18, size * 0.04);

  if (enemy.health > 0) {
    ctx.fillStyle = "rgba(5, 7, 17, 0.72)";
    ctx.fillRect(screenX - size * 0.28, y + size * 0.1, size * 0.56, size * 0.035);
    ctx.fillStyle = "#ff5c83";
    ctx.fillRect(screenX - size * 0.28, y + size * 0.1, size * 0.56 * (enemy.health / 100), size * 0.035);
  }

  ctx.restore();

  if (deathProgress > 0) {
    ctx.strokeStyle = `rgba(255, 92, 131, ${1 - deathProgress})`;
    ctx.lineWidth = Math.max(2, size * 0.018);

    for (let i = 0; i < 7; i += 1) {
      const sparkAngle = i * 0.9 + deathProgress * 2.8;
      const sparkLength = size * (0.12 + deathProgress * 0.22);
      const startX = screenX + Math.cos(sparkAngle) * size * 0.18;
      const startY = y + size * 0.42 + Math.sin(sparkAngle) * size * 0.12;

      ctx.beginPath();
      ctx.moveTo(startX, startY);
      ctx.lineTo(startX + Math.cos(sparkAngle) * sparkLength, startY + Math.sin(sparkAngle) * sparkLength);
      ctx.stroke();
    }
  }
}

function drawMapMarker(actor, color, radius, showViewCone = false) {
  const tileSize = minimap.width / arena[0].length;
  const markerX = actor.x * tileSize;
  const markerY = actor.y * tileSize;

  if (showViewCone) {
    mapCtx.fillStyle = "rgba(98, 243, 255, 0.14)";
    mapCtx.beginPath();
    mapCtx.moveTo(markerX, markerY);
    mapCtx.arc(markerX, markerY, tileSize * 2.7, actor.angle - FOV / 2, actor.angle + FOV / 2);
    mapCtx.closePath();
    mapCtx.fill();
  }

  mapCtx.strokeStyle = color;
  mapCtx.lineWidth = 2;
  mapCtx.beginPath();
  mapCtx.moveTo(markerX, markerY);
  mapCtx.lineTo(markerX + Math.cos(actor.angle) * tileSize * 0.8, markerY + Math.sin(actor.angle) * tileSize * 0.8);
  mapCtx.stroke();

  mapCtx.fillStyle = color;
  mapCtx.beginPath();
  mapCtx.arc(markerX, markerY, radius, 0, Math.PI * 2);
  mapCtx.fill();
}

function renderMinimap() {
  const tileSize = minimap.width / arena[0].length;

  mapCtx.clearRect(0, 0, minimap.width, minimap.height);
  mapCtx.fillStyle = "#050711";
  mapCtx.fillRect(0, 0, minimap.width, minimap.height);

  for (let y = 0; y < arena.length; y += 1) {
    for (let x = 0; x < arena[y].length; x += 1) {
      mapCtx.fillStyle = arena[y][x] === "#" ? "#293b62" : "rgba(98, 243, 255, 0.055)";
      mapCtx.fillRect(x * tileSize + 1, y * tileSize + 1, tileSize - 2, tileSize - 2);
    }
  }

  mapCtx.strokeStyle = "rgba(98, 243, 255, 0.18)";
  mapCtx.lineWidth = 1;

  for (let i = 0; i <= arena.length; i += 1) {
    mapCtx.beginPath();
    mapCtx.moveTo(0, i * tileSize);
    mapCtx.lineTo(minimap.width, i * tileSize);
    mapCtx.moveTo(i * tileSize, 0);
    mapCtx.lineTo(i * tileSize, minimap.height);
    mapCtx.stroke();
  }

  for (const pickup of healthPickups) {
    if (!pickup.active) {
      continue;
    }

    mapCtx.fillStyle = "#7dff9f";
    mapCtx.beginPath();
    mapCtx.arc(pickup.x * tileSize, pickup.y * tileSize, 3, 0, Math.PI * 2);
    mapCtx.fill();
  }

  if (enemy.health > 0 || enemy.deathTimer > 0) {
    drawMapMarker(enemy, enemy.health > 0 ? "#ff5c83" : "rgba(255, 92, 131, 0.45)", 4);
  }

  drawMapMarker(player, "#62f3ff", 4.5, true);

  if (hasLineOfSight(player, enemy) && enemy.health > 0) {
    mapCtx.strokeStyle = "rgba(255, 244, 168, 0.55)";
    mapCtx.lineWidth = 1.5;
    mapCtx.beginPath();
    mapCtx.moveTo(player.x * tileSize, player.y * tileSize);
    mapCtx.lineTo(enemy.x * tileSize, enemy.y * tileSize);
    mapCtx.stroke();
  }
}

function renderOverlay() {
  const width = canvas.width;
  const height = canvas.height;

  ctx.strokeStyle = shootTimer > 0 ? "rgba(255,255,255,0.55)" : "rgba(98,243,255,0.85)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(width / 2 - 12, height / 2);
  ctx.lineTo(width / 2 - 4, height / 2);
  ctx.moveTo(width / 2 + 4, height / 2);
  ctx.lineTo(width / 2 + 12, height / 2);
  ctx.moveTo(width / 2, height / 2 - 12);
  ctx.lineTo(width / 2, height / 2 - 4);
  ctx.moveTo(width / 2, height / 2 + 4);
  ctx.lineTo(width / 2, height / 2 + 12);
  ctx.stroke();

  for (const effect of hitEffects) {
    const alpha = Math.min(1, effect.life * 5);
    ctx.strokeStyle = `${effect.color}${alpha})`;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(effect.x, effect.y, 22 + (1 - alpha) * 40, 0, Math.PI * 2);
    ctx.stroke();
  }

  if (flashTimer > 0) {
    ctx.fillStyle = `rgba(255, 92, 131, ${flashTimer * 1.6})`;
    ctx.fillRect(0, 0, width, height);
  }

  if (gameOver) {
    ctx.fillStyle = "rgba(5, 7, 17, 0.74)";
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = "#edf3ff";
    ctx.textAlign = "center";
    ctx.font = "800 56px Inter, system-ui, sans-serif";
    ctx.fillText(enemy.health <= 0 ? "Victory" : "Defeated", width / 2, height / 2 - 10);
    ctx.font = "600 20px Inter, system-ui, sans-serif";
    ctx.fillStyle = "#9aa6c3";
    ctx.fillText("Press Restart Match to play again", width / 2, height / 2 + 34);
    ctx.textAlign = "start";
  }
}

function render() {
  renderSkyAndFloor();
  renderWalls();
  renderHealthPowerups();
  renderEnemy();
  renderOverlay();
  renderMinimap();
}

function loop(now) {
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;
  update(dt);
  render();
  requestAnimationFrame(loop);
}

window.addEventListener("keydown", (event) => {
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(event.code)) {
    event.preventDefault();
  }

  if (event.code === "Space") {
    shoot();
    return;
  }

  keys.add(event.code);
});

window.addEventListener("keyup", (event) => {
  keys.delete(event.code);
});

restartButton.addEventListener("click", resetGame);

resetGame();
requestAnimationFrame(loop);
