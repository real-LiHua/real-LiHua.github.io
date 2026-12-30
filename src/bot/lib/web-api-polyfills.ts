/**
 * Minimal Web API polyfills for the tgcloud V8 isolate.
 *
 * The runtime exposes the platform fetch/FormData through `sdk` and has none
 * (or an incomplete set) of the other request/stream globals that @xsai/text
 * touches. Everything here is installed only when the global is missing, so a
 * native implementation is never replaced.
 */
import { adaptSdkResponse } from "./sdk-fetch-adapter.js";

/**
 * Encodes a string as UTF-8 without relying on TextEncoder.
 *
 * @param {string} value - The text to encode.
 * @returns {Uint8Array} The UTF-8 bytes.
 */
const utf8Encode = (value: string): Uint8Array<ArrayBuffer> => {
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

const toUint8Array = (input: AllowSharedBufferSource | null | undefined): Uint8Array => {
  if (input == null) {
    return new Uint8Array(0);
  }
  if (input instanceof Uint8Array) {
    return input;
  }
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  return new Uint8Array(input);
};

const concat = (a: Uint8Array, b: Uint8Array): Uint8Array => {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
};

class FormDataPolyfill {
  private readonly parts: [string, string][] = [];

  append(name: string, value: string): void {
    this.parts.push([name, value]);
  }

  set(name: string, value: string): void {
    this.parts.splice(0, this.parts.length, ...this.parts.filter(([key]) => key !== name), [
      name,
      value,
    ]);
  }

  get(name: string): string | null {
    return this.parts.find(([key]) => key === name)?.[1] ?? null;
  }

  getAll(name: string): string[] {
    return this.parts.filter(([key]) => key === name).map(([, value]) => value);
  }

  has(name: string): boolean {
    return this.parts.some(([key]) => key === name);
  }

  delete(name: string): void {
    for (let index = this.parts.length - 1; index >= 0; index -= 1) {
      if (this.parts[index]?.[0] === name) {
        this.parts.splice(index, 1);
      }
    }
  }

  forEach(
    callback: (value: string, name: string, parent: FormDataPolyfill) => void,
    thisArg?: unknown,
  ): void {
    for (const [name, value] of this.parts) {
      callback.call(thisArg, value, name, this);
    }
  }

  *entries(): IterableIterator<[string, string]> {
    for (const entry of this.parts) {
      yield entry;
    }
  }

  *keys(): IterableIterator<string> {
    for (const [name] of this.parts) {
      yield name;
    }
  }

  *values(): IterableIterator<string> {
    for (const [, value] of this.parts) {
      yield value;
    }
  }

  [Symbol.iterator](): IterableIterator<[string, string]> {
    return this.entries();
  }
}

class HeadersPolyfill {
  private readonly headers = new Map<string, string>();

  constructor(init?: HeadersInit | HeadersPolyfill) {
    if (init instanceof HeadersPolyfill) {
      init.forEach((value, key) => this.set(key, value));
      return;
    }
    if (init == null) {
      return;
    }
    if (typeof init === "object") {
      if (Symbol.iterator in Object(init)) {
        for (const [key, value] of init as Iterable<[string, string]>) {
          this.append(key, value);
        }
      } else {
        for (const [key, value] of Object.entries(init)) {
          if (value != null) {
            this.append(key, String(value));
          }
        }
      }
    }
  }

  append(name: string, value: string): void {
    const key = name.toLowerCase();
    const existing = this.headers.get(key);
    this.headers.set(key, existing === undefined ? value : `${existing}, ${value}`);
  }

  delete(name: string): void {
    this.headers.delete(name.toLowerCase());
  }

  get(name: string): string | null {
    return this.headers.get(name.toLowerCase()) ?? null;
  }

  has(name: string): boolean {
    return this.headers.has(name.toLowerCase());
  }

  set(name: string, value: string): void {
    this.headers.set(name.toLowerCase(), value);
  }

  forEach(
    callback: (value: string, key: string, parent: HeadersPolyfill) => void,
    thisArg?: unknown,
  ): void {
    for (const [key, value] of this.headers) {
      callback.call(thisArg, value, key, this);
    }
  }

  entries(): IterableIterator<[string, string]> {
    return this.headers.entries();
  }

  keys(): IterableIterator<string> {
    return this.headers.keys();
  }

  values(): IterableIterator<string> {
    return this.headers.values();
  }

  [Symbol.iterator](): IterableIterator<[string, string]> {
    return this.entries();
  }
}

class RequestPolyfill {
  readonly url: string;
  readonly method: string;
  readonly headers: HeadersPolyfill;
  readonly signal?: AbortSignal;
  private readonly bodyValue: BodyInit | null;
  private bodyConsumed = false;

  constructor(input: string | URL | Request | RequestPolyfill, init?: RequestInit) {
    if (input instanceof RequestPolyfill) {
      this.url = input.url;
      this.method = input.method;
      this.headers = new HeadersPolyfill(input.headers);
      this.signal = input.signal;
      this.bodyValue = input.bodyValue;
      this.bodyConsumed = input.bodyConsumed;
      return;
    }
    if (isRequestLike(input)) {
      const request = input as Request;
      this.url = request.url;
      this.method = request.method;
      this.headers = new HeadersPolyfill(request.headers);
      this.signal = request.signal;
      this.bodyValue = null;
      return;
    }
    this.url = input instanceof URL ? input.href : String(input);
    this.method = init?.method ?? "GET";
    this.headers = new HeadersPolyfill(init?.headers);
    this.signal = init?.signal ?? undefined;
    this.bodyValue = (init?.body as BodyInit | null) ?? null;
  }

  get body(): ReadableStream | null {
    if (this.bodyValue == null) {
      return null;
    }
    if (typeof ReadableStream !== "undefined" && this.bodyValue instanceof ReadableStream) {
      return this.bodyValue;
    }
    if (typeof this.bodyValue === "string") {
      return streamBytes(utf8Encode(this.bodyValue));
    }
    if (this.bodyValue instanceof ArrayBuffer) {
      return streamBytes(new Uint8Array(this.bodyValue));
    }
    if (ArrayBuffer.isView(this.bodyValue)) {
      return streamBytes(
        new Uint8Array(this.bodyValue.buffer, this.bodyValue.byteOffset, this.bodyValue.byteLength),
      );
    }
    return null;
  }

  get bodyUsed(): boolean {
    return this.bodyConsumed;
  }

  async text(): Promise<string> {
    if (this.bodyConsumed) {
      throw new TypeError("Body has already been read");
    }
    this.bodyConsumed = true;
    const body = this.bodyValue;
    if (body == null) {
      return "";
    }
    if (typeof body === "string") {
      return body;
    }
    if (body instanceof ArrayBuffer) {
      return new TextDecoder().decode(body);
    }
    if (ArrayBuffer.isView(body)) {
      return new TextDecoder().decode(body);
    }
    if (typeof ReadableStream !== "undefined" && body instanceof ReadableStream) {
      const reader = body.getReader();
      const decoder = new TextDecoder();
      let out = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        out += decoder.decode(value, { stream: true });
      }
      return out + decoder.decode();
    }
    if (body instanceof FormDataPolyfill) {
      throw new TypeError("FormData bodies are not supported by this polyfill");
    }
    return String(body);
  }

  async json(): Promise<unknown> {
    return JSON.parse(await this.text());
  }

  async arrayBuffer(): Promise<ArrayBuffer> {
    return utf8Encode(await this.text()).buffer;
  }

  async blob(): Promise<Blob> {
    return new Blob([await this.text()]);
  }

  clone(): RequestPolyfill {
    return new RequestPolyfill(this.url, {
      body: this.bodyValue == null ? undefined : (this.bodyValue as BodyInit),
      headers: [...this.headers],
      method: this.method,
      signal: this.signal,
    });
  }
}

