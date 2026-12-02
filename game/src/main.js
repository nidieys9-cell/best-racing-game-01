// APEX GRAND TOUR — app entry: state machine, game loop, menus, shots.
// Boot: builds the title attract race, then the player drives the menus.
import { Race, loadProfile, saveProfile } from './race.js';
import { Renderer } from './render.js';
import { Input } from './input.js';
import { Sound } from './audio.js';
import { SHOTS, checkShot } from './shots.js';
import { aiInput } from './physics.js';
import { TRACKS, pointAt } from './tracks.js';
import { CARS, UPGRADES, CHAMPIONSHIPS, ACHIEVEMENTS } from './cars.js';
import { clamp } from './rng.js';

const canvas = document.getElementById('game');
canvas.width = 1280;
canvas.height = 720;
const renderer = new Renderer(canvas);
const sound = new Sound();
const errors = [];
window.__errors = errors;
window.addEventListener('error', (e) => errors.push(String(e.message || e.error)));

const game = {
  screen: 'title', // title | champs | tracks | cars | garage | trophies | race | results | pause
  race: null,
  camCar: null,
  profile: loadProfile(),
  input: { throttle: 0, brake: 0, steer: 0, handbrake: false },
  ui: { buttons: [], hover: null },
  time: 0,
  banner: null,
  bannerUntil: 0,
  wrongWay: false,
  toasts: [],
  pickMode: 'race',
  champ: null, // {id, round}
  lastRaceOpts: null,
  shot: null,
  shotReady: false,
  shotInfo: '',
  muted: false,
};

const params = new URLSearchParams(location.search);
const shotName = params.get('shot');
const shotSeed = parseInt(params.get('seed') || '7', 10) || 7;

function startRace(opts) {
  game.race = new Race({
    trackIndex: opts.trackIndex,
    laps: opts.laps ?? 3,
    skill: opts.skill ?? 1.0,
    mode: opts.mode ?? 'race',
    profile: game.profile,
    seed: opts.seed ?? shotSeed,
    championshipId: opts.championshipId || null,
    champRound: opts.champRound ?? 0,
  });
  game.lastRaceOpts = opts;
  game.screen = 'race';
  game.camCar = game.race.player;
  game.banner = null;
  game.wrongWay = false;
  game.toasts = [];
  game.race.playerInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  renderer.trackIndex = -1; // force world rebuild
  renderer.particles = [];
}

function startAttract() {
  game.race = new Race({
    trackIndex: Math.floor(Math.random() * TRACKS.length),
    laps: 3, skill: 0.95, mode: 'race', profile: game.profile, seed: 41,
  });
  game.camCar = game.race.cars[0];
  renderer.trackIndex = -1;
}

function toTitle() {
  game.screen = 'title';
  game.champ = null;
  startAttract();
}

