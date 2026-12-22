// Who is best and worst on a benchmark row. null means "failed outright".
export function verdicts({ values, better, tie = 0 }) {
  const worstValue = better === 'lower' ? Infinity : -Infinity;
  const entries = Object.entries(values).map(([key, v]) => [key, v === null ? worstValue : v]);
  const numbers = entries.map(([, v]) => v);
  const best = better === 'lower' ? Math.min(...numbers) : Math.max(...numbers);
  const worst = better === 'lower' ? Math.max(...numbers) : Math.min(...numbers);
  const near = (a, b) => a === b || Math.abs(a - b) <= tie;
  // If best and worst are within the tie margin, nobody wins or loses.
  if (near(best, worst)) return { best: [], worst: [] };
  return {
    best: entries.filter(([, v]) => near(v, best)).map(([key]) => key),
    worst: entries.filter(([, v]) => near(v, worst)).map(([key]) => key),
  };
}
