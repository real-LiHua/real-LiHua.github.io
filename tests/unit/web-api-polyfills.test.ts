import { describe, expect, it } from "vite-plus/test";

import {
  FormDataPolyfill,
  HeadersPolyfill,
  RequestPolyfill,
  TextDecoderPolyfill,
  TextDecoderStreamPolyfill,
  createPlatformFetch,
  installWebApis,
} from "../../src/bot/lib/web-api-polyfills";

const encoder = new TextEncoder();

const collectText = async (stream: ReadableStream<string>): Promise<string> => {
  const reader = stream.getReader();
  const chunks: string[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    chunks.push(value);
  }
  return chunks.join("");
};

const readAllBytes = async (stream: ReadableStream<Uint8Array>): Promise<Uint8Array> => {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    chunks.push(value);
  }
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
};

const fetchWithResponse = (response: unknown) => createPlatformFetch(async () => response);

const createReader = (payload: Uint8Array) => {
  let remaining = payload;
  return {
    cancel: async () => {},
    read: async (): Promise<{ done: boolean; value?: Uint8Array }> => {
      if (remaining.byteLength === 0) {
        return { done: true, value: undefined };
      }
      const value = remaining;
      remaining = new Uint8Array(0);
      return { done: false, value };
    },
  };
};

describe("form data", () => {
  it("stores and reads string entries", () => {
    const form = new FormDataPolyfill();
    form.append("a", "1");
    form.append("a", "2");
    form.append("b", "3");

    expect(form.get("a")).toBe("1");
    expect(form.getAll("a")).toStrictEqual(["1", "2"]);
    expect(form.has("b")).toBe(true);
  });

  it("updates and deletes entries", () => {
    const form = new FormDataPolyfill();
    form.append("a", "1");
    form.append("b", "3");

    form.set("a", "9");
    expect(form.getAll("a")).toStrictEqual(["9"]);

    form.delete("b");
    expect(form.has("b")).toBe(false);
    expect([...form]).toStrictEqual([["a", "9"]]);
  });
});

describe("headers", () => {
  it("normalizes names and combines appended values", () => {
    const headers = new HeadersPolyfill({ "X-Test": "one" });
    headers.append("x-test", "two");
    headers.set("X-TEST", "three");

    expect(headers.get("x-test")).toBe("three");
    expect([...headers.keys()]).toStrictEqual(["x-test"]);
    expect([...headers.values()]).toStrictEqual(["three"]);
    expect([...headers.entries()]).toStrictEqual([["x-test", "three"]]);
  });

  it("iterates with forEach", () => {
    const headers = new HeadersPolyfill([
      ["a", "1"],
      ["b", "2"],
    ]);
    const seen: string[] = [];
    headers.forEach((value, key) => seen.push(`${key}=${value}`));
    expect(seen).toStrictEqual(["a=1", "b=2"]);
  });
});

describe("requests", () => {
  it("reads JSON bodies and enforces a single read", async () => {
    const request = new RequestPolyfill("https://example.com/a", {
      body: JSON.stringify({ hello: "world" }),
      headers: { "content-type": "application/json" },
      method: "POST",
    });

    expect(request.method).toBe("POST");
    expect(request.headers.get("content-type")).toBe("application/json");
    await expect(request.json()).resolves.toStrictEqual({ hello: "world" });
    expect(request.bodyUsed).toBe(true);
    await expect(request.text()).rejects.toThrow("Body has already been read");
  });

  it("clones without consuming the original body", async () => {
    const request = new RequestPolyfill("https://example.com/b", { body: "payload" });
    const clone = request.clone();

    await expect(clone.text()).resolves.toBe("payload");
    await expect(request.text()).resolves.toBe("payload");
  });

  it("copies the body when constructed from another polyfill request", async () => {
    const source = new RequestPolyfill("https://example.com/c", { body: "abc" });
    const copy = new RequestPolyfill(source);
    await expect(copy.text()).resolves.toBe("abc");
  });
});

describe("text decoder", () => {
  it("decodes UTF-8 including code points outside the BMP", () => {
    expect(new TextDecoderPolyfill().decode(encoder.encode("héllo 😀"))).toBe("héllo 😀");
  });

  it("holds back incomplete sequences across stream chunks", () => {
    const decoder = new TextDecoderPolyfill();
    const bytes = encoder.encode("a😀b");

    expect(decoder.decode(bytes.subarray(0, 2), { stream: true })).toBe("a");
    expect(decoder.decode(bytes.subarray(2, 4), { stream: true })).toBe("");
    expect(decoder.decode(bytes.subarray(4), { stream: true })).toBe("😀b");
    expect(decoder.decode(undefined, { stream: true })).toBe("");
  });

  it("strips a leading BOM and replaces invalid bytes", () => {
    const decoder = new TextDecoderPolyfill();
    expect(decoder.decode(encoder.encode("\uFEFFhi"))).toBe("hi");
    expect(new TextDecoderPolyfill().decode(new Uint8Array([0xff]))).toBe("\uFFFD");
    expect(() =>
      new TextDecoderPolyfill(undefined, { fatal: true }).decode(new Uint8Array([0xff])),
    ).toThrow("Malformed UTF-8 data");
  });
});

describe("text decoder stream", () => {
  it("decodes a byte stream into text", async () => {
    const stream = new TextDecoderStreamPolyfill();
    const writer = stream.writable.getWriter();
    const reading = collectText(stream.readable);
    writer.write(encoder.encode("hello "));
    writer.write(encoder.encode("😀"));
    await writer.close();

    await expect(reading).resolves.toBe("hello 😀");
  });
});

