// Cars, championships, garage upgrades and achievements.
// Pure data + small helpers; no DOM.
export const CARS = [
  { id: 'comet', name: 'Comet R-1', num: 7, color: '#ff7a1a', accent: '#ffd23d', body: 'gt', cost: 0,
    topSpeed: 208, accel: 62, grip: 0.80, steer: 2.6, brake: 70, durability: 100,
    blurb: 'Balanced starter. Forgiving, quick everywhere, master of nothing.' },
  { id: 'falcon', name: 'Falcon GT', num: 11, color: '#2f7de1', accent: '#9fd0ff', body: 'f1', cost: 400,
    topSpeed: 236, accel: 58, grip: 0.78, steer: 2.4, brake: 66, durability: 90,
    blurb: 'Top-speed monster. Fastest on the straights, laziest in the hairpins.' },
  { id: 'badger', name: 'Badger Rally', num: 23, color: '#8a5a2b', accent: '#ffd9a0', body: 'rally', cost: 600,
    topSpeed: 198, accel: 66, grip: 0.86, steer: 2.8, brake: 74, durability: 110,
    blurb: 'Grippy rally brute. Slow on paper, glued to the road in practice.' },
  { id: 'vortex', name: 'Vortex S', num: 31, color: '#9b59d0', accent: '#e3b8ff', body: 'gt', cost: 800,
    topSpeed: 218, accel: 78, grip: 0.80, steer: 2.7, brake: 72, durability: 85,
    blurb: 'Rocket off the line. Best acceleration in the field.' },
  { id: 'kestrel', name: 'Kestrel K-4', num: 44, color: '#18a999', accent: '#b8fff2', body: 'f1', cost: 1000,
    topSpeed: 224, accel: 64, grip: 0.82, steer: 3.0, brake: 70, durability: 95,
    blurb: 'Sharpest steering on the grid. Point it and it goes.' },
  { id: 'lynx', name: 'Lynx Sprint', num: 55, color: '#f2c200', accent: '#fff3a0', body: 'rally', cost: 1200,
    topSpeed: 202, accel: 70, grip: 0.84, steer: 2.9, brake: 80, durability: 90,
    blurb: 'Late-braking specialist. Out-brakes everyone into every corner.' },
  { id: 'orion', name: 'Orion GT-R', num: 88, color: '#22242a', accent: '#ff4d8d', body: 'gt', cost: 1500,
    topSpeed: 232, accel: 60, grip: 0.79, steer: 2.5, brake: 68, durability: 92,
    blurb: 'Near-top speed with a pink streak. Menace in the mirrors.' },
  { id: 'tempest', name: 'Tempest X', num: 5, color: '#f2f2f2', accent: '#ff2d2d', body: 'f1', cost: 2000,
    topSpeed: 228, accel: 72, grip: 0.77, steer: 2.6, brake: 70, durability: 70,
    blurb: 'Fragile rocket. Fastest package if you keep it off the walls.' },
];

export const DRIVERS = [
  { name: 'You', car: 0 },
  { name: 'Mara Voss', car: 1 }, { name: 'Dario Fontaine', car: 2 },
  { name: 'Kenji Sato', car: 3 }, { name: 'Petra Novak', car: 4 },
  { name: 'Leo Marchetti', car: 5 }, { name: 'Ines Duarte', car: 6 },
  { name: 'Tom Okafor', car: 7 },
];

export const CHAMPIONSHIPS = [
  { id: 'rookie', name: 'Rookie Cup', skill: 0.82, tracks: [0, 2, 5],
    desc: 'Harbour, Pinewood, Frostbite. Learn the ropes.', bonus: 300 },
  { id: 'pro', name: 'Pro Tour', skill: 0.92, tracks: [1, 3, 0],
    desc: 'Dunes, Neon Bay, Harbour. The pace steps up.', bonus: 800 },
  { id: 'grand', name: 'Grand Tour', skill: 1.0, tracks: [4, 3, 1],
    desc: 'Alpine, Neon Bay, Dunes. The full tour, no mercy.', bonus: 2000 },
];

export const POINTS = [25, 18, 15, 12, 10, 8, 6, 4];
// Credits: winner 500, then 350/250/180/140/110/80/50; +50 per fastest lap.
export const CREDITS = [500, 350, 250, 180, 140, 110, 80, 50];

