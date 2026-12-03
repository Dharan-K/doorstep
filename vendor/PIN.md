# Pinned upstream

- Repository: https://github.com/cognizant-ai-labs/agentic-web
- Commit: `f8a47134ed2ad99158bd6e0f0b864e541b8f709e` (2026-12-01 08:49:08 -0800)
- Verified as upstream `HEAD` via `git ls-remote` on 2026-12-02.
- Vendored with `git archive HEAD` into `vendor/agentic-web/` (429 files, no `.git`).
- Browser runtime: `vendor/agentic-web/skills/agentify-website/runtime/`. It is itself a copy of nsdeploy `53a787c` (2026-11-11), with the edits listed in that folder's `README.md`.
- `RUNTIME_SHA256SUMS.txt`: sha256 of every runtime file (38 files). That file's own sha256 is `53dfe93065a7b874b7e5744efcdbdcd1cbd9660dd3f97f1348b4b3197745e03a`.

## Rules

1. Every Doorstep site copies `runtime/` from here **unchanged**. `scripts/verify-runtime-pin.mjs` checks each copy against `RUNTIME_SHA256SUMS.txt`.
2. Do not pull upstream runtime changes during the build. To adopt a new upstream commit, re-vendor it, re-run every baseline test, and record the new commit here.
3. Doorstep code that uses runtime internals (`engine.registry`, `engine.requestConsent`, `engine.actions`, `engine.trace`) lives only in one adapter file per site. Its tests must fail loudly if those internals change.
4. Exception: the official validator script, once upstream publishes it, may be fetched separately to run against our sites. It does not replace this pin.
