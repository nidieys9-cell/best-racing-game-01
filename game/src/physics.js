// Arcade car physics + AI driver. Velocity-vector model, velocity kept in
// world units/s; km/h along/across the heading is the component / 2.55.
// Pure module: no DOM, safe to import from Node for headless simulation.
import { clamp, angleDiff } from './rng.js';
import { KMH_TO_UNITS, pointAt, nearestIndex, lateralAt } from './tracks.js';

export const CAR_LENGTH = 46;
const WALL_PAD = 16;

export function makeCar(stats, opts = {}) {
  return {
    stats,
    name: opts.name || 'Car',
    num: opts.num ?? 0,
    color: opts.color || '#ff7a1a',
    accent: opts.accent || '#ffd23d',
    body: opts.body || 'gt',
    isPlayer: !!opts.isPlayer,
    skill: opts.skill ?? 1.0,
    pace: 1,
    // Kinematics
    x: 0, y: 0, angle: 0, vx: 0, vy: 0,
    idx: 0, dist: 0, raceDist: 0, lat: 0,
    // Race state
    lap: 1, completedLaps: 0, crossings: [], // {dist, time}
    lapTimes: [], lastLap: null, bestLap: null,
    finished: false, finishTime: null,
    // Condition
    fuel: 100, tyre: 100, damage: 0,
    speedKmh: 0, fwdKmh: 0,
    drifting: false, offTrack: false, wallTouch: false,
    hitCooldown: 0, shuntCooldown: 0,
    driftTime: 0, offTime: 0,
    smoke: 0,
    // AI state
    laneOffset: 0, laneTimer: 0,
    // Skid marks: array of polylines, each a flat [x,y,...] list.
    skids: [],
    _skidActive: false,
    // Debug / HUD
    gap: 0,
  };
}

// Place a car on the grid: row 0 is the front row, col 0 left, col 1 right.
export function placeOnGrid(car, track, row, col, back) {
  const d = track.length - back;
  const p = pointAt(track, d);
  const lat = col === 0 ? -30 : 30;
  car.x = p.x + p.nx * lat;
  car.y = p.y + p.ny * lat;
  car.angle = Math.atan2(p.ty, p.tx);
  car.vx = 0; car.vy = 0;
  car.dist = d; car.raceDist = 0; car.lat = lat;
  car.idx = nearestIndex(track, car.x, car.y, 0);
  car.lap = 1; car.completedLaps = 0; car.crossings = [];
  car.lapTimes = []; car.lastLap = null; car.bestLap = null;
  car.finished = false; car.finishTime = null;
  car.fuel = 100; car.tyre = 100; car.damage = 0;
  car.speedKmh = 0; car.fwdKmh = 0;
  car.drifting = false; car.offTrack = false;
  car.skids = []; car._skidActive = false;
  car.driftTime = 0; car.offTime = 0;
}

