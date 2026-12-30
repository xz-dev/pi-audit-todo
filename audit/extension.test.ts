import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAssistantMessageEventStream, fauxProvider, getCurrentTools } from "@earendil-works/pi-ai";
import { ModelRuntime, SessionManager, type ExtensionUIContext, type SessionEntry, type SessionMessageEntry } from "@earendil-works/pi-coding-agent";
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import { createMockCtx, createMockPi } from "@juicesharp/rpiv-test-utils";
import {
	createPrivateRuntime,
	type PrivateChildSession,
	type PrivateInquiryInput,
	type PrivateRuntime,
	runPrivateInquiry,
} from "pi-extension-utils/private-inquiry";
import { afterEach, expect, it, vi } from "vitest";
import { evictSession, getState, replaceState } from "../state/store.ts";
import type { Task } from "../tool/types.ts";
import { createActivityDomain } from "./activity.ts";
import type { AuditDecision } from "./decision.ts";
import { installTodoAudit } from "./extension.ts";
import { ANSWER_ENTRY, activeGroup, CLOCK_ENTRY, DELAY_ENTRY, REVIEW_ENTRY, replayAudit, WORK_LIMIT_MS } from "./history.ts";

const MINUTE = 60_000;

const model = fauxProvider({ provider: "faux", models: [{ id: "script" }] }).getModel();
const historyStamp = "2026-01-01T00:00:00.000Z";
const row = (id: number, status: Task["status"] = "pending"): Task => ({ id, subject: `item ${id}`, status });
const keep = (id: number, sources: string[] = []) => ({
	id,
	kind: "keep",
	reason: `Item ${id} still represents acknowledged work`,
	sources,
});

const unverified = (id: number, reason: string) => ({ id, kind: "unverified", reason, sources: [] });

function requested(opts: PrivateInquiryInput<AuditDecision>): number[] {
	const ids = opts.prompt("result.json").match(/each of these IDs: ([\d, ]+)\./)?.[1];
	return ids ? ids.split(", ").map(Number) : [];
}

function deferred<T>() {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((done) => {
		resolve = done;
	});
	return { promise, resolve };
}

async function flush() {
	for (let i = 0; i < 10; i++) await Promise.resolve();
}

function harness(enabled = true, liveRuntime?: () => Promise<PrivateRuntime>) {
	const branch: SessionEntry[] = [];
	const sid = "audit-test";
	let id = 0;
	let working = false;
	let workMs = 0;
	let advanceAfterSample = 0;
	let answer: (options: PrivateInquiryInput<AuditDecision>) => unknown | Promise<unknown> = () => undefined;
	const remote = {};
	const activity = createActivityDomain({});
	const createRuntime = vi.fn<() => Promise<PrivateRuntime>>(async () => ({
		fork: vi.fn().mockRejectedValue(new Error("Unexpected native call in scripted-decision test")),
		dispose: vi.fn(),
	}));
	const run = vi.fn(async (opts: PrivateInquiryInput<AuditDecision>) => {
		if (liveRuntime) return runPrivateInquiry(opts);
		opts.prompt("result.json");
		if (!opts.isCurrent()) return { kind: "cancelled" as const };
		const verdict = opts.validate(await answer(opts));
		return verdict.valid
			? { kind: "decision" as const, sessionId: "private", decision: verdict.value, reconsidered: false }
			: {
					kind: "decision-failed" as const,
					error: opts.correction(verdict.error, "result.json"),
					sessionId: "private",
					reconsidered: false,
				};
	});
	const nextEntry = () => ({ id: `e${++id}`, parentId: branch.at(-1)?.id ?? null, timestamp: historyStamp });
	const { pi, captured } = createMockPi({
		appendEntry: vi.fn((customType, data) => {
			branch.push({ ...nextEntry(), type: "custom", customType, data });
		}),
	});
	const ctx = createMockCtx({ sessionId: sid, branch, model, mode: "tui", hasUI: true });
	Object.assign(ctx, { isIdle: () => !working });
	Object.assign(ctx.sessionManager, { getEntry: (key: string) => branch.find((entry) => entry.id === key) });
	const refresh = vi.fn(async () => {});
	const beforeCommit = installTodoAudit(pi, refresh, {
		enabled,
		now: () => {
			const sample = workMs;
			workMs += advanceAfterSample;
			advanceAfterSample = 0;
			return sample;
		},
		activity: Object.assign(activity, { open: async () => {}, close: async () => {} }),
		createRuntime: liveRuntime ?? createRuntime,
		run,
		onEvaluate: (evaluation) => evaluations.push(evaluation),
	});
	const emit = async (name: string, ev = {}) => {
		for (const handle of captured.events.get(name) ?? []) await handle(ev, ctx);
	};
	const user = (content: string) => {
		const e = {
			...nextEntry(),
			type: "message",
			message: { role: "user", content, timestamp: 0 },
		} as SessionMessageEntry;
		branch.push(e);
		return e.id;
	};
	const openTool = (text = "", stopReason: "stop" | "toolUse" = "toolUse") => {
		const header = nextEntry();
		branch.push({
			...header,
			type: "message",
			message: {
				role: "assistant",
				stopReason,
				timestamp: 0,
				content: [
					...(text ? [{ type: "text", text }] : []),
					{ type: "toolCall", id: header.id, name: "wait", arguments: {} },
				],
			},
		} as SessionMessageEntry);
		return header.id;
	};
	const closeTool = (toolCallId: string) =>
		branch.push({
			...nextEntry(),
			type: "message",
			message: {
				role: "toolResult",
				toolCallId,
				toolName: "wait",
				timestamp: 0,
				content: [],
				isError: false,
			},
		});
	const turnEnd = (messageEntryId: string) => emit("turn_end", { messageEntryId, outcome: "completed" });
	const evaluations: Array<{ loops: number; workMs: number; items: boolean; omission: boolean }> = [];
	return {
		branch,
		pi,
		ctx,
		commands: captured.commands,
		run,
		refresh,
		emit,
		openTool,
		closeTool,
		turnEnd,
		requests: () => run.mock.calls.map(([opts]) => requested(opts)),
		/** Automatic eligibility evaluations, observed separately from private prompts. */
		evaluations,
		/** A real ordinary main turn start, as Pi emits before each model request, including after tools. */
		turnStart: () => emit("turn_start"),
		seedLoops(count: number) {
			for (let i = 0; i < count; i++) closeTool(openTool());
		},
		/** Tool-driven main loops: each starts a turn, closes its tool batch and ends the turn. */
		async loops(count: number) {
			for (let i = 0; i < count; i++) {
				await emit("turn_start");
				const entry = openTool();
				closeTool(entry);
				await turnEnd(entry);
			}
		},
		async human(text: string) {
			await emit("message_start", { message: { role: "user", content: text } });
			const entry = user(text);
			await emit("message_end", { message: { role: "user", content: text } });
			return entry;
		},
		childWork: (busy: boolean) => activity.observe(remote, busy),
		respond: (fn: typeof answer) => {
			answer = fn;
		},
		lastReport: () =>
			[...branch].reverse().find((entry) => entry.type === "message" && entry.message.role === "assistant")!.id,
		async start() {
			await emit("session_start");
			user("Please keep the board accurate.");
		},
		async startWork() {
			working = true;
			await emit("agent_start");
		},
		async settle(aborted = false) {
			working = false;
			await emit("agent_settled", { aborted });
		},
		advance(ms: number) {
			workMs += ms;
		},
		async work(minutes: number) {
			workMs += minutes * MINUTE;
			await vi.advanceTimersByTimeAsync(minutes * MINUTE);
		},
		advanceAfterClockSample(ms: number) {
			advanceAfterSample = ms;
		},
		board(tasks: Task[], action = "update") {
			const nextId = Math.max(0, ...tasks.map((task) => task.id)) + 1;
			beforeCommit(sid);
			replaceState(sid, { tasks, nextId });
			pi.appendEntry("rpiv-todo-state", { action, tasks, nextId, params: {} });
		},
		select(entries: SessionEntry[]) {
			branch.splice(0, branch.length, ...entries);
			const tasks = [...replayAudit(branch).items.values()].map(({ task }) => task);
			replaceState(sid, { tasks, nextId: Math.max(0, ...tasks.map(({ id }) => id)) + 1 });
		},
		async loop(text = "Work report", stopReason: "stop" | "aborted" | "error" = "stop") {
			const entry = {
				...nextEntry(),
				type: "message",
				message: {
					role: "assistant",
					content: [{ type: "text", text }],
					stopReason,
					timestamp: 0,
				},
			} as SessionMessageEntry;
			branch.push(entry);
			await emit("turn_end", { messageEntryId: entry.id, outcome: stopReason === "stop" ? "completed" : stopReason });
			return entry.id;
		},
		async command(name: string, args = "") {
			const handler = captured.commands.get(name)?.handler;
			await handler?.(args, ctx as never);
		},
		state: () => getState(sid),
		async close() {
			await emit("session_shutdown");
			evictSession(sid);
		},
	};
}

afterEach(() => vi.useRealTimers());

it.each([
	["missing-submission", "No result was submitted"],
	["mixed-submission", "mixed with another tool call"],
	["wrong-destination", "did not target the designated result file"],
	["schema", "Invalid #31.sources. Rejected reference: fake-ref."],
] as const)("reasks privately with specific feedback for %s", async (kind, message) => {
	const prompts: string[] = [];
	const fork = vi.fn<PrivateRuntime["fork"]>().mockImplementation(async ({ resultFile }) => {
		const messages: unknown[] = [];
		return {
			sessionId: "correction-child", messages,
			get attemptRejection() { return prompts.length === 1 && kind !== "schema" ? kind : undefined; },
			get attemptError() { return prompts.length === 1 && kind !== "schema" ? "ignored legacy error with PRIVATE arguments" : undefined; },
			async prompt(text: string) {
				prompts.push(text);
				if (prompts.length === 1 && kind === "schema") {
					await writeFile(resultFile, JSON.stringify({ items: [{ ...keep(31, ["fake-ref"]), kind: "update", patch: { status: "pending" } }] }));
				} else if (prompts.length === 2) {
					await writeFile(resultFile, JSON.stringify({ items: [keep(31)] }));
				}
				messages.push({ role: "assistant", stopReason: "stop" });
			},
			abort: async () => {}, dispose: async () => {},
		} as unknown as PrivateChildSession;
	});
	const h = harness(true, async () => ({ fork, dispose() {} }));
	try {
		await h.start();
		h.board([row(31)]);
		await h.loops(31);
		await h.command("todo-audit");
		await vi.waitFor(() => expect(replayAudit(h.branch).reviews.has(31)).toBe(true));
		expect(h.pi.sendMessage).not.toHaveBeenCalled();
		expect(fork).toHaveBeenCalledOnce();
		expect(prompts).toHaveLength(2);
		expect(prompts[1]).toContain(message);
		expect(prompts[1]).toContain("Call write alone");
		expect(prompts[1]).not.toContain("PRIVATE");
	} finally {
		await h.close();
	}
});

