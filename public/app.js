/* limn/view — tiny vanilla ES module frontend. No framework, no build step. */
import { renderLimnDoc, refKey } from "./doc-render.js";

const $ = (id) => document.getElementById(id);

const ICONS = {
  file: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.2h5l3 3v8.6H4z"/><path d="M9 2.3v3h3"/></svg>',
  folder: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.2 4.5h4l1.2 1.5h6.4v6.3a.8.8 0 0 1-.8.8H3a.8.8 0 0 1-.8-.8z"/></svg>',
  chevron: '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="m4.5 2.5 3.5 3.5-3.5 3.5"/></svg>',
  search: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.2"/><path d="m10.2 10.2 3.3 3.3"/></svg>',
};

const els = {
  sidebar: $("sidebar"),
  sidebarToggle: $("sidebar-toggle"),
  sidebarClose: $("sidebar-close"),
  sidebarRepoName: $("sidebar-repo-name"),
  refreshTreeBtn: $("refresh-tree-btn"),
  treeFilter: $("tree-filter"),
  treeMeta: $("tree-meta"),
  tree: $("tree"),
  sidebarScrim: $("sidebar-scrim"),
  brandLink: $("brand-link"),
  repoSelect: $("repo-select"),
  repoDot: $("repo-dot"),
  jumpBtn: $("jump-btn"),
  jumpKbd: $("jump-kbd"),
  inspectorToggle: $("inspector-toggle"),
  themeToggle: $("theme-toggle"),
  themeColorMeta: $("theme-color-meta"),
  copyLinkBtn: $("copy-link-btn"),
  fileToolbar: $("file-toolbar"),
  breadcrumbs: $("breadcrumbs"),
  fileMeta: $("file-meta"),
  copyPathBtn: $("copy-path-btn"),
  editBtn: $("edit-btn"),
  welcome: $("welcome"),
  welcomeOpenBtn: $("welcome-open-btn"),
  welcomeGitBtn: $("welcome-git-btn"),
  welcomeDocBtn: $("welcome-doc-btn"),
  docToggle: $("doc-toggle"),
  docPanel: $("doc-panel"),
  docPanelTitle: $("doc-panel-title"),
  docCloseBtn: $("doc-close-btn"),
  docPathInput: $("doc-path-input"),
  docOpenBtn: $("doc-open-btn"),
  docExampleBtn: $("doc-example-btn"),
  docBody: $("doc-body"),
  docResize: $("doc-resize"),
  protocolRepo: $("protocol-repo"),
  recentBlock: $("recent-block"),
  recentList: $("recent-list"),
  viewerLoading: $("viewer-loading"),
  loadingLabel: $("loading-label"),
  errorState: $("error-state"),
  errorCode: $("error-code"),
  errorTitle: $("error-title"),
  errorMessage: $("error-message"),
  errorRetryBtn: $("error-retry-btn"),
  errorHomeBtn: $("error-home-btn"),
  editorState: $("editor-state"),
  editorHint: $("editor-hint"),
  editorDirty: $("editor-dirty"),
  editorCancelBtn: $("editor-cancel-btn"),
  editorSaveBtn: $("editor-save-btn"),
  editorHost: $("editor-host"),
  codeScroll: $("code-scroll"),
  codeView: $("code-view"),
  statusLang: $("status-lang"),
  statusPrimary: $("status-primary"),
  statusHints: $("status-hints"),
  statusRepo: $("status-repo"),
  inspector: $("inspector"),
  inspectorCloseBtn: $("inspector-close-btn"),
  inspectorSub: $("inspector-sub"),
  inspectorBody: $("inspector-body"),
  popover: $("symbol-popover"),
  symbolName: $("symbol-name"),
  symbolDefsBtn: $("symbol-defs-btn"),
  symbolRefsBtn: $("symbol-refs-btn"),
  paletteBackdrop: $("palette-backdrop"),
  paletteInput: $("palette-input"),
  paletteLabel: $("palette-label"),
  paletteResults: $("palette-results"),
  paletteRepoLabel: $("palette-repo-label"),
  toastStack: $("toast-stack"),
};
const tabButtons = [...document.querySelectorAll(".inspector-tab")];

const IS_MAC = /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || "");
const MOD_LABEL = IS_MAC ? "⌘" : "Ctrl+";
const RECENT_KEY = "limn-view:recent:v1";
const DOC_WIDTH_KEY = "limn-view:doc-width:v1";
const EXAMPLE_DOC_PATH = "docs/limn-view.limn-doc.json";
const THEME_KEY = "limn-view:theme:v1";
const MAX_RECENT = 6;
const NARROW_CODE_QUERY = window.matchMedia("(max-width: 980px)");

// Virtualized read-only code view. Only the viewport plus overscan is in the
// DOM; spacers preserve the scroll height. Row heights are measured as rows
// enter the window so wrapped mobile lines stay aligned and scroll anchors hold.
const codeView = {
  file: null,
  heights: null,
  offsets: null,
  cols: null,
  totalHeight: 0,
  widestCols: 0,
  start: 0,
  end: 0,
  rendered: false,
  frame: 0,
  narrow: false,
  baseHeight: 22,
  paddingTop: 16,
  paddingBottom: 48,
  gutterWidth: 60,
  rowPadRight: 40,
  charWidth: 7.8,
  codeWidth: 0,
  viewHeight: 0,
  lastClientWidth: 0,
  lastClientHeight: 0,
  canvas: null,
  observer: null,
};

const STOP_WORDS = new Set([
  "function", "const", "return", "if", "else", "for", "while", "import", "export", "from", "class",
  "let", "var", "new", "await", "async", "def", "fn", "func", "pub", "struct", "impl", "type",
  "interface", "enum", "true", "false", "null", "undefined", "this", "self", "package", "use", "mod",
  "match", "public", "private", "protected", "static", "final", "void", "int", "string", "number",
  "boolean", "any", "unknown", "break", "continue", "switch", "case", "default", "try", "catch",
  "finally", "throw", "extends", "implements", "in", "of", "as", "is", "not", "and", "or", "typeof",
  "instanceof", "delete", "yield", "with", "debugger", "super", "override", "readonly",
]);

const state = {
  repos: [],
  repo: "",
  path: "",
  view: "welcome",
  file: null,
  targetLine: null,
  range: null,
  focusLine: null,
  query: "",
  openSeq: 0,
  lastOpenRequest: null,
  inspectorOpen: false,
  inspectorTab: "search",
  search: {
    q: "",
    mode: "text",
    results: [],
    truncated: false,
    loading: false,
    error: "",
    hasRun: false,
    seq: 0,
  },
  gitSeq: 0,
  diff: null,
  log: null,
  blame: null,
  tree: {
    generation: 0,
    cache: new Map(),
    expanded: new Set(),
    loading: new Set(),
    filterMode: false,
    filterLoading: false,
    filterResults: null,
    filterTruncated: false,
    filterError: "",
    filterSeq: 0,
    filterTimer: 0,
  },
  palette: {
    open: false,
    items: [],
    active: 0,
    seq: 0,
    loading: false,
    error: "",
    truncated: false,
    timer: 0,
  },
  editor: {
    module: null,
    mounted: null,
    active: false,
    loading: false,
    dirty: false,
    saving: false,
    mtimeMs: 0,
    repo: "",
    path: "",
    returnScrollTop: 0,
    returnScrollLeft: 0,
  },
  popover: {
    token: null,
    line: null,
  },
  sidebarOpen: false,
  doc: {
    path: "",
    doc: null,
    open: false,
    loading: false,
    error: "",
    seq: 0,
  },
};

/* ------------------------------ theme ------------------------------
   The inline bootstrap (theme-init.js) already set <html data-theme> before
   first paint; here we adopt it, wire the toggle, and keep it in sync.
   An explicit user choice is persisted; with no stored choice the app
   follows the OS color scheme live. */

function storedTheme() {
  try {
    const value = window.localStorage.getItem(THEME_KEY);
    return value === "dark" || value === "light" ? value : null;
  } catch {
    return null;
  }
}

