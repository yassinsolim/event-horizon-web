import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';

const SHOTS = process.env.SHOTS ?? 'shots';
const GPU = process.env.GPU === '1';
const QUALITY = GPU ? 'high' : 'fast';
/** Frames before a picture counts: Gargantua's fade-in and first disk turn on a GPU, just the fade in software. */
const SETTLE = GPU ? 150 : 12;
/** What is known about each scene before looking: its camera distance, and its exact hover dilation where there is one. */
const SCENES = [
  ['gargantua', 21, 1.02469],
  ['m87', 27, 1.01905],
  ['sgra', 24, 1.02151],
  ['binary', 23, Math.sqrt(23 / 22)],
  ['wormhole', 11, 1],
  ['tde', 25, 1.02062],
] as const;

mkdirSync(SHOTS, { recursive: true });

/** Anything the page or network complains about fails the test that saw it. */
let problems: string[] = [];
test.beforeEach(({ page }) => {
  problems = [];
  page.on('console', (m) => {
    // Chromium itself reports slow pixel reads in software rendering; the page does not cause or see it.
    if (['error', 'warning'].includes(m.type()) && !m.text().includes('GPU stall due to ReadPixels')) problems.push(`console: ${m.text()}`);
  });
  page.on('pageerror', (e) => problems.push(`page: ${e.message}`));
  page.on('requestfailed', (r) => problems.push(`request: ${r.url()}`));
  page.on('response', (r) => { if (r.status() >= 400) problems.push(`HTTP ${r.status()}: ${r.url()}`); });
});
test.afterEach(() => expect(problems).toEqual([]));

const inspect = (page: Page) => page.evaluate(() => window.eventHorizon!.inspect());
const shot = (page: Page, name: string) => page.screenshot({ path: `${SHOTS}/${name}.png` });

async function frames(page: Page, count: number) {
  const { frames: from } = await inspect(page);
  await expect.poll(async () => (await inspect(page)).frames - from, { timeout: 240_000 }).toBeGreaterThanOrEqual(count);
}

async function open(page: Page, scene = 'gargantua') {
  await page.goto(`./?quality=${QUALITY}&scene=${scene}`);
  await expect.poll(() => page.evaluate(() => window.eventHorizon?.inspect().frames ?? 0), { timeout: 240_000 }).toBeGreaterThan(3);
}

const slide = (page: Page, key: string, value: number) => page.locator(`[data-setting="${key}"]`).fill(String(value));

/** Colour count and brightness range of what is on screen, from a screenshot with the HUD hidden. */
async function picture(page: Page) {
  await page.addStyleTag({ content: '.bare #hud, .bare #message { visibility: hidden }' });
  await page.evaluate(() => document.body.classList.add('bare'));
  const png = (await page.locator('#view').screenshot()).toString('base64');
  await page.evaluate(() => document.body.classList.remove('bare'));
  return page.evaluate(async (data) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
    ctx.drawImage(image, 0, 0);
    const { data: px } = ctx.getImageData(0, 0, image.width, image.height);
    const seen = new Set<number>();
    let brightest = 0;
    let dark = 0;
    for (let i = 0; i < px.length; i += 4) {
      seen.add((px[i] << 16) | (px[i + 1] << 8) | px[i + 2]);
      const light = (px[i] + px[i + 1] + px[i + 2]) / 3;
      brightest = Math.max(brightest, light);
      if (light < 12) dark++;
    }
    return { colours: seen.size, brightest, dark: dark / (px.length / 4) };
  }, png);
}

