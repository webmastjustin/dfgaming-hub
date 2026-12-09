import http, { type IncomingMessage, type ServerResponse } from "node:http";
import fs from "node:fs";
import path from "node:path";
import { GatewayStore, signToken, verifyToken, type TokenPayload } from "./store.js";
import type { UnifiedCatalog } from "@dfg/shared";

export interface GatewayConfig {
  port: number;
  jwtSecret: string;
  storePath: string;
  catalogFilePath?: string;
  githubToken?: string;
  githubHubRepo?: string; // owner/repo
  catalogReleaseTag?: string;
  requireAuthForCatalog: boolean;
  bootstrapInviteCode?: string;
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS"
  });
  res.end(JSON.stringify(body));
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > 1024 * 64) throw new Error("Request body too large");
    chunks.push(Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  return JSON.parse(raw) as Record<string, unknown>;
}

function getBearerUser(req: IncomingMessage, secret: string): TokenPayload | null {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) return null;
  return verifyToken(header.slice(7).trim(), secret);
}

export function createGatewayServer(config: GatewayConfig) {
  const store = new GatewayStore(config.storePath, config.bootstrapInviteCode);

  async function loadCatalog(): Promise<UnifiedCatalog> {
    if (config.catalogFilePath && fs.existsSync(config.catalogFilePath)) {
      return JSON.parse(fs.readFileSync(config.catalogFilePath, "utf8")) as UnifiedCatalog;
    }
    if (config.githubHubRepo) {
      const tag = config.catalogReleaseTag ?? "catalog-latest";
      const headers: Record<string, string> = {
        "User-Agent": "DFGaming-Auth-Gateway/1.0",
        Accept: "application/vnd.github+json"
      };
      if (config.githubToken) headers.Authorization = `Bearer ${config.githubToken}`;
      const relRes = await fetch(
        `https://api.github.com/repos/${config.githubHubRepo}/releases/tags/${encodeURIComponent(tag)}`,
        { headers }
      );
      if (!relRes.ok) throw new Error(`GitHub catalog lookup failed (${relRes.status})`);
      const rel = (await relRes.json()) as { assets?: Array<{ name: string; url: string }> };
      const asset = rel.assets?.find((a) => a.name === "catalog.json");
      if (!asset) throw new Error("catalog.json asset missing on release");
      const assetRes = await fetch(asset.url, {
        headers: {
          ...headers,
          Accept: "application/octet-stream"
        }
      });
      if (!assetRes.ok) throw new Error(`Failed to fetch catalog.json (${assetRes.status})`);
      return (await assetRes.json()) as UnifiedCatalog;
    }
    throw new Error("No catalogFilePath or githubHubRepo configured");
  }

  return http.createServer(async (req, res) => {
    try {
      if (req.method === "OPTIONS") {
        res.writeHead(204, {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Headers": "Content-Type, Authorization",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS"
        });
        res.end();
        return;
      }

      const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
      const pathname = url.pathname;

      if (req.method === "GET" && pathname === "/health") {
        sendJson(res, 200, { ok: true, service: "dfgaming-auth-gateway" });
        return;
      }

      if (req.method === "POST" && pathname === "/auth/register") {
        const body = await readJsonBody(req);
        const user = store.registerWithInvite({
          username: String(body.username ?? ""),
          email: String(body.email ?? ""),
          password: String(body.password ?? ""),
          inviteCode: String(body.inviteCode ?? "")
        });
        const exp = Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 14; // 14 days
        const token = signToken(
          { sub: user.id, username: user.username, email: user.email, role: user.role, exp },
          config.jwtSecret
        );
        sendJson(res, 201, {
          token,
          expiresAt: new Date(exp * 1000).toISOString(),
          user: { id: user.id, username: user.username, email: user.email, role: user.role }
        });
        return;
      }

      if (req.method === "POST" && pathname === "/auth/login") {
        const body = await readJsonBody(req);
        const user = store.authenticate(
          String(body.identifier ?? body.email ?? body.username ?? ""),
          String(body.password ?? "")
        );
        if (!user) {
          sendJson(res, 401, { error: "Invalid credentials" });
          return;
        }
        const exp = Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 14;
        const token = signToken(
          { sub: user.id, username: user.username, email: user.email, role: user.role, exp },
          config.jwtSecret
        );
        sendJson(res, 200, {
          token,
          expiresAt: new Date(exp * 1000).toISOString(),
          user: { id: user.id, username: user.username, email: user.email, role: user.role }
        });
        return;
      }

      if (req.method === "GET" && pathname === "/auth/me") {
        const user = getBearerUser(req, config.jwtSecret);
        if (!user) {
          sendJson(res, 401, { error: "Unauthorized" });
          return;
        }
        sendJson(res, 200, {
          user: {
            id: user.sub,
            username: user.username,
            email: user.email,
            role: user.role
          }
        });
        return;
      }

      if (req.method === "POST" && pathname === "/admin/invites") {
        const user = getBearerUser(req, config.jwtSecret);
        if (!user || user.role !== "admin") {
          sendJson(res, 403, { error: "Admin role required" });
          return;
        }
        const body = await readJsonBody(req);
        const invite = store.createInvite({
          role: body.role === "admin" ? "admin" : "member",
          maxUses: typeof body.maxUses === "number" ? body.maxUses : 1,
          expiresInHours:
            typeof body.expiresInHours === "number" ? body.expiresInHours : undefined
        });
        sendJson(res, 201, { invite });
        return;
      }

      if (req.method === "GET" && pathname === "/catalog.json") {
        const user = getBearerUser(req, config.jwtSecret);
        if (config.requireAuthForCatalog && !user) {
          sendJson(res, 401, { error: "Sign in required to access DFGaming catalog" });
          return;
        }
        const catalog = await loadCatalog();
        const filtered: UnifiedCatalog = {
          ...catalog,
          apps: user ? catalog.apps : catalog.apps.filter((a) => !a.privateAccess)
        };
        sendJson(res, 200, filtered);
        return;
      }

      if (req.method === "GET" && pathname === "/download") {
        const user = getBearerUser(req, config.jwtSecret);
        if (!user) {
          sendJson(res, 401, { error: "Authentication required to download private releases" });
          return;
        }
        const repo = url.searchParams.get("repo");
        const assetId = url.searchParams.get("assetId");
        const directUrl = url.searchParams.get("url");

        if (repo && assetId && config.githubToken) {
          // Request a short-lived signed redirect URL from GitHub Releases API without exposing GITHUB_TOKEN
          const ghRes = await fetch(
            `https://api.github.com/repos/${repo}/releases/assets/${encodeURIComponent(assetId)}`,
            {
              headers: {
                "User-Agent": "DFGaming-Auth-Gateway/1.0",
                Authorization: `Bearer ${config.githubToken}`,
                Accept: "application/octet-stream"
              },
              redirect: "manual"
            }
          );
          const signedLocation = ghRes.headers.get("location");
          if (signedLocation) {
            res.writeHead(302, { Location: signedLocation });
            res.end();
            return;
          }
          sendJson(res, ghRes.status, { error: "Could not resolve private GitHub release asset" });
          return;
        }

        if (directUrl && directUrl.startsWith("https://github.com/")) {
          res.writeHead(302, { Location: directUrl });
          res.end();
          return;
        }

        sendJson(res, 400, { error: "Missing repo+assetId or valid GitHub url parameter" });
        return;
      }

      sendJson(res, 404, { error: "Not found" });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Internal server error";
      sendJson(res, 400, { error: msg });
    }
  });
}

