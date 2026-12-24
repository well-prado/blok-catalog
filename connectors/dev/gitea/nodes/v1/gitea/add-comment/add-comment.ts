// gitea/add-comment@1: Comments on an issue or a pull request.
// Gitea takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx, at } from "../lib/client.ts";

type Input = { repo: string; number: number; body: string };
type Output = { status: "created" | "maybe_created"; id?: number; url?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", at(input.repo, `/issues/${input.number}/comments`), { json: { body: input.body }, write: true });
  return { status: "created", id: data.id, url: data.html_url };
}
