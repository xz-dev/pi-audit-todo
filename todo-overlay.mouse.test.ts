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
	const tui: { mode?: TUI["mode"]; requestRender: () => void } = { mode: "fullscreen", requestRender: vi.fn() };
	const widget = factory(tui, theme);
	widget.render(120);
	return { widget, tui, overlay };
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
