import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { parse as parseYaml } from "yaml";

import { SKILL_QUERIES } from "./skill-queries";

interface LockedSkill {
  source: string;
  sourceType: string;
  skillPath: string;
  computedHash: string;
}

interface SkillsLock {
  version: number;
  skills: Record<string, LockedSkill>;
}

interface SkillFrontmatter {
  name?: unknown;
  description?: unknown;
}

export interface InstalledSkill {
  name: string;
  displayName: string;
  description: string;
  /** Raw URL of the upstream SKILL.md; the lock file carries no pinned commit. */
  url: string;
  publisher: { identifier: string; displayName: string };
  representativeQueries: readonly string[];
}

const FRONTMATTER_PATTERN = /^---\r?\n(?<frontmatter>[\s\S]*?)\r?\n---/u,
  GITHUB_SOURCE_PATTERN = /^(?<owner>[^/]+)\/[^/]+$/u,
  MAX_DESCRIPTION_LENGTH = 200;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isSkillsLock(value: unknown): value is SkillsLock {
  return isRecord(value) && typeof value.version === "number" && typeof value.skills === "object";
}

/**
 * Keep the catalog description to one readable sentence.
 *
 * The upstream descriptions are written for an agent's context, so the full text (sometimes 2,000
 * characters) would bloat the catalog without adding discovery value.
 *
 * @param {string} description - The raw upstream description.
 * @returns {string} A single sentence, clipped to `MAX_DESCRIPTION_LENGTH` when needed.
 */
export function summarizeDescription(description: string): string {
  const text = description.replaceAll(/\s+/gu, " ").trim(),
    sentence = /^(?<sentence>.*?[.!?])(?:\s|$)/su.exec(text)?.groups?.sentence ?? text;

  if (sentence.length <= MAX_DESCRIPTION_LENGTH) {
    return sentence;
  }

  const clipped = sentence.slice(0, MAX_DESCRIPTION_LENGTH);
  return `${clipped.slice(0, Math.max(clipped.lastIndexOf(" "), 1))}…`;
}

function readFrontmatter(skillFile: string, name: string): SkillFrontmatter {
  const source = readFileSync(skillFile, "utf8"),
    block = FRONTMATTER_PATTERN.exec(source)?.groups?.frontmatter;

  if (block === undefined) {
    throw new Error(`Skill "${name}" has no YAML frontmatter: ${skillFile}`);
  }

  const parsed: unknown = parseYaml(block);
  if (!isRecord(parsed)) {
    throw new Error(`Skill "${name}" frontmatter is not a mapping: ${skillFile}`);
  }

  return parsed;
}

function isSkillQueryCountValid(
  queries: readonly string[] | undefined,
): queries is readonly string[] {
  return queries !== undefined && queries.length >= 2 && queries.length <= 5;
}

function getSkillDescription(frontmatter: SkillFrontmatter): string {
  return typeof frontmatter.description === "string" ? frontmatter.description.trim() : "";
}

function validateSkillDescription(description: string, name: string): void {
  if (description === "") {
    throw new Error(`Skill "${name}" has no description in its frontmatter.`);
  }
}

function validateSkillSource(entry: LockedSkill, name: string): void {
  if (entry.sourceType !== "github") {
    throw new Error(`Skill "${name}" is not sourced from GitHub: ${entry.sourceType}`);
  }
}

function getSkillOwner(entry: LockedSkill, name: string): string {
  const owner = GITHUB_SOURCE_PATTERN.exec(entry.source)?.groups?.owner;
  if (owner === undefined) {
    throw new Error(`Skill "${name}" has an unexpected source: ${entry.source}`);
  }
  return owner;
}

interface SkillEntryData {
  name: string;
  frontmatter: SkillFrontmatter;
  description: string;
  entry: LockedSkill;
  owner: string;
}

function constructSkillEntry(data: SkillEntryData): InstalledSkill {
  return {
    description: summarizeDescription(data.description),
    displayName: typeof data.frontmatter.name === "string" ? data.frontmatter.name : data.name,
    name: data.name,
    publisher: {
      displayName: data.owner,
      identifier: `github.com/${data.owner}`,
    },
    representativeQueries: SKILL_QUERIES[data.name],
    url: `https://raw.githubusercontent.com/${data.entry.source}/HEAD/${data.entry.skillPath}`,
  };
}

function readSkillFrontmatter(
  skillFile: string,
  name: string,
): { frontmatter: SkillFrontmatter; description: string } {
  const frontmatter = readFrontmatter(skillFile, name);
  return { description: getSkillDescription(frontmatter), frontmatter };
}

function validateSkillEntry(description: string, entry: LockedSkill, name: string): void {
  validateSkillDescription(description, name);
  validateSkillSource(entry, name);
}

/**
 * Build a single installed skill entry from a lock entry.
 * @param {string} repositoryRoot - The repository root directory.
 * @param {string} name - The skill name.
 * @param {LockedSkill} entry - The locked skill entry.
 * @returns {InstalledSkill | undefined} The skill entry, or undefined when skipped.
 */
function buildSkillEntry(
  repositoryRoot: string,
  name: string,
  entry: LockedSkill,
): InstalledSkill | undefined {
  const queries = SKILL_QUERIES[name];
  if (!isSkillQueryCountValid(queries)) {
    return undefined;
  }
  const skillFile = path.join(repositoryRoot, ".agents", "skills", name, "SKILL.md");
  if (!existsSync(skillFile)) {
    return undefined;
  }
  const { frontmatter, description } = readSkillFrontmatter(skillFile, name);
  validateSkillEntry(description, entry, name);
  const owner = getSkillOwner(entry, name);
  return constructSkillEntry({ description, entry, frontmatter, name, owner });
}

/**
 * Build installed skills from the lock file entries.
 * @param {string} repositoryRoot - The repository root directory.
 * @param {LockedSkills} skills - The locked skills map.
 * @returns {InstalledSkill[]} The installed, catalog-ready skills.
 */
function buildInstalledSkills(repositoryRoot: string, skills: LockedSkills): InstalledSkill[] {
  return Object.entries(skills)
    .toSorted(([first], [second]) => first.localeCompare(second))
    .flatMap(([name, entry]) => {
      const skill = buildSkillEntry(repositoryRoot, name, entry);
      return skill === undefined ? [] : [skill];
    });
}

/**
 * Read the vendored skills that are actually installed.
 *
 * `skills-lock.json` lists every known skill, including ones that were never synced to
 * `.agents/skills`. Only installed skills with curated representative queries are published; local
 * tooling without queries is skipped so it cannot break the site build.
 *
 * @returns {InstalledSkill[]} The installed, catalog-ready skills sorted by name.
 */
export function loadInstalledSkills(): InstalledSkill[] {
  const repositoryRoot = process.cwd();
  const lockPath = path.join(repositoryRoot, "skills-lock.json");

  if (!existsSync(lockPath)) {
    throw new Error(`Cannot find skills-lock.json at ${lockPath}.`);
  }

  const lock: unknown = JSON.parse(readFileSync(lockPath, "utf8"));
  if (!isSkillsLock(lock)) {
    throw new Error(`skills-lock.json at ${lockPath} has an unexpected shape.`);
  }

  return buildInstalledSkills(repositoryRoot, lock.skills);
}

type LockedSkills = Record<string, LockedSkill>;
