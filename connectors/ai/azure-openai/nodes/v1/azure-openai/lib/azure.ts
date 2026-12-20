// The azure-openai connection, read once, and the deployment URL every node of this connector calls.
export type AzureConn = { endpoint?: string; apiKey?: string; apiVersion?: string };

export const DEFAULT_API_VERSION = "2025-04-01-preview";

export function azure(ctx: { connections?: Record<string, AzureConn | undefined> }, deployment: string, op: string, apiVersion?: string) {
  const conn = ctx.connections?.["azure-openai"];
  if (!conn?.endpoint) throw new Error("the azure-openai connection has no endpoint field");
  if (!conn.apiKey) throw new Error("the azure-openai connection has no apiKey field");
  const base = conn.endpoint.replace(/\/+$/, "");
  const version = apiVersion ?? conn.apiVersion ?? DEFAULT_API_VERSION;
  return {
    url: `${base}/openai/deployments/${encodeURIComponent(deployment)}/${op}?api-version=${encodeURIComponent(version)}`,
    headers: { "api-key": conn.apiKey },
    secret: conn.apiKey,
  };
}
