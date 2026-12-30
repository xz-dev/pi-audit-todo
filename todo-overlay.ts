/**
 * todo-overlay.ts — Persistent widget showing todo list above the editor.
 *
 * Lifecycle controller for Pi's `setWidget` contract: factory-form
 * registration in widgetContainerAbove, register-once + requestRender()
 * refresh, configurable compact layout (default 12 content rows plus a
 * trailing spacer), independent overflow sections, Pi tool-output expansion
 * awareness, auto-hide when empty, off when getMaxWidgetLines() is 0.
 *
 * Reads live state via `getRenderState()` (the ctx-less foreground slot) at render
 * time — NEVER `replayFromBranch` from `tool_execution_end` (branch is stale;
 * `message_end` runs after).
 */

import type { ExtensionUIContext, Theme } from "@earendil-works/pi-coding-agent";
import type { TuiAltScreen, TuiMouseEvent, TuiMouseEventResult } from "@earendil-works/pi-tui";
import { type TUI, truncateToWidth, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { COLLAPSE_KEY_OFF, getMaxWidgetLines, resolveCollapseKey } from "./config.ts";
import { formatStatusLabel, t } from "./state/i18n-bridge.ts";
import {
	KEEP_RECENT_COMPLETED,
	selectActivePartition,
	selectHasActive,
	selectOverlayLayout,
	selectOverlayTasks,
	selectShowTaskIds,
	selectTodoCounts,
	type TodoCounts,
} from "./state/selectors.ts";
import { getRenderState } from "./state/store.ts";
import type { Task } from "./tool/types.ts";
import { formatOverlayTaskLine } from "./view/format.ts";

const WIDGET_KEY = "rpiv-todos";

// English fallbacks for localized overlay chrome strings.
const OVERLAY_HEADING = "Todos";
const OVERLAY_MORE = "more";
const OVERLAY_EARLIER = "… {count} earlier";
const OVERLAY_LATER = "… {count} later";
const OVERLAY_PROCESSING = "processing";
const OVERLAY_HIDE = "Hide {count}";
const OVERLAY_EXPAND_HINT = "{key} to expand";
const OVERLAY_CLICK_TO_EXPAND = "Click to expand";
const OVERLAY_CLICK_OR_KEY = "Click to expand or press {key}";
const OVERLAY_COLLAPSED = "collapsed";

// One transcript row, the heading, both widget spacers, two editor borders and two footer rows.
const FIXED_ROWS = 8;
type Section = "earlier" | "later" | "active" | "combined";
type MouseTarget = { width: number; section?: Section } | { scroll: Section; size: number; limit: number };

function formatOverflowMarker(section: Section, { total, inProgress, pending }: TodoCounts): string {
	const label = section === "active" || section === "combined"
		? `+${total} ${t("overlay.more", OVERLAY_MORE)}`
		: t(`overlay.${section}`, section === "earlier" ? OVERLAY_EARLIER : OVERLAY_LATER).replace("{count}", String(total));
	const details = [];
	if (inProgress) details.push(`${inProgress} ${t("overlay.processing", OVERLAY_PROCESSING)}`);
	if (pending) details.push(`${pending} ${formatStatusLabel("pending")}`);
	return details.length ? `${label} (${details.join(", ")})` : label;
}

export class TodoOverlay {
	private uiCtx: ExtensionUIContext | undefined;
	private widgetRegistered = false;
	private tui: TUI | undefined;
	private collapsed = false;
	private openSections = new Map<Section, number>();
	private extraDockRows = 0;
	private readonly targets = new Map<number, MouseTarget>();

	setUICtx(ctx: ExtensionUIContext): void {
		// Identity-compare so repeat session_start handlers are idempotent;
		// on identity change (/reload) invalidate so update() re-registers.
		if (ctx !== this.uiCtx) {
			this.uiCtx = ctx;
			this.widgetRegistered = false;
			this.tui = undefined;
		}
	}

	update(): void {
		if (!this.uiCtx) return;
		const snapshot = getRenderState();
		const visible = selectOverlayTasks(snapshot, KEEP_RECENT_COMPLETED);

		if (visible.length === 0) {
			if (this.widgetRegistered) {
				this.uiCtx.setWidget(WIDGET_KEY, undefined);
				this.widgetRegistered = false;
				this.tui = undefined;
			}
			return;
		}

		if (!this.widgetRegistered) {
			this.uiCtx.setWidget(
				WIDGET_KEY,
				(tui, factoryTheme) => {
					this.tui = tui;
					this.targets.clear();
					this.openSections.clear();
					return {
						render: (width: number) => this.renderWidget(this.uiCtx?.theme ?? factoryTheme, width),
						invalidate: () => this.targets.clear(),
						handleMouse: (event: TuiMouseEvent) => this.handleMouse(event),
					};
				},
				{ placement: "aboveEditor" },
			);
			this.widgetRegistered = true;
		} else {
			this.tui?.requestRender();
		}
	}

	private bodyCapacity(width: number): number {
		const rows = this.tui?.terminal?.rows;
		if (this.tui?.mode !== "fullscreen" || !rows) return Infinity;
		// Pi's editor grows up to 30% of the screen (at least five lines). Bound work on large pastes.
		const maxLines = Math.max(5, Math.floor(rows * 0.3));
		const text = this.uiCtx?.getEditorText?.() ?? "";
		const lines = text ? wrapTextWithAnsi(text.slice(0, width * maxLines), Math.max(1, width - 2)).length : 1;
		// The editor captures viewport keys while its menu is open. Allow one row for the position indicator.
		const focused = (this.tui as TuiAltScreen).getFocusedComponent?.();
		const menu = focused?.capturesViewportInput && "getAutocompleteMaxVisible" in focused &&
			typeof focused.getAutocompleteMaxVisible === "function" ? focused.getAutocompleteMaxVisible() + 1 : 0;
		return Math.max(3, rows - FIXED_ROWS - Math.min(maxLines, lines) - menu);
	}

	private handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
		const target = this.targets.get(event.y);
		if (!target || event.shift || event.alt || event.ctrl) return undefined;
		if ("scroll" in target) {
			if (event.type !== "wheel" || !event.wheelDelta) return undefined;
			const offset = this.openSections.get(target.scroll) ?? 0;
			const step = Math.max(-target.size, Math.min(target.size, event.wheelDelta));
			this.openSections.set(target.scroll, Math.max(0, Math.min(target.limit, offset + step)));
			return { handled: true };
		}
		if (event.type !== "click" || event.button !== "left" || event.x < 0 || event.x >= target.width) return undefined;
		if (target.section) {
			if (!this.openSections.size && this.tui?.terminal) {
				// Account for other widgets below us. Exclude the transcript, heading and spacers.
				const available = event.screenY - event.y + event.height - 4;
				this.extraDockRows = Math.max(0, this.bodyCapacity(event.width) - available);
			}
			if (!this.openSections.delete(target.section)) this.openSections.set(target.section, 0);
			this.targets.clear();
			this.tui?.requestRender(true);
		} else {
			this.toggleCollapse();
		}
		return { handled: true };
	}

	toggleCollapse(): void {
		this.collapsed = !this.collapsed;
		this.targets.clear();
		this.openSections.clear();
		// Forced full redraw on the collapsed↔expanded height step, mirroring the
		// lane-dock's requestRender(shapeChanged); distinct from the non-forced
		// requestRender() refresh path in update().
		this.tui?.requestRender(true);
	}

	isRegistered(): boolean {
		return this.widgetRegistered;
	}

	private renderWidget(theme: Theme, width: number): string[] {
		// Rebuild hit targets every frame. Only sections still present can stay open.
		this.targets.clear();
		const previouslyOpen = this.openSections;
		this.openSections = new Map();
		const maxWidgetLines = getMaxWidgetLines();
		if (maxWidgetLines === 0) return [];

		const snapshot = getRenderState();
		const overlayTasks = selectOverlayTasks(snapshot, KEEP_RECENT_COMPLETED);
		if (overlayTasks.length === 0) return [];

		const overlayState = { tasks: overlayTasks, nextId: snapshot.nextId };
		const truncate = (line: string): string => truncateToWidth(line, width, "…");
		const counts = selectTodoCounts(overlayState);
		const hasActive = selectHasActive(overlayState);
		const showIds = selectShowTaskIds(overlayState);

		const canClick = this.tui?.mode === "fullscreen";
		const lines: string[] = [];
		const appendControl = (text: string, section?: Section) => {
			const line = truncate(text);
			if (canClick) this.targets.set(lines.length, { width: visibleWidth(line), section });
			lines.push(line);
		};
		const headingColor = hasActive ? "accent" : "dim";
		const headingIcon = hasActive ? "●" : "○";
		const headingText = `${t("overlay.heading", OVERLAY_HEADING)} (${counts.completed}/${counts.total})`;
		appendControl(`${theme.fg(headingColor, headingIcon)} ${theme.fg(headingColor, headingText)}`);

		// The hint reflects the current TUI mode and configured key at render time.
		if (this.collapsed) {
			const key = resolveCollapseKey();
			const hint =
				key === COLLAPSE_KEY_OFF
					? canClick
						? t("overlay.clickToExpand", OVERLAY_CLICK_TO_EXPAND)
						: t("overlay.collapsed", OVERLAY_COLLAPSED)
					: (canClick
							? t("overlay.clickOrKeyToExpand", OVERLAY_CLICK_OR_KEY)
							: t("overlay.expandHint", OVERLAY_EXPAND_HINT)
						).replace("{key}", key);
			appendControl(`${theme.fg("dim", "└─")} ${theme.fg("dim", hint)}`);
			return this.withTrailingSpacer(lines);
		}

		// Budget for content rows (heading + tasks/markers). The rendered widget is
		// one line taller — withTrailingSpacer() appends a blank row below the panel.
		// Pi's global tool-output expansion mode is read on every render so its
		// expand/collapse shortcut also expands this live widget. Optional chaining
		// preserves compatibility with hosts predating getToolsExpanded().
		const expanded = this.uiCtx?.getToolsExpanded?.() === true;
		const configured = Math.floor(maxWidgetLines) - 1;
		const capacity = this.bodyCapacity(width);
		// Leave a row for each side to open. A two-row window has only one marker.
		let bodyBudget = Math.min(configured, capacity);
		if (expanded) bodyBudget = overlayTasks.length;
		else if (overlayTasks.length > bodyBudget) bodyBudget = Math.min(bodyBudget, Math.max(2, capacity - 2));

		// Hoist active work unless the window only fits a task and one marker.
		// Global expansion uses natural order without markers.
		const { active, rest } =
			expanded || bodyBudget <= 2 ? { active: [], rest: overlayTasks } : selectActivePartition(overlayTasks);

		const appendTasks = (tasks: readonly Task[], scroll?: MouseTarget) => {
			for (const task of tasks) {
				if (scroll) this.targets.set(lines.length, scroll);
				lines.push(truncate(`${theme.fg("dim", "├─")} ${formatOverlayTaskLine(task, theme, showIds)}`));
			}
		};
		const appendSection = (section: Section, hidden: Task[], room: number, focus?: { at: number; task: Task }) => {
			if (!hidden.length) return 0;
			const offset = canClick ? previouslyOpen.get(section) : undefined;
			if (offset === undefined) {
				if (focus) appendTasks([focus.task]);
				const marker = formatOverflowMarker(section, selectTodoCounts({ tasks: hidden, nextId: snapshot.nextId }));
				const label = canClick ? `▸ ${marker}` : marker;
				appendControl(`${theme.fg("dim", "├─")} ${theme.fg(canClick ? "accent" : "dim", label)}`, section);
				return 0;
			}

			const size = Math.min(Math.max(1, room), hidden.length);
			const limit = hidden.length - size;
			const start = Math.min(offset, limit);
			this.openSections.set(section, start);
			const hide = t("overlay.hide", OVERLAY_HIDE).replace("{count}", String(hidden.length));
			const range = limit ? `   ↕ ${start + 1}–${start + size}/${hidden.length}` : "";
			appendControl(`${theme.fg("dim", "├─")} ${theme.fg("accent", `▾ ${hide}${range}`)}`, section);
			const rows = hidden.slice(start, start + size);
			// Keep the focus task visible in sequence, but exclude it from the hidden count.
			if (focus) rows.splice(Math.max(0, focus.at - start), 0, focus.task);
			appendTasks(rows, limit ? { scroll: section, size, limit } : undefined);
			return size;
		};

		const spare = capacity - bodyBudget - this.extraDockRows;
		const activeLimit = bodyBudget - 2;
		if (active.length > 0 && active.length > activeLimit) {
			appendTasks(active.slice(0, activeLimit));
			appendSection("active", active.slice(activeLimit).concat(rest), spare + 1);
		} else {
			appendTasks(active);
			const restBudget = bodyBudget - active.length;
			const layout = selectOverlayLayout({ tasks: rest, nextId: snapshot.nextId }, restBudget);
			const before = rest.slice(0, layout.hiddenBefore);
			const after = rest.slice(rest.length - layout.hiddenAfter);
			if (before.length && after.length && restBudget < 3) {
				appendSection("combined", before.concat(after), spare, { at: before.length, task: layout.visible[0] });
			} else {
				const reserveLater = after.length && previouslyOpen.has("later") ? 1 : 0;
				const shown = appendSection("earlier", before, spare - reserveLater);
				appendTasks(layout.visible);
				appendSection("later", after, spare - shown);
			}
		}
		const last = lines.length - 1;
		lines[last] = lines[last].replace("├─", "└─");
		return this.withTrailingSpacer(lines);
	}

	/**
	 * Append a trailing blank line so the overlay isn't flush against the
	 * editor box. Pi's host adds a leading spacer above the widget but none
	 * below, which leaves the last "└─" row (or the "+N more" summary) glued
	 * to the input box. The empty string gives the "Todos" panel a little
	 * breathing room.
	 */
	private withTrailingSpacer(lines: string[]): string[] {
		if (lines.length === 0) return lines;
		lines.push("");
		return lines;
	}

	dispose(): void {
		if (this.uiCtx) this.uiCtx.setWidget(WIDGET_KEY, undefined);
		this.widgetRegistered = false;
		this.tui = undefined;
		this.uiCtx = undefined;
		this.targets.clear();
		this.openSections.clear();
		this.collapsed = false;
	}
}
