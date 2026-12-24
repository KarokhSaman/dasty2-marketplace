---
name: release
description: Release the current work to dev, or what is on dev to production, in the right order with all checks.
argument-hint: "dev | production"
disable-model-invocation: true
---

# Release: $ARGUMENTS

Target is `dev` or `production`. If it is missing, ask which one. Production only ever gets what is already on dev.

Rules:
- Convex first, then the site. GitHub Actions deploys the site only; it does not push Convex functions.
- The site that is live now, and pages people already have open, keep calling the new functions. So new arguments are optional, and nothing they call is removed in the same release. If this release breaks that, stop and say so.
- Stop at the first failed check, say what failed, and don't work around it.
- Never print secrets. Never force-push. Leave other programs and worktrees alone.
- Write to the user in short, plain sentences.

## dev

1. `git fetch`, then check that HEAD contains `origin/development`. Look at `git status` and the diff. If there is anything the user didn't mention, ask before including it.
2. Run together: `npm test`, `npm run check:i18n`, `npm run check:privacy`, `npm run typecheck`. Typecheck has 14 old errors in `convex/migrate.ts`, `convex/migrateImages.ts` and `convex/seed.ts`; any other error is new.
3. Tell the user in a few lines what goes out, and ask for a yes. Typing `/release dev` isn't that yes, since they haven't seen the list.
4. Check that `CONVEX_DEPLOYMENT` in `.env.local` is `dev:grandiose-pig-440`, then `npx convex dev --once --typecheck=disable`. If `convex/_generated` changed, it belongs in the commit.
5. Commit, then `git push origin HEAD:development`.
6. Follow the run: `gh run list --workflow=Deploy --commit <sha>`, then `gh run watch <id> --exit-status`.
7. `node .claude/skills/release/check-live.mjs dev`
8. Tell the user what to try on dev.mndallan.com, step by step.

## production

1. The working tree is clean and HEAD equals `origin/development` after `git fetch`. The dev deploy of that commit succeeded.
2. List what will go out: `git log --oneline origin/main..origin/development`. Check that main has nothing that development lacks: `git diff origin/main...origin/development` and `git diff origin/main origin/development` give the same result.
3. Run together: `npm test`, `npm run check:i18n`, `npm run check:privacy`.
4. `npx convex deploy --dry-run --yes --typecheck=disable --codegen=disable`. Deleted indexes or a schema error: stop and explain.
5. Tell the user what goes out and ask for a yes that names production. An earlier yes for dev doesn't count.
6. `npx convex deploy --yes --typecheck=disable --codegen=disable`
7. Merge with exactly the code that is on dev, without switching branches:
   ```bash
   C=$(git commit-tree 'origin/development^{tree}' -p origin/main -p origin/development -m "Merge branch 'development'")
   git push origin "$C:refs/heads/main"
   ```
   Add the usual attribution lines as a second `-m`. The safety hook asks again at steps 6 and 7; that is expected.
8. Follow the run as for dev.
9. `node .claude/skills/release/check-live.mjs production`, and read recent errors with `npx convex logs --prod --history 200` (it keeps running, so stop it after about 20 seconds). The refused strangers from the check show up there as errors.
10. Report what is live, what you didn't check, and anything the user still has to do.

If production breaks after a release, say so at once and propose going back: push the previous main tree as a new commit. Ask before doing it. Convex functions go back the same way, by deploying the older code.
