// Small dense matrices as arrays of rows. Enough for 4-state control design.

export const zeros = (n, m) => Array.from({ length: n }, () => new Array(m).fill(0));
export const identity = (n) => zeros(n, n).map((row, i) => row.map((_, j) => (i === j ? 1 : 0)));
export const transpose = (A) => A[0].map((_, j) => A.map((row) => row[j]));
export const add = (A, B) => A.map((row, i) => row.map((v, j) => v + B[i][j]));
export const scale = (A, k) => A.map((row) => row.map((v) => v * k));
export const diag = (d) => zeros(d.length, d.length).map((row, i) => row.map((_, j) => (i === j ? d[i] : 0)));

export function mul(A, B) {
  const out = zeros(A.length, B[0].length);
  for (let i = 0; i < A.length; i++)
    for (let k = 0; k < B.length; k++)
      for (let j = 0; j < B[0].length; j++) out[i][j] += A[i][k] * B[k][j];
  return out;
}

// Gauss-Jordan with partial pivoting.
export function inverse(A) {
  const n = A.length;
  const M = A.map((row, i) => [...row, ...identity(n)[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-300) throw new Error('singular matrix');
    [M[c], M[p]] = [M[p], M[c]];
    const d = M[c][c];
    for (let j = 0; j < 2 * n; j++) M[c][j] /= d;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c];
      for (let j = 0; j < 2 * n; j++) M[r][j] -= f * M[c][j];
    }
  }
  return M.map((row) => row.slice(n));
}

// Scaling and squaring with a Taylor series.
export function expm(A) {
  const norm = Math.max(...A.map((row) => row.reduce((s, v) => s + Math.abs(v), 0)));
  const squarings = Math.max(0, Math.ceil(Math.log2(norm / 0.25 || 1)));
  const X = scale(A, 2 ** -squarings);
  let term = identity(A.length);
  let sum = identity(A.length);
  for (let k = 1; k <= 14; k++) {
    term = scale(mul(term, X), 1 / k);
    sum = add(sum, term);
  }
  for (let k = 0; k < squarings; k++) sum = mul(sum, sum);
  return sum;
}

// Exact discrete model when the input is held constant over each step.
export function discretize(A, B, dt) {
  const n = A.length, m = B[0].length;
  const M = zeros(n + m, n + m);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) M[i][j] = A[i][j] * dt;
    for (let j = 0; j < m; j++) M[i][n + j] = B[i][j] * dt;
  }
  const E = expm(M);
  return {
    Ad: E.slice(0, n).map((row) => row.slice(0, n)),
    Bd: E.slice(0, n).map((row) => row.slice(n)),
  };
}

// Discrete algebraic Riccati equation by the structure-preserving doubling
// algorithm. Returns the cost matrix P and the gain K for u = -K x.
export function dare(A, B, Q, R) {
  let Ak = A;
  let G = mul(mul(B, inverse(R)), transpose(B));
  let H = Q;
  for (let k = 0; k < 60; k++) {
    const W = inverse(add(identity(A.length), mul(G, H)));
    const AW = mul(Ak, W);
    const nextG = add(G, mul(mul(AW, G), transpose(Ak)));
    const nextH = add(H, mul(mul(mul(transpose(Ak), H), W), Ak));
    const change = Math.max(...nextH.map((row, i) => Math.max(...row.map((v, j) => Math.abs(v - H[i][j]) / (1 + Math.abs(v))))));
    Ak = mul(AW, Ak);
    G = nextG;
    H = nextH;
    if (change < 1e-13) break;
  }
  const BtP = mul(transpose(B), H);
  const K = mul(inverse(add(R, mul(BtP, B))), mul(BtP, A));
  return { P: H, K };
}

// Largest eigenvalue magnitude, from the growth of repeated squaring.
export function spectralRadius(A) {
  let M = A;
  let logScale = 0;
  const doublings = 30;
  for (let k = 0; k < doublings; k++) {
    M = mul(M, M);
    logScale *= 2;
    const norm = Math.hypot(...M.flat());
    if (norm === 0) return 0;
    M = scale(M, 1 / norm);
    logScale += Math.log(norm);
  }
  return Math.exp(logScale / 2 ** doublings);
}