it("finalizes the four-call evidence batch through the installed Pi runtime without applying an invalid result", async () => {
	const cwd = await mkdtemp(join(process.platform === "win32" ? tmpdir() : "/var/tmp", "todo-finalization-"));
	const parent = SessionManager.create(cwd, join(cwd, "sessions"));
	parent.appendMessage({ role: "system", content: "Follow the audit's instructions.", timestamp: 1 });
	parent.appendMessage({ role: "user", content: "Keep the board accurate.", timestamp: 2 });
	const models = await ModelRuntime.create({ modelsPath: null });
	const runtime = await createPrivateRuntime();
	const fork = vi.fn<PrivateRuntime["fork"]>((input) => runtime.fork({ ...input,
		parent, parentProviderRegistry: models, cwd, anchorId: parent.getLeafId() ?? undefined,
		model: "todo-fixture/local",
	}));
	const h = harness(true, async () => ({ fork, dispose: () => runtime.dispose() }));
	const requests: Array<{ tools: string[]; text: string; status: string | undefined }> = [];
	const read = (id: number, path: string) => ({ type: "toolCall" as const, id: `read-${id}`, name: "read", arguments: { path } });
	models.registerProvider("todo-fixture", {
		baseUrl: "http://127.0.0.1:1", apiKey: "local", api: "openai-completions",
		models: [{ id: "local", name: "Local", reasoning: false, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 65_536, maxTokens: 1024 }],
		streamSimple(model, context) {
			const text = JSON.stringify(context.messages);
			requests.push({ text, tools: getCurrentTools(context.messages).map(({ name }) => name), status: h.state().tasks[0]?.status });
			const marker = text.match(/<private_inquiry_result_file>(.*?)<\/private_inquiry_result_file>/)?.[1];
			const path = marker === undefined ? undefined : JSON.parse(JSON.parse(`"${marker}"`));
			const submission = (choice: object) => ({ type: "toolCall" as const, id: `write-${requests.length}`, name: "write", arguments: { path, content: JSON.stringify({ items: [choice] }) } });
			const content = requests.length === 1 ? [1, 2, 3, 4].map((n) => read(n, `evidence${n}.txt`))
				: requests.length === 2 ? [read(5, "blocked.txt"), submission({ ...keep(31), kind: "update", patch: { status: "pending" } })]
				: [submission(keep(31))];
			const message = { role: "assistant" as const, provider: model.provider, api: model.api, model: model.id, timestamp: Date.now(), stopReason: "toolUse" as const, content,
				usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
			const stream = createAssistantMessageEventStream();
			queueMicrotask(() => { stream.push({ type: "start", partial: { ...message, content: [] } }); stream.push({ type: "done", reason: "toolUse", message }); });
			return stream;
		},
	});
	try {
		await Promise.all([1, 2, 3, 4].map((n) => writeFile(join(cwd, `evidence${n}.txt`), `todo-evidence-${n}`)));
		await writeFile(join(cwd, "blocked.txt"), "not-admitted-evidence");
		await h.start();
		h.board([row(31, "in_progress")]);
		await h.loops(31);
		await h.command("todo-audit");
		await vi.waitFor(() => expect(h.pi.sendMessage).toHaveBeenCalledOnce(), { timeout: 10_000 });
		expect(fork).toHaveBeenCalledOnce();
		expect(requests[0]?.tools).toContain("read");
		expect(requests).toHaveLength(3);
		for (const request of requests.slice(1)) {
			expect(request.tools).toEqual(["write"]);
			expect(request.text).toContain("write the result now");
			for (const n of [1, 2, 3, 4]) expect(request.text).toContain(`todo-evidence-${n}`);
			expect(request.text).not.toContain("not-admitted-evidence");
			expect(request.status).toBe("in_progress");
		}
		expect(h.state().tasks[0]?.status).toBe("in_progress");
	} finally {
		await h.close();
		await rm(cwd, { recursive: true, force: true });
	}
});

it.each([false, true])("recovers setup and corrects text in one child; receipt failure=%s", async (failReceipt) => {
	const prompts: string[] = [];
	const createRuntime = vi.fn<() => Promise<PrivateRuntime>>();
	const fork = vi.fn<PrivateRuntime["fork"]>();
	const h = harness(true, createRuntime);
	Object.assign(h.ctx, { mode: "rpc" });
	fork.mockImplementation(async ({ resultFile }) => {
		const messages: unknown[] = [];
		return {
			sessionId: "retry-winning-child",
			messages,
			async prompt(text: string) {
				prompts.push(text);
				if (prompts.length === 2) {
					await writeFile(
						resultFile,
						JSON.stringify({
							items: [
								keep(1, [h.lastReport()]),
								{
									id: 2,
									kind: "update",
									reason: "Task #2 waits for #1.",
									sources: [h.lastReport()],
									patch: { status: "pending", addBlockedBy: [1] },
								},
							],
						}),
					);
				}
				messages.push({ role: "assistant", stopReason: "stop" });
			},
			abort: async () => {},
			dispose: async () => {},
		} as unknown as PrivateChildSession;
	});
	createRuntime.mockRejectedValueOnce(new Error("transient setup")).mockResolvedValue({ fork, dispose() {} });
	try {
		h.seedLoops(28);
		await h.start();
		if (failReceipt)
			vi.mocked(h.pi.sendMessage).mockImplementationOnce(() => {
				throw new Error("receipt unavailable");
			});
		h.board([row(1, "in_progress"), row(2)]);
		await h.loop();
		h.board([row(1, "in_progress"), row(2, "in_progress")]);
		await h.loop("Task #1 is debugging fixtures; Task #2 waits for #1 before testing.");
		await h.turnStart();
		await vi.waitFor(() => expect(h.pi.sendMessage).toHaveBeenCalledOnce());
		expect(h.state().tasks[1]).toMatchObject({ status: "pending", blockedBy: [1] });
		expect(prompts).toHaveLength(2);
		expect(prompts[1]).toContain("Call write alone");
		expect(fork).toHaveBeenCalledOnce();
		expect(createRuntime).toHaveBeenCalledTimes(2);
		if (failReceipt) {
			expect(h.ctx.ui.notify).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("could not finish processing"), "warning");
		} else {
			expect(h.ctx.ui.notify).not.toHaveBeenCalled();
		}
		expect(h.ctx.ui.setStatus).toHaveBeenCalledWith("pi-audit-todo:progress", expect.stringContaining("correcting | child 2/3, answer 2/3"));
		expect(h.ctx.ui.setStatus).toHaveBeenLastCalledWith("pi-audit-todo:progress", undefined);
		expect(vi.mocked(h.pi.sendMessage).mock.calls[0]?.[1]).toMatchObject({ triggerTurn: true });
	} finally {
		await h.close();
	}
});

it("keeps below-editor audit status isolated and clears it on a branch switch", async () => {
	const waiting = deferred<void>();
	const firstPrompt = deferred<void>();
	const h = harness(true, async () => ({
		async fork({ resultFile }) {
			const messages: unknown[] = [];
			return {
				sessionId: "owned-tui-job", messages,
				async prompt() {
					firstPrompt.resolve(undefined);
					await waiting.promise;
					await writeFile(resultFile, JSON.stringify({ items: [keep(31)] }));
					messages.push({ role: "assistant", stopReason: "stop" });
				},
				abort: async () => waiting.resolve(undefined),
				dispose: async () => {},
			} as unknown as PrivateChildSession;
		},
		dispose() {},
	}));
	Object.assign(h.ctx, { mode: "tui" });
	try {
		await h.start();
		h.board([row(31)]);
		await h.loops(31);
		await h.command("todo-audit");
		await firstPrompt.promise;
		const widget = vi.mocked(h.ctx.ui.setWidget).mock.calls[0];
		expect(widget).toEqual(["pi-audit-todo:progress", expect.any(Function), { placement: "belowEditor" }]);
		const factory = widget?.[1] as Exclude<Parameters<ExtensionUIContext["setWidget"]>[1], undefined | string[]>;
		const ui = factory({ requestRender: vi.fn() } as never, h.ctx.ui.theme);
		const rendered = ui.render(44).map(stripTerminalSequences).join("\n");
		expect(rendered).toContain("TODO audit | waiting for model | C1/3 A1/3");
		expect(visibleWidth(rendered)).toBeLessThanOrEqual(44);
		await h.emit("session_tree");
		expect(h.ctx.ui.setWidget).toHaveBeenLastCalledWith("pi-audit-todo:progress", undefined);
		expect(ui.render(100)).toEqual([]);
		expect(h.pi.sendMessage).not.toHaveBeenCalled();
	} finally {
		waiting.resolve(undefined);
		await h.close();
	}
});

it("reports only the bounded final execution error and verified child path", async () => {
	const file = await mkdtemp(join(process.platform === "win32" ? tmpdir() : "/var/tmp", "todo-audit-session-"));
	const sessionFile = join(file, "private.jsonl");
	const fork = vi.fn<PrivateRuntime["fork"]>();
	const h = harness(true, async () => ({ fork, dispose() {} }));
	try {
		await writeFile(sessionFile, "{}\n");
		fork.mockImplementation(async () => {
			const earlier = fork.mock.calls.length < 3;
			return {
				sessionId: "failed-child", sessionFile,
				messages: [],
				async prompt() { throw new Error(earlier ? "EARLIER_FAILURE" : `final execution error\n${"非常长的细节 ".repeat(80)}\nELIDED_TAIL`); },
				abort: async () => {}, dispose: async () => {},
			} as unknown as PrivateChildSession;
		});
		await h.start();
		h.board([row(31)]);
		await h.loops(31);
		await h.command("todo-audit");
		await vi.waitFor(() => expect(h.ctx.ui.notify).toHaveBeenCalledOnce());
		expect(fork).toHaveBeenCalledTimes(3);
		const diagnostic = vi.mocked(h.ctx.ui.notify).mock.calls[0]?.[0] ?? "";
		const [summary, first, second, path, extra] = diagnostic.split("\n");
		expect(summary).toMatch(/ended in an execution error/);
		expect(first).toContain("Last error: final execution error");
		expect(second).toMatch(/…$/);
		expect(path).toBe(`Private session JSONL retained: ${sessionFile}`);
		expect(extra).toBeUndefined();
		expect(diagnostic).not.toMatch(/EARLIER_FAILURE|ELIDED_TAIL/);
		expect(h.pi.sendMessage).not.toHaveBeenCalled();
	} finally {
		await h.close();
		await rm(file, { recursive: true, force: true });
	}
});

it("does not refork an oversized prefix on later checkpoints, but accepts a different branch", async () => {
	const cause = Object.assign(new RangeError("too large"), { code: "ERR_STRING_TOO_LONG" });
	const fork = vi.fn<PrivateRuntime["fork"]>().mockRejectedValue(new Error("fork failed", { cause }));
	const h = harness(true, async () => ({ fork, dispose() {} }));
	try {
		await h.start();
		h.board([row(1)]);
		await h.startWork();
		h.seedLoops(31);
		const earlier = h.branch.slice();
		h.seedLoops(1);
		await h.command("todo-audit");
		await vi.waitFor(() => expect(h.ctx.ui.notify).toHaveBeenCalledOnce());
		expect(fork).toHaveBeenCalledOnce();
		expect(h.ctx.ui.notify).toHaveBeenCalledWith(expect.stringMatching(/size limit/i), "warning");
		expect(h.ctx.ui.notify).not.toHaveBeenCalledWith(expect.stringContaining("3 attempts"), "warning");
		h.advance(60_001);
		await h.loops(31);
		expect(h.run).toHaveBeenCalledOnce();
		expect(h.pi.sendMessage).not.toHaveBeenCalled();
		const firstBranch = h.branch.slice();
		h.select(earlier);
		h.seedLoops(1);
		await h.emit("session_tree");
		await h.turnStart();
		await vi.waitFor(() => expect(h.ctx.ui.notify).toHaveBeenCalledTimes(2));
		expect(fork).toHaveBeenCalledTimes(2);
		h.select(firstBranch);
		await h.emit("session_tree");
		await h.turnStart();
		expect(h.run).toHaveBeenCalledTimes(2);
		await h.command("todo-audit");
		await vi.waitFor(() => expect(fork).toHaveBeenCalledTimes(3));
	} finally {
		await h.close();
	}
});

it.each(["loops", "work time"])("reports final setup failure once and honors backoff by %s", async (threshold) => {
	const createRuntime = vi
		.fn<() => Promise<PrivateRuntime>>()
		.mockRejectedValue(new Error("provider setup unavailable"));
	const h = harness(true, createRuntime);
	try {
		await h.start();
		h.board([row(1)]);
		await h.startWork();
		await h.loops(31);
		await h.command("todo-audit");
		await vi.waitFor(() => expect(h.ctx.ui.notify).toHaveBeenCalledOnce());
		expect(h.ctx.ui.notify).toHaveBeenCalledWith(
			expect.stringMatching(/after 3 attempts[\s\S]*provider setup unavailable[\s\S]*No private session/),
			"warning",
		);
		expect(createRuntime).toHaveBeenCalledTimes(3);
		expect(h.pi.sendMessage).not.toHaveBeenCalled();
		await h.loops(29);
		const olderAnchor = h.branch.at(-1)!.id;
		const tool = h.openTool();
		h.advance(59_999);
		await h.command("todo-audit");
		expect(h.requests()).toEqual([[1]]);
		expect(createRuntime).toHaveBeenCalledTimes(3);
		if (threshold === "loops") {
			h.closeTool(tool);
			await h.turnEnd(tool);
			await h.turnStart();
		} else {
			h.advance(1);
			await h.command("todo-audit");
		}
		await vi.waitFor(() => expect(h.ctx.ui.notify).toHaveBeenCalledTimes(2));
		expect(createRuntime).toHaveBeenCalledTimes(6);
		const retryAnchor = h.run.mock.calls[1][0].fork.anchorId;
		if (threshold === "work time") expect(retryAnchor).toBe(olderAnchor);
		else
			expect(h.branch.findIndex(({ id }) => id === retryAnchor)).toBeGreaterThan(
				h.branch.findIndex(({ id }) => id === tool),
			);
	} finally {
		await h.close();
	}
});

it("writes a private result through the board once, keeps siblings with reasons, and does not wake the agent", async () => {
	const h = harness();
	try {
		h.seedLoops(28);
		await h.start();
		await h.startWork();
		const a = row(1, "in_progress");
		h.board([a, row(2)]);
		const progress = await h.loop("Task #1 is actively debugging the failing fixture tests.");
		expect(h.run).not.toHaveBeenCalled();
		h.respond(() => ({
			items: [
				keep(1, [progress]),
				{
					id: 2,
					kind: "update",
					reason: "This item waits for the existing prerequisite.",
					sources: [h.lastReport()],
					patch: { status: "pending", description: "Waiting for #1", addBlockedBy: [1] },
				},
			],
		}));
		h.board([a, row(2, "in_progress")]);
		await h.loop("Task #2 work has stopped until task #1 fixes the fixture.");
		await h.turnStart();
		await vi.waitFor(() => expect(h.pi.sendMessage).toHaveBeenCalledOnce());
		expect(h.state().tasks[1]).toMatchObject({ status: "pending", blockedBy: [1] });
		expect(replayAudit(h.branch).items.get(2)?.task).toMatchObject({ status: "pending", blockedBy: [1] });
		expect(h.refresh).toHaveBeenCalledOnce();
		expect(h.pi.sendMessage).toHaveBeenCalledWith(
			expect.objectContaining({ content: expect.stringContaining("dependencies: #1") }),
			{ deliverAs: "steer", triggerTurn: true },
		);
		expect(h.branch.filter((e) => e.type === "custom" && e.customType === REVIEW_ENTRY)).toHaveLength(1);
		await h.loop();
		await h.settle();
		expect(h.run).toHaveBeenCalledOnce();
	} finally {
		await h.close();
	}
});

it.each([keep(1), unverified(1, "The parser is underway, but its integration is deferred; track those separately.")])(
	"reports $kind without renewing the item or blocking an independent correction",
	async (choice) => {
		const h = harness();
		try {
			h.seedLoops(28);
			await h.start();
			h.board([row(1, "in_progress"), row(2), row(3)]);
			await h.loop();
			h.board([row(1, "in_progress"), row(2, "in_progress"), row(3)]);
			h.respond(() => ({
				items: [
					choice,
					{
						id: 2,
						kind: "update",
						reason: "Work stopped until task #3 supplies a fixture.",
						sources: [h.lastReport()],
						patch: { status: "pending", addBlockedBy: [3] },
					},
				],
			}));
			await h.loop("Task #2 is no longer underway and waits for task #3's fixture.");
			await h.turnStart();
			await vi.waitFor(() => expect(h.pi.sendMessage).toHaveBeenCalledOnce());
			const receipt = vi.mocked(h.pi.sendMessage).mock.calls[0];
			expect(receipt).toMatchObject([
				{
					content: expect.stringContaining(
						`#1 unverified: ${choice.kind === "unverified" ? choice.reason : "No fresh original evidence"}`,
					),
				},
				{ triggerTurn: true },
			]);
			expect(JSON.stringify(receipt[0])).toContain("dependencies: #3");
			expect(h.state().tasks).toMatchObject([row(1, "in_progress"), { ...row(2), blockedBy: [3] }, row(3)]);
			expect(h.branch.find((entry) => entry.type === "custom" && entry.customType === REVIEW_ENTRY)).toMatchObject({
				data: [expect.objectContaining({ id: 2 })],
			});
		} finally {
			await h.close();
		}
	},
);

