// The abortcontroller-polyfill UMD build looks for `self` or `global`.
// Map both to globalThis so it also works in isolates that only provide globalThis.
(globalThis as any).self ??= globalThis;
(globalThis as any).global ??= globalThis;
