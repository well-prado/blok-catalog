// typesense/index@1 (implements search/index@1): POST /collections/{c}/documents/import with one JSON document per line
// and action upsert (default). Typesense indexes synchronously and answers one line per document: the node answers how
// many were indexed and each refused one by position. When every document is refused nothing was done: invalid_input.
import { collectionPath, fail, typesense, type Ctx } from "../lib/client.ts";

type Input = { index: string; documents: Record<string, unknown>[]; action?: "upsert" | "create" | "update" | "emplace" };
type Output = { status: "indexed"; count: number; failed: { position: number; error: string }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const call = typesense(ctx);
  // Typesense ids are strings: a numeric id is sent as its string.
  const jsonl = input.documents
    .map((d) => JSON.stringify(typeof d.id === "number" ? { ...d, id: String(d.id) } : d))
    .join("\n");
  const action = input.action ?? "upsert";
  const text = await call("POST", `${collectionPath(input.index)}/import?action=${action}`, jsonl, "text/plain");
  const failed: Output["failed"] = [];
  let count = 0;
  text
    .split("\n")
    .filter((l) => l.trim())
    .forEach((line, position) => {
      let r: any;
      try {
        r = JSON.parse(line);
      } catch {
        r = { success: false, error: "unreadable answer line" };
      }
      if (r?.success === true) count++;
      else failed.push({ position, error: String(r?.error ?? "refused") });
    });
  if (count === 0 && failed.length) throw fail("invalid_input", `Typesense refused every document: ${failed[0]!.error}`);
  return { status: "indexed", count, failed };
}
