/**
 * What both versions did around a difference, step by step, so that the report can go back and forth in time like a
 * debugger. It comes from the runs for `--explain`, which note each value in the functions that led to the difference.
 */
import type { DiffReport, Finding, FunctionRef } from '../diff/types.ts';
import { boundNames, forEachChild, isFunction, SYNTAX, type Node } from '../instrument/syntax.ts';
import type { ObservedCall, ObservedStep } from '../record/observed-calls.ts';
import type { Observations } from '../record/record.ts';
import type { FunctionRecord, Recording } from '../trace/types.ts';
import { ExpressionIndex, firstPartOf, indexAuthoredExpressions, type SyntaxNode } from './authored-expressions.ts';
import { callersOf, createNormalizer, type Focus, isCalledThrough, parse, targetOf } from './explain.ts';
import type { Target } from './reason.ts';
import { RecordedSources, type SourceText } from './source-maps.ts';

export type Side = 'a' | 'b';

export interface Replay {
	/** What both versions did, in the order of time. The last row is the breaking point. */
	rows: ReplayRow[];
	/** Whether the versions took different ways before the first row. Otherwise, the rows start with the recording, or there are more. */
	differedBefore: boolean;
	/** What each version did after the breaking point. */
	after: Partial<Record<Side, ReplayStep[]>>;
	frames: ReplayFrame[];
	functions: ReplayFunction[];
	expressions: ReplayExpression[];
	values: ReplayValue[];
}

/** One step, with both sides if both versions did it. */
export interface ReplayRow {
	a?: ReplayStep;
	b?: ReplayStep;
	/** Both did it, but the values aren't the same. */
	isDifferent?: true;
}

export interface ReplayStep {
	/** Index of the frame that it happened in. */
	frame: number;
	/** The expression that got a value, or that made the call. */
	expression?: number;
	value?: number;
	/** What it did instead of getting a value. */
	calls?: FunctionRef;
	scheduled?: string;
	dispatches?: true;
}

/** One call of a function. */
export interface ReplayFrame {
	side: Side;
	fn: number;
	/** The frame below it on the stack. */
	parent?: number;
	/** Number of calls between them whose values weren't recorded. */
	skipped: number;
	/** The same call in the other version. */
	other?: number;
	/** What parameters and `this` were during the whole call. */
	constants: ReplayVariable[];
	/** The last values before the first row. */
	before: { expression: number; value: number }[];
}

export interface ReplayVariable {
	name: string;
	value: number;
}

export interface ReplayFunction {
	ref: FunctionRef;
	/** Lines of the file, by number. Only the ones around the expressions. */
	lines: Record<number, string>;
	/** Where its variables are declared or changed. */
	bindings: ReplayToken[];
}

/** A name in the source code. */
export interface ReplayToken {
	text: string;
	line: number;
	column: number;
}

export interface ReplayExpression {
	fn: number;
	text: string;
	/** `local` and `outside` are variables. The others are properties and results. */
	kind: 'local' | 'outside' | 'result';
	/** The variable that gets the value. */
	assigns?: { name: string; kind: 'local' | 'outside' };
	/** The name that stands for it: a variable, or the last property of `a.b` and `a.b()`. */
	token?: ReplayToken;
	isCall?: true;
	/** 1-based. The end is exclusive. */
	start: { line: number; column: number };
	end: { line: number; column: number };
	/** For code in very long lines: the characters around it. */
	excerpt?: [before: string, text: string, after: string];
}

export interface ReplayValue {
	text: string;
	fn?: FunctionRef;
	properties?: [name: string, value: string][];
}

/** How many steps to keep before and after the difference. */
const STEPS_BEFORE = 1000;
const STEPS_AFTER = 1000;
const MAX_CANDIDATES = 60;
const MAX_BEFORE = 60;
const LINES_AROUND = 7;
const LONGEST_LINE = 300;

