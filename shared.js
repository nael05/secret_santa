"use strict";

const crypto = require("node:crypto");

function randomToken(bytes) {
  return crypto.randomBytes(bytes).toString("base64url");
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
  adminTokenMatches,
  createAssignments,
  hashToken,
  participantToken,
  randomToken,
  tokensMatch,
  validateText,
};
