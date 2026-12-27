// Asks a service what is new every so often, for a `listen` node whose service does not push (STANDARD.md, "Effects and
// idempotency"). The cursor holds where it is and when to ask next, and is stored in one transaction with the messages:
// a crash in between asks again from the same place. It returns when to be called again, so that the app may sleep until
// then (BLOK 3.0.0-beta.43); an older host calls again at once, and the wait is here. Each node carries this file; change kit/poll.ts and run `bun run index`.
export type Message = { id: string; key?: string; value: unknown };
export type PollCtx = {
  cursor?: unknown;
  listenMs?: number; // tests shorten it
  deliver?: (messages: Message[], cursor?: unknown) => Promise<number>;
  log?: { warn: (message: string, fields?: Record<string, unknown>) => void };
};
export type Look<S> = { messages: Message[]; state: S; more?: boolean };
export type Source<S> = {
  of: unknown; // what it watches: a changed input starts from now again
  everySeconds: number;
  start: () => Promise<S>; // where "now" is: what is already there is not new
  look: (state: S) => Promise<Look<S>>; // `not_found` for a place the service no longer keeps
  restart?: (state: S) => Promise<S>; // from there on; default: start
};
type Kept<S> = { of: string; state: S; next: number; limited?: true };

const LISTEN_MS = 5 * 60_000; // the longest call
const LIMITED_MS = 60_000; // a refusal that does not say how long to wait
const BATCH = 500;
const BATCH_BYTES = 4 * 1024 * 1024; // the worker's line holds 16 MB

export async function poll<S>(ctx: PollCtx, source: Source<S>): Promise<{ nextAt: number }> {
  const until = Date.now() + (ctx.listenMs ?? LISTEN_MS);
  const every = source.everySeconds * 1000;
  const of = JSON.stringify(source.of);
  let kept = ctx.cursor as Kept<S> | null | undefined;
  const keep = async (messages: Message[], next: Kept<S>) => {
    const parts = batches(messages);
    for (const part of parts.slice(0, -1)) await ctx.deliver!(part); // stored again after a crash, and left out by their ids
    await ctx.deliver!(parts.at(-1) ?? [], next);
    kept = next;
  };
  const started = kept?.of !== of;
  if (started) await keep([], { of, state: await source.start(), next: Date.now() + every });
  let looked = started; // called before the time it gave: by an older host, or with another everySeconds
  let restarted = false;
  for (;;) {
    const { state, next, limited } = kept!;
    if (looked && next > Date.now()) return { nextAt: next };
    const due = limited ? next : Math.min(next, Date.now() + every); // everySeconds may be shorter now
    if (due > Date.now()) await new Promise((r) => setTimeout(r, Math.max(Math.min(due, until) - Date.now(), 0)));
    if (Date.now() < due) return { nextAt: due };
    let got: Look<S>;
    try {
      got = await source.look(state);
    } catch (e: any) {
      if (e?.code === "rate_limited") {
        e.retryAfterMs = Math.ceil(Math.max(e.retryAfterMs ?? LIMITED_MS, every));
        await keep([], { of, state, next: Date.now() + e.retryAfterMs, limited: true });
      }
      if (e?.code !== "not_found" || restarted) throw e;
      const again = await (source.restart ? source.restart(state) : source.start()); // fails too when the thing itself is gone
      ctx.log?.warn("the service no longer keeps the place this listener was at: it starts again", { said: String(e.message) });
      restarted = true;
      await keep([], { of, state: again, next: Date.now() });
      continue;
    }
    restarted = false;
    looked = true;
    await keep(got.messages, { of, state: got.state, next: Date.now() + (got.more ? 0 : every) });
    if (Date.now() >= until) return { nextAt: kept!.next };
  }
}

function batches(messages: Message[]): Message[][] {
  const out: Message[][] = [];
  let bytes = 0;
  for (const m of messages) {
    const size = JSON.stringify(m).length;
    if (!out.length || out.at(-1)!.length >= BATCH || bytes + size > BATCH_BYTES) {
      out.push([]);
      bytes = 0;
    }
    out.at(-1)!.push(m);
    bytes += size;
  }
  return out;
}

// For a service that can only be asked by time: each look goes back a little further than the last one ended, since an
// item may show up late, and leaves out what it has already seen there.
export type Window = { at: number; seen: Record<string, number> };
export const nowWindow = (): Window => ({ at: Date.now(), seen: {} });

export function unseen<T>(w: Window, items: T[], what: (item: T) => { id: string; at: number }, upTo: number, overlapMs: number) {
  const seen = { ...w.seen };
  const fresh = items.filter((x) => {
    const { id, at } = what(x);
    if (!(at >= w.at - overlapMs) || id in seen) return false;
    seen[id] = at;
    return true;
  });
  const recent = Object.entries(seen).filter(([, at]) => at >= upTo - overlapMs);
  return { fresh, window: { at: upTo, seen: Object.fromEntries(recent) } as Window };
}
