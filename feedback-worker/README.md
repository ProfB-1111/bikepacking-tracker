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

## Limits

5 sends per hour per connection, 60 a day in total, 5000 characters, one picture
(made smaller in the browser first). Screenshots are kept 180 days. Everything sent
is public on GitHub; the form says so.

If the Worker is down or the day's limit is reached, the form offers the GitHub
issue form instead, filled in the same way.
