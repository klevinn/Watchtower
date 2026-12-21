import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("node:dns/promises", () => ({
    lookup: vi.fn().mockResolvedValue([
        {
            address: "93.184.216.34",
            family: 4
        }
    ])
}));

import {
    collectHtml,
    CollectionError
} from "../../../src/collectors/http/http-collector.js";

describe("HTTP collector", () => {
    beforeEach(() => {
        vi.stubGlobal(
            "fetch",
            vi.fn()
        );
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it("retrieves HTML successfully", async () => {
        vi.mocked(fetch).mockResolvedValue(
            new Response("<html><body>Hello</body></html>", {
                status: 200,
                headers: {
                    "content-type": "text/html"
                }
            })
        );

        const result = await collectHtml(
            "https://example.com"
        );

        expect(result.status).toBe(200);
        expect(result.html).toContain("Hello");
        expect(result.finalUrl).toBe("https://example.com/");
    });

    it("rejects invalid URLs", async () => {
        await expect(
            collectHtml("not-a-url")
        ).rejects.toMatchObject({
            code: "invalid_url"
        });
    });

    it("rejects unsuccessful HTTP responses", async () => {
        vi.mocked(fetch).mockResolvedValue(
            new Response("Not found", {
                status: 404
            })
        );

        await expect(
            collectHtml("https://example.com")
        ).rejects.toMatchObject({
            code: "http_error"
        });
    });

    it("rejects non-HTML responses", async () => {
        vi.mocked(fetch).mockResolvedValue(
            new Response("some data", {
                status: 200,
                headers: {
                    "content-type": "application/json"
                }
            })
        );

        await expect(
            collectHtml("https://example.com")
        ).rejects.toMatchObject({
            code: "unsupported_content_type"
        });
    });

    it("rejects oversized declared responses", async () => {
        vi.mocked(fetch).mockResolvedValue(
            new Response(null, {
                status: 200,
                headers: {
                    "content-type": "text/html",
                    "content-length": "5000"
                }
            })
        );

        await expect(
            collectHtml("https://example.com", {
                maxResponseBytes: 100
            })
        ).rejects.toMatchObject({
            code: "response_too_large"
        });
    });

    it("follows valid redirects", async () => {
        vi.mocked(fetch)
            .mockResolvedValueOnce(
                new Response(null, {
                    status: 302,
                    headers: {
                        location: "https://example.com/new-page"
                    }
                })
            )
            .mockResolvedValueOnce(
                new Response("<body>Redirected</body>", {
                    status: 200,
                    headers: {
                        "content-type": "text/html"
                    }
                })
            );

        const result = await collectHtml(
            "https://example.com"
        );

        expect(result.finalUrl).toBe(
            "https://example.com/new-page"
        );

        expect(result.html).toContain("Redirected");
        expect(fetch).toHaveBeenCalledTimes(2);
    });

    it("rejects redirects to local destinations", async () => {
        vi.mocked(fetch).mockResolvedValue(
            new Response(null, {
                status: 302,
                headers: {
                    location: "http://localhost/admin"
                }
            })
        );

        await expect(
            collectHtml("https://example.com")
        ).rejects.toMatchObject({
            code: "blocked_destination"
        });
    });

    it("rejects excessive redirects", async () => {
        vi.mocked(fetch).mockResolvedValue(
            new Response(null, {
                status: 302,
                headers: {
                    location: "https://example.com/redirect"
                }
            })
        );

        await expect(
            collectHtml("https://example.com", {
                maxRedirects: 1
            })
        ).rejects.toMatchObject({
            code: "too_many_redirects"
        });
    });

    it("handles network failures", async () => {
        vi.mocked(fetch).mockRejectedValue(
            new Error("Network unavailable")
        );

        await expect(
            collectHtml("https://example.com")
        ).rejects.toMatchObject({
            code: "network_error"
        });
    });
});