export const UPGRADES = [
  { id: 'engine', name: 'Engine', desc: '+top speed, +acceleration', levels: 6,
    cost: (l) => 200 * l, apply: (s, l) => { s.topSpeed += 4 * l; s.accel += 3 * l; } },
  { id: 'tyres', name: 'Tyres', desc: '+grip in every corner', levels: 6,
    cost: (l) => 180 * l, apply: (s, l) => { s.grip += 0.015 * l; } },
  { id: 'aero', name: 'Aero', desc: '+top speed, steadier at speed', levels: 6,
    cost: (l) => 220 * l, apply: (s, l) => { s.topSpeed += 3 * l; s.steer += 0.05 * l; } },
  { id: 'brakes', name: 'Brakes', desc: '+braking power', levels: 6,
    cost: (l) => 150 * l, apply: (s, l) => { s.brake += 6 * l; } },
];

// Effective car stats after the player's garage upgrades.
export function tunedStats(car, upgrades) {
  const s = { ...car };
  for (const u of UPGRADES) {
    const lvl = upgrades[u.id] || 0;
    if (lvl > 0) u.apply(s, lvl);
  }
  s.grip = Math.min(s.grip, 0.98);
  return s;
}

export const ACHIEVEMENTS = [
  { id: 'first-win', name: 'First Blood', desc: 'Win any race.' },
  { id: 'first-podium', name: 'On the Box', desc: 'Finish on the podium.' },
  { id: 'rookie-champ', name: 'Rookie Champion', desc: 'Win the Rookie Cup.' },
  { id: 'pro-champ', name: 'Pro Champion', desc: 'Win the Pro Tour.' },
  { id: 'grand-champ', name: 'Grand Champion', desc: 'Win the Grand Tour.' },
  { id: 'hat-trick', name: 'Hat Trick', desc: 'Win 3 races in a row.' },
  { id: 'clean-race', name: 'Clean Sheet', desc: 'Win a race with under 2% damage.' },
  { id: 'pole-to-flag', name: 'Lights to Flag', desc: 'Lead every lap of a race you win.' },
  { id: 'last-to-first', name: 'Last to First', desc: 'Win from the back of the grid (P8).' },
  { id: 'fastest-lap', name: 'Fastest Lap', desc: 'Set the fastest lap of a race.' },
  { id: 'sub-85', name: 'Sub-85', desc: 'Lap any track in under 85 seconds.' },
  { id: 'sub-80', name: 'Sub-80', desc: 'Lap any track in under 80 seconds.' },
  { id: 'all-tracks', name: 'Tourist', desc: 'Race on all 6 tracks.' },
  { id: 'all-cars', name: 'Collector', desc: 'Own 4 different cars.' },
  { id: 'garage-full', name: 'Full Works', desc: 'Buy any upgrade to level 6.' },
  { id: 'rich', name: 'Big Spender', desc: 'Hold 3,000 credits at once.' },
  { id: 'drifter', name: 'Sideways', desc: 'Drift for 5 seconds in one race.' },
  { id: 'drift-king', name: 'Drift King', desc: 'Drift for 15 seconds in one race.' },
  { id: 'offroad', name: 'Off Piste', desc: 'Spend 10 seconds off the track.' },
  { id: 'survivor', name: 'Survivor', desc: 'Finish a race with over 40% damage.' },
  { id: 'wrecked', name: 'Wrecked', desc: 'Reach 100% damage and still finish.' },
  { id: 'fuel-light', name: 'Running on Fumes', desc: 'Finish a race with under 5% fuel.' },
  { id: 'overtime', name: 'Overtime', desc: 'Finish a 4-lap race.' },
  { id: 'time-trialist', name: 'Time Trialist', desc: 'Set a record lap in Time Trial.' },
  { id: 'night-owl', name: 'Night Owl', desc: 'Win at Neon Bay Circuit.' },
  { id: 'snow-plough', name: 'Snow Plough', desc: 'Win at Frostbite Oval.' },
  { id: 'desert-fox', name: 'Desert Fox', desc: 'Win at Ember Dunes.' },
  { id: 'mountaineer', name: 'Mountaineer', desc: 'Win at Alpine Pass.' },
  { id: 'forest-king', name: 'Forest King', desc: 'Win at Pinewood Ring.' },
  { id: 'harbour-master', name: 'Harbour Master', desc: 'Win at Harbour Loop.' },
];
