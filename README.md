# PropertyFinder → monday.com Daily Sync
## Setup & Deployment Guide — Maguire & Co

---

## What this does
Every morning at 8:00 AM Dubai time, this script:
1. Searches PropertyFinder for the newest commercial listings across JAFZA, DIP, Dubai South (DWC), and Technology Park
2. Filters for Commercial Buy and Commercial Rent
3. Checks which listings are new (skips duplicates automatically)
4. Pushes new listings into your monday.com board **"Third Party Listings / Marketing"**
5. Logs everything to `logs/sync.log`

---

## Step 1 — Get your API keys

### Anthropic API Key
1. Go to **console.anthropic.com**
2. Click **API Keys** → **Create Key**
3. Copy the key (starts with `sk-ant-...`)

### monday.com API Key
1. In monday.com, click your **profile picture** (bottom left)
2. Go to **Developers** → **My Access Tokens**
3. Click **Show** and copy the token

---

## Step 2 — Deploy to Render (Recommended — Free)

Render is a free cloud service that will run this on a schedule automatically.

1. **Create a GitHub repo** and push this entire folder to it
   ```bash
   git init
   git add .
   git commit -m "Initial commit"
   git remote add origin https://github.com/YOUR_USERNAME/propertyfinder-sync.git
   git push -u origin main
   ```

2. **Go to render.com** → Sign up (free) → **New** → **Cron Job**

3. **Connect your GitHub repo**

4. Render will detect `render.yaml` automatically. Set your environment variables:
   - `ANTHROPIC_API_KEY` → paste your Anthropic key
   - `MONDAY_API_KEY` → paste your monday.com key

5. Click **Create Cron Job** — done! It will run every day at 8 AM Dubai time.

---

## Step 3 (Alternative) — Deploy to Railway

1. Go to **railway.app** → New Project → Deploy from GitHub
2. Connect your repo
3. Go to **Variables** and add:
   - `ANTHROPIC_API_KEY`
   - `MONDAY_API_KEY`
4. Railway reads `railway.toml` and sets the schedule automatically

---

## Running manually (to test)

```bash
# Install dependencies
npm install

# Create your .env file
cp .env.example .env
# Edit .env and add your real API keys

# Run a sync right now
npm start
```

---

## Changing the schedule

The schedule is set in `render.yaml` (line: `schedule: "0 4 * * *"`).

This is standard cron format: `minute hour day month weekday`

| Schedule | Cron expression |
|---|---|
| 8 AM Dubai daily | `0 4 * * *` |
| 9 AM Dubai daily | `0 5 * * *` |
| Twice daily (8am + 2pm) | `0 4,10 * * *` |
| Monday–Friday only | `0 4 * * 1-5` |

---

## Logs & monitoring

- Logs are written to `logs/sync.log` on the server
- In Render/Railway, you can view live logs in the dashboard
- Seen listings are tracked in `logs/seen_listings.json` — delete this file to re-sync everything

---

## Troubleshooting

**"Missing ANTHROPIC_API_KEY"** → Make sure the env variable is set in your deployment dashboard

**"Missing MONDAY_API_KEY"** → Same — check your Render/Railway environment variables

**Listings not appearing in monday.com** → Check the logs for push errors; likely a column ID mismatch

**Duplicate listings appearing** → The `logs/seen_listings.json` file tracks this. On a fresh deploy, it starts empty so the first run will push everything.

---

## Files in this project

```
propertyfinder-sync/
├── src/
│   └── sync.js          ← Main sync script
├── logs/                ← Created automatically
│   ├── sync.log         ← Daily log output
│   └── seen_listings.json ← Deduplication tracker
├── package.json
├── railway.toml         ← Railway deployment config
├── render.yaml          ← Render deployment config
├── .env.example         ← Copy to .env for local testing
├── .gitignore
└── README.md            ← This file
```
