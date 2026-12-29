import type { SessionEntry, SessionMessageEntry } from "@earendil-works/pi-coding-agent";
import { expect, it } from "vitest";
import { createActivityDomain } from "./activity.ts";
import { evidence } from "./decision.ts";
import {
	ANSWER_ENTRY,
	activeEvidenceAfter,
	activeGroup,
	activeIds,
	CLOCK_ENTRY,
	collectTargets,
	createAuditReplay,
	dueItems,
	omissionCheckDue,
	REVIEW_ENTRY,
	replayAudit,
	SETTLED_ENTRY,
	WORK_LIMIT_MS,
} from "./history.ts";

function checkPrefixes(entries: SessionEntry[]) {
	const read = createAuditReplay();
	const views = entries.map((_, index) => read(entries.slice(0, index + 1)));
	// Compare after all appends: previously claimed views must not have advanced with the reader.
	for (const [index, view] of views.entries()) {
		expect(view, entries[index].id).toEqual(replayAudit(entries.slice(0, index + 1)));
	}
}

it("counts each ordinary tool turn only after all its own results close it", () => {
	const message = (id: string, value: SessionMessageEntry["message"]): SessionMessageEntry => ({
		id,
		parentId: null,
		timestamp: "",
		type: "message",
		message: value,
	});
	const turn = (id: string, calls: string[], stopReason: "toolUse" | "stop" = "toolUse") =>
		message(id, {
			role: "assistant",
			stopReason,
			timestamp: 0,
			content: calls.map((call) => ({ type: "toolCall", id: call, name: "wait", arguments: {} })),
		} as SessionMessageEntry["message"]);
	const result = (id: string, call: string) =>
		message(id, {
			role: "toolResult",
			toolCallId: call,
			toolName: "wait",
			content: [],
			isError: false,
			timestamp: 0,
		});
	const partial = [turn("batch", ["first", "second"]), result("one-result", "first")];
	expect(replayAudit(partial)).toMatchObject({ loops: 0, hasOpenLoop: true });
	const laterOpen = [...partial, turn("later", ["third"], "stop")];
	expect(replayAudit(laterOpen).loops).toBe(0);
	const later = [...laterOpen, result("later-result", "third")];
	expect(replayAudit(later)).toMatchObject({ loops: 1, hasOpenLoop: true });
	const closed = [...later, result("last-result", "second"), result("duplicate-result", "second")];
	expect(replayAudit(closed)).toMatchObject({ loops: 2, hasOpenLoop: false });
	checkPrefixes(closed);
});

it("replays a new empty period at the closure of the loop draining the board", () => {
	const snapshot = (id: string, status?: "pending" | "in_progress" | "completed" | "deleted"): SessionEntry => ({
		id, parentId: null, timestamp: "", type: "custom", customType: "rpiv-todo-state",
		data: { action: status ? "update" : "clear", tasks: status ? [{ id: 1, subject: "Fix", status }] : [], nextId: 2 },
	});
	const turn = (id: string, tool = false): SessionEntry => ({
		id, parentId: null, timestamp: "", type: "message",
		message: {
			role: "assistant", timestamp: 0, stopReason: tool ? "toolUse" : "stop",
			content: tool ? [{ type: "toolCall", id: "finish", name: "todo", arguments: {} }] : [{ type: "text", text: "Working" }],
		} as SessionMessageEntry["message"],
	});
	const before = Array.from({ length: 41 }, (_, i) => turn(String(i + 1)));
	expect(replayAudit(before).emptyPeriod).toEqual({ id: null, loops: 0 });
	const draining = [...before, snapshot("pending", "pending"), turn("42", true), snapshot("drain", "completed")];
	expect(replayAudit(draining)).toMatchObject({ loops: 41, hasOpenLoop: true });
	expect(replayAudit(draining).emptyPeriod).toBeUndefined();
	const closed: SessionEntry[] = [...draining, {
		id: "result", parentId: null, timestamp: "", type: "message",
		message: { role: "toolResult", toolCallId: "finish", toolName: "todo", content: [], isError: false, timestamp: 0 },
	}];
	expect(replayAudit(closed).emptyPeriod).toEqual({ id: "drain", loops: 42 });
	const later = [...closed, turn("43"), snapshot("terminal-edit", "deleted"), snapshot("clear")];
	expect(replayAudit(later).emptyPeriod).toEqual({ id: "drain", loops: 42 });
	const refilled = [...later, snapshot("refill", "in_progress"), turn("44")];
	expect(replayAudit(refilled).emptyPeriod).toBeUndefined();
	checkPrefixes(refilled);
	expect(replayAudit([...refilled, snapshot("drain-again")]).emptyPeriod).toEqual({ id: "drain-again", loops: 44 });
});

