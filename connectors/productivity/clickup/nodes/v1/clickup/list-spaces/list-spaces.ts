// clickup/list-spaces@1: Lists the workspaces the token reaches, with their spaces.
import { call, type Ctx } from "../lib/client.ts";

type Input = {  };
type Output = { workspaces: { id: string; name: string; spaces: { id: string; name: string }[] }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/team");
  const workspaces = [];
  for (const t of data.teams) {
    const { data: answer } = await call(ctx, "GET", `/team/${encodeURIComponent(t.id)}/space`, { query: { archived: false } });
    workspaces.push({ id: t.id, name: t.name, spaces: answer.spaces.map((x: any) => ({ id: x.id, name: x.name })) });
  }
  return { workspaces };
}
