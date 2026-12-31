<p align="center">
  <img src="ui/public/logo.png" alt="Vulgr" width="96" height="96" />
</p>

<h1 align="center">Vulgr</h1>

<p align="center">
  <strong>AI agents that check each other's code.</strong><br />
  A desktop app that runs Claude Code, Codex, Cursor, Antigravity and OpenCode side by side: one agent writes, another reviews, your tests referee.
</p>

<p align="center">
  <a href="https://vulgr.tech">vulgr.tech</a> ·
  <a href="https://github.com/vulgr-labs/vulgr-agent/issues">Issues</a> ·
  <a href="CONTRIBUTING.md">Contributing</a> ·
  <a href="TELEMETRY.md">Telemetry</a>
</p>

<!-- TODO(founders): replace with a short demo GIF (writer + reviewer finishing a task). -->
<p align="center">
  <img src="docs/screenshots/01-workspace.png" alt="Vulgr: two terminals side by side, git status on the left and npm test on the right, with terminals named after their commands in the sidebar" />
</p>

## Install

```bash
npx vulgr@beta
```

That's it: npm downloads Vulgr and starts it. Run the same command to launch it again, or install it globally with `npm install -g vulgr@beta` and start it with `vulgr`.

Prefer an installer? Signed builds for macOS, Windows and Linux are on [vulgr.tech](https://vulgr.tech) and [Releases](https://github.com/vulgr-labs/vulgr-release/releases). They update themselves; see [how official and community builds differ](docs/BUILDS.md).

You need the agent CLIs you want to use, installed and signed in with your own subscription or key.

## Supported CLIs

| CLI | Used for |
|---|---|
| [Claude Code](https://docs.anthropic.com/en/docs/claude-code) | chat, team mode, Duo Loop, Orchestrator |
| [Codex CLI](https://developers.openai.com/codex) | chat, team mode, Duo Loop, Orchestrator |
| [Cursor CLI](https://cursor.com/cli) | chat, team mode, Orchestrator |
| [Antigravity (AGY)](https://antigravity.google) / Gemini CLI | chat, team mode, Duo Loop, Orchestrator |
| [OpenCode](https://opencode.ai) | chat, team mode |
| Any OpenAI-compatible endpoint | chat |

Vulgr drives the official CLIs: it never sees your API keys or logins, and your usage stays on your own plans. The usage-limit display shows how much of each plan is left.

## Free, Pro and Vulgr Team

The app is free and open source, with nothing held back on your computer. What costs money is Vulgr's server: shared sessions, sync and team plans.

| | Free (this repo) | Pro | Vulgr Team |
|---|:---:|:---:|:---:|
| Multi-agent chat, Duo Loop, Orchestrator | ✓ | ✓ | ✓ |
| Team mode: roles, parallel agents, local test referee | ✓ | ✓ | ✓ |
| Terminals, file editor, diff review, commit / PR | ✓ | ✓ | ✓ |
| Usage-limit display, local run history | ✓ | ✓ | ✓ |
| Shared sessions (on Vulgr's server) | 10 minutes, 2 people | no time limit, 5 people | team plan seats |
| Workspace sync across computers | – | ✓ | ✓ |
| Seats, shared session history, host agent minutes | – | – | ✓ |

Pro is $15 a month or $150 a year. Session limits are enforced by Vulgr's sync server. Plans and licenses live in a separate, closed-source package that official builds include.

## Features

- **Real terminals**: xterm.js + node-pty, so agent TUIs, colors and prompts work as in your normal terminal. Split panes, each with its own command box.
- **Multi-agent chat**: talk to one agent, or tag several (`@claude @codex`) and let them work it out.
- **Team mode**: a lead plans, a writer codes, a reviewer checks every task, and your project's tests referee before anything lands.
- **Duo Loop**: two panes side by side. The checker writes tests from your goal, the writer codes until they pass.
- **Orchestrator**: a planner splits a big goal into tasks, agents do them in their own git worktrees, the parts are merged and tested together, and a reviewer checks the whole change.
- **Review and ship**: file editor, diff review, commit, push and pull requests without leaving the app.
- **Sessions**: tabs name themselves after the work done in them, group, and come back on the next launch.
- **Work from GitHub and Linear**: hand an issue, a failing CI run, or a pull request's review comments to an agent working in its own worktree.
- **Bots**: teammates that split what you ask into tasks for agents, each in its own worktree. They keep notes on what you tell them, start routines on a schedule while the app is open, and take failing checks and review comments on their pull requests back to the agent.
- **Bots from outside**: ask Vulgr with `@vulgr` on GitHub or Linear, or `/vulgr` in Slack; the agent runs on your computer (Pro).
- **iOS and Android beside the chat**: run a simulator and an emulator (or a phone on a cable) next to the conversation, use them with the mouse and keyboard, and add what is on the screen to your message. iOS needs a Mac with Xcode, and [AXe](https://github.com/cameroncooke/AXe) for taps; Android needs Android Studio's SDK.
- **Practice**: while an agent works, solve a short problem in your project's language, or answer questions about its architecture that an agent writes from your code. What you miss comes back sooner.
- **Phone**: answer agents' approvals, follow runs and send tasks from your phone (Pro).
- **Runner**: `vulgr runner` does bot tasks on a server or SSH host, without the window, and automations: prompts that run daily, every few hours, when a pull request opens or when CI fails ([docs/RUNNER.md](docs/RUNNER.md)).

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/03-changes.png" alt="Changes view: changed files on the left, a line-by-line diff on the right" /></td>
    <td width="50%"><img src="docs/screenshots/04-files.png" alt="Files view: the project tree and an open source file" /></td>
  </tr>
  <tr>
    <td align="center">Review the diff, then commit and push</td>
    <td align="center">Browse and edit the project's files</td>
  </tr>
</table>

<p align="center">
  <img src="docs/screenshots/07-command.png" alt="A pane's command box, showing the working directory, the branch and the changed lines" width="592" /><br />
  Each pane has its own command box, with its working directory, branch and changes.
</p>

## Build from source

Requirements: Node.js 22.12 or newer (22 LTS recommended), and build tools for `node-pty` (Xcode Command Line Tools on macOS, "Desktop development with C++" on Windows, `build-essential` and Python 3 on Linux).

```bash
git clone https://github.com/vulgr-labs/vulgr-agent.git
cd vulgr-agent
npm install
npm run build      # main process + UI into dist/
npm run dev:app    # UI dev server + the app, with hot reload
```

| Command | What it does |
|---|---|
| `npm run dev:app` | Vite dev server + Electron |
| `npm run build` | Type-check and build everything into `dist/` |
| `npm run type-check` | Type-check the main process and the UI |
| `npm test` | Run the tests (after `npm run build`) |
| `npm run smoke` | Build and start the real app once, failing on any load error |
| `npm run dist:mac` / `dist:win` / `dist:linux` | Package an unsigned DMG / installer / AppImage under `release/` |

Optional settings (dictation, your own GitHub OAuth app, another sync server) are in [`.env.example`](.env.example).

Project layout:

- `electron/`: main process (windows, terminals, GitHub sign-in, IPC, the Vulgr Team loader)
- `src/`: engine (agent adapters, team mode, Duo Loop, Orchestrator, git helpers, entitlements, tests)
- `ui/`: React interface; translations in `ui/src/i18n/`

## Contributing

Issues and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first. Contributions need a one-time CLA signature, which a bot asks for on your first pull request. Please follow the [Code of Conduct](CODE_OF_CONDUCT.md), and report security issues privately as described in [SECURITY.md](SECURITY.md).

## Privacy

Vulgr runs on your machine. It sends nothing to Vulgr unless you sign in with GitHub, and it has no analytics. [TELEMETRY.md](TELEMETRY.md) lists every network request the app makes and how to turn each one off.

## License

Vulgr is licensed under the [GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0-only). Versions already published under the MIT License (for example `vulgr@0.1.0-beta` on npm and earlier release builds) stay available under MIT. Third-party components keep their own licenses: see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and [LICENSES/](LICENSES/).

Free code signing on Windows is provided by [SignPath.io](https://signpath.io/), certificate by [SignPath Foundation](https://signpath.org/).
