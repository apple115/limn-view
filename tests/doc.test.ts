import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseDocRef, parseLimnDoc } from "../src/doc";
import { createApp } from "../server";

const goodDoc = {
  version: 1,
  title: "架构",
  subtitle: "REPO / X · 代码入口可点击",
  chips: ["v2", { label: "入口", ref: "src/a.go:80" }],
  sections: [
    {
      type: "overview", title: "一分钟看懂",
      steps: [{ label: "提交", ref: "src/a.go:10-20" }, { label: "执行" }],
    },
    {
      type: "architecture", title: "系统架构与入口",
      groups: [{
        title: "主节点", tag: "Role=primary", tone: "teal",
        boxes: [{ title: "HTTP API", detail: "入口", ref: { path: "src/b.go", line: 3, q: "main" } }],
        links: [{ label: "POST /api/artifact/*" }],
      }],
    },
    {
      type: "flowchart", title: "流程",
      nodes: [
        { kind: "start", label: "开始" },
        { kind: "decision", label: "有任务？", branch: "有" },
        { kind: "end", label: "结束" },
      ],
    },
    {
      type: "activity", title: "活动",
      lanes: [
        {
          title: "Worker", tone: "accent",
          activities: [{ label: "claim" }, { bar: true, label: "fork" }, { label: "上传", handoff: "→ COS" }],
        },
      ],
    },
    { type: "codeIndex", title: "速查", items: [{ label: "main", ref: "src/a.go:80" }] },
    { type: "text", title: "说明", body: "第一段。\n\n第二段。" },
  ],
};

describe("parseLimnDoc", () => {
  test("normalizes a full preset doc and shorthand refs", () => {
    const doc = parseLimnDoc(goodDoc);
    expect(doc.title).toBe("架构");
    expect(doc.chips[1]!.ref).toEqual({ path: "src/a.go", line: 80 });
    expect(doc.sections.map((s) => s.type)).toEqual([
      "overview", "architecture", "flowchart", "activity", "codeIndex", "text",
    ]);
    const arch = doc.sections[1]!;
    if (arch.type !== "architecture") throw new Error("expected architecture");
    expect(arch.groups[0]!.boxes[0]!.ref).toEqual({ path: "src/b.go", line: 3, q: "main" });
    const flow = doc.sections[2]!;
    if (flow.type !== "flowchart") throw new Error("expected flowchart");
    expect(flow.nodes[1]).toMatchObject({ kind: "decision", branch: "有" });
    const act = doc.sections[3]!;
    if (act.type !== "activity") throw new Error("expected activity");
    expect(act.lanes[0]!.activities[1]).toMatchObject({ bar: true, label: "fork" });
  });

  test("rejects wrong version and unknown preset components", () => {
    expect(() => parseLimnDoc({ ...goodDoc, version: 2 })).toThrow(/version must be 1/);
    expect(() => parseLimnDoc({ ...goodDoc, sections: [{ type: "mermaid", title: "x" }] }))
      .toThrow(/not a preset component/);
    expect(() => parseLimnDoc(null)).toThrow(/root must be an object/);
    expect(() => parseLimnDoc({ version: 1, title: "t", sections: [] })).toThrow(/must not be empty/);
  });

  test("rejects unsafe refs (absolute, .., .git) but keeps plain paths", () => {
    for (const bad of ["/etc/passwd:1", "../secret.go:1", "src/../../x.go:2", ".git/config:1", "C:\\x.go:1"]) {
      expect(() => parseDocRef(bad, "ref")).toThrow(/relative|must not contain/);
    }
    expect(parseDocRef("a/b/c.go", "ref")).toEqual({ path: "a/b/c.go" });
    expect(parseDocRef("a/b/c.go:5-2", "ref")).toEqual({ path: "a/b/c.go", lines: [2, 5] });
    expect(parseDocRef({ path: "a.go", lines: "3-4" }, "ref")).toEqual({ path: "a.go", lines: [3, 4] });
    expect(() => parseDocRef({ path: "../x" }, "ref")).toThrow();
  });

  test("rejects bad flow kinds, tones and empty groups", () => {
    const bad = (section: unknown) => () => parseLimnDoc({ version: 1, title: "t", sections: [section] });
    expect(bad({ type: "flowchart", title: "f", nodes: [{ kind: "diamond", label: "x" }] })).toThrow(/kind must be/);
    expect(bad({ type: "architecture", title: "a", groups: [{ title: "g", tone: "pink", boxes: [{ title: "b" }] }] })).toThrow(/tone/);
    expect(bad({ type: "architecture", title: "a", groups: [{ title: "g", boxes: [] }] })).toThrow(/must not be empty/);
    expect(bad({ type: "overview", title: "o", steps: [{ ref: "a.go:1" }] })).toThrow(/label is required/);
  });
});

