// sftp/delete-file@1: deletes one file. A file that is not there is a success with deleted false, so a replay is safe.
import { fail, pathOf, session, type Ctx } from "../lib/sftp.ts";

type Input = { key: string };
type Output = { key: string; deleted: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const path = pathOf(ctx, input.key);
  return session(ctx, async (sftp) => {
    const type = await sftp.exists(path);
    if (!type) return { key: input.key, deleted: false };
    if (type === "d") throw fail("invalid_input", `"${input.key}" is a folder`);
    await sftp.delete(path, true);
    return { key: input.key, deleted: true };
  });
}
