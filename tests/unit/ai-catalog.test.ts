import { describe, expect, it } from "vite-plus/test";
import { type AiCatalogEntry, buildAiCatalog } from "../../src/lib/ai-catalog";
import type { InstalledSkill } from "../../src/lib/skills";

const UPDATED_AT = "2026-11-12T00:00:00.000Z";
const URN_PATTERN = /^urn:air:[a-zA-Z0-9.-]+(?::[a-zA-Z0-9._:-]+)?:[a-zA-Z0-9._-]+$/u;
const SKILL: InstalledSkill = {
  description: "Review the changes since a fixed point.",
  displayName: "code-review",
  name: "code-review",
  publisher: { displayName: "mattpocock", identifier: "github.com/mattpocock" },
  representativeQueries: ["Review my branch since main", "Review this PR against our standards"],
  url: "https://raw.githubusercontent.com/mattpocock/skills/HEAD/skills/engineering/code-review/SKILL.md",
};

const expectArdEntries = (entries: AiCatalogEntry[]): void => {
  for (const entry of entries) {
    expect(entry.identifier).toMatch(URN_PATTERN);
    expect(entry.displayName.length).toBeGreaterThan(0);
    expect(entry.representativeQueries.length).toBeGreaterThanOrEqual(2);
    expect(entry.representativeQueries.length).toBeLessThanOrEqual(5);
    expect(entry.updatedAt).toBe(UPDATED_AT);

    if (entry.type === "application/mcp-server-card+json") {
      expect(entry.data.version).toBe(entry.data.version.trim());
    }
  }
};

const expectSkillEntry = (entry: AiCatalogEntry): void => {
  expect(entry).toStrictEqual({
    description: SKILL.description,
    displayName: "code-review",
    identifier: "urn:air:example.org:skill:code-review",
    publisher: SKILL.publisher,
    representativeQueries: SKILL.representativeQueries,
    tags: ["agent-skill"],
    type: "application/agent-skills+md",
    updatedAt: UPDATED_AT,
    url: SKILL.url,
  });
};

describe("ai catalog host identity", () => {
  it("derives host identity and entry identifiers from the site domain", () => {
    expect.hasAssertions();

    const catalog = buildAiCatalog(new URL("https://example.org/"), UPDATED_AT, []);

    expect(catalog.host.identifier).toBe("example.org");
    expect(catalog.entries.map((entry) => entry.identifier)).toStrictEqual([
      "urn:air:example.org:mcp:astro-docs",
      "urn:air:example.org:mcp:mdn-web-docs",
      "urn:air:example.org:mcp:playwright",
      "urn:air:example.org:mcp:shadcn",
    ]);
  }, 10_000);

  it("does not leak another domain into a mirror catalog", () => {
    expect.hasAssertions();

    const catalog = buildAiCatalog(new URL("https://mirror.example.net/blog/"), UPDATED_AT, [
        SKILL,
      ]),
      serialized = JSON.stringify(catalog);

    expect(catalog.host.identifier).toBe("mirror.example.net");
    expect(serialized).not.toContain("real-lihua.github.io");
  }, 10_000);
});

describe("ai catalog entries", () => {
  it("emits ARD-compliant entries", () => {
    expect.hasAssertions();

    const catalog = buildAiCatalog(new URL("https://real-lihua.github.io"), UPDATED_AT, [SKILL]);

    expect(catalog.specVersion).toBe("1.0");

    expectArdEntries(catalog.entries);
  }, 10_000);

  it("keeps the upstream publisher separate from the catalog host", () => {
    expect.hasAssertions();

    const catalog = buildAiCatalog(new URL("https://example.org"), UPDATED_AT, [SKILL]);

    expect(catalog.entries.map((entry) => entry.publisher.identifier)).toStrictEqual([
      "astro.build",
      "mozilla.org",
      "microsoft.com",
      "ui.shadcn.com",
      "github.com/mattpocock",
    ]);
  }, 10_000);

  it("lists skills as markdown skill artifacts pointing upstream", () => {
    expect.hasAssertions();

    const catalog = buildAiCatalog(new URL("https://example.org"), UPDATED_AT, [SKILL]),
      entry = catalog.entries.at(-1);
    expect(entry).toBeDefined();
    expectSkillEntry(entry!);
  }, 10_000);
});
