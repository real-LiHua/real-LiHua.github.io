# Design

## D1: Route prefix

`modern-web-guidance legacy-scan` skips docs-and-tests directory names including
`test`, and skips dot-prefixed directories. `lab` is outside both sets, so
`src/pages/lab/*` is scanned by default without `--include-docs-and-tests`.
The pages remain labeled test pages in their visible copy.

## D2: Declarative dialog close

The `<dialog>` gets `id="nickname-dialog"`, and its close button uses
`type="button" commandfor="nickname-dialog" command="close"`. An imperative
`dialog.close()` click fallback remains only when
`!("commandForElement" in HTMLButtonElement.prototype)`, so older browsers
still close the dialog without double-firing where Invoker Commands are native.
This mirrors `SiteLayout.astro`'s search dialog fallback and avoids a polyfill
dependency for a single `close` command.

## D3: Spec history

Historical OpenSpec change artifacts (`add-test-popup-page`,
`add-mdx-auto-import`) keep their original `/test/` text as a record of what
was built, with a superseded note pointing here.
