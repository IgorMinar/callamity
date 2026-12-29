/** The style of the HTML report. */
export const STYLE = `
:root {
	color-scheme: light dark;
	--text: light-dark(#1b1e21, #e7e9ec);
	--muted: light-dark(#565e66, #a5adb6);
	--background: light-dark(#ffffff, #15171a);
	--panel: light-dark(#f5f6f8, #1e2125);
	--line: light-dark(#d6dade, #383e45);
	--link: light-dark(#0b57a8, #8fc4ff);
	/* The first version is the original one, and the second one is the version that can have a problem. */
	--a: light-dark(#0b57a8, #8fc4ff);
	--b: light-dark(#a03c00, #ffb27d);
	--a-line: light-dark(#e8f2fd, #18273a);
	--b-line: light-dark(#fdf0e6, #2f2119);
	--a-delta: light-dark(#bcdcfb, #1c4c7d);
	--b-delta: light-dark(#fbd0ae, #74380f);
	--good: light-dark(#17672f, #7fdc9c);
	--bad: light-dark(#ab1f16, #ff9f97);
	--unsure: light-dark(#775000, #f2c766);
	--marked-line: light-dark(#fff6d1, #35300f);
	--mark: light-dark(#ffd84d, #ffd84d);
	--keyword: light-dark(#7d1fb8, #cf9bff);
	--string: light-dark(#13692f, #8fdc9f);
	--constant: light-dark(#00676b, #5cd3cd);
	--function: light-dark(#9c1f78, #f3a3da);
}
* {
	box-sizing: border-box;
}
body {
	max-width: 66rem;
	margin: 0 auto;
	padding: 0 1rem 6rem;
	color: var(--text);
	background: var(--background);
	font: 1rem/1.55 system-ui, sans-serif;
	overflow-wrap: anywhere;
}
header {
	display: grid;
	grid-template-columns: auto minmax(0, 1fr);
	column-gap: 1.1rem;
	padding: 1.5rem 0 1.25rem;
	border-bottom: 1px solid var(--line);
}
header p {
	margin: 0;
}
header .kind {
	font-size: 1.15rem;
	font-weight: 600;
}
header .sides {
	grid-column: 1 / -1;
	margin: 1.25rem 0 0;
}
.logo {
	width: 5rem;
	height: 5rem;
}
.logo .a {
	fill: var(--b);
}
.logo .b {
	fill: var(--a);
}
h1 {
	margin: 0 0 0.15rem;
	font-size: 2.1rem;
	line-height: 1.3;
}
h2 {
	margin: 0 0 0.75rem;
	font-size: 1.5rem;
	line-height: 1.3;
}
h3 {
	margin: 1.5rem 0 0.4rem;
	font-size: 1.2rem;
	line-height: 1.35;
}
h4 {
	margin: 1.25rem 0 0.4rem;
	font-size: 1rem;
}
h5 {
	margin: 1.75rem 0 0.4rem;
	font-size: 1rem;
}
p {
	margin: 0.4rem 0;
}
a {
	color: var(--link);
}
code {
	font: 0.9em/1.5 ui-monospace, Menlo, Consolas, monospace;
}
:focus-visible {
	outline: 2px solid var(--link);
	outline-offset: 2px;
}
button,
select,
input {
	font: inherit;
	color: inherit;
}
button,
select,
input[type='search'] {
	min-height: 2.25rem;
	padding: 0.25rem 0.7rem;
	border: 1px solid var(--muted);
	border-radius: 0.4rem;
	background: var(--background);
}
button {
	cursor: pointer;
}
#static {
	padding-top: 1.25rem;
}
#static h1 {
	margin: 0;
}
#static pre {
	margin-top: 1.25rem;
	font-size: 0.8rem;
	white-space: pre-wrap;
	overflow-wrap: anywhere;
}
main > section {
	margin-top: 2rem;
}
main > section + section {
	margin-top: 4rem;
	padding-top: 2rem;
	border-top: 1px solid var(--line);
}
[id] {
	scroll-margin-top: 1rem;
}
.muted,
.anonymous {
	color: var(--muted);
}
.muted {
	font-size: 0.9rem;
}
a.place {
	color: inherit;
	text-decoration: underline dotted;
	text-underline-offset: 0.2em;
}
a.place:hover {
	color: var(--link);
	text-decoration-style: solid;
}
.tooltip {
	position: absolute;
	z-index: 2;
	max-width: calc(100vw - 0.5rem);
	padding: 0.3rem 0.6rem;
	border-radius: 0.3rem;
	color: var(--background);
	background: var(--text);
	font: 0.8rem/1.5 ui-monospace, Menlo, Consolas, monospace;
	white-space: pre-wrap;
}
.tooltip hr {
	margin: 0.25rem 0;
	border: 0;
	border-top: 1px solid;
	opacity: 0.6;
}
.headline {
	margin-bottom: 0.6rem;
	font-size: 1.15rem;
	font-weight: 600;
}
.verdict {
	margin-left: 0.4rem;
	padding: 0.15rem 0.6rem;
	border: 1px solid;
	border-radius: 1rem;
	font-size: 0.9rem;
	font-weight: 600;
	vertical-align: middle;
	white-space: nowrap;
}
.verdict.equivalent {
	color: var(--good);
}
.verdict.diverged {
	color: var(--bad);
}
.verdict.inconclusive {
	color: var(--unsure);
}

/* The table of contents: a bar at the top of the screen that opens, or a column if there's room */
nav {
	position: sticky;
	top: 0;
	z-index: 1;
	margin: 0 -1rem;
	border-bottom: 1px solid var(--line);
	background: var(--background);
	font-size: 0.9rem;
}
nav .bar {
	display: flex;
	align-items: center;
	gap: 0.75rem;
	padding: 0.4rem 1rem;
}
nav .current {
	min-width: 0;
	overflow: hidden;
	color: var(--muted);
	text-overflow: ellipsis;
	white-space: nowrap;
}
nav .bar button::after {
	content: ' \\25BE';
}
nav ul,
nav ol {
	margin: 0;
	padding: 0;
	list-style: none;
}
nav > ul {
	display: none;
	max-height: 70vh;
	padding: 0 1rem 0.75rem;
	overflow-y: auto;
}
nav .bar:has([aria-expanded='true']) + ul {
	display: block;
}
nav a {
	display: block;
	padding: 0.25rem 0.5rem;
	border-left: 2px solid var(--line);
	overflow: hidden;
	color: var(--text);
	text-decoration: none;
	text-overflow: ellipsis;
	white-space: nowrap;
}
nav a:focus-visible {
	outline-offset: -2px;
}
nav a:hover {
	color: var(--link);
	text-decoration: underline;
}
nav a[aria-current] {
	border-color: var(--link);
	color: var(--link);
	background: var(--panel);
	font-weight: 600;
}
nav ol a,
nav ol .muted {
	padding-left: 1.1rem;
}
nav .index {
	margin-right: 0.4rem;
	color: var(--muted);
	font-weight: 400;
}
@media (max-width: 71.99rem) {
	[id] {
		scroll-margin-top: 4rem;
	}
}
@media (min-width: 72rem) {
	body {
		max-width: 80rem;
	}
	body:has(nav) {
		display: grid;
		grid-template-columns: 11.5rem minmax(0, 1fr);
		column-gap: 2rem;
	}
	header {
		grid-column: 1 / -1;
	}
	nav {
		align-self: start;
		margin: 2rem 0 0;
		border: 0;
	}
	nav .bar {
		display: none;
	}
	nav > ul {
		display: block;
		max-height: 100vh;
		padding: 0.75rem 0;
	}
}

/* A and B */
.sides {
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(min(100%, 22rem), 1fr));
	gap: 0.75rem;
	margin: 0.75rem 0;
}
.side {
	min-width: 0;
	padding: 0.7rem 0.9rem;
	border-left: 4px solid var(--a);
	border-radius: 0.3rem;
	background: var(--panel);
}
.side.b {
	border-color: var(--b);
}
.side h2,
.side h4 {
	margin: 0;
	font-size: 1rem;
}
.version {
	padding: 0 0.4em;
	border-radius: 0.25rem;
	color: var(--a);
	background: var(--a-line);
	font-weight: 700;
	-webkit-box-decoration-break: clone;
	box-decoration-break: clone;
}
.version.b {
	color: var(--b);
	background: var(--b-line);
}
.change .version,
table.steps .version {
	padding: 0;
	background: none;
}

/* What differs */
.delta {
	padding: 0.05em 0.3em;
	border-radius: 0.2rem;
	background: var(--a-delta);
	font-weight: 700;
	-webkit-box-decoration-break: clone;
	box-decoration-break: clone;
}
.delta.b {
	background: var(--b-delta);
}
.change {
	display: grid;
	grid-template-columns: 3.5rem minmax(0, 1fr);
	font: 0.875rem/1.6 ui-monospace, Menlo, Consolas, monospace;
	white-space: pre-wrap;
	padding: 0.3rem 0.5rem 0.3rem 0;
	border-left: 3px solid var(--a);
	background: var(--a-line);
}
.change.b {
	border-color: var(--b);
	background: var(--b-line);
}
.change code {
	font: inherit;
}
.change .sign {
	padding-right: 0.8rem;
	color: var(--a);
	font-weight: 700;
	text-align: right;
	user-select: none;
}
.change.b .sign {
	color: var(--b);
}
.change .sign svg {
	width: 0.7em;
	height: 0.7em;
	overflow: visible;
}
.change .sign path {
	fill: none;
	stroke: currentColor;
	stroke-width: 2;
	stroke-linecap: round;
}
.change ul {
	margin: 0;
	padding-left: 1.2rem;
}
.diff figcaption {
	display: flex;
	flex-wrap: wrap;
	justify-content: space-between;
	gap: 0 1rem;
	font-size: 1rem;
}
.diff .origin {
	font-size: 0.85rem;
}
.source .changes {
	margin: 0.2rem 0;
}
.value {
	margin: 0.75rem 0 1.5rem;
}
.value .changes {
	overflow: hidden;
	border-radius: 0.4rem;
}
.value .change {
	grid-template-columns: 2rem minmax(0, 1fr);
}

/* Call stacks and trees */
.stepper {
	border: 1px solid var(--line);
	border-radius: 0.5rem;
	background: var(--background);
}
.stepper .controls {
	display: flex;
	align-items: center;
	justify-content: center;
	flex-wrap: wrap;
	gap: 0.4rem;
	padding: 0.7rem 0.8rem 0.3rem;
}
.stepper .controls > * {
	height: 2.6rem;
}
.stepper .controls button {
	font-size: 0.9rem;
	white-space: nowrap;
}
.stepper [aria-disabled='true'] {
	opacity: 0.45;
	cursor: default;
}
.stepper .timeline {
	display: grid;
	grid-template-columns: minmax(0, 1fr) auto;
	gap: 0.7rem;
	padding: 0.3rem 0.8rem 0.5rem 1.3rem;
}
.track {
	position: relative;
	isolation: isolate;
	height: 4.6rem;
	cursor: pointer;
	touch-action: pan-y;
	user-select: none;
}
.track:has(:focus-visible) {
	outline: 2px solid var(--link);
	outline-offset: 3px;
	border-radius: 0.3rem;
}
.track svg {
	display: block;
	width: 100%;
	height: 100%;
}
:is(.track, .picks) path {
	fill: none;
	stroke: var(--muted);
	stroke-width: 4;
	stroke-linecap: round;
	vector-effect: non-scaling-stroke;
}
/* Easier to hit than what is visible. The visible part of another one close by is above it. */
.track .earlier {
	position: absolute;
	top: calc(50% - 0.475rem);
	margin-left: -4px;
	padding: 0 3px;
}
.pipe {
	display: inline-block;
	width: 2px;
	height: 0.95rem;
	background: var(--mark);
	vertical-align: -0.15rem;
}
.track .pipe {
	position: relative;
	z-index: 1;
	display: block;
}
:is(.track, .picks) .branch {
	stroke-width: 3;
	opacity: 0.4;
}
:is(.track, .picks) .branch.a {
	stroke: var(--a);
}
:is(.track, .picks) .branch.b {
	stroke: var(--b);
}
:is(.track, .picks) .followed {
	stroke-width: 5;
	opacity: 1;
}
.track input {
	position: absolute;
	inset: 0;
	width: 100%;
	opacity: 0;
	pointer-events: none;
}
.stepper .dot {
	display: inline-block;
	flex: none;
	width: 0.8rem;
	height: 0.8rem;
	border: 2px solid var(--unsure);
	border-radius: 50%;
	background: var(--mark);
	vertical-align: -0.05rem;
}
.track .dot,
.thumb,
.fork-label {
	position: absolute;
	z-index: 2;
	top: 50%;
	transform: translate(-50%, -50%);
	pointer-events: none;
}
.track .dot {
	pointer-events: auto;
	width: 1.1rem;
	height: 1.1rem;
}
.thumb {
	width: 1.6rem;
	height: 1.6rem;
	border: 3px solid var(--text);
	border-radius: 50%;
}
.fork-label {
	top: 0.6rem;
	margin-left: -3.6rem;
	font-size: 0.85rem;
	font-weight: 600;
	white-space: nowrap;
}
.ends {
	display: flex;
	flex-direction: column;
	align-items: flex-start;
	justify-content: space-between;
	padding: 0.35rem 0;
	font-size: 0.9rem;
}
.ends .version {
	cursor: pointer;
}
/* One control: the left half goes to the breaking point, and the right half picks the version to follow from there. */
.fork {
	display: flex;
	border: 1px solid var(--muted);
	border-radius: 0.4rem;
}
.stepper .controls .fork button {
	border-color: transparent;
}
.stepper .controls .fork > button {
	display: flex;
	align-items: center;
	gap: 0.5rem;
	padding-right: 0;
}
/* The fork comes out of the dot, so that one is always there. */
.stepper .controls .fork > [aria-disabled='true'] {
	opacity: 1;
}
.picks {
	display: flex;
	/* The glow ends at the edge of the control. */
	overflow: hidden;
	border-radius: 0 0.35rem 0.35rem 0;
}
.picks > svg {
	width: 1.6rem;
	height: 100%;
}
.picks > div {
	display: flex;
	flex-direction: column;
	justify-content: center;
}
.stepper .controls .picks button {
	position: relative;
	min-height: 0;
	height: 1.2rem;
	padding: 0 0.9rem 0 0.2rem;
	border: 0;
	background: none;
	font-size: 0.8rem;
	line-height: 1;
	text-align: left;
}
/* Inside, because the control cuts off what is around it. */
.picks :focus-visible {
	outline-offset: -2px;
}
/* An outline around the letters keeps them readable in front of the glow, which has the same color. */
.picks .version {
	position: relative;
	background: none;
	/* Several times, because a single one is too faint. */
	text-shadow:
		0 0 1px var(--background),
		0 0 1px var(--background),
		0 0 2px var(--background),
		0 0 2px var(--background),
		0 0 2px var(--background),
		0 0 3px var(--background),
		0 0 3px var(--background),
		0 0 3px var(--background),
		0 0 3px var(--background),
		0 0 4px var(--background),
		0 0 4px var(--background),
		0 0 4px var(--background);
}
/* The line of the version that the steps follow goes on behind its label, and fades. */
.picks [aria-pressed='true']::before {
	position: absolute;
	inset: 0.1rem 0 0.1rem -0.2rem;
	background: linear-gradient(to right, var(--b), color-mix(in srgb, var(--b) 35%, transparent));
	filter: blur(3px);
	content: '';
}
.picks .a[aria-pressed='true']::before {
	background: linear-gradient(to right, var(--a), color-mix(in srgb, var(--a) 35%, transparent));
}
.stepper .only {
	margin: 0;
	padding: 0 0.8rem 0.6rem;
	font-size: 0.9rem;
}
.note {
	padding: 0.35rem 0.8rem 0.45rem 3.5rem;
	font-size: 0.95rem;
}
.note .role {
	margin-right: 0.6rem;
}
.source .note .changes {
	margin: 0.25rem 0 0;
	border-radius: 0.4rem;
	overflow: hidden;
}
.note .change {
	grid-template-columns: 2rem minmax(0, 1fr);
}
.note.effect {
	font-size: 0.85rem;
}
.note.effect .change {
	font-size: 0.8rem;
	background: none;
}
.note.effect .delta {
	padding: 0;
	color: var(--a);
	background: none;
}
.note.effect .delta.b {
	color: var(--b);
}
@media (max-width: 44rem) {
	.note {
		padding-left: 0.8rem;
	}
}
.stepper .code {
	border-bottom: 1px solid var(--line);
}
/* Always two lines, so that the code below it stays where it is. */
.stepper .code .function {
	display: grid;
	grid-template-columns: minmax(0, 1fr) auto;
	gap: 0 1rem;
	margin: 0;
	padding: 0.4rem 0.8rem;
}
.function .name {
	overflow: hidden;
	white-space: nowrap;
	text-overflow: ellipsis;
}
.function .name:first-child {
	grid-column: 1 / -1;
}
.stepper .code .source {
	/* The buttons below it stay where they are after a click. */
	height: 28.6rem;
	overflow-y: auto;
}
.known {
	border-bottom: 1px dotted var(--muted);
	cursor: help;
}
.known:hover {
	background: var(--line);
}
mark .known {
	border-color: currentColor;
}
mark .known:hover {
	background: none;
}
.known.different {
	border-bottom: 2px solid var(--bad);
}
.inline-values > span {
	margin-left: 0.8rem;
	padding: 0 0.35rem;
	border-radius: 0.25rem;
	color: var(--muted);
	background: var(--background);
	font-size: 0.92em;
}
.tip {
	border-bottom: 1px dotted var(--muted);
	cursor: help;
}
.stepper .panes {
	display: grid;
	grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
	border-top: 1px solid var(--line);
}
.stepper h6 {
	margin: 0;
	padding: 0.6rem 0.8rem 0.3rem;
	font-size: 0.9rem;
}
.stepper .frames {
	border-right: 1px solid var(--line);
}
.stepper ol {
	max-height: 26rem;
	margin: 0;
	padding: 0;
	overflow-y: auto;
	list-style: none;
}
.stepper ol .muted {
	padding: 0.1rem 0.8rem;
	font-size: 0.85rem;
}
.stepper ol button {
	display: flex;
	justify-content: space-between;
	gap: 0.8rem;
	width: 100%;
	min-height: 0;
	padding: 0.25rem 0.8rem;
	border: 0;
	border-radius: 0;
	text-align: left;
}
.stepper ol button:hover {
	background: var(--panel);
}
.stepper ol [aria-current] {
	background: var(--marked-line);
}
.stepper .file-name {
	flex: none;
	color: var(--muted);
	font-size: 0.85rem;
}
.stepper .variables {
	max-height: 34rem;
	padding: 0 0.8rem 0.8rem;
	overflow-y: auto;
}
.stepper table {
	width: 100%;
	border-collapse: collapse;
	table-layout: fixed;
}
.stepper :is(th, td) {
	padding: 0.2rem 0.4rem;
	text-align: left;
	vertical-align: top;
	font-weight: 400;
}
.stepper thead th {
	padding-top: 0.6rem;
	color: var(--muted);
	font-size: 0.85rem;
}
.stepper .versions th {
	text-align: center;
}
.stepper tr.different .a {
	background: var(--a-line);
}
.stepper tr.different .b {
	background: var(--b-line);
}
/* Between the columns of the versions, because it's the value in both. */
.stepper .same {
	text-align: center;
}
.stepper .same .object {
	display: inline-block;
	text-align: left;
}
.object summary {
	cursor: pointer;
}
.object dl {
	display: grid;
	grid-template-columns: auto minmax(0, 1fr);
	gap: 0 0.8rem;
	margin: 0.2rem 0 0.4rem 1rem;
}
.object dd {
	margin: 0;
}
@media (max-width: 44rem) {
	.stepper .panes {
		grid-template-columns: minmax(0, 1fr);
	}
	.stepper .frames {
		border-right: 0;
		border-bottom: 1px solid var(--line);
	}
}

.stack {
	margin: 0.4rem 0;
	padding: 0;
	list-style: none;
}
.stack li {
	padding: 0.15rem 0.5rem 0.15rem 1.4rem;
}
.stack .call {
	display: flex;
	flex-wrap: wrap;
	align-items: baseline;
	justify-content: space-between;
	column-gap: 1.5rem;
}
.stack .call:hover {
	background: var(--panel);
}
/* The function with the difference, marked like the one in which a debugger has stopped. */
.stack [aria-current] {
	position: relative;
	background: var(--marked-line);
}
.stack [aria-current]::before {
	content: '\\25B8' / '';
	position: absolute;
	left: 0.35rem;
}
.stack .async {
	display: flex;
	align-items: center;
	gap: 0.6rem;
	margin: 0.35rem 0;
	padding-left: 0;
	color: var(--muted);
	font-size: 0.9rem;
}
.stack .async::before,
.stack .async::after {
	content: '';
	flex: 1 0 0.9rem;
	border-top: 1px solid var(--line);
}
.stack .async::before {
	flex: 0 0 0.9rem;
}
.stack .cause,
.tree .cause > .row {
	font-style: italic;
}
.tree {
	overflow-x: auto;
}
.tree ul {
	margin: 0;
	padding: 0;
	list-style: none;
}
.tree li {
	position: relative;
	min-width: 12rem;
	padding: 0.1rem 0 0.1rem 1.5rem;
}
.toggle {
	position: absolute;
	left: 0;
	min-height: 1.5rem;
	width: 1.5rem;
	padding: 0;
	border: 0;
	background: none;
	font-size: 1.2rem;
	line-height: 1.5rem;
}
.toggle::before {
	content: '\\25B8';
}
.toggle[aria-expanded='true']::before {
	content: '\\25BE';
}
.row.different {
	display: inline-block;
	padding: 0.1rem 0.3rem;
	border-radius: 0.25rem;
	background: var(--marked-line);
}

/* Source code */
figure {
	margin: 0.4rem 0;
}
figcaption {
	margin-bottom: 0.3rem;
	font-size: 0.85rem;
}
table.steps {
	width: 100%;
	border-collapse: collapse;
}
table.steps th,
table.steps td {
	width: 40%;
	padding: 0.35rem 0.6rem;
	border-bottom: 1px solid var(--line);
	text-align: left;
	vertical-align: top;
	overflow-wrap: anywhere;
}
table.steps th:first-child {
	width: 20%;
	font-weight: 600;
}
table.steps td.a {
	background: var(--a-line);
}
table.steps td.b {
	background: var(--b-line);
}
table.steps .equal > * {
	color: var(--muted);
	font-weight: 400;
}
pre.test {
	padding: 0.6rem;
	border: 1px solid var(--line);
	border-radius: 0.4rem;
	background: var(--panel);
	overflow-x: auto;
	tab-size: 2;
}
.issue {
	margin: 1rem 0;
}
.issue textarea {
	display: block;
	box-sizing: border-box;
	width: 100%;
	margin-top: 0.6rem;
	font: 0.85rem ui-monospace, monospace;
}
.source {
	padding: 0.4rem 0;
	border: 1px solid var(--line);
	border-radius: 0.4rem;
	background: var(--panel);
	tab-size: 2;
}
.source .line {
	display: grid;
	grid-template-columns: 3.5rem minmax(0, 1fr);
	border-left: 3px solid transparent;
}
.source .number {
	padding-right: 0.8rem;
	color: var(--muted);
	font: 0.8rem/1.7 ui-monospace, Menlo, Consolas, monospace;
	text-align: right;
	user-select: none;
}
.source .line code {
	padding-right: 0.5rem;
	font-size: 0.85rem;
	line-height: 1.6;
	white-space: pre-wrap;
}
/* None of these is close to a color with a meaning: the versions, the marks and the differences. */
.source .comment {
	color: var(--muted);
}
.source .keyword {
	color: var(--keyword);
}

.source .comment {
	font-style: italic;
}
.source .constant {
	color: var(--constant);
}
.source .called {
	color: var(--function);
}
.source .string {
	color: var(--string);
}
.source .marked {
	border-color: var(--unsure);
	background: var(--marked-line);
}
.source .gap {
	margin: 0.5rem 1rem;
	color: var(--muted);
	font-size: 0.85rem;
	font-style: italic;
}
mark {
	border-radius: 0.15rem;
	color: #1b1e21;
	background: var(--mark);
}

/* Lists that open */
summary {
	padding: 0.5rem 0;
	cursor: pointer;
}
summary h3,
summary h4 {
	display: inline;
	margin: 0;
	font-size: 1rem;
	font-weight: 600;
}
.group {
	margin: 3rem 0 1rem;
}
.group h3,
.group p {
	margin: 0;
}
.more-about {
	margin: 0.5rem 0;
}
.file-name {
	color: var(--muted);
	font-size: 0.8rem;
}
section > details {
	border-top: 1px solid var(--line);
}

/* Each difference is a card, so that it's clear where it starts and ends. An open one has more space around it. */
.finding {
	margin: 0.6rem 0;
	border: 1px solid var(--line);
	border-radius: 0.6rem;
}
.finding[open] {
	margin: 0.6rem 0 2.5rem;
	border-color: var(--muted);
}
.finding > summary {
	display: grid;
	grid-template-columns: 1rem auto minmax(0, 1fr);
	gap: 0 0.5rem;
	padding: 0.7rem 1rem;
	border-radius: 0.6rem;
	background: var(--panel);
	list-style: none;
}
.finding > summary::-webkit-details-marker {
	display: none;
}
.finding > summary::before {
	content: '\\25B8';
}
.finding[open] > summary::before {
	content: '\\25BE';
}
.finding[open] > summary {
	border-bottom: 1px solid var(--line);
	border-radius: 0.6rem 0.6rem 0 0;
}
.finding .index {
	color: var(--muted);
	font-weight: 600;
}
.finding .body {
	padding: 0.75rem 1rem 1rem;
}
.tag {
	display: inline-block;
	margin: 0 0.15rem;
	padding: 0 0.5rem;
	border: 1px solid var(--line);
	border-radius: 1rem;
	font-size: 0.8rem;
	font-weight: 400;
}
.findings > button {
	margin-top: 0.75rem;
}
.ignored {
	margin-bottom: 1rem;
}
.filters {
	display: flex;
	flex-wrap: wrap;
	align-items: end;
	gap: 0.6rem 1rem;
	margin-bottom: 0.6rem;
}
.filters > div {
	max-width: 100%;
}
.filters > div > label {
	display: block;
	font-size: 0.9rem;
}
.filters select,
.filters input[type='search'] {
	max-width: 100%;
}
.check {
	display: flex;
	align-items: center;
	gap: 0.4rem;
	min-height: 2.25rem;
}
.check input {
	width: 1.1rem;
	height: 1.1rem;
}
`;
