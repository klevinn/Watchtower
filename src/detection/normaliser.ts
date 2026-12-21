export function normaliseContent(content: string): string {
    return content
        .replace(/\r\n?/g, "\n")
        .replace(/\u00a0/g, " ")
        .split("\n")
        .map((line) => line.replace(/[ \t\f\v]+/g, " ").trim())
        .filter(Boolean)
        .join("\n")
        .trim();
}