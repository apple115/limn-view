import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getBlame, getDiff, getLog } from "../src/git";

let root = "";
let git = (...args: string[]) => {
  const proc = Bun.spawnSync(["git", ...args], { cwd: root, stdout: "pipe", stderr: "pipe" });
  if (proc.exitCode !== 0) throw new Error(new TextDecoder().decode(proc.stderr));
  return new TextDecoder().decode(proc.stdout);
};

beforeAll(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "limn-view-git-")));
  git("init", "-q");
  git("config", "user.name", "Test User");
  git("config", "user.email", "test@example.com");
  await mkdir(join(root, "src"), { recursive: true });
  await writeFile(join(root, "src", "app.ts"), "export const answer = 41;\nexport const name = 'limn';\n");
  git("add", ".");
  git("commit", "-q", "-m", "initial commit");
  await writeFile(join(root, "src", "app.ts"), "export const answer = 42;\nexport const name = 'limn';\n");
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("git inspection", () => {
  test("diff shows the unstaged working tree change for the whole repo and a single file", async () => {
    const all = await getDiff(root);
    expect(all.diff).toContain("-export const answer = 41;");
    expect(all.diff).toContain("+export const answer = 42;");
    expect(all.files).toContain("src/app.ts");
    const one = await getDiff(root, "src/app.ts");
    expect(one.diff).toContain("+export const answer = 42;");
    expect(one.path).toBe("src/app.ts");
  });

  test("log returns parsed recent commits", async () => {
    const log = await getLog(root);
    expect(log.commits.length).toBe(1);
    expect(log.commits[0]).toMatchObject({ author: "Test User", subject: "initial commit" });
    expect(log.commits[0]!.hash.length).toBeGreaterThanOrEqual(40);
  });

  test("blame returns author and commit details for a specified line", async () => {
    const blame = await getBlame(root, "src/app.ts", 2);
    expect(blame.available).toBe(true);
    if (blame.available) {
      expect(blame.author).toBe("Test User");
      expect(blame.summary).toBe("initial commit");
      expect(blame.content).toContain("export const name = 'limn';");
    }
  });

  test("blame handles non-git directories and missing files gracefully", async () => {
    const notGit = await mkdtemp(join(tmpdir(), "limn-view-notgit-"));
    try {
      const diff = await getDiff(notGit);
      expect(diff.available).toBe(false);
      const blame = await getBlame(notGit, "x.ts", 1);
      expect(blame.available).toBe(false);
    } finally {
      await rm(notGit, { recursive: true, force: true });
    }
  });
});
