// Race state: grid, countdown, laps, positions, points, records.
// Pure logic (localStorage guarded); the renderer and main loop drive it.
import { makeRng, fmtTime } from './rng.js';
import { TRACKS, buildTrack } from './tracks.js';
import { makeCar, placeOnGrid, stepCar, collideCars, aiInput, rollPace } from './physics.js';
import { CARS, DRIVERS, POINTS, CREDITS, CHAMPIONSHIPS, tunedStats } from './cars.js';

export { fmtTime };

const store = (() => {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch { /* ignore */ }
  const mem = new Map();
  return {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => { mem.set(k, v); },
  };
})();

export function loadProfile() {
  try {
    const raw = store.getItem('apex-grand-tour-profile');
    if (raw) {
      const p = JSON.parse(raw);
      if (p && typeof p === 'object') return migrateProfile(p);
    }
  } catch { /* ignore */ }
  return defaultProfile();
}
function defaultProfile() {
  return {
    credits: 500, ownedCars: [0], carIndex: 0, upgrades: {},
    records: {}, // trackId -> best lap seconds
    achievements: {}, // id -> true
    wins: 0, races: 0, podiums: 0, winStreak: 0,
    tracksRaced: {}, champWins: {}, fastestLaps: 0,
    bestLapEver: null, totalDrift: 0,
  };
}
function migrateProfile(p) {
  const d = defaultProfile();
  return { ...d, ...p, upgrades: { ...(p.upgrades || {}) }, records: { ...(p.records || {}) },
    achievements: { ...(p.achievements || {}) }, tracksRaced: { ...(p.tracksRaced || {}) },
    champWins: { ...(p.champWins || {}) } };
}
export function saveProfile(p) {
  try { store.setItem('apex-grand-tour-profile', JSON.stringify(p)); } catch { /* ignore */ }
}
export function recordKey(trackId) { return `apex-best-${trackId}`; }
export function loadRecord(trackId) {
  try {
    const v = store.getItem(recordKey(trackId));
    return v == null ? null : parseFloat(v);
  } catch { return null; }
}

export class Race {
  // opts: {trackIndex, carIndex, laps, skill, mode:'race'|'timetrial'|'attract',
  //        profile, seed, championshipId, champRound}
  constructor(opts) {
    this.trackDef = null;
    this.trackIndex = opts.trackIndex ?? 0;
    this.track = null;
    this.laps = opts.laps ?? 3;
    this.skill = opts.skill ?? 1.0;
    this.mode = opts.mode ?? 'race';
    this.profile = opts.profile || defaultProfile();
    this.seed = opts.seed ?? 7;
    this.rng = makeRng(this.seed * 100003 + this.trackIndex * 9176 + 5);
    this.championshipId = opts.championshipId || null;
    this.champRound = opts.champRound ?? 0;
    this.cars = [];
    this.playerIndex = 0;
    this.time = 0;            // race clock (runs from green light)
    this.countdown = 3.6;     // 3-2-1-GO
    this.phase = 'countdown'; // countdown | racing | finished
    this.green = false;
    this.results = null;
    this.events = [];         // {t, text} toasts
    this.achievementsUnlocked = [];
    this.ledEveryLap = true;
    this.fastestLapCar = -1;
    this.fastestLapTime = Infinity;
    this.finishedCount = 0;
    this.build();
  }

  build() {
    this.trackDef = TRACKS[this.trackIndex];
    this.track = buildTrack(this.trackDef);
    const profile = this.profile;
    const playerStats = tunedStats(CARS[profile.carIndex], profile.upgrades);
    const grid = [];
    // Player starts P8 (last row) in race mode; alone in time trial.
    const racers = this.mode === 'timetrial' ? [0] : [1, 2, 3, 4, 5, 6, 7, 0];
    racers.forEach((driverIdx, slot) => {
      const d = DRIVERS[driverIdx];
      const base = CARS[d.car];
      const isPlayer = driverIdx === 0;
      const stats = isPlayer ? playerStats : { ...base };
      const car = makeCar(stats, {
        name: d.name, num: base.num, color: base.color, accent: base.accent,
        body: base.body, isPlayer, skill: this.skill,
      });
      rollPace(car, this.rng);
      // Grid order: slot 0 is pole. Player (driver 0) is placed last.
      const row = Math.floor(slot / 2), col = slot % 2;
      const back = 55 + row * 72;
      placeOnGrid(car, this.track, row, col, back);
      car.gridSlot = slot;
      car.gridBack = back;
      grid.push(car);
    });
    this.cars = grid;
    this.playerIndex = grid.findIndex((c) => c.isPlayer);
    // AI skill spread: the field's pace already varies per driver.
    this.updatePositions();
  }

