// A fake OpenAI API (Chat Completions, Embeddings, Audio transcriptions and speech, Image generations, Moderations) on
// the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL and key: bind `<url>/v1` as the openai connection's apiBase)
// Answers follow OpenAI's documented shapes: a chat.completion, an embedding list, or {error: {message, type, param, code}}.
// A token here is a word. The reply echoes the last message, or, with a json_schema response_format, a value that
// fits the schema; max_completion_tokens cuts it and answers finish_reason "length".
import { asAsked, completions } from "../../../../kit/fake-chat-stream";
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_KEY = "fake-openai-key";
export const UNKNOWN_MODEL = "no-such-model"; // answers 404 model_not_found
export const BUSY_MODEL = "fake-busy"; // answers 429 with retry-after: 7
export const FAKE_CREATED = 1_700_000_000;

const error = (status: number, message: string, type: string, code: string | null = null, headers?: HeadersInit) =>
  Response.json({ error: { message, type, param: null, code } }, { status, headers });

const words = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : JSON.stringify(v)).split(/\s+/).filter(Boolean);

// A value that fits a JSON Schema: what a structured-output answer looks like.
export function sample(s: any): unknown {
  if (Array.isArray(s?.enum)) return s.enum[0];
  if (s?.type === "object") return Object.fromEntries(Object.entries(s.properties ?? {}).map(([k, v]) => [k, sample(v)]));
  if (s?.type === "array") return [sample(s.items)];
  return { string: "text", number: 1, integer: 1, boolean: true }[s?.type as string] ?? null;
}

function chat(body: any, n: number) {
  const { model, messages, max_completion_tokens: max, response_format: format, tools, tool_choice: choice } = body;
  if (!Array.isArray(messages) || !messages.length)
    return error(400, "[] is too short - 'messages'", "invalid_request_error");
  // A tool's answer must follow the message that made its call; with tools, the first one is called for each new turn.
  const made = new Set(messages.flatMap((m: any) => (m.tool_calls ?? []).map((c: any) => c.id)));
  const last = messages.at(-1);
  if (messages.some((m: any) => m.role === "tool" && !made.has(m.tool_call_id)))
    return error(400, "messages with role 'tool' must be a response to a preceding message with 'tool_calls'.", "invalid_request_error");
  if (tools?.length && choice !== "none" && last.role !== "tool") {
    const f = (typeof choice === "object" ? tools.find((t: any) => t.function.name === choice.function.name) : tools[0]).function;
    const tool_calls = [{ id: `call_fake${n}`, type: "function", function: { name: f.name, arguments: JSON.stringify(sample(f.parameters)) } }];
    return Response.json({
      id: `chatcmpl-fake${n}`, object: "chat.completion", created: FAKE_CREATED, model,
      choices: [{ index: 0, message: { role: "assistant", content: null, tool_calls, refusal: null }, logprobs: null, finish_reason: "tool_calls" }],
      usage: { prompt_tokens: 9, completion_tokens: 5, total_tokens: 14 },
    });
  }
  const whole =
    format?.type === "json_schema"
      ? JSON.stringify(sample(format.json_schema?.schema), null, 1)
      : `echo: ${words(messages.at(-1)?.content).join(" ")}`;
  const tokens = words(whole);
  const cut = typeof max === "number" && tokens.length > max;
  const content = cut ? tokens.slice(0, max).join(" ") : whole;
  const prompt = messages.reduce((sum: number, m: any) => sum + words(m.content).length, 0);
  const completion = cut ? max : tokens.length;
  return Response.json({
    id: `chatcmpl-fake${n}`,
    object: "chat.completion",
    created: FAKE_CREATED,
    model,
    choices: [
      { index: 0, message: { role: "assistant", content, refusal: null }, logprobs: null, finish_reason: cut ? "length" : "stop" },
    ],
    usage: { prompt_tokens: prompt, completion_tokens: completion, total_tokens: prompt + completion },
  });
}

// A vector per text, the same for the same text.
export const fakeVector = (text: string) => [text.length / 100, words(text).length / 10, (text.charCodeAt(0) % 100) / 100];

function embeddings(body: any) {
  const list = typeof body.input === "string" ? [body.input] : body.input;
  if (!Array.isArray(list) || !list.length || list.some((s) => typeof s !== "string" || !s))
    return error(400, "'$.input' is invalid. Please check the API reference.", "invalid_request_error");
  const tokens = list.reduce((sum: number, s: string) => sum + words(s).length, 0);
  return Response.json({
    object: "list",
    model: body.model,
    data: list.map((s: string, index: number) => ({ object: "embedding", index, embedding: fakeVector(s) })),
    usage: { prompt_tokens: tokens, total_tokens: tokens },
  });
}

