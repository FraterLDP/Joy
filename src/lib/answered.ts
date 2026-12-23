/**
 * Asks again when no answer comes. A phone that is busy starting the app can drop the first
 * question, and a page waiting for it would wait forever. Only for questions that change nothing.
 */
export function answered<T>(ask: () => Promise<T>, wait = 3000, tries = 5): Promise<T> {
  return new Promise((resolve, reject) => {
    let asked = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const next = () => {
      asked += 1;
      if (asked > 1) console.warn(`Joy asked again, time ${asked}`);
      if (asked < tries) timer = setTimeout(next, wait);
      ask().then(
        (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        (error: unknown) => {
          clearTimeout(timer);
          reject(error instanceof Error ? error : new Error(String(error)));
        },
      );
    };
    next();
  });
}
