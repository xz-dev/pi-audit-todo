import type { Theme } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";
import { createMockCtx, createMockPi, makeTheme } from "@juicesharp/rpiv-test-utils";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isTaskDetails } from "./state/replay.ts";
import {
	__resetState,
	commitTodo,
	getNextId,
	getTodos,
	registerTodoTool,
	setActiveRenderSession,
	type TaskReceipt,
	TOOL_NAME,
} from "./todo.ts";
import { STATE_ENTRY_TYPE } from "./tool/types.ts";

const theme = makeTheme() as unknown as Theme;

function setup() {
	__resetState();
	setActiveRenderSession("test-session");
	const { pi, captured } = createMockPi();
	registerTodoTool(pi);
	const tool = captured.tools.get(TOOL_NAME);
	if (!tool) throw new Error("tool not registered");
	return { tool, captured };
}

async function call(tool: ReturnType<typeof setup>["tool"], params: Record<string, unknown>) {
	return tool.execute?.("tc", params as never, undefined as never, undefined as never, createMockCtx() as never);
}

beforeEach(() => {
	__resetState();
});
afterEach(() => {
	__resetState();
});

describe("registerTodoTool — registration shape", () => {
	it("registers under the tool name 'todo' with the expected label and guidelines", () => {
		const { captured } = setup();
		const tool = captured.tools.get("todo")!;
		expect(tool.name).toBe("todo");
		expect(tool.label).toBe("Todo");
		expect(tool.promptSnippet).toContain("task list");
		expect(Array.isArray(tool.promptGuidelines)).toBe(true);
		expect((tool.promptGuidelines as string[]).length).toBeGreaterThan(0);
	});

	it("exposes a typebox parameters schema declaring the six actions", () => {
		const { tool } = setup();
		const raw = JSON.stringify(tool.parameters);
		for (const action of ["create", "update", "list", "get", "delete", "clear"]) {
			expect(raw).toContain(action);
		}
		expect(raw).toContain("tasks");
	});

	it("requires subject on every tasks[] item in the schema", () => {
		const { tool } = setup();
		const items = (tool.parameters as { properties: { tasks: { items: { required?: string[] } } } }).properties.tasks
			.items;
		expect(items.required).toEqual(["subject"]);
	});

	it("names tasks[] batch create in the tool description", () => {
		const { tool } = setup();
		expect(tool.description).toContain("tasks[]");
	});

	it("decodes a double-encoded tasks[] before validation", () => {
		const { tool } = setup();
		expect(tool.prepareArguments?.({ action: "create", tasks: '[{"subject":"a"}]' })).toEqual({
			action: "create",
			tasks: [{ subject: "a" }],
		});
	});

	it("describes the required `action` discriminator", () => {
		const { tool } = setup();
		const schema = tool.parameters as { properties?: Record<string, { description?: string }> };
		expect(schema.properties?.action?.description).toMatch(/^Required in every call/);
	});
});

describe("registerTodoTool — execute mutates module state", () => {
	it("create → list returns the seeded row", async () => {
		const { tool } = setup();
		const r1 = await call(tool, { action: "create", subject: "first" });
		expect((r1!.details as TaskReceipt).action).toBe("create");
		const r2 = await call(tool, { action: "list" });
		expect(r2?.content[0]).toMatchObject({ text: expect.stringContaining("first") });
	});

	it("create with tasks[] seeds every row in one call", async () => {
		const { tool } = setup();
		const r = await call(tool, {
			action: "create",
			tasks: [{ subject: "Inspect existing implementation" }, { subject: "Add tests for batch create" }],
		});
		expect(r?.content[0]).toMatchObject({
			text: "Created #1: Inspect existing implementation (pending)\nCreated #2: Add tests for batch create (pending)",
		});
		const d = r?.details as TaskReceipt;
		expect(d.affected.map((t) => t.subject)).toEqual(["Inspect existing implementation", "Add tests for batch create"]);
		expect(d.nextId).toBe(3);
	});

	it("clear resets module state and nextId", async () => {
		const { tool } = setup();
		await call(tool, { action: "create", subject: "a" });
		await call(tool, { action: "create", subject: "b" });
		const r = await call(tool, { action: "clear" });
		const d = r?.details as TaskReceipt;
		expect(d.affected).toEqual([]);
		expect(d.nextId).toBe(1);
		expect(getTodos("test-session")).toEqual([]);
		expect(getNextId("test-session")).toBe(1);
	});
});

