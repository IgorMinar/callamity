/// <reference lib="dom" />
import type {
	FindingData,
	FunctionData,
	LinkData,
	PathData,
	PlaceData,
	ReplayData,
	ReplayStepData,
	ReportData,
	RichText,
	TreeData,
	ValueData,
} from './html-data.ts';

/**
 * Shows the report. This function runs in the page: html.ts writes its source text into the report. So it can't use
 * anything from outside of itself, except for types.
 *
 * Everything in `data` that comes from the traced application is untrusted. It only gets into the page as text nodes,
 * and as `href` attributes that html-data.ts has checked.
 */
export function renderReport(data: ReportData): void {
	// The text version is only for viewers that don't run this script.
	document.getElementById('static')?.remove();
	const FINDINGS_AT_ONCE = 50;
	const TREE_ROWS_AT_ONCE = 100;
	const CALLERS_IN_TREE = 8;
	const MORE_CALLERS_IN_TREE = 20;
	/** The first rows of a stack are always there, also for libraries, because they are next to the difference. */
	const INNERMOST_IN_STACK = 8;
	const OWN_CALLS_IN_STACK = 20;
	const OUTERMOST_IN_STACK = 4;
	/** Longer stacks are closed at first. */
	const LONGEST_OPEN_STACK = 6;

	type Child = Node | string | undefined | false | Child[];

	function el<Tag extends keyof HTMLElementTagNameMap>(
		tag: Tag,
		attributes: Record<string, string>,
		...children: Child[]
	): HTMLElementTagNameMap[Tag] {
		const element = document.createElement(tag);
		for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
		append(element, children);
		return element;
	}

	function append(parent: Node, children: Child[]): void {
		for (const child of children) {
			if (Array.isArray(child)) append(parent, child);
			else if (child) parent.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
		}
	}

	function button(label: string, onClick: () => void): HTMLButtonElement {
		const element = el('button', { type: 'button' }, label);
		element.addEventListener('click', onClick);
		return element;
	}

	function count(number: number, noun: string): string {
		return `${number.toLocaleString('en-US')} ${noun}${number === 1 ? '' : 's'}`;
	}

	function capitalized(text: RichText): RichText {
		const [first, ...rest] = text;
		return typeof first === 'string' ? [first.charAt(0).toUpperCase() + first.slice(1), ...rest] : text;
	}

	function externalLink(text: string, href: string): HTMLElement {
		return el('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text);
	}

	function link({ text, href }: LinkData): HTMLElement {
		return href ? externalLink(text, href) : el('span', {}, text);
	}

	/** A link to a place in the source code. The whole path is in a tooltip, because the same few files repeat a lot. */
	function placeLink(label: Child, { place, embedded }: PlaceData, tip: string, url?: string): HTMLElement {
		if (embedded) {
			const { file, line, column } = embedded;
			return el('a', { class: 'place', href: `#source-${file}-${line}-${column}`, 'data-tip': tip }, label);
		}
		if (url) {
			const attributes = { class: 'place', href: url, target: '_blank', rel: 'noopener noreferrer' };
			return el('a', { ...attributes, 'data-tip': `${tip}\nOpens the script` }, label);
		}
		return place ? el('span', { class: 'place', tabindex: '0', 'data-tip': tip }, label) : el('span', {}, label);
	}

	// --- Functions and sentences

	const isObject = (part: RichText[0]): part is Exclude<RichText[0], string | number> => typeof part === 'object';

	function version(name: 'a' | 'b'): HTMLElement {
		return el('span', { class: `version ${name}` }, data.modes[name].name);
	}

	/** The shortcut, where there's little room. The top of the page says what it stands for. */
	function shortVersion(name: 'a' | 'b'): HTMLElement {
		return el('span', { class: `version ${name}` }, data.modes[name].short);
	}

	/** For example `web fragment (wf)`. */
	function fullName(name: 'a' | 'b'): Child[] {
		const { name: long, short } = data.modes[name];
		return [version(name), short !== long && [' ', el('span', { class: `version ${name}` }, `(${short})`)]];
	}

	function functionName(fn: FunctionData, anonymous: string = `the function at ${fn.short}`): Child {
		if (fn.isTopLevel) return fn.name;
		return fn.name ? el('code', {}, fn.name) : el('span', { class: 'anonymous' }, anonymous);
	}

	function functionLink(fn: FunctionData, anonymous?: string): Child {
		if (fn.isTopLevel) return fn.name;
		const tip = fn.served ? `${fn.place}\nServed as ${fn.served}` : fn.place;
		return placeLink(functionName(fn, anonymous), fn, tip, fn.url);
	}

	/** A sentence with the names of functions and versions. `withLinks` leads to the functions. */
	function sentence(text: RichText, withLinks: boolean = false): Child[] {
		return text.map((part) => {
			// Every second part was in backticks.
			if (typeof part === 'string') {
				return part.split(/`([^`]+)`/).map((piece, index) => (index % 2 ? el('code', {}, piece) : piece));
			}
			if (!isObject(part)) return withLinks ? functionLink(data.functions[part]!) : functionName(data.functions[part]!);
			if ('code' in part) return codeWithTip(part.code, part.tip);
			return 'version' in part ? version(part.version) : placeLink(part.short, part, part.place);
		});
	}

	function codeWithTip(code: string, tip: string | undefined): HTMLElement {
		return tip ? el('code', { class: 'tip', tabindex: '0', 'data-tip': tip }, code) : el('code', {}, code);
	}

	function plainText(text: RichText): string {
		return text
			.map((part) => {
				if (typeof part === 'string') return part;
				if (isObject(part) && 'code' in part) return part.code;
				if (isObject(part)) return 'version' in part ? data.modes[part.version].name : part.place;
				return data.functions[part]!.name ?? data.functions[part]!.place;
			})
			.join('');
	}

	/** In the text of a tooltip, it stands for a line between two parts. */
	const TIP_RULE = '\n---\n';

	/** Shows the tooltip of the link under the mouse, or of the one that has the focus. */
	function installTooltips(): void {
		const tooltip = el('div', { class: 'tooltip', role: 'tooltip', id: 'tooltip', hidden: '' });
		document.body.append(tooltip);
		let owner: Element | undefined;
		const hide = (): void => {
			owner?.removeAttribute('aria-describedby');
			owner = undefined;
			tooltip.hidden = true;
		};
		const show = (event: Event): void => {
			const { target } = event;
			// So that the mouse can move onto it, to select the text.
			if (target instanceof Node && tooltip.contains(target)) return;
			const element = target instanceof Element ? target.closest('[data-tip]') : null;
			if (element === owner) return;
			hide();
			if (!element) return;
			owner = element;
			element.setAttribute('aria-describedby', 'tooltip');
			const parts = element.getAttribute('data-tip')!.split(TIP_RULE);
			tooltip.replaceChildren(...parts.flatMap((part, index) => (index === 0 ? [part] : [el('hr', {}), part])));
			tooltip.hidden = false;
			const [link] = element.getClientRects();
			if (!link) return;
			const { width, height } = tooltip.getBoundingClientRect();
			const viewport = document.documentElement;
			const top = link.bottom + height > viewport.clientHeight ? link.top - height : link.bottom;
			// It's a part of the page, so it scrolls with the link.
			tooltip.style.left = `${Math.max(4, Math.min(link.left, viewport.clientWidth - width - 4))}px`;
			tooltip.style.top = `${scrollY + Math.max(0, top)}px`;
		};
		document.addEventListener('mouseover', show);
		document.addEventListener('focusin', show);
		document.addEventListener('focusout', hide);
		document.addEventListener('scroll', () => {
			// The table of contents stays where it is.
			if (owner?.closest('nav')) hide();
		});
		document.addEventListener('keydown', ({ key }) => {
			if (key === 'Escape') hide();
		});
	}

	/** Like the call stack of a debugger: innermost first, with async boundaries, and with closed groups of library code. */
	function stack(steps: PathData): HTMLElement {
		const list = el('ol', { class: 'stack' });
		const isOwn = (step: PathData[0]): boolean => typeof step === 'number' && !data.functions[step]!.isLibrary;
		const ownCount = steps.filter(isOwn).length;
		let own = 0;
		/** Rows that a button shows. */
		let hidden: { row: HTMLElement; isLibrary: boolean }[] = [];
		const flush = (): void => {
			// A button takes as much space as one or two functions.
			list.append(...(hidden.length > 2 ? [moreButton(hidden)] : hidden.map(({ row }) => row)));
			hidden = [];
		};
		for (const [index, step] of steps.entries()) {
			const row = stackRow(step, index);
			if (isOwn(step)) own++;
			const isLibrary = typeof step === 'number' && !isOwn(step);
			const isOneOfMany = isOwn(step) && own > OWN_CALLS_IN_STACK && own <= ownCount - OUTERMOST_IN_STACK;
			if (index >= INNERMOST_IN_STACK && (isLibrary || isOneOfMany)) hidden.push({ row, isLibrary });
			else {
				flush();
				list.append(row);
			}
		}
		flush();
		return list;
	}

	function stackRow(step: PathData[0], index: number): HTMLElement {
		if (typeof step === 'string') return el('li', { class: 'cause' }, step);
		if (typeof step === 'object') {
			return 'async' in step
				? el('li', { class: 'async' }, el('span', {}, 'async: ', sentence(step.async)))
				: el('li', { class: 'muted' }, step.leftOut);
		}
		const fn = data.functions[step]!;
		return el(
			'li',
			{ class: 'call', ...(index === 0 && { 'aria-current': 'location' }) },
			functionLink(fn, 'anonymous'),
			!fn.isTopLevel && el('span', { class: 'file-name' }, fn.short.replace(/:\d+$/, '')),
		);
	}

	function moreButton(hidden: { row: HTMLElement; isLibrary: boolean }[]): HTMLElement {
		const noun = hidden.every(({ isLibrary }) => isLibrary) ? 'library call' : 'more call';
		const more = el('li', { class: 'more' });
		more.append(
			button(`Show ${count(hidden.length, noun)}`, () => {
				const [first] = hidden;
				more.replaceWith(...hidden.map(({ row }) => row));
				first!.row.tabIndex = -1;
				first!.row.focus();
			}),
		);
		return more;
	}

	// --- Findings

	/** Splits a text where two versions can differ. A number of times is one part, because half of it says nothing. */
	function words(text: RichText): RichText {
		return text.flatMap((part): RichText => {
			if (typeof part !== 'string') return [part];
			return [...(part.match(/\d[\d,]*(?: to \d[\d,]*)? times|\s+|[^\s]+/g) ?? [])];
		});
	}

	/** What each version does, with a mark around the part that differs, as in a diff of two lines. */
	function markedSides({ a, b, hasPlace }: FindingData): { a: Child[]; b: Child[] } {
		const [wordsA, wordsB] = [words(a), words(b)];
		const isSame = (x: RichText[0] | undefined, y: RichText[0] | undefined): boolean => x !== undefined && x === y;
		let start = 0;
		while (isSame(wordsA[start], wordsB[start])) start++;
		let end = 0;
		const shorter = Math.min(wordsA.length, wordsB.length);
		while (end < shorter - start && isSame(wordsA.at(-1 - end), wordsB.at(-1 - end))) end++;
		const mark = (parts: RichText, name: 'a' | 'b'): Child[] => {
			// Without a place, the function is only part of the other version.
			const show = (some: RichText): Child[] => sentence(some, hasPlace[name]);
			const different = parts.slice(start, parts.length - end);
			return [
				show(parts.slice(0, start)),
				different.length > 0 && el('strong', { class: `delta ${name}` }, show(different)),
				show(parts.slice(parts.length - end)),
			];
		};
		return { a: mark(wordsA, 'a'), b: mark(wordsB, 'b') };
	}

	/** One line of a diff. The names have the same width, so that the first difference is the first thing out of line. */
	function change(name: 'a' | 'b', ...content: Child[]): HTMLElement {
		return changeRow(name, name === 'a' ? '\u2212' : '+', content);
	}

	function changeRow(name: 'a' | 'b', sign: string | Element, content: Child[]): HTMLElement {
		const { a, b } = data.modes;
		const padding = ' '.repeat(Math.max(a.short.length, b.short.length) - data.modes[name].short.length + 2);
		return el(
			'div',
			{ class: `change ${name}` },
			el('span', { class: 'sign', 'aria-hidden': 'true' }, sign),
			el('span', {}, shortVersion(name), padding, content),
		);
	}

	/**
	 * A line of a diff between two versions that went different ways: the first one goes up and the second one down,
	 * like the lines of the timeline after the breaking point.
	 */
	function forkChange(name: 'a' | 'b', ...content: Child[]): HTMLElement {
		const namespace = 'http://www.w3.org/2000/svg';
		const sign = document.createElementNS(namespace, 'svg');
		sign.setAttribute('viewBox', '0 0 10 10');
		const line = document.createElementNS(namespace, 'path');
		line.setAttribute('d', name === 'a' ? 'M1,9 L9,1' : 'M1,1 L9,9');
		sign.append(line);
		return changeRow(name, sign, content);
	}

	function editorLinks(text: RichText): Child[] {
		return text.map((part) => {
			const editor = typeof part === 'number' && data.functions[part]!.editor;
			return editor && [' ', el('a', { class: 'muted', href: editor }, 'Open in editor')];
		});
	}

	interface Token {
		start: number;
		end: number;
		type: 'comment' | 'keyword' | 'string' | 'constant' | 'called';
	}

	/** What a line of code starts in, from the lines before it. */
	interface LineStart {
		isComment: boolean;
		isTemplate: boolean;
		/** The open braces in each `${` around the code. */
		braces: readonly number[];
	}

	const CODE_START: LineStart = { isComment: false, isTemplate: false, braces: [] };
	const KEYWORDS = new Set(
		(
			'as async await break case catch class const continue debugger default delete do else enum export extends false ' +
			'finally for from function get if implements import in instanceof interface let new null of private protected ' +
			'public readonly return satisfies set static super switch this throw true try typeof undefined var void while with yield'
		).split(' '),
	);
	const CONSTANTS = new Set(['true', 'false', 'null', 'undefined']);
	/** Names that are only keywords before another name, as in `get total()`, but not in `map.get(key)`. */
	const CONTEXTUAL = new Set(
		'as async from get implements interface of private protected public readonly satisfies set static'.split(' '),
	);
	/** What a line can have in a row. Everything else is one character. */
	const CODE_PARTS =
		/(?<comment>\/\/.*|\/\*)|(?<string>"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(?<number>\b\d[\w.]*)|(?<word>[\p{ID_Start}$_#][\p{ID_Continue}$]*)|(?<regex>\/(?:\\.|\[(?:\\.|[^\]\\])*\]|[^/\\[])+\/[a-z]*)|\s+|[^]/uy;

	/** Finds the parts of a line that have a color. It only has to be right for people, so it doesn't need a parser. */
	function tokensOf(text: string, start: LineStart): { tokens: Token[]; next: LineStart } {
		const tokens: Token[] = [];
		const braces = [...start.braces];
		let { isComment, isTemplate } = start;
		let position = 0;
		/** The last word or character of the code before this position. */
		let last = '';
		const add = (type: Token['type'], end: number): void => {
			tokens.push({ start: position, end, type });
			position = end;
		};
		while (position < text.length) {
			if (isComment) {
				const end = text.indexOf('*/', position);
				isComment = end === -1;
				add('comment', isComment ? text.length : end + 2);
				continue;
			}
			if (isTemplate) {
				const [content = ''] = /^(?:\\[^]|\$(?!\{)|[^`\\$])*/.exec(text.slice(position))!;
				const end = position + content.length;
				isTemplate = end >= text.length;
				if (text[end] === '$') {
					braces.push(0);
					add('string', end + 2);
				} else add('string', Math.min(end + 1, text.length));
				last = '`';
				continue;
			}
			CODE_PARTS.lastIndex = position;
			const match = CODE_PARTS.exec(text)!;
			const [part] = match;
			const { comment, string, number, word, regex } = match.groups!;
			const end = position + part.length;
			if (comment === '/*') {
				isComment = true;
				const close = text.indexOf('*/', end);
				if (close !== -1) isComment = false;
				add('comment', close === -1 ? text.length : close + 2);
				continue;
			}
			if (comment !== undefined) {
				add('comment', end);
				continue;
			}
			if (string !== undefined) add('string', end);
			else if (number !== undefined) add('constant', end);
			else if (word !== undefined) {
				const isName = last === '.' || (CONTEXTUAL.has(word) && !/^\s+[\p{ID_Start}$_#{[(*]/u.test(text.slice(end)));
				const rest = text.slice(end);
				const isKeyword = !isName && KEYWORDS.has(word) && (word === 'default' || !/^:(?!:)/.test(rest));
				if (isKeyword) add(CONSTANTS.has(word) ? 'constant' : 'keyword', end);
				else if (/^\s*(?:\?\.)?\(/.test(rest)) add('called', end);
				// Classes, and constants such as `MAX_SIZE`.
				else if (/^\p{Lu}/u.test(word)) add('constant', end);
			} else if (regex !== undefined) {
				// Otherwise it's a division.
				if (last === '' || /^(?:[(,=:[!&|?{};+*%~^>-]|return|typeof|case|in|of|=>)$/.test(last)) add('string', end);
				else {
					position++;
					last = '/';
					continue;
				}
			} else if (part === '`') {
				isTemplate = true;
				add('string', end);
			} else if (part === '{' && braces.length > 0) braces[braces.length - 1]!++;
			else if (part === '}' && braces.length > 0 && braces[braces.length - 1]!-- === 0) {
				braces.pop();
				isTemplate = true;
				add('string', end);
			}
			if (part.trim()) last = part;
			position = end;
		}
		return { tokens, next: { isComment, isTemplate, braces } };
	}

	const lineStarts = new Map<number, Map<number, LineStart>>();
	/** What each line of a file starts in. A snippet can start in the middle of a comment. */
	function lineStartsOf(file: number): Map<number, LineStart> {
		let starts = lineStarts.get(file);
		if (!starts) {
			lineStarts.set(file, (starts = new Map()));
			for (const { line, text } of data.files[file]!.parts) {
				let start = firstLineStart(text);
				for (const [offset, content] of text.split('\n').entries()) {
					starts.set(line + offset, start);
					// Nobody can read these, and they take a while.
					if (content.length <= LONGEST_COLORED_LINE) start = tokensOf(content, start).next;
				}
			}
		}
		return starts;
	}

	/** For code whose start isn't known: it ends a comment that it doesn't start. */
	function firstLineStart(text: string): LineStart {
		const end = text.indexOf('*/');
		const start = text.indexOf('/*');
		return { ...CODE_START, isComment: end !== -1 && (start === -1 || end < start) };
	}

	/** The colors of the lines of a snippet. */
	function colorsOf(lines: { line: number; text: string }[], file: number | undefined): Map<number, Token[]> {
		const known = file === undefined ? undefined : lineStartsOf(file);
		let start = firstLineStart(lines.map(({ text }) => text).join('\n'));
		return new Map(
			lines.map(({ line, text }) => {
				const { tokens, next } = tokensOf(text, known?.get(line) ?? start);
				start = next;
				return [line, tokens];
			}),
		);
	}

	/** A part of a line of code, with its colors. */
	function colored(text: string, tokens: Token[], from = 0, until = text.length): Child[] {
		const parts: Child[] = [];
		let position = from;
		for (const { start, end, type } of tokens) {
			if (end <= position || start >= until) continue;
			const tokenStart = Math.max(start, position);
			const tokenEnd = Math.min(end, until);
			parts.push(text.slice(position, tokenStart), el('span', { class: type }, text.slice(tokenStart, tokenEnd)));
			position = tokenEnd;
		}
		return [...parts, text.slice(position, until)];
	}

	/** The source code, and below the line in question what each version does there. */
	function findingDiff(finding: FindingData): HTMLElement {
		const { source, scope, after, hasPlace } = finding;
		const marked = markedSides(finding);
		const changes = el(
			'div',
			{ class: 'changes' },
			change('a', marked.a, hasPlace.a && editorLinks(finding.a)),
			change('b', marked.b, hasPlace.b && editorLinks(finding.b)),
		);
		const colors = colorsOf(
			(source?.lines ?? []).map(({ line, parts }) => ({ line, text: parts.join('') })),
			source?.place.embedded?.file,
		);
		const lines = (source?.lines ?? []).map(({ line, parts }) =>
			el(
				'span',
				{ class: parts.length > 1 ? 'line marked' : 'line' },
				el('span', { class: 'number' }, String(line)),
				el(
					'code',
					{},
					parts.map((part, index) => {
						if (index % 2) return el('mark', {}, part);
						const from = parts.slice(0, index).join('').length;
						return colored(parts.join(''), colors.get(line)!, from, from + part.length);
					}),
				),
			),
		);
		const last = (source?.lines ?? []).findLastIndex(({ parts }) => parts.length > 1);
		return el(
			'figure',
			{ class: 'diff' },
			el(
				'figcaption',
				{},
				el(
					'span',
					{},
					sentence(capitalized(scope), true),
					after !== undefined && [', after both versions called ', sentence([after], true)],
				),
				source &&
					el(
						'span',
						{ class: 'origin' },
						placeLink(source.place.short, source.place, source.place.place),
						' in ',
						shortVersion(source.side),
						source.editor && [' ', el('a', { href: source.editor }, 'Open in editor')],
					),
			),
			el('div', { class: 'source' }, lines.slice(0, last + 1), changes, lines.slice(last + 1)),
			changedNote(finding),
		);
	}

	function changedNote({ changed }: FindingData): Child {
		if (!changed) return undefined;
		return el(
			'p',
			{ class: 'muted' },
			"The code of this function isn't the same in ",
			version(changed.side),
			': ',
			sentence([changed.fn], true),
		);
	}

	/** What `--explain` found. */
	function valueDiffs(values: ValueData[], about: string): Child[] {
		const list = (texts: string[], more: number | undefined, sharedWith: 'a' | 'b' | undefined): Child[] => {
			const note = sharedWith && [el('span', { class: 'muted' }, 'also in '), shortVersion(sharedWith)];
			if (texts.length === 1) return [el('code', {}, texts[0]!), note && [' ', note]];
			const items = texts.map((text) => el('li', {}, el('code', {}, text)));
			return [
				'several values',
				note && [', ', note],
				':',
				el('ul', {}, items, !!more && el('li', { class: 'muted' }, `${more} more`)),
			];
		};
		return [
			el('h5', {}, 'Values that differ'),
			el('p', { class: 'muted' }, about),
			values.map(({ expression, at, in: caller, a, b, moreValues, shared, steps, hasMoreSteps, startsHere }, index) => {
				const fn = data.functions[at]!;
				const isFirstOfFunction = caller !== values[index - 1]?.in;
				const diff = el(
					'div',
					{ class: 'changes' },
					change('a', list(a, moreValues?.a, shared === 'a' ? 'b' : undefined)),
					change('b', list(b, moreValues?.b, shared === 'b' ? 'a' : undefined)),
				);
				const value = el(
					'div',
					{ class: 'value' },
					el(
						'p',
						{},
						placeLink(el('code', {}, expression), fn, fn.place, fn.url),
						startsHere && [
							' ',
							el('strong', { class: 'tag' }, 'starts here'),
							' ',
							el('span', { class: 'muted' }, 'What it is computed from is the same.'),
						],
					),
					steps ? stepTable(steps) : diff,
					hasMoreSteps && el('p', { class: 'muted' }, 'There can be more steps that differ.'),
				);
				return [isFirstOfFunction && el('p', { class: 'function' }, 'Inside ', sentence([caller], true), ':'), value];
			}),
		];
	}

	/** The steps of a loop in which an expression differs. */
	function stepTable(steps: NonNullable<ValueData['steps']>): HTMLElement {
		const name = (from: number, to: number): string => (from === to ? `Step ${from}` : `Steps ${from} to ${to}`);
		const cell = (side: 'a' | 'b', value: string | undefined): HTMLElement =>
			el(
				'td',
				{ class: side },
				value === undefined ? el('span', { class: 'muted' }, 'not reached') : el('code', {}, value),
			);
		let next = 1;
		const rows = steps.flatMap(({ from, to, a, b }) => {
			const row = el('tr', {}, el('th', { scope: 'row' }, name(from, to)), cell('a', a), cell('b', b));
			const equal =
				from > next &&
				el(
					'tr',
					{ class: 'equal' },
					el('th', { scope: 'row' }, name(next, from - 1)),
					el('td', { colspan: '2' }, 'the same in both'),
				);
			next = to + 1;
			return [equal, row];
		});
		return el(
			'table',
			{ class: 'steps' },
			el(
				'thead',
				{},
				el(
					'tr',
					{},
					el('th', { scope: 'col' }, 'Loop'),
					el('th', { scope: 'col' }, shortVersion('a')),
					el('th', { scope: 'col' }, shortVersion('b')),
				),
			),
			el('tbody', {}, rows),
		);
	}

	/** Whether all steppers show the values next to the code. */
	let hasInlineValues = false;
	/** How much code a stepper shows before and after the current line. */
	const LINES_AROUND = 5;
	const LONGEST_COLORED_LINE = 5000;

	/** Goes back and forth in time through what both versions did, with the variables of each function on the stack. */
	function stepper(finding: FindingData, replay: ReplayData): HTMLElement {
		const { rows, after, frames, functions, expressions, values } = replay;
		type Side = 'a' | 'b';
		/** The breaking point. What comes later is only about the version that the user follows. */
		const start = rows.length - 1;
		const isShared = after.a !== undefined && after.b !== undefined;
		/** If only one version gets here, nobody knows where the other one took another way. */
		const pointName = isShared ? 'Breaking point' : 'Difference';
		const thePoint = `the ${pointName.toLowerCase()}`;
		// The broken version is the more interesting one.
		let followed: Side = after.b ? 'b' : 'a';
		const last = (): number => start + after[followed]!.length;
		type State = { locals: Map<string, number>; outside: Map<string, number>; results: Map<string, number> };
		let now = start;
		/** The frame that the user looks at, if it's not the one that runs. */
		let chosen: number | undefined;

		const stepAt = (time: number, side: Side = followed): ReplayStepData | undefined =>
			time <= start ? rows[time]?.[side] : after[side]?.[time - start - 1];
		const stackOf = (frame: number): number[] => {
			const list: number[] = [];
			for (let next: number | undefined = frame; next !== undefined; next = frames[next]!.parent) list.push(next);
			return list;
		};
		/** The same call in the other version. After the breaking point, it's at another time. */
		const otherOf = (frame: number): number | undefined => (now > start ? undefined : frames[frame]!.other);
		const nameOf = (frame: number): Child => functionLink(data.functions[functions[frames[frame]!.fn]!.fn]!);

		/** What is known about a call of a function at this time. */
		function stateOf(frame: number): State {
			const { side, constants, before } = frames[frame]!;
			const state: State = { locals: new Map(), outside: new Map(), results: new Map() };
			for (const { name, value } of constants) state.locals.set(name, value);
			const note = (index: number, value: number): void => {
				const { kind, text, assigns } = expressions[index]!;
				const group = kind === 'result' ? state.results : kind === 'local' ? state.locals : state.outside;
				// The latest result comes last.
				if (kind === 'result') group.delete(text);
				group.set(text, value);
				if (assigns) (assigns.kind === 'local' ? state.locals : state.outside).set(assigns.name, value);
			};
			for (const { expression, value } of before) note(expression, value);
			for (let time = 0; time <= now; time++) {
				const step = stepAt(time, side);
				if (step?.frame === frame && step.value !== undefined) note(step.expression!, step.value);
			}
			return state;
		}

		/** Where a function is at this time. */
		function expressionOf(frame: number): number | undefined {
			const { side, before } = frames[frame]!;
			for (let time = now; time >= 0; time--) {
				const step = stepAt(time, side);
				if (step?.frame === frame && step.expression !== undefined) return step.expression;
			}
			return before.at(-1)?.expression;
		}

		function valueText(index: number): Child {
			const { text, tip, fn } = values[index]!;
			if (fn === undefined) return codeWithTip(text, tip);
			return [el('code', {}, 'ƒ '), functionLink(data.functions[fn]!, 'without a name')];
		}

		function plainValue(index: number): string {
			const { text, fn } = values[index]!;
			return fn === undefined ? text : `ƒ ${data.functions[fn]!.name ?? data.functions[fn]!.short}`;
		}

		function valueView(index: number): Child {
			const { properties } = values[index]!;
			if (!properties?.length) return valueText(index);
			return el(
				'details',
				{ class: 'object' },
				el('summary', {}, valueText(index)),
				el(
					'dl',
					{},
					properties.map(([name, value]) => [el('dt', {}, el('code', {}, name)), el('dd', {}, el('code', {}, value))]),
				),
			);
		}

		const isSame = (x: number, y: number): boolean => {
			const [first, second] = [values[x]!, values[y]!];
			return first.fn === undefined && second.fn === undefined ? first.text === second.text : first.fn === second.fn;
		};

		function what(): Child[] {
			const step = stepAt(now)!;
			const row = now <= start && isShared ? rows[now]! : undefined;
			const prefix = !row && [shortVersion(followed), ' '];
			if (step.calls !== undefined) return [prefix, 'calls ', functionLink(data.functions[step.calls]!, 'a function')];
			if (step.scheduled !== undefined) return [prefix, `adds a ${step.scheduled}`];
			if (step.value === undefined) return [prefix, 'runs a callback or an event'];
			const { text, assigns } = expressions[step.expression!]!;
			const subject = [assigns && [el('code', {}, assigns.name), ' = '], el('code', {}, text)];
			if (!row?.isDifferent) return [prefix, subject, ' is ', valueText(step.value)];
			const [a, b] = [row.a!.value!, row.b!.value!];
			return [
				subject,
				' is:',
				el('div', { class: 'changes' }, forkChange('a', valueText(a)), forkChange('b', valueText(b))),
			];
		}

		/** A name in the code, with what is known about it at this time. */
		interface KnownName {
			column: number;
			text: string;
			label: string;
			a?: number | undefined;
			b?: number | undefined;
			/** Only one version makes this call, so there is nothing to compare. */
			isAlone: boolean;
		}

		/** The names in the code of a function that have a value now, by line. */
		function knownNames(frame: number): Map<number, KnownName[]> {
			const { side, fn } = frames[frame]!;
			const other = otherOf(frame);
			const states: Partial<Record<Side, State>> = {
				[side]: stateOf(frame),
				...(other !== undefined && { [side === 'a' ? 'b' : 'a']: stateOf(other) }),
			};
			const lines = new Map<number, KnownName[]>();
			const add = (token: { text: string; line: number; column: number }, label: string, isResult: boolean): void => {
				const read = (state: State | undefined): number | undefined =>
					isResult ? state?.results.get(label) : (state?.locals.get(label) ?? state?.outside.get(label));
				const known = { a: read(states.a), b: read(states.b) };
				if (known.a === undefined && known.b === undefined) return;
				const names = lines.get(token.line) ?? [];
				lines.set(token.line, names);
				if (names.some((known) => known.column === token.column && known.label === label)) return;
				names.push({ column: token.column, text: token.text, label, isAlone: other === undefined, ...known });
			};
			for (const token of functions[fn]!.bindings) add(token, token.text, false);
			for (const { fn: owner, token, text, kind } of expressions) {
				if (owner === fn && token) add(token, text, kind === 'result');
			}
			return lines;
		}

		const isKnownSame = ({ a, b, isAlone }: KnownName): boolean =>
			isAlone || (a !== undefined && b !== undefined && isSame(a, b));
		/** If only one version read it, nobody knows. */
		const isKnownDifferent = ({ a, b, isAlone }: KnownName): boolean =>
			!isAlone && a !== undefined && b !== undefined && !isSame(a, b);

		function tipOf(known: KnownName): string {
			const withProperties = (index: number): string =>
				[plainValue(index), ...(values[index]!.properties ?? []).map(([name, value]) => `    ${name}: ${value}`)].join(
					'\n',
				);
			const { a, b, label } = known;
			if (isKnownSame(known)) return `${label} = ${withProperties((a ?? b)!)}`;
			const width = Math.max(data.modes.a.short.length, data.modes.b.short.length) + 1;
			// Like the lines of the timeline after the breaking point. Without both values, they may still be the same.
			const isFork = a !== undefined && b !== undefined;
			const line = (side: Side, value: number | undefined): string => {
				const mark = isFork ? (side === 'a' ? '╱ ' : '╲ ') : '';
				const text = value === undefined ? 'not known here' : withProperties(value);
				return `${mark}${`${data.modes[side].short}:`.padEnd(width)} ${text}`;
			};
			return `${label} =${TIP_RULE}${line('a', a)}\n${line('b', b)}`;
		}

		/** One line of code, with a mark around a part of it, and with the names that have a value. */
		function codeLine(text: string, tokens: Token[], names: KnownName[], from = 0, until = 0): Child[] {
			const parts: { start: number; end: number; tip?: string; isDifferent?: boolean }[] = [];
			for (const [column, all] of Map.groupBy(names, ({ column }) => column)) {
				const start = column - 1;
				const end = start + all[0]!.text.length;
				// Characters that nobody can see are longer in the report.
				if (text.slice(start, end) !== all[0]!.text) continue;
				parts.push({ start, end, tip: all.map(tipOf).join('\n\n'), isDifferent: all.some(isKnownDifferent) });
			}
			const cuts = [0, from, until, text.length, ...parts.flatMap(({ start, end }) => [start, end])];
			const edges = [...new Set(cuts)].sort((x, y) => x - y);
			const pieces = edges.slice(0, -1).map((start, index) => {
				const end = edges[index + 1]!;
				const piece = text.slice(start, end);
				const part = parts.find((part) => part.start <= start && end <= part.end);
				const isMarked = from <= start && end <= until;
				// The mark has a color that no other one goes with.
				const content = isMarked ? piece : colored(text, tokens, start, end);
				const node = part?.tip
					? el('span', { class: part.isDifferent ? 'known different' : 'known', 'data-tip': part.tip }, content)
					: content;
				return { node, isMarked };
			});
			const marked = pieces.filter(({ isMarked }) => isMarked);
			const first = pieces.findIndex(({ isMarked }) => isMarked);
			if (first === -1) return pieces.map(({ node }) => node);
			return [
				pieces.slice(0, first).map(({ node }) => node),
				el(
					'mark',
					{},
					marked.map(({ node }) => node),
				),
				pieces.slice(first + marked.length).map(({ node }) => node),
			];
		}

		/** The values of a line, after its code, like in the debugger of a browser. */
		function inlineValues(names: KnownName[]): Child {
			// That a name stands for a function says nothing new, unless it's another one in the other version.
			const isPlainFunction = (known: KnownName): boolean =>
				isKnownSame(known) && /^(?:ƒ |\[native\] )/.test(plainValue((known.a ?? known.b)!));
			const shown = [...new Map(names.map((name) => [name.label, name])).values()].filter(
				(known) => !isPlainFunction(known),
			);
			if (shown.length === 0) return undefined;
			const short = (index: number | undefined): string => {
				const text = index === undefined ? '?' : plainValue(index);
				return text.length > 40 ? `${text.slice(0, 39)}…` : text;
			};
			return el(
				'span',
				{ class: 'inline-values' },
				shown.map((known) =>
					el(
						'span',
						{ 'data-tip': tipOf(known) },
						`${known.label} = `,
						isKnownSame(known)
							? short(known.a ?? known.b)
							: [
									el('span', { class: 'delta a' }, short(known.a)),
									' ',
									el('span', { class: 'delta b' }, short(known.b)),
								],
					),
				),
			);
		}

		/** The line of the difference that the finding is about, if it comes after this code in the same file. */
		function effectLine(fn: number, last: number): number {
			const { source } = finding;
			const line = source?.lines.find(({ parts }) => parts.length > 1)?.line ?? 0;
			const fileOf = ({ place }: { place: string }): string => place.replace(/:\d+:\d+$/, '');
			const isSameFile = source && fileOf(source.place) === fileOf(data.functions[functions[fn]!.fn]!);
			return isSameFile && last < line && line <= last + LINES_AROUND ? line : last;
		}

		/** What happens at the marked code, and at the breaking point also what that leads to. */
		function notes(frame: number): { step?: HTMLElement; effect?: HTMLElement } {
			if (frame !== stepAt(now)!.frame) return {};
			const isCause = now === start && rows[now]!.isDifferent;
			const { kind, tooLate } = finding;
			const cause = el('strong', { class: 'role' }, 'Cause');
			let step: HTMLElement | undefined = el('div', { class: 'note' }, isCause && cause, what());
			if (now !== start) return { step };
			// Both do the same here. What comes later is what differs.
			if (kind === 'not-fired' && !isCause)
				step = tooLate && el('div', { class: 'note' }, cause, sentence(capitalized(tooLate)));
			const { a, b } = markedSides(finding);
			const effect = el(
				'div',
				{ class: 'note effect' },
				el('strong', { class: 'role' }, 'Effect'),
				el('div', { class: 'changes' }, forkChange('a', a), forkChange('b', b)),
			);
			return { ...(step && { step }), effect };
		}

		function snippet(frame: number): Child {
			const { step, effect } = notes(frame);
			const index = expressionOf(frame);
			if (index === undefined) {
				return el('div', { class: 'source' }, el('p', { class: 'gap' }, 'The source code is not known.'), step, effect);
			}
			const { fn, start: from, end, excerpt } = expressions[index]!;
			const row = (number: number, isMarked: boolean, ...code: Child[]): HTMLElement =>
				el(
					'span',
					{ class: isMarked ? 'line marked' : 'line' },
					el('span', { class: 'number' }, String(number)),
					el('code', {}, code),
				);
			if (excerpt) {
				const line = excerpt.join('');
				const [before, text] = excerpt;
				const code = codeLine(line, tokensOf(line, CODE_START).tokens, [], before.length, before.length + text.length);
				return el('div', { class: 'source' }, row(from.line, true, code), step, effect);
			}
			const { lines } = functions[fn]!;
			const known = knownNames(frame);
			// A call can have a whole function as its argument.
			const last = Math.min(end.line, from.line + 2);
			const effectAt = effectLine(fn, last);
			const shown = Array.from(
				{ length: last - from.line + 2 * LINES_AROUND + 1 },
				(_, i) => from.line - LINES_AROUND + i,
			);
			const colors = colorsOf(
				shown.flatMap((line) => (lines[line] === undefined ? [] : [{ line, text: lines[line] }])),
				data.functions[functions[fn]!.fn]!.embedded?.file,
			);
			const result: Child[] = [];
			for (const line of shown) {
				const text = lines[line];
				if (text === undefined) continue;
				const names = known.get(line) ?? [];
				const isMarked = from.line <= line && line <= last;
				const first = line === from.line ? from.column - 1 : (/\S/.exec(text)?.index ?? 0);
				const until = line === end.line ? end.column - 1 : text.length;
				const tokens = colors.get(line)!;
				const code = isMarked ? codeLine(text, tokens, names, first, until) : codeLine(text, tokens, names);
				result.push(row(line, isMarked, code, hasInlineValues && inlineValues(names)));
				if (line === last) result.push(step);
				if (line === effectAt) result.push(effect);
			}
			return el('div', { class: 'source' }, result);
		}

		function variables(frame: number): Child[] {
			const { side } = frames[frame]!;
			const other = otherOf(frame);
			const own = stateOf(frame);
			const others = other === undefined ? undefined : stateOf(other);
			const [a, b] = side === 'a' ? [own, others] : [others, own];
			const group = (title: string, key: keyof State, limit = Infinity): Child => {
				const names = [...new Set([...(a?.[key].keys() ?? []), ...(b?.[key].keys() ?? [])])];
				if (key === 'results') names.reverse();
				const lines = names.map((name) => {
					const [valueA, valueB] = [a?.[key].get(name), b?.[key].get(name)];
					const label = el('th', { scope: 'row' }, el('code', {}, name));
					const single = valueA ?? valueB;
					if (!others || (valueA !== undefined && valueB !== undefined && isSame(valueA, valueB))) {
						return el(
							'tr',
							{},
							label,
							el('td', { colspan: '2', ...(others && { class: 'same' }) }, valueView(single!)),
						);
					}
					const cell = (name: Side, value: number | undefined): HTMLElement =>
						el(
							'td',
							{ class: name },
							value === undefined ? el('span', { class: 'muted' }, 'not known here') : valueView(value),
						);
					const isDifferent = valueA !== undefined && valueB !== undefined;
					return el('tr', isDifferent ? { class: 'different' } : {}, label, cell('a', valueA), cell('b', valueB));
				});
				if (lines.length === 0) return undefined;
				const body = el('tbody', {}, lines.slice(0, limit));
				const rest = lines.slice(limit);
				if (rest.length > 0) {
					const more = button(`Show ${rest.length} more`, () => {
						more.closest('tr')!.remove();
						body.append(...rest);
					});
					body.append(el('tr', {}, el('td', { colspan: '3' }, more)));
				}
				const heading = el('tr', {}, el('th', { scope: 'col', colspan: '3' }, title));
				return [el('thead', {}, heading), body];
			};
			const groups = [
				group('Parameters and local variables', 'locals'),
				group('Variables from outside', 'outside'),
				group('Properties and results, the latest first', 'results', 6),
			].filter(Boolean);
			if (groups.length === 0) return [el('p', { class: 'muted' }, 'It has not read anything yet.')];
			return [
				el(
					'table',
					{},
					el(
						'thead',
						{ class: 'versions' },
						el(
							'tr',
							{},
							el('td', {}),
							others
								? [el('th', { scope: 'col' }, shortVersion('a')), el('th', { scope: 'col' }, shortVersion('b'))]
								: el('th', { scope: 'col', colspan: '2' }, shortVersion(side)),
						),
					),
					groups,
				),
			];
		}

		/** Whether a function gets to another line with this step. */
		function isNewLine(time: number): boolean {
			const { frame, expression } = stepAt(time)!;
			const current = expression === undefined ? undefined : expressions[expression]!;
			// Without lines to show, such as in minified code, every step counts.
			if (!current || current.excerpt) return true;
			for (let before = time - 1; before >= 0; before--) {
				const step = stepAt(before);
				if (step?.frame !== frame || step.expression === undefined) continue;
				return expressions[step.expression]!.start.line !== current.start.line;
			}
			return true;
		}
		/**
		 * Another line of this function, or its caller, like in a debugger. It leaves out the functions that this one calls,
		 * but it stops at the breaking point, even inside of them.
		 */
		function over(direction: 1 | -1): number {
			const from = stepAt(now)!.frame;
			const around = stackOf(from);
			let latest = now;
			for (let time = now + direction; time >= 0 && time <= last(); time += direction) {
				if (time === start) return start;
				const { frame } = stepAt(time)!;
				if (frame === from) {
					if (isNewLine(time)) return time;
					latest = time;
				} else if (around.includes(frame) || stackOf(frame).at(-1) !== around.at(-1)) return time;
			}
			return latest;
		}
		/** Where values already differed, although both versions went on the same way. */
		const earlier = rows.slice(0, start).flatMap(({ isDifferent }, row) => (isDifferent ? [row] : []));
		/** The closest of these places, or the breaking point. */
		function skip(direction: 1 | -1): number {
			const places = [...earlier, start];
			return (direction === 1 ? places.find((row) => row > now) : places.findLast((row) => row < now)) ?? now;
		}
		function go(time: number): void {
			now = Math.max(0, Math.min(last(), time));
			chosen = undefined;
			update();
		}
		/** From the breaking point on, the steps are those of this version. */
		function follow(side: Side): void {
			followed = side;
			go(now);
		}
		const controls = {
			backOver: button('◀◀ Back over', () => go(over(-1))),
			back: button('◀ Back', () => go(now - 1)),
			home: button(pointName, () => go(start)),
			next: button('Step ▶', () => go(now + 1)),
			nextOver: button('Step over ▶▶', () => go(over(1))),
			skipBack: button('', () => go(skip(-1))),
			skipNext: button('', () => go(skip(1))),
		};
		const pipe = (): HTMLElement => el('span', { class: 'pipe' });
		controls.skipBack.append(el('span', { 'aria-hidden': 'true' }, '◀ ', pipe()));
		controls.skipNext.append(el('span', { 'aria-hidden': 'true' }, pipe(), ' ▶'));
		controls.skipBack.setAttribute('aria-label', 'Previous value that differs');
		controls.skipNext.setAttribute('aria-label', 'Next value that differs');
		controls.home.replaceChildren(el('span', { class: 'dot', 'aria-hidden': 'true' }));
		controls.home.setAttribute('aria-label', `Go to ${thePoint}`);
		controls.home.dataset.tip = `Go to ${thePoint}`;
		const slider = el('input', { type: 'range', min: '0', 'aria-label': 'Position in the recording' });
		slider.addEventListener('input', () => go(Number(slider.value)));

		/** Where the breaking point is on the timeline, in percent. The two parts have their own scales. */
		const fork = 62;
		const branches: Side[] = isShared ? ['a', 'b'] : [followed];
		const heightOf = (side: Side): number => (!isShared ? 50 : side === 'a' ? 22 : 78);
		const svg = (name: string, attributes: Record<string, string>, ...children: Element[]): Element => {
			const element = document.createElementNS('http://www.w3.org/2000/svg', name);
			for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
			element.append(...children);
			return element;
		};
		const lines = branches.map((side) => {
			const height = heightOf(side);
			const bend = fork + 6;
			const path = `M${fork},50 C${fork + 3},50 ${fork + 3},${height} ${bend},${height} L100,${height}`;
			return svg('path', { d: path, class: `branch ${side}` });
		});
		/** The values at this place, if they differ. */
		function differenceAt(row: number): string {
			const { a, b, isDifferent } = rows[row]!;
			if (!isDifferent || a?.value === undefined || b?.value === undefined) return '';
			const { text, assigns } = expressions[a.expression!]!;
			return `${TIP_RULE}${tipOf({ label: assigns?.name ?? text, text, column: 0, a: a.value, b: b.value, isAlone: false })}`;
		}
		/** For the arrow keys. The outline is only for people who got there with the keyboard. */
		const focusSlider = (): void => {
			const options: FocusOptions & { focusVisible: boolean } = { preventScroll: true, focusVisible: false };
			slider.focus(options);
		};
		const pipes = earlier.map((row) => {
			const tip = `A value that differs, but both versions still do the same${differenceAt(row)}`;
			const mark = el('span', { class: 'earlier', 'data-tip': tip }, pipe());
			mark.style.left = `${fork * (row / start)}%`;
			// The mouse is less exact than the steps.
			mark.addEventListener('pointerdown', (event) => {
				event.preventDefault();
				event.stopPropagation();
				focusSlider();
				go(row);
			});
			return mark;
		});
		const thumb = el('span', { class: 'thumb' });
		const pointTip = isShared
			? `${pointName}: from here on, the versions do different things${differenceAt(start)}`
			: `${pointName}: only "${data.modes[followed].short}" gets here in this recording`;
		const marks = [el('span', { class: 'fork-label' }, pointName), el('span', { class: 'dot', 'data-tip': pointTip })];
		// The policy of the page doesn't allow style attributes.
		for (const mark of marks) mark.style.left = `${fork}%`;
		const track = el(
			'div',
			{ class: 'track' },
			svg(
				'svg',
				{ viewBox: '0 0 100 100', preserveAspectRatio: 'none', 'aria-hidden': 'true' },
				svg('path', { d: `M0,50 L${fork},50`, class: isShared ? 'trunk' : `branch ${followed}` }),
				...lines,
			),
			...pipes,
			...marks,
			thumb,
			slider,
		);
		/** Goes to the place under the mouse. After the breaking point, the closer line is the version to follow. */
		const goTo = ({ clientX, clientY }: PointerEvent): void => {
			const { left, top, width, height } = track.getBoundingClientRect();
			const x = Math.max(0, Math.min(100, ((clientX - left) / width) * 100));
			if (x < fork - 1) go(Math.round((x / fork) * start));
			else if (x <= fork + 1) go(start);
			else {
				if (isShared) followed = clientY < top + height / 2 ? 'a' : 'b';
				go(start + Math.max(1, Math.round(((x - fork) / (100 - fork)) * after[followed]!.length)));
			}
		};
		track.addEventListener('pointerdown', (event) => {
			event.preventDefault();
			track.setPointerCapture(event.pointerId);
			focusSlider();
			goTo(event);
		});
		track.addEventListener('pointermove', (event) => {
			if (track.hasPointerCapture(event.pointerId)) goTo(event);
		});
		const picks = branches.map((side) => {
			const pick = button('', () => follow(side));
			pick.className = side;
			pick.append(shortVersion(side));
			return pick;
		});
		/** The same fork as on the timeline, between the breaking point and the two versions. */
		const forkLines = branches.map((side) =>
			svg('path', {
				d: `M0,50 C50,50 50,${side === 'a' ? 25 : 75} 100,${side === 'a' ? 25 : 75}`,
				class: `branch ${side}`,
			}),
		);
		const toggle = el(
			'div',
			{ class: 'picks', role: 'group', 'aria-label': 'Timeline to follow' },
			svg('svg', { viewBox: '0 0 100 100', preserveAspectRatio: 'none', 'aria-hidden': 'true' }, ...forkLines),
			el('div', {}, picks),
		);
		// They are only for the mouse, because the toggle does the same.
		const ends = branches.map((side) => {
			const end = shortVersion(side);
			end.addEventListener('click', () => follow(side));
			return end;
		});

		const inline = el('input', { type: 'checkbox' });
		inline.addEventListener('change', () => {
			hasInlineValues = inline.checked;
			update();
		});
		const title = el('div', { class: 'name' });
		const file = el('div', { class: 'name' });
		const code = el('div', {});
		const frameList = el('ol', {});
		const variableList = el('div', { class: 'variables' });

		/** Long lines can take more space than there is, above all on a phone. */
		function showMarkedLine(): void {
			const [source, marked] = [code.firstElementChild, code.querySelector('.marked')];
			if (!source || !marked) return;
			const top = marked.getBoundingClientRect().top - source.getBoundingClientRect().top;
			if (source.scrollHeight > source.clientHeight) source.scrollTop += top - source.clientHeight / 4;
		}

		function update(): void {
			const running = stepAt(now)!.frame;
			const shown = chosen ?? running;
			slider.max = String(last());
			slider.value = String(now);
			const isAfter = now > start;
			const x = isAfter
				? fork + ((now - start) / after[followed]!.length) * (100 - fork)
				: fork * (start === 0 ? 1 : now / start);
			// The line bends right after the breaking point.
			const bent = Math.min(1, Math.max(0, (x - fork) / 6));
			const y = 50 + (heightOf(followed) - 50) * bent * bent * (3 - 2 * bent);
			thumb.style.left = `${x}%`;
			thumb.style.top = `${y}%`;
			for (const [index, side] of branches.entries()) {
				const isFollowed = side === followed;
				for (const { classList } of [lines[index]!, forkLines[index]!]) {
					classList.toggle('followed', isFollowed);
				}
				picks[index]!.setAttribute('aria-pressed', String(isFollowed));
			}
			const distance = now - start;
			slider.setAttribute(
				'aria-valuetext',
				distance === 0
					? `At ${thePoint}`
					: `${count(Math.abs(distance), 'step')} ${isAfter ? 'after' : 'before'} ${thePoint}${isAfter && isShared ? `, in ${data.modes[followed].short}` : ''}`,
			);
			for (const [name, isPossible] of [
				['backOver', over(-1) !== now],
				['back', now > 0],
				['home', distance !== 0],
				['next', now < last()],
				['nextOver', over(1) !== now],
				['skipBack', skip(-1) !== now],
				['skipNext', skip(1) !== now],
			] as const) {
				controls[name].setAttribute('aria-disabled', String(!isPossible));
			}
			const overTip = 'without going into the functions that this line calls';
			controls.backOver.dataset.tip =
				over(-1) === now && now > 0
					? 'The recording starts inside of a function that this line calls'
					: `To the previous line, ${overTip}\nShift + left arrow key`;
			controls.nextOver.dataset.tip =
				over(1) === now && now < last()
					? 'The recording ends inside of a function that this line calls'
					: `To the next line, ${overTip}\nShift + right arrow key`;
			title.replaceChildren();
			const { place, short, editor } = data.functions[functions[frames[shown]!.fn]!.fn]!;
			const isWaiting = shown !== running;
			append(title, [
				isWaiting ? 'Waiting in ' : distance === 0 ? [el('strong', {}, pointName), ' in '] : 'In ',
				nameOf(shown),
			]);
			file.replaceChildren();
			append(file, [
				el('span', { class: 'file-name', 'data-tip': place }, short.replace(/:\d+:\d+$/, '')),
				editor && [' ', el('a', { class: 'muted', href: editor }, 'Open in editor')],
			]);
			inline.checked = hasInlineValues;
			code.replaceChildren();
			append(code, [snippet(shown)]);
			showMarkedLine();
			const stack = stackOf(running);
			frameList.replaceChildren(
				...stack.flatMap((frame) => {
					const { fn } = functions[frames[frame]!.fn]!;
					const { name, short, isTopLevel } = data.functions[fn]!;
					const choose = button('', () => {
						chosen = frame;
						update();
						frameList.querySelector<HTMLElement>('[aria-current]')?.focus();
					});
					choose.append(
						isTopLevel ? el('span', {}, 'the script') : el('code', {}, name ?? 'anonymous'),
						el('span', { class: 'file-name' }, short.replace(/:\d+$/, '')),
					);
					if (frame === shown) choose.setAttribute('aria-current', 'true');
					const { skipped, parent } = frames[frame]!;
					const gap = parent !== undefined && skipped > 0;
					return [
						el('li', {}, choose),
						...(gap ? [el('li', { class: 'muted' }, `(${count(skipped, 'call')} without values)`)] : []),
					];
				}),
			);
			variableList.replaceChildren();
			append(variableList, variables(shown));
		}

		controls.back.dataset.tip = 'Left arrow key';
		controls.next.dataset.tip = 'Right arrow key';
		controls.skipBack.dataset.tip = `To the previous yellow line${after[followed]!.length > 0 ? ` or ${thePoint}` : ''}`;
		controls.skipNext.dataset.tip = `To the next yellow line or ${thePoint}`;
		const { backOver, back, home, next, nextOver, skipBack, skipNext } = controls;
		const canSkip = earlier.length > 0;
		const root = el(
			'div',
			{ class: 'stepper', role: 'group', tabindex: '-1', 'aria-label': 'Step through the code' },
			el(
				'div',
				{ class: 'code' },
				el('div', { class: 'function' }, title, file, el('label', {}, inline, ' Show values in the code')),
				code,
			),
			el(
				'div',
				{ class: 'controls' },
				canSkip && skipBack,
				backOver,
				back,
				isShared ? el('div', { class: 'fork' }, home, toggle) : home,
				next,
				nextOver,
				canSkip && skipNext,
			),
			el('div', { class: 'timeline' }, track, isShared && el('div', { class: 'ends' }, ends)),
			!isShared && el('p', { class: 'muted only' }, 'Only ', version(followed), ' gets here in this recording.'),
			el(
				'div',
				{ class: 'panes' },
				el('section', { class: 'frames' }, el('h6', {}, 'Call stack'), frameList),
				el('section', {}, el('h6', {}, 'Variables in this function'), variableList),
			),
		);
		root.addEventListener('keydown', (event) => {
			if (event.target === slider || event.target === inline || event.altKey || event.ctrlKey || event.metaKey) return;
			const direction = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : undefined;
			if (!direction) return;
			event.preventDefault();
			const time = event.shiftKey ? over(direction) : now + direction;
			go(time);
			// The button of a frame is a new one now.
			if (!root.contains(document.activeElement)) root.focus({ preventScroll: true });
		});
		update();
		// It has no size before it's in the page.
		requestAnimationFrame(showMarkedLine);
		return root;
	}

	function testDraft(test: string[]): HTMLElement {
		return el(
			'details',
			{ class: 'more-about' },
			el('summary', {}, 'Start of a test for testharness.js'),
			el('p', { class: 'muted' }, 'It can need more of the page.'),
			el('pre', { class: 'test' }, test.join('\n')),
		);
	}

	function issueButton(issue: string): HTMLElement {
		const status = el('span', { role: 'status', class: 'muted' });
		const showText = (): void => {
			const text = el('textarea', { readonly: '', rows: '12', 'aria-label': 'Bug report in Markdown' });
			text.value = issue;
			container.append(text);
			text.select();
			status.textContent = "The browser doesn't allow it. Copy the text below.";
		};
		const copy = button('Copy as an issue', () => {
			container.querySelector('textarea')?.remove();
			// Browsers only have a clipboard for pages that they trust.
			const clipboard = navigator.clipboard as Clipboard | undefined;
			if (!clipboard) {
				showText();
				return;
			}
			clipboard.writeText(issue).then(() => {
				status.textContent =
					'Copied as Markdown. Read it before you publish it: it has code and URLs of the application.';
			}, showText);
		});
		const container = el('div', { class: 'issue' }, copy, ' ', status);
		return container;
	}

	function findingBody(finding: FindingData): Child[] {
		const { contexts, loop, counts } = finding;
		const notes: Child[] = [
			contexts > 1 && ` The same difference shows up in ${contexts} places.`,
			loop !== undefined && ` It's in ${loop}.`,
			counts !== undefined && [' In total: ', sentence(counts), '.'],
		].filter(Boolean);
		const steps = finding.pathLength;
		return [
			finding.replay ? [stepper(finding, finding.replay), changedNote(finding)] : findingDiff(finding),
			finding.reason && el('p', {}, sentence(capitalized(finding.reason), true), '.'),
			finding.error !== undefined && el('p', {}, 'The error is ', el('code', {}, finding.error)),
			finding.leadsTo &&
				el(
					'p',
					{},
					'It probably leads to an error, ',
					el('a', { href: `#finding-${finding.leadsTo.finding + 1}` }, `#${finding.leadsTo.finding + 1}`),
					': ',
					el('code', {}, finding.leadsTo.error),
				),
			finding.tooLate !== undefined && !finding.replay && el('p', {}, sentence(capitalized(finding.tooLate)), '.'),
			finding.doubt && el('p', {}, 'This is likely not a bug: ', sentence(finding.doubt.reason), '.'),
			!finding.replay && finding.values && valueDiffs(finding.values, finding.aboutValues ?? ''),
			el('h5', {}, 'What to do next'),
			el('p', {}, sentence(finding.next, true)),
			finding.consequenceOf !== undefined &&
				el('p', {}, el('a', { href: `#finding-${finding.consequenceOf + 1}` }, `Go to #${finding.consequenceOf + 1}`)),
			finding.issue !== undefined && issueButton(finding.issue),
			finding.test && testDraft(finding.test),
			el(
				'details',
				{ class: 'more-about', ...(steps <= LONGEST_OPEN_STACK && !finding.replay && { open: '' }) },
				el('summary', {}, `${finding.replay ? 'Whole call stack' : 'Call stack'} (${count(steps, 'step')})`),
				finding.path.some((step) => typeof step === 'object' && 'async' in step) &&
					el(
						'p',
						{ class: 'muted' },
						"Below an async line is the code that led to the call above it. It wasn't on the stack anymore.",
					),
				stack(finding.path),
				notes.length > 0 && el('p', { class: 'muted' }, notes),
			),
		];
	}

	/** The title of a finding. How often each version does something is easy to miss in it, so that has the color. */
	function findingTitle({ kind, title }: FindingData): Child[] {
		if (kind !== 'count') return sentence(capitalized(title));
		let last: 'a' | 'b' = 'a';
		return capitalized(title).map((part) => {
			if (isObject(part) && 'version' in part) last = part.version;
			if (typeof part !== 'string') return sentence([part]);
			return words([part]).map((word) => {
				const isNumber = typeof word === 'string' && /^(?:\d.* times|once,?|never,?)$/.test(word);
				return isNumber ? el('strong', { class: `delta ${last}` }, word) : sentence([word]);
			});
		});
	}

	/** A difference as a card, which has a clear start and end. */
	function findingItem(finding: FindingData, index: number): HTMLElement {
		const { contexts, loop, doubt, consequenceOf } = finding;
		const tags = [
			contexts > 1 && [`${contexts} places`],
			loop !== undefined && ['runs several times'],
			doubt &&
				doubt.label.map((part) =>
					isObject(part) && 'version' in part ? shortVersion(part.version) : sentence([part]),
				),
			consequenceOf !== undefined && [`side effect of #${consequenceOf + 1}`],
		].filter((tag) => tag !== false && tag !== undefined);
		const details = el(
			'details',
			{ class: 'finding', id: `finding-${index + 1}` },
			el(
				'summary',
				{},
				el('span', { class: 'index' }, `#${index + 1}`),
				el(
					'span',
					{ class: 'heading' },
					el('h4', {}, findingTitle(finding)),
					tags.map((tag) => [' ', el('span', { class: 'tag' }, tag)]),
				),
			),
		);
		// Only open findings have content, so that thousands of them stay fast.
		const fill = (): void => {
			if (details.open && details.childElementCount === 1) {
				details.append(el('div', { class: 'body' }, findingBody(finding)));
			}
		};
		details.addEventListener('toggle', fill);
		if (index === 0) {
			details.open = true;
			fill();
		}
		return details;
	}

	type Group = 'bugs' | 'expected' | 'effects';

	function groupOf({ doubt, consequenceOf }: FindingData): Group {
		if (consequenceOf !== undefined) return 'effects';
		return doubt ? 'expected' : 'bugs';
	}

	const groups: Record<Group, { title: string; about: Child }> = {
		bugs: {
			title: data.verdict === 'diverged' ? 'Likely bugs' : 'Not confirmed',
			about:
				data.verdict === 'diverged'
					? "Nothing suggests that these are expected. Your app's own code comes first, in the order in which it ran, so start with #1."
					: "There isn't enough evidence yet that these are real.",
		},
		expected: {
			title: 'Likely not bugs',
			about: [
				'There is another explanation for these: only ',
				version('b'),
				' loads the code, or it only happens when the user is very fast. Each one says which.',
			],
		},
		effects: {
			title: 'Likely side effects',
			about: 'Another difference probably caused these, so they can disappear when that one is fixed.',
		},
	};

	function findingList(): HTMLElement {
		const order = Object.keys(groups) as Group[];
		const all = data.findings
			.map((finding, index) => ({ finding, index }))
			.sort((x, y) => order.indexOf(groupOf(x.finding)) - order.indexOf(groupOf(y.finding)));
		const kinds = Object.keys(data.kindLabels) as FindingData['kind'][];
		const numberOf = (kind: string): number => all.filter(({ finding }) => finding.kind === kind).length;

		const kind = el(
			'select',
			{ id: 'filter-kind' },
			el('option', { value: '' }, `All (${all.length})`),
			kinds
				.filter((value) => numberOf(value) > 0)
				.map((value) => el('option', { value }, `${plainText(data.kindLabels[value])} (${numberOf(value)})`)),
		);
		const text = el('input', { id: 'filter-text', type: 'search', autocomplete: 'off', spellcheck: 'false' });
		const checkbox = (id: string): HTMLInputElement => el('input', { id, type: 'checkbox' });
		const hideResults = checkbox('filter-results');
		const hideLoops = checkbox('filter-loops');
		const status = el('p', { role: 'status', class: 'muted' });
		const list = el('div', { class: 'findings' });

		const searchText = ({ finding }: { finding: FindingData }): string =>
			[
				...finding.title,
				...finding.path.flatMap((step) => {
					if (typeof step !== 'object') return [step];
					return 'async' in step ? step.async : [];
				}),
			]
				.map((part) =>
					typeof part === 'number' ? `${data.functions[part]!.name} ${data.functions[part]!.place}` : plainText([part]),
				)
				.join(' ')
				.toLowerCase();

		function update(): void {
			const query = text.value.trim().toLowerCase();
			const matches = all.filter(
				(item) =>
					(!kind.value || item.finding.kind === kind.value) &&
					!(hideResults.checked && item.finding.consequenceOf !== undefined) &&
					!(hideLoops.checked && item.finding.loop !== undefined) &&
					(!query || searchText(item).includes(query)),
			);
			status.textContent =
				matches.length === all.length ? `Showing all ${all.length}.` : `Showing ${matches.length} of ${all.length}.`;
			list.replaceChildren();
			showMore(list, matches, 0);
		}

		function showMore(parent: HTMLElement, items: typeof all, start: number): void {
			const next = start + FINDINGS_AT_ONCE;
			for (let position = start; position < Math.min(next, items.length); position++) {
				const { finding, index } = items[position]!;
				const group = groupOf(finding);
				const previous = items[position - 1];
				if (!previous || groupOf(previous.finding) !== group) {
					const { title, about } = groups[group];
					const number = items.filter((item) => groupOf(item.finding) === group).length;
					parent.append(
						el(
							'div',
							{ class: 'group', id: `group-${group}` },
							el('h3', {}, `${title} (${number})`),
							el('p', { class: 'muted' }, about),
						),
					);
				}
				parent.append(findingItem(finding, index));
			}
			if (next >= items.length) return;
			const more = button(`Show ${Math.min(FINDINGS_AT_ONCE, items.length - next)} more`, () => {
				more.remove();
				const last = parent.lastElementChild;
				showMore(parent, items, next);
				const added = [...parent.children].slice([...parent.children].indexOf(last!) + 1);
				added
					.find((element) => element instanceof HTMLDetailsElement)
					?.querySelector('summary')
					?.focus();
			});
			parent.append(more);
		}

		const form = el(
			'form',
			{ class: 'filters', 'aria-label': 'Filter the differences' },
			el('div', {}, el('label', { for: 'filter-kind' }, 'Show'), kind),
			el('div', {}, el('label', { for: 'filter-text' }, 'Function or file'), text),
			all.some(({ finding }) => finding.consequenceOf !== undefined) &&
				el('label', { class: 'check' }, hideResults, 'Hide likely side effects'),
			all.some(({ finding }) => finding.loop !== undefined) &&
				el('label', { class: 'check' }, hideLoops, 'Hide code that runs several times'),
		);
		form.addEventListener('submit', (event) => event.preventDefault());
		form.addEventListener('input', update);
		showFinding = (index) => {
			if (!document.getElementById(`finding-${index + 1}`)) {
				form.reset();
				update();
				while (!document.getElementById(`finding-${index + 1}`) && list.lastElementChild instanceof HTMLButtonElement) {
					list.lastElementChild.click();
				}
			}
			const item = document.getElementById(`finding-${index + 1}`);
			if (item instanceof HTMLDetailsElement) {
				item.open = true;
				item.querySelector('summary')?.focus({ preventScroll: true });
			}
			item?.scrollIntoView();
		};
		update();
		return el('div', {}, all.length > 3 && form, status, list);
	}

	let showFinding: (index: number) => void = () => {};

	// --- Execution trees

	function executionTree(tree: TreeData, name: 'a' | 'b'): HTMLElement {
		const { depths, steps } = tree;
		const repeats = new Map(tree.repeats);
		const different = new Set(tree.different);

		// Where the calls inside of each line end, and which line each one is in.
		const ends = Array.from(depths, () => depths.length);
		const parents = Array.from(depths, () => -1);
		const open: number[] = [];
		depths.forEach((depth, row) => {
			while (open.length > 0 && depths[open.at(-1)!]! >= depth) ends[open.pop()!] = row;
			parents[row] = open.at(-1) ?? -1;
			open.push(row);
		});

		const childrenOf = (parent: number): number[] => {
			const children: number[] = [];
			const end = parent < 0 ? depths.length : ends[parent]!;
			for (let row = parent + 1; row < end; row = ends[row]!) children.push(row);
			return children;
		};

		const callers: number[] = [];
		for (let row = tree.different[0] ?? -1; row >= 0; row = parents[row]!) callers.unshift(row);
		const callerSet = new Set(callers);

		function rows(parent: number, only?: number): HTMLElement {
			const list = el('ul', {});
			const children = only === undefined ? childrenOf(parent) : [only];
			const focus = children.findIndex((row) => callerSet.has(row));
			const first = Math.max(0, focus - TREE_ROWS_AT_ONCE / 5);
			addRows(list, children, first, first + TREE_ROWS_AT_ONCE);
			if (first > 0) addButton(list, children, 0, first, 'before');
			return list;
		}

		function addRows(list: HTMLElement, children: number[], start: number, end: number): void {
			list.append(...children.slice(start, end).map(rowItem));
			if (end < children.length) addButton(list, children, end, children.length, 'after');
		}

		function addButton(
			list: HTMLElement,
			children: number[],
			start: number,
			end: number,
			where: 'before' | 'after',
		): void {
			const item = el('li', { class: 'more' });
			const size = Math.min(TREE_ROWS_AT_ONCE, end - start);
			item.append(
				button(`Show ${size} of ${count(end - start, 'more call')} ${where === 'before' ? 'above' : 'below'}`, () => {
					const isBefore = where === 'before';
					const shown = isBefore ? children.slice(end - size, end) : children.slice(start, start + size);
					const items = shown.map(rowItem);
					item.replaceWith(...items);
					if (isBefore && start < end - size) addButton(list, children, start, end - size, 'before');
					if (!isBefore && start + size < end) addButton(list, children, start + size, end, 'after');
					const target = isBefore ? items.at(-1)! : items[0]!;
					target.tabIndex = -1;
					target.focus();
				}),
			);
			if (where === 'before') list.prepend(item);
			else list.append(item);
		}

		function rowItem(row: number): HTMLElement {
			const step = steps[row]!;
			const times = repeats.get(row);
			const isDifferent = different.has(row);
			const line = el(
				'span',
				{ class: isDifferent ? 'row different' : 'row' },
				sentence([step], true),
				times !== undefined && ` ${times.toLocaleString('en-US')} times`,
				isDifferent && [' ', el('strong', { class: 'tag' }, 'the versions differ here')],
			);
			const item = el('li', { class: typeof step === 'string' ? 'cause' : 'call' }, line);
			const hasCalls = ends[row]! > row + 1;
			if (hasCalls) {
				const label = plainText([step]);
				const toggle = el('button', { type: 'button', class: 'toggle', 'aria-label': `Calls in ${label}` });
				let calls: HTMLElement | undefined;
				const setOpen = (isOpen: boolean): void => {
					toggle.setAttribute('aria-expanded', String(isOpen));
					if (isOpen && !calls) item.append((calls = rows(row)));
					if (calls) calls.hidden = !isOpen;
				};
				toggle.addEventListener('click', () => setOpen(toggle.getAttribute('aria-expanded') !== 'true'));
				item.prepend(toggle);
				setOpen(callerSet.has(row) && !isDifferent);
			}
			return item;
		}

		const container = el('div', { class: 'tree' });
		/** Shows the tree from one of the callers down. Deep trees would otherwise be far too wide. */
		function showFrom(position: number): void {
			const caller = callers[position];
			if (position <= 0 || caller === undefined) {
				container.replaceChildren(rows(-1));
				return;
			}
			const size = Math.min(MORE_CALLERS_IN_TREE, position);
			container.replaceChildren(
				button(`Show ${size} of ${count(position, 'more caller')}`, () => showFrom(position - size)),
				rows(-1, caller),
			);
		}
		showFrom(callers.length - CALLERS_IN_TREE);
		return el(
			'section',
			{ class: `side ${name}`, 'aria-label': `Calls in ${data.modes[name].name}` },
			el('h4', {}, version(name)),
			tree.isCutAtStart && el('p', { class: 'muted' }, 'Calls long before the difference are left out.'),
			container,
			tree.isCutAtEnd && el('p', { class: 'muted' }, 'Calls long after the difference are left out.'),
		);
	}

	// --- Source files

	const fileElements: HTMLDetailsElement[] = [];

	function sourceFile(index: number): HTMLDetailsElement {
		const { name, isComplete } = data.files[index]!;
		const details = el(
			'details',
			{ class: 'file' },
			el('summary', {}, el('h3', {}, name)),
			!isComplete && el('p', { class: 'muted' }, 'This file is large, so the report only has the parts it mentions.'),
		);
		details.addEventListener('toggle', () => {
			if (details.open) showSource(index);
		});
		fileElements[index] = details;
		return details;
	}

	function showSource(index: number): void {
		const details = fileElements[index]!;
		if (details.querySelector('.source')) return;
		const source = el('div', { class: 'source' });
		data.files[index]!.parts.forEach(({ line: firstLine, column, text }, part) => {
			if (part > 0) source.append(el('p', { class: 'gap' }, 'Part of the file is left out here.'));
			text.split('\n').forEach((content, offset) => {
				const line = firstLine + offset;
				const row = el(
					'span',
					{ class: 'line', 'data-line': String(line), 'data-column': String(offset === 0 ? column : 1) },
					el('span', { class: 'number' }, String(line)),
					el('code', {}, content),
				);
				source.append(row);
			});
		});
		details.append(source);
	}

	/** Opens a source file, and marks and shows a position in it. */
	function showPosition(file: number, line: number, column: number): void {
		const details = fileElements[file];
		if (!details) return;
		details.open = true;
		showSource(file);

		const previous = document.querySelector('.file .line.marked');
		if (previous) {
			previous.classList.remove('marked');
			const code = previous.querySelector('code')!;
			// Removes the elements in it.
			code.replaceChildren(code.textContent);
		}
		const candidates = [...details.querySelectorAll<HTMLElement>(`[data-line="${line}"]`)];
		const row = candidates.findLast((candidate) => Number(candidate.dataset.column) <= column) ?? candidates[0];
		if (!row) return;

		const code = row.querySelector('code')!;
		const text = code.textContent;
		const start = Math.max(0, column - Number(row.dataset.column));
		const word = /^[#\p{ID_Continue}$]+|^[^]/u.exec(text.slice(start))?.[0] ?? '';
		const mark = el('mark', { tabindex: '-1' }, word);
		code.replaceChildren(text.slice(0, start), mark, text.slice(start + word.length));
		row.classList.add('marked');
		mark.focus({ preventScroll: true });
		mark.scrollIntoView({ block: 'center' });
	}

	function followHash(): void {
		const source = /^#source-(\d+)-(\d+)-(\d+)$/.exec(location.hash);
		if (source) showPosition(Number(source[1]), Number(source[2]), Number(source[3]));
		const finding = /^#finding-(\d+)$/.exec(location.hash);
		if (finding) showFinding(Number(finding[1]) - 1);
	}

	// --- The table of contents

	/** Next to the report, or above it if there's no room. It marks what is on the screen. */
	function installContents(): void {
		const FINDINGS_IN_GROUP = 12;
		const entry = (id: string, ...label: Child[]): HTMLAnchorElement => el('a', { href: `#${id}` }, label);
		const findings = data.findings.map((finding, index) => ({ finding, index }));
		const groupItems = (Object.keys(groups) as Group[]).flatMap((group) => {
			const inGroup = findings.filter(({ finding }) => groupOf(finding) === group);
			if (inGroup.length === 0) return [];
			const left = inGroup.length - FINDINGS_IN_GROUP;
			return el(
				'li',
				{},
				entry(`group-${group}`, groups[group].title),
				el(
					'ol',
					{},
					inGroup.slice(0, FINDINGS_IN_GROUP).map(({ finding, index }) => {
						const link = entry(
							`finding-${index + 1}`,
							el('span', { class: 'index' }, `#${index + 1}`),
							' ',
							finding.subject,
						);
						link.dataset.tip = plainText(capitalized(finding.title));
						return el('li', {}, link);
					}),
					left > 0 && el('li', { class: 'muted' }, `and ${left.toLocaleString('en-US')} more`),
				),
			);
		});
		const current = el('span', { class: 'current' });
		const list = el(
			'ul',
			{ id: 'contents' },
			el('li', {}, entry('summary', 'Summary')),
			sections.map(({ id, title }) => (id === 'differences' ? groupItems : el('li', {}, entry(id, title)))),
		);
		const toggle = button('Contents', () => setOpen(toggle.getAttribute('aria-expanded') !== 'true'));
		const setOpen = (isOpen: boolean): void => toggle.setAttribute('aria-expanded', String(isOpen));
		toggle.setAttribute('aria-controls', 'contents');
		setOpen(false);
		const nav = el('nav', { 'aria-label': 'Contents' }, el('div', { class: 'bar' }, toggle, current), list);
		document.querySelector('main')!.before(nav);

		const links = [...list.querySelectorAll('a')];
		let marked: HTMLElement | undefined;
		const update = (): void => {
			isWaiting = false;
			// A link leads to a place a bit below the top of the screen, or below the bar.
			const line = toggle.parentElement!.offsetHeight + 24;
			const isAtEnd = scrollY > 0 && scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
			const shown = links.filter((link) => {
				const target = document.getElementById(link.hash.slice(1));
				return target && target.getBoundingClientRect().top <= (isAtEnd ? innerHeight : line);
			});
			const link = shown.at(-1) ?? links[0]!;
			if (link === marked) return;
			marked?.removeAttribute('aria-current');
			marked = link;
			link.setAttribute('aria-current', 'location');
			current.textContent = link.textContent;
			// Only the list scrolls. `scrollIntoView()` could move the page.
			const [box, own] = [list.getBoundingClientRect(), link.getBoundingClientRect()];
			if (own.top < box.top) list.scrollTop -= box.top - own.top;
			else if (own.bottom > box.bottom) list.scrollTop += own.bottom - box.bottom;
		};
		let isWaiting = false;
		const updateSoon = (): void => {
			if (isWaiting) return;
			isWaiting = true;
			requestAnimationFrame(update);
		};
		list.addEventListener('click', ({ target }) => {
			if (target instanceof Element && target.closest('a')) setOpen(false);
		});
		// Safari doesn't focus a button after a click, so the key can go to the page.
		document.addEventListener('keydown', ({ key }) => {
			if (key !== 'Escape' || toggle.getAttribute('aria-expanded') !== 'true') return;
			setOpen(false);
			toggle.focus();
		});
		addEventListener('scroll', updateSoon, { passive: true });
		addEventListener('resize', updateSoon);
		// Differences open and close.
		new ResizeObserver(updateSoon).observe(document.querySelector('main')!);
		update();
	}

	// --- The page

	const sections: { id: string; title: string; element: HTMLElement }[] = [];

	function section(id: string, title: string, ...children: Child[]): void {
		const heading = el('h2', { id: `${id}-heading` }, title);
		sections.push({ id, title, element: el('section', { id, 'aria-labelledby': `${id}-heading` }, heading, children) });
	}

	function linkList(links: LinkData[]): HTMLElement {
		return el(
			'ul',
			{},
			links.map((item) => el('li', {}, link(item))),
		);
	}

	function modeSummary(name: 'a' | 'b'): HTMLElement {
		const { name: longName, label, url, browser, recordings, calls, functions } = data.modes[name];
		// Then the label is only the address.
		const isDefault = longName === name.toUpperCase();
		return el(
			'div',
			{ class: `side ${name}` },
			el('h2', {}, fullName(name), isDefault && ` ${label}`),
			el('p', {}, link(url)),
			el(
				'p',
				{ class: 'muted' },
				`${count(recordings, 'recording')}, ${count(calls, 'call')}, ${count(functions, 'function')}`,
				browser && `, ${browser}`,
			),
		);
	}

	if (data.findings.length > 0) section('differences', `Differences (${data.findings.length})`, findingList());
	if (data.trees) {
		const trees = data.trees;
		const details = el('details', {}, el('summary', {}, 'Show the calls of both versions'));
		details.addEventListener('toggle', () => {
			if (details.open && details.childElementCount === 1) {
				details.append(el('div', { class: 'sides' }, executionTree(trees.a, 'a'), executionTree(trees.b, 'b')));
			}
		});
		section(
			'calls',
			data.findings.length > 0 ? 'Calls around #1' : 'Calls',
			el('p', { class: 'muted' }, 'Everything that ran, in order. A call is inside of the function that made it.'),
			details,
		);
	}
	if (data.reorderings.length > 0) {
		section(
			'order',
			`Different order (${data.reorderings.length})`,
			el(
				'p',
				{ class: 'muted' },
				'The same code ran in both versions, but at another time or called from another place.',
			),
			data.reorderings.map(({ kind, description, a, b }) =>
				el(
					'details',
					{},
					el('summary', {}, el('h3', {}, description)),
					kind === 'scripts' && el('p', { class: 'muted' }, 'In the order in which they ran:'),
					el(
						'div',
						{ class: 'sides' },
						(['a', 'b'] as const).map((name) =>
							el('div', { class: `side ${name}` }, el('h4', {}, version(name)), stack(name === 'a' ? a : b)),
						),
					),
				),
			),
		);
	}
	if (data.repeats.length > 0) {
		section(
			'repeats',
			`Different number of repeats (${data.repeats.length})`,
			el(
				'p',
				{ class: 'muted' },
				"Both versions make these calls, but one of them more often in every recording. This doesn't make the versions different, because timers and requests can be faster or slower.",
			),
			el(
				'ul',
				{},
				data.repeats.map((text) => el('li', {}, sentence(capitalized(text), true))),
			),
		);
	}
	if (data.noise.length > 0) {
		section(
			'ignored',
			`Ignored (${data.noise.length})`,
			el(
				'p',
				{ class: 'muted' },
				'Recordings of the same version also differ there or in other repeated code, for example because a response took longer. So these differences can be noise.',
			),
			el(
				'details',
				{},
				el('summary', {}, 'Show the ignored differences'),
				data.noise.map((item) =>
					el('div', { class: 'ignored' }, el('p', {}, count(item.count, 'time')), stack(item.path)),
				),
			),
		);
	}
	const { unmatched } = data;
	const oneSided = [
		unmatched.a.length > 0 && [el('h3', {}, 'Scripts that only ', version('a'), ' loaded'), linkList(unmatched.a)],
		unmatched.b.length > 0 && [el('h3', {}, 'Scripts that only ', version('b'), ' loaded'), linkList(unmatched.b)],
		unmatched.functionsOnlyInA + unmatched.functionsOnlyInB > 0 &&
			el(
				'p',
				{},
				`${count(unmatched.functionsOnlyInA, 'function')} of `,
				version('a'),
				` and ${unmatched.functionsOnlyInB} of `,
				version('b'),
				' have no counterpart in the other version.',
			),
		data.transparent.length > 0 && [
			el('h3', {}, 'Scripts that were left out on request, completely or in part'),
			linkList(data.transparent),
		],
	].filter((item) => item !== false);
	if (oneSided.length > 0) section('unmatched', "Code that wasn't compared", oneSided);

	// The headline has the first reason already.
	const notesInHeader = data.verdict === 'inconclusive' ? data.notes.slice(1) : [];
	const notes = [
		...(data.verdict === 'inconclusive' ? [] : data.notes).map((note) => el('li', {}, note)),
		...(['a', 'b'] as const).flatMap((name) =>
			data.modes[name].warnings.map((warning) => el('li', {}, version(name), ' ', warning)),
		),
	];
	if (notes.length > 0) section('notes', 'Notes', el('ul', {}, notes));
	if (data.files.length > 0) {
		section(
			'files',
			'Source files',
			data.files.map((_, index) => sourceFile(index)),
		);
	}

	const REPORT_NAME = 'Callamity execution comparison report';
	const verdicts = { equivalent: 'No difference', diverged: 'Different', inconclusive: 'No clear answer' };
	document.title = (data.title ? `${data.title}: ` : '') + plainText(data.headline);
	const about = [
		data.recordedAt !== undefined &&
			new Date(data.recordedAt).toLocaleString('en-US', { dateStyle: 'long', timeStyle: 'short' }),
		data.version,
	].filter(Boolean);
	document
		.querySelector('header')!
		.append(
			el(
				'div',
				{},
				el('h1', {}, data.title ?? REPORT_NAME),
				data.title !== undefined && el('p', { class: 'kind' }, REPORT_NAME),
				el('p', { class: 'muted' }, about.join(' \u00B7 ')),
			),
			el('div', { class: 'sides' }, modeSummary('a'), modeSummary('b')),
		);
	const summary = el(
		'section',
		{ id: 'summary', 'aria-labelledby': 'summary-heading' },
		el(
			'h2',
			{ id: 'summary-heading' },
			'Summary ',
			el('span', { class: `verdict ${data.verdict}` }, verdicts[data.verdict]),
		),
		el('p', { class: 'headline' }, sentence(data.headline)),
		notesInHeader.map((note) => el('p', {}, note)),
		el('p', {}, sentence(data.details)),
	);
	document.querySelector('main')!.append(summary, ...sections.map(({ element }) => element));
	if (sections.length > 1) installContents();

	installTooltips();
	addEventListener('hashchange', followHash);
	// Following the same link twice doesn't change the hash, but it should still show the place.
	document.addEventListener('click', (event) => {
		const target = event.target instanceof Element ? event.target.closest('a') : null;
		if (target?.getAttribute('href') === location.hash) followHash();
	});
	followHash();
}
