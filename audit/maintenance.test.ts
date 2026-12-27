import type { SessionEntry } from "@earendil-works/pi-coding-agent";
import { expect, it } from "vitest";
import type { Task } from "../tool/types.ts";
import { createActivityDomain, WorkClock } from "./activity.ts";
import { evidence, makePrompt, parseChoices } from "./decision.ts";
import {
	ANSWER_ENTRY,
	type CheckCursor,
	CLOCK_ENTRY,
	collectTargets,
	dueChecks,
	dueItems,
	type History,
	newActivations,
	nextCheckpoint,
	REVIEW_ENTRY,
	replayAudit,
	SETTLED_ENTRY,
	WORK_CHECK_INTERVAL_MS,
	WORK_LIMIT_MS,
} from "./history.ts";

const extra = (id: string, customType: string, data: unknown): SessionEntry => ({
	id,
	parentId: null,
	timestamp: "2026-01-01T00:00:00Z",
	type: "custom",
	customType,
	data,
});
const item = (id: number, status: Task["status"] = "pending"): Task => ({ id, status, subject: `Task ${id}` });
const board = (id: string, tasks: Task[], action = "update") =>
	extra(id, "rpiv-todo-state", { action, tasks, nextId: tasks.length + 1, params: {} });

function cursor(partial: Partial<CheckCursor> = {}): CheckCursor {
	return { loops: 0, workMs: 0, omissionLoops: 0, ...partial };
}

function history(partial: Partial<History> = {}): History {
	return {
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
		...partial,
	};
}

it("derives loop, work and omission checks from handled cursors without recording them", () => {
	const origin = cursor();
	expect(dueChecks(history(), 0, origin)).toEqual({ items: false, omission: undefined });
	expect(dueChecks(history(), 0, origin, true)).toEqual({ items: true, omission: undefined });

	expect(dueChecks(history({ loops: 29 }), 0, origin).items).toBe(false);
	expect(dueChecks(history({ loops: 30 }), 0, origin).items).toBe(true);
	expect(dueChecks(history({ loops: 30 }), 0, cursor({ loops: 30 })).items).toBe(false);
	expect(dueChecks(history({ loops: 60 }), 0, cursor({ loops: 30 })).items).toBe(true);
	// A resume cursor at 467 does not treat 468 as the absolute grid; 480 does.
	expect(dueChecks(history({ loops: 468 }), 0, cursor({ loops: 467, omissionLoops: 467 })).items).toBe(false);
	expect(dueChecks(history({ loops: 480 }), 0, cursor({ loops: 467, omissionLoops: 467 })).items).toBe(true);

	const ten = WORK_CHECK_INTERVAL_MS;
	expect(dueChecks(history(), ten - 1, origin).items).toBe(false);
	expect(dueChecks(history(), ten, origin).items).toBe(true);
	expect(dueChecks(history(), 30 * 60_000 + 1, cursor({ workMs: 30 * 60_000 })).items).toBe(false);
	expect(dueChecks(history(), 40 * 60_000, cursor({ workMs: 30 * 60_000 })).items).toBe(true);
	expect(dueChecks(history(), 36 * 60_000, cursor({ workMs: 36 * 60_000 })).items).toBe(false);
	expect(dueChecks(history(), 40 * 60_000, cursor({ workMs: 36 * 60_000 })).items).toBe(true);

	const empty = (loops: number, start = 0) => history({ loops, emptyPeriod: { id: "empty", loops: start } });
	expect(dueChecks(empty(9), 0, origin).omission).toBeUndefined();
	expect(dueChecks(empty(10), 0, origin).omission).toEqual({ id: "empty", loops: 0 });
	expect(dueChecks(empty(24), 0, cursor({ omissionLoops: 10 })).omission).toBeUndefined();
	expect(dueChecks(empty(25), 0, cursor({ omissionLoops: 10 })).omission).toEqual({ id: "empty", loops: 0 });
	expect(dueChecks(empty(39), 0, cursor({ omissionLoops: 25 })).omission).toBeUndefined();
	expect(dueChecks(empty(40), 0, cursor({ omissionLoops: 25 })).omission).toEqual({ id: "empty", loops: 0 });
	expect(dueChecks(empty(51, 42), 0, cursor({ loops: 42, omissionLoops: 42 })).omission).toBeUndefined();
	expect(dueChecks(empty(52, 42), 0, cursor({ loops: 42, omissionLoops: 42 })).omission).toEqual({
		id: "empty",
		loops: 42,
	});
	expect(dueChecks(history({ loops: 40, emptyPeriod: undefined }), 0, origin).omission).toBeUndefined();

	const frozen = cursor();
	dueChecks(empty(40), ten, frozen, true);
	expect(frozen).toEqual(origin);
});

