import { Agent, fetch } from "undici";

import {
    resolvePublicDestination,
    UrlSecurityError,
    validateHttpUrl,
    type ResolvedAddress
} from "./url-security.js";

export type HttpCollectorOptions = {
    timeoutMs?: number;
    maxResponseBytes?: number;
    maxRedirects?: number;
    userAgent?: string;
};

export type HttpCollection = {
    url: string;
    finalUrl: string;
    status: number;
    contentType: string;
    html: string;
    fetchedAt: number;
};

export type CollectionErrorCode =
    | "invalid_url"
    | "blocked_destination"
    | "timeout"
    | "network_error"
    | "http_error"
    | "unsupported_content_type"
    | "response_too_large"
    | "too_many_redirects";

export class CollectionError extends Error {
    constructor(
        public readonly code: CollectionErrorCode,
        message: string,
        options?: ErrorOptions
    ) {
        super(message, options);
        this.name = "CollectionError";
    }
}

const REDIRECT_STATUSES = new Set([
    301,
    302,
    303,
    307,
    308
]);

type PinnedLookupOptions = {
    family?: number;
    all?: boolean;
};

/**
 * Creates an Undici Agent whose DNS lookup can only return
 * addresses that have already passed our public-address checks.
 *
 * The URL still contains the original hostname. This means
 * HTTPS certificate validation and SNI continue to use that
 * hostname rather than the pinned IP address.
 */
function createPinnedAgent(
    hostname: string,
    addresses: ResolvedAddress[]
): Agent {
    const expectedHostname = hostname
        .toLowerCase()
        .replace(/^\[/, "")
        .replace(/\]$/, "");

    const pinnedLookup = (
        requestedHostname: string,
        options: PinnedLookupOptions,
        callback: (...args: unknown[]) => void
    ): void => {
        const requested = requestedHostname
            .toLowerCase()
            .replace(/^\[/, "")
            .replace(/\]$/, "");

        if (requested !== expectedHostname) {
            callback(
                new Error("Unexpected DNS lookup hostname")
            );
            return;
        }

        const matchingAddresses = addresses.filter(
            ({ family }) =>
                !options.family || family === options.family
        );

        if (matchingAddresses.length === 0) {
            callback(
                new Error(
                    "No validated address for requested IP family"
                )
            );
            return;
        }

        if (options.all) {
            callback(null, matchingAddresses);
            return;
        }

        const selected = matchingAddresses[0];

        if (!selected) {
            callback(new Error("No validated address available"));
            return;
        }

        callback(
            null,
            selected.address,
            selected.family
        );
    };

    return new Agent({
        connect: {
            // Undici's connector uses Node's DNS lookup callback
            // signature. The runtime callback above handles both
            // the single-address and all-address forms.
            lookup: pinnedLookup as never
        }
    });
}

