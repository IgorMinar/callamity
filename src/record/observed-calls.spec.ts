import { describe, expect, it } from 'vitest';
import { CallObserver } from './observed-calls.ts';

describe('CallObserver', () => {
	const createObserver = (): CallObserver => new CallObserver((fn) => fn === 1);

	it('collects the steps of the focused functions', () => {
		const observer = createObserver();
		observer.add({ type: 'enter', fn: 3 });
		observer.add({ type: 'enter', fn: 1 });
		observer.add({ type: 'seen', probe: 5, value: '1' });
		observer.add({ type: 'enter', fn: 2 });
		observer.add({ type: 'seen', probe: 6 });
		expect(observer.isComplete).toBe(false);
		for (let i = 0; i < 3; i++) observer.add({ type: 'exit' });
		expect(observer.calls).toEqual([
			{
				fn: 1,
				at: 1,
				callers: [3],
				steps: [
					{ type: 'seen', probe: 5, value: '1', at: 2 },
					{ type: 'ran', fn: 2, at: 3 },
				],
			},
		]);
		expect(observer.isComplete).toBe(true);
	});

	it('knows which call a call came from, even if there are others between them', () => {
		const observer = createObserver();
		observer.add({ type: 'enter', fn: 1 });
		observer.add({ type: 'enter', fn: 2 });
		observer.add({ type: 'enter', fn: 1 });
		observer.add({ type: 'seen', probe: 5 });
		for (let i = 0; i < 3; i++) observer.add({ type: 'exit' });
		const [outer, inner] = observer.calls;
		expect(outer).not.toHaveProperty('parent');
		expect(inner).toMatchObject({ parent: outer!.at, callers: [2, 1] });
		// One scale for all of them, so that a report can put them in order.
		expect([outer!.at, outer!.steps[0]!.at, inner!.at, inner!.steps[0]!.at]).toEqual([1, 2, 3, 4]);
	});

	it('forgets a function that does too much', () => {
		const observer = createObserver();
		observer.add({ type: 'enter', fn: 1 });
		for (let i = 0; i < 60_000; i++) {
			observer.add({ type: 'enter', fn: 2 });
			observer.add({ type: 'exit' });
		}
		observer.add({ type: 'exit' });
		observer.add({ type: 'enter', fn: 1 });
		observer.add({ type: 'exit' });
		expect(observer.calls).toEqual([]);
		expect([...observer.cut]).toEqual([1]);
		expect(observer.isComplete).toBe(true);
	});

	it('knows when an event is missing', () => {
		const observer = createObserver();
		observer.add({ type: 'enter', fn: 1 });
		observer.add({ type: 'exit' });
		observer.add({ type: 'exit' });
		observer.add({ type: 'enter', fn: 1 });
		observer.add({ type: 'exit' });
		expect(observer.isComplete).toBe(false);
	});
});
