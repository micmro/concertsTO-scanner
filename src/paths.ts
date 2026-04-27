import { homedir } from "node:os";
import { join } from "node:path";

export function tokenDir(): string {
  return join(homedir(), ".config", "concertsto-scanner");
}

export function spotifyTokenPath(): string {
  return join(tokenDir(), "spotify-token.json");
}