it("detects distinct new activation identities starting at two active, not unchanged membership", () => {
	expect(newActivations([], [1])).toEqual([]);
	expect(newActivations([1], [1, 2])).toEqual([2]);
	expect(newActivations([1], [1, 2, 3])).toEqual([2, 3]);
	expect(newActivations([1, 2], [1, 3])).toEqual([3]);
	expect(newActivations([2, 1], [1, 2])).toEqual([]);
});

const settled = (at: string, ...ids: number[]) =>
	extra(`settled-${at}`, SETTLED_ENTRY, { generation: "initial", ids, track: true });
const active = (id: number) => item(id, "in_progress");

it("folds loops 18, 19 and 20 into the next absolute checkpoint with its final active group", () => {
	let checkpoint = nextCheckpoint(17);
	expect(checkpoint).toBe(30);
	const path: SessionEntry[] = [];
	const checks: number[][] = [];
	for (const loop of [18, 19, 20, 30]) {
		const ids = [18, 19, 20, 30].filter((id) => id <= loop);
		path.push(board(`board-${loop}`, ids.map(active)), settled(String(loop), ...ids));
		if (loop >= checkpoint) {
			checks.push([...collectTargets({ ...replayAudit(path), loops: loop }, 0).concurrent]);
			checkpoint = nextCheckpoint(loop);
		}
	}
	expect(checks).toEqual([[18, 19, 20, 30]]);
	expect(checkpoint).toBe(60);
	expect(nextCheckpoint(467)).toBe(480);
});

it("combines due and surviving active revisions, drops a transient activation, and includes a replacement at two active", () => {
	const initial = [board("old", [active(1), item(2), item(3), item(4)]), settled("initial", 1)];
	const pair = [...initial, board("pair", [active(1), active(2), item(3), item(4)]), settled("pair", 1, 2)];
	expect([...collectTargets(replayAudit(pair), 0).concurrent]).toEqual([1, 2]);
	const shrink = [...pair, board("shrink", [active(1), item(2), item(3), item(4)]), settled("shrink", 1)];
	expect([...collectTargets(replayAudit(shrink), 0).concurrent]).toEqual([]);
	const covered = [
		...pair,
		extra("covered", ANSWER_ENTRY, {
			generation: "initial",
			anchor: "settled-pair",
			group: [
				[1, "old"],
				[2, "pair"],
			],
			covered: [
				[1, "old"],
				[2, "pair"],
			],
			observations: [],
		}),
	];
	expect([...collectTargets(replayAudit(covered), 0).concurrent]).toEqual([]);
	const replacement = [
		...covered,
		board("replace", [active(1), item(2), active(3), item(4)]),
		settled("replace", 1, 3),
	];
	const view = replayAudit(replacement);
	expect([...view.activations]).toEqual([3]);
	const atLimit = collectTargets({ ...view, loops: 30 }, WORK_LIMIT_MS);
	expect([...atLimit.periodic]).toEqual([]);
	expect([...atLimit.concurrent]).toEqual([1, 3]);
	const overdue = collectTargets({ ...view, loops: 31 }, WORK_LIMIT_MS);
	expect([...overdue.periodic]).toEqual([1, 2, 3, 4]);
	expect([...new Set([...overdue.periodic, ...overdue.concurrent])]).toEqual([1, 2, 3, 4]);
});

