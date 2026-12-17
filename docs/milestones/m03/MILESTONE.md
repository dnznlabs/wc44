# M03 — Public

Status: draft 2026-12-17 · not ruled; the questions under § Needs from the Product Owner are open

When this milestone closes, anyone can run `npm install @dnzn/wc44` and get the library and its widgets, built by CI from a public repository, with npm provenance tying the tarball to the commit it was built from. The Reown project is settled first (decision 5), and the interface is read once more before it is frozen. It comes before M04 because a page stored on chain links its own source at a commit, and because `wc44.dnzn.dev` can be registered with Reown only once that project exists (ROADMAP § Order).

## Acceptance criteria

Every command runs from the repo root through `devbox run --`. Baseline at `09ef59e` (`main`, M02 closed), 2026-12-17: `gh repo view --json visibility` prints `PRIVATE`, `npm/package.json` is `"private": true` at version `0.0.0`, `.github/workflows/` holds `ci.yml` alone, and `npm view @dnzn/wc44` finds nothing. Criteria 1–9 fail today. Re-run rather than quote.

1. **The interface is read and ruled before it is frozen.** One issue lists everything a consumer can name: the exports of `@dnzn/wc44`, `/qr` and `/widgets`, every `Wallet` method and event, `LinkOptions`, each element with its attributes, events and parts, the `--wc44-` properties and the two theme files. The Product Owner rules each rename or removal on it, and each lands as its own PR before criterion 5. Silence on an item is not a ruling: the issue closes on his word.
2. **The frozen interface is held by a check.** `make check` fails when the built declarations (`npm/lib/*.d.ts`) differ from a tracked copy, so a change to the public interface is always a visible diff in a PR, and that PR says whether it is a patch, a minor or a major. `test/docs.test.ts` goes on holding the elements, events, parts and properties to `/docs`.
3. **The Reown project is settled** (decision 5). The Product Owner creates the project that wc44's own pages use and says on the issue which account owns it. Its ID is in no tracked file and in no commit: `git log -p --all -S<id>` prints nothing. README says in plain words that a consumer brings their own project ID and where to get one, and the dev wallet still takes its ID from its input, `?projectId=` or `.envrc.local`.
4. **The history is fit to publish.** Before the repository is made public, three scans over every commit on every ref print nothing: the secret scan over the full history under the machine's own profile, a search for an absolute path from a development machine, and a search for the dev project ID. The author name and address on the commits are ones the Product Owner accepts as public, stated on the issue. A finding is fixed by his ruling, since rewriting history is his call.
5. **A tag publishes, and nothing else does.** A workflow runs on a tag `v<version>`: it fails unless the tag equals the version in `npm/package.json`, runs `make check` and `make size`, then publishes `./npm` with provenance through npm's trusted publishing, so the repository holds no npm token. `"private": true` leaves `npm/package.json` in that PR and `test/pack.test.ts` changes with it. The root `package.json` stays private. A run on a tag that fails any step publishes nothing.
6. **The repository is public.** `gh repo view --json visibility` prints `PUBLIC`. `main` cannot be pushed to directly and needs CI green to merge. README carries how to install, the one-minute example, the browser floor and the size table; `SECURITY.md` says how to report a problem privately; `CHANGELOG.md` has an entry for the first version.
7. **The first version is on npm with provenance.** `npm view @dnzn/wc44 version` prints it, and `npm audit signatures` in a fresh directory that installed it reports a verified attestation naming this repository and the tag's commit. Each file in the registry tarball's `lib/` is byte for byte the file `make build` writes at that tag, compared by SHA-256, because what is stored on chain later is these bytes.
8. **The published package works with nothing beside it.** In an empty directory outside this repository, `npm install @dnzn/wc44` installs no other package, both consumer fixtures typecheck against it, and the standalone e2e page passes with the library served from that install. Run in CI after the publish, or by hand once and recorded.
9. **The figures are those of the tag.** README § Motivation equals what `make size` prints at the tagged commit, and the four files together stay under 24,000 B gzipped.
10. **One real pairing on the settled project.** The Product Owner connects one phone wallet by QR code and signs once, with the dev wallet running the published version and the new project ID. Recorded on an issue. It is one row, not the matrix: the protocol did not change, only the project it runs under.

## Out of scope

- The on-chain site, the design base, `wc44.dnzn.dev` and its domain verification with Reown: M04.
- A `1.0.0`. The first version is `0.x`, where a breaking change is a new minor version, said in the changelog.
- A CDN build, a UMD or CommonJS build, and framework wrappers. The package is ES modules.
- Announcing it anywhere.
- New features. A rename from criterion 1 is the only change to shipping code this milestone expects.

## Needs from the Product Owner

- **The interface ruling**, criterion 1: his read of the list, with any renames.
- **The Reown project**, criterion 3: created under an account of his choosing.
- **The npm scope:** that `@dnzn` is his on npm, and the trusted publisher set up there for this repository and the publish workflow. Only the scope's owner can do it.
- **The first version number.** Proposed: `0.1.0`.
- **The history**, criterion 4: published as it is, or squashed to one commit if a scan finds something he would not publish.
- **Making the repository public**, criterion 6: his action, after criteria 1 to 5.
- **The tag**, criterion 7: his word to push it.
- **One phone**, criterion 10.

## Order

The loop is `solo`. Each step is one PR or one recorded action, and the next starts from what the last one merged.

1. **The interface issue and its renames**, criteria 1 and 2. Renames are **class B**; the check is class A.
2. **The Reown project and the history scans**, criteria 3 and 4. Recorded on an issue; no code.
3. **The publish workflow, the README, `SECURITY.md` and the changelog**, criteria 5 and 6 up to the switch. Class A, except the `private` flag, which is the package: **class B**.
4. **Public, then the tag**, criteria 6 and 7. The Product Owner's two actions, in that order, because provenance needs the repository public first.
5. **The checks on what was published**, criteria 8 to 10, and the close-out.

## One-way doors

- **Making the repository public.** Everything in its history is then copied and cached elsewhere; making it private again takes nothing back. Criterion 4 is the gate.
- **Publishing a version.** A version number is used once for ever, and npm lets a package be unpublished only within 72 hours and only while nothing depends on it. The name `@dnzn/wc44` (decision 4) is then taken in public.
- **The interface.** After the first version, a change to anything in criterion 1's list is a breaking release. Criterion 1 is the last free rename.

Two facts here are from memory and are measured at their step, not now: that npm's trusted publishing issues provenance with no token in the repository, and the 72-hour unpublish rule.