it("distinguishes the original request from later evidence for each task in the same inquiry", async () => {
	const h = harness();
	try {
		await h.start();
		h.board([row(1)]);
		const ref = await h.loop("The guide now covers the setup steps.");
		h.board([row(1), row(2)]);
		await h.loops(31);
		const scope = { ...unverified(1, "Check which setup steps remain."), followUp: "scope", sources: [ref] };
		h.respond(() => ({ items: [scope, unverified(2, "Check the release target.")] }));
		await h.command("todo-audit");
		await flush();
		const inquiry = h.run.mock.calls[0][0];
		expect(inquiry.prompt("result.json")).toContain(JSON.stringify({ 1: ref, 2: null }));
		expect(inquiry.validate({ items: [scope, { ...scope, id: 2 }] })).toMatchObject({
			valid: false, rejection: { item: "#2", field: "sources" },
		});
		const receipt = String(vi.mocked(h.pi.sendMessage).mock.calls[0][0].content);
		expect(receipt).toContain("For #1: Reconcile scope");
		expect(receipt).toContain("For #2: Verify the missing facts");
	} finally {
		await h.close();
	}
});

it("reconciles overlapping work before revisiting missed starts without changing or renewing those tasks", async () => {
	const h = harness();
	try {
		await h.start();
		const tasks = [row(12), { ...row(13), blockedBy: [11] }, row(14), row(15), row(11, "completed")];
		h.board(tasks);
		await h.loops(31);
		const build = await h.loop("The build passed. Client acceptance was next.");
		const docs = await h.loop("The release notes now cover the maintenance instructions. Work shifted to examples and screenshots.");
		h.respond(() => ({ items: [
			{ ...unverified(12, "The notes cover the instructions. Release checks remain."), followUp: "scope", sources: [docs] },
			{ ...unverified(13, "The build passed before work moved to examples."), followUp: "timing", sources: [build, docs] },
			{ ...unverified(14, "Packaging still matters. Work shifted to examples and screenshots."), followUp: "timing", sources: [docs] },
			keep(15), keep(11),
		] }));
		await h.command("todo-audit");
		await flush();
		expect(h.pi.sendMessage).toHaveBeenCalledOnce();
		const receipt = String(vi.mocked(h.pi.sendMessage).mock.calls[0][0].content);
		expect(receipt).toContain("#12 unverified: The notes cover the instructions. Release checks remain.");
		expect(receipt).toMatch(/For #12: Reconcile scope.*split.*delet/i);
		expect(receipt).toMatch(/For #13, #14: Revisit timing.*start or resume.*checkpoint/i);
		expect(receipt).not.toMatch(/#15|Verify the missing facts|Continue authorized work|Applied:/);
		expect(h.state().tasks).toEqual(tasks);
		await h.command("todo-audit");
		await flush();
		expect(h.run).toHaveBeenCalledOnce();
	} finally {
		await h.close();
	}
});

it("asks for the result or the blocker, not a start, when acceptance or readiness is in doubt", async () => {
	const h = harness();
	try {
		await h.start();
		const tasks = [row(1, "completed"), row(2), row(3, "in_progress"), row(4)];
		h.board(tasks);
		await h.loops(31);
		const report = await h.loop("The build passed, but client acceptance failed. The fixture may still need approval.");
		h.respond(() => ({ items: [
			{ ...unverified(1, "Client acceptance failed after the build passed."), followUp: "result", sources: [report] },
			{ ...unverified(2, "Check whether fixture approval is still missing."), followUp: "blocker", sources: [report] },
			{ ...unverified(3, "Check the client test result."), followUp: "result", sources: [report] },
			unverified(4, "No release target specified."),
		] }));
		await h.command("todo-audit");
		await flush();
		expect(h.pi.sendMessage).toHaveBeenCalledOnce();
		const receipt = String(vi.mocked(h.pi.sendMessage).mock.calls[0][0].content);
		expect(receipt).toMatch(/For #1, #3: Verify the result.*acceptance/i);
		expect(receipt).toMatch(/For #2: Check the blocker.*prerequisite.*resumption condition/i);
		expect(receipt).toContain("For #4: Verify the missing facts");
		expect(receipt).not.toMatch(/start or resume|Continue authorized work|Applied:/);
		expect(h.state().tasks).toEqual(tasks);
		expect(replayAudit(h.branch).reviews.size).toBe(0);
	} finally {
		await h.close();
	}
});

it("groups unverified active work without asking to start an unverified pending task", async () => {
	const h = harness();
	try {
		h.board([row(5)]);
		h.seedLoops(31);
		await h.start();
		const tasks = [row(5), row(42, "in_progress"), row(43, "in_progress")];
		h.board(tasks);
		h.respond(() => ({ items: [
			unverified(5, "Unknown prerequisite."),
			unverified(42, "No current compatibility report."),
			unverified(43, "No separate link review report."),
		] }));
		await h.loop();
		await h.turnStart();
		await flush();
		expect(h.pi.sendMessage).toHaveBeenCalledOnce();
		const receipt = String(vi.mocked(h.pi.sendMessage).mock.calls[0][0].content);
		expect(receipt).toContain("maintenance and parallel work");
		expect(receipt).toContain("#42 unverified: No current compatibility report.");
		expect(receipt).toContain("#43 unverified: No separate link review report.");
		expect(receipt).toContain("#5 unverified: Unknown prerequisite.");
		expect(receipt).not.toMatch(/bookkeeping only|does not authorize or request/i);
		expect(receipt).toContain("For #5: Verify the missing facts before changing the board.");
		expect(receipt).toContain("For #42, #43: Verify actual progress before changing the board.");
		expect(receipt.match(/Continue authorized work that can proceed/g)).toHaveLength(1);
		expect(receipt).toContain("Keep only work actually underway in_progress");
		expect(receipt).toContain("Mark paused work pending");
		expect(receipt).toContain("prerequisite or resumption condition");
		expect(receipt).toContain("track the deferred part separately");
		expect(h.state().tasks).toEqual(tasks);
	} finally {
		await h.close();
	}
});

it("reports an applied-only manual correction without asking to repeat it", async () => {
	const h = harness();
	try {
		await h.start();
		h.board([row(9, "in_progress"), row(4)]);
		await h.loops(31);
		const ref = await h.loop("#9 is paused until #4 supplies the fixture.");
		h.respond(() => ({ items: [
			{ id: 9, kind: "update", patch: { status: "pending", addBlockedBy: [4] }, sources: [ref], reason: "Waiting for the fixture." },
			keep(4),
		] }));
		await h.command("todo-audit");
		await flush();
		expect(h.pi.sendMessage).toHaveBeenCalledOnce();
		const receipt = vi.mocked(h.pi.sendMessage).mock.calls[0][0].content;
		expect(receipt).toContain("Applied: #9 in_progress → pending; dependencies: #4: Waiting for the fixture.");
		expect(receipt).toContain("This audit grants no new authority.");
		expect(receipt).not.toMatch(/For #|retry|continue|bookkeeping only/i);
		expect(h.state().tasks[0]).toMatchObject({ id: 9, status: "pending", blockedBy: [4] });
	} finally {
		await h.close();
	}
});

it("separates a split and an uncertain write from applied, kept, rejected and stale results", async () => {
	const h = harness();
	try {
		await h.start();
		h.board([row(1, "in_progress"), row(2), row(3), row(4), row(5), { ...row(6), blockedBy: [5] }]);
		await h.loops(31);
		const ref = await h.loop("The parser is active, integration deferred. #3 waits for a fixture.");
		const completion = await h.loop("Task #5 completed.");
		const split = {
			...unverified(1, "Track active parser work separately from deferred integration."),
			followUp: "scope", sources: [ref],
		};
		h.respond(() => ({ items: [
			split,
			{ id: 2, kind: "update", patch: { addBlockedBy: [2] }, sources: [ref], reason: "Invalid prerequisite" },
			keep(4),
			{ id: 5, kind: "update", patch: { status: "completed" }, sources: [completion], reason: "Completion reported." },
			unverified(6, "Unknown wait."),
			{ id: 3, kind: "update", patch: { description: "Waiting for a fixture" }, sources: [ref], reason: "Fixture missing" },
		] }));
		const append = vi.mocked(h.pi.appendEntry).getMockImplementation()!;
		vi.mocked(h.pi.appendEntry).mockImplementationOnce(append).mockImplementationOnce((type, data) => {
			append(type, data);
			throw new Error("Lost confirmation after persistence");
		});
		await h.command("todo-audit");
		await flush();
		expect(h.ctx.ui.notify).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/#2 not changed[\s\S]*#6 skipped/), "info");
		expect(h.pi.sendMessage).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({ display: true, content: expect.stringContaining(split.reason) }),
			{ deliverAs: "steer", triggerTurn: true },
		);
		const receipt = String(vi.mocked(h.pi.sendMessage).mock.calls[0][0].content);
		expect(receipt).toContain("Applied: #5 pending → completed");
		expect(receipt).toContain("For #1: Reconcile scope");
		expect(receipt).toMatch(/in_progress.*pending.*prerequisite or resumption condition/);
		expect(receipt).not.toContain("For #1: Verify actual progress");
		expect(receipt).toContain("#3 write unverified");
		expect(receipt).toContain("For #3: Check the persisted board before retrying.");
		expect(receipt).toContain("Retry only if the change is missing and still valid.");
		expect(receipt.match(/grants no new authority/g)).toHaveLength(1);
		expect(receipt).not.toMatch(/#2|#4|#6|description updated|bookkeeping only|does not authorize or request/i);
		const replay = replayAudit(h.branch);
		expect(replay.items.get(3)?.task.description).toBe("Waiting for a fixture");
		expect(replay.items.get(5)?.task.status).toBe("completed");
		expect([...replay.reviews.keys()]).toEqual([4, 5]);
		expect([...replay.observations.keys()]).toEqual([1]);
	} finally {
		await h.close();
	}
});

it("does not renew a dependent item after its prerequisite changes in the same batch", async () => {
	const h = harness();
	try {
		h.seedLoops(28);
		await h.start();
		h.board([row(1, "in_progress"), { ...row(2), blockedBy: [1] }]);
		await h.loop();
		h.respond(() => ({
			items: [
				keep(2, [h.lastReport()]),
				{
					id: 1,
					kind: "update",
					reason: "The prerequisite needs clarification.",
					sources: [h.lastReport()],
					patch: { status: "pending" },
				},
			],
		}));
		h.board([row(1, "in_progress"), { ...row(2, "in_progress"), blockedBy: [1] }]);
		await h.loop("Task #1 paused pending clarification. A separate worker is testing task #2.");
		await h.turnStart();
		await vi.waitFor(() => expect(h.pi.sendMessage).toHaveBeenCalledOnce());
		expect(vi.mocked(h.pi.sendMessage).mock.calls[0][0].content).not.toContain("#2 skipped");
		expect(h.ctx.ui.notify).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("#2 skipped"), "info");
		const entry = h.branch.find((e) => e.type === "custom" && e.customType === REVIEW_ENTRY);
		expect(entry).toMatchObject({ data: [{ id: 1 }] });
	} finally {
		await h.close();
	}
});

it("checks at a start observing 40 minutes, not at 30 minutes plus 1 ms, while idle or from a timer", async () => {
	vi.useFakeTimers();
	const h = harness();
	try {
		await h.start();
		h.board([row(1)]);
		await h.loop();
		h.respond(() => ({ items: [keep(1)] }));
		h.advance(WORK_LIMIT_MS * 2);
		await vi.advanceTimersByTimeAsync(WORK_LIMIT_MS * 2);
		await h.turnStart();
		expect(h.run).not.toHaveBeenCalled();
		await h.startWork();
		h.advance(WORK_LIMIT_MS);
		await vi.advanceTimersByTimeAsync(WORK_LIMIT_MS);
		await h.turnStart();
		expect(h.run).not.toHaveBeenCalled();
		h.advance(1);
		await vi.advanceTimersByTimeAsync(1);
		await h.turnStart();
		expect(h.run).not.toHaveBeenCalled();
		h.advance(10 * MINUTE - 1);
		await vi.advanceTimersByTimeAsync(10 * MINUTE - 1);
		expect(h.run).not.toHaveBeenCalled();
		expect(vi.getTimerCount()).toBe(0);
		await h.turnStart();
		expect(h.run).toHaveBeenCalledOnce();
		expect(h.evaluations.map(({ items }) => items)).toEqual([true, true, false, true]);
		await flush();
		expect(replayAudit(h.branch).reviews.has(1)).toBe(true);
		expect(h.pi.sendMessage).not.toHaveBeenCalled();
		await h.settle();
	} finally {
		await h.close();
	}
});

it("replays a single overdue item's checkpoint, ignores a repeated report, and accepts new progress", async () => {
	const h = harness();
	try {
		await h.start();
		await h.startWork();
		const task = row(1, "in_progress");
		h.board([task]);
		const first = await h.loop("Task #1's test run is still executing, now on its second suite.");
		h.respond(() => ({ items: [keep(1, [first])] }));
		h.advance(WORK_LIMIT_MS + 1);
		await h.command("todo-audit");
		await vi.waitFor(() => expect(replayAudit(h.branch).reviews.has(1)).toBe(true));
		expect(h.pi.sendMessage).not.toHaveBeenCalled();
		const before = replayAudit(h.branch).items.get(1);
		const reviewed = replayAudit(h.branch).reviews.get(1);
		expect(reviewed?.evidenceCutoff).toBeDefined();
		await h.emit("session_tree");
		h.advance(WORK_LIMIT_MS + 1);
		await h.command("todo-audit");
		await vi.waitFor(() => expect(h.pi.sendMessage).toHaveBeenCalledOnce());
		expect(h.pi.sendMessage).toHaveBeenLastCalledWith(
			expect.objectContaining({ content: expect.stringContaining("#1 unverified: No fresh original evidence") }),
			{ deliverAs: "steer", triggerTurn: true },
		);
		expect(replayAudit(h.branch).reviews.get(1)).toEqual(reviewed);
		await h.command("todo-audit");
		expect(h.run).toHaveBeenCalledTimes(2);
		const latest = await h.loop("Task #1's same test run is still executing, now on its final suite.");
		h.respond(() => ({ items: [keep(1, [latest])] }));
		h.advance(60_001);
		await h.command("todo-audit");
		await vi.waitFor(() => expect(replayAudit(h.branch).reviews.get(1)?.evidenceCutoff).not.toBe(reviewed?.evidenceCutoff));
		expect(h.pi.sendMessage).toHaveBeenCalledOnce();
		expect(replayAudit(h.branch).reviews.get(1)?.keepReason).toBe(keep(1).reason);
		expect(replayAudit(h.branch).items.get(1)?.revision).toBe(before?.revision);
		expect(h.state().tasks).toEqual([task]);
	} finally {
		await h.close();
	}
});

it("registers the renamed manual check even when maintenance is disabled", async () => {
	const h = harness(false);
	try {
		await h.start();
		expect(h.commands.has("todo-audit")).toBe(true);
		expect(h.commands.has("jev-audit")).toBe(false);
		await h.command("todo-audit");
		expect(h.ctx.ui.notify).toHaveBeenCalledWith("TODO maintenance is disabled.", "info");
		expect(h.run).not.toHaveBeenCalled();
	} finally {
		await h.close();
	}
});

it("manually reviews only due items once and never starts a review for an argument", async () => {
	const h = harness();
	let finish!: (answer: unknown) => void;
	h.respond(() => new Promise((resolve) => (finish = resolve)));
	try {
		await h.start();
		await h.startWork();
		h.board([row(1)]);
		await h.command("todo-audit");
		expect(h.run).not.toHaveBeenCalled();

		h.advance(WORK_LIMIT_MS + 1);
		// Keep the collected deadline blocked by an unfinished tool until the manual command.
		const tool = h.openTool();
		h.board([row(1), row(2)]);
		await flush();
		h.closeTool(tool);
		await h.command("todo-audit", "full");
		expect(h.ctx.ui.notify).toHaveBeenCalledWith(expect.stringContaining("retired"), "info");
		await h.command("todo-audit", "unexpected");
		expect(h.ctx.ui.notify).toHaveBeenCalledWith("Usage: /todo-audit", "info");
		expect(h.run).not.toHaveBeenCalled();

		await h.command("todo-audit");
		await vi.waitFor(() => expect(h.run).toHaveBeenCalledOnce());
		await h.command("todo-audit");
		expect(h.run).toHaveBeenCalledOnce();

		finish({ items: [{ ...keep(1), reason: "Still\n\u001b[31mwaiting\u001b[0m" }] });
		await vi.waitFor(() => expect(replayAudit(h.branch).reviews.get(1)?.keepReason).toBe("Still waiting"));
		expect(h.pi.sendMessage).not.toHaveBeenCalled();
		expect(h.branch.find((entry) => entry.type === "custom" && entry.customType === REVIEW_ENTRY)).toMatchObject({
			data: [expect.objectContaining({ id: 1 })],
		});
	} finally {
		await h.close();
		finish?.({ items: [keep(1)] });
	}
});

it("keeps the manual check from aging a loop-zero item until its 31st tool-only loop closes", async () => {
	const h = harness();
	try {
		await h.start();
		h.board([row(1)]);
		await h.loops(30);
		const tool = h.openTool();
		h.respond(() => ({ items: [keep(1)] }));
		await h.command("todo-audit");
		expect(h.requests()).toEqual([]);
		expect(replayAudit(h.branch).loops).toBe(30);
		h.closeTool(tool);
		const closed = h.branch.at(-1)!.id;
		await h.turnEnd(tool);
		await flush();
		expect(h.requests()).toEqual([]);
		await h.turnStart();
		await flush();
		expect(replayAudit(h.branch).loops).toBe(31);
		expect(h.requests()).toEqual([[1]]);
		expect(h.run.mock.calls[0][0].fork.anchorId).toBe(closed);
		expect(replayAudit(h.branch).reviews.has(1)).toBe(true);
		expect(h.pi.sendMessage).not.toHaveBeenCalled();
	} finally {
		await h.close();
	}
});

it("does not review an empty board after the first completed startup loop", async () => {
	const h = harness();
	try {
		await h.start();
		await h.loop();
		await flush();
		expect(h.requests()).toEqual([]);
		expect(h.pi.sendMessage).not.toHaveBeenCalled();
	} finally {
		await h.close();
	}
});

it("checks the empty board at live loops 10, 25 and 40, not the first loop or item checkpoints", async () => {
	const h = harness();
	try {
		await h.start();
		h.respond(() => ({ items: [], omission: null }));
		await h.loops(9);
		await h.command("todo-audit");
		await h.loop("Interrupted", "aborted");
		await h.loop("Provider failed", "error");
		const open = h.openTool();
		await h.turnEnd(open);
		expect(h.requests()).toEqual([]);
		h.closeTool(open);
		await h.turnEnd(open);
		await h.turnEnd(open);
		await h.loops(14);
		expect(h.requests()).toEqual([[]]);
		await h.loops(1);
		await h.turnStart();
		expect(h.requests()).toEqual([[], []]);
		await h.loops(14);
		expect(h.requests()).toEqual([[], []]);
		await h.loops(1);
		expect(h.requests()).toEqual([[], []]);
		await h.turnStart();
		expect(h.requests()).toEqual([[], [], []]);
		expect(h.pi.sendMessage).not.toHaveBeenCalled();
	} finally {
		await h.close();
	}
});

it("skips a nonempty board and cancels an empty-period wait on refill", async () => {
	const h = harness();
	try {
		await h.start();
		h.board([row(1)]);
		await h.loops(10);
		h.board([row(1, "completed")]);
		await h.loops(9);
		h.board([row(1, "in_progress")]);
		await h.loops(1);
		expect(h.requests()).toEqual([]);
		h.board([row(1, "completed")]);
		h.respond(() => ({ items: [], omission: null }));
		await h.loops(10);
		expect(h.requests()).toEqual([]);
		await h.turnStart();
		expect(h.requests()).toEqual([[]]);
	} finally {
		await h.close();
	}
});

it("resumes after nine empty loops without resetting or replaying earlier checks", async () => {
	const h = harness();
	try {
		await h.start();
		await h.loops(9);
		await h.close();
		await h.emit("session_start");
		h.respond(() => ({ items: [], omission: null }));
		await h.settle();
		expect(h.requests()).toEqual([]);
		await h.loops(1);
		expect(h.requests()).toEqual([]);
		await h.turnStart();
		expect(h.requests()).toEqual([[]]);
		await h.close();
		await h.emit("session_start");
		await h.loops(1);
		expect(h.requests()).toEqual([[]]);
	} finally {
		await h.close();
	}
});

it("does not run item maintenance early at an omission-only checkpoint", async () => {
	const h = harness();
	try {
		h.board([row(1, "completed")]);
		await h.start();
		h.respond((opts) => requested(opts).length ? { items: [keep(1)] } : { items: [], omission: null });
		await h.loops(59);
		expect(h.requests()).toEqual([[], [], [], []]);
		expect(h.pi.sendMessage).not.toHaveBeenCalled();
		await h.loops(1);
		await h.turnStart();
		expect(h.requests()).toEqual([[], [], [], [], [1]]);
		await flush();
		expect(replayAudit(h.branch).reviews.has(1)).toBe(true);
		expect(h.pi.sendMessage).not.toHaveBeenCalled();
	} finally {
		await h.close();
	}
});

it("combines the live omission question and due terminal revision in one private inquiry", async () => {
	const h = harness();
	try {
		h.board([row(1, "completed")]);
		h.seedLoops(39);
		await h.start();
		const request = await h.human("Fix the parser and verify the CLI.");
		h.respond(() => ({ items: [keep(1)], omission: { work: "Verify the CLI", sources: [request] } }));
		await h.loop("The parser fix is done; CLI verification remains.");
		await flush();
		expect(h.requests()).toEqual([]);
		await h.turnStart();
		await flush();
		expect(h.requests()).toEqual([[1]]);
		expect(replayAudit(h.branch).reviews.get(1)?.keepReason).toBe(keep(1).reason);
		expect(h.pi.sendMessage).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({ display: true, content: expect.stringContaining("Verify the CLI") }),
			{ deliverAs: "steer", triggerTurn: true },
		);
		const receipt = String(vi.mocked(h.pi.sendMessage).mock.calls[0][0].content);
		expect(receipt).toContain("Add the missing TODO. Continue if the work is still authorized and can proceed.");
		expect(receipt.match(/grants no new authority/g)).toHaveLength(1);
		expect(receipt).not.toMatch(/#1|bookkeeping only|does not authorize or request/i);
		expect(h.state().tasks).toEqual([row(1, "completed")]);
	} finally {
		await h.close();
	}
});

it.each(["absent", "throwing"])("delivers an omission once when the notification UI is %s", async (ui) => {
	const h = harness();
	try {
		h.board([row(1, "completed")]);
		h.seedLoops(39);
		await h.start();
		const request = await h.human("Fix the parser and verify the CLI.");
		const omission = { work: "Verify the CLI", sources: [request] };
		if (ui === "absent") Object.assign(h.ctx, { mode: "print", hasUI: false, ui: undefined });
		else vi.mocked(h.ctx.ui.notify).mockImplementation(() => { throw new Error("UI unavailable"); });
		vi.mocked(h.pi.sendMessage).mockImplementation((message) => {
			h.branch.push({ id: "receipt", parentId: h.branch.at(-1)!.id, timestamp: historyStamp, type: "custom_message", ...message });
		});
		h.respond(() => {
			h.board([{ ...row(1, "completed"), description: "Updated while reviewing" }]);
			return { items: [keep(1)], omission };
		});
		await h.loop("The parser fix is done; CLI verification remains.");
		await h.turnStart();
		await flush();
		if (ui === "throwing")
			expect(h.ctx.ui.notify).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("#1 skipped"), "info");
		expect(h.pi.sendMessage).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({ display: true, content: expect.stringContaining(omission.work) }),
			{ deliverAs: "steer", triggerTurn: true },
		);
		expect(vi.mocked(h.pi.sendMessage).mock.calls[0][0].content).not.toContain("skipped");
		await h.close();
		await h.emit("session_start");
		h.respond(() => ({ items: [], omission }));
		await h.loops(15);
		await h.turnStart();
		await flush();
		expect(h.requests()).toEqual([[1], []]);
		expect(h.pi.sendMessage).toHaveBeenCalledOnce();
		expect(h.branch.filter((e) => e.type === "custom" && e.customType === "rpiv-todo-state")).toHaveLength(2);
	} finally {
		await h.close();
	}
});

it("asks the agent to track a blocked omission without writing the board or repeating it after reload", async () => {
	const h = harness();
	try {
		await h.start();
		const request = await h.human("Run the integration tests.");
		const report = await h.loop("Integration testing must wait for the missing fixture.");
		const work = "Run the integration tests when the fixture is available.";
		h.respond(() => ({ items: [], omission: { work, sources: [request, report] } }));
		vi.mocked(h.pi.sendMessage).mockImplementation((message) => {
			h.branch.push({ id: "receipt", parentId: h.branch.at(-1)!.id, timestamp: historyStamp, type: "custom_message", ...message });
		});
		await h.loops(9);
		await h.turnStart();
		await flush();
		expect(h.pi.sendMessage).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({ content: expect.stringContaining(work) }),
			{ deliverAs: "steer", triggerTurn: true },
		);
		const receipt = vi.mocked(h.pi.sendMessage).mock.calls[0][0].content;
		expect(receipt).toContain("If blocked, track it as pending with its prerequisite or resumption condition.");
		expect(h.state().tasks).toEqual([]);
		expect(h.refresh).not.toHaveBeenCalled();
		await h.close();
		await h.emit("session_start");
		await h.loops(15);
		await h.turnStart();
		await flush();
		expect(h.requests()).toEqual([[], []]);
		expect(h.pi.sendMessage).toHaveBeenCalledOnce();
	} finally {
		await h.close();
	}
});

it.each(["refill", "newer completion"])("does not publish an omission after %s", async (stale) => {
	const h = harness();
	const answer = deferred<unknown>();
	try {
		await h.start();
		const request = await h.human("Verify the CLI.");
		h.respond(() => answer.promise);
		await h.loops(10);
		await h.turnStart();
		expect(h.requests()).toEqual([[]]);
		if (stale === "refill") {
			h.board([row(1)]);
			h.board([row(1, "completed")]);
		} else await h.loop("CLI verification passed.");
		answer.resolve({ items: [], omission: { work: "Verify the CLI", sources: [request] } });
		await flush();
		expect(h.pi.sendMessage).not.toHaveBeenCalled();
	} finally {
		answer.resolve({ items: [], omission: null });
		await h.close();
	}
});

it("does not run empty-board checks when auditing is disabled", async () => {
	const h = harness(false);
	try {
		await h.start();
		await h.loops(25);
		expect(h.requests()).toEqual([]);
	} finally {
		await h.close();
	}
});

it("waits for the first newly completed owner loop before checking overdue startup work", async () => {
	const h = harness();
	try {
		await h.human("Keep the board accurate.");
		h.board([row(1)]);
		h.seedLoops(31);
		h.respond(() => ({ items: [keep(1)] }));
		await h.emit("session_start");
		await flush();
		expect(h.requests()).toEqual([]);

		await h.human("Continue working.");
		await h.startWork();
		await h.loop("", "aborted");
		await h.emit("agent_settled", { aborted: true });
		await h.loop("", "error");
		const tool = h.openTool();
		await h.turnEnd(tool);
		await flush();
		expect(h.requests()).toEqual([]);

		h.closeTool(tool);
		await h.turnEnd(tool);
		await flush();
		expect(h.requests()).toEqual([]);
		await h.turnStart();
		await flush();
		expect(replayAudit(h.branch).reviews.get(1)?.loops).toBe(32);
		expect(h.requests()).toEqual([[1]]);
		expect(h.pi.sendMessage).not.toHaveBeenCalled();
	} finally {
		await h.close();
	}
});

it.each([
	[467, 480],
	[479, 510],
])("resumes at %i with one first-loop check and next collects at %i", async (resumeAt, nextAt) => {
	const h = harness();
	try {
		await h.human("Keep the board accurate.");
		h.board([row(1)]);
		h.seedLoops(resumeAt - 29);
		h.board([row(1), row(2)]);
		h.seedLoops(29);
		h.respond((opts) => ({ items: requested(opts).map((id) => keep(id)) }));
		await h.emit("session_start");
		await flush();
		expect(h.requests()).toEqual([]);

		await h.loops(1);
		expect(h.requests()).toEqual([]);
		await h.turnStart();
		await flush();
		expect(replayAudit(h.branch).loops).toBe(resumeAt + 1);
		expect(h.requests()).toEqual([[1]]);
		await h.loops(nextAt - resumeAt - 2);
		expect(h.requests()).toEqual([[1]]);
		await h.loops(1);
		await h.turnStart();
		await flush();
		expect(replayAudit(h.branch).loops).toBe(nextAt);
		expect(h.requests()).toEqual([[1], [2]]);
		expect(replayAudit(h.branch).reviews.size).toBe(2);
		expect(h.pi.sendMessage).not.toHaveBeenCalled();
	} finally {
		await h.close();
	}
});

it("does not repeat an unchanged unverified question on a second attachment", async () => {
	const h = harness();
	try {
		await h.human("Keep the board accurate.");
		h.board([row(1)]);
		h.seedLoops(31);
		h.respond(() => ({ items: [unverified(1, "No new evidence")] }));
		await h.emit("session_start");
		await h.loops(1);
		await h.turnStart();
		await flush();
		expect(h.requests()).toEqual([[1]]);
		expect(h.pi.sendMessage).toHaveBeenCalledOnce();

		await h.emit("session_shutdown");
		await h.emit("session_start");
		await h.loops(1);
		await h.turnStart();
		await flush();
		expect(h.requests()).toEqual([[1]]);
		expect(h.pi.sendMessage).toHaveBeenCalledOnce();
	} finally {
		await h.close();
	}
});

it("checks the selected branch at its next main start after navigation and keeps the next checkpoint at 480", async () => {
	const h = harness();
	try {
		await h.start();
		h.board([row(1)]);
		h.seedLoops(438);
		h.board([row(1), row(2)]);
		h.seedLoops(29);
		h.respond((opts) => ({ items: requested(opts).map((id) => keep(id)) }));
		await h.emit("session_tree");
		await flush();
		expect(replayAudit(h.branch).loops).toBe(467);
		expect(h.evaluations).toEqual([]);
		expect(h.requests()).toEqual([]);
		await h.turnStart();
		await flush();
		expect(h.requests()).toEqual([[1]]);
		await h.emit("session_tree");
		await h.loops(12);
		expect(h.requests()).toEqual([[1]]);
		await h.loops(1);
		await h.turnStart();
		await flush();
		expect(replayAudit(h.branch).loops).toBe(480);
		expect(h.requests()).toEqual([[1], [2]]);
		expect(replayAudit(h.branch).reviews.size).toBe(2);
		expect(h.pi.sendMessage).not.toHaveBeenCalled();
	} finally {
		await h.close();
	}
});

it("resumes at minute 36 and lets the next main start collect child-only work crossing minute 40", async () => {
	vi.useFakeTimers();
	const h = harness();
	const result = deferred<unknown>();
	try {
		h.seedLoops(467);
		h.board([row(1)]);
		h.pi.appendEntry(CLOCK_ENTRY, 36 * MINUTE);
		await h.start();
		h.respond(() => result.promise);
		await h.work(60);
		expect(h.run).not.toHaveBeenCalled();
		h.childWork(true);
		await h.work(3);
		expect(h.run).not.toHaveBeenCalled();
		await h.work(1);
		expect(h.evaluations).toEqual([]);
		expect(h.requests()).toEqual([]);
		h.childWork(false);
		await h.work(60);
		expect(h.requests()).toEqual([]);
		await h.turnStart();
		expect(h.requests()).toEqual([[1]]);
		h.board([row(1), row(2)]);
		h.advance(WORK_LIMIT_MS * 2);
		await vi.advanceTimersByTimeAsync(WORK_LIMIT_MS * 2);
		result.resolve({ items: [keep(1)] });
		await flush();
		expect(replayAudit(h.branch)).toMatchObject({ loops: 467, workMs: 40 * MINUTE });
		expect(h.requests()).toEqual([[1]]);
		expect(replayAudit(h.branch).reviews.has(1)).toBe(true);
		expect(h.pi.sendMessage).not.toHaveBeenCalled();
	} finally {
		result.resolve({ items: [] });
		await h.close();
	}
});

it("collects a work checkpoint crossed during model selection and timers only at the next main start", async () => {
	vi.useFakeTimers();
	const h = harness();
	try {
		await h.start();
		h.board([row(1)]);
		h.respond(() => ({ items: [keep(1)] }));
		h.childWork(true);
		await h.work(30);
		h.advance(10 * MINUTE - 1);
		await h.emit("model_select");
		expect(h.run).not.toHaveBeenCalled();
		h.advance(1);
		await h.emit("model_select");
		await h.emit("agent_settled", { aborted: false });
		await h.emit("session_compact");
		await vi.advanceTimersByTimeAsync(10 * MINUTE);
		expect(h.evaluations).toEqual([]);
		expect(h.run).not.toHaveBeenCalled();
		await h.turnStart();
		expect(h.evaluations).toHaveLength(1);
		expect(h.requests()).toEqual([[1]]);
		await flush();
		expect(replayAudit(h.branch).reviews.has(1)).toBe(true);
		expect(h.pi.sendMessage).not.toHaveBeenCalled();
	} finally {
		await h.close();
	}
});

async function startTimedBoard(
	h: ReturnType<typeof harness>,
	loops: number,
	minutes: number,
	created: [id: number, minute: number, status?: Task["status"]][],
) {
	h.seedLoops(loops - 1);
	const tasks: Task[] = [];
	for (const [id, minute, status] of created) {
		h.pi.appendEntry(CLOCK_ENTRY, minute * MINUTE);
		tasks.push(row(id, status));
		h.board([...tasks]);
	}
	h.pi.appendEntry(CLOCK_ENTRY, minutes * MINUTE);
	await h.start();
	await h.loop();
	await h.turnStart(); // Consume the initial check before any item is due.
	h.respond((opts) => ({ items: requested(opts).map((id) => keep(id)) }));
	await h.startWork();
}

it.each(["toolUse", "stop"] as const)(
	"batches eight staggered deadlines through generation and a %s tool wait at loop 89",
	async (stopReason) => {
		vi.useFakeTimers();
		const h = harness();
		try {
			await startTimedBoard(h, 88, 80, [[12, 51], [9, 52], [10, 56], [11, 57], [17, 59], [20, 59], [16, 61], [13, 64]]);
			const board = h.state();
			await h.emit("turn_start");
			await h.work(2);
			expect(h.requests()).toEqual([]);
			const tool = h.openTool("", stopReason);
			await h.work(8);
			await h.work(9);
			expect(h.requests()).toEqual([]);
			h.closeTool(tool);
			const resultIndex = h.branch.length - 1;
			await h.turnEnd(tool);
			await flush();
			expect(h.requests()).toEqual([]);
			await h.turnStart();
			await flush();
			expect(h.requests()).toEqual([[9, 10, 11, 12, 13, 16, 17, 20]]);
			const anchor = h.run.mock.calls[0][0].fork.anchorId;
			expect(h.branch.findIndex((entry) => entry.id === anchor)).toBeGreaterThanOrEqual(resultIndex);
			const history = replayAudit(h.branch);
			expect(history.loops).toBe(89);
			expect(history.reviews.size).toBe(8);
			for (const [id, review] of history.reviews) expect(review.keepReason).toBe(keep(id).reason);
			expect(h.state()).toBe(board);
			expect(h.refresh).not.toHaveBeenCalled();
			expect(h.pi.sendMessage).not.toHaveBeenCalled();
			expect(h.ctx.ui.notify).not.toHaveBeenCalled();
		} finally {
			await h.close();
		}
	},
);

it.each([false, true])("collects after generation retry at minute 100 (edit #11: %s)", async (edit) => {
	vi.useFakeTimers();
	const h = harness();
	try {
		await startTimedBoard(h, 108, 90, [[9, 61, "in_progress"], [10, 61, "in_progress"], [11, 65]]);
		h.respond(() => ({
			items: [
				{ id: 9, kind: "update", reason: "Testing is paused", sources: [h.lastReport()],
					patch: { status: "pending", description: "Wait for integration" } },
				keep(10, [h.lastReport()]),
				...(edit ? [] : [keep(11)]),
			],
		}));
		await h.emit("turn_start");
		await h.work(3);
		await h.loop("", "error");
		await h.emit("turn_start");
		await h.work(3);
		await h.loop();
		expect(h.requests()).toEqual([]);
		await h.emit("turn_start");
		await h.work(4);
		if (edit) h.board([row(9, "in_progress"), row(10, "in_progress"), { ...row(11), description: "Revised" }]);
		await flush();
		expect(h.requests()).toEqual([]);
		await h.loop("#9 testing paused until integration; #10 integration is underway.");
		await flush();
		expect(h.requests()).toEqual([]);
		await h.turnStart();
		await flush();
		expect(h.requests()).toEqual([edit ? [9, 10] : [9, 10, 11]]);
		expect(h.refresh).toHaveBeenCalledOnce();
		expect(h.state().tasks[0]).toMatchObject({ id: 9, status: "pending", description: "Wait for integration" });
		const { reviews } = replayAudit(h.branch);
		expect(reviews.get(9)?.keepReason).toBeUndefined();
		expect(reviews.get(10)?.keepReason).toBe(keep(10).reason);
		expect(reviews.get(11)?.keepReason).toBe(edit ? undefined : keep(11).reason);
		expect(h.pi.sendMessage).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({ content: expect.stringContaining("#9 in_progress → pending; description updated") }),
			{ deliverAs: "steer", triggerTurn: true },
		);
		expect(vi.mocked(h.pi.sendMessage).mock.calls[0][0].content).not.toMatch(/#10|#11|kept:/);
	} finally {
		await h.close();
	}
});

it("reports a failed review checkpoint even for an all-KEEP decision", async () => {
	const h = harness();
	try {
		await h.start();
		h.board([row(1)]);
		await h.loops(31);
		h.respond(() => ({ items: [keep(1)] }));
		vi.mocked(h.pi.appendEntry).mockImplementationOnce(() => { throw new Error("checkpoint unavailable"); });
		await h.command("todo-audit");
		await flush();
		expect(h.requests()).toEqual([[1]]);
		expect(replayAudit(h.branch).reviews.size).toBe(0);
		expect(h.pi.sendMessage).not.toHaveBeenCalled();
		expect(h.ctx.ui.notify).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("Review checkpoint"), "warning");
		expect(vi.mocked(h.ctx.ui.notify).mock.calls[0][0]).not.toContain(keep(1).reason);
	} finally {
		await h.close();
	}
});

it("reports a rejected self-dependency beside an accepted KEEP", async () => {
	const h = harness();
	try {
		await h.start();
		h.board([row(1), row(2)]);
		await h.loops(31);
		const ref = await h.loop("Check #2's prerequisite.");
		h.respond(() => ({ items: [keep(1), {
			id: 2, kind: "update", patch: { addBlockedBy: [2] }, sources: [ref], reason: "Invalid prerequisite",
		}] }));
		await h.command("todo-audit");
		await flush();
		expect([...replayAudit(h.branch).reviews.keys()]).toEqual([1]);
		expect(h.pi.sendMessage).not.toHaveBeenCalled();
		expect(h.ctx.ui.notify).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("#2 not changed:"), "info");
		expect(vi.mocked(h.ctx.ui.notify).mock.calls[0][0]).not.toContain(keep(1).reason);
	} finally {
		await h.close();
	}
});

