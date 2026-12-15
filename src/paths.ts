import type { Stats } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";

export interface RepoInfo {
  name: string;
  root: string;
  git: boolean;
}

export interface ResolvedFile {
  repo: RepoInfo;
  /** Canonical POSIX-style path relative to the repository root. */
  path: string;
  /** Real absolute path on disk (symlinks resolved). */
  abs: string;
  realPath: string;
  stat: Stats;
}

export interface ResolvedDir {
  repo: RepoInfo;
  path: string;
  abs: string;
}

export class HttpError extends Error {
  constructor(public readonly status: number, message: string, public readonly code?: string) {
    super(message);
    this.name = "HttpError";
  }
}

function toPosix(value: string): string {
  return sep === "/" ? value : value.split(sep).join("/");
}

function isInside(root: string, candidate: string): boolean {
  const rel = relative(root, candidate);
  return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
}

function firstErrorCode(error: unknown): string | undefined {
  return typeof error === "object" && error !== null && "code" in error ? String((error as { code: unknown }).code) : undefined;
}

function validateRelativeInput(relPath: string): string {
  if (typeof relPath !== "string" || relPath.length === 0) {
    throw new HttpError(400, "Missing path", "bad_path");
  }
  if (relPath.includes("\0")) {
    throw new HttpError(400, "Path contains a NUL byte", "bad_path");
  }
  if (isAbsolute(relPath) || /^[A-Za-z]:[\\/]/.test(relPath)) {
    throw new HttpError(403, "Absolute paths are not allowed", "outside_repo");
  }
  return relPath;
}

function assertAllowedSegments(relPath: string): void {
  const segments = relPath.split(/[\\/]+/);
  if (segments.includes(".git")) {
    throw new HttpError(403, "The .git directory is not accessible", "git_forbidden");
  }
}

export class RepoStore {
  private readonly byName = new Map<string, RepoInfo>();
  private readonly ordered: RepoInfo[];

  constructor(repos: RepoInfo[]) {
    this.ordered = repos.map((repo) => ({ ...repo }));
    for (const repo of this.ordered) this.byName.set(repo.name, repo);
  }

  list(): RepoInfo[] {
    return this.ordered;
  }

  get(name: string): RepoInfo {
    const repo = this.byName.get(name);
    if (!repo) throw new HttpError(404, `Unknown repository: ${name || "(empty)"}`, "unknown_repo");
    return repo;
  }

  /** Resolve an existing directory inside a repository. Empty path resolves the repository root. */
  async resolveDir(repoName: string, relPath = ""): Promise<ResolvedDir> {
    const repo = this.get(repoName);
    const root = repo.root;
    if (relPath === "" || relPath === ".") {
      return { repo, path: "", abs: root };
    }
    validateRelativeInput(relPath);
    assertAllowedSegments(relPath);

    const abs = resolve(root, relPath);
    if (!isInside(root, abs)) {
      throw new HttpError(403, "Path escapes the repository root", "outside_repo");
    }

    let realAbs: string;
    let info: Stats;
    try {
      realAbs = await realpath(abs);
      info = (await stat(realAbs)) as Stats;
    } catch (error) {
      const code = firstErrorCode(error);
      if (code === "ENOENT" || code === "ENOTDIR") throw new HttpError(404, "Directory not found", "not_found");
      throw error;
    }
    if (!isInside(root, realAbs)) {
      throw new HttpError(403, "Symlink escapes the repository root", "outside_repo");
    }
    const realRel = toPosix(relative(root, realAbs));
    assertAllowedSegments(realRel);
    if (!info.isDirectory()) throw new HttpError(400, "Path is not a directory", "not_dir");
    return { repo, path: realRel, abs: realAbs };
  }

  /** Resolve an existing file inside a repository, blocking traversal, .git and symlink escapes. */
  async resolveFile(repoName: string, relPath: string): Promise<ResolvedFile> {
    const repo = this.get(repoName);
    validateRelativeInput(relPath);
    assertAllowedSegments(relPath);

    const root = repo.root;
    const abs = resolve(root, relPath);
    if (!isInside(root, abs)) {
      throw new HttpError(403, "Path escapes the repository root", "outside_repo");
    }

    let realAbs: string;
    let info: Stats;
    try {
      realAbs = await realpath(abs);
      info = (await stat(realAbs)) as Stats;
    } catch (error) {
      const code = firstErrorCode(error);
      if (code === "ENOENT" || code === "ENOTDIR") throw new HttpError(404, "File not found", "not_found");
      throw error;
    }

    if (!isInside(root, realAbs)) {
      throw new HttpError(403, "Symlink escapes the repository root", "outside_repo");
    }
    const realRel = toPosix(relative(root, realAbs));
    assertAllowedSegments(realRel);
    if (!info.isFile()) throw new HttpError(400, "Path is not a regular file", "not_file");

    // Keep the requested path for URLs/tree identity, but read and write through the verified real path.
    const requestedRel = toPosix(relative(root, abs));
    return { repo, path: requestedRel, abs: realAbs, realPath: realRel, stat: info };
  }
}
