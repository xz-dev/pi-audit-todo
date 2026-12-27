import { expect, it } from "vitest";
import { validateAuditDecision, validateChoices } from "./decision.ts";

const board = [31, 39].map((id) => ({ id, subject: `Task ${id}`, status: "pending" as const }));
const refs = new Map([["e1", { role: "assistant" as const, text: "#31 is waiting for #39." }]]);
const keep = (id: number) => ({ id, kind: "keep", reason: "The recorded dependency still applies.", sources: [] });
const update = (source: string) => ({ ...keep(31), kind: "update", patch: { status: "pending" }, sources: [source] });
const check = (...items: unknown[]) => validateChoices({ items }, [31, 39], board, refs);

it("tells the retrying reviewer which reference to replace, without accepting its siblings", () => {
	expect(check(update("fork-42"), keep(39))).toEqual({
		valid: false,
		error: expect.stringMatching(/#31\.sources.*fork-42/),
		rejection: { kind: "schema", issue: "invalid", item: "#31", field: "sources", reference: "fork-42" },
	});
	expect(check(update("e1"), keep(39))).toMatchObject({ valid: true });
});

it("validates an explicitly requested board-level answer without inventing item authority", () => {
	const omission = { work: "Run the requested verification", sources: ["e1", "e1"] };
	const checkOmission = (value: unknown) => validateAuditDecision(value, true, [], [], refs);
	expect(checkOmission({ items: [], omission: null })).toEqual({ valid: true, value: { items: [], omission: null } });
	expect(checkOmission({ items: [], omission })).toEqual({ valid: true, value: { items: [], omission: { ...omission, sources: ["e1"] } } });
	expect(checkOmission({ items: [] })).toMatchObject({ valid: false, rejection: { field: "omission" } });
	expect(checkOmission({ items: [], omission: { ...omission, sources: ["old-receipt"] } })).toMatchObject({
		valid: false, rejection: { field: "omission.sources" },
	});
	expect(checkOmission({ items: [], omission: { ...omission, patch: { status: "pending" } } })).toMatchObject({ valid: false });
	expect(validateAuditDecision({ items: [], omission }, false, [], [], refs)).toMatchObject({
		valid: false, rejection: { issue: "unexpected", field: "omission" },
	});
});

it("rejects invalid follow-up actions and never treats a known wait as a missed start", () => {
	const timing = { ...keep(31), kind: "unverified", followUp: "timing", sources: ["e1"] };
	const rejected = { valid: false, rejection: { item: "#31", field: "followUp" } };
	for (const invalid of [{ followUp: "delete" }, { kind: "keep" }, { patch: { status: "completed" } }]) {
		expect(check({ ...timing, ...invalid }, keep(39))).toMatchObject(rejected);
	}
	for (const task of [
		{ ...board[0], blockedBy: [39] },
		{ ...board[0], status: "in_progress" as const },
		{ ...board[0], status: "completed" as const },
		{ ...board[0], status: "deleted" as const },
	]) {
		expect(validateChoices({ items: [timing] }, [31], [task, board[1]], refs)).toMatchObject(rejected);
	}
	expect(check({ ...timing, sources: [] }, keep(39))).toMatchObject({ valid: false, rejection: { field: "sources" } });
});

it("rejects a KEEP when sanitization leaves no reason", () => {
	expect(check({ ...keep(31), reason: "\u001b[31m \u001b[0m" }, keep(39))).toMatchObject({
		valid: false, rejection: { item: "#31", field: "reason" },
	});
});

it("distinguishes missing, repeated and unexpected task identities", () => {
	expect(check(keep(31))).toMatchObject({ valid: false, error: expect.stringMatching(/missing.*#39/i), rejection: { kind: "schema", issue: "missing", item: "#39" } });
	expect(check(keep(31), keep(31))).toMatchObject({ valid: false, error: expect.stringMatching(/repeat.*#31/i) });
	expect(check(keep(31), keep(98))).toMatchObject({ valid: false, error: expect.stringMatching(/unexpected.*#98/i) });
});

it("bounds untrusted evidence labels and never echoes payloads or terminal sequences", () => {
	const hostile = `\u001b]8;;hidden\u0007secret transcript\n${"z".repeat(1000)}`;
	const result = check(update(hostile), keep(39));
	expect(result.valid).toBe(false);
	if (result.valid) throw new Error("expected invalid reference");
	expect(result.error).toContain("#31.sources");
	expect(result.error).not.toMatch(/hidden|secret|\u001b|\n/);
	expect(result.error.length).toBeLessThan(160);
});

it("reports the rejected patch field without authorizing changes or defeating active KEEP fallback", () => {
	expect(check({ ...update("e1"), patch: { status: "completed" } }, keep(39))).toMatchObject({
		valid: false,
		error: expect.stringContaining("#31.patch.status"),
	});
	expect(check({ ...update("e1"), patch: { addBlockedBy: [123] } }, keep(39))).toMatchObject({
		valid: false,
		error: expect.stringContaining("#31.patch.addBlockedBy"),
	});
	expect(validateChoices({ items: [keep(31)] }, [31], [{ ...board[0], status: "in_progress" }], refs)).toMatchObject({
		valid: true,
		value: [{ id: 31, kind: "unverified" }],
	});
});
