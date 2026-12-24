// comprehend/redact-pii@1: Finds personal data in a text (names, e-mails, documents, cards) and answers the text
// without it.
import { type Ctx, ask } from "../lib/client.ts";

type Input = { text: string; language: "en" | "es"; minScore?: number };
type Output = { text: string; found: { type: string; text: string; score: number }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const data = await ask(ctx, "DetectPiiEntities", { Text: input.text, LanguageCode: input.language });
  const chars = [...input.text]; // Amazon counts characters, not UTF-16 units
  const found = data.Entities.filter((x: any) => x.Score >= (input.minScore ?? 0.5)).sort((x: any, y: any) => x.BeginOffset - y.BeginOffset);
  let text = "";
  let at = 0;
  for (const x of found) {
    text += chars.slice(at, x.BeginOffset).join("") + `[${x.Type}]`;
    at = x.EndOffset;
  }
  return { text: text + chars.slice(at).join(""), found: found.map((x: any) => ({ type: x.Type, text: chars.slice(x.BeginOffset, x.EndOffset).join(""), score: x.Score })) };
}
