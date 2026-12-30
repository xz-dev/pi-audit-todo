import type { SessionEntry } from "@earendil-works/pi-coding-agent";
import { createTaskReplay } from "../state/replay.ts";
import type { Task } from "../tool/types.ts";
import { evidence } from "./decision.ts";

export const CLOCK_ENTRY = "pi-audit-todo:clock";
export const SETTLED_ENTRY = "pi-audit-todo:settled";
export const REVIEW_ENTRY = "pi-audit-todo:review";
export const ANSWER_ENTRY = "pi-audit-todo:answer";
export const DELAY_ENTRY = "pi-audit-todo:delay";
export const CHECK_INTERVAL = 30;
export const LOOP_LIMIT = 30;
export const WORK_LIMIT_MS = 30 * 60 * 1000;
export const ACTIVE_THRESHOLD = 2;

export interface Baseline {
	loops: number;
	workMs: number;
}
export interface ItemRevision extends Baseline {
	task: Task;
	revision: string;
	created: string;
	activeSince?: string;
	activeCutoff?: string;
}
export interface Reviewed extends Baseline {
	id: number;
	revision: string;
	evidenceCutoff?: string;
	keepReason?: string;
}
export type ActiveGroup = [id: number, activeSince: string][];
export interface Observation {
	id: number;
	revision: string;
	dependencies: [id: number, revision: string | null][];
	group: ActiveGroup;
	after: string | null;
	frontier: string | null;
}
export interface EmptyPeriod {
	id: string | null;
	loops: number;
}
export interface History extends Baseline {
	emptyPeriod?: EmptyPeriod;
	items: Map<number, ItemRevision>;
	reviews: Map<number, Reviewed>;
	settled?: { generation: string; ids: readonly number[] };
	activations: Set<number>;
	covered: Map<number, string>;
	observations: Map<number, Observation>;
	delay?: Baseline;
	generation: string;
	user?: string;
	hasOpenLoop: boolean;
	closedAnchor?: string;
}

export function ordinaryLoop(entry: SessionEntry): boolean {
	if (entry.type !== "message" || entry.message.role !== "assistant") return false;
	const msg = entry.message;
	return (
		(msg.stopReason === "stop" || msg.stopReason === "toolUse") &&
		!msg.errorMessage &&
		msg.content.some((part) => part.type === "toolCall" || (part.type === "text" && !!part.text.trim()))
	);
}

const count = (x: unknown): x is number => typeof x === "number" && Number.isSafeInteger(x) && x >= 0;
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

export function activeGroup(history: History): ActiveGroup {
	return [...history.items.values()]
		.flatMap(({ task, activeSince }) => (activeSince ? [[task.id, activeSince] as [number, string]] : []))
		.sort(([a], [b]) => a - b);
}

export function dependencyRevisions(history: History, item: ItemRevision): Observation["dependencies"] {
	return [...(item.task.blockedBy ?? [])]
		.sort((a, b) => a - b)
		.map((id) => [id, history.items.get(id)?.revision ?? null]);
}

function sameWindow(history: History, observation: Observation, order: ReadonlyMap<string, number>): boolean {
	const item = history.items.get(observation.id);
	return (
		!!item &&
		item.revision === observation.revision &&
		same(observation.dependencies, dependencyRevisions(history, item)) &&
		observation.after === (item.activeSince ? (activeEvidenceAfter(item, order) ?? null) : item.created)
	);
}

function replayState() {
	const out: History = {
		loops: 0,
		workMs: 0,
		items: new Map(),
		reviews: new Map(),
		generation: "initial",
		activations: new Set(),
		covered: new Map(),
		observations: new Map(),
		hasOpenLoop: false,
		emptyPeriod: { id: null, loops: 0 },
	};
	return {
		out,
		pendingCalls: new Map<string, Set<string>>(),
		drainInOpenLoop: undefined as string | undefined,
		readBoard: createTaskReplay(),
		unfinished: 0,
		order: new Map<string, number>(),
		originalThrough: new Map<string, string | null>(),
		frontier: null as string | null,
	};
}

