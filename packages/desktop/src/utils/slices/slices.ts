const SLICE = 8;

// Long work a few milliseconds at a time, so the window keeps answering in between.
export async function inSlices<T>(list: T[], work: (each: T) => void): Promise<void> {
  let until = performance.now() + SLICE;
  for (const each of list) {
    if (performance.now() > until) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- the pause is the point
      await new Promise((resolve) => {
        setTimeout(resolve);
      });
      until = performance.now() + SLICE;
    }
    work(each);
  }
}
