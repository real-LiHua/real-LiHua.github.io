import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { WEBMCP_GO_TO_SOURCE, patchWebMcpNavigation } from "../../src/lib/webmcp-client-patch";

describe("patchWebMcpNavigation", () => {
  it("makes a missing confirmation hook fail closed", () => {
    const patched = patchWebMcpNavigation(`name: 'go_to',\n${WEBMCP_GO_TO_SOURCE}`);

    assert.match(patched, /无法确认导航/u);
    assert.equal(patched.includes(WEBMCP_GO_TO_SOURCE), false);
  });

  it("fails explicitly when the upstream navigation source changes", () => {
    assert.throws(
      () => patchWebMcpNavigation("name: 'go_to',\nif (true) {}"),
      /upstream source changed/u,
    );
  });

  it("leaves injected clients without a navigation tool untouched", () => {
    assert.equal(patchWebMcpNavigation("const answer = 42;"), "const answer = 42;");
  });
});
