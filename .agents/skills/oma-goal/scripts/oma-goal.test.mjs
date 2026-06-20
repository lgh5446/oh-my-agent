#!/usr/bin/env node
// oma-goal.test.mjs - regression + strict-gate tests for oma-goal.mjs.
// Pure Node test runner (`node --test`). No external dependencies.
//
// The CLI resolves paths from process.cwd() and ends with process.exit(), so every
// test runs the script as a child process inside a throwaway temp dir and asserts on
// exit code + stdout. The first block LOCKS existing behavior (regression), the second
// block covers the new opt-in `--verification` / `verify --strict` quality gate. This
// is the risk-offset for the code change: default behavior is proven unchanged.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.join(HERE, 'oma-goal.mjs');

function mkTmp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'oma-goal-test-'));
}
// Create a temp cwd and register cleanup so the test leaves no litter.
function freshCwd(t) {
  const cwd = mkTmp();
  t.after(() => { try { fs.rmSync(cwd, { recursive: true, force: true }); } catch { /* best-effort */ } });
  return cwd;
}
function run(args, cwd) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8' });
}
function readGoals(cwd) {
  return JSON.parse(fs.readFileSync(path.join(cwd, '.agents', 'goals', 'goals.json'), 'utf8'));
}
function writeBrief(cwd, body) {
  fs.writeFileSync(path.join(cwd, '.agents', 'goals', 'brief.md'), body, 'utf8');
}
function writeJson(cwd, name, obj) {
  const p = path.join(cwd, name);
  fs.writeFileSync(p, JSON.stringify(obj), 'utf8');
  return p;
}
// init + single-goal create; returns a cwd with one pending goal G001.
function bootstrapSingle(cwd) {
  let r = run(['init'], cwd);
  assert.equal(r.status, 0, `init failed: ${r.stderr}`);
  writeBrief(cwd, '@goal: Test goal\nDo the thing.\n');
  r = run(['create'], cwd);
  assert.equal(r.status, 0, `create failed: ${r.stderr}`);
}

// A fully passing quality gate (all five tiers green, no blockers).
const PASS_GATE = {
  implementationEvidence: { status: 'passed', changedFiles: ['a.ts'], commands: ['node --test'], evidence: 'impl done', blockers: [] },
  reviewEvidence: { architectureStatus: 'CLEAR', productStatus: 'CLEAR', codeStatus: 'CLEAR', recommendation: 'APPROVE', evidence: 'reviewed', blockers: [] },
  verificationEvidence: { status: 'passed', surface: 'cli', commands: ['./run'], artifactRefs: ['log.txt'], evidence: 'verified', blockers: [] },
  cleanupSweep: { status: 'passed', blockingFindings: [], advisoryFindings: ['minor'], evidence: 'swept' },
  iteration: { status: 'passed', fullRerun: true, rerunCommands: ['node --test'], evidence: 'green', blockers: [] },
};
const clone = (o) => JSON.parse(JSON.stringify(o));

// ---- existing behavior (regression lock) ------------------------------------

test('init scaffolds ledger files (exit 0)', (t) => {
  const cwd = freshCwd(t);
  const r = run(['init'], cwd);
  assert.equal(r.status, 0, r.stderr);
  for (const f of ['goals.json', 'ledger.jsonl', 'brief.md', 'evidence/.gitkeep']) {
    assert.ok(fs.existsSync(path.join(cwd, '.agents', 'goals', f)), `missing ${f}`);
  }
});

test('create decomposes an @goal brief (exit 0)', (t) => {
  const cwd = freshCwd(t);
  bootstrapSingle(cwd);
  const plan = readGoals(cwd);
  assert.equal(plan.goals.length, 1);
  assert.equal(plan.goals[0].id, 'G001');
  assert.equal(plan.goals[0].status, 'pending');
});

test('create on a non-empty plan without --force is refused (exit 2)', (t) => {
  const cwd = freshCwd(t);
  bootstrapSingle(cwd);
  const r = run(['create'], cwd);
  assert.equal(r.status, 2);
});

test('checkpoint active->complete sets timestamps + evidence', (t) => {
  const cwd = freshCwd(t);
  bootstrapSingle(cwd);
  run(['checkpoint', '--goal-id', 'G001', '--status', 'active', '--evidence', 'start'], cwd);
  run(['checkpoint', '--goal-id', 'G001', '--status', 'complete', '--evidence', 'done'], cwd);
  const g = readGoals(cwd).goals[0];
  assert.equal(g.status, 'complete');
  assert.ok(g.startedAt, 'startedAt should be set');
  assert.ok(g.completedAt, 'completedAt should be set');
  assert.equal(g.evidence, 'done');
});

