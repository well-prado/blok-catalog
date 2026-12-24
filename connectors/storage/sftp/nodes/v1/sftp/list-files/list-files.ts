// sftp/list-files@1: the files and folders in one folder, by name.
import { pathOf, session, type Ctx } from "../lib/sftp.ts";

type Input = { folder?: string; pattern?: string; limit?: number };
type File = { key: string; name: string; type: "file" | "folder" | "link" | "other"; size: number; modifiedAt: string };
type Output = { files: File[]; more: boolean };

const TYPES: Record<string, File["type"]> = { "-": "file", d: "folder", l: "link" };

// "*.csv": a star is any run of characters, a question mark one.
const matcher = (pattern: string) =>
  new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*+/g, ".*").replaceAll("?", ".")}$`, "s");

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const folder = (input.folder ?? "").replace(/\/+$/, "") || (input.folder?.startsWith("/") ? "/" : "");
  const path = pathOf(ctx, folder || ".");
  const limit = input.limit ?? 1000;
  const wanted = input.pattern ? matcher(input.pattern) : null;
  return session(ctx, async (sftp) => {
    const found = (await sftp.list(path)).filter((f) => !wanted || wanted.test(f.name)).sort((a, b) => (a.name < b.name ? -1 : 1));
    return {
      files: found.slice(0, limit).map((f) => ({
        key: folder ? `${folder === "/" ? "" : folder}/${f.name}` : f.name, name: f.name, type: TYPES[f.type] ?? "other", size: f.size,
        modifiedAt: new Date(f.modifyTime).toISOString(),
      })),
      more: found.length > limit,
    };
  });
}