/** Canonical commits beat delayed tool results. Entry IDs distinguish identical tasks recreated after clear. */
function appendAudit(state: ReturnType<typeof replayState>, entries: readonly SessionEntry[]): History {
	const { out, pendingCalls, readBoard, order, originalThrough } = state;
	let { drainInOpenLoop, unfinished, frontier } = state;
	function observeBoard(id: string, unfinished: boolean) {
		if (unfinished) {
			out.emptyPeriod = undefined;
			drainInOpenLoop = undefined;
		} else if (!out.emptyPeriod && drainInOpenLoop === undefined) {
			if (pendingCalls.size) drainInOpenLoop = id;
			else out.emptyPeriod = { id, loops: out.loops };
		}
	}
	// An answer appended later can refer to any earlier evidence anchor.
	const original = evidence(entries);
	const isOpen = (task: Task) => task.status === "pending" || task.status === "in_progress";
	for (const entry of entries) {
		order.set(entry.id, order.size);
		if (original.has(entry.id)) frontier = entry.id;
		originalThrough.set(entry.id, frontier);
		if (entry.type === "message") {
			const msg = entry.message;
			if (msg.role === "assistant" && ordinaryLoop(entry)) {
				const calls = new Set(msg.content.flatMap((part) => (part.type === "toolCall" ? [part.id] : [])));
				if (calls.size) {
					for (const id of calls) pendingCalls.set(id, calls);
				} else {
					out.loops++;
				}
			} else if (msg.role === "toolResult") {
				const calls = pendingCalls.get(msg.toolCallId);
				if (calls) {
					// Count this turn at its own closure, even if another turn still prevents a safe fork.
					pendingCalls.delete(msg.toolCallId);
					calls.delete(msg.toolCallId);
					if (!calls.size) out.loops++;
				}
			}
			if (msg.role === "user" && !("source" in msg && msg.source === "extension")) out.user = entry.id;
		}
		// Tool blocks may be emitted with stop as well as toolUse. Metadata does not close them.
		if (!pendingCalls.size) {
			out.closedAnchor = entry.id;
			if (drainInOpenLoop !== undefined) {
				out.emptyPeriod = { id: drainInOpenLoop, loops: out.loops };
				drainInOpenLoop = undefined;
			}
		}
		if (entry.type === "custom") {
			if (entry.customType === CLOCK_ENTRY && count(entry.data)) out.workMs = Math.max(out.workMs, entry.data);
			if (entry.customType === SETTLED_ENTRY && entry.data && typeof entry.data === "object") {
				const { generation, ids, track } = entry.data as { generation?: unknown; ids?: unknown; track?: unknown };
				if (
					generation === out.generation &&
					Array.isArray(ids) &&
					ids.every(count) &&
					same(
						[...ids].sort((a, b) => a - b),
						activeGroup(out).map(([id]) => id),
					)
				) {
					const prior = out.settled?.generation === generation ? out.settled.ids : [];
					if (track === true) {
						for (const id of newActivations(prior, ids)) out.activations.add(id);
					}
					out.settled = { generation, ids };
				}
			}
			const data = entry.data && typeof entry.data === "object" ? (entry.data as Record<string, unknown>) : {};
			if (
				entry.customType === DELAY_ENTRY &&
				data.generation === out.generation &&
				count(data.loops) &&
				count(data.workMs) &&
				data.loops <= out.loops &&
				data.workMs <= out.workMs
			) {
				out.delay = { loops: data.loops, workMs: data.workMs };
			}
			if (entry.customType === ANSWER_ENTRY && data.generation === out.generation) {
				const { anchor, observations, group, covered } = data;
				if (typeof anchor !== "string") continue;
				const admission = order.get(anchor);
				if (admission === undefined || admission >= order.get(entry.id)!) continue;
				const active = activeGroup(out);
				// The final group may shrink and revisions may change, but its periods must already exist at admission.
				const groupAtAdmission = active.every(([, since]) => (order.get(since) ?? Infinity) <= admission);
				if (Array.isArray(covered) && same(group, active) && groupAtAdmission && out.activations.size > 0) {
					const next = new Map<number, string>();
					for (const row of covered) {
						if (!Array.isArray(row) || row.length !== 2 || typeof row[1] !== "string") break;
						const item = out.items.get(row[0]);
						if (!item?.activeSince || item.revision !== row[1]) break;
						next.set(row[0], row[1]);
					}
					if (next.size === covered.length) {
						for (const [id, revision] of next) out.covered.set(id, revision);
						if (active.every(([id]) => out.covered.get(id) === out.items.get(id)?.revision)) {
							out.activations.clear();
							out.covered.clear();
						}
					}
				}
				if (Array.isArray(observations)) {
					for (const row of observations) {
						if (
							!row ||
							!count(row.id) ||
							!Array.isArray(row.group) ||
							(row.group.length > 0 &&
								(!groupAtAdmission || !same(row.group, active) || !active.some(([id]) => id === row.id))) ||
							!sameWindow(out, row, order)
						)
							continue;
						const latest = originalThrough.get(anchor);
						const after = order.get(row.after) ?? Number.POSITIVE_INFINITY;
						const seen = latest && order.get(latest)! > after ? latest : null;
						if ((order.get(row.revision) ?? Number.POSITIVE_INFINITY) > admission || row.frontier !== seen)
							continue;
						out.observations.set(row.id, {
							id: row.id,
							revision: row.revision,
							dependencies: row.dependencies,
							group: row.group,
							after: row.after,
							frontier: row.frontier,
						});
					}
				}
			}
			if (entry.customType === REVIEW_ENTRY && Array.isArray(entry.data)) {
				for (const review of entry.data) {
					const item = review && out.items.get(review.id);
					if (
						item &&
						count(review.id) &&
						item.revision === review.revision &&
						count(review.loops) &&
						count(review.workMs)
					) {
						out.reviews.set(review.id, {
							...review,
							keepReason: typeof review.keepReason === "string" ? review.keepReason : undefined,
							loops: Math.min(out.loops, review.loops),
							workMs: Math.min(out.workMs, review.workMs),
						});
						if (item.activeSince !== undefined) {
							// Legacy reviews have no anchor; their receipt is a conservative cutoff.
							out.items.set(review.id, {
								...item,
								activeCutoff: typeof review.evidenceCutoff === "string" ? review.evidenceCutoff : entry.id,
							});
						}
					}
				}
			}
		}
		const change = readBoard(entry, out.items);
		if (!change) continue;
		if (change.kind === "clear") {
			unfinished = 0;
			observeBoard(entry.id, false);
			out.generation = entry.id;
			out.items.clear();
			out.reviews.clear();
			out.activations.clear();
			out.covered.clear();
			out.observations.clear();
			out.delay = undefined;
			out.settled = undefined;
			continue;
		}
		const previous = out.items;
		const snapshot = change.kind === "snapshot";
		if (snapshot) {
			out.items = new Map();
			unfinished = 0;
		}
		for (const task of change.rows) {
			const prior = previous.get(task.id);
			if (!snapshot && prior && isOpen(prior.task)) unfinished--;
			if (isOpen(task)) unfinished++;
			// Only legacy snapshots include unchanged rows. Preserve their original revision semantics.
			if (snapshot && prior && same(prior.task, task)) {
				out.items.set(task.id, prior);
				continue;
			}
			const active = task.status === "in_progress";
			if (active !== (prior?.activeSince !== undefined)) {
				out.covered.clear();
				out.activations.delete(task.id);
			}
			out.items.set(task.id, {
				task,
				created: prior?.created ?? entry.id,
				revision: entry.id,
				...(active && {
					activeSince: prior?.activeSince ?? entry.id,
					activeCutoff: prior?.activeCutoff,
				}),
				loops: out.loops,
				workMs: out.workMs,
			});
		}
		if (snapshot) {
			for (const [id, item] of previous) {
				if (out.items.has(id)) continue;
				if (item.activeSince) out.covered.clear();
				out.activations.delete(id);
				out.reviews.delete(id);
			}
		}
		observeBoard(entry.id, unfinished > 0);
	}
	state.drainInOpenLoop = drainInOpenLoop;
	state.unfinished = unfinished;
	state.frontier = frontier;
	// A claimed inquiry retains this view. Filter only the view, not the ongoing replay.
	const observations = new Map(out.observations);
	for (const [id, row] of observations) if (!sameWindow(out, row, order)) observations.delete(id);
	return {
		...out,
		items: new Map(out.items),
		reviews: new Map(out.reviews),
		activations: new Set(out.activations),
		covered: new Map(out.covered),
		observations,
		hasOpenLoop: pendingCalls.size > 0,
	};
}

