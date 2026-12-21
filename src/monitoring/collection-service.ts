import {
    collectHtml,
    type HttpCollectorOptions
} from "../collectors/http/http-collector.js";

import {
    extractHtmlContent
} from "../collectors/html/html-parser.js";

export type CollectionResult = {
    url: string;
    finalUrl: string;
    status: number;
    fetchedAt: number;
    content: string;
    selector: string | null;
    matchedElements: number;
};

export async function collectWatch(
    url: string,
    selector?: string | null,
    options: HttpCollectorOptions = {}
): Promise<CollectionResult> {
    const page = await collectHtml(url, options);

    const extracted = extractHtmlContent(
        page.html,
        selector
    );

    return {
        url: page.url,
        finalUrl: page.finalUrl,
        status: page.status,
        fetchedAt: page.fetchedAt,
        content: extracted.text,
        selector: extracted.selector,
        matchedElements: extracted.matchedElements
    };
}