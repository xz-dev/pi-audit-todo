import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { probePiAgentState } from "pi-extension-utils/pi-agent-state";
import {
	captureAnchor,
	type PrivateRuntime,
	runPrivateInquiry,
} from "pi-extension-utils/private-inquiry";
import {
	buildInquiryCorrection,
	describeInquiryRejection,
	formatInquiryFailure,
	formatInquiryProgress,
	inquiryFailureSummary,
	type InquiryProgress,
} from "pi-extension-utils/private-inquiry-feedback";
import { getState, sid } from "../state/store.ts";
import { commitTodo } from "../todo.ts";
import { sanitizeTerminalText } from "../tool/sanitize.ts";
import type { Task } from "../tool/types.ts";
import { createActivityDomain, WorkClock } from "./activity.ts";
import { type AuditDecision, type Choice, evidence, makePrompt, validateAuditDecision } from "./decision.ts";
import {
	ACTIVE_THRESHOLD,
	ANSWER_ENTRY,
	activeEvidenceAfter,
	activeGroup,
	activeIds,
	type Baseline,
	canBatchAtNextGrid,
	CHECK_INTERVAL,
	CLOCK_ENTRY,
	type CheckCursor,
	collectTargets,
	createAuditReplay,
	DELAY_ENTRY,
	dependencyRevisions,
	dueChecks,
	type EmptyPeriod,
	type History,
	type Observation,
	ordinaryLoop,
	REVIEW_ENTRY,
	type Reviewed,
	replayAudit,
	SETTLED_ENTRY,
} from "./history.ts";

const RECEIPT = "pi-audit-todo";
const FOLLOW_UP = {
	scope: [
		"Reconcile scope with the latest request and later work. Update or split what remains. Delete only if obsolete and explicitly authorized.",
		"If only part is underway, keep it in_progress. Track deferred work as pending with its prerequisite or resumption condition.",
	].join("\n"),
	result: "Verify the result against all acceptance criteria. Preserve any unfinished work. Do not repeat verified work.",
	blocker: "Check the blocker before changing the board. Record a confirmed prerequisite or resumption condition. Correct stale dependencies.",
	timing: "Revisit timing. Check priorities and prerequisites. Decide whether to start or resume now. If not, name the next checkpoint or blocker.",
	progress: [
		"Verify actual progress before changing the board. Do not restart work just because records are missing.",
		"Continue authorized work that can proceed. Keep only work actually underway in_progress.",
		"Mark paused work pending. Record its prerequisite or resumption condition.",
		"If only part can proceed, track the deferred part separately.",
	].join("\n"),
	facts: "Verify the missing facts before changing the board.",
};
const PROGRESS_KEY = "pi-audit-todo:progress";
const RETRY_WORK_MS = 60_000;
const WHOLE_ATTEMPT_LIMIT = 3;
const domain = createActivityDomain();
const participants = new Set<object>();
let root: object | undefined;

export interface AuditOptions {
	enabled: boolean;
	createRuntime?: () => Promise<PrivateRuntime>;
	run?: typeof runPrivateInquiry<AuditDecision>;
	now?: () => number;
	activity?: ReturnType<typeof createActivityDomain>;
	/** Test seam: observes each automatic eligibility evaluation, which happens only at an owned main turn start. */
	onEvaluate?: (evaluation: { loops: number; workMs: number; items: boolean; omission: boolean }) => void;
}

interface ClaimedInquiry {
	ids: number[];
	periodic: number[];
	concurrent: number[];
	group: ReturnType<typeof activeGroup>;
	questions: Map<number, Observation>;
	emptyPeriod?: EmptyPeriod;
	refs: ReturnType<typeof evidence>;
	sourceOrder: Map<string, number>;
	key: string;
	history: History;
	anchor: string;
	model: string;
	ctx: ExtensionContext;
	abort: AbortController;
	/** Check cursors before admission, restored when the admitted check failed or was cancelled unexamined. */
	restore?: Schedule;
}

/** Branch-local cursors of handled checks, plus whether the initial check is still owed. */
interface Schedule extends CheckCursor {
	initial?: "loop" | "start";
	/** An admitted item check ended without examining the work: failure, cancellation or a replaced prefix. */
	unexamined?: boolean;
}

function sameEmptyPeriod(period: EmptyPeriod, current: EmptyPeriod | undefined): boolean {
	return current?.id === period.id && current.loops === period.loops;
}

function sameIds(a: readonly number[], b: readonly number[]): boolean {
	return a.length === b.length && a.every((id) => b.includes(id));
}

