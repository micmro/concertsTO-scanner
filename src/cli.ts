#!/usr/bin/env node
import { Command } from 'commander';
import {
  ConcertListing,
  fetchConcertstoListings,
} from './concertsto/scrape.js';
import { matchConcerts } from './match.js';
import { fetchLikedArtists } from './spotify/liked.js';
import { loadOrRefreshToken } from './spotify/oauth.js';
import { readFileSync, writeFileSync } from 'node:fs';
import { SpotifyArtist } from './spotify/types.js';

const program = new Command()
  .name('concertsto-scanner')
  .description('Cross-reference Spotify liked library artists with ConcertsTO');

program
  .command('scan-spotify-artists')
  .description(
    'Load distinct artists from your Spotify liked songs, scrape ConcertsTO, print overlaps',
  )
  .option('-u, --url <url>', 'ConcertsTO page URL', 'https://concertsto.com/')
  .option(
    '-l, --local',
    'use local files for liked artists and concerts',
    false,
  )
  .option('--json', 'Print JSON instead of a text table', false)
  .action(async (opts: { url: string; json: boolean; local: boolean }) => {
    let artists: SpotifyArtist[] = [];
    let listings: ConcertListing[] = [];
    if (opts.local) {
      console.log('Using local files for liked artists and concerts');
      artists = JSON.parse(readFileSync('liked-artists.json', 'utf8'));
      listings = JSON.parse(readFileSync('concerts.json', 'utf8'));
    } else {
      const clientId = process.env.SPOTIFY_CLIENT_ID;
      if (!clientId) {
        throw new Error(
          'Set SPOTIFY_CLIENT_ID (Spotify Developer Dashboard app). Optional: SPOTIFY_CLIENT_SECRET, SPOTIFY_REDIRECT_URI (default http://127.0.0.1:8765/callback).',
        );
      }
      const clientSecret = process.env.SPOTIFY_CLIENT_SECRET;

      const token = await loadOrRefreshToken(clientId, clientSecret);
      const artistMap = await fetchLikedArtists(token);
      artists = [...artistMap.values()];

      // backup liked artists to file
      writeFileSync('liked-artists.json', JSON.stringify(artists, null, 2));

      listings = await fetchConcertstoListings(opts.url);

      // backup concerts to file
      writeFileSync('concerts.json', JSON.stringify(listings, null, 2));
    }

    const matched = matchConcerts(artists, listings);

    if (opts.json) {
      console.log(
        JSON.stringify(
          {
            spotifyArtistCount: artists.length,
            concertstoEventCount: listings.length,
            matches: matched.map((m) => ({
              spotifyId: m.spotifyArtist.id,
              spotifyName: m.spotifyArtist.name,
              date: m.dateLabel,
              event: m.eventTitle,
            })),
          },
          null,
          2,
        ),
      );
      return;
    }

    console.log(
      `Spotify liked-song artists (distinct): ${artists.length}. ConcertsTO rows: ${listings.length}. Matches: ${matched.length}.`,
    );
    if (matched.length === 0) {
      return;
    }
    for (const m of matched) {
      console.log(
        `- ${m.spotifyArtist.name}  ←  ${m.dateLabel}  |  ${m.eventTitle}`,
      );
    }
  });

await program.parseAsync(process.argv);