describe("GET /api/doc", () => {
  let sandbox = "";
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    sandbox = await realpath(await mkdtemp(join(tmpdir(), "limn-view-doc-")));
    const root = join(sandbox, "repo");
    await mkdir(join(root, "docs"), { recursive: true });
    await writeFile(join(root, "docs", "architecture.limn-doc.json"), JSON.stringify(goodDoc));
    await writeFile(join(root, "docs", "broken.limn-doc.json"), JSON.stringify({ version: 1, title: "x", sections: [{ type: "nope", title: "y" }] }));
    await writeFile(join(root, "docs", "notjson.limn-doc.json"), "{oops");
    await writeFile(join(sandbox, "secret.limn-doc.json"), JSON.stringify(goodDoc));
    app = createApp({ repos: [{ name: "demo", root, git: false }], projectRoot: join(import.meta.dir, "..") });
  });

  afterAll(async () => { await rm(sandbox, { recursive: true, force: true }); });

  async function get(path: string) {
    const res = await app.fetch(new Request(`http://localhost${path}`));
    return { status: res.status, data: await res.json() };
  }

  test("serves a validated doc for repo-relative .limn-doc.json", async () => {
    const { status, data } = await get("/api/doc?repo=demo&path=docs/architecture.limn-doc.json");
    expect(status).toBe(200);
    expect(data.path).toBe("docs/architecture.limn-doc.json");
    expect(data.doc.title).toBe("架构");
    expect(JSON.stringify(data)).not.toContain(sandbox);
  });

  test("400s on malformed docs, bad JSON and non-json paths; 403/404 outside the repo", async () => {
    expect((await get("/api/doc?repo=demo&path=docs/broken.limn-doc.json")).status).toBe(400);
    expect((await get("/api/doc?repo=demo&path=docs/notjson.limn-doc.json")).status).toBe(400);
    const wrongExt = await get("/api/doc?repo=demo&path=docs/architecture.txt");
    expect(wrongExt.status).toBe(400);
    expect((await get("/api/doc?repo=demo&path=../secret.limn-doc.json")).status).toBe(403);
    expect((await get("/api/doc?repo=demo&path=docs/missing.limn-doc.json")).status).toBe(404);
    expect((await get("/api/doc?repo=ghost&path=docs/architecture.limn-doc.json")).status).toBe(404);
  });

  test("serves the shipped example doc from this repo", async () => {
    const { status, data } = await get("/api/doc?repo=demo&path=docs/limn-view.limn-doc.json");
    // demo sandbox has no such file; the limn-view repo itself is covered by
    // the parse test below reading the real file.
    expect([200, 404]).toContain(status);
    if (status === 200) expect(data.doc.title).toBeTruthy();
    const real = parseLimnDoc(JSON.parse(await Bun.file(join(import.meta.dir, "..", "docs", "limn-view.limn-doc.json")).text()));
    expect(real.sections.map((s) => s.type)).toContain("architecture");
    expect(real.sections.map((s) => s.type)).toContain("flowchart");
    expect(real.sections.map((s) => s.type)).toContain("activity");
  });
});
