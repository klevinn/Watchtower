import { describe, expect, it } from "vitest";

import {
    isPublicAddress,
    validateHttpUrl
} from "../../../src/collectors/http/url-security.js";

describe("URL security", () => {
    it("accepts HTTP URLs", () => {
        expect(
            validateHttpUrl("http://example.com").hostname
        ).toBe("example.com");
    });

    it("accepts HTTPS URLs", () => {
        expect(
            validateHttpUrl("https://example.com").protocol
        ).toBe("https:");
    });

    it("rejects malformed URLs", () => {
        expect(() => validateHttpUrl("not-a-url")).toThrow();
    });

    it("rejects unsupported protocols", () => {
        expect(() =>
            validateHttpUrl("file:///etc/passwd")
        ).toThrow();
    });

    it("rejects URL credentials", () => {
        expect(() =>
            validateHttpUrl(
                "https://user:password@example.com"
            )
        ).toThrow();
    });

    it("rejects localhost", () => {
        expect(() =>
            validateHttpUrl("http://localhost")
        ).toThrow();
    });

    it("rejects private IPv4 addresses", () => {
        expect(() =>
            validateHttpUrl("http://192.168.1.1")
        ).toThrow();
    });

    it("rejects loopback IPv4 addresses", () => {
        expect(() =>
            validateHttpUrl("http://127.0.0.1")
        ).toThrow();
    });

    it("accepts a public IPv4 address", () => {
        expect(isPublicAddress("8.8.8.8")).toBe(true);
    });

    it("rejects a private IPv4 address", () => {
        expect(isPublicAddress("10.0.0.1")).toBe(false);
    });

    it("rejects a loopback IPv6 address", () => {
        expect(isPublicAddress("::1")).toBe(false);
    });

    it("removes URL fragments", () => {
        expect(
            validateHttpUrl("https://example.com/page#section").hash
        ).toBe("");
    });
});