function systemTheme() {
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function currentTheme() {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

function applyTheme(theme, options = {}) {
  document.documentElement.dataset.theme = theme;
  if (options.persist) {
    try {
      window.localStorage.setItem(THEME_KEY, theme);
    } catch {
      // Storage may be blocked; the choice still applies for this session.
    }
  }
  if (els.themeColorMeta) {
    els.themeColorMeta.setAttribute("content", theme === "dark" ? "#1b1a16" : "#f4f0e6");
  }
  if (els.themeToggle) {
    const dark = theme === "dark";
    const label = dark ? "切换到浅色模式" : "切换到深色模式";
    els.themeToggle.setAttribute("aria-pressed", String(dark));
    els.themeToggle.setAttribute("aria-label", label);
    els.themeToggle.title = label;
    const text = els.themeToggle.querySelector(".theme-label");
    if (text) text.textContent = dark ? "浅色" : "深色";
  }
}

function initTheme() {
  applyTheme(currentTheme());
  els.themeToggle?.addEventListener("click", () => {
    applyTheme(currentTheme() === "dark" ? "light" : "dark", { persist: true });
  });
  const schemeQuery = window.matchMedia("(prefers-color-scheme: dark)");
  const onSystemChange = (event) => {
    if (!storedTheme()) applyTheme(event.matches ? "dark" : "light");
  };
  if (typeof schemeQuery.addEventListener === "function") schemeQuery.addEventListener("change", onSystemChange);
  else if (typeof schemeQuery.addListener === "function") schemeQuery.addListener(onSystemChange);
  window.addEventListener("storage", (event) => {
    if (event.key !== THEME_KEY) return;
    applyTheme(event.newValue === "dark" || event.newValue === "light" ? event.newValue : systemTheme());
  });
}

/* ------------------------------ utilities ------------------------------ */

function basename(path) {
  return path.slice(path.lastIndexOf("/") + 1);
}

function dirname(path) {
  const idx = path.lastIndexOf("/");
  return idx < 0 ? "" : path.slice(0, idx);
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function parsePositiveInt(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function parseLinesParam(value) {
  if (Array.isArray(value)) {
    const a = parsePositiveInt(value[0]);
    const b = parsePositiveInt(value[1] ?? value[0]);
    if (a === null || b === null) return null;
    return a <= b ? [a, b] : [b, a];
  }
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (!raw) return null;
  const range = /^(\d+)\s*[-–—,]\s*(\d+)$/.exec(raw);
  if (range) {
    const a = Number(range[1]);
    const b = Number(range[2]);
    if (a < 1 || b < 1) return null;
    return a <= b ? [a, b] : [b, a];
  }
  if (/^\d+$/.test(raw)) {
    const n = Number(raw);
    return n >= 1 ? [n, n] : null;
  }
  return null;
}

function escapeCss(value) {
  if (window.CSS && typeof window.CSS.escape === "function") return window.CSS.escape(value);
  return String(value).replace(/["\\]/g, "\\$&");
}

function markMatches(text, query) {
  const frag = document.createDocumentFragment();
  const q = (query || "").trim();
  if (!q) {
    frag.append(document.createTextNode(text));
    return frag;
  }
  const lower = text.toLowerCase();
  const needle = q.toLowerCase();
  let cursor = 0;
  let index = lower.indexOf(needle);
  let guard = 0;
  while (index >= 0 && guard < 500) {
    guard += 1;
    if (index > cursor) frag.append(document.createTextNode(text.slice(cursor, index)));
    const mark = document.createElement("mark");
    mark.textContent = text.slice(index, index + needle.length);
    frag.append(mark);
    cursor = index + needle.length;
    index = lower.indexOf(needle, cursor);
  }
  if (cursor < text.length) frag.append(document.createTextNode(text.slice(cursor)));
  return frag;
}

function toast(message, kind = "", ms = 3200) {
  const node = document.createElement("div");
  node.className = "toast" + (kind ? ` is-${kind}` : "");
  node.textContent = message;
  els.toastStack.append(node);
  window.setTimeout(() => node.remove(), ms);
}

async function api(path, params = {}, init = {}) {
  const url = new URL(path, window.location.origin);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value));
  }
  let response;
  try {
    response = await fetch(url, init);
  } catch (networkError) {
    const error = new Error("无法连接本地服务，请确认 server.ts 仍在运行。");
    error.status = 0;
    error.code = "network";
    error.cause = networkError;
    throw error;
  }
  let data = null;
  const text = await response.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!response.ok) {
    const error = new Error((data && data.error) || `请求失败（HTTP ${response.status}）`);
    error.status = response.status;
    error.code = (data && data.code) || "error";
    error.data = data;
    throw error;
  }
  return data;
}

async function copyText(text, successMessage) {
  try {
    await navigator.clipboard.writeText(text);
    toast(successMessage, "good");
    return;
  } catch {
    // Clipboard API can be unavailable on insecure origins; fall back to a hidden textarea.
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.append(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    if (ok) {
      toast(successMessage, "good");
      return;
    }
  } catch {
    // fall through
  }
  toast("复制失败，请手动复制地址栏链接", "error");
}

function fileIcon(kind) {
  const span = document.createElement("span");
  span.className = "tree-icon";
  span.innerHTML = kind === "dir" ? ICONS.folder : ICONS.file;
  return span;
}

/* ------------------------------ URL + history ------------------------------ */

function parseLocation() {
  const params = new URLSearchParams(window.location.search);
  return {
    repo: params.get("repo") || "",
    path: params.get("path") || "",
    line: parsePositiveInt(params.get("line")),
    lines: parseLinesParam(params.get("lines")),
    q: (params.get("q") || "").slice(0, 160),
    doc: (params.get("doc") || "").trim().slice(0, 400),
  };
}

function buildUrl() {
  const params = new URLSearchParams();
  if (state.repo) params.set("repo", state.repo);
  if (state.path) {
    params.set("path", state.path);
    if (state.targetLine !== null && state.targetLine !== undefined) params.set("line", String(state.targetLine));
    if (state.range) {
      params.set("lines", state.range[0] === state.range[1] ? String(state.range[0]) : `${state.range[0]}-${state.range[1]}`);
    }
    if (state.query) params.set("q", state.query);
  }
  if (state.doc.path) params.set("doc", state.doc.path);
  const query = params.toString();
  return `${window.location.pathname}${query ? `?${query}` : ""}`;
}

function syncUrl(mode = "replace") {
  const next = buildUrl();
  const current = `${window.location.pathname}${window.location.search}`;
  if (next === current) return;
  const historyMode = mode === "push" ? "pushState" : "replaceState";
  window.history[historyMode]({ limnView: true }, "", next);
}

/* ------------------------------ repository list ------------------------------ */

async function loadRepos() {
  try {
    const data = await api("/api/repos");
    state.repos = Array.isArray(data.repos) ? data.repos : [];
  } catch (error) {
    state.repos = [];
    state.view = "error";
    state.lastError = { kind: "boot" };
    setView("error");
    els.errorCode.textContent = error.status ? `HTTP ${error.status}` : "OFFLINE";
    els.errorTitle.textContent = "无法读取仓库列表";
    els.errorMessage.textContent = error.message || "请确认服务已启动。";
    els.statusLang.textContent = "ERR";
    els.statusPrimary.textContent = "服务连接失败";
    return false;
  }

  els.repoSelect.replaceChildren();
  if (state.repos.length === 0) {
    const option = document.createElement("option");
    option.value = "";
    option.textContent = "未发现仓库";
    els.repoSelect.append(option);
    els.repoSelect.disabled = true;
    els.repoDot.style.background = "var(--ink-faint)";
    return true;
  }
  els.repoSelect.disabled = false;
  els.repoDot.style.background = "";
  for (const repo of state.repos) {
    const option = document.createElement("option");
    option.value = repo.name;
    option.textContent = repo.git ? repo.name : `${repo.name} (无 git)`;
    els.repoSelect.append(option);
  }
  return true;
}

function resetRepoContext() {
  state.path = "";
  state.file = null;
  state.targetLine = null;
  state.range = null;
  state.focusLine = null;
  state.query = "";
  state.lastError = null;
  resetSearch();
  state.diff = null;
  state.log = null;
  state.blame = null;
  state.gitSeq += 1;
  state.openSeq += 1;
  state.tree.filterMode = false;
  state.tree.filterLoading = false;
  state.tree.filterResults = null;
  state.tree.filterTruncated = false;
  state.tree.filterError = "";
  state.tree.filterSeq += 1;
  state.tree.filterTimer = 0;
  els.treeFilter.value = "";
  closeInspector();
  closePalette();
  hidePopover();
  clearDocSelection();
}

async function switchRepo(nextRepo) {
  if (!nextRepo || nextRepo === state.repo) return;
  if (!(await leaveEditorForNavigation(true))) {
    els.repoSelect.value = state.repo;
    return;
  }
  state.repo = nextRepo;
  els.repoSelect.value = nextRepo;
  resetRepoContext();
  await loadTreeRoot(true);
  showWelcome();
  syncUrl("push");
}

async function handleRoute(fromBoot = false) {
  const loc = parseLocation();
  let repo = loc.repo;
  if (repo && !state.repos.some((item) => item.name === repo)) {
    if (fromBoot) toast(`未找到仓库「${repo}」，已切换到列表中的第一个仓库`, "error", 4200);
    repo = "";
  }
  if (!repo) repo = state.repos[0]?.name || "";

  if (!repo) {
    state.repo = "";
    showWelcome();
    syncUrl("replace");
    renderWelcome();
    return;
  }

  const repoChanged = repo !== state.repo;
  if (repoChanged) {
    if (!(await leaveEditorForNavigation(true))) return;
    state.repo = repo;
    els.repoSelect.value = repo;
    resetRepoContext();
    await loadTreeRoot(true);
  } else if (!state.tree.cache.has("") && !state.tree.loading.has("")) {
    await loadTreeRoot(true);
  }

  await syncDocRoute(loc.doc);

  if (loc.path) {
    if (state.editor.active && !(await leaveEditorForNavigation(true))) return;
    state.query = loc.q;
    await openFile({
      path: loc.path,
      line: loc.line,
      lines: loc.lines,
      q: loc.q,
      push: false,
      replace: true,
      source: "route",
      skipLeave: true,
    });
  } else {
    if (state.editor.active && !(await leaveEditorForNavigation(true))) return;
    state.path = "";
    state.file = null;
    state.targetLine = null;
    state.range = null;
    state.focusLine = null;
    state.query = loc.q;
    showWelcome();
    syncUrl("replace");
  }
}

/* ------------------------------ welcome ------------------------------ */

function readRecent() {
  try {
    const raw = window.localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((item) => item && item.repo && item.path).slice(0, MAX_RECENT) : [];
  } catch {
    return [];
  }
}

function writeRecent(items) {
  try {
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(items.slice(0, MAX_RECENT)));
  } catch {
    // localStorage may be blocked in private mode; recent history is optional.
  }
}

function rememberRecent() {
  if (!state.repo || !state.path) return;
  const next = readRecent().filter((item) => !(item.repo === state.repo && item.path === state.path));
  next.unshift({ repo: state.repo, path: state.path, line: state.targetLine ?? state.range?.[0] ?? null });
  writeRecent(next.slice(0, MAX_RECENT));
}

function renderRecent() {
  const repos = new Set(state.repos.map((repo) => repo.name));
  const items = readRecent().filter((item) => repos.has(item.repo));
  els.recentBlock.hidden = items.length === 0;
  els.recentList.replaceChildren();
  for (const item of items) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "recent-item";
    const repo = document.createElement("span");
    repo.className = "recent-repo";
    repo.textContent = item.repo;
    const path = document.createElement("span");
    path.className = "recent-path";
    path.textContent = item.path;
    const line = document.createElement("span");
    line.className = "recent-line";
    line.textContent = item.line ? `L${item.line}` : "";
    button.append(repo, path, line);
    button.addEventListener("click", () => {
      openFile({
        repo: item.repo,
        path: item.path,
        line: item.line || null,
        lines: null,
        q: "",
        push: true,
        source: "recent",
      });
    });
    els.recentList.append(button);
  }
}

function renderWelcome() {
  els.protocolRepo.textContent = state.repo || "repo";
  renderRecent();
  els.welcomeGitBtn.disabled = !state.repo || state.repos.length === 0;
  if (els.welcomeDocBtn) els.welcomeDocBtn.disabled = !state.repo;
  els.welcomeOpenBtn.disabled = state.repos.length === 0;
  els.welcomeOpenBtn.querySelector("kbd").textContent = `${MOD_LABEL}P`;
}

function showWelcome() {
  closeSidebarIfNarrow();
  hidePopover();
  state.view = "welcome";
  setView("welcome");
  renderWelcome();
  updateStatus();
}

/* ------------------------------ view switching ------------------------------ */

function setView(view) {
  state.view = view;
  els.welcome.hidden = view !== "welcome";
  els.viewerLoading.hidden = view !== "loading";
  els.errorState.hidden = view !== "error";
  els.editorState.hidden = view !== "editor";
  els.codeScroll.hidden = view !== "code";
  els.fileToolbar.hidden = !(view === "code" || view === "editor");
  document.body.dataset.view = view;
}

function updateStatus() {
  const repoLabel = state.repo || "—";
  els.statusRepo.textContent = repoLabel;
  if (state.view === "welcome") {
    els.statusLang.textContent = "—";
    els.statusPrimary.textContent = state.repos.length === 0 ? "没有可用仓库" : "选择一个文件开始阅读";
    return;
  }
  if (state.view === "loading") {
    els.statusLang.textContent = "…";
    els.statusPrimary.textContent = state.lastOpenRequest ? `正在打开 ${state.lastOpenRequest.path}` : "正在打开文件";
    return;
  }
  if (state.view === "error") {
    els.statusLang.textContent = "ERR";
    els.statusPrimary.textContent = "打开失败";
    return;
  }
  if (state.view === "editor") {
    els.statusLang.textContent = state.file?.lang || "txt";
    els.statusPrimary.textContent = `编辑 ${state.path}${state.editor.dirty ? " · 未保存" : ""}`;
    return;
  }
  if (state.view === "code" && state.file) {
    els.statusLang.textContent = state.file.lang;
    const q = state.query ? ` · q=${state.query}` : "";
    els.statusPrimary.textContent = `${state.path} · ${state.file.lineCount} 行${q}`;
    return;
  }
  els.statusLang.textContent = "—";
  els.statusPrimary.textContent = "就绪";
}

function updateFileToolbar() {
  if (!state.file) {
    els.breadcrumbs.replaceChildren();
    els.fileMeta.replaceChildren();
    return;
  }
  renderBreadcrumbs();
  renderFileMeta();
}

function renderBreadcrumbs() {
  els.breadcrumbs.replaceChildren();
  const parts = state.path.split("/");
  const root = document.createElement("button");
  root.type = "button";
  root.className = "crumb";
  root.dataset.dir = "";
  root.textContent = state.repo;
  els.breadcrumbs.append(root);

  for (let i = 0; i < parts.length; i++) {
    const sep = document.createElement("span");
    sep.className = "crumb-sep";
    sep.textContent = "/";
    els.breadcrumbs.append(sep);
    const name = parts[i];
    if (i === parts.length - 1) {
      const file = document.createElement("span");
      file.className = "crumb-file";
      file.textContent = name;
      file.title = state.path;
      els.breadcrumbs.append(file);
    } else {
      const dirButton = document.createElement("button");
      dirButton.type = "button";
      dirButton.className = "crumb";
      dirButton.dataset.dir = parts.slice(0, i + 1).join("/");
      dirButton.textContent = name;
      els.breadcrumbs.append(dirButton);
    }
  }
}

function renderFileMeta() {
  const file = state.file;
  els.fileMeta.replaceChildren();
  const chips = [];
  chips.push(["chip", file.lang]);
  chips.push(["chip", `${file.lineCount} 行`]);
  chips.push(["chip", formatBytes(file.size)]);
  if (Number.isFinite(file.durationMs)) chips.push(["chip", `${file.durationMs} ms`, "服务端 limn-hl 渲染耗时"]);

  for (const [kind, text, title] of chips) {
    const span = document.createElement("span");
    span.className = "meta-chip";
    span.textContent = text;
    if (title) span.title = title;
    els.fileMeta.append(span);
  }

  const range = state.range;
  const target = state.targetLine;
  if (target !== null || range) {
    const span = document.createElement("span");
    span.className = "meta-chip is-line";
    if (range && range[0] !== range[1]) span.textContent = `lines ${range[0]}–${range[1]}`;
    else if (range) span.textContent = `line ${range[0]}`;
    else span.textContent = `line ${target}`;
    if (target !== null && range && range[0] !== range[1] && (target < range[0] || target > range[1])) {
      span.textContent += ` · 定位 ${target}`;
    }
    els.fileMeta.append(span);
  }

  if (state.query) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "meta-chip is-q meta-chip-btn";
    button.dataset.clearQ = "true";
    button.title = "点击清除关键词高亮";
    const label = document.createElement("span");
    label.textContent = `q ${state.query.length > 26 ? `${state.query.slice(0, 25)}…` : state.query}`;
    const cross = document.createElement("span");
    cross.textContent = "×";
    cross.setAttribute("aria-hidden", "true");
    button.append(label, cross);
    els.fileMeta.append(button);
  }
}

/* ------------------------------ file loading + code view ------------------------------ */

function normalizeSelection(file, line, range, q) {
  let target = line;
  let requestedOut = false;
  if (target !== null && target !== undefined) {
    const clamped = Math.max(1, Math.min(file.lineCount, target));
    requestedOut = clamped !== target;
    target = clamped;
  }
  let normalizedRange = range;
  let rangeOut = false;
  if (range) {
    const start = Math.max(1, Math.min(file.lineCount, range[0]));
    const end = Math.max(start, Math.min(file.lineCount, range[1]));
    rangeOut = start !== range[0] || end !== range[1];
    normalizedRange = [start, end];
  }
  if (target === null && !normalizedRange && q && file.firstMatch) target = file.firstMatch;
  return {
    targetLine: target,
    range: normalizedRange,
    focusLine: target ?? normalizedRange?.[0] ?? null,
    adjusted: requestedOut || rangeOut,
  };
}

function resetEditButton(label = "编辑") {
  els.editBtn.disabled = !state.file || state.editor.loading;
  els.editBtn.querySelector("span").textContent = label;
  els.editBtn.querySelector("kbd").textContent = "E";
}

function plainTextColumns(html) {
  if (!html) return 0;
  let text = html.replace(/<[^>]*>/g, "");
  if (text.indexOf("&") !== -1) {
    text = text.replace(/&(?:#x[0-9a-f]+|#\d+|[a-z]+);/gi, "x");
  }
  let columns = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code === 9) columns += 4;
    else if (code >= 0x2e80) columns += 2;
    else columns += 1;
  }
  return columns;
}

