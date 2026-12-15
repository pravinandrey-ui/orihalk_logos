# Orichalc Logos

An author's workspace with intelligent assistants: a book, its chapters, a world
bible, version history and — optionally — a pipeline of AI agents. **The author
stays in charge.** By default a new project starts in the "I write myself" mode,
continuous generation is off and never starts on its own, and you can write a
whole book without a single model call.

> **A good book starts with the author.**
> AI is a tool, not a person. It can be wrong, repeat itself, invent facts and
> lose the thread. The more precise your premise, characters, constraints and
> source material, the more useful the result. In generation a simple rule
> applies: "garbage in, garbage out".

Data lives on your device; the manuscript leaves it only for the model provider
you choose, and only on the "API" channel (or after an explicit action of yours).
No accounts, no cloud sync, no analytics. **The interface is in Russian**; there
is no English locale.

This is a short English summary. The full, authoritative documentation is in
Russian: [`README.md`](README.md), [`docs/USER_GUIDE.md`](docs/USER_GUIDE.md) and
[`docs/QUICK_START.md`](docs/QUICK_START.md).

## Why

- **A workspace, not a chat.** Chapters, plan, bible, notes, versions and rollback
  live next to the text. Assistants — plan, prose, critique, revision, line edit,
  continuity, beta feedback and "World" — are opt-in.
- **Three working modes.** **"I write myself"** (recommended): AI advises and
  checks on request; the text and decisions are yours. **"Help me"**: AI develops
  a plan, checks the manuscript and proposes fixes. **"AI writes"**: AI drafts
  from your materials. The app never silently changes an existing project's mode.
- **The bible is the memory.** Characters, places, items, plot lines and terms
  are passed to the model with provenance ("chapter accounted for"), instead of
  the last twenty messages.
- **Data stays on your device.** The book is stored in the browser/app storage
  (IndexedDB with a `localStorage` fallback), API keys stay local, and backups
  are files you download yourself. API keys are never exported.

## Modes and pipelines

| Mode | Starting stages |
|---|---|
| **I write myself** (recommended) | "World" only: the bible updates from your text |
| **Help me** | plan, critique, revision, world |
| **AI writes** | plan, prose, critique, revision, world |

Built-in pipeline presets: **Full**, **Draft**, **Extended**, **Authoring**,
**Manuscript review**, **World check**, **Mixed channel**, **External chat**, and
two collection presets — **Full story**, **Draft story**. Built-in presets are
read-only; edit via a copy. Old "Lean 20/80" and "Premium" ids are archived
aliases kept for existing books; user copies are preserved.

**Continuous generation** is an explicit tool, off by default. It does not start
after opening a book, restarting or updating the app, never creates chapters past
the book target, resumes from the first unfinished stage, and stops with "Stop".
It is disabled in contours without a prose stage ("I write myself", "Manuscript
review").

## How to run

There is no hosted demo. Three honest ways:

| Way | How |
|---|---|
| **Native shell** | `pnpm run desktop:start` — Electron window over the local server; installers `.exe`/`.dmg`/`AppImage`/`.deb` via `pnpm run desktop:dist` (see [`docs/DESKTOP.md`](docs/DESKTOP.md)) |
| **Your own web build** | `orichalc-logos-<version>-web.zip` from Releases → unpack onto any static host. No `/api` proxy is needed: provider calls go from the browser on your own key. A PWA can be installed from the same build ("Settings → About → Install app") |
| **From source** | `pnpm install` → `pnpm run dev` (port 32103) → `pnpm run build`; run the built copy with `launcher/orichalc.cmd` (Windows) or `launcher/orichalc.sh`; background service via `launcher/install.cmd` / `.sh` |

Node 22.12+ (LTS 22/24/26) and pnpm 10 are required; the version is pinned in
`package.json → packageManager`, and `pnpm-lock.yaml` makes installs reproducible
(`pnpm install --frozen-lockfile`). An installed PWA is tied to its origin;
desktop uses `http://127.0.0.1:32103`, so transfer books between browser and
desktop with a backup file.

## Privacy in one paragraph

The manuscript is stored on your device and is not sent anywhere on its own. On
the "API" channel the text you send goes to the provider you select. The app makes
one automatic network request — a daily update check against GitHub — which you can
turn off; it sends no version, device or book identifiers. There is no telemetry.
Local data is not encrypted; keys are never included in backups. Details —
[`docs/PRIVACY.md`](docs/PRIVACY.md) and [`SECURITY.md`](SECURITY.md).

## Who it is not for

- **You need your own API key** (DeepSeek, OpenCode Go, OpenRouter, OpenAI,
  Google Gemini, Anthropic, or a local model) for the API channel. Without a key,
  manual writing and external chat (subject to that service's own limits and
  pricing) still work.
- **There is no cloud or sync.** One book lives in one browser or on one device;
  you move it with a backup file, not an account.
- **The interface is Russian only.**

## Checks and licence

`pnpm run verify` runs types, ESLint, guards and unit tests; `pnpm run build`
is the production build. `pnpm run lint:docs` checks documentation invariants,
`pnpm run lint:repo-links` checks the repository URL, `pnpm run lint:icons`
checks native installer icons. Tests — [`docs/TESTING.md`](docs/TESTING.md).

Commands: `pnpm install --frozen-lockfile` (install), `pnpm run dev` (dev server,
port 32103), `pnpm run build`, `pnpm run verify`, `pnpm run test:e2e` (Playwright),
`pnpm run serve` (run the built copy), `pnpm run launcher:check` (launcher
environment), `pnpm run report:health` (repository diagnostics),
`pnpm run desktop:dist:linux` / `:win` / `:mac` (installers).

Apache-2.0 ([`LICENSE`](LICENSE), [`NOTICE`](NOTICE)); the name and the glyph are
not covered by the code licence — [`TRADEMARK.md`](TRADEMARK.md). Architecture —
[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).
