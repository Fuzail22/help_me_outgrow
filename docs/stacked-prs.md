# Stacked pull requests

A stacked PR is one whose base is another PR's branch (e.g. B builds on A). If A merges into `main` and B is then
merged as it stands, B merges into A's branch, which is already done, and B's changes never reach `main`. This
happened to #19, #20 and #23. GitHub moves B to `main` by itself only when A's branch is deleted on merge, and this
repository keeps branches.

`.github/workflows/stacked-prs.yml` guards against it:

- **retarget**: when a PR merges into `main`, every open PR whose base was its branch is moved to `main`, with a comment.
- **base-check** (the "Stacked PRs / base-check" check on a PR whose base is not `main`): passes while the base
  branch has an open PR; fails, saying what to do, once that PR is merged or closed, or if there never was one.

To make the check binding, add **Stacked PRs / base-check** to the required checks for `main`'s rules and for
branches matching `claude/**`, or turn on Settings → General → "Automatically delete head branches", which also
makes GitHub retarget stacked PRs. Merge stacked PRs bottom-up, one at a time.