test('shows all six scenes with live, finite telemetry', async ({ page }) => {
  await open(page);
  for (const [id, distance, dilation] of SCENES) {
    await page.click(`[data-preset="${id}"]`);
    await expect.poll(async () => { const s = await inspect(page); return s.preset === id && s.fade === 1; }, { timeout: 240_000 }).toBe(true);
    await expect(page.locator(`[data-preset="${id}"]`)).toHaveAttribute('aria-pressed', 'true');
    const before = await inspect(page);
    await frames(page, SETTLE);
    const after = await inspect(page);
    console.log(`${id}: ${after.fps.toFixed(1)} FPS at ${after.traced.join('x')} on ${after.device}`);

    expect(after.glError).toBe(0);
    for (const v of [...Object.values(after.readout), after.tau, after.t, after.fps]) expect(Number.isFinite(v)).toBe(true);
    expect(after.readout.r).toBeCloseTo(distance, 1);
    expect(after.readout.dilation).toBeCloseTo(dilation, 3);
    expect(after.t).toBeGreaterThan(before.t);
    expect(after.t / after.tau).toBeCloseTo(dilation, 3);
    await expect(page.locator('#t-dil')).toHaveText(/^\d+\.\d{4}$/);

    const seen = await picture(page);
    expect(seen.colours).toBeGreaterThan(2000);
    expect(seen.brightest).toBeGreaterThan(150);
    if (id !== 'wormhole') expect(seen.dark).toBeGreaterThan(0.02); // the shadow
    await shot(page, id);
  }
});

test('flies the probe: burn, circular orbit, slingshot', async ({ page }) => {
  await open(page);
  await page.keyboard.press('f');
  await expect(page.locator('#flight')).toBeVisible();
  await frames(page, 5);
  const coasting = await inspect(page);
  expect(coasting.mode).toBe('flight');
  expect(coasting.readout.speed).toBeGreaterThan(0.1);

  await page.keyboard.down('w');
  await expect(page.locator('[data-burn="w"]')).toHaveClass(/firing/);
  await frames(page, GPU ? 50 : 8);
  await shot(page, 'probe-burn');
  const burning = await inspect(page);
  await page.keyboard.up('w');
  expect(burning.burns).toBeGreaterThan(coasting.burns);
  // At the same place in the orbit a prograde burn is faster; it also lifts the orbit from here on.
  await expect.poll(async () => (await inspect(page)).readout.r, { timeout: 240_000 }).toBeGreaterThan(coasting.readout.r + 0.2);
  expect(burning.tau).toBeGreaterThan(coasting.tau);

  await page.click('#circular');
  await frames(page, 2);
  const circle = (await inspect(page)).readout.r;
  await frames(page, GPU ? 120 : 10);
  expect((await inspect(page)).readout.r).toBeCloseTo(circle, 3);

  await page.click('#slingshot');
  await expect(page.locator('#message')).toContainText('closest approach');
  await page.keyboard.press('v');
  await frames(page, 5);
  await shot(page, 'probe-cockpit');
});

test('boosts the view of the moving ship, and turns that off', async ({ page }) => {
  await open(page, 'sgra');
  await page.keyboard.press('f');
  await page.keyboard.press('v');
  await page.click('#slingshot');
  await expect.poll(async () => (await inspect(page)).readout.speed, { timeout: 240_000 }).toBeGreaterThan(0.4);
  await page.locator('[data-setting="warp"]').evaluate((input: HTMLInputElement) => { input.value = '0'; input.dispatchEvent(new Event('input')); });
  await frames(page, 2);
  const moving = await inspect(page);
  expect(moving.lorentz).toBe(true);
  expect(Math.hypot(...moving.beta)).toBeCloseTo(moving.readout.speed, 6);
  await expect(page.locator('#boost')).toHaveText(/^Light ahead ×[1-9]\.\d\d, behind ×0\.\d\d$/);
  await shot(page, 'lorentz-on');
  const boosted = await picture(page);

  await page.click('#lorentz');
  await frames(page, 2);
  expect((await inspect(page)).beta).toEqual([0, 0, 0]);
  await shot(page, 'lorentz-off');
  const hovering = await picture(page);
  // Falling inward, the ship sees the shadow ahead shrink.
  expect(boosted.dark).toBeLessThan(hovering.dark * 0.9);
  await page.keyboard.press('l');
  expect((await inspect(page)).lorentz).toBe(true);
});

