import { existsSync, mkdtempSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, parse } from "node:path";
import { afterEach, beforeEach } from "vitest";
import { _resetInstallContext } from "../platform/install-context.js";

// ── Temp-dir isolation ────────────────────────────────────────
// Many tests `mkdtemp()` a throwaway project dir and assert that walking up
// for `.agents/oma-config.yaml` finds nothing. On a host where the OS temp dir
// lives UNDER a directory that holds a global oma install (Windows: %TEMP% is
// under %USERPROFILE%, which has `~/.agents/oma-config.yaml`), that walk wrongly
// reaches the host's global config and the tests fail. On Linux/CI the temp dir
// has no `.agents` ancestor, so this is a no-op there. When it is polluted,
// redirect the temp base to a sibling location with no `.agents` ancestor.
function tmpHasAgentsAncestor(): boolean {
  let dir = tmpdir();
  const root = parse(dir).root;
  while (dir !== root) {
    if (existsSync(join(dir, ".agents"))) return true;
    dir = dirname(dir);
  }
  return false;
}

if (tmpHasAgentsAncestor()) {
  // A location with no per-user `.agents` ancestor. On Windows the Public
  // profile is writable and is not under the user's home; elsewhere fall back
  // to a sibling of the home dir.
  const cleanRoot =
    process.platform === "win32" ? "C:\\Users\\Public" : dirname(homedir());
  try {
    const iso = mkdtempSync(join(cleanRoot, "oma-vitest-tmp-"));
    process.env.TEMP = iso;
    process.env.TMP = iso;
    process.env.TMPDIR = iso;
  } catch {
    // If the clean root is not writable, leave the default temp in place.
  }
}

beforeEach(() => {
  _resetInstallContext();
});

afterEach(() => {
  _resetInstallContext();
});
