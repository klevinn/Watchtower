import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export class UrlSecurityError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "UrlSecurityError";
    }
}

export type ResolvedAddress = {
    address: string;
    family: number;
};

function normaliseHostname(hostname: string): string {
    return hostname
        .toLowerCase()
        .replace(/^\[/, "")
        .replace(/\]$/, "");
}

function isPublicIPv4(address: string): boolean {
    const parts = address.split(".").map(Number);

    if (
        parts.length !== 4 ||
        parts.some(
            (part) =>
                !Number.isInteger(part) ||
                part < 0 ||
                part > 255
        )
    ) {
        return false;
    }

    const [a, b, c] = parts as [
        number,
        number,
        number,
        number
    ];

    return !(
        a === 0 ||
        a === 10 ||
        a === 127 ||
        a >= 224 ||
        (a === 100 && b >= 64 && b <= 127) ||
        (a === 169 && b === 254) ||
        (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 0) ||
        (a === 192 && b === 168) ||
        (a === 198 && (b === 18 || b === 19)) ||
        (a === 198 && b === 51 && c === 100) ||
        (a === 203 && b === 0 && c === 113)
    );
}

function isPublicIPv6(address: string): boolean {
    const value = address
        .toLowerCase()
        .split("%")[0] ?? "";

    // Only accept global unicast addresses in 2000::/3.
    if (!/^[23]/.test(value)) {
        return false;
    }

    // Reject known special-purpose ranges.
    if (
        value.startsWith("2001:db8:") ||
        value.startsWith("2001:10:") ||
        value.startsWith("2002:")
    ) {
        return false;
    }

    return true;
}

export function isPublicAddress(address: string): boolean {
    const normalisedAddress = normaliseHostname(address);
    const family = isIP(normalisedAddress);

    if (family === 4) {
        return isPublicIPv4(normalisedAddress);
    }

    if (family === 6) {
        return isPublicIPv6(normalisedAddress);
    }

    return false;
}

export function validateHttpUrl(input: string): URL {
    let url: URL;

    try {
        url = new URL(input.trim());
    } catch {
        throw new UrlSecurityError("Invalid URL");
    }

    if (
        url.protocol !== "http:" &&
        url.protocol !== "https:"
    ) {
        throw new UrlSecurityError(
            "Only HTTP and HTTPS URLs are supported"
        );
    }

    if (url.username || url.password) {
        throw new UrlSecurityError(
            "URL credentials are not allowed"
        );
    }

    const hostname = normaliseHostname(url.hostname);

    if (
        !hostname ||
        hostname === "localhost" ||
        hostname.endsWith(".localhost") ||
        hostname.endsWith(".local")
    ) {
        throw new UrlSecurityError(
            "Local destinations are not allowed"
        );
    }

    if (isIP(hostname) && !isPublicAddress(hostname)) {
        throw new UrlSecurityError(
            "Private or restricted IP addresses are not allowed"
        );
    }

    // URL fragments are not sent in HTTP requests.
    url.hash = "";

    return url;
}

/**
 * Resolves a hostname and validates every returned address.
 *
 * Returning the validated addresses allows the HTTP collector
 * to pin its connection to these addresses instead of resolving
 * the hostname again during the request.
 */
export async function resolvePublicDestination(
    url: URL
): Promise<ResolvedAddress[]> {
    const hostname = normaliseHostname(url.hostname);
    const family = isIP(hostname);

    // IP literals do not require DNS resolution.
    if (family !== 0) {
        if (!isPublicAddress(hostname)) {
            throw new UrlSecurityError(
                "The destination IP address is not public"
            );
        }

        return [
            {
                address: hostname,
                family
            }
        ];
    }

    let addresses: ResolvedAddress[];

    try {
        addresses = await lookup(hostname, {
            all: true,
            verbatim: true
        });
    } catch {
        throw new UrlSecurityError(
            "Unable to resolve the destination hostname"
        );
    }

    if (
        addresses.length === 0 ||
        addresses.some(
            ({ address }) => !isPublicAddress(address)
        )
    ) {
        throw new UrlSecurityError(
            "The hostname resolves to a restricted address"
        );
    }

    return addresses;
}

/**
 * Retained as a simple validation helper for any other code
 * that only needs to check a destination.
 */
export async function assertPublicDestination(
    url: URL
): Promise<void> {
    await resolvePublicDestination(url);
}