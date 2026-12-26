/** How many letters have to be added, dropped or changed to turn one text into the other. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next.push(Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)));
    }
    row = next;
  }
  return row[b.length]!;
}

/** Whether an answer key matches the real one, allowing a typo or two in longer answers. */
export function isMisspelling(key: string, real: string): boolean {
  const typos = real.length >= 9 ? 2 : real.length >= 5 ? 1 : 0;
  return distance(key, real) <= typos;
}
