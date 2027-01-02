import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

const fs = vi.hoisted(() => ({
  copy: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  lstat: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  mkdir: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  readFile: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  readdir: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  readlink: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  rename: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  rm: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  stat: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  symlink: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  writeFile: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
}));

vi.mock("../../src/bot/lib/fs.js", () => fs);
vi.mock("../../src/bot/lib/fs-path.js", async (importOriginal) => {
  return await importOriginal<typeof import("../../src/bot/lib/fs-path.js")>();
});

import { executeVfsBash, parseArgv } from "../../src/bot/lib/vfs-bash.js";
import { FsPathError } from "../../src/bot/lib/fs-path.js";

const dirStat = (path: string) => ({
  createdAt: 0,
  id: 1,
  mime: null,
  mode: 0o755,
  name: path === "/" ? "" : (path.split("/").at(-1) ?? ""),
  ownerId: 7,
  parentId: null,
  path,
  size: 0,
  storage: null,
  symlinkTarget: null,
  type: "dir" as const,
  updatedAt: 0,
});

const fileStat = (path: string, size = 5) => ({
  ...dirStat(path),
  mime: "text/plain; charset=utf-8",
  mode: 0o644,
  size,
  storage: "inline" as const,
  type: "file" as const,
});

describe("vfs-bash", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fs.stat.mockImplementation(async (path) => {
      const p = String(path);
      if (p === "/") return dirStat("/");
      throw new FsPathError("ENOENT", "No such file or directory", p);
    });
    fs.lstat.mockImplementation(async (path) => fs.stat(path));
  });

  it("parses quoted argv", () => {
    expect(parseArgv(`echo "hello world" 'a b' c\\ d`)).toStrictEqual([
      "echo",
      "hello world",
      "a b",
      "c d",
    ]);
  });

  it("rejects unterminated quote", () => {
    expect(() => parseArgv('echo "oops')).toThrow("unterminated double quote");
  });

  it("rejects unsupported shell syntax", async () => {
    const result = await executeVfsBash({ command: "ls | cat", cwd: "/", ownerId: 7 });
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("unsupported shell syntax");
  });

  it("returns command not found for unknown commands", async () => {
    const result = await executeVfsBash({ command: "bash -c hi", cwd: "/", ownerId: 7 });
    expect(result.exitCode).toBe(127);
    expect(result.stderr).toContain("command not found");
  });

  it("runs pwd/echo/help", async () => {
    await expect(executeVfsBash({ command: "pwd", cwd: "/", ownerId: 7 })).resolves.toMatchObject({
      exitCode: 0,
      stdout: "/",
    });
    await expect(
      executeVfsBash({ command: "echo hi there", cwd: "/", ownerId: 7 }),
    ).resolves.toMatchObject({
      exitCode: 0,
      stdout: "hi there",
    });
    const help = await executeVfsBash({ command: "help", cwd: "/", ownerId: 7 });
    expect(help.exitCode).toBe(0);
    expect(help.stdout).toContain("vfs_bash");
    expect(help.stdout).toContain("vfs_write_file");
  });

  it("validates cwd is a directory", async () => {
    fs.stat.mockResolvedValueOnce(fileStat("/nope.txt"));
    const result = await executeVfsBash({ command: "pwd", cwd: "/nope.txt", ownerId: 7 });
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("Not a directory");
  });

  it("lists directory entries", async () => {
    fs.stat.mockResolvedValue(dirStat("/"));
    fs.lstat.mockResolvedValue(dirStat("/"));
    fs.readdir.mockResolvedValue([
      { ...dirStat("/docs"), name: "docs", path: "/docs", type: "dir" },
      { ...fileStat("/hello.txt", 12), name: "hello.txt", path: "/hello.txt" },
    ]);
    const result = await executeVfsBash({ command: "ls", cwd: "/", ownerId: 7 });
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe("docs/\nhello.txt");
  });

  it("cat reads utf8 text and refuses binary", async () => {
    fs.stat.mockImplementation(async (path) => {
      const p = String(path);
      if (p === "/") return dirStat("/");
      if (p === "/a.txt") return fileStat("/a.txt", 5);
      if (p === "/bin.dat") return fileStat("/bin.dat", 2);
      throw new FsPathError("ENOENT", "No such file or directory", p);
    });
    fs.readFile.mockImplementation(async (path) => {
      const p = String(path);
      if (p === "/a.txt") return new TextEncoder().encode("hello");
      if (p === "/bin.dat") return new Uint8Array([0, 1]);
      throw new Error("unexpected");
    });

    const ok = await executeVfsBash({ command: "cat /a.txt", cwd: "/", ownerId: 7 });
    expect(ok).toMatchObject({ exitCode: 0, stdout: "hello" });

    const bad = await executeVfsBash({ command: "cat /bin.dat", cwd: "/", ownerId: 7 });
    expect(bad.exitCode).toBe(1);
    expect(bad.stderr).toContain("binary file not printable");
  });

  it("mkdir/rm/cp/mv delegate to fs", async () => {
    fs.mkdir.mockResolvedValue(dirStat("/a"));
    fs.rm.mockResolvedValue(undefined);
    fs.copy.mockResolvedValue(fileStat("/b.txt"));
    fs.rename.mockResolvedValue(fileStat("/c.txt"));

    await executeVfsBash({ command: "mkdir -p /a/b", cwd: "/", ownerId: 7 });
    expect(fs.mkdir).toHaveBeenCalledWith("/a/b", 7, { recursive: true });

    await executeVfsBash({ command: "rm -rf /a", cwd: "/", ownerId: 7 });
    expect(fs.rm).toHaveBeenCalledWith("/a", 7, { force: true, recursive: true });

    fs.stat.mockImplementation(async (path) => {
      const p = String(path);
      if (p === "/") return dirStat("/");
      throw new FsPathError("ENOENT", "No such file or directory", p);
    });
    await executeVfsBash({ command: "cp /src.txt /b.txt", cwd: "/", ownerId: 7 });
    expect(fs.copy).toHaveBeenCalledWith("/src.txt", "/b.txt", 7);

    await executeVfsBash({ command: "mv /b.txt /c.txt", cwd: "/", ownerId: 7 });
    expect(fs.rename).toHaveBeenCalledWith("/b.txt", "/c.txt", 7);
  });

  it("maps fs errors to stderr", async () => {
    fs.stat.mockImplementation(async (path) => {
      const p = String(path);
      if (p === "/") return dirStat("/");
      throw new FsPathError("ENOENT", "No such file or directory", p);
    });
    const result = await executeVfsBash({ command: "cat /missing.txt", cwd: "/", ownerId: 7 });
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("ENOENT");
    expect(result.stderr).toContain("/missing.txt");
  });
});