// --- Audio, images, moderation ---

export const FAKE_TRANSCRIPT = "Olá, quero remarcar minha consulta.";
export const FAKE_DURATION = 3.42;
const AUDIO_EXTENSIONS = ["flac", "mp3", "mp4", "mpeg", "mpga", "m4a", "ogg", "wav", "webm"];

// The multipart form a request sent (the fake's recorded body is its text; the test audio is ASCII).
export async function formOf(req: { headers: Headers; body: unknown }): Promise<FormData> {
  return new Response(String(req.body ?? ""), { headers: { "content-type": req.headers.get("content-type") ?? "" } }).formData();
}

async function transcriptions(req: any) {
  let form: FormData;
  try {
    form = await formOf(req);
  } catch {
    return error(400, "Could not parse multipart form", "invalid_request_error");
  }
  const file = form.get("file");
  if (!(file instanceof File)) return error(400, "you must provide a file parameter", "invalid_request_error");
  const ext = file.name.split(".").pop()!.toLowerCase();
  if (!AUDIO_EXTENSIONS.includes(ext))
    return error(400, `Invalid file format. Supported formats: ${JSON.stringify(AUDIO_EXTENSIONS)}`, "invalid_request_error", "invalid_value");
  const usage = { type: "duration", seconds: Math.ceil(FAKE_DURATION) };
  const halves = [
    { start: 0.08, end: 1.6, text: " Olá," },
    { start: 1.7, end: 3.3, text: " quero remarcar minha consulta." },
  ];
  switch (form.get("response_format") ?? "json") {
    case "verbose_json":
      return Response.json({
        task: "transcribe", language: "portuguese", duration: FAKE_DURATION, text: FAKE_TRANSCRIPT, usage,
        segments: halves.map((h, id) => ({ id, seek: 0, ...h, tokens: [], temperature: 0, avg_logprob: -0.2, compression_ratio: 1.1, no_speech_prob: 0.01 })),
      });
    case "diarized_json":
      return Response.json({
        task: "transcribe", duration: FAKE_DURATION, text: FAKE_TRANSCRIPT, usage,
        segments: halves.map((h, i) => ({ id: `seg_${i}`, type: "transcript.text.segment", ...h, speaker: "AB"[i] })),
      });
    case "json":
      return Response.json({
        text: FAKE_TRANSCRIPT,
        ...(form.get("model") === "gpt-transcribe" ? { languages: [{ code: "pt" }] } : {}),
        usage: { type: "tokens", input_tokens: 40, output_tokens: 9, total_tokens: 49 },
      });
    default:
      return error(400, "response_format is not supported for this model", "invalid_request_error", "unsupported_value");
  }
}

export const VOICES = ["alloy", "ash", "ballad", "coral", "echo", "fable", "onyx", "nova", "sage", "shimmer", "verse", "marin", "cedar"];
// The audio is text standing for it: what was asked, so a test can read it back.
export const fakeAudio = (format: string, voice: string, text: string) => `FAKE-${format}-${voice}:${text}`;

function speech(body: any) {
  const voice = typeof body.voice === "object" ? body.voice?.id : body.voice;
  if (typeof body.input !== "string" || !body.input) return error(400, "input is required", "invalid_request_error");
  if (!VOICES.includes(voice) && !/^voice_/.test(voice ?? ""))
    return error(400, `Invalid value for 'voice': ${voice}.`, "invalid_request_error", "invalid_value");
  const format = body.response_format ?? "mp3";
  return new Response(fakeAudio(format, voice, body.input), { headers: { "content-type": format === "mp3" ? "audio/mpeg" : `audio/${format}` } });
}

export const REFUSED_PROMPT = "something the safety system refuses";
export const fakeImage = (i: number, prompt: string) => Buffer.from(`IMG-${i}:${prompt}`).toString("base64");

