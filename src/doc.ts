import { HttpError } from "./paths";

/**
 * limn-doc v1 — preset document format rendered by the in-app doc panel.
 * A doc is a JSON file inside the repo it describes, e.g.
 * `docs/architecture.limn-doc.json`. Only preset components are allowed
 * (overview steps, architecture, flowchart, activity, codeIndex, text) so
 * every doc shares one layout/theme. Nodes may carry `ref` to a repo-relative
 * file/line; clicking opens it in the code pane beside the panel.
 * ref shorthand: "src/server.ts:51", "src/a.go:40-55", or
 * { path, line?, lines?:[a,b], q? }.
 */
export interface DocRef { path: string; line?: number; lines?: [number, number]; q?: string }
export interface DocStep { label: string; detail?: string; ref?: DocRef }
export interface DocBox { id?: string; title: string; detail?: string; tone?: string; ref?: DocRef }
export interface DocArchLink { label: string; from?: string; to?: string }
export interface DocArchGroup { title: string; tag?: string; tone?: string; boxes: DocBox[]; links?: DocArchLink[] }
export type DocFlowKind = "start" | "process" | "decision" | "end" | "note";
export interface DocFlowNode { id?: string; kind: DocFlowKind; label: string; detail?: string; branch?: string; ref?: DocRef }
export interface DocActivity { id?: string; label: string; detail?: string; tone?: string; bar?: boolean; handoff?: string; ref?: DocRef }
export interface DocLane { title: string; tone?: string; activities: DocActivity[] }
export interface DocIndexItem { label: string; detail?: string; ref?: DocRef }
export type DocSection =
  | { type: "overview"; title: string; note?: string; steps: DocStep[] }
  | { type: "architecture"; title: string; note?: string; groups: DocArchGroup[] }
  | { type: "flowchart"; title: string; note?: string; nodes: DocFlowNode[] }
  | { type: "activity"; title: string; note?: string; lanes: DocLane[] }
  | { type: "codeIndex"; title: string; note?: string; items: DocIndexItem[] }
  | { type: "text"; title: string; body: string };
export interface LimnDoc {
  version: 1; title: string; subtitle?: string;
  chips: Array<{ label: string; ref?: DocRef }>;
  sections: DocSection[];
}

const MAX_SECTIONS = 40, MAX_ITEMS = 80, MAX_STR = 600;
const TONES = new Set(["accent", "teal", "warn", "ink"]);
const FLOW_KINDS = new Set(["start", "process", "decision", "end", "note"]);

