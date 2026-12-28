/* limn-doc preset components. Pure DOM builders: every author string goes
   through textContent, nodes with a ref become <button>s that call onRef,
   nodes without a ref render as static boxes. Theme comes entirely from
   styles.css variables, so light/dark stay in sync with the code view. */

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}
function toneCls(base, tone) { return tone ? `${base} tone-${tone}` : base; }

export function refKey(ref) {
  if (!ref || !ref.path) return "";
  const loc = ref.lines ? `${ref.lines[0]}-${ref.lines[1]}` : ref.line ? String(ref.line) : "";
  return `${ref.path}#${loc}#${ref.q || ""}`;
}
function refCaption(ref) {
  if (!ref) return "";
  const base = ref.path.split("/").pop() || ref.path;
  const loc = ref.lines ? `:${ref.lines[0]}-${ref.lines[1]}` : ref.line ? `:${ref.line}` : "";
  return `${base}${loc}`;
}

/* A clickable (or static) node: title, optional detail, ref caption + ↗. */
function nodeEl({ className, title, detail, ref, tone }, onRef) {
  const hasRef = Boolean(ref && ref.path);
  const node = el(hasRef ? "button" : "div", toneCls(className, tone));
  if (hasRef) {
    node.type = "button";
    node.dataset.refkey = refKey(ref);
    node.title = `${ref.path}${ref.line ? `:${ref.line}` : ""} — 在右侧代码区打开`;
    node.addEventListener("click", () => onRef(ref));
  }
  const head = el("span", "doc-node-head");
  head.append(el("span", "doc-node-title", title));
  if (hasRef) head.append(el("span", "doc-node-arrow", "↗"));
  node.append(head);
  if (detail) node.append(el("span", "doc-node-detail", detail));
  if (hasRef) node.append(el("code", "doc-node-ref", refCaption(ref)));
  return node;
}

function sectionShell(section) {
  const wrap = el("section", "doc-section");
  const head = el("div", "doc-section-head");
  head.append(el("h3", "doc-section-title", section.title));
  if (section.note) head.append(el("p", "doc-section-note", section.note));
  wrap.append(head);
  return wrap;
}

function renderOverview(section, onRef) {
  const wrap = sectionShell(section);
  const steps = el("div", "doc-overview");
  section.steps.forEach((step, i) => {
    if (i > 0) steps.append(el("span", "doc-overview-arrow", "→"));
    const inner = el("span", "doc-overview-inner");
    inner.append(el("span", "doc-overview-num", String(i + 1).padStart(2, "0")));
    inner.append(nodeEl({ className: "doc-overview-step", title: step.label, detail: step.detail, ref: step.ref }, onRef));
    steps.append(inner);
  });
  wrap.append(steps);
  return wrap;
}

function renderArchitecture(section, onRef) {
  const wrap = sectionShell(section);
  for (const group of section.groups) {
    const g = el("div", toneCls("doc-arch-group", group.tone));
    const gHead = el("div", "doc-arch-group-head");
    gHead.append(el("span", "doc-arch-group-title", `◎ ${group.title}`));
    if (group.tag) gHead.append(el("code", "doc-arch-tag", group.tag));
    g.append(gHead);
    const boxes = el("div", "doc-arch-boxes");
    for (const box of group.boxes) {
      boxes.append(nodeEl({ className: "doc-arch-box", title: box.title, detail: box.detail, ref: box.ref, tone: box.tone }, onRef));
    }
    g.append(boxes);
    for (const link of group.links || []) {
      const row = el("div", "doc-arch-link");
      row.append(el("span", "doc-arch-link-arrow", "↓"));
      row.append(el("span", "doc-arch-link-label", link.label));
      g.append(row);
    }
    wrap.append(g);
  }
  return wrap;
}

function renderFlowchart(section, onRef) {
  const wrap = sectionShell(section);
  const flow = el("div", "doc-flow");
  section.nodes.forEach((node, i) => {
    if (i > 0) {
      const conn = el("div", "doc-flow-connector");
      conn.append(el("span", "doc-flow-line"));
      conn.append(el("span", "doc-flow-arrowhead", "▾"));
      if (node.branch) conn.append(el("span", "doc-flow-branch", node.branch));
      flow.append(conn);
    }
    flow.append(nodeEl({ className: `doc-flow-node kind-${node.kind}`, title: node.label, detail: node.detail, ref: node.ref }, onRef));
  });
  wrap.append(flow);
  return wrap;
}

