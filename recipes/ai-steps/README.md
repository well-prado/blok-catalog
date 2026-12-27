# ai-steps

Four AI steps any workflow can call, each a small workflow with its answer held to a schema, and cases that say how good
their answers are. Needs BLOK 3.0.0-beta.43 or later.

| Step | Input | Answer |
|---|---|---|
| `workflows/ai/classify@1` | `{text, labels, about}` | `{label, reason}`: always one of your labels |
| `workflows/ai/extract@1` | `{text, schema, about}` | `{data}`: the fields of your JSON Schema |
| `workflows/ai/summarize@1` | `{text, words, about}` | `{summary}`, in the text's own language |
| `workflows/ai/sentiment@1` | `{text}` | `{sentiment, score, urgent}` |

`about` says in plain words what the labels or fields mean, or who the summary is for; it is always given, `""` when
there is nothing to add. `POST /ai/triage` `{message}` is an
example: it asks the four about a support message at once.

```bash
blokctl add recipe ai-steps              # also adds the openai connector
blokctl connection add openai --name openai --field apiKey=<sk-...>
BLOK_PUBLIC_AI_MODEL=<model> blokctl dev
```

```json
{
  "name": "team",
  "node": "workflows/ai/classify@1",
  "inputs": { "text": "${request.body.message}", "labels": ["billing", "technical", "other"], "about": "billing: charges and refunds." }
}
```

A model that declines, or whose answer is cut, fails the step with `no_answer`; a route that calls one gives it a status.
In `extract`, make every property required and nullable where the text may not say (`"type": ["string", "null"]`).

A text from outside may try to give the model orders. Each step tells it not to follow them, and a schema leaves little
room, but do not let an answer alone move money or delete something. To keep personal data from the provider, run
`text/redact@1` on the text first (`blokctl node add text/redact@1`).

## How good are the answers?

```bash
blokctl eval ai/classify       # asks the model 6 example cases, says the cost first
blokctl eval ai/summarize      # 3 cases, scored by a judge
```

`classify.eval.json` compares the label with the right one. A summary has many right answers, so `summarize.eval.json`
asks `workflows/ai/judge@1` for a score. The judge takes `{input, output, expected, about}`, where `about` is your scale in
plain words, and answers `{score, why}`. Use it in a metric of your own workflows:

```json
{ "metrics": { "polite": { "node": "workflows/ai/judge@1", "with": { "about": "1: polite and answers the question. 0.5: only one of the two. 0: none." } } } }
```

The cases are examples: put your own texts and labels in their place, fifty rather than six. Read some of the judge's answers
before you trust it, and give its step `reply` a stronger model than the one it scores.

Any chat node of the catalog that takes `schema` serves: change the node and the connection of the step `reply`.

Tested by `tests/ai-steps.test.ts` against the OpenAI fake, never on a real model.