function fail(msg: string): never { throw new HttpError(400, `Invalid limn-doc: ${msg}`, "bad_doc"); }
function isObj(v: unknown): v is Record<string, unknown> { return typeof v === "object" && v !== null && !Array.isArray(v); }
function str(v: unknown, where: string, required = false): string | undefined {
  if (v === undefined || v === null) { if (required) fail(`${where} is required`); return undefined; }
  if (typeof v !== "string") fail(`${where} must be a string`);
  const s = (v as string).trim();
  if (required && !s) fail(`${where} is required`);
  if (s.length > MAX_STR) fail(`${where} is too long`);
  return s || undefined;
}
function arr(v: unknown, where: string, required = false): unknown[] {
  if (v === undefined || v === null) { if (required) fail(`${where} is required`); return []; }
  if (!Array.isArray(v)) fail(`${where} must be an array`);
  if ((v as unknown[]).length > MAX_ITEMS) fail(`${where} has too many items`);
  return v as unknown[];
}
function tone(v: unknown, where: string): string | undefined {
  const t = str(v, where); if (!t) return undefined;
  if (!TONES.has(t)) fail(`${where} must be one of accent|teal|warn|ink`);
  return t;
}
function posInt(v: unknown, where: string): number | undefined {
  if (v === undefined || v === null) return undefined;
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isInteger(n) || n < 1) fail(`${where} must be a positive integer`);
  return n;
}
function assertSafeRefPath(p: string, where: string): void {
  if (!p || p.includes("\0")) fail(`${where} has an invalid path`);
  if (p.startsWith("/") || p.startsWith("\\") || /^[A-Za-z]:[\\/]/.test(p)) fail(`${where} path must be relative to the repo root`);
  const segs = p.split(/[\\/]+/);
  if (segs.some((s) => s === ".." || s === ".git" || s === "")) fail(`${where} path must not contain .., empty or .git segments`);
}
export function parseDocRef(v: unknown, where: string): DocRef | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v === "string") {
    const m = /^(.+?)(?::(\d+)(?:-(\d+))?)?$/.exec(v.trim());
    if (!m) fail(`${where} is not a valid ref`);
    const path = m[1]!.trim(); assertSafeRefPath(path, where);
    const ref: DocRef = { path };
    if (m[3]) { const a = Number(m[2]), b = Number(m[3]); ref.lines = a <= b ? [a, b] : [b, a]; }
    else if (m[2]) ref.line = Number(m[2]);
    return ref;
  }
  if (!isObj(v)) fail(`${where} must be a string or an object`);
  const path = str(v.path, `${where}.path`, true)!; assertSafeRefPath(path, where);
  const ref: DocRef = { path };
  const line = posInt(v.line, `${where}.line`); if (line !== undefined) ref.line = line;
  if (typeof v.lines === "string") {
    const r = parseDocRef(`${path}:${v.lines}`, where); if (r?.lines) ref.lines = r.lines;
    else if (r?.line) ref.line = r.line;
  } else if (v.lines !== undefined) {
    const ls = arr(v.lines, `${where}.lines`);
    if (ls.length < 1 || ls.length > 2) fail(`${where}.lines must have 1-2 numbers`);
    const a = posInt(ls[0], `${where}.lines[0]`)!, b = ls[1] !== undefined ? posInt(ls[1], `${where}.lines[1]`)! : a;
    ref.lines = a <= b ? [a, b] : [b, a];
  }
  const q = str(v.q, `${where}.q`); if (q) ref.q = q.slice(0, 160);
  return ref;
}
function labelled(v: unknown, where: string, labelKey = "label"): { label: string; detail?: string; ref?: DocRef } {
  if (!isObj(v)) fail(`${where} must be an object`);
  return { label: str(v[labelKey], `${where}.${labelKey}`, true)!, detail: str(v.detail, `${where}.detail`), ref: parseDocRef(v.ref, `${where}.ref`) };
}
function parseSection(v: unknown, i: number): DocSection {
  const w = `sections[${i}]`;
  if (!isObj(v)) fail(`${w} must be an object`);
  const type = str(v.type, `${w}.type`, true)!;
  const title = str(v.title, `${w}.title`, true)!;
  const note = str(v.note, `${w}.note`);
  if (type === "overview") {
    const steps = arr(v.steps, `${w}.steps`, true).map((s, j) => labelled(s, `${w}.steps[${j}]`));
    if (!steps.length) fail(`${w}.steps must not be empty`);
    return { type, title, note, steps };
  }
  if (type === "codeIndex") {
    const items = arr(v.items, `${w}.items`, true).map((s, j) => labelled(s, `${w}.items[${j}]`));
    if (!items.length) fail(`${w}.items must not be empty`);
    return { type, title, note, items };
  }
  if (type === "text") return { type, title, body: str(v.body, `${w}.body`, true)! };
  if (type === "architecture") {
    const groups = arr(v.groups, `${w}.groups`, true).map((g, j) => {
      const gw = `${w}.groups[${j}]`; if (!isObj(g)) fail(`${gw} must be an object`);
      const boxes = arr(g.boxes, `${gw}.boxes`, true).map((b, k) => {
        if (!isObj(b)) fail(`${gw}.boxes[${k}] must be an object`);
        const base = labelled(b, `${gw}.boxes[${k}]`, "title");
        return { id: str(b.id, `${gw}.boxes[${k}].id`), title: base.label, detail: base.detail, tone: tone(b.tone, `${gw}.boxes[${k}].tone`), ref: base.ref };
      });
      if (!boxes.length) fail(`${gw}.boxes must not be empty`);
      const links = arr(g.links, `${gw}.links`).map((l, k) => {
        if (!isObj(l)) fail(`${gw}.links[${k}] must be an object`);
        return { label: str(l.label, `${gw}.links[${k}].label`, true)!, from: str(l.from, `${gw}.links[${k}].from`), to: str(l.to, `${gw}.links[${k}].to`) };
      });
      return { title: str(g.title, `${gw}.title`, true)!, tag: str(g.tag, `${gw}.tag`), tone: tone(g.tone, `${gw}.tone`), boxes, links };
    });
    if (!groups.length) fail(`${w}.groups must not be empty`);
    return { type, title, note, groups };
  }
  if (type === "flowchart") {
    const nodes = arr(v.nodes, `${w}.nodes`, true).map((n, j) => {
      const nw = `${w}.nodes[${j}]`; if (!isObj(n)) fail(`${nw} must be an object`);
      const kind = str(n.kind, `${nw}.kind`) ?? "process";
      if (!FLOW_KINDS.has(kind)) fail(`${nw}.kind must be one of start|process|decision|end|note`);
      const base = labelled(n, nw);
      return { id: str(n.id, `${nw}.id`), kind: kind as DocFlowKind, label: base.label, detail: base.detail, branch: str(n.branch, `${nw}.branch`), ref: base.ref };
    });
    if (!nodes.length) fail(`${w}.nodes must not be empty`);
    return { type, title, note, nodes };
  }
  if (type === "activity") {
    const lanes = arr(v.lanes, `${w}.lanes`, true).map((l, j) => {
      const lw = `${w}.lanes[${j}]`; if (!isObj(l)) fail(`${lw} must be an object`);
      const activities = arr(l.activities, `${lw}.activities`, true).map((a, k) => {
        const aw = `${lw}.activities[${k}]`; if (!isObj(a)) fail(`${aw} must be an object`);
        const isBar = a.bar === true;
        const base = isBar
          ? { label: str(a.label, `${aw}.label`) ?? "", detail: str(a.detail, `${aw}.detail`), ref: parseDocRef(a.ref, `${aw}.ref`) }
          : labelled(a, aw);
        return { id: str(a.id, `${aw}.id`), label: base.label, detail: base.detail, tone: tone(a.tone, `${aw}.tone`), bar: isBar, handoff: str(a.handoff, `${aw}.handoff`), ref: base.ref };
      });
      if (!activities.length) fail(`${lw}.activities must not be empty`);
      return { title: str(l.title, `${lw}.title`, true)!, tone: tone(l.tone, `${lw}.tone`), activities };
    });
    if (!lanes.length) fail(`${w}.lanes must not be empty`);
    return { type, title, note, lanes };
  }
  fail(`${w}.type "${type}" is not a preset component (overview|architecture|flowchart|activity|codeIndex|text)`);
}
export function parseLimnDoc(input: unknown): LimnDoc {
  if (!isObj(input)) fail("root must be an object");
  if (input.version !== 1) fail(`version must be 1, got ${JSON.stringify(input.version)}`);
  const sectionsRaw = arr(input.sections, "sections", true);
  if (!sectionsRaw.length) fail("sections must not be empty");
  if (sectionsRaw.length > MAX_SECTIONS) fail(`too many sections (max ${MAX_SECTIONS})`);
  const chips = arr(input.chips, "chips").map((c, i) => {
    if (typeof c === "string") return { label: str(c, `chips[${i}]`, true)! };
    if (isObj(c)) return { label: str(c.label, `chips[${i}].label`, true)!, ref: parseDocRef(c.ref, `chips[${i}].ref`) };
    return fail(`chips[${i}] must be a string or object`);
  });
  return {
    version: 1,
    title: str(input.title, "title", true)!,
    subtitle: str(input.subtitle, "subtitle"),
    chips,
    sections: sectionsRaw.map((s, i) => parseSection(s, i)),
  };
}
