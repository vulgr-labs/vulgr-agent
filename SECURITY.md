# Security Policy

## Reporting a vulnerability

Please **don't** open a public issue for security problems.

Report them privately through GitHub:
[**Report a vulnerability**](https://github.com/vulgr-labs/vulgr-agent/security/advisories/new).

Include what you found, how to reproduce it, and the version (Settings › About, or `package.json`).
We aim to acknowledge reports within 3 working days and to keep you updated until a fix ships.
Please give us reasonable time to fix the issue before disclosing it.

<!-- TODO(founders): enable "Private vulnerability reporting" in the public repo's Settings › Security. -->

## Supported versions

Security fixes go into the latest release. Older versions don't get backports.

## Scope

In scope: the Vulgr desktop app in this repository, including how it runs agent CLIs, stores tokens,
applies tool approvals and handles files and git.

Out of scope: the agent CLIs themselves (Claude Code, Codex, Cursor, Antigravity, OpenCode) and
their providers; report those to their vendors.
