# callamity

## 0.2.0

### Minor Changes

- [`cce1545`](https://github.com/IgorMinar/callamity/commit/cce1545f4567ccd1ddda9bd55b97d18e8a315884) Thanks [@IgorMinar](https://github.com/IgorMinar)! - Show how the code got to a difference as a call stack

  In the HTML report, the path to a difference now looks like the call stack of a debugger: the innermost function is at the top, each one has its file and line, and a line marks each async boundary. The calls inside of libraries are behind a button.

  ```
  render                                  cart.ts:22
  load                                    cart.ts:12
  ── async: await in load ──────────────────────────
  Show 12 library calls
  ── async: click listener ─────────────────────────
  the script /assets/app.js
  ```

  The path also says when a function went on after an `await`. A very long path lost the async boundaries in its middle, and now keeps them.

  In JSON, an `await` is a step with `"type": "async"` and `"cause": "await"`. The steps in the middle of a long path that aren't there are now `{ "type": "left-out", "count": 355 }`. Before, they were a step with `"type": "root"`.

- [`84c2793`](https://github.com/IgorMinar/callamity/commit/84c27934fe1b477d369fde8d906e9c5dab36cf7d) Thanks [@IgorMinar](https://github.com/IgorMinar)! - Name the functions that run instead, also if they aren't recorded

  With `--explain`, the report only said that a version "calls another function instead" if the function had no source code in the recordings. Now it says what is known about it, such as `[native, other frame] addEventListener`. That's a common reason why the changes of a script such as Zone.js don't work:

  ```
  reason: both versions get to the call of `button.addEventListener` (/app.js:3:23), but in B, it runs another function: `[native, other frame] addEventListener`
  ```

  If it isn't always the same function, the report lists them. In JSON, they are in the new field `alternatives` of a finding's `reason`:

  ```json
  [{ "from": "browser", "name": "addEventListener", "ofAnotherFrame": true }]
  ```

- [`c6218dc`](https://github.com/IgorMinar/callamity/commit/c6218dc24e060cb97f6fa37b5589769581fabaa7) Thanks [@IgorMinar](https://github.com/IgorMinar)! - Describe functions without a name by what the code does with them

  Reports used to number them, which said nothing about where they are. Now the name has the code around the function:

  | Before                | Now                             |
  | --------------------- | ------------------------------- |
  | `load > arrow fn 1`   | `load › then((user) => …)`      |
  | `function 2`          | `setTimeout(function () {…})`   |
  | `render > function 1` | `render › (function (e) {…})()` |

  If two functions of a script would have the same name, it ends with the line, and the column if that's needed: `then(() => …):12:5`.

  Recordings have the new optional field `use` for that. Recordings of older versions still work, and have shorter names such as `() => …`.

- [`dd5d27f`](https://github.com/IgorMinar/callamity/commit/dd5d27f8b67568d659f4b2ae15ff892ee1bf09b6) Thanks [@IgorMinar](https://github.com/IgorMinar)! - Say where the values that differ are from

  The values that `--explain` finds are from inside a function, and from all of its calls. The report didn't say so, which made a name such as `arguments[0]` hard to understand. Now each value says which function it's in, and the section explains what is left out.

  If one version has no values of its own, the report listed the ones that both have, without a note. Now it has one:

  ```
      `arguments[0]` (/zone.js:1382:33), in `addEventListener`
        a: "click" (also in b)
        b: several values: "error"; "abort"
  ```

  A list with more than five values now says how many are missing. In JSON, these are the new fields `shared` and `moreValues` of a value.

- [`4a35961`](https://github.com/IgorMinar/callamity/commit/4a359619ee2ed745632cf635b01096bf9ca19c98) Thanks [@IgorMinar](https://github.com/IgorMinar)! - Step through the code around a difference, like in a debugger that travels in time

  With `--explain`, the HTML report now opens the first differences at the breaking point: the first value or call that made the two versions go different ways, with its cause and its effect in the code.

  ```sh
  callamity compare http://localhost:3000 http://localhost:4000 --explain --html report.html
  ```

  - Step back to see where a value came from, or forward to see what each version did next. "Step over" and "Back over" leave out the functions that a line calls.
  - The timeline is one line as long as both versions do the same, and forks at the breaking point. Yellow lines mark values that already differed before, and two buttons go from one to the next.
  - The call stack and the variables of both versions are below, and each name in the code has its value in a tooltip.
  - The code is highlighted, and shows the original expressions if the application has source maps.

  It takes no extra runs: the steps are from the recordings that `--explain` already made.

  The first version is now blue, and the second one is orange. So the version that works goes first, and the one to debug second. `--explain` now looks for the values of the first four differences instead of three.

### Patch Changes

- [`4a35961`](https://github.com/IgorMinar/callamity/commit/4a359619ee2ed745632cf635b01096bf9ca19c98) Thanks [@IgorMinar](https://github.com/IgorMinar)! - Don't call the traps of a proxy with `--explain`

  To describe a proxy of the application, such as a reactive object, `--explain` called its `getPrototypeOf` trap, which the application could notice. Now it describes what is behind the proxy, without a call.

## 0.1.1

### Patch Changes

- [`bd3508b`](https://github.com/IgorMinar/callamity/commit/bd3508b8b2b66a6801f55eb5b0dad2e420f65b7f) Thanks [@IgorMinar](https://github.com/IgorMinar)! - Hide the helpers for object spread and rest that esbuild adds to an application, also when they are minified

  Angular and Vite applications that are built for older browsers have them. A difference in such a helper counted as a difference in the application's own code, so the report left out the differences between libraries, and with them sometimes the actual cause.

## 0.1.0

### Minor Changes

- [`88d0184`](https://github.com/IgorMinar/callamity/commit/88d01847d2d172762ab6bc48a8894cdb92359e89) Thanks [@IgorMinar](https://github.com/IgorMinar)! - feat: record how a web application executes, and find where two versions of it diverge

  The first version. It records every function call of an application in two versions, for example with and without a framework, and points to the first call that differs. What also changes between two recordings of the same version, such as the order of two responses, is left out. The application needs no changes, because a proxy instruments its JavaScript on the way to the browser.

  ```sh
  callamity compare http://localhost:3000 http://localhost:4000 --html report.html
  ```

  - `compare` records both versions and reports where they diverge. The exit code is 0 if they are equivalent, 1 if they diverge, 2 after an error, and 3 if the result is inconclusive.
  - `compare --explain` also shows the values that made them diverge, such as `event.target` being `<wf-document>` instead of `#document`, and the start of a test that reproduces it. In a loop, it shows the steps that differ. If only one version makes a call, it names the condition that decided, or the function that runs there instead. With a scenario, it tells real differences from races with a fast user.
  - `--title Checkout` gives the HTML report a heading.
  - `--label-a native --label-b "web fragment (wf)"` gives the versions names, which reports use instead of A and B. The shortcut in parentheses is optional.
  - `--issues issues.md` writes a bug report for each likely bug, ready to paste into an issue. The HTML report has a button for the same.
  - The report says when a listener never ran because `load`, `DOMContentLoaded` or `pageshow` had already happened, and which differences are likely not bugs.
  - Reports show the difference in your own code first. `--transparent node_modules/react` hides a library, and `--preset web-fragments` hides Web Fragments.
  - `record` and `diff` do the same in separate steps, `show` prints a recording as a tree, and `proxy` records a browser that you use yourself.
  - `--vary-latency` delays responses at random. It's for versions whose servers aren't equally fast.
  - It works in Chromium, Firefox, WebKit and the installed Google Chrome. It never installs a certificate.
  - Reports are available as text, JSON and HTML. The HTML report shows each difference like a diff, below the line of source code that it's about, and has a table of contents that follows you.
  - A recording contains the application's source code, URLs and error messages, so only you can read its files.

  The same is available from code:

  ```ts
  import { compareRecordings, readRecording, recordBoth } from 'callamity';

  const { a, b } = await recordBoth({ a: 'http://localhost:3000', b: 'http://localhost:4000', out: 'recordings' });
  const report = compareRecordings(a.map(readRecording), b.map(readRecording));
  console.log(report.verdict); // 'equivalent', 'diverged' or 'inconclusive'
  ```
