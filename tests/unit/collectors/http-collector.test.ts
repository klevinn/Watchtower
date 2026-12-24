import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi
} from "vitest";

const mocks = vi.hoisted(() => ({
    fetch: vi.fn(),
    agents: [] as Array<{
        options: {
            connect: {
                lookup: (...args: unknown[]) => void;
            };
        };
        close: ReturnType<typeof vi.fn>;
    }>
}));

vi.mock("undici", () => ({
    fetch: mocks.fetch,

    Agent: class {
        options: {
            connect: {
                lookup: (...args: unknown[]) => void;
            };
        };

        close = vi.fn().mockResolvedValue(undefined);

        constructor(options: {
            connect: {
                lookup: (...args: unknown[]) => void;
            };
        }) {
            this.options = options;
            mocks.agents.push(this);
        }
    }
}));

vi.mock("node:dns/promises", () => ({
    lookup: vi.fn()
}));

import { lookup } from "node:dns/promises";

import {
    collectHtml
} from "../../../src/collectors/http/http-collector.js";

// dns.lookup has overloaded signatures, so this small test type
// keeps the mocked all-address form straightforward.
type LookupMock = {
    mockReset: () => void;
    mockResolvedValue: (value: unknown) => unknown;
    mockRejectedValue: (reason: unknown) => unknown;
    mockImplementation: (
        implementation: (hostname: string) => Promise<unknown>
    ) => unknown;
};

const mockedLookup = lookup as unknown as LookupMock;

function publicDnsResponse() {
    return [
        {
            address: "93.184.216.34",
            family: 4
        }
    ];
}

function redirectResponse(location: string) {
    return new Response(null, {
        status: 302,
        headers: {
            location
        }
    });
}

function htmlResponse(html = "Hello") {
    return new Response(html, {
        status: 200,
        headers: {
            "content-type": "text/html"
        }
    });
}

function getPinnedLookup(index = 0) {
    const agent = mocks.agents[index];

    if (!agent) {
        throw new Error(`Agent ${index} was not created`);
    }

    return agent.options.connect.lookup;
}

