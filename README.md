# Mecca Cameleon — Multiplayer Server

This is the real-time server that lets you and your friends play **Mecca Cameleon**
together from different devices. It's a small Node.js + Socket.io app.

You deploy this **once**, get a URL back, and paste that URL into the game's
**Play Online** screen. Everyone who wants to play together enters the same URL.

---

## Option A — Deploy for free on Render (recommended, easiest)

1. Go to https://render.com and sign up (free tier is fine).
2. Click **New +** → **Web Service**.
3. Choose **"Deploy from a public Git repo"** if you push this folder to GitHub, or
   use **"Deploy an existing image"** / drag-and-drop if Render offers it — the
   simplest path is:
   - Create a new GitHub repo and upload the contents of this `mecca-server` folder
     (server.js, package.json).
   - In Render, "New Web Service" → connect that repo.
4. Settings:
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance Type:** Free
5. Click **Create Web Service**. Wait ~1–2 minutes for the first deploy.
6. Render gives you a URL like `https://mecca-cameleon.onrender.com` — that's your
   Server URL. Paste it into the game.

**Note:** Free Render services "sleep" after 15 minutes of inactivity and take
~30 seconds to wake back up on the next connection. That's normal — just wait a
moment on first connect if it seems stuck.

---

## Option B — Deploy on Railway

1. Go to https://railway.app and sign up.
2. **New Project** → **Deploy from GitHub repo** (push this folder to a repo first),
   or use their CLI: `railway init` then `railway up` from inside this folder.
3. Railway auto-detects Node.js and runs `npm install && npm start`.
4. Once deployed, go to the service → **Settings** → **Networking** → **Generate
   Domain** to get a public URL.
5. Paste that URL into the game's Server URL field.

---

## Option C — Deploy on Fly.io

1. Install the Fly CLI and run `fly launch` from inside this folder (it will
   detect the Node app and generate a `fly.toml` for you — accept the defaults).
2. `fly deploy`
3. Fly gives you a URL like `https://your-app.fly.dev`. Use that.

---

## Option D — Run it yourself on a VPS / home server

If you already have a server (a VPS, a Raspberry Pi, whatever) with Node.js 18+:

```bash
cd mecca-server
npm install
npm start
```

The server listens on `PORT` (defaults to 3000). Make sure that port is reachable
from the internet (port-forward your router, or put it behind a reverse proxy like
Caddy/Nginx with a domain and HTTPS — recommended if friends are joining from
outside your home network).

---

## Running it locally to test with friends on the same WiFi

```bash
cd mecca-server
npm install
npm start
```

Then find your computer's local IP address (e.g. `192.168.1.42`) and have
everyone on the same WiFi enter `http://192.168.1.42:3000` as the Server URL in
the game. No internet deployment needed if everyone's on the same network.

---

## How it works (for the curious)

- `server.js` is the only file that matters at runtime. It's an Express app with
  Socket.io attached, keeping all lobby/round state in memory (no database).
- Lobbies are created with a name + optional password. The host's browser sends
  `create-lobby`; friends send `join-lobby` with the same name/password.
- The server is **authoritative** for round phases (prep/round/results), role
  assignment, and hit resolution (shooting/tagging) — it validates every "shoot"
  event before applying it, so the game stays fair even if one client lies.
- Player movement is relayed client-to-client through the server for
  responsiveness; this is a casual party game, not a competitive shooter, so
  there's no server-side movement validation. Don't expose this to strangers you
  don't trust not to noclip through walls for fun.
- Everything resets when a lobby empties out. There's no persistence between
  server restarts — that's intentional, it keeps the whole thing dead simple.

## Costs

Render, Railway, and Fly.io all have free tiers that comfortably run this for a
casual game night. You will not need to pay anything unless you want it running
24/7 without sleep/cold-starts.
