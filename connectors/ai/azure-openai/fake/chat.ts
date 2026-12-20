// An OpenAI-shaped Chat Completions answer, for the fake: a token here is a word. With tools (and tool_choice not
// "none") and no tool answer yet, it calls the named or first tool with arguments that fit its schema; after a tool
// answer it echoes that answer; with a json_schema response_format it answers a value that fits the schema; else it
// echoes the last message. max_completion_tokens cuts it (finish_reason "length").

const words = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : JSON.stringify(v)).split(/\s+/).filter(Boolean);

// A value that fits a JSON Schema.
export function sample(s: any): unknown {
  if (Array.isArray(s?.enum)) return s.enum[0];
  if (s?.type === "object") return Object.fromEntries(Object.entries(s.properties ?? {}).map(([k, v]) => [k, sample(v)]));
  if (s?.type === "array") return [sample(s.items)];
  return { string: "text", number: 1, integer: 1, boolean: true }[s?.type as string] ?? null;
}

export function completion(body: any, n: number, model: string) {
  const { messages, max_completion_tokens: max, response_format: format, tools, tool_choice: choice } = body;
  const last = messages.at(-1);
  const prompt = messages.reduce((sum: number, m: any) => sum + words(m.content).length, 0);
  const answer = (message: Record<string, unknown>, finish: string, completionTokens: number) =>
    Response.json({
      id: `chatcmpl-fake${n}`,
      object: "chat.completion",
      created: 1_700_000_000,
      model,
      choices: [{ index: 0, message: { role: "assistant", refusal: null, ...message }, finish_reason: finish }],
      usage: { prompt_tokens: prompt, completion_tokens: completionTokens, total_tokens: prompt + completionTokens },
    });
  if (Array.isArray(tools) && tools.length && choice !== "none" && last?.role !== "tool") {
    const name = choice?.function?.name ?? tools[0].function.name;
    const tool = tools.find((t: any) => t.function.name === name) ?? tools[0];
    const args = JSON.stringify(sample(tool.function.parameters));
    return answer(
      { content: null, tool_calls: [{ id: `call_fake${n}`, type: "function", function: { name: tool.function.name, arguments: args } }] },
      "tool_calls",
      words(args).length,
    );
  }
  const whole =
    format?.type === "json_schema"
      ? JSON.stringify(sample(format.json_schema?.schema), null, 1)
      : last?.role === "tool"
        ? `tool said: ${words(last.content).join(" ")}`
        : `echo: ${words(last?.content).join(" ")}`;
  const tokens = words(whole);
  const cut = typeof max === "number" && tokens.length > max;
  return answer({ content: cut ? tokens.slice(0, max).join(" ") : whole }, cut ? "length" : "stop", cut ? max : tokens.length);
}

export const fakeVector = (text: string) => [text.length / 100, words(text).length / 10, (text.charCodeAt(0) % 100) / 100];
export const countWords = (list: string[]) => list.reduce((sum, s) => sum + words(s).length, 0);