function handleAction(action) {
  sound.ensure();
  const p = game.profile;
  if (action === 'quick') { game.pickMode = 'race'; game.screen = 'tracks'; }
  else if (action === 'timetrial') { game.pickMode = 'timetrial'; game.screen = 'tracks'; }
  else if (action === 'champs') game.screen = 'champs';
  else if (action === 'garage') game.screen = 'garage';
  else if (action === 'cars') game.screen = 'cars';
  else if (action === 'title') toTitle();
  else if (action === 'tracks') { game.screen = 'tracks'; }
  else if (action.startsWith('track:')) {
    const ti = parseInt(action.slice(6), 10);
    startRace({ trackIndex: ti, mode: game.pickMode, skill: 1.0 });
  } else if (action.startsWith('champ:')) {
    const id = action.slice(6);
    const c = CHAMPIONSHIPS.find((x) => x.id === id);
    game.champ = { id, round: 0 };
    startRace({ trackIndex: c.tracks[0], skill: c.skill, championshipId: id, champRound: 0 });
  } else if (action.startsWith('car:')) {
    p.carIndex = parseInt(action.slice(4), 10);
    saveProfile(p);
  } else if (action.startsWith('buy:')) {
    const i = parseInt(action.slice(4), 10);
    const cost = CARS[i].cost;
    if (p.credits >= cost && !p.ownedCars.includes(i)) {
      p.credits -= cost;
      p.ownedCars.push(i);
      p.carIndex = i;
      if (p.ownedCars.length >= 4) {
        p.achievements['all-cars'] = true;
        game.toasts.push({ at: game.time, text: 'Collector — own 4 cars!' });
      }
      saveProfile(p);
    }
  } else if (action.startsWith('upg:')) {
    const id = action.slice(4);
    const u = UPGRADES.find((x) => x.id === id);
    const lvl = p.upgrades[id] || 0;
    if (lvl < u.levels && p.credits >= u.cost(lvl + 1)) {
      p.credits -= u.cost(lvl + 1);
      p.upgrades[id] = lvl + 1;
      if (lvl + 1 >= u.levels) {
        p.achievements['garage-full'] = true;
        game.toasts.push({ at: game.time, text: 'Full Works — maxed an upgrade!' });
      }
      saveProfile(p);
    }
  } else if (action === 'again') {
    if (game.champ && game.champ.round < 2) {
      const c = CHAMPIONSHIPS.find((x) => x.id === game.champ.id);
      game.champ.round++;
      startRace({ trackIndex: c.tracks[game.champ.round], skill: c.skill,
        championshipId: c.id, champRound: game.champ.round });
    } else if (game.lastRaceOpts) {
      startRace(game.lastRaceOpts);
    }
  } else if (action === 'resume') {
    game.screen = 'race';
  } else if (action === 'quit') {
    toTitle();
  }
}

const input = new Input(canvas, (x, y) => {
  for (const b of game.ui.buttons) {
    if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) {
      handleAction(b.action);
      return;
    }
  }
}, (key) => {
  if (key === 'p' || key === 'P') {
    if (game.screen === 'race') game.screen = 'pause';
    else if (game.screen === 'pause') game.screen = 'race';
  } else if (key === 'm' || key === 'M') {
    game.muted = !game.muted;
    sound.setMuted(game.muted);
  } else if (key === 'Escape') {
    if (game.screen === 'race') game.screen = 'pause';
    else if (game.screen === 'pause') game.screen = 'race';
    else if (game.screen !== 'title') toTitle();
  } else if ((key === 'r' || key === 'R') && game.screen === 'race' && game.race) {
    resetPlayer();
  }
});

function resetPlayer() {
  const race = game.race;
  const car = race.player;
  if (!car || car.finished) return;
  // Re-place on the centreline at the car's current distance.
  const pt = pointAt(race.track, car.dist);
  car.x = pt.x; car.y = pt.y;
  car.angle = Math.atan2(pt.ty, pt.tx);
  car.vx = 0; car.vy = 0;
  car._skidActive = false;
}

