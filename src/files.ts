import { lstatSync, readFileSync, readlinkSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

export class ReadError extends Error {}

export interface LocalFile {
  path: string;
  name: string;
}

export function failure(error: unknown): string {
  if (error instanceof ReadError) return error.message;
  if (error instanceof URIError) return "地址编码无效";
  if (error instanceof Error && "code" in error) {
    switch (error.code) {
      case "ENOENT":
      case "ENOTDIR": return "文件不存在";
      case "EACCES":
      case "EPERM": return "无读取权限";
      case "ELOOP": return "符号链接循环";
    }
  }
  return "无法读取或解析 Markdown";
}

function localPath(input: string): string {
  const path = input.replaceAll("\\", "/");
  if (path.startsWith("//")) throw new ReadError("不读取网络路径");
  const rest = sep === "\\" ? path.replace(/^[a-z]:(?=\/)/i, "") : path;
  if (/^[a-z][a-z\d+.-]*:/i.test(rest)) throw new ReadError("不读取外部地址");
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

function checkMarkdown(path: string): void {
  if (!/\.(md|markdown)$/i.test(path)) throw new ReadError("仅支持 Markdown 文件");
}

export function readingRoot(cwd: string): string {
  return realpathSync.native(localPath(cwd));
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
      const name = inside(root, target);
      if (name) remaining.unshift(...name.split(sep));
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
