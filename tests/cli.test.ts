import { describe, expect, test } from "bun:test";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const projectRoot = join(import.meta.dir, "..");
const node = Bun.which("node");

describe("npm launcher", () => {
  test.skipIf(!node)("hands --help to Bun via server.ts without needing Bun in PATH", () => {
    const result = Bun.spawnSync([node!, join(projectRoot, "bin", "limn-view.js"), "--help"], {
      cwd: projectRoot,
      // Bun's own executable is a known-good Bun binary; PATH is stripped so
      // discovery must respect BUN_BIN and not rely on the developer's shell.
      env: { ...process.env, BUN_BIN: process.execPath, PATH: "" },
      stdout: "pipe",
      stderr: "pipe",
    });
    const stdout = new TextDecoder().decode(result.stdout);
    const stderr = new TextDecoder().decode(result.stderr);
    expect(result.exitCode).toBe(0);
    expect(stdout).toContain("limn-view — fast multi-repo code reading");
    expect(stdout).toContain("--workspace");
    expect(stderr).toBe("");
  });

  test.skipIf(!node)("exits 127 with a helpful message when no Bun can be found", async () => {
    const dir = await mkdtemp(join(tmpdir(), "limn-view-launcher-"));
    try {
      const launcher = join(dir, "limn-view.js");
      await copyFile(join(projectRoot, "bin", "limn-view.js"), launcher);
      const result = Bun.spawnSync([node!, launcher, "--help"], {
        cwd: dir,
        env: { ...process.env, BUN_BIN: "", BUN_INSTALL: "", HOME: dir, PATH: "" },
        stdout: "pipe",
        stderr: "pipe",
      });
      const stderr = new TextDecoder().decode(result.stderr);
      expect(result.exitCode).toBe(127);
      expect(stderr).toContain("limn-view needs the Bun runtime");
      expect(stderr).toContain("BUN_BIN");
      expect(stderr).toContain("https://bun.sh/install");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
