/**
 * Combine abort signals: aborted as soon as any input is.
 *
 * Uses the runtime's `AbortSignal.any` where present. Bun 1.1.0 lacks it
 * (checked 2026-12-15) although `engines` admits that version, so the fallback
 * wires the same behaviour by hand. `native` is a test seam: pass `null` to
 * exercise the fallback.
 */
const NATIVE_ANY: ((signals: AbortSignal[]) => AbortSignal) | undefined =
  typeof AbortSignal.any === 'function' ? AbortSignal.any.bind(AbortSignal) : undefined;

export function anySignal(
  signals: AbortSignal[],
  native: ((signals: AbortSignal[]) => AbortSignal) | null = NATIVE_ANY ?? null,
): AbortSignal {
  if (native) return native(signals);
  const controller = new AbortController();
  for (const signal of signals) {
    if (signal.aborted) {
      controller.abort(signal.reason);
      return controller.signal;
    }
  }
  for (const signal of signals) {
    signal.addEventListener('abort', () => controller.abort(signal.reason), {
      once: true,
      // Detach every listener once the combined signal fires.
      signal: controller.signal,
    });
  }
  return controller.signal;
}
