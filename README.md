# Spend Lens

A personal finance app that tracks expenses. It has no budgets.

## Layout

```
app/    The production app. Vercel deploys this folder. All code changes go here.
docs/   TODO.md and the usage PRDs in docs/prd/
```

**`app/` is what runs in production.** Do not move its contents to the repo root. The Vercel project uses `app/` as its root directory.

For the stack, setup, configuration, and security notes, read [app/README.md](./app/README.md).

For the backend diagram, the request flow, and how to add a route, read [docs/backend.md](./docs/backend.md). The running app also serves these docs and an API reference at `/docs`.

## Quick start

```bash
cd app
npm run setup
npm run dev
```

The app opens at http://localhost:3000.

## History

Older versions of the project (`z_app_v0.2`, `z_poc_v0.1`, `z_poc_v0.0.1`) are only in git history. To find the commit that deleted one, run `git log --oneline -- z_poc_v0.1`. To read a file from before the deletion, run `git show <commit>^:z_poc_v0.1/README.md`.
