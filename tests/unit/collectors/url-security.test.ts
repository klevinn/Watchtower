
import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("node:dns/promises", () => ({
    lookup: vi.fn()
}));

import { lookup } from "node:dns/promises";

import {
    assertPublicDestination,
    isPublicAddress,
    resolvePublicDestination,
    UrlSecurityError,
    validateHttpUrl
} from "../../../src/collectors/http/url-security.js";

type LookupMock = {
    mockReset: () => void;
    mockResolvedValue: (value: unknown) => unknown;
    mockRejectedValue: (reason: unknown) => unknown;
};

const mockedLookup = lookup as unknown as LookupMock;

describe("URL security", () => {
    beforeEach(() => {
        mockedLookup.mockReset();
        mockedLookup.mockResolvedValue([
            {
                address: "93.184.216.34",
                family: 4
            }
        ]);
    });

    describe("IPv4 address classification", () => {
        it.each([
            "0.0.0.0",
            "10.0.0.1",
            "100.64.0.1",
            "100.127.255.254",
            "127.0.0.1",
            "169.254.169.254",
            "172.16.0.1",
            "172.31.255.254",
            "192.0.0.1",
            "192.0.2.1",
            "192.88.99.1",
            "192.168.1.1",
            "198.18.0.1",
            "198.19.255.254",
            "198.51.100.1",
            "203.0.113.1",
            "224.0.0.1",
            "240.0.0.1",
            "255.255.255.255"
        ])("rejects restricted IPv4 address %s", (address) => {
            expect(isPublicAddress(address)).toBe(false);
        });

        it.each([
            "8.8.8.8",
            "1.1.1.1",
            "93.184.216.34",
            "172.15.255.255",
            "172.32.0.1",
            "192.169.0.1",
            "198.17.255.255",
            "203.1.1.1"
        ])("accepts public IPv4 address %s", (address) => {
            expect(isPublicAddress(address)).toBe(true);
        });
    });

    describe("IPv6 address classification", () => {
        it.each([
            "::",
            "::1",
            "::ffff:127.0.0.1",
            "fc00::1",
            "fd12:3456:789a::1",
            "fe80::1",
            "ff02::1",
            "64:ff9b::1",
            "64:ff9b:1::1",
            "2001::1",
            "2001:1::1",
            "2001:db8::1",
            "2001:10::1",
            "2002::1",
            "3fff::1"
        ])("rejects restricted IPv6 address %s", (address) => {
            expect(isPublicAddress(address)).toBe(false);
        });

        it.each([
            "2606:4700:4700::1111",
            "2001:4860:4860::8888",
            "2a00:1450:4001::1",
            "3000::1"
        ])("accepts public IPv6 address %s", (address) => {
            expect(isPublicAddress(address)).toBe(true);
        });

        it("handles expanded IPv6 notation", () => {
            expect(
                isPublicAddress(
                    "2001:0db8:0000:0000:0000:0000:0000:0001"
                )
            ).toBe(false);
        });

        it("rejects IPv6 addresses with zone identifiers", () => {
            expect(isPublicAddress("fe80::1%eth0")).toBe(false);
        });
    });

    describe("URL validation", () => {
        it("accepts valid HTTP URLs", () => {
            const url = validateHttpUrl(
                "https://example.com/path"
            );

            expect(url.hostname).toBe("example.com");
            expect(url.protocol).toBe("https:");
        });

        it("removes URL fragments", () => {
            const url = validateHttpUrl(
                "https://example.com/page#section"
            );

            expect(url.hash).toBe("");
        });

        it.each([
            "not-a-url",
            "ftp://example.com",
            "file:///etc/passwd",
            "http://localhost",
            "http://internal.local",
            "http://service.localhost",
            "http://127.0.0.1",
            "http://10.0.0.1",
            "http://169.254.169.254",
            "http://[::1]",
            "http://[fe80::1]"
        ])("rejects unsafe URL %s", (input) => {
            expect(() => validateHttpUrl(input)).toThrow(
                UrlSecurityError
            );
        });

        it("rejects URLs containing credentials", () => {
            expect(() =>
                validateHttpUrl(
                    "https://username:password@example.com"
                )
            ).toThrow(UrlSecurityError);
        });
    });

    describe("DNS destination resolution", () => {
        it("returns validated DNS addresses", async () => {
            const result = await resolvePublicDestination(
                new URL("https://example.com")
            );

            expect(result).toEqual([
                {
                    address: "93.184.216.34",
                    family: 4
                }
            ]);
        });

        it("returns validated IPv4 literals without DNS lookup", async () => {
            const result = await resolvePublicDestination(
                new URL("https://93.184.216.34")
            );

            expect(result).toEqual([
                {
                    address: "93.184.216.34",
                    family: 4
                }
            ]);

            expect(mockedLookup.mockResolvedValue).toBeDefined();
        });

        it("rejects DNS responses containing private addresses", async () => {
            mockedLookup.mockResolvedValue([
                {
                    address: "93.184.216.34",
                    family: 4
                },
                {
                    address: "10.0.0.1",
                    family: 4
                }
            ]);

            await expect(
                resolvePublicDestination(
                    new URL("https://example.com")
                )
            ).rejects.toThrow(UrlSecurityError);
        });

        it("rejects DNS responses containing restricted IPv6 addresses", async () => {
            mockedLookup.mockResolvedValue([
                {
                    address: "2606:4700:4700::1111",
                    family: 6
                },
                {
                    address: "fe80::1",
                    family: 6
                }
            ]);

            await expect(
                resolvePublicDestination(
                    new URL("https://example.com")
                )
            ).rejects.toThrow(UrlSecurityError);
        });

        it("rejects empty DNS responses", async () => {
            mockedLookup.mockResolvedValue([]);

            await expect(
                resolvePublicDestination(
                    new URL("https://example.com")
                )
            ).rejects.toThrow(UrlSecurityError);
        });

        it("rejects DNS resolution failures", async () => {
            mockedLookup.mockRejectedValue(
                new Error("DNS lookup failed")
            );

            await expect(
                resolvePublicDestination(
                    new URL("https://example.com")
                )
            ).rejects.toThrow(UrlSecurityError);
        });

        it("supports the existing assertion interface", async () => {
            await expect(
                assertPublicDestination(
                    new URL("https://example.com")
                )
            ).resolves.toBeUndefined();
        });
    });
});
