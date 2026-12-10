"use strict";

const STORAGE_KEY = "secret-santa-draw-v1";
const elements = {
  notice: document.querySelector("#notice"),
  organizerView: document.querySelector("#organizer-view"),
  linksView: document.querySelector("#links-view"),
  revealView: document.querySelector("#reveal-view"),
  participantForm: document.querySelector("#participant-form"),
  participantName: document.querySelector("#participant-name"),
  participantList: document.querySelector("#participant-list"),
  participantEmpty: document.querySelector("#participant-empty"),
  participantCount: document.querySelector("#participant-count"),
  theme: document.querySelector("#theme"),
  budget: document.querySelector("#budget"),
  eventDate: document.querySelector("#event-date"),
  ruleForm: document.querySelector("#rule-form"),
  ruleInput: document.querySelector("#rule-input"),
  ruleList: document.querySelector("#rule-list"),
  drawButton: document.querySelector("#draw-button"),
  linksList: document.querySelector("#links-list"),
  linksSubtitle: document.querySelector("#links-subtitle"),
  copyAllButton: document.querySelector("#copy-all-button"),
  newDrawButton: document.querySelector("#new-draw-button"),
  revealIntro: document.querySelector("#reveal-intro"),
  revealButton: document.querySelector("#reveal-button"),
  revealResult: document.querySelector("#reveal-result"),
  recipientName: document.querySelector("#recipient-name"),
  revealRules: document.querySelector("#reveal-rules"),
};

const state = {
  participants: [],
  rules: [],
  links: [],
};

function showNotice(message, kind) {
  elements.notice.textContent = message;
  elements.notice.dataset.kind = kind || "error";
  elements.notice.hidden = false;
}

function hideNotice() {
  elements.notice.hidden = true;
  elements.notice.textContent = "";
  delete elements.notice.dataset.kind;
}

function renderParticipants() {
  elements.participantList.replaceChildren();
  state.participants.forEach(function (name, index) {
    const item = document.createElement("li");
    const chip = document.createElement("div");
    const label = document.createElement("span");
    const removeButton = document.createElement("button");

    chip.className = "participant-chip";
    label.textContent = name;
    removeButton.className = "remove-button";
    removeButton.type = "button";
    removeButton.setAttribute("aria-label", "Retirer " + name);
    removeButton.textContent = "×";
    removeButton.addEventListener("click", function () {
      state.participants.splice(index, 1);
      renderParticipants();
    });

    chip.append(label, removeButton);
    item.append(chip);
    elements.participantList.append(item);
  });

  const count = state.participants.length;
  elements.participantCount.textContent = count + (count > 1 ? " personnes" : " personne");
  elements.participantEmpty.hidden = count > 0;
  elements.drawButton.disabled = count < 2;
}

function renderRules() {
  elements.ruleList.replaceChildren();
  state.rules.forEach(function (rule, index) {
    const item = document.createElement("li");
    const label = document.createElement("span");
    const removeButton = document.createElement("button");

    item.className = "rule-item";
    label.textContent = rule;
    removeButton.className = "remove-button";
    removeButton.type = "button";
    removeButton.setAttribute("aria-label", "Retirer la règle " + rule);
    removeButton.textContent = "×";
    removeButton.addEventListener("click", function () {
      state.rules.splice(index, 1);
      renderRules();
    });

    item.append(label, removeButton);
    elements.ruleList.append(item);
  });
}

function secureRandomInteger(maxExclusive) {
  if (!Number.isSafeInteger(maxExclusive) || maxExclusive < 1) {
    throw new Error("Impossible de générer le tirage.");
  }

  const range = 0x100000000;
  const limit = range - (range % maxExclusive);
  const value = new Uint32Array(1);
  do {
    crypto.getRandomValues(value);
  } while (value[0] >= limit);
  return value[0] % maxExclusive;
}

function makeAssignments(participants) {
  for (let attempt = 0; attempt < 10000; attempt += 1) {
    const recipients = participants.slice();
    for (let index = recipients.length - 1; index > 0; index -= 1) {
      const otherIndex = secureRandomInteger(index + 1);
      const current = recipients[index];
      recipients[index] = recipients[otherIndex];
      recipients[otherIndex] = current;
    }

    if (participants.every(function (giver, index) {
      return giver !== recipients[index];
    })) {
      return participants.map(function (giver, index) {
        return { giver: giver, recipient: recipients[index] };
      });
    }
  }
  throw new Error("Le tirage n’a pas pu être généré. Réessayez.");
}