  get player() { return this.cars[this.playerIndex]; }

  update(dt) {
    if (this.phase === 'countdown') {
      this.countdown -= dt;
      if (this.countdown <= 0) {
        this.phase = 'racing';
        this.green = true;
        this.time = 0;
        this.events.push({ t: 0, text: 'GO!' });
      }
      return;
    }
    if (this.phase !== 'racing') return;
    this.time += dt;
    const world = { track: this.track, time: this.time, cars: this.cars, green: this.green };
    for (const car of this.cars) {
      if (car.finished) continue;
      const input = car.isPlayer
        ? (this.playerInput || { throttle: 0, brake: 0, steer: 0, handbrake: false })
        : aiInput(car, this, this.rng);
      stepCar(car, input, world, dt);
    }
    collideCars(this.cars);
    this.updateCrossings();
    this.updatePositions();
    // Finish: player + AI finish when raceDist passes back + laps*length.
    for (const car of this.cars) {
      if (!car.finished && car.raceDist >= car.gridBack + this.laps * this.track.length) {
        // Record the final lap's crossing so its lap time counts.
        const k = car.crossings.length;
        car.crossings.push({ dist: car.gridBack + k * this.track.length, time: this.time });
        if (k >= 1) {
          const lapTime = this.time - car.crossings[k - 1].time;
          if (lapTime > 20) {
            car.lapTimes.push(lapTime);
            car.lastLap = lapTime;
            if (car.bestLap == null || lapTime < car.bestLap) car.bestLap = lapTime;
            if (lapTime < this.fastestLapTime) {
              this.fastestLapTime = lapTime;
              this.fastestLapCar = this.cars.indexOf(car);
            }
          }
        }
        car.finished = true;
        car.finishTime = this.time;
        this.finishedCount++;
      }
    }
    if (this.cars.every((c) => c.finished)) {
      this.finishRace();
    }
  }

  // Cars carry their grid back offset for the finish test.
  updateCrossings() {
    for (const car of this.cars) {
      if (car.finished) continue;
      const back = car.gridBack;
      const nextK = car.crossings.length; // next crossing index k (0 = first line pass)
      const target = back + nextK * this.track.length;
      if (car.raceDist >= target) {
        car.crossings.push({ dist: target, time: this.time });
        if (nextK >= 1) {
          const lapTime = this.time - car.crossings[nextK - 1].time;
          if (lapTime > 20) {
            car.lapTimes.push(lapTime);
            car.lastLap = lapTime;
            if (car.bestLap == null || lapTime < car.bestLap) car.bestLap = lapTime;
            if (lapTime < this.fastestLapTime) {
              this.fastestLapTime = lapTime;
              this.fastestLapCar = this.cars.indexOf(car);
            }
            if (car.isPlayer) {
              if (lapTime < 85) this.unlock('sub-85');
              if (lapTime < 80) this.unlock('sub-80');
            }
          }
        }
        car.completedLaps = Math.max(car.completedLaps, nextK);
        car.lap = Math.min(this.laps, nextK + 1);
        // "Led every lap": the player must be P1 at each lap completion.
        if (car.isPlayer && nextK >= 1 && car.position !== 1) this.ledEveryLap = false;
      }
    }
  }

  updatePositions() {
    const order = this.cars
      .map((c, i) => ({ c, i }))
      .sort((a, b) => {
        if (a.c.finished && b.c.finished) return a.c.finishTime - b.c.finishTime;
        if (a.c.finished) return -1;
        if (b.c.finished) return 1;
        return b.c.raceDist - a.c.raceDist;
      });
    order.forEach((o, pos) => { o.c.position = pos + 1; });
    // Gaps: seconds behind the car ahead, approximated from distance/speed.
    for (let k = 0; k < order.length; k++) {
      const car = order[k].c;
      if (k === 0) { car.gap = 0; continue; }
      const ahead = order[k - 1].c;
      const dGap = ahead.raceDist - car.raceDist;
      const spd = Math.max(60, car.speedKmh);
      car.gap = dGap / (spd * 0.2778);
    }
    this.order = order.map((o) => o.i);
  }