test('tears a star apart, scrubs and replays it', async ({ page }) => {
  await open(page, 'tde');
  await slide(page, 'warp', 0);
  const scrub = page.locator('#tde-scrub');
  for (const [time, phase, text] of [[30, 'approach', 'falls in'], [88, 'stretch', 'Roche'], [135, 'stream', 'wraps'], [215, 'flare', 'flare'], [460, 'disk', 'disk']] as const) {
    await scrub.fill(String(time));
    await frames(page, 6);
    expect((await inspect(page)).tde).toMatchObject({ time, phase });
    await expect(page.locator('#tde-phase')).toContainText(text);
    expect((await inspect(page)).glError).toBe(0);
    expect((await picture(page)).brightest).toBeGreaterThan(150);
    await shot(page, `tde-${phase}`);
  }
  await page.click('#tde-replay');
  await expect.poll(async () => (await inspect(page)).tde?.time).toBe(0);
  await slide(page, 'warp', 30);
  await expect.poll(async () => (await inspect(page)).tde!.time, { timeout: 240_000 }).toBeGreaterThan(5);

  // On a laptop screen, in flight and with the light paths open, no panel covers another.
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.click('#mode-flight');
  await page.keyboard.press('g');
  await frames(page, 2);
  const boxes = (await Promise.all(['#flight', '#rays', '#tde', '#presets', '#actions'].map((id) => page.locator(id).boundingBox()))).map((box) => box!);
  boxes.forEach((a, i) => {
    for (const b of boxes.slice(i + 1)) {
      const apart = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
      expect(apart, `${JSON.stringify(a)} and ${JSON.stringify(b)}`).toBe(true);
    }
  });
});

test('draws light paths for the current spin', async ({ page }) => {
  await open(page);
  await page.keyboard.press('g');
  await expect(page.locator('#rays')).toBeVisible();
  await slide(page, 'spin', 0);
  await page.locator('#impact').fill('2.55');
  await expect(page.locator('#ray-fate')).toHaveText('Captured', { timeout: 60_000 });
  await expect(page.locator('#ray-critical')).toContainText('2.60');
  await expect(page.locator('#ray-isco')).toContainText('3.00');
  await expect(page.locator('#ray-photon')).toHaveText('1.50 rₛ');
  await page.locator('#impact').fill('2.65');
  await expect(page.locator('#ray-fate')).toHaveText(/^Bent by \d+/, { timeout: 60_000 });
  // With spin the light that goes along with it gets closer before it is lost.
  await slide(page, 'spin', 0.9);
  await expect(page.locator('#ray-critical')).toContainText('1.42', { timeout: 60_000 });
  await shot(page, 'light-paths');
  // Nothing covers the panel.
  const rays = (await page.locator('#rays').boundingBox())!;
  expect(rays.y + rays.height).toBeLessThanOrEqual((await page.locator('#presets').boundingBox())!.y);
  await page.locator('#ray-diagram').click({ position: { x: 100, y: 20 } });
  expect((await inspect(page)).ray!.b).toBeGreaterThan(6);
  await page.click('#rays-close');
  await expect(page.locator('#rays')).toBeHidden();
  await page.click('[data-preset="wormhole"]');
  await expect(page.locator('#rays-toggle')).toBeHidden({ timeout: 60_000 });
});

test('loses the probe through the horizon and launches another', async ({ page }) => {
  await open(page);
  await page.click('#mode-flight');
  await page.click('#panel-toggle');
  await slide(page, 'warp', 12);
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.down('s');
  await expect.poll(async () => (await inspect(page)).falling, { timeout: 400_000, intervals: [50] }).toBe(true);
  await page.keyboard.up('s');
  await expect(page.locator('#map')).toBeHidden(); // it would cover the open controls
  await expect(page.locator('#alert')).toHaveText('Inside the horizon. Signal lost.');
  await shot(page, 'horizon-crossing');
  await expect.poll(async () => (await inspect(page)).falling, { timeout: 240_000 }).toBe(false);
  expect((await inspect(page)).readout.r).toBeGreaterThan(3);
});

test('flies through the wormhole into the other universe', async ({ page }) => {
  await open(page, 'wormhole');
  await page.click('#fly-through');
  await expect.poll(async () => (await inspect(page)).readout.r, { timeout: 400_000 }).toBeLessThan(-8);
  await expect(page.locator('#alert')).toHaveText('You are in the other universe');
  await frames(page, 5);
  await shot(page, 'other-universe');
});

