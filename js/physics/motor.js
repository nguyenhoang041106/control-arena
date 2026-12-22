// Brushed DC motor. State: [i (A), omega (rad/s), angle (rad)].
//   L di/dt = V - R i - Ke omega
//   J domega/dt = Kt i - b omega - loadTorque

export const MOTOR = Object.freeze({
  R: 2.0, // winding resistance, ohm
  L: 0.01, // winding inductance, H
  Ke: 0.1, // back-EMF constant, V s/rad
  Kt: 0.1, // torque constant, N m/A
  J: 0.001, // rotor and load inertia, kg m^2
  b: 0.0002, // viscous friction, N m s
});

function di(i, w, V, p) { return (V - p.R * i - p.Ke * w) / p.L; }
function dw(i, w, T, p) { return (p.Kt * i - p.b * w - T) / p.J; }

// One RK4 step with voltage and load torque held constant. Mutates s.
export function motorStep(s, V, load, p, dt) {
  const i = s[0], w = s[1], h = dt / 2;
  const i1 = di(i, w, V, p), w1 = dw(i, w, load, p);
  const i2 = di(i + h * i1, w + h * w1, V, p), w2 = dw(i + h * i1, w + h * w1, load, p);
  const i3 = di(i + h * i2, w + h * w2, V, p), w3 = dw(i + h * i2, w + h * w2, load, p);
  const i4 = di(i + dt * i3, w + dt * w3, V, p), w4 = dw(i + dt * i3, w + dt * w3, load, p);
  s[0] = i + (dt / 6) * (i1 + 2 * i2 + 2 * i3 + i4);
  s[1] = w + (dt / 6) * (w1 + 2 * w2 + 2 * w3 + w4);
  s[2] += (dt / 6) * (w + 2 * (w + h * w1) + 2 * (w + h * w2) + (w + dt * w3));
  return s;
}

export function linearizeMotor(p) {
  return {
    A: [[-p.R / p.L, -p.Ke / p.L], [p.Kt / p.J, -p.b / p.J]],
    B: [[1 / p.L], [0]],
  };
}