function encodeBase64Url(bytes) {
  let binary = "";
  bytes.forEach(function (byte) {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function decodeBase64Url(value) {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new Error("Ce lien secret n’est pas valide.");
  }
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
  return Uint8Array.from(binary, function (character) {
    return character.charCodeAt(0);
  });
}

async function createSecretLink(assignment, rules) {
  const keyBytes = crypto.getRandomValues(new Uint8Array(32));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "AES-GCM" }, false, ["encrypt"]);
  const payload = {
    version: 1,
    giver: assignment.giver,
    recipient: assignment.recipient,
    rules: rules,
    createdAt: new Date().toISOString(),
  };
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv: iv }, key, plaintext);
  const secret = [
    encodeBase64Url(iv),
    encodeBase64Url(new Uint8Array(ciphertext)),
    encodeBase64Url(keyBytes),
  ].join(".");
  return window.location.href.split("#")[0] + "#secret=" + secret;
}

function getRulesForDraw() {
  const rules = state.rules.slice();
  const theme = elements.theme.value.trim();
  const budget = elements.budget.value.trim();
  const eventDate = elements.eventDate.value;

  if (theme) rules.unshift({ label: "Thème", value: theme });
  if (budget) rules.unshift({ label: "Budget", value: budget + " € maximum" });
  if (eventDate) {
    const date = new Date(eventDate + "T12:00:00");
    rules.unshift({
      label: "Date de l’échange",
      value: new Intl.DateTimeFormat("fr-FR", { dateStyle: "long" }).format(date),
    });
  }

  return rules;
}

async function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return;
  }

  const field = document.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
  field.style.position = "fixed";
  field.style.opacity = "0";
  document.body.append(field);
  field.select();
  const copied = document.execCommand("copy");
  field.remove();
  if (!copied) throw new Error("La copie automatique a échoué. Sélectionnez le lien pour le copier.");
}

function renderLinks() {
  elements.linksList.replaceChildren();
  state.links.forEach(function (entry) {
    const item = document.createElement("li");
    const name = document.createElement("span");
    const link = document.createElement("span");
    const copyButton = document.createElement("button");

    item.className = "link-row";
    name.className = "link-recipient";
    name.textContent = entry.giver;
    link.className = "link-url";
    link.textContent = entry.url;
    link.title = entry.url;
    copyButton.className = "button button-light copy-link-button";
    copyButton.type = "button";
    copyButton.textContent = "Copier";
    copyButton.addEventListener("click", async function () {
      try {
        await copyText(entry.url);
        copyButton.textContent = "Copié !";
        window.setTimeout(function () {
          copyButton.textContent = "Copier";
        }, 1600);
      } catch (error) {
        showNotice(error.message);
      }
    });

    item.append(name, link, copyButton);
    elements.linksList.append(item);
  });
  elements.linksSubtitle.textContent = state.links.length + " liens personnels à partager en privé.";
}

function loadSavedLinks() {
  const saved = window.localStorage.getItem(STORAGE_KEY);
  if (!saved) return false;

  const parsed = JSON.parse(saved);
  if (!Array.isArray(parsed) || parsed.some(function (entry) {
    return !entry || typeof entry.giver !== "string" || typeof entry.url !== "string";
  })) {
    throw new Error("Les liens enregistrés ne sont pas valides. Créez un nouveau tirage.");
  }
  state.links = parsed;
  return state.links.length > 0;
}

async function handleDraw() {
  hideNotice();
  if (state.participants.length < 2) {
    showNotice("Ajoutez au moins 2 personnes avant de lancer le tirage.");
    return;
  }
  if (new Set(state.participants.map(function (name) { return name.toLocaleLowerCase("fr"); })).size !== state.participants.length) {
    showNotice("Chaque participant doit avoir un nom différent.");
    return;
  }
  if (elements.budget.value && (
    !Number.isFinite(Number(elements.budget.value)) ||
    Number(elements.budget.value) < 0 ||
    Number(elements.budget.value) > 100000 ||
    !Number.isInteger(Number(elements.budget.value))
  )) {
    showNotice("Le budget doit être un nombre entier compris entre 0 et 100 000 €.");
    elements.budget.focus();
    return;
  }
  if (!window.isSecureContext || !crypto.subtle) {
    showNotice("Le chiffrement des liens nécessite une connexion HTTPS (ou un serveur local). Ouvrez le site sur son adresse sécurisée pour continuer.");
    return;
  }

  elements.drawButton.disabled = true;
  elements.drawButton.textContent = "Préparation du tirage…";
  try {
    const rules = getRulesForDraw();
    const assignments = makeAssignments(state.participants);
    const links = await Promise.all(assignments.map(async function (assignment) {
      return {
        giver: assignment.giver,
        url: await createSecretLink(assignment, rules),
      };
    }));

    state.links = links;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(links));
    } catch (storageError) {
      showNotice("Le tirage est prêt, mais le navigateur n’a pas pu mémoriser les liens. Copiez-les maintenant pour ne pas les perdre.", "error");
    }

    renderLinks();
    elements.organizerView.hidden = true;
    elements.linksView.hidden = false;
    window.scrollTo({ top: 0, behavior: "smooth" });
  } catch (error) {
    showNotice("Le tirage n’a pas pu être préparé : " + error.message);
    elements.drawButton.disabled = state.participants.length < 2;
    elements.drawButton.innerHTML = 'Faire le tirage <span aria-hidden="true">↗</span>';
  }
}

