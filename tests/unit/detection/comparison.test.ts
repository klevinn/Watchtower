import { describe, expect, it } from "vitest";
import { compareContent } from "../../../src/detection/comparison.js";

describe("Content comparison", () => {
    it("detects added lines", () => {
        const result = compareContent(
            "First\nSecond",
            "First\nSecond\nThird"
        );

        expect(result).toEqual({
            added: ["Third"],
            removed: []
        });
    });

    it("detects removed lines", () => {
        const result = compareContent(
            "First\nSecond\nThird",
            "First\nThird"
        );

        expect(result).toEqual({
            added: [],
            removed: ["Second"]
        });
    });

    it("detects modified lines", () => {
        const result = compareContent(
            "Announcement\nOld date",
            "Announcement\nNew date"
        );

        expect(result.added).toContain("New date");
        expect(result.removed).toContain("Old date");
    });

    it("returns empty differences for identical content", () => {
        const result = compareContent(
            "First\nSecond",
            "First\nSecond"
        );

        expect(result).toEqual({
            added: [],
            removed: []
        });
    });

    it("handles completely different content", () => {
        const result = compareContent(
            "Old announcement",
            "New announcement"
        );

        expect(result).toEqual({
            added: ["New announcement"],
            removed: ["Old announcement"]
        });
    });

    it("handles empty previous content", () => {
        const result = compareContent(
            "",
            "New announcement"
        );

        expect(result).toEqual({
            added: ["New announcement"],
            removed: []
        });
    });

    it("handles empty current content", () => {
        const result = compareContent(
            "Old announcement",
            ""
        );

        expect(result).toEqual({
            added: [],
            removed: ["Old announcement"]
        });
    });
});