// Wrong-way tracking.
let wrongTimer = 0;
let lastRaceDist = 0;
let prevLights = 0;

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - (frame._last || now)) / 1000 || 0.016);
  frame._last = now;
  game.time += dt;
  game.ui.buttons = [];
  game.ui.hover = input.mouse || null;
  const race = game.race;

  if (game.screen === 'title' || game.screen === 'champs' || game.screen === 'tracks'
    || game.screen === 'cars' || game.screen === 'garage' || game.screen === 'trophies') {
    // Attract race runs behind the menus.
    if (!race) startAttract();
    race.playerInput = aiInput(race.player, race, race.rng);
    race.update(dt);
    if (race.phase === 'finished') startAttract();
    else {
      // Camera follows the leader.
      const leader = race.cars[race.order ? race.order[0] : 0];
      game.camCar = leader;
    }
  } else if (game.screen === 'race' && race) {
    // Countdown beeps.
    if (race.phase === 'countdown') {
      const lights = race.countdownLights();
      if (lights !== prevLights) {
        prevLights = lights;
        if (lights > 0) sound.beep(660, 0.12, 0.25);
      }
    }
    if (game.shot) {
      race.playerInput = aiInput(race.player, race, race.rng);
    } else {
      game.input = input.drive();
      race.playerInput = game.input;
    }
    const wasLap = race.player.lap;
    race.update(dt);
    if (race.phase === 'racing' && race.countdown <= 0 && prevLights !== -1) {
      prevLights = -1;
      sound.go();
      game.banner = 'GO!';
      game.bannerUntil = game.time + 1.2;
    }
    if (race.player.lap === race.laps && wasLap === race.laps - 1) {
      game.banner = 'FINAL LAP';
      game.bannerUntil = game.time + 2.5;
    }
    if (game.time > game.bannerUntil) game.banner = null;
    // Wrong way: raceDist falling while moving.
    if (race.phase === 'racing') {
      if (race.player.raceDist < lastRaceDist - 1) wrongTimer += dt;
      else wrongTimer = Math.max(0, wrongTimer - dt * 2);
      game.wrongWay = wrongTimer > 0.8;
      lastRaceDist = race.player.raceDist;
    }
    // Sounds.
    sound.engine(race.player.speedKmh, game.input.throttle || 0);
    sound.skid(race.player.drifting ? 1 : 0);
    if (race.player.wallTouch && race.player.hitCooldown > 0.5) sound.crash();
    if (race.player.damage >= 100 && !race._wreckNoted) {
      race._wreckNoted = true;
      renderer.shake = 14;
    }
    // Achievement toasts.
    for (const id of race.achievementsUnlocked.splice(0)) {
      const a = ACHIEVEMENTS.find((x) => x.id === id);
      if (a) game.toasts.push({ at: game.time, text: `${a.name} — ${a.desc}` });
    }
    if (race.phase === 'finished') {
      game.screen = 'results';
      game.camCar = race.player;
      if (race.results.playerPos === 1) sound.fanfare();
    }
    // Screenshot mode.
    if (game.shot && !game.shotReady) {
      const chk = checkShot(race, game.shot);
      game.shotInfo = chk.reason;
      if (chk.ready) {
        game.shotReady = true;
        window.__shotReady = true;
        window.__shotInfo = chk.reason;
      }
    }
  }

  // Draw.
  const ctx = renderer.ctx, W = canvas.width, H = canvas.height;
  if (race) {
    renderer.drawFrame(game, dt);
    if (game.screen === 'title') renderer.drawTitle(ctx, W, H, game);
    else if (game.screen === 'champs') renderer.drawChamps(ctx, W, H, game);
    else if (game.screen === 'tracks') renderer.drawTracks(ctx, W, H, game);
    else if (game.screen === 'cars') renderer.drawCars(ctx, W, H, game);
    else if (game.screen === 'garage') renderer.drawGarage(ctx, W, H, game);
    else if (game.screen === 'trophies') renderer.drawTrophies(ctx, W, H, game);
    else if (game.screen === 'results') renderer.drawResults(ctx, W, H, game);
    else if (game.screen === 'pause') renderer.drawPause(ctx, W, H, game);
  }
}

// Debug hooks for the screenshot harness and playtests.
window.__game = () => {
  const r = game.race;
  if (!r) return { screen: game.screen, phase: 'none' };
  return {
    screen: game.screen,
    phase: r.phase,
    track: r.trackDef.name,
    lap: r.player ? r.player.lap : 0,
    laps: r.laps,
    place: r.player ? r.player.position : 0,
    speed: r.player ? Math.round(r.player.speedKmh) : 0,
    time: r.time,
    cars: r.cars.map((c) => ({ name: c.name, pos: c.position, dist: Math.round(c.raceDist), speed: Math.round(c.speedKmh), dmg: Math.round(c.damage) })),
    shot: game.shot,
    shotReady: game.shotReady,
    shotInfo: game.shotInfo,
    errors: errors.length,
  };
};

// Shot mode: jump straight into a real race with the autopilot driving.
// The shot autopilot runs a slightly hotter pace so the player stays with
// the pack (better composed shots); it changes no shipped game balance.
if (shotName && SHOTS[shotName]) {
  game.shot = shotName;
  const cfg = SHOTS[shotName];
  startRace({ trackIndex: cfg.track, laps: cfg.laps, mode: 'race', skill: 1.0, seed: shotSeed });
  game.race.player.pace = 1.06;
  window.__shotReady = false;
} else {
  startAttract();
}

requestAnimationFrame(frame);
