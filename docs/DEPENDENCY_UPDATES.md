# Dependency refresh (2026-12-25)

npm is the primary package manager: CI uses `npm ci`, and contributor instructions
use npm. Both committed lockfiles are refreshed; the pnpm lockfile is imported
from npm so the secondary package manager stays aligned.

## Updated direct dependencies

Versions below compare the previous npm lockfile with the new manifest minimums.
Unlisted direct dependencies were already current according to the npm registry.

| Package | Previous locked version | Updated minimum |
| --- | --- | --- |
| `@base-ui/react` | 1.8.0 | 1.10.0 |
| `@clack/prompts` | 0.8.2 | 1.9.0 |
| `@codemirror/commands` | 6.11.1 | 6.11.2 |
| `@codemirror/view` | 6.43.15 | 6.44.5 |
| `@fontsource-variable/fira-code` | 5.3.0 | 6.0.0 |
| `@fontsource-variable/geist` | 5.3.0 | 6.0.0 |
| `@fontsource-variable/geist-mono` | 5.3.0 | 6.0.0 |
| `@fontsource-variable/jetbrains-mono` | 5.3.0 | 6.0.0 |
| `cn` | 0.4.0 | 0.5.2 |
| `commander` | 13.1.0 | 15.1.0 |
| `dotenv` | 18.0.5 | 18.0.10 |
| `electron-updater` | 6.8.9 | 6.8.11 |
| `motion` | 12.43.0 | 15.0.3 |
| `openai` | 7.28.0 | 7.82.1 |
| `shadcn` | 4.21.1 | 4.24.1 |
| `tw-animate-css` | 1.4.0 | 1.5.0 |
| `zod` | 4.6.5 | 4.6.7 |
| `@tailwindcss/postcss` | 4.3.3 | 4.3.5 |
| `@tailwindcss/vite` | 4.3.3 | 4.3.5 |
| `@types/node` | 22.20.3 | 22.20.8 |
| `@types/react` | 19.3.0 | 19.3.4 |
| `@vitejs/plugin-react` | 4.7.0 | 6.4.0 |
| `autoprefixer` | 10.6.1 | 10.7.1 |
| `concurrently` | 9.2.4 | 10.1.0 |
| `electron-builder` | 26.15.3 | 26.18.0 |
| `lucide-react` | 0.477.0 | 1.96.0 |
| `postcss` | 8.5.28 | 8.5.35 |
| `react` | 19.3.0 | 19.3.1 |
| `react-dom` | 19.3.0 | 19.3.1 |
| `tailwind-merge` | 3.7.0 | 3.7.3 |
| `tailwindcss` | 4.3.3 | 4.3.5 |
| `typescript` | 5.9.3 | 7.1.2 |
| `vite` | 6.4.3 | 8.4.6 |
| `wait-on` | 8.0.5 | 9.5.1 |
| `electron` | 44.5.1 | 45.8.2 |

## Runtime and compatibility

- Minimum Node.js is now 22.12.0, required by Commander 15 and Vite 8. CI remains
  on Node.js 22; development setup documentation reflects the new minimum.
- `@types/node` stays on the latest 22.x release (22.20.8), matching CI and the
  supported development runtime. The registry's 26.x types expose APIs absent
  from Node.js 22, so that major is intentionally deferred.
- Lucide 1 no longer exports `Github`; the GitHub connection button now uses
  the supported `GitBranch` icon. Labels and authentication behavior stay intact.
- The npm lockfile was regenerated to resolve the old Vite/Babel peer graph
  without `--force` or `--legacy-peer-deps`.

## Validation

Validated on macOS arm64 with Node.js 22.21.0 and npm 10.9.4:

- `npm install` and clean `npm ci`: passed, without peer-resolution bypass flags.
- `npm ls --depth=0`: passed, with all direct packages present and compatible.
- `npm run type-check`: passed for core/Electron and renderer.
- `npm run build`: passed with Vite 8/Rolldown. The existing 500 kB chunk-size
  warning remains nonfatal; no chunking refactor is included.
- `npm test`: 277 passed, zero failed or skipped. The restricted sandbox first
  blocked two loopback HTTP tests and four Git worktree tests. Running the same
  command with local networking/Git metadata access passed all tests.
- `pnpm import` (pnpm 12.30.1), then `pnpm install --lockfile-only
  --frozen-lockfile --ignore-scripts`: passed. npm remains the install path tested
  with actual dependencies and native scripts; pnpm validation checks its lockfile.
- `npm outdated --json`: only the intentionally deferred `@types/node` major
  remains; all other direct packages resolve to their current stable versions.
- No lint script or lint CI step exists in this repository.
- `npm run smoke` rebuilt successfully, then the new Electron binary waited on
  macOS Keychain before creating its window. After stopping that throwaway run,
  `node_modules/.bin/electron dist/electron/main.js --smoke --use-mock-keychain`
  passed with `[smoke] OK`: React rendered, lazy windows/languages loaded, and a
  real terminal spawned. The flag applies only to this temporary smoke profile.
  Electron's existing synchronous `safeStorage.isEncryptionAvailable` usage
  emits a nonfatal deprecation warning; async API migration is deferred because
  it spans credential persistence and is not needed for this dependency refresh.

## Remaining audit findings

`npm audit` reports nine affected packages (eight moderate, one high), including
propagated findings in the latest Electron builder/updater releases. The same
vulnerable dependency lines were present in the previous npm lockfile:

- `app-builder-lib@26.18.0` and `electron-updater@6.8.11` constrain `semver` to
  `~7.7.3`, excluding the patched 7.8.6 release.
- `app-builder-lib` uses `minimatch@^10.2.5` and `@electron/universal` uses
  `minimatch@^9.0.3`; patched releases require 11.0.8 or newer.
- `app-builder-lib` and its `node-gyp` dependency constrain `tar` to 7.x;
  the reported high-severity advisories require 8.0.2 or newer.

These transitive migrations are deferred because they exceed upstream dependency
constraints and require separate packaging/API compatibility validation across
macOS, Windows and Linux. No forced overrides or audit-suggested downgrades are
included. Cross-platform CI and installer packaging were not run remotely.

