
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("node:dns/promises", () => ({
    lookup: vi.fn()
}));

import { lookup } from "node:dns/promises";

import {
    assertPublicDestination,
    isPublicAddress,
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

    describe("validateHttpUrl", () => {
        it.each([
            "https://example.com",
            "http://example.com",
            "https://example.com/path"
        ])("accepts valid public URL: %s", (url) => {
            expect(() => validateHttpUrl(url)).not.toThrow();
        });

        it.each([
            "not-a-url",
            "ftp://example.com",
            "file:///etc/passwd",
            "http://user:password@example.com",
            "http://localhost",
            "http://sub.localhost",
            "http://example.local"
        ])("rejects invalid or local URL: %s", (url) => {
            expect(() => validateHttpUrl(url)).toThrow(
                UrlSecurityError
            );
        });

        it.each([
            "http://127.0.0.1",
            "http://127.1",
            "http://10.0.0.1",
            "http://172.16.0.1",
            "http://192.168.1.1",
            "http://169.254.169.254",
            "http://0.0.0.0",
            "http://224.0.0.1",
            "http://[::1]",
            "http://[fc00::1]",
            "http://[fe80::1]"
        ])("rejects restricted IP URL: %s", (url) => {
            expect(() => validateHttpUrl(url)).toThrow(
                UrlSecurityError
            );
        });

        it("removes URL fragments", () => {
            const url = validateHttpUrl(
                "https://example.com/page#section"
            );

            expect(url.hash).toBe("");
        });
    });

    describe("isPublicAddress", () => {
        it.each([
            "127.0.0.1",
            "10.0.0.1",
            "172.16.0.1",
            "192.168.1.1",
            "169.254.169.254",
            "0.0.0.0",
            "224.0.0.1",
            "::1",
            "::",
            "fc00::1",
            "fe80::1"
        ])("rejects restricted address: %s", (address) => {
            expect(isPublicAddress(address)).toBe(false);
        });

        it.each([
            "8.8.8.8",
            "1.1.1.1",
            "93.184.216.34"
        ])("accepts public IPv4 address: %s", (address) => {
            expect(isPublicAddress(address)).toBe(true);
        });

        it("rejects invalid IP strings", () => {
            expect(isPublicAddress("not-an-ip")).toBe(false);
        });
    });

    describe("assertPublicDestination", () => {
        it("accepts a hostname resolving to a public address", async () => {
            await expect(
                assertPublicDestination(
                    new URL("https://example.com")
                )
            ).resolves.toBeUndefined();
        });

        it("rejects a hostname resolving to a private address", async () => {
            mockedLookup.mockResolvedValue([
                {
                    address: "10.0.0.1",
                    family: 4
                }
            ]);

            await expect(
                assertPublicDestination(
                    new URL("https://example.com")
                )
            ).rejects.toThrow(UrlSecurityError);
        });

        it("rejects a hostname with mixed public and private DNS answers", async () => {
            mockedLookup.mockResolvedValue([
                {
                    address: "93.184.216.34",
                    family: 4
                },
                {
                    address: "192.168.1.1",
                    family: 4
                }
            ]);

            await expect(
                assertPublicDestination(
                    new URL("https://example.com")
                )
            ).rejects.toThrow(UrlSecurityError);
        });

        it("rejects a hostname with no DNS answers", async () => {
            mockedLookup.mockResolvedValue([]);

            await expect(
                assertPublicDestination(
                    new URL("https://example.com")
                )
            ).rejects.toThrow(UrlSecurityError);
        });

        it("rejects a hostname when DNS lookup fails", async () => {
            mockedLookup.mockRejectedValue(
                new Error("DNS lookup failed")
            );

            await expect(
                assertPublicDestination(
                    new URL("https://example.com")
                )
            ).rejects.toThrow(UrlSecurityError);
        });

        it("does not perform DNS lookup for a public IP literal", async () => {
            await expect(
                assertPublicDestination(
                    new URL("https://8.8.8.8")
                )
            ).resolves.toBeUndefined();
        });

        it("rejects a private IP literal", async () => {
            await expect(
                assertPublicDestination(
                    new URL("http://127.0.0.1")
                )
            ).rejects.toThrow(UrlSecurityError);
        });
    });
});
