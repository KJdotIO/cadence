/** Where requests wait until YouTube's page can answer. */
export const createGate = () => {
  const make = () => {
    const next = Promise.withResolvers<void>();
    // Often nobody waits when it is dropped.
    next.promise.catch(() => undefined);
    return next;
  };
  let waiting = make();
  let isOpen = false;
  return {
    ready: () => waiting.promise,
    isOpen: () => isOpen,
    open: () => {
      isOpen = true;
      waiting.resolve();
    },
    /** Whoever comes now waits. Whoever waits already goes on waiting. */
    close: () => {
      if (isOpen) waiting = make();
      isOpen = false;
    },
    /** What one account asked for must never be done for the next one. */
    drop: () => {
      waiting.reject(new Error('The account has changed'));
      waiting = make();
      isOpen = false;
    },
  };
};
