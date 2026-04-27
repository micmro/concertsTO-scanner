import { createServer } from "node:http";
import { randomBytes, createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import open from "open";
import { spotifyTokenPath, tokenDir } from "../paths.js";
import type { SpotifyTokenFile } from "./types.js";

const AUTH = "https://accounts.spotify.com/authorize";
const TOKEN = "https://accounts.spotify.com/api/token";
const SCOPES = ["user-library-read"].join(" ");

function b64url(buf: Buffer): string {
  return buf
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function pkcePair(): { verifier: string; challenge: string } {
  const verifier = b64url(randomBytes(32));
  const challenge = b64url(
    createHash("sha256").update(verifier).digest(),
  );
  return { verifier, challenge };
}

function parseRedirectUri(uri: string): { port: number; path: string } {
  const u = new URL(uri);
  if (u.protocol !== "http:" || u.hostname !== "127.0.0.1") {
    throw new Error(
      "SPOTIFY_REDIRECT_URI must be http://127.0.0.1:<port>/<path> for this CLI",
    );
  }
  return { port: Number(u.port || 80), path: u.pathname || "/" };
}

async function exchangeCode(
  clientId: string,
  clientSecret: string | undefined,
  code: string,
  redirectUri: string,
  codeVerifier: string,
): Promise<SpotifyTokenFile> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
    client_id: clientId,
    code_verifier: codeVerifier,
  });
  if (clientSecret) {
    body.set("client_secret", clientSecret);
  }
  const res = await fetch(TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!res.ok) {
    const t = await res.text();
    throw new Error(`Spotify token exchange failed: ${res.status} ${t}`);
  }
  const j = (await res.json()) as {
    access_token: string;
    refresh_token: string;
    expires_in: number;
  };
  return {
    access_token: j.access_token,
    refresh_token: j.refresh_token,
    expires_at: Date.now() + j.expires_in * 1000 - 30_000,
  };
}

async function refreshAccess(
  clientId: string,
  clientSecret: string | undefined,
  refreshToken: string,
): Promise<SpotifyTokenFile> {
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: refreshToken,
    client_id: clientId,
  });
  if (clientSecret) {
    body.set("client_secret", clientSecret);
  }
  const res = await fetch(TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!res.ok) {
    const t = await res.text();
    throw new Error(`Spotify refresh failed: ${res.status} ${t}`);
  }
  const j = (await res.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
  };
  return {
    access_token: j.access_token,
    refresh_token: j.refresh_token ?? refreshToken,
    expires_at: Date.now() + j.expires_in * 1000 - 30_000,
  };
}

export async function loadOrRefreshToken(
  clientId: string,
  clientSecret: string | undefined,
): Promise<SpotifyTokenFile> {
  const path = spotifyTokenPath();
  let existing: SpotifyTokenFile | null = null;
  try {
    const raw = await readFile(path, "utf8");
    existing = JSON.parse(raw) as SpotifyTokenFile;
  } catch {
    existing = null;
  }

  if (existing && Date.now() < existing.expires_at) {
    return existing;
  }

  if (existing?.refresh_token) {
    const next = await refreshAccess(
      clientId,
      clientSecret,
      existing.refresh_token,
    );
    await mkdir(tokenDir(), { recursive: true });
    await writeFile(path, JSON.stringify(next, null, 2), "utf8");
    return next;
  }

  return loginInteractive(clientId, clientSecret);
}

async function loginInteractive(
  clientId: string,
  clientSecret: string | undefined,
): Promise<SpotifyTokenFile> {
  const redirectUri =
    process.env.SPOTIFY_REDIRECT_URI ?? "http://127.0.0.1:8765/callback";
  const { port, path: callbackPath } = parseRedirectUri(redirectUri);
  const { verifier, challenge } = pkcePair();
  const state = b64url(randomBytes(16));

  const authUrl = new URL(AUTH);
  authUrl.searchParams.set("client_id", clientId);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("redirect_uri", redirectUri);
  authUrl.searchParams.set("scope", SCOPES);
  authUrl.searchParams.set("code_challenge_method", "S256");
  authUrl.searchParams.set("code_challenge", challenge);
  authUrl.searchParams.set("state", state);

  const codePromise = new Promise<string>((resolve, reject) => {
    const server = createServer((req, res) => {
      if (!req.url) {
        res.statusCode = 400;
        res.end();
        return;
      }
      const u = new URL(req.url, redirectUri);
      if (u.pathname !== callbackPath) {
        res.statusCode = 404;
        res.end();
        return;
      }
      const err = u.searchParams.get("error");
      if (err) {
        res.writeHead(200, { "Content-Type": "text/html" });
        res.end(`<p>Spotify error: ${err}</p>`);
        reject(new Error(`Spotify authorization error: ${err}`));
        server.close();
        return;
      }
      if (u.searchParams.get("state") !== state) {
        res.statusCode = 400;
        res.end("state mismatch");
        reject(new Error("OAuth state mismatch"));
        server.close();
        return;
      }
      const code = u.searchParams.get("code");
      if (!code) {
        res.statusCode = 400;
        res.end("missing code");
        reject(new Error("Missing authorization code"));
        server.close();
        return;
      }
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end("<p>Authorized. You can close this tab and return to the terminal.</p>");
      resolve(code);
      server.close();
    });
    server.listen(port, "127.0.0.1", () => {
      void open(authUrl.toString());
    });
    server.on("error", reject);
  });

  // eslint-disable-next-line no-console
  console.error(
    "Opening browser for Spotify login (scope: user-library-read)…",
  );
  const code = await codePromise;
  const tokens = await exchangeCode(
    clientId,
    clientSecret,
    code,
    redirectUri,
    verifier,
  );
  await mkdir(tokenDir(), { recursive: true });
  await writeFile(spotifyTokenPath(), JSON.stringify(tokens, null, 2), "utf8");
  // eslint-disable-next-line no-console
  console.error("Saved tokens to", spotifyTokenPath());
  return tokens;
}