// Start server when executed directly
if (process.argv[1] && path.resolve(process.argv[1]).endsWith("server.js")) {
  const port = Number(process.env.PORT ?? 8787);
  const jwtSecret = process.env.JWT_SECRET ?? "dev-change-me-in-production";
  const storePath = path.resolve(process.env.STORE_PATH ?? "./data/gateway-store.json");
  const bootstrapInvite = process.env.BOOTSTRAP_INVITE_CODE ?? "DFG-ADMIN-INIT";

  const server = createGatewayServer({
    port,
    jwtSecret,
    storePath,
    catalogFilePath: process.env.CATALOG_FILE_PATH
      ? path.resolve(process.env.CATALOG_FILE_PATH)
      : path.resolve("../../registry/dist/catalog.json"),
    githubToken: process.env.GITHUB_TOKEN,
    githubHubRepo: process.env.GITHUB_HUB_REPO,
    catalogReleaseTag: process.env.CATALOG_RELEASE_TAG ?? "catalog-latest",
    requireAuthForCatalog: process.env.REQUIRE_AUTH === "true",
    bootstrapInviteCode: bootstrapInvite
  });

  server.listen(port, () => {
    console.log(`[DFG Auth Gateway] Listening on http://localhost:${port}`);
    console.log(`[DFG Auth Gateway] Bootstrap admin invite code (first run): ${bootstrapInvite}`);
  });
}
