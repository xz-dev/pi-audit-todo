import type { Task, TaskDetails, TaskStatus } from "../tool/types.ts";
import { EMPTY_STATE, type TaskState } from "./state.ts";

const TASK_STATUSES: ReadonlySet<unknown> = new Set<TaskStatus>(["pending", "in_progress", "completed", "deleted"]);

const optional = (value: unknown, valid: (v: unknown) => boolean): boolean => value === undefined || valid(value);
const isString = (v: unknown): boolean => typeof v === "string";

function isTask(value: unknown): value is Task {
	if (!value || typeof value !== "object") return false;
	const t = value as Record<string, unknown>;
	return (
		Number.isSafeInteger(t.id) &&
		typeof t.subject === "string" &&
		TASK_STATUSES.has(t.status) &&
		optional(t.description, isString) &&
		optional(t.activeForm, isString) &&
		optional(t.owner, isString) &&
		optional(t.completedSeq, Number.isSafeInteger) &&
		optional(t.blockedBy, (v) => Array.isArray(v) && v.every((id) => Number.isSafeInteger(id))) &&
		optional(t.metadata, (v) => typeof v === "object" && v !== null)
	);
}

/**
 * Discriminator for `details` envelopes that match the persisted `TaskDetails`
 * shape, down to every task. Defensive — a snapshot from an older or corrupt
 * session (e.g. a `tasks[]` another extension truncated with a marker string)
 * is skipped whole, so replay keeps the last valid one.
 */
export function isTaskDetails(value: unknown): value is TaskDetails {
	if (!value || typeof value !== "object") return false;
	const v = value as Record<string, unknown>;
	return (
		!("delta" in v || "affected" in v) &&
		Array.isArray(v.tasks) &&
		(v.action !== "clear" || v.tasks.length === 0) &&
		v.tasks.every(isTask) &&
		Number.isSafeInteger(v.nextId)
	);
}

interface BoardChange {
	kind: "snapshot" | "delta" | "clear";
	rows: Task[];
	nextId: number;
}

function readDelta(value: unknown, nextId: number, current: ReadonlyMap<number, unknown>): BoardChange | undefined {
	if (!value || typeof value !== "object") return;
	const data = value as Record<string, unknown>;
	const { delta, rows } = data;
	if ("tasks" in data || "affected" in data || data.error) return;
	if (!Array.isArray(rows) || !rows.every(isTask) || !Number.isSafeInteger(data.nextId)) return;
	if (rows.some((row) => row.id < 1)) return;
	switch (delta) {
		case "clear":
			if (rows.length === 0 && data.nextId === 1) return { kind: "clear", rows, nextId: 1 };
			return;
		case "create":
			if (!rows.length || data.nextId !== nextId + rows.length) return;
			if (rows.some((row, i) => row.id !== nextId + i || current.has(row.id) || row.status !== "pending")) return;
			return { kind: "delta", rows, nextId: nextId + rows.length };
		case "update":
		case "delete":
			if (rows.length !== 1 || data.nextId !== nextId || !current.has(rows[0].id)) return;
			if (delta === "delete" && rows[0].status !== "deleted") return;
			return { kind: "delta", rows, nextId };
	}
}

/** One reader per branch. Only valid custom commits supersede legacy tool results,
 * which may arrive late. Keep state/ free of runtime imports from the tool layer. */
export function createTaskReplay() {
	let canonical = false;
	let nextId = EMPTY_STATE.nextId;
	return (entry: unknown, current: ReadonlyMap<number, unknown>): BoardChange | undefined => {
		const e = entry as {
			type?: string;
			customType?: string;
			data?: unknown;
			message?: { role?: string; toolName?: string; details?: unknown; isError?: boolean };
		};
		const native = e?.type === "custom" && e.customType === "rpiv-todo-state";
		if (!native) {
			if (canonical || e?.type !== "message" || e.message?.role !== "toolResult") return;
			if (e.message.toolName !== "todo" || e.message.isError) return;
		}
		const data = native ? e.data : e.message?.details;
		let change: BoardChange | undefined;
		if (isTaskDetails(data) && !data.error) {
			change = { kind: data.action === "clear" ? "clear" : "snapshot", rows: data.tasks, nextId: data.nextId };
		} else if (native) {
			change = readDelta(data, nextId, current);
		}
		if (!change) return;
		canonical = native;
		nextId = change.nextId;
		return change;
	};
}

/** Map replacement preserves creation order. Clone once, not after every commit. */
export function replayFromBranch(ctx: { sessionManager: { getBranch(): Iterable<unknown> } }): TaskState {
	const read = createTaskReplay();
	const tasks = new Map<number, Task>();
	let nextId = EMPTY_STATE.nextId;
	for (const entry of ctx.sessionManager.getBranch()) {
		const change = read(entry, tasks);
		if (!change) continue;
		if (change.kind !== "delta") tasks.clear();
		for (const task of change.rows) tasks.set(task.id, task);
		nextId = change.nextId;
	}
	return { tasks: Array.from(tasks.values(), (task) => ({ ...task })), nextId };
}
