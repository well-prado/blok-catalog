// text/redact@1: personal data and secrets out of a text, before it goes to a model, a log or somebody else. Each value
// becomes a numbered tag ([EMAIL_1]), the same value the same tag, so the text still reads. Numbers that carry check
// digits (CPF, CNPJ, cards) must pass them; the rest is found by its shape.

type Kind = "email" | "phone" | "cpf" | "cnpj" | "card" | "ip" | "secret";
type Input = { text: string; kinds?: Kind[] };
type Output = { text: string; found: { tag: string; kind: Kind; value: string }[]; clean: boolean };

const digits = (s: string) => s.replace(/\D/g, "");
const same = (d: string) => /^(\d)\1*$/.test(d);

function mod11(d: string, weights: number[]): boolean {
  const sum = weights.reduce((n, w, i) => n + w * Number(d[i]), 0) % 11;
  return Number(d[weights.length]) === (sum < 2 ? 0 : 11 - sum);
}
const down = (from: number, n: number) => Array.from({ length: n }, (_, i) => from - i);
const isCpf = (s: string) => {
  const d = digits(s);
  return !same(d) && mod11(d, down(10, 9)) && mod11(d, down(11, 10));
};
const CNPJ = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
const isCnpj = (s: string) => {
  const d = digits(s);
  return !same(d) && mod11(d, CNPJ) && mod11(d, [6, ...CNPJ]);
};
const isCard = (s: string) => {
  const d = digits(s);
  if (d.length < 13 || d.length > 19 || same(d)) return false;
  const sum = [...d].reverse().reduce((n, c, i) => {
    const v = Number(c) * (i % 2 ? 2 : 1);
    return n + (v > 9 ? v - 9 : v);
  }, 0);
  return sum % 10 === 0;
};
const isPhone = (s: string) => {
  const n = digits(s).length;
  return n >= 10 && n <= 15 && (/^\+/.test(s) || /[()\s-]/.test(s));
};
const isIp = (s: string) => s.split(".").every((part) => Number(part) <= 255);

// In order: what is found first is gone before the next looks, so a card is never read as a phone.
const RULES: [Kind, RegExp, ((s: string) => boolean)?][] = [
  ["secret", /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g],
  ["secret", /\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}/g], // a JWT
  ["secret", /\b(?:sk|pk|rk|whsec)[-_][\w-]{16,}|\b(?:ghp|gho|ghu|ghs|ghr)_\w{20,}|\bgithub_pat_\w{20,}|\bglpat-[\w-]{16,}|\bxox[abeprs]-[\w-]{10,}|\b(?:AKIA|ASIA)[0-9A-Z]{16}\b|\bAIza[\w-]{30,}/g],
  ["email", /[\w.!#$%&'*+/=?^`{|}~-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+/gi],
  ["cnpj", /(?<![\d.])\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}(?!\d)/g, isCnpj],
  ["cpf", /(?<![\d.])\d{3}\.?\d{3}\.?\d{3}-?\d{2}(?!\d)/g, isCpf],
  ["card", /(?<!\d)\d(?:[ -]?\d){12,18}(?!\d)/g, isCard],
  ["ip", /(?<![\d.])\d{1,3}(?:\.\d{1,3}){3}(?![\d.]*\d)/g, isIp],
  ["phone", /(?<![\d.])(?:\+\d{1,3}[ -]?)?(?:\(\d{2,3}\)[ -]?|\d{2,3}[ -])?\d{3,5}[ -]?\d{4}(?!\d)/g, isPhone],
];

export default async function execute(input: Input): Promise<Output> {
  const wanted = new Set<Kind>(input.kinds ?? RULES.map(([kind]) => kind));
  const found: Output["found"] = [];
  const count: Partial<Record<Kind, number>> = {};
  const tagOf = (kind: Kind, value: string) => {
    const known = found.find((f) => f.kind === kind && f.value === value);
    if (known) return known.tag;
    const tag = `[${kind.toUpperCase()}_${(count[kind] = (count[kind] ?? 0) + 1)}]`;
    found.push({ tag, kind, value });
    return tag;
  };
  let text = input.text;
  for (const [kind, pattern, valid] of RULES)
    if (wanted.has(kind)) text = text.replace(pattern, (value) => (valid && !valid(value) ? value : tagOf(kind, value)));
  return { text, found, clean: found.length === 0 };
}
