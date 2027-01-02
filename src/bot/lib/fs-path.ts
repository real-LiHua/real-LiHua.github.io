export type FsPathErrorCode =
  | "EINVAL"
  | "ELOOP"
  | "ENOENT"
  | "ENOSYS"
  | "ENOTDIR"
  | "ENOTEMPTY"
  | "EEXIST"
  | "EISDIR"
  | "EPERM";

export class FsPathError extends Error {
  public readonly code: FsPathErrorCode;
  public readonly path: string | undefined;

  public constructor(code: FsPathErrorCode, message: string, path?: string) {
    super(message);
    this.name = "FsPathError";
    this.code = code;
    this.path = path;
  }
}

const MAX_PATH_LENGTH = 4096;
const MAX_SEGMENT_LENGTH = 255;

const assertValidSegment = (segment: string, original: string): void => {
  if (segment.length === 0 || segment === ".") {
    return;
  }
  if (segment === "..") {
    return;
  }
  if (segment.length > MAX_SEGMENT_LENGTH) {
    throw new FsPathError("EINVAL", "Path segment too long", original);
  }
  if (segment.includes("\0")) {
    throw new FsPathError("EINVAL", "Path contains NUL byte", original);
  }
  // Disallow slash is inherent (we split), but also reject control chars.
  for (let i = 0; i < segment.length; i += 1) {
    const code = segment.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      throw new FsPathError("EINVAL", "Path contains control characters", original);
    }
  }
};

/**
 * Normalize a VFS path to an absolute canonical form.
 * - Resolves `.` and `..` segments.
 * - Collapses duplicate slashes.
 * - Rejects control chars, NUL, and overlong segments/paths.
 * - Returns `/` for the root.
 */
export const normalizePath = (input: string): string => {
  if (typeof input !== "string") {
    throw new FsPathError("EINVAL", "Path must be a string");
  }
  if (input.length === 0) {
    throw new FsPathError("EINVAL", "Path must not be empty");
  }
  if (input.length > MAX_PATH_LENGTH) {
    throw new FsPathError("EINVAL", "Path too long", input);
  }
  if (!input.startsWith("/")) {
    // Treat as absolute-rooted in this VFS; callers should resolve cwd themselves.
    throw new FsPathError("EINVAL", "Path must be absolute", input);
  }

  const rawSegments = input.split("/");
  const stack: string[] = [];
  for (const segment of rawSegments) {
    if (segment === "" || segment === ".") {
      continue;
    }
    assertValidSegment(segment, input);
    if (segment === "..") {
      if (stack.length > 0) {
        stack.pop();
      }
      // At root, `..` clamps to root.
      continue;
    }
    stack.push(segment);
  }

  const normalized = `/${stack.join("/")}`;
  if (normalized.length > MAX_PATH_LENGTH) {
    throw new FsPathError("EINVAL", "Path too long", input);
  }
  return normalized;
};

export const dirname = (path: string): string => {
  const normalized = normalizePath(path);
  if (normalized === "/") {
    return "/";
  }
  const index = normalized.lastIndexOf("/");
  if (index <= 0) {
    return "/";
  }
  return normalized.slice(0, index);
};

export const basename = (path: string): string => {
  const normalized = normalizePath(path);
  if (normalized === "/") {
    return "";
  }
  const index = normalized.lastIndexOf("/");
  return normalized.slice(index + 1);
};
