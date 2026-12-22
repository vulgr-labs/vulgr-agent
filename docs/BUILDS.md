# Official and community builds

Vulgr is open core. The same source tree makes two kinds of app.

| | Community build | Official build |
|---|---|---|
| Where from | This repository: build from source, or `npx vulgr` / `npm install -g vulgr` | Installers on [vulgr.tech](https://vulgr.tech) and [vulgr-release](https://github.com/vulgr-labs/vulgr-release/releases) |
| Source | Open (this repo) | This repo **plus** the closed-source Vulgr Team package (`@vulgr/team`) |
| Team mode | Full: up to 12 roles, 3 parallel agents | Same |
| Shared team sessions | 10 minutes, 2 people (on Vulgr's sync server) | Same on Free; no time limit and 5 people with Pro; Team plan limits with one |
| Plans, licenses, AI credits | – | Settings › Plan |
| Code signing | Unsigned (your OS warns on first launch) | Signed and notarized (Apple Developer ID; Windows via SignPath) |
| Auto-update | No: update with npm or rebuild | Yes: checks GitHub Releases at launch and every 4 hours |
| Support | GitHub issues | GitHub issues; priority support for Vulgr Team customers |

Both builds send the same data, listed in [TELEMETRY.md](../TELEMETRY.md); the official build
adds the license check described there.

## How the split works

- **Entitlements** (`src/engine/entitlements.ts`) hold the app's limits, in open code. Team mode is
  full size there; paid limits are enforced by the sync server.
- **Plugin seam** (`src/plugins/teamFeatures.ts`): at startup, `electron/teamFeatures.ts` loads
  `dist/packages/team/src/main.js` if the build contains it. If it's absent or fails, the app runs as
  the community build. The package can raise entitlements and register its own `team:*` IPC channels,
  nothing more.
- **Renderer**: `@vulgr/team-ui` resolves to the package's UI in official builds and to
  `ui/src/teamFeatures/stub.tsx` (a one-line "available in Vulgr Team" note) otherwise.
- **Shared session limits** are enforced by the sync server, not the app.

The app holds nothing back, so a fork has nothing to unlock. Pro and Vulgr Team pay for Vulgr's
servers and official builds.

## CI

`ci.yml` runs type-check, build, tests and a smoke run on macOS, Windows and Linux, on GitHub-hosted
runners. Official installers are built separately and published to
[vulgr-release](https://github.com/vulgr-labs/vulgr-release/releases).
