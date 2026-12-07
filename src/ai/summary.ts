/** Per-item summary with the local model. 1) structured JSON (streams); 2) if empty, one plain-text retry. */
import type { ChatMessage, ChatTransport } from "./extractor";
import { OllamaError, type RunToken } from "../ollama/errors";
import { clampSentences } from "../util/text";

export const SUMMARY_SCHEMA: Record<string, unknown> = { type: "object", properties: { summary: { type: "string" } }, required: ["summary"] };

export interface SummaryRequest { label: string; path: string[]; source: string; noteTitle: string; language: string; facts?: string }

export function buildSummaryMessages(r: SummaryRequest, plainText = false): ChatMessage[] {
	const lang = r.language === "auto" ? "the same language as the note" : r.language;
	const where = r.path.length ? `It sits under: ${r.path.join(" › ")}.` : "It is the central subject of the note.";
	return [
		{ role: "system", content: `You write the summary of one item of a mind map built from a Markdown note.
- 1 or 2 short sentences, at most 35 words, in ${lang}.
- Only facts stated in the note${r.facts ? " or in the known item" : ""}. No invention, no filler ("This item…"), no repeating the label verbatim.
${plainText ? "- Reply with the summary text only: no JSON, no quotes, no preamble." : '- Return ONLY JSON: {"summary": "..."}'}` },
		{ role: "user", content: `Note title: ${r.noteTitle}\nItem: “${r.label}”. ${where}${r.facts ? `\nKnown item: ${r.facts}` : ""}\n\n<note>\n${r.source}\n</note>` },
	];
}

export function partialSummary(text: string): string {
	const m = /"summary"\s*:\s*"/.exec(text);
	if (!m) return "";
	let out = "";
	for (let i = m.index + m[0].length; i < text.length; i++) {
		const ch = text[i];
		if (ch === '"') break;
		if (ch === "\\") {
			const nx = text[i + 1];
			if (nx === undefined) break;
			i++;
			if (nx === "n" || nx === "t") out += " ";
			else if (nx === "u") {
				const hex = text.slice(i + 1, i + 5);
				if (hex.length < 4) break;
				out += String.fromCharCode(parseInt(hex, 16));
				i += 4;
			} else out += nx;
		} else out += ch;
	}
	return out.replace(/\s+/g, " ").trimStart();
}

export function parseSummary(text: string): string {
	const raw = text.trim().replace(/^```(?:json)?\s*|\s*```$/g, "");
	let s = "";
	try {
		const j = JSON.parse(raw) as unknown;
		if (typeof j === "string") s = j;
		else if (j && typeof j === "object") {
			const o = j as Record<string, unknown>;
			const v = o.summary ?? Object.values(o).find((x) => typeof x === "string");
			s = typeof v === "string" ? v : "";
		}
	} catch {
		s = partialSummary(raw) || (raw.startsWith("{") ? "" : raw.replace(/^summary\s*:\s*/i, "").replace(/^["“]|["”]$/g, ""));
	}
	return clampSentences(s.replace(/\s+/g, " ").trim(), 2, 280);
}

export async function generateSummary(t: ChatTransport, r: SummaryRequest, token: RunToken, onText: (partial: string) => void): Promise<string> {
	for (const plain of [false, true]) {
		const text = await t.chat(buildSummaryMessages(r, plain), plain ? null : SUMMARY_SCHEMA, token, { maxOutputTokens: 320, onDelta: (soFar) => onText(plain ? soFar.replace(/\s+/g, " ").trimStart() : partialSummary(soFar)) });
		token.throwIfCancelled();
		const summary = parseSummary(text);
		if (summary) return summary;
	}
	throw new OllamaError("empty-summary", "Empty summary");
}