  finishRace() {
    this.phase = 'finished';
    const order = this.order.map((i) => this.cars[i]);
    const playerPos = this.player.position;
    const p = this.profile;
    p.races++;
    p.tracksRaced[this.trackDef.id] = true;
    const isWin = playerPos === 1;
    if (isWin) { p.wins++; p.winStreak++; } else p.winStreak = 0;
    if (playerPos <= 3) p.podiums++;
    // Records (computed before credits: time trial pays for a record).
    let newRecord = false;
    if (this.player.bestLap != null) {
      const prev = p.records[this.trackDef.id];
      if (prev == null || this.player.bestLap < prev) {
        p.records[this.trackDef.id] = this.player.bestLap;
        try { store.setItem(recordKey(this.trackDef.id), String(this.player.bestLap)); } catch { /* ignore */ }
        newRecord = true;
      }
      if (p.bestLapEver == null || this.player.bestLap < p.bestLapEver) p.bestLapEver = this.player.bestLap;
    }
    // Credits + fastest lap bonus. Time trial pays a small purse instead.
    let credits = this.mode === 'timetrial'
      ? (newRecord ? 150 : 50)
      : (CREDITS[playerPos - 1] ?? 0);
    if (this.fastestLapCar === this.playerIndex) { credits += 50; p.fastestLaps++; }
    if (this.championshipId) credits += 100;
    p.credits += credits;
    // Achievements.
    if (isWin) {
      this.unlock('first-win');
      if (this.player.gridSlot === 7) this.unlock('last-to-first');
      if (this.player.damage < 2) this.unlock('clean-race');
      if (this.ledEveryLap) this.unlock('pole-to-flag');
      const trackWins = { harbour: 'harbour-master', dunes: 'desert-fox', pinewood: 'forest-king',
        neon: 'night-owl', alpine: 'mountaineer', frostbite: 'snow-plough' };
      this.unlock(trackWins[this.trackDef.id]);
    }
    if (playerPos <= 3) this.unlock('first-podium');
    if (this.fastestLapCar === this.playerIndex) this.unlock('fastest-lap');
    if (p.winStreak >= 3) this.unlock('hat-trick');
    if (this.player.damage >= 40) this.unlock('survivor');
    if (this.player.damage >= 100) this.unlock('wrecked');
    if (this.player.fuel < 5) this.unlock('fuel-light');
    if (this.laps >= 4) this.unlock('overtime');
    if (this.player.driftTime >= 5) this.unlock('drifter');
    if (this.player.driftTime >= 15) this.unlock('drift-king');
    if (this.player.offTime >= 10) this.unlock('offroad');
    if (Object.keys(p.tracksRaced).length >= 6) this.unlock('all-tracks');
    if (p.ownedCars.length >= 4) this.unlock('all-cars');
    if (p.credits >= 3000) this.unlock('rich');
    if (this.mode === 'timetrial' && newRecord) this.unlock('time-trialist');
    // Championship bookkeeping.
    let champ = null;
    if (this.championshipId) {
      champ = CHAMPIONSHIPS.find((c) => c.id === this.championshipId);
      const pts = POINTS[playerPos - 1] ?? 0;
      p.champPoints = p.champPoints || {};
      p.champPoints[this.championshipId] = (p.champPoints[this.championshipId] || 0) + pts;
      if (this.champRound >= 2) {
        // Title decided: player needs the most points — simplified: win the
        // title if they won at least 2 of 3 rounds (points proxy).
        const won = (p.champRoundWins?.[this.championshipId] || 0) + (isWin ? 1 : 0);
        p.champRoundWins = p.champRoundWins || {};
        p.champRoundWins[this.championshipId] = won;
        if (won >= 2) {
          p.champWins[this.championshipId] = true;
          p.credits += champ.bonus;
          this.unlock(champ.id === 'rookie' ? 'rookie-champ' : champ.id === 'pro' ? 'pro-champ' : 'grand-champ');
        }
      } else {
        p.champRoundWins = p.champRoundWins || {};
        p.champRoundWins[this.championshipId] = (p.champRoundWins[this.championshipId] || 0) + (isWin ? 1 : 0);
      }
    }
    saveProfile(p);
    this.results = {
      order: order.map((c) => ({
        name: c.name, num: c.num, color: c.color, isPlayer: c.isPlayer,
        position: c.position, bestLap: c.bestLap, finishTime: c.finishTime,
        laps: c.completedLaps,
      })),
      playerPos, credits, newRecord, champ: champ ? champ.name : null,
      fastestLap: this.fastestLapTime === Infinity ? null : this.fastestLapTime,
    };
  }

  unlock(id) {
    if (!this.profile.achievements[id]) {
      this.profile.achievements[id] = true;
      this.achievementsUnlocked.push(id);
      this.events.push({ t: this.time, text: `Achievement: ${id}` });
    }
  }

  // Current countdown light count (3, 2, 1, 0 = GO).
  countdownLights() {
    if (this.phase !== 'countdown') return 0;
    const t = this.countdown;
    if (t > 2.6) return 3;
    if (t > 1.6) return 2;
    if (t > 0.6) return 1;
    return 0;
  }
}
