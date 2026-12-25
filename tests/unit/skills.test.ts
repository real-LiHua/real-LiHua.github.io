import { describe, expect, it } from "vite-plus/test";

import { loadInstalledSkills, summarizeDescription } from "../../src/lib/skills";

describe("summarizeDescription behavior", () => {
  it("keeps a single-sentence description as-is", () => {
    expect.hasAssertions();

    expect(summarizeDescription("Review the changes since a fixed point.")).toBe(
      "Review the changes since a fixed point.",
    );
  }, 10_000);

  it("drops sentences after the first", () => {
    expect.hasAssertions();

    expect(
      summarizeDescription("Build a prototype. Use when the user wants to explore a UI."),
    ).toBe("Build a prototype.");
  }, 10_000);

  it("collapses whitespace from folded YAML scalars", () => {
    expect.hasAssertions();

    expect(summarizeDescription("React composition patterns\n  that scale.")).toBe(
      "React composition patterns that scale.",
    );
  }, 10_000);

  it("clips long sentences at a word boundary", () => {
    expect.hasAssertions();

    const summary = summarizeDescription(`${"word ".repeat(100)}end.`);

    expect(summary.length).toBeLessThanOrEqual(201);
    expect(summary.endsWith("…")).toBe(true);
    expect(summary).not.toContain("  ");
  }, 10_000);
});

describe("installed skills", () => {
  const skills = loadInstalledSkills();

  it("includes only skills that are installed locally", () => {
    expect.hasAssertions();

    expect(skills.length).toBeGreaterThan(0);

    for (const skill of skills) {
      expect(skill.name.length).toBeGreaterThan(0);
      expect(skill.displayName.length).toBeGreaterThan(0);
    }
  }, 10_000);

  it("gives every skill 2 to 5 representative queries", () => {
    expect.hasAssertions();

    for (const skill of skills) {
      expect(
        skill.representativeQueries.length,
        `${skill.name} has ${skill.representativeQueries.length} queries`,
      ).toBeGreaterThanOrEqual(2);
      expect(skill.representativeQueries.length).toBeLessThanOrEqual(5);

      for (const query of skill.representativeQueries) {
        expect(query.trim().length).toBeGreaterThan(0);
      }
    }
  }, 10_000);

  it("points each skill at its upstream SKILL.md with an attributed publisher", () => {
    expect.hasAssertions();

    for (const skill of skills) {
      expect(skill.url).toMatch(/^https:\/\/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/HEAD\/.+$/u);
      expect(skill.url.endsWith("/SKILL.md")).toBe(true);
      expect(skill.publisher.identifier).toMatch(/^github\.com\/[^/]+$/u);
      expect(skill.description.length).toBeGreaterThan(0);
    }
  }, 10_000);

  it("produces unique skill names", () => {
    expect.hasAssertions();

    const names = skills.map((skill) => skill.name);

    expect(new Set(names).size).toBe(names.length);
  }, 10_000);
});
