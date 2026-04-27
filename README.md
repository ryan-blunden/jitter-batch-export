# Jitter batch export

This repository contains a small Playwright workspace for exporting every scene in a Jitter project.

## Install

```bash
cd /Users/rb/Projects/Video/jitter-batch-export
npm install
npm run browsers:install
```

## First login

Run the auth step once and complete sign-in in the browser:

```bash
npm run auth
```

That saves browser storage state to `.auth/jitter.storage-state.json`.
If the saved auth state gets weird, clear it with `npm run auth:clear` and log in again.

## Export scenes

Pass the file ID or full URL on the command line:

```bash
npm run export https://jitter.video/file/?id=nnbd6mVCRuGmX4iwMsydV4Xq
```

The export runner opens a visible browser by default so you can watch the flow.
Use `--headless` only if you want to suppress the UI.
It uses Chromium only, both for login and export.

The export runner reads artboard IDs from the project payload and opens the batch export URL directly in new tabs.
It closes its own browser context on normal exit and Ctrl-C. Use `npm run cleanup` only when you need to clear stale browser sessions manually.

If a previous run left browser windows open, clean them up with:

```bash
npm run cleanup
```

Optional overrides:

```bash
JITTER_EXPORT_SIZE=4K JITTER_FPS=30 npm run export https://jitter.video/file/?id=nnbd6mVCRuGmX4iwMsydV4Xq
```

## Notes

- The auth state file is intentionally ignored by git.
