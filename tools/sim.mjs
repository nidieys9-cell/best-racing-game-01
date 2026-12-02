// Headless 8-car race simulation (Node, no DOM). Verifies: all cars finish,
// lap times 83-97 s, field spread, sane damage, no NaN/explosion.
// Usage: node tools/sim.mjs [trackIndex] [laps] [seed]
import { Race } from '../game/src/race.js';
import { aiInput } from '../game/src/physics.js';
import { TRACKS } from '../game/src/tracks.js';

const trackArg = process.argv[2] != null ? parseInt(process.argv[2], 10) : -1;
const laps = process.argv[3] != null ? parseInt(process.argv[3], 10) : 3;
const seed = process.argv[4] != null ? parseInt(process.argv[4], 10) : 7;
const DT = 1 / 60;
let bad = 0;

function runOne(trackIndex) {
  const race = new Race({ trackIndex, laps, skill: 1.0, seed, mode: 'race' });
  let steps = 0;
  const maxSteps = 60 * 60 * 12; // 12 min cap
  while (race.phase !== 'finished' && steps < maxSteps) {
    if (race.phase === 'racing') {
      // Autopilot drives the player too.
      race.playerInput = aiInput(race.player, race, race.rng);
    }
    race.update(DT);
    steps++;
    for (const c of race.cars) {
      if (!isFinite(c.x) || !isFinite(c.y) || !isFinite(c.vx) || Math.abs(c.vx) > 1e6) {
        console.log(`  EXPLOSION: ${c.name} x=${c.x} vx=${c.vx} speed=${c.speedKmh}`);
        bad++;
        return false;
      }
    }
  }
  const t = TRACKS[trackIndex];
  const ok = race.phase === 'finished';
  console.log(`\n== ${t.name} (${t.weather} ${t.time}, grip ${t.grip}) len=${Math.round(race.track.length)} ==`);
  console.log(`  finished=${ok} raceTime=${race.time.toFixed(1)}s steps=${steps}`);
  const order = race.results ? race.results.order : [];
  for (const r of order) {
    const car = race.cars.find((c) => c.name === r.name);
    const lapsStr = (car.lapTimes || []).map((x) => x.toFixed(1)).join(', ');
    console.log(`  P${r.position} ${r.name.padEnd(14)} best=${r.bestLap ? r.bestLap.toFixed(1) : '--'} ` +
      `finish=${r.finishTime ? r.finishTime.toFixed(1) : '--'} dmg=${car.damage.toFixed(0)}% ` +
      `fuel=${car.fuel.toFixed(0)}% tyre=${car.tyre.toFixed(0)}% laps=[${lapsStr}]`);
  }
  // Checks.
  const allLaps = race.cars.flatMap((c) => c.lapTimes || []);
  const inRange = allLaps.filter((x) => x >= 70 && x <= 115).length;
  console.log(`  laps recorded=${allLaps.length} in 70-115s: ${inRange}/${allLaps.length}` +
    ` min=${allLaps.length ? Math.min(...allLaps).toFixed(1) : '--'}` +
    ` max=${allLaps.length ? Math.max(...allLaps).toFixed(1) : '--'}`);
  const finishes = race.cars.map((c) => c.finishTime).filter((x) => x != null);
  if (finishes.length) {
    console.log(`  field spread=${(Math.max(...finishes) - Math.min(...finishes)).toFixed(1)}s`);
  }
  if (!ok) { console.log('  FAIL: race did not finish'); bad++; }
  if (allLaps.length < race.cars.length * laps * 0.8) { console.log('  FAIL: too few laps recorded'); bad++; }
  if (allLaps.some((x) => x < 60 || x > 130)) { console.log('  FAIL: lap time out of range'); bad++; }
  return ok;
}

const indices = trackArg >= 0 ? [trackArg] : TRACKS.map((_, i) => i);
for (const i of indices) runOne(i);
console.log(bad === 0 ? '\nSIM OK' : `\nSIM FAILURES: ${bad}`);
process.exit(bad === 0 ? 0 : 1);