describe("registerTodoTool — execute persists a state entry for every state change", () => {
	it("appends only the affected rows as a canonical delta on create / update / delete / clear", async () => {
		const { tool, captured } = setup();
		const results = [
			await call(tool, { action: "create", subject: "a" }),
			await call(tool, { action: "update", id: 1, status: "in_progress" }),
			await call(tool, { action: "delete", id: 1 }),
			await call(tool, { action: "clear" }),
		];
		expect(captured.entries.map((e) => e.customType)).toEqual(Array(4).fill(STATE_ENTRY_TYPE));
		const row = { id: 1, subject: "a" };
		expect(captured.entries.map((e) => e.data)).toEqual([
			{ delta: "create", rows: [{ ...row, status: "pending" }], nextId: 2 },
			{ delta: "update", rows: [{ ...row, status: "in_progress" }], nextId: 2 },
			{ delta: "delete", rows: [{ ...row, status: "deleted" }], nextId: 2 },
			{ delta: "clear", rows: [], nextId: 1 },
		]);
		for (const result of results) expect(isTaskDetails(result?.details)).toBe(false);
	});

	it("keeps unrelated tasks out of writes, get, no-ops and errors even on a large board", async () => {
		const { tool, captured } = setup();
		const tasks = Array.from({ length: 500 }, (_, i) => ({ subject: `unrelated-${i}`, description: "x".repeat(500) }));
		await call(tool, { action: "create", tasks });
		captured.entries.length = 0;
		const results = [
			await call(tool, { action: "create", subject: "focus" }),
			await call(tool, { action: "update", id: 501, owner: "me" }),
			await call(tool, { action: "update", id: 501, owner: "me" }),
			await call(tool, { action: "get", id: 501 }),
			await call(tool, { action: "delete", id: 501 }),
			await call(tool, { action: "delete", id: 501 }),
		];
		expect(results[3]?.details).toMatchObject({ affected: [{ id: 501, subject: "focus", owner: "me" }], nextId: 502 });
		expect(captured.entries).toHaveLength(3);
		const serialized = JSON.stringify([captured.entries, results]);
		expect(serialized).not.toContain("unrelated-");
		expect(serialized.length).toBeLessThan(3000);
		const list = await call(tool, { action: "list", status: "completed" });
		expect(isTaskDetails(list?.details) && list.details.tasks).toHaveLength(501);
	});

	it("keeps tool-result edits out of the live board and canonical replay rows", async () => {
		const { tool, captured } = setup();
		const created = await call(tool, { action: "create", subject: "keep", metadata: { tags: ["before"] } });
		const receipt = created?.details as TaskReceipt;
		receipt.affected[0].subject = "changed";
		receipt.affected.length = 0;
		const list = await call(tool, { action: "list" });
		if (!isTaskDetails(list?.details)) throw new Error("Missing list snapshot");
		list.details.tasks[0].metadata!.tags = [];
		const expected = [{ id: 1, subject: "keep", status: "pending", metadata: { tags: ["before"] } }];
		expect(getTodos("test-session")).toEqual(expected);
		expect(captured.entries[0].data).toMatchObject({ rows: expected });
	});

	it("does not publish a mutation when the canonical append fails", () => {
		const pi = { appendEntry: () => { throw new Error("append failed"); } };
		expect(() => commitTodo(pi, "test-session", "create", { subject: "lost" })).toThrow("append failed");
		expect(getTodos("test-session")).toEqual([]);
		expect(getNextId("test-session")).toBe(1);
	});

	it("appends nothing for reads, failures, or a no-effect update", async () => {
		const { tool, captured } = setup();
		await call(tool, { action: "create", subject: "a" });
		captured.entries.length = 0;
		await call(tool, { action: "list" });
		await call(tool, { action: "get", id: 1 });
		await call(tool, { action: "update", id: 99, status: "completed" });
		await call(tool, { action: "update", id: 1, status: "pending" });
		expect(captured.entries).toEqual([]);
	});
});

describe("registerTodoTool — renderCall", () => {
	it("create action emits 'todo +' and includes the subject", () => {
		const { tool } = setup();
		const node = tool.renderCall?.(
			{ action: "create", subject: "hello" } as never,
			theme,
			undefined as never,
		) as unknown as Text;
		expect(node).toBeInstanceOf(Text);
		const text = (node as unknown as { text: string }).text;
		expect(text).toContain("todo ");
		expect(text).toContain("+");
		expect(text).toContain("hello");
	});

	it("create action with tasks[] renders the batch size", () => {
		const { tool } = setup();
		const node = tool.renderCall?.(
			{ action: "create", tasks: [{ subject: "a" }, { subject: "b" }] } as never,
			theme,
			undefined as never,
		) as unknown as Text;
		expect((node as unknown as { text: string }).text).toContain("2 tasks");
	});

	it("update action renders '#id' when the task has not been registered yet", () => {
		const { tool } = setup();
		const node = tool.renderCall?.(
			{ action: "update", id: 42 } as never,
			theme,
			undefined as never,
		) as unknown as Text;
		expect((node as unknown as { text: string }).text).toContain("#42");
	});

	it("update action renders the task subject when seeded", async () => {
		const { tool } = setup();
		await call(tool, { action: "create", subject: "seeded-subject" });
		const node = tool.renderCall?.(
			{ action: "update", id: 1 } as never,
			theme,
			undefined as never,
		) as unknown as Text;
		expect((node as unknown as { text: string }).text).toContain("seeded-subject");
	});

	it("list action with a status filter renders the humanized status label", () => {
		const { tool } = setup();
		const node = tool.renderCall?.(
			{ action: "list", status: "in_progress" } as never,
			theme,
			undefined as never,
		) as unknown as Text;
		expect((node as unknown as { text: string }).text).toContain("in progress");
	});

	it("clear action renders only the base prefix + glyph", () => {
		const { tool } = setup();
		const node = tool.renderCall?.({ action: "clear" } as never, theme, undefined as never) as unknown as Text;
		expect((node as unknown as { text: string }).text).toContain("∅");
	});

	it("a call without an action renders the bare prefix, never 'undefined'", () => {
		const { tool } = setup();
		const node = tool.renderCall?.(
			{ subject: "flat args", id: 1 } as never,
			theme,
			undefined as never,
		) as unknown as Text;
		const text = (node as unknown as { text: string }).text;
		expect(text).toContain("todo");
		expect(text).not.toContain("undefined");
	});
});

