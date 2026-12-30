import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { ExtensionUIContext } from "@earendil-works/pi-coding-agent";
import { stripTerminalSequences, type TUI, type TuiMouseEvent, visibleWidth } from "@earendil-works/pi-tui";
import { createMockCtx, createMockPi, createMockUI } from "@juicesharp/rpiv-test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as i18n from "./state/i18n-bridge.ts";
import { __resetState, registerTodoTool, setActiveRenderSession, type TaskAction } from "./todo.ts";
import { TodoOverlay } from "./todo-overlay.ts";

const CONFIG_PATH = join(process.env.HOME!, ".config", "rpiv-todo", "config.json");

function writeConfigFile(contents: string): void {
	mkdirSync(dirname(CONFIG_PATH), { recursive: true });
	writeFileSync(CONFIG_PATH, contents, "utf-8");
}
function removeConfigFile(): void {
	rmSync(CONFIG_PATH, { force: true });
}

const identityTheme = {
	fg: (_c: string, s: string) => s,
	bg: (_c: string, s: string) => s,
	bold: (s: string) => s,
	strikethrough: (s: string) => s,
};

/** A normalized click on the heading row (local y=0), overridable per case. */
function headingClick(overrides: Partial<TuiMouseEvent> = {}): TuiMouseEvent {
	return {
		type: "click",
		button: "left",
		x: 3,
		y: 0,
		screenX: 13,
		screenY: 40,
		width: 120,
		height: 3,
		shift: false,
		alt: false,
		ctrl: false,
		...overrides,
	};
}

async function setup(actions: Array<{ action: TaskAction; [k: string]: unknown }>, theme = identityTheme) {
	__resetState();
	setActiveRenderSession("test-session");
	const { pi, captured } = createMockPi();
	registerTodoTool(pi);
	const tool = captured.tools.get("todo")!;
	const ctx = createMockCtx();
	for (const p of actions) {
		await tool.execute?.("tc", p as never, undefined as never, undefined as never, ctx as never);
	}
	const ui = createMockUI() as unknown as ExtensionUIContext;
	const overlay = new TodoOverlay();
	overlay.setUICtx(ui);
	overlay.update();
	const setWidget = ui.setWidget as ReturnType<typeof vi.fn>;
	const factory = setWidget.mock.calls[0][1] as (
		tui: { requestRender: () => void },
		theme: typeof identityTheme,
	) => {
		render: (w: number) => string[];
		invalidate: () => void;
		handleMouse?: (event: TuiMouseEvent) => { handled?: boolean } | undefined;
	};
	const tui: { mode?: TUI["mode"]; terminal?: { rows: number }; requestRender: () => void } = {
		mode: "fullscreen", requestRender: vi.fn(),
	};
	const widget = factory(tui, theme);
	widget.render(120);
	return { widget, tui, overlay, ui, tool, ctx };
}

const twoTasks = [
	{ action: "create" as TaskAction, subject: "a" },
	{ action: "create" as TaskAction, subject: "b" },
];

function isCollapsed(widget: { render: (w: number) => string[] }): boolean {
	return widget.render(200).some((line) => line.includes("to expand") || line.includes("collapsed"));
}

beforeEach(() => {
	__resetState();
	removeConfigFile();
});
afterEach(() => {
	__resetState();
	removeConfigFile();
	vi.restoreAllMocks();
});

