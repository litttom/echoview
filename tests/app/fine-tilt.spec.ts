import { expect, test } from '@playwright/test';

/** Small steps for the probe while a case runs (plan step M1), and what the page says before the app has loaded. */
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 });

test('in a case the tilt goes a degree at a time with its own buttons', async ({ page }) => {
  await page.goto('./');
  const plus = page.locator('#tilt-plus');
  const minus = page.locator('#tilt-minus');
  await expect(page.locator('#controls')).toBeVisible();
  await expect(plus).toBeHidden();
  await page.locator('#case-open').tap();
  await page.locator('#case-start').tap();
  await expect(plus).toBeVisible();
  const tilt = async (): Promise<number> => parseInt(await page.locator('#readout-tilt').innerText(), 10);
  const from = await tilt();
  await plus.tap();
  expect(await tilt()).toBe(from + 1);
  await minus.tap();
  await minus.tap();
  expect(await tilt()).toBe(from - 1);
  // all four fit beside each other, each large enough for a finger
  const boxes = await page.locator('#controls .step').evaluateAll((all) => all.map((b) => b.getBoundingClientRect().toJSON() as DOMRect));
  expect(boxes).toHaveLength(4);
  for (const [i, b] of boxes.entries()) {
    expect(Math.min(b.width, b.height)).toBeGreaterThanOrEqual(44);
    expect(b.y).toBe(boxes[0]!.y);
    if (i > 0) expect(b.left).toBeGreaterThanOrEqual(boxes[i - 1]!.right);
  }
  expect(boxes.at(-1)!.right).toBeLessThanOrEqual(page.viewportSize()!.width - 56);
  await page.locator('#case-exit').tap();
  await expect(plus).toBeHidden();
});

test('the page says that it is loading until the app is there', async ({ page }) => {
  let go = (): void => {};
  const held = new Promise<void>((r) => (go = r));
  await page.route(/\/assets\/index-.*\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('./', { waitUntil: 'commit' });
  await expect(page.locator('#loading')).toHaveText('EchoView is loading…');
  go();
  await expect(page.locator('#view-main canvas[data-content="echo"]')).toBeVisible();
  await expect(page.locator('#loading')).toHaveCount(0);
});
