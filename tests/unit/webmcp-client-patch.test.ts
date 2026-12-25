import { WEBMCP_GO_TO_SOURCE, patchWebMcpNavigation } from "../../src/lib/webmcp-client-patch";

import { describe, expect, it } from "vite-plus/test";

describe("webmcp navigation patching", () => {
  it("makes a missing confirmation hook fail closed", () => {
    expect.hasAssertions();

    const patched = patchWebMcpNavigation(`name: 'go_to',\n${WEBMCP_GO_TO_SOURCE}`);

    expect(patched).toMatch(/无法确认导航/u);
    expect(patched).not.toContain(WEBMCP_GO_TO_SOURCE);
  }, 10_000);

  it("fails explicitly when the upstream navigation source changes", () => {
    expect.hasAssertions();

    expect(() => patchWebMcpNavigation("name: 'go_to',\nif (true) {}")).toThrow(
      /upstream source changed/u,
    );
  }, 10_000);

  it("leaves injected clients without a navigation tool untouched", () => {
    expect.hasAssertions();

    expect(patchWebMcpNavigation("const answer = 42;")).toBe("const answer = 42");
  }, 10_000);
});
