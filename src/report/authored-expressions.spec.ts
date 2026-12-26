import { describe, expect, it } from 'vitest';
import { parseWithMeriyah } from '../instrument/parse-meriyah.ts';
import { AuthoredExpressions, type SyntaxNode } from './authored-expressions.ts';
import { RecordedSources } from './source-maps.ts';
import { APP_JS, APP_URL, functionRef, SHOP, WIDGET_URL } from './test-fixtures.ts';

describe('AuthoredExpressions', () => {
	const sources = new RecordedSources([SHOP]);
	const authored = new AuthoredExpressions(
		sources,
		(script) => parseWithMeriyah(sources.served(script)!.content, 'module') as SyntaxNode,
	);
	const textOf = (code: string, url = APP_URL, source = APP_JS): string | undefined => {
		const start = source.indexOf(code);
		return authored.textOf(functionRef(SHOP, url).location, start, start + code.length);
	};

	it.each([
		['e.length', 'queue.length'],
		['e.length===1', 'queue.length === 1'],
		['await t.json()', 'await response.json()'],
		['e+t.price*t.quantity', 'sum + item.price * item.quantity'],
	])('finds the code that became %s', (served, text) => {
		expect(textOf(served)).toBe(text);
	});

	it('knows nothing about code without a source map, or about what is no expression', () => {
		const widget = SHOP.readSource(SHOP.scripts.find(({ url }) => url === WIDGET_URL)!.hash)!;
		expect(textOf('window.widget', WIDGET_URL, widget)).toBeUndefined();
		expect(textOf('.length')).toBeUndefined();
	});
});
