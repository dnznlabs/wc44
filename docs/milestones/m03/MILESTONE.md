# M03 — Public

Status: ruled 2026-12-17 · in progress; the rulings still to come are under § Needs from the Product Owner

When this milestone closes, anyone can run `npm install @dnzn/wc44` and get the library and its widgets, built by CI from a public repository, with npm provenance tying the tarball to the commit it was built from. Before that, the code that ships goes through a self-audit, everything the switch to public would expose is reviewed and ruled, the Reown project is settled (decision 5), and the interface is read once more before it is frozen. It comes before M04 because a page stored on chain links its own source at a commit, and because `wc44.dnzn.dev` can be registered with Reown only once that project exists (ROADMAP § Order).

## Acceptance criteria

Every command runs from the repo root through `devbox run --`. Baseline at `09ef59e` (`main`, M02 closed), 2026-12-17: `gh repo view --json visibility` prints `PRIVATE`, `npm/package.json` is `"private": true` at version `0.0.0`, `.github/workflows/` holds `ci.yml` alone, there is no `audits/` directory, and `npm view @dnzn/wc44` finds nothing. Criteria 1–12 fail today. Re-run rather than quote.

1. **The route to public is ruled first**, because it decides which repository the other criteria run in. Either this repository is made public as itself, history, issues and pull requests included, with what should not stay in the tree fixed forward; or a clean repository starts from one commit, which resets issue and pull request numbers. The Product Owner rules it on an issue after reading criterion 2's list. The org's going-public procedure is followed for whichever the Product Owner chooses, and this milestone restates only what is specific to wc44.
2. **The exposure review is a list, and every row is ruled.** It covers everything the switch publishes: the tree, every version of every file in the history, every commit message and its author and committer fields, every branch and tag, every issue, pull request, review and comment, pull request heads, and the Actions logs. It looks for five things: secrets (the secret scan over the full history on every ref, and the dev project ID by `git log -p --all -S<id>`); names of repositories and products that are not public; people and personal details, the address on the commits among them; internals such as machine paths and the team's own tooling; and anything said in confidence about a third party. Each row is ruled fine, fix forward, or cannot be public. Known before the review, measured at `09ef59e`: `docs/ROADMAP.md` and the M01 and M02 milestones name three private repositories and say where rulings were given, `CLAUDE.md` names the team's tooling, and 39 commits carry the Product Owner's own address as author.
3. **What was ruled fix forward is fixed, by ordinary PRs, before the switch.** After them a search of the tree for each such term prints nothing. A row ruled "cannot be public" that lives in the history or in an issue sends the milestone back to criterion 1.
4. **The interface is read and ruled before it is frozen.** One issue lists everything a consumer can name: the exports of `@dnzn/wc44`, `/qr` and `/widgets`, every `Wallet` method and event, `LinkOptions`, each element with its attributes, events and parts, the `--wc44-` properties and the two theme files. The Product Owner rules each rename or removal on it, and each lands as its own PR before criterion 8. Silence on an item is not a ruling: the issue closes on the Product Owner's word.
5. **The frozen interface is held by a check.** `make check` fails when the built declarations (`npm/lib/*.d.ts`) differ from a tracked copy, so a change to the public interface is always a visible diff in a PR, and that PR says whether it is a patch, a minor or a major. `test/docs.test.ts` goes on holding the elements, events, parts and properties to `/docs`.
6. **The code that ships has been through the self-audit, and nothing it found is left unruled.** `make audit` runs as `audits/README.md` describes: two language models in two harnesses read the files in `audits/SCOPE` blind, and a rollup grades each against `audits/KNOWN_ANSWER.md`, written before the run. The scope is every file the package is built from and `tools/build.ts`. Each finding, and each known answer, ends one of two ways: fixed, with a test that fails without the fix; or accepted by the Product Owner, with its reason as a row in `SECURITY.md`. The hand-written ChaCha20-Poly1305 in `src/core/cipher.ts` is also held by tests against two other implementations, the official client's library and OpenSSL, and against RFC 8439's own vectors. A check fails when a scoped file at the tagged commit differs from what the newest audit read (the hashes in its `BLIND.md`), so the review of record is of the bytes that ship: a change to a scoped file after it means another run. `SECURITY.md` calls it what it is, a two-model agent review, and never "audited". **The runs stop** when one, over the fixes of the run before, finds nothing new at Medium or above (ruled 2026-12-17, #80); that run's Low and Info findings are fixed, accepted in `SECURITY.md`, or filed as issues.
7. **The Reown project is settled** (decision 5). The Product Owner creates the project that wc44's own pages use and says on the issue which account owns it. Its ID is in no tracked file and in no commit. README says in plain words that a consumer brings their own project ID and where to get one, and the dev wallet still takes its ID from its input, `?projectId=` or `.envrc.local`.
8. **A tag publishes, and nothing else does.** A workflow runs on a tag `v<version>`: it fails unless the tag equals the version in `npm/package.json`, runs `make check`, `make size` and criterion 6's check, then publishes `./npm` with `--provenance`. `"private": true` leaves `npm/package.json` in that PR and `test/pack.test.ts` changes with it. The root `package.json` stays private. A run on a tag that fails any step publishes nothing. The first version cannot go out by trusted publishing, which npm sets up only on a package that exists: it goes out from this workflow with a short-lived granular token, staged, and promoted by the Product Owner. The trusted publisher is then set up, the token deleted so that `gh secret list` prints none, and every later version publishes with no token. Read from npm's documentation on 2026-12-17 and not measured: read again at this step.
9. **The repository is public, with its door as the Product Owner rules it.** `gh repo view --json visibility` prints `PUBLIC`. `main` cannot be pushed to directly and needs the `check` job green to merge; because `ci.yml` skips a change that touches only Markdown, a job of the same name reports on those, or a docs PR could never merge. No job that runs on `pull_request` reads a secret. `SECURITY.md` says how to report a problem privately and private vulnerability reporting is on. Whether outsiders can open issues and pull requests from the first day is the Product Owner's ruling. README carries how to install, the one-minute example, the browser floor and the size table, and `CHANGELOG.md` has an entry for the first version.
10. **The first version is on npm with provenance.** `npm view @dnzn/wc44 version` prints it, and `npm audit signatures` in a fresh directory that installed it reports a verified attestation naming this repository and the tag's commit. Each file in the registry tarball's `lib/` is byte for byte the file `make build` writes at that tag, compared by SHA-256, because what is stored on chain later is these bytes.
11. **The published package works with nothing beside it.** In an empty directory outside this repository, `npm install @dnzn/wc44` installs no other package, both consumer fixtures typecheck against it, and the standalone e2e page passes with the library served from that install. Run in CI after the publish, or by hand once and recorded.
12. **The figures are those of the tag, and one real pairing runs on the settled project.** README § Motivation equals what `make size` prints at the tagged commit, and the four files together stay under 24,000 B gzipped. The Product Owner connects one phone wallet by QR code and signs once, with the dev wallet running the published version and the new project ID, recorded on an issue. It is one row, not the matrix: the protocol did not change, only the project it runs under.

## Out of scope

- The on-chain site, the design base, `wc44.dnzn.dev` and its domain verification with Reown: M04.
- A `1.0.0`. The first version is `0.x`, where a breaking change is a new minor version, said in the changelog.
- A CDN build, a UMD or CommonJS build, and framework wrappers. The package is ES modules.
- Announcing it anywhere.
- New features. A rename from criterion 4 and a fix from criterion 6 are the only changes to shipping code this milestone expects.
- An audit by an outside firm, and the dev site in the audit's scope: `demo/` joins it at M04, with the on-chain dapp.

## Needs from the Product Owner

- **The route**, criterion 1: this repository as itself, or a clean one. Ruled 2026-12-17 to be decided after criterion 2's list.
- **A ruling on every row of the exposure review**, criterion 2. Ruled on #95 (2026-12-18).
- **The interface ruling**, criterion 4: the Product Owner's read of the list, with any renames.
- **A ruling on each audit finding that is not fixed**, criterion 6. The first run's are ruled on #59 (2026-12-17).
- **The Reown project**, criterion 7: created under an account of the Product Owner's choosing.
- **The npm scope:** `@dnzn` is the Product Owner's on npm (2026-12-17). Still theirs: the granular token for the first version, the promotion of the staged publish, and the trusted publisher afterwards. Only the scope's owner can do these.
- **The first version number:** `0.1.0`, ruled 2026-12-17.
- **The door**, criterion 9: closed at first, ruled 2026-12-17. Issues and pull requests from outsiders are off on the first day, and private vulnerability reporting is the way in until the Product Owner opens them.
- **Making the repository public**, criterion 9: the Product Owner's action, after criteria 1 to 8.
- **The tag**, criterion 10: the Product Owner's word to push it.
- **One phone**, criterion 12.

## Order

The loop is `solo`. Each step is one PR or one recorded action, and the next starts from what the last one merged.

1. **The self-audit**, criterion 6: the run, the triage, the fixes. It comes first because its fixes change the code every later step reads, and a fix is **class B**.
2. **The exposure review and the route**, criteria 1 to 3. A list on an issue, the Product Owner's rulings, then the fix-forward PRs, class A.
3. **The interface issue and its renames**, criteria 4 and 5. Renames are **class B**; the check is class A. A rename changes scoped files, so the audit runs once more after the last one.
4. **The Reown project, the publish workflow, the README, `SECURITY.md` and the changelog**, criteria 7 to 9 up to the switch. Class A, except the `private` flag, which is the package: **class B**.
5. **Public, then the tag**, criteria 9 and 10. The Product Owner's two actions, in that order, because provenance needs the repository public first.
6. **The checks on what was published**, criteria 11 and 12, and the close-out.

## One-way doors

- **Making the repository public.** Everything in its history is then copied and cached elsewhere; making it private again takes nothing back. Criteria 2 and 3 are the gate.
- **Publishing a version.** A version number is used once for ever, and npm lets a package be unpublished only within 72 hours and only while nothing depends on it. The name `@dnzn/wc44` (decision 4) is then taken in public.
- **The interface.** After the first version, a change to anything in criterion 4's list is a breaking release. Criterion 4 is the last free rename.

Two facts here are read, not measured, and are checked at their step: how npm's staged and trusted publishing work (criterion 8), and the 72-hour unpublish rule.
