// vertex-ai/embed@1: A text over the model's limit is refused, never cut in silence.
import { call, type Ctx, modelPath } from "../lib/client.ts";

type Input = {
  model: string;
  inputs: string[];
  dimensions?: number;
  taskType?: "RETRIEVAL_QUERY" | "RETRIEVAL_DOCUMENT" | "SEMANTIC_SIMILARITY" | "CLASSIFICATION" | "CLUSTERING" | "QUESTION_ANSWERING" | "FACT_VERIFICATION" | "CODE_RETRIEVAL_QUERY";
};
type Output = { vectors: number[][]; usage: { input: number } };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", `${modelPath(ctx, input.model)}:predict`, {
    json: {
      instances: input.inputs.map((content) => ({ content, task_type: input.taskType })),
      parameters: { autoTruncate: false, outputDimensionality: input.dimensions },
    },
  });
  const found = data.predictions.map((p: any) => p.embeddings);
  return { vectors: found.map((x: any) => x.values), usage: { input: found.reduce((sum: number, x: any) => sum + (x.statistics?.token_count ?? 0), 0) } };
}
