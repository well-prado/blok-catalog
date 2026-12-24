// creatomate/list-templates@1: Lists the project's templates.
import { call, type Ctx } from "../lib/client.ts";

type Input = { tags?: string[] };
type Output = { templates: { templateId: string; name: string; tags: string[] }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/templates", { query: { tags: input.tags?.join(",") } });
  return { templates: (Array.isArray(data) ? data : []).map((t: any) => ({ templateId: t.id, name: t.name ?? "", tags: t.tags ?? [] })) };
}
