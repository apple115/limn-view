import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HttpError, RepoStore } from "../src/paths";

let sandbox = "";
let repoRoot = "";
let outside = "";
let store: RepoStore;

beforeAll(async () => {
  sandbox = await mkdtemp(join(tmpdir(), "limn-view-paths-"));
  repoRoot = await realpath(await mkdtemp(join(sandbox, "repo-")));
  outside = join(sandbox, "outside");
  await mkdir(join(repoRoot, "src"), { recursive: true });
  await mkdir(join(repoRoot, ".git"), { recursive: true });
  await mkdir(outside, { recursive: true });
  await writeFile(join(repoRoot, "src", "app.ts"), "export const app = 1;\n");
  await writeFile(join(repoRoot, ".git", "config"), "[core]\n");
  await writeFile(join(outside, "secret.txt"), "top secret\n");
  await symlink(join(outside, "secret.txt"), join(repoRoot, "escape.txt"));
  store = new RepoStore([{ name: "demo", root: repoRoot, git: true }]);
});

afterAll(async () => {
  await rm(sandbox, { recursive: true, force: true });
});

async function expectHttpError(promise: Promise<unknown>, status: number) {
  try {
    await promise;
    throw new Error("expected an HttpError");
  } catch (error) {
    expect(error).toBeInstanceOf(HttpError);
    expect((error as HttpError).status).toBe(status);
  }
}

describe("RepoStore path isolation", () => {
  test("resolves normal files inside the repository", async () => {
    const file = await store.resolveFile("demo", "src/app.ts");
    expect(file.path).toBe("src/app.ts");
    expect(await Bun.file(file.abs).text()).toBe("export const app = 1;\n");
  });

  test("rejects parent traversal, absolute paths, .git and symlink escapes", async () => {
    await expectHttpError(store.resolveFile("demo", "../outside/secret.txt"), 403);
    await expectHttpError(store.resolveFile("demo", "src/../../outside/secret.txt"), 403);
    await expectHttpError(store.resolveFile("demo", join(outside, "secret.txt")), 403);
    await expectHttpError(store.resolveFile("demo", ".git/config"), 403);
    await expectHttpError(store.resolveFile("demo", "escape.txt"), 403);
  });

  test("rejects NUL bytes, missing files and directories", async () => {
    await expectHttpError(store.resolveFile("demo", "src/app.ts\0.txt"), 400);
    await expectHttpError(store.resolveFile("demo", "src/missing.ts"), 404);
    await expectHttpError(store.resolveFile("demo", "src"), 400);
  });

  test("rejects unknown repositories", () => {
    expect(() => store.get("missing")).toThrow(HttpError);
  });
});
