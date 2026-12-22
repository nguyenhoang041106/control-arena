// Cart and pole. State: [x (m), xDot (m/s), theta (rad), thetaDot (rad/s)].
// theta = 0 is upright; positive theta leans toward positive x.
//
// Equations of motion (Lagrange), with Mt = M + m and J = I + m l^2:
//   Mt xdd        + m l cos(th) thdd = F_total - b xd + m l thd^2 sin(th)
//   m l cos(th) xdd + J thdd         = m g l sin(th) - c thd + torque

export const PENDULUM = Object.freeze({
  M: 1.0, // cart mass, kg
  m: 0.2, // pole mass, kg
  l: 0.5, // pivot to pole centre of mass, m (pole length 1 m)
  I: (0.2 * 1.0 * 1.0) / 12, // uniform rod about its centre, kg m^2
  b: 0.1, // cart friction, N s/m
  c: 0.002, // pivot friction, N m s
  g: 9.81,
});

// A uniform rod with a different mass or length, other parameters unchanged.
export function withPole(base, massScale = 1, lengthScale = 1) {
  const m = base.m * massScale;
  const l = base.l * lengthScale;
  return { ...base, m, l, I: (m * (2 * l) ** 2) / 12 };
}

// dist: horizontal forces in newtons, positive to the right.
//   cart: on the cart, tip: on the pole tip, wind: on the pole centre of mass.
function derivative(x, xd, th, thd, F, dist, p, out) {
  const s = Math.sin(th);
  const co = Math.cos(th);
  const ml = p.m * p.l;
  const Mt = p.M + p.m;
  const J = p.I + ml * p.l;
  const rhs1 = F + dist.cart + dist.tip + dist.wind - p.b * xd + ml * thd * thd * s;
  const rhs2 = ml * p.g * s - p.c * thd + (dist.tip * 2 * p.l + dist.wind * p.l) * co;
  const a12 = ml * co;
  const det = Mt * J - a12 * a12;
  out[0] = xd;
  out[1] = (J * rhs1 - a12 * rhs2) / det;
  out[2] = thd;
  out[3] = (Mt * rhs2 - a12 * rhs1) / det;
}

const k1 = new Float64Array(4), k2 = new Float64Array(4), k3 = new Float64Array(4), k4 = new Float64Array(4);

// One fourth-order Runge-Kutta step with force F held constant. Mutates s.
export function pendulumStep(s, F, dist, p, dt) {
  const h = dt / 2;
  derivative(s[0], s[1], s[2], s[3], F, dist, p, k1);
  derivative(s[0] + h * k1[0], s[1] + h * k1[1], s[2] + h * k1[2], s[3] + h * k1[3], F, dist, p, k2);
  derivative(s[0] + h * k2[0], s[1] + h * k2[1], s[2] + h * k2[2], s[3] + h * k2[3], F, dist, p, k3);
  derivative(s[0] + dt * k3[0], s[1] + dt * k3[1], s[2] + dt * k3[2], s[3] + dt * k3[3], F, dist, p, k4);
  for (let i = 0; i < 4; i++) s[i] += (dt / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]);
  return s;
}

// Cart stuck at an end stop: only the pole moves. Mutates s.
export function pinnedPoleStep(s, dist, p, dt) {
  const J = p.I + p.m * p.l * p.l;
  const acc = (th, thd) =>
    (p.m * p.g * p.l * Math.sin(th) - p.c * thd + (dist.tip * 2 * p.l + dist.wind * p.l) * Math.cos(th)) / J;
  const th = s[2], thd = s[3], h = dt / 2;
  const a1 = acc(th, thd);
  const a2 = acc(th + h * thd, thd + h * a1);
  const a3 = acc(th + h * (thd + h * a1), thd + h * a2);
  const a4 = acc(th + dt * (thd + h * a2), thd + dt * a3);
  s[1] = 0;
  s[2] = th + dt * thd + (dt * dt / 6) * (a1 + a2 + a3);
  s[3] = thd + (dt / 6) * (a1 + 2 * a2 + 2 * a3 + a4);
  return s;
}

export function pendulumEnergy([, xd, th, thd], p) {
  const J = p.I + p.m * p.l * p.l;
  return 0.5 * (p.M + p.m) * xd * xd + p.m * p.l * xd * thd * Math.cos(th) +
    0.5 * J * thd * thd + p.m * p.g * p.l * Math.cos(th);
}

export function pendulumMomentum([, xd, th, thd], p) {
  return (p.M + p.m) * xd + p.m * p.l * thd * Math.cos(th);
}

// Growth rate (1/s) of the unstable upright mode, ignoring friction.
export function growthRate(p) {
  const Mt = p.M + p.m;
  const D = Mt * (p.I + p.m * p.l * p.l) - (p.m * p.l) ** 2;
  return Math.sqrt((p.m * p.g * p.l * Mt) / D);
}

// Linear model about upright, xdot = A x + B F, friction included.
export function linearizePendulum(p) {
  const ml = p.m * p.l;
  const Mt = p.M + p.m;
  const J = p.I + ml * p.l;
  const D = Mt * J - ml * ml;
  const k = ml * p.g;
  return {
    A: [
      [0, 1, 0, 0],
      [0, (-J * p.b) / D, (-ml * k) / D, (ml * p.c) / D],
      [0, 0, 0, 1],
      [0, (ml * p.b) / D, (Mt * k) / D, (-Mt * p.c) / D],
    ],
    B: [[0], [J / D], [0], [-ml / D]],
  };
}
