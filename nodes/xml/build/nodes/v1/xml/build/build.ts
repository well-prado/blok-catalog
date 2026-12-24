// xml/build@1: JSON into XML, the reverse of xml/parse@1. Pure: no connection, no effect.
import { XMLBuilder } from "fast-xml-parser";

type Input = { value: Record<string, unknown>; declaration?: boolean; indent?: boolean };

const NAME = /^[\p{L}_][\p{L}\p{N}_.:-]*$/u;
const invalid = (message: string) => Object.assign(new Error(message), { code: "invalid_input" });

// A name goes out as given, so one that is not a name would let its writer add markup.
function checkNames(value: unknown): void {
  if (Array.isArray(value)) return value.forEach(checkNames);
  if (!value || typeof value !== "object") return;
  for (const [key, inner] of Object.entries(value)) {
    if (key !== "#text" && !NAME.test(key.replace(/^@/, ""))) throw invalid(`"${key}" is not an XML name`);
    checkNames(inner);
  }
}

export default async function execute(input: Input): Promise<{ xml: string }> {
  const roots = Object.entries(input.value);
  if (roots.length !== 1 || Array.isArray(roots[0]![1]) || /^[@#]/.test(roots[0]![0])) throw invalid("value needs one root element");
  checkNames(input.value);
  const builder = new XMLBuilder({
    ignoreAttributes: false,
    attributeNamePrefix: "@",
    suppressBooleanAttributes: false,
    suppressEmptyNode: true,
    format: input.indent ?? false,
  });
  const head = input.declaration === false ? "" : `<?xml version="1.0" encoding="UTF-8"?>${input.indent ? "\n" : ""}`;
  return { xml: head + builder.build(input.value) };
}
