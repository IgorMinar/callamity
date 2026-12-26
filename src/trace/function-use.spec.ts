import { describe, expect, it } from 'vitest';
import { instrumentSource } from '../instrument/test-helpers.ts';
import { shortUse } from './function-use.ts';

/** What the instrumenter notes about the functions without a name in some code. */
function usesIn(source: string): (string | undefined)[] {
	return instrumentSource(source).functions.flatMap(({ name, kind, use }) =>
		name === '' && kind !== 'toplevel' ? [use] : [],
	);
}

describe('FunctionUses', () => {
	it.each([
		['users.filter((user) => user.name)', 'filter((user) => …)'],
		['setTimeout(function () {}, 100)', 'setTimeout(function () {…})'],
		["element.addEventListener('click', async () => {})", 'addEventListener("click", async () => …)'],
		['on(element, () => {})', 'on(…, () => …)'],
		['new Promise((resolve, reject) => {})', 'new Promise((resolve, reject) => …)'],
		['(function () {})()', '(function () {…})()'],
		['a?.b?.(() => {})', 'b(() => …)'],
		['handlers[name](() => {})', '…(() => …)'],
		['[({ id }) => id]', '({…}) => …'],
		['run((a, [b], ...rest) => {})', 'run((a, […], ...rest) => …)'],
		['run((a = 1, b, c, d) => {})', 'run((a, b, c, …) => …)'],
		['run(function* () {})', 'run(function* () {…})'],
		['aVeryLongNameThatNobodyWantsToRead(() => {})', 'aVeryLongNameThatNobody…(() => …)'],
	])('describes the function in %s', (source, use) => {
		expect(usesIn(source)).toEqual([use]);
	});

	it('knows the functions that another one returns', () => {
		expect(usesIn('function create() { return function () {}; }')).toEqual(['return function () {…}']);
		expect(usesIn('const create = () => (event) => {};')).toEqual(['return (event) => …']);
	});

	it('leaves out functions that have a name', () => {
		const { functions } = instrumentSource('function load() {} const save = () => {};');
		expect(functions.some((fn) => 'use' in fn)).toBe(false);
	});
});

it('has a shorter form for a function around another one', () => {
	expect(shortUse('filter((user) => …)')).toBe('filter(…)');
	expect(shortUse('new Promise((resolve) => …)')).toBe('new Promise(…)');
	expect(shortUse('return () => …')).toBe('return () => …');
});