function measureCodeMetrics() {
  const cv = codeView;
  const viewStyle = getComputedStyle(els.codeView);
  cv.narrow = NARROW_CODE_QUERY.matches;
  cv.baseHeight =
    parseFloat(viewStyle.lineHeight) ||
    (parseFloat(viewStyle.fontSize) || 13) * 1.75;
  cv.paddingTop = parseFloat(viewStyle.paddingTop) || 0;
  cv.paddingBottom = parseFloat(viewStyle.paddingBottom) || 0;
  const row = els.codeView.querySelector(".code-row");
  const gutter = row ? row.querySelector(".code-gutter") : null;
  const rowStyle = row ? getComputedStyle(row) : null;
  cv.gutterWidth = gutter
    ? gutter.getBoundingClientRect().width
    : cv.narrow ? 46 : 60;
  cv.rowPadRight = rowStyle
    ? parseFloat(rowStyle.paddingRight) || 0
    : cv.narrow ? 24 : 40;
  if (!cv.canvas) cv.canvas = document.createElement("canvas");
  const ctx = cv.canvas.getContext("2d");
  if (ctx) {
    ctx.font = `${viewStyle.fontWeight} ${viewStyle.fontSize} ${viewStyle.fontFamily}`;
    const measured = ctx.measureText("0000000000").width / 10;
    if (measured > 0) cv.charWidth = measured;
  }
}

function recomputeCodeOffsets() {
  const cv = codeView;
  const n = cv.heights.length;
  if (!cv.offsets || cv.offsets.length !== n + 1) cv.offsets = new Float64Array(n + 1);
  let acc = 0;
  for (let i = 0; i < n; i++) {
    cv.offsets[i] = acc;
    acc += cv.heights[i];
  }
  cv.offsets[n] = acc;
  cv.totalHeight = acc;
}

function findCodeLineAtY(y) {
  const cv = codeView;
  const n = cv.heights.length;
  if (n === 0) return 0;
  if (y <= 0) return 0;
  if (y >= cv.totalHeight) return n - 1;
  let lo = 0;
  let hi = n;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (cv.offsets[mid] <= y) lo = mid;
    else hi = mid;
  }
  return lo;
}

function estimateCodeHeights(options = {}) {
  const cv = codeView;
  if (!cv.cols || cv.cols.length === 0) return;
  const n = cv.cols.length;
  const keepCurrent = options.preserveCurrent !== false && cv.rendered;
  const keepStart = keepCurrent ? cv.start : -1;
  const keepEnd = keepCurrent ? cv.end : -1;
  const base = cv.baseHeight;
  if (!cv.narrow) {
    for (let i = 0; i < n; i++) {
      if (i >= keepStart && i < keepEnd) continue;
      cv.heights[i] = base;
    }
    return;
  }
  const scrollerWidth = els.codeScroll.clientWidth || window.innerWidth || 390;
  const available = Math.max(80, scrollerWidth - cv.gutterWidth - cv.rowPadRight);
  const columnsPerLine = Math.max(8, Math.floor(available / cv.charWidth));
  for (let i = 0; i < n; i++) {
    if (i >= keepStart && i < keepEnd) continue;
    const cols = cv.cols[i] || 0;
    cv.heights[i] = base * Math.max(1, Math.ceil(cols / columnsPerLine));
  }
}

function createCodeRow(file, index) {
  const lineNo = index + 1;
  const html = file.html[index] || "";
  const row = document.createElement("div");
  row.className = "code-row";
  row.dataset.line = String(lineNo);
  const range = state.range;
  if (range && lineNo >= range[0] && lineNo <= range[1]) row.classList.add("is-line");
  if (state.targetLine === lineNo) row.classList.add("is-target");
  if (state.query && html.includes('class="q-hit"')) row.classList.add("is-match");
  const gutter = document.createElement("span");
  gutter.className = "code-gutter";
  gutter.textContent = String(lineNo);
  gutter.setAttribute("aria-hidden", "true");
  const code = document.createElement("span");
  code.className = "code-line";
  code.innerHTML = html;
  row.append(gutter, code);
  return row;
}

function applyCodeSpacers() {
  const cv = codeView;
  const first = els.codeView.firstElementChild;
  const last = els.codeView.lastElementChild;
  if (first && first.classList.contains("code-spacer")) {
    first.style.height = `${cv.offsets[cv.start] || 0}px`;
  }
  if (last && last.classList.contains("code-spacer")) {
    last.style.height = `${Math.max(0, cv.totalHeight - (cv.offsets[cv.end] || 0))}px`;
  }
}

function updateCodeMinWidth() {
  const cv = codeView;
  if (!cv.file) return;
  if (cv.narrow) {
    els.codeView.style.minWidth = "";
    return;
  }
  const contentWidth = Math.ceil(cv.gutterWidth + cv.rowPadRight + cv.widestCols * cv.charWidth + 2);
  const width = Math.max(els.codeScroll.clientWidth, contentWidth);
  els.codeView.style.minWidth = `${width}px`;
}

function buildCodeRows(file, start, end) {
  const fragment = document.createDocumentFragment();
  const rows = [];
  for (let i = start; i < end; i++) {
    const row = createCodeRow(file, i);
    fragment.append(row);
    rows.push(row);
  }
  return { fragment, rows };
}

function finishCodeWindowMeasure(newRows, anchorLine, anchorDelta) {
  const cv = codeView;
  const sc = els.codeScroll;
  let changed = false;
  for (const row of newRows) {
    const index = Number(row.dataset.line) - 1;
    const height = row.getBoundingClientRect().height;
    if (height > 0 && Math.abs(height - cv.heights[index]) > 0.05) {
      cv.heights[index] = height;
      changed = true;
    }
  }
  const firstRow = els.codeView.querySelector(".code-row");
  if (firstRow) {
    const gutter = firstRow.querySelector(".code-gutter");
    const lineEl = firstRow.querySelector(".code-line");
    if (gutter) {
      const gutterWidth = gutter.getBoundingClientRect().width;
      if (gutterWidth > 0) cv.gutterWidth = gutterWidth;
    }
    const pad = parseFloat(getComputedStyle(firstRow).paddingRight);
    if (Number.isFinite(pad)) cv.rowPadRight = pad;
    if (lineEl) {
      const lineWidth = lineEl.getBoundingClientRect().width;
      if (lineWidth > 0) cv.codeWidth = lineWidth;
    }
  }
  if (changed) recomputeCodeOffsets();
  applyCodeSpacers();
  updateCodeMinWidth();
  if (anchorLine >= 0 && changed) {
    const desired =
      cv.paddingTop +
      cv.offsets[anchorLine] +
      Math.min(anchorDelta, cv.heights[anchorLine]);
    if (Math.abs(sc.scrollTop - desired) > 0.5) {
      sc.scrollTop = Math.max(0, Math.min(sc.scrollHeight - sc.clientHeight, desired));
    }
  }
}

function renderCodeWindow(options = {}) {
  const cv = codeView;
  const file = cv.file;
  if (!file || state.view !== "code") return false;
  const sc = els.codeScroll;
  const n = file.html.length;
  if (n === 0) {
    els.codeView.replaceChildren();
    cv.start = 0;
    cv.end = 0;
    cv.rendered = false;
    return false;
  }
  const viewHeight = sc.clientHeight || window.innerHeight || 800;
  cv.viewHeight = viewHeight;
  const topY = Math.max(0, sc.scrollTop - cv.paddingTop);
  let anchorLine = -1;
  let anchorDelta = 0;
  if (cv.rendered && options.preserveAnchor !== false) {
    anchorLine = findCodeLineAtY(Math.min(topY, Math.max(0, cv.totalHeight - 0.01)));
    anchorDelta = Math.max(0, topY - cv.offsets[anchorLine]);
  }
  const overscan = cv.narrow
    ? Math.max(800, Math.min(1600, viewHeight * 1.5))
    : Math.max(500, Math.min(900, viewHeight));
  const start = findCodeLineAtY(Math.max(0, topY - overscan));
  const end = Math.min(n, findCodeLineAtY(Math.max(0, topY + viewHeight + overscan)) + 1);
  const full =
    Boolean(options.force) ||
    !cv.rendered ||
    cv.start >= cv.end ||
    start >= cv.end ||
    end <= cv.start;
  if (!full && start === cv.start && end === cv.end) return false;

  if (full) {
    cv.start = start;
    cv.end = end;
    const fragment = document.createDocumentFragment();
    const topSpacer = document.createElement("div");
    topSpacer.className = "code-spacer";
    topSpacer.setAttribute("aria-hidden", "true");
    topSpacer.style.height = `${cv.offsets[start] || 0}px`;
    fragment.append(topSpacer);
    const { fragment: rowsFragment, rows } = buildCodeRows(file, start, end);
    fragment.append(rowsFragment);
    const bottomSpacer = document.createElement("div");
    bottomSpacer.className = "code-spacer";
    bottomSpacer.setAttribute("aria-hidden", "true");
    bottomSpacer.style.height = `${Math.max(0, cv.totalHeight - (cv.offsets[end] || 0))}px`;
    fragment.append(bottomSpacer);
    els.codeView.replaceChildren(fragment);
    cv.rendered = true;
    finishCodeWindowMeasure(rows, anchorLine, anchorDelta);
    return true;
  }

  const added = [];
  if (start < cv.start) {
    const block = buildCodeRows(file, start, cv.start);
    const topSpacer = els.codeView.firstElementChild;
    topSpacer.after(block.fragment);
    added.push(...block.rows);
  }
  if (end > cv.end) {
    const block = buildCodeRows(file, cv.end, end);
    const bottomSpacer = els.codeView.lastElementChild;
    bottomSpacer.before(block.fragment);
    added.push(...block.rows);
  }
  if (start > cv.start || end < cv.end) {
    const rows = els.codeView.querySelectorAll(".code-row");
    for (const row of rows) {
      const index = Number(row.dataset.line) - 1;
      if (index < start || index >= end) row.remove();
    }
  }
  cv.start = start;
  cv.end = end;
  finishCodeWindowMeasure(added, anchorLine, anchorDelta);
  return true;
}

function maybeUpdateCodeWindow() {
  const cv = codeView;
  const sc = els.codeScroll;
  if (!cv.file || !cv.rendered) {
    renderCodeWindow();
    return;
  }
  const topY = Math.max(0, sc.scrollTop - cv.paddingTop);
  const viewHeight = cv.viewHeight || sc.clientHeight;
  const renderedTop = cv.offsets[cv.start] || 0;
  const renderedBottom = cv.offsets[cv.end] ?? cv.totalHeight;
  const margin = Math.min(200, Math.max(80, viewHeight * 0.14));
  if (topY >= renderedTop + margin && topY + viewHeight <= renderedBottom - margin) return;
  renderCodeWindow();
}

function scheduleCodeWindow() {
  const cv = codeView;
  if (state.view !== "code" || !cv.file || cv.frame) return;
  cv.frame = window.requestAnimationFrame(() => {
    cv.frame = 0;
    if (state.view !== "code" || !cv.file) return;
    maybeUpdateCodeWindow();
  });
}

function handleCodeViewportResize() {
  const cv = codeView;
  if (!cv.file || state.view !== "code" || !cv.rendered) return;
  const sc = els.codeScroll;
  const width = sc.clientWidth;
  const height = sc.clientHeight;
  if (!width || !height) return;
  const widthChanged = Math.abs(width - cv.lastClientWidth) >= 0.5;
  const heightChanged = Math.abs(height - cv.lastClientHeight) >= 0.5;
  if (!widthChanged && !heightChanged) return;
  cv.lastClientWidth = width;
  cv.lastClientHeight = height;
  cv.viewHeight = height;
  if (!widthChanged) {
    renderCodeWindow({ preserveAnchor: true });
    return;
  }
  const topY = Math.max(0, sc.scrollTop - cv.paddingTop);
  const anchorLine = findCodeLineAtY(Math.min(topY, Math.max(0, cv.totalHeight - 0.01)));
  const anchorHeight = cv.heights[anchorLine] || 1;
  const anchorFraction = Math.max(0, Math.min(1, (topY - cv.offsets[anchorLine]) / anchorHeight));
  measureCodeMetrics();
  estimateCodeHeights({ preserveCurrent: false });
  recomputeCodeOffsets();
  cv.rendered = false;
  renderCodeWindow({ preserveAnchor: false, force: true });
  const maxScroll = Math.max(0, sc.scrollHeight - sc.clientHeight);
  const desired =
    cv.paddingTop +
    cv.offsets[anchorLine] +
    anchorFraction * cv.heights[anchorLine];
  sc.scrollTop = Math.max(0, Math.min(maxScroll, desired));
  renderCodeWindow({ preserveAnchor: true, force: true });
}

function renderCode(file) {
  const cv = codeView;
  if (cv.frame) {
    window.cancelAnimationFrame(cv.frame);
    cv.frame = 0;
  }
  cv.file = file;
  cv.rendered = false;
  cv.start = 0;
  cv.end = 0;
  els.codeScroll.scrollTop = 0;
  els.codeScroll.scrollLeft = 0;
  els.codeView.replaceChildren();
  els.codeView.style.minWidth = "";
  const n = file.html.length;
  cv.cols = new Uint16Array(n);
  let widest = 0;
  for (let i = 0; i < n; i++) {
    const cols = Math.min(65535, plainTextColumns(file.html[i] || ""));
    cv.cols[i] = cols;
    if (cols > widest) widest = cols;
  }
  cv.widestCols = widest;
  measureCodeMetrics();
  cv.heights = new Float32Array(n);
  cv.heights.fill(cv.baseHeight);
  cv.offsets = new Float64Array(n + 1);
  recomputeCodeOffsets();
  cv.lastClientWidth = els.codeScroll.clientWidth;
  cv.lastClientHeight = els.codeScroll.clientHeight;
  renderCodeWindow({ preserveAnchor: false, force: true });
  if (cv.narrow && n > 0) {
    estimateCodeHeights();
    recomputeCodeOffsets();
    applyCodeSpacers();
  }
  updateCodeMinWidth();
  if (state.focusLine !== null) {
    scrollToLine(state.focusLine);
  } else {
    els.codeScroll.scrollTop = 0;
    cv.rendered = false;
    renderCodeWindow({ preserveAnchor: false, force: true });
  }
}

