import { describe, expect, it } from "vitest";
import { hashContent } from "../../../src/detection/hashing.js";

describe("Content hashing", () => {
    it("returns a SHA-256 hash", () => {
        const hash = hashContent("Hello world");

        expect(hash).toMatch(/^[a-f0-9]{64}$/);
    });

    it("returns the same hash for identical content", () => {
        expect(hashContent("Hello")).toBe(hashContent("Hello"));
    });

    it("returns different hashes for different content", () => {
        expect(hashContent("Hello")).not.toBe(
            hashContent("Hello world")
        );
    });
});