const isRequestLike = (value: unknown): value is Request =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as Request).url === "string" &&
  typeof (value as Request).method === "string" &&
  (value as Request).headers != null;

const streamBytes = (bytes: Uint8Array): ReadableStream<Uint8Array> =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });

class TextDecoderPolyfill {
  readonly encoding = "utf8";
  readonly fatal: boolean;
  readonly ignoreBOM: boolean;
  private buffer: Uint8Array = new Uint8Array(0);

  constructor(_label?: string, options: { fatal?: boolean; ignoreBOM?: boolean } = {}) {
    this.fatal = options.fatal ?? false;
    this.ignoreBOM = options.ignoreBOM ?? false;
  }

  decode(input?: AllowSharedBufferSource | null, options?: { stream?: boolean }): string {
    const stream = options?.stream ?? false;
    let bytes = toUint8Array(input);
    if (this.buffer.length > 0) {
      bytes = concat(this.buffer, bytes);
      this.buffer = new Uint8Array(0);
    }
    if (
      !this.ignoreBOM &&
      bytes.length >= 3 &&
      bytes[0] === 0xef &&
      bytes[1] === 0xbb &&
      bytes[2] === 0xbf
    ) {
      bytes = bytes.subarray(3);
    }
    let out = "";
    let index = 0;
    while (index < bytes.length) {
      const byte = bytes[index]!;
      let length: number;
      let code: number;
      if (byte < 0x80) {
        length = 1;
        code = byte;
      } else if (byte >= 0xc2 && byte <= 0xdf) {
        length = 2;
        code = byte & 0x1f;
      } else if (byte >= 0xe0 && byte <= 0xef) {
        length = 3;
        code = byte & 0x0f;
      } else if (byte >= 0xf0 && byte <= 0xf4) {
        length = 4;
        code = byte & 0x07;
      } else {
        if (this.fatal) {
          throw new TypeError("Malformed UTF-8 data");
        }
        out += "\uFFFD";
        index += 1;
        continue;
      }
      if (index + length > bytes.length) {
        if (!stream) {
          if (this.fatal) {
            throw new TypeError("Malformed UTF-8 data");
          }
          out += "\uFFFD";
          index = bytes.length;
          break;
        }
        this.buffer = bytes.subarray(index);
        return out;
      }
      let valid = true;
      for (let offset = 1; offset < length; offset += 1) {
        const continuation = bytes[index + offset]!;
        if (continuation < 0x80 || continuation > 0xbf) {
          valid = false;
          break;
        }
        code = (code << 6) | (continuation & 0x3f);
      }
      if (
        !valid ||
        (length === 2 && code < 0x80) ||
        (length === 3 && code < 0x8_00) ||
        (length === 4 && code < 0x1_00_00) ||
        code > 0x10ffff ||
        (code >= 0xd800 && code <= 0xdfff)
      ) {
        if (this.fatal) {
          throw new TypeError("Malformed UTF-8 data");
        }
        out += "\uFFFD";
        index += 1;
        continue;
      }
      out += String.fromCodePoint(code);
      index += length;
    }
    if (stream) {
      this.buffer = bytes.subarray(index);
    } else {
      this.buffer = new Uint8Array(0);
    }
    return out;
  }
}

