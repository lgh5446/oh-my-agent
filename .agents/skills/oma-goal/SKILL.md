---
name: oma-goal
description: >
  Durable goal ledger for OMA. Maintains a repo-native goal ledger (목표 장부) under
  .agents/goals/ with goals.json, ledger.jsonl, brief.md, and evidence. Use for goal
  ledger, checkpoint, evidence, durable goals, 목표 추적 (goal tracking), per-goal
  verification, 단계별 완료 검증 (step-by-step completion verification), and recording
  goal state plus evidence before and after orchestrate / work / ultrawork / ralph runs.
---

# Goal Ledger - Durable Goal Tracking Specialist

Maintain durable, repo-native goal state and an evidence-backed audit ledger so that
multi-step orchestration survives session loss and every completion is provable.

## Scheduling

### Goal
Track a set of goals as durable state (`.agents/goals/goals.json`) plus an append-only
event ledger (`.agents/goals/ledger.jsonl`), gate completion on recorded evidence, and
produce a recap so that "what is done, by whom, with what proof" never gets lost.

### Intent signature
- User asks for a goal ledger, 목표 장부, goal checkpoint, 체크포인트, evidence, 증거 남겨, durable goals.
- User mentions `goals.json`, `ledger.jsonl`, per-goal verification (목표별 검증), or completion-criteria tracking (완료 기준 추적).
- User wants goal state and evidence recorded before/after `orchestrate`, `work`, `ultrawork`, or `ralph`.

### When to use
- Decomposing a brief into tracked goals (G001, G002, ...) with status and evidence
- Recording active / complete / failed / blocked checkpoints with evidence and artifact references
- Verifying that every completed goal carries evidence before declaring a milestone done
- Generating a goal recap (counts, completed, failed/blocked, recent events, next actions)
- Persisting goal state across sessions and across orchestration subagents

### When NOT to use
- Only a plan or requirements breakdown is needed (no durable ledger) -> use `oma-pm` / `plan`
- Only a code review or quality audit is needed -> use `oma-qa` / `review`
- Only Git branching / commit / merge operations are needed -> use `oma-scm` / `scm`
- Spawning and running parallel agents -> use `oma-orchestrator` (this skill records their goal state, it does not spawn them)

### Expected inputs
- A brief at `.agents/goals/brief.md` (with optional `@goal:` delimiters), or a path via `--brief`
- A goal id (`G001` format), a status value, and optional evidence / artifact references for checkpoints

### Expected outputs
- `.agents/goals/goals.json` - durable goal plan with per-goal status and timestamps
- `.agents/goals/ledger.jsonl` - one JSON event per line (audit trail)
- `.agents/results/result-goal-recap.md` - human-readable recap (response language)

### Dependencies
- Node 18+ or Bun (pure standard library; no external packages)
- Script: `scripts/oma-goal.mjs`
- Schema reference: `resources/goal-ledger-schema.md`

### Control-flow features
- Branches by command (init / status / create / checkpoint / verify / recap)
- Branches by goal status and by evidence presence at verification time
- `verify --strict` adds a structured quality-gate branch over `goal.verification`
- Reads and writes local ledger files; appends one event per mutation

## Structural Flow

### Entry
1. Ensure the ledger exists (`init`); it is idempotent and never overwrites existing files.
2. Author or load `.agents/goals/brief.md`, then `create` to decompose it into goals.
3. Drive goals forward with `checkpoint`, gate with `verify`, summarize with `recap`.

### Scenes
1. **PREPARE**: `init` scaffolds `.agents/goals/` (brief template, empty plan, ledger, evidence/).
2. **ACQUIRE**: read the brief; `@goal:` delimiters split stories, preamble is context only.
3. **ACT**: `create` writes goals; `checkpoint` mutates one goal and appends a ledger event.
4. **VERIFY**: `verify` fails when any complete goal lacks evidence (exit 1), passes otherwise (exit 0).
5. **FINALIZE**: `recap` renders counts, completed, failed/blocked, recent events, and next actions.

### Transitions
- No `@goal:` delimiter in the brief -> the entire brief becomes a single goal `G001`.
- `checkpoint --status active` sets `startedAt`; `--status complete` sets `completedAt`.
- `create` on a non-empty plan is refused unless `--force` (prevents silent goal-state loss).
- Evidence on a checkpoint is stored on `goal.evidence`; artifacts go to ledger `artifactRefs`.

