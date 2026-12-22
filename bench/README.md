# vulgr-bench

Measures what a developer gains by running Claude Code or AGY **inside Vulgr** instead of on their own. The model stays the same in every comparison; only the tool around it changes.

- **Tasks:** a fixed, seeded random subset of [SWE-bench Verified](https://www.swebench.com) (`tasks.json`).
- **Scoring:** the official SWE-bench evaluation harness, run on Modal. The patches are scored by SWE-bench's hidden tests, not by us. (`sb-cli` would do the same, but its key service has been failing with HTTP 500 since August 2026.)
- **Cost:** tokens as each CLI reports them, weighted by how much each kind weighs against a quota (output 5, input 1, cache write 1.25, cache read 0.1).
- **Runs on subscriptions:** API key variables are cleared, runs are sequential, and a run cut off by a usage limit is retried on the next `run`.

## Arms

| Arm | What runs |
| --- | --- |
| `claude` | Claude Code alone (`claude -p`) |
| `vulgr-claude` | Vulgr chat, Solo, with Claude Code |
| `agy` | AGY alone (`agy -p`) |
| `vulgr-agy` | Vulgr chat, Solo, with AGY |
| `vulgr-team` | Vulgr chat, Team, with Claude Code as lead and reviewer and AGY as developer |

Every arm gets the same prompt, the same model and effort, and the same tool access. Compare an arm only with its own agent (`claude` ↔ `vulgr-claude`, `agy` ↔ `vulgr-agy`); token counts of different CLIs are not comparable.

## Usage

Requires a build (`npm run build:core`), Node 22.6+ (runs the TypeScript directly), and Claude Code / AGY signed in with a subscription.

```bash
# Pick the tasks and clone their repositories (once)
node bench/vulgr-bench.ts prepare --count 30 --seed 42

# Try the pipeline without spending quota
node bench/vulgr-bench.ts run --name dry --dry --limit 1

# Real run; run it again after a usage limit, finished runs are skipped
node bench/vulgr-bench.ts run --name pilot --limit 3 \
  [--arms claude,vulgr-claude] [--claude-model opus] [--agy-model <id>] [--effort high] [--timeout-min 40]

# Score each arm with the official harness on Modal (see "Scoring setup" below)
PYTHONUTF8=1 python -m swebench.harness.run_evaluation --modal true \
  --dataset_name SWE-bench/SWE-bench_Verified \
  --predictions_path bench/results/pilot/preds/claude.json --run_id pilot-claude
# It writes vulgr-bench__claude.pilot-claude.json, which lists resolved_ids

# Table: resolved rate, minutes, weighted tokens per run and per resolved task
node bench/vulgr-bench.ts report --name pilot --eval claude=vulgr-bench__claude.pilot-claude.json ...
```

`bench/results/<name>/` keeps everything needed to check a result: `runs.jsonl` (one line per run, with tokens per agent and the context metrics for each Team call), `patches/`, `preds/` (mini-swe-agent format) and `report.md`.

## Scoring setup

```bash
pip install "swebench[modal]==5.0.2" "modal>=1.6"
python bench/patch_swebench_modal.py   # fixes swebench 5.0.2's Modal path, see the script
python -m modal setup                  # free Modal account
```

swebench 5.0.2 ships a Modal runner that cannot work as released (it reads fields `TestSpec` no longer has, uses a filesystem API Modal has switched off, and returns paths Windows cannot rebuild). `patch_swebench_modal.py` fixes the installed copy; the tests and grading are untouched. Check it on a known answer first: `--predictions_path gold --instance_ids psf__requests-6028` must report 1 resolved. On Windows set `PYTHONUTF8=1`, or Modal's output crashes the console.

## Limits of this setup

Agents work on the host. Team Mode runs the detected project test command and keeps patches that fail this check out of the original checkout. For Python projects, provision the task's dependencies on the host before comparing Team success rates. The SWE-bench evaluator still scores the exported patch separately.