describe("registerTodoTool — renderResult", () => {
	it("create renders the new task's status label (pending)", async () => {
		const { tool } = setup();
		const r = await call(tool, { action: "create", subject: "a" });
		const node = tool.renderResult?.(r as never, {} as never, theme, undefined as never) as unknown as Text;
		expect((node as unknown as { text: string }).text).toContain("pending");
		expect((node as unknown as { text: string }).text).toContain("○");
	});

	it("update renders the transitioned status (in progress)", async () => {
		const { tool } = setup();
		await call(tool, { action: "create", subject: "a" });
		const r = await call(tool, { action: "update", id: 1, status: "in_progress" });
		const node = tool.renderResult?.(r as never, {} as never, theme, undefined as never) as unknown as Text;
		const text = (node as unknown as { text: string }).text;
		expect(text).toContain("in progress");
		expect(text).toContain("◐");
	});

	it("delete renders the deleted-tombstone label", async () => {
		const { tool } = setup();
		await call(tool, { action: "create", subject: "a" });
		const r = await call(tool, { action: "delete", id: 1 });
		const node = tool.renderResult?.(r as never, {} as never, theme, undefined as never) as unknown as Text;
		const text = (node as unknown as { text: string }).text;
		expect(text).toContain("deleted");
		expect(text).toContain("⊘");
	});

	it("list renders the plain '✓' fallback (no status leakage)", async () => {
		const { tool } = setup();
		await call(tool, { action: "create", subject: "a" });
		const r = await call(tool, { action: "list" });
		const node = tool.renderResult?.(r as never, {} as never, theme, undefined as never) as unknown as Text;
		expect((node as unknown as { text: string }).text).toContain("✓");
	});

	it("get renders the plain '✓' fallback", async () => {
		const { tool } = setup();
		await call(tool, { action: "create", subject: "a" });
		const r = await call(tool, { action: "get", id: 1 });
		const node = tool.renderResult?.(r as never, {} as never, theme, undefined as never) as unknown as Text;
		expect((node as unknown as { text: string }).text).toContain("✓");
	});

	it("clear renders the plain '✓' fallback", async () => {
		const { tool } = setup();
		await call(tool, { action: "clear" });
		const r = await call(tool, { action: "clear" });
		const node = tool.renderResult?.(r as never, {} as never, theme, undefined as never) as unknown as Text;
		expect((node as unknown as { text: string }).text).toContain("✓");
	});

	it("missing details falls back to plain '✓'", () => {
		const { tool } = setup();
		const node = tool.renderResult?.(
			{ content: [], details: undefined } as never,
			{} as never,
			theme,
			undefined as never,
		) as unknown as Text;
		expect((node as unknown as { text: string }).text).toContain("✓");
	});

	it("a rejected mutation renders '✗' with the reason, not the requested status", async () => {
		const { tool } = setup();
		const r = await call(tool, { action: "update", id: 99, status: "completed" });
		const node = tool.renderResult?.(r as never, {} as never, theme, { isError: false } as never) as unknown as Text;
		const text = (node as unknown as { text: string }).text;
		expect(text).toContain("✗");
		expect(text).toContain("#99");
		expect(text).not.toContain("completed");
		expect(text).not.toContain("✓");
	});

	it("a call Pi rejected before execute renders '✗' with the first line of its message", () => {
		const { tool } = setup();
		const node = tool.renderResult?.(
			{
				content: [{ type: "text", text: 'Validation failed for tool "todo":\n  - action: must be present' }],
			} as never,
			{} as never,
			theme,
			{ isError: true } as never,
		) as unknown as Text;
		const text = (node as unknown as { text: string }).text;
		expect(text).toContain("✗");
		expect(text).toContain('Validation failed for tool "todo":');
		expect(text).not.toContain("must be present");
		expect(text).not.toContain("✓");
	});
});
