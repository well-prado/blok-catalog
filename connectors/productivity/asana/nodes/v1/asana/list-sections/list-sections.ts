// asana/list-sections@1: Lists a project's sections, in order.
import { call, type Ctx } from "../lib/client.ts";

type Input = { projectId: string };
type Output = { sections: { id: string; name: string }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/projects/${encodeURIComponent(input.projectId)}/sections`, { query: { limit: 100 } });
  return { sections: data.data.map((x: any) => ({ id: x.gid, name: x.name })) };
}
