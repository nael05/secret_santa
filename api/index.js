"use strict";

const crypto = require("node:crypto");
const postgresModule = require("postgres");
const postgres = postgresModule.default || postgresModule;
const {
  adminSessionFromCookie,
  adminSessionMatches,
  adminTokenMatches,
  createAdminSessionToken,
  createAssignments,
  hashToken,
  participantToken,
  randomToken,
  secretMatches,
  tokensMatch,
  validateText,
} = require("../shared");

const UUID_PATTERN = /^[0-9a-f-]{36}$/i;
const ADMIN_SESSION_MAX_AGE_SECONDS = 12 * 60 * 60;
const ADMIN_COOKIE_NAME = "secret_santa_admin";
let sql;
let schemaPromise;
let signingKey;

function getDatabase() {
  if (!process.env.DATABASE_URL) {
    throw new Error("Missing DATABASE_URL environment variable.");
  }
  if (!sql) {
    sql = postgres(process.env.DATABASE_URL, {
      prepare: false,
      ssl: "require",
    });
  }
  return sql;
}

function getSigningKey() {
  if (!process.env.PARTICIPANT_SIGNING_KEY) {
    throw new Error("Missing PARTICIPANT_SIGNING_KEY environment variable.");
  }
  if (!signingKey) {
    signingKey = Buffer.from(process.env.PARTICIPANT_SIGNING_KEY, "base64url");
    if (signingKey.length < 32) {
      throw new Error("PARTICIPANT_SIGNING_KEY must encode at least 32 random bytes.");
    }
  }
  return signingKey;
}

async function ensureSchema() {
  if (!schemaPromise) {
    const database = getDatabase();
    schemaPromise = (async function () {
      await database`
        CREATE TABLE IF NOT EXISTS organizers (
          id uuid PRIMARY KEY,
          admin_token_hash text NOT NULL,
          created_at timestamptz NOT NULL DEFAULT now()
        )
      `;
      await database`
        CREATE TABLE IF NOT EXISTS participants (
          id uuid PRIMARY KEY,
          organizer_id uuid NOT NULL REFERENCES organizers(id) ON DELETE CASCADE,
          name text NOT NULL,
          created_at timestamptz NOT NULL DEFAULT now()
        )
      `;
      await database`
        CREATE UNIQUE INDEX IF NOT EXISTS participants_name_per_organizer
        ON participants (organizer_id, lower(name))
      `;
      await database`
        CREATE TABLE IF NOT EXISTS events (
          id uuid PRIMARY KEY,
          organizer_id uuid NOT NULL REFERENCES organizers(id) ON DELETE CASCADE,
          name text NOT NULL,
          theme text NOT NULL DEFAULT '',
          budget integer,
          event_date date,
          rules jsonb NOT NULL DEFAULT '[]'::jsonb,
          created_at timestamptz NOT NULL DEFAULT now()
        )
      `;
      await database`
        CREATE TABLE IF NOT EXISTS event_assignments (
          organizer_id uuid NOT NULL REFERENCES organizers(id) ON DELETE CASCADE,
          event_id uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
          participant_id uuid NOT NULL REFERENCES participants(id),
          recipient_id uuid NOT NULL REFERENCES participants(id),
          PRIMARY KEY (event_id, participant_id)
        )
      `;
      await database`
        CREATE INDEX IF NOT EXISTS event_assignments_participant
        ON event_assignments (organizer_id, participant_id)
      `;
    })();
  }
  await schemaPromise;
}

