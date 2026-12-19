# Osadnicy z Catanu — `wyslucha.com/catan/`

Standalone browser implementation of **Settlers of Catan** against AI opponents (`easy`, `medium`, `hard`), served at **`https://wyslucha.com/catan/`** via a uniform Cloudflare Worker + Static Assets deployment.

## Features

- Full standard rules: 19-hex board (balanced without adjacent 6/8 or classic layout), 9 coastal harbors (`3:1` and `2:1`), snake-draft setup with Round 2 starting resources, dice production with bank-shortage rule, robber & 7-discard, building roads/settlements/cities, distance rule, exact Longest Road DFS (broken by opponent settlements), Largest Army, all 5 Development Cards (`Knight`, `Victory Point`, `Road Building`, `Year of Plenty`, `Monopoly`), bank/port trading, and player-to-player trading with AI evaluation & offers.
- Three AI difficulty tiers (`easy`, `medium`, `hard`) for 3- or 4-player games.
- Pure SVG tabletop board, floating resource popups, optional Web Audio cues, Polish (default) & English interface, responsive desktop/mobile layout, and zero-`unsafe-inline` strict CSP.

## Architecture

- **`worker/index.js`**: Cloudflare Worker enforcing strict security headers (`script-src 'self'`, `style-src 'self'`), exact `/catan` prefix boundary on `wyslucha.com`, canonical `/catan` → `/catan/` redirect, path-traversal guard, `*.workers.dev` blocking, and strict static asset allowlist.
- **`public/`**: Zero-dependency ES modules (`constants.js`, `board.js`, `engine.js`, `ai.js`, `renderer.js`, `audio.js`, `main.js`) with relative `./` paths.
- **`test/catan.test.js` & `worker/index.test.js`**: Node built-in test suite covering topology, rules edge cases, full AI-vs-AI simulations, and Worker security/routing.

## Local Development

```bash
npm install
npm test
npm run dev
```

## One-Time Cloudflare Workers Builds Setup

1. Open **Cloudflare Dashboard → Workers & Pages → Create → Import a repository**.
2. Select **`mattino789/catan`**.
3. Configure:
   - **Production branch:** `main`
   - **Build command:** `npm test`
   - **Deploy command:** `npx wrangler deploy`
4. Deploy — Cloudflare automatically mounts the Worker on `wyslucha.com/catan*` (taking precedence over `wyslucha.com/*`).