export async function collectHtml(
    input: string,
    options: HttpCollectorOptions = {}
): Promise<HttpCollection> {
    const timeoutMs = options.timeoutMs ?? 15_000;
    const maxResponseBytes =
        options.maxResponseBytes ?? 2_000_000;
    const maxRedirects = options.maxRedirects ?? 5;
    const userAgent =
        options.userAgent ??
        "Watchtower/1.0 (+website monitoring)";

    let current: URL;

    try {
        current = validateHttpUrl(input);
    } catch (error) {
        throw new CollectionError(
            "invalid_url",
            error instanceof Error
                ? error.message
                : "Invalid URL",
            { cause: error }
        );
    }

    const originalUrl = current.toString();

    for (
        let redirects = 0;
        redirects <= maxRedirects;
        redirects += 1
    ) {
        let addresses: ResolvedAddress[];

        // Resolve and validate the destination before creating
        // the HTTP connection.
        try {
            addresses = await resolvePublicDestination(current);
        } catch (error) {
            throw new CollectionError(
                "blocked_destination",
                error instanceof UrlSecurityError
                    ? error.message
                    : "Destination validation failed",
                { cause: error }
            );
        }

        const dispatcher = createPinnedAgent(
            current.hostname,
            addresses
        );

        const controller = new AbortController();

        const timer = setTimeout(
            () => controller.abort(),
            timeoutMs
        );

        try {
            let response: Awaited<ReturnType<typeof fetch>>;
            try {
                response = await fetch(current, {
                    method: "GET",
                    redirect: "manual",
                    dispatcher,
                    signal: controller.signal,
                    headers: {
                        "user-agent": userAgent,
                        "accept":
                            "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1"
                    }
                });
            } catch (error) {
                if (controller.signal.aborted) {
                    throw new CollectionError(
                        "timeout",
                        `Request timed out after ${timeoutMs}ms`,
                        { cause: error }
                    );
                }

                throw new CollectionError(
                    "network_error",
                    "Unable to retrieve website",
                    { cause: error }
                );
            }

            // Handle redirects manually. The next loop iteration
            // will resolve, validate and pin the new destination.
            if (REDIRECT_STATUSES.has(response.status)) {
                const location =
                    response.headers.get("location");

                await response.body?.cancel().catch(
                    () => undefined
                );

                if (!location) {
                    throw new CollectionError(
                        "http_error",
                        "Redirect response did not include a location"
                    );
                }

                if (redirects === maxRedirects) {
                    throw new CollectionError(
                        "too_many_redirects",
                        `More than ${maxRedirects} redirects`
                    );
                }

                try {
                    current = validateHttpUrl(
                        new URL(location, current).toString()
                    );
                } catch (error) {
                    throw new CollectionError(
                        "blocked_destination",
                        "Redirect destination is not permitted",
                        { cause: error }
                    );
                }

                continue;
            }

            if (!response.ok) {
                await response.body?.cancel().catch(
                    () => undefined
                );

                throw new CollectionError(
                    "http_error",
                    `Website returned HTTP ${response.status}`
                );
            }

            const contentType =
                response.headers
                    .get("content-type")
                    ?.toLowerCase() ?? "";

            if (
                !contentType.includes("text/html") &&
                !contentType.includes("application/xhtml+xml")
            ) {
                await response.body?.cancel().catch(
                    () => undefined
                );

                throw new CollectionError(
                    "unsupported_content_type",
                    `Expected HTML but received ${
                        contentType || "unknown content type"
                    }`
                );
            }

            const declaredLength = Number(
                response.headers.get("content-length")
            );

            if (
                Number.isFinite(declaredLength) &&
                declaredLength > maxResponseBytes
            ) {
                await response.body?.cancel().catch(
                    () => undefined
                );

                throw new CollectionError(
                    "response_too_large",
                    `Response exceeds ${maxResponseBytes} bytes`
                );
            }

            if (!response.body) {
                throw new CollectionError(
                    "network_error",
                    "Response body is empty"
                );
            }

            const reader = response.body.getReader();
            const chunks: Uint8Array[] = [];
            let total = 0;

            try {
                while (true) {
                    const { done, value } = await reader.read();

                    if (done) {
                        break;
                    }

                    total += value.byteLength;

                    if (total > maxResponseBytes) {
                        await reader.cancel();

                        throw new CollectionError(
                            "response_too_large",
                            `Response exceeds ${maxResponseBytes} bytes`
                        );
                    }

                    chunks.push(value);
                }
            } catch (error) {
                await reader.cancel().catch(
                    () => undefined
                );

                if (error instanceof CollectionError) {
                    throw error;
                }

                if (controller.signal.aborted) {
                    throw new CollectionError(
                        "timeout",
                        `Request timed out after ${timeoutMs}ms`,
                        { cause: error }
                    );
                }

                throw new CollectionError(
                    "network_error",
                    "Failed while reading website response",
                    { cause: error }
                );
            }

            const bytes = new Uint8Array(total);
            let offset = 0;

            for (const chunk of chunks) {
                bytes.set(chunk, offset);
                offset += chunk.byteLength;
            }

            return {
                url: originalUrl,
                finalUrl: current.toString(),
                status: response.status,
                contentType,
                html: new TextDecoder().decode(bytes),
                fetchedAt: Date.now()
            };
        } finally {
            clearTimeout(timer);

            // Each redirect hop has its own dispatcher. Close it
            // after the response has been consumed or cancelled.
            await dispatcher.close().catch(
                () => undefined
            );
        }
    }

    throw new CollectionError(
        "too_many_redirects",
        "Too many redirects"
    );
}