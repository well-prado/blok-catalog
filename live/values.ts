// What the live tests of every service share.
export const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
// The same values, whatever the order of an object's keys.
const sorted = (v: unknown): string =>
  JSON.stringify(v, (_, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x)) ?? "undefined";
export const same = (what: string, got: unknown, want: unknown) => {
  if (sorted(got) !== sorted(want)) throw new Error(`${what}: wanted ${sorted(want)}, got ${sorted(got)}`);
};
