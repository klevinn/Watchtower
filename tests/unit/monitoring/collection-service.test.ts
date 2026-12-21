import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock(
    "../../../src/collectors/http/http-collector.js",
    () => ({
        collectHtml: vi.fn()
    })
);

import { collectHtml } from "../../../src/collectors/http/http-collector.js";

import {
    collectWatch
} from "../../../src/monitoring/collection-service.js";

describe("Collection service", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("collects and extracts a whole webpage", async () => {
        vi.mocked(collectHtml).mockResolvedValue({
            url: "https://example.com/",
            finalUrl: "https://example.com/",
            status: 200,
            contentType: "text/html",
            html: `
        <html>
          <body>
            <h1>Announcement</h1>
            <p>New update available</p>
          </body>
        </html>
      `,
            fetchedAt: 1000
        });

        const result = await collectWatch(
            "https://example.com"
        );

        expect(result.content).toContain("Announcement");
        expect(result.content).toContain(
            "New update available"
        );
        expect(result.selector).toBeNull();
    });

    it("collects content using a CSS selector", async () => {
        vi.mocked(collectHtml).mockResolvedValue({
            url: "https://example.com/",
            finalUrl: "https://example.com/",
            status: 200,
            contentType: "text/html",
            html: `
        <body>
          <p class="news">First update</p>
          <p class="news">Second update</p>
        </body>
      `,
            fetchedAt: 1000
        });

        const result = await collectWatch(
            "https://example.com",
            ".news"
        );

        expect(result.content).toContain("First update");
        expect(result.content).toContain("Second update");
        expect(result.matchedElements).toBe(2);
        expect(result.selector).toBe(".news");
    });

    it("passes HTTP options to the collector", async () => {
        vi.mocked(collectHtml).mockResolvedValue({
            url: "https://example.com/",
            finalUrl: "https://example.com/",
            status: 200,
            contentType: "text/html",
            html: "<body>Test</body>",
            fetchedAt: 1000
        });

        await collectWatch(
            "https://example.com",
            undefined,
            {
                timeoutMs: 5000
            }
        );

        expect(collectHtml).toHaveBeenCalledWith(
            "https://example.com",
            {
                timeoutMs: 5000
            }
        );
    });

    it("propagates collection errors", async () => {
        vi.mocked(collectHtml).mockRejectedValue(
            new Error("Network error")
        );

        await expect(
            collectWatch("https://example.com")
        ).rejects.toThrow("Network error");
    });
});