/** Creates the replays for the findings that `--explain` looked at. */
export function createReplays(
	report: DiffReport,
	focus: Focus,
	{ calls }: Observations,
	recordings: readonly Recording[],
	toOriginalValue: (value: string) => string = (value) => value,
): Map<Finding, Replay> {
	const sources = new RecordedSources(recordings);
	const known = new Map<string, FunctionRef>();
	for (const { functions, stack = [] } of focus) {
		for (const { fn, textHash } of [...functions, ...stack]) known.set(textHash, fn);
	}
	const functions = new FunctionReader(sources, known);
	const [a = [], b = []] = [calls.a[0], calls.b[0]];
	const normalize = {
		a: createNormalizer(report.a.url, toOriginalValue),
		b: createNormalizer(report.b.url, toOriginalValue),
	};
	const extra = extraStepsOf({ a, b });
	const replays = new Map<Finding, Replay>();
	for (const { finding, isOnlyForReason } of focus) {
		if (isOnlyForReason || finding.in.type !== 'call') continue;
		const record = sources.record(finding.in.fn);
		if (!record) continue;
		const callers = callersOf(finding, sources);
		const stack = [record.textHash, ...callers];
		/** The calls of a function on the stack that came the same way. */
		const candidatesAt = (level: number): Record<Side, ObservedCall[]> => {
			const isCandidate = (call: ObservedCall): boolean =>
				call.fn === stack[level] && isCalledThrough(stack.slice(level + 1), call.callers);
			return { a: a.filter(isCandidate), b: b.filter(isCandidate) };
		};
		const targets = { a: targetOf(finding, 'a', sources), b: targetOf(finding, 'b', sources) };
		let moment =
			finding.kind === 'not-fired'
				? findScheduling(candidatesAt(0), targets, finding.tooLate !== undefined, normalize)
				: findMoment(candidatesAt(0), targets, normalize, extra);
		// If only one version gets to the function, they took different ways in one of its callers.
		for (let level = 1; level < stack.length && !(moment?.a && moment.b); level++) {
			const target = { textHash: stack[level - 1]! };
			const earlier = findMoment(candidatesAt(level), { a: target, b: target }, normalize, extra);
			if (!moment || (earlier?.a && earlier.b)) moment = earlier;
		}
		if (moment) replays.set(finding, new ReplayBuilder(functions, normalize, extra).build({ a, b }, moment));
	}
	return replays;
}

type Normalizers = Record<Side, (value: string) => string>;

/** Whether a step in a version runs a function that only this version has. */
type IsExtra = (side: Side, step: ObservedStep) => boolean;

/** Code that only one version has, such as a getter of a framework around the application, isn't another way. */
function extraStepsOf(calls: Record<Side, ObservedCall[]>): IsExtra {
	const functionsOf = (all: ObservedCall[]): Set<string> =>
		new Set(
			all.flatMap(({ fn, steps }) => [fn, ...steps.flatMap((step) => (step.type === 'ran' ? step.fn.textHash : []))]),
		);
	const others = { a: functionsOf(calls.b), b: functionsOf(calls.a) };
	return (side, step) => step.type === 'ran' && !others[side].has(step.fn.textHash);
}

/** The step in each version from where on they differ. */
type Moment = Partial<Record<Side, { call: ObservedCall; at: number }>>;

function isTarget(step: ObservedStep, target: Target): boolean {
	if ('scheduled' in target) return step.type === 'scheduled' && step.kind === target.scheduled;
	return step.type === 'ran' && step.fn.textHash === target.textHash;
}

/** Looks for the calls that did the same for the longest time, and then differ in what the finding is about. */
function findMoment(
	candidates: Record<Side, ObservedCall[]>,
	targetOf: Record<Side, Target | undefined>,
	normalize: Normalizers,
	isExtra: IsExtra,
): Moment | undefined {
	const targets = [targetOf.a, targetOf.b].filter((target) => target !== undefined);
	const hasOwn = (side: Side, { steps }: ObservedCall): boolean =>
		!targetOf[side] || steps.some((step) => isTarget(step, targetOf[side]!));
	const countIn = ({ steps }: ObservedCall): string =>
		targets.map((target) => steps.filter((step) => isTarget(step, target)).length).join();
	const has = (call: ObservedCall): boolean => /[1-9]/.test(countIn(call));
	const pick = (calls: ObservedCall[]): ObservedCall[] => {
		const indexes = calls.flatMap((call, index) => (has(call) ? [index] : []));
		const first = Math.max(0, (indexes[0] ?? 0) - MAX_CANDIDATES / 2);
		return calls.slice(first, first + MAX_CANDIDATES);
	};
	const comparable = (side: Side, { steps }: ObservedCall): ObservedStep[] =>
		steps.filter((step) => !isExtra(side, step) || targets.some((target) => isTarget(step, target)));
	let best: { a: ObservedCall; b: ObservedCall; common: number; distance: number; fits: boolean } | undefined;
	const [allA, allB] = [pick(candidates.a), pick(candidates.b)];
	for (const [indexA, a] of allA.entries()) {
		for (const [indexB, b] of allB.entries()) {
			if (countIn(a) === countIn(b)) continue;
			const common = commonSteps(comparable('a', a), comparable('b', b));
			const distance = Math.abs(indexA - indexB);
			const fits = hasOwn('a', a) && hasOwn('b', b);
			const order = best && (Number(fits) - Number(best.fits) || common - best.common || best.distance - distance);
			if (order === undefined || order > 0) {
				best = { a, b, common, distance, fits };
			}
		}
	}
	if (best) {
		const { a, b, common } = best;
		const steps = { a: comparable('a', a), b: comparable('b', b) };
		// The last value that differs before that is usually the reason.
		let index = Math.max(0, common - 1);
		for (let i = 0; i < common; i++) if (!isSameValue(steps.a[i]!, steps.b[i]!, normalize)) index = i;
		// A variable can get it from an expression right before.
		while (index > 0 && isFrom(steps.a, index) && isFrom(steps.b, index)) index--;
		return {
			a: { call: a, at: steps.a[index]?.at ?? a.at },
			b: { call: b, at: steps.b[index]?.at ?? b.at },
		};
	}
	// Only one version calls the function.
	for (const side of ['a', 'b'] as const) {
		const call = candidates[side].find(has);
		const step = call?.steps.find((step) => targets.some((target) => isTarget(step, target)));
		if (call && step) return { [side]: { call, at: step.at } };
	}
	return undefined;
}

