import { expect, test } from '@playwright/test';

/** Step F3 in the browser at 390x844: "What's new" shows CHANGELOG.md, readable on a phone. */
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 });

test("What's new opens from the main screen, shows every note and fits 390x844", async ({ page }) => {
  await page.goto('./');
  const open = page.locator('#notes-open');
  await expect(open).toBeVisible();
  const b = (await open.boundingBox())!;
  expect(b.height).toBeGreaterThanOrEqual(44);
  expect(b.x + b.width).toBeLessThanOrEqual(390);
  const quiz = (await page.locator('#quiz-open').boundingBox())!;
  expect(b.x).toBeGreaterThan(quiz.x + quiz.width);

  await open.tap();
  const sheet = page.getByRole('dialog', { name: "What's new" });
  await expect(sheet).toBeVisible();
  // the notes are CHANGELOG.md's (tests/app/notes.test.ts checks how it is read)
  await expect(sheet.getByRole('heading', { level: 2 }).first()).toHaveText(/^\d{1,2} \w+ \d{4}$/);
  expect(await sheet.locator('li').count()).toBeGreaterThanOrEqual(4);
  await expect(sheet).not.toContainText('<!--');

  const size = await page.evaluate(() => {
    const d = document.querySelector('#notes')!.getBoundingClientRect();
    const body = document.querySelector('#notes-body')!;
    return { d: { x: d.x, y: d.y, w: d.width, h: d.height }, sw: body.scrollWidth, cw: body.clientWidth, font: parseFloat(getComputedStyle(body).fontSize) };
  });
  expect(size.d).toEqual({ x: 0, y: 0, w: 390, h: 844 });
  expect(size.sw).toBeLessThanOrEqual(size.cw);
  expect(size.font).toBeGreaterThanOrEqual(16);
  // the last note can be reached, and the way back stays on screen
  await sheet.locator('li').last().scrollIntoViewIfNeeded();
  await expect(sheet.locator('li').last()).toBeInViewport();
  const close = page.locator('#notes-close');
  await expect(close).toBeInViewport();
  expect((await close.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await close.tap();
  await expect(sheet).toBeHidden();
  await expect(page.locator('#controls')).toBeVisible();
});
