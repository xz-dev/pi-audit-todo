import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fauxAssistantMessage, fauxProvider, fauxToolCall, type TranscriptContext } from "@earendil-works/pi-ai";
import {
	type AgentSession,
	createAgentSession,
	DefaultResourceLoader,
	type ExtensionUIContext,
	ModelRuntime,
	SessionManager,
	SettingsManager,
} from "@earendil-works/pi-coding-agent";
import { createMockUI } from "@juicesharp/rpiv-test-utils";
import type { PrivateInquiryInput } from "pi-extension-utils/private-inquiry";
import { expect, it, vi } from "vitest";
import type { AuditDecision } from "./audit/decision.ts";
import { replayAudit } from "./audit/history.ts";
import todo from "./index.ts";

const RECEIPT = "pi-audit-todo";

function deferred() {
	let resolve!: () => void;
	const promise = new Promise<void>((done) => {
		resolve = done;
	});
	return { promise, resolve };
}

function textOf(context: TranscriptContext): string {
	return context.messages
		.map((message) => {
			if (typeof message.content === "string") return message.content;
			if (!Array.isArray(message.content)) return "";
			return message.content.map((part) => (part.type === "text" ? part.text : "")).join("\n");
		})
		.join("\n");
}

function scriptedRun(inquiries: string[], hold?: Promise<void>) {
	return async (opts: PrivateInquiryInput<AuditDecision>) => {
		inquiries.push(opts.prompt("result.json"));
		const verdict = opts.validate({
			items: [{ id: 1, kind: "unverified", reason: "The wait is not established.", sources: [] }],
		});
		if (!verdict.valid) throw new Error(verdict.error);
		if (hold) await hold;
		return { kind: "decision" as const, sessionId: "private", decision: verdict.value, reconsidered: false };
	};
}

async function withHost(
	run: (opts: PrivateInquiryInput<AuditDecision>) => Promise<{ kind: "decision"; sessionId: string; decision: AuditDecision; reconsidered: boolean }>,
	body: (session: AgentSession, faux: ReturnType<typeof fauxProvider>) => Promise<void>,
) {
	const root = mkdtempSync("/var/tmp/pi-audit-todo-wake-");
	const faux = fauxProvider({ provider: "faux", models: [{ id: "scripted" }] });
	const settingsManager = SettingsManager.inMemory();
	const runtime = await ModelRuntime.create({
		authPath: join(root, "auth.json"),
		modelsPath: join(root, "models.json"),
	});
	runtime.registerNativeProvider(faux.provider);
	let session: AgentSession | undefined;
	const uiContext = createMockUI();
	try {
		const resourceLoader = new DefaultResourceLoader({
			cwd: root,
			agentDir: root,
			settingsManager,
			extensionFactories: [
				{
					name: "todo",
					factory: (pi) => {
						todo(pi, undefined, {
							enabled: true,
							run,
							createRuntime: async () => ({
								fork: async () => {
									throw new Error("The scripted host run does not fork");
								},
								dispose: async () => {},
							}),
							now: () => 0,
						});
					},
				},
			],
		});
		await resourceLoader.reload();
		const opened = await createAgentSession({
			cwd: root,
			agentDir: root,
			modelRuntime: runtime,
			resourceLoader,
			settingsManager,
			sessionManager: SessionManager.create(root, root),
			model: faux.getModel(),
		});
		session = opened.session;
		await session.bindExtensions({ uiContext: uiContext as unknown as ExtensionUIContext });
		await body(session, faux);
	} finally {
		await session?.extensionRunner.emit({ type: "session_shutdown", reason: "quit" });
		session?.dispose();
		rmSync(root, { recursive: true, force: true });
	}
}

/**
 * Tool batches keep one prompt alive. `loops` completed ordinary loops end on a final text reply,
 * so a script of 30 closes loop 30 with no following start, and 31 leaves the item past its age.
 */
function closeLoops(loops: number) {
	return [
		fauxAssistantMessage(fauxToolCall("todo", { action: "create", tasks: [{ subject: "Track the work" }] })),
		...Array.from({ length: loops - 2 }, () => fauxAssistantMessage(fauxToolCall("todo", { action: "list" }))),
		fauxAssistantMessage("Final answer"),
	];
}