/** Whether the step before has the same value. */
function isFrom(steps: ObservedStep[], index: number): boolean {
	const [before, step] = [steps[index - 1], steps[index]];
	if (before?.type !== 'seen' || step?.type !== 'seen') return false;
	return before.value !== undefined && before.value === step.value && before.fn?.textHash === step.fn?.textHash;
}

/**
 * Where both versions ask for a callback that only one of them runs, or where values start to differ after that. What
 * happened before isn't the reason, even if values differ there.
 */
function findScheduling(
	candidates: Record<Side, ObservedCall[]>,
	targets: Record<Side, Target | undefined>,
	isTooLate: boolean,
	normalize: Normalizers,
): Moment | undefined {
	let best: { moment: Moment; common: number } | undefined;
	for (const side of ['a', 'b'] as const) {
		const target = targets[side];
		if (!target) continue;
		const other = side === 'a' ? 'b' : 'a';
		for (const call of candidates[side].slice(0, MAX_CANDIDATES)) {
			const scheduled = call.steps.findIndex((step) => isTarget(step, target));
			// The call that asks for it is done. The other version can do that through a function of its own.
			const done = scheduled === -1 ? undefined : call.steps.slice(scheduled).find(isSeen);
			if (!done) continue;
			const isDone = (step: ObservedStep): boolean => keyOf(step) === keyOf(done);
			const nth = call.steps.slice(0, call.steps.indexOf(done)).filter(isDone).length;
			for (const match of candidates[other].slice(0, MAX_CANDIDATES)) {
				const step = match.steps.filter(isDone)[nth];
				const common = commonSteps(call.steps, match.steps);
				if (!step || (best && best.common >= common)) continue;
				let [at, otherAt] = [done.at, step.at];
				if (!isTooLate) {
					// Later, the function can do something with it, such as `observer.observe(element)`.
					const [rest, otherRest] = [call, match].map(({ steps }, index) =>
						steps.slice(steps.indexOf([done, step][index]!)),
					);
					const sides = side === 'a' ? normalize : { a: normalize.b, b: normalize.a };
					for (const [index, next] of rest!.entries()) {
						const otherNext = otherRest![index];
						if (!otherNext || keyOf(next) !== keyOf(otherNext)) break;
						if (isSameValue(next, otherNext, sides)) continue;
						[at, otherAt] = [next.at, otherNext.at];
						break;
					}
				}
				best = { moment: { [side]: { call, at }, [other]: { call: match, at: otherAt } }, common };
			}
		}
	}
	return best?.moment;
}

/** What a step is, without the value. */
function keyOf(step: ObservedStep): string {
	switch (step.type) {
		case 'seen':
			return `${step.start}:${step.end}`;
		case 'ran':
			return `ran ${step.fn.textHash}`;
		case 'scheduled':
			return `scheduled ${step.kind}`;
		case 'dispatched':
			return 'dispatched';
	}
}