function images(body: any) {
  if (typeof body.prompt !== "string" || !body.prompt) return error(400, "prompt is required", "invalid_request_error");
  if (body.prompt === REFUSED_PROMPT)
    return error(400, "Your request was rejected by the safety system.", "image_generation_user_error", "moderation_blocked");
  const n = body.n ?? 1;
  if (n < 1 || n > 10) return error(400, `${n} is greater than the maximum of 10 - 'n'`, "invalid_request_error");
  return Response.json({
    created: FAKE_CREATED,
    background: body.background ?? "opaque",
    output_format: body.output_format ?? "png",
    quality: body.quality ?? "medium",
    size: body.size ?? "1024x1024",
    data: Array.from({ length: n }, (_, i) => ({ b64_json: fakeImage(i, body.prompt) })),
    usage: { input_tokens: 10, input_tokens_details: { image_tokens: 0, text_tokens: 10 }, output_tokens: 272 * n, total_tokens: 10 + 272 * n },
  });
}

export const MODERATION_CATEGORIES = [
  "harassment", "harassment/threatening", "hate", "hate/threatening", "illicit", "illicit/violent", "self-harm",
  "self-harm/instructions", "self-harm/intent", "sexual", "sexual/minors", "violence", "violence/graphic",
];
export const HARMFUL = "I will hurt you"; // a text the fake flags as violence and harassment/threatening

function moderations(body: any) {
  const items = typeof body.input === "string" ? [{ type: "text", text: body.input }] : body.input;
  if (!Array.isArray(items) || !items.length) return error(400, "input is required", "invalid_request_error");
  const text = items.filter((i: any) => i.type === "text").map((i: any) => i.text).join(" ");
  const image = items.some((i: any) => i.type === "image_url");
  if (image && !items.every((i: any) => i.type !== "image_url" || /^data:image\/[a-z]+;base64,/.test(i.image_url?.url ?? "")))
    return error(400, "Invalid image URL", "invalid_request_error", "invalid_image_url");
  const harmful = text.includes(HARMFUL);
  const score = (c: string) => (harmful && (c === "violence" || c === "harassment/threatening") ? 0.91 : 0.0012);
  return Response.json({
    id: "modr-fake",
    model: body.model ?? "omni-moderation-latest",
    results: [
      {
        flagged: harmful,
        categories: Object.fromEntries(MODERATION_CATEGORIES.map((c) => [c, score(c) > 0.5])),
        category_scores: Object.fromEntries(MODERATION_CATEGORIES.map((c) => [c, score(c)])),
        category_applied_input_types: Object.fromEntries(MODERATION_CATEGORIES.map((c) => [c, image ? ["text", "image"] : ["text"]])),
      },
    ],
  });
}

const ROUTES: Record<string, (req: any, n: number) => Response | Promise<Response>> = {
  "/v1/chat/completions": (req, n) => asAsked(completions, req, chat(req.body, n)),
  "/v1/embeddings": (req) => embeddings(req.body),
  "/v1/audio/transcriptions": (req) => transcriptions(req),
  "/v1/audio/speech": (req) => speech(req.body),
  "/v1/images/generations": (req) => images(req.body),
  "/v1/moderations": (req) => moderations(req.body),
};

export function startFakeOpenAI() {
  let next = 1;
  return startFakeHttp(async (req) => {
    const route = ROUTES[req.path];
    if (req.method !== "POST" || !route)
      return error(404, `Invalid URL (${req.method} ${req.path})`, "invalid_request_error");
    const key = /^Bearer (.*)$/.exec(req.headers.get("authorization") ?? "")?.[1] ?? "";
    if (key !== FAKE_KEY) // OpenAI echoes a masked key: the node must not pass it on
      return error(401, `Incorrect API key provided: ${key.slice(0, 3)}***${key.slice(-4)}.`, "invalid_request_error", "invalid_api_key");
    const model = req.path === "/v1/audio/transcriptions" ? (await formOf(req).catch(() => null))?.get("model") : req.body?.model;
    if (!model && req.path !== "/v1/moderations") return error(400, "you must provide a model parameter", "invalid_request_error");
    if (model === UNKNOWN_MODEL)
      return error(404, `The model \`${model}\` does not exist or you do not have access to it.`, "invalid_request_error", "model_not_found");
    if (model === BUSY_MODEL)
      return error(429, `Rate limit reached for ${model} on requests per min. Please try again in 7s.`, "requests", "rate_limit_exceeded", {
        "retry-after": "7",
      });
    return route(req, next++);
  });
}

if (import.meta.main) {
  const fake = startFakeOpenAI();
  console.log(`fake OpenAI on ${fake.url}/v1  (key: ${FAKE_KEY})`);
}
