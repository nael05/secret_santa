"use strict";

const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs/promises");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { after, test } = require("node:test");
const { adminSessionMatches, createAdminSessionToken } = require("./shared");

let server;
let dataDirectory;

test("admin sessions are signed and expire after twelve hours", function () {
  const signingKey = Buffer.alloc(32, 7);
  const issuedAt = Date.now();
  const token = createAdminSessionToken(signingKey, issuedAt);

  assert.equal(adminSessionMatches(signingKey, token, issuedAt + 12 * 60 * 60 * 1000), true);
  assert.equal(adminSessionMatches(signingKey, token + "x", issuedAt), false);
  assert.equal(adminSessionMatches(signingKey, token, issuedAt + 12 * 60 * 60 * 1000 + 1), false);
});

after(async function () {
  if (server && server.exitCode === null) {
    server.kill();
    await new Promise(function (resolve) { server.once("exit", resolve); });
  }
  if (dataDirectory) await fs.rm(dataDirectory, { recursive: true, force: true });
});

async function getAvailablePort() {
  const listener = net.createServer();
  await new Promise(function (resolve, reject) {
    listener.once("error", reject);
    listener.listen(0, "127.0.0.1", resolve);
  });
  const port = listener.address().port;
  await new Promise(function (resolve, reject) {
    listener.close(function (error) { if (error) reject(error); else resolve(); });
  });
  return port;
}

async function requestJson(baseUrl, route, options) {
  const response = await fetch(baseUrl + route, options);
  const body = await response.json();
  return { status: response.status, body: body, setCookie: response.headers.get("set-cookie") };
}