it("uses a fixed first wait and scales only the repeat spacing with the normal checkpoint", () => {
	const due = (start: number, interval: number) => Array.from({ length: 71 }, (_, i) => i)
		.filter((loop) => omissionCheckDue(loop - start, interval));
	expect(due(0, 30)).toEqual([10, 25, 40, 55, 70]);
	expect(due(42, 30)).toEqual([52, 67]);
	expect(due(0, 60)).toEqual([10, 40, 70]);
});

it("reads nested native commits once and ignores old tool results and unrelated branch receipts", () => {
	const task = { id: 1, subject: "Nested task", status: "pending" };
	const nested = {
		id: "n",
		parentId: null,
		timestamp: "",
		type: "custom",
		customType: "rpiv-todo-state",
		data: { action: "create", tasks: [task], nextId: 2 },
	} as const;
	const delayed = {
		id: "t",
		parentId: "n",
		timestamp: "",
		type: "message",
		message: {
			role: "toolResult",
			toolName: "todo",
			isError: false,
			details: nested.data,
			content: [],
			toolCallId: "call",
			timestamp: 0,
		},
	} as SessionEntry;
	const active = { ...nested, id: "a", data: { ...nested.data, tasks: [{ ...task, status: "in_progress" }] } };
	const clock = { ...nested, id: "clock", customType: CLOCK_ENTRY, data: WORK_LIMIT_MS + 1 };
	const review = {
		...nested,
		id: "r",
		customType: REVIEW_ENTRY,
		data: [{ id: 1, revision: "a", workMs: WORK_LIMIT_MS + 1, loops: 0 }],
	};
	const branch = [nested, active, delayed, clock, review];
	checkPrefixes(branch);
	const read = createAuditReplay();
	const left = read(branch);
	expect(left.items.get(1)).toMatchObject({ created: "n", revision: "a" });
	expect(activeIds(left)).toEqual([1]);
	expect(dueItems(left, left.workMs)).toEqual([]);
	// Replace an interior entry in place, retaining its ID and the branch tip.
	branch[1] = { ...nested, id: active.id };
	expect(read(branch)).toEqual(replayAudit(branch));
	const right = read([nested, delayed, clock, review]);
	expect(read([])).toEqual(replayAudit([]));
	expect(read([nested, active, delayed, clock, review])).toEqual(left);
	expect(activeIds(right)).toEqual([]);
	expect(right.reviews.size).toBe(0);
	expect(dueItems(right, right.workMs).map((x) => x.task.id)).toEqual([1]);
});

it("keeps active cutoffs branch-local across edits and resets them only on a new active period", () => {
	const entry = (id: string, customType: string, data: unknown): SessionEntry => ({
		id,
		parentId: null,
		timestamp: "",
		type: "custom",
		customType,
		data,
	});
	const state = (id: string, status: "pending" | "in_progress", description = "", action = "update") =>
		entry(id, "rpiv-todo-state", {
			action,
			nextId: 2,
			tasks: action === "clear" ? [] : [{ id: 1, subject: "Build", status, description }],
		});
	const review = (id: string, revision: string, evidenceCutoff?: string, keepReason?: unknown) =>
		entry(id, REVIEW_ENTRY, [{ id: 1, revision, loops: 0, workMs: 0, evidenceCutoff, keepReason }]);
	const pending = state("create", "pending");
	const active = state("active", "in_progress");
	const legacy = review("legacy", "active");
	const edited = state("edited", "in_progress", "metadata changed");
	const anchor = entry("anchor", CLOCK_ENTRY, 10);
	const fresh = review("new", "edited", "anchor");
	const initial = [pending, active, legacy, edited];
	const cutoff = (branch: SessionEntry[]) => {
		const item = replayAudit(branch).items.get(1)!;
		return activeEvidenceAfter(item, new Map(branch.map(({ id }, index) => [id, index])));
	};
	expect(replayAudit(initial).items.get(1)).toMatchObject({ activeSince: "active", revision: "edited" });
	expect(cutoff(initial)).toBe("legacy");
	const branch = [...initial, anchor, fresh];
	expect(cutoff(branch)).toBe("anchor");
	const reason = "Build still running";
	const withReason = [...initial, anchor, review("new", "edited", "anchor", reason)];
	expect(cutoff(withReason)).toBe("anchor");
	expect(replayAudit(withReason).reviews.get(1)).toEqual({ ...replayAudit(branch).reviews.get(1), keepReason: reason });
	expect(evidence(withReason).size).toBe(0);
	const malformed = [...initial, anchor, review("new", "edited", "anchor", 42)];
	expect(replayAudit(malformed).reviews).toEqual(replayAudit(branch).reviews);
	expect(cutoff([...initial, anchor, review("wrong", "other-revision", "anchor", reason)])).toBe("legacy");
	expect(cutoff([...initial, fresh])).toBeUndefined(); // A discarded anchor is not usable.
	expect(cutoff([...initial, anchor, review("other", "other-revision", "anchor")])).toBe("legacy");
	expect(cutoff([...branch, state("wait", "pending"), state("resume", "in_progress")])).toBe("resume");
	expect(cutoff([...branch, state("clear", "pending", "", "clear"), state("reused", "in_progress")])).toBe("reused");
});

