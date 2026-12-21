import { isIP } from "node:net";
import { lookup } from "node:dns/promises";

export class UrlSecurityError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "UrlSecurityError";
    }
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

    const [a, b, c] = parts as [number, number, number, number];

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
    const value = address.toLowerCase().split("%")[0] ?? "";

    // Only accept global unicast addresses in 2000::/3.
    if (!/^[23]/.test(value)) {
        return false;
    }

    // Documentation and special-purpose ranges.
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
    const family = isIP(address);

    if (family === 4) {
        return isPublicIPv4(address);
    }

    if (family === 6) {
        return isPublicIPv6(address);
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

    const hostname = url.hostname.toLowerCase();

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

export async function assertPublicDestination(
    url: URL
): Promise<void> {
    const hostname = url.hostname;

    if (isIP(hostname)) {
        if (!isPublicAddress(hostname)) {
            throw new UrlSecurityError(
                "The destination IP address is not public"
            );
        }

        return;
    }

    let addresses;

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
}