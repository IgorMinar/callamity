// cspell:ignore QWERTYUI

import { describe, expect, it } from 'vitest';
import { causeName, functionName, printable, printableLines, scriptName, withoutVersion } from './names.ts';
import type { FunctionRecord, ScriptRecord } from './types.ts';

function createFunction(index: number, parent: number, kind: FunctionRecord['kind'], name = ''): FunctionRecord {
	const position = { start: 0, end: 0, line: 1, column: index };
	return { index, parent, kind, name, ...position, arity: 0, textHash: '', shapeHash: '' };
}

function createScript(script: Partial<ScriptRecord>): ScriptRecord {
	return { id: 0, baseId: 0, hash: '', kind: 'script', url: 'https://example.com/app.js', functions: [], ...script };
}

describe('withoutVersion()', () => {
	it.each([
		['https://example.com/assets/main-4f3a9c21.js?v=2#top', '/assets/main-*.js'],
		['http://localhost:4173/main.js', '/main.js'],
		['https://example.com/assets/help-yMaNUmvt.js', '/assets/help-*.js'],
		['https://example.com/assets/help-CBwtt1O_.js', '/assets/help-*.js'],
		['https://example.com/assets/help-B-x_dKqL.js.map', '/assets/help-*.js.map'],
		['https://example.com/assets/QWERTYUI.js', '/assets/QWERTYUI.js'],
		['https://example.com/feedback-component.js', '/feedback-component.js'],
		['https://example.com/user-Settings.js', '/user-Settings.js'],
		['https://example.com/assets/useStore.js', '/assets/useStore.js'],
		['blob:http://localhost:4173/550e8400-e29b-41d4-a716-446655440000', 'blob:*'],
		['data:text/javascript,postMessage(1)', 'data:*'],
	])('turns %s into %s', (url, expected) => {
		expect(withoutVersion(url)).toBe(expected);
	});
});

describe('scriptName()', () => {
	it('says what kind of code it is', () => {
		expect(scriptName(createScript({}))).toBe('app.js');
		expect(scriptName(createScript({ url: 'https://example.com/', inline: { line: 3, column: 1 } }))).toBe(
			'inline in /',
		);
		expect(scriptName(createScript({ kind: 'eval' }))).toBe('eval in app.js');
		expect(scriptName(createScript({ url: 'blob:https://example.com/1' }))).toBe('blob:*');
	});
});

describe('functionName()', () => {
	it('describes functions without a name by what the code does with them', () => {
		const functions = [
			createFunction(0, -1, 'toplevel'),
			createFunction(1, 0, 'function', 'loadUser'),
			{ ...createFunction(2, 1, 'arrow'), use: 'filter((user) => …)' },
			{ ...createFunction(3, 1, 'arrow'), use: 'then((user) => …)' },
			{ ...createFunction(4, 3, 'function'), use: 'return function () {…}' },
			{ ...createFunction(5, 0, 'arrow'), use: 'setTimeout(() => …)' },
		];
		const script = createScript({ functions });
		expect(functions.map((fn) => functionName(script, fn))).toEqual([
			'(top level)',
			'loadUser',
			'loadUser › filter((user) => …)',
			'loadUser › then((user) => …)',
			'loadUser › then(…) › return function () {…}',
			'setTimeout(() => …)',
		]);
	});

	it('adds the line to names that would be the same, or the column', () => {
		const use = 'then(() => …)';
		const functions = [
			createFunction(0, -1, 'toplevel'),
			{ ...createFunction(1, 0, 'arrow'), use },
			{ ...createFunction(2, 0, 'arrow'), use, line: 7 },
			{ ...createFunction(3, 0, 'arrow'), use, line: 7 },
		];
		const script = createScript({ functions });
		expect(functions.slice(1).map((fn) => functionName(script, fn))).toEqual([
			'then(() => …):1',
			'then(() => …):7:2',
			'then(() => …):7:3',
		]);
	});

	it('works with recordings of older versions', () => {
		const functions = [
			createFunction(0, -1, 'toplevel'),
			createFunction(1, 0, 'arrow'),
			createFunction(2, 1, 'function'),
		];
		const script = createScript({ functions });
		expect(functions.slice(1).map((fn) => functionName(script, fn))).toEqual(['() => …', '() => … › function () {…}']);
	});
});

it('describes causes', () => {
	expect(causeName('event:click button#buy')).toBe('click event on button#buy');
	expect(causeName('event:load')).toBe('load event');
	expect(causeName('timeout')).toBe('timeout');
});

it('makes control characters visible', () => {
	expect(printable('a\u001B[2Jb\u202Ec')).toBe('a\uFFFD[2Jb\uFFFDc');
	expect(printableLines('a\u001B[2J\nb')).toBe('a\uFFFD[2J\nb');
});
