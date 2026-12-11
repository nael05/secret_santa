"use strict";

const ORGANIZER_KEY = "secret-santa-organizer-v1";
const elements = {
  notice: document.querySelector("#notice"),
  adminLogin: document.querySelector("#admin-login"),
  adminLoginForm: document.querySelector("#admin-login-form"),
  adminPassword: document.querySelector("#admin-password"),
  adminLoginButton: document.querySelector("#admin-login-button"),
  adminLogoutButton: document.querySelector("#admin-logout-button"),
  organizerView: document.querySelector("#organizer-view"),
  revealView: document.querySelector("#reveal-view"),
  participantForm: document.querySelector("#participant-form"),
  participantName: document.querySelector("#participant-name"),
  participantList: document.querySelector("#participant-list"),
  participantEmpty: document.querySelector("#participant-empty"),
  participantCount: document.querySelector("#participant-count"),
  eventForm: document.querySelector("#event-form"),
  eventName: document.querySelector("#event-name"),
  theme: document.querySelector("#theme"),
  budget: document.querySelector("#budget"),
  eventDate: document.querySelector("#event-date"),
  ruleForm: document.querySelector("#rule-form"),
  ruleInput: document.querySelector("#rule-input"),
  ruleList: document.querySelector("#rule-list"),
  eventParticipantList: document.querySelector("#event-participant-list"),
  eventParticipantEmpty: document.querySelector("#event-participant-empty"),
  drawButton: document.querySelector("#draw-button"),
  eventsList: document.querySelector("#events-list"),
  eventsEmpty: document.querySelector("#events-empty"),
  eventCount: document.querySelector("#event-count"),
  linksList: document.querySelector("#links-list"),
  copyAllButton: document.querySelector("#copy-all-button"),
  revealIntro: document.querySelector("#reveal-intro"),
  participantEvents: document.querySelector("#participant-events"),
  participantEventsEmpty: document.querySelector("#participant-events-empty"),
};

const state = {
  organizerId: null,
  adminToken: null,
  participants: [],
  events: [],
  rules: [],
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

async function apiRequest(path, options) {
  const requestOptions = Object.assign({ method: "GET", headers: {} }, options || {});
  if (state.adminToken) {
    requestOptions.headers.Authorization = "Bearer " + state.adminToken;
  }
  if (requestOptions.body) {
    requestOptions.headers["Content-Type"] = "application/json";
  }

  const response = await fetch(path, requestOptions);
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error("The server returned an invalid response.");
  }
  if (!response.ok) {
    throw new Error(result.error || "The request could not be completed.");
  }
  return result;
}

function organizerPath(resource) {
  return "/api/organizers/" + encodeURIComponent(state.organizerId) + (resource ? "/" + resource : "");
}

async function refreshOrganizer() {
  const result = await apiRequest(organizerPath(""));
  state.participants = result.participants;
  state.events = result.events;
  renderOrganizer();
}

