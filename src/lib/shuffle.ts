/**
 * Fisher–Yates shuffle: a new array, every order equally likely.
 * `sort(() => Math.random() - 0.5)` is not: it keeps items near where they started.
 */
export function shuffled<T>(list: readonly T[], random: () => number = Math.random): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
