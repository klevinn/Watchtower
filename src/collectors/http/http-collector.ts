import {
    assertPublicDestination,
    UrlSecurityError,
    validateHttpUrl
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
        try {
            await assertPublicDestination(current);
        } catch (error) {
            throw new CollectionError(
                "blocked_destination",
                error instanceof UrlSecurityError
                    ? error.message
                    : "Destination validation failed",
                { cause: error }
            );
        }

        const controller = new AbortController();

        const timer = setTimeout(
            () => controller.abort(),
            timeoutMs
        );

        let response: Response;

        try {
            response = await fetch(current, {
                method: "GET",
                redirect: "manual",
                signal: controller.signal,
                headers: {
                    "user-agent": userAgent,
                    "accept":
                        "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1"
                }
            });
        } catch (error) {
            clearTimeout(timer);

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

        if (REDIRECT_STATUSES.has(response.status)) {
            clearTimeout(timer);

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
            clearTimeout(timer);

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
            clearTimeout(timer);

            await response.body?.cancel().catch(
                () => undefined
            );

            throw new CollectionError(
                "unsupported_content_type",
                `Expected HTML but received ${contentType || "unknown content type"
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
            clearTimeout(timer);

            await response.body?.cancel().catch(
                () => undefined
            );

            throw new CollectionError(
                "response_too_large",
                `Response exceeds ${maxResponseBytes} bytes`
            );
        }

        try {
            if (!response.body) {
                throw new Error("Response body is empty");
            }

            const reader = response.body.getReader();
            const chunks: Uint8Array[] = [];
            let total = 0;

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

            clearTimeout(timer);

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
        } catch (error) {
            clearTimeout(timer);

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
    }

    throw new CollectionError(
        "too_many_redirects",
        "Too many redirects"
    );
}