describe("platform fetch", () => {
  it("passes string URLs and init to the platform fetch", async () => {
    const calls: { input: string; init: unknown }[] = [];
    const fetch = createPlatformFetch(async (input, init) => {
      calls.push({ init, input });
      return { ok: true };
    });

    await fetch("https://example.com/x", {
      body: "hi",
      headers: { "x-a": "b" },
      method: "POST",
    });

    expect(calls).toStrictEqual([
      {
        init: { body: "hi", headers: { "x-a": "b" }, method: "POST", signal: undefined },
        input: "https://example.com/x",
      },
    ]);
  });

  it("converts Request objects into url, method, headers and body", async () => {
    const calls: { init: any; input: string }[] = [];
    const fetch = createPlatformFetch(async (input, init) => {
      calls.push({ init, input });
      return { ok: true };
    });

    await fetch(
      new RequestPolyfill("https://example.com/y", {
        body: "payload",
        headers: { "x-test": "yes" },
        method: "PUT",
      }),
    );

    expect(calls).toHaveLength(1);
    expect(calls[0]?.input).toBe("https://example.com/y");
    expect(calls[0]?.init.method).toBe("PUT");
    expect(calls[0]?.init.headers).toStrictEqual({ "x-test": "yes" });
    expect(calls[0]?.init.body).toBe("payload");
  });

  it("normalizes Headers instances into plain records", async () => {
    const calls: { init: any }[] = [];
    const fetch = createPlatformFetch(async (_input, init) => {
      calls.push({ init });
      return { ok: true };
    });

    await fetch("https://example.com/z", { headers: new HeadersPolyfill({ "x-a": "1" }) });

    expect(calls[0]?.init.headers).toStrictEqual({ "x-a": "1" });
  });

  it("converts an async-iterable SDK body into a web stream", async () => {
    const payload = encoder.encode("hello stream");
    const response = (await fetchWithResponse({
      body: {
        async *[Symbol.asyncIterator]() {
          yield payload.subarray(0, 5);
          yield payload.subarray(5);
        },
      },
      text: async () => "",
    })("https://example.com/x")) as unknown as { body: ReadableStream<Uint8Array> };

    expect(response.body.pipeThrough).toBeTypeOf("function");
    expect(new TextDecoder().decode(await readAllBytes(response.body))).toBe("hello stream");
  });

  it("calls iterator.return when an async-iterable body is cancelled", async () => {
    let returned = false;
    const response = (await fetchWithResponse({
      body: {
        async *[Symbol.asyncIterator]() {
          try {
            yield encoder.encode("chunk");
            yield encoder.encode("more");
          } finally {
            returned = true;
          }
        },
      },
      text: async () => "",
    })("https://example.com/cancel")) as unknown as { body: ReadableStream<Uint8Array> };

    const reader = response.body.getReader();
    expect(new TextDecoder().decode((await reader.read()).value)).toBe("chunk");
    await reader.cancel();
    expect(returned).toBe(true);
  });

  it("converts a reader-like SDK body into a web stream", async () => {
    const response = (await fetchWithResponse({
      body: { getReader: () => createReader(encoder.encode("reader body")) },
      text: async () => "",
    })("https://example.com/w")) as unknown as { body: ReadableStream<Uint8Array> };

    expect(new TextDecoder().decode(await readAllBytes(response.body))).toBe("reader body");
  });

  it("falls back to text when the SDK body is null", async () => {
    const response = (await fetchWithResponse({
      body: null,
      text: async () => "hello text",
    })("https://example.com/y")) as unknown as { body: ReadableStream<Uint8Array> };

    expect(new TextDecoder().decode(await readAllBytes(response.body))).toBe("hello text");
  });

  it("keeps a web ReadableStream body as-is", async () => {
    const original = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode("keep"));
        controller.close();
      },
    });
    const response = (await fetchWithResponse({ body: original, text: async () => "" })(
      "https://example.com/z",
    )) as unknown as { body: ReadableStream<Uint8Array> };

    expect(response.body).toBe(original);
  });
});

describe("global installation", () => {
  it("installs only missing globals and keeps existing ones", () => {
    const globals = globalThis as unknown as Record<string, unknown>;
    const originals = {
      FormData: globals.FormData,
      Headers: globals.Headers,
      Request: globals.Request,
      TextDecoder: globals.TextDecoder,
      TextDecoderStream: globals.TextDecoderStream,
    };
    const sentinel = { forEach: () => {} };

    try {
      globals.Headers = sentinel;
      delete globals.Request;
      delete globals.TextDecoder;
      delete globals.TextDecoderStream;
      delete globals.FormData;

      installWebApis();

      expect(globals.Headers).toBe(sentinel);
      expect(globals.Request).toBe(RequestPolyfill);
      expect(globals.TextDecoder).toBe(TextDecoderPolyfill);
      expect(globals.TextDecoderStream).toBe(TextDecoderStreamPolyfill);
      expect(globals.FormData).toBe(FormDataPolyfill);
    } finally {
      globals.Headers = originals.Headers;
      globals.Request = originals.Request;
      globals.TextDecoder = originals.TextDecoder;
      globals.TextDecoderStream = originals.TextDecoderStream;
      globals.FormData = originals.FormData;
    }
  });
});
