# 🎉 Quizzy — live quiz gamification (Kahoot-style)

Host a quiz on a big screen, players join from their phones by scanning a QR code, answer against the clock and
fight for the podium.

- **Backend**: Node.js + TypeScript, Fastify, Socket.IO, SQLite (`better-sqlite3`)
- **Frontend**: React + Vite
- **Azure**: Container Apps (single replica) + Azure Files for the SQLite file + Azure Communication Services Email

## Features

| Area | What you get |
| --- | --- |
| Rules | Only correct answers score. `points = base × (1 − responseTime / timeLimit / 2)` → full base when instant, half at the deadline. Time is measured **server-side**. Ties are broken by lower cumulative response time on correct answers. |
| Finale | Animated **top 3 podium** (3rd → 2nd → 1st reveal, confetti) on host and player screens. |
| Join | Host screen shows PIN + QR (`/join/:pin`). Not signed in → signup (with the avatar builder) → confirmation email → the link signs you in and drops you straight into the game lobby. |
| Accounts | Email confirmation, forgot/reset password by email (single-use, expiring tokens; reset revokes sessions), rate-limited auth endpoints, scrypt password hashing. |
| Profile | Funny alias generator, emoji avatar builder (animal + accessory + color), "🎲 Surprise me!". |
| Quizzes | Create/edit/delete quizzes; questions with 2–4 options, 1+ correct, time limit, max points; reorder questions. |
| History | Per-quiz ranking history (podium per session), session details with per-question stats, "My games" for players. History is stored as snapshots, so editing/deleting a quiz never rewrites past rankings. |

## Run locally

```powershell
npm install
npm run dev:server   # http://localhost:3000  (API + sockets)
npm run dev:web      # http://localhost:5173  (open this one)
```

Without ACS configured, emails (confirmation / reset links) are **printed to the server console**.

Production-like single process: `npm run build`, then
`$env:WEB_DIR='web/dist'; $env:PUBLIC_URL='http://localhost:3000'; node server/dist/index.js`.

Tests / typecheck: `npm test`, `npm run typecheck`.

### Configuration (env vars)

| Var | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `DATA_DIR` / `DB_PATH` | `./data` | SQLite location |
| `PUBLIC_URL` | `http://localhost:5173` | Base URL used in email links (and `https` ⇒ secure cookies) |
| `WEB_DIR` | – | Built frontend to serve (set in the container) |
| `ACS_ENDPOINT` + `AZURE_CLIENT_ID` | – | ACS Email via managed identity |
| `ACS_CONNECTION_STRING` | – | ACS Email via connection string (alternative) |
| `EMAIL_SENDER` | – | e.g. `DoNotReply@<guid>.azurecomm.net` |

## Deploy to Azure

```powershell
azd auth login
azd up        # provisions infra/ (Bicep), builds the image remotely in ACR, deploys to Container Apps
```

Provisioned: Container Apps environment + app, ACR, Log Analytics, ACS + Email (Azure-managed domain), and a user-assigned
managed identity (AcrPull + *Communication and Email Service Owner*, so no secrets are stored).

**SQLite persistence**: by default (`useAzureFiles = false` in `infra/resources.bicep`) the database lives on the container
disk and is **lost on restart/redeploy**. This is needed when subscription policy blocks storage shared-key access / public
network access (Container Apps can only mount Azure Files with a storage key). If your subscription allows it, set
`useAzureFiles` to `true` to provision a Storage account + Azure Files share mounted at `/data`.

Notes / limits:

- **Single replica by design** (`min=max=1`): live game state lives in memory and SQLite is a single-writer file. Do not scale out.
- With Azure Files, SQLite uses the `nobrl` mount option and rollback journal (no WAL). Revisions briefly overlap during a deployment; avoid deploying during a live game.
- Run `azd up` once, then `azd deploy` for code changes (re-running `azd provision` resets the placeholder image until the next deploy).
- Azure-managed email domains have sending-rate limits; use a custom domain for production volume.
- `/healthz` is available for health checks.
