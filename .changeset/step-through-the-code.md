---
'callamity': minor
---

Step through the code around a difference, like in a debugger that travels in time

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
