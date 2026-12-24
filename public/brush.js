// Two-axis tuft bending field sampled per blade in meadow coordinates.
const GrassBrush = (() => {
  const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
  // A tuft has a two-axis bending mode. Adjacent tufts push each other, and
  // the compliant tips follow the stem. Both renderers use this same field.
  class GrassBrush {
    constructor(width, height, config) {
      this.config = config;
      this.radius = clamp(Math.min(width * config.radius, height * 0.19), config.minRadius, config.maxRadius);
      const pitch = this.pitch = clamp(Math.round(this.radius / 9), 7, 16);
      this.cols = Math.max(2, Math.ceil(width / pitch));
      this.rows = Math.max(2, Math.ceil(height / pitch));
      this.first = Math.floor(height * 0.54 / pitch);
      this.active = false;
      const count = this.cols * this.rows;
      for (const key of ["x", "y", "vx", "vy", "tipX", "tipY", "leanX", "leanY", "turn", "omega"]) {
        this[key] = new Float32Array(count);
      }
      this.texture = new Uint8Array(3 * count).fill(128);
      this.dirty = true;
      // Tall foreground blades take a little longer to right themselves.
      for (let j = this.first; j < this.rows; j++) {
        const depth = clamp(((j + 0.5) * pitch / height - 0.6) / 0.4, 0, 1);
        for (let i = 0; i < this.cols; i++) {
          const variation = 0.06 * Math.sin(i * 0.41 + j * 0.31) + 0.04 * Math.sin(i * 0.19 - j * 0.57);
          this.omega[j * this.cols + i] = 2 * Math.PI * config.frequency * (1.13 - 0.22 * depth + variation);
        }
      }
    }

    sample(values, x, y) {
      const u = clamp(x / this.pitch - .5, 0, this.cols - 1.001);
      const v = clamp(y / this.pitch - .5, 0, this.rows - 1.001);
      const i = Math.floor(u), j = Math.floor(v), a = j * this.cols + i, b = a + this.cols;
      const p = values[a] + (values[a + 1] - values[a]) * (u - i);
      const q = values[b] + (values[b + 1] - values[b]) * (u - i);
      return p + (q - p) * (v - j);
    }

    reset() {
      for (const a of [this.x, this.y, this.vx, this.vy, this.tipX, this.tipY, this.leanX, this.leanY, this.turn]) {
        a.fill(0);
      }
      this.texture.fill(128);
      this.dirty = true;
      this.active = false;
    }

    // Friction draws a blade along the stroke. Fibers at either edge part
    // around the contact. No extra force is applied once the pointer stops.
    contact(cx, cy, dx, dy, distance, power, dt) {
      const { pitch, cols, rows, config } = this;
      // A gentle touch parts a few blades. A hard swipe opens a wide wake.
      const radius = this.radius * (0.55 + 0.6 * power);
      const lift = clamp((cy - this.first * pitch) / (radius * 0.68), 0, 1);
      if (lift <= 0) return;
      const lo = Math.max(0, Math.floor((cx - radius) / pitch));
      const hi = Math.min(cols - 1, Math.floor((cx + radius) / pitch));
      const top = Math.max(this.first, Math.floor((cy - radius) / pitch));
      const bottom = Math.min(rows - 1, Math.floor((cy + radius) / pitch));
      const force = lift * power;
      const grip = (44 * dt + 1.65 * distance / radius) * (0.12 + 0.88 * power);
      for (let j = top; j <= bottom; j++) {
        const ry = ((j + 0.5) * pitch - cy) / radius;
        for (let i = lo; i <= hi; i++) {
          const rx = ((i + 0.5) * pitch - cx) / radius;
          const weight = 1 - rx * rx - ry * ry;
          if (weight <= 0) continue;
          const k = j * cols + i;
          const side = config.part * Math.tanh(3.5 * (ry * dx - rx * dy));
          const target = 1.18 * force * weight;
          const drag = -Math.expm1(-grip * weight * weight);
          const ax = target * (dx - side * dy) - this.x[k];
          const ay = target * (dy + side * dx) - this.y[k];
          this.vx[k] += (26 * ax - this.vx[k]) * drag;
          this.vy[k] += (26 * ay - this.vy[k]) * drag;
        }
      }
    }

    // Semi-implicit integration of a damped bending wave. Evaluate the forces
    // on every stem before advancing any positions to avoid directional bias.
    step(dt) {
      const { cols, rows, x, y, vx, vy, omega, tipX, tipY, config } = this;
      const coupling = (config.spread * this.radius / this.pitch) ** 2;
      const lag = -Math.expm1(-dt / config.tipDelay);
      for (let j = this.first; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
          const k = j * cols + i;
          const left = i ? k - 1 : k, right = i + 1 < cols ? k + 1 : k;
          const up = j > this.first ? k - cols : k, down = j + 1 < rows ? k + cols : k;
          const stiffness = omega[k] * omega[k];
          const drag = 2 * config.damping * omega[k];
          const ax = coupling * (x[left] + x[right] + x[up] + x[down] - 4 * x[k]);
          const ay = coupling * (y[left] + y[right] + y[up] + y[down] - 4 * y[k]);
          vx[k] += (ax - stiffness * x[k] - drag * vx[k]) * dt;
          vy[k] += (ay - stiffness * y[k] - drag * vy[k]) * dt;
        }
      }
      for (let k = this.first * cols; k < x.length; k++) {
        x[k] += vx[k] * dt;
        y[k] += vy[k] * dt;
        tipX[k] += (x[k] - tipX[k]) * lag;
        tipY[k] += (y[k] - tipY[k]) * lag;
      }
    }

    // Subdivide both time and distance. A fast sweep must leave a continuous
    // wake even when the browser delivers widely spaced pointer events.
    advance(dt, strokes) {
      if (!this.active && !strokes.length) return;
      let duration = 0;
      for (const stroke of strokes) duration += stroke.dt;
      const scale = duration > dt ? dt / duration : 1;
      const free = Math.max(0, dt - duration);
      const steps = Math.ceil(free * 144);
      if (this.active) for (let i = 0; i < steps; i++) this.step(free / steps);
      for (const stroke of strokes) {
        const { x, y, dx, dy } = stroke;
        const length = Math.hypot(dx, dy);
        const seconds = stroke.dt * scale;
        const n = Math.max(1, Math.ceil(seconds * 144), Math.ceil(length / (this.radius * 0.23)));
        for (let i = 0; i < n; i++) {
          const f = (i + 0.5) / n;
          this.contact(x + dx * f, y + dy * f, dx / length, dy / length, length / n, stroke.power, seconds / n);
          this.step(seconds / n);
        }
      }
      strokes.length = 0;
      this.pack();
    }

    pack() {
      const { x, y, vx, vy, tipX, tipY, leanX, leanY, turn, texture } = this;
      let moving = false;
      for (let k = this.first * this.cols; k < x.length; k++) {
        // Limit the visible deflection smoothly as a blade approaches flat.
        const norm = 1.26 / Math.sqrt(1 + 1.59 * (x[k] * x[k] + y[k] * y[k]));
        leanX[k] = norm * x[k];
        leanY[k] = norm * y[k];
        const twist = 1.28 * (tipX[k] - 0.36 * tipY[k]);
        turn[k] = twist / Math.sqrt(1 + twist * twist);
        texture[3 * k] = Math.round(128 + 127 * leanX[k]);
        texture[3 * k + 1] = Math.round(128 + 127 * leanY[k]);
        texture[3 * k + 2] = Math.round(128 + 127 * turn[k]);
        if (!moving && (Math.abs(x[k]) + Math.abs(y[k]) + Math.abs(tipX[k]) + Math.abs(tipY[k]) +
            (Math.abs(vx[k]) + Math.abs(vy[k])) / this.omega[k] > 0.005)) moving = true;
      }
      if (!moving) return this.reset();
      this.dirty = true;
      this.active = true;
    }

  }
  return GrassBrush;
})();
