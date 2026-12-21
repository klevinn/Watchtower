import { describe, expect, it } from "vitest";

import {
    extractHtmlContent,
    HtmlExtractionError
} from "../../../src/collectors/html/html-parser.js";

describe("HTML parser", () => {
    const html = `
    <html>
      <head>
        <title>Example</title>
        <script>ignoredScript()</script>
        <style>.hidden { display: none; }</style>
      </head>
      <body>
        <main>
          <h1>Welcome</h1>
          <p class="announcement">First announcement</p>
          <p class="announcement">Second announcement</p>
        </main>
      </body>
    </html>
  `;

    it("extracts the whole page body", () => {
        const result = extractHtmlContent(html);

        expect(result.text).toContain("Welcome");
        expect(result.text).toContain("First announcement");
        expect(result.text).toContain("Second announcement");
    });

    it("extracts content using a CSS selector", () => {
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
            "<body><p> Hello    world </p></body>"
        );

        expect(result.text).toBe("Hello world");
    });

    it("does not include script or style content", () => {
        const result = extractHtmlContent(html);

        expect(result.text).not.toContain("ignoredScript");
        expect(result.text).not.toContain("display: none");
    });

    it("throws when a selector matches nothing", () => {
        expect(() =>
            extractHtmlContent(html, ".does-not-exist")
        ).toThrow(HtmlExtractionError);
    });

    it("supports a missing body element", () => {
        const result = extractHtmlContent(
            "<main><p>Hello</p></main>"
        );

        expect(result.text).toContain("Hello");
    });

    it("returns selector metadata", () => {
        const result = extractHtmlContent(
            html,
            ".announcement"
        );

        expect(result.selector).toBe(".announcement");
        expect(result.matchedElements).toBe(2);
    });
});