// Keyboard + mouse input. Tracks held keys and translates them into a
// driving input {throttle, brake, steer, handbrake}; mouse clicks are
// dispatched by main.js against the renderer's button registry.
export class Input {
  constructor(canvas, onClick, onKey) {
    this.keys = new Set();
    this.onClick = onClick;
    this.onKey = onKey;
    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
      if (!e.repeat) this.onKey?.(e.key);
      this.keys.add(e.key.length === 1 ? e.key.toLowerCase() : e.key);
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key);
    });
    window.addEventListener('blur', () => this.keys.clear());
    canvas.addEventListener('click', (e) => {
      const r = canvas.getBoundingClientRect();
      const x = ((e.clientX - r.left) / r.width) * canvas.width;
      const y = ((e.clientY - r.top) / r.height) * canvas.height;
      this.onClick?.(x, y);
    });
    canvas.addEventListener('mousemove', (e) => {
      const r = canvas.getBoundingClientRect();
      const x = ((e.clientX - r.left) / r.width) * canvas.width;
      const y = ((e.clientY - r.top) / r.height) * canvas.height;
      this.mouse = { x, y };
    });
  }

  held(...names) { return names.some((n) => this.keys.has(n)); }

  drive() {
    const up = this.held('ArrowUp', 'w');
    const down = this.held('ArrowDown', 's');
    const left = this.held('ArrowLeft', 'a');
    const right = this.held('ArrowRight', 'd');
    return {
      throttle: up ? 1 : 0,
      brake: down ? 1 : 0,
      steer: (left ? -1 : 0) + (right ? 1 : 0),
      handbrake: this.held(' '),
    };
  }
}
