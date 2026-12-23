import { lstatSync, readFileSync, readlinkSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

class ReadError extends Error {}

export interface LocalFile {
  path: string;
  name: string;
}

export function readFailure(error: unknown): string | undefined {
  if (error instanceof ReadError) return error.message;
  if (!(error instanceof Error) || !("code" in error)) return;
  switch (error.code) {
    case "ENOENT":
    case "ENOTDIR": return "文件不存在";
    case "EACCES":
    case "EPERM":
    case "ERR_ACCESS_DENIED": return "无读取权限";
    case "ELOOP": return "符号链接循环";
    case "ENAMETOOLONG": return "路径过长";
    case "EISDIR": return "目录路径，不是普通文件";
    case "ERR_FS_FILE_TOO_LARGE":
    case "ERR_STRING_TOO_LONG": return "文件过大";
    default: return "syscall" in error ? "文件系统读取失败" : undefined;
  }
}

export function isExternal(path: string): boolean {
  if (sep === "\\" && /^[a-z]:[\\/]/i.test(path)) return false;
  return /^[a-z][a-z\d+.-]*:/i.test(path);
}

function localPath(input: string): string {
  const path = input.replaceAll("\\", "/");
  if (path.startsWith("//")) throw new ReadError("不读取网络路径");
  if (isExternal(path)) throw new ReadError("不读取外部地址");
  const rest = sep === "\\" ? path.replace(/^[a-z]:(?=\/)/i, "") : path;
  if (/[:\x00-\x1f]/.test(rest)) throw new ReadError("无效路径");
  if (sep === "\\") {
    for (const part of rest.split("/")) {
      if (part === "." || part === "..") continue;
      if (/[. ]$/.test(part) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(part)) {
        throw new ReadError("不支持的 Windows 路径");
      }
    }
  }
  return path;
}

function inside(root: string, path: string): string {
  const name = relative(root, path);
  if (isAbsolute(name) || name === ".." || name.startsWith(`..${sep}`)) {
    throw new ReadError("越出读取根目录");
  }
  return name;
}

export function isMarkdown(path: string): boolean {
  return /\.(md|markdown)$/i.test(path);
}

function checkMarkdown(path: string): void {
  if (!isMarkdown(path)) throw new ReadError("仅支持 Markdown 文件");
}

// Compute a displayable root-relative name even when the file is missing.
export function relativeName(root: string, input: string, from?: LocalFile): string {
  const local = localPath(input);
  const path = resolve(from ? dirname(from.path) : root, local);
  const name = inside(root, path).split(sep).join("/");
  // resolve() removes a terminal slash, but a directory is not a file.
  return /(?:^|\/)\.{0,2}$/.test(local) ? `${name}/` : name;
}

export function locate(root: string, name: string): LocalFile {
  if (name.endsWith("/")) throw new ReadError("目录路径，不是普通文件");
  checkMarkdown(name);
  const remaining = name.split("/");

  // Inspect each link before following it: realpath alone can touch a remote share.
  let current = root;
  let hops = 0;
  while (remaining.length) {
    const part = remaining.shift();
    if (!part) throw new ReadError("不是普通文件");
    const next = join(current, part);
    const stat = lstatSync(next);
    if (stat.isSymbolicLink()) {
      if (++hops > 40) throw new ReadError("符号链接循环或过深");
      const target = resolve(current, localPath(readlinkSync(next)));
      const targetName = inside(root, target);
      if (targetName) remaining.unshift(...targetName.split(sep));
      current = root;
      continue;
    }
    if (remaining.length ? !stat.isDirectory() : !stat.isFile()) {
      throw new ReadError("不是普通文件");
    }
    current = next;
  }
  const real = realpathSync.native(current);
  const realName = inside(root, real).split(sep).join("/");
  checkMarkdown(realName);
  return { path: real, name: realName };
}

export function read(file: LocalFile): string {
  return readFileSync(file.path, "utf8").replace(/^\uFEFF/, "");
}

export interface Entry {
  file: LocalFile;
  source: string;
}

export function readEntries(cwd: string, inputs: string[]) {
  const root = realpathSync.native(localPath(cwd));
  const entries = new Map<string, Entry>();
  const failures = [];
  for (const input of new Set(inputs)) {
    try {
      const file = locate(root, relativeName(root, input));
      if (!entries.has(file.path)) entries.set(file.path, { file, source: read(file) });
    } catch (error) {
      const reason = readFailure(error);
      if (!reason) throw error;
      failures.push({ input, reason });
    }
  }
  return { root, entries, failures, multiple: entries.size + failures.length > 1 };
}