function scrollToLine(line) {
  const cv = codeView;
  if (!cv.file || !cv.file.html.length) return;
  const index = Math.max(0, Math.min(cv.file.html.length - 1, (Number(line) || 1) - 1));
  const sc = els.codeScroll;
  if (!sc.clientHeight) return;
  for (let pass = 0; pass < 3; pass++) {
    const maxScroll = Math.max(0, sc.scrollHeight - sc.clientHeight);
    const wanted =
      cv.paddingTop +
      cv.offsets[index] -
      sc.clientHeight / 2 +
      cv.heights[index] / 2;
    sc.scrollTop = Math.max(0, Math.min(maxScroll, wanted));
    if (pass === 0) cv.rendered = false;
    renderCodeWindow({ preserveAnchor: pass > 0, force: true });
  }
}

/** Read the read-only viewport so edit mode can open on the same lines. */
function getEditorEntryPosition() {
  const fallbackLine = state.targetLine ?? state.range?.[0] ?? state.focusLine ?? 1;
  if (state.view !== "code" || !state.file) return { topLine: fallbackLine, cursorLine: fallbackLine };
  const rows = els.codeView.querySelectorAll(".code-row");
  if (rows.length === 0) return { topLine: fallbackLine, cursorLine: fallbackLine };
  const scrollerRect = els.codeScroll.getBoundingClientRect();
  const viewportTop = scrollerRect.top + 1;
  let topLine = Number(rows[0].dataset.line) || 1;
  for (const row of rows) {
    const rect = row.getBoundingClientRect();
    if (rect.bottom > viewportTop) {
      topLine = Number(row.dataset.line) || topLine;
      break;
    }
  }
  // Keep the URL target as the cursor when it is still on screen; otherwise
  // put the cursor on the first visible line so editing never scrolls away.
  let cursorLine = topLine;
  const focusLine = state.targetLine ?? state.range?.[0] ?? state.focusLine;
  if (focusLine) {
    const focusRow = els.codeView.querySelector(`.code-row[data-line="${Number(focusLine)}"]`);
    if (focusRow) {
      const rect = focusRow.getBoundingClientRect();
      if (rect.bottom > scrollerRect.top && rect.top < scrollerRect.bottom) cursorLine = Number(focusLine);
    }
  }
  return { topLine, cursorLine };
}

async function openFile(options) {
  const {
    repo = state.repo,
    path,
    line = null,
    lines = null,
    q = state.query,
    push = false,
    replace = false,
    source = "user",
    skipLeave = false,
  } = options || {};
  if (!repo) {
    toast("请先选择一个仓库", "error");
    return false;
  }
  if (!path) return false;
  if (!skipLeave && state.editor.active) {
    if (!(await leaveEditorForNavigation(true))) return false;
  }

  let repoChanged = false;
  if (repo !== state.repo) {
    if (!(await leaveEditorForNavigation(true))) return false;
    state.repo = repo;
    els.repoSelect.value = repo;
    resetRepoContext();
    repoChanged = true;
    await loadTreeRoot(true);
  }

  const parsedLine = parsePositiveInt(line);
  const parsedRange = parseLinesParam(lines);
  const cleanQ = String(q ?? "").trim().slice(0, 160);
  const seq = ++state.openSeq;
  state.lastOpenRequest = {
    repo,
    path,
    line: parsedLine,
    lines: parsedRange,
    q: cleanQ,
    push,
    replace,
    source,
  };
  state.path = path;
  state.targetLine = parsedLine;
  state.range = parsedRange;
  state.focusLine = parsedLine ?? parsedRange?.[0] ?? null;
  state.query = cleanQ;
  state.file = null;
  hidePopover();
  closeSidebarIfNarrow();

  state.view = "loading";
  setView("loading");
  els.loadingLabel.textContent = `正在用 limn-hl 渲染 ${basename(path)}…`;
  updateStatus();

  try {
    const data = await api("/api/file", { repo, path, q: cleanQ });
    if (seq !== state.openSeq) return false;
    state.file = data;
    state.path = data.path;
    state.query = data.q || "";
    const normalized = normalizeSelection(data, parsedLine, parsedRange, state.query);
    state.targetLine = normalized.targetLine;
    state.range = normalized.range;
    state.focusLine = normalized.focusLine;

    setView("code");
    updateFileToolbar();
    renderCode(data);
    updateStatus();
    resetEditButton();
    rememberRecent();
    void revealInTree(data.path);

    if (normalized.adjusted) {
      toast(`定位超出文件范围（共 ${data.lineCount} 行），已调整到最近的有效行`, "", 3600);
    }

    if (push) syncUrl("push");
    else if (replace || normalized.adjusted) syncUrl("replace");

    refreshInspectorAfterFileChange();
    if (state.doc.open) markActiveDocRef();
    return true;
  } catch (error) {
    if (seq !== state.openSeq) return false;
    state.file = null;
    state.lastError = { kind: "file", request: { ...state.lastOpenRequest } };
    showFileError(error);
    if (push) syncUrl("push");
    else if (replace) syncUrl("replace");
    return false;
  }
}

function showFileError(error) {
  state.view = "error";
  setView("error");
  els.fileToolbar.hidden = true;
  const status = error.status || 0;
  let title = "这个位置打不开";
  if (error.code === "outside_repo") title = "路径越过了仓库边界";
  else if (status === 404) title = "文件不存在";
  else if (status === 403) title = "这个路径不允许访问";
  else if (error.code === "binary_file") title = "这是二进制文件";
  else if (status === 413) title = "文件太大，暂不预览";
  else if (status === 0) title = "连接不上本地服务";
  els.errorCode.textContent = status ? `HTTP ${status}` : "OFFLINE";
  els.errorTitle.textContent = title;
  els.errorMessage.textContent = error.message || "未知错误";
  els.statusLang.textContent = "ERR";
  els.statusPrimary.textContent = `打开失败 · ${state.path}`;
  updateStatus();
  els.errorRetryBtn.hidden = false;
}

function retryLastOpen() {
  if (!state.lastError) {
    boot();
    return;
  }
  if (state.lastError.kind === "boot") {
    boot();
    return;
  }
  const req = state.lastError.request;
  if (!req) return;
  openFile({ ...req, push: false, replace: true, skipLeave: true });
}

async function clearQueryHighlight() {
  if (!state.file || !state.query) return;
  const req = {
    path: state.path,
    line: state.targetLine,
    lines: state.range,
    q: "",
    push: false,
    replace: true,
    source: "clear-q",
  };
  await openFile(req);
}

/* ------------------------------ code symbol click ------------------------------ */

function extractSymbolAt(text, index) {
  if (!text) return null;
  if (index >= text.length) index = text.length - 1;
  if (index < 0) return null;
  const isWord = (ch) => /[\p{L}\p{N}_$]/u.test(ch);
  if (!isWord(text[index])) {
    if (index > 0 && isWord(text[index - 1])) index -= 1;
    else return null;
  }
  let start = index;
  let end = index + 1;
  while (start > 0 && isWord(text[start - 1])) start -= 1;
  while (end < text.length && isWord(text[end])) end += 1;
  const word = text.slice(start, end);
  if (!word || word.length > 120) return null;
  if (!/^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(word)) return null;
  if (STOP_WORDS.has(word)) return null;
  return word;
}

function clickPointOffset(event, lineEl) {
  let node = null;
  let offset = 0;
  if (document.caretRangeFromPoint) {
    const range = document.caretRangeFromPoint(event.clientX, event.clientY);
    if (range && lineEl.contains(range.startContainer)) {
      node = range.startContainer;
      offset = range.startOffset;
    }
  } else if (document.caretPositionFromPoint) {
    const pos = document.caretPositionFromPoint(event.clientX, event.clientY);
    if (pos && lineEl.contains(pos.offsetNode)) {
      node = pos.offsetNode;
      offset = pos.offset;
    }
  }
  if (!node) return -1;
  try {
    const pre = document.createRange();
    pre.selectNodeContents(lineEl);
    pre.setEnd(node, offset);
    return pre.toString().length;
  } catch {
    return -1;
  }
}

function showPopover(token, line, clientX, clientY) {
  state.popover.token = token;
  state.popover.line = line;
  els.symbolName.textContent = token;
  els.popover.hidden = false;
  const width = els.popover.offsetWidth || 224;
  const height = els.popover.offsetHeight || 104;
  let left = clientX - 18;
  let top = clientY + 14;
  left = Math.max(8, Math.min(window.innerWidth - width - 8, left));
  if (top + height > window.innerHeight - 8) top = clientY - height - 12;
  top = Math.max(8, Math.min(window.innerHeight - height - 8, top));
  els.popover.style.left = `${Math.round(left)}px`;
  els.popover.style.top = `${Math.round(top)}px`;
}

function hidePopover() {
  state.popover.token = null;
  state.popover.line = null;
  els.popover.hidden = true;
}

/* ------------------------------ tree explorer ------------------------------ */

function setSidebarOpen(open) {
  state.sidebarOpen = Boolean(open);
  document.body.classList.toggle("sidebar-open", state.sidebarOpen);
  // Desktop docks the explorer as a real column; only the narrow layout uses
  // a scrim-backed drawer.
  els.sidebarScrim.hidden = !(state.sidebarOpen && window.innerWidth <= 980);
  els.sidebarToggle.setAttribute("aria-expanded", String(state.sidebarOpen));
  els.sidebarToggle.setAttribute("aria-label", state.sidebarOpen ? "关闭文件树" : "打开文件树");
  els.sidebarToggle.title = state.sidebarOpen ? "关闭文件树 (/)" : "文件树 (/)";
}

function closeSidebarIfNarrow() {
  if (window.innerWidth <= 980) closeSidebar();
}

function closeSidebar() {
  setSidebarOpen(false);
}

function resetSearch() {
  state.search.q = "";
  state.search.mode = "text";
  state.search.results = [];
  state.search.truncated = false;
  state.search.loading = false;
  state.search.error = "";
  state.search.hasRun = false;
  state.search.seq += 1;
}

function ancestorsOf(filePath) {
  const parts = filePath.split("/");
  parts.pop();
  const out = [];
  let acc = "";
  for (const part of parts) {
    acc = acc ? `${acc}/${part}` : part;
    out.push(acc);
  }
  return out;
}

async function loadTreeRoot(force = false) {
  const generation = ++state.tree.generation;
  state.tree.cache.clear();
  state.tree.expanded.clear();
  state.tree.loading.clear();
  state.tree.filterMode = false;
  state.tree.filterResults = null;
  state.tree.filterError = "";
  state.tree.filterLoading = false;
  if (state.path) for (const dir of ancestorsOf(state.path)) state.tree.expanded.add(dir);
  renderTree();
  const dirs = ["", ...state.tree.expanded];
  await Promise.all(dirs.map((dir) => loadDir(dir, { force, render: false, generation })));
  if (generation !== state.tree.generation) return;
  renderTree();
}

async function loadDir(dirPath, options = {}) {
  const { force = false, render = true, generation = state.tree.generation } = options;
  if (generation !== state.tree.generation) return;
  if (!force && state.tree.cache.has(dirPath)) return;
  if (state.tree.loading.has(dirPath)) return;
  state.tree.loading.add(dirPath);
  if (render) renderTree();
  try {
    const data = await api("/api/tree", { repo: state.repo, path: dirPath });
    if (generation !== state.tree.generation) return;
    state.tree.cache.set(dirPath, { entries: data.entries || [], error: "" });
  } catch (error) {
    if (generation !== state.tree.generation) return;
    state.tree.cache.set(dirPath, { entries: [], error: error.message || "读取目录失败" });
  } finally {
    if (generation === state.tree.generation) {
      state.tree.loading.delete(dirPath);
      if (render) renderTree();
    }
  }
}

async function toggleDir(dirPath) {
  if (state.tree.expanded.has(dirPath)) {
    state.tree.expanded.delete(dirPath);
    renderTree();
    return;
  }
  state.tree.expanded.add(dirPath);
  renderTree();
  if (!state.tree.cache.has(dirPath) && !state.tree.loading.has(dirPath)) {
    await loadDir(dirPath);
  }
}

async function openTreeAt(dirPath) {
  if (!state.repo) return;
  setSidebarOpen(true);
  if (!dirPath) {
    if (!state.tree.cache.has("")) await loadTreeRoot(false);
    return;
  }
  for (const ancestor of ancestorsOf(`${dirPath}/x`)) {
    state.tree.expanded.add(ancestor);
  }
  if (!state.tree.cache.has("")) {
    await loadDir("", { render: false });
  }
  await Promise.all([...state.tree.expanded].map((dir) => (state.tree.cache.has(dir) ? Promise.resolve() : loadDir(dir, { render: false }))));
  renderTree();
  window.requestAnimationFrame(() => {
    const target = [...els.tree.querySelectorAll(".tree-item")].find((node) => node.dataset.path === dirPath);
    if (target) target.scrollIntoView({ block: "nearest" });
  });
}

async function revealInTree(filePath) {
  if (!filePath || state.tree.filterMode) return;
  const ancestors = ancestorsOf(filePath);
  let changed = false;
  for (const dir of ancestors) {
    if (!state.tree.expanded.has(dir)) {
      state.tree.expanded.add(dir);
      changed = true;
    }
  }
  const missing = ancestors.filter((dir) => !state.tree.cache.has(dir));
  if (missing.length > 0) {
    const generation = state.tree.generation;
    await Promise.all(missing.map((dir) => loadDir(dir, { render: false, generation })));
    if (generation !== state.tree.generation) return;
    changed = true;
  }
  if (changed) {
    renderTree();
  } else {
    for (const item of els.tree.querySelectorAll(".tree-item")) {
      const active = item.dataset.type === "file" && item.dataset.path === filePath;
      item.classList.toggle("active", active);
      if (active) item.setAttribute("aria-current", "location");
      else item.removeAttribute("aria-current");
    }
  }
  window.requestAnimationFrame(() => {
    const active = els.tree.querySelector(".tree-item.active");
    if (active) active.scrollIntoView({ block: "nearest" });
  });
}

