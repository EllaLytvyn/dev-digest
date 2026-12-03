**Rule.** A public contract may grow, but it must not lose or rename anything that callers already use. Public means: HTTP routes with their method, path, parameters and request body, and functions or types exported for other modules.

**How to check.** Go through every removed line (`-`) that defines a route or an export. Look for the same method, path or name among the added lines (`+`). If it is not there, the contract is broken, even when similar code appears in another file.

**Flag:**
- A deleted route, or a route whose method or path changed. Moving it to a new path counts.
- A removed or renamed path, query or body parameter.
- A new required parameter, or an optional one that became required.
- A removed or renamed exported function.

Use CRITICAL when the old contract no longer works at all. In each finding name the old contract, the new contract (or "none") and who breaks.

**Do not flag:**
- New routes, new optional parameters, new exports.
- Private helpers that are not exported.
- A removed internal export when the same diff updates every import of it.

**Example: bad.** Calls to the old path now get 404:

```js
- router.post('/orders/pay', payOrder)
+ router.post('/payments', createPayment)
```

**Example: good.** The old path still works:

```js
+ router.post('/payments', createPayment)
  router.post('/orders/pay', payOrder)
```