function parseRules(rules) {
  if (Array.isArray(rules)) return rules;
  if (typeof rules === "string") {
    try {
      const parsed = JSON.parse(rules);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function sendJson(response, statusCode, value) {
  response.statusCode = statusCode;
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  response.setHeader("X-Content-Type-Options", "nosniff");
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
  return adminSessionMatches(
    getSigningKey(),
    adminSessionFromCookie(request.headers.cookie),
  );
}

async function readJson(request) {
  if (request.body === undefined || request.body === null || request.body === "") return {};
  if (typeof request.body === "string" || Buffer.isBuffer(request.body)) {
    try {
      return JSON.parse(request.body.toString());
    } catch {
      throw Object.assign(new Error("Request body must contain valid JSON."), { statusCode: 400 });
    }
  }
  if (typeof request.body !== "object" || Array.isArray(request.body)) {
    throw Object.assign(new Error("Request body must be a JSON object."), { statusCode: 400 });
  }
  return request.body;
}

function requestPath(request) {
  const url = new URL(request.url, "https://secret-santa.invalid");
  const routedPath = url.searchParams.get("route");
  if (routedPath !== null) {
    return "/api/" + routedPath.replace(/^\/+/, "").replace(/\/+$/, "");
  }
  return url.pathname;
}

function routeParams(pathname, expression) {
  return pathname.match(expression);
}

function participantLink(organizerId, participantId) {
  const token = participantToken(getSigningKey(), organizerId, participantId);
  return "/#participant=" + organizerId + "." + token;
}

async function getOrganizer(organizerId, request) {
  const database = getDatabase();
  const authorization = request.headers.authorization || "";
  const bearer = authorization.match(/^Bearer ([A-Za-z0-9_-]+)$/);
  if (!bearer) return null;

  const organizers = await database`
    SELECT admin_token_hash
    FROM organizers
    WHERE id = ${organizerId}
  `;
  if (!organizers.length || !adminTokenMatches(bearer[1], organizers[0].admin_token_hash)) {
    return null;
  }
  return { id: organizerId };
}

async function organizerResponse(organizerId) {
  const database = getDatabase();
  const [participants, events, assignments] = await Promise.all([
    database`
      SELECT id::text, name
      FROM participants
      WHERE organizer_id = ${organizerId}
      ORDER BY created_at, id
    `,
    database`
      SELECT id::text, name, theme, budget, event_date::text AS date, rules
      FROM events
      WHERE organizer_id = ${organizerId}
      ORDER BY created_at, id
    `,
    database`
      SELECT event_id::text, participant_id::text
      FROM event_assignments
      WHERE organizer_id = ${organizerId}
    `,
  ]);
  const participantIdsByEvent = new Map();
  assignments.forEach(function (assignment) {
    if (!participantIdsByEvent.has(assignment.event_id)) {
      participantIdsByEvent.set(assignment.event_id, []);
    }
    participantIdsByEvent.get(assignment.event_id).push(assignment.participant_id);
  });

  return {
    participants: participants.map(function (participant) {
      return {
        id: participant.id,
        name: participant.name,
        url: participantLink(organizerId, participant.id),
      };
    }),
    events: events.map(function (event) {
      return {
        id: event.id,
        name: event.name,
        theme: event.theme,
        budget: event.budget,
        date: event.date || "",
        rules: parseRules(event.rules),
        participantIds: participantIdsByEvent.get(event.id) || [],
      };
    }),
  };
}

async function findParticipant(organizerId, token) {
  const database = getDatabase();
  const participants = await database`
    SELECT id::text, name
    FROM participants
    WHERE organizer_id = ${organizerId}
  `;
  return participants.find(function (participant) {
    return tokensMatch(token, participantToken(getSigningKey(), organizerId, participant.id));
  }) || null;
}

function validateEventDate(value) {
  const date = validateText(value, "Event date", 10, true);
  if (!date) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw Object.assign(new Error("Event date must use YYYY-MM-DD format."), { statusCode: 400 });
  }
  const parsedDate = new Date(date + "T00:00:00.000Z");
  if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date) {
    throw Object.assign(new Error("Event date is invalid."), { statusCode: 400 });
  }
  return date;
}

async function handleApi(request, response, pathname) {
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
      setAdminCookie(response, createAdminSessionToken(getSigningKey()), ADMIN_SESSION_MAX_AGE_SECONDS);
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

  const database = getDatabase();
  await ensureSchema();

  if (method === "POST" && pathname === "/api/organizers") {
    if (!isAdminAuthenticated(request)) {
      sendError(response, 401, "Connectez-vous pour accéder à l’administration.");
      return;
    }
    const adminToken = randomToken(32);
    const organizerId = crypto.randomUUID();
    await database`
      INSERT INTO organizers (id, admin_token_hash)
      VALUES (${organizerId}, ${hashToken(adminToken)})
    `;
    sendJson(response, 201, { organizerId: organizerId, adminToken: adminToken });
    return;
  }

  const adminMatch = routeParams(pathname, /^\/api\/organizers\/([0-9a-f-]{36})(?:\/(participants|events))?$/i);
  if (adminMatch) {
    if (!isAdminAuthenticated(request)) {
      sendError(response, 401, "Connectez-vous pour accéder à l’administration.");
      return;
    }
    const organizerId = adminMatch[1];
    if (!await getOrganizer(organizerId, request)) {
      sendError(response, 401, "Organizer access is invalid. Create a new organizer session.");
      return;
    }
    const resource = adminMatch[2];

    if (method === "GET" && !resource) {
      sendJson(response, 200, await organizerResponse(organizerId));
      return;
    }

    if (method === "POST" && resource === "participants") {
      const body = await readJson(request);
      const name = validateText(body.name, "Participant name", 60, false);
      const participantId = crypto.randomUUID();
      try {
        await database`
          INSERT INTO participants (id, organizer_id, name)
          VALUES (${participantId}, ${organizerId}, ${name})
        `;
      } catch (error) {
        if (error.code === "23505") {
          sendError(response, 409, "That participant name already exists.");
          return;
        }
        throw error;
      }
      sendJson(response, 201, await organizerResponse(organizerId));
      return;
    }

    if (method === "POST" && resource === "events") {
      const body = await readJson(request);
      const name = validateText(body.name, "Event name", 100, false);
      const theme = validateText(body.theme, "Theme", 100, true);
      const date = validateEventDate(body.date);
      const budget = body.budget === "" || body.budget === undefined ? null : Number(body.budget);
      const rules = body.rules;
      const participantIds = body.participantIds;

      if (budget !== null && (!Number.isInteger(budget) || budget < 0 || budget > 100000)) {
        sendError(response, 400, "Budget must be a whole number between 0 and 100000.");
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
      if (participantIds.some(function (id) { return typeof id !== "string" || !UUID_PATTERN.test(id); })) {
        sendError(response, 400, "One or more selected participants do not exist.");
        return;
      }

      const participantRows = await database`
        SELECT id::text, name
        FROM participants
        WHERE organizer_id = ${organizerId}
      `;
      const selectedParticipants = participantIds.map(function (participantId) {
        return participantRows.find(function (participant) { return participant.id === participantId; });
      });
      if (selectedParticipants.some(function (participant) { return !participant; })) {
        sendError(response, 400, "One or more selected participants do not exist.");
        return;
      }

      const eventId = crypto.randomUUID();
      const assignments = createAssignments(selectedParticipants);
      await database.begin(async function (tx) {
        await tx`
          INSERT INTO events (id, organizer_id, name, theme, budget, event_date, rules)
          VALUES (
            ${eventId},
            ${organizerId},
            ${name},
            ${theme},
            ${budget},
            ${date},
            ${JSON.stringify(rules.map(function (rule) { return rule.trim(); }))}::jsonb
          )
        `;
        for (const assignment of assignments) {
          await tx`
            INSERT INTO event_assignments (organizer_id, event_id, participant_id, recipient_id)
            VALUES (${organizerId}, ${eventId}, ${assignment.giverId}, ${assignment.recipientId})
          `;
        }
      });
      sendJson(response, 201, await organizerResponse(organizerId));
      return;
    }

    sendError(response, 405, "Method not allowed.");
    return;
  }

  const participantMatch = routeParams(pathname, /^\/api\/participants\/([0-9a-f-]{36})\/([A-Za-z0-9_-]+)$/i);
  if (participantMatch && method === "GET") {
    const organizerId = participantMatch[1];
    const participant = await findParticipant(organizerId, participantMatch[2]);
    if (!participant) {
      sendError(response, 404, "This participant link is invalid.");
      return;
    }
    const events = await database`
      SELECT e.id::text, e.name, e.theme, e.budget, e.event_date::text AS date, e.rules
      FROM event_assignments assignment
      JOIN events e ON e.id = assignment.event_id
      WHERE assignment.organizer_id = ${organizerId}
        AND assignment.participant_id = ${participant.id}
      ORDER BY e.created_at, e.id
    `;
    sendJson(response, 200, {
      participant: participant,
      events: events.map(function (event) {
        return {
          id: event.id,
          name: event.name,
          theme: event.theme,
          budget: event.budget,
          date: event.date || "",
          rules: parseRules(event.rules),
        };
      }),
    });
    return;
  }

  const revealMatch = routeParams(
    pathname,
    /^\/api\/participants\/([0-9a-f-]{36})\/([A-Za-z0-9_-]+)\/events\/([0-9a-f-]{36})\/reveal$/i,
  );
  if (revealMatch && method === "POST") {
    const organizerId = revealMatch[1];
    const participant = await findParticipant(organizerId, revealMatch[2]);
    if (!participant) {
      sendError(response, 404, "This participant link is invalid.");
      return;
    }
    const recipients = await database`
      SELECT recipient.name AS recipient_name
      FROM event_assignments assignment
      JOIN participants recipient ON recipient.id = assignment.recipient_id
      WHERE assignment.organizer_id = ${organizerId}
        AND assignment.event_id = ${revealMatch[3]}
        AND assignment.participant_id = ${participant.id}
    `;
    if (!recipients.length) {
      sendError(response, 404, "This event was not found for this participant.");
      return;
    }
    sendJson(response, 200, { recipient: recipients[0].recipient_name });
    return;
  }

  sendError(response, 404, "API endpoint not found.");
}

module.exports = async function handler(request, response) {
  try {
    const pathname = requestPath(request);
    await handleApi(request, response, pathname);
  } catch (error) {
    console.error("Vercel API request failed:", error);
    if (!response.headersSent) {
      const status = error.statusCode || 500;
      const message = status < 500 ? error.message : "The server could not complete the request.";
      sendError(response, status, message);
    }
  }
};
