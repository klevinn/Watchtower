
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

const BLOCK_TAGS = new Set([
    "address",
    "article",
    "aside",
    "blockquote",
    "dd",
    "div",
    "dl",
    "dt",
    "fieldset",
    "figcaption",
    "figure",
    "footer",
    "form",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "header",
    "hr",
    "li",
    "main",
    "nav",
    "ol",
    "p",
    "pre",
    "section",
    "table",
    "tbody",
    "td",
    "tfoot",
    "th",
    "thead",
    "tr",
    "ul"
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
        text: normaliseText(text),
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

    // Use a marker so actual HTML line breaks survive whitespace normalisation.
    if (isTag(node) && node.name.toLowerCase() === "br") {
        return "\u0000";
    }

    if ("children" in node && Array.isArray(node.children)) {
        const childText = node.children
            .map(extractNodeText)
            .join("");

        if (isTag(node) && BLOCK_TAGS.has(node.name.toLowerCase())) {
            return `\u0000${childText}\u0000`;
        }

        return childText;
    }

    return "";
}

function normaliseText(value: string): string {
    return value
        .replace(/\u00a0/g, " ")
        .replace(/\r\n?/g, "\n")
        // Collapse source formatting whitespace, including indentation.
        .replace(/\s+/g, " ")
        // Restore deliberate block and <br> boundaries.
        .replace(/\u0000/g, "\n")
        .split("\n")
        .map((line) =>
            line
                .replace(/[ \t]+([,.;:!?])/g, "$1")
                .trim()
        )
        .filter(Boolean)
        .join("\n")
        .trim();
}