describe("TodoOverlay — clickable overflow", () => {
	it("opens each side independently and puts Hide before the revealed tasks", async () => {
		writeConfigFile(JSON.stringify({ maxWidgetLines: 5 }));
		const { widget, tui } = await setup([
			{ action: "create", tasks: ["done", "first", "second", "third", "last"].map((subject) => ({ subject })) },
			{ action: "update", id: 1, status: "completed" },
		]);
		const folded = widget.render(120);
		expect(folded.slice(1, -1)).toEqual([
			"├─ ▸ … 1 earlier", "├─ ○ first", "├─ ○ second", "└─ ▸ … 2 later (2 pending)",
		]);
		const later = headingClick({ y: 4, x: visibleWidth(folded[4]) - 1 });
		expect(widget.handleMouse?.(later)).toEqual({ handled: true });
		expect(tui.requestRender).toHaveBeenCalledWith(true);
		expect(widget.handleMouse?.(later)).toBeUndefined();
		expect(widget.render(120).slice(1, -1)).toEqual([
			"├─ ▸ … 1 earlier", "├─ ○ first", "├─ ○ second", "├─ ▾ Hide 2", "├─ ○ third", "└─ ○ last",
		]);
		expect(widget.handleMouse?.(headingClick({ y: 1 }))).toEqual({ handled: true });
		expect(widget.render(120).slice(1, -1)).toEqual([
			"├─ ▾ Hide 1", "├─ ✓ done", "├─ ○ first", "├─ ○ second", "├─ ▾ Hide 2", "├─ ○ third", "└─ ○ last",
		]);
		expect(widget.handleMouse?.(headingClick({ y: 4 }))).toBeUndefined();
		expect(widget.handleMouse?.(headingClick({ y: 5 }))).toEqual({ handled: true });
		expect(widget.render(120).slice(1, -1)).toEqual(["├─ ▾ Hide 1", "├─ ✓ done", ...folded.slice(2, -1)]);
		expect(widget.handleMouse?.(headingClick({ y: 1 }))).toEqual({ handled: true });
		expect(widget.render(120)).toEqual(folded);
	});
	it("includes pending and completed rows behind an overflowing active strip", async () => {
		writeConfigFile(JSON.stringify({ maxWidgetLines: 4 }));
		const { widget } = await setup([
			{ action: "create", tasks: ["build", "test", "lint", "docs", "ship", "tag"].map((subject) => ({ subject })) },
			{ action: "update", id: 1, status: "completed" },
			{ action: "update", id: 2, status: "in_progress" },
			{ action: "update", id: 3, status: "in_progress" },
			{ action: "update", id: 4, status: "completed" },
		]);
		const folded = widget.render(120);
		expect(folded[2]).toContain("+5 more (1 processing, 2 pending)");
		const marker = headingClick({ y: 2 });
		widget.handleMouse?.(marker);
		expect(widget.render(120).slice(1, -1)).toEqual([
			"├─ ◐ test", "├─ ▾ Hide 5", "├─ ◐ lint", "├─ ✓ build", "├─ ✓ docs", "├─ ○ ship", "└─ ○ tag",
		]);
		widget.handleMouse?.(marker);
		expect(widget.render(120)).toEqual(folded);
	});

	it("unfolds both sides of a combined marker in order without duplicating the focus row", async () => {
		writeConfigFile(JSON.stringify({ maxWidgetLines: 3 }));
		const { widget, tui } = await setup([
			...twoTasks,
			{ action: "create", subject: "c" },
			{ action: "update", id: 1, status: "completed" },
			{ action: "update", id: 3, status: "in_progress" },
		]);
		const folded = widget.render(120);
		expect(folded[2]).toBe("└─ ▸ +2 more (1 processing)");
		const click = headingClick({ y: 2 });
		for (const event of [{ ...click, x: visibleWidth(folded[2]) }, { ...click, ctrl: true }, { ...click, y: 3 }]) {
			expect(widget.handleMouse?.(event)).toBeUndefined();
		}
		widget.handleMouse?.(click);
		expect(widget.render(120).slice(1, -1)).toEqual(["├─ ▾ Hide 2", "├─ ✓ a", "├─ ○ b", "└─ ◐ c"]);
		expect(widget.handleMouse?.(click)).toBeUndefined();
		widget.handleMouse?.(headingClick({ y: 1 }));
		expect(widget.render(120)).toEqual(folded);
		tui.mode = "regular";
		expect(widget.render(120)[2]).toBe("└─ +2 more (1 processing)");
		expect(widget.handleMouse?.(click)).toBeUndefined();
	});

	it("scrolls only revealed rows when the dock is too short and keeps Hide in view", async () => {
		const { widget, tui, ui } = await setup([
			{ action: "create", tasks: Array.from({ length: 28 }, (_, i) => ({ subject: `task ${i + 1}` })) },
			{ action: "update", id: 1, status: "completed" },
			{ action: "update", id: 2, status: "completed" },
			{ action: "update", id: 3, status: "completed" },
		]);
		tui.terminal = { rows: 24 };
		const folded = widget.render(100);
		const later = headingClick({ y: 11 });
		const wheel = (y: number, wheelDelta: number) => widget.handleMouse?.(headingClick({
			type: "wheel", button: "none", y, wheelDelta,
		}));
		widget.handleMouse?.(later);
		const first = widget.render(100);
		expect(first[11]).toContain("Hide 16   ↕ 1–4/16");
		expect(first[12]).toContain("task 13");
		expect(first.at(-2)).toContain("task 16");
		for (const row of [0, 1, 10, 11, 16]) expect(wheel(row, 1)).toBeUndefined();
		expect(wheel(12, 2)).toEqual({ handled: true });
		expect(widget.render(100)[11]).toContain("3–6/16");
		wheel(12, -2);
		for (const start of [5, 9, 13]) {
			wheel(15, 6);
			expect(widget.render(100)[11]).toContain(`↕ ${start}–`);
		}
		const end = widget.render(100);
		expect(end[11]).toBe("├─ ▾ Hide 16   ↕ 13–16/16");
		expect(end.at(-2)).toBe("└─ ○ task 28");
		for (const start of [9, 5, 1]) {
			wheel(12, -6);
			expect(widget.render(100)[11]).toContain(`↕ ${start}–`);
		}
		expect(widget.render(100)).toEqual(first);
		ui.getEditorText = () => "one\ntwo\nthree\nfour\nfive";
		const shorter = widget.render(100);
		const hide = shorter.findIndex((line) => line.includes("Hide"));
		expect(shorter.length).toBeLessThan(first.length);
		for (let i = 0; i < 20; i++) wheel(hide + 1, 6);
		expect(widget.render(100).at(-2)).toContain("task 28");
		ui.getEditorText = () => "";
		tui.terminal.rows = 50;
		expect(widget.render(100)[11]).toBe("├─ ▾ Hide 16");
		expect(wheel(12, 1)).toBeUndefined();
		widget.handleMouse?.(later);
		expect(widget.render(100)).toEqual(folded);
	});

	it("keeps a combined section scrollable when the focus row moves under the pointer", async () => {
		writeConfigFile(JSON.stringify({ maxWidgetLines: 3 }));
		const { widget, tui } = await setup([
			{ action: "create", tasks: ["a", "b", "c", "d", "e", "f"].map((subject) => ({ subject })) },
			{ action: "update", id: 1, status: "completed" },
		]);
		tui.terminal = { rows: 13 };
		const folded = widget.render(100);
		widget.handleMouse?.(headingClick({ y: 2 }));
		expect(widget.render(100).slice(2, -1)).toEqual(["├─ ✓ a", "├─ ○ b", "└─ ○ c"]);
		const wheel = headingClick({ type: "wheel", button: "none", y: 2, wheelDelta: 2 });
		widget.handleMouse?.(wheel);
		widget.handleMouse?.(wheel);
		expect(widget.render(100).slice(2, -1)).toEqual(["├─ ○ b", "├─ ○ e", "└─ ○ f"]);
		expect(widget.handleMouse?.({ ...wheel, wheelDelta: -2 })).toEqual({ handled: true });
		widget.handleMouse?.({ ...wheel, wheelDelta: -2 });
		expect(widget.render(100)[2]).toContain("✓ a");
		widget.handleMouse?.(headingClick({ y: 1 }));
		expect(widget.render(100)).toEqual(folded);
	});

	it("does not transfer expansion from active overflow to a new combined window", async () => {
		writeConfigFile(JSON.stringify({ maxWidgetLines: 4 }));
		const { widget, tool, ctx } = await setup([
			{ action: "create", tasks: ["a", "b", "c", "d"].map((subject) => ({ subject })) },
			{ action: "update", id: 1, status: "in_progress" },
			{ action: "update", id: 2, status: "in_progress" },
		]);
		widget.handleMouse?.(headingClick({ y: 2 }));
		expect(widget.render(120)[2]).toContain("Hide 3");
		await tool.execute?.("tc", { action: "update", id: 2, status: "completed" } as never, undefined, undefined, ctx as never);
		expect(widget.render(120)[3]).toContain("+2 more (1 pending)");
	});

	it("refreshes counts and drops click targets when overflow disappears or Pi expands all tools", async () => {
		writeConfigFile(JSON.stringify({ maxWidgetLines: 3 }));
		const { widget, ui, tool, ctx } = await setup([...twoTasks, { action: "create", subject: "c" }]);
		const marker = headingClick({ y: 2 });
		widget.handleMouse?.(marker);
		expect(widget.render(120)[2]).toContain("Hide 2");
		const change = async (status: string) =>
			tool.execute?.("tc", { action: "update", id: 3, status } as never, undefined, undefined, ctx as never);
		await change("completed");
		expect(widget.render(120)[4]).toContain("✓ c");
		widget.handleMouse?.(marker);
		expect(widget.render(120)[2]).toContain("… 2 later (1 pending)");
		widget.handleMouse?.(marker);
		ui.getToolsExpanded = () => true;
		expect(widget.render(120)[2]).toContain("○ b");
		expect(widget.handleMouse?.(marker)).toBeUndefined();
		ui.getToolsExpanded = () => false;
		expect(widget.render(120)[2]).toContain("… 2 later (1 pending)");
		await change("deleted");
		expect(widget.render(120)[2]).toContain("○ b");
		expect(widget.handleMouse?.(marker)).toBeUndefined();
	});
});

