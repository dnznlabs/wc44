# Development

How to run wc44 locally, test it on a phone, and what each target does. Layout, conventions and gotchas are in [AGENTS.md](../AGENTS.md).

## Setup

1. **Prerequisites: [devbox](https://www.jetify.com/devbox) and [direnv](https://direnv.net).** devbox pins every tool the project uses. direnv, through `.envrc`, enters the devbox environment and loads `.envrc.local` when a shell enters the directory (`direnv allow` once). Without it, run each command as `devbox run -- make <target>`.
2. **`make init`**, once: the git hooks and the devbox environment.
3. **`make browsers`**, once, for `make e2e`: Playwright's Chromium. Where it cannot launch, point `WC44_CHROMIUM` at another Chromium binary.
4. **`.envrc.local`**, untracked, for the values below. direnv loads it in an interactive shell, and `make serve` sources it itself, so it works under `devbox run` too.
5. **`make serve`**: the dev site on `http://localhost:4400/`, rebuilt on a change under `src/`, and the tunnel when it is configured.

| Variable in `.envrc.local` | What it does |
|---|---|
| `WC44_REOWN_PROJECT_ID` | The Reown project ID the dev wallet fills in on every device. An ID saved in the browser, or `?projectId=` in the address, comes first. The dev host hands it out at `/project-id`, so whoever reaches the host, through the tunnel too, can read it. A wallet in the browser needs none. |
| `NGROK_DOMAIN` | A static domain of your ngrok account. With it, `make serve` also serves the site at `https://$NGROK_DOMAIN`, which a phone needs: the relay works only on https or `localhost`. Sign ngrok in once with `devbox run -- ngrok config add-authtoken <token>`. Without it the tunnel is off. |
| `NGROK_AUTH` | `user:password`, a password of 8 to 128 characters: a login in front of the tunnel. Anyone with the domain reaches the site otherwise, and static domains are listed in public certificate logs. A phone asks once; pairing is unchanged. |
| `WC44_PORT`, `WC44_HOST` | Where the dev site listens: `4400` on `127.0.0.1` by default. The tunnel reaches it there, so neither needs changing for a phone. |

**The Reown allowlist** names the tunnel's domain and the production pages' domain, not `localhost`: any developer's browser sends `localhost`, so it would let anyone use the project ID from their own machine. Desktop testing of a phone pairing then goes through the tunnel's address too.

## The dev site

`make serve` serves, from the packed library:

| PATH | WHAT |
|:---|:---|
| `/` | The dev wallet: the three widgets under the `dev` theme, with signing and sending as page code. `?log=off` leaves the log out |
| `/widget` | Each widget in a frame of its own |
| `/style` | Two styled examples in a pretend dapp, one built with the widgets and one on the API alone |
| `/docs` | The documentation: the API, the events, the widgets' attributes, parts and properties |

## Targets

```bash
make build          # The npm package: built into npm/lib/, packed, and installed from the tarball
make serve          # The dev site; rebuilds on a change under src/
make check          # Everything a PR must pass: make test (typecheck first) and make e2e
make test           # Five typechecks, the unit tests and the interop tests against the official client
make e2e            # The packed library in Chromium
make size           # Minified and gzipped size of each module; fails past one chunk (24,000 B gzipped)
make api            # Rewrite test/fixtures/api.txt, the interface make test holds the declarations to
make audit          # The security review of record (needs the codex and claude CLIs; not in CI)
make help           # List every command
```

`RELAY=wss://relay.walletconnect.org PROJECT=<project id> node test/interop.test.ts` runs the interop tests through the real relay; CI is offline.

## Releasing

A version bump to `npm/package.json` lands by PR. Then a tag `v<version>` on that commit runs `.github/workflows/publish.yml`: the checks, then, after the Product Owner approves the run, the tarball is staged on npm by trusted publishing, with provenance and no stored token. The Product Owner releases the staged version with 2FA (`npm stage approve <id>`). A tag on a version already on npm runs the checks and stages nothing.
