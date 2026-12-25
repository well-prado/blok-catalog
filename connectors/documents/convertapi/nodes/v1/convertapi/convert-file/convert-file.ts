// convertapi/convert-file@1: Converts a file and waits for the result, up to 5 minutes. Asked again it converts,
// and bills, again.
import { call, type Ctx, formOf, addFile, filesOf } from "../lib/client.ts";

type Input = {
  from: string;
  to: string;
  url?: string;
  filename?: string;
  contentBase64?: string;
  options?: Record<string, unknown>;
  inline?: boolean;
};
type Output = {
  files: { filename: string; size: number; url: string | null; contentBase64: string | null }[];
  cost: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const form = addFile(formOf(input), input.from, input);
  if (!input.inline) form.append("StoreFile", "true");
  const { data } = await call(ctx, "POST", `/convert/${input.from}/to/${input.to}`, { body: form });
  return { files: filesOf(data), cost: data.ConversionCost ?? 0 };
}
