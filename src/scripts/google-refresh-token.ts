import "dotenv/config";
import { google } from "googleapis";
import { createServer } from "node:http";
import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

function extractCode(rawInput: string): string {
  const value = rawInput.trim();
  if (!value) {
    throw new Error("No authorization code provided");
  }

  if (value.startsWith("http://") || value.startsWith("https://")) {
    const url = new URL(value);
    const code = url.searchParams.get("code");
    if (!code) {
      throw new Error("Authorization URL does not contain a 'code' parameter");
    }
    return code;
  }

  return value;
}

function isLocalHttpRedirect(redirectUri: string): boolean {
  const url = new URL(redirectUri);
  return (
    url.protocol === "http:" &&
    (url.hostname === "localhost" || url.hostname === "127.0.0.1") &&
    Boolean(url.port)
  );
}

async function waitForCodeViaLocalCallback(redirectUri: string): Promise<string> {
  const target = new URL(redirectUri);
  const timeoutMs = 180_000;

  return new Promise<string>((resolve, reject) => {
    const timeoutId = setTimeout(() => {
      server.close();
      reject(new Error("Timed out waiting for OAuth callback"));
    }, timeoutMs);

    const server = createServer((req, res) => {
      if (!req.url) {
        res.writeHead(400).end("Missing URL");
        return;
      }

      const incoming = new URL(req.url, `${target.protocol}//${target.host}`);
      if (incoming.pathname !== target.pathname) {
        res.writeHead(404).end("Not found");
        return;
      }

      const error = incoming.searchParams.get("error");
      if (error) {
        clearTimeout(timeoutId);
        server.close();
        res.writeHead(400).end(`OAuth error: ${error}`);
        reject(new Error(`OAuth authorization failed: ${error}`));
        return;
      }

      const code = incoming.searchParams.get("code");
      if (!code) {
        clearTimeout(timeoutId);
        server.close();
        res.writeHead(400).end("Missing code");
        reject(new Error("OAuth callback did not include a code"));
        return;
      }

      res
        .writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
        .end("<h1>Autorización completada</h1><p>Ya puedes volver a la terminal.</p>");

      clearTimeout(timeoutId);
      server.close();
      resolve(code);
    });

    server.on("error", reject);
    server.listen(Number(target.port), target.hostname, () => {
      console.log(`\nListening for callback on ${redirectUri}`);
    });
  });
}

async function waitForCodeManually(): Promise<string> {
  const rl = createInterface({ input, output });
  const raw = await rl.question("\nPaste code or redirected URL: ");
  rl.close();
  return extractCode(raw);
}

async function main(): Promise<void> {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const redirectUri = process.env.GOOGLE_REDIRECT_URI ?? "http://127.0.0.1:53682/oauth2callback";

  if (!clientId || !clientSecret) {
    throw new Error("GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are required in .env");
  }

  const oauth2Client = new google.auth.OAuth2(clientId, clientSecret, redirectUri);

  const authUrl = oauth2Client.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: ["https://www.googleapis.com/auth/calendar"]
  });

  console.log("1) Open this URL in your browser:\n");
  console.log(authUrl);
  console.log("\n2) Approve access.");

  let code: string;
  if (isLocalHttpRedirect(redirectUri)) {
    try {
      code = await waitForCodeViaLocalCallback(redirectUri);
    } catch {
      console.log("\nAuto-callback failed. Falling back to manual paste.");
      code = await waitForCodeManually();
    }
  } else {
    console.log("\nRedirect URI is not local HTTP with explicit port, using manual mode.");
    code = await waitForCodeManually();
  }

  const tokenResponse = await oauth2Client.getToken(code);
  const refreshToken = tokenResponse.tokens.refresh_token;

  if (!refreshToken) {
    throw new Error(
      "Google did not return a refresh token. Revoke app access and retry with prompt=consent."
    );
  }

  console.log("\nGOOGLE_REFRESH_TOKEN=");
  console.log(refreshToken);
  console.log("\nSave it in your .env file.");
}

main().catch((error) => {
  console.error(`Error: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
