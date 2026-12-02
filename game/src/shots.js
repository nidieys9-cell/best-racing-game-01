// Screenshot mode: ?shot=<name>&seed=7 starts a real race with the
// autopilot driving and sets window.__shotReady when the scene is composed.
// Each shot has a content condition plus a max-seconds fallback so a shot
// never hangs.
import { pointAt } from './tracks.js';

export const SHOTS = {
  cover: { track: 0, laps: 3, maxSeconds: 110, label: 'Harbour pack battle in a corner' },
  start: { track: 0, laps: 3, maxSeconds: 30, label: 'Lights out, pack bunched' },
  night: { track: 3, laps: 3, maxSeconds: 90, label: 'Neon Bay, rain at night' },
  drift: { track: 4, laps: 3, maxSeconds: 90, label: 'Alpine, dusk fog at speed' },
};

function nearestRivalDist(race) {
  const p = race.player;
  let best = Infinity;
  for (const c of race.cars) {
    if (c === p) continue;
    const d = Math.hypot(c.x - p.x, c.y - p.y);
    if (d < best) best = d;
  }
  return best;
}

function maxCurvAhead(race, ahead = 500) {
  let m = 0;
  const d0 = race.player.dist;
  for (let d = 0; d <= ahead; d += 25) {
    m = Math.max(m, pointAt(race.track, d0 + d).curv);
  }
  return m;
}

// Returns {ready, reason} — ready when the shot's scene is composed.
export function checkShot(race, name) {
  const cfg = SHOTS[name];
  if (!cfg || race.phase !== 'racing') return { ready: false, reason: 'not racing' };
  const t = race.time;
  if (t >= cfg.maxSeconds) return { ready: true, reason: `fallback maxSeconds ${cfg.maxSeconds}` };
  const p = race.player;
  if (name === 'cover') {
    if (t > 14 && nearestRivalDist(race) < 260 && maxCurvAhead(race, 500) > 0.16) {
      return { ready: true, reason: `pack corner t=${t.toFixed(1)} rival=${nearestRivalDist(race).toFixed(0)}` };
    }
  } else if (name === 'start') {
    if (t >= 0.9 && t <= 2.6) return { ready: true, reason: `go+${t.toFixed(2)}s` };
  } else if (name === 'night') {
    if (t > 16 && nearestRivalDist(race) < 500) return { ready: true, reason: `night t=${t.toFixed(1)} rival=${nearestRivalDist(race).toFixed(0)}` };
  } else if (name === 'drift') {
    // Catch the car at speed in a corner (drift territory), not on a straight.
    if (t > 14 && p.speedKmh > 95 && maxCurvAhead(race, 400) > 0.22) {
      return { ready: true, reason: `drift t=${t.toFixed(1)} speed=${p.speedKmh.toFixed(0)} curv=${maxCurvAhead(race, 400).toFixed(2)}` };
    }
  }
  return { ready: false, reason: `waiting t=${t.toFixed(1)}` };
}