// One physics step. input: {throttle 0..1, brake 0..1, steer -1..1, handbrake bool}
// world: {track, time, cars, green} — green false during countdown (cars held).
export function stepCar(car, input, world, dt) {
  const { track } = world;
  const s = car.stats;
  if (car.finished) {
    // Finished cars coast to a stop and hold position.
    input = { throttle: 0, brake: 0.6, steer: 0, handbrake: false };
  }
  const cos = Math.cos(car.angle), sin = Math.sin(car.angle);
  let fwd = (car.vx * cos + car.vy * sin) / KMH_TO_UNITS; // km/h along heading
  let latV = (-car.vx * sin + car.vy * cos) / KMH_TO_UNITS; // km/h across heading
  car.fwdKmh = fwd;
  const speedKmh = Math.hypot(car.vx, car.vy) / KMH_TO_UNITS;
  car.speedKmh = speedKmh;

  // --- Steering ---
  const steerRate = s.steer * clamp(1.15 - speedKmh / 320, 0.35, 1.15)
    * clamp(Math.abs(fwd) / 30, 0.4, 1);
  const dir = fwd >= 0 ? 1 : -1;
  car.angle += input.steer * steerRate * dir * dt;

  // --- Longitudinal ---
  const fuelFactor = car.fuel <= 0 ? 0.25 : 1;
  const dmgFactor = 1 - 0.25 * (car.damage / 100);
  const topSpeed = s.topSpeed * dmgFactor;
  const gripNow = Math.max(0.3, s.grip * (0.55 + 0.45 * (car.tyre / 100)));
  if (world.green) {
    if (input.throttle > 0) {
      const a = s.accel * fuelFactor * input.throttle * clamp(1 - fwd / topSpeed, 0, 1);
      fwd += a * dt;
      car.fuel = Math.max(0, car.fuel - 0.14 * input.throttle * dt);
    }
    if (input.brake > 0) {
      if (fwd > 1) fwd -= s.brake * input.brake * dt;
      else fwd = Math.max(-28, fwd - 22 * input.brake * dt); // reverse
    }
  }
  // Rolling drag: small enough that top speed is set by the engine curve,
  // not by drag (a 0.3/s drag capped the field near 120 km/h).
  const offTrack = Math.abs(car.lat) > 0.82 * track.def.halfWidth;
  car.offTrack = offTrack;
  let drag = 0.01 + speedKmh * 0.0001;
  if (offTrack) {
    drag += 0.55;
    car.tyre = Math.max(0, car.tyre - 1.1 * dt);
    car.offTime += dt;
  }
  fwd -= fwd * drag * dt;

  // --- Lateral grip bleed (exponential decay, grip-scaled) ---
  const gripEff = input.handbrake ? 0.32 : gripNow;
  const decay = Math.exp(-gripEff * 6.5 * dt);
  latV *= decay;
  car.drifting = input.handbrake && Math.abs(latV) > 8;
  if (car.drifting) {
    car.driftTime += dt;
    car.tyre = Math.max(0, car.tyre - 0.9 * dt);
    car.smoke = Math.min(1, car.smoke + dt * 3);
  } else {
    car.smoke = Math.max(0, car.smoke - dt * 2);
  }

  // Recompose velocity from fwd/lat (km/h -> units/s).
  const c2 = Math.cos(car.angle), s2 = Math.sin(car.angle);
  car.vx = (fwd * c2 - latV * s2) * KMH_TO_UNITS;
  car.vy = (fwd * s2 + latV * c2) * KMH_TO_UNITS;

  // --- Integrate ---
  const oldDist = car.dist;
  car.x += car.vx * dt;
  car.y += car.vy * dt;

  // --- Track query ---
  car.idx = nearestIndex(track, car.x, car.y, car.idx);
  const i = car.idx;
  car.lat = lateralAt(track, i, car.x, car.y);
  const segLen = track.length / track.xs.length;
  const idxDist = track.cum[i];
  // Projected distance along the track (approx: sample distance + along-tangent offset).
  const along = (car.x - track.xs[i]) * track.tx[i] + (car.y - track.ys[i]) * track.ty[i];
  car.dist = idxDist + clamp(along, -segLen, segLen);

  // --- Walls ---
  const halfW = track.def.halfWidth;
  car.wallTouch = false;
  if (Math.abs(car.lat) > halfW + WALL_PAD) {
    const sign = Math.sign(car.lat) || 1;
    const over = Math.abs(car.lat) - (halfW + WALL_PAD);
    // Push back toward the centreline: the car sits at centre + lat*n, so
    // the correction is -sign along the normal (our normal is the left
    // normal n=(-ty, tx); the opposite sign would push the car away and
    // diverge exponentially).
    car.x -= track.nx[i] * sign * over;
    car.y -= track.ny[i] * sign * over;
    // Remove the outward velocity component so the car slides along.
    const outV = car.vx * track.nx[i] * sign + car.vy * track.ny[i] * sign;
    if (outV > 0) {
      car.vx -= track.nx[i] * sign * outV;
      car.vy -= track.ny[i] * sign * outV;
    }
    car.wallTouch = true;
    car.hitCooldown -= dt;
    if (car.hitCooldown <= 0 && speedKmh > 40) {
      car.damage = Math.min(100, car.damage + clamp((speedKmh - 40) * 0.12, 2, 14));
      car.hitCooldown = 0.6;
    }
    // Heading guide: ease a badly skewed heading back toward the tangent.
    const tang = Math.atan2(track.ty[i], track.tx[i]);
    const diff = angleDiff(car.angle, tang);
    if (Math.abs(diff) > 0.25) {
      const guide = clamp(diff, -1.6 * dt, 1.6 * dt);
      car.angle += guide;
    }
    car.lat = lateralAt(track, i, car.x, car.y);
  } else {
    car.hitCooldown = Math.max(0, car.hitCooldown - dt);
  }

  // --- Progress (signed distance since green, wrap-corrected) ---
  if (world.green && !car.finished) {
    let delta = car.dist - oldDist;
    const L = track.length;
    if (delta > L / 2) delta -= L;
    if (delta < -L / 2) delta += L;
    car.raceDist += delta;
  }
  car.shuntCooldown = Math.max(0, car.shuntCooldown - dt);

  // --- Skid marks ---
  if (car.drifting && speedKmh > 40) {
    if (!car._skidActive) { car.skids.push([]); car._skidActive = true; }
    const seg = car.skids[car.skids.length - 1];
    const lx = car.x - c2 * 16, ly = car.y - s2 * 16;
    if (seg.length === 0 || Math.hypot(lx - seg[seg.length - 2], ly - seg[seg.length - 1]) > 14) {
      seg.push(lx, ly);
      if (seg.length > 400) seg.splice(0, 2);
    }
  } else {
    car._skidActive = false;
  }
  if (car.skids.length > 24) car.skids.splice(0, car.skids.length - 24);
}

