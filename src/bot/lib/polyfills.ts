/**
 * The tgcloud 运行时（V8 isolate）缺少 Web Streams（ReadableStream /
 * WritableStream / TransformStream）、URL / URLSearchParams 以及
 * AbortController / AbortSignal，但 @xsai/text 和 SDK 内部会用到它们。
 * 这里引入标准 polyfill 补全。
 */
import "./global-shim.js";
import "abortcontroller-polyfill/dist/abortcontroller-polyfill-only.js";
import "web-streams-polyfill/polyfill";
import { URL as WhatwgURL, URLSearchParams as WhatwgURLSearchParams } from "whatwg-url";

if (globalThis.URL === undefined || globalThis.URLSearchParams === undefined) {
  (globalThis as any).URL = WhatwgURL;
  (globalThis as any).URLSearchParams = WhatwgURLSearchParams;
}
