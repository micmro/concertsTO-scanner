import type { SpotifyArtist } from './spotify/types.js';
import type { ConcertListing } from './concertsto/scrape.js';

export type MatchedConcert = {
  spotifyArtist: SpotifyArtist;
  dateLabel: string;
  eventTitle: string;
};

function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9\s]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function headlineTokens(eventTitle: string): string[] {
  const stop = /\b(with|w\/|feat\.?|ft\.?|pres\.?|presents|presented by)\b/i;
  const main = eventTitle.split(stop)[0] ?? eventTitle;
  const tokens = main
    .replace(' open air', '')
    .split(' ')
    .filter(Boolean)
    .filter(
      (t) =>
        t.trim().length > 1 &&
        !['the', 'an', 'and', '&', 'with', 'by', 'on', 'tour'].includes(t),
    );
  return tokens;
}

/**
 * True if the Spotify artist plausibly matches the ConcertsTO event line
 * (headline before "with"/"w/" etc., substring / token overlap).
 */
export function spotifyMatchesEvent(
  artistName: string,
  eventTitle: string,
  headlineTokens: string[],
): boolean {
  // if (artistName !== 'beton arme') {
  //   return false;
  // }
  if (!artistName || !eventTitle || eventTitle === 'n a') {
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
    (eventTitle.includes(artistName + ' ') ||
      eventTitle.includes(' ' + artistName))
    // artistName.includes(eventTitle)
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
      listing.eventTitle.toLowerCase().replace(/\s+/g, ' ') === 'n/a'
    ) {
      continue;
    }
    const eventTitle = normalize(listing.eventTitle);
    const tokens = headlineTokens(eventTitle);
    for (const artist of artistNames) {
      if (spotifyMatchesEvent(artist, eventTitle, tokens)) {
        matches.push({
          spotifyArtist: artists.find((a) => normalize(a.name) === artist)!,
          dateLabel: listing.dateLabel,
          eventTitle: listing.eventTitle,
        });
      }
    }
  }
  const end = performance.now();
  console.log(`Matched ${matches.length} concerts in ${end - start}ms`);
  return matches;
}