function renderParticipants() {
  elements.participantList.replaceChildren();
  elements.eventParticipantList.replaceChildren();

  state.participants.forEach(function (participant) {
    const item = document.createElement("li");
    const chip = document.createElement("div");
    const label = document.createElement("span");
    chip.className = "participant-chip";
    label.textContent = participant.name;
    chip.append(label);
    item.append(chip);
    elements.participantList.append(item);

    const choiceItem = document.createElement("li");
    const labelElement = document.createElement("label");
    const checkbox = document.createElement("input");
    const name = document.createElement("span");
    checkbox.type = "checkbox";
    checkbox.name = "event-participant";
    checkbox.value = participant.id;
    checkbox.checked = true;
    name.textContent = participant.name;
    labelElement.append(checkbox, name);
    choiceItem.append(labelElement);
    elements.eventParticipantList.append(choiceItem);
  });

  const count = state.participants.length;
  elements.participantCount.textContent = count + (count === 1 ? " personne" : " personnes");
  elements.participantEmpty.hidden = count > 0;
  elements.eventParticipantEmpty.hidden = count > 0;
  updateDrawButton();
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

function updateDrawButton() {
  const selectedCount = elements.eventParticipantList.querySelectorAll("input:checked").length;
  elements.drawButton.disabled = selectedCount < 2;
}

function renderEvents() {
  elements.eventsList.replaceChildren();
  state.events.forEach(function (event) {
    const item = document.createElement("li");
    const summary = document.createElement("div");
    const title = document.createElement("h3");
    const details = document.createElement("p");
    const ruleSummary = document.createElement("p");
    const count = document.createElement("span");
    const dateAndRules = [];

    item.className = "event-row";
    summary.className = "event-summary";
    title.textContent = event.name;
    if (event.date) {
      dateAndRules.push(new Intl.DateTimeFormat("fr-FR", { dateStyle: "long" }).format(new Date(event.date + "T12:00:00")));
    }
    if (event.theme) dateAndRules.push("Thème : " + event.theme);
    if (event.budget !== null) dateAndRules.push("Budget : " + event.budget + " €");
    details.textContent = dateAndRules.length ? dateAndRules.join(" · ") : "Aucune règle générale définie.";
    ruleSummary.textContent = event.rules.length ? "Règles : " + event.rules.join(" · ") : "";
    count.className = "event-count-pill";
    count.textContent = event.participantIds.length + (event.participantIds.length === 1 ? " personne" : " personnes");
    summary.append(title, details);
    if (ruleSummary.textContent) summary.append(ruleSummary);
    item.append(summary, count);
    elements.eventsList.append(item);
  });

  const count = state.events.length;
  elements.eventCount.textContent = count + (count === 1 ? " événement" : " événements");
  elements.eventsEmpty.hidden = count > 0;
}

function renderLinks() {
  elements.linksList.replaceChildren();
  elements.copyAllButton.disabled = state.participants.length === 0;

  state.participants.forEach(function (participant) {
    const item = document.createElement("li");
    const name = document.createElement("span");
    const link = document.createElement("span");
    const copyButton = document.createElement("button");
    const url = window.location.origin + participant.url;

    item.className = "link-row";
    name.className = "link-recipient";
    name.textContent = participant.name;
    link.className = "link-url";
    link.textContent = url;
    link.title = url;
    copyButton.className = "button button-light copy-link-button";
    copyButton.type = "button";
    copyButton.textContent = "Copier";
    copyButton.addEventListener("click", async function () {
      try {
        await copyText(url);
        copyButton.textContent = "Copié !";
        window.setTimeout(function () { copyButton.textContent = "Copier"; }, 1600);
      } catch (error) {
        showNotice(error.message);
      }
    });
    item.append(name, link, copyButton);
    elements.linksList.append(item);
  });
}

function renderOrganizer() {
  renderParticipants();
  renderRules();
  renderEvents();
  renderLinks();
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

function validateBudget() {
  const value = elements.budget.value.trim();
  if (!value) return null;
  const budget = Number(value);
  if (!Number.isInteger(budget) || budget < 0 || budget > 100000) {
    throw new Error("Le budget doit être un nombre entier compris entre 0 et 100 000 €.");
  }
  return budget;
}

async function handleAddParticipant(event) {
  event.preventDefault();
  hideNotice();
  const name = elements.participantName.value.trim();
  if (!name) return;
  try {
    const result = await apiRequest(organizerPath("participants"), {
      method: "POST",
      body: JSON.stringify({ name: name }),
    });
    state.participants = result.participants;
    state.events = result.events;
    elements.participantName.value = "";
    renderOrganizer();
    elements.participantName.focus();
  } catch (error) {
    showNotice(error.message);
  }
}

async function handleCreateEvent(event) {
  event.preventDefault();
  hideNotice();
  const selectedIds = Array.from(elements.eventParticipantList.querySelectorAll("input:checked"))
    .map(function (checkbox) { return checkbox.value; });
  if (selectedIds.length < 2) {
    showNotice("Choisissez au moins deux personnes pour cet événement.");
    return;
  }
  if (!elements.eventName.value.trim()) {
    showNotice("Ajoutez un nom à cet événement.");
    elements.eventName.focus();
    return;
  }

  elements.drawButton.disabled = true;
  elements.drawButton.textContent = "Création du tirage…";
  try {
    const payload = {
      name: elements.eventName.value.trim(),
      theme: elements.theme.value.trim(),
      budget: validateBudget(),
      date: elements.eventDate.value,
      rules: state.rules.slice(),
      participantIds: selectedIds,
    };
    const result = await apiRequest(organizerPath("events"), {
      method: "POST",
      body: JSON.stringify(payload),
    });
    state.participants = result.participants;
    state.events = result.events;
    state.rules = [];
    elements.eventName.value = "";
    elements.theme.value = "";
    elements.budget.value = "";
    elements.eventDate.value = "";
    renderOrganizer();
    showNotice("L’événement a été créé. Les liens personnels donnent maintenant accès à ce tirage.", "success");
    document.querySelector("#events-list").scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (error) {
    showNotice(error.message);
  } finally {
    elements.drawButton.innerHTML = 'Créer l’événement et lancer le tirage <span aria-hidden="true">↗</span>';
    updateDrawButton();
  }
}

async function handleCopyAll() {
  try {
    const lines = state.participants.map(function (participant) {
      return participant.name + " : " + window.location.origin + participant.url;
    });
    await copyText(lines.join("\n"));
    elements.copyAllButton.textContent = "Liens copiés !";
    window.setTimeout(function () { elements.copyAllButton.textContent = "Copier tous les liens"; }, 1800);
  } catch (error) {
    showNotice(error.message);
  }
}

async function handleAdminLogin(event) {
  event.preventDefault();
  hideNotice();
  elements.adminLoginButton.disabled = true;
  try {
    await apiRequest("/api/admin/login", {
      method: "POST",
      body: JSON.stringify({ password: elements.adminPassword.value }),
    });
    elements.adminPassword.value = "";
    elements.adminLogin.hidden = true;
    elements.organizerView.hidden = false;
    await initializeOrganizer();
  } catch (error) {
    showNotice(error.message);
  } finally {
    elements.adminLoginButton.disabled = false;
  }
}

async function handleAdminLogout() {
  try {
    await apiRequest("/api/admin/logout", { method: "POST" });
    elements.organizerView.hidden = true;
    elements.adminLogin.hidden = false;
    elements.adminPassword.focus();
  } catch (error) {
    showNotice(error.message);
  }
}

function appendRevealRules(container, event) {
  const rules = [];
  if (event.date) {
    rules.push({
      label: "Date",
      value: new Intl.DateTimeFormat("fr-FR", { dateStyle: "long" }).format(new Date(event.date + "T12:00:00")),
    });
  }
  if (event.theme) rules.push({ label: "Thème", value: event.theme });
  if (event.budget !== null) rules.push({ label: "Budget", value: event.budget + " € maximum" });
  event.rules.forEach(function (rule) { rules.push({ label: "", value: rule }); });

  rules.forEach(function (rule) {
    const line = document.createElement("div");
    line.className = "reveal-rule";
    if (rule.label) {
      const label = document.createElement("strong");
      label.textContent = rule.label + " : ";
      line.append(label, document.createTextNode(rule.value));
    } else {
      line.textContent = "• " + rule.value;
    }
    container.append(line);
  });
}

async function revealEvent(event, token, organizerId, resultContainer, revealButton) {
  revealButton.disabled = true;
  revealButton.textContent = "Chargement…";
  try {
    const assignment = await apiRequest(
      "/api/participants/" + encodeURIComponent(organizerId) + "/" + encodeURIComponent(token) +
      "/events/" + encodeURIComponent(event.id) + "/reveal",
      { method: "POST" },
    );
    const recipient = document.createElement("div");
    const rules = document.createElement("div");
    const intro = document.createElement("p");
    recipient.className = "recipient-name";
    recipient.textContent = assignment.recipient;
    intro.textContent = "Tu offres un cadeau à…";
    rules.className = "reveal-rules";
    appendRevealRules(rules, event);
    resultContainer.replaceChildren(intro, recipient, rules);
    resultContainer.hidden = false;
    revealButton.hidden = true;
  } catch (error) {
    showNotice(error.message);
    revealButton.disabled = false;
    revealButton.textContent = "Découvrir mon tirage ✦";
  }
}

function renderParticipantEvents(payload, token, organizerId) {
  elements.participantEvents.replaceChildren();
  elements.revealIntro.textContent =
    "Bonjour " + payload.participant.name + " ! Voici tous tes événements Secret Santa. Chaque tirage est révélé séparément.";
  elements.participantEventsEmpty.hidden = payload.events.length > 0;

  payload.events.forEach(function (event) {
    const item = document.createElement("li");
    const heading = document.createElement("div");
    const title = document.createElement("h2");
    const details = document.createElement("p");
    const revealButton = document.createElement("button");
    const result = document.createElement("div");
    const info = [];

    item.className = "participant-event-card";
    heading.className = "participant-event-heading";
    title.textContent = event.name;
    if (event.date) {
      info.push(new Intl.DateTimeFormat("fr-FR", { dateStyle: "long" }).format(new Date(event.date + "T12:00:00")));
    }
    if (event.theme) info.push("Thème : " + event.theme);
    if (event.budget !== null) info.push("Budget : " + event.budget + " € max.");
    details.textContent = info.join(" · ");
    heading.append(title, details);
    revealButton.className = "button button-accent reveal-button";
    revealButton.type = "button";
    revealButton.textContent = "Découvrir mon tirage ✦";
    result.className = "reveal-result";
    result.hidden = true;
    revealButton.addEventListener("click", function () {
      revealEvent(event, token, organizerId, result, revealButton);
    });
    item.append(heading, revealButton, result);
    elements.participantEvents.append(item);
  });
}

async function openParticipantLink() {
  const value = window.location.hash.slice("#participant=".length);
  const separator = value.indexOf(".");
  if (separator < 1) throw new Error("Ce lien personnel n’est pas valide.");
  const organizerId = value.slice(0, separator);
  const token = value.slice(separator + 1);
  if (!/^[0-9a-f-]{36}$/i.test(organizerId) || !/^[A-Za-z0-9_-]{40,60}$/.test(token)) {
    throw new Error("Ce lien personnel n’est pas valide.");
  }

  const payload = await apiRequest(
    "/api/participants/" + encodeURIComponent(organizerId) + "/" + encodeURIComponent(token),
  );
  elements.organizerView.hidden = true;
  elements.revealView.hidden = false;
  renderParticipantEvents(payload, token, organizerId);
}

async function initializeOrganizer() {
  let credentials;
  try {
    credentials = JSON.parse(window.localStorage.getItem(ORGANIZER_KEY) || "null");
  } catch {
    window.localStorage.removeItem(ORGANIZER_KEY);
  }

  if (credentials && typeof credentials.organizerId === "string" && typeof credentials.adminToken === "string") {
    state.organizerId = credentials.organizerId;
    state.adminToken = credentials.adminToken;
    try {
      await refreshOrganizer();
      return;
    } catch (error) {
      if (!/Organizer access is invalid/i.test(error.message)) throw error;
      window.localStorage.removeItem(ORGANIZER_KEY);
      state.organizerId = null;
      state.adminToken = null;
      showNotice("La session organisateur enregistrée n’est plus valide. Une nouvelle session va être créée.", "error");
    }
  }

  const created = await apiRequest("/api/organizers", {
    method: "POST",
    body: JSON.stringify({}),
  });
  state.organizerId = created.organizerId;
  state.adminToken = created.adminToken;
  window.localStorage.setItem(ORGANIZER_KEY, JSON.stringify({
    organizerId: created.organizerId,
    adminToken: created.adminToken,
  }));
  await refreshOrganizer();
}

async function initialize() {
  try {
    if (window.location.hash.startsWith("#participant=")) {
      elements.organizerView.hidden = true;
      elements.adminLogin.hidden = true;
      await openParticipantLink();
      return;
    }
    const session = await apiRequest("/api/admin/session");
    if (!session.authenticated) {
      elements.adminLogin.hidden = false;
      return;
    }
    elements.adminLogin.hidden = true;
    elements.organizerView.hidden = false;
    await initializeOrganizer();
  } catch (error) {
    elements.organizerView.hidden = true;
    elements.adminLogin.hidden = false;
    showNotice(error.message || "Impossible de charger l’application.");
  }
}

elements.adminLoginForm.addEventListener("submit", handleAdminLogin);
elements.adminLogoutButton.addEventListener("click", handleAdminLogout);
elements.participantForm.addEventListener("submit", handleAddParticipant);
elements.eventForm.addEventListener("submit", handleCreateEvent);
function addRule() {
  const rule = elements.ruleInput.value.trim();
  if (!rule) return;
  state.rules.push(rule);
  elements.ruleInput.value = "";
  renderRules();
}
elements.ruleForm.querySelector("button").addEventListener("click", addRule);
elements.ruleInput.addEventListener("keydown", function (event) {
  if (event.key === "Enter") {
    event.preventDefault();
    addRule();
  }
});
elements.eventParticipantList.addEventListener("change", updateDrawButton);
elements.copyAllButton.addEventListener("click", handleCopyAll);
window.addEventListener("hashchange", function () {
  window.location.reload();
});

initialize();
