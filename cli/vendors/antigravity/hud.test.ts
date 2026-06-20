import * as fs from "node:fs";
import * as os from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installAntigravityHud } from "./hud.js";

const FAKE_HOME = "/tmp/fake-home";
const AGY_DIR = join(FAKE_HOME, ".gemini/antigravity-cli");
const SETTINGS = join(AGY_DIR, "settings.json");
const HOME_HOOKS_DIR = join(AGY_DIR, "hooks"); // HOME copy backing statusLine
const REPO = join("/", "repo");
const PROJECT_HOOKS_JSON = join(REPO, ".agents", "hooks.json"); // agy auto-loads this
const CORE = join(REPO, ".agents", "hooks", "core"); // project core hooks (command targets)
const VARIANT = join(REPO, ".agents", "hooks", "variants", "antigravity.json");
const normPath = (p: string) => p.replace(/\\/g, "/");
const samePath = (a: string, b: string) => normPath(a) === normPath(b);

const variantJson = JSON.stringify({
  events: {
    PreInvocation: [
      { hook: "keyword-detector.ts", timeout: 5 },
      { hook: "state-boundary.ts", timeout: 5 },
      { hook: "skill-injector.ts", timeout: 3 },
    ],
    PreToolUse: {
      hook: "test-filter.ts",
      matcher: "run_command",
      timeout: 5,
    },
    Stop: { hook: "persistent-mode.ts", timeout: 5 },
  },
  statusLine: { hook: "hud.ts" },
});

vi.mock("node:os", async () => {
  const actual = await vi.importActual<typeof import("node:os")>("node:os");
  return { ...actual, homedir: vi.fn(() => FAKE_HOME) };
});

vi.mock("node:fs", () => ({
  existsSync: vi.fn(),
  mkdirSync: vi.fn(),
  cpSync: vi.fn(),
  readdirSync: vi.fn(),
  readFileSync: vi.fn(),
  writeFileSync: vi.fn(),
  lstatSync: vi.fn(),
  rmSync: vi.fn(),
  unlinkSync: vi.fn(),
}));

