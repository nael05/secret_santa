"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");
const http = require("node:http");
const {
  adminSessionFromCookie,
  adminSessionMatches,
  adminTokenMatches,
  createAdminSessionToken,
  createAssignments,
  hashToken,
  participantToken: createParticipantToken,
  randomToken,
  secretMatches,
  tokensMatch,
  validateText,
} = require("./shared");

const ROOT = __dirname;
const DATA_DIR = process.env.DATA_DIR || path.resolve(ROOT, "..", "secret-santa-data");
const DATA_FILE = path.join(DATA_DIR, "secret-santa.json");
const KEY_FILE = path.join(DATA_DIR, "server.key");
const PORT = Number(process.env.PORT) || 3000;
const MAX_BODY_BYTES = 64 * 1024;
const ADMIN_SESSION_MAX_AGE_SECONDS = 12 * 60 * 60;
const ADMIN_COOKIE_NAME = "secret_santa_admin";
const MIME_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

let database;
let signingKey;
let writeQueue = Promise.resolve();

function participantToken(organizerId, participantId) {
  return createParticipantToken(signingKey, organizerId, participantId);
}

async function persistDatabase() {
  const write = writeQueue.then(async function () {
    const temporaryFile = DATA_FILE + "." + randomToken(8) + ".tmp";
    await fs.writeFile(temporaryFile, JSON.stringify(database, null, 2), "utf8");
    await fs.rename(temporaryFile, DATA_FILE);
  });
  writeQueue = write.catch(function () {});
  return write;
}

async function readJson(request) {
  let body = "";
  for await (const chunk of request) {
    body += chunk;
    if (Buffer.byteLength(body, "utf8") > MAX_BODY_BYTES) {
      const error = new Error("Request body is too large.");
      error.statusCode = 413;
      throw error;
    }
  }
  if (!body) return {};
  try {
    return JSON.parse(body);
  } catch {
    const error = new Error("Request body must contain valid JSON.");
    error.statusCode = 400;
    throw error;
  }
}