it("sends no private request when the final answer closes loop 30", async () => {
	const inquiries: string[] = [];
	await withHost(scriptedRun(inquiries), async (session, faux) => {
		const script = closeLoops(30);
		faux.setResponses(script);
		await session.prompt("Track the outstanding work.");
		expect(session.isStreaming).toBe(false);
		expect(replayAudit(session.sessionManager.getBranch()).loops).toBe(30);
		expect(inquiries).toEqual([]);
		expect(faux.state.callCount).toBe(script.length);
		expect(session.sessionManager.getBranch().some((entry) => entry.type === "custom_message" && entry.customType === RECEIPT)).toBe(false);
	});
});

it("inserts one steered receipt while the parent is busy and does not start another run", async () => {
	const inquiries: string[] = [];
	await withHost(scriptedRun(inquiries), async (session, faux) => {
		let continuationSawReceipt = false;
		const script = [
			fauxAssistantMessage(fauxToolCall("todo", { action: "create", tasks: [{ subject: "Track the work" }] })),
			...Array.from({ length: 30 }, () => fauxAssistantMessage(fauxToolCall("todo", { action: "list" }))),
			async () => {
				await session.prompt("/todo-audit");
				for (let i = 0; i < 20; i++) await Promise.resolve();
				return fauxAssistantMessage(fauxToolCall("todo", { action: "list" }));
			},
			(context: TranscriptContext) => {
				continuationSawReceipt = textOf(context).includes("TODO audit");
				return fauxAssistantMessage("Continuing after the steered receipt");
			},
		];
		faux.setResponses(script);
		await session.prompt("Track the outstanding work.");
		expect(inquiries).toHaveLength(1);
		expect(continuationSawReceipt).toBe(true);
		expect(faux.state.callCount).toBe(script.length);
		expect(session.isStreaming).toBe(false);
		const branch = session.sessionManager.getBranch();
		const receiptAt = branch.findIndex((entry) => entry.type === "custom_message" && entry.customType === RECEIPT);
		const toolAt = branch.reduce(
			(found, entry, index) =>
				entry.type === "message" && entry.message.role === "toolResult" && entry.message.toolName === "todo" ? index : found,
			-1,
		);
		const lastAssistant = branch.reduce(
			(found, entry, index) => (entry.type === "message" && entry.message.role === "assistant" ? index : found),
			-1,
		);
		expect(receiptAt).toBeGreaterThan(toolAt);
		expect(lastAssistant).toBeGreaterThan(receiptAt);
		await session.waitForIdle();
		expect(faux.state.callCount).toBe(script.length);
		expect(inquiries).toHaveLength(1);
	});
});

it("wakes an idle parent once for a reportable receipt and does not re-spend the checkpoint", async () => {
	const inquiries: string[] = [];
	const gate = deferred();
	await withHost(scriptedRun(inquiries, gate.promise), async (session, faux) => {
		faux.setResponses(closeLoops(31));
		await session.prompt("Track the outstanding work.");
		expect(replayAudit(session.sessionManager.getBranch()).loops).toBe(31);
		expect(inquiries).toEqual([]);
		await session.prompt("/todo-audit");
		expect(inquiries).toHaveLength(1);
		const callsAfterAdmission = faux.state.callCount;
		let woke = false;
		faux.appendResponses([
			(context) => {
				woke = textOf(context).includes("TODO audit") && textOf(context).includes("#1 unverified:");
				return fauxAssistantMessage("Acknowledged the audit");
			},
		]);
		gate.resolve();
		await vi.waitFor(() => expect(faux.state.callCount).toBe(callsAfterAdmission + 1));
		await session.waitForIdle();
		expect(session.isStreaming).toBe(false);
		expect(woke).toBe(true);
		expect(inquiries).toHaveLength(1);
		faux.appendResponses([fauxAssistantMessage("Ordinary follow-up")]);
		await session.prompt("Continue with the existing board.");
		expect(inquiries).toHaveLength(1);
		expect(faux.state.callCount).toBe(callsAfterAdmission + 2);
	});
});
