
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

    it("isolates a changed section within a large webpage", () => {
        const previousContent = [
            "Overview",
            "WhatToEat is a restaurant discovery application.",
            "Restaurant discovery",
            "Explore different restaurants.",
            "Decision-making experience",
            "Narrow down your dining options.",
            "Current status",
            "The project is in maintenance mode."
        ].join("\n");

        const currentContent = [
            "Overview",
            "WhatToEat is a restaurant discovery application.",
            "Restaurant discovery",
            "Explore different restaurants.",
            "Decision-making experience",
            "Narrow down your dining options.",
            "Current status",
            "The project is ready for its portfolio."
        ].join("\n");

        const result = compareContent(
            previousContent,
            currentContent
        );

        expect(result).toEqual({
            added: [
                "The project is ready for its portfolio."
            ],
            removed: [
                "The project is in maintenance mode."
            ]
        });
    });

    it("detects a new section without reporting unchanged sections", () => {
        const previousContent = [
            "Overview",
            "Project introduction",
            "Current status",
            "Maintenance mode"
        ].join("\n");

        const currentContent = [
            "Overview",
            "Project introduction",
            "New features",
            "Additional functionality",
            "Current status",
            "Maintenance mode"
        ].join("\n");

        const result = compareContent(
            previousContent,
            currentContent
        );

        expect(result).toEqual({
            added: [
                "New features",
                "Additional functionality"
            ],
            removed: []
        });
    });
});
