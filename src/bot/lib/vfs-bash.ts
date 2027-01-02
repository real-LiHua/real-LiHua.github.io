import { basename, dirname, FsPathError, normalizePath } from "./fs-path.js";
import {
  copy,
  lstat,
  mkdir,
  readFile,
  readdir,
  readlink,
  rename,
  rm,
  stat,
  symlink,
  writeFile,
} from "./fs.js";
import type { FsStat } from "./fs.js";

const MAX_OUTPUT_CHARS = 8000;
const MAX_CAT_BYTES = 64 * 1024;

export interface VfsBashResult {
  cwd: string;
  exitCode: number;
  stderr: string;
  stdout: string;
}

const truncate = (value: string): string => {
  if (value.length <= MAX_OUTPUT_CHARS) {
    return value;
  }
  return `${value.slice(0, MAX_OUTPUT_CHARS)}\n[truncated]`;
};

const ok = (cwd: string, stdout = "", stderr = ""): VfsBashResult => ({
  cwd,
  exitCode: 0,
  stderr,
  stdout,
});

const fail = (cwd: string, stderr: string, exitCode = 1, stdout = ""): VfsBashResult => ({
  cwd,
  exitCode,
  stderr,
  stdout,
});

const isPrintableUtf8 = (bytes: Uint8Array): boolean => {
  try {
    const decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    // reject control chars except common whitespace
    for (let i = 0; i < decoded.length; i += 1) {
      const code = decoded.charCodeAt(i);
      if (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
};

const quoteIfNeeded = (value: string): string => {
  if (/^[A-Za-z0-9._/@:+-]+$/.test(value)) {
    return value;
  }
  return `'${value.replaceAll("'", "'\\''")}'`;
};

const formatLsName = (entry: FsStat): string => {
  const suffix = entry.type === "dir" ? "/" : entry.type === "symlink" ? "@" : "";
  return `${entry.name}${suffix}`;
};

const modeString = (entry: FsStat): string => {
  const type = entry.type === "dir" ? "d" : entry.type === "symlink" ? "l" : "-";
  const bits = ["r", "w", "x", "r", "w", "x", "r", "w", "x"];
  let out = type;
  for (let i = 0; i < 9; i += 1) {
    const mask = 0o400 >> i;
    out += (entry.mode & mask) !== 0 ? bits[i] : "-";
  }
  return out;
};

const formatLsLong = (entry: FsStat): string => {
  const target =
    entry.type === "symlink" && entry.symlinkTarget ? ` -> ${entry.symlinkTarget}` : "";
  const size = String(entry.size).padStart(8, " ");
  return `${modeString(entry)}  ${size}  ${entry.name}${entry.type === "dir" ? "/" : ""}${target}`;
};

const formatStat = (entry: FsStat): string => {
  const lines = [
    `path: ${entry.path}`,
    `name: ${entry.name || "/"}`,
    `type: ${entry.type}`,
    `size: ${entry.size}`,
    `mode: ${entry.mode.toString(8).padStart(4, "0")}`,
    `ownerId: ${entry.ownerId}`,
  ];
  if (entry.mime) {
    lines.push(`mime: ${entry.mime}`);
  }
  if (entry.storage) {
    lines.push(`storage: ${entry.storage}`);
  }
  if (entry.symlinkTarget !== null) {
    lines.push(`symlinkTarget: ${entry.symlinkTarget}`);
  }
  return lines.join("\n");
};

export class ParseError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = "ParseError";
  }
}

export const parseArgv = (input: string): string[] => {
  const args: string[] = [];
  let current = "";
  let quote: "'" | '"' | null = null;
  let escaping = false;
  let tokenStarted = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i] as string;
    if (escaping) {
      current += ch;
      escaping = false;
      tokenStarted = true;
      continue;
    }
    if (ch === "\\" && quote !== "'") {
      escaping = true;
      tokenStarted = true;
      continue;
    }
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      tokenStarted = true;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      tokenStarted = true;
      continue;
    }
    if (/\s/.test(ch)) {
      if (tokenStarted) {
        args.push(current);
        current = "";
        tokenStarted = false;
      }
      continue;
    }
    current += ch;
    tokenStarted = true;
  }

  if (escaping) {
    throw new ParseError("unterminated escape");
  }
  if (quote) {
    throw new ParseError(`unterminated ${quote === "'" ? "single" : "double"} quote`);
  }
  if (tokenStarted) {
    args.push(current);
  }
  return args;
};