it("distinguishes item revisions, strict boundaries, no-ops and unchanged terminal reviews", () => {
	const old = [item(1), item(2, "in_progress"), item(3, "completed"), item(4, "deleted")];
	const later = [old[0], { ...old[1], description: "updated alone" }, old[2], old[3]];
	const start = [board("old", old), extra("clock", CLOCK_ENTRY, 100), board("new", later), board("identical", later)];
	const view = replayAudit(start);
	expect(view.items.get(2)?.revision).toBe("new");
	expect(view.items.get(1)?.revision).toBe("old");
	expect(dueItems(view, WORK_LIMIT_MS)).toEqual([]);
	expect(dueItems(view, WORK_LIMIT_MS + 1).map((x) => x.task.id)).toEqual([1, 3, 4]);
	expect(dueItems({ ...view, loops: 30 }, 100)).toEqual([]);
	expect(dueItems({ ...view, loops: 31 }, 100).map((x) => x.task.id)).toEqual([1, 2, 3, 4]);
	const laterView = replayAudit([
		...start,
		extra("clock2", CLOCK_ENTRY, WORK_LIMIT_MS + 1),
		extra(
			"accept",
			REVIEW_ENTRY,
			[1, 3, 4].map((id) => ({ id, revision: "old", loops: 0, workMs: WORK_LIMIT_MS + 1 })),
		),
	]);
	expect(dueItems(laterView, WORK_LIMIT_MS + 2)).toEqual([]);
	expect(dueItems(laterView, WORK_LIMIT_MS * 2 + 2).map((x) => x.task.id)).toEqual([1, 2]);
	const cleared = replayAudit([...start, board("clear", [], "clear"), board("same-ids", old)]);
	expect(cleared.generation).toBe("clear");
	expect(cleared.items.get(1)?.revision).toBe("same-ids");
});

it("counts union-of-work, pauses when everyone is idle and resumes a restored clock", () => {
	const activity = createActivityDomain({});
	let now = 100;
	const clock = new WorkClock(200, () => now);
	const off = activity.subscribe((state) => clock.setBusy(state));
	const main = {};
	const child = {};
	activity.observe(main, true);
	now += 1_000;
	activity.observe(child, true);
	now += 10_000;
	activity.observe(main, false);
	now += 4_000;
	activity.observe(child, false);
	now += 3_600_000;
	expect(clock.at()).toBe(15_200);
	off();
});

it.each(["These TODO items need periodic maintenance.", "New parallel activity. Account for the entire active set."])(
	"gives the reviewer contrasting active-work cases: %s",
	(trigger) => {
		const prompt = makePrompt([item(1, "in_progress")], [1], trigger, new Map());
		expect(prompt).toContain(trigger);
		expect(prompt).toContain("observing a still-running job qualifies");
		expect(prompt).toContain("cite a fresh original record");
		expect(prompt).toContain("propose status pending and addBlockedBy");
		expect(prompt).toContain("Waiting is not grounds for an active keep");
		expect(prompt).toContain("return unverified and name the missing fact");
		expect(prompt).toContain("identify both portions; never create tasks");
		expect(prompt).toContain('"kind":"keep|update|delete|unverified"');
	},
);

it("keeps the latest user requirement visible when reviewing pending work after a long detour", () => {
	const refs = evidence([]);
	refs.set("request", { role: "user", text: "Skip packaging. Keep client acceptance." });
	for (let i = 0; i < 35; i++) refs.set(`a${i}`, { role: "assistant", text: `Document example ${i}.` });
	const prompt = makePrompt([item(1)], [1], "Periodic maintenance", refs);
	expect(prompt).toContain("Skip packaging. Keep client acceptance.");
	expect(prompt).toContain("Document example 34.");
	expect(prompt).not.toContain("Document example 0.");
	expect(prompt).toMatch(/followUp[\s\S]+scope[\s\S]+result[\s\S]+blocker[\s\S]+timing/);
	expect(prompt).toMatch(/scope:.*requirements changed.*another task covers part or all/i);
	expect(prompt).toMatch(/timing:.*without a milestone.*exclude .*deliberate deferrals and planned waits/i);
});