function makeTreeItem(entry, depth, options = {}) {
  const isDir = entry.type === "dir";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "tree-item" + (isDir ? " is-dir" : "");
  button.dataset.path = entry.path;
  button.dataset.type = entry.type;
  button.style.setProperty("--depth", String(depth));

  if (isDir) {
    button.classList.toggle("is-open", state.tree.expanded.has(entry.path));
    button.setAttribute("aria-expanded", state.tree.expanded.has(entry.path) ? "true" : "false");
  } else if (entry.path === state.path && !options.fromFilter) {
    button.classList.add("active");
    button.setAttribute("aria-current", "location");
  }

  const caret = document.createElement("span");
  caret.className = "tree-caret";
  if (isDir) caret.innerHTML = ICONS.chevron;
  const icon = fileIcon(entry.type);
  const name = document.createElement("span");
  name.className = "tree-name";
  if (options.fromFilter) {
    name.append(markMatches(entry.path, options.query || ""));
    button.title = entry.path;
  } else {
    name.textContent = options.label || entry.name;
    button.title = entry.path;
  }
  button.append(caret, icon, name);
  return button;
}

function appendTreeEntries(container, dirPath, depth, generation) {
  const cached = state.tree.cache.get(dirPath);
  if (!cached) {
    if (state.tree.loading.has(dirPath)) {
      const loading = document.createElement("div");
      loading.className = "tree-loading";
      loading.style.setProperty("--depth", String(depth));
      loading.style.paddingLeft = `${12 + depth * 14}px`;
      loading.textContent = "用 fd 读取…";
      container.append(loading);
    }
    return;
  }
  if (cached.error) {
    const error = document.createElement("div");
    error.className = "tree-empty";
    error.textContent = `读取失败：${cached.error}`;
    container.append(error);
    return;
  }
  if (cached.entries.length === 0 && depth === 0) {
    const empty = document.createElement("div");
    empty.className = "tree-empty";
    empty.textContent = "这个目录里没有可显示的文件。";
    container.append(empty);
    return;
  }
  for (const entry of cached.entries) {
    const button = makeTreeItem(entry, depth);
    if (entry.type === "dir") {
      button.addEventListener("click", () => {
        if (generation !== state.tree.generation) return;
        void toggleDir(entry.path);
      });
    } else {
      button.addEventListener("click", () => {
        if (generation !== state.tree.generation) return;
        openFile({ path: entry.path, line: null, lines: null, q: "", push: true, source: "tree" });
      });
    }
    container.append(button);
    if (entry.type === "dir" && state.tree.expanded.has(entry.path)) {
      const children = document.createElement("div");
      children.className = "tree-children";
      container.append(children);
      appendTreeEntries(children, entry.path, depth + 1, generation);
      if (!state.tree.cache.has(entry.path) && !state.tree.loading.has(entry.path)) {
        void loadDir(entry.path);
      }
    }
  }
}

function renderTree() {
  const tree = state.tree;
  els.sidebarRepoName.textContent = state.repo || "仓库";
  els.tree.replaceChildren();

  if (!state.repo) {
    els.treeMeta.textContent = "尚未选择仓库";
    const empty = document.createElement("div");
    empty.className = "tree-empty";
    empty.textContent = "启动时用 --workspace 或 CODEVIEW_REPOS 指定代码所在的位置。";
    els.tree.append(empty);
    return;
  }

  if (tree.filterMode) {
    if (tree.filterLoading) els.treeMeta.textContent = "fd 正在过滤路径…";
    else if (tree.filterError) els.treeMeta.textContent = "fd 过滤失败";
    else {
      const count = tree.filterResults ? tree.filterResults.length : 0;
      els.treeMeta.textContent = `${count} 个匹配${tree.filterTruncated ? " · 已截断" : ""} · fd`;
    }
    if (tree.filterLoading) {
      const loading = document.createElement("div");
      loading.className = "tree-loading";
      loading.textContent = "用 fd 搜索当前仓库…";
      els.tree.append(loading);
      return;
    }
    if (tree.filterError) {
      const error = document.createElement("div");
      error.className = "tree-empty";
      error.textContent = tree.filterError;
      els.tree.append(error);
      return;
    }
    const files = tree.filterResults || [];
    if (files.length === 0) {
      const empty = document.createElement("div");
      empty.className = "tree-empty";
      empty.textContent = "没有匹配的路径。试试更短的片段，例如 “server” 或 “.ts”。";
      els.tree.append(empty);
      return;
    }
    const generation = tree.generation;
    for (const file of files) {
      const entry = { path: file, name: basename(file), type: "file" };
      const button = makeTreeItem(entry, 0, { fromFilter: true, query: els.treeFilter.value.trim() });
      button.addEventListener("click", () => {
        if (generation !== tree.generation) return;
        openFile({ path: file, line: null, lines: null, q: "", push: true, source: "tree-filter" });
      });
      els.tree.append(button);
    }
    if (tree.filterTruncated) {
      const more = document.createElement("div");
      more.className = "tree-more";
      more.textContent = "仅显示前 300 项，继续输入可以缩小范围。";
      els.tree.append(more);
    }
    return;
  }

  const root = tree.cache.get("");
  if (!root) {
    els.treeMeta.textContent = tree.loading.has("") ? "用 fd 读取根目录…" : "准备读取…";
    const loading = document.createElement("div");
    loading.className = "tree-loading";
    loading.textContent = tree.loading.has("") ? "用 fd 读取…" : "等待文件树…";
    els.tree.append(loading);
    return;
  }
  if (root.error) {
    els.treeMeta.textContent = "文件树读取失败";
    const error = document.createElement("div");
    error.className = "tree-empty";
    error.textContent = root.error;
    els.tree.append(error);
    return;
  }
  els.treeMeta.textContent = `${state.repo} · 懒加载目录`;
  appendTreeEntries(els.tree, "", 0, tree.generation);
}

function scheduleTreeFilter() {
  window.clearTimeout(state.tree.filterTimer);
  state.tree.filterTimer = window.setTimeout(() => {
    void applyTreeFilter();
  }, 160);
}

async function applyTreeFilter() {
  const query = els.treeFilter.value.trim();
  const tree = state.tree;
  if (!state.repo) return;
  const seq = ++tree.filterSeq;
  if (!query) {
    tree.filterMode = false;
    tree.filterLoading = false;
    tree.filterError = "";
    tree.filterResults = null;
    if (!tree.cache.has("") && !tree.loading.has("")) await loadTreeRoot(false);
    else renderTree();
    return;
  }
  tree.filterMode = true;
  tree.filterLoading = true;
  tree.filterError = "";
  renderTree();
  try {
    const data = await api("/api/files", { repo: state.repo, q: query, limit: 300 });
    if (seq !== tree.filterSeq) return;
    tree.filterResults = data.files || [];
    tree.filterTruncated = Boolean(data.truncated);
  } catch (error) {
    if (seq !== tree.filterSeq) return;
    tree.filterError = error.message || "fd 过滤失败";
    tree.filterResults = [];
  } finally {
    if (seq === tree.filterSeq) {
      tree.filterLoading = false;
      renderTree();
    }
  }
}

/* ------------------------------ quick open palette ------------------------------ */

function paletteFilesLabel() {
  const p = state.palette;
  if (p.loading) return "用 fd 搜索当前仓库…";
  if (p.error) return "fd 搜索失败";
  if (p.items.length === 0) return "没有匹配的路径";
  return `${p.items.length} 项${p.truncated ? " · 仅前 120 项，继续输入缩小范围" : ""} · fd`;
}

function renderPalette() {
  const p = state.palette;
  els.paletteLabel.textContent = paletteFilesLabel();
  els.paletteRepoLabel.textContent = state.repo ? `${state.repo}` : "—";
  els.paletteResults.replaceChildren();

  if (p.loading) {
    const loading = document.createElement("div");
    loading.className = "palette-empty";
    loading.textContent = "用 fd 搜索当前仓库…";
    els.paletteResults.append(loading);
    return;
  }
  if (p.error) {
    const error = document.createElement("div");
    error.className = "panel-error";
    error.textContent = p.error;
    els.paletteResults.append(error);
    return;
  }
  if (p.items.length === 0) {
    const empty = document.createElement("div");
    empty.className = "palette-empty";
    empty.textContent = "没有找到匹配路径。试试文件名的一部分，例如 server 或 .ts。";
    els.paletteResults.append(empty);
    return;
  }

  p.items.forEach((file, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "palette-item" + (index === p.active ? " is-active" : "");
    button.dataset.index = String(index);
    button.setAttribute("role", "option");
    button.setAttribute("aria-selected", index === p.active ? "true" : "false");
    button.innerHTML = ICONS.file;
    const text = document.createElement("span");
    text.className = "palette-text";
    const name = document.createElement("span");
    name.className = "palette-name";
    const dir = document.createElement("span");
    dir.className = "palette-dir";
    const dirPath = dirname(file);
    name.textContent = basename(file);
    dir.textContent = dirPath ? `  ${dirPath}/` : "";
    text.append(name, dir);
    button.append(text);
    button.addEventListener("mouseenter", () => {
      if (p.active !== index) {
        p.active = index;
        updatePaletteActive();
      }
    });
    button.addEventListener("click", () => selectPaletteItem(index));
    els.paletteResults.append(button);
  });
}

function updatePaletteActive() {
  const p = state.palette;
  const nodes = [...els.paletteResults.querySelectorAll(".palette-item")];
  for (const node of nodes) {
    const isActive = Number(node.dataset.index) === p.active;
    node.classList.toggle("is-active", isActive);
    node.setAttribute("aria-selected", isActive ? "true" : "false");
    if (isActive) node.scrollIntoView({ block: "nearest" });
  }
}

async function loadPaletteFiles(query) {
  const p = state.palette;
  const seq = ++p.seq;
  p.loading = true;
  p.error = "";
  renderPalette();
  try {
    const data = await api("/api/files", { repo: state.repo, q: query, limit: 120 });
    if (seq !== p.seq) return;
    p.items = data.files || [];
    p.truncated = Boolean(data.truncated);
    p.active = 0;
  } catch (error) {
    if (seq !== p.seq) return;
    p.items = [];
    p.truncated = false;
    p.error = error.message || "fd 搜索失败";
  } finally {
    if (seq === p.seq) {
      p.loading = false;
      renderPalette();
    }
  }
}

function openPalette() {
  if (state.repos.length === 0) {
    toast("还没有可用仓库，请用 --workspace 或 CODEVIEW_REPOS 启动服务", "error");
    return;
  }
  if (state.editor.active) {
    toast("请先保存或退出编辑模式，再跳转到其他文件");
    return;
  }
  closeSidebarIfNarrow();
  hidePopover();
  const p = state.palette;
  p.open = true;
  p.items = [];
  p.active = 0;
  p.loading = true;
  p.error = "";
  p.truncated = false;
  els.paletteBackdrop.hidden = false;
  els.paletteInput.value = "";
  renderPalette();
  window.setTimeout(() => els.paletteInput.focus(), 0);
  void loadPaletteFiles("");
}

function closePalette() {
  const p = state.palette;
  p.open = false;
  p.seq += 1;
  window.clearTimeout(p.timer);
  els.paletteBackdrop.hidden = true;
}

function selectPaletteItem(index) {
  const file = state.palette.items[index];
  if (!file) return;
  closePalette();
  openFile({ path: file, line: null, lines: null, q: "", push: true, source: "palette" });
}

/* ------------------------------ search panel ------------------------------ */

const MODE_LABEL = { text: "文本", defs: "查定义", refs: "查引用" };

function searchPanelHtml() {
  return `
    <form class="search-form" id="search-form" autocomplete="off">
      <div class="search-input-wrap">
        ${ICONS.search}
        <input id="search-input" type="text" placeholder="关键词或符号名…" aria-label="搜索代码" spellcheck="false" autocapitalize="off">
      </div>
      <div class="search-controls">
        <select id="search-mode" aria-label="搜索模式">
          <option value="text">文本 · rg -F</option>
          <option value="defs">查定义</option>
          <option value="refs">查引用</option>
        </select>
        <button class="primary-btn compact" type="submit">搜索</button>
      </div>
    </form>
    <p class="panel-note" id="search-summary"></p>
    <div id="search-results"></div>
  `;
}

function renderSearchPanel() {
  els.inspectorBody.innerHTML = searchPanelHtml();
  const form = $("search-form");
  const input = $("search-input");
  const mode = $("search-mode");
  if (!form || !input || !mode) return;
  const draft = state.search.q || state.query || "";
  input.value = draft;
  mode.value = state.search.mode || "text";

  input.addEventListener("input", () => {
    state.search.q = input.value;
  });
  mode.addEventListener("change", () => {
    state.search.mode = mode.value;
    const q = input.value.trim();
    if (q && state.search.hasRun) void runSearch(q, mode.value);
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const q = input.value.trim();
    if (!q) {
      input.focus();
      toast("请输入要搜索的关键词或符号");
      return;
    }
    void runSearch(q, mode.value);
  });

  renderSearchResults();
}

