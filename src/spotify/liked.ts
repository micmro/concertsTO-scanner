import type { SpotifyArtist, SpotifyTokenFile } from "./types.js";

type SavedTrack = {
  track: {
    id: string;
    artists: { id: string; name: string }[];
  } | null;
};

export async function fetchLikedArtists(
  token: SpotifyTokenFile,
): Promise<Map<string, SpotifyArtist>> {
  const byId = new Map<string, SpotifyArtist>();
  let url: string | null =
    "https://api.spotify.com/v1/me/tracks?limit=50&locale=en";

  while (url) {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token.access_token}` },
    });
    if (res.status === 401) {
      throw new Error(
        "Spotify returned 401; try deleting the token file and logging in again.",
      );
    }
    if (!res.ok) {
      throw new Error(
        `Spotify /me/tracks failed: ${res.status} ${await res.text()}`,
      );
    }
    const body = (await res.json()) as {
      items: SavedTrack[];
      next: string | null;
    };
    for (const item of body.items) {
      const t = item.track;
      if (!t) continue;
      for (const a of t.artists) {
        if (a.id && !byId.has(a.id)) {
          byId.set(a.id, { id: a.id, name: a.name });
        }
      }
    }
    url = body.next;
  }

  return byId;
}