### Failure and recovery
| Failure | Recovery |
|---------|----------|
| `goals.json` missing | Run `init` first; readers exit with a clear "run init" error |
| Invalid `--status` value | Reject with the allowed-status list; non-zero exit |
| Unknown `--goal-id` | Reject with "goal id not found"; non-zero exit |
| Corrupt `goals.json` | Report "invalid JSON" with the path; do not partially write |
| Complete goal without evidence | `verify` reports the failing goal id and exits 1 |

### Exit
- Success: requested command completed; ledger and plan are consistent.
- Verify pass: all complete goals carry evidence (exit 0).
- Verify fail: at least one complete goal lacks evidence (exit 1).
- Error: usage / missing file / bad id / bad status / invalid JSON (exit 2).

## Logical Operations

### Actions
| Action | SSL primitive | Evidence |
|--------|---------------|----------|
| Scaffold ledger | `WRITE` | `.agents/goals/` files via `init` |
| Read goal plan | `READ` | `goals.json` |
| Decompose brief | `INFER` | `@goal:` parsing of `brief.md` |
| Mutate goal state | `WRITE` | `checkpoint` -> `goals.json` + ledger event |
| Gate completion | `VALIDATE` | `verify` evidence check, exit code |
| Render recap | `WRITE` | `.agents/results/result-goal-recap.md` |
| Append audit event | `NOTIFY` | one JSONL line per mutation |

### Tools and instruments
- `node .agents/skills/oma-goal/scripts/oma-goal.mjs <command>`
- `node:fs`, `node:path`, `node:crypto` (standard library only)
- Schema reference in `resources/goal-ledger-schema.md`

### Canonical command path
```bash
# 1. scaffold the ledger (idempotent)
node .agents/skills/oma-goal/scripts/oma-goal.mjs init

# 2. decompose the brief into goals (G001, G002, ...)
node .agents/skills/oma-goal/scripts/oma-goal.mjs create --brief .agents/goals/brief.md

# 3. checkpoint goal state with evidence
node .agents/skills/oma-goal/scripts/oma-goal.mjs checkpoint --goal-id G001 --status active --evidence "작업 시작"
node .agents/skills/oma-goal/scripts/oma-goal.mjs checkpoint --goal-id G001 --status complete --evidence "테스트 통과" --artifact .agents/results/result-backend.md

# 4a. (optional) attach a structured quality gate while completing a gated goal
node .agents/skills/oma-goal/scripts/oma-goal.mjs checkpoint --goal-id G001 --status complete --evidence "테스트 통과" --verification .agents/goals/evidence/G001-gate.json

# 4b. gate completion, then recap
node .agents/skills/oma-goal/scripts/oma-goal.mjs verify           # evidence-presence gate (default)
node .agents/skills/oma-goal/scripts/oma-goal.mjs verify --strict  # full quality gate (opt-in)
node .agents/skills/oma-goal/scripts/oma-goal.mjs recap
```

### Resource scope
| Scope | Resource target |
|-------|-----------------|
| `LOCAL_FS` | `.agents/goals/` ledger files and `.agents/results/result-goal-recap.md` |
| `PROCESS` | `node` running `oma-goal.mjs` |
| `MEMORY` | Goal status, evidence, and recap notes |

### Preconditions
- Node 18+ or Bun is available on PATH.
- `init` has run (or is run first) so the ledger files exist.

### Effects and side effects
- Creates / updates files under `.agents/goals/` and writes the recap under `.agents/results/`.
- Appends exactly one event per mutation to `ledger.jsonl`; uses temp-file + rename for `goals.json`.
- Never stages or commits; never runs network calls.

### Ledger ownership / Ownership Rule (mandatory)
1. **Only the leader** mutates `.agents/goals/goals.json` and `.agents/goals/ledger.jsonl`.
2. **Subordinate workers submit evidence and a result summary only** - they do not mutate goal state.
3. **Checkpoint authority belongs to the leader.** A worker proposes evidence; the leader records the checkpoint.
4. **Worker prohibitions.** A worker never edits `goals.json`, never appends a `ledger.jsonl` checkpoint, never sets `complete`, never reports PASS without evidence, and never drops / creates / completes a goal without leader approval.
5. **OMA role mapping** (which vendor fills each role is read from OMA routing config, never hardcoded here):
   - leader -> goal decomposition, ledger writes, checkpoint approval, final integration.
   - implementation worker -> implementation, tests, failure reproduction, QA evidence.
   - review / doc worker -> docs, multimodal, review evidence.