it("uses original, in-window evidence only for active keeps", () => {
	const assistant = (id: string, text: string): SessionEntry => ({
		id,
		parentId: null,
		timestamp: "",
		type: "message",
		message: { role: "assistant", content: [{ type: "text", text }], stopReason: "stop", timestamp: 0 } as Extract<
			SessionEntry,
			{ type: "message" }
		>["message"],
	});
	const refs = evidence([
		assistant("old", "Task #1 test job is running."),
		extra("receipt", "pi-audit-todo", "Task #1 kept"),
		assistant("fresh", "Task #1 test job is running; now on suite 2."),
	]);
	const board = [item(1, "in_progress"), item(2), item(3, "completed")];
	const decision = (id: number, sources: string[]) => ({ id, kind: "keep", reason: "Record is accurate", sources });
	const order = new Map([
		["old", 0],
		["cutoff-not-a-message", 1],
		["fresh", 2],
	]);
	const isFresh = (_id: number, ref: string) => (order.get(ref) ?? -1) > order.get("cutoff-not-a-message")!;
	const check = (sources: string[]) =>
		parseChoices(
			{ items: [decision(1, sources), decision(2, []), decision(3, [])] },
			[1, 2, 3],
			board,
			refs,
			() => true,
			isFresh,
		)?.map((choice) => choice.kind);
	for (const sources of [[], ["old"], ["receipt"], ["after-anchor"]]) {
		expect(check(sources)).toEqual(["unverified", "keep", "keep"]);
	}
	expect(check(["fresh"])).toEqual(["keep", "keep", "keep"]);
	const prompt = makePrompt(board, [1], "Review", refs, new Map([[1, "cutoff-not-a-message"]]), isFresh);
	expect(prompt).toContain('[[1,{"after":"cutoff-not-a-message","candidates":["fresh"]}]]');
	expect(prompt).toContain('"old",{"role":"assistant"'); // Older records remain available as context.
});

it("requires exact item IDs and trusted original sources for operations", () => {
	const board = [item(1), item(2)];
	const refs = new Map([
		["u", { role: "user" as const, text: "Remove #1" }],
		["a", { role: "assistant" as const, text: "#2 completed" }],
	]);
	const keep = { id: 2, kind: "keep", reason: "Waiting on the configured dependency", sources: [] };
	const remove = { id: 1, kind: "delete", reason: "The user removed this work", sources: ["u"] };
	expect(parseChoices({ items: [remove, keep] }, [1, 2], board, refs)).toHaveLength(2);
	expect(parseChoices({ items: [remove, keep] }, [1, 2], board, refs, () => false)).toBeUndefined();
	const complete = {
		id: 1,
		kind: "update",
		reason: "The report names the whole item",
		sources: ["a"],
		patch: { status: "completed" },
	};
	expect(parseChoices({ items: [complete, keep] }, [1, 2], board, refs)).toBeUndefined();
	const reported = new Map(refs);
	reported.set("a", { role: "assistant", text: "Task #1 completed." });
	expect(parseChoices({ items: [complete, keep] }, [1, 2], board, reported)).toHaveLength(2);
	reported.set("a", { role: "assistant", text: "Task #1 not completed." });
	expect(parseChoices({ items: [complete, keep] }, [1, 2], board, reported)).toBeUndefined();
	expect(parseChoices({ items: [{ ...remove, sources: ["a"] }, keep] }, [1, 2], board, refs)).toBeUndefined();
	const unrelated = new Map(refs);
	unrelated.set("new-user", { role: "user", text: "Please explain the dependencies in the board." });
	expect(
		parseChoices({ items: [{ ...remove, sources: ["new-user"] }, keep] }, [1, 2], board, unrelated),
	).toBeUndefined();
	expect(parseChoices({ items: [remove, keep] }, [1, 2], board, unrelated)).toBeUndefined();
	expect(
		parseChoices(
			{ items: [{ ...remove, sources: ["new-user"], kind: "update", patch: { status: "in_progress" } }, keep] },
			[1, 2],
			board,
			unrelated,
		),
	).toBeUndefined();
	expect(parseChoices({ items: [keep, keep] }, [1, 2], board, refs)).toBeUndefined();
	expect(
		parseChoices({ items: [{ ...remove, kind: "update", patch: { id: 2 } }, keep] }, [1, 2], board, refs),
	).toBeUndefined();
});
