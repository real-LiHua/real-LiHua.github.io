/**
 * Virtual filesystem (v1 stub).
 *
 * The full storage-backed implementation is tracked separately (see
 * src/bot/docs/filesystem-design.md). This module defines the API surface and
 * error types used by the VFS bash tool so the tool can be wired into the bot
 * runtime without touching real host filesystem APIs.
 */
import { FsPathError, basename, dirname, normalizePath } from "./fs-path.js";

export type FsNodeType = "dir" | "file" | "symlink";
export type FsStorage = "inline" | "chunks" | "telegram";

export interface FsStat {
  createdAt: number;
  id: number;
  mime: string | null;
  mode: number;
  name: string;
  ownerId: number;
  parentId: number | null;
  path: string;
  size: number;
  storage: FsStorage | null;
  symlinkTarget: string | null;
  type: FsNodeType;
  updatedAt: number;
}

const notImplemented = (op: string, path: string): never => {
  throw new FsPathError("ENOSYS", `${op} is not implemented in v1 runtime`, path);
};

export const stat = async (path: string, _ownerId: number): Promise<FsStat> => {
  const normalized = normalizePath(path);
  if (normalized === "/") {
    return {
      createdAt: 0,
      id: 0,
      mime: null,
      mode: 0o755,
      name: "",
      ownerId: _ownerId,
      parentId: null,
      path: "/",
      size: 0,
      storage: null,
      symlinkTarget: null,
      type: "dir",
      updatedAt: 0,
    };
  }
  return notImplemented("stat", normalized);
};

export const lstat = async (path: string, ownerId: number): Promise<FsStat> => stat(path, ownerId);

export const readdir = async (path: string, _ownerId: number): Promise<FsStat[]> => {
  const normalized = normalizePath(path);
  if (normalized === "/") {
    return [];
  }
  return notImplemented("readdir", normalized);
};

export const readFile = async (path: string, _ownerId: number): Promise<Uint8Array> => {
  return notImplemented("readFile", normalizePath(path));
};

export const writeFile = async (
  path: string,
  _ownerId: number,
  content: string | Uint8Array,
): Promise<FsStat> => {
  const normalized = normalizePath(path);
  const size =
    typeof content === "string" ? new TextEncoder().encode(content).length : content.byteLength;
  return notImplemented("writeFile", `${normalized} (${size} bytes)`);
};

export const mkdir = async (
  path: string,
  _ownerId: number,
  _options?: { recursive?: boolean },
): Promise<FsStat> => notImplemented("mkdir", normalizePath(path));

export const rm = async (
  path: string,
  _ownerId: number,
  _options?: { force?: boolean; recursive?: boolean },
): Promise<void> => {
  notImplemented("rm", normalizePath(path));
};

export const rmdir = async (path: string, ownerId: number): Promise<void> =>
  rm(path, ownerId, { recursive: false });

export const copy = async (src: string, dst: string, _ownerId: number): Promise<FsStat> =>
  notImplemented("copy", `${normalizePath(src)} -> ${normalizePath(dst)}`);

export const rename = async (src: string, dst: string, _ownerId: number): Promise<FsStat> =>
  notImplemented("rename", `${normalizePath(src)} -> ${normalizePath(dst)}`);

export const symlink = async (target: string, path: string, _ownerId: number): Promise<FsStat> =>
  notImplemented("symlink", `${normalizePath(path)} -> ${target}`);

export const readlink = async (path: string, _ownerId: number): Promise<string> =>
  notImplemented("readlink", normalizePath(path));

export const resolvePath = normalizePath;
export { basename, dirname, normalizePath };
