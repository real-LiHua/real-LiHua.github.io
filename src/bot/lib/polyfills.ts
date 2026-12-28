/**
 * The tgcloud 运行时（V8 isolate）缺少 Web Streams 的 TransformStream、
 * 以及 AbortController / AbortSignal，但 @xsai/text 内部会用到它们。
 * AbortController / AbortSignal 由 abortcontroller-polyfill 提供，
 * TransformStream 由这里提供最小 polyfill。
 */
import "./global-shim.js";
import "abortcontroller-polyfill/dist/abortcontroller-polyfill-only.js";

interface PolyfillController<Output> {
  enqueue: (chunk: Output) => void;
  error: (reason?: unknown) => void;
  terminate: () => void;
}

interface PolyfillTransformer<Input, Output> {
  flush?: (controller: PolyfillController<Output>) => void | Promise<void>;
  start?: (controller: PolyfillController<Output>) => void | Promise<void>;
  transform?: (chunk: Input, controller: PolyfillController<Output>) => void | Promise<void>;
}

class TransformStreamPolyfill<Input = unknown, Output = unknown> {
  readable: ReadableStream<Output>;
  writable: WritableStream<Input>;

  constructor(transformer: PolyfillTransformer<Input, Output> = {}) {
    let controller!: ReadableStreamDefaultController<Output>;

    this.readable = new ReadableStream<Output>({
      start(streamController) {
        controller = streamController;
        const ctrl: PolyfillController<Output> = {
          enqueue: (chunk) => controller.enqueue(chunk),
          error: (reason) => controller.error(reason),
          terminate: () => controller.close(),
        };
        return transformer.start?.(ctrl);
      },
    });

    const ctrl = (): PolyfillController<Output> => ({
      enqueue: (chunk) => controller.enqueue(chunk),
      error: (reason) => controller.error(reason),
      terminate: () => controller.close(),
    });

    this.writable = new WritableStream<Input>({
      abort(reason) {
        controller.error(reason);
      },
      async close() {
        if (transformer.flush) {
          await transformer.flush(ctrl());
          return;
        }
        controller.close();
      },
      async write(chunk) {
        if (transformer.transform) {
          await transformer.transform(chunk, ctrl());
          return;
        }
        controller.enqueue(chunk as unknown as Output);
      },
    });
  }
}

const globals = globalThis as unknown as { TransformStream?: unknown };
if (globals.TransformStream === undefined) {
  globals.TransformStream = TransformStreamPolyfill;
}
