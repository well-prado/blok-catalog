import { commandsOf, session, type Ctx } from "../lib/ssh";

type Output = { commands: string[] };

export default async function execute(_input: Record<string, never>, ctx: Ctx): Promise<Output> {
  const commands = [...commandsOf(ctx).keys()].sort();
  await session(ctx, async () => {});
  return { commands };
}
