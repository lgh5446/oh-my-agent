---
name: oma-team
description: >
  Reliable 3-vendor (Claude/Codex/Antigravity) subagent round-trip on Windows. Supports
  3-vendor, round-trip, subagent, parallel dispatch, tiki-taka, team, 팀, 왕복.
---

# 3-Vendor Subagent Team Specialist

Orchestrates reliable parallel dispatch and round-trip execution across Claude, Codex, and Antigravity on Windows workspaces with strict verification of result files.

## Scheduling

### Goal
Coordinate 3-vendor subagents in parallel or sequential pipeline (tiki-taka) on Windows, validating each execution via a file-based contract.

### Intent signature
- User requests multi-model execution, 3-vendor round-trip, or parallel agent dispatch.
- User mentions team coordination, tiki-taka, subagent collaboration, or Windows sandbox errors.
- User invokes `/team` or refers to `.agents/skills/oma-team/`.

### When to use
- Running heterogeneous workflows split across Claude, Codex, and Antigravity.
- Dispatching independent subtasks in parallel to minimize overall wall-clock time.
- Standardizing agent output contracts via absolute result file verification.

### When NOT to use
- Single-vendor tasks that do not benefit from parallel or cross-model hand-offs.
- Non-Windows environments where native platform wrappers are fully available without PTY hacks.
- Simple requirements gathering or documentation work that has no executable tasks.

### Expected inputs
- Workspace absolute path.
- Session ID or context identifier.
- Tasks descriptions and target result file paths.
- For parallel mode: a jobs file in `vendor|role|result-file|task` format.

### Expected outputs
- Verified result files (e.g. at `<workspace>/.serena/memories/result-<role>-<session>.md`) containing `## Status:` metadata.
- Execution exit codes (0 for success, non-zero for failures).

### Dependencies
- Bash environment (Git Bash, WSL, or Cygwin on Windows).
- `oma` CLI tool with configured vendors.
- Codex CLI configured.
- Antigravity / Gemini CLI.

### Control-flow features
- Branching by vendor types (direct execution vs. `oma agent:spawn` wrapping).
- Parallel job execution with aggregate job synchronization via `wait` and exit code analysis.

## Structural Flow

### Entry
1. Identify target tasks and map them to suitable model vendors (Claude, Codex, Antigravity).
2. Prepare job definitions or execution parameters.
3. Cleanup any stale result files at the target paths.

### Scenes
1. **PREPARE**: Set up output folders and clean up previous status results.
2. **ACQUIRE**: Parse the parallel jobs file or extract the single task prompt.
3. **DISPATCH**: Launch tasks (synchronously for round-trips, or asynchronously in the background for parallel jobs).
4. **VERIFY**: Read back target result files, grep for `## Status: completed` to verify the execution contract.
5. **FINALIZE**: Print the execution summary matrix and exit.

### Transitions
- For parallel jobs, transition to wait phase immediately after launching all background processes.
- For round-trips, sequentially trigger subsequent agents only after the previous agent writes its completed status.

### Failure and recovery

| Symptom | Root Cause | Fix |
|---------|------------|-----|
| `CreateProcessAsUserW 1312` | Codex elevated sandbox permissions fail on Windows. | Configure `[windows] sandbox = "unelevated"` in `~/.codex/config.toml` AND run codex with `--dangerously-bypass-approvals-and-sandbox`. |
| `agy --print hangs` | Direct Antigravity CLI print lacks PTY in headless shell. | Spawn via `oma agent:spawn -m antigravity` to wrap with `node-pty`. |
| HTTP `401` Authentication Error | Expired Codex login session or token. | Run `codex login` in terminal to refresh access. |

### Exit
- Exit 0: All dispatched agents succeeded and wrote verified result files.
- Exit 1: One or more agents failed to run or did not write the required status line.
- Exit 2: Command usage error or unknown vendor configuration.

## Logical Operations

### Actions
| Action | Primitive | Description |
|--------|-----------|-------------|
| Prepare | `WRITE` | Delete old result files to avoid false positives. |
| Execute | `SPAWN` | Launch vendor CLI tool (Codex direct, Claude/Gemini via `oma agent:spawn`). |
| Sync | `WAIT` | Block execution until all background jobs complete. |
| Contract | `VALIDATE` | Verify result file exists and contains `## Status: completed`. |

### Tools and instruments
- `bash .agents/skills/oma-team/scripts/oma-team-roundtrip.sh`
- `bash .agents/skills/oma-team/scripts/oma-team-parallel.sh`
- `oma agent:spawn` CLI tool.

### Canonical command path
```bash
# 1. Run a single subagent roundtrip
bash .agents/skills/oma-team/scripts/oma-team-roundtrip.sh \
  antigravity architecture "C:/workspace" "session-123" \
  "C:/workspace/.serena/memories/result-architecture.md" \
  "Design the monorepo folder structure"

# 2. Run parallel jobs file
bash .agents/skills/oma-team/scripts/oma-team-parallel.sh \
  "C:/workspace/jobs.txt"
```

### Resource scope
| Scope | Target |
|-------|--------|
| `LOCAL_FS` | Workspace directory, `.serena/memories/` results, jobs config files. |
| `PROCESS` | Active subagent processes (`codex.exe`, `node.exe` wrapping `agy`/`claude`). |
| `MEMORY` | Parallel tasks status logs. |

### Preconditions
- Windows target workspace contains `.agents/` configured environment.
- All three CLI environments (Claude, Codex, Antigravity) are authenticated and runnable.
- For Codex, elevated sandbox bypasses are configured.

### Effects and side effects
- Spawns concurrent processes, causing temporary CPU utilization spikes.
- Creates files in `.serena/memories/` representing task completions.
- Appends log lines to standard output/error.

## References
- Round-trip script: `scripts/oma-team-roundtrip.sh`
- Parallel script: `scripts/oma-team-parallel.sh`
- Codex Configuration: `~/.codex/config.toml`
- OMA Configuration: `.agents/oma-config.yaml`
