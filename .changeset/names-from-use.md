---
'callamity': minor
---

Describe functions without a name by what the code does with them

Reports used to number them, which said nothing about where they are. Now the name has the code around the function:

| Before                | Now                             |
| --------------------- | ------------------------------- |
| `load > arrow fn 1`   | `load › then((user) => …)`      |
| `function 2`          | `setTimeout(function () {…})`   |
| `render > function 1` | `render › (function (e) {…})()` |

If two functions of a script would have the same name, it ends with the line, and the column if that's needed: `then(() => …):12:5`.

Recordings have the new optional field `use` for that. Recordings of older versions still work, and have shorter names such as `() => …`.
