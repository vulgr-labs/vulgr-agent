# Contributing to Vulgr

Thanks for helping. Bug reports, fixes, translations and features are all welcome.

## Before you start

- **Small fixes** (typos, clear bugs): open a pull request directly.
- **Larger changes** (new features, refactors, new dependencies): open an issue first so we can agree on the approach before you spend time on it.
- **Security issues**: don't open a public issue. See [SECURITY.md](SECURITY.md).

## Contributor License Agreement (CLA)

Every contribution needs a signed CLA, once per contributor. On your first pull request, the
[CLA Assistant](https://cla-assistant.io/) bot posts a link; sign it with your GitHub account and the
check turns green. We can't merge a pull request until the check passes.

Why: Vulgr is open core. The CLA lets the maintainers ship your contribution in both the open-source
app and the official builds, and change the project's license later if needed, while you keep
the copyright to your work.

<!-- TODO(founders): create the CLA text (e.g. a gist), connect the repo at cla-assistant.io, then remove this comment. -->

## Development setup

```bash
git clone https://github.com/vulgr-labs/vulgr-agent.git
cd vulgr-agent
npm install
npm run build
npm run dev:app
```

You need Node.js 22.12 or newer (22 LTS recommended) and the build tools for `node-pty` (see the README).

## Before you open a pull request

```bash
npm run type-check
npm run build
npm test
npm run smoke      # starts the real app once
```

All four must pass. CI runs them on macOS, Windows and Linux.

- Keep pull requests focused on one change, with a clear title (`fix(chat): …`, `feat(orchestra): …`).
- Add or update tests in `src/tests/` for engine changes.
- Interface text goes in `ui/src/i18n/messages/` in both English and Turkish; the type-check fails if one is missing.
- Don't add heavy dependencies without discussing them in an issue first.

## Free and paid features

This repository is the free, open-source Vulgr, and nothing in the app is held back. Pro and Vulgr
Team pay for Vulgr's server (shared sessions, sync, team plans); their code is a separate
closed-source package that plugs in through `src/plugins/teamFeatures.ts`.

## Code of Conduct

By taking part you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).
