import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { createGatewayServer } from "./server.js";

test("invite-only registration, login, admin invite generation, and private catalog filtering", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dfg-gw-test-"));
  const catalogPath = path.join(tmp, "catalog.json");
  fs.writeFileSync(
    catalogPath,
    JSON.stringify({
      schemaVersion: 1,
      generatedAt: new Date().toISOString(),
      hubName: "Test Hub",
      github: {
        owner: "dfg",
        repo: "hub",
        catalogReleaseTag: "catalog-latest",
        catalogAssetName: "catalog.json",
        updaterAssetName: "latest.json"
      },
      auth: {
        defaultMode: "invite-gateway",
        supportedModes: ["invite-gateway"],
        gatewayUrl: "",
        githubOAuthClientId: ""
      },
      manager: { latestStable: null, latestBeta: null },
      apps: [
        { id: "pub-app", privateAccess: false, releases: [] },
        { id: "priv-app", privateAccess: true, releases: [] }
      ]
    })
  );

  const server = createGatewayServer({
    port: 0,
    jwtSecret: "unit-test-secret",
    storePath: path.join(tmp, "store.json"),
    catalogFilePath: catalogPath,
    requireAuthForCatalog: false,
    bootstrapInviteCode: "DFG-INIT-ADMIN"
  });

  await new Promise<void>((resolve) => server.listen(0, resolve));
  const { port } = server.address() as AddressInfo;
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1. Unauthenticated catalog hides private apps
    const anonCat = await (await fetch(`${base}/catalog.json`)).json();
    assert.equal(anonCat.apps.length, 1);
    assert.equal(anonCat.apps[0].id, "pub-app");

    // 2. Register admin using bootstrap invite code
    const regRes = await fetch(`${base}/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: "justin",
        email: "justin@dfgaming.gg",
        password: "supersecretpassword",
        inviteCode: "DFG-INIT-ADMIN"
      })
    });
    assert.equal(regRes.status, 201);
    const regData = (await regRes.json()) as { token: string; user: { role: string } };
    assert.equal(regData.user.role, "admin");

    // 3. Authenticated catalog includes private apps
    const authCat = await (
      await fetch(`${base}/catalog.json`, {
        headers: { Authorization: `Bearer ${regData.token}` }
      })
    ).json();
    assert.equal(authCat.apps.length, 2);

    // 4. Admin creates member invite code
    const invRes = await fetch(`${base}/admin/invites`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${regData.token}`
      },
      body: JSON.stringify({ role: "member", maxUses: 2 })
    });
    assert.equal(invRes.status, 201);
    const invData = (await invRes.json()) as { invite: { code: string } };
    assert.ok(invData.invite.code.startsWith("DFG-"));

    // 5. Reject bogus invite code
    const badReg = await fetch(`${base}/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: "intruder",
        email: "bad@example.com",
        password: "password123",
        inviteCode: "WRONG"
      })
    });
    assert.equal(badReg.status, 400);
  } finally {
    server.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
