import { describe, expect, it } from "vitest";
import { normaliseContent } from "../../../src/detection/normaliser.js";

describe("Content normalizer", () => {
    it("normalises whitespace", () => {
        expect(
            normaliseContent("  Hello    world  \n\n  New   update ")
        ).toBe("Hello world\nNew update");
    });

    it("normalises Windows line endings", () => {
        expect(
            normaliseContent("First\r\nSecond\rThird")
        ).toBe("First\nSecond\nThird");
    });

    it("normalises non-breaking spaces", () => {
        expect(
            normaliseContent("Hello\u00a0world")
        ).toBe("Hello world");
    });

    it("removes blank lines", () => {
        expect(
            normaliseContent("First\n\n\nSecond")
        ).toBe("First\nSecond");
    });

    it("returns an empty string for empty content", () => {
        expect(normaliseContent("  \n  ")).toBe("");
    });
});