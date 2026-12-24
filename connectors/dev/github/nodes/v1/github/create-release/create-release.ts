// github/create-release@1: Publishes a release, making its tag when it does not exist. A tag that already has one
// is conflict.
// GitHub takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, fail, type Ctx, at } from "../lib/client.ts";

type Input = {
  owner: string;
  repo: string;
  tag: string;
  target?: string;
  name?: string;
  body?: string;
  generateNotes?: boolean;
  draft?: boolean;
  prerelease?: boolean;
};
type Output = { status: "created" | "maybe_created"; releaseId?: number; url?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  try {
    const { data } = await call(ctx, "POST", `${at(input)}/releases`, {
      json: {
        tag_name: input.tag, target_commitish: input.target, name: input.name, body: input.body, generate_release_notes: input.generateNotes,
        draft: input.draft, prerelease: input.prerelease,
      },
      write: true,
    });
    return { status: "created", releaseId: data.id, url: data.html_url };
  } catch (e: any) {
    if (e?.code === "invalid_input" && /already_exists/.test(e.message)) throw fail("conflict", e.message);
    throw e;
  }
}
