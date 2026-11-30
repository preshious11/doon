import { useCallback, useEffect, useState } from 'react';

export type Remote<T> = { state: 'loading' } | { state: 'error' } | { state: 'ready'; data: T };

/** Runs one request when the screen opens (and again on reload) and says whether it is loading, failed or ready. */
export function useRemote<T>(load: () => Promise<T>, deps: readonly unknown[]): { result: Remote<T>; reload: () => void } {
  const [attempt, setAttempt] = useState(0);
  const key = `${JSON.stringify(deps)}#${attempt}`;
  // The answer is stored with the request it belongs to, so an old answer is never shown for a new request.
  const [answer, setAnswer] = useState<{ key: string; value: Remote<T> } | null>(null);

  useEffect(() => {
    let live = true;
    load()
      .then((data) => live && setAnswer({ key, value: { state: 'ready', data } }))
      .catch(() => live && setAnswer({ key, value: { state: 'error' } }));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  return { result: answer && answer.key === key ? answer.value : { state: 'loading' }, reload };
}