function renderSearchResults() {
  const summary = $("search-summary");
  const box = $("search-results");
  if (!summary || !box) return;
  const s = state.search;

  if (!s.hasRun && !s.loading && !s.error) {
    summary.textContent = "文本模式按字面匹配；定义与引用会按符号边界匹配并优先当前文件。";
    box.innerHTML = `<div class="panel-empty"><b>还没有搜索</b>输入关键词或点击代码里的符号。</div>`;
    return;
  }
  if (s.loading) {
    summary.textContent = `正在用 rg 搜索 ${s.q}…`;
    box.innerHTML = `<div class="panel-loading">正在用 rg 搜索当前仓库…</div>`;
    return;
  }
  if (s.error) {
    summary.textContent = `搜索 ${s.q} 失败`;
    box.innerHTML = "";
    const error = document.createElement("div");
    error.className = "panel-error";
    error.textContent = s.error;
    box.append(error);
    return;
  }

  const count = s.results.length;
  summary.textContent = `${s.q} · ${MODE_LABEL[s.mode] || s.mode} · ${count} 条${s.truncated ? "（已截断）" : ""}`;
  box.replaceChildren();

  if (count === 0) {
    const empty = document.createElement("div");
    empty.className = "panel-empty";
    const title = document.createElement("b");
    title.textContent = "没有找到结果";
    const hint = document.createElement("span");
    if (s.mode === "defs") hint.textContent = "可能是动态定义或非标准写法，切换到“文本”模式再搜一次。";
    else if (s.mode === "refs") hint.textContent = "确认符号拼写，或切换到“文本”模式扩大范围。";
    else hint.textContent = "文本模式按字面匹配，试试更短的关键词或另一段代码。";
    empty.append(title, hint);
    box.append(empty);
    return;
  }

  const list = document.createElement("div");
  list.className = "result-list";
  s.results.forEach((hit, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "result-item";
    button.title = `${hit.file}:${hit.line}`;
    const loc = document.createElement("span");
    loc.className = "result-loc";
    const file = document.createElement("span");
    file.className = "result-file";
    file.textContent = hit.file;
    const line = document.createElement("span");
    line.className = "result-line";
    line.textContent = `L${hit.line}`;
    loc.append(file, line);
    const badge = document.createElement("span");
    badge.className = "result-file-badge";
    badge.textContent = hit.file === state.path ? "当前" : (dirname(hit.file) || "根目录");
    const snippet = document.createElement("code");
    snippet.className = "result-snippet";
    snippet.append(markMatches(hit.text.trim(), s.q));
    button.append(loc, badge, snippet);
    button.addEventListener("click", () => openSearchHit(hit, index));
    list.append(button);
  });
  box.append(list);
}

async function runSearch(q, mode = state.search.mode) {
  const clean = String(q || "").trim();
  if (!state.repo) return;
  if (!clean) {
    toast("请输入要搜索的关键词或符号");
    return;
  }
  const s = state.search;
  s.q = clean;
  s.mode = mode === "defs" || mode === "refs" ? mode : "text";
  s.loading = true;
  s.error = "";
  s.hasRun = true;
  const seq = ++s.seq;
  renderSearchResults();
  try {
    const data = await api("/api/search", {
      repo: state.repo,
      q: clean,
      mode: s.mode,
      path: state.path || undefined,
    });
    if (seq !== s.seq) return;
    s.results = data.results || [];
    s.truncated = Boolean(data.truncated);
  } catch (error) {
    if (seq !== s.seq) return;
    s.results = [];
    s.truncated = false;
    s.error = error.message || "rg 搜索失败";
  } finally {
    if (seq === s.seq) {
      s.loading = false;
      renderSearchResults();
    }
  }
}

function openSearchHit(hit, index) {
  const s = state.search;
  const q = s.q || state.query;
  openFile({
    path: hit.file,
    line: hit.line,
    lines: null,
    q,
    push: true,
    source: "search",
  });
}

/* ------------------------------ git panels ------------------------------ */

function scopeButtons(kind, currentScope, currentPath) {
  const wrap = document.createElement("div");
  wrap.className = "panel-actions";
  const fileBtn = document.createElement("button");
  fileBtn.type = "button";
  fileBtn.className = "secondary-btn" + (currentScope === "file" ? " is-active" : "");
  fileBtn.textContent = currentPath ? `当前文件 · ${basename(currentPath)}` : "当前文件";
  fileBtn.disabled = !state.file || !currentPath;
  fileBtn.title = currentPath || "先打开一个文件";
  fileBtn.addEventListener("click", () => {
    if (kind === "diff") void loadDiff("file");
    else void loadLog("file");
  });
  const repoBtn = document.createElement("button");
  repoBtn.type = "button";
  repoBtn.className = "secondary-btn" + (currentScope === "repo" ? " is-active" : "");
  repoBtn.textContent = "整仓";
  repoBtn.addEventListener("click", () => {
    if (kind === "diff") void loadDiff("repo");
    else void loadLog("repo");
  });
  wrap.append(fileBtn, repoBtn);
  return wrap;
}

function inspectorHeading(title, detail) {
  const wrap = document.createElement("div");
  wrap.className = "panel-heading";
  const h = document.createElement("h3");
  h.textContent = title;
  wrap.append(h);
  if (detail) {
    const span = document.createElement("span");
    span.className = "panel-count";
    span.textContent = detail;
    wrap.append(span);
  }
  return wrap;
}

function renderDiffPanel() {
  const d = state.diff;
  els.inspectorBody.replaceChildren();
  const scope = d?.scope || (state.file ? "file" : "repo");
  const detail = d?.data && d.data.available && d.data.diff ? `${d.data.files.length} 个文件` : "";
  els.inspectorBody.append(inspectorHeading("工作区变更", detail));
  els.inspectorBody.append(scopeButtons("diff", scope, state.path));

  if (!d) {
    const loading = document.createElement("div");
    loading.className = "panel-loading";
    loading.textContent = "正在读取 git diff…";
    els.inspectorBody.append(loading);
    return;
  }
  if (d.loading) {
    const loading = document.createElement("div");
    loading.className = "panel-loading";
    loading.textContent = "正在读取 git diff…";
    els.inspectorBody.append(loading);
    return;
  }
  if (d.error) {
    const error = document.createElement("div");
    error.className = "panel-error";
    error.textContent = d.error;
    els.inspectorBody.append(error);
    return;
  }
  const data = d.data;
  if (!data || !data.available) {
    const empty = document.createElement("div");
    empty.className = "panel-empty";
    const title = document.createElement("b");
    title.textContent = "没有 git 变更可看";
    const text = document.createElement("span");
    text.textContent = (data && data.reason) || "当前仓库不是 git 仓库。";
    empty.append(title, text);
    els.inspectorBody.append(empty);
    return;
  }
  if (data.untracked) {
    const note = document.createElement("p");
    note.className = "panel-note";
    note.textContent = "这个文件还没有被 git 跟踪，所以 diff 为空。将它 git add 之后，这里会显示改动。";
    els.inspectorBody.append(note);
  }
  if (!data.diff) {
    const empty = document.createElement("div");
    empty.className = "panel-empty";
    const title = document.createElement("b");
    title.textContent = "工作区干净";
    const text = document.createElement("span");
    text.textContent = `没有未提交的改动${scope === "file" ? "（当前文件）" : ""}。`;
    empty.append(title, text);
    els.inspectorBody.append(empty);
    return;
  }

  const wrap = document.createElement("div");
  wrap.className = "diff-wrap";
  const meta = document.createElement("div");
  meta.className = "diff-meta-row";
  const left = document.createElement("span");
  left.textContent = data.files.slice(0, 3).join(" · ") + (data.files.length > 3 ? ` +${data.files.length - 3}` : "");
  const right = document.createElement("span");
  right.textContent = "与 HEAD 比较";
  meta.append(left, right);
  const pre = document.createElement("pre");
  pre.className = "diff-pre";
  for (const line of data.diff.split("\n")) {
    const span = document.createElement("span");
    let cls = "diff-line context";
    if (line.startsWith("diff --git") || line.startsWith("index ") || line.startsWith("--- ") || line.startsWith("+++ ") || line.startsWith("new file") || line.startsWith("deleted file") || line.startsWith("similarity") || line.startsWith("rename ")) cls = "diff-line file";
    else if (line.startsWith("@@")) cls = "diff-line hunk";
    else if (line.startsWith("+")) cls = "diff-line add";
    else if (line.startsWith("-")) cls = "diff-line del";
    span.className = cls;
    span.textContent = line;
    pre.append(span);
  }
  wrap.append(meta, pre);
  els.inspectorBody.append(wrap);
}

async function loadDiff(scopePref) {
  if (!state.repo) return;
  const scope = scopePref === "file" && state.file && state.path ? "file" : "repo";
  const seq = ++state.gitSeq;
  state.diff = { loading: true, scope, data: null, error: "" };
  if (state.inspectorTab === "diff") {
    els.inspectorSub.textContent = scope === "file" ? `git diff · ${state.path}` : "git diff · 整个仓库";
    renderDiffPanel();
  }
  try {
    const data = await api("/api/git", {
      repo: state.repo,
      view: "diff",
      path: scope === "file" ? state.path : undefined,
    });
    if (seq !== state.gitSeq) return;
    state.diff = { loading: false, scope, data, error: "" };
  } catch (error) {
    if (seq !== state.gitSeq) return;
    state.diff = { loading: false, scope, data: null, error: error.message || "git diff 失败" };
  }
  if (state.inspectorOpen && state.inspectorTab === "diff") renderDiffPanel();
}

function renderLogPanel() {
  const l = state.log;
  els.inspectorBody.replaceChildren();
  const scope = l?.scope || (state.file ? "file" : "repo");
  const detail = l?.data && l.data.available ? `${l.data.commits.length} 条` : "";
  els.inspectorBody.append(inspectorHeading("最近提交", detail));
  els.inspectorBody.append(scopeButtons("log", scope, state.path));

  if (!l || l.loading) {
    const loading = document.createElement("div");
    loading.className = "panel-loading";
    loading.textContent = "正在读取 git log…";
    els.inspectorBody.append(loading);
    return;
  }
  if (l.error) {
    const error = document.createElement("div");
    error.className = "panel-error";
    error.textContent = l.error;
    els.inspectorBody.append(error);
    return;
  }
  const data = l.data;
  if (!data || !data.available) {
    const empty = document.createElement("div");
    empty.className = "panel-empty";
    const title = document.createElement("b");
    title.textContent = "没有提交记录可看";
    const text = document.createElement("span");
    text.textContent = (data && data.reason) || "当前仓库不是 git 仓库。";
    empty.append(title, text);
    els.inspectorBody.append(empty);
    return;
  }
  if (data.commits.length === 0) {
    const empty = document.createElement("div");
    empty.className = "panel-empty";
    const title = document.createElement("b");
    title.textContent = "还没有提交";
    const text = document.createElement("span");
    text.textContent = scope === "file" ? "这个文件还没有进入 git 历史。" : "仓库刚刚初始化，还没有 commit。";
    empty.append(title, text);
    els.inspectorBody.append(empty);
    return;
  }
  const list = document.createElement("div");
  list.className = "log-list";
  const q = state.search.q || "";
  for (const commit of data.commits) {
    const item = document.createElement("article");
    item.className = "log-item";
    const top = document.createElement("div");
    top.className = "log-top";
    const hash = document.createElement("span");
    hash.className = "log-hash";
    hash.textContent = commit.shortHash;
    hash.title = commit.hash;
    const author = document.createElement("span");
    author.textContent = commit.author;
    const date = document.createElement("span");
    date.className = "log-date";
    date.textContent = commit.date;
    top.append(hash, author, date);
    const subject = document.createElement("p");
    subject.className = "log-subject";
    subject.append(markMatches(commit.subject, q && state.search.mode !== "text" ? q : ""));
    item.append(top, subject);
    list.append(item);
  }
  els.inspectorBody.append(list);
}

async function loadLog(scopePref) {
  if (!state.repo) return;
  const scope = scopePref === "file" && state.file && state.path ? "file" : "repo";
  const seq = ++state.gitSeq;
  state.log = { loading: true, scope, data: null, error: "" };
  if (state.inspectorTab === "log") {
    els.inspectorSub.textContent = scope === "file" ? `git log · ${state.path}` : "git log · 整个仓库";
    renderLogPanel();
  }
  try {
    const data = await api("/api/git", {
      repo: state.repo,
      view: "log",
      path: scope === "file" ? state.path : undefined,
    });
    if (seq !== state.gitSeq) return;
    state.log = { loading: false, scope, data, error: "" };
  } catch (error) {
    if (seq !== state.gitSeq) return;
    state.log = { loading: false, scope, data: null, error: error.message || "git log 失败" };
  }
  if (state.inspectorOpen && state.inspectorTab === "log") renderLogPanel();
}

function currentFocusLine() {
  if (!state.file) return null;
  return state.targetLine ?? state.range?.[0] ?? (state.query ? state.file.firstMatch : null) ?? 1;
}