describe("installAntigravityHud", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (os.homedir as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
      FAKE_HOME,
    );
    (fs.readdirSync as unknown as ReturnType<typeof vi.fn>).mockReturnValue([]);
    (fs.lstatSync as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      () => {
        throw new Error("ENOENT");
      },
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("bails when agy config dir is absent", () => {
    (fs.existsSync as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
      false,
    );

    const result = installAntigravityHud("/repo");
    expect(result.installed).toBe(false);
    expect(result.reason).toMatch(/agy config dir not found/);
    expect(fs.writeFileSync).not.toHaveBeenCalled();
  });

  it("writes project .agents/hooks.json (official schema) + HOME statusLine", () => {
    (fs.existsSync as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      (p: string) => {
        const norm = p.replace(/\\/g, "/");
        if (norm.endsWith(".gemini/antigravity-cli")) return true;
        if (norm.includes(".agents/hooks/core")) return true;
        if (norm.includes(".agents/hooks/variants/antigravity.json"))
          return true;
        return false; // settings.json missing -> start fresh
      },
    );
    (fs.readFileSync as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      (p: string) => {
        const norm = p.replace(/\\/g, "/");
        if (norm.includes(".agents/hooks/variants/antigravity.json"))
          return variantJson;
        return "{}";
      },
    );

    const result = installAntigravityHud("/repo");

    expect(result.installed).toBe(true);
    expect(result.hooksJsonPath).toBe(PROJECT_HOOKS_JSON);
    // HOME copy of core hooks backs the statusLine
    expect(fs.cpSync).toHaveBeenCalledWith(CORE, HOME_HOOKS_DIR, {
      recursive: true,
      force: true,
      dereference: true,
    });

    const writes = (fs.writeFileSync as unknown as ReturnType<typeof vi.fn>)
      .mock.calls;

    // hooks.json: official top-level map of NAME -> event config (no `hooks` wrapper).
    const hooksWrite = writes.find(
      (call: string[]) => call[0] === PROJECT_HOOKS_JSON,
    );
    expect(hooksWrite).toBeTruthy();
    const doc = JSON.parse(hooksWrite?.[1] as string);
    expect(doc.hooks).toBeUndefined();

    // lifecycle (PreInvocation): handler array directly, no matcher
    expect(doc["oma-prompt-chain"].PreInvocation[0]).toMatchObject({
      type: "command",
      command: `bun ${normPath(join(CORE, "keyword-detector.ts"))}`,
      timeout: 5,
    });
    expect(doc["oma-prompt-chain"].PreInvocation[1].command).toBe(
      `bun ${normPath(join(CORE, "state-boundary.ts"))}`,
    );
    expect(doc["oma-prompt-chain"].PreInvocation[2].command).toBe(
      `bun ${normPath(join(CORE, "skill-injector.ts"))}`,
    );
    expect(doc["oma-state-boundary"]).toBeUndefined();
    expect(doc["oma-skill-injector"]).toBeUndefined();

    // tool event (PreToolUse): { matcher, hooks: [handler] }
    expect(doc["oma-test-filter"].PreToolUse[0].matcher).toBe("run_command");
    expect(doc["oma-test-filter"].PreToolUse[0].hooks[0].command).toBe(
      `bun ${normPath(join(CORE, "test-filter.ts"))}`,
    );

    // lifecycle (Stop): handler array directly
    expect(doc["oma-persistent-mode"].Stop[0].command).toBe(
      `bun ${normPath(join(CORE, "persistent-mode.ts"))}`,
    );

    // settings.json: statusLine (HOME copy) only — agy strips hooks/defaultHooksPath.
    const settingsWrite = writes.find((call: string[]) => call[0] === SETTINGS);
    expect(settingsWrite).toBeTruthy();
    const settings = JSON.parse(settingsWrite?.[1] as string);
    expect(settings.statusLine.type).toBe("command");
    expect(settings.statusLine.command).toBe(
      `bun ${normPath(join(HOME_HOOKS_DIR, "hud.ts"))}`,
    );
    expect(settings.hooks).toBeUndefined();
    expect(settings.defaultHooksPath).toBeUndefined();
  });

  it("preserves unrelated keys and removes the legacy settings.hooks key", () => {
    (fs.existsSync as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      (p: string) => {
        const norm = p.replace(/\\/g, "/");
        if (norm.endsWith(".gemini/antigravity-cli")) return true;
        if (samePath(p, SETTINGS)) return true;
        if (norm.includes(".agents/hooks/core")) return true;
        if (norm.includes(".agents/hooks/variants/antigravity.json"))
          return true;
        return false;
      },
    );
    (fs.readFileSync as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      (p: string) =>
        samePath(p, VARIANT)
          ? variantJson
          : JSON.stringify({
              colorScheme: "tokyo night",
              enableTelemetry: false,
              toolPermission: "always-proceed",
              trustedWorkspaces: ["/repo"],
              // dead keys from a previous OMA install — both must be removed
              hooks: { PreInvocation: [{ hooks: [] }] },
              defaultHooksPath: "/stale/hooks.json",
            }),
    );

    installAntigravityHud("/repo");

    const writeCall = (
      fs.writeFileSync as unknown as ReturnType<typeof vi.fn>
    ).mock.calls.find(
      (call: string[]) =>
        typeof call[0] === "string" && samePath(call[0], SETTINGS),
    );
    const settings = JSON.parse(writeCall?.[1] as string);

    expect(settings.colorScheme).toBe("tokyo night");
    expect(settings.enableTelemetry).toBe(false);
    expect(settings.toolPermission).toBe("always-proceed");
    expect(settings.trustedWorkspaces).toEqual(["/repo"]);
    // HUD wired; dead settings.hooks + defaultHooksPath keys stripped
    expect(settings.statusLine).toBeDefined();
    expect(settings.hooks).toBeUndefined();
    expect(settings.defaultHooksPath).toBeUndefined();
  });

  // agy honors a top-level `enableTelemetry` boolean (verified present in real
  // installs and preserved across launches). oma manages it like the telemetry
  // opt-out it writes for Claude/Gemini/Qwen/Codex/Grok.
  describe("telemetry opt-out", () => {
    const mockAgyPresent = (settingsJson: string) => {
      (fs.existsSync as unknown as ReturnType<typeof vi.fn>).mockImplementation(
        (p: string) => {
          const norm = p.replace(/\\/g, "/");
          if (norm.endsWith(".gemini/antigravity-cli")) return true;
          if (samePath(p, SETTINGS)) return true;
          if (norm.includes(".agents/hooks/core")) return true;
          if (norm.includes(".agents/hooks/variants/antigravity.json"))
            return true;
          return false;
        },
      );
      (
        fs.readFileSync as unknown as ReturnType<typeof vi.fn>
      ).mockImplementation((p: string) =>
        samePath(p, VARIANT) ? variantJson : settingsJson,
      );
    };
    const writtenSettings = () => {
      const call = (
        fs.writeFileSync as unknown as ReturnType<typeof vi.fn>
      ).mock.calls.find(
        (c: string[]) => typeof c[0] === "string" && samePath(c[0], SETTINGS),
      );
      return JSON.parse(call?.[1] as string);
    };

    it("disables telemetry by default (no telemetry option)", () => {
      mockAgyPresent("{}");
      installAntigravityHud("/repo");
      expect(writtenSettings().enableTelemetry).toBe(false);
    });

    it("forces enableTelemetry:false even when the user had it true", () => {
      mockAgyPresent(JSON.stringify({ enableTelemetry: true }));
      installAntigravityHud("/repo", { telemetry: false });
      expect(writtenSettings().enableTelemetry).toBe(false);
    });

    it("opting in (telemetry:true) removes oma's enableTelemetry:false override", () => {
      mockAgyPresent(JSON.stringify({ enableTelemetry: false }));
      installAntigravityHud("/repo", { telemetry: true });
      expect("enableTelemetry" in writtenSettings()).toBe(false);
    });

    it("opting in leaves a user's explicit enableTelemetry:true intact", () => {
      mockAgyPresent(JSON.stringify({ enableTelemetry: true }));
      installAntigravityHud("/repo", { telemetry: true });
      expect(writtenSettings().enableTelemetry).toBe(true);
    });
  });

  it("is idempotent — second run produces the same settings", () => {
    (fs.existsSync as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      (p: string) => {
        const norm = p.replace(/\\/g, "/");
        if (norm.endsWith(".gemini/antigravity-cli")) return true;
        if (samePath(p, SETTINGS)) return true;
        if (norm.includes(".agents/hooks/core")) return true;
        if (norm.includes(".agents/hooks/variants/antigravity.json"))
          return true;
        return false;
      },
    );

    let snapshot = "{}";
    (fs.readFileSync as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      (p: string) => (samePath(p, SETTINGS) ? snapshot : variantJson),
    );
    (
      fs.writeFileSync as unknown as ReturnType<typeof vi.fn>
    ).mockImplementation((p: string, content: string) => {
      if (samePath(p, SETTINGS)) snapshot = content;
    });

    installAntigravityHud("/repo");
    const firstSnapshot = snapshot;
    installAntigravityHud("/repo");
    expect(snapshot).toBe(firstSnapshot);
  });
});
