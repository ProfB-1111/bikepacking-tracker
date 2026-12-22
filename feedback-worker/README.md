# Ride Studio feedback Worker

The Feedback button in every Ride Studio sends here; this Worker files it as an
issue on `ProfB-1111/ride-studio`. Riders need no GitHub account. Only Evan runs it.

## Set up (once, about 10 minutes)

1. **GitHub token.** github.com → profile photo → Settings → Developer settings →
   Personal access tokens → Fine-grained tokens → Generate new token.
   - Name: `Ride Studio feedback`. Expiration: up to a year.
   - Repository access: Only select repositories → `ride-studio`.
   - Permissions → Repository permissions → **Issues: Read and write**. Nothing else.
   - Generate, copy it.
2. **Worker.** Cloudflare → Workers & Pages → Create → Worker. Name it
   **`ride-studio-feedback`** (the pages expect
   `https://ride-studio-feedback.benej435.workers.dev`). Deploy, then Edit code:
   paste `feedback.js`, Deploy.
3. **Storage.** Storage & Databases → KV → Create a namespace named
   `ride-studio-feedback`. Then the Worker → Settings → Bindings → Add binding →
   KV namespace: variable name **`FEEDBACK`**, pick that namespace.
4. **Secret.** The Worker → Settings → Variables and secrets → Add: name
   **`GITHUB_TOKEN`**, type **Secret**, paste the token, Deploy.
5. Check: open `https://ride-studio-feedback.benej435.workers.dev/` — it should say
   `{"ok":true,...}`. Then send a test from any Feedback button.

## Contact info (private)

The form has an optional "How can I reach you if I have questions?" box. What's
typed there never goes to GitHub: the issue only says "Contact info: left
privately for Evan". To read it: Cloudflare → Storage & databases → Workers KV →
`ride-studio-feedback` → KV Pairs → the entry **`contact:issue-12`** (the issue's
number). No address of the Worker returns it. Deleted after 180 days; delete the
entry yourself to remove it sooner.

## Updating the code

Cloudflare → Workers & Pages → `ride-studio-feedback` → Edit code: replace
everything with `feedback.js`, Deploy. The secret and the storage stay as they are.

## Limits

5 sends per hour per connection, 60 a day in total, 5000 characters, one picture
(made smaller in the browser first). Screenshots are kept 180 days. Everything sent,
except contact info, is public on GitHub; the form says so.

If the Worker is down or the day's limit is reached, the form offers the GitHub
issue form instead, filled in the same way.