class TextDecoderStreamPolyfill {
  readonly readable: ReadableStream<string>;
  readonly writable: WritableStream<Uint8Array>;

  constructor() {
    const decoder = new TextDecoderPolyfill();
    const stream = new TransformStream<Uint8Array, string>({
      flush: (controller) => {
        const text = decoder.decode(undefined, { stream: false });
        if (text !== "") {
          controller.enqueue(text);
        }
      },
      transform: (chunk, controller) => {
        const text = decoder.decode(chunk, { stream: true });
        if (text !== "") {
          controller.enqueue(text);
        }
      },
    });
    this.readable = stream.readable;
    this.writable = stream.writable;
  }
}

export {
  FormDataPolyfill,
  HeadersPolyfill,
  RequestPolyfill,
  TextDecoderPolyfill,
  TextDecoderStreamPolyfill,
};

export interface PlatformFetchInit {
  method?: string;
  headers?: Record<string, string>;
  body?: unknown;
  signal?: AbortSignal;
}

export type PlatformFetch = (input: string, init?: PlatformFetchInit) => Promise<unknown>;

type FetchRequestInit = Omit<RequestInit, "headers"> & {
  headers?: HeadersInit | HeadersPolyfill;
};

const toPlainHeaders = (
  headers: HeadersInit | HeadersPolyfill | undefined,
): Record<string, string> | undefined => {
  if (headers == null) {
    return undefined;
  }
  if (
    typeof (headers as Headers).forEach === "function" &&
    typeof (headers as Headers).get === "function"
  ) {
    const record: Record<string, string> = {};
    (headers as Headers).forEach((value, key) => {
      record[key] = value;
    });
    return record;
  }
  return headers as Record<string, string>;
};

const toPlatformInit = (init: FetchRequestInit | undefined): PlatformFetchInit | undefined => {
  if (init == null) {
    return undefined;
  }
  return {
    body: init.body,
    headers: toPlainHeaders(init.headers),
    method: init.method,
    signal: init.signal ?? undefined,
  };
};

export function createPlatformFetch(sdkFetch: PlatformFetch) {
  return async (
    input: RequestInfo | URL | RequestPolyfill,
    init?: FetchRequestInit,
  ): Promise<unknown> => {
    const platformInit = toPlatformInit(init);
    if (typeof input === "string" || input instanceof URL) {
      return adaptSdkResponse(
        await sdkFetch(input instanceof URL ? input.href : input, platformInit),
      );
    }
    const request = input as Request;
    const headers: Record<string, string> = {};
    request.headers.forEach((value, key) => {
      headers[key] = value;
    });
    const body = request.body === null ? undefined : await request.text();
    return adaptSdkResponse(
      await sdkFetch(request.url, {
        body,
        headers,
        method: request.method,
        signal: request.signal,
      }),
    );
  };
}

export function installWebApis(): void {
  const globalObject = globalThis as unknown as Record<string, unknown>;
  if (globalObject.FormData === undefined) {
    globalObject.FormData = FormDataPolyfill;
  }
  if (globalObject.Headers === undefined) {
    globalObject.Headers = HeadersPolyfill;
  }
  if (globalObject.Request === undefined) {
    globalObject.Request = RequestPolyfill;
  }
  if (globalObject.TextDecoder === undefined) {
    globalObject.TextDecoder = TextDecoderPolyfill;
  }
  if (globalObject.TextDecoderStream === undefined) {
    globalObject.TextDecoderStream = TextDecoderStreamPolyfill;
  }
}
