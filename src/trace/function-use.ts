/** Describes functions without a name by what the code around them does with them. */

interface Node {
	type: string;
	// The nodes of different parsers.
	[property: string]: any;
}

/** What the code around a function does with it: the text before and after the function. */
type Use = readonly [before: string, after: string];

/** Longer names, texts and lists of parameters don't help to recognize a function. */
const MAX_LENGTH = 24;
const MAX_PARAMETERS = 3;

/** Finds out what functions are used for, while something else walks through the syntax tree. */
export class FunctionUses {
	readonly #uses = new Map<Node, Use>();

	/** Has to see each node before the functions that are directly in it. */
	visit(node: Node): void {
		switch (node.type) {
			case 'CallExpression':
			case 'NewExpression': {
				const { callee, arguments: args } = node as unknown as { callee: Node; arguments: Node[] };
				const name = calledName(callee);
				const prefix = node.type === 'NewExpression' ? 'new ' : '';
				this.#set(callee, [`(`, `)()`]);
				args.forEach((argument, index) => {
					const before = args.slice(0, index).map((other) => `${shortArgument(other)}, `);
					this.#set(argument, [`${prefix}${name}(${before.join('')}`, ')']);
				});
				return;
			}
			case 'ReturnStatement':
				if (node['argument']) this.#set(node['argument'], ['return ', '']);
				return;
			case 'ArrowFunctionExpression':
				if (node['body'].type !== 'BlockStatement') this.#set(node['body'], ['return ', '']);
		}
	}

	/** For example `filter((name) => …)` or `return function () {…}`. */
	describe(fn: Node): string {
		const [before, after] = this.#uses.get(fn) ?? ['', ''];
		return before + signature(fn) + after;
	}

	#set(node: Node, use: Use): void {
		const inner = withoutWrapper(node);
		if (isFunction(inner)) this.#uses.set(inner, use);
	}
}

/** A shorter text for a function around the one that matters, such as `filter(…)`. */
export function shortUse(use: string): string {
	const [call] = /^(?:new )?[\p{ID_Continue}$#]+\(/u.exec(use) ?? [];
	return call ? `${call}…)` : use;
}

function isFunction({ type }: Node): boolean {
	return type === 'FunctionExpression' || type === 'ArrowFunctionExpression';
}

/** Without parentheses and types. */
function withoutWrapper(node: Node): Node {
	let current = node;
	while (/^(?:ParenthesizedExpression|TS\w+Expression)$/.test(current.type) && current['expression']) {
		current = current['expression'];
	}
	return current;
}

function calledName(callee: Node): string {
	const { type, name, property, computed, expression } = withoutWrapper(callee);
	if (type === 'Identifier') return shorten(name);
	if (type === 'Super') return 'super';
	if (type === 'ChainExpression') return calledName(expression);
	if (type !== 'MemberExpression' || computed) return '…';
	return shorten(property.type === 'PrivateIdentifier' ? `#${property.name}` : property.name);
}

function shortArgument({ type, value }: Node): string {
	const isShort = type === 'Literal' && (typeof value === 'string' || typeof value === 'number');
	const text = isShort ? JSON.stringify(value) : '';
	return text && text.length <= MAX_LENGTH ? text : '…';
}

function signature(fn: Node): string {
	const parameters = (fn['params'] as Node[]).map(parameterName);
	if (parameters.length > MAX_PARAMETERS) parameters.splice(MAX_PARAMETERS, Infinity, '…');
	const list = `(${parameters.join(', ')})`;
	const prefix = fn['async'] ? 'async ' : '';
	return fn.type === 'ArrowFunctionExpression'
		? `${prefix}${list} => …`
		: `${prefix}function${fn['generator'] ? '*' : ''} ${list} {…}`;
}

function parameterName(parameter: Node): string {
	switch (parameter.type) {
		case 'Identifier':
			return shorten(parameter['name']);
		case 'AssignmentPattern':
			return parameterName(parameter['left']);
		case 'RestElement':
			return `...${parameterName(parameter['argument'])}`;
		case 'ObjectPattern':
			return '{…}';
		case 'ArrayPattern':
			return '[…]';
		default:
			return '…';
	}
}

function shorten(name: string): string {
	return name.length > MAX_LENGTH ? `${name.slice(0, MAX_LENGTH - 1)}…` : name;
}
