/** Finds the expressions of a served script in the code that the developer wrote. */
import { parseSync, visitorKeys } from 'oxc-parser';
import type { SourceLocation } from '../diff/types.ts';
import { SYNTAX } from '../instrument/syntax.ts';
import { codeOf, languagesOf } from './authored-functions.ts';
import type { RecordedSources } from './source-maps.ts';

export interface SyntaxNode {
	type: string;
	start: number;
	end: number;
	[property: string]: unknown;
}

/**
 * Where an expression starts, without parentheses and types around it. Source maps have positions for names, but not for
 * what is around them.
 */
export function firstPartOf(node: SyntaxNode): SyntaxNode {
	const part = [node.object, node.callee, node.tag, node.left, node.test, node.expression, firstOf(node)].find(isNode);
	return part ? firstPartOf(part) : node;
}

function firstOf({ type, prefix, argument, expressions }: SyntaxNode): unknown {
	if (type === 'UpdateExpression' && !prefix) return argument;
	return type === 'SequenceExpression' ? (expressions as unknown[])[0] : undefined;
}

/**
 * The expressions by type and by where their first part starts, an inner one before the ones around it. A compiler can
 * remove the ones around it, such as a type.
 */
export class ExpressionIndex {
	readonly #nodes: Map<string, SyntaxNode[]> = new Map();

	constructor(root: SyntaxNode, keys: (node: SyntaxNode) => readonly string[]) {
		const pending = [root];
		for (let node = pending.pop(); node; node = pending.pop()) {
			if (/Expression$|^Identifier$|^TemplateLiteral$/.test(node.type)) {
				const key = keyOf(node);
				const others = this.#nodes.get(key);
				if (others) others.push(node);
				else this.#nodes.set(key, [node]);
			}
			for (const key of keys(node)) {
				const child = node[key];
				for (const item of Array.isArray(child) ? child : [child]) if (isNode(item)) pending.push(item);
			}
		}
		for (const nodes of this.#nodes.values()) nodes.sort((x, y) => x.end - y.end);
	}

	/** How many expressions of the same type are at the start of this one. */
	levelOf(node: SyntaxNode): number {
		return (this.#nodes.get(keyOf(node)) ?? []).findIndex(({ start, end }) => start === node.start && end === node.end);
	}

	find(type: string, start: number, level: number): SyntaxNode | undefined {
		return this.#nodes.get(`${type} ${start}`)?.[level];
	}
}

/** The expressions of a file, or undefined if it can't be parsed. */
export function indexAuthoredExpressions(source: string, text: string): ExpressionIndex | undefined {
	const code = codeOf(source, text);
	for (const lang of languagesOf(source)) {
		try {
			const { program, errors } = parseSync('source', code, { lang, sourceType: 'unambiguous' });
			if (program.body.length === 0 && errors.length > 0) continue;
			return new ExpressionIndex(program as unknown as SyntaxNode, ({ type }) => visitorKeys[type] ?? []);
		} catch {
			// The parser itself failed. Try the next language.
		}
	}
	return undefined;
}

/** The authored texts of expressions, with the names that the developer gave to variables. */
export class AuthoredExpressions {
	readonly #sources: RecordedSources;
	readonly #parse: (script: string) => SyntaxNode | undefined;
	readonly #served = new Map<string, { index: ExpressionIndex; nodes: Map<string, SyntaxNode> } | undefined>();
	readonly #authored = new Map<string, ExpressionIndex | undefined>();

	/** @param parse Parses the script with this hash. */
	constructor(sources: RecordedSources, parse: (script: string) => SyntaxNode | undefined) {
		this.#sources = sources;
		this.#parse = parse;
	}

	/** The text of the expression at these offsets of a script, or undefined if only the served text is known. */
	textOf(location: SourceLocation, start: number, end: number): string | undefined {
		const { script } = location;
		const served = this.#sources.served(script);
		const known = this.#servedIndex(script);
		const node = known?.nodes.get(`${start}:${end}`);
		if (!served || !node) return undefined;
		const place = this.#sources.originalPosition({ ...location, ...served.positionAt(firstPartOf(node).start) });
		const file = place && this.#sources.authored(script, place.source);
		if (!file) return undefined;
		const offset = file.text.offsetAt(place.line, place.column);
		const match = this.#authoredIndex(script, place.source, file.text.content)?.find(
			node.type,
			offset,
			known!.index.levelOf(node),
		);
		return match && file.text.content.slice(match.start, match.end);
	}

	#servedIndex(script: string): { index: ExpressionIndex; nodes: Map<string, SyntaxNode> } | undefined {
		if (!this.#served.has(script)) {
			const program = this.#parse(script);
			const nodes = new Map<string, SyntaxNode>();
			const keys = (node: SyntaxNode): readonly string[] => {
				if (/Expression$|^Identifier$|^TemplateLiteral$/.test(node.type)) nodes.set(`${node.start}:${node.end}`, node);
				return SYNTAX[node.type]?.children ?? [];
			};
			this.#served.set(script, program && { index: new ExpressionIndex(program, keys), nodes });
		}
		return this.#served.get(script);
	}

	#authoredIndex(script: string, source: string, text: string): ExpressionIndex | undefined {
		const key = `${script} ${source}`;
		if (!this.#authored.has(key)) this.#authored.set(key, indexAuthoredExpressions(source, text));
		return this.#authored.get(key);
	}
}

function keyOf(node: SyntaxNode): string {
	return `${node.type} ${firstPartOf(node).start}`;
}

function isNode(value: unknown): value is SyntaxNode {
	return typeof value === 'object' && value !== null && typeof (value as SyntaxNode).type === 'string';
}