### Completion Gate (evidence tiers)
A goal is never marked `complete` on assertion alone. Before `complete`, three evidence tiers must exist (recorded via `checkpoint --verification`; schema in `resources/goal-ledger-schema.md`):
1. **implementationEvidence** - changed files, run commands, test / verification result.
2. **reviewEvidence** - design / quality / regression-risk review; status `CLEAR` / `WATCH` / `BLOCK`.
3. **verificationEvidence** - user-surface proof: CLI -> terminal log; document -> artifact path; API -> external call / test result; UI -> screenshot or browser check.

`complete` is forbidden when any of: a `BLOCK` status, a `REQUEST_CHANGES` recommendation, empty evidence, tests not run, plan-vs-implementation mismatch, out-of-scope change, only TODO / FIXME left, or an unresolved blocker. `verify --strict` enforces this gate; default `verify` keeps the evidence-presence gate (backward compatible).

### Final Cleanup Sweep
Just before completion, sweep the changed files / artifacts (ai-slop-cleaner discipline) for: stop-gap fallbacks, duplicated logic, dead code / unused files, over-abstraction, out-of-scope changes, completion claims without tests, doc-vs-implementation drift, PASS claims without evidence, error-hiding catch-alls, and "probably works" assumptions. A **BLOCKING** finding forbids `complete` and is recorded as a ledger blocker (a separate resolution goal). **advisory** findings are reported but kept distinct from blockers (`cleanupSweep.blockingFindings` vs `cleanupSweep.advisoryFindings`).

### Read-only tool restriction
reviewer / planner / critic work is **read-only**: a read-only agent does not edit files, does not checkpoint the ledger, and does not mark goals `complete`. It hands implementation / fixes off to an executor / worker. Where OMA exposes `agent:spawn --read-only`, spawn review / plan lanes read-only so the restriction is enforced by the tool, not just by convention.

### Quality Gate schema
The structured gate is stored on the reserved `goal.verification` field and evaluated by `verify --strict`. Five tiers - `implementationEvidence`, `reviewEvidence`, `verificationEvidence`, `cleanupSweep`, `iteration` - each carrying a status, evidence, and (where relevant) a `blockers` list. Full field-by-field schema: `resources/goal-ledger-schema.md`.

### Handoff rule
1. If a goal is still ambiguous, route it to planning / refinement before execution.
2. Once a plan is approved, bind execution to the goal ledger.
3. Split large work into independent goals; checkpoint each one.
4. After a goal completes, leave a ledger receipt before moving on.
5. Allow aggregate `complete` only when every goal is `complete`.

### No-Deferral communication
1. Do not end a turn with only "I'll do it later" / "remaining work is ...".
2. Perform permitted non-destructive steps directly.
3. For a destructive step, request approval and stop.
4. On failure, report location / command / root-cause hypothesis / resume point.
5. Never repeat the same failing action three times.

### Orchestration auto-activation
oma-goal is the durable spine for `orchestrate` / `work` / `ultrawork` / `ralph`:
1. **Entry** - `init` then `create` from the brief so every run starts from a tracked plan.
2. **Phase boundary** - `checkpoint` each goal with evidence (and `--verification` for gated goals) as phases complete.
3. **Finalize** - `verify --strict` then `recap`; only a PASS allows aggregate completion.
The leader drives these calls; workers feed evidence (see Ledger ownership above).

### Guardrails
1. Keep the four SSL-lite top-level sections: `Scheduling`, `Structural Flow`, `Logical Operations`, `References`.
2. One ledger event per mutation; `ledger.jsonl` stays valid JSONL (one object per line).
3. `verify` is the completion gate: a `complete` goal without evidence is a failure (exit 1).
4. Do not hand goal-state mutation to subordinate agents; route their evidence through the leader.
5. Do not add external dependencies to the script; keep it pure Node standard library.
6. Do not overwrite an existing non-empty plan without `--force`.
7. Keep `verify` (no flag) backward compatible (evidence-presence gate); `verify --strict` is the opt-in structured quality gate.
8. Store the structured quality gate only on the reserved `goal.verification` field (via `checkpoint --verification`); do not repurpose existing fields (`evidence`, `artifactRefs`).

## References
- Ledger and event schema: `resources/goal-ledger-schema.md`
- Canonical prompts and orchestration usage: `resources/canonical-prompts.md`
- Execution script: `scripts/oma-goal.mjs`
- Ledger directory: `.agents/goals/`
- Recap output: `.agents/results/result-goal-recap.md`
- Language config: `.agents/oma-config.yaml`
