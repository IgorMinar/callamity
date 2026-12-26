import { describe, expect, it } from 'vitest';
import type { Replay, ReplayStep } from './replay.ts';
import { replayOf } from './test-observations.ts';

/** A step in short, such as `f: x > 1 = true`. */
function show({ expressions, values, functions, frames }: Replay, step: ReplayStep | undefined): string {
	if (!step) return '-';
	const { name } = functions[frames[step.frame]!.fn]!.ref;
	const expression = step.expression === undefined ? '' : expressions[step.expression]!.text;
	if (step.calls) return `${name}: ${expression} calls ${step.calls.name}`;
	if (step.scheduled !== undefined) return `${name}: ${expression} schedules ${step.scheduled}`;
	return `${name}: ${expression} = ${step.value === undefined ? '?' : values[step.value]!.text}`;
}

/** The last row, with both sides. */
function breakingPoint(replay: Replay | undefined): [string, string] | undefined {
	const row = replay?.rows.at(-1);
	return row && [show(replay!, row.a), show(replay!, row.b)];
}

const IF = 'function f(x) { const y = x.n; if (y > 1) target(); return y; } function target() {}';

describe('createReplays()', () => {
	it('has the steps that both versions did, up to where they start to differ, and then the ones of each', () => {
		const { replay } = replayOf({ source: IF, a: 'f({ n: 2 })', b: 'f({ n: 1 })', in: ['f'], target: 'target' });
		expect(replay!.rows.map(({ a, b, isDifferent }) => [show(replay!, a), show(replay!, b), isDifferent])).toEqual([
			['f: x = {}', 'f: x = {}', undefined],
			['f: x.n = 2', 'f: x.n = 1', true],
			['f: y = 2', 'f: y = 1', true],
			['f: y > 1 = true', 'f: y > 1 = false', true],
		]);
		const { a, b } = replay!.after;
		expect(a!.map((step) => show(replay!, step))).toEqual([
			'f: target = function target',
			'f: target() calls target',
			'f: target() = undefined',
			'f: y = 2',
		]);
		expect(b!.map((step) => show(replay!, step))).toEqual(['f: y = 1']);
		expect(replay!.differedBefore).toBe(false);
	});

	it('knows variables, and the names in the code', () => {
		const { replay } = replayOf({ source: IF, a: 'f({ n: 2 })', b: 'f({ n: 1 })', in: ['f'], target: 'target' });
		const { expressions, frames, functions } = replay!;
		const [parameter, property, variable] = expressions;
		expect(parameter).toMatchObject({ text: 'x', kind: 'local', token: { text: 'x', line: 1, column: 27 } });
		expect(property).toMatchObject({
			text: 'x.n',
			kind: 'result',
			assigns: { name: 'y', kind: 'local' },
			token: { text: 'n', line: 1, column: 29 },
			start: { line: 1, column: 27 },
			end: { line: 1, column: 30 },
		});
		expect(variable).toMatchObject({ text: 'y', kind: 'local' });
		expect(expressions.find(({ text }) => text === 'target')).toMatchObject({ kind: 'outside' });
		// Nothing changes the parameter, so it has its value during the whole call.
		expect(frames.map(({ constants }) => constants.map(({ name }) => name))).toEqual([['x'], ['x']]);
		expect(functions[0]!.bindings.map(({ text, column }) => [text, column])).toEqual([
			['x', 12],
			['y', 23],
		]);
		expect(functions[0]!.lines).toEqual({ 1: IF });
	});

	it('starts at the expression that a variable got its value from', () => {
		const { replay } = replayOf({
			source: `function f(node) {
				for (; node && !find(node); ) node = node.parent;
			}
			function find(node) { return node.found; }`,
			a: 'f({ parent: { parent: null } })',
			b: 'f({ parent: null })',
			in: ['f'],
			target: 'find',
			kind: 'count',
		});
		expect(breakingPoint(replay)).toEqual(['f: node.parent = {}', 'f: node.parent = null']);
		expect(replay!.expressions[replay!.rows.at(-1)!.a!.expression!]!.assigns!.name).toBe('node');
	});

	it('goes up to the caller if only one version gets to the function', () => {
		const source = `function start(user) { if (user.isNew) f(); }
			function f() { target(); }
			function target() {}`;
		const { replay } = replayOf({
			source,
			a: 'start({ isNew: true })',
			b: 'start({ isNew: false })',
			in: ['f', 'start'],
			target: 'target',
		});
		expect(breakingPoint(replay)).toEqual(['start: user.isNew = true', 'start: user.isNew = false']);
	});

	it('has only one side if nothing is known about the other one', () => {
		const { replay } = replayOf({
			source: 'function f() { target(); } function target() {}',
			a: 'f()',
			b: '',
			in: ['f'],
			target: 'target',
		});
		expect(breakingPoint(replay)).toEqual(['f: target() calls target', '-']);
		expect(Object.keys(replay!.after)).toEqual(['a']);
	});

	describe('for a callback that only one version runs', () => {
		const source = `function f(list) {
				schedule(target);
				return list.length;
			}
			function target() {}`;
		const difference = {
			source,
			a: 'f([1])',
			b: 'f([])',
			in: ['f'],
			target: 'target',
			scheduled: 'timeout',
			kind: 'not-fired',
		} as const;

		it('starts where a value differs after both asked for it', () => {
			expect(breakingPoint(replayOf(difference).replay)).toEqual(['f: list = Array(1)', 'f: list = Array(0)']);
		});

		it('starts where they ask for it if it was too late then', () => {
			const { replay } = replayOf({ ...difference, tooLate: { in: 'b', event: 'load' } });
			expect(breakingPoint(replay)).toEqual(['f: schedule(target) = undefined', 'f: schedule(target) = undefined']);
		});
	});

	it("doesn't see another way in code that only one version has", () => {
		const { replay } = replayOf({
			source: `function f(x) { read(x); if (x.n > 1) target(); }
				function read(x) { return x.id; }
				function target() {}
				function getter() { return 1; }`,
			a: 'f({ n: 2 })',
			b: 'f({ get id() { return getter(); }, n: 1 })',
			in: ['f'],
			target: 'target',
			focus: ['read', 'getter'],
		});
		expect(replay!.differedBefore).toBe(false);
		const rows = replay!.rows.map(({ a, b }) => [show(replay!, a), show(replay!, b)]);
		expect(rows[0]).toEqual(['f: read = function read', 'f: read = function read']);
		expect(rows.flat().filter((text) => text.includes('getter'))).toEqual([]);
		expect(breakingPoint(replay)).toEqual(['f: x.n > 1 = true', 'f: x.n > 1 = false']);
	});

	it('knows the stack, and which calls are the same in both versions', () => {
		const { replay } = replayOf({
			source: `function start(x) { between(x); }
				function between(x) { f(x); }
				function f(x) { if (x) target(); }
				function target() {}`,
			a: 'start(1)',
			b: 'start(0)',
			in: ['f', 'start'],
			target: 'target',
		});
		const { frames, functions, rows } = replay!;
		const { a, b } = rows.at(-1)!;
		const frame = frames[a!.frame]!;
		expect(frame).toMatchObject({ side: 'a', other: b!.frame, skipped: 1 });
		expect(functions[frames[frame.parent!]!.fn]!.ref.name).toBe('start');
		expect(frames[frame.parent!]!.other).toBe(frames[b!.frame]!.parent);
	});

	it('leaves out what both versions did before they were on the same way', () => {
		const { replay } = replayOf({
			source: `function f(x) { return x ? target() : 0; }
				function other(x) { return x ? 'yes' : 'no'.length; }
				function target() {}`,
			a: 'other(1); f(1)',
			b: 'other(0); f(0)',
			in: ['f'],
			target: 'target',
			focus: ['other'],
		});
		expect(replay!.rows).toHaveLength(1);
		expect(replay!.differedBefore).toBe(true);
	});

	it('shows a part of a very long line', () => {
		const filler = `/* ${'x'.repeat(400)} */`;
		const { replay } = replayOf({
			source: `${filler} ${IF} ${filler}`,
			a: 'f({ n: 2 })',
			b: 'f({ n: 1 })',
			in: ['f'],
			target: 'target',
		});
		const { excerpt } = replay!.expressions[replay!.rows.at(-1)!.a!.expression!]!;
		expect(excerpt).toEqual([
			expect.stringMatching(/^….*if \($/),
			'y > 1',
			expect.stringMatching(/^\) target\(\).*…$/),
		]);
		expect(replay!.functions[0]!.lines).toEqual({});
	});

	it('has nothing for a function that did not run again', () => {
		expect(replayOf({ source: IF, a: '', b: '', in: ['f'], target: 'target' }).replay).toBeUndefined();
	});
});
