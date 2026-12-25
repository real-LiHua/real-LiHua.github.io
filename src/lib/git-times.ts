import { execFileSync } from "node:child_process";
import path from "node:path";

export interface GitTimes {
  createdAt: Date;
  updatedAt: Date;
}

const gitTimesCache = new Map<string, GitTimes | null>();

// `git log` lists commits newest first, so the first usable date is the last
// Change and the last usable date is the first commit that touched the file.
export const parseGitLogDates = (output: string): GitTimes | null => {
  const MIN_LINE_LENGTH = 0,
    LAST_INDEX = -1,
    FIRST_INDEX = 0,
    dates = output
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > MIN_LINE_LENGTH)
      .map((line) => new Date(line))
      .filter((date) => !Number.isNaN(date.valueOf()));

  if (dates.length === MIN_LINE_LENGTH) {
    return null;
  }

  const createdAt = dates.at(LAST_INDEX),
    updatedAt = dates.at(FIRST_INDEX);
  if (createdAt === undefined || updatedAt === undefined) {
    return null;
  }

  return {
    createdAt,
    updatedAt,
  };
};

export const getGitTimes = (filePath: string, cwd = process.cwd()): GitTimes | null => {
  const absolutePath = path.resolve(cwd, filePath),
    cacheKey = `${cwd}\0${absolutePath}`,
    cached = gitTimesCache.get(cacheKey);
  if (cached !== undefined) {
    return cached;
  }

  let times: GitTimes | null;
  try {
    const output = execFileSync("git", ["log", "--follow", "--format=%aI", "--", absolutePath], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 5000,
      windowsHide: true,
    });
    times = parseGitLogDates(output);
  } catch {
    // Git may be unavailable, or the file may be untracked. Callers fall back
    // To the frontmatter publication date.
    times = null;
  }

  gitTimesCache.set(cacheKey, times);
  return times;
};