// Car-car collisions: circle push-apart + velocity exchange. Call once per
// step after all cars have moved.
export function collideCars(cars) {
  for (let a = 0; a < cars.length; a++) {
    for (let b = a + 1; b < cars.length; b++) {
      const A = cars[a], B = cars[b];
      const dx = B.x - A.x, dy = B.y - A.y;
      const d = Math.hypot(dx, dy);
      const min = CAR_LENGTH;
      if (d >= min || d === 0) continue;
      const nx = dx / d, ny = dy / d;
      const push = (min - d) / 2;
      A.x -= nx * push; A.y -= ny * push;
      B.x += nx * push; B.y += ny * push;
      const rel = (B.vx - A.vx) * nx + (B.vy - A.vy) * ny;
      if (rel < 0) {
        const imp = -rel * 0.55;
        A.vx -= nx * imp; A.vy -= ny * imp;
        B.vx += nx * imp; B.vy += ny * imp;
        const kmh = Math.abs(rel) / KMH_TO_UNITS;
        if (kmh > 25) {
          if (A.shuntCooldown <= 0) { A.damage = Math.min(100, A.damage + 3); A.shuntCooldown = 0.6; }
          if (B.shuntCooldown <= 0) { B.damage = Math.min(100, B.damage + 3); B.shuntCooldown = 0.6; }
        }
      }
    }
  }
}

// --- AI driver ------------------------------------------------------------
// Returns {throttle, brake, steer, handbrake} for an AI car.
export function aiInput(car, race, rng) {
  const track = race.track;
  const s = car.stats;
  const speedKmh = car.speedKmh;
  const look = 90 + speedKmh * 1.15;
  // Re-pick the lane offset every 5-14 s.
  car.laneTimer -= 1 / 60;
  if (car.laneTimer <= 0) {
    car.laneOffset = rng.range(-0.55, 0.55) * track.def.halfWidth;
    car.laneTimer = rng.range(5, 14);
  }
  let aimD = car.dist + look;
  let aim = pointAt(track, aimD);
  // Dodge the car directly ahead: shift the aim point sideways.
  let dodge = 0;
  for (const other of race.cars) {
    if (other === car || other.finished) continue;
    const dd = other.raceDist - car.raceDist;
    if (dd > 0 && dd < 260) {
      const latDiff = other.lat - car.lat;
      if (Math.abs(latDiff) < 60) { dodge = latDiff >= 0 ? -55 : 55; break; }
    }
  }
  // Keep the aim point on the asphalt: a lane offset plus a dodge shift
  // could otherwise aim off the track and drive the car into the wall.
  const aimLat = clamp(car.laneOffset + dodge, -0.62 * track.def.halfWidth, 0.62 * track.def.halfWidth);
  const ax = aim.x + aim.nx * aimLat;
  const ay = aim.y + aim.ny * aimLat;
  const want = Math.atan2(ay - car.y, ax - car.x);
  const diff = angleDiff(car.angle, want);
  const steer = clamp(diff * 2.2, -1, 1);

  // Corner speed from curvature sampled ahead (worst of the three wins).
  let corner = 240;
  for (const ahead of [120, 240, 380]) {
    const c = pointAt(track, car.dist + ahead).curv;
    corner = Math.min(corner, clamp(235 - c * 620, 62, 240));
  }
  const trackGrip = track.def.grip;
  let target = Math.min(s.topSpeed * trackGrip, corner) * car.pace;
  // Rubber-band +/-4% against the player.
  const player = race.cars[race.playerIndex];
  if (player && player !== car) {
    const gap = player.raceDist - car.raceDist;
    if (gap > 600) target *= 1.04;
    else if (gap < -600) target *= 0.96;
  }
  let throttle = 0, brake = 0;
  if (speedKmh < target) throttle = 1;
  else if (speedKmh > target + 6) brake = 1;
  else throttle = 0.4;
  // Handbrake for very tight corners when already slow and turned in.
  const handbrake = corner < 80 && Math.abs(diff) > 0.5 && speedKmh > 55;
  return { throttle, brake, steer, handbrake };
}

// Roll a per-driver pace factor: skill * (0.90 + rand*0.16).
export function rollPace(car, rng) {
  car.pace = car.skill * (0.90 + rng.next() * 0.16);
}