export function replayAudit(entries: readonly SessionEntry[]): History {
	return appendAudit(replayState(), entries);
}

/** Keep only this owner's current branch. Pi returns fresh arrays of stable session entries. */
export function createAuditReplay() {
	let cache: { prefix: SessionEntry[]; state: ReturnType<typeof replayState>; view: History } | undefined;
	return (entries: readonly SessionEntry[]): History => {
		if (cache && (entries.length < cache.prefix.length || !cache.prefix.every((entry, i) => entries[i] === entry))) {
			cache = undefined;
		}
		if (cache && entries.length === cache.prefix.length) return cache.view;
		const prefix = cache?.prefix ?? [];
		const state = cache?.state ?? replayState();
		// Do not reuse partially advanced state if replay throws.
		cache = undefined;
		const suffix = entries.slice(prefix.length);
		const view = appendAudit(state, suffix);
		for (const entry of suffix) prefix.push(entry);
		cache = { prefix, state, view };
		return view;
	};
}

export function activeEvidenceAfter(item: ItemRevision, order: ReadonlyMap<string, number>): string | undefined {
	if (item.activeSince === undefined) return undefined;
	if (item.activeCutoff === undefined) return order.has(item.activeSince) ? item.activeSince : undefined;
	const start = order.get(item.activeSince);
	const cutoff = order.get(item.activeCutoff);
	return start !== undefined && cutoff !== undefined && cutoff >= start ? item.activeCutoff : undefined;
}