it("replays only branch-local activation demand, coverage and the admitted original evidence frontier", () => {
	const entry = (id: string, customType: string, data: unknown): SessionEntry => ({
		id,
		parentId: null,
		timestamp: "",
		type: "custom",
		customType,
		data,
	});
	const board = (
		id: string,
		tasks: { id: number; status: string; subject: string; blockedBy?: number[] }[],
		action = "update",
	) => entry(id, "rpiv-todo-state", { action, nextId: 3, tasks });
	const settled = (id: string, ids: number[], track?: boolean) =>
		entry(id, SETTLED_ENTRY, { generation: "initial", ids, track });
	const text = (id: string) =>
		({
			id,
			parentId: null,
			timestamp: "",
			type: "message",
			message: {
				role: "assistant",
				timestamp: 0,
				stopReason: "stop",
				content: [{ type: "text", text: "Original progress." }],
			},
		}) as SessionEntry;
	const first = { id: 1, status: "in_progress", subject: "First" };
	const waiting = { id: 2, status: "in_progress", subject: "Second", blockedBy: [1] };
	const both = board("both", [first, waiting]);
	const saved = [board("first", [first]), settled("legacy", [1])];
	const fork = [...saved, both];
	// Old settled markers never fabricate work (nor accepted evidence).
	const legacy = replayAudit([...fork, settled("legacy-pair", [1, 2])]);
	expect([...legacy.activations]).toEqual([]);
	expect(legacy.reviews.size).toBe(0);
	const branch = [...fork, settled("malformed-group", [2, 2], true), settled("tracked", [1, 2], true), text("seen")];
	const pending = replayAudit(branch);
	expect(activeGroup(pending)).toEqual([
		[1, "first"],
		[2, "both"],
	]);
	expect([...pending.activations]).toEqual([2]);
	expect([...collectTargets(pending, 0).concurrent]).toEqual([1, 2]);
	const observation = {
		id: 2,
		revision: "both",
		after: "both",
		dependencies: [[1, "first"]],
		group: activeGroup(pending),
		frontier: "seen",
	};
	const answer = {
		generation: "initial",
		anchor: "seen",
		group: observation.group,
		covered: [[1, "first"]],
		observations: [observation],
	};
	const selected = [...branch, text("arrived-in-flight"), entry("answer", ANSWER_ENTRY, answer)];
	checkPrefixes(selected);
	const read = replayAudit(selected);
	expect(read.observations.get(2)).toEqual(observation);
	expect(read.reviews.size).toBe(0);
	expect([...collectTargets(read, 0).concurrent]).toEqual([2]);
	expect([...collectTargets(read, WORK_LIMIT_MS + 1).periodic]).toEqual([1, 2]);
	expect(replayAudit(branch).observations.size).toBe(0); // Sibling path never saw the answer.
	const malformed = [
		{ ...answer, anchor: "foreign-anchor" },
		{ ...answer, observations: [{ ...observation, frontier: "arrived-in-flight" }] },
		{ ...answer, observations: [{ ...observation, frontier: null }] },
		{ ...answer, observations: [{ ...observation, dependencies: [[1, "foreign-revision"]] }] },
	];
	for (const [i, invalid] of malformed.entries()) {
		const view = replayAudit([...branch, text("arrived-in-flight"), entry(`invalid-${i}`, ANSWER_ENTRY, invalid)]);
		expect(view.observations.size).toBe(0);
		expect(view.reviews.size).toBe(0);
	}
	for (const covered of [answer.covered, [...answer.covered, [2, "both"]]]) {
		const absentAtAnchor = replayAudit([
			...branch,
			entry("too-early", ANSWER_ENTRY, { ...answer, anchor: "legacy", covered, observations: [] }),
		]);
		expect([...absentAtAnchor.activations]).toEqual([2]);
		expect([...collectTargets(absentAtAnchor, 0).concurrent]).toEqual([1, 2]);
	}
	const staleGroupObservation = replayAudit([
		...branch,
		entry("too-early-observation", ANSWER_ENTRY, {
			...answer,
			anchor: "legacy",
			observations: [{ ...observation, id: 1, revision: "first", dependencies: [], after: "first", frontier: null }],
		}),
	]);
	expect(staleGroupObservation.observations.size).toBe(0);

	const auditWrite = board("audit-write", [first, { ...waiting, subject: "More precise" }]);
	const updatedCoverage = {
		...answer,
		covered: [
			[1, "first"],
			[2, "audit-write"],
		],
		observations: [],
	};
	const settledByAudit = replayAudit([
		...branch,
		auditWrite,
		entry("settled-by-audit", ANSWER_ENTRY, updatedCoverage),
	]);
	expect(settledByAudit.items.get(2)).toMatchObject({ activeSince: "both", revision: "audit-write" });
	expect(settledByAudit.activations.size).toBe(0);

	const shrink = [...branch, board("shrink", [{ ...first, status: "completed" }, waiting])];
	expect([...replayAudit(shrink).activations]).toEqual([2]);
	const shrunkByAudit = replayAudit([
		...shrink,
		entry("shrunk-by-audit", ANSWER_ENTRY, {
			...answer,
			group: [[2, "both"]],
			covered: [[2, "both"]],
			observations: [],
		}),
	]);
	expect(shrunkByAudit.activations.size).toBe(0);

	const reactivated = [
		...branch,
		board("pause", [first, { ...waiting, status: "pending" }]),
		settled("paused", [1], true),
		board("resume", [first, waiting]),
		settled("resumed", [1, 2], true),
	];
	const wrongPeriod = replayAudit([
		...reactivated,
		entry("wrong-period", ANSWER_ENTRY, {
			...updatedCoverage,
			group: activeGroup(replayAudit(reactivated)),
			covered: [
				[1, "first"],
				[2, "resume"],
			],
		}),
	]);
	expect([...wrongPeriod.activations]).toEqual([2]);
	expect([...collectTargets(wrongPeriod, 0).concurrent]).toEqual([1, 2]);

	const dependencyChanged = replayAudit([
		...selected,
		board("dependency-edited", [{ ...first, subject: "Real edit" }, waiting]),
	]);
	expect(dependencyChanged.observations.size).toBe(0);
	expect([...collectTargets(dependencyChanged, 0).concurrent]).toEqual([1, 2]);
	const reused = replayAudit([
		...selected,
		board("clear", [], "clear"),
		board("reuse-ids", [first, waiting]),
		entry("late-answer", ANSWER_ENTRY, answer),
		entry("stale-revision", ANSWER_ENTRY, { ...answer, generation: "clear" }),
	]);
	expect(reused.items.get(2)?.revision).toBe("reuse-ids");
	expect(reused.observations.size).toBe(0);
	expect(reused.reviews.size).toBe(0);
	expect(reused.activations.size).toBe(0);
	expect([...collectTargets(reused, WORK_LIMIT_MS + 1).periodic]).toEqual([1, 2]);
});

