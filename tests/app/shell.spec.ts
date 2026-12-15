import { expect, test, type Page } from '@playwright/test';

// Phone viewport check (plan §2: layout is tested at 390x844, not "on a phone").
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 });

const W = 390;
const H = 844;

async function box(page: Page, selector: string) {
  const b = await page.locator(selector).boundingBox();
  if (!b) throw new Error(`${selector} not rendered`);
  return b;
}

test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./');
  await expect(page.locator('#controls')).toBeVisible();
  expect(errors).toEqual([]);
});

test('the shell fits 390x844 without scrolling', async ({ page }) => {
  const size = await page.evaluate(() => ({
    sw: document.documentElement.scrollWidth,
    sh: document.documentElement.scrollHeight,
  }));
  expect(size.sw).toBeLessThanOrEqual(W);
  expect(size.sh).toBeLessThanOrEqual(H);
  for (const sel of ['#toggles', '#view-main', '#view-inset', '#controls', '#disclaimer']) {
    const b = await box(page, sel);
    expect(b.x, sel).toBeGreaterThanOrEqual(0);
    expect(b.y, sel).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width, sel).toBeLessThanOrEqual(W + 0.5);
    expect(b.y + b.height, sel).toBeLessThanOrEqual(H + 0.5);
  }
});

test('regions stack as toggles, view, controls, and the view gets most of the height', async ({ page }) => {
  const t = await box(page, '#toggles');
  const v = await box(page, '#view-main');
  const c = await box(page, '#controls');
  expect(t.y + t.height).toBeLessThanOrEqual(v.y + 0.5);
  expect(v.y + v.height).toBeLessThanOrEqual(c.y + 0.5);
  expect(v.height).toBeGreaterThan(H * 0.45);
  const i = await box(page, '#view-inset');
  expect(i.width).toBeLessThan(v.width / 2);
  expect(i.x).toBeGreaterThan(v.x);
  expect(i.y + i.height).toBeLessThanOrEqual(v.y + v.height + 0.5);
});

test('toggle rows and controls are tappable', async ({ page }) => {
  for (const row of ['view', 'labels', 'color']) {
    await expect(page.locator(`[data-row="${row}"] button`).first()).toBeVisible();
  }
  const buttons = page.locator('#toggles button');
  for (let n = 0; n < (await buttons.count()); n++) {
    const b = await buttons.nth(n).boundingBox();
    expect(b && b.height).toBeGreaterThanOrEqual(40);
  }
  const a4c = page.locator('[data-row="view"] button[data-value="A4C"]');
  await a4c.tap();
  await expect(a4c).toHaveAttribute('aria-checked', 'true');
  const h = await box(page, '#slider-rotation');
  const v = await box(page, '#slider-tilt');
  expect(h.width).toBeGreaterThan(h.height);
  expect(v.height).toBeGreaterThan(v.width);
  expect(h.height).toBeGreaterThanOrEqual(44);
  expect(v.width).toBeGreaterThanOrEqual(44);
});

test('sliders drive the large readouts', async ({ page }) => {
  await page.locator('#slider-rotation').fill('30');
  await expect(page.locator('#readout-rotation')).toHaveText('30°');
  await page.locator('#slider-tilt').fill('-15');
  await expect(page.locator('#readout-tilt')).toHaveText('-15°');
});

test('tapping the inset swaps the echo image and the 3D scene', async ({ page }) => {
  await expect(page.locator('#view-main [data-content="echo"]')).toBeVisible();
  await expect(page.locator('#view-inset [data-content="scene"]')).toBeVisible();
  await page.locator('#view-inset').tap();
  await expect(page.locator('#view-main [data-content="scene"]')).toBeVisible();
  await expect(page.locator('#view-inset [data-content="echo"]')).toBeVisible();
  await page.locator('#view-inset').tap();
  await expect(page.locator('#view-main [data-content="echo"]')).toBeVisible();
});

test('the 3D inset renders with WebGL', async ({ page }) => {
  await expect(page.locator('#view-inset canvas')).toBeVisible();
  await expect(page.locator('.no-webgl')).toHaveCount(0);
});