function sendJson(response, statusCode, value) {
  response.writeHead(statusCode, {
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(JSON.stringify(value));
}

function sendError(response, statusCode, message) {
  sendJson(response, statusCode, { error: message });
}

function setAdminCookie(response, value, maxAge) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  response.setHeader(
    "Set-Cookie",
    ADMIN_COOKIE_NAME + "=" + value + "; HttpOnly; SameSite=Strict; Path=/; Max-Age=" + maxAge + secure,
  );
}

function isAdminAuthenticated(request) {
  const token = adminSessionFromCookie(request.headers.cookie);
  return adminSessionMatches(signingKey, token);
}

function findOrganizer(organizerId) {
  return database.organizers.find(function (organizer) {
    return organizer.id === organizerId;
  });
}

function authorizeOrganizer(request, organizerId) {
  const organizer = findOrganizer(organizerId);
  const authorization = request.headers.authorization || "";
  const match = authorization.match(/^Bearer ([A-Za-z0-9_-]+)$/);
  if (!organizer || !match || !adminTokenMatches(match[1], organizer.adminTokenHash)) {
    return null;
  }
  return organizer;
}

function organizerResponse(organizer) {
  return {
    participants: organizer.participants.map(function (participant) {
      return {
        id: participant.id,
        name: participant.name,
        url: "/#participant=" + organizer.id + "." + participantToken(organizer.id, participant.id),
      };
    }),
    events: organizer.events.map(function (event) {
      return {
        id: event.id,
        name: event.name,
        theme: event.theme,
        budget: event.budget,
        date: event.date,
        rules: event.rules,
        participantIds: event.participantIds,
      };
    }),
  };
}

function getPublicParticipant(organizerId, token) {
  const organizer = findOrganizer(organizerId);
  if (!organizer) return null;

  const participant = organizer.participants.find(function (entry) {
    return tokensMatch(token, participantToken(organizer.id, entry.id));
  });
  if (!participant) return null;

  const events = organizer.events
    .filter(function (event) {
      return event.participantIds.includes(participant.id);
    })
    .map(function (event) {
      return {
        id: event.id,
        name: event.name,
        theme: event.theme,
        budget: event.budget,
        date: event.date,
        rules: event.rules,
      };
    });

  return { participant: { id: participant.id, name: participant.name }, events: events };
}

async function handleApi(request, response, url) {
  const pathname = url.pathname;
  const method = request.method;

  if (pathname.startsWith("/api/admin/")) {
    if (method === "POST" && pathname === "/api/admin/login") {
      const body = await readJson(request);
      if (!process.env.ADMIN_PASSWORD) throw new Error("Missing ADMIN_PASSWORD environment variable.");
      const password = body && typeof body === "object" ? body.password : undefined;
      if (!secretMatches(password, process.env.ADMIN_PASSWORD)) {
        sendError(response, 401, "Le mot de passe administrateur est incorrect.");
        return;
      }
      setAdminCookie(response, createAdminSessionToken(signingKey), ADMIN_SESSION_MAX_AGE_SECONDS);
      sendJson(response, 200, { authenticated: true });
      return;
    }

    if (method === "GET" && pathname === "/api/admin/session") {
      sendJson(response, 200, { authenticated: isAdminAuthenticated(request) });
      return;
    }

    if (method === "POST" && pathname === "/api/admin/logout") {
      setAdminCookie(response, "", 0);
      sendJson(response, 200, { authenticated: false });
      return;
    }

    sendError(response, 404, "API endpoint not found.");
    return;
  }

  if (method === "POST" && pathname === "/api/organizers") {
    if (!isAdminAuthenticated(request)) {
      sendError(response, 401, "Connectez-vous pour accéder à l’administration.");
      return;
    }
    const adminToken = randomToken(32);
    const organizer = {
      id: crypto.randomUUID(),
      adminTokenHash: hashToken(adminToken),
      participants: [],
      events: [],
    };
    database.organizers.push(organizer);
    await persistDatabase();
    sendJson(response, 201, { organizerId: organizer.id, adminToken: adminToken });
    return;
  }

  const adminMatch = pathname.match(/^\/api\/organizers\/([0-9a-f-]{36})(?:\/(participants|events))?$/i);
  if (adminMatch) {
    if (!isAdminAuthenticated(request)) {
      sendError(response, 401, "Connectez-vous pour accéder à l’administration.");
      return;
    }
    const organizer = authorizeOrganizer(request, adminMatch[1]);
    if (!organizer) {
      sendError(response, 401, "Organizer access is invalid. Create a new organizer session.");
      return;
    }
    const resource = adminMatch[2];

    if (method === "GET" && !resource) {
      sendJson(response, 200, organizerResponse(organizer));
      return;
    }

    if (method === "POST" && resource === "participants") {
      const body = await readJson(request);
      const name = validateText(body.name, "Participant name", 60, false);
      if (organizer.participants.some(function (participant) {
        return participant.name.toLocaleLowerCase("fr") === name.toLocaleLowerCase("fr");
      })) {
        sendError(response, 409, "That participant name already exists.");
        return;
      }
      organizer.participants.push({ id: crypto.randomUUID(), name: name });
      await persistDatabase();
      sendJson(response, 201, organizerResponse(organizer));
      return;
    }

    if (method === "POST" && resource === "events") {
      const body = await readJson(request);
      const name = validateText(body.name, "Event name", 100, false);
      const theme = validateText(body.theme, "Theme", 100, true);
      const date = validateText(body.date, "Event date", 10, true);
      const budget = body.budget === "" || body.budget === undefined ? null : Number(body.budget);
      const rules = body.rules;
      const participantIds = body.participantIds;

      if (budget !== null && (!Number.isInteger(budget) || budget < 0 || budget > 100000)) {
        sendError(response, 400, "Budget must be a whole number between 0 and 100000.");
        return;
      }
      if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        sendError(response, 400, "Event date must use YYYY-MM-DD format.");
        return;
      }
      if (
        !Array.isArray(rules) ||
        rules.length > 50 ||
        rules.some(function (rule) { return typeof rule !== "string" || !rule.trim() || rule.length > 160; })
      ) {
        sendError(response, 400, "Custom rules are invalid.");
        return;
      }
      if (!Array.isArray(participantIds) || participantIds.length < 2 || new Set(participantIds).size !== participantIds.length) {
        sendError(response, 400, "Select at least two different participants.");
        return;
      }
      const selectedParticipants = participantIds.map(function (participantId) {
        return organizer.participants.find(function (participant) { return participant.id === participantId; });
      });
      if (selectedParticipants.some(function (participant) { return !participant; })) {
        sendError(response, 400, "One or more selected participants do not exist.");
        return;
      }
      const assignments = createAssignments(selectedParticipants);
      organizer.events.push({
        id: crypto.randomUUID(),
        name: name,
        theme: theme,
        budget: budget,
        date: date,
        rules: rules.map(function (rule) { return rule.trim(); }),
        participantIds: participantIds,
        assignments: assignments,
      });
      await persistDatabase();
      sendJson(response, 201, organizerResponse(organizer));
      return;
    }

    sendError(response, 405, "Method not allowed.");
    return;
  }

  const participantMatch = pathname.match(/^\/api\/participants\/([0-9a-f-]{36})\/([A-Za-z0-9_-]+)$/i);
  if (participantMatch && method === "GET") {
    const result = getPublicParticipant(participantMatch[1], participantMatch[2]);
    if (!result) {
      sendError(response, 404, "This participant link is invalid.");
      return;
    }
    sendJson(response, 200, result);
    return;
  }

  const revealMatch = pathname.match(/^\/api\/participants\/([0-9a-f-]{36})\/([A-Za-z0-9_-]+)\/events\/([0-9a-f-]{36})\/reveal$/i);
  if (revealMatch && method === "POST") {
    const organizer = findOrganizer(revealMatch[1]);
    const token = revealMatch[2];
    const participant = organizer && organizer.participants.find(function (entry) {
      return tokensMatch(token, participantToken(organizer.id, entry.id));
    });
    if (!organizer || !participant) {
      sendError(response, 404, "This participant link is invalid.");
      return;
    }
    const event = organizer.events.find(function (entry) {
      return entry.id === revealMatch[3] && entry.participantIds.includes(participant.id);
    });
    if (!event) {
      sendError(response, 404, "This event was not found for this participant.");
      return;
    }
    const assignment = event.assignments.find(function (entry) {
      return entry.giverId === participant.id;
    });
    const recipient = assignment && organizer.participants.find(function (entry) {
      return entry.id === assignment.recipientId;
    });
    if (!recipient) {
      sendError(response, 500, "This event assignment is unavailable.");
      return;
    }
    sendJson(response, 200, { recipient: recipient.name });
    return;
  }

  sendError(response, 404, "API endpoint not found.");
}

