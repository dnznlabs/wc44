# Exported so procs/10-demo.yml, tools/serve.mjs and the browser test read the same one.
WC44_PORT ?= 4400
export WC44_PORT

.PHONY: serve test e2e check size browsers

node_modules: package.json package-lock.json
	npm ci
	@touch node_modules

serve: node_modules ## Serve the dev wallet on localhost:$(WC44_PORT) under process-compose
	process-compose $(addprefix -f ,$(sort $(wildcard procs/*.yml))) up

test: node_modules ## Interop with the official client over a stand-in relay, and the QR code read back
	node --test test/*.test.mjs

browsers: node_modules ## Install Playwright's Chromium
	npx playwright-core install chromium-headless-shell

# The host check is skipped for devbox's reason: its `ldd` is nix's and sees no system library.
e2e: node_modules ## The dev wallet in a browser, against the stand-in relay
	PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=1 node --test --test-timeout=60000 test/e2e/*.e2e.mjs

size: node_modules ## Minified and gzipped size of each module
	@node tools/size.mjs

check: test e2e ## Everything a PR must pass
