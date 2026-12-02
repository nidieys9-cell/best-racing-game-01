// Canvas renderer: prerendered world, cars, particles, weather, HUD, menus.
// The world is painted once to an offscreen canvas (0.4 px per world unit)
// and blitted each frame; only cars, marks and overlays are drawn live.
import { clamp, lerp, makeRng, fmtTime } from './rng.js';
import { TRACKS } from './tracks.js';
import { CARS, ACHIEVEMENTS, UPGRADES, CHAMPIONSHIPS } from './cars.js';

const WORLD_SCALE = 0.4; // px per world unit in the prerender
const PAD = 420;         // world units of margin around the track bounds
const VIEW_SCALE = 1.15; // screen px per world unit at 720p

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.worldCanvas = null;
    this.worldOrigin = { x: 0, y: 0 }; // world coords of the prerender's (0,0)
    this.trackIndex = -1;
    this.minimapPts = [];
    this.particles = [];
    this.rng = makeRng(99);
    this.shake = 0;
  }

  // ---- World prerender ---------------------------------------------------
  buildWorld(track) {
    const def = track.def;
    const b = track.bounds;
    const w = Math.ceil((b.maxX - b.minX + PAD * 2) * WORLD_SCALE);
    const h = Math.ceil((b.maxY - b.minY + PAD * 2) * WORLD_SCALE);
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d');
    const ox = b.minX - PAD, oy = b.minY - PAD;
    this.worldOrigin = { x: ox, y: oy };
    const X = (x) => (x - ox) * WORLD_SCALE;
    const Y = (y) => (y - oy) * WORLD_SCALE;

    // Ground.
    ctx.fillStyle = def.ground;
    ctx.fillRect(0, 0, w, h);
    const grng = makeRng(def.seed * 31 + 7);
    for (let i = 0; i < 90; i++) {
      ctx.fillStyle = grng.chance(0.5) ? def.groundAlt : def.ground;
      ctx.globalAlpha = 0.25 + grng.next() * 0.3;
      const gx = grng.range(0, w), gy = grng.range(0, h), gr = grng.range(30, 160);
      ctx.beginPath(); ctx.arc(gx, gy, gr, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Asphalt ribbon: wide edge-colour stroke, then asphalt, then dashes.
    const path = () => {
      ctx.beginPath();
      for (let i = 0; i <= track.xs.length; i++) {
        const j = i % track.xs.length;
        if (i === 0) ctx.moveTo(X(track.xs[j]), Y(track.ys[j]));
        else ctx.lineTo(X(track.xs[j]), Y(track.ys[j]));
      }
      ctx.closePath();
    };
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    path();
    ctx.strokeStyle = def.edge;
    ctx.lineWidth = (def.halfWidth * 2 + 10) * WORLD_SCALE;
    ctx.stroke();
    path();
    ctx.strokeStyle = def.asphalt;
    ctx.lineWidth = def.halfWidth * 2 * WORLD_SCALE;
    ctx.stroke();
    // Centre dashes.
    ctx.setLineDash([26 * WORLD_SCALE, 30 * WORLD_SCALE]);
    path();
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.setLineDash([]);

    // Red/white curbs on the outside of sharp corners.
    for (let i = 0; i < track.xs.length; i += 2) {
      if (track.curv[i] > 0.35) {
        const s = Math.sign(track.curv[i]) || 1;
        const px = track.xs[i] + track.nx[i] * (def.halfWidth + 8) * 1;
        const py = track.ys[i] + track.ny[i] * (def.halfWidth + 8) * 1;
        ctx.fillStyle = (Math.floor(i / 4) % 2 === 0) ? '#d23b2e' : '#f2f2f2';
        ctx.save();
        ctx.translate(X(px), Y(py));
        ctx.rotate(Math.atan2(track.ty[i], track.tx[i]));
        ctx.fillRect(-7, -7, 14, 14);
        ctx.restore();
      }
    }

    // Checkered start band at distance 0.
    const p0 = { x: track.xs[0], y: track.ys[0], tx: track.tx[0], ty: track.ty[0], nx: track.nx[0], ny: track.ny[0] };
    ctx.save();
    ctx.translate(X(p0.x), Y(p0.y));
    ctx.rotate(Math.atan2(p0.ty, p0.tx));
    const bw = def.halfWidth * 2 * WORLD_SCALE, bh = 16 * WORLD_SCALE;
    for (let r = 0; r < 2; r++) {
      for (let c = 0; c < 8; c++) {
        ctx.fillStyle = (r + c) % 2 === 0 ? '#111' : '#fff';
        ctx.fillRect(-bw / 2 + (c * bw) / 8, -bh / 2 + r * bh / 2, bw / 8, bh / 2);
      }
    }
    ctx.restore();

    // Scenery.
    for (const it of track.scenery) this.drawScenery(ctx, X, Y, it, def);
    this.worldCanvas = cv;
    this.trackIndex = TRACKS.indexOf(def);

    // Minimap outline (normalised to 0..1).
    const mw = b.maxX - b.minX || 1, mh = b.maxY - b.minY || 1;
    this.minimapPts = [];
    for (let i = 0; i < track.xs.length; i += 4) {
      this.minimapPts.push([(track.xs[i] - b.minX) / mw, (track.ys[i] - b.minY) / mh]);
    }
  }

  drawScenery(ctx, X, Y, it, def) {
    const x = X(it.x), y = Y(it.y), s = it.s * WORLD_SCALE * it.shade;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(it.rot);
    switch (it.kind) {
      case 'pine': {
        ctx.fillStyle = 'rgba(0,0,0,0.18)';
        ctx.beginPath(); ctx.ellipse(4, 5, s * 0.9, s * 0.55, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = def.id === 'frostbite' ? '#2e6b4f' : '#2c5a26';
        ctx.beginPath(); ctx.moveTo(0, -s); ctx.lineTo(s * 0.75, s * 0.6); ctx.lineTo(-s * 0.75, s * 0.6); ctx.closePath(); ctx.fill();
        if (def.id === 'frostbite') { ctx.fillStyle = '#e8f2f8'; ctx.beginPath(); ctx.moveTo(0, -s); ctx.lineTo(s * 0.4, -s * 0.25); ctx.lineTo(-s * 0.4, -s * 0.25); ctx.closePath(); ctx.fill(); }
        break;
      }
      case 'palm': {
        ctx.strokeStyle = '#7a5a30'; ctx.lineWidth = Math.max(2, s * 0.14);
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -s * 0.7); ctx.stroke();
        ctx.fillStyle = '#3f8a3a';
        for (let k = 0; k < 5; k++) {
          ctx.save(); ctx.rotate((k / 5) * Math.PI * 2);
          ctx.beginPath(); ctx.ellipse(s * 0.45, 0, s * 0.5, s * 0.16, 0, 0, Math.PI * 2); ctx.fill();
          ctx.restore();
        }
        break;
      }
      case 'rock': {
        ctx.fillStyle = 'rgba(0,0,0,0.15)';
        ctx.beginPath(); ctx.ellipse(3, 4, s, s * 0.6, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = def.id === 'dunes' ? '#a87c4f' : '#7d7d7d';
        ctx.beginPath(); ctx.arc(0, 0, s * 0.8, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.25)';
        ctx.beginPath(); ctx.arc(-s * 0.25, -s * 0.3, s * 0.35, 0, Math.PI * 2); ctx.fill();
        break;
      }
      case 'cactus': {
        ctx.fillStyle = '#3f7d3a';
        rr(ctx, -s * 0.25, -s, s * 0.5, s * 1.6, s * 0.2); ctx.fill();
        rr(ctx, -s * 0.8, -s * 0.5, s * 0.35, s * 0.7, s * 0.15); ctx.fill();
        rr(ctx, s * 0.45, -s * 0.7, s * 0.35, s * 0.7, s * 0.15); ctx.fill();
        break;
      }
      case 'dune': {
        ctx.fillStyle = 'rgba(214,164,90,0.8)';
        ctx.beginPath(); ctx.ellipse(0, 0, s, s * 0.45, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,230,170,0.5)';
        ctx.beginPath(); ctx.ellipse(-s * 0.15, -s * 0.08, s * 0.6, s * 0.22, 0, 0, Math.PI * 2); ctx.fill();
        break;
      }
      case 'stand': {
        ctx.fillStyle = 'rgba(0,0,0,0.2)';
        ctx.fillRect(-s * 0.5 + 4, -s * 0.2 + 5, s, s * 0.45);
        ctx.fillStyle = '#c8cdd4';
        ctx.fillRect(-s * 0.5, -s * 0.25, s, s * 0.4);
        ctx.fillStyle = '#5a6b7d';
        for (let r = 0; r < 3; r++) ctx.fillRect(-s * 0.45, -s * 0.2 + r * s * 0.13, s * 0.9, s * 0.07);
        break;
      }
      case 'tent': {
        ctx.fillStyle = it.shade > 0.95 ? '#d2543a' : '#e8e2d2';
        ctx.beginPath(); ctx.moveTo(0, -s * 0.8); ctx.lineTo(s * 0.8, s * 0.6); ctx.lineTo(-s * 0.8, s * 0.6); ctx.closePath(); ctx.fill();
        break;
      }
      case 'tyre': {
        ctx.fillStyle = '#1c1c1e';
        ctx.beginPath(); ctx.arc(0, 0, s * 0.55, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#333';
        ctx.beginPath(); ctx.arc(0, 0, s * 0.3, 0, Math.PI * 2); ctx.fill();
        break;
      }
      case 'building': {
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        ctx.fillRect(-s * 0.4 + 5, -s * 0.3 + 6, s * 0.8, s * 0.6);
        ctx.fillStyle = '#3a3f4a';
        ctx.fillRect(-s * 0.4, -s * 0.3, s * 0.8, s * 0.6);
        ctx.fillStyle = '#ffd94d';
        for (let wx = -0.3; wx <= 0.3; wx += 0.2) {
          for (let wy = -0.2; wy <= 0.15; wy += 0.18) {
            if (((wx * 7 + wy * 13) | 0) % 3 !== 0) ctx.fillRect(wx * s, wy * s, s * 0.07, s * 0.07);
          }
        }
        break;
      }
      case 'billboard': {
        ctx.fillStyle = '#222';
        ctx.fillRect(-s * 0.5, -s * 0.35, s, s * 0.7);
        ctx.fillStyle = ['#ff4d8d', '#37c8e8', '#ffd23d'][(Math.floor(it.x) % 3 + 3) % 3];
        ctx.fillRect(-s * 0.44, -s * 0.29, s * 0.88, s * 0.58);
        break;
      }
      case 'lamp': {
        ctx.fillStyle = '#444';
        ctx.beginPath(); ctx.arc(0, 0, s * 0.12, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,220,120,0.85)';
        ctx.beginPath(); ctx.arc(0, 0, s * 0.3, 0, Math.PI * 2); ctx.fill();
        break;
      }
      case 'buoy': {
        ctx.fillStyle = '#ff5a3c';
        ctx.beginPath(); ctx.arc(0, 0, s * 0.5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.arc(0, 0, s * 0.22, 0, Math.PI * 2); ctx.fill();
        break;
      }
      default: {
        ctx.fillStyle = '#666';
        ctx.beginPath(); ctx.arc(0, 0, s * 0.5, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();
  }

  // ---- Frame ---------------------------------------------------------------
  // game: the app state {race, screen, profile, ...}; camTarget: {x, y}
  drawFrame(game, dt) {
    const ctx = this.ctx, W = this.canvas.width, H = this.canvas.height;
    const race = game.race;
    const track = race.track;
    if (this.trackIndex !== race.trackIndex || !this.worldCanvas) this.buildWorld(track);
    // Camera: follow the focus car with a little velocity lookahead.
    const focus = game.camCar || race.player;
    const scale = VIEW_SCALE * (H / 720);
    const fwdU = (focus.speedKmh || 0) * 2.55; // world units/s
    const cx = focus.x + Math.cos(focus.angle) * fwdU * 0.35;
    const cy = focus.y + Math.sin(focus.angle) * fwdU * 0.35;
    const shakeX = this.shake > 0 ? (this.rng.next() - 0.5) * this.shake : 0;
    const shakeY = this.shake > 0 ? (this.rng.next() - 0.5) * this.shake : 0;
    this.shake = Math.max(0, this.shake - dt * 30);
    ctx.save();
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = track.def.ground;
    ctx.fillRect(0, 0, W, H);
    ctx.translate(W / 2 - cx * scale + shakeX, H / 2 - cy * scale + shakeY);
    ctx.scale(scale, scale);
    // World: the prerender is in world units; its origin is a world
    // coordinate, and its size is canvas px / WORLD_SCALE world units.
    ctx.drawImage(this.worldCanvas,
      this.worldOrigin.x, this.worldOrigin.y,
      this.worldCanvas.width / WORLD_SCALE, this.worldCanvas.height / WORLD_SCALE);
    // Skid marks (break across teleports: each polyline is one drift run).
    ctx.strokeStyle = 'rgba(20,20,22,0.5)';
    ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const car of race.cars) {
      for (const seg of car.skids) {
        if (seg.length < 4) continue;
        ctx.beginPath();
        ctx.moveTo(seg[0], seg[1]);
        for (let i = 2; i < seg.length; i += 2) ctx.lineTo(seg[i], seg[i + 1]);
        ctx.stroke();
      }
    }
    // Cars (player last so it draws on top).
    const drawOrder = race.cars.slice().sort((a, b) => (a.isPlayer ? 1 : 0) - (b.isPlayer ? 1 : 0));
    for (const car of drawOrder) this.drawCar(ctx, car, game);
    // Particles.
    this._lastCars = race.cars;
    this.drawParticles(ctx, dt);
    ctx.restore();
    // Weather + light overlays (screen space).
    this.drawWeather(ctx, W, H, track.def, game.time, race);
    // HUD (race screens only).
    if (game.screen === 'race' || game.screen === 'pause' || game.screen === 'results') {
      this.drawHUD(ctx, W, H, game);
    }
  }

  drawCar(ctx, car, game) {
    const s = car.stats;
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.rotate(car.angle);
    // Shadow.
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath(); ctx.ellipse(2, 3, 26, 15, 0, 0, Math.PI * 2); ctx.fill();
    // Body by silhouette.
    const len = car.body === 'f1' ? 52 : car.body === 'rally' ? 44 : 48;
    const wid = car.body === 'f1' ? 22 : car.body === 'rally' ? 26 : 24;
    // Wheels.
    ctx.fillStyle = '#141414';
    const wl = len * 0.32, ww = 5;
    for (const [wx, wy] of [[-len * 0.28, -wid / 2 - 2], [len * 0.28, -wid / 2 - 2], [-len * 0.28, wid / 2 - 2], [len * 0.28, wid / 2 - 2]]) {
      ctx.fillRect(wx - wl / 2, wy - ww / 2, wl, ww);
    }
    // Body.
    ctx.fillStyle = car.color;
    rr(ctx, -len / 2, -wid / 2, len, wid, car.body === 'f1' ? 4 : 8);
    ctx.fill();
    // Nose + accent stripe.
    ctx.fillStyle = car.accent;
    ctx.fillRect(len * 0.18, -wid / 2 + 2, len * 0.22, 3);
    ctx.fillRect(len * 0.18, wid / 2 - 5, len * 0.22, 3);
    if (car.body === 'f1') {
      ctx.fillStyle = car.accent;
      ctx.fillRect(-len / 2 - 3, -wid / 2 - 3, 5, wid + 6); // rear wing
      ctx.fillStyle = '#222';
      ctx.fillRect(len * 0.32, -wid / 2 + 3, 6, wid - 6); // front wing
    } else if (car.body === 'rally') {
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.fillRect(-len * 0.1, -wid / 2, len * 0.2, wid); // roof band
    }
    // Windshield + cockpit.
    ctx.fillStyle = 'rgba(20,30,45,0.9)';
    rr(ctx, len * 0.02, -wid / 2 + 4, len * 0.2, wid - 8, 4);
    ctx.fill();
    // Number roundel.
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(-len * 0.08, 0, 8.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#111';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(car.num), -len * 0.08, 0.5);
    ctx.restore();
    // Player marker.
    if (car.isPlayer && game.screen !== 'results') {
      ctx.save();
      ctx.translate(car.x, car.y - 34);
      ctx.fillStyle = '#ffd23d';
      ctx.beginPath(); ctx.moveTo(0, 10); ctx.lineTo(-8, -4); ctx.lineTo(8, -4); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    // Headlight glow at night (small and dim — never a white blob).
    if (game.race && game.race.trackDef.time === 'NIGHT') {
      ctx.save();
      ctx.translate(car.x, car.y);
      ctx.rotate(car.angle);
      const g = ctx.createRadialGradient(30, 0, 2, 30, 0, 46);
      g.addColorStop(0, 'rgba(255,240,180,0.20)');
      g.addColorStop(1, 'rgba(255,240,180,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(30, 0, 46, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  }

  drawParticles(ctx, dt) {
    // Smoke puffs from drifting cars.
    for (const car of this._lastCars || []) {
      if (car.smoke > 0.3 && Math.random() < 0.5) {
        this.particles.push({
          x: car.x - Math.cos(car.angle) * 18, y: car.y - Math.sin(car.angle) * 18,
          vx: (this.rng.next() - 0.5) * 20, vy: (this.rng.next() - 0.5) * 20,
          life: 0.7, max: 0.7, r: 7 + this.rng.next() * 6,
        });
      }
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) { this.particles.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt;
      ctx.fillStyle = `rgba(220,220,220,${0.35 * (p.life / p.max)})`;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r * (1.6 - p.life / p.max), 0, Math.PI * 2); ctx.fill();
    }
    if (this.particles.length > 220) this.particles.splice(0, this.particles.length - 220);
  }

  drawWeather(ctx, W, H, def, time, race) {
    if (def.weather === 'RAIN') {
      ctx.strokeStyle = 'rgba(200,215,235,0.35)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let i = 0; i < 90; i++) {
        const x = ((i * 137.5 + time * 420) % (W + 60)) - 30;
        const y = ((i * 89.3 + time * 900) % (H + 40)) - 20;
        ctx.moveTo(x, y); ctx.lineTo(x - 6, y + 16);
      }
      ctx.stroke();
    }
    if (def.weather === 'SNOW') {
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      for (let i = 0; i < 70; i++) {
        const x = ((i * 173.7 + time * 36 + Math.sin(time * 2 + i) * 14) % (W + 20)) - 10;
        const y = ((i * 131.1 + time * 70) % (H + 20)) - 10;
        ctx.beginPath(); ctx.arc(x, y, 2.2, 0, Math.PI * 2); ctx.fill();
      }
    }
    if (def.time === 'DUSK') {
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, 'rgba(255,120,40,0.10)');
      g.addColorStop(1, 'rgba(120,40,90,0.14)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }
    if (def.weather === 'FOG') {
      const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.25, W / 2, H / 2, H * 0.75);
      g.addColorStop(0, 'rgba(200,205,190,0)');
      g.addColorStop(1, 'rgba(200,205,190,0.42)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }
    if (def.time === 'NIGHT') {
      const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.18, W / 2, H / 2, H * 0.72);
      g.addColorStop(0, 'rgba(8,10,24,0.12)');
      g.addColorStop(1, 'rgba(8,10,24,0.55)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }
  }

  // ---- HUD -------------------------------------------------------------------
  panel(ctx, x, y, w, h) {
    ctx.fillStyle = 'rgba(10,12,16,0.72)';
    rr(ctx, x, y, w, h, 12); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 1.5;
    rr(ctx, x, y, w, h, 12); ctx.stroke();
  }

  drawHUD(ctx, W, H, game) {
    const race = game.race;
    const p = race.player;
    const def = race.trackDef;
    const record = game.profile.records?.[def.id];
    ctx.textBaseline = 'alphabetic';
    // Top-left: position.
    this.panel(ctx, 16, 14, 150, 92);
    ctx.fillStyle = '#ffd23d';
    ctx.font = 'bold 52px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`P${p.position ?? 8}`, 30, 62);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 22px sans-serif';
    ctx.fillText('/ 8', 96, 60);
    ctx.fillStyle = '#cfe0ff';
    ctx.font = '16px sans-serif';
    ctx.fillText(p.position === 1 ? 'LEADER' : `GAP +${(p.gap || 0).toFixed(1)}s`, 30, 90);
    // Top-centre: lap + clock + track.
    this.panel(ctx, W / 2 - 165, 14, 330, 92);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 40px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`LAP ${Math.min(p.lap || 1, race.laps)} / ${race.laps}`, W / 2, 52);
    ctx.font = '22px sans-serif';
    ctx.fillStyle = '#dfe8ff';
    ctx.fillText(fmtTime(race.time), W / 2, 80);
    ctx.font = '15px sans-serif';
    ctx.fillStyle = '#9fb4d8';
    ctx.fillText(`${def.name}  •  ${def.weather}  •  ${def.time}`, W / 2, 100);
    // Top-right: laps.
    this.panel(ctx, W - 216, 14, 200, 92);
    ctx.textAlign = 'left';
    ctx.font = '17px sans-serif';
    ctx.fillStyle = '#dfe8ff';
    ctx.fillText('BEST', W - 200, 38);
    ctx.fillText('LAST', W - 200, 62);
    ctx.fillStyle = '#ffd23d';
    ctx.fillText('RECORD', W - 200, 86);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#fff';
    ctx.fillText(p.bestLap ? fmtTime(p.bestLap) : '--:--.---', W - 32, 38);
    ctx.fillText(p.lastLap ? fmtTime(p.lastLap) : '--:--.---', W - 32, 62);
    ctx.fillStyle = '#ffd23d';
    ctx.fillText(record ? fmtTime(record) : '--:--.---', W - 32, 86);
    // Bottom-right: speed.
    this.panel(ctx, W - 216, H - 106, 200, 92);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 56px sans-serif';
    ctx.fillText(String(Math.round(p.speedKmh || 0)), W - 76, H - 44);
    ctx.font = 'bold 18px sans-serif';
    ctx.fillStyle = '#9fb4d8';
    ctx.fillText('km/h', W - 30, H - 44);
    const thr = game.input?.throttle || 0;
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(W - 200, H - 30, 168, 8);
    ctx.fillStyle = thr > 0 ? '#37d67a' : '#888';
    ctx.fillRect(W - 200, H - 30, 168 * clamp(thr, 0, 1), 8);
    // Bottom-left: minimap + condition bars.
    this.panel(ctx, 16, H - 176, 190, 130);
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    this.minimapPts.forEach(([nx, ny], i) => {
      const mx = 30 + nx * 162, my = H - 164 + ny * 104;
      if (i === 0) ctx.moveTo(mx, my); else ctx.lineTo(mx, my);
    });
    ctx.closePath(); ctx.stroke();
    for (const car of race.cars) {
      const idx = Math.max(0, Math.min(719, car.idx || 0));
      const b = race.track.bounds;
      const nx = (race.track.xs[idx] - b.minX) / (b.maxX - b.minX);
      const ny = (race.track.ys[idx] - b.minY) / (b.maxY - b.minY);
      ctx.fillStyle = car.isPlayer ? '#ffd23d' : car.color;
      ctx.beginPath();
      ctx.arc(30 + nx * 162, H - 164 + ny * 104, car.isPlayer ? 5 : 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
    // Tyre / fuel / damage bars.
    const barY = H - 44;
    const bars = [
      ['TYRE', p.tyre / 100, '#37d67a'],
      ['FUEL', p.fuel / 100, '#4da3ff'],
      ['DMG', 1 - p.damage / 100, '#ff9f2e'],
    ];
    ctx.font = 'bold 11px sans-serif';
    bars.forEach(([label, frac, col], i) => {
      const bx = 16 + i * 64;
      ctx.fillStyle = '#9fb4d8';
      ctx.textAlign = 'left';
      ctx.fillText(label, bx + 2, barY - 4);
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.fillRect(bx, barY, 58, 8);
      ctx.fillStyle = col;
      ctx.fillRect(bx, barY, 58 * clamp(frac, 0, 1), 8);
    });
    // Centre banners.
    ctx.textAlign = 'center';
    if (race.phase === 'countdown') {
      const lights = race.countdownLights();
      ctx.fillStyle = 'rgba(10,12,16,0.6)';
      ctx.beginPath(); ctx.arc(W / 2, H * 0.32, 62, 0, Math.PI * 2); ctx.fill();
      if (lights > 0) {
        ctx.fillStyle = '#ff3b30';
        ctx.font = 'bold 84px sans-serif';
        ctx.fillText(String(lights), W / 2, H * 0.32 + 30);
      }
      // Light gantry.
      for (let i = 0; i < 3; i++) {
        ctx.fillStyle = i < lights ? '#ff3b30' : '#333';
        ctx.beginPath(); ctx.arc(W / 2 - 44 + i * 44, H * 0.32 - 84, 13, 0, Math.PI * 2); ctx.fill();
      }
    }
    if (game.banner) {
      ctx.fillStyle = 'rgba(10,12,16,0.72)';
      const bw = ctx.measureText(game.banner).width + 60;
      rr(ctx, W / 2 - bw / 2, H * 0.2 - 34, bw, 62, 10); ctx.fill();
      ctx.fillStyle = '#ffd23d';
      ctx.font = 'bold 40px sans-serif';
      ctx.fillText(game.banner, W / 2, H * 0.2 + 8);
    }
    // Wrong way.
    if (game.wrongWay) {
      ctx.fillStyle = '#ff3b30';
      ctx.font = 'bold 34px sans-serif';
      ctx.fillText('⚠ WRONG WAY', W / 2, H * 0.62);
    }
    // Achievement toasts (latest first, fade).
    const now = game.time;
    game.toasts = game.toasts || [];
    game.toasts.slice(-3).forEach((t, i) => {
      const age = now - t.at;
      if (age > 4) return;
      const a = age > 3 ? 4 - age : 1;
      ctx.globalAlpha = a;
      this.panel(ctx, W / 2 - 190, 130 + i * 46, 380, 38);
      ctx.fillStyle = '#ffd23d';
      ctx.font = 'bold 18px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`🏆 ${t.text}`, W / 2, 130 + i * 46 + 25);
      ctx.globalAlpha = 1;
    });
  }

  // ---- Menus -----------------------------------------------------------------
  // Each menu draws itself and registers buttons into game.ui.buttons.
  // Buttons: {x, y, w, h, label, action, disabled}
  button(ctx, game, x, y, w, h, label, action, opts = {}) {
    const hover = game.ui.hover && game.ui.hover.x >= x && game.ui.hover.x <= x + w
      && game.ui.hover.y >= y && game.ui.hover.y <= y + h;
    ctx.fillStyle = opts.disabled ? 'rgba(60,64,72,0.85)' : hover ? '#ffd23d' : 'rgba(20,24,32,0.88)';
    rr(ctx, x, y, w, h, 10); ctx.fill();
    ctx.strokeStyle = opts.disabled ? '#555' : hover ? '#fff' : 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 1.5;
    rr(ctx, x, y, w, h, 10); ctx.stroke();
    ctx.fillStyle = opts.disabled ? '#999' : hover ? '#111' : '#fff';
    ctx.font = `bold ${opts.small ? 17 : 20}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(label, x + w / 2, y + h / 2 + (opts.small ? 6 : 7));
    if (opts.sub) {
      ctx.fillStyle = hover ? '#333' : '#9fb4d8';
      ctx.font = '14px sans-serif';
      ctx.fillText(opts.sub, x + w / 2, y + h - 12);
    }
    if (!opts.disabled) game.ui.buttons.push({ x, y, w, h, action });
  }

  drawTitle(ctx, W, H, game) {
    ctx.fillStyle = 'rgba(8,10,18,0.55)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd23d';
    ctx.font = 'bold 84px sans-serif';
    ctx.fillText('APEX', W / 2, 150);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 84px sans-serif';
    ctx.fillText('GRAND TOUR', W / 2, 232);
    ctx.fillStyle = '#cfe0ff';
    ctx.font = '22px sans-serif';
    ctx.fillText('6 circuits  •  8 cars  •  3 championships  •  24 upgrades  •  30 trophies', W / 2, 272);
    const bx = W / 2 - 170;
    this.button(ctx, game, bx, 310, 340, 56, '▶  QUICK RACE', 'quick');
    this.button(ctx, game, bx, 378, 340, 56, '🏆  CHAMPIONSHIPS', 'champs');
    this.button(ctx, game, bx, 446, 340, 56, '🚗  GARAGE & CARS', 'garage');
    this.button(ctx, game, bx, 514, 340, 56, '⏱  TIME TRIAL', 'timetrial');
    this.button(ctx, game, bx, 582, 340, 44, 'How to play  •  Arrows/WASD drive, Space drift, R reset, P pause', 'help', { small: true, disabled: true });
    ctx.fillStyle = '#9fb4d8';
    ctx.font = '16px sans-serif';
    ctx.fillText(`Credits: ${game.profile.credits}   •   Wins: ${game.profile.wins}   •   Trophies: ${Object.keys(game.profile.achievements).length}/30`, W / 2, 668);
  }

  drawChamps(ctx, W, H, game) {
    ctx.fillStyle = 'rgba(8,10,18,0.72)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 44px sans-serif';
    ctx.fillText('CHAMPIONSHIPS', W / 2, 84);
    CHAMPIONSHIPS.forEach((c, i) => {
      const y = 140 + i * 150;
      const won = game.profile.champWins[c.id];
      this.panel(ctx, W / 2 - 330, y, 660, 128);
      ctx.textAlign = 'left';
      ctx.fillStyle = won ? '#ffd23d' : '#fff';
      ctx.font = 'bold 30px sans-serif';
      ctx.fillText(`${won ? '🏆 ' : ''}${c.name}`, W / 2 - 300, y + 42);
      ctx.fillStyle = '#cfe0ff';
      ctx.font = '18px sans-serif';
      ctx.fillText(c.desc, W / 2 - 300, y + 72);
      ctx.fillStyle = '#9fb4d8';
      ctx.font = '16px sans-serif';
      ctx.fillText(`AI skill ${c.skill}  •  Title bonus ${c.bonus} credits`, W / 2 - 300, y + 100);
      this.button(ctx, game, W / 2 + 150, y + 38, 150, 52, 'RACE →', `champ:${c.id}`);
    });
    this.button(ctx, game, W / 2 - 90, 620, 180, 48, '← BACK', 'title');
  }

  drawTracks(ctx, W, H, game) {
    ctx.fillStyle = 'rgba(8,10,18,0.72)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 44px sans-serif';
    ctx.fillText(game.pickMode === 'timetrial' ? 'TIME TRIAL — PICK A TRACK' : 'QUICK RACE — PICK A TRACK', W / 2, 84);
    TRACKS.forEach((t, i) => {
      const col = i % 3, row = Math.floor(i / 3);
      const x = 90 + col * 390, y = 130 + row * 240;
      this.panel(ctx, x, y, 360, 210);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#ffd23d';
      ctx.font = 'bold 26px sans-serif';
      ctx.fillText(t.name, x + 20, y + 42);
      ctx.fillStyle = '#fff';
      ctx.font = '18px sans-serif';
      ctx.fillText(`${t.sub}  •  ${t.weather}  •  ${t.time}`, x + 20, y + 72);
      ctx.fillStyle = '#cfe0ff';
      ctx.font = '15px sans-serif';
      ctx.fillText(t.desc, x + 20, y + 100, 320);
      ctx.fillStyle = '#9fb4d8';
      const rec = game.profile.records[t.id];
      ctx.fillText(`Grip ${t.grip}  •  Par ${t.par}s  •  Best ${rec ? fmtTime(rec) : '--:--'}`, x + 20, y + 128);
      this.button(ctx, game, x + 20, y + 148, 320, 44, 'RACE HERE →', `track:${i}`, { small: true });
    });
    this.button(ctx, game, W / 2 - 90, 640, 180, 48, '← BACK', 'title');
  }

  drawCars(ctx, W, H, game) {
    ctx.fillStyle = 'rgba(8,10,18,0.72)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 44px sans-serif';
    ctx.fillText('CHOOSE YOUR CAR', W / 2, 84);
    ctx.fillStyle = '#ffd23d';
    ctx.font = '20px sans-serif';
    ctx.fillText(`Credits: ${game.profile.credits}`, W / 2, 114);
    CARS.forEach((c, i) => {
      const col = i % 4, row = Math.floor(i / 4);
      const x = 70 + col * 300, y = 140 + row * 240;
      const owned = game.profile.ownedCars.includes(i);
      const selected = game.profile.carIndex === i;
      this.panel(ctx, x, y, 280, 210);
      if (selected) {
        ctx.strokeStyle = '#ffd23d'; ctx.lineWidth = 3;
        rr(ctx, x, y, 280, 210, 12); ctx.stroke();
      }
      // Car swatch.
      ctx.save();
      ctx.translate(x + 140, y + 62);
      ctx.fillStyle = c.color;
      rr(ctx, -52, -13, 104, 26, 8); ctx.fill();
      ctx.fillStyle = c.accent;
      ctx.fillRect(20, -11, 22, 4); ctx.fillRect(20, 7, 22, 4);
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(-8, 0, 10, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#111';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(c.num), -8, 4);
      ctx.restore();
      ctx.textAlign = 'left';
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 22px sans-serif';
      ctx.fillText(c.name, x + 18, y + 122);
      ctx.fillStyle = '#cfe0ff';
      ctx.font = '14px sans-serif';
      ctx.fillText(`Top ${c.topSpeed}  •  Acc ${c.accel}  •  Grip ${c.grip}  •  Steer ${c.steer}`, x + 18, y + 146);
      ctx.fillText(c.blurb, x + 18, y + 168, 244);
      const label = selected ? '✓ SELECTED' : owned ? 'SELECT' : `BUY — ${c.cost} CR`;
      this.button(ctx, game, x + 18, y + 178, 244, 40,
        label, owned ? `car:${i}` : `buy:${i}`,
        { small: true, disabled: selected || (!owned && game.profile.credits < c.cost) });
    });
    this.button(ctx, game, W / 2 - 190, 640, 180, 48, '← BACK', 'title');
    this.button(ctx, game, W / 2 + 10, 640, 180, 48, 'GARAGE →', 'garage');
  }

  drawGarage(ctx, W, H, game) {
    ctx.fillStyle = 'rgba(8,10,18,0.72)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 44px sans-serif';
    ctx.fillText('GARAGE', W / 2, 84);
    const car = CARS[game.profile.carIndex];
    ctx.fillStyle = '#ffd23d';
    ctx.font = '20px sans-serif';
    ctx.fillText(`${car.name}  •  Credits: ${game.profile.credits}`, W / 2, 114);
    UPGRADES.forEach((u, i) => {
      const y = 150 + i * 108;
      const lvl = game.profile.upgrades[u.id] || 0;
      const maxed = lvl >= u.levels;
      this.panel(ctx, W / 2 - 330, y, 660, 92);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 26px sans-serif';
      ctx.fillText(u.name, W / 2 - 300, y + 38);
      ctx.fillStyle = '#cfe0ff';
      ctx.font = '16px sans-serif';
      ctx.fillText(u.desc, W / 2 - 300, y + 66);
      // Level pips.
      for (let k = 0; k < u.levels; k++) {
        ctx.fillStyle = k < lvl ? '#ffd23d' : 'rgba(255,255,255,0.2)';
        ctx.beginPath(); ctx.arc(W / 2 - 40 + k * 26, y + 34, 9, 0, Math.PI * 2); ctx.fill();
      }
      const cost = maxed ? 0 : u.cost(lvl + 1);
      this.button(ctx, game, W / 2 + 150, y + 22, 150, 48,
        maxed ? 'MAXED' : `UPGRADE ${cost} CR`, `upg:${u.id}`,
        { small: true, disabled: maxed || game.profile.credits < cost });
    });
    this.button(ctx, game, W / 2 - 190, 620, 180, 48, '← CARS', 'cars');
    this.button(ctx, game, W / 2 + 10, 620, 180, 48, '← BACK', 'title');
  }

  drawTrophies(ctx, W, H, game) {
    ctx.fillStyle = 'rgba(8,10,18,0.78)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 44px sans-serif';
    ctx.fillText(`TROPHIES — ${Object.keys(game.profile.achievements).length} / ${ACHIEVEMENTS.length}`, W / 2, 84);
    ACHIEVEMENTS.forEach((a, i) => {
      const col = i % 3, row = Math.floor(i / 3);
      const x = 90 + col * 390, y = 120 + row * 58;
      const got = !!game.profile.achievements[a.id];
      ctx.fillStyle = got ? 'rgba(255,210,61,0.16)' : 'rgba(255,255,255,0.06)';
      rr(ctx, x, y, 360, 46, 8); ctx.fill();
      ctx.textAlign = 'left';
      ctx.fillStyle = got ? '#ffd23d' : '#7788a0';
      ctx.font = 'bold 18px sans-serif';
      ctx.fillText(`${got ? '🏆' : '🔒'} ${a.name}`, x + 14, y + 20);
      ctx.fillStyle = got ? '#dfe8ff' : '#66788f';
      ctx.font = '13px sans-serif';
      ctx.fillText(a.desc, x + 14, y + 38);
    });
    this.button(ctx, game, W / 2 - 90, 660, 180, 44, '← BACK', 'title', { small: true });
  }

  drawResults(ctx, W, H, game) {
    const res = game.race.results;
    ctx.fillStyle = 'rgba(8,10,18,0.72)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd23d';
    ctx.font = 'bold 52px sans-serif';
    const title = res.playerPos === 1 ? '🏆 VICTORY!' : res.playerPos <= 3 ? 'PODIUM FINISH' : `P${res.playerPos} — RACE OVER`;
    ctx.fillText(title, W / 2, 92);
    ctx.fillStyle = '#fff';
    ctx.font = '20px sans-serif';
    ctx.fillText(`${game.race.trackDef.name}  •  +${res.credits} credits${res.newRecord ? '  •  NEW TRACK RECORD!' : ''}` +
      (res.fastestLap ? `  •  Fastest lap ${fmtTime(res.fastestLap)}` : ''), W / 2, 126);
    // Table.
    this.panel(ctx, W / 2 - 330, 150, 660, 340);
    ctx.font = 'bold 17px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#9fb4d8';
    ctx.fillText('POS', W / 2 - 300, 182);
    ctx.fillText('DRIVER', W / 2 - 240, 182);
    ctx.fillText('BEST LAP', W / 2 + 60, 182);
    ctx.fillText('TIME / GAP', W / 2 + 200, 182);
    res.order.forEach((r, i) => {
      const y = 210 + i * 34;
      ctx.fillStyle = r.isPlayer ? '#ffd23d' : '#fff';
      ctx.font = (r.isPlayer ? 'bold ' : '') + '19px sans-serif';
      ctx.fillText(`P${r.position}`, W / 2 - 300, y);
      ctx.fillText(`${r.isPlayer ? '▶ ' : ''}${r.name}  #${r.num}`, W / 2 - 240, y);
      ctx.fillStyle = '#dfe8ff';
      ctx.fillText(r.bestLap ? fmtTime(r.bestLap) : '--:--.---', W / 2 + 60, y);
      ctx.fillText(r.finishTime ? fmtTime(r.finishTime) : `+${(r.gap || 0).toFixed(1)}s`, W / 2 + 200, y);
    });
    this.button(ctx, game, W / 2 - 290, 520, 180, 52, '↻ RACE AGAIN', 'again');
    this.button(ctx, game, W / 2 - 90, 520, 180, 52, 'TRACKS', 'tracks');
    this.button(ctx, game, W / 2 + 110, 520, 180, 52, 'TITLE', 'title');
  }

  drawPause(ctx, W, H, game) {
    ctx.fillStyle = 'rgba(8,10,18,0.6)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 52px sans-serif';
    ctx.fillText('PAUSED', W / 2, 220);
    const bx = W / 2 - 170;
    this.button(ctx, game, bx, 270, 340, 56, '▶  RESUME', 'resume');
    this.button(ctx, game, bx, 338, 340, 56, '↻  RESTART RACE', 'again');
    this.button(ctx, game, bx, 406, 340, 56, '🏁  QUIT TO TITLE', 'quit');
  }
}