function choiceDependencies(choice: Choice, history: History): number[] {
	return [
		...(history.items.get(choice.id)?.task.blockedBy ?? []),
		...(choice.kind === "update"
			? [...(choice.patch.addBlockedBy ?? []), ...(choice.patch.removeBlockedBy ?? [])]
			: []),
	];
}

function dependenciesFirst(choices: readonly Choice[], history: History): Choice[] {
	const byId = new Map(choices.map((choice) => [choice.id, choice]));
	const seen = new Set<number>();
	const ordered: Choice[] = [];
	function visit(choice: Choice) {
		if (seen.has(choice.id)) return;
		seen.add(choice.id);
		for (const id of choiceDependencies(choice, history)) {
			const dep = byId.get(id);
			if (dep?.kind === "update" || dep?.kind === "delete") visit(dep);
		}
		ordered.push(choice);
	}
	for (const choice of choices) visit(choice);
	return ordered;
}

function isAfter(order: ReadonlyMap<string, number>, ref: string, boundary?: string | null): boolean {
	const index = boundary == null ? undefined : order.get(boundary);
	return index !== undefined && (order.get(ref) ?? -1) > index;
}

function changes(before: Task | undefined, after: Task | undefined): string {
	if (!before || !after) return "changed";
	const fields: string[] = [];
	if (before.status !== after.status) fields.push(`${before.status} → ${after.status}`);
	if (before.description !== after.description) fields.push("description updated");
	if (before.activeForm !== after.activeForm) fields.push("activity label updated");
	if (!sameIds(before.blockedBy ?? [], after.blockedBy ?? [])) {
		fields.push(
			after.blockedBy?.length
				? `dependencies: ${after.blockedBy.map((id) => `#${id}`).join(", ")}`
				: "dependencies cleared",
		);
	}
	return fields.join("; ") || "updated";
}

type InquiryFailure = Extract<Awaited<ReturnType<typeof runPrivateInquiry>>, { error: string }>;

function failureNotice(result: InquiryFailure): string {
	const category = result.kind === "decision-failed" ? "invalid" : result.stage === "setup" ? "setup" : "execution";
	const error = result.kind === "decision-failed" && result.rejection ? describeInquiryRejection(result.rejection) : result.error;
	const limited = result.kind === "execution-error" && result.forkSizeLimit;
	return formatInquiryFailure({
		summary: limited
			? "TODO audit: fork size limit reached. Automatic reviews paused on this branch. Retry with /todo-audit."
			: `TODO audit: private review failed after ${WHOLE_ATTEMPT_LIMIT} attempts; ${inquiryFailureSummary(category)}. No unverified result was applied.`,
		error,
		...(result.session ? { session: result.session } : {}),
		columns: process.stdout.columns,
		text: {
			strip: (text) => text.split("\n").map(sanitizeTerminalText).join("\n"),
			wrap: wrapTextWithAnsi,
			truncate: truncateToWidth,
		},
	});
}

