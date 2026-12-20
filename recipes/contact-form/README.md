# contact-form

A public contact form that spam does not reach: every message passes a captcha and a per-IP limit, is kept in a
table, and is e-mailed to the team from a queue, so a slow or failing e-mail provider never loses a message nor makes
the visitor wait. No node code: the core's `limit/check@1`, `validate/email@1`, `id/uuid@1`, `db/*`,
`render/template@1` and `queue/enqueue@1`, the turnstile connector and the resend connector.

| Workflow | What it does |
|---|---|
| `POST /contact` | `{name, email, message, subject?, captchaToken}`: counts the caller's IP (`limit/check@1`, 5 messages an hour; the 6th is 429 `too_many_messages` before anything else runs), checks the e-mail (400), checks the captcha token with `turnstile/verify@1` (400 `captcha_failed` for a wrong, expired or used token), then keeps the message and queues its e-mail in one transaction; 201 `{id, status: "received"}` |
| queue `contact-notify` | Renders `templates/contact-message.txt` and sends it to `BLOK_PUBLIC_CONTACT_TO` from `BLOK_PUBLIC_CONTACT_FROM` with `resend/send-email@1`, reply-to the visitor, then marks the message `notified` with Resend's id |

How a message is handled once:

- A captcha token is good for one check: a form posted twice (a double click, a resend) gets `timeout-or-duplicate`
  from Turnstile on the second post, a 400, and only the first is kept. The node sends the step key as Siteverify's
  idempotency key, so a retried step gets the first verdict instead.
- The message row and its e-mail job are written in one `transaction`: there is never a kept message without its
  e-mail queued. The job id is the message's, and Resend gets the step key as its idempotency key, so a retried job
  sends one e-mail. A Resend outage delays the e-mail; the message is already kept.
- The limit counts attempts, not successes: a bot that keeps failing the captcha is cut off at the same 5 an hour,
  and Turnstile is not called for it any more. It is keyed by `${request.ip}`, which is the proxy's address unless
  the app sits behind one that sets `X-Forwarded-For` (BLOK reads it the way the trigger's `rateLimit` does).

```bash
blokctl add recipe contact-form         # also adds the turnstile and resend connectors
blokctl connection add turnstile --name captcha --field secret=<Turnstile secret key>
blokctl connection add resend --name resend --field apiKey=<re_...>
BLOK_PUBLIC_CONTACT_TO=contato@example.com BLOK_PUBLIC_CONTACT_FROM='Site <site@example.com>' blokctl dev --workers
```

The page puts Cloudflare's widget in the form (`<div class="cf-turnstile" data-sitekey="<site key>">`) and posts
its `cf-turnstile-response` as `captchaToken`.

Things to change:

- **Another captcha.** `turnstile/verify@1` implements `captcha/verify@1`, as `recaptcha/verify@1` and
  `hcaptcha/verify@1` do: `blokctl add connector recaptcha` (or `hcaptcha`), bind its connection as `captcha`, and
  change the `captcha` step's `node` and `connect`. All three answer `{ok}`; reCAPTCHA v3 also answers a `score`:
  add `|| ${captcha.score} < 0.5` to the `captcha_failed` condition for it.
- **The limit.** `limit` and `windowMs` on the `limit` step (5 an hour); `"mode": "fixed"` for a fixed window.
- **The e-mail provider.** `resend/send-email@1` implements `email/send@1`, as `sendgrid/send-email@1`,
  `postmark/send-email@1`, `ses/send-email@1` and the others in `connectors/communication` do: add that connector and
  change the `send` step's `node` and `connect`.
- **The e-mail.** `templates/contact-message.txt` is plain text (`{{name}}`, `{{email}}`, `{{subject}}`,
  `{{message}}`, `{{createdAt}}`, `{{ip}}`, `{{id}}`), so nothing the visitor typed is read as HTML. Use an `.html`
  template and the step's `html` input for HTML: `.html` templates escape every value.
- **Reading the messages.** They stay in `contact_messages`; an admin list is a `db/query@1` route with
  `"auth": {"mode": "required", "roles": ["admin"]}`.

Tested by `tests/contact-form.test.ts` against the turnstile and resend fakes: a message kept and e-mailed once (the
visitor's IP sent to Turnstile, reply-to the visitor), a captcha token used twice (the second form refused, one
message kept), a wrong token or a bad e-mail refused with nothing kept, the 6th message from one IP refused before
Turnstile is called, a Resend outage retried into exactly one e-mail, and a Turnstile outage never keeping an
unchecked message.