function commonSteps(a: ObservedStep[], b: ObservedStep[]): number {
	const shorter = Math.min(a.length, b.length);
	let index = 0;
	while (index < shorter && keyOf(a[index]!) === keyOf(b[index]!)) index++;
	return index;
}

function isSameValue(a: ObservedStep, b: ObservedStep, normalize: Normalizers): boolean {
	if (a.type !== 'seen' || b.type !== 'seen') return a.type === b.type;
	if (a.fn || b.fn) return a.fn?.textHash === b.fn?.textHash;
	return normalize.a(a.value ?? '') === normalize.b(b.value ?? '');
}

interface TimedStep {
	call: ObservedCall;
	step: ObservedStep;
	index: number;
}

/** Collects what one replay needs, and gives it numbers. */
class ReplayBuilder {
	readonly #reader: FunctionReader;
	readonly #normalize: Normalizers;
	readonly #isExtra: IsExtra;
	readonly #frames: ReplayFrame[] = [];
	readonly #frameIndexes = { a: new Map<number, number>(), b: new Map<number, number>() };
	readonly #functions: ReplayFunction[] = [];
	readonly #functionIndexes = new Map<string, number>();
	readonly #expressions: ReplayExpression[] = [];
	readonly #expressionIndexes = new Map<string, number>();
	readonly #values: ReplayValue[] = [];
	readonly #valueIndexes = new Map<string, number>();

	constructor(reader: FunctionReader, normalize: Normalizers, isExtra: IsExtra) {
		this.#isExtra = isExtra;
		this.#reader = reader;
		this.#normalize = normalize;
	}

