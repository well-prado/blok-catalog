// github/create-pull-request@1: Opens a pull request. One already open for the same branches is conflict.
// GitHub takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, fail, type Ctx, at } from "../lib/client.ts";

type Input = {
  owner: string;
  repo: string;
  title: string;
  head: string;
  base: string;
  body?: string;
  draft?: boolean;
};
type Output = { status: "created" | "maybe_created"; number?: number; url?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  try {
    const { data } = await call(ctx, "POST", `${at(input)}/pulls`, {
      json: { title: input.title, head: input.head, base: input.base, body: input.body, draft: input.draft }, write: true,
    });
    return { status: "created", number: data.number, url: data.html_url };
  } catch (e: any) {
    if (e?.code === "invalid_input" && /already exists/i.test(e.message)) throw fail("conflict", e.message);
    throw e;
  }
}
