
import { describe, expect, it } from "vitest";

import {
    extractHtmlContent,
    HtmlExtractionError
} from "../../../src/collectors/html/html-parser.js";

describe("HTML parser", () => {
    it("extracts the whole page body", () => {
        const html = `
            <html>
                <body>
                    <h1>Welcome</h1>
                    <p>First announcement</p>
                    <p>Second announcement</p>
                </body>
            </html>
        `;

        const result = extractHtmlContent(html);

        expect(result.text).toContain("Welcome");
        expect(result.text).toContain("First announcement");
        expect(result.text).toContain("Second announcement");
    });

    it("preserves block element boundaries", () => {
        const html = `
            <main>
                <section>
                    <h1>Overview</h1>
                    <p>Introduction to the project.</p>
                </section>
                <section>
                    <h2>Features</h2>
                    <p>Discover available features.</p>
                </section>
            </main>
        `;

        const result = extractHtmlContent(html);

        expect(result.text).toBe(
            [
                "Overview",
                "Introduction to the project.",
                "Features",
                "Discover available features."
            ].join("\n")
        );
    });

    it("keeps inline elements within the same line", () => {
        const html = `
            <p>
                Built with <strong>TypeScript</strong> and
                <span>React</span>.
            </p>
        `;

        const result = extractHtmlContent(html);

        expect(result.text).toBe(
            "Built with TypeScript and React."
        );
    });

    it("extracts content using a CSS selector", () => {
        const html = `
            <div class="announcement">First announcement</div>
            <div class="announcement">Second announcement</div>
        `;

        const result = extractHtmlContent(
            html,
            ".announcement"
        );

        expect(result.text).toContain("First announcement");
        expect(result.text).toContain("Second announcement");
        expect(result.matchedElements).toBe(2);
    });

    it("normalises whitespace", () => {
        const result = extractHtmlContent(
            "<p>Hello    world</p>"
        );

        expect(result.text).toBe("Hello world");
    });

    it("does not include script or style content", () => {
        const html = `
            <body>
                <p>Visible content</p>
                <script>ignoredScript()</script>
                <style>body { display: none; }</style>
                <noscript>Ignored fallback</noscript>
                <template>Ignored template</template>
            </body>
        `;

        const result = extractHtmlContent(html);

        expect(result.text).toContain("Visible content");
        expect(result.text).not.toContain("ignoredScript");
        expect(result.text).not.toContain("display: none");
        expect(result.text).not.toContain("Ignored fallback");
        expect(result.text).not.toContain("Ignored template");
    });

    it("throws when a selector matches nothing", () => {
        expect(() =>
            extractHtmlContent(
                "<p>Hello</p>",
                ".does-not-exist"
            )
        ).toThrow(HtmlExtractionError);
    });

    it("supports a missing body element", () => {
        const result = extractHtmlContent("<p>Hello</p>");

        expect(result.text).toContain("Hello");
    });

    it("returns selector metadata", () => {
        const result = extractHtmlContent(
            `
                <div class="announcement">First</div>
                <div class="announcement">Second</div>
            `,
            ".announcement"
        );

        expect(result.selector).toBe(".announcement");
        expect(result.matchedElements).toBe(2);
    });

    it("separates content around line breaks", () => {
        const result = extractHtmlContent(
            "<p>First line<br>Second line</p>"
        );

        expect(result.text).toBe("First line\nSecond line");
    });
});
