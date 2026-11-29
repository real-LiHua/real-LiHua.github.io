/**
 * `astro-webmcp` has no confirmation policy for its injected `go_to` tool. Patch the exact upstream
 * source at injection time so a missing browser confirmation hook fails closed instead of
 * navigating an agent.
 */

export const WEBMCP_GO_TO_SOURCE = `if (mc.requestUserInteraction) {
                const approved = await mc.requestUserInteraction({
                    message: \`Navigate to "\${entry.title}" (\${entry.url})?\`,
                });
                if (!approved) {
                    return safeOutput({ cancelled: true, message: 'Navigation cancelled by user.' });
                }
            }
            window.location.href = entry.url;`;

const WEBMCP_GO_TO_FAIL_CLOSED_SOURCE = `if (!mc.requestUserInteraction) {
                return safeOutput({ cancelled: true, message: '无法确认导航：浏览器未提供用户确认机制，已取消导航。' });
            }
            const approved = await mc.requestUserInteraction({
                message: \`Navigate to "\${entry.title}" (\${entry.url})?\`,
            });
            if (!approved) {
                return safeOutput({ cancelled: true, message: 'Navigation cancelled by user.' });
            }
            window.location.href = entry.url;`;

export function patchWebMcpNavigation(source: string): string {
  if (!source.includes("name: 'go_to',")) {
    return source;
  }
  if (!source.includes(WEBMCP_GO_TO_SOURCE)) {
    throw new Error("astro-webmcp upstream source changed; update the fail-closed patch.");
  }
  return source.replace(WEBMCP_GO_TO_SOURCE, WEBMCP_GO_TO_FAIL_CLOSED_SOURCE);
}