function renderBlamePanel() {
  const b = state.blame;
  els.inspectorBody.replaceChildren();
  els.inspectorBody.append(inspectorHeading("行级归因", state.path ? basename(state.path) : ""));
  if (!state.file || !state.path) {
    const empty = document.createElement("div");
    empty.className = "panel-empty";
    const title = document.createElement("b");
    title.textContent = "先打开一个文件";
    const text = document.createElement("span");
    text.textContent = "Blame 会定位当前行（line / lines 参数或 q 的首个命中）。";
    empty.append(title, text);
    els.inspectorBody.append(empty);
    return;
  }
  if (!b || b.loading) {
    const loading = document.createElement("div");
    loading.className = "panel-loading";
    loading.textContent = "正在读取该行的 git blame…";
    els.inspectorBody.append(loading);
    return;
  }
  if (b.error) {
    const error = document.createElement("div");
    error.className = "panel-error";
    error.textContent = b.error;
    els.inspectorBody.append(error);
    return;
  }
  const data = b.data;
  if (!data || !data.available) {
    const empty = document.createElement("div");
    empty.className = "panel-empty";
    const title = document.createElement("b");
    title.textContent = "这一行暂时没有 blame";
    const text = document.createElement("span");
    text.textContent = (data && data.reason) || "文件未提交或不在 git 历史中。";
    empty.append(title, text);
    els.inspectorBody.append(empty);
    return;
  }
  const head = document.createElement("div");
  head.className = "blame-head";
  const badge = document.createElement("span");
  badge.className = "blame-line-badge";
  badge.textContent = `第 ${data.line} 行${data.uncommitted ? " · 未提交" : ""}`;
  const summary = document.createElement("p");
  summary.className = "blame-summary";
  summary.textContent = data.summary || "(无提交说明)";
  const meta = document.createElement("div");
  meta.className = "blame-meta";
  const author = document.createElement("span");
  author.append("作者 ", Object.assign(document.createElement("b"), { textContent: data.author || "未知" }));
  const date = document.createElement("span");
  date.append("日期 ", Object.assign(document.createElement("b"), { textContent: data.date || "—" }));
  const commit = document.createElement("span");
  commit.append("提交 ", Object.assign(document.createElement("b"), { textContent: data.shortCommit || "—" }));
  meta.append(author, date, commit);
  head.append(badge, summary, meta);
  const code = document.createElement("pre");
  code.className = "blame-code";
  const ln = document.createElement("span");
  ln.className = "blame-ln";
  ln.textContent = String(data.line);
  code.append(ln, document.createTextNode(data.content || ""));
  els.inspectorBody.append(head, code);
}

async function loadBlame(lineOverride = null) {
  if (!state.repo) return;
  if (!state.file || !state.path) {
    state.blame = { loading: false, data: null, error: "" };
    renderBlamePanel();
    return;
  }
  const line = parsePositiveInt(lineOverride) ?? currentFocusLine() ?? 1;
  const seq = ++state.gitSeq;
  state.blame = { loading: true, data: null, error: "", line, path: state.path };
  if (state.inspectorTab === "blame") {
    els.inspectorSub.textContent = `git blame · ${state.path}:${line}`;
    renderBlamePanel();
  }
  try {
    const data = await api("/api/git", { repo: state.repo, view: "blame", path: state.path, line });
    if (seq !== state.gitSeq) return;
    state.blame = { loading: false, data, error: "", line, path: state.path };
  } catch (error) {
    if (seq !== state.gitSeq) return;
    state.blame = { loading: false, data: null, error: error.message || "git blame 失败", line, path: state.path };
  }
  if (state.inspectorOpen && state.inspectorTab === "blame") {
    els.inspectorSub.textContent = `git blame · ${state.path}:${line}`;
    renderBlamePanel();
  }
}

/* ------------------------------ inspector shell ------------------------------ */

function updateInspectorTabs() {
  for (const tab of tabButtons) {
    const active = tab.dataset.tab === state.inspectorTab;
    tab.classList.toggle("is-active", active);
    tab.setAttribute("aria-selected", active ? "true" : "false");
  }
}

function openInspector(tab = "search") {
  if (!state.repo) {
    toast("请先选择一个仓库", "error");
    return;
  }
  closeSidebarIfNarrow();
  state.inspectorOpen = true;
  els.inspector.hidden = false;
  els.inspectorToggle.setAttribute("aria-expanded", "true");
  activateInspectorTab(tab);
}

function closeInspector() {
  state.inspectorOpen = false;
  els.inspector.hidden = true;
  els.inspectorToggle.setAttribute("aria-expanded", "false");
}

function activateInspectorTab(tab) {
  const allowed = ["search", "diff", "log", "blame"];
  state.inspectorTab = allowed.includes(tab) ? tab : "search";
  updateInspectorTabs();
  if (state.inspectorTab === "search") {
    els.inspectorSub.textContent = state.path ? `rg · ${state.path}` : `rg · ${state.repo}`;
    renderSearchPanel();
    const input = $("search-input");
    const draft = input ? input.value.trim() : "";
    if (draft && !state.search.hasRun && !state.search.loading) {
      void runSearch(draft, state.search.mode);
    } else if (!state.search.loading && state.search.hasRun) {
      renderSearchResults();
    }
  } else if (state.inspectorTab === "diff") {
    void loadDiff(state.diff?.scope ?? (state.file ? "file" : "repo"));
  } else if (state.inspectorTab === "log") {
    void loadLog(state.log?.scope ?? (state.file ? "file" : "repo"));
  } else if (state.inspectorTab === "blame") {
    els.inspectorSub.textContent = state.path ? `git blame · ${state.path}` : "git blame";
    void loadBlame();
  }
}

function refreshInspectorAfterFileChange() {
  if (!state.inspectorOpen) return;
  const tab = state.inspectorTab;
  if (tab === "search") {
    els.inspectorSub.textContent = state.path ? `rg · ${state.path}` : `rg · ${state.repo}`;
    if (state.search.hasRun && state.search.q) {
      void runSearch(state.search.q, state.search.mode);
    } else {
      const input = $("search-input");
      if (input && document.activeElement !== input) input.value = state.search.q || state.query || "";
      renderSearchResults();
    }
  } else if (tab === "diff") {
    void loadDiff(state.diff?.scope === "repo" ? "repo" : (state.file ? "file" : "repo"));
  } else if (tab === "log") {
    void loadLog(state.log?.scope === "repo" ? "repo" : (state.file ? "file" : "repo"));
  } else if (tab === "blame") {
    void loadBlame();
  }
}

/* ------------------------------ Vim / CodeMirror editor ------------------------------ */

async function enterEditor() {
  if (!state.file || state.view !== "code" || state.editor.loading) return;
  const repoAtStart = state.repo;
  const pathAtStart = state.path;
  const seq = state.openSeq;
  const entryPosition = getEditorEntryPosition();
  const returnScrollTop = els.codeScroll.scrollTop;
  const returnScrollLeft = els.codeScroll.scrollLeft;
  state.editor.loading = true;
  resetEditButton("加载中…");
  try {
    const [raw, module] = await Promise.all([
      api("/api/raw", { repo: repoAtStart, path: pathAtStart }),
      state.editor.module ? Promise.resolve(state.editor.module) : import("/assets/editor.js"),
    ]);
    if (seq !== state.openSeq || state.repo !== repoAtStart || state.path !== pathAtStart || state.view !== "code") {
      return;
    }
    state.editor.module = module;
    state.editor.active = true;
    state.editor.dirty = false;
    state.editor.mtimeMs = raw.mtimeMs;
    state.editor.repo = repoAtStart;
    state.editor.path = pathAtStart;
    state.editor.returnScrollTop = returnScrollTop;
    state.editor.returnScrollLeft = returnScrollLeft;
    els.editorHost.replaceChildren();
    els.editorDirty.hidden = true;
    els.editorSaveBtn.disabled = false;
    els.editorCancelBtn.textContent = "取消";
    hidePopover();
    setView("editor");
    els.editBtn.disabled = true;
    els.editBtn.querySelector("span").textContent = "编辑中";
    updateStatus();

    const mounted = module.mountEditor({
      parent: els.editorHost,
      doc: raw.content,
      path: pathAtStart,
      initialLine: entryPosition.cursorLine,
      initialTopLine: entryPosition.topLine,
      onSave: (text) => saveEditorText(text),
      onDirtyChange: (dirty) => {
        state.editor.dirty = dirty;
        els.editorDirty.hidden = !dirty;
        els.editorCancelBtn.textContent = dirty ? "取消" : "关闭";
        if (state.editor.active) {
          els.statusPrimary.textContent = `编辑 ${state.path}${dirty ? " · 未保存" : ""}`;
        }
      },
      onExit: () => {
        void exitEditor(true);
      },
    });
    state.editor.mounted = mounted;
  } catch (error) {
    console.error(error);
    if (seq === state.openSeq) {
      toast(`编辑器加载失败：${error.message || error}`, "error", 4800);
    }
  } finally {
    state.editor.loading = false;
    if (state.view === "code") resetEditButton("编辑");
  }
}

async function saveEditorText(text) {
  if (!state.editor.active || state.editor.saving) return false;
  const repo = state.editor.repo;
  const path = state.editor.path;
  state.editor.saving = true;
  els.editorSaveBtn.disabled = true;
  els.editorSaveBtn.firstChild.textContent = "保存中… ";
  try {
    const data = await api("/api/file", {}, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        repo,
        path,
        content: text,
        expectedMtimeMs: state.editor.mtimeMs,
      }),
    });
    state.editor.mtimeMs = data.mtimeMs;
    toast("已保存，只读视图与 git diff 已刷新", "good");
    const keepLine = state.editor.mounted?.getCursorLine?.() ?? state.targetLine ?? state.range?.[0] ?? null;
    const keepRange = state.range;
    const keepQ = state.query;
    await exitEditor(false, { keepView: true });
    // Reload the highlighted read-only view from disk.
    await openFile({
      repo,
      path,
      line: keepLine,
      lines: keepRange,
      q: keepQ,
      push: false,
      replace: true,
      skipLeave: true,
      source: "save",
    });
    return true;
  } catch (error) {
    if (error.status === 409) {
      toast("文件在磁盘上已有更新，未覆盖。请先关闭编辑器并重新打开文件。", "error", 5600);
    } else {
      toast(`保存失败：${error.message || error}`, "error", 4800);
    }
    return false;
  } finally {
    state.editor.saving = false;
    if (state.editor.active) {
      els.editorSaveBtn.disabled = false;
      els.editorSaveBtn.firstChild.textContent = "保存 ";
      updateStatus();
    }
  }
}

async function exitEditor(promptIfDirty = true, options = {}) {
  if (!state.editor.active) return true;
  if (state.editor.dirty && promptIfDirty) {
    const ok = window.confirm("当前文件有未保存的修改。放弃修改并返回只读视图吗？");
    if (!ok) return false;
  }
  const mounted = state.editor.mounted;
  const returnScrollTop = state.editor.returnScrollTop;
  const returnScrollLeft = state.editor.returnScrollLeft;
  state.editor.mounted = null;
  state.editor.active = false;
  state.editor.dirty = false;
  state.editor.saving = false;
  els.editorDirty.hidden = true;
  if (mounted && typeof mounted.destroy === "function") mounted.destroy();
  els.editorHost.replaceChildren();
  els.editorSaveBtn.disabled = false;
  els.editorSaveBtn.firstChild.textContent = "保存 ";
  resetEditButton("编辑");
  if (!options.keepView) {
    setView(state.file ? "code" : "welcome");
    if (state.file) {
      updateStatus();
      if (options.restoreScroll !== false) {
        // Cancelling edit should put the reader back exactly where they were.
        window.requestAnimationFrame(() => {
          if (state.view !== "code") return;
          els.codeScroll.scrollTop = returnScrollTop;
          els.codeScroll.scrollLeft = returnScrollLeft;
          codeView.rendered = false;
          renderCodeWindow({ preserveAnchor: false, force: true });
        });
      } else if (state.focusLine !== null) {
        scrollToLine(state.focusLine);
      }
    } else {
      updateStatus();
    }
  }
  return true;
}

async function leaveEditorForNavigation(promptIfDirty = true) {
  if (!state.editor.active) return true;
  return exitEditor(promptIfDirty);
}

/* ------------------------------ event wiring ------------------------------ */

let eventsBound = false;

