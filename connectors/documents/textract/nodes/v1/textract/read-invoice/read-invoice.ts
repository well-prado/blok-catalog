// textract/read-invoice@1: Reads an invoice's or a receipt's fields and its items.
import { type Ctx, ask, documentOf } from "../lib/client.ts";

type Input = { contentBase64?: string; s3?: { bucket: string; key: string } };
type Output = { fields: { type: string; label: string; value: string; confidence: number }[]; items: unknown[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const data = await ask(ctx, "AnalyzeExpense", { Document: documentOf(input) });
  const docs: any[] = data.ExpenseDocuments ?? [];
  return {
    fields: docs.flatMap((d) => d.SummaryFields ?? []).map((f: any) => ({
      type: f.Type?.Text ?? "OTHER", label: f.LabelDetection?.Text ?? "", value: f.ValueDetection?.Text ?? "", confidence: f.ValueDetection?.Confidence ?? 0,
    })),
    items: docs.flatMap((d) => d.LineItemGroups ?? []).flatMap((g: any) => g.LineItems ?? []).map((x: any) =>
      Object.fromEntries((x.LineItemExpenseFields ?? []).map((f: any) => [f.Type?.Text ?? "OTHER", f.ValueDetection?.Text ?? ""])),
    ),
  };
}