test("organizer links remain stable and show all current and future event draws", async function () {
  dataDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "secret-santa-test-"));
  const port = await getAvailablePort();
  const baseUrl = "http://127.0.0.1:" + port;
  server = spawn(process.execPath, [path.join(__dirname, "server.js")], {
    env: Object.assign({}, process.env, {
      ADMIN_PASSWORD: "na123",
      DATA_DIR: dataDirectory,
      PORT: String(port),
    }),
    stdio: ["ignore", "pipe", "pipe"],
  });
  let serverOutput = "";
  server.stdout.on("data", function (chunk) { serverOutput += chunk.toString(); });
  server.stderr.on("data", function (chunk) { serverOutput += chunk.toString(); });

  let ready = false;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (server.exitCode !== null) throw new Error("Server exited before starting: " + serverOutput);
    try {
      const response = await fetch(baseUrl + "/");
      if (response.ok) {
        ready = true;
        break;
      }
    } catch {
      await new Promise(function (resolve) { setTimeout(resolve, 50); });
    }
  }
  assert.equal(ready, true, "server should start");

  const unauthenticatedOrganizer = await requestJson(baseUrl, "/api/organizers", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  assert.equal(unauthenticatedOrganizer.status, 401);

  const invalidLogin = await requestJson(baseUrl, "/api/admin/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password: "incorrect" }),
  });
  assert.equal(invalidLogin.status, 401);

  const login = await requestJson(baseUrl, "/api/admin/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password: "na123" }),
  });
  assert.equal(login.status, 200);
  assert.match(login.setCookie, /secret_santa_admin=.*HttpOnly.*SameSite=Strict/);
  const adminCookie = login.setCookie.split(";")[0];
  const session = await requestJson(baseUrl, "/api/admin/session", {
    headers: { Cookie: adminCookie },
  });
  assert.deepEqual(session.body, { authenticated: true });

  const created = await requestJson(baseUrl, "/api/organizers", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: adminCookie },
    body: "{}",
  });
  assert.equal(created.status, 201);
  const organizerId = created.body.organizerId;
  const headers = {
    Authorization: "Bearer " + created.body.adminToken,
    Cookie: adminCookie,
    "Content-Type": "application/json",
  };
  const organizerPath = "/api/organizers/" + organizerId;
  const participantIds = {};

  for (const name of ["Alice", "Benoît", "Chloé"]) {
    const response = await requestJson(baseUrl, organizerPath + "/participants", {
      method: "POST",
      headers: headers,
      body: JSON.stringify({ name: name }),
    });
    assert.equal(response.status, 201);
    participantIds[name] = response.body.participants.find(function (participant) {
      return participant.name === name;
    }).id;
  }

  const eventInputs = [
    { name: "Family Christmas", participantIds: Object.values(participantIds), theme: "Handmade", budget: 25, date: "", rules: ["Wrap it sustainably"] },
    { name: "Office Exchange", participantIds: [participantIds.Alice, participantIds["Benoît"]], theme: "Books", budget: 15, date: "", rules: [] },
  ];
  const linksBefore = new Map();
  let latestOrganizer;

  for (const event of eventInputs) {
    const response = await requestJson(baseUrl, organizerPath + "/events", {
      method: "POST",
      headers: headers,
      body: JSON.stringify(event),
    });
    assert.equal(response.status, 201);
    latestOrganizer = response.body;
    for (const participant of latestOrganizer.participants) {
      if (linksBefore.has(participant.id)) assert.equal(participant.url, linksBefore.get(participant.id));
      linksBefore.set(participant.id, participant.url);
    }
  }

  const alice = latestOrganizer.participants.find(function (participant) { return participant.name === "Alice"; });
  assert.equal(JSON.stringify(latestOrganizer).includes("assignments"), false);
  assert.equal(JSON.stringify(latestOrganizer).includes("recipientId"), false);
  const [organizerIdFromLink, aliceToken] = alice.url.split("#participant=")[1].split(".");
  assert.equal(organizerIdFromLink, organizerId);
  const participantPath = "/api/participants/" + organizerId + "/" + aliceToken;
  const participantResponse = await requestJson(baseUrl, participantPath);
  assert.equal(participantResponse.status, 200);
  assert.deepEqual(participantResponse.body.events.map(function (event) { return event.name; }), [
    "Family Christmas",
    "Office Exchange",
  ]);
  assert.equal(JSON.stringify(participantResponse.body).includes("recipient"), false);
  assert.equal(JSON.stringify(participantResponse.body).includes("assignments"), false);

  for (const event of latestOrganizer.events) {
    const recipients = new Set();
    for (const giverId of event.participantIds) {
      const giver = latestOrganizer.participants.find(function (participant) { return participant.id === giverId; });
      const giverToken = giver.url.split("#participant=")[1].split(".")[1];
      const reveal = await requestJson(
        baseUrl,
        "/api/participants/" + organizerId + "/" + giverToken + "/events/" + event.id + "/reveal",
        { method: "POST" },
      );
      assert.equal(reveal.status, 200);
      assert.notEqual(reveal.body.recipient, giver.name, "a participant must not draw themselves");
      recipients.add(reveal.body.recipient);
    }
    assert.equal(recipients.size, event.participantIds.length, "each event must assign every recipient once");
  }

  const chloe = latestOrganizer.participants.find(function (participant) { return participant.name === "Chloé"; });
  const chloeToken = chloe.url.split("#participant=")[1].split(".")[1];
  const excludedParticipant = await requestJson(
    baseUrl,
    "/api/participants/" + organizerId + "/" + chloeToken +
      "/events/" + latestOrganizer.events[1].id + "/reveal",
    { method: "POST" },
  );
  assert.equal(excludedParticipant.status, 404);

  const unauthorized = await requestJson(baseUrl, organizerPath, {
    headers: { Authorization: "Bearer invalid-token" },
  });
  assert.equal(unauthorized.status, 401);

  const publicParticipantAccess = await requestJson(baseUrl, participantPath);
  assert.equal(publicParticipantAccess.status, 200);

  await requestJson(baseUrl, "/api/admin/logout", {
    method: "POST",
    headers: { Cookie: adminCookie },
  });
  const lockedOrganizer = await requestJson(baseUrl, organizerPath, {
    headers: { Authorization: headers.Authorization },
  });
  assert.equal(lockedOrganizer.status, 401);

  const storedFiles = await fs.readdir(dataDirectory);
  assert.ok(storedFiles.includes("server.key"));
  assert.ok(storedFiles.includes("secret-santa.json"));
});
