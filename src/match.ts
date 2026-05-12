import type { SpotifyArtist } from "./spotify/types.js";
import type { ConcertListing } from "./concertsto/scrape.js";

export type MatchedConcert = {
  spotifyArtist: SpotifyArtist;
  dateLabel: string;
  eventTitle: string;
  venue?: string;
  isTribute: boolean;
};

function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9\s]/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * True if the Spotify artist plausibly matches the ConcertsTO event line
 * (headline before "with"/"w/" etc., substring / token overlap).
 */
export function spotifyMatchesEvent(
  artistName: string,
  eventTitle: string,
  eventTitleNonNormanized: string,
): boolean {
  if (!artistName || !eventTitle || eventTitle === "n a") {
    return false;
  }
  if (artistName === eventTitle) {
    return true;
  }
  if (artistName.length <= 1) {
    return false;
  }

  if (
    artistName.length > 1 &&
    (eventTitle.match(`^${artistName} .*`) ||
      eventTitle.match(`.+ ${artistName}([\W: ]|$)`)) &&
    !eventTitle.includes(artistName + " tribute") &&
    !eventTitle.includes("tribute to " + artistName) &&
    !eventTitle.includes(artistName + " experience") &&
    (artistName !== "air" || !eventTitle.includes("open air")) &&
    (artistName !== "montreal" ||
      !eventTitleNonNormanized.toLowerCase().includes("(montreal)"))
  ) {
    return true;
  }

  return false;
}

export function matchConcerts(
  artists: SpotifyArtist[],
  listings: ConcertListing[],
): MatchedConcert[] {
  const artistNames = artists.map((a) => normalize(a.name));
  const matches: MatchedConcert[] = [];
  const start = performance.now();
  for (const listing of listings) {
    if (
      !listing.eventTitle ||
      listing.eventTitle.toLowerCase().replace(/\s+/g, " ") === "n/a" ||
      listing.eventTitle.includes("(montreal)")
    ) {
      continue;
    }
    const eventTitle = normalize(listing.eventTitle);
    for (const artist of artistNames) {
      if (spotifyMatchesEvent(artist, eventTitle, listing.eventTitle)) {
        matches.push({
          spotifyArtist: artists.find((a) => normalize(a.name) === artist)!,
          dateLabel: listing.dateLabel,
          eventTitle: listing.eventTitle,
          venue: listing.venue,
          isTribute:
            listing.eventTitle?.toLowerCase().includes("tribute") ||
            listing.eventTitle?.toLowerCase().startsWith("candlelight: "),
        });
      }
    }
  }
  const end = performance.now();
  console.log(`Matched ${matches.length} concerts in ${end - start}ms`);
  return matches;
}
