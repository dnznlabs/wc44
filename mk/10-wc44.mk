# Exported so procs/10-demo.yml, tools/serve.ts and the browser test read the same one.
WC44_PORT ?= 4400
export WC44_PORT

# Four programs with different globals: Node (core, memory adapters, tools, tests), a page (the
# library's surface and its browser adapters), the browser test, and a consumer of the package with
# neither Node's types nor a page's.
TSCONFIGS := tsconfig.json tsconfig.dom.json tsconfig.e2e.json tsconfig.pack.json tsconfig.pack-dom.json

.PHONY: build serve typecheck test e2e check size api browsers clean

node_modules: package.json package-lock.json
	npm ci
	@touch node_modules

build: node_modules ## Build the npm package into npm/lib/, pack it, and install the tarball
	node tools/build.ts

# .envrc.local is sourced here because direnv loads it in an interactive shell only.
serve: build ## Serve the dev wallet on localhost:$(WC44_PORT) under process-compose
	@set -a; if [ -f .envrc.local ]; then . ./.envrc.local; fi; set +a; \
	process-compose $(addprefix -f ,$(sort $(wildcard procs/*.yml))) up

# After the build: the interop test and the consumer fixture import the installed tarball.
typecheck: build ## Strict typecheck of every program
	@for c in $(TSCONFIGS); do node node_modules/typescript/bin/tsc -p $$c || exit 1; done

test: typecheck ## Typecheck, unit tests, and interop with the official client over a stand-in relay
	node --test test/*.test.ts

browsers: node_modules ## Install Playwright's Chromium
	npx playwright-core install chromium-headless-shell

# The host check is skipped for devbox's reason: its `ldd` is nix's and sees no system library.
e2e: build ## The dev wallet in a browser, built, against the stand-in relay
	PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=1 node --test --test-timeout=60000 test/e2e/*.e2e.ts

size: build ## Minified and gzipped size of each module; fails past one 24,000 B chunk
	@node tools/size.ts

# The interface is frozen by test/api.test.ts; this is the one way to move it.
api: build ## Write the built declarations to test/fixtures/api.txt, the tracked interface
	WC44_API_WRITE=1 node --test test/api.test.ts

check: test e2e ## Everything a PR must pass

clean: ## Remove build output
	rm -rf npm/lib npm/LICENSE .tmp node_modules/@dnzn
