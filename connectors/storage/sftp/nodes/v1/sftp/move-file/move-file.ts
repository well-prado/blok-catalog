// sftp/move-file@1: moves or renames one file, the usual way to say "this one is done". It does not write over a file
// unless told to. A step that has started before and finds the file already at its new place answers moved.
import { posix } from "node:path";
import { fail, pathOf, session, type Ctx } from "../lib/sftp.ts";

type Input = { key: string; to: string; overwrite?: boolean; createFolders?: boolean };
type Output = { key: string; moved: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const [from, to] = [pathOf(ctx, input.key), pathOf(ctx, input.to)];
  return session(ctx, async (sftp) => {
    const target = await sftp.exists(to);
    if (!(await sftp.exists(from))) {
      if (target && (ctx.stepStarts ?? 1) > 1) return { key: input.to, moved: true };
      throw fail("not_found", `no file "${input.key}"`);
    }
    if (target === "d") throw fail("conflict", `"${input.to}" is a folder`);
    if (target && !input.overwrite) throw fail("conflict", `"${input.to}" exists already`);
    if (input.createFolders && !(await sftp.exists(posix.dirname(to)))) await sftp.mkdir(posix.dirname(to), true);
    if (target) await sftp.delete(to);
    await sftp.rename(from, to);
    return { key: input.to, moved: true };
  });
}
