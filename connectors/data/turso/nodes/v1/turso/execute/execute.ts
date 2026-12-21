// turso/execute@1: runs one SQL statement on a Turso (libSQL) database over its HTTP API and answers its rows as objects,
// the rows it changed and the last inserted rowid.
import { pipeline, resultOf, sqlFailure, stmtOf, type Args, type Ctx, type Result } from "../lib/client.ts";

export default async function execute(input: { sql: string; args?: Args }, ctx: Ctx): Promise<Result> {
  const send = pipeline(ctx);
  const [first] = await send([{ type: "execute", stmt: stmtOf(input) }]);
  if (first?.type === "error") throw sqlFailure(first.error);
  if (first?.type !== "ok" || first.response?.type !== "execute") throw sqlFailure({ message: "Turso answered no result" });
  return resultOf(first.response.result);
}
