import { lstat } from "node:fs/promises";
import { HttpError } from "./paths";
import { runCommand } from "./exec";

export interface DiffResult {
  available: boolean;
  path: string | null;
  diff: string;
  files: string[];
  untracked?: boolean;
  reason?: string;
}

export interface LogCommit {
  hash: string;
  shortHash: string;
  author: string;
  date: string;
  subject: string;
}

export interface LogResult {
  available: boolean;
  path: string | null;
  commits: LogCommit[];
  reason?: string;
}

export interface BlameResult {
  available: boolean;
  path: string;
  line: number;
  commit?: string;
  shortCommit?: string;
  author?: string;
  date?: string;
  summary?: string;
  content?: string;
  uncommitted?: boolean;
  reason?: string;
}

const GIT_ENV = {
  GIT_PAGER: "cat",
  PAGER: "cat",
  GIT_TERMINAL_PROMPT: "0",
  LC_ALL: "C",
};

async function hasGit(root: string): Promise<boolean> {
  try {
    await lstat(`${root}/.git`);
    return true;
  } catch {
    return false;
  }
}

async function git(root: string, args: string[], timeoutMs = 8000): Promise<Awaited<ReturnType<typeof runCommand>>> {
  const result = await runCommand("git", ["--no-pager", ...args], { cwd: root, timeoutMs, env: GIT_ENV });
  if (result.code === 127) throw new HttpError(503, "git is not installed", "tool_unavailable");
  return result;
}

function firstLine(text: string): string {
  return text.trim().split("\n")[0]?.trim() ?? "";
}

function parseChangedFiles(diff: string): string[] {
  const files: string[] = [];
  for (const line of diff.split("\n")) {
    if (!line.startsWith("diff --git ")) continue;
    // "diff --git a/path b/path" — the b/ path is the stable post-image name.
    const match = /^diff --git a\/(.*?) b\/(.*)$/.exec(line);
    if (match) {
      const file = match[2]!.replaceAll("\\", "/");
      if (!files.includes(file)) files.push(file);
    }
  }
  return files;
}

async function diffAgainst(root: string, base: string | null, path?: string) {
  const args = ["diff", "--no-ext-diff", "--no-color", "--no-textconv"];
  if (base) args.push(base);
  args.push("--");
  if (path) args.push(path);
  return git(root, args, 8000);
}

export async function getDiff(root: string, path?: string): Promise<DiffResult> {
  if (!(await hasGit(root))) {
    return { available: false, path: path ?? null, diff: "", files: [], reason: "Not a git repository" };
  }

  // Prefer diffing the working tree against HEAD so staged + unstaged edits both show.
  let result = await diffAgainst(root, "HEAD", path);
  if (result.code !== 0) {
    // A repository with no commits has no HEAD yet.
    result = await diffAgainst(root, null, path);
  }
  if (result.code !== 0) {
    throw new HttpError(500, `git diff failed: ${firstLine(result.stderr) || `exit ${result.code}`}`, "git_failed");
  }

  let untracked = false;
  if (path && result.stdout.trim() === "") {
    const status = await git(root, ["status", "--porcelain", "--", path], 4000);
    untracked = status.code === 0 && status.stdout.startsWith("??");
  }

  return {
    available: true,
    path: path ?? null,
    diff: result.stdout,
    files: parseChangedFiles(result.stdout),
    untracked,
  };
}

export async function getLog(root: string, path?: string): Promise<LogResult> {
  if (!(await hasGit(root))) {
    return { available: false, path: path ?? null, commits: [], reason: "Not a git repository" };
  }

  const args = [
    "log",
    "-n", "30",
    "--date=short",
    "--pretty=format:%H%x1f%h%x1f%an%x1f%ad%x1f%s",
    "--",
  ];
  if (path) args.push(path);
  const result = await git(root, args, 8000);
  if (result.code !== 0) {
    // An empty, freshly initialized repository has no commits yet.
    if (/does not have any commits|unknown revision|bad default revision/i.test(result.stderr)) {
      return { available: true, path: path ?? null, commits: [] };
    }
    throw new HttpError(500, `git log failed: ${firstLine(result.stderr) || `exit ${result.code}`}`, "git_failed");
  }

  const commits: LogCommit[] = [];
  for (const line of result.stdout.split("\n")) {
    if (!line.trim()) continue;
    const fields = line.split("\x1f");
    if (fields.length < 5) continue;
    commits.push({
      hash: fields[0]!,
      shortHash: fields[1]!,
      author: fields[2]!,
      date: fields[3]!,
      subject: fields.slice(4).join("\x1f"),
    });
  }
  return { available: true, path: path ?? null, commits };
}

export async function getBlame(root: string, path: string, line: number): Promise<BlameResult> {
  if (!(await hasGit(root))) {
    return { available: false, path, line, reason: "Not a git repository" };
  }
  if (!Number.isInteger(line) || line < 1) {
    throw new HttpError(400, "Blame line must be a positive integer", "bad_line");
  }

  const result = await git(root, ["blame", "--line-porcelain", "-L", `${line},${line}`, "--", path], 8000);
  if (result.code !== 0) {
    const reason = firstLine(result.stderr);
    // Untracked files and paths outside history are normal, not server errors.
    if (/no such path|no commit|has only|not found|outside repository|unable to find/i.test(reason) || result.stdout.trim() === "") {
      return { available: false, path, line, reason: reason || "No blame information for this line" };
    }
    throw new HttpError(500, `git blame failed: ${reason || `exit ${result.code}`}`, "git_failed");
  }

  const output = result.stdout;
  const lines = output.split("\n");
  const header = lines[0] ?? "";
  const hash = header.split(" ")[0] ?? "";
  let author = "";
  let authorTime = 0;
  let summary = "";
  let content = "";
  for (let i = 1; i < lines.length; i++) {
    const raw = lines[i]!;
    if (raw.startsWith("\t")) {
      content = raw.slice(1);
      break;
    }
    const space = raw.indexOf(" ");
    if (space < 0) continue;
    const key = raw.slice(0, space);
    const value = raw.slice(space + 1);
    if (key === "author") author = value;
    else if (key === "author-time") authorTime = Number(value) || 0;
    else if (key === "summary") summary = value;
  }
  if (!hash) return { available: false, path, line, reason: "No blame information for this line" };
  const uncommitted = /^0+$/.test(hash);
  return {
    available: true,
    path,
    line,
    commit: hash,
    shortCommit: hash.slice(0, 8),
    author,
    date: authorTime ? new Date(authorTime * 1000).toISOString().slice(0, 10) : "",
    summary,
    content,
    uncommitted,
  };
}
