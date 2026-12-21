import type { TextDiff } from "./types.js";

const MAX_LCS_CELLS = 1_000_000;

export function compareContent(
    previousContent: string,
    currentContent: string
): TextDiff {
    const previousLines = previousContent
        .split("\n")
        .filter(Boolean);

    const currentLines = currentContent
        .split("\n")
        .filter(Boolean);

    const rows = previousLines.length + 1;
    const columns = currentLines.length + 1;

    if (rows * columns > MAX_LCS_CELLS) {
        return {
            removed: previousLines,
            added: currentLines
        };
    }

    const matrix: number[][] = Array.from(
        { length: rows },
        () => Array<number>(columns).fill(0)
    );

    for (let i = previousLines.length - 1; i >= 0; i--) {
        for (let j = currentLines.length - 1; j >= 0; j--) {
            const previousLine = previousLines[i];
            const currentLine = currentLines[j];

            if (previousLine === currentLine) {
                matrix[i]![j] = 1 + matrix[i + 1]![j + 1]!;
            } else {
                matrix[i]![j] = Math.max(
                    matrix[i + 1]![j]!,
                    matrix[i]![j + 1]!
                );
            }
        }
    }

    const added: string[] = [];
    const removed: string[] = [];

    let i = 0;
    let j = 0;

    while (
        i < previousLines.length ||
        j < currentLines.length
    ) {
        const previousLine = previousLines[i];
        const currentLine = currentLines[j];

        if (
            previousLine !== undefined &&
            currentLine !== undefined &&
            previousLine === currentLine
        ) {
            i++;
            j++;
            continue;
        }

        if (
            j < currentLines.length &&
            (
                i >= previousLines.length ||
                matrix[i]![j + 1]! >= matrix[i + 1]![j]!
            )
        ) {
            added.push(currentLines[j]!);
            j++;
        } else if (i < previousLines.length) {
            removed.push(previousLines[i]!);
            i++;
        }
    }

    return { added, removed };
}