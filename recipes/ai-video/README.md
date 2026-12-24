# ai-video

Makes a video with AI and posts it to your networks: a prompt goes to a model on fal (Veo, Seedance, Kling or any
other), and when the video is ready it goes to each account you named, through Blotato.

| Workflow | What it does |
|---|---|
| `POST /videos` | Keeps the request and queues it; needs an `Idempotency-Key`, since each video costs money at fal |
| queue `ai-video-start` | Starts the video at fal, with the address fal answers to |
| `POST /webhooks/fal?hook=...` | Checks fal's signature (401 otherwise), keeps the video's address or why it failed, and queues what comes next |
| queue `ai-video-ready` | Queues one post per account |
| queue `ai-video-publish` | Posts the video to one account, once |
| `GET /videos/:id` | `making`, `ready` or `failed`, the video's address, and how each post went |

```bash
blokctl add recipe ai-video     # also adds the fal and blotato connectors
blokctl connection add fal --name fal --field apiKey=<key>
blokctl connection add blotato --name blotato --field apiKey=<key>
BLOK_PUBLIC_APP_URL=https://<your app> BLOK_PUBLIC_VIDEO_MODEL=<a text-to-video model of fal.ai/models> blokctl serve --workers

curl -X POST https://<your app>/videos -H 'authorization: Bearer <token>' -H 'idempotency-key: surf-1' \
  -H 'content-type: application/json' -d '{
    "prompt": "A cat surfing a big wave at sunset, slow motion",
    "caption": "Monday mood",
    "posts": [{ "accountId": "<id>", "platform": "youtube", "target": { "title": "Surf cat", "privacyStatus": "public" } }]
  }'
```

**The posts are public as soon as the video is ready.** To look at it first, take the step `queued` out of
`workflows/v1/ai-video/ready` and queue `ai-video-ready` from a route of your own.

`target` holds the network's own fields, `{}` when it has none. Account ids come from Blotato's settings or from
`blotato/list-accounts@1`.

fal signs every customer's webhooks with the same keys, so the signature alone does not say that an answer is yours:
each video has a secret of its own in the address (`hook`). An account that refuses the post holds no other. A post
whose answer was lost is kept as `maybe_created` and not sent again. A video whose start got no answer stays `making`
until fal's webhook comes.

Tested by `tests/ai-video.test.ts` against a fake fal, whose webhooks are signed with a key made in the test, and a fake
Blotato, not on real accounts: a webhook sent twice, a forged one, a refused account, a lost answer, a failed video and
a refused key.
