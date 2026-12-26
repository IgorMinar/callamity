---
'callamity': patch
---

Don't call the traps of a proxy with `--explain`

To describe a proxy of the application, such as a reactive object, `--explain` called its `getPrototypeOf` trap, which the application could notice. Now it describes what is behind the proxy, without a call.
