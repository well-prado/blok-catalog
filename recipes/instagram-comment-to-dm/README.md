# instagram-comment-to-dm

"Comment QUERO and I send you the link": who comments the keyword on a post or reel gets a direct message with the
link and an answer under the comment.

| Workflow | What it does |
|---|---|
| `GET /webhooks/instagram` | Meta's check of the address: `instagram/confirm-webhook@1` compares the verify token and gives the challenge back; 403 with another token |
| `POST /webhooks/instagram` | `instagram/verify-webhook@1` checks `X-Hub-Signature-256` (401 otherwise) and queues each comment; answers at once |
| queue `instagram-comment` | When the comment has `BLOK_PUBLIC_IG_KEYWORD` (any case, with or without accents) and is not the account's own, sends `BLOK_PUBLIC_IG_MESSAGE` and answers `BLOK_PUBLIC_IG_REPLY` under it |

The job id is `instagram:<comment id>`, so a comment Meta sends twice gets one message. Meta allows one private
answer per comment, up to 7 days after it. The two sends are durable steps: a passing refusal tries again, and one
whose answer was lost is not sent again (`maybe_sent`). `blokctl check` warns that the message has no undo when the
answer under the comment fails: that is meant, the link stays sent.

```bash
blokctl add recipe instagram-comment-to-dm     # also adds the instagram connector
blokctl connection add instagram --name instagram --field accessToken=... --field appSecret=... --field verifyToken=...
BLOK_PUBLIC_IG_KEYWORD=quero BLOK_PUBLIC_IG_MESSAGE='Aqui está: https://...' BLOK_PUBLIC_IG_REPLY='Te mandei no direct!' \
  blokctl dev --workers
```

In the Meta app: Webhooks, Instagram, `https://<your host>/webhooks/instagram`, the same verify token, field
`comments`. The token needs `instagram_manage_comments` and `instagram_manage_messages` (with Instagram Login,
`instagram_business_manage_comments` and `instagram_business_manage_messages`), and the app Meta's approval to answer
people who are not its testers.

Tested by `tests/instagram-comment-to-dm.test.ts` against the instagram connector's fake: Meta's check, a comment
with the keyword sent twice, one without it, one of the account's own and one with a forged signature.