describe("HTTP collector", () => {
    beforeEach(() => {
        mockedLookup.mockReset();
        mockedLookup.mockResolvedValue(publicDnsResponse());

        mocks.fetch.mockReset();
        mocks.agents.length = 0;
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("retrieves HTML successfully", async () => {
        mocks.fetch.mockResolvedValue(htmlResponse());

        const result = await collectHtml(
            "https://example.com"
        );

        expect(result.status).toBe(200);
        expect(result.html).toContain("Hello");
        expect(result.finalUrl).toBe("https://example.com/");
        expect(mocks.fetch).toHaveBeenCalledTimes(1);
    });

    it("rejects invalid URLs", async () => {
        await expect(
            collectHtml("not-a-url")
        ).rejects.toMatchObject({
            code: "invalid_url"
        });

        expect(mocks.fetch).not.toHaveBeenCalled();
    });

    it("rejects unsuccessful HTTP responses", async () => {
        mocks.fetch.mockResolvedValue(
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
        mocks.fetch.mockResolvedValue(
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
        mocks.fetch.mockResolvedValue(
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

    it("rejects responses that exceed the size limit while streaming", async () => {
        mocks.fetch.mockResolvedValue(
            new Response("This response is too large", {
                status: 200,
                headers: {
                    "content-type": "text/html"
                }
            })
        );

        await expect(
            collectHtml("https://example.com", {
                maxResponseBytes: 5
            })
        ).rejects.toMatchObject({
            code: "response_too_large"
        });
    });

    it("follows valid redirects", async () => {
        mocks.fetch
            .mockResolvedValueOnce(
                redirectResponse(
                    "https://example.com/new-page"
                )
            )
            .mockResolvedValueOnce(
                htmlResponse("Redirected")
            );

        const result = await collectHtml(
            "https://example.com"
        );

        expect(result.finalUrl).toBe(
            "https://example.com/new-page"
        );
        expect(result.html).toContain("Redirected");
        expect(mocks.fetch).toHaveBeenCalledTimes(2);

        // Each redirect hop gets a separately validated dispatcher.
        expect(mocks.agents).toHaveLength(2);
    });

    it.each([
        "http://localhost/admin",
        "http://127.0.0.1/admin",
        "http://127.1/admin",
        "http://10.0.0.1/admin",
        "http://169.254.169.254/latest/meta-data/"
    ])(
        "rejects redirects to restricted destination %s",
        async (destination) => {
            mocks.fetch.mockResolvedValue(
                redirectResponse(destination)
            );

            await expect(
                collectHtml("https://example.com")
            ).rejects.toMatchObject({
                code: "blocked_destination"
            });

            // The restricted destination must never be fetched.
            expect(mocks.fetch).toHaveBeenCalledTimes(1);
        }
    );

    it("rejects redirects to hostnames resolving to private IPs", async () => {
        mockedLookup.mockImplementation(async (hostname) => {
            if (hostname === "private-redirect.example") {
                return [
                    {
                        address: "10.0.0.1",
                        family: 4
                    }
                ];
            }

            return publicDnsResponse();
        });

        mocks.fetch.mockResolvedValue(
            redirectResponse(
                "https://private-redirect.example/admin"
            )
        );

        await expect(
            collectHtml("https://example.com")
        ).rejects.toMatchObject({
            code: "blocked_destination"
        });

        expect(mocks.fetch).toHaveBeenCalledTimes(1);
    });

    it("rejects hostnames with mixed public and private DNS answers", async () => {
        mockedLookup.mockImplementation(async (hostname) => {
            if (hostname === "mixed-redirect.example") {
                return [
                    {
                        address: "93.184.216.34",
                        family: 4
                    },
                    {
                        address: "10.0.0.1",
                        family: 4
                    }
                ];
            }

            return publicDnsResponse();
        });

        mocks.fetch.mockResolvedValue(
            redirectResponse(
                "https://mixed-redirect.example/"
            )
        );

        await expect(
            collectHtml("https://example.com")
        ).rejects.toMatchObject({
            code: "blocked_destination"
        });

        expect(mocks.fetch).toHaveBeenCalledTimes(1);
    });

    it("rejects redirects without a Location header", async () => {
        mocks.fetch.mockResolvedValue(
            new Response(null, {
                status: 302
            })
        );

        await expect(
            collectHtml("https://example.com")
        ).rejects.toMatchObject({
            code: "http_error"
        });
    });

    it("rejects excessive redirects", async () => {
        mocks.fetch.mockResolvedValue(
            redirectResponse(
                "https://example.com/redirect"
            )
        );

        await expect(
            collectHtml("https://example.com", {
                maxRedirects: 1
            })
        ).rejects.toMatchObject({
            code: "too_many_redirects"
        });
    });

    it("rejects DNS hostnames resolving to private addresses", async () => {
        mockedLookup.mockResolvedValue([
            {
                address: "10.0.0.1",
                family: 4
            }
        ]);

        await expect(
            collectHtml("https://example.com")
        ).rejects.toMatchObject({
            code: "blocked_destination"
        });

        expect(mocks.fetch).not.toHaveBeenCalled();
    });

    it("rejects DNS hostnames with mixed public and private answers", async () => {
        mockedLookup.mockResolvedValue([
            {
                address: "93.184.216.34",
                family: 4
            },
            {
                address: "169.254.169.254",
                family: 4
            }
        ]);

        await expect(
            collectHtml("https://example.com")
        ).rejects.toMatchObject({
            code: "blocked_destination"
        });

        expect(mocks.fetch).not.toHaveBeenCalled();
    });

    it("rejects hostnames that cannot be resolved", async () => {
        mockedLookup.mockRejectedValue(
            new Error("DNS resolution failed")
        );

        await expect(
            collectHtml("https://example.com")
        ).rejects.toMatchObject({
            code: "blocked_destination"
        });

        expect(mocks.fetch).not.toHaveBeenCalled();
    });

    it("handles network failures", async () => {
        mocks.fetch.mockRejectedValue(
            new Error("Network unavailable")
        );

        await expect(
            collectHtml("https://example.com")
        ).rejects.toMatchObject({
            code: "network_error"
        });
    });

    it("passes a dispatcher to Undici for the request", async () => {
        mocks.fetch.mockResolvedValue(htmlResponse());

        await collectHtml("https://example.com");

        expect(mocks.fetch).toHaveBeenCalledTimes(1);

        const requestOptions = mocks.fetch.mock.calls[0]?.[1];

        expect(requestOptions).toBeDefined();
        expect(requestOptions.dispatcher).toBeDefined();
    });

    it("pins the dispatcher lookup to the validated DNS address", async () => {
        mocks.fetch.mockResolvedValue(htmlResponse());

        await collectHtml("https://example.com");

        const lookupFunction = getPinnedLookup();

        const callback = vi.fn();

        lookupFunction(
            "example.com",
            {},
            callback
        );

        expect(callback).toHaveBeenCalledWith(
            null,
            "93.184.216.34",
            4
        );
    });

    it("rejects an unexpected hostname in the pinned lookup", async () => {
        mocks.fetch.mockResolvedValue(htmlResponse());

        await collectHtml("https://example.com");

        const lookupFunction = getPinnedLookup();
        const callback = vi.fn();

        lookupFunction(
            "attacker.example",
            {},
            callback
        );

        expect(callback).toHaveBeenCalledTimes(1);
        expect(callback.mock.calls[0]?.[0]).toBeInstanceOf(Error);
    });

    it("closes the dispatcher after completing a request", async () => {
        mocks.fetch.mockResolvedValue(htmlResponse());

        await collectHtml("https://example.com");

        expect(mocks.agents).toHaveLength(1);
        expect(mocks.agents[0]?.close).toHaveBeenCalledTimes(1);
    });
});