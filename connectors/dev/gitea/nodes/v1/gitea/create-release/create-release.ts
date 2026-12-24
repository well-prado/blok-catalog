// gitea/create-release@1: Publishes a release, and its tag when it does not exist; a tag that has one is conflict.
import { call, type Ctx, at } from "../lib/client.ts";

type Input = {
  repo: string;
  tag: string;
  name?: string;
  body?: string;
  ref?: string;
  draft?: boolean;
  prerelease?: boolean;
};
type Output = { id: number; url: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", at(input.repo, "/releases"), {
    json: { tag_name: input.tag, name: input.name ?? input.tag, body: input.body, target_commitish: input.ref, draft: input.draft, prerelease: input.prerelease },
  });
  return { id: data.id, url: data.html_url };
}
