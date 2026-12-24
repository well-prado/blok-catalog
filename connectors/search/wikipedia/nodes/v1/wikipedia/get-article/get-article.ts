// wikipedia/get-article@1: Reads an article as plain text: its introduction, or all of it.
import { fail, type Ctx, ask } from "../lib/client.ts";

type Input = { title: string; language?: string; full?: boolean };
type Output = { title: string; text: string; url: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { pages } = await ask(ctx, input.language, {
    prop: "extracts|info", inprop: "url", explaintext: 1, exintro: input.full ? undefined : 1, redirects: 1, titles: input.title,
  });
  const [found] = pages;
  if (!found || found.missing || found.invalid) throw fail("not_found", `Wikipedia has no article called ${input.title}`);
  return { title: found.title, text: found.extract ?? "", url: found.fullurl };
}
