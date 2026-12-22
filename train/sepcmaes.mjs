// Separable CMA-ES (Ros and Hansen, 2008): an evolution strategy that keeps one
// variance per parameter. It only needs the score of each candidate.
import { gaussian } from '../js/sim/random.js';

export function sepCmaEs(start, { sigma, population, random }) {
  const n = start.length;
  const normal = gaussian(random);
  const mean = Float64Array.from(start);
  const variance = new Float64Array(n).fill(1);
  const pathS = new Float64Array(n), pathC = new Float64Array(n);
  const mu = Math.floor(population / 2);
  const raw = Array.from({ length: mu }, (_, i) => Math.log(mu + 0.5) - Math.log(i + 1));
  const total = raw.reduce((a, b) => a + b);
  const w = raw.map((v) => v / total);
  const muEff = 1 / w.reduce((s, v) => s + v * v, 0);
  const cs = (muEff + 2) / (n + muEff + 5);
  const ds = 1 + 2 * Math.max(0, Math.sqrt((muEff - 1) / (n + 1)) - 1) + cs;
  const cc = (4 + muEff / n) / (n + 4 + (2 * muEff) / n);
  const boost = (n + 2) / 3; // the separable variant can learn variances faster
  const c1 = Math.min(1, (boost * 2) / ((n + 1.3) ** 2 + muEff));
  const cmu = Math.min(1 - c1, (boost * 2 * (muEff - 2 + 1 / muEff)) / ((n + 2) ** 2 + muEff));
  const chiN = Math.sqrt(n) * (1 - 1 / (4 * n) + 1 / (21 * n * n));
  let generation = 0;
  let steps = [];
  let step = sigma;

  return {
    mean,
    get sigma() { return step; },
    ask() {
      steps = Array.from({ length: population }, () => {
        const y = new Float64Array(n);
        for (let i = 0; i < n; i++) y[i] = Math.sqrt(variance[i]) * normal();
        return y;
      });
      return steps.map((y) => y.map((v, i) => mean[i] + step * v));
    },
    tell(costs) {
      generation++;
      const order = costs.map((c, i) => [c, i]).sort((a, b) => a[0] - b[0]).slice(0, mu);
      const best = new Float64Array(n);
      order.forEach(([, k], r) => { for (let i = 0; i < n; i++) best[i] += w[r] * steps[k][i]; });
      let normS = 0;
      for (let i = 0; i < n; i++) {
        mean[i] += step * best[i];
        pathS[i] = (1 - cs) * pathS[i] + Math.sqrt(cs * (2 - cs) * muEff) * (best[i] / Math.sqrt(variance[i]));
        normS += pathS[i] ** 2;
      }
      normS = Math.sqrt(normS);
      const hs = normS / Math.sqrt(1 - (1 - cs) ** (2 * generation)) / chiN < 1.4 + 2 / (n + 1) ? 1 : 0;
      for (let i = 0; i < n; i++) {
        pathC[i] = (1 - cc) * pathC[i] + hs * Math.sqrt(cc * (2 - cc) * muEff) * best[i];
        let rankMu = 0;
        order.forEach(([, k], r) => { rankMu += w[r] * steps[k][i] ** 2; });
        variance[i] = (1 - c1 - cmu) * variance[i] +
          c1 * (pathC[i] ** 2 + (1 - hs) * cc * (2 - cc) * variance[i]) + cmu * rankMu;
      }
      step *= Math.exp((cs / ds) * (normS / chiN - 1));
    },
  };
}