async function handleSecretLink() {
  const secret = window.location.hash.slice("#secret=".length);
  const parts = secret.split(".");
  if (parts.length !== 3) throw new Error("Ce lien secret n’est pas valide.");

  const iv = decodeBase64Url(parts[0]);
  const ciphertext = decodeBase64Url(parts[1]);
  const keyBytes = decodeBase64Url(parts[2]);
  if (iv.length !== 12 || keyBytes.length !== 32) throw new Error("Ce lien secret n’est pas valide.");

  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "AES-GCM" }, false, ["decrypt"]);
  const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: iv }, key, ciphertext);
  const payload = JSON.parse(new TextDecoder().decode(plaintext));
  if (
    payload.version !== 1 ||
    typeof payload.giver !== "string" ||
    typeof payload.recipient !== "string" ||
    !Array.isArray(payload.rules)
  ) {
    throw new Error("Ce lien ne contient pas un tirage valide.");
  }

  elements.organizerView.hidden = true;
  elements.linksView.hidden = true;
  elements.revealView.hidden = false;
  elements.revealIntro.textContent = "Bonjour " + payload.giver + " ! Voici les règles de votre échange. Ton destinataire reste caché jusqu’à ce que tu sois prêt·e.";

  elements.revealButton.addEventListener("click", function () {
    elements.recipientName.textContent = payload.recipient;
    elements.revealRules.replaceChildren();
    payload.rules.forEach(function (rule) {
      const line = document.createElement("div");
      line.className = "reveal-rule";
      if (typeof rule === "string") {
        line.textContent = "• " + rule;
      } else if (rule && typeof rule.label === "string" && typeof rule.value === "string") {
        const label = document.createElement("strong");
        label.textContent = rule.label + " : ";
        line.append(label, document.createTextNode(rule.value));
      }
      elements.revealRules.append(line);
    });
    elements.revealResult.hidden = false;
    elements.revealButton.hidden = true;
  }, { once: true });
}

elements.participantForm.addEventListener("submit", function (event) {
  event.preventDefault();
  hideNotice();
  const name = elements.participantName.value.trim();
  if (!name) return;
  const duplicate = state.participants.some(function (participant) {
    return participant.toLocaleLowerCase("fr") === name.toLocaleLowerCase("fr");
  });
  if (duplicate) {
    showNotice("Ce nom est déjà dans la liste. Choisissez un nom différent.");
    elements.participantName.focus();
    return;
  }
  state.participants.push(name);
  elements.participantName.value = "";
  renderParticipants();
  elements.participantName.focus();
});

elements.ruleForm.addEventListener("submit", function (event) {
  event.preventDefault();
  const rule = elements.ruleInput.value.trim();
  if (!rule) return;
  state.rules.push(rule);
  elements.ruleInput.value = "";
  renderRules();
});

elements.drawButton.addEventListener("click", handleDraw);

elements.copyAllButton.addEventListener("click", async function () {
  try {
    await copyText(state.links.map(function (entry) {
      return entry.giver + " : " + entry.url;
    }).join("\n"));
    elements.copyAllButton.textContent = "Liens copiés !";
    window.setTimeout(function () {
      elements.copyAllButton.textContent = "Copier tous les liens";
    }, 1800);
  } catch (error) {
    showNotice(error.message);
  }
});

elements.newDrawButton.addEventListener("click", function () {
  if (!window.confirm("Créer un nouveau tirage remplacera les liens actuels. Continuer ?")) return;
  state.links = [];
  window.localStorage.removeItem(STORAGE_KEY);
  elements.linksView.hidden = true;
  elements.organizerView.hidden = false;
  elements.drawButton.innerHTML = 'Faire le tirage <span aria-hidden="true">↗</span>';
  renderParticipants();
  hideNotice();
  window.scrollTo({ top: 0, behavior: "smooth" });
});

async function initialize() {
  if (window.location.hash.startsWith("#secret=")) {
    try {
      await handleSecretLink();
    } catch (error) {
      elements.organizerView.hidden = true;
      showNotice(error.message || "Impossible d’ouvrir ce lien secret.");
    }
    return;
  }

  try {
    if (loadSavedLinks()) {
      renderLinks();
      elements.organizerView.hidden = true;
      elements.linksView.hidden = false;
    }
  } catch (error) {
    showNotice(error.message || "Impossible de charger les liens enregistrés.");
  }
}

renderParticipants();
renderRules();
initialize();
