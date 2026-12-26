/** Runs code with probes like a page does, for the specs in this folder. */
import vm from 'node:vm';
import type { DiffReport, Finding, FunctionRef, PathStep } from '../diff/types.ts';
import { instrumentSource } from '../instrument/test-helpers.ts';
import { installTestRuntime } from '../instrument/test-runtime.ts';
import type { ObservedCall, ObservedEvent, ObservedFunction } from '../record/observed-calls.ts';
import { functionName } from '../trace/names.ts';
import type { Recording, ScriptRecord } from '../trace/types.ts';
import { createReplays, type Replay } from './replay.ts';
import { equivalentReport } from './test-fixtures.ts';

export const OBSERVED_URL = 'http://a.test/app.js';

interface ObserveOptions {
	/** Names of the functions to look at. */
	focus: readonly string[];
	/** Code that runs first, and that the recording doesn't know. */
	notRecorded?: string;
}

/** The id of a function that was instrumented, from its code. */
function functionIdOf(fn: unknown): number | undefined {
	const [, id] = /__ft[EN]\((\d+)/.exec(Function.prototype.toString.call(fn)) ?? [];
	return id === undefined ? undefined : Number(id);
}

/** In the words of the page. */
function describeValue(value: unknown): string | undefined {
	if (value === '(too many)') return undefined;
	if (value === '(callback)') return 'number of a callback';
	if (Array.isArray(value)) return `Array(${value.length})`;
	if (typeof value === 'function') return 'words' in value ? String(value.words) : `function ${value.name}`;
	if (typeof value === 'object' && value !== null) return '{}';
	return typeof value === 'string' ? JSON.stringify(value) : String(value);
}

/** Runs some code after a script, and returns the calls of the functions in focus. `schedule()` asks for a timeout. */
export function observeCode(source: string, code: string, { focus, notRecorded = '' }: ObserveOptions): ObservedCall[] {
	const hashes = instrumentSource(source).functions.flatMap(({ name, textHash }) =>
		focus.includes(name) ? [textHash] : [],
	);
	const instrumented = instrumentSource(source, 'script', { focus: hashes });
	const { functions, probes = [] } = instrumented;
	const script = { hash: 'hash', url: OBSERVED_URL, functions } as ScriptRecord;
	const context = vm.createContext({});
	const runtime = installTestRuntime(context);
	context['schedule'] = () => {
		runtime.events.push(['scheduled', 0]);
	};
	vm.runInContext(notRecorded, context);
	vm.runInContext(instrumented.code, context);
	vm.runInContext(code, context);

	const observed = (id: number): ObservedFunction => {
		const { line, column, textHash } = functions[id]!;
		const location = { script: 'hash', url: OBSERVED_URL, line, column };
		return { ref: { name: functionName(script, functions[id]!), location }, textHash };
	};
	const calls: ObservedCall[] = [];
	const stack: { id: number; call?: ObservedCall }[] = [];
	let time = 0;
	const add = (event: ObservedEvent): void => {
		stack.at(-1)?.call?.steps.push({ ...event, at: ++time });
	};
	for (const [type, id, value] of runtime.events) {
		if (type === 'enter') {
			add({ type: 'ran', fn: observed(id) });
			const { textHash } = functions[id]!;
			const parent = stack.findLast(({ call }) => call)?.call;
			const callers = stack.map(({ id }) => functions[id]!.textHash).reverse();
			const call = { fn: textHash, agent: 0, at: ++time, ...(parent && { parent: parent.at }), callers, steps: [] };
			const isFocused = hashes.includes(textHash);
			if (isFocused) calls.push(call);
			stack.push({ id, ...(isFocused && { call }) });
		} else if (type === 'exit') {
			stack.pop();
		} else if (type === 'scheduled') {
			add({ type: 'scheduled', kind: 'timeout' });
		} else if (type === 'probe' || type === 'look') {
			const { fn, start, end } = probes[id]!;
			// The same as in a recording: default values of parameters don't belong to the caller.
			if (stack.at(-1)?.id !== fn) continue;
			const offset = functions[fn]!.start;
			const text = describeValue(value);
			const functionId = typeof value === 'function' ? functionIdOf(value) : undefined;
			add({
				type: 'seen',
				start: start - offset,
				end: end - offset,
				...(text !== undefined && { value: text }),
				...(functionId !== undefined && { fn: observed(functionId) }),
			});
		}
	}
	return calls;
}

interface Difference extends Partial<Omit<Finding, 'in' | 'a' | 'b' | 'path'>> {
	source: string;
	/** What each version runs after the script. */
	a: string;
	b: string;
	/** The function that does something else, and the ones that call it, innermost first. */
	in: readonly string[];
	/** What only A calls there. */
	target: string;
	/** The kind of a callback that the first function asks for, and that only A runs. */
	scheduled?: string;
	/** Other functions to look at. */
	focus?: readonly string[];
	notRecorded?: string;
}

/** A report with one finding, and the steps of both versions around it. */
export function replayOf({
	source,
	a,
	b,
	in: stack,
	target,
	scheduled,
	focus = [],
	notRecorded,
	...rest
}: Difference): {
	report: DiffReport;
	recording: Recording;
	replays: Map<Finding, Replay>;
	replay: Replay | undefined;
} {
	const { functions } = instrumentSource(source);
	const recordOf = (name: string): ScriptRecord['functions'][number] => functions.find((fn) => fn.name === name)!;
	const refOf = (name: string): FunctionRef => {
		const { line, column } = recordOf(name);
		return { name, location: { script: 'hash', url: OBSERVED_URL, line, column } };
	};
	const path: PathStep[] = stack.map((name) => ({ type: 'call', fn: refOf(name) }));
	const finding: Finding = {
		kind: 'missing',
		side: 'a',
		in: path[0]!,
		a: refOf(target),
		path: scheduled === undefined ? path : [{ type: 'async', cause: scheduled }, ...path],
		inLoop: false,
		contexts: 1,
		...rest,
	};
	const report: DiffReport = { ...equivalentReport(), verdict: 'diverged', findings: [finding] };
	Object.assign(report.a, { url: 'http://a.test/' });
	Object.assign(report.b, { url: 'http://b.test/' });
	const recording: Recording = {
		info: { label: 'A', url: 'http://a.test/', options: {} } as unknown as Recording['info'],
		scripts: [{ id: 0, baseId: 0, hash: 'hash', kind: 'script', url: OBSERVED_URL, functions }],
		agents: [],
		readSource: () => source,
		readSourceMap: () => undefined,
	};
	const names = [...stack, ...focus];
	const focused = names.map((name) => {
		const { textHash, start } = recordOf(name);
		return { fn: refOf(name), textHash, start };
	});
	const [callsA, callsB] = [a, b].map((code) =>
		observeCode(source, code, { focus: names, ...(notRecorded !== undefined && { notRecorded }) }),
	);
	const observations = { a: [], b: [], calls: { a: [callsA!], b: [callsB!] } };
	const replays = createReplays(report, [{ finding, functions: focused }], observations, [recording]);
	return { report, recording, replays, replay: replays.get(finding) };
}