const hasUnsupportedShellSyntax = (input: string): string | null => {
  let quote: "'" | '"' | null = null;
  let escaping = false;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i] as string;
    const next = input[i + 1];
    if (escaping) {
      escaping = false;
      continue;
    }
    if (ch === "\\" && quote !== "'") {
      escaping = true;
      continue;
    }
    if (quote) {
      if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      continue;
    }
    if (ch === "|" || ch === ";" || ch === ">" || ch === "<" || ch === "`") {
      return `unsupported shell syntax: ${quoteIfNeeded(ch)}`;
    }
    if ((ch === "&" && next === "&") || (ch === "|" && next === "|")) {
      return `unsupported shell syntax: ${ch}${next}`;
    }
    if (ch === "&") {
      return "unsupported shell syntax: &";
    }
    if (ch === "$" && next === "(") {
      return "unsupported shell syntax: $()";
    }
    if (ch === "\n" || ch === "\r") {
      return "unsupported shell syntax: newline";
    }
  }
  return null;
};

const resolvePath = (cwd: string, input: string | undefined): string => {
  if (!input || input === "") {
    return normalizePath(cwd);
  }
  if (input.startsWith("/")) {
    return normalizePath(input);
  }
  return normalizePath(`${cwd}/${input}`);
};

const formatError = (error: unknown, path?: string): string => {
  if (error instanceof FsPathError) {
    const target = error.path ?? path;
    return target
      ? `${error.code}: ${error.message}: ${target}`
      : `${error.code}: ${error.message}`;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
};

const ensureDirCwd = async (cwd: string, ownerId: number): Promise<string> => {
  const normalized = normalizePath(cwd);
  const s = await stat(normalized, ownerId);
  if (s.type !== "dir") {
    throw new FsPathError("ENOTDIR", "Not a directory", normalized);
  }
  return normalized;
};

const helpText = (): string =>
  [
    "vfs_bash: virtual shell over per-user VFS only (no real system commands/processes/network).",
    "Supported commands:",
    "  pwd",
    "  ls [-l] [path]",
    "  cat <path>",
    "  mkdir [-p] <path>",
    "  rmdir <path>",
    "  rm [-r] [-f] <path>",
    "  cp <src> <dst>",
    "  mv <src> <dst>",
    "  touch <path>",
    "  stat <path>",
    "  ln -s <target> <path>",
    "  readlink <path>",
    "  echo [args...]",
    "  help",
    "Notes:",
    "  - no pipes, redirects, &&/||, ;, globbing, variables, or command substitution",
    "  - use the vfs_write_file tool to write file contents",
  ].join("\n");

const cmdLs = async (args: string[], cwd: string, ownerId: number): Promise<VfsBashResult> => {
  let long = false;
  const paths: string[] = [];
  for (const arg of args) {
    if (arg === "-l") {
      long = true;
      continue;
    }
    if (arg === "--") {
      continue;
    }
    if (arg.startsWith("-") && arg !== "-") {
      return fail(cwd, `ls: unsupported option: ${arg}`);
    }
    paths.push(arg);
  }
  const targets = paths.length > 0 ? paths : ["."];
  const chunks: string[] = [];
  for (let i = 0; i < targets.length; i += 1) {
    const target = resolvePath(cwd, targets[i]);
    const st = await lstat(target, ownerId);
    if (st.type !== "dir") {
      chunks.push(long ? formatLsLong(st) : formatLsName(st));
      continue;
    }
    if (targets.length > 1) {
      chunks.push(`${target}:`);
    }
    const entries = await readdir(target, ownerId);
    if (long) {
      chunks.push(entries.map(formatLsLong).join("\n"));
    } else {
      chunks.push(entries.map(formatLsName).join("\n"));
    }
  }
  return ok(cwd, chunks.filter((c) => c !== "").join("\n"));
};

const cmdCat = async (args: string[], cwd: string, ownerId: number): Promise<VfsBashResult> => {
  if (args.length === 0) {
    return fail(cwd, "cat: missing path");
  }
  if (args.some((a) => a.startsWith("-"))) {
    return fail(cwd, "cat: unsupported option");
  }
  const outputs: string[] = [];
  for (const arg of args) {
    const path = resolvePath(cwd, arg);
    const s = await stat(path, ownerId);
    if (s.type !== "file") {
      return fail(cwd, `cat: not a regular file: ${path}`);
    }
    if (s.size > MAX_CAT_BYTES) {
      return fail(
        cwd,
        `cat: file too large to print (${s.size} bytes, max ${MAX_CAT_BYTES}): ${path}`,
      );
    }
    const bytes = await readFile(path, ownerId);
    if (!isPrintableUtf8(bytes)) {
      return fail(cwd, `cat: binary file not printable: ${path}`);
    }
    outputs.push(new TextDecoder("utf-8").decode(bytes));
  }
  return ok(cwd, outputs.join(""));
};

const cmdMkdir = async (args: string[], cwd: string, ownerId: number): Promise<VfsBashResult> => {
  let recursive = false;
  const paths: string[] = [];
  for (const arg of args) {
    if (arg === "-p") {
      recursive = true;
      continue;
    }
    if (arg.startsWith("-")) {
      return fail(cwd, `mkdir: unsupported option: ${arg}`);
    }
    paths.push(arg);
  }
  if (paths.length === 0) {
    return fail(cwd, "mkdir: missing path");
  }
  for (const p of paths) {
    await mkdir(resolvePath(cwd, p), ownerId, { recursive });
  }
  return ok(cwd);
};

const cmdRm = async (args: string[], cwd: string, ownerId: number): Promise<VfsBashResult> => {
  let recursive = false;
  let force = false;
  const paths: string[] = [];
  for (const arg of args) {
    if (arg === "--") {
      continue;
    }
    if (arg.startsWith("-") && arg.length > 1) {
      for (const flag of arg.slice(1)) {
        if (flag === "r" || flag === "R") {
          recursive = true;
        } else if (flag === "f") {
          force = true;
        } else {
          return fail(cwd, `rm: unsupported option: -${flag}`);
        }
      }
      continue;
    }
    paths.push(arg);
  }
  if (paths.length === 0) {
    return force ? ok(cwd) : fail(cwd, "rm: missing path");
  }
  for (const p of paths) {
    const path = resolvePath(cwd, p);
    if (!recursive) {
      try {
        const st = await lstat(path, ownerId);
        if (st.type === "dir") {
          return fail(cwd, `rm: cannot remove '${path}': Is a directory`);
        }
      } catch (error) {
        if (force && error instanceof FsPathError && error.code === "ENOENT") {
          continue;
        }
        throw error;
      }
    }
    await rm(path, ownerId, { force, recursive });
  }
  return ok(cwd);
};

const cmdRmdir = async (args: string[], cwd: string, ownerId: number): Promise<VfsBashResult> => {
  if (args.length === 0) {
    return fail(cwd, "rmdir: missing path");
  }
  if (args.some((a) => a.startsWith("-"))) {
    return fail(cwd, "rmdir: unsupported option");
  }
  for (const p of args) {
    const path = resolvePath(cwd, p);
    const st = await lstat(path, ownerId);
    if (st.type !== "dir") {
      return fail(cwd, `ENOTDIR: Not a directory: ${path}`);
    }
    await rm(path, ownerId, { recursive: false });
  }
  return ok(cwd);
};

const cmdCp = async (args: string[], cwd: string, ownerId: number): Promise<VfsBashResult> => {
  const paths = args.filter((a) => !a.startsWith("-"));
  if (args.some((a) => a.startsWith("-"))) {
    return fail(cwd, "cp: unsupported option (recursive copy is automatic for directories)");
  }
  if (paths.length !== 2) {
    return fail(cwd, "cp: expected <src> <dst>");
  }
  const [srcRaw, dstRaw] = paths as [string, string];
  const src = resolvePath(cwd, srcRaw);
  let dst = resolvePath(cwd, dstRaw);
  // if dst is an existing directory, copy into it
  try {
    const dstSt = await stat(dst, ownerId);
    if (dstSt.type === "dir") {
      dst = normalizePath(`${dst}/${basename(src)}`);
    }
  } catch (error) {
    if (!(error instanceof FsPathError && error.code === "ENOENT")) {
      throw error;
    }
  }
  await copy(src, dst, ownerId);
  return ok(cwd);
};

const cmdMv = async (args: string[], cwd: string, ownerId: number): Promise<VfsBashResult> => {
  const paths = args.filter((a) => a !== "--");
  if (args.some((a) => a.startsWith("-") && a !== "--")) {
    return fail(cwd, "mv: unsupported option");
  }
  if (paths.length !== 2) {
    return fail(cwd, "mv: expected <src> <dst>");
  }
  const [srcRaw, dstRaw] = paths as [string, string];
  const src = resolvePath(cwd, srcRaw);
  let dst = resolvePath(cwd, dstRaw);
  try {
    const dstSt = await stat(dst, ownerId);
    if (dstSt.type === "dir") {
      dst = normalizePath(`${dst}/${basename(src)}`);
    }
  } catch (error) {
    if (!(error instanceof FsPathError && error.code === "ENOENT")) {
      throw error;
    }
  }
  await rename(src, dst, ownerId);
  return ok(cwd);
};

const cmdTouch = async (args: string[], cwd: string, ownerId: number): Promise<VfsBashResult> => {
  if (args.length === 0) {
    return fail(cwd, "touch: missing path");
  }
  if (args.some((a) => a.startsWith("-"))) {
    return fail(cwd, "touch: unsupported option");
  }
  for (const arg of args) {
    const path = resolvePath(cwd, arg);
    try {
      const st = await lstat(path, ownerId);
      if (st.type === "dir") {
        return fail(cwd, `touch: is a directory: ${path}`);
      }
      // exists: no-op (mtime update not exposed by fs API; avoid rewriting content)
    } catch (error) {
      if (error instanceof FsPathError && error.code === "ENOENT") {
        await writeFile(path, ownerId, new Uint8Array());
      } else {
        throw error;
      }
    }
  }
  return ok(cwd);
};

const cmdStat = async (args: string[], cwd: string, ownerId: number): Promise<VfsBashResult> => {
  if (args.length === 0) {
    return fail(cwd, "stat: missing path");
  }
  if (args.some((a) => a.startsWith("-"))) {
    return fail(cwd, "stat: unsupported option");
  }
  const out: string[] = [];
  for (const arg of args) {
    const path = resolvePath(cwd, arg);
    out.push(formatStat(await lstat(path, ownerId)));
  }
  return ok(cwd, out.join("\n\n"));
};

const cmdLn = async (args: string[], cwd: string, ownerId: number): Promise<VfsBashResult> => {
  // only `ln -s <target> <path>`
  if (args[0] !== "-s") {
    return fail(cwd, "ln: only `ln -s <target> <path>` is supported");
  }
  if (args.length !== 3) {
    return fail(cwd, "ln: expected `ln -s <target> <path>`");
  }
  const target = args[1] as string;
  const path = resolvePath(cwd, args[2]);
  await symlink(target, path, ownerId);
  return ok(cwd);
};

const cmdReadlink = async (
  args: string[],
  cwd: string,
  ownerId: number,
): Promise<VfsBashResult> => {
  if (args.length !== 1 || args[0]?.startsWith("-")) {
    return fail(cwd, "readlink: expected <path>");
  }
  const path = resolvePath(cwd, args[0]);
  return ok(cwd, await readlink(path, ownerId));
};

const cmdEcho = (args: string[], cwd: string): VfsBashResult => ok(cwd, args.join(" "));

export const executeVfsBash = async (input: {
  command: string;
  cwd?: string;
  ownerId: number;
}): Promise<VfsBashResult> => {
  const rawCwd = input.cwd ?? "/";
  let cwd: string;
  try {
    cwd = await ensureDirCwd(rawCwd, input.ownerId);
  } catch (error) {
    const normalized = (() => {
      try {
        return normalizePath(rawCwd);
      } catch {
        return rawCwd;
      }
    })();
    return fail(normalized, formatError(error, normalized), 1);
  }

  const unsupported = hasUnsupportedShellSyntax(input.command);
  if (unsupported) {
    return fail(
      cwd,
      `${unsupported}; v1 does not support shell syntax, split into single commands`,
    );
  }

  let argv: string[];
  try {
    argv = parseArgv(input.command);
  } catch (error) {
    return fail(cwd, `parse error: ${error instanceof Error ? error.message : String(error)}`);
  }

  if (argv.length === 0) {
    return ok(cwd);
  }

  const [name, ...args] = argv as [string, ...string[]];
  try {
    switch (name) {
      case "pwd":
        return args.length === 0 ? ok(cwd, cwd) : fail(cwd, "pwd: unexpected arguments");
      case "ls":
        return await cmdLs(args, cwd, input.ownerId);
      case "cat":
        return await cmdCat(args, cwd, input.ownerId);
      case "mkdir":
        return await cmdMkdir(args, cwd, input.ownerId);
      case "rmdir":
        return await cmdRmdir(args, cwd, input.ownerId);
      case "rm":
        return await cmdRm(args, cwd, input.ownerId);
      case "cp":
        return await cmdCp(args, cwd, input.ownerId);
      case "mv":
        return await cmdMv(args, cwd, input.ownerId);
      case "touch":
        return await cmdTouch(args, cwd, input.ownerId);
      case "stat":
        return await cmdStat(args, cwd, input.ownerId);
      case "ln":
        return await cmdLn(args, cwd, input.ownerId);
      case "readlink":
        return await cmdReadlink(args, cwd, input.ownerId);
      case "echo":
        return cmdEcho(args, cwd);
      case "help":
        return ok(cwd, helpText());
      case "write":
        return fail(
          cwd,
          "write: not supported in vfs_bash; use the vfs_write_file tool to write file contents",
        );
      default:
        return fail(cwd, `${name}: command not found. Use 'help' to list supported commands.`, 127);
    }
  } catch (error) {
    return fail(cwd, formatError(error));
  }
};

export const formatVfsBashResult = (result: VfsBashResult): string => {
  const stdout = truncate(result.stdout);
  const stderr = truncate(result.stderr);
  return [
    `exit_code: ${result.exitCode}`,
    `cwd: ${result.cwd}`,
    "stdout:",
    stdout,
    "stderr:",
    stderr,
  ].join("\n");
};
