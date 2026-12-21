import { parseDocument } from "htmlparser2";
import { selectAll } from "css-select";
import { isTag, isText } from "domhandler";

import type { AnyNode } from "domhandler";

export type ExtractedContent = {
    text: string;
    selector: string | null;
    matchedElements: number;
};

export class HtmlExtractionError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "HtmlExtractionError";
    }
}

const EXCLUDED_TAGS = new Set([
    "script",
    "style",
    "noscript",
    "template"
]);

export function extractHtmlContent(
    html: string,
    selector?: string | null
): ExtractedContent {
    const document = parseDocument(html);
    const normalizedSelector = selector?.trim() || null;

    let selectedNodes: AnyNode[];

    if (normalizedSelector) {
        try {
            selectedNodes = selectAll(
                normalizedSelector,
                document
            );
        } catch {
            throw new HtmlExtractionError(
                `Invalid CSS selector: ${normalizedSelector}`
            );
        }

        if (selectedNodes.length === 0) {
            throw new HtmlExtractionError(
                `CSS selector did not match any elements: ${normalizedSelector}`
            );
        }
    } else {
        selectedNodes = selectAll("body", document);

        if (selectedNodes.length === 0) {
            selectedNodes = document.children;
        }
    }

    const text = selectedNodes
        .map(extractNodeText)
        .filter(Boolean)
        .join("\n");

    return {
        text: normalizeText(text),
        selector: normalizedSelector,
        matchedElements: selectedNodes.length
    };
}

function extractNodeText(node: AnyNode): string {
    if (isText(node)) {
        return node.data;
    }

    if (isTag(node) && EXCLUDED_TAGS.has(node.name.toLowerCase())) {
        return "";
    }

    if ("children" in node && Array.isArray(node.children)) {
        return node.children
            .map(extractNodeText)
            .filter(Boolean)
            .join(" ");
    }

    return "";
}

function normalizeText(value: string): string {
    return value
        .replace(/\u00a0/g, " ")
        .replace(/\r\n?/g, "\n")
        .replace(/[ \t\f\v]+/g, " ")
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .join("\n")
        .trim();
}