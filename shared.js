"use strict";

const crypto = require("node:crypto");

const ADMIN_SESSION_MAX_AGE_MS = 12 * 60 * 60 * 1000;

function randomToken(bytes) {
  return crypto.randomBytes(bytes).toString("base64url");
}

function secretMatches(candidate, expected) {
  if (typeof candidate !== "string" || typeof expected !== "string") return false;
  const candidateBytes = Buffer.from(candidate, "utf8");
  const expectedBytes = Buffer.from(expected, "utf8");
  return candidateBytes.length === expectedBytes.length &&
    crypto.timingSafeEqual(candidateBytes, expectedBytes);
}

function createAdminSessionToken(signingKey, now) {
  const timestamp = String(now === undefined ? Date.now() : now);
  const payload = timestamp + "." + randomToken(16);
  const signature = crypto.createHmac("sha256", signingKey).update(payload).digest("base64url");
  return payload + "." + signature;
}

function adminSessionMatches(signingKey, token, now) {
  if (typeof token !== "string") return false;
  const match = token.match(/^(\d{13})\.([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{43})$/);
  if (!match) return false;

  const issuedAt = Number(match[1]);
  const currentTime = now === undefined ? Date.now() : now;
  if (issuedAt > currentTime || currentTime - issuedAt > ADMIN_SESSION_MAX_AGE_MS) return false;

  const payload = match[1] + "." + match[2];
  const expectedSignature = Buffer.from(
    crypto.createHmac("sha256", signingKey).update(payload).digest("base64url"),
  );
  const actualSignature = Buffer.from(match[3]);
  return crypto.timingSafeEqual(actualSignature, expectedSignature);
}

function adminSessionFromCookie(cookieHeader) {
  if (typeof cookieHeader !== "string") return null;
  const cookie = cookieHeader.split(";").map(function (part) { return part.trim(); })
    .find(function (part) { return part.startsWith("secret_santa_admin="); });
  return cookie ? cookie.slice("secret_santa_admin=".length) : null;
}

function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function participantToken(signingKey, organizerId, participantId) {
  return crypto.createHmac("sha256", signingKey)
    .update(organizerId + ":" + participantId)
    .digest("base64url");
}

function tokensMatch(left, right) {
  const leftHash = Buffer.from(hashToken(left), "hex");
  const rightHash = Buffer.from(hashToken(right), "hex");
  return crypto.timingSafeEqual(leftHash, rightHash);
}

function adminTokenMatches(token, storedHash) {
  const actualHash = Buffer.from(hashToken(token), "hex");
  const expectedHash = Buffer.from(storedHash, "hex");
  return expectedHash.length === actualHash.length && crypto.timingSafeEqual(actualHash, expectedHash);
}

function createAssignments(participants) {
  for (let attempt = 0; attempt < 10000; attempt += 1) {
    const recipients = participants.slice();
    for (let index = recipients.length - 1; index > 0; index -= 1) {
      const otherIndex = crypto.randomInt(index + 1);
      [recipients[index], recipients[otherIndex]] = [recipients[otherIndex], recipients[index]];
    }
    if (participants.every(function (giver, index) {
      return giver.id !== recipients[index].id;
    })) {
      return participants.map(function (giver, index) {
        return { giverId: giver.id, recipientId: recipients[index].id };
      });
    }
  }
  throw new Error("Could not generate a valid draw.");
}

function validateText(value, label, maxLength, optional) {
  if (optional && (value === undefined || value === null || value === "")) return "";
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) {
    throw Object.assign(new Error(label + " is invalid."), { statusCode: 400 });
  }
  return value.trim();
}

module.exports = {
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
};
