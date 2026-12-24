// linear/list-teams@1: Lists the teams with their states: the ids other nodes take.
import { gql, type Ctx } from "../lib/client.ts";

type Input = {  };
type Output = {
  teams: { id: string; key: string; name: string; states: { id: string; name: string; type: string }[] }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { teams } = await gql(ctx, "query { teams(first: 100) { nodes { id key name states { nodes { id name type } } } } }");
  return { teams: teams.nodes.map((t: any) => ({ id: t.id, key: t.key, name: t.name, states: t.states.nodes })) };
}