test('invalid --status is rejected (exit 2)', (t) => {
  const cwd = freshCwd(t);
  bootstrapSingle(cwd);
  const r = run(['checkpoint', '--goal-id', 'G001', '--status', 'bogus'], cwd);
  assert.equal(r.status, 2);
});

test('unknown flag is rejected (exit 2)', (t) => {
  const cwd = freshCwd(t);
  bootstrapSingle(cwd);
  const r = run(['verify', '--bogus'], cwd);
  assert.equal(r.status, 2);
});

test('verify: complete WITH evidence passes (exit 0)', (t) => {
  const cwd = freshCwd(t);
  bootstrapSingle(cwd);
  run(['checkpoint', '--goal-id', 'G001', '--status', 'complete', '--evidence', 'done'], cwd);
  const r = run(['verify'], cwd);
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /result: PASS/);
});

test('verify: complete WITHOUT evidence fails (exit 1)', (t) => {
  const cwd = freshCwd(t);
  bootstrapSingle(cwd);
  run(['checkpoint', '--goal-id', 'G001', '--status', 'complete'], cwd);
  const r = run(['verify'], cwd);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /result: FAIL/);
});

// ---- new behavior: --verification + verify --strict -------------------------

test('checkpoint --verification stores the quality gate object', (t) => {
  const cwd = freshCwd(t);
  bootstrapSingle(cwd);
  const vp = writeJson(cwd, 'gate.json', PASS_GATE);
  const r = run(['checkpoint', '--goal-id', 'G001', '--status', 'complete', '--evidence', 'done', '--verification', vp], cwd);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /verification set/);
  const g = readGoals(cwd).goals[0];
  assert.equal(g.verification.reviewEvidence.recommendation, 'APPROVE');
});

test('verify --strict passes with a full passing gate (exit 0)', (t) => {
  const cwd = freshCwd(t);
  bootstrapSingle(cwd);
  const vp = writeJson(cwd, 'gate.json', PASS_GATE);
  run(['checkpoint', '--goal-id', 'G001', '--status', 'complete', '--evidence', 'done', '--verification', vp], cwd);
  const r = run(['verify', '--strict'], cwd);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /result: PASS/);
});

test('verify --strict BLOCKs a complete goal with no verification (exit 1)', (t) => {
  const cwd = freshCwd(t);
  bootstrapSingle(cwd);
  run(['checkpoint', '--goal-id', 'G001', '--status', 'complete', '--evidence', 'done'], cwd);
  const r = run(['verify', '--strict'], cwd);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /BLOCK G001/);
});

test('verify --strict BLOCKs on a tier blocker (exit 1)', (t) => {
  const cwd = freshCwd(t);
  bootstrapSingle(cwd);
  const gate = clone(PASS_GATE);
  gate.implementationEvidence.blockers = ['unresolved bug'];
  const vp = writeJson(cwd, 'gate.json', gate);
  run(['checkpoint', '--goal-id', 'G001', '--status', 'complete', '--evidence', 'done', '--verification', vp], cwd);
  const r = run(['verify', '--strict'], cwd);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /blocker/);
});

test('verify --strict BLOCKs on REQUEST_CHANGES (exit 1)', (t) => {
  const cwd = freshCwd(t);
  bootstrapSingle(cwd);
  const gate = clone(PASS_GATE);
  gate.reviewEvidence.recommendation = 'REQUEST_CHANGES';
  const vp = writeJson(cwd, 'gate.json', gate);
  run(['checkpoint', '--goal-id', 'G001', '--status', 'complete', '--evidence', 'done', '--verification', vp], cwd);
  const r = run(['verify', '--strict'], cwd);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /REQUEST_CHANGES/);
});

test('verify --strict BLOCKs on a blocking cleanup finding (exit 1)', (t) => {
  const cwd = freshCwd(t);
  bootstrapSingle(cwd);
  const gate = clone(PASS_GATE);
  gate.cleanupSweep.blockingFindings = ['dead code left behind'];
  const vp = writeJson(cwd, 'gate.json', gate);
  run(['checkpoint', '--goal-id', 'G001', '--status', 'complete', '--evidence', 'done', '--verification', vp], cwd);
  const r = run(['verify', '--strict'], cwd);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /blocking finding/);
});

test('backward-compat: default verify ignores the strict gate (exit 0)', (t) => {
  const cwd = freshCwd(t);
  bootstrapSingle(cwd);
  // complete + evidence, NO verification object -> default verify must still PASS.
  run(['checkpoint', '--goal-id', 'G001', '--status', 'complete', '--evidence', 'done'], cwd);
  const r = run(['verify'], cwd);
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /result: PASS/);
});
