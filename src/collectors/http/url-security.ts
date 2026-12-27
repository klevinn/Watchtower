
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
    family: 4 | 6;
};

type IPv4Range = {
    prefix: number[];
    bits: number;
};

const BLOCKED_IPV4_RANGES: IPv4Range[] = [
    { prefix: [0], bits: 8 },
    { prefix: [10], bits: 8 },
    { prefix: [100, 64], bits: 10 },
    { prefix: [127], bits: 8 },
    { prefix: [169, 254], bits: 16 },
    { prefix: [172, 16], bits: 12 },
    { prefix: [192, 0, 0], bits: 24 },
    { prefix: [192, 0, 2], bits: 24 },
    { prefix: [192, 88, 99], bits: 24 },
    { prefix: [192, 168], bits: 16 },
    { prefix: [198, 18], bits: 15 },
    { prefix: [198, 51, 100], bits: 24 },
    { prefix: [203, 0, 113], bits: 24 },
    { prefix: [224], bits: 4 },
    { prefix: [240], bits: 4 }
];

type IPv6Range = {
    prefix: bigint;
    bits: number;
};

function ipv6Range(address: string, bits: number): IPv6Range {
    return {
        prefix: parseIPv6(address),
        bits
    };
}

// Only these IPv6 ranges are accepted as public destinations.
// The special-purpose ranges below are deliberately blocked.
const BLOCKED_IPV6_RANGES: IPv6Range[] = [
    // IPv4-mapped, transition and transition-proxy ranges are not
    // accepted as direct public destinations.
    ipv6Range("64:ff9b::", 96),
    ipv6Range("64:ff9b:1::", 48),

    // Special-purpose and documentation ranges in the 2001:: /23 block.
    ipv6Range("2001::", 23),

    // IPv6 protocol assignments and special-purpose ranges.
    ipv6Range("2001:db8::", 32),

    // ORCHID / special-purpose address space.
    ipv6Range("2001:10::", 28),

    // 6to4 transition addresses.
    ipv6Range("2002::", 16),

    // IPv6 documentation range.
    ipv6Range("3fff::", 20)
];

const IPV6_GLOBAL_UNICAST = ipv6Range("2000::", 3);

function normaliseAddress(address: string): string {
    return address
        .trim()
        .toLowerCase()
        .replace(/^\[/, "")
        .replace(/\]$/, "")
        .split("%")[0] ?? "";
}

function matchesIPv4Range(
    address: number[],
    range: IPv4Range
): boolean {
    let remainingBits = range.bits;

    for (let index = 0; index < range.prefix.length; index += 1) {
        const addressByte = address[index];
        const prefixByte = range.prefix[index];

        if (addressByte === undefined || prefixByte === undefined) {
            return false;
        }

        const bitsToCompare = Math.min(remainingBits, 8);
        const mask = (0xff << (8 - bitsToCompare)) & 0xff;

        if ((addressByte & mask) !== (prefixByte & mask)) {
            return false;
        }

        remainingBits -= bitsToCompare;

        if (remainingBits <= 0) {
            return true;
        }
    }

    return remainingBits <= 0;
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

    return !BLOCKED_IPV4_RANGES.some((range) =>
        matchesIPv4Range(parts, range)
    );
}

function parseIPv6(address: string): bigint {
    let value = normaliseAddress(address);

    if (value.includes(".")) {
        const lastColon = value.lastIndexOf(":");

        if (lastColon === -1) {
            throw new UrlSecurityError("Invalid IPv6 address");
        }

        const ipv4 = value.slice(lastColon + 1);
        const parts = ipv4.split(".").map(Number);

        if (
            parts.length !== 4 ||
            parts.some(
                (part) =>
                    !Number.isInteger(part) ||
                    part < 0 ||
                    part > 255
            )
        ) {
            throw new UrlSecurityError("Invalid IPv6 address");
        }

        const first = ((parts[0]! << 8) | parts[1]!)
            .toString(16);
        const second = ((parts[2]! << 8) | parts[3]!)
            .toString(16);

        value = `${value.slice(0, lastColon)}:${first}:${second}`;
    }

    const halves = value.split("::");

    if (halves.length > 2) {
        throw new UrlSecurityError("Invalid IPv6 address");
    }

    const left = halves[0]
        ? halves[0].split(":")
        : [];

    const right = halves.length === 2 && halves[1]
        ? halves[1].split(":")
        : [];

    const missingGroups = 8 - left.length - right.length;

    if (
        (halves.length === 1 && missingGroups !== 0) ||
        (halves.length === 2 && missingGroups < 1)
    ) {
        throw new UrlSecurityError("Invalid IPv6 address");
    }

    const groups = [
        ...left,
        ...Array<string>(missingGroups).fill("0"),
        ...right
    ];

    if (
        groups.length !== 8 ||
        groups.some((group) => !/^[0-9a-f]{1,4}$/.test(group))
    ) {
        throw new UrlSecurityError("Invalid IPv6 address");
    }

    return groups.reduce(
        (result, group) =>
            (result << 16n) | BigInt(`0x${group}`),
        0n
    );
}

function matchesIPv6Range(
    address: bigint,
    range: IPv6Range
): boolean {
    const shift = 128n - BigInt(range.bits);

    return (address >> shift) === (range.prefix >> shift);
}

function isPublicIPv6(address: string): boolean {
    let numericAddress: bigint;

    try {
        numericAddress = parseIPv6(address);
    } catch {
        return false;
    }

    if (!matchesIPv6Range(numericAddress, IPV6_GLOBAL_UNICAST)) {
        return false;
    }

    return !BLOCKED_IPV6_RANGES.some((range) =>
        matchesIPv6Range(numericAddress, range)
    );
}

export function isPublicAddress(address: string): boolean {
    const normalised = normaliseAddress(address);
    const family = isIP(normalised);

    if (family === 4) {
        return isPublicIPv4(normalised);
    }

    if (family === 6) {
        return isPublicIPv6(normalised);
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

    const hostname = normaliseAddress(url.hostname);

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

    url.hash = "";

    return url;
}

export async function resolvePublicDestination(
    url: URL
): Promise<ResolvedAddress[]> {
    const hostname = normaliseAddress(url.hostname);
    const family = isIP(hostname);

    if (family === 4 || family === 6) {
        if (!isPublicAddress(hostname)) {
            throw new UrlSecurityError(
                "The destination IP address is not public"
            );
        }

        return [{
            address: hostname,
            family
        }];
    }

    let addresses: Array<{
        address: string;
        family: number;
    }>;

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
            ({ address, family: addressFamily }) =>
                !isPublicAddress(address) ||
                (addressFamily !== 4 && addressFamily !== 6)
        )
    ) {
        throw new UrlSecurityError(
            "The hostname resolves to a restricted address"
        );
    }

    return addresses.map(({ address, family: addressFamily }) => ({
        address,
        family: addressFamily === 4 ? 4 : 6
    }));
}

export async function assertPublicDestination(
    url: URL
): Promise<void> {
    await resolvePublicDestination(url);
}