	build(calls: Record<Side, ObservedCall[]>, moment: Moment): Replay {
		const timeline = (side: Side): { before: TimedStep[]; now: TimedStep[]; after: TimedStep[] } => {
			const { call, at } = moment[side] ?? {};
			if (!call || at === undefined) return { before: [], now: [], after: [] };
			const steps = calls[side]
				.filter(({ agent }) => agent === call.agent)
				.flatMap((call) => call.steps.map((step, index) => ({ call, step, index })))
				.sort((x, y) => x.step.at - y.step.at);
			const index = steps.findIndex(({ step }) => step.at === at);
			return {
				before: steps.slice(Math.max(0, index - STEPS_BEFORE), index),
				now: steps.slice(index, index + 1),
				after: steps.slice(index + 1, index + 1 + STEPS_AFTER),
			};
		};
		const sides = { a: timeline('a'), b: timeline('b') };
		let differedBefore = false;
		let shared: [TimedStep | undefined, TimedStep | undefined][] = align(sides.a.before, sides.b.before);
		if (moment.a && moment.b) {
			const others = { a: new Set(calls.b.map(({ fn }) => fn)), b: new Set(calls.a.map(({ fn }) => fn)) };
			const isExtra = ({ call, step }: TimedStep, side: Side): boolean =>
				!others[side].has(call.fn) || this.#isExtra(side, step);
			const last = shared.findLastIndex(([a, b]) => (a && !b && !isExtra(a, 'a')) || (b && !a && !isExtra(b, 'b')));
			const earlier = shared.slice(0, last + 1);
			// If one version has no more steps, its recording starts there.
			differedBefore = earlier.some(([a]) => a) && earlier.some(([, b]) => b);
			shared = shared.slice(last + 1).filter(([a, b]) => a && b);
			sides.a.before = shared.map(([a]) => a!);
			sides.b.before = shared.map(([, b]) => b!);
		}
		const byStart = {
			a: new Map(calls.a.map((call) => [`${call.agent} ${call.at}`, call])),
			b: new Map(calls.b.map((call) => [`${call.agent} ${call.at}`, call])),
		};
		const starts = { a: startOf(sides.a), b: startOf(sides.b) };
		const frameOf = (side: Side, call: ObservedCall): number => this.#frame(side, call, byStart[side], starts[side]);
		// So that the calls in question belong together, whatever else does.
		if (moment.a && moment.b) this.#pair(frameOf('a', moment.a.call), frameOf('b', moment.b.call));

		const rows: ReplayRow[] = [];
		const add = (a: TimedStep | undefined, b: TimedStep | undefined): void => {
			const row: ReplayRow = {
				...(a && { a: this.#step(frameOf('a', a.call), 'a', a) }),
				...(b && { b: this.#step(frameOf('b', b.call), 'b', b) }),
			};
			if (a && b) {
				this.#pair(row.a!.frame, row.b!.frame);
				if (!isSameValue(a.step, b.step, this.#normalize)) row.isDifferent = true;
			}
			rows.push(row);
		};
		for (const [a, b] of shared) add(a, b);
		add(sides.a.now[0], sides.b.now[0]);
		const afterOf = (side: Side): ReplayStep[] =>
			sides[side].after.map((timed) => this.#step(frameOf(side, timed.call), side, timed));
		return {
			rows,
			differedBefore,
			after: { ...(moment.a && { a: afterOf('a') }), ...(moment.b && { b: afterOf('b') }) },
			frames: this.#frames,
			functions: this.#functions,
			expressions: this.#expressions,
			values: this.#values,
		};
	}

	/** Remembers that these are the same call, and so are the ones that led to them. */
	#pair(a: number | undefined, b: number | undefined): void {
		while (a !== undefined && b !== undefined) {
			const [frameA, frameB] = [this.#frames[a]!, this.#frames[b]!];
			if (frameA.other !== undefined || frameB.other !== undefined || frameA.fn !== frameB.fn) return;
			frameA.other = b;
			frameB.other = a;
			[a, b] = [frameA.parent, frameB.parent];
		}
	}

	#frame(side: Side, call: ObservedCall, calls: Map<string, ObservedCall>, start: number): number {
		const known = this.#frameIndexes[side].get(call.at);
		if (known !== undefined) return known;
		const index = this.#frames.length;
		this.#frameIndexes[side].set(call.at, index);
		const frame: ReplayFrame = { side, fn: this.#fn(call.fn), skipped: 0, constants: [], before: [] };
		this.#frames.push(frame);

		const constants = new Map<string, number>();
		const before = new Map<number, number>();
		const read = this.#reader.read(call.fn);
		for (const step of call.steps) {
			if (step.type !== 'seen') continue;
			const isEarly = step.at < start;
			const name = read.constantAt(step.start, step.end);
			if (name !== undefined && !constants.has(name)) constants.set(name, this.#value(side, step));
			if (!isEarly) continue;
			const expression = this.#expression(call.fn, step.start, step.end);
			before.delete(expression);
			before.set(expression, this.#value(side, step));
		}
		frame.constants = Array.from(constants, ([name, value]) => ({ name, value }));
		frame.before = Array.from(before, ([expression, value]) => ({ expression, value })).slice(-MAX_BEFORE);

		const parent = call.parent === undefined ? undefined : calls.get(`${call.agent} ${call.parent}`);
		if (parent) {
			frame.skipped = Math.max(0, call.callers.indexOf(parent.fn));
			frame.parent = this.#frame(side, parent, calls, start);
		}
		return index;
	}

	#fn(textHash: string): number {
		let index = this.#functionIndexes.get(textHash);
		if (index === undefined) {
			const { ref, bindings } = this.#reader.read(textHash);
			index = this.#functions.push({ ref, bindings, lines: {} }) - 1;
			this.#functionIndexes.set(textHash, index);
		}
		return index;
	}

	#step(frame: number, side: Side, { call, step, index }: TimedStep): ReplayStep {
		// A call gets its value after it ran, so that's where it is.
		const seen = step.type === 'seen' ? step : (call.steps.slice(index).find(isSeen) ?? call.steps.findLast(isSeen));
		return {
			frame,
			...(seen && { expression: this.#expression(call.fn, seen.start, seen.end) }),
			...(step.type === 'seen' && { value: this.#value(side, step) }),
			...(step.type === 'ran' && { calls: this.#reader.enriched(step.fn.ref) }),
			...(step.type === 'scheduled' && { scheduled: step.kind }),
			...(step.type === 'dispatched' && { dispatches: true }),
		};
	}

	#expression(textHash: string, start: number, end: number): number {
		const key = `${textHash} ${start} ${end}`;
		let index = this.#expressionIndexes.get(key);
		if (index === undefined) {
			const fn = this.#fn(textHash);
			const { lines, ...expression } = this.#reader.read(textHash).expression(start, end);
			Object.assign(this.#functions[fn]!.lines, lines);
			index = this.#expressions.push({ fn, ...expression }) - 1;
			this.#expressionIndexes.set(key, index);
		}
		return index;
	}

	#value(side: Side, { value, fn, properties }: Seen): number {
		const normalize = this.#normalize[side];
		const result: ReplayValue = {
			text: value === undefined ? 'unknown' : normalize(value),
			...(fn && { fn: this.#reader.enriched(fn.ref) }),
			...(properties !== undefined && { properties: parseProperties(normalize(properties)) }),
		};
		const key = JSON.stringify(result);
		let index = this.#valueIndexes.get(key);
		if (index === undefined) {
			index = this.#values.push(result) - 1;
			this.#valueIndexes.set(key, index);
		}
		return index;
	}
}

type Seen = ObservedStep & { type: 'seen' };

function isSeen(step: ObservedStep): step is Seen {
	return step.type === 'seen';
}

function startOf({ before, now }: { before: TimedStep[]; now: TimedStep[] }): number {
	return [...before.slice(0, 1), ...now][0]?.step.at ?? 0;
}

function parseProperties(text: string): [string, string][] {
	return text.split('\n').flatMap((line) => {
		const [, name, value] = /^("(?:[^"\\]|\\.)*"):(.*)$/s.exec(line) ?? [];
		return name === undefined || value === undefined ? [] : [[JSON.parse(name) as string, value]];
	});
}

/** Puts the steps that both versions did next to each other: the longest common subsequence. */
function align(a: TimedStep[], b: TimedStep[]): [TimedStep | undefined, TimedStep | undefined][] {
	const [keysA, keysB] = [a, b].map((steps) => steps.map(({ call, step }) => `${call.fn} ${keyOf(step)}`));
	const width = b.length + 1;
	const lengths = new Uint16Array((a.length + 1) * width);
	for (let i = a.length - 1; i >= 0; i--) {
		for (let j = b.length - 1; j >= 0; j--) {
			lengths[i * width + j] =
				keysA![i] === keysB![j]
					? lengths[(i + 1) * width + j + 1]! + 1
					: Math.max(lengths[(i + 1) * width + j]!, lengths[i * width + j + 1]!);
		}
	}
	const rows: [TimedStep | undefined, TimedStep | undefined][] = [];
	let [i, j] = [0, 0];
	while (i < a.length || j < b.length) {
		if (i < a.length && j < b.length && keysA![i] === keysB![j]) rows.push([a[i++], b[j++]]);
		else if (j === b.length || (i < a.length && lengths[(i + 1) * width + j]! >= lengths[i * width + j + 1]!)) {
			rows.push([a[i++], undefined]);
		} else rows.push([undefined, b[j++]]);
	}
	return rows;
}

interface ReadFunction {
	ref: FunctionRef;
	bindings: ReplayToken[];
	/** Offsets are from the start of the function in its script. */
	expression(start: number, end: number): Omit<ReplayExpression, 'fn'> & { lines: Record<number, string> };
	/** The name of a parameter that always has the same value during a call. */
	constantAt(start: number, end: number): string | undefined;
}

/** Finds the authored text of functions and expressions. */
class FunctionReader {
	readonly #sources: RecordedSources;
	readonly #known: ReadonlyMap<string, FunctionRef>;
	readonly #functions = new Map<string, ReadFunction>();
	readonly #programs = new Map<string, Node | undefined>();
	readonly #authored = new Map<string, ExpressionIndex | undefined>();

	constructor(sources: RecordedSources, known: ReadonlyMap<string, FunctionRef>) {
		this.#sources = sources;
		this.#known = known;
	}

	/** The same function with the place in the authored code. */
	enriched(ref: FunctionRef): FunctionRef {
		const original = ref.location.original ?? this.#sources.originalOf(ref);
		return { ...ref, location: { ...ref.location, ...(original && { original }) } };
	}

	read(textHash: string): ReadFunction {
		let read = this.#functions.get(textHash);
		if (!read) this.#functions.set(textHash, (read = this.#read(textHash)));
		return read;
	}

	#read(textHash: string): ReadFunction {
		const ref = this.enriched(this.#known.get(textHash)!);
		const { script } = ref.location;
		const record = this.#sources.record(ref)!;
		const served = this.#sources.served(script)!;
		const lineOffset = (this.#sources.script(script)?.inline?.line ?? 1) - 1;
		const node = this.#nodeOf(script, record);
		const nodes = new Map<string, Node>();
		const assigned = new Map<string, Node>();
		const locals = new Set<string>();
		const names: Node[] = ((node?.params as Node[] | undefined) ?? []).flatMap((param) => boundNodes(param));
		const changed = new Set<string>();
		const parameters = new Set((node?.params as Node[] | undefined)?.flatMap((param) => boundNames(param)) ?? []);
		for (const name of parameters) locals.add(name);
		if (node) collect(node, { nodes, assigned, locals, changed, names });
		const index = node && new ExpressionIndex(node as SyntaxNode, ({ type }) => SYNTAX[type]?.children ?? []);

		/** The authored text, and where a part of the script is in it. */
		const authoredOf = (offset: number): { text: SourceText; offset: number; source: string } | undefined => {
			const place = this.#sources.originalPosition({ ...ref.location, ...served.positionAt(offset) });
			const file = place && this.#sources.authored(script, place.source);
			return file && { text: file.text, offset: file.text.offsetAt(place.line, place.column), source: place.source };
		};
		const nameAt = (offset: number, name: string): string => {
			const authored = authoredOf(offset);
			return (authored && identifierAt(authored.text.content, authored.offset)) ?? name;
		};
		const tokenAt = (offset: number, name: string): ReplayToken => {
			const authored = authoredOf(offset);
			if (!authored) {
				const { line, column } = served.positionAt(offset);
				return { text: name, line: line + lineOffset, column };
			}
			const { content } = authored.text;
			return { text: identifierAt(content, authored.offset) ?? name, ...authored.text.positionAt(authored.offset) };
		};
		const kindOf = (name: string): 'local' | 'outside' => (locals.has(name) ? 'local' : 'outside');

		return {
			ref,
			bindings: names.map((name) => tokenAt(name.start, name.name)),
			constantAt: (from, to) => {
				const found = nodes.get(`${record.start + from}:${record.start + to}`);
				if (found?.type === 'ThisExpression') return 'this';
				if (found?.type !== 'Identifier' || !parameters.has(found.name) || changed.has(found.name)) return undefined;
				return nameAt(found.start, found.name);
			},
			expression: (from, to) => {
				const [start, end] = [record.start + from, record.start + to];
				const found = nodes.get(`${start}:${end}`);
				const target = assigned.get(`${start}:${end}`);
				const authored = found && authoredOf(firstPartOf(found as SyntaxNode).start);
				let range = { text: served, start, end, lineOffset };
				let text = served.content.slice(start, end);
				let node = found as SyntaxNode | undefined;
				if (authored && found && index) {
					const { offset, source } = authored;
					const { content } = authored.text;
					const isName = found.type === 'Identifier' || found.type === 'ThisExpression';
					const match = isName
						? undefined
						: this.#authoredIndex(script, source, authored.text)?.find(
								found.type,
								offset,
								index.levelOf(found as SyntaxNode),
							);
					const length = (identifierAt(content, offset) ?? ' ').length;
					range = {
						text: authored.text,
						start: match?.start ?? offset,
						end: match?.end ?? offset + length,
						lineOffset: 0,
					};
					// A minifier can put several expressions into one, which then has no other text.
					if (isName || match) text = content.slice(range.start, range.end);
					if (!isName) node = match;
				}
				const isVariable = found?.type === 'Identifier';
				const nameOffset = node?.type === found?.type && isVariable ? range.start : node && nameIn(node);
				const name = nameOffset === undefined ? undefined : identifierAt(range.text.content, nameOffset);
				const position = nameOffset === undefined ? undefined : range.text.positionAt(nameOffset);
				return {
					text: oneLine(text),
					kind: isVariable ? kindOf(found.name) : found?.type === 'ThisExpression' ? 'local' : 'result',
					...(name &&
						position && { token: { text: name, line: position.line + range.lineOffset, column: position.column } }),
					...(found?.type === 'CallExpression' && { isCall: true as const }),
					...(target && { assigns: { name: nameAt(target.start, target.name), kind: kindOf(target.name) } }),
					...placeOf(range),
				};
			},
		};
	}

	#nodeOf(script: string, { start, end }: FunctionRecord): Node | undefined {
		if (!this.#programs.has(script)) {
			const { kind } = this.#sources.script(script)!;
			this.#programs.set(script, parse(this.#sources.served(script)!.content, kind));
		}
		let found = this.#programs.get(script);
		let node: Node | undefined = found;
		while (node) {
			let next: Node | undefined;
			forEachChild(node, (child) => {
				if (child.start <= start && end <= child.end) next = child;
			});
			if (next) found = next;
			node = next;
		}
		// The record of a method includes its name.
		const value = found?.['value'] as Node | undefined;
		return value && isFunction(value) ? value : found;
	}

	#authoredIndex(script: string, source: string, text: SourceText): ExpressionIndex | undefined {
		const key = `${script} ${source}`;
		if (!this.#authored.has(key)) this.#authored.set(key, indexAuthoredExpressions(source, text.content));
		return this.#authored.get(key);
	}
}

/** Collects the expressions and variables of a function, without the functions inside of it. */
function collect(
	root: Node,
	found: {
		nodes: Map<string, Node>;
		assigned: Map<string, Node>;
		locals: Set<string>;
		changed: Set<string>;
		names: Node[];
	},
): void {
	const visit = (node: Node): void => {
		const { type, start, end } = node;
		// A statement can be at the same place as its expression.
		found.nodes.set(`${start}:${end}`, node);
		if (isFunction(node)) {
			if (node.id) found.locals.add(node.id.name);
			return;
		}
		if (type === 'VariableDeclarator') {
			for (const name of boundNames(node.id)) found.locals.add(name);
			found.names.push(...boundNodes(node.id));
			if (node.init && node.id.type === 'Identifier') {
				found.assigned.set(`${node.init.start}:${node.init.end}`, node.id);
			}
		}
		if (type === 'AssignmentExpression') {
			for (const name of boundNames(node.left)) found.changed.add(name);
			found.names.push(...boundNodes(node.left));
			if (node.operator === '=' && node.left.type === 'Identifier') {
				found.assigned.set(`${node.right.start}:${node.right.end}`, node.left);
			}
		}
		if (type === 'UpdateExpression' && node.argument.type === 'Identifier') found.changed.add(node.argument.name);
		if (type === 'CatchClause') for (const name of boundNames(node.param)) found.locals.add(name);
		forEachChild(node, visit);
	};
	forEachChild(root, visit);
}

/** The identifiers that a pattern binds. */
function boundNodes(pattern: Node | null): Node[] {
	switch (pattern?.type) {
		case 'Identifier':
			return [pattern];
		case 'ObjectPattern':
			return (pattern['properties'] as Node[]).flatMap((property) =>
				boundNodes(property.type === 'RestElement' ? property : (property['value'] as Node)),
			);
		case 'ArrayPattern':
			return (pattern['elements'] as (Node | null)[]).flatMap(boundNodes);
		case 'AssignmentPattern':
			return boundNodes(pattern['left'] as Node);
		case 'RestElement':
			return boundNodes(pattern['argument'] as Node);
		default:
			return [];
	}
}

/** Where the name starts that people read an expression by. */
function nameIn(node: SyntaxNode): number | undefined {
	const { type, computed } = node;
	if (type === 'Identifier' || type === 'ThisExpression') return node.start;
	if (type === 'MemberExpression') return computed ? undefined : (node['property'] as SyntaxNode).start;
	const inner =
		type === 'CallExpression' ? node['callee'] : type === 'ChainExpression' ? node['expression'] : undefined;
	return inner ? nameIn(inner as SyntaxNode) : undefined;
}

function identifierAt(text: string, offset: number): string | undefined {
	const word = /#?[\p{ID_Start}$_][\p{ID_Continue}$]*/uy;
	word.lastIndex = offset;
	return word.exec(text)?.[0];
}

function oneLine(text: string): string {
	return text.replaceAll(/\s+/g, ' ');
}

function placeOf({
	text,
	start,
	end,
	lineOffset,
}: {
	text: SourceText;
	start: number;
	end: number;
	lineOffset: number;
}): Pick<ReplayExpression, 'start' | 'end' | 'excerpt'> & { lines: Record<number, string> } {
	const [from, to] = [text.positionAt(start), text.positionAt(end)];
	const place = {
		start: { line: from.line + lineOffset, column: from.column },
		end: { line: to.line + lineOffset, column: to.column },
	};
	const line = text.line(from.line);
	if (line.length > LONGEST_LINE) {
		const index = from.column - 1;
		const length = Math.min(end - start, LONGEST_LINE / 2);
		const [first, last] = [Math.max(0, index - 60), index + length + 120];
		const before = (first > 0 ? '…' : '') + line.slice(first, index);
		const after = line.slice(index + length, last) + (last < line.length ? '…' : '');
		return { ...place, lines: {}, excerpt: [before, line.slice(index, index + length), after] };
	}
	const lines: Record<number, string> = {};
	const [firstLine, lastLine] = [
		Math.max(1, from.line - LINES_AROUND),
		Math.min(text.lineCount, to.line + LINES_AROUND),
	];
	for (let number = firstLine; number <= Math.min(lastLine, firstLine + 60); number++) {
		lines[number + lineOffset] = text.line(number).slice(0, LONGEST_LINE);
	}
	return { ...place, lines };
}
