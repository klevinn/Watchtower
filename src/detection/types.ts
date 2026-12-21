export type TextDiff = {
    added: string[];
    removed: string[];
};

export type ChangeDetectionResult =
    | {
        status: "baseline_created";
        watchId: number;
        contentHash: string;
    }
    | {
        status: "unchanged";
        watchId: number;
        contentHash: string;
    }
    | {
        status: "changed";
        watchId: number;
        previousHash: string;
        currentHash: string;
        diff: TextDiff;
    };