import { JSDOM } from "jsdom";
import xpath from "xpath";

export type ConcertListing = {
  dateLabel: string;
  /** Raw headline text from the event cell (before venue line). */
  eventTitle: string;
};

/**
 * Parses https://concertsto.com/ using XPath on `#c` (main listings table).
 * Date rows use `tr[@class='date']`; concert rows use `tr` whose class list includes `c`.
 * HTML uses unprefixed elements in a namespace, so XPath uses `local-name()` (see
 * `//*[@id="c"]/*[local-name()='tbody']/*[local-name()='tr']`), equivalent in spirit to
 * `//*[@id="c"]/tbody/tr[...]/td[1]` for event cells.
 */
export async function fetchConcertstoListings(
  url = "https://concertsto.com/",
): Promise<ConcertListing[]> {
  const res = await fetch(url, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (compatible; concertsto-scanner/1.0; +local CLI)",
      Accept: "text/html,application/xhtml+xml",
    },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch ${url}: ${res.status} ${res.statusText}`);
  }
  const html = await res.text();
  const dom = new JSDOM(html);
  const doc = dom.window.document;

  const rows = xpath.select(
    `//*[@id="c"]/*[local-name()='tbody']/*[local-name()='tr']`,
    doc,
  ) as unknown as Element[];

  const out: ConcertListing[] = [];
  let currentDate = "";

  for (const tr of rows) {
    const cls = tr.getAttribute("class") ?? "";
    if (cls === "date") {
      const dateNodes = xpath.select(
        `.//*[local-name()='td']//text()`,
        tr,
      ) as unknown;
      const parts = (Array.isArray(dateNodes) ? dateNodes : [dateNodes])
        .map((n) => (n as { data?: string })?.data ?? String(n))
        .join("")
        .replace(/\s+/g, " ")
        .trim();
      currentDate = parts;
      continue;
    }

    const isConcertRow =
      cls === "c" ||
      cls === "c odd" ||
      (/\bc\b/.test(cls) && !cls.includes("date"));
    if (!isConcertRow || !currentDate) continue;

    const eventCell = xpath.select1(
      `.//*[local-name()='td' and contains(@class,'event')]`,
      tr,
    ) as Element | undefined;
    if (!eventCell) continue;

    const titleText = extractEventHeadline(eventCell);
    if (!titleText) continue;

    out.push({ dateLabel: currentDate, eventTitle: titleText });
  }

  return out;
}

/** First line of the event cell: text before `<br>` / venue span, HTML entities decoded. */
function extractEventHeadline(eventCell: Element): string {
  const html = eventCell.innerHTML ?? "";
  const beforeBr = html.split(/<br\s*\/?>/i)[0] ?? html;
  const dom = new JSDOM(`<body>${beforeBr}</body>`);
  const text = dom.window.document.body?.textContent ?? "";
  return text.replace(/\s+/g, " ").trim();
}
