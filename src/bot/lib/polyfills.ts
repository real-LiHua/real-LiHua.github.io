/**
 * The tgcloud 运行时（V8 isolate）缺少 Web Streams（ReadableStream /
 * WritableStream / TransformStream）以及 AbortController / AbortSignal，
 * 但 @xsai/text 内部会用到它们。这里引入标准 polyfill 补全。
 */
import "./global-shim.js";
import "abortcontroller-polyfill/dist/abortcontroller-polyfill-only.js";
import "web-streams-polyfill/polyfill";
