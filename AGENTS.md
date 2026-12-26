# Rules for agents

## Every change comes with a test

No exceptions, not even for a single line of CSS. A change of logic or looks without a test is not finished and is not committed.

1. **Test first, then the change.** Write a test for the new behaviour and see it fail on the old code. A test that passes at once proves nothing.
2. **Logic** (parsing, serialization, keys, paste, storage) is tested with Vitest, in a `*.test.ts` next to the code.
3. **Looks and behaviour in a real window** cannot be seen by those tests. They belong to the browser tests of the Claude Look plugin, in `test/e2e/markdown-composer.spec.ts` of the `bb-plugin-claude-look` folder next to this one. Run them when a change touches the message box.
4. **A bug a user reported** gets a test of its own.
5. **Never weaken a test to make it pass.** If behaviour changes on purpose, say so to the user and in the commit message.

When something cannot be tested, tell the user instead of keeping quiet about it.

## Before a commit

```bash
npm run typecheck
npm test
# Looks or behaviour in the window, if Claude Look is next to this folder:
cd ../bb-plugin-claude-look && npm run test:e2e -- markdown-composer
```

Tell the user what was run and how it went.
