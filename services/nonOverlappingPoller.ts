export interface PollerOptions {
  setIntervalFn?: (callback: () => void, delayMs: number) => unknown;
  clearIntervalFn?: (handle: unknown) => void;
}

/** Runs an initial refresh and polls without allowing requests to overlap. */
export const createNonOverlappingPoller = (
  task: () => Promise<unknown> | unknown,
  intervalMs: number,
  options: PollerOptions = {},
) => {
  const setIntervalFn = options.setIntervalFn ?? setInterval;
  const clearIntervalFn = options.clearIntervalFn ?? ((handle: unknown) => clearInterval(handle as ReturnType<typeof setInterval>));
  let timer: unknown | null = null;
  let inFlight = false;
  let stopped = false;

  const refresh = async () => {
    if (stopped || inFlight) return false;
    inFlight = true;
    try {
      await task();
      return true;
    } catch {
      // The caller owns visible error handling; keep the polling loop alive.
      return false;
    } finally {
      inFlight = false;
    }
  };

  return {
    refresh,
    start() {
      if (stopped || timer !== null) return;
      void refresh();
      timer = setIntervalFn(() => { void refresh(); }, intervalMs);
    },
    stop() {
      stopped = true;
      if (timer !== null) clearIntervalFn(timer);
      timer = null;
    },
  };
};
