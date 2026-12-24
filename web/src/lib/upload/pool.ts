/**
 * Runs `worker` over `items` with at most `concurrency` in flight. The first failure aborts the
 * others (through the signal each worker gets) and is rethrown once they've all settled.
 */
export async function runPool<T>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, signal: AbortSignal) => Promise<void>,
  signal?: AbortSignal,
): Promise<void> {
  const inner = new AbortController();
  const onOuterAbort = () => inner.abort(signal?.reason);
  signal?.addEventListener("abort", onOuterAbort);
  if (signal?.aborted) inner.abort(signal.reason);

  let next = 0;
  let failure: { error: unknown } | undefined;
  const lane = async () => {
    while (!inner.signal.aborted && next < items.length) {
      const item = items[next++]!;
      try {
        await worker(item, inner.signal);
      } catch (error) {
        failure ??= { error };
        inner.abort(error);
      }
    }
  };
  try {
    await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, lane));
  } finally {
    signal?.removeEventListener("abort", onOuterAbort);
  }
  if (failure) throw failure.error;
  if (signal?.aborted) throw signal.reason;
}
