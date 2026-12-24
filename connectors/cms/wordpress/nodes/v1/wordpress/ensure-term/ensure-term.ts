// wordpress/ensure-term@1: Answers the id of a category or a tag with this name, creating it when there is none.
import { call, type Ctx } from "../lib/client.ts";

type Input = { taxonomy: "categories" | "tags"; name: string; description?: string; parentId?: number };
type Output = { termId: number; created: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  try {
    const { data } = await call(ctx, "POST", `/wp-json/wp/v2/${input.taxonomy}`, { json: { name: input.name, description: input.description, parent: input.parentId } });
    return { termId: data.id, created: true };
  } catch (e: any) {
    if (e?.termId === undefined) throw e;
    return { termId: e.termId, created: false };
  }
}
