// A small tanh network. Weights are one flat array so a trainer can treat the
// whole network as a vector.

export function paramCount(sizes) {
  let n = 0;
  for (let l = 1; l < sizes.length; l++) n += (sizes[l - 1] + 1) * sizes[l];
  return n;
}

// Returns f(inputs) -> number in (-1, 1) for a network with one output.
export function mlp(sizes, weights) {
  const layers = sizes.map((n) => new Float64Array(n));
  return (inputs) => {
    for (let i = 0; i < sizes[0]; i++) layers[0][i] = inputs[i];
    let k = 0;
    for (let l = 1; l < sizes.length; l++) {
      const from = layers[l - 1], to = layers[l];
      for (let j = 0; j < to.length; j++) {
        let sum = 0;
        for (let i = 0; i < from.length; i++) sum += weights[k++] * from[i];
        to[j] = Math.tanh(sum + weights[k++]);
      }
    }
    return layers[sizes.length - 1][0];
  };
}
