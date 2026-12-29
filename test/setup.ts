import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, vi } from "vitest";

// Redirect HOME before anything else so production modules never read or
// write the developer's real ~/.config during tests. This must stay above
// every dynamic import below: ES module spec hoists static imports, so the
// per-test package resets use dynamic import() inside beforeEach — hoisting
// them here would capture the real homedir and also seal modules against
// test files that register vi.mock as first loader.
const TEST_HOME = mkdtempSync(join(tmpdir(), "pi-audit-todo-test-home-"));
process.env.HOME = TEST_HOME;
process.env.USERPROFILE = TEST_HOME;
delete process.env.PI_CODING_AGENT_DIR;
delete process.env.XDG_CONFIG_HOME;
delete process.env.WEB_SEARCH_PROVIDER;
// A test host must not join the parent Pi process as a child and suppress its own audits.
vi.stubEnv("PI_AUDIT_TODO_ACTIVITY_DOMAIN", undefined);

vi.mock("@earendil-works/pi-ai", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@earendil-works/pi-ai")>();
	return {
		...actual,
		getSupportedThinkingLevels: vi.fn(() => ["off", "minimal", "low", "medium", "high"]),
	};
});

// `completeSimple` lives on the /compat entrypoint since pi 0.80; production
// code resolves it via loadCompleteSimple(), which prefers /compat, so the
// stub must be registered there for the shim to pick it up.
vi.mock("@earendil-works/pi-ai/compat", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@earendil-works/pi-ai/compat")>();
	return {
		...actual,
		completeSimple: vi.fn(),
		getSupportedThinkingLevels: vi.fn(() => ["off", "minimal", "low", "medium", "high"]),
	};
});

const I18N_SYMBOL = Symbol.for("rpiv-i18n");

beforeEach(async () => {
	delete process.env.PI_CODING_AGENT_DIR;
	delete process.env.XDG_CONFIG_HOME;
	delete process.env.WEB_SEARCH_PROVIDER;

	const todo = await import("../todo.ts");
	todo.__resetState();

	delete (globalThis as Record<symbol, unknown>)[I18N_SYMBOL];

	rmSync(join(TEST_HOME, ".config", "rpiv-todo", "config.json"), { force: true });
	rmSync(join(TEST_HOME, ".config", "rpiv-i18n", "locale.json"), { force: true });
	rmSync(join(TEST_HOME, ".pi", "agent"), { recursive: true, force: true });
});
