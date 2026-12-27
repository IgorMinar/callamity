import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Browser, Locator, Page } from 'playwright-core';
import { chromium, firefox, webkit } from 'playwright-core';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { formatHtml } from './html.ts';
import { replayOf } from './test-observations.ts';

const FIREFOX_HOME = path.join(tmpdir(), 'report-firefox-home');

const SOURCE = `const limits = { max: 2 };
function start(cart) {
	const label = 'cart';
	open(cart, label);
}
function open(cart, label) {
	const count = cart.items;
	const total = sum(count);
	if (total > limits.max) {
		show(label);
	}
	return total;
}
function sum(count) {
	const extra = 1;
	return count + extra;
}
function show(label) {
	return label;
}`;

const { report, recording, replays } = replayOf({
	source: SOURCE,
	a: 'start({ items: 4 })',
	b: 'start({ items: 1 })',
	in: ['open', 'start'],
	target: 'show',
	focus: ['sum'],
	reason: {
		kind: 'condition',
		expression: 'total > limits.max',
		location: { script: 'hash', url: 'http://a.test/app.js', line: 9, column: 6 },
		a: ['true'],
		b: ['false'],
	},
});
report.a.label = 'native';
report.b.label = 'web fragment (wf)';

describe.each([
	['chromium', chromium],
	['firefox', firefox],
	['webkit', webkit],
] as const)('stepping through the code in %s', { timeout: 60_000 }, (_, browserType) => {
	let folder: string;
	let browser: Browser;
	let page: Page;
	let problems: string[];

	beforeAll(async () => {
		folder = await mkdtemp(path.join(tmpdir(), 'stepper-'));
		await mkdir(FIREFOX_HOME, { recursive: true });
		await writeFile(path.join(folder, 'report.html'), formatHtml(report, { recordings: [recording], replays }));
		browser = await browserType.launch({ env: { ...process.env, CFFIXED_USER_HOME: FIREFOX_HOME } });
	});

	afterEach(async () => {
		await page?.close();
	});

	afterAll(async () => {
		await browser?.close();
		await rm(folder, { recursive: true, force: true });
	});

	/** Opens the report, and returns the view of the only finding. */
	async function open(width = 1280): Promise<Locator> {
		page = await browser.newPage({ viewport: { width, height: 1000 } });
		problems = [];
		page.on('pageerror', (error) => problems.push(error.message));
		page.on('console', (message) => problems.push(message.text()));
		await page.goto(pathToFileURL(path.join(folder, 'report.html')).href);
		return page.locator('.stepper');
	}

	const press = (stepper: Locator, name: string): Promise<void> =>
		stepper.getByRole('button', { name, exact: true }).click();
	const position = (stepper: Locator): Promise<string | null> =>
		stepper.getByRole('slider').getAttribute('aria-valuetext');
	const markedLine = (stepper: Locator): Promise<string> => stepper.locator('.line.marked .number').innerText();
	const isDisabled = async (stepper: Locator, name: string): Promise<boolean> =>
		(await stepper.getByRole('button', { name, exact: true }).getAttribute('aria-disabled')) === 'true';

	it('opens at the breaking point, with its cause and its effect', async () => {
		const stepper = await open();
		expect(await stepper.locator('.name').first().innerText()).toBe('Breaking point in open');
		expect(await markedLine(stepper)).toBe('9');
		expect(await position(stepper)).toBe('At the breaking point');
		expect(await stepper.locator('.note').allInnerTexts()).toEqual([
			expect.stringMatching(/^Cause\s*total > limits\.max is:\s*native\s+true\s*wf\s+false$/),
			expect.stringMatching(/^Effect\s*native\s+calls show\s*wf\s+doesn't call show$/),
		]);
		// The same fork as on the timeline: the first version goes up, the second one down.
		expect(
			await stepper
				.locator('.note .change .sign path')
				.evaluateAll((lines) => lines.map((line) => line.getAttribute('d'))),
		).toEqual(['M1,9 L9,1', 'M1,1 L9,9', 'M1,9 L9,1', 'M1,1 L9,9']);
		expect(await stepper.locator('.frames button code').allInnerTexts()).toEqual(['open', 'start']);
		expect(await isDisabled(stepper, 'Go to the breaking point')).toBe(true);
		expect(problems).toEqual([]);
	});

	it('steps into functions, over them and back', async () => {
		const stepper = await open();
		// Backwards: to the start of this line, then over the call of `sum()`, and up to the caller.
		const lines: string[] = [];
		for (let i = 0; i < 4; i++) {
			await press(stepper, '◀◀ Back over');
			lines.push(await markedLine(stepper));
		}
		expect(lines).toEqual(['9', '8', '7', '4']);
		expect(await stepper.locator('.name').first().innerText()).toBe('In start');

		await press(stepper, 'Go to the breaking point');
		const visited = new Set<string>();
		for (let i = 0; i < 8; i++) {
			await press(stepper, '◀ Back');
			visited.add(await stepper.locator('.name').first().innerText());
		}
		expect([...visited]).toEqual(['In open', 'In sum']);

		// A step over leaves the function, and stops at the breaking point on the way.
		await press(stepper, 'Go to the breaking point');
		while ((await stepper.locator('.name').first().innerText()) !== 'In sum') await press(stepper, '◀ Back');
		for (let i = 0; i < 20 && (await position(stepper)) !== 'At the breaking point'; i++) {
			await press(stepper, 'Step over ▶▶');
		}
		expect(await position(stepper)).toBe('At the breaking point');
		expect(problems).toEqual([]);
	});

	it('goes from one value that differs to the next one', async () => {
		const stepper = await open();
		const count = await stepper.locator('.earlier').count();
		expect(count).toBeGreaterThan(2);
		expect(await isDisabled(stepper, 'Next value that differs')).toBe(true);
		for (let i = 0; i < count; i++) {
			expect(await isDisabled(stepper, 'Previous value that differs')).toBe(false);
			await press(stepper, 'Previous value that differs');
		}
		expect(await isDisabled(stepper, 'Previous value that differs')).toBe(true);
		expect(await markedLine(stepper)).toBe('7');
		expect(await stepper.locator('.note').innerText()).toMatch(/cart\.items|count/);
		await press(stepper, 'Next value that differs');
		expect(await position(stepper)).toMatch(/^\d+ steps before the breaking point$/);

		await stepper.locator('.earlier').first().hover({ force: true });
		await expect
			.poll(() => page.locator('#tooltip').innerText())
			.toMatch(/^A value that differs, but both versions still do the same/);
		expect(problems).toEqual([]);
	});

	it('follows one version after the breaking point', async () => {
		const stepper = await open();
		const picks = stepper.getByRole('group', { name: 'Timeline to follow' });
		expect(await picks.locator('[aria-pressed=true]').innerText()).toBe('wf');
		await press(stepper, 'Step ▶');
		expect(await position(stepper)).toBe('1 step after the breaking point, in wf');
		expect(await markedLine(stepper)).toBe('12');

		await picks.getByRole('button', { name: 'native' }).click();
		expect(await position(stepper)).toBe('1 step after the breaking point, in native');
		expect(await markedLine(stepper)).toBe('10');
		await press(stepper, 'Go to the breaking point');
		expect(await position(stepper)).toBe('At the breaking point');
		expect(await picks.locator('[aria-pressed=true]').innerText()).toBe('native');
		expect(problems).toEqual([]);
	});

	it('follows the mouse on the timeline, without an outline, and the arrow keys', async () => {
		const stepper = await open();
		await stepper.locator('.track').scrollIntoViewIfNeeded();
		const box = (await stepper.locator('.track').boundingBox())!;
		const outline = (): Promise<string> =>
			stepper.locator('.track').evaluate((track) => {
				const styles = [track, ...track.querySelectorAll('input, .thumb')].map((element) => getComputedStyle(element));
				return styles.some(({ outlineStyle }) => outlineStyle !== 'none') ? 'visible' : 'none';
			});
		await page.mouse.click(box.x + box.width * 0.9, box.y + box.height * 0.2);
		expect(await position(stepper)).toMatch(/after the breaking point, in native$/);
		await page.mouse.click(box.x + box.width * 0.9, box.y + box.height * 0.8);
		expect(await position(stepper)).toMatch(/after the breaking point, in wf$/);
		await page.mouse.click(box.x + 1, box.y + box.height / 2);
		const first = await position(stepper);
		expect(first).toMatch(/before the breaking point$/);
		expect(await outline()).toBe('none');
		await page.keyboard.press('ArrowRight');
		expect(await position(stepper)).not.toBe(first);

		await stepper.locator('.name').first().click();
		await stepper.focus();
		const before = await position(stepper);
		await page.keyboard.press('Shift+ArrowRight');
		expect(await position(stepper)).not.toBe(before);
		expect(problems).toEqual([]);
	});

	it('shows the variables of each function on the stack', async () => {
		const stepper = await open();
		const variables = stepper.locator('.variables');
		expect(await variables.innerText()).toContain('label');
		const total = variables.getByRole('row').filter({ hasText: /^total\s*\d/ });
		expect((await total.innerText()).split(/\s+/)).toEqual(['total', '5', '2']);
		expect(await total.getAttribute('class')).toBe('different');
		// Only one version reads it later, which is no difference.
		const label = variables.getByRole('row').filter({ hasText: /^label/ });
		expect((await label.innerText()).split(/\s+/)).toEqual(['label', '"cart"', 'not', 'known', 'here']);
		expect(await label.getAttribute('class')).toBeNull();
		expect(await stepper.locator('.known.different', { hasText: 'label' }).count()).toBe(0);

		await stepper.locator('.frames').getByRole('button', { name: 'start' }).click();
		expect(await stepper.locator('.name').first().innerText()).toBe('Waiting in start');
		expect(await markedLine(stepper)).toBe('4');
		expect(await variables.innerText()).toContain('"cart"');
		expect(problems).toEqual([]);
	});

	it('shows values in the code', async () => {
		const stepper = await open();
		await stepper.locator('.line.marked .known', { hasText: 'total' }).hover();
		// The names start below each other, like the lines of the timeline.
		await expect.poll(() => page.locator('#tooltip').innerText()).toMatch(/native: +5\n.*wf: +2$/);
		expect(await stepper.locator('.inline-values').count()).toBe(0);
		await stepper.getByLabel('Show values in the code').check();
		expect(await stepper.locator('.inline-values').count()).toBeGreaterThan(2);
		expect(problems).toEqual([]);
	});

	it.each([1280, 390])("doesn't move while stepping in a window with a width of %i", async (width) => {
		const stepper = await open(width);
		const heights = new Set<number>();
		const slider = stepper.getByRole('slider');
		const last = Number(await slider.getAttribute('max'));
		for (let time = 0; time <= last; time++) {
			await slider.fill(String(time));
			heights.add(Math.round((await stepper.locator('.controls').boundingBox())!.y));
		}
		expect([...heights]).toHaveLength(1);
		const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
		expect(overflow).toBeLessThanOrEqual(0);
		expect(problems).toEqual([]);
	});
});
