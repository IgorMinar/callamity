/** Names for people. They don't identify anything: two functions can have the same name. */

import { shortUse } from './function-use.ts';
import type { FunctionKind, FunctionRecord, ScriptRecord } from './types.ts';

/** How many functions without a name the name of a function inside of them mentions. */
const MAX_NESTED_NAMES = 3;

/** What a name needs to know about a function. */
export interface NamedFunction {
	/** Empty for a function without a name. */
	name: string;
	kind: FunctionKind;
	/** What the code around it does with it, such as `filter((name) => …)`. */
	use?: string | undefined;
}

/** How to find out more about a function. */
interface Surroundings<T> {
	parentOf: (fn: T) => T | undefined;
	/** The functions that are directly in the same function, with the function itself. */
	siblingsOf: (fn: T) => readonly T[];
	positionOf: (fn: T) => { line: number; column: number };
}

/** The function's name, or a description such as `loadUser › filter((user) => …)` if it has none. */
export function functionName(script: ScriptRecord, fn: FunctionRecord): string {
	return describeFunction(fn, {
		parentOf: ({ parent }) => script.functions[parent],
		siblingsOf: ({ parent }) => script.functions.filter((other) => other.parent === parent),
		positionOf: (fn) => fn,
	});
}

/** The same for functions from anywhere. */
export function describeFunction<T extends NamedFunction>(fn: T, surroundings: Surroundings<T>): string {
	const parts: string[] = [];
	let current: T | undefined = fn;
	while (current && current.name === '' && current.kind !== 'toplevel' && parts.length < MAX_NESTED_NAMES) {
		const use = useOf(current);
		parts.unshift(current === fn ? use + positionIfAmbiguous(current, use, surroundings) : shortUse(use));
		current = surroundings.parentOf(current);
	}
	// Callbacks at the top level of a script are common, and "(top level) › " in front of them says nothing.
	if (current && (current.kind !== 'toplevel' || parts.length === 0)) {
		const name = current.kind === 'toplevel' ? '(top level)' : current.name;
		if (name) parts.unshift(name);
	}
	return printable(parts.join(' › '));
}

/** Recordings of older versions don't have the use. */
function useOf({ use, kind }: NamedFunction): string {
	return use ?? (kind === 'arrow' ? '() => …' : `${kind} () {…}`);
}

/** Two functions can be used for the same. Then the line tells them apart, or the column in minified code. */
function positionIfAmbiguous<T extends NamedFunction>(
	fn: T,
	use: string,
	{ siblingsOf, positionOf }: Surroundings<T>,
): string {
	const others = siblingsOf(fn).filter((other) => other !== fn && other.name === '' && useOf(other) === use);
	if (others.length === 0) return '';
	const { line, column } = positionOf(fn);
	return others.some((other) => positionOf(other).line === line) ? `:${line}:${column}` : `:${line}`;
}

/** A short name for a script that is the same for different versions, such as `main-*.js` for `/assets/main-4f3a9c21.js?v=2`. */
export function scriptName(script: ScriptRecord): string {
	const path = withoutVersion(script.url);
	const file = path.slice(path.lastIndexOf('/') + 1);
	const isPartOfDocument = script.inline !== undefined || script.kind === 'handler';
	if (isPartOfDocument) return printable(`inline in ${file || '/'}`);
	if (script.kind === 'eval' || script.kind === 'function') return printable(`${script.kind} in ${file || '/'}`);
	return printable(file || path);
}

/** What an external cause is, such as `click event on button#buy` for `event:click button#buy`. */
export function causeName(cause: string): string {
	const [, type, target] = /^event:(\S+)(?: (.*))?$/su.exec(cause) ?? [];
	if (type === undefined) return cause;
	return target ? `${type} event on ${target}` : `${type} event`;
}

/** Removes from a URL what changes from one build or request to the next: the origin, the query and content hashes. */
export function withoutVersion(url: string): string {
	// Workers can have these. What follows is a random id, or the whole code.
	const [, scheme] = /^(blob|data):/iu.exec(url) ?? [];
	if (scheme) return `${scheme.toLowerCase()}:*`;
	return withoutContentHash(url.replace(/^[a-z][a-z\d+.-]*:\/\/[^/?#]*/iu, '').replace(/[?#].*$/su, ''));
}

/** Replaces the content hash in a file name by `*`, such as in `./assets/main-4f3a9c21.js`. */
export function withoutContentHash(path: string): string {
	return path.replace(CONTENT_HASHES, '*');
}

/**
 * A content hash is a part of the file name between `.`, `-` or `_`. It has a digit and at least 6 characters, or it's
 * the 8 characters that Vite and Rolldown use, which can also be `-` and `_`. Few of those have no capital letter after
 * the first character, and few words have one.
 */
const CONTENT_HASHES =
	/(?<=[/.\-_])(?=[a-zA-Z\d]*\d)[a-zA-Z\d]{6,}(?=\.[^/]*$|$)|(?<=[.\-_])(?=[\w-]+[A-Z])[\w-]{8}(?=\.[^/]*$|$)/gu;

/** Names come from the traced application. Without control characters they can't move the cursor of a terminal. */
export function printable(text: string): string {
	return text.replaceAll(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}]/gu, '�');
}

/** The same for messages of this tool, which can have several lines, and texts of the application in them. */
export function printableLines(text: string): string {
	return text.split('\n').map(printable).join('\n');
}