function bindEvents() {
  if (eventsBound) return;
  eventsBound = true;
  els.jumpKbd.textContent = `${MOD_LABEL}P`;

  window.addEventListener("popstate", () => {
    void handleRoute(false);
  });

  window.addEventListener("beforeunload", (event) => {
    if (state.editor.active && state.editor.dirty) {
      event.preventDefault();
      event.returnValue = "";
    }
  });

  window.addEventListener("resize", () => {
    hidePopover();
    if (state.sidebarOpen) setSidebarOpen(true);
  });

  els.codeScroll.addEventListener("scroll", scheduleCodeWindow, { passive: true });
  if (typeof ResizeObserver !== "undefined" && !codeView.observer) {
    codeView.observer = new ResizeObserver(() => handleCodeViewportResize());
    codeView.observer.observe(els.codeScroll);
  }

  els.brandLink.addEventListener("click", async (event) => {
    event.preventDefault();
    if (!(await leaveEditorForNavigation(true))) return;
    state.path = "";
    state.file = null;
    state.targetLine = null;
    state.range = null;
    state.focusLine = null;
    state.query = "";
    clearDocSelection();
    showWelcome();
    syncUrl("push");
  });

  els.repoSelect.addEventListener("change", () => {
    void switchRepo(els.repoSelect.value);
  });

  els.jumpBtn.addEventListener("click", openPalette);
  els.welcomeOpenBtn.addEventListener("click", openPalette);
  els.welcomeGitBtn.addEventListener("click", () => openInspector("diff"));

  els.inspectorToggle.addEventListener("click", () => {
    if (state.inspectorOpen) closeInspector();
    else openInspector(state.inspectorTab || "search");
  });
  els.inspectorCloseBtn.addEventListener("click", closeInspector);

  initDocWidth();
  bindDocResize();
  els.docToggle.addEventListener("click", async () => {
    if (state.doc.open) { setDocOpen(false); return; }
    setDocOpen(true);
    if (state.doc.path && !state.doc.doc && !state.doc.loading) await loadDoc(state.doc.path);
  });
  els.docCloseBtn.addEventListener("click", () => setDocOpen(false));
  els.docOpenBtn.addEventListener("click", () => { void openDocPath(els.docPathInput.value); });
  els.docExampleBtn.addEventListener("click", () => { void openDocPath(EXAMPLE_DOC_PATH); });
  els.docPathInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") { event.preventDefault(); void openDocPath(els.docPathInput.value); }
  });
  els.welcomeDocBtn?.addEventListener("click", () => { void openDocPath(EXAMPLE_DOC_PATH); });

  for (const tab of tabButtons) {
    tab.addEventListener("click", () => {
      if (!state.inspectorOpen) openInspector(tab.dataset.tab || "search");
      else activateInspectorTab(tab.dataset.tab || "search");
    });
  }

  els.copyLinkBtn.addEventListener("click", () => {
    const url = new URL(buildUrl(), window.location.origin).toString();
    void copyText(url, "已复制直达链接");
  });

  els.copyPathBtn.addEventListener("click", () => {
    if (!state.path) return;
    void copyText(state.path, "已复制文件路径");
  });

  els.editBtn.addEventListener("click", () => {
    void enterEditor();
  });

  els.editorCancelBtn.addEventListener("click", () => {
    void exitEditor(true);
  });

  els.editorSaveBtn.addEventListener("click", () => {
    const mounted = state.editor.mounted;
    if (mounted) void mounted.save();
  });

  els.errorRetryBtn.addEventListener("click", retryLastOpen);
  els.errorHomeBtn.addEventListener("click", () => {
    state.path = "";
    state.file = null;
    state.lastError = null;
    clearDocSelection();
    showWelcome();
    syncUrl("replace");
  });

  els.sidebarToggle.addEventListener("click", () => setSidebarOpen(!state.sidebarOpen));
  els.sidebarClose.addEventListener("click", closeSidebar);
  els.sidebarScrim.addEventListener("click", closeSidebar);

  els.refreshTreeBtn.addEventListener("click", async () => {
    if (!state.repo) return;
    if (state.tree.filterMode && els.treeFilter.value.trim()) {
      await applyTreeFilter();
    } else {
      await loadTreeRoot(true);
    }
    toast("文件树已刷新");
  });

  els.treeFilter.addEventListener("input", scheduleTreeFilter);
  els.treeFilter.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      els.treeFilter.value = "";
      state.tree.filterMode = false;
      state.tree.filterResults = null;
      state.tree.filterError = "";
      state.tree.filterLoading = false;
      state.tree.filterSeq += 1;
      renderTree();
      els.treeFilter.blur();
    }
  });

  els.breadcrumbs.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-dir]");
    if (!button) return;
    const dir = button.dataset.dir || "";
    void openTreeAt(dir);
  });

  els.fileMeta.addEventListener("click", (event) => {
    if (event.target.closest("[data-clear-q]")) void clearQueryHighlight();
  });

  // Symbol popover: capture phase hides any old popover before a new click is processed.
  document.addEventListener("click", (event) => {
    if (!els.popover.hidden && !els.popover.contains(event.target)) hidePopover();
  }, true);

  els.codeView.addEventListener("click", (event) => {
    const lineEl = event.target.closest(".code-line");
    if (!lineEl) return;
    const row = lineEl.closest(".code-row");
    if (!row) return;
    const index = clickPointOffset(event, lineEl);
    if (index < 0) return;
    const token = extractSymbolAt(lineEl.textContent || "", index);
    if (!token) {
      hidePopover();
      return;
    }
    showPopover(token, Number(row.dataset.line), event.clientX, event.clientY);
  });

  els.symbolDefsBtn.addEventListener("click", () => {
    const token = state.popover.token;
    hidePopover();
    if (!token) return;
    openInspector("search");
    const input = $("search-input");
    const mode = $("search-mode");
    if (input) input.value = token;
    if (mode) mode.value = "defs";
    state.search.mode = "defs";
    void runSearch(token, "defs");
  });

  els.symbolRefsBtn.addEventListener("click", () => {
    const token = state.popover.token;
    hidePopover();
    if (!token) return;
    openInspector("search");
    const input = $("search-input");
    const mode = $("search-mode");
    if (input) input.value = token;
    if (mode) mode.value = "refs";
    state.search.mode = "refs";
    void runSearch(token, "refs");
  });

  // Palette
  els.paletteInput.addEventListener("input", () => {
    const p = state.palette;
    window.clearTimeout(p.timer);
    p.timer = window.setTimeout(() => {
      if (p.open) void loadPaletteFiles(els.paletteInput.value.trim());
    }, 120);
  });

  els.paletteInput.addEventListener("keydown", (event) => {
    const p = state.palette;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (p.items.length === 0) return;
      p.active = (p.active + 1) % p.items.length;
      updatePaletteActive();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (p.items.length === 0) return;
      p.active = (p.active - 1 + p.items.length) % p.items.length;
      updatePaletteActive();
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (!p.loading) selectPaletteItem(p.active);
    } else if (event.key === "Escape") {
      event.preventDefault();
      closePalette();
    }
  });

  els.paletteBackdrop.addEventListener("mousedown", (event) => {
    if (event.target === els.paletteBackdrop) closePalette();
  });

  document.addEventListener("keydown", (event) => {
    const mod = IS_MAC ? event.metaKey : event.ctrlKey;
    const key = event.key.toLowerCase();
    const target = event.target;
    const typing = target instanceof HTMLElement && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable);

    if (mod && key === "p" && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      if (state.palette.open) closePalette();
      else openPalette();
      return;
    }
    if (mod && key === "s") {
      event.preventDefault();
      if (state.editor.active && state.editor.mounted) void state.editor.mounted.save();
      else toast("当前不在编辑模式");
      return;
    }
    if (event.key === "Escape") {
      if (state.palette.open) {
        event.preventDefault();
        closePalette();
        return;
      }
      if (!els.popover.hidden) {
        hidePopover();
        return;
      }
      if (state.doc.open) {
        setDocOpen(false);
        return;
      }
      if (state.sidebarOpen) {
        closeSidebar();
        return;
      }
      return;
    }
    if (typing || event.metaKey || event.ctrlKey || event.altKey) return;

    if (key === "e" && state.view === "code" && !state.palette.open) {
      const active = document.activeElement;
      if (!active || active === document.body || active === els.codeScroll || active === els.codeView) {
        event.preventDefault();
        void enterEditor();
      }
      return;
    }
    if (key === "/" && state.view !== "editor" && !state.palette.open) {
      event.preventDefault();
      setSidebarOpen(true);
      els.treeFilter.focus();
      els.treeFilter.select();
    }
  });

  document.addEventListener("keydown", (event) => {
    // Mod+Enter / Mod+Shift+Enter on a clicked symbol: definition / references.
    const mod = IS_MAC ? event.metaKey : event.ctrlKey;
    if (mod && event.key === "Enter" && !els.popover.hidden && state.popover.token) {
      event.preventDefault();
      if (event.shiftKey) els.symbolRefsBtn.click();
      else els.symbolDefsBtn.click();
    }
  });
}


/* ------------------------------ doc panel ------------------------------
   In-app architecture docs (limn-doc preset JSON, see src/doc.ts). The panel
   docks beside the code pane; clicking a diagram node opens its ref in the
   code pane without closing the doc, so ?doc= travels with ?path=&line=. */

function setDocOpen(open) {
  state.doc.open = open;
  document.body.classList.toggle("doc-open", open);
  els.docPanel.hidden = !open;
  els.docToggle.setAttribute("aria-expanded", String(open));
  if (open && !state.doc.doc && !state.doc.loading && !state.doc.error) renderDocEmpty();
  if (open) markActiveDocRef();
}

function clearDocSelection() {
  state.doc.path = "";
  state.doc.doc = null;
  state.doc.error = "";
  state.doc.seq += 1;
  state.doc.loading = false;
  if (els.docPathInput) els.docPathInput.value = "";
  if (els.docPanelTitle) els.docPanelTitle.textContent = "文档";
  if (els.docPanel) setDocOpen(false);
}

function renderDocEmpty() {
  const box = document.createElement("div");
  box.className = "doc-empty";
  const kicker = document.createElement("p");
  kicker.className = "eyebrow";
  kicker.textContent = "limn-doc · 预设组件文档";
  const body = document.createElement("p");
  body.textContent = "在当前仓库根目录放一份预设 JSON（如 docs/architecture.limn-doc.json），左侧按统一组件渲染架构图 / 流程图 / 活动图，节点点击后在右侧代码区定位源码，文档不关闭。";
  const code = document.createElement("code");
  code.className = "doc-empty-code";
  code.textContent = '?repo=game-server&doc=docs/architecture.limn-doc.json&path=server/.../gamebuild.go&line=80';
  const hint = document.createElement("p");
  hint.className = "doc-empty-hint";
  hint.textContent = `没有现成文档时可点上方「示例」打开 ${EXAMPLE_DOC_PATH}（limn-view 仓库自带），照着改即可。`;
  box.append(kicker, body, code, hint);
  els.docBody.replaceChildren(box);
}

function renderDocError(message) {
  const box = document.createElement("div");
  box.className = "doc-empty is-error";
  const title = document.createElement("p");
  title.className = "eyebrow";
  title.textContent = "文档打不开";
  const body = document.createElement("p");
  body.textContent = message;
  const hint = document.createElement("p");
  hint.className = "doc-empty-hint";
  hint.textContent = "路径需为当前仓库内的 *.limn-doc.json（或 *.json），且符合预设组件结构。";
  box.append(title, body, hint);
  els.docBody.replaceChildren(box);
}

function renderDocPanel() {
  if (!state.doc.doc) return;
  els.docBody.replaceChildren(renderLimnDoc(state.doc.doc, openDocRef));
  els.docPanelTitle.textContent = state.doc.doc.title;
  markActiveDocRef();
}

async function loadDoc(path, options = {}) {
  const { push = false } = options;
  if (!state.repo) { toast("请先选择一个仓库", "error"); return false; }
  const seq = ++state.doc.seq;
  state.doc.path = path;
  state.doc.loading = true;
  state.doc.error = "";
  els.docPathInput.value = path;
  const loading = document.createElement("div");
  loading.className = "doc-empty";
  loading.textContent = `正在读取 ${path}…`;
  els.docBody.replaceChildren(loading);
  try {
    const data = await api("/api/doc", { repo: state.repo, path });
    if (seq !== state.doc.seq) return false;
    state.doc.doc = data.doc;
    state.doc.path = data.path;
    state.doc.loading = false;
    renderDocPanel();
    syncUrl(push ? "push" : "replace");
    return true;
  } catch (error) {
    if (seq !== state.doc.seq) return false;
    state.doc.doc = null;
    state.doc.loading = false;
    state.doc.error = error.message || "读取失败";
    renderDocError(state.doc.error);
    if (push) syncUrl("push");
    return false;
  }
}

async function syncDocRoute(docPath) {
  const p = (docPath || "").trim();
  if (!p) {
    if (state.doc.path) clearDocSelection();
    return;
  }
  if (p === state.doc.path && state.doc.doc) { setDocOpen(true); return; }
  setDocOpen(true);
  await loadDoc(p);
}

async function openDocPath(path) {
  const p = (path || "").trim();
  if (!p) { toast("请输入文档路径，如 docs/architecture.limn-doc.json", "error"); return false; }
  setDocOpen(true);
  return loadDoc(p, { push: true });
}

function markActiveDocRef() {
  if (!els.docBody || !state.path) {
    els.docBody?.querySelectorAll("[data-refkey].is-active").forEach((n) => n.classList.remove("is-active"));
    return;
  }
  const keys = new Set([
    refKey({ path: state.path, line: state.targetLine, lines: state.range, q: state.query }),
    refKey({ path: state.path, line: state.targetLine, q: "" }),
    refKey({ path: state.path, lines: state.range, q: "" }),
    refKey({ path: state.path, q: "" }),
    `${state.path}##`,
  ]);
  keys.delete("##");
  for (const node of els.docBody.querySelectorAll("[data-refkey]")) {
    node.classList.toggle("is-active", keys.has(node.dataset.refkey));
  }
}

function openDocRef(ref) {
  if (!ref || !ref.path) return;
  void openFile({
    path: ref.path,
    line: ref.line ?? null,
    lines: ref.lines ?? null,
    q: ref.q ?? "",
    push: true,
    source: "doc",
  });
  // Narrow screens show one pane at a time: reveal the code, keep the doc
  // in the URL so the toggle brings the split back.
  if (window.innerWidth <= 980) setDocOpen(false);
}

function docWidthBounds() {
  return { min: 300, max: Math.max(360, Math.min(780, Math.floor(window.innerWidth * 0.62))) };
}
function applyDocWidth(width, persist = false) {
  const { min, max } = docWidthBounds();
  const w = Math.round(Math.max(min, Math.min(max, width)));
  document.documentElement.style.setProperty("--doc-w", `${w}px`);
  if (persist) { try { window.localStorage.setItem(DOC_WIDTH_KEY, String(w)); } catch { /* private mode */ } }
  return w;
}
function initDocWidth() {
  let saved = null;
  try { saved = Number(window.localStorage.getItem(DOC_WIDTH_KEY)); } catch { /* ignore */ }
  applyDocWidth(Number.isFinite(saved) && saved > 0 ? saved : 540);
}
function bindDocResize() {
  els.docResize.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    const rect = els.docPanel.getBoundingClientRect();
    document.body.classList.add("doc-resizing");
    const move = (e) => { applyDocWidth(e.clientX - rect.left); };
    const up = (e) => {
      applyDocWidth(e.clientX - rect.left, true);
      document.body.classList.remove("doc-resizing");
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  });
}

/* ------------------------------ boot ------------------------------ */

async function boot() {
  initTheme();
  bindEvents();
  const ok = await loadRepos();
  if (!ok) return;
  if (state.repos.length === 0) {
    state.repo = "";
    els.repoSelect.value = "";
    await handleRoute(true);
    return;
  }
  await handleRoute(true);
}

void boot();
