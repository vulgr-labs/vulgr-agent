# Telemetry and network use

**Vulgr has no analytics, no tracking and no crash reporting service.** It doesn't count clicks,
features or sessions for us. Error logs stay on your computer (Settings › General ›
Troubleshooting) until you attach them to a bug report yourself.

The app does make the network requests below. Each one says what is sent, when, and how to turn it off.

## Requests the app makes on its own

### Update check (official installers only)

| | |
|---|---|
| **To** | GitHub (`api.github.com`, `github.com/vulgr-labs/vulgr-release`) |
| **When** | At launch and every 4 hours, only in installed official builds (`app.isPackaged`). Never in `npx vulgr`, `npm install -g vulgr` or builds from source. |
| **Sent** | An ordinary HTTPS request for the latest release; GitHub sees your IP address and the app version. No identifier of yours. |
| **Off** | Use the npm or source build. <!-- TODO: add a Settings switch for official builds. --> |

### Profile sync (only after you sign in with GitHub)

| | |
|---|---|
| **To** | Vulgr's sync server (`sync.vulgr.tech`), or the server you set in Settings › General › Sync (`VULGR_SYNC_URL`) |
| **When** | After you sign in with GitHub: a few seconds after sign-in and launch, then every 10 minutes |
| **Sent** | Your GitHub token (so the server can ask GitHub who you are), your display name and profile pictures, your custom themes, and **daily activity counts**: how many commands, agent runs, chats, commits and edits per day. Only the numbers, never their content: no commands, prompts, messages, file names, paths or code. |
| **Off** | Settings › General › Sync: turn sync off. Signing out also stops it. |

## Requests that happen only when you use a feature

| Feature | To | Sent |
|---|---|---|
| **Sign in with GitHub** | `github.com`, `api.github.com` | The OAuth device flow (scope `read:user`), then your public profile is read. Tokens are stored on your computer, encrypted with the OS keychain where available. |
| **Shared team sessions** | The sync server | The session's chat messages, images you attach, participants, and the names of changed files. Your code moves through your own git remote, not through Vulgr. |
| **Agent CLIs** (Claude Code, Codex, Cursor, Antigravity, OpenCode) | The provider each CLI is configured for | Whatever the CLI sends: your prompts, project context and tool output. Vulgr runs the official CLIs; their providers' terms and retention apply. |
| **Custom endpoints** | The OpenAI-compatible URL you configure | Your chat prompts; model discovery lists the endpoint's models. |
| **System 1 compiler** | OpenRouter | The task prompt, target file path, rules and slots, when you run it with an OpenRouter key. |
| **Voice dictation** | OpenAI or Groq (Whisper) | The recorded audio clip and its language, when you stop recording. |
| **GitHub features** (repository status, CI runs, pull requests) | `api.github.com` | Requests for the repository you're working in, with your GitHub token. |
| **Pictures in chat or profiles** | The image's host | Remote images (such as GitHub avatars) load from their own servers. |

## Official builds with Vulgr Team

Official builds include the closed-source Vulgr Team package. On top of the above it:

- checks your license with Vulgr's server shortly after launch and every 6 hours, while you're signed in with GitHub and either profile sync is on (the default) or you hold a license. It sends your GitHub token, a device id, the computer's name and its OS. The device id is a salted SHA-256 hash of the OS machine id, so the id itself never leaves the computer. Turning sync off (or pointing it at your own server) stops these checks unless you hold a license;
- syncs workspace names across your computers, **only after you turn it on** (names and ids only; never code, paths, terminal output or keys);
- sends prompts to Vulgr's AI endpoint only when you choose "Vulgr AI credits".

Community builds (this repository, npm) don't contain any of this.

## Files Vulgr keeps on your computer

`~/.vulgr` and the app's user-data folder: settings, recent projects, chat and run history, usage
totals, project memory, themes, the GitHub sign-in and the error log. Delete them to remove everything.
