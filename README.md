# Ola Interface

A GTA/Sims-style AI workspace that brings your AI assistant to life.

## Features
- 🎮 **GTA-style top-down world** — Ola walks between stations as she works
- 💬 **Real-time WebSocket chat** — streaming responses token by token
- 🧠 **Persistent memory** — loads your context every session, saves new info automatically
- 📎 **File uploads** — drop images (vision AI), PDFs, Word docs, or any text file
- 🎭 **Agent team** — Scholar, Coach, Grind, Stack, Pen each have their own room
- 💰 **Gold plumbob** — Ola has exclusive features the other agents don't

## Stack
- **Backend**: Node.js, Express, WebSockets (`ws`)
- **Frontend**: Vanilla HTML/CSS/JavaScript (no framework)
- **AI**: Anthropic Claude API (streaming)
- **Deployment**: PM2 + Cloudflare Tunnel

## Run Locally
```bash
npm install
npm start
# Open http://localhost:3000
```

## Built by
Emmanuel Odusanya — [github.com/MidnightOwl-89](https://github.com/MidnightOwl-89)