describe("TodoOverlay — header click toggles the panel", () => {
	it.each(["open", "collapsed"] as const)("only toggles from the displayed heading when %s", async (state) => {
		const { widget, overlay } = await setup(twoTasks);
		const collapsed = state === "collapsed";
		if (collapsed) overlay.toggleCollapse();
		const firstBlank = visibleWidth(widget.render(120)[0]);
		expect(widget.handleMouse?.(headingClick({ x: firstBlank }))).toBeUndefined();
		expect(isCollapsed(widget)).toBe(collapsed);
		expect(widget.handleMouse?.(headingClick({ x: firstBlank - 1 }))).toEqual({ handled: true });
		expect(isCollapsed(widget)).toBe(!collapsed);
	});

	it("uses the displayed columns after truncating a styled wide-character heading", async () => {
		vi.spyOn(i18n, "t").mockImplementation((key, fallback) => key === "overlay.heading" ? "待辦事項" : fallback);
		const theme = { ...identityTheme, fg: (_c: string, text: string) => `\x1b[36m${text}\x1b[39m` };
		const { widget } = await setup(twoTasks, theme);
		const width = 6;
		// The next wide glyph won't fit before the ellipsis, leaving column 5 blank.
		expect(stripTerminalSequences(widget.render(width)[0])).toBe("● 待…");
		expect(widget.handleMouse?.(headingClick({ width, x: 5 }))).toBeUndefined();
		expect(widget.handleMouse?.(headingClick({ width, x: 4 }))).toEqual({ handled: true });
		expect(isCollapsed(widget)).toBe(true);
	});

	it("expands once from the displayed hint and leaves the revealed task row alone", async () => {
		const { widget, overlay } = await setup(twoTasks);
		overlay.toggleCollapse();
		const firstBlank = visibleWidth(widget.render(120)[1]);
		expect(widget.handleMouse?.(headingClick({ x: firstBlank, y: 1 }))).toBeUndefined();
		expect(isCollapsed(widget)).toBe(true);
		const hint = headingClick({ x: firstBlank - 1, y: 1 });
		expect(widget.handleMouse?.(hint)).toEqual({ handled: true });
		// A repeat click with no intervening render must stay unhandled.
		expect(widget.handleMouse?.(hint)).toBeUndefined();
		expect(isCollapsed(widget)).toBe(false);
		expect(widget.handleMouse?.(hint)).toBeUndefined();
		expect(isCollapsed(widget)).toBe(false);
	});

	it("leaves the collapsed spacer and other input on the hint unhandled", async () => {
		const { widget, overlay } = await setup(twoTasks);
		overlay.toggleCollapse();
		widget.render(120);
		for (const event of [
			headingClick({ y: 2 }),
			headingClick({ y: 1, shift: true }),
			headingClick({ y: 1, button: "right" }),
			headingClick({ y: 1, type: "drag" }),
			headingClick({ y: 1, type: "wheel" }),
		]) {
			expect(widget.handleMouse?.(event)).toBeUndefined();
			expect(isCollapsed(widget)).toBe(true);
		}
	});

	it("ignores clicks on task rows", async () => {
		const { widget } = await setup(twoTasks);
		const result = widget.handleMouse?.(headingClick({ y: 1 }));
		expect(isCollapsed(widget)).toBe(false);
		expect(result).toBeUndefined();
	});

	it("ignores modified clicks", async () => {
		for (const modifier of ["shift", "alt", "ctrl"] as const) {
			const { widget } = await setup(twoTasks);
			const result = widget.handleMouse?.(headingClick({ [modifier]: true }));
			expect(isCollapsed(widget)).toBe(false);
			expect(result).toBeUndefined();
		}
	});

	it("ignores non-left buttons", async () => {
		for (const button of ["right", "middle"] as const) {
			const { widget } = await setup(twoTasks);
			const result = widget.handleMouse?.(headingClick({ button }));
			expect(isCollapsed(widget)).toBe(false);
			expect(result).toBeUndefined();
		}
	});

	it("ignores press, release, drag, move and wheel events", async () => {
		for (const type of ["press", "release", "drag", "move", "wheel"] as const) {
			const { widget } = await setup(twoTasks);
			const result = widget.handleMouse?.(headingClick({ type }));
			expect(isCollapsed(widget)).toBe(false);
			expect(result).toBeUndefined();
		}
	});

	it("can expand from the hint even when the keyboard shortcut is off", async () => {
		writeConfigFile(JSON.stringify({ collapseKey: "off" }));
		const { widget, tui } = await setup(twoTasks);
		widget.handleMouse?.(headingClick());
		expect(widget.render(120)[1]).toBe("└─ Click to expand");
		tui.mode = "regular";
		expect(widget.render(120)[1]).toBe("└─ collapsed");
		tui.mode = "fullscreen";
		widget.render(120);
		widget.handleMouse?.(headingClick({ y: 1 }));
		expect(isCollapsed(widget)).toBe(false);
	});

	it("advertises the configured shortcut and only offers a click in fullscreen", async () => {
		writeConfigFile(JSON.stringify({ collapseKey: "alt+o" }));
		const { widget, overlay, tui } = await setup(twoTasks);
		tui.mode = undefined;
		overlay.toggleCollapse();
		expect(widget.render(200)[1]).toBe("└─ alt+o to expand");
		tui.mode = "fullscreen";
		expect(widget.render(200)[1]).toBe("└─ Click to expand or press alt+o");
		tui.mode = "regular";
		expect(widget.render(200)[1]).toBe("└─ alt+o to expand");
	});

	it("toggles a collapsed panel back open from the same heading row", async () => {
		const { widget, overlay } = await setup(twoTasks);
		overlay.toggleCollapse(); // collapsed via the shortcut path
		expect(isCollapsed(widget)).toBe(true);
		widget.handleMouse?.(headingClick());
		expect(isCollapsed(widget)).toBe(false);
	});
});
