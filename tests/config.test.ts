import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadRepositories, parseCliArgs } from "../src/config";

let sandbox = "";
let workspace = "";

beforeAll(async () => {
  sandbox = await mkdtemp(join(tmpdir(), "limn-view-config-"));
  workspace = join(sandbox, "workspace");
  await mkdir(join(workspace, "zeta", ".git"), { recursive: true });
  await mkdir(join(workspace, "alpha", ".git"), { recursive: true });
  await mkdir(join(workspace, "plain"), { recursive: true });
  await mkdir(join(workspace, ".hidden", ".git"), { recursive: true });
  await mkdir(join(sandbox, "mapped"), { recursive: true });
  await writeFile(join(sandbox, "repos.json"), JSON.stringify({
    repos: {
      "custom": join(sandbox, "mapped"),
      "zeta": join(sandbox, "mapped"),
    },
  }));
});

afterAll(async () => {
  await rm(sandbox, { recursive: true, force: true });
});

describe("repository configuration", () => {
  test("discovers git repositories one level below the workspace and applies named overrides", async () => {
    const result = await loadRepositories({ workspace, configPath: join(sandbox, "repos.json"), env: {} });
    expect(result.repos.map((repo) => repo.name)).toEqual(["custom", "zeta", "alpha"]);
    expect(result.repos[0]!.git).toBe(false);
    expect(result.repos[1]!.root).toContain("mapped");
    expect(result.repos[2]!.root).toContain(join("workspace", "alpha"));
    expect(result.repos.some((repo) => repo.name === "plain")).toBe(false);
  });

  test("parses CODEVIEW_REPOS as JSON or name=path pairs", async () => {
    const json = await loadRepositories({
      workspace,
      env: { CODEVIEW_REPOS: JSON.stringify({ jsonrepo: join(sandbox, "mapped") }) },
    });
    expect(json.repos[0]!.name).toBe("jsonrepo");

    const pairs = await loadRepositories({
      workspace,
      env: { CODEVIEW_REPOS: `pairrepo=${join(sandbox, "mapped")}` },
    });
    expect(pairs.repos[0]!.name).toBe("pairrepo");
  });

  test("ignores missing repositories with a warning instead of crashing", async () => {
    const result = await loadRepositories({
      workspace: join(sandbox, "does-not-exist"),
      env: { CODEVIEW_REPOS: JSON.stringify({ ghost: join(sandbox, "nope") }) },
    });
    expect(result.repos).toEqual([]);
    expect(result.warnings.length).toBeGreaterThanOrEqual(2);
  });
});

describe("CLI arguments", () => {
  test("supports workspace, config, port and host flags", () => {
    const parsed = parseCliArgs(["--workspace", "/tmp/work", "--repos", "repos.json", "--port", "4455", "--host", "127.0.0.1"]);
    expect(parsed).toMatchObject({
      workspace: "/tmp/work",
      configPath: "repos.json",
      port: 4455,
      host: "127.0.0.1",
    });
  });
});