it("uses an isolated activity transport; a child reports and disconnects without touching Continue's declaration", async () => {
	const env = { PI_EXTENSION_UTILS_PROCESS_DOMAIN: "some other extension" };
	const main = createActivityDomain(env);
	let child: ReturnType<typeof createActivityDomain> | undefined;
	try {
		await main.open();
		child = createActivityDomain({ ...env });
		await child.open();
		expect(child.isClient).toBe(true);
		child.observe({}, true);
		await expect.poll(() => main.busy).toBe(true);
		await child.close();
		child = undefined;
		await expect.poll(() => main.busy).toBe(false);
		expect(env.PI_EXTENSION_UTILS_PROCESS_DOMAIN).toBe("some other extension");
	} finally {
		await child?.close();
		await main.close();
	}
});

it("keeps delta history equivalent to snapshots through active edits, reviews, drain, clear and id reuse", () => {
	const entry = (id: string, data: unknown, customType = "rpiv-todo-state"): SessionEntry => ({
		id, parentId: null, timestamp: "", type: "custom", customType, data,
	});
	const first = { id: 1, subject: "first", status: "in_progress" };
	const second = { id: 2, subject: "second", status: "pending", blockedBy: [1] };
	const third = { id: 3, subject: "third", status: "pending" };
	const active = { ...second, status: "in_progress" };
	const edited = { ...active, description: "updated" };
	const done = { ...edited, status: "completed", completedSeq: 1 };
	const deleted = { ...first, status: "deleted" };
	const last = { ...third, status: "completed", completedSeq: 2 };
	const history = (deltas: boolean) => {
		const write = (id: string, action: string, rows: unknown[], tasks: unknown[]) =>
			entry(id, { ...(deltas ? { delta: action, rows } : { action, tasks }), nextId: tasks.length + 1 });
		return [
			entry("base", { action: "update", tasks: [first], nextId: 2 }),
			write("batch", "create", [second, third], [first, second, third]),
			write("start", "update", [active], [first, active, third]),
			entry("tracking", { generation: "initial", ids: [1, 2], track: true }, SETTLED_ENTRY),
			entry("review", [{ id: 2, revision: "start", loops: 0, workMs: 0 }], REVIEW_ENTRY),
			write("edit", "update", [edited], [first, edited, third]),
			entry("answer", {
				generation: "initial", anchor: "edit", group: [[1, "base"], [2, "start"]], covered: [[2, "edit"]],
				observations: [{ id: 2, revision: "edit", after: "review", dependencies: [[1, "base"]], group: [], frontier: null }],
			}, ANSWER_ENTRY),
			write("delete", "delete", [deleted], [deleted, edited, third]),
			write("done", "update", [done], [deleted, done, third]),
			write("drain", "update", [last], [deleted, done, last]),
			write("reset", "clear", [], []),
			write("reuse", "create", [{ ...first, status: "pending" }], [{ ...first, status: "pending" }]),
		];
	};
	const deltas = history(true);
	const snapshots = history(false);
	checkPrefixes(deltas);
	checkPrefixes(snapshots);
	for (let i = 1; i <= deltas.length; i++) {
		expect(replayAudit(deltas.slice(0, i)), deltas[i - 1].id).toEqual(replayAudit(snapshots.slice(0, i)));
	}
	expect(replayAudit(deltas.slice(0, 7)).observations.has(2)).toBe(true);
	expect(replayAudit(deltas.slice(0, 8)).observations.size).toBe(0);
	expect(replayAudit(deltas.slice(0, 10)).emptyPeriod).toEqual({ id: "drain", loops: 0 });
	expect(replayAudit(deltas).generation).toBe("reset");
	expect(replayAudit(deltas).items.get(1)?.created).toBe("reuse");
});

it("does not reread legacy board snapshots on repeated checks or append-only updates", () => {
	const read = createAuditReplay();
	let reads = 0;
	const branch: SessionEntry[] = Array.from({ length: 1778 }, (_, i) => ({
		id: `board-${i}`, parentId: null, timestamp: "", type: "custom", customType: "rpiv-todo-state",
		get data() {
			reads++;
			return { action: "update", tasks: [{ id: 1, subject: `Edit ${i}`, status: "pending" }], nextId: 2 };
		},
	}));
	const claimed = read(branch);
	expect(reads).toBeGreaterThan(0);
	reads = 0;
	read([...branch]);
	branch.push({ id: "clock", parentId: null, timestamp: "", type: "custom", customType: CLOCK_ENTRY, data: 123 });
	expect(read(branch).workMs).toBe(123);
	expect(claimed.workMs).toBe(0);
	expect(reads).toBe(0);
});
