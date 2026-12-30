/**
 * Adapts the tgcloud SDK fetch response to the Web fetch shape used by
 * @xsai/text.
 *
 * The SDK streams with `for await (const chunk of res.body)`, but @xsai/text
 * calls `res.body.pipeThrough(...)`. Convert async-iterable (or reader-like)
 * bodies into a web ReadableStream, and fall back to text() when the response
 * has no body at all.
 */

/**
 * Encodes a string as UTF-8 without relying on TextEncoder.
 *
 * @param {string} value - The text to encode.
 * @returns {Uint8Array} The UTF-8 bytes.
 */
const utf8Encode = (value: string): Uint8Array => {
  const bytes: number[] = [];
  for (const char of value) {
    const code = char.codePointAt(0)!;
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x8_00) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0x1_00_00) {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    }
  }
  return new Uint8Array(bytes);
};

const toBytes = (chunk: unknown): Uint8Array => {
  if (typeof chunk === "string") {
    return utf8Encode(chunk);
  }
  if (chunk instanceof Uint8Array) {
    return chunk;
  }
  if (chunk instanceof ArrayBuffer) {
    return new Uint8Array(chunk);
  }
  if (ArrayBuffer.isView(chunk)) {
    return new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength);
  }
  return utf8Encode(String(chunk));
};

interface BodyReader {
  read: () => Promise<{ done: boolean; value?: unknown }>;
  cancel?: () => Promise<void>;
}

interface ResponseLike {
  body?: unknown;
  text?: () => Promise<string>;
  [key: string]: unknown;
}

const readableFromAsyncIterable = (body: AsyncIterable<unknown>): ReadableStream<Uint8Array> => {
  const iterator = body[Symbol.asyncIterator]();
  return new ReadableStream<Uint8Array>({
    async cancel() {
      await iterator.return?.();
    },
    async pull(controller) {
      try {
        const { done, value } = await iterator.next();
        if (done) {
          controller.close();
          return;
        }
        controller.enqueue(toBytes(value));
      } catch (error) {
        controller.error(error);
      }
    },
  });
};

const readableFromReader = (body: { getReader(): BodyReader }): ReadableStream<Uint8Array> => {
  const reader = body.getReader();
  return new ReadableStream<Uint8Array>({
    cancel() {
      return reader.cancel?.();
    },
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) {
          controller.close();
          return;
        }
        controller.enqueue(toBytes(value));
      } catch (error) {
        controller.error(error);
      }
    },
  });
};

const toWebStream = (body: unknown): ReadableStream<Uint8Array> => {
  if (
    body !== null &&
    body !== undefined &&
    typeof (body as ReadableStream<Uint8Array>).pipeThrough === "function"
  ) {
    return body as ReadableStream<Uint8Array>;
  }
  if (
    body !== null &&
    body !== undefined &&
    typeof (body as { getReader?: unknown }).getReader === "function"
  ) {
    return readableFromReader(body as { getReader(): BodyReader });
  }
  if (
    body !== null &&
    body !== undefined &&
    typeof (body as AsyncIterable<unknown>)[Symbol.asyncIterator] === "function"
  ) {
    return readableFromAsyncIterable(body as AsyncIterable<unknown>);
  }
  if (typeof body === "string" || body instanceof ArrayBuffer || ArrayBuffer.isView(body)) {
    const bytes = toBytes(body);
    return new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      },
    });
  }
  throw new TypeError("Unsupported response body");
};

const withBody = (response: ResponseLike, body: ReadableStream<Uint8Array>): ResponseLike => {
  try {
    response.body = body;
    return response;
  } catch {
    const clone = Object.create(Object.getPrototypeOf(response)) as ResponseLike;
    for (const key of Object.keys(response)) {
      clone[key] = response[key];
    }
    clone.body = body;
    return clone;
  }
};

/**
 * Replaces the SDK body with a web ReadableStream when the SDK exposes an
 * async-iterable or reader-like body instead of a ReadableStream.
 *
 * @param response - The value returned by the SDK fetch.
 * @returns The response, with a web-readable body when necessary.
 */
export async function adaptSdkResponse(response: unknown): Promise<unknown> {
  if (response === null || response === undefined || typeof response !== "object") {
    return response;
  }
  const candidate = response as ResponseLike;
  const { body } = candidate;
  if (body !== null && body !== undefined) {
    if (typeof (body as ReadableStream<Uint8Array>).pipeThrough === "function") {
      return response;
    }
    return withBody(candidate, toWebStream(body));
  }
  if (typeof candidate.text === "function") {
    return withBody(candidate, toWebStream(await candidate.text()));
  }
  return response;
}