it("groups already-reviewed evidence and an ineffective update in one TUI notice", async () => {
	const h = harness();
	try {
		await h.start();
		h.board([row(1, "in_progress"), row(2)]);
		await h.loops(31);
		const ref = await h.loop("Task #1 is running; #2 is still pending.");
		const revision = replayAudit(h.branch).items.get(1)!.revision;
		h.respond(() => {
			// Another review accepted the same report while this one was running.
			h.pi.appendEntry(REVIEW_ENTRY, [{ id: 1, revision, loops: 32, workMs: 0, evidenceCutoff: ref }]);
			return { items: [keep(1, [ref]), {
				id: 2, kind: "update", patch: { status: "pending" }, sources: [ref], reason: "Still pending",
			}] };
		});
		await h.command("todo-audit");
		await flush();
		expect(h.pi.sendMessage).not.toHaveBeenCalled();
		expect(h.ctx.ui.notify).toHaveBeenCalledExactlyOnceWith(
			expect.stringMatching(/#1 .*already covers[\s\S]*#2 not changed/), "info",
		);
		expect(h.refresh).not.toHaveBeenCalled();
		expect([...replayAudit(h.branch).reviews.keys()]).toEqual([1]);
	} finally {
		await h.close();
	}
});

it("batches adjacent deadlines across foreground turns at minute 40", async () => {
	vi.useFakeTimers();
	const h = harness();
	try {
		await startTimedBoard(h, 1, 30, [[1, 1], [2, 3], [3, 6], [4, 9]]);
		for (const minutes of [2, 2, 3, 2.5]) {
			await h.emit("turn_start");
			await h.work(minutes);
			await h.loop();
			expect(h.requests()).toEqual([]);
		}
		await h.emit("turn_start");
		await h.work(0.5);
		await h.loop();
		expect(h.requests()).toEqual([]);
		await h.turnStart();
		expect(h.requests()).toEqual([[1, 2, 3, 4]]);
	} finally {
		await h.close();
	}
});

it("drains missed minute-40 and minute-50 checks together at minute 53", async () => {
	vi.useFakeTimers();
	const h = harness();
	try {
		await startTimedBoard(h, 1, 30, [[1, 2], [2, 12], [3, 21]]);
		await h.emit("turn_start");
		await h.work(10);
		await h.work(10);
		await h.work(3);
		expect(h.requests()).toEqual([]);
		await h.loop();
		expect(h.requests()).toEqual([]);
		await h.turnStart();
		expect(h.requests()).toEqual([[1, 2, 3]]);
	} finally {
		await h.close();
	}
});

it.each([true, false])("holds arrivals when the previous inquiry settles before turn end: %s", async (early) => {
	vi.useFakeTimers();
	const h = harness();
	const first = deferred<unknown>();
	try {
		await startTimedBoard(h, 1, 30, [[1, 1], [2, 12], [3, 21]]);
		h.respond(() => first.promise);
		await h.work(10);
		await h.turnStart();
		const frozen = h.run.mock.calls[0][0].prompt("result.json");
		await h.emit("turn_start");
		await h.work(10);
		h.respond(() => ({ items: [keep(2), keep(3)] }));
		if (early) first.resolve({ items: [keep(1)] });
		await flush();
		await h.emit("model_select");
		await h.emit("session_compact");
		h.board([row(1), row(2), row(3)]);
		await h.work(3);
		expect(h.requests()).toEqual([[1]]);
		expect(h.run.mock.calls[0][0].prompt("result.json")).toBe(frozen);
		await h.loop();
		if (!early) {
			expect(h.requests()).toEqual([[1]]);
			first.resolve({ items: [keep(1)] });
		}
		await flush();
		expect(h.requests()).toEqual([[1]]);
		await h.turnStart();
		expect(h.requests()).toEqual([[1], [2, 3]]);
	} finally {
		first.resolve({ items: [] });
		await h.close();
	}
});

it("merges arrivals on retry without moving the next work checkpoint", async () => {
	vi.useFakeTimers();
	const h = harness();
	try {
		await startTimedBoard(h, 1, 30, [[1, 1], [2, 10], [3, 12]]);
		h.respond(() => undefined);
		await h.work(10);
		await h.turnStart();
		await flush();
		expect(h.requests()).toEqual([[1]]);
		h.respond((opts) => ({ items: requested(opts).map((id) => keep(id)) }));
		await h.work(1);
		await h.turnStart();
		await flush();
		expect(h.requests()).toEqual([[1], [1, 2]]);
		await h.work(8);
		await h.turnStart();
		expect(h.run).toHaveBeenCalledTimes(2);
		await h.work(1);
		await h.turnStart();
		expect(h.requests()).toEqual([[1], [1, 2], [3]]);
	} finally {
		await h.close();
	}
});

it.each([true, false])("revokes a deferred check on abort (timer fired: %s) and releases the gate for child work", async (fired) => {
	vi.useFakeTimers();
	const h = harness();
	try {
		await startTimedBoard(h, 1, 30, [[1, 1]]);
		await h.emit("turn_start");
		if (fired) await h.work(10);
		else h.advance(10 * MINUTE);
		await h.settle(true);
		expect(h.run).not.toHaveBeenCalled();
		h.childWork(true);
		await h.work(10);
		expect(h.requests()).toEqual([]);
		await h.human("Continue on the current board.");
		await h.turnStart();
		expect(h.requests()).toEqual([[1]]);
	} finally {
		await h.close();
	}
});

it("does not release a deferred audit when an aborted tool reports a completed turn", async () => {
	vi.useFakeTimers();
	const h = harness();
	try {
		await startTimedBoard(h, 1, 30, [[1, 1]]);
		await h.emit("turn_start");
		const tool = h.openTool();
		await h.work(10);
		Object.assign(h.ctx, { signal: AbortSignal.abort() });
		h.closeTool(tool);
		await h.turnEnd(tool);
		expect(h.requests()).toEqual([]);
		await h.settle(true);
		expect(h.requests()).toEqual([]);
	} finally {
		await h.close();
	}
});

it("honors an explicit mid-turn check without repeating the accepted result at turn end", async () => {
	vi.useFakeTimers();
	const h = harness();
	try {
		await startTimedBoard(h, 1, 30, [[1, 1]]);
		await h.emit("turn_start");
		await h.work(10);
		expect(h.run).not.toHaveBeenCalled();
		await h.command("todo-audit");
		await flush();
		expect(h.requests()).toEqual([[1]]);
		await h.loop();
		expect(h.requests()).toEqual([[1]]);
	} finally {
		await h.close();
	}
});

it.each([92, 105])("holds loop 90 for minute 40 or the half-loop bound (loop %i)", async (end) => {
	vi.useFakeTimers();
	const h = harness();
	try {
		await startTimedBoard(h, 89, 30, [[1, 1], [2, 2], [3, 9.9], [4, 9.9]]);
		h.advance(10 * MINUTE - 10_000);
		await h.loop();
		await h.turnStart();
		expect(h.requests()).toEqual([]);
		await h.loops(end - 91);
		expect(h.requests()).toEqual([]);
		if (end === 92) h.advance(10_000);
		await h.loop();
		await h.turnStart();
		await flush();
		expect(h.requests()).toEqual([end === 92 ? [1, 2, 3, 4] : [1, 2]]);
	} finally {
		await h.close();
	}
});

it.each([0, 5])("holds minute 40 for loop 90 or the work-time bound (+%i minutes)", async (extra) => {
	vi.useFakeTimers();
	const h = harness();
	try {
		h.seedLoops(59);
		h.pi.appendEntry(CLOCK_ENTRY, MINUTE);
		h.board([row(1)]);
		h.pi.appendEntry(CLOCK_ENTRY, 20 * MINUTE);
		h.board([row(1), row(2)]);
		h.seedLoops(28);
		h.pi.appendEntry(CLOCK_ENTRY, 30 * MINUTE);
		await h.start();
		await h.loop();
		await h.turnStart();
		h.respond((opts) => ({ items: requested(opts).map((id) => keep(id)) }));
		await h.startWork();
		h.advance(10 * MINUTE);
		await h.loop(); // At 89 only #1 is due; #2 reaches age 31 at 90.
		await h.turnStart();
		expect(h.requests()).toEqual([]);
		if (extra) h.advance(extra * MINUTE);
		else await h.loop();
		await h.turnStart();
		await flush();
		expect(h.requests()).toEqual([extra ? [1] : [1, 2]]);
	} finally {
		await h.close();
	}
});

it.each([35, 40])("collects both ages once at loop 90 ending at minute %i", async (minute) => {
	vi.useFakeTimers();
	const h = harness();
	try {
		h.seedLoops(59);
		h.board([row(2)]);
		h.seedLoops(25);
		h.pi.appendEntry(CLOCK_ENTRY, MINUTE);
		h.board([row(2), row(1)]);
		h.seedLoops(4);
		h.pi.appendEntry(CLOCK_ENTRY, 30 * MINUTE);
		await h.start();
		await h.loop();
		await h.startWork();
		h.respond(() => ({ items: [keep(1), keep(2)] }));
		await h.emit("turn_start");
		await h.work(minute - 30);
		expect(h.run).not.toHaveBeenCalled();
		await h.loop();
		expect(h.requests()).toEqual([]);
		await h.turnStart();
		expect(h.requests()).toEqual([[1, 2]]);
		await h.work(40 - minute);
		await h.turnStart();
		expect(h.requests()).toEqual([[1, 2]]);
	} finally {
		await h.close();
	}
});

it.each([
	["target", [2, 3]],
	["dependency", [1, 3]],
	["other operation context", [1, 2]],
	["original evidence", [1, 2, 3]],
	["user authority", [1, 2, 3]],
])("waits for closure when the open suffix changes %s", async (change, expected) => {
	const h = harness();
	try {
		await h.start();
		const target = { ...row(1), blockedBy: [2] };
		h.board([target]);
		await h.loops(1);
		h.board([target, row(2), row(3)]);
		await h.loops(30);
		const olderAnchor = h.branch.at(-1)!.id;
		const tool = h.openTool(change === "original evidence" ? "Task #1 completed." : undefined);
		if (change === "target") h.board([{ ...target, description: "Updated" }, row(2), row(3)]);
		if (change === "dependency") h.board([target, { ...row(2), description: "Updated" }, row(3)]);
		if (change === "other operation context") h.board([target, row(2), { ...row(3), description: "Updated" }]);
		if (change === "user authority") await h.human("Delete TODO #1");
		h.respond((opts) => ({ items: requested(opts).map((id) => keep(id)) }));
		await h.command("todo-audit");
		expect(h.run).not.toHaveBeenCalled();
		expect(h.ctx.ui.notify).toHaveBeenCalledWith(
			"TODO audit: a check cannot start yet; run /todo-audit again.",
			"info",
		);
		h.closeTool(tool);
		const closed = h.branch.at(-1)!.id;
		await h.settle();
		await flush();
		expect(h.requests()).toEqual([]);
		await h.command("todo-audit");
		await flush();
		// Changed revisions have fresh ages; the open-tool loop made the untouched younger items due.
		expect(h.requests()).toEqual([expected]);
		const opts = h.run.mock.calls[0][0];
		expect(opts.fork.anchorId).toBe(closed);
		expect(opts.fork.anchorId).not.toBe(olderAnchor);
		if (change === "original evidence") expect(opts.prompt("result.json")).toContain("Task #1 completed.");
	} finally {
		await h.close();
	}
});

it("holds checks at 30 and 60 behind an open prefix and asks for {2,3,4} exactly once at 67", async () => {
	const h = harness();
	try {
		await h.start();
		h.board([row(2, "in_progress"), row(3)]);
		await h.loops(29);
		const tool = h.openTool();
		h.board([row(2, "in_progress"), row(3, "in_progress")]);
		await h.loops(1);
		expect(replayAudit(h.branch).loops).toBe(30);
		await h.loops(29);
		h.board([row(2, "in_progress"), row(3, "in_progress"), row(4, "in_progress")]);
		const source = await h.loop("Separate test jobs are running for #2, #3 and #4.");
		expect(replayAudit(h.branch).loops).toBe(60);
		await h.loops(6);
		expect(h.run).not.toHaveBeenCalled();
		h.respond(() => ({ items: [2, 3, 4].map((id) => keep(id, [source])) }));
		h.closeTool(tool);
		expect(h.requests()).toEqual([]);
		await h.turnStart();
		await flush();
		expect(replayAudit(h.branch).loops).toBe(67);
		expect(h.requests()).toEqual([[2, 3, 4]]);
		expect(replayAudit(h.branch).reviews.size).toBe(3);
		expect(h.pi.sendMessage).not.toHaveBeenCalled();
		await h.emit("session_tree");
		await h.loops(23);
		expect(h.requests()).toEqual([[2, 3, 4]]);
	} finally {
		await h.close();
	}
});

it("makes one actual private initial prompt and no KEEP receipt for all 37 overdue IDs", async () => {
	const ids = Array.from({ length: 37 }, (_, i) => i + 1);
	const ask = vi.fn();
	const fork = vi.fn<PrivateRuntime["fork"]>(async ({ resultFile }) => {
		const messages: unknown[] = [];
		return {
			sessionId: "37-items",
			messages,
			async prompt(text: string) {
				ask(text);
				await writeFile(resultFile, JSON.stringify({ items: ids.map((id) => keep(id)) }));
				messages.push({ role: "assistant", stopReason: "stop" });
			},
			abort: async () => {},
			dispose: async () => {},
		} as unknown as PrivateChildSession;
	});
	const h = harness(true, async () => ({ fork, dispose() {} }));
	try {
		await h.start();
		h.board(ids.map((id) => row(id)));
		await h.loops(59);
		expect(h.run).not.toHaveBeenCalled();
		const tool = h.openTool("New progress details for the overdue batch.");
		expect(h.run).not.toHaveBeenCalled();
		h.closeTool(tool);
		await h.turnEnd(tool);
		expect(h.requests()).toEqual([]);
		await h.turnStart();
		await vi.waitFor(() => expect(replayAudit(h.branch).reviews.size).toBe(37));
		expect(h.requests()).toEqual([ids]);
		expect(ask).toHaveBeenCalledExactlyOnceWith(expect.stringContaining(`each of these IDs: ${ids.join(", ")}.`));
		expect(fork).toHaveBeenCalledOnce();
		expect(h.pi.sendMessage).not.toHaveBeenCalled();
		expect([...replayAudit(h.branch).reviews.keys()]).toEqual(ids);
	} finally {
		await h.close();
	}
});

async function queueAB(h: ReturnType<typeof harness>) {
	h.board([row(1), row(2)]);
	await h.loops(9);
	h.board([row(1), row(2), row(3), row(4)]);
	await h.loops(22);
	await h.command("todo-audit");
}

it("freezes A/B during its own inquiry and drains C/D as a separate complete set on success", async () => {
	const h = harness();
	const first = deferred<unknown>();
	try {
		await h.start();
		h.respond((opts) => (requested(opts)[0] === 1 ? first.promise : { items: [keep(3), keep(4)] }));
		await queueAB(h);
		const initial = h.run.mock.calls[0][0].prompt("result.json");
		await h.loops(29);
		await h.command("todo-audit");
		expect(h.requests()).toEqual([[1, 2]]);
		expect(h.run.mock.calls[0][0].prompt("result.json")).toBe(initial);
		expect(replayAudit(h.branch).loops).toBe(60);
		expect(h.pi.sendMessage).not.toHaveBeenCalled();
		first.resolve({ items: [keep(1), keep(2)] });
		await flush();
		expect(h.requests()).toEqual([[1, 2]]);
		await h.turnStart();
		await flush();
		expect(h.requests()).toEqual([
			[1, 2],
			[3, 4],
		]);
		expect(h.pi.sendMessage).not.toHaveBeenCalled();
		expect(replayAudit(h.branch).reviews.size).toBe(4);
	} finally {
		first.resolve({ items: [] });
		await h.close();
	}
});

it.each(["before failure", "during cooldown"])(
	"exhausts the frozen A/B budget and reconciles C/D arriving %s at ordinary-work backoff",
	async (arrival) => {
		const failCombined = arrival === "during cooldown";
		vi.useFakeTimers();
		const release = deferred<void>();
		const started = deferred<void>();
		const prompts: string[][] = [];
		let active = 0;
		let maxConcurrent = 0;
		const fork = vi.fn<PrivateRuntime["fork"]>(async ({ resultFile }) => {
			active++;
			maxConcurrent = Math.max(maxConcurrent, active);
			const attempt = prompts.length;
			const own: string[] = [];
			prompts.push(own);
			const messages: unknown[] = [];
			return {
				sessionId: `whole-attempt-${attempt}`,
				messages,
				async prompt(text: string) {
					own.push(text);
					if (attempt === 0 && own.length === 1) {
						started.resolve();
						await release.promise;
					}
					await writeFile(
						resultFile,
						JSON.stringify({ items: attempt < (failCombined ? 6 : 3) ? [] : [1, 2, 3, 4].map((id) => keep(id)) }),
					);
					messages.push({ role: "assistant", stopReason: "stop" });
				},
				abort: async () => {},
				dispose: async () => {
					active--;
				},
			} as unknown as PrivateChildSession;
		});
		const h = harness(true, async () => ({ fork, dispose() {} }));
		try {
			await h.start();
			await h.startWork();
			await queueAB(h);
			await started.promise;
			if (!failCombined) await h.loops(9);
			expect(h.requests()).toEqual([[1, 2]]);
			expect(fork).toHaveBeenCalledOnce();
			release.resolve();
			await vi.waitFor(() =>
				expect(h.ctx.ui.notify).toHaveBeenCalledWith(expect.stringContaining("after 3 attempts"), "warning"),
			);
			expect(prompts.map((attempt) => attempt.length)).toEqual([3, 3, 3]);
			for (const [first, ...corrections] of prompts) {
				expect(first).toContain("each of these IDs: 1, 2.");
				for (const correction of corrections) expect(correction).toContain("Missing #1.");
			}
			expect(h.run.mock.calls[0][0].fork.profile).toEqual({ kind: "read-only-evidence", maxHelperCalls: 4 });
			expect(h.ctx.ui.notify).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/Result corrections exhausted[\s\S]*Missing\s+#1\./), "warning");
			expect(h.pi.sendMessage).not.toHaveBeenCalled();
			expect(replayAudit(h.branch).reviews.size).toBe(0);
			expect(vi.getTimerCount()).toBe(0);
			if (failCombined) {
				expect(replayAudit(h.branch).delay?.loops).toBe(31);
				await h.loops(9);
				expect(replayAudit(h.branch).loops).toBe(40);
				await h.command("todo-audit");
				expect(h.requests()).toEqual([[1, 2]]);
				expect(h.pi.sendMessage).not.toHaveBeenCalled();
			}
			h.advance(59_999);
			await vi.advanceTimersByTimeAsync(59_999);
			await h.command("todo-audit");
			expect(h.requests()).toEqual([[1, 2]]);
			expect(vi.getTimerCount()).toBe(0);
			h.advance(1);
			await vi.advanceTimersByTimeAsync(1);
			await h.turnStart();
			const combined = [1, 2, 3, 4];
			const requests = [[1, 2], combined];
			if (failCombined) {
				await vi.waitFor(() => expect(replayAudit(h.branch).delay).toEqual({ loops: 40, workMs: 60_000 }));
				expect(h.requests()).toEqual(requests);
				expect(prompts.map((attempt) => attempt.length)).toEqual([3, 3, 3, 3, 3, 3]);
				for (const [first, ...corrections] of prompts.slice(3)) {
					expect(first).toContain("each of these IDs: 1, 2, 3, 4.");
					for (const correction of corrections) expect(correction).toContain("Missing #1.");
				}
				expect(h.pi.sendMessage).not.toHaveBeenCalled();
				expect(replayAudit(h.branch).reviews.size).toBe(0);
				expect(vi.getTimerCount()).toBe(0);
				h.advance(59_999);
				await vi.advanceTimersByTimeAsync(59_999);
				await h.command("todo-audit");
				expect(h.requests()).toEqual(requests);
				expect(h.pi.sendMessage).not.toHaveBeenCalled();
				expect(vi.getTimerCount()).toBe(0);
				h.advance(1);
				await vi.advanceTimersByTimeAsync(1);
				await h.turnStart();
				requests.push(combined);
			}
			await vi.waitFor(() => expect(replayAudit(h.branch).reviews.size).toBe(4));
			expect(h.pi.sendMessage).not.toHaveBeenCalled();
			expect(h.requests()).toEqual(requests);
			expect(prompts.map((attempt) => attempt.length)).toEqual(failCombined ? [3, 3, 3, 3, 3, 3, 1] : [3, 3, 3, 1]);
			expect(prompts.at(-1)?.[0]).toContain("each of these IDs: 1, 2, 3, 4.");
			expect(maxConcurrent).toBe(1);
			await h.command("todo-audit");
			expect(h.run).toHaveBeenCalledTimes(requests.length);
		} finally {
			release.resolve();
			await h.close();
		}
	},
);

it.each(["pending", "in flight"])("delays a manually cancelled %s demand even on same-branch resume", async (mode) => {
	const h = harness();
	const obsolete = deferred<unknown>();
	try {
		await h.start();
		h.board([row(1)]);
		await h.loops(59);
		const tool = mode === "pending" ? h.openTool("New progress details for #1.") : undefined;
		h.respond(() => obsolete.promise);
		await h.loops(1);
		await h.turnStart();
		expect(h.requests()).toEqual(tool ? [] : [[1]]);
		await h.command("cancel-todo-audit");
		expect(h.run.mock.calls.every(([opts]) => opts.signal?.aborted)).toBe(true);
		expect(h.branch.find((entry) => entry.type === "custom" && entry.customType === DELAY_ENTRY)).toMatchObject({
			data: expect.objectContaining({ loops: 60 }),
		});
		if (tool) h.closeTool(tool);
		obsolete.resolve({ items: [keep(1)] });
		await flush();
		await h.emit("session_tree");
		await h.loops(tool ? 28 : 29);
		await h.command("todo-audit");
		expect(h.run).toHaveBeenCalledTimes(tool ? 0 : 1);
		expect(h.pi.sendMessage).not.toHaveBeenCalled();
		h.respond(() => ({ items: [keep(1)] }));
		await h.loops(1);
		expect(h.requests()).toEqual(tool ? [] : [[1]]);
		await h.turnStart();
		await flush();
		expect(h.requests()).toEqual(tool ? [[1]] : [[1], [1]]);
		expect(replayAudit(h.branch).reviews.has(1)).toBe(true);
		expect(h.pi.sendMessage).not.toHaveBeenCalled();
	} finally {
		obsolete.resolve({ items: [] });
		await h.close();
	}
});

it.each(["human input", "queued human input", "board clear", "sibling branch", "shutdown", "disable"])(
	"revokes an in-flight inquiry and adjacent pending demand on %s",
	async (revocation) => {
		const h = harness();
		const old = deferred<unknown>();
		try {
			await h.start();
			const sibling = [...h.branch];
			h.respond(() => old.promise);
			await queueAB(h);
			await h.loops(9);
			expect(h.requests()).toEqual([[1, 2]]);
			const stale = h.run.mock.calls[0][0];
			switch (revocation) {
				case "human input":
					await h.human("Discuss the problem without changing the board.");
					break;
				case "queued human input":
					await h.emit("input", { source: "extension", text: "Bookkeeping only" });
					expect(stale.signal?.aborted).toBe(false);
					await h.emit("input", { source: "interactive", streamingBehavior: "steer", text: "Pause this work" });
					break;
				case "board clear":
					h.board([], "clear");
					h.board([row(1), row(2)]);
					break;
				case "sibling branch":
					h.select(sibling);
					await h.emit("session_tree");
					break;
				case "shutdown":
					await h.close();
					break;
				case "disable":
					vi.stubEnv("PI_AUDIT_TODO_DISABLE", "1");
					await h.settle();
					break;
			}
			await flush();
			expect(stale.signal?.aborted).toBe(true);
			old.resolve({ items: [keep(1), keep(2)] });
			await flush();
			expect(h.pi.sendMessage).not.toHaveBeenCalled();
			expect(h.requests()).toEqual([[1, 2]]);
			expect(replayAudit(h.branch).reviews.size).toBe(0);
			if (revocation === "human input") {
				h.respond((opts) => ({ items: requested(opts).map((id) => keep(id)) }));
				await h.command("todo-audit");
				await flush();
				expect(h.requests()).toEqual([
					[1, 2],
					[1, 2, 3, 4],
				]);
				expect(replayAudit(h.branch).reviews.size).toBe(4);
				expect(h.pi.sendMessage).not.toHaveBeenCalled();
			}
		} finally {
			vi.unstubAllEnvs();
			old.resolve({ items: [] });
			await h.close();
		}
	},
);

it("drains a blocked checkpoint when compaction finds a usable prefix without reopening the live question", async () => {
	const h = harness();
	const first = deferred<unknown>();
	try {
		await h.start();
		h.board([row(1)]);
		await h.loops(59);
		const tool = h.openTool("New progress details for #1.");
		await h.loops(1);
		await h.emit("session_compact");
		expect(h.run).not.toHaveBeenCalled();
		h.closeTool(tool);
		h.respond(() => first.promise);
		await h.emit("session_compact");
		await h.emit("session_compact");
		expect(h.requests()).toEqual([]);
		await h.turnStart();
		expect(h.requests()).toEqual([[1]]);
		expect(h.run.mock.calls[0][0].signal?.aborted).toBe(false);
		first.resolve({ items: [keep(1)] });
		await flush();
		expect(replayAudit(h.branch).reviews.has(1)).toBe(true);
		expect(h.pi.sendMessage).not.toHaveBeenCalled();
	} finally {
		first.resolve({ items: [] });
		await h.close();
	}
});

it("suppresses the #31 wait across work, checkpoints and reload, lets #39 proceed, and reopens on original evidence", async () => {
	vi.useFakeTimers();
	const h = harness();
	const second31 = deferred<unknown>();
	const advance = async (ms: number) => {
		h.advance(ms);
		await vi.advanceTimersByTimeAsync(ms);
	};
	try {
		await h.start();
		await h.startWork();
		const task = row(31, "in_progress");
		h.board([task]);
		await h.loop("#31 is waiting for a job; there is no new result.");
		await advance(19 * MINUTE);
		h.board([task, row(39)]);
		h.respond((opts) => ({ items: requested(opts).map((id) => keep(id)) }));
		await advance(21 * MINUTE);
		expect(h.requests()).toEqual([]);
		await h.turnStart();
		await flush();
		expect(h.requests()).toEqual([[31]]);
		const answered = replayAudit(h.branch).observations.get(31);
		expect(answered?.frontier).toBe(h.lastReport());
		expect(replayAudit(h.branch).reviews.has(31)).toBe(false);
		expect(h.pi.sendMessage).toHaveBeenCalledOnce();

		for (let i = 0; i < 3; i++) {
			await advance(120_000);
			await h.loops(10);
			await h.command("todo-audit");
			expect(h.requests()).toEqual([[31]]);
			expect(h.pi.sendMessage).toHaveBeenCalledOnce();
		}
		await h.close();
		h.select([...h.branch]);
		await h.emit("session_start");
		expect(replayAudit(h.branch).observations.get(31)).toEqual(answered);
		expect(h.requests()).toEqual([[31]]);
		expect(h.pi.sendMessage).toHaveBeenCalledOnce();
		await advance(240_000);
		expect(h.requests()).toEqual([[31]]);
		await h.turnStart();
		await flush();
		expect(h.requests()).toEqual([[31], [39]]);
		expect(h.pi.sendMessage).toHaveBeenCalledOnce();
		expect(replayAudit(h.branch).reviews.has(39)).toBe(true);
		expect(replayAudit(h.branch).reviews.has(31)).toBe(false);

		h.respond(() => second31.promise);
		const newEvidence = await h.loop(
			"#31's test job began collecting its first suite; actual progress needs checking.",
		);
		await h.command("todo-audit");
		expect(h.requests()).toEqual([[31], [39], [31]]);
		const newer = await h.loop("#31's same running job finished its first suite and is still executing the next.");
		await h.command("todo-audit");
		expect(h.run.mock.calls[2][0].prompt("result.json")).toContain(newEvidence);
		expect(h.run.mock.calls[2][0].prompt("result.json")).not.toContain(newer);
		expect(h.requests()).toEqual([[31], [39], [31]]);
		h.respond(() => ({ items: [keep(31, [newer])] }));
		second31.resolve({ items: [keep(31)] });
		await flush();
		expect(h.requests()).toEqual([[31], [39], [31]]);
		await h.command("todo-audit");
		await flush();
		expect(h.requests()).toEqual([[31], [39], [31], [31]]);
		expect(vi.mocked(h.pi.sendMessage).mock.calls.map(([receipt]) => receipt.content)).toEqual([
			expect.stringContaining("#31 unverified:"),
			expect.stringContaining("#31 unverified:"),
		]);
		expect(replayAudit(h.branch).reviews.get(31)?.evidenceCutoff).toBe(h.run.mock.calls[3][0].fork.anchorId);
		expect(h.state().tasks).toEqual([task, row(39)]);
	} finally {
		second31.resolve({ items: [] });
		await h.close();
	}
});

it.each(["automatic", "manual"])("reports stale %s reviews only in the TUI and re-asks the edited cohort", async (trigger) => {
	const h = harness();
	const first = deferred<unknown>();
	try {
		if (trigger === "automatic") h.seedLoops(29);
		await h.start();
		if (trigger === "manual") await h.loop();
		const active = [row(18, "in_progress"), row(21, "in_progress")];
		h.board(active);
		h.respond(() => first.promise);
		const src = await h.loop("Separate jobs are running for #18 and #21.");
		if (trigger === "automatic") {
			expect(h.requests()).toEqual([]);
			await h.turnStart();
		}
		if (trigger === "manual") {
			expect(h.requests()).toEqual([]);
			await h.command("todo-audit");
		}
		expect(h.requests()).toEqual([[18, 21]]);
		h.board([active[0], { ...active[1], description: "Edited in place" }]);
		await h.command("todo-audit");
		expect(h.requests()).toEqual([[18, 21]]);
		h.respond((opts) => ({ items: requested(opts).map((id) => keep(id, [src])) }));
		first.resolve({ items: [keep(18, [src]), keep(21, [src])] });
		await flush();
		expect(h.requests()).toEqual([[18, 21]]);
		await h.command("todo-audit");
		await flush();
		expect(h.requests()).toEqual([[18, 21], [18, 21]]);
		expect(h.pi.sendMessage).not.toHaveBeenCalled();
		expect(h.ctx.ui.notify).toHaveBeenCalledExactlyOnceWith(
			expect.stringMatching(/#18 skipped: newer board information[\s\S]*#21 skipped: newer board information/), "info",
		);
		const final = replayAudit(h.branch);
		expect([...final.reviews.keys()]).toEqual([18, 21]);
		expect(final.observations.size).toBe(0);
		expect(final.activations.size).toBe(0);
	} finally {
		first.resolve({ items: [] });
		await h.close();
	}
});

it("reconsiders periodic-only unverified work when the covered active group shrinks, including across replay", async () => {
	const h = harness();
	try {
		await h.start();
		const active = [1, 2, 3].map((id) => row(id, "in_progress"));
		h.board(active.slice(0, 1));
		await h.loops(30);
		h.board(active);
		await h.loops(1);
		const admitted = replayAudit(h.branch);
		const group = activeGroup(admitted);
		expect([...admitted.activations]).toEqual([2, 3]);
		h.pi.appendEntry(ANSWER_ENTRY, {
			generation: admitted.generation,
			anchor: h.branch.at(-1)!.id,
			group,
			covered: group.map(([id]) => [id, admitted.items.get(id)!.revision]),
			observations: [],
		});
		h.respond(() => ({ items: [unverified(1, "No new evidence for #1")] }));
		await h.command("todo-audit");
		await flush();
		expect(h.requests()).toEqual([[1]]);
		const first = replayAudit(h.branch).observations.get(1);
		expect(first?.group).toEqual(group);
		expect(h.run.mock.calls[0][0].prompt("result.json")).not.toContain("Parallel work IDs");
		await h.emit("session_tree");
		expect(h.requests()).toEqual([[1]]);
		h.board([active[0], active[1], row(3)]);
		await h.command("todo-audit");
		await flush();
		expect(h.requests()).toEqual([[1], [1]]);
		const smaller = replayAudit(h.branch);
		expect(smaller.activations.size).toBe(0);
		expect(smaller.observations.get(1)).toEqual({ ...first, group: group.slice(0, 2) });
		await h.emit("session_tree");
		expect(h.requests()).toEqual([[1], [1]]);
		expect(h.pi.sendMessage).toHaveBeenCalledTimes(2);
	} finally {
		await h.close();
	}
});

it.each([false, true])(
	"settles mixed choices independently under live cohort and dependency guards (receipt error=%s)",
	async (receiptError) => {
		const h = harness();
		const first = deferred<unknown>();
		try {
			await h.start();
			const due = [{ ...row(3), blockedBy: [6] }, row(4), row(5)];
			h.board(due);
			await h.loops(55);
			const active = [row(1, "in_progress"), row(2, "in_progress")];
			h.board([...due, ...active, row(6)]);
			h.respond(() => first.promise);
			await h.loops(4);
			const src = await h.loop("Task #4 completed.");
			expect(h.requests()).toEqual([]);
			await h.turnStart();
			await flush();
			expect(h.requests()).toEqual([[1, 2, 3, 4, 5]]);
			const prompt = h.run.mock.calls[0][0].prompt("result.json");
			expect(prompt).toContain("Periodic maintenance IDs: 3, 4, 5.");
			expect(prompt).toContain("Parallel work IDs to review: 1, 2. Current active group: 1, 2.");
			h.board([...due, active[0], row(2), { ...row(6), description: "new dependency info" }]);
			const writes = () =>
				h.branch.filter((entry) => entry.type === "custom" && entry.customType === "rpiv-todo-state").length;
			const before = writes();
			if (receiptError)
				vi.mocked(h.pi.sendMessage).mockImplementationOnce(() => {
					throw new Error("receipt unavailable");
				});
			first.resolve({
				items: [
					keep(1, [src]),
					keep(2, [src]),
					keep(3),
					{
						id: 4,
						kind: "update",
						reason: "The whole item completed.",
						sources: [src],
						patch: { status: "completed" },
					},
					unverified(5, "No evidence to describe its wait."),
				],
			});
			await flush();
			expect(h.state().tasks.find(({ id }) => id === 4)?.status).toBe("completed");
			const result = replayAudit(h.branch);
			expect([...result.reviews.keys()]).toEqual([4]);
			expect([...result.observations.keys()]).toEqual([5]);
			expect(writes()).toBe(before + 1);
			expect(h.pi.sendMessage).toHaveBeenCalledExactlyOnceWith(
				expect.objectContaining({
					display: true,
					content: expect.stringMatching(/#4 pending → completed[\s\S]*#5 unverified/),
				}),
				{ deliverAs: "steer", triggerTurn: true },
			);
			expect(vi.mocked(h.pi.sendMessage).mock.calls[0][0].content).not.toContain("skipped");
			expect(h.ctx.ui.notify).toHaveBeenCalledWith(
				expect.stringMatching(/#1 skipped[\s\S]*#2 skipped[\s\S]*#3 skipped/), "info",
			);
			expect(vi.mocked(h.ctx.ui.notify).mock.calls[0][0]).not.toMatch(/#4|#5/);
			await h.loops(1);
			expect(h.requests()).toEqual([[1, 2, 3, 4, 5]]);
			h.respond(() => ({ items: [keep(3)] }));
			await h.command("todo-audit");
			await flush();
			expect(h.requests()).toEqual([[1, 2, 3, 4, 5], [3]]);
			expect(writes()).toBe(before + 1);
			expect(replayAudit(h.branch).reviews.has(3)).toBe(true);
			expect(h.pi.sendMessage).toHaveBeenCalledOnce();
		} finally {
			first.resolve({ items: [] });
			await h.close();
		}
	},
);

it("collects 18/19/20 activations together and resumes only the unverified part of their group", async () => {
	const h = harness();
	try {
		h.seedLoops(16);
		await h.start();
		await h.loop();
		await h.turnStart();
		const tasks = [18, 19, 20].map((id) => row(id, "in_progress"));
		h.board(tasks.slice(0, 1));
		await h.loop("#18 has its own running job.");
		h.board(tasks.slice(0, 2));
		await h.loop("#19 has a separate running job.");
		expect(h.requests()).toEqual([]);
		h.respond(() => ({ items: [keep(18, [h.lastReport()]), keep(19, [h.lastReport()]), keep(20), keep(30, [h.lastReport()])] }));
		h.board(tasks);
		await h.loop("The #18 and #19 jobs remain underway; work reported for #20 is unclear.");
		expect(h.requests()).toEqual([]);
		await h.loops(9);
		h.board([...tasks, row(30, "in_progress")]);
		await h.loop("A fourth job starts for #30 alongside the others.");
		expect(h.requests()).toEqual([]);
		await h.turnStart();
		await flush();
		expect(h.requests()).toEqual([[18, 19, 20, 30]]);
		expect(h.pi.sendMessage).toHaveBeenCalledOnce();
		await h.close();
		h.select([...h.branch]);
		await h.emit("session_start");
		await h.loops(10);
		await h.command("todo-audit");
		expect(h.requests()).toEqual([[18, 19, 20, 30]]);
		h.respond(() => ({ items: [keep(20, [h.lastReport()])] }));
		await h.loop("#20's independent job has now completed step one and continues step two.");
		await h.command("todo-audit");
		await flush();
		expect(h.requests()).toEqual([[18, 19, 20, 30], [20]]);
		expect(h.pi.sendMessage).toHaveBeenCalledOnce();
		expect(replayAudit(h.branch).activations.size).toBe(0);
	} finally {
		await h.close();
	}
});

it("replays outstanding concurrency demand on the first completed loop after reattachment", async () => {
	const h = harness();
	try {
		await h.start();
		h.board([row(1, "in_progress")]);
		await h.loops(9);
		const open = h.openTool();
		h.board([row(1, "in_progress"), row(2, "in_progress")]);
		await h.loops(1);
		await h.close();
		h.closeTool(open);
		await h.settle();
		expect(h.requests()).toEqual([]);
		h.select([...h.branch]);
		h.respond(() => ({ items: [keep(1), keep(2)] }));
		await h.emit("session_start");
		await flush();
		expect(h.requests()).toEqual([]);
		await h.loops(1);
		expect(h.requests()).toEqual([]);
		await h.turnStart();
		await flush();
		expect(h.requests()).toEqual([[1, 2]]);
		expect(h.pi.sendMessage).toHaveBeenCalledOnce();
	} finally {
		await h.close();
	}
});

it("reconciles a compaction that replaced the live anchor without running two inquiries", async () => {
	const h = harness();
	const old = deferred<unknown>();
	try {
		await h.start();
		h.board([row(1)]);
		await h.loops(59);
		h.respond(() => old.promise);
		const anchor = await h.loop();
		expect(h.requests()).toEqual([]);
		await h.turnStart();
		expect(h.run.mock.calls[0][0].fork.anchorId).toBe(anchor);
		h.select(h.branch.slice(0, -1));
		h.respond(() => ({ items: [keep(1)] }));
		await h.emit("session_compact");
		expect(h.run.mock.calls[0][0].signal?.aborted).toBe(true);
		expect(h.requests()).toEqual([[1]]);
		old.resolve({ items: [keep(1)] });
		await flush();
		expect(h.requests()).toEqual([[1]]);
		await h.turnStart();
		await flush();
		expect(h.requests()).toEqual([[1], [1]]);
		expect(replayAudit(h.branch).reviews.has(1)).toBe(true);
		expect(h.pi.sendMessage).not.toHaveBeenCalled();
	} finally {
		old.resolve({ items: [] });
		await h.close();
	}
});

it("evaluates a terminal loop-30 checkpoint only on the next main start", async () => {
	vi.useFakeTimers();
	const h = harness();
	try {
		await h.start();
		h.board([row(1)]);
		h.respond(() => ({ items: [keep(1)] }));
		await h.loops(29);
		const evaluations = h.evaluations.length;
		const requests = h.requests().length;
		expect(requests).toBe(0);
		await h.startWork();
		// The final reply crosses both the loop-30 grid and the item's work age. Nothing may judge it.
		await h.work(31);
		await h.loop("Final answer");
		await h.settle();
		await vi.advanceTimersByTimeAsync(60 * MINUTE);
		expect(h.evaluations).toHaveLength(evaluations);
		expect(h.requests()).toHaveLength(requests);
		expect(replayAudit(h.branch).delay).toBeUndefined();
		expect(vi.getTimerCount()).toBe(0);
		await h.turnStart();
		await flush();
		expect(h.evaluations).toHaveLength(evaluations + 1);
		expect(h.requests()).toEqual([[1]]);
	} finally {
		await h.close();
	}
});

it("does not evaluate or dispatch an automatic check from any event except an owned main start", async () => {
	vi.useFakeTimers();
	const h = harness();
	try {
		await h.start();
		h.board([row(1)]);
		h.respond(() => ({ items: [keep(1)] }));
		await h.loops(29);
		await h.startWork();
		await h.work(31);
		const snapshot = () => ({ evaluations: h.evaluations.length, requests: h.requests().length });
		const before = snapshot();
		await h.loop("Usable closed prefix");
		await h.emit("turn_end", { messageEntryId: h.lastReport(), outcome: "completed" });
		await h.settle();
		await h.emit("model_select");
		await h.emit("session_compact");
		h.childWork(true);
		await h.work(1);
		h.childWork(false);
		await h.settle();
		h.board([row(1)]);
		await flush();
		await vi.advanceTimersByTimeAsync(10 * MINUTE);
		expect(snapshot()).toEqual(before);
		expect(vi.getTimerCount()).toBe(0);
		await h.turnStart();
		await flush();
		expect(h.evaluations).toHaveLength(before.evaluations + 1);
		expect(h.requests()).toEqual([[1]]);
		expect(snapshot()).toEqual({ evaluations: before.evaluations + 1, requests: 1 });
		const navigated = snapshot();
		await h.emit("session_tree");
		await flush();
		expect(snapshot()).toEqual(navigated);
	} finally {
		await h.close();
	}
});

it("does not check each item when it crosses its own age", async () => {
	const h = harness();
	try {
		await h.start();
		h.board([row(1), row(2), row(3)]);
		h.respond((opts) => ({ items: requested(opts).map((id) => keep(id)) }));
		await h.loops(30);
		expect(h.requests()).toEqual([]);
		await h.turnStart();
		expect(h.requests()).toEqual([]);
		await h.loops(1);
		expect(h.requests()).toEqual([]);
		await h.turnStart();
		expect(replayAudit(h.branch).loops).toBe(31);
		expect(h.requests()).toEqual([]);
		await h.loops(29);
		expect(h.requests()).toEqual([]);
		await h.turnStart();
		expect(replayAudit(h.branch).loops).toBe(60);
		expect(h.requests()).toEqual([[1, 2, 3]]);
	} finally {
		await h.close();
	}
});

it("does not claim when a turn starts before the new prompt is persisted", async () => {
	const h = harness();
	try {
		await h.start();
		h.board([row(1)]);
		h.respond(() => ({ items: [keep(1)] }));
		await h.loops(59);
		await h.loop("Closed loop 60");
		const evaluations = h.evaluations.length;
		expect(h.requests()).toEqual([]);
		await h.emit("input", { source: "interactive", text: "Replace the plan" });
		await h.turnStart();
		expect(h.evaluations).toHaveLength(evaluations);
		expect(h.requests()).toEqual([]);
		await h.human("Replace the plan");
		await h.turnStart();
		await flush();
		expect(h.evaluations).toHaveLength(evaluations + 1);
		expect(h.requests()).toEqual([[1]]);
	} finally {
		await h.close();
	}
});

it("steers one reportable receipt and does not re-spend that checkpoint on the following start", async () => {
	const h = harness();
	try {
		await h.start();
		h.board([row(1)]);
		h.respond(() => ({ items: [unverified(1, "The wait is not established.")] }));
		await h.loops(60);
		expect(h.requests()).toEqual([]);
		expect(h.pi.sendMessage).not.toHaveBeenCalled();
		await h.turnStart();
		await flush();
		expect(h.requests()).toEqual([[1]]);
		expect(h.pi.sendMessage).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({
				customType: "pi-audit-todo",
				display: true,
				content: expect.stringContaining("#1 unverified:"),
			}),
			{ deliverAs: "steer", triggerTurn: true },
		);
		const evaluations = h.evaluations.length;
		await h.turnStart();
		await flush();
		expect(h.evaluations).toHaveLength(evaluations + 1);
		expect(h.evaluations.at(-1)?.items).toBe(false);
		expect(h.requests()).toEqual([[1]]);
		expect(h.pi.sendMessage).toHaveBeenCalledOnce();
	} finally {
		await h.close();
	}
});
