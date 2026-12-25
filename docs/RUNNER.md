# Running Vulgr on a server

`vulgr runner` runs automations and your bot tasks without the desktop window, so agents keep
working on a server or any SSH host while your laptop sleeps. It uses the same agents, worktrees
and sync server as the app.

```bash
git clone https://github.com/vulgr-labs/vulgr-agent && cd vulgr-agent
npm ci && npm run build:core && npm link   # puts `vulgr` on the PATH
claude login                  # sign in to the agent CLIs you want it to use
gh auth login                 # or export VULGR_GITHUB_TOKEN=...; for GitHub triggers
vulgr runner login            # signs the runner in to the sync server, for bot tasks
vulgr runner                  # reads ~/.vulgr/runner.json
```

`~/.vulgr/runner.json`:

```json
{
  "agent": { "agent": "claude", "model": "sonnet" },
  "projects": { "bh_0123456789abcdef0123456789abcdef": "/srv/repos/app" },
  "automations": [
    {
      "id": "auto-6f1c2a7e-0a3b-4c55-9a1e-2b7d8c9e0f11",
      "name": "Nightly dependency bump",
      "cwd": "/srv/repos/app",
      "prompt": "Update outdated dependencies, run the tests, roll back any that break them.",
      "trigger": { "kind": "daily", "time": "03:00", "weekdaysOnly": false },
      "enabled": true,
      "createdAt": 1
    }
  ]
}
```

- `projects` links bot hooks (the app's Bots page, in the sidebar, shows each hook's URL; the id is
  its last part) to folders on this machine. Only one computer takes a given task, so a hook can
  stay linked in the app too: whichever is running first claims it.
- `automations` are set up here only, not in the app. Triggers: `daily`, `interval` (`"hours": 6`),
  `pull-opened` and `ci-failed`.
- Nobody is there to approve a tool an agent asks for, so the runner declines every such request.
  Give agents the permissions they need in their own CLI settings.
- Each run happens in its own git worktree; the runner logs where. Nothing is pushed.
- Bot tasks come from the sync server, which accepts only tokens from Vulgr's own GitHub App, so
  sign the runner in once with `vulgr runner login`. The sign-in is kept in
  `~/.vulgr/runner-auth.json` and renews itself; GitHub triggers keep using the `gh` token.

To keep it running, a systemd unit:

```ini
[Unit]
Description=Vulgr runner
After=network-online.target

[Service]
User=vulgr
Environment=VULGR_GITHUB_TOKEN=...
ExecStart=/usr/bin/env vulgr runner
Restart=on-failure

[Install]
WantedBy=multi-user.target
```