async function serveStatic(response, pathname) {
  let requestedPath = pathname === "/" ? "/index.html" : decodeURIComponent(pathname);
  const resolvedPath = path.resolve(ROOT, "." + requestedPath);
  if (!resolvedPath.startsWith(ROOT + path.sep)) {
    sendError(response, 403, "Forbidden.");
    return;
  }
  const resolvedDataDir = path.resolve(DATA_DIR) + path.sep;
  if (resolvedPath.startsWith(resolvedDataDir)) {
    sendError(response, 404, "File not found.");
    return;
  }

  let contents;
  try {
    contents = await fs.readFile(resolvedPath);
  } catch {
    sendError(response, 404, "File not found.");
    return;
  }

  const extension = path.extname(resolvedPath);
  response.writeHead(200, {
    "Cache-Control": extension === ".html" ? "no-cache" : "public, max-age=3600",
    "Content-Type": MIME_TYPES[extension] || "application/octet-stream",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(contents);
}

async function handleRequest(request, response) {
  const url = new URL(request.url, "http://" + (request.headers.host || "localhost"));
  try {
    if (url.pathname.startsWith("/api/")) {
      await handleApi(request, response, url);
    } else if (request.method === "GET" || request.method === "HEAD") {
      await serveStatic(response, url.pathname);
    } else {
      sendError(response, 405, "Method not allowed.");
    }
  } catch (error) {
    console.error("Request failed:", error);
    if (!response.headersSent) {
      sendError(response, error.statusCode || 500, error.statusCode ? error.message : "The request could not be completed.");
    }
  }
}

async function start() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    database = JSON.parse(await fs.readFile(DATA_FILE, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    database = { organizers: [] };
    await fs.writeFile(DATA_FILE, JSON.stringify(database, null, 2), "utf8");
  }

  try {
    signingKey = await fs.readFile(KEY_FILE);
    if (signingKey.length !== 32) throw new Error("The participant link signing key has an invalid length.");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    signingKey = crypto.randomBytes(32);
    await fs.writeFile(KEY_FILE, signingKey, { flag: "wx" });
  }

  http.createServer(handleRequest).listen(PORT, "0.0.0.0", function () {
    console.log("Secret Santa server listening on port " + PORT);
  });
}

start().catch(function (error) {
  console.error("Could not start Secret Santa server:", error);
  process.exitCode = 1;
});
