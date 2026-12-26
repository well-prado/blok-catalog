# chat-widget

A chat window for any website, answered by a model that knows your business, or by an agent of yours. One `<script>` puts
it in the corner of a page; `/chat` is a page with only the chat, to link to from anywhere.

```html
<script src="https://<your app>/chat/widget.js" data-title="Help" data-color="#0b7a5b" defer></script>
```

- Visitors need no account. Each gets a session of their own, kept in their browser, and sees only their own conversation.
- The answer comes word by word, and the conversation is still there after a reload.
- Only the sites you name may use it. Each visitor has a limit, each address too, and so has the whole site for a day.
- It works by keyboard and with a screen reader, on a phone it takes the whole screen, and the page's styles do not touch it.

| Workflow | What it does |
|---|---|
| `POST /chat/session` | Opens an anonymous session, 20 an hour for each address: `{visitor, token}`. Only the token's hash is stored |
| `POST /chat/messages` `{id, text}` | Keeps the question and streams the answer (`thinking`, `delta`, `done`). The browser picks the `id`: the same one again answers what was kept |
| `GET /chat/messages` | The last 100 messages, for a reload |
| `GET /chat/updates/:visitor?after=<seq>` | Waits for an answer that comes later (below) |
| `DELETE /chat/session` | "Start again": deletes the conversation |
| `chat-widget/answer` | **What answers.** No route: `say` calls it. Change it to put another model or your agent |
| `chat-widget/tell` | No route: puts an answer in a window later on |
| cron `chat-widget/purge` | Every day, deletes the conversations nobody wrote in for 30 days |
| `GET /chat/widget.js`, `GET /chat` | The window (`templates/chat-widget.js`) and the page (`templates/chat-widget.html`) |

```bash
blokctl add recipe chat-widget           # also adds the openai connector
blokctl connection add openai --name openai --field apiKey=<sk-...>
BLOK_PUBLIC_CHAT_MODEL=<a model> blokctl dev      # then open http://localhost:3000/chat
```

Write who the assistant is and what it knows in `templates/chat-widget.txt`.

## The sites that may use it

Until you name them, only pages of the app itself can use the chat. In `blok.json`:

```json
"defaults": { "cors": [{ "prefix": "/chat/", "origins": ["https://www.example.com", "https://example.com"] }] }
```

A browser on any other site refuses to send the message. This rule is for browsers: a program can call the routes from
anywhere, as it can with every public chat, and the limits are what stops it. Behind a proxy of your own, check that
`${request.ip}` is the visitor's address, or all of them share one limit.

A site with a Content-Security-Policy adds your app's address to `script-src` and `connect-src`. It needs no other permission.

## How it looks

Attributes of the `<script>`:

| Attribute | What it is |
|---|---|
| `data-title`, `data-greeting`, `data-placeholder` | The name at the top, the first message, the hint in the field |
| `data-color` | `#rrggbb`: the button and the visitor's messages; the text on it turns black or white by itself |
| `data-theme` | `light` (default), `dark`, or `auto` for what the visitor's system uses |
| `data-position` | `right` (default) or `left` |
| `data-target` | A selector (`#help`): draws the chat inside that element, always open, instead of in the corner |
| `data-lang` | `en` or `pt`; by default the language of the page (`<html lang>`), then the browser's |

Every other text can be changed the same way, by its name at the top of `templates/chat-widget.js` (`data-failed`, `data-busy`,
`data-again-ask`, ...).

## Your agent in its place

`chat-widget/answer` gets `{visitor, message, messages}`: who is writing, the question's id, and the last 20 messages as an
`llm/chat@1` node takes them. It answers `{text, later: false}`, and at least one of its steps has a `stream` that sends
`{ "text": "..." }`. Every chat node of the catalog fits (`anthropic/message@2`, `gemini/generate@1`, `groq/chat@1`, ...): add its
connector and change the step `reply`. To answer from your documents, put the steps of the recipe `rag` before it.

**An answer that comes later.** An agent that has to wait for a person cannot do so while the visitor's request is open. Let it
start a run of its own (`run/start@1`) and answer `later: true`: the window says a person is looking. When the answer is ready, that
run calls `workflows/chat-widget/tell@1` with `{visitor, message, text}`, and it shows up in the open window. If the page was
closed, it is there at the next visit. The same `message` may be asked again: start the run with it as the `key`.

## When something goes wrong

- The model is down, or the visitor's connection drops midway: the question is kept, and the window says the answer did not
  come, with a button to try again. Nothing is tried again by itself.
- The limits are in `start` and `say` (`limit/check@1`): 20 messages in 10 minutes for each visitor, 2,000 a day for the site. The last
  one is what a bad day can cost you, so set it by your model's price.
- What the assistant says is shown as text, never as HTML; only `http://` and `https://` addresses become links.
- Anyone with access to the visitor's browser sees the conversation: do not let the assistant show private data here.

Tested by `tests/chat-widget.test.ts` against the OpenAI fake: the routes, then the window itself in Chromium on a page of another
site (keyboard only, reload, a failure and trying again, HTML in an answer, a site that is not allowed, a phone, a strict
Content-Security-Policy, an answer that comes later). No real screen reader was used. The browser part needs Playwright:
`PLAYWRIGHT=<path of its index.js> bun test recipes/chat-widget`; without it, it is skipped.
