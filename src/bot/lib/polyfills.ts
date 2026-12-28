/**
 * The tgcloud 运行时（V8 isolate）缺少 Web Streams（ReadableStream /
 * WritableStream / TransformStream）、URL / URLSearchParams、
 * AbortController / AbortSignal、FormData，以及 @xsai/text 用到的
 * Headers / Request / TextDecoderStream。平台的 fetch 放在 `sdk` 里，
 * 其余由这里补全（仅在全局缺失时安装）。
 */
import "./global-shim.js";
import { fetch as sdkFetch } from "sdk";
import "abortcontroller-polyfill/dist/abortcontroller-polyfill-only.js";
import "web-streams-polyfill/polyfill";
import { URL as WhatwgURL, URLSearchParams as WhatwgURLSearchParams } from "whatwg-url";
import { createPlatformFetch, installWebApis, type PlatformFetch } from "./web-api-polyfills.js";

if (globalThis.URL === undefined || globalThis.URLSearchParams === undefined) {
  (globalThis as any).URL = WhatwgURL;
  (globalThis as any).URLSearchParams = WhatwgURLSearchParams;
}

installWebApis();

// The @xsai/text HTTP client reads the global fetch; the platform
// Implementation lives in `sdk`. SDK's .d.ts declares only
// String/Record<string, string>/string, while the runtime also accepts
// Signal and other body types, so assert the structure at this boundary.
(globalThis as any).fetch = createPlatformFetch(sdkFetch as unknown as PlatformFetch);
