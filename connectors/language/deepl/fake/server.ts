// A fake DeepL API (POST /v2/translate) on the shared fake-http kit.
// Run alone: bun fake/server.ts   (prints its URL and key: bind them as the deepl connection's apiBase and authKey)
// Answers follow DeepL's documented shape: {translations: [{detected_source_language, text}]}, failures {message}
// with 400, 403 (a wrong key), 413, 429, 456 (quota) or 5xx.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_KEY = "00000000-0000-0000-0000-000000000000:fx";

// A made-up translation that shows what was asked: "[PT-BR] hello".
const translate = (text: string, target: string) => `[${target}] ${text}`;
const detect = (text: string) => (/[ãçõáéí]/i.test(text) ? "PT" : "EN");

export function startFakeDeepl() {
  return startFakeHttp((req) => {
    if (req.method !== "POST" || req.path !== "/v2/translate") return Response.json({ message: "Not found" }, { status: 404 });
    if (req.headers.get("authorization") !== `DeepL-Auth-Key ${FAKE_KEY}`) return Response.json({ message: "Authorization failure, check auth_key" }, { status: 403 });
    const { text, target_lang, source_lang } = req.body ?? {};
    if (!Array.isArray(text) || !text.length) return Response.json({ message: "Parameter 'text' not specified." }, { status: 400 });
    if (!target_lang) return Response.json({ message: "Value for 'target_lang' not supported." }, { status: 400 });
    if (target_lang === "XX") return Response.json({ message: "Value for 'target_lang' not supported." }, { status: 400 });
    return Response.json({
      translations: text.map((t: string) => ({ detected_source_language: source_lang ?? detect(t), text: translate(t, target_lang) })),
    });
  });
}

if (import.meta.main) {
  const fake = startFakeDeepl();
  console.log(`fake DeepL on ${fake.url}  (key: ${FAKE_KEY})`);
}
