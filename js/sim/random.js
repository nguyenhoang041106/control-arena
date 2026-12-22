// Seeded random numbers, so every controller in a race sees the same noise.
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t ^ (t >>> 14) ^ (t + Math.imul(t ^ (t >>> 7), 61 | t))) >>> 0;
    return t / 4294967296;
  };
}

export function gaussian(random) {
  return () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
}