/** The only parent write path is the board owner's synchronous tool commit lane. */
export function installTodoAudit(pi: ExtensionAPI, refresh: () => Promise<void>, options: AuditOptions) {
	const activity = options.activity ?? domain;
	const token = {};
	const attachments = new Map<string, object>();
	let ctx: ExtensionContext | undefined;
	let clock = new WorkClock(0, options.now);
	let lastPersisted = 0;
	let stopActivity: (() => void) | undefined;
	let runtime: Promise<PrivateRuntime> | undefined;
	let running: ClaimedInquiry | undefined;
	let display: {
		job: ClaimedInquiry;
		latest: InquiryProgress;
		redraw?: () => void;
		tick?: ReturnType<typeof setInterval>;
		abort: () => void;
	} | undefined;
	// Automatic checks are derived from branch totals at an owned main turn start; nothing is queued between starts.
	let schedule: Schedule = { loops: 0, workMs: 0, omissionLoops: 0 };
	// Accounting fact from turn_end: an ordinary main loop completed live since this attachment.
	let completedSinceAttach = false;
	// Human input invalidated the current authority and its message has not reached the branch yet.
	let awaitingInput = false;
	let generation: string;
	let localDelay: Baseline | undefined;
	const oversizedAnchors = new Set<string>();
	const retired = () => root !== token || !ctx;
	let replay = createAuditReplay();
	const history = () => replay(ctx?.sessionManager.getBranch() ?? []);
	const checkpoint = () => {
		if (retired()) return;
		const workMs = clock.at();
		if (workMs <= lastPersisted) return;
		try {
			pi.appendEntry(CLOCK_ENTRY, workMs);
			lastPersisted = workMs;
		} catch {
			// A bookkeeping failure must never prevent ordinary board operations.
		}
	};
	const disabled = () => options.enabled === false || process.env.PI_AUDIT_TODO_DISABLE === "1";
	const notify = (message: string, level: "info" | "warning") => {
		try {
			ctx?.ui.notify(message, level);
		} catch {
			// A notification failure cannot change board or retry authority.
		}
	};

	function clearProgress(job: ClaimedInquiry) {
		if (display?.job !== job) return;
		const { tick, abort } = display;
		display = undefined;
		clearInterval(tick);
		job.abort.signal.removeEventListener("abort", abort);
		try {
			if (job.ctx.mode === "tui") job.ctx.ui.setWidget(PROGRESS_KEY, undefined);
			else if (job.ctx.mode === "rpc") job.ctx.ui.setStatus(PROGRESS_KEY, undefined);
		} catch { /* Optional display only. */ }
	}

	function showProgress(job: ClaimedInquiry, latest: InquiryProgress) {
		const { ui, mode } = job.ctx;
		if (running !== job || !current(job) || (mode !== "tui" && mode !== "rpc")) return;
		if (display?.job === job) {
			display.latest = latest;
			display.redraw?.();
			return;
		}
		const state: NonNullable<typeof display> = { job, latest, abort: () => clearProgress(job) };
		display = state;
		job.abort.signal.addEventListener("abort", state.abort, { once: true });
		const text = (width?: number) => formatInquiryProgress(state.latest, {
			label: "TODO audit",
			details: true,
			...(width === undefined ? {} : { width: { columns: width, truncate: truncateToWidth } }),
		});
		try {
			if (mode === "tui") {
				ui.setWidget(PROGRESS_KEY, (tui, theme) => {
					state.redraw = () => tui.requestRender();
					return {
						render(width) {
							if (display !== state) return [];
							const line = text(width);
							try { return [theme.bg("toolPendingBg", theme.fg("accent", line))]; }
							catch { return [line]; }
						},
						invalidate() {},
					};
				}, { placement: "belowEditor" });
			} else {
				state.redraw = () => ui.setStatus(PROGRESS_KEY, text());
				state.redraw();
			}
			state.tick = setInterval(() => {
				try {
					if (!current(job)) clearProgress(job);
					else state.redraw?.();
				} catch { clearProgress(job); }
			}, 1_000);
			state.tick.unref?.();
		} catch { clearProgress(job); }
	}

	function acquireRuntime(): Promise<PrivateRuntime> {
		if (runtime) return runtime;
		const create =
			options.createRuntime ??
			(() => import("private-inquiry-subagents-runtime/watchdog-runtime").then((m) => m.createWatchdogRuntime()));
		const acquiring = Promise.resolve()
			.then(create)
			.catch((error: unknown) => {
				if (runtime === acquiring) runtime = undefined;
				throw error;
			});
		runtime = acquiring;
		return acquiring;
	}

	function revoke() {
		running?.abort.abort();
	}

	function current(job: ClaimedInquiry, now = history()): boolean {
		return (
			!retired() &&
			!disabled() &&
			!job.abort.signal.aborted &&
			sid(ctx!) === sid(job.ctx) &&
			ctx!.sessionManager.getBranch().some((entry) => entry.id === job.anchor) &&
			now.generation === job.history.generation &&
			now.user === job.history.user
		);
	}

	/** Records a failure or cancellation baseline. The unexamined check stays due for a later permitted start. */
	function defer(h: History, job?: ClaimedInquiry) {
		if (job?.restore && running === job) schedule = { ...job.restore, unexamined: true };
		localDelay = { loops: h.loops, workMs: clock.at() };
		checkpoint();
		try {
			pi.appendEntry(DELAY_ENTRY, { generation: h.generation, ...localDelay });
		} catch {
			// Keep the delay in memory if it could not be checkpointed.
		}
	}

	function settle(job: ClaimedInquiry, decision: AuditDecision) {
		const { sourceOrder } = job;
		const snapshot = history();
		if (!current(job, snapshot)) return;
		const cohortCurrent =
			JSON.stringify(job.group) === JSON.stringify(activeGroup(snapshot)) &&
			job.group.every(([id]) => snapshot.items.get(id)?.revision === job.history.items.get(id)?.revision);
		const originalBoard = getState(sid(job.ctx));
		const notices: string[] = [];
		const lines: string[] = [];
		const findings = new Map<keyof typeof FOLLOW_UP, Choice[]>();
		const verifyWrites: string[] = [];
		const accepted = new Map<number, string | undefined>();
		const applied = new Set<number>();
		const handled = new Set<number>();
		const observations: Observation[] = [];
		for (const choice of dependenciesFirst(decision.items, job.history)) {
			const before = snapshot.items.get(choice.id);
			const original = job.history.items.get(choice.id);
			const staleDep = choiceDependencies(choice, job.history).some(
				(id) => applied.has(id) || snapshot.items.get(id)?.revision !== job.history.items.get(id)?.revision,
			);
			if (
				(job.concurrent.includes(choice.id) && !cohortCurrent) ||
				!before ||
				before.revision !== original?.revision ||
				staleDep
			) {
				notices.push(`#${choice.id} skipped: newer board information.`);
				continue;
			}
			const { reason } = choice;
			if (choice.kind === "unverified") {
				const question = job.questions.get(choice.id)!;
				observations.push(question);
				const action = choice.followUp ?? (before.task.status === "in_progress" ? "progress" : "facts");
				const group = findings.get(action) ?? [];
				group.push(choice);
				findings.set(action, group);
				continue;
			}
			if (choice.kind === "keep") {
				if (before.task.status === "in_progress") {
					// Compare against the live cutoff within this fork's frozen prefix.
					const cutoff = activeEvidenceAfter(before, sourceOrder);
					if (!choice.sources.some((ref) => isAfter(sourceOrder, ref, cutoff))) {
						notices.push(`#${choice.id} unverified: newer review already covers this evidence.`);
						continue;
					}
				}
				accepted.set(choice.id, reason);
				handled.add(choice.id);
				continue;
			}
			try {
				const passed = commitTodo(
					pi,
					sid(job.ctx),
					choice.kind,
					choice.kind === "update" ? choice.patch : { id: choice.id },
					(board) => {
						const live = board.tasks.find((task) => task.id === choice.id);
						return (
							live === originalBoard.tasks.find((task) => task.id === choice.id) &&
							JSON.stringify(live) === JSON.stringify(before.task)
						);
					},
					checkpoint,
				);
				if (passed) handled.add(choice.id);
				if (!passed || passed.op.kind === "error" || (passed.op.kind === "update" && !passed.op.changed)) {
					notices.push(`#${choice.id} not changed: board rejected the proposed operation or it had no effect.`);
					continue;
				}
				applied.add(choice.id);
				accepted.set(choice.id, undefined);
				lines.push(
					`Applied: #${choice.id} ${changes(
						before.task,
						passed.state.tasks.find((t) => t.id === choice.id),
					)}: ${reason}`,
				);
			} catch {
				lines.push(`#${choice.id} write unverified: The board may already contain the change.`);
				verifyWrites.push(`#${choice.id}`);
			}
		}
		if (applied.size)
			void refresh().catch(() => notify("TODO audit updated the board, but its panel could not be refreshed.", "warning"));
		const final = history();
		const reviews: Reviewed[] = [...accepted].flatMap(([id, keepReason]) => {
			const item = final.items.get(id);
			if (!item) return [];
			const evidenceCutoff = keepReason !== undefined && item.activeSince ? job.anchor : (item.activeCutoff ?? item.activeSince);
			return [{ id, revision: item.revision, loops: final.loops, workMs: clock.at(), evidenceCutoff, keepReason }];
		});
		const remainingGroup = activeGroup(final);
		const admittedGroup = new Map(job.group);
		const covered =
			cohortCurrent && remainingGroup.every(([id, since]) => admittedGroup.get(id) === since)
				? remainingGroup.flatMap(([id]) => {
						const revision = final.items.get(id)!.revision;
						return (job.concurrent.includes(id) && handled.has(id)) || job.history.covered.get(id) === revision
							? [[id, revision]]
							: [];
					})
				: [];
		let noticeLevel: "info" | "warning" = "info";
		try {
			if (reviews.length) {
				checkpoint();
				pi.appendEntry(REVIEW_ENTRY, reviews);
			}
			if (covered.length || observations.length)
				pi.appendEntry(ANSWER_ENTRY, {
					generation: final.generation,
					anchor: job.anchor,
					group: remainingGroup,
					covered,
					observations,
				});
		} catch {
			noticeLevel = "warning";
			notices.push("Review checkpoint unverified. Board changes are saved separately.");
		}
		let omissionSources: string | undefined;
		if (decision.omission && job.emptyPeriod && sameEmptyPeriod(job.emptyPeriod, final.emptyPeriod) && !final.hasOpenLoop) {
			const branch = job.ctx.sessionManager.getBranch();
			const anchorIndex = branch.findIndex(({ id }) => id === job.anchor);
			const signature = JSON.stringify(decision.omission.sources);
			const alreadySent = branch.some((entry) => entry.type === "custom_message" && entry.customType === RECEIPT &&
				(entry.details as { omissionSources?: unknown } | undefined)?.omissionSources === signature);
			// A finding belongs to its frozen evidence. A newer report may have completed that work.
			if (anchorIndex >= 0 && !evidence(branch.slice(anchorIndex + 1)).size && !alreadySent) {
				omissionSources = signature;
				lines.push(
					`Untracked work: ${decision.omission.work}`,
					"Add the missing TODO. Continue if the work is still authorized and can proceed.",
					"If blocked, track it as pending with its prerequisite or resumption condition.",
				);
			}
		}
		if (notices.length && ctx?.mode === "tui") notify(["TODO audit", ...notices].join("\n"), noticeLevel);
		for (const [action, group] of findings) {
			const ids = group.map(({ id }) => `#${id}`).join(", ");
			lines.push("", ...group.map(({ id, reason }) => `#${id} unverified: ${reason}`), `For ${ids}: ${FOLLOW_UP[action]}`);
		}
		if (verifyWrites.length)
			lines.push(
				`\nFor ${verifyWrites.join(", ")}: Check the persisted board before retrying.`,
				"Retry only if the change is missing and still valid.",
			);
		const itemScope = job.concurrent.length
			? job.periodic.length
				? "maintenance and parallel work"
				: "parallel work"
			: job.periodic.length ? "maintenance" : "";
		const scope = [itemScope, omissionSources && "untracked work"].filter(Boolean).join(" and ");
		if (lines.length)
			pi.sendMessage(
				{
					customType: RECEIPT,
					display: true,
					content: [
						`TODO audit · ${scope}`,
						...lines,
						"\nThis audit grants no new authority. Stay within the user's existing instructions.",
					].join("\n"),
					details: { key: job.key, ...(omissionSources && { omissionSources }) },
				},
				{ deliverAs: "steer", triggerTurn: true },
			);
	}

	async function inquire(job: ClaimedInquiry) {
		const { refs, sourceOrder } = job;
		const board = [...job.history.items.values()].map((item) => item.task);
		const activeCutoffs = new Map(
			job.ids.flatMap((id) => {
				const item = job.history.items.get(id);
				return item?.task.status === "in_progress" ? [[id, activeEvidenceAfter(item, sourceOrder)] as const] : [];
			}),
		);
		const afterCreation = (id: number, ref: string) => isAfter(sourceOrder, ref, job.history.items.get(id)?.created);
		const freshActiveSource = (id: number, ref: string) => isAfter(sourceOrder, ref, activeCutoffs.get(id));
		return (options.run ?? runPrivateInquiry<AuditDecision>)({
			runtime: acquireRuntime,
			wholeAttemptLimit: WHOLE_ATTEMPT_LIMIT,
			fork: {
				parent: job.ctx.sessionManager,
				parentProviderRegistry: job.ctx.modelRegistry,
				cwd: job.ctx.cwd,
				anchorId: job.anchor,
				model: job.model,
				retryPolicy: "native",
				profile: { kind: "read-only-evidence", maxHelperCalls: 4 },
			},
			signal: job.abort.signal,
			isCurrent: () => current(job),
			validate: (value) =>
				validateAuditDecision(
					value,
					!!job.emptyPeriod,
					job.ids,
					board,
					refs,
					afterCreation,
					freshActiveSource,
				),
			prompt: () =>
				makePrompt(
					board,
					job.ids,
					[
						job.periodic.length ? `Periodic maintenance IDs: ${job.periodic.join(", ")}.` : "",
						job.concurrent.length
							? `Parallel work IDs to review: ${job.concurrent.join(", ")}. Current active group: ${job.group.map(([id]) => id).join(", ")}.`
							: "",
					]
						.filter(Boolean)
						.join(" "),
					refs,
					activeCutoffs,
					freshActiveSource,
					!!job.emptyPeriod,
					afterCreation,
				),
			correction: (_error, _resultFile, rejection) => buildInquiryCorrection(rejection, {
				kind: "file",
				schemaReminder: "Include an items array with exactly one decision per requested ID. Cite only supplied original record labels." +
					(job.emptyPeriod ? ' Include "omission": null or {"work":"outstanding step","sources":["original-record-id"]}.' : ""),
			}),
			onProgress: (progress) => showProgress(job, progress),
		});
	}

	async function reflect(job: ClaimedInquiry) {
		let handedOff = false;
		try {
			if (!current(job)) return;
			const result = await inquire(job);
			if (!current(job) || result.kind === "cancelled") return;
			if (result.kind === "decision") {
				handedOff = true;
				for (const anchor of oversizedAnchors) if (job.sourceOrder.has(anchor)) oversizedAnchors.delete(anchor);
				settle(job, result.decision);
			} else {
				if (result.kind === "execution-error" && result.forkSizeLimit) {
					oversizedAnchors.add(job.anchor);
					if (job.restore) schedule = { ...job.restore, unexamined: true };
				} else defer(history(), job);
				notify(failureNotice(result), "warning");
			}
		} catch {
			if (!current(job)) return;
			if (!handedOff) defer(history(), job);
			notify("TODO audit could not finish processing; check the persisted board before retrying.", "warning");
		} finally {
			clearProgress(job);
			// Completion only releases the slot. The next owned main start decides whether to check again.
			if (running === job) running = undefined;
		}
	}

	/** Builds at most one private inquiry from the current facts; it never queues a decision for later. */
	function claim(
		h: History,
		workMs: number,
		items: boolean,
		emptyPeriod: EmptyPeriod | undefined,
		allowBatchWait: boolean,
	): "blocked" | "handled" | ClaimedInquiry {
		if (!ctx?.model) return "blocked";
		const { periodic, concurrent, group } = items
			? collectTargets(h, workMs)
			: { periodic: new Set<number>(), concurrent: new Set<number>(), group: [] };
		const selectedIds = new Set([...periodic, ...concurrent]);
		if (allowBatchWait && selectedIds.size && canBatchAtNextGrid(h, workMs, schedule, selectedIds)) return "blocked";
		const ids = [...selectedIds].sort((a, b) => a - b);
		// An open loop can still make work due when it closes; do not spend the check before then.
		if (!ids.length && !emptyPeriod) return h.hasOpenLoop ? "blocked" : "handled";
		if (!h.closedAnchor) return "blocked";
		let anchor: string;
		try {
			anchor = captureAnchor(ctx.sessionManager, h.closedAnchor);
		} catch {
			return "blocked";
		}
		const branch = ctx.sessionManager.getBranch();
		const anchorIndex = branch.findIndex((entry) => entry.id === anchor);
		if (anchorIndex === -1) return "blocked";
		const prefix = anchorIndex === branch.length - 1 ? branch : branch.slice(0, anchorIndex + 1);
		if (prefix !== branch) {
			const anchored = replayAudit(prefix);
			// Eligibility uses live work time and completed loops, but the child must see the whole board
			// (including possible new dependencies), the same authority and the same original evidence.
			if (
				anchored.generation !== h.generation ||
				anchored.user !== h.user ||
				anchored.items.size !== h.items.size ||
				(emptyPeriod && !sameEmptyPeriod(emptyPeriod, anchored.emptyPeriod)) ||
				[...h.items].some(([id, item]) => {
					const frozen = anchored.items.get(id);
					return frozen?.revision !== item.revision || frozen.activeCutoff !== item.activeCutoff;
				}) ||
				evidence(branch.slice(anchorIndex + 1)).size > 0
			)
				return "blocked";
		}
		const refs = evidence(prefix);
		const sourceOrder = new Map(prefix.map((entry, index) => [entry.id, index]));
		const frontier = [...refs.keys()].at(-1);
		const active = activeGroup(h);
		const questions = new Map<number, Observation>();
		for (const id of ids) {
			const item = h.items.get(id)!;
			const after = item.activeSince ? (activeEvidenceAfter(item, sourceOrder) ?? null) : item.created;
			const question: Observation = {
				id,
				revision: item.revision,
				dependencies: dependencyRevisions(h, item),
				group: item.activeSince && active.length >= ACTIVE_THRESHOLD ? active : [],
				after,
				frontier: frontier && isAfter(sourceOrder, frontier, after) ? frontier : null,
			};
			if (JSON.stringify(question) !== JSON.stringify(h.observations.get(id))) questions.set(id, question);
		}
		if (!questions.size && !emptyPeriod) return "handled";
		const selected = [...questions.keys()];
		const job: ClaimedInquiry = {
			ids: selected,
			periodic: selected.filter((id) => periodic.has(id)),
			concurrent: selected.filter((id) => concurrent.has(id)),
			group,
			questions,
			emptyPeriod,
			refs,
			sourceOrder,
			key: `${h.generation}:${h.loops}:${selected.map((id) => `${id}:${h.items.get(id)!.revision}`).join(",")}`,
			history: h,
			anchor,
			ctx,
			abort: new AbortController(),
			model: `${ctx.model.provider}/${ctx.model.id}:${pi.getThinkingLevel()}`,
		};
		return job;
	}

	/** Keeps cancellation and stale-job checks live without evaluating or admitting automatic work. */
	function reconcile(h = history()): boolean {
		if (retired()) return false;
		if (disabled()) {
			revoke();
			return false;
		}
		if (h.generation !== generation) {
			generation = h.generation;
			localDelay = undefined;
		}
		if (running && !running.abort.signal.aborted && !current(running, h)) {
			// A replaced prefix can be rechecked on the same authorized branch, but not after clear or new input.
			if (running.restore && running.history.generation === h.generation && running.history.user === h.user)
				schedule = { ...running.restore, unexamined: true };
			running.abort.abort();
		}
		return true;
	}

	/**
	 * The only admission path. Automatic checks run at an owned ordinary main turn start and an explicit
	 * /todo-audit checks immediately. Either consumes crossed checkpoints only when the check was handled.
	 */
	function check(explicit: boolean): "blocked" | "handled" | "admitted" | undefined {
		const h = history();
		if (!reconcile(h)) return;
		const workMs = clock.at();
		const initial = schedule.initial === "start" || (schedule.initial === "loop" && completedSinceAttach);
		const due = dueChecks(h, workMs, schedule, initial);
		if (!explicit) options.onEvaluate?.({ loops: h.loops, workMs, items: due.items, omission: !!due.omission });
		const items = explicit || due.items || !!schedule.unexamined;
		if ((!items && !due.omission) || running) return;
		// Appending turns cannot shrink a failed prefix. Navigation or a manual check can recover.
		if (!explicit && oversizedAnchors.size && ctx?.sessionManager.getBranch().some((e) => oversizedAnchors.has(e.id))) return;
		const delay = localDelay ?? h.delay;
		if (delay && h.loops - delay.loops < CHECK_INTERVAL && workMs - delay.workMs < RETRY_WORK_MS) return;
		const before: Schedule = { ...schedule };
		const allowBatchWait = !explicit && !initial && !due.omission && !schedule.unexamined;
		const outcome = claim(h, workMs, items, due.omission, allowBatchWait);
		if (outcome === "blocked") return outcome;
		if (items) schedule = { ...schedule, loops: h.loops, workMs, initial: undefined, unexamined: undefined };
		if (due.omission) schedule = { ...schedule, omissionLoops: h.loops };
		if (outcome === "handled") return outcome;
		outcome.restore = before;
		running = outcome;
		// Reserve before returning to the parent, but never wait for the private answer.
		void reflect(outcome);
		return "admitted";
	}

	function reset(branch: ExtensionContext, attaching: boolean) {
		revoke();
		ctx = branch;
		localDelay = undefined;
		awaitingInput = false;
		const h = history();
		generation = h.generation;
		if (attaching) completedSinceAttach = false;
		// Attachment waits for a newly completed loop; navigation checks the selected branch at its next start.
		schedule = { loops: h.loops, workMs: h.workMs, omissionLoops: h.loops, initial: attaching ? "loop" : "start" };
		clock = new WorkClock(h.workMs, options.now);
		lastPersisted = h.workMs;
		clock.setBusy(activity.busy);
		if (!h.settled && h.items.size) pi.appendEntry(SETTLED_ENTRY, { generation: h.generation, ids: activeIds(h) });
	}

	function observe(from: ExtensionContext) {
		const attachment = attachments.get(sid(from));
		if (attachment) activity.observe(attachment, probePiAgentState(from).busy);
	}

	pi.on("session_start", (_event, from) => {
		if (disabled() || typeof from.isIdle !== "function" || typeof from.sessionManager.getLeafId !== "function")
			return;
		const id = sid(from);
		if (!id) return;
		if (!attachments.has(id)) attachments.set(id, {});
		participants.add(token);
		if (!root && !activity.isClient) {
			root = token;
			reset(from, true);
			stopActivity = activity.subscribe((busy) => {
				clock.setBusy(busy);
				// Activity only accrues work. It never evaluates or dispatches an automatic check.
				if (!busy) checkpoint();
				reconcile();
			});
		}
		void activity
			.open()
			.catch(() =>
				from.ui.notify(
					"TODO audit could not observe child-process activity; local work is still counted.",
					"warning",
				),
			);
		observe(from);
	});
	const owns = (from: ExtensionContext) => !retired() && sid(from) === sid(ctx!);
	/** Revokes in-flight authority and blocks claims until the new input reaches the branch. */
	function invalidate() {
		revoke();
		awaitingInput = true;
	}
	const human = (message: { role: string }) => message.role === "user" && !("source" in message && message.source === "extension");
	pi.on("agent_start", (_event, from) => observe(from));
	pi.on("turn_start", (_event, from) => {
		observe(from);
		if (!owns(from)) return;
		ctx = from;
		// Pi can start a turn before the prompt's message events. Do not claim on the replaced authority.
		if (awaitingInput) reconcile();
		else check(false);
	});
	pi.on("agent_settled", (event, from) => {
		if (owns(from) && event.aborted) revoke();
		// Settlement delivered or dropped every queued input of this run.
		if (owns(from)) awaitingInput = false;
		observe(from);
		if (owns(from) && !event.aborted) reconcile();
	});
	pi.on("model_select", (_event, from) => {
		if (!owns(from)) return;
		ctx = from;
		reconcile();
	});
	pi.on("input", (event, from) => {
		// A queued human steer may arrive before its user message is persisted.
		if (owns(from) && event.source !== "extension") invalidate();
	});
	pi.on("message_start", (event, from) => {
		if (owns(from) && human(event.message)) invalidate();
	});
	pi.on("message_end", (event, from) => {
		// Pi persists the message right after this event, before any later turn start.
		if (owns(from) && human(event.message)) awaitingInput = false;
	});
	pi.on("turn_end", (event, from) => {
		// Turn end only accounts for completed work and settled board facts, or revokes authority.
		if (!owns(from) || disabled()) {
			observe(from);
			return;
		}
		// Pi can report the assistant as completed even if its tool was aborted.
		if (event.outcome === "aborted" || from.signal?.aborted) {
			revoke();
			observe(from);
			return;
		}
		const entry = from.sessionManager.getEntry(event.messageEntryId);
		if (!entry || !ordinaryLoop(entry)) {
			observe(from);
			return;
		}
		ctx = from;
		checkpoint();
		const h = history();
		const active = activeIds(h);
		if (h.settled?.generation !== h.generation || !sameIds(h.settled.ids, active)) {
			pi.appendEntry(SETTLED_ENTRY, { generation: h.generation, ids: active, track: true });
		}
		if (event.outcome === "completed") completedSinceAttach = true;
		reconcile();
		observe(from);
	});
	pi.on("session_tree", (_event, from) => {
		if (!retired() && sid(from) === sid(ctx!)) reset(from, false);
	});
	pi.on("session_compact", (_event, from) => {
		if (!retired() && sid(from) === sid(ctx!)) {
			ctx = from;
			checkpoint();
			reconcile();
		}
	});
	pi.on("session_shutdown", (_event, from) => {
		const id = sid(from);
		const attachment = attachments.get(id);
		if (!attachment) return;
		if (root === token && ctx && sid(ctx) === id) {
			checkpoint();
			root = undefined;
			ctx = undefined;
			replay = createAuditReplay();
			oversizedAnchors.clear();
			revoke();
			stopActivity?.();
			stopActivity = undefined;
			void runtime?.then((instance) => instance.dispose()).catch(() => {});
			runtime = undefined;
		}
		activity.observe(attachment, false);
		attachments.delete(id);
		if (attachments.size === 0) participants.delete(token);
		if (!participants.size) void activity.close().catch(() => {});
	});
	pi.registerCommand("cancel-todo-audit", {
		description: "Cancel background TODO audits for this session without stopping the agent",
		handler: async (_args, from) => {
			if (!owns(from) || disabled()) return;
			const h = history();
			const job = running && !running.abort.signal.aborted ? running : undefined;
			const initial = schedule.initial === "start" || (schedule.initial === "loop" && completedSinceAttach);
			const due = dueChecks(h, clock.at(), schedule, initial);
			if (!job && !due.items && !due.omission && !schedule.unexamined) return;
			// Cancellation keeps the unexamined check due behind the existing backoff; it launches nothing.
			defer(h, job);
			revoke();
			from.ui.notify("Cancelled this session’s background TODO reviews.", "info");
		},
	});
	pi.registerCommand("todo-audit", {
		description: "Check for due TODO maintenance",
		handler: async (args, from) => {
			if (args.trim() === "full") {
				from.ui.notify("JEV full reassessment has been retired.", "info");
				return;
			}
			if (args.trim()) {
				from.ui.notify("Usage: /todo-audit", "info");
				return;
			}
			if (disabled()) {
				from.ui.notify("TODO maintenance is disabled.", "info");
				return;
			}
			if (!retired() && sid(from) === sid(ctx!)) {
				ctx = from;
				// A blocked explicit check is not retained for later; the operator can repeat it.
				if (check(true) === "blocked")
					notify("TODO audit: a check cannot start yet; run /todo-audit again.", "info");
			}
		},
	});
	return (id: string) => {
		if (retired() || sid(ctx!) !== id) return;
		checkpoint();
		// The owner writes the canonical board synchronously after this callback; board writes never dispatch.
		queueMicrotask(() => {
			if (!retired() && sid(ctx!) === id) reconcile();
		});
	};
}
