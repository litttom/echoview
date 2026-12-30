import type { Page } from '@playwright/test';

declare global {
  interface Window {
    /** Main-thread time of each picture that came back from the look's worker, ms: putting it up and painting the labels on it. */
    __lookWork: number[];
  }
}

/** Time what the page does when the look's worker answers, and optionally hold its answers back. Call before the page opens. */
export async function timeLook(page: Page, holdMs = 0): Promise<void> {
  await page.addInitScript((holdMs) => {
    window.__lookWork = [];
    const Real = window.Worker;
    window.Worker = class extends Real {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        if (!String(url).includes('look.worker')) return;
        Object.defineProperty(this, 'onmessage', {
          set: (handle: (e: MessageEvent) => void) => {
            const timed = (e: MessageEvent): void => {
              const t0 = performance.now();
              handle(e);
              window.__lookWork.push(performance.now() - t0);
            };
            this.addEventListener('message', (e) => (holdMs ? void setTimeout(timed, holdMs, e) : timed(e)));
          },
        });
      }
    };
  }, holdMs);
}
