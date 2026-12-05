import { availableParallelism } from "node:os";
import { resolve } from "node:path";
import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		include: ["**/*.test.ts"],
		exclude: [...configDefaults.exclude, "test-utils/**"],
		setupFiles: ["./test/setup.ts"],
		// The installed private runtime ships a TypeScript entry for Pi's loader.
		server: { deps: { inline: ["pi-extension-utils", "private-inquiry-subagents-runtime"] } },
		// setup.ts performs dynamic `await import(...)` inside beforeEach
		// (deliberately — see header comment there). Cold-cache resolution on the
		// first test of a worker can exceed vitest's default 10s hookTimeout.
		hookTimeout: 30_000,
		// Subprocess-heavy tests die just past vitest's 5s default when workers
		// are CPU-contended. 15s keeps real hangs fatal while absorbing load.
		testTimeout: 15_000,
		// Leave CPU headroom: every worker pays the cold import of the
		// pi-coding-agent graph, and subprocess tests compete with all of them.
		maxWorkers: Math.max(1, Math.floor(availableParallelism() * 0.6)),
		unstubGlobals: true,
		clearMocks: true,
		restoreMocks: true,
	},
	resolve: {
		alias: {
			// Test fixtures vendored in-repo (not published to npm). Aliased to
			// source so vitest transforms them with the rest of the tree.
			"@juicesharp/rpiv-test-utils": resolve(import.meta.dirname, "test-utils/index.ts"),
		},
	},
});