export function activeIds(history: History): number[] {
	return [...history.items.values()].filter(({ task }) => task.status === "in_progress").map(({ task }) => task.id);
}

export function newActivations(prior: readonly number[], current: readonly number[]): number[] {
	return current.length >= ACTIVE_THRESHOLD ? current.filter((id) => !prior.includes(id)) : [];
}

export function nextCheckpoint(value: number, interval = CHECK_INTERVAL): number {
	return interval * (Math.floor(value / interval) + 1);
}

export function omissionCheckDue(emptyLoops: number, interval = CHECK_INTERVAL, previousEmptyLoops = emptyLoops - 1): boolean {
	const spacing = Math.ceil(interval / 2);
	return emptyLoops >= 10 && 10 + Math.floor((emptyLoops - 10) / spacing) * spacing > previousEmptyLoops;
}

/** Interval of the absolute work-time check grid. */
export const WORK_CHECK_INTERVAL_MS = 10 * 60 * 1000;

/** Branch-local totals at the last automatic check actually handled. They are cursors, not queued requests. */
export interface CheckCursor {
	loops: number;
	workMs: number;
	omissionLoops: number;
}

/**
 * Derives which checks are due at a main start from current totals and handled-check cursors.
 * It crosses absolute 30-loop and 10-minute grids and the current empty period's 10/25/40/... schedule.
 * Calling it records nothing; an unhandled check stays due until a later start handles it.
 */
export function dueChecks(history: History, workMs: number, cursor: CheckCursor, initial = false) {
	const items =
		initial ||
		nextCheckpoint(cursor.loops) <= history.loops ||
		nextCheckpoint(cursor.workMs, WORK_CHECK_INTERVAL_MS) <= workMs;
	const period = history.emptyPeriod;
	const omission =
		period && omissionCheckDue(history.loops - period.loops, CHECK_INTERVAL, cursor.omissionLoops - period.loops)
			? period
			: undefined;
	return { items, omission };
}

export function collectTargets(history: History, workMs: number) {
	const periodic = new Set(dueItems(history, workMs).map(({ task }) => task.id));
	const active = activeGroup(history);
	const group = history.activations.size && active.length >= ACTIVE_THRESHOLD ? active : [];
	const concurrent = new Set(
		group.flatMap(([id]) => (history.covered.get(id) === history.items.get(id)?.revision ? [] : [id])),
	);
	return { periodic, concurrent, group };
}

export function reviewBaseline(history: History, item: ItemRevision): Baseline | undefined {
	const review = history.reviews.get(item.task.id);
	if (!review || review.revision !== item.revision) return item;
	if (item.task.status === "completed" || item.task.status === "deleted") return undefined;
	return { loops: Math.max(review.loops, item.loops), workMs: Math.max(review.workMs, item.workMs) };
}

export function canBatchAtNextGrid(history: History, workMs: number, cursor: CheckCursor, selected: Set<number>): boolean {
	// The crossed grid bounds the wait even if the other clock stops advancing.
	const loopsLeft = nextCheckpoint(cursor.loops) - history.loops;
	const timeLeft = nextCheckpoint(cursor.workMs, WORK_CHECK_INTERVAL_MS) - workMs;
	if ((loopsLeft > 0) === (timeLeft > 0)) return false;
	if (loopsLeft <= -CHECK_INTERVAL / 2 || loopsLeft > CHECK_INTERVAL / 2) return false;
	if (timeLeft <= -WORK_CHECK_INTERVAL_MS / 2 || timeLeft > WORK_CHECK_INTERVAL_MS / 2) return false;
	const projected = dueItems(history, workMs + Math.max(0, timeLeft), history.loops + Math.max(0, loopsLeft));
	return projected.some(({ task }) => !selected.has(task.id));
}

export function dueItems(history: History, workMs: number, loops = history.loops): ItemRevision[] {
	return [...history.items.values()].filter((item) => {
		const base = reviewBaseline(history, item);
		return base && (loops - base.loops > LOOP_LIMIT || workMs - base.workMs > WORK_LIMIT_MS);
	});
}
