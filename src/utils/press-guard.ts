// Wraps a press handler so a second tap on the same control is ignored while the first is still running, and for a short
// moment after it. Handles that return a promise (sign in, save) stay locked until the promise settles.
export function createPressGuard(windowMs = 600) {
  let lockedUntil = 0;
  let running = false;
  return function guard<Args extends unknown[]>(handler: ((...args: Args) => unknown) | undefined) {
    return (...args: Args): void => {
      if (!handler) return;
      const now = Date.now();
      if (running || now < lockedUntil) return;
      lockedUntil = now + windowMs;
      const result = handler(...args);
      if (result && typeof (result as Promise<unknown>).then === 'function') {
        running = true;
        const release = () => {
          running = false;
          lockedUntil = Date.now() + 150;
        };
        (result as Promise<unknown>).then(release, release);
      }
    };
  };
}