test('takes a photo and saves it as PNG', async ({ page }) => {
  await open(page);
  await page.keyboard.press('p');
  await expect(page.locator('#hud')).toBeHidden();
  await page.locator('#fov').fill('30');
  await frames(page, SETTLE);
  expect((await inspect(page)).fov).toBe(30);
  await shot(page, 'photo-mode');
  const saved = page.waitForEvent('download');
  await page.click('#export');
  const download = await saved;
  expect(download.suggestedFilename()).toBe('event-horizon-gargantua.png');
  const bytes = readFileSync(await download.path());
  expect(bytes.subarray(1, 4).toString()).toBe('PNG');
  expect(bytes.length).toBeGreaterThan(50_000); // a blank picture this size packs into a few kB
  await page.keyboard.press('Escape');
  await expect(page.locator('#hud')).toBeVisible();
});

test('moves the camera and the physics from the controls', async ({ page }) => {
  await open(page);
  await slide(page, 'spin', 0);
  await expect(page.locator('#sliders label', { hasText: 'spin' }).locator('output')).toHaveText('0.000');
  await frames(page, 3);
  // Without spin a hovering clock follows the Schwarzschild formula.
  const still = await inspect(page);
  expect(still.readout.dilation).toBeCloseTo(1 / Math.sqrt(1 - 1 / still.readout.r), 6);
  await page.mouse.move(700, 620);
  await page.mouse.wheel(0, -600);
  await expect.poll(async () => (await inspect(page)).readout.r, { timeout: 240_000 }).toBeLessThan(still.readout.r - 2);
  await page.click('#reset');
  expect((await inspect(page)).settings.spin).toBe(0.9);
});

test('plays sound only when asked, and mutes', async ({ page }) => {
  await open(page, 'binary');
  expect((await inspect(page)).sound.running).toBe(false);
  await page.click('#sound');
  await expect.poll(async () => { const { sound } = await inspect(page); return sound.running && sound.gain > 0.1 && sound.chirpGain > 0.001; }, { timeout: 60_000 }).toBe(true);
  await page.click('#sound');
  await expect.poll(async () => (await inspect(page)).sound.gain, { timeout: 60_000 }).toBeLessThan(0.01);
});

test('fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  // Few phones have the first fonts in the list, and the fallbacks are wider.
  await page.addStyleTag({ content: ':root { font-family: Verdana, "DejaVu Sans", sans-serif }' });
  await page.click('#mode-flight');
  await frames(page, SETTLE);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  for (const id of ['circular', 'slingshot', 'sound', 'photo']) await expect(page.locator(`#${id}`)).toBeInViewport({ ratio: 1 });
  // The top buttons stay clear of the map below.
  const row = (await page.locator('#actions').boundingBox())!;
  const map = (await page.locator('#map').boundingBox())!;
  expect(row.y + row.height).toBeLessThanOrEqual(map.y);
  await shot(page, 'phone');
  await page.click('#panel-toggle');
  await expect(page.locator('#flight')).toBeHidden();
  await page.click('#panel-toggle');
  const flight = (await page.locator('#flight').boundingBox())!;
  expect(flight.y + flight.height).toBeLessThanOrEqual((await page.locator('#telemetry').boundingBox())!.y);
  await page.click('#mode-observe');

  await page.click('[data-preset="tde"]');
  await expect(page.locator('#tde')).toBeVisible({ timeout: 60_000 });
  const scrubber = (await page.locator('#tde').boundingBox())!;
  const telemetry = (await page.locator('#telemetry').boundingBox())!;
  expect(telemetry.y + telemetry.height).toBeLessThanOrEqual(scrubber.y);
  await page.click('#rays-toggle');
  await frames(page, 3);
  const rays = (await page.locator('#rays').boundingBox())!;
  expect(rays.y).toBeGreaterThanOrEqual(row.y + row.height);
  expect(rays.y + rays.height).toBeLessThanOrEqual(scrubber.y);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await shot(page, 'phone-tde');
});
