import { JSDOM } from "jsdom";
import xpath from "xpath";

export type ConcertListing = {
  dateLabel: string;
  /** Raw headline text from the event cell (before venue line). */
  eventTitle: string;
  venue?: string;
};

/**
 * Parses https://concertsto.com/ using XPath on `#c` (main listings table).
 * Date rows use `tr[@class='date']`; concert rows use `tr` whose class list includes `c`.
 * HTML uses unprefixed elements in a namespace, so XPath uses `local-name()` (see
 * `//*[@id="c"]/*[local-name()='tbody']/*[local-name()='tr']`), equivalent in spirit to
 * `//*[@id="c"]/tbody/tr[...]/td[1]` for event cells.
 */
export async function fetchConcertsTOListings(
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
    ) as HTMLTableCellElement | undefined;
    if (!eventCell) continue;

    const { titleText, venue } = extractEventHeadlineAndVenue(eventCell);
    if (!titleText) continue;
    out.push({ dateLabel: currentDate, eventTitle: titleText, venue });
  }

  return out;
}

const formatHtmlEntities = (text: string | undefined = "") =>
  text
    .replace(/\s+/g, " ")
    .replaceAll("&amp;", "&")
    .replaceAll("&nbsp;", " ")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "¢")
    .replaceAll("&pound;", "£")
    .replaceAll("&yen;", "¥")
    .replaceAll("&euro;", "€")
    .replaceAll("&copy;", "©")
    .replaceAll("&reg;", "®")
    .replaceAll("&trade;", "™")
    .trim();

/** First line of the event cell: text before `<br>` / venue span, HTML entities decoded. */
function extractEventHeadlineAndVenue(eventCell: HTMLTableCellElement): {
  titleText: string;
  venue?: string;
} {
  // console.log(">>", eventCell.innerHTML);
  const text = eventCell.innerHTML ?? "";
  const beforeBr = text.split(/<br[\/ ]*>/i)[0].replace(/<span.+$/, "");
  return {
    titleText: formatHtmlEntities(beforeBr ?? text),
    venue: formatHtmlEntities(eventCell.querySelector(".venue")?.textContent),
  };
}
