# Orichalc Logos

An author's workspace: a book, its chapters, a world bible and a pipeline of AI
agents (plan → prose → bible update → critique → revision). Data lives on your
device; the manuscript leaves it only for the model provider you choose, and only
on the "API" channel. No accounts, no cloud sync, no analytics. **The interface is
in Russian**; there is no English locale.

This is a short English summary. The full, authoritative README is in Russian:
[`README.md`](README.md).

## Why

- **A pipeline, not a chat.** Stages run in book order; each has its own agent,
  prompt and channel (API, an external chat, or your own writing).
- **The bible is the memory.** Characters, places, items and plot lines are passed
  to the model with provenance ("chapter accounted for"), instead of the last
  twenty messages.
- **Data stays on your device.** The book is stored in the browser (IndexedDB with
  a `localStorage` fallback), API keys stay local, and backups are files you
  download yourself.

## How to run

There is no hosted demo. Three honest ways:

| Way | How |
|---|---|
| **Native shell** | `pnpm run desktop:start` — Electron window over the local server; installers `.exe`/`.dmg`/`AppImage`/`.deb` via `pnpm run desktop:dist` (see [`docs/DESKTOP.md`](docs/DESKTOP.md)) |
| **Your own web build** | `orichalc-logos-<version>-web.zip` from Releases → unpack onto any static host. No `/api` proxy is needed: provider calls go from the browser on your own key. A PWA can be installed from the same build ("Settings → About → Install app") |
| **From source** | `pnpm install` → `pnpm run dev` (port 32103) → `pnpm run build`; run the built copy with `launcher/orichalc.cmd` (Windows) or `launcher/orichalc.sh`; background service via `launcher/install.cmd` / `.sh` |

Node 22.12+ (LTS 22/24/26) and pnpm 10 are required; the version is pinned in
`package.json → packageManager`, and `pnpm-lock.yaml` makes installs reproducible
(`pnpm install --frozen-lockfile`).

## Privacy in one paragraph

The manuscript is stored on your device and is not sent anywhere on its own. On
the "API" channel the text you send goes to the provider you select. The app makes
one automatic network request — a daily update check against GitHub — which you can
turn off; it sends no version, device or book identifiers. There is no telemetry.

## Who it is not for

- **You need your own API key** (OpenRouter, OpenCode Go, OpenAI, Anthropic, Google, or a local
  model). Without the API channel only the external chat and manual writing work.
- **There is no cloud or sync.** One book lives in one browser or on one device;
  you move it with a backup file, not an account.
- **The interface is Russian only.**

## Checks and licence

`pnpm run verify` runs types, ESLint, nine guards and unit tests; `pnpm run build`
is the production build. Tests — [`docs/TESTING.md`](docs/TESTING.md).

Commands: `pnpm install --frozen-lockfile` (install), `pnpm run dev` (dev server,
port 32103), `pnpm run build`, `pnpm run verify`, `pnpm run test:e2e` (Playwright),
`pnpm run serve` (run the built copy), `pnpm run launcher:check` (launcher
environment), `pnpm run report:health` (repository diagnostics).
Apache-2.0 ([`LICENSE`](LICENSE), [`NOTICE`](NOTICE)); the name and the glyph are
not covered by the code licence — [`TRADEMARK.md`](TRADEMARK.md). Architecture —
[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).