function renderActivity(section, onRef) {
  const wrap = sectionShell(section);
  const lanes = el("div", "doc-lanes");
  lanes.style.gridTemplateColumns = `repeat(${section.lanes.length}, minmax(132px, 1fr))`;
  for (const lane of section.lanes) {
    const col = el("div", toneCls("doc-lane", lane.tone));
    col.append(el("div", "doc-lane-title", lane.title));
    const acts = el("div", "doc-lane-acts");
    lane.activities.forEach((act, i) => {
      if (i > 0 && !act.bar) acts.append(el("span", "doc-lane-arrow", "↓"));
      if (act.bar) {
        acts.append(el("div", "doc-forkbar"));
        if (act.label) acts.append(el("div", "doc-forkbar-label", act.label));
      } else {
        acts.append(nodeEl({ className: "doc-activity", title: act.label, detail: act.detail, ref: act.ref, tone: act.tone }, onRef));
      }
      if (act.handoff) acts.append(el("div", "doc-handoff", act.handoff));
    });
    col.append(acts);
    lanes.append(col);
  }
  wrap.append(lanes);
  return wrap;
}

function renderCodeIndex(section, onRef) {
  const wrap = sectionShell(section);
  const list = el("div", "doc-codeindex");
  for (const item of section.items) {
    // Index rows show the full path, not just basename: build manually.
    const hasRef = Boolean(item.ref && item.ref.path);
    const row = el(hasRef ? "button" : "div", "doc-codeindex-item");
    if (hasRef) {
      row.type = "button";
      row.dataset.refkey = refKey(item.ref);
      row.title = item.ref.path;
      row.addEventListener("click", () => onRef(item.ref));
    }
    const left = el("span", "doc-codeindex-label", item.label);
    row.append(left);
    if (item.detail) row.append(el("span", "doc-codeindex-detail", item.detail));
    if (hasRef) {
      const r = item.ref;
      const loc = r.lines ? `:${r.lines[0]}-${r.lines[1]}` : r.line ? `:${r.line}` : "";
      row.append(el("code", "doc-codeindex-ref", `${r.path}${loc} ↗`));
    }
    list.append(row);
  }
  wrap.append(list);
  return wrap;
}

function renderText(section) {
  const wrap = sectionShell(section);
  const body = el("div", "doc-text");
  for (const para of section.body.split(/\n{2,}/)) {
    const t = para.trim();
    if (t) body.append(el("p", null, t));
  }
  wrap.append(body);
  return wrap;
}

const RENDERERS = {
  overview: renderOverview,
  architecture: renderArchitecture,
  flowchart: renderFlowchart,
  activity: renderActivity,
  codeIndex: renderCodeIndex,
  text: (s) => renderText(s),
};

/* renderLimnDoc(doc, onRef) -> HTMLElement. Unknown section types are
   skipped (the server validates, this is just belt-and-braces). */
export function renderLimnDoc(doc, onRef) {
  const root = el("div", "doc-root");
  const hero = el("header", "doc-hero");
  if (doc.subtitle) hero.append(el("p", "doc-subtitle", doc.subtitle));
  hero.append(el("h2", "doc-title", doc.title));
  if (doc.chips && doc.chips.length) {
    const chips = el("div", "doc-chips");
    for (const chip of doc.chips) {
      if (chip.ref && chip.ref.path) {
        const b = el("button", "doc-chip is-ref");
        b.type = "button";
        b.dataset.refkey = refKey(chip.ref);
        b.textContent = chip.label;
        b.addEventListener("click", () => onRef(chip.ref));
        chips.append(b);
      } else {
        chips.append(el("span", "doc-chip", chip.label));
      }
    }
    hero.append(chips);
  }
  root.append(hero);
  for (const section of doc.sections || []) {
    const renderer = RENDERERS[section.type];
    if (renderer) root.append(renderer(section, onRef));
  }
  return root;
}
