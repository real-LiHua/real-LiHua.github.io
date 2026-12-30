import { readFile } from "node:fs/promises";
import { describe, expect, it, vi } from "vite-plus/test";

interface SendMessagePayload {
  chat_id: number;
  text: string;
}

const sendMessage = vi.fn<(payload: SendMessagePayload) => Promise<unknown>>();

vi.mock(import("sdk"), () => ({
  api: { sendMessage: (payload: SendMessagePayload) => sendMessage(payload) },
}));

const loadNotifyError = async () => {
  vi.resetModules();
  vi.stubEnv("TSDOWN_ADMIN_CHAT_ID", "42");
  return import("../../src/bot/lib/notify-error.js");
};

describe("bot error reporting — full details", () => {
  it("sends name, message, stack, cause and custom properties to admin", async () => {
    expect.hasAssertions();
    sendMessage.mockReset().mockResolvedValue({});
    const { notifyError } = await loadNotifyError();

    const cause = Object.assign(new Error("root cause"), { code: "E_CAUSE" });
    const error = Object.assign(new Error("outer failure"), {
      cause,
      code: "E_OUTER",
      description: "response failed",
      parameters: { retry_after: 3 },
    });

    await notifyError("test:context", error);

    expect(sendMessage).toHaveBeenCalledTimes(1);
    const [call] = sendMessage.mock.calls;
    expect(call[0].chat_id).toBe(42);
    expect(call[0].text).toContain("[bot error] test:context");
    expect(call[0].text).toContain("Error: outer failure");
    expect(call[0].text).toContain("at ");
    expect(call[0].text).toContain('code="E_OUTER"');
    expect(call[0].text).toContain('description="response failed"');
    expect(call[0].text).toContain("retry_after=3");
    expect(call[0].text).toContain("cause:");
    expect(call[0].text).toContain("Error: root cause");
    expect(call[0].text).toContain('code="E_CAUSE"');
  }, 10_000);

  it("serializes non-Error objects, circular references and primitives", async () => {
    expect.hasAssertions();
    sendMessage.mockReset().mockResolvedValue({});
    const { formatErrorReport } = await loadNotifyError();

    const circular: Record<string, unknown> = { description: "bad payload" };
    circular.self = circular;

    const objectReport = formatErrorReport("test:object", circular).join("\n");
    expect(objectReport).toContain('description="bad payload"');
    expect(objectReport).toContain("[circular]");

    expect(formatErrorReport("test:primitive", "plain failure").join("\n")).toContain(
      '"plain failure"',
    );
  }, 10_000);

  it("splits long reports into chunks without dropping details", async () => {
    expect.hasAssertions();
    sendMessage.mockReset().mockResolvedValue({});
    const { notifyError } = await loadNotifyError();

    const error = new Error("x".repeat(9000));
    await notifyError("test:long", error);

    expect(sendMessage.mock.calls.length).toBeGreaterThan(1);
    const texts = sendMessage.mock.calls.map((call) => call[0].text);
    for (const text of texts) {
      expect(text.length).toBeLessThanOrEqual(4096);
    }
    const details = texts.map((text) => text.replace(/^\[bot error\][^\n]*\n/u, "")).join("");
    expect(details).toContain("x".repeat(9000));
    expect(texts[0]).toContain("(part 1/");
  }, 10_000);

  it("never lets notification failures mask the original error", async () => {
    expect.hasAssertions();
    sendMessage.mockReset().mockRejectedValue(new Error("telegram down"));
    const { notifyError } = await loadNotifyError();

    await expect(notifyError("test:failure", new Error("boom"))).resolves.toBeUndefined();
  }, 10_000);
});

describe("bot error reporting — coverage", () => {
  it("reports errors in every bot endpoint, handler and library catch block", async () => {
    expect.hasAssertions();

    const sources = await Promise.all(
      [
        "src/bot/handlers/message.ts",
        "src/bot/endpoints/commentsAdd.ts",
        "src/bot/endpoints/commentsDelete.ts",
        "src/bot/endpoints/commentsEdit.ts",
        "src/bot/endpoints/commentsList.ts",
        "src/bot/endpoints/commentsUpvote.ts",
        "src/bot/endpoints/githubComments.ts",
        "src/bot/endpoints/getGroupNickname.ts",
        "src/bot/endpoints/notificationSettings.ts",
        "src/bot/lib/ai.ts",
      ].map(async (file) => [
        file,
        await readFile(new URL(`../../${file}`, import.meta.url), "utf8"),
      ]),
    );

    for (const [file, source] of sources) {
      expect(source, `${file} should report errors to admin`).toMatch(/notifyError\(/u);
      const catchBlocks = source.match(/\bcatch\b/gu) ?? [];
      const notifications = source.match(/notifyError\(/gu) ?? [];
      expect(
        notifications.length,
        `${file} catch blocks should all notify admin`,
      ).toBeGreaterThanOrEqual(catchBlocks.length);
    }
  }, 10_000);
});
