// Commutateur Intelligent — interface Hybrid Multicolor + MQTT WSS
// Les identifiants et mots de passe sont configurés depuis la page Paramètres.

let sourceActive = "Aucune";
let historique = [];
let mqttClient = null;
let mqttConnected = false;
let lastStateAt = null;

const nomsSources = {
  PV: "Photovoltaïque",
  SOCADEL1: "SOCADEL 1",
  SOCADEL2: "SOCADEL 2"
};

const CARD_IDS = {
  PV: ["card-pv", "card-pv-secondary"],
  SOCADEL1: ["card-socadel1", "card-socadel1-secondary"],
  SOCADEL2: ["card-socadel2", "card-socadel2-secondary"]
};

const DEFAULTS = {
  host: "",
  port: "8084",
  path: "/mqtt",
  username: "",
  password: "",
  commandTopic: "commutateur/commande",
  stateTopic: "commutateur/etat"
};

function lireConfiguration() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem("commutateurMqttConfig") || "{}") };
  } catch (_) {
    return { ...DEFAULTS };
  }
}

function enregistrerConfiguration(config) {
  localStorage.setItem("commutateurMqttConfig", JSON.stringify(config));
}

function afficherToast(message) {
  const toast = document.getElementById("toast");
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(afficherToast.timer);
  afficherToast.timer = setTimeout(() => toast.classList.remove("show"), 3500);
}

function ajouterHistorique(message) {
  const heure = new Date().toLocaleString("fr-FR");
  historique.unshift(`${heure} — ${message}`);
  historique = historique.slice(0, 50);
  afficherHistorique();
}

function afficherHistorique() {
  ["history-list", "full-history"].forEach(id => {
    const liste = document.getElementById(id);
    if (!liste) return;
    liste.innerHTML = "";
    if (historique.length === 0) {
      const li = document.createElement("li");
      li.className = "empty-history";
      li.textContent = "Aucune opération enregistrée.";
      liste.appendChild(li);
      return;
    }
    historique.forEach(operation => {
      const li = document.createElement("li");
      li.textContent = operation;
      liste.appendChild(li);
    });
  });
}

function actualiserAffichage() {
  const activeLabel = nomsSources[sourceActive] || "Aucune";
  const active = document.getElementById("active-source");
  if (active) active.textContent = activeLabel;
  const description = document.getElementById("source-description");
  if (description) description.textContent = sourceActive === "Aucune" ? "Aucune source sélectionnée" : "État communiqué par l'ESP32";

  Object.entries(CARD_IDS).forEach(([source, ids]) => {
    ids.forEach(id => {
      const card = document.getElementById(id);
      if (!card) return;
      card.classList.toggle("active-source", source === sourceActive);
      const badge = card.querySelector(".state-badge");
      if (badge) badge.textContent = source === sourceActive ? "ACTIVE" : "INACTIVE";
    });
  });
}

function mettreAJourConnexion(connected, message) {
  mqttConnected = connected;
  const ids = ["connection-text", "connection-state", "sidebar-connection", "mqtt-status", "broker-status", "settings-mqtt-status"];
  const values = connected
    ? ["MQTT connecté", "Connecté", "Connecté", "Connectée", "Connecté", "Connectée"]
    : ["MQTT déconnecté", "Hors ligne", "Hors ligne", "Déconnectée", "Non connecté", "Déconnectée"];
  ids.forEach((id, i) => {
    const el = document.getElementById(id);
    if (el) el.textContent = values[i];
  });

  ["connection-pill", "sidebar-dot"].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle("connected", connected);
  });
  document.querySelectorAll(".connection-pill .pulse-dot").forEach(dot => dot.classList.toggle("connected", connected));

  const esp = document.getElementById("esp-status");
  if (esp) {
    esp.textContent = connected ? "Liaison MQTT active" : "En attente";
    esp.className = connected ? "online" : "offline";
  }
  const feedback = document.getElementById("settings-feedback");
  if (feedback && message) feedback.textContent = message;
}

function afficherPage(page) {
  document.querySelectorAll(".page").forEach(section => section.classList.toggle("active", section.id === page));
  document.querySelectorAll(".nav-item").forEach(button => button.classList.toggle("active", button.dataset.page === page));
  const titres = {
    dashboard: "Vue générale",
    sources: "Sources d'énergie",
    history: "Historique",
    settings: "Paramètres MQTT"
  };
  const title = titres[page] || titres.dashboard;
  document.getElementById("page-title").textContent = title;
  document.getElementById("page-name").textContent = title.toUpperCase();
}

function deconnecterMQTT() {
  if (mqttClient) {
    try { mqttClient.end(true); } catch (_) {}
    mqttClient = null;
  }
  mettreAJourConnexion(false, "Déconnecté de manière volontaire.");
}

function connecterMQTT(config) {
  if (!window.mqtt) {
    afficherToast("La bibliothèque MQTT.js n'a pas pu être chargée. Vérifiez Internet.");
    mettreAJourConnexion(false, "Bibliothèque MQTT.js indisponible.");
    return;
  }
  if (!config.host || !config.username || !config.password) {
    afficherToast("Complétez l'adresse du serveur et les identifiants MQTT.");
    return;
  }

  deconnecterMQTT();
  const host = config.host.trim().replace(/^wss?:\/\//i, "").replace(/\/+$/, "");
  const path = config.path.startsWith("/") ? config.path : `/${config.path}`;
  const url = `wss://${host}:${Number(config.port || 8084)}${path}`;

  mettreAJourConnexion(false, "Tentative de connexion à EMQX...");
  const options = {
    clientId: "application_commutateur",
    username: config.username,
    password: config.password,
    clean: true,
    connectTimeout: 10000,
    reconnectPeriod: 3000,
    keepalive: 30,
    protocolVersion: 4
  };

  try {
    mqttClient = window.mqtt.connect(url, options);
    
mqttClient.on("connect", () => {
  mettreAJourConnexion(true, "Connecté à EMQX. Abonnement en cours...");

  mqttClient.subscribe(config.stateTopic, { qos: 0 }, (error, granted) => {
    if (error) {
      mettreAJourConnexion(true, `Échec de l'abonnement : ${error.message}`);
      console.error("Erreur abonnement :", error);
      return;
    }

    console.log("Abonnement réussi :", granted);

    mettreAJourConnexion(true, "Connecté et abonné au topic d'état.");
    afficherToast("Connexion et abonnement réussis !");
    ajouterHistorique("Application connectée et abonnée à EMQX");
  });
});


    mqttClient.on("reconnect", () => mettreAJourConnexion(false, "Reconnexion à EMQX en cours..."));
    mqttClient.on("offline", () => mettreAJourConnexion(false, "Client MQTT hors ligne."));
    mqttClient.on("close", () => mettreAJourConnexion(false, "Connexion MQTT fermée."));
    mqttClient.on("error", error => {
      mettreAJourConnexion(false, `Erreur MQTT : ${error.message || error}`);
      console.error("Erreur MQTT :", error);
    });
    mqttClient.on("message", (topic, payload) => {
      if (topic === config.stateTopic) traiterEtatESP32(payload.toString());
    });
  } catch (error) {
    mettreAJourConnexion(false, `Impossible de démarrer MQTT : ${error.message}`);
    afficherToast("Impossible d'initialiser la connexion MQTT.");
  }
}

function publierCommande(commande) {
  if (!mqttClient || !mqttClient.connected) {
    afficherToast("Pas de connexion MQTT. Vérifiez les paramètres.");
    ajouterHistorique(`Commande non envoyée (${commande}) : MQTT déconnecté`);
    return false;
  }
  const config = lireConfiguration();
  mqttClient.publish(config.commandTopic, commande, { qos: 0, retain: false }, error => {
    if (error) {
      afficherToast(`Échec d'envoi : ${error.message}`);
      ajouterHistorique(`Échec d'envoi de la commande ${commande}`);
    } else {
      afficherToast(`Commande ${commande} envoyée à l'ESP32.`);
      ajouterHistorique(`Commande envoyée : ${commande}`);
    }
  });
  return true;
}

function commanderSource(source) {
  if (!nomsSources[source]) return;
  if (!mqttClient || !mqttClient.connected) {
    afficherToast("Connexion MQTT indisponible : commande non envoyée.");
    ajouterHistorique(`Commande ${source} non envoyée : MQTT déconnecté`);
    return;
  }
  publierCommande(source);
}

function arreterSysteme() {
  if (!mqttClient || !mqttClient.connected) {
    afficherToast("Connexion MQTT indisponible : STOP non envoyé.");
    ajouterHistorique("STOP non envoyé : MQTT déconnecté");
    return;
  }
  publierCommande("STOP");
}

function traiterEtatESP32(message) {
  let data;
  try {
    data = JSON.parse(message);
  } catch (_) {
    // Compatibilité si le firmware publie simplement un nom de source.
    const texte = message.trim().toUpperCase();
    const map = { PV: "PV", SOCADEL1: "SOCADEL1", SOCADEL2: "SOCADEL2", STOP: "Aucune", AUCUNE: "Aucune" };
    if (map[texte]) {
      sourceActive = map[texte];
      actualiserAffichage();
      actualiserHorodatage();
      return;
    }
    console.warn("État MQTT non reconnu :", message);
    return;
  }

  // Le firmware du projet publie un JSON contenant source, pv, socadel1 et socadel2.
  if (typeof data.source === "string") {
    const s = data.source.toUpperCase();
    if (s.includes("PV") || s.includes("SOLAIRE")) sourceActive = "PV";
    else if (s.includes("SOCADEL 1") || s.includes("SOCADEL1")) sourceActive = "SOCADEL1";
    else if (s.includes("SOCADEL 2") || s.includes("SOCADEL2")) sourceActive = "SOCADEL2";
    else sourceActive = "Aucune";
  } else if (typeof data.pv === "boolean" || typeof data.socadel1 === "boolean" || typeof data.socadel2 === "boolean") {
    if (data.pv) sourceActive = "PV";
    else if (data.socadel1) sourceActive = "SOCADEL1";
    else if (data.socadel2) sourceActive = "SOCADEL2";
    else sourceActive = "Aucune";
  }

  actualiserAffichage();
  actualiserHorodatage();
  const stateEl = document.getElementById("settings-last-state");
  if (stateEl) stateEl.textContent = nomsSources[sourceActive] || "Aucune";
}

function actualiserHorodatage() {
  lastStateAt = new Date();
  const el = document.getElementById("last-update");
  if (el) el.textContent = `Dernier état reçu à ${lastStateAt.toLocaleTimeString("fr-FR")}`;
}

function chargerFormulaire() {
  const config = lireConfiguration();
  const fields = {
    "mqtt-host": config.host,
    "mqtt-port": config.port,
    "mqtt-path": config.path,
    "mqtt-username": config.username,
    "mqtt-password": config.password,
    "topic-command": config.commandTopic,
    "topic-state": config.stateTopic
  };
  Object.entries(fields).forEach(([id, value]) => {
    const el = document.getElementById(id);
    if (el) el.value = value;
  });
}

document.querySelectorAll(".nav-item").forEach(button => {
  button.addEventListener("click", () => afficherPage(button.dataset.page));
});

document.getElementById("mqtt-settings-form").addEventListener("submit", event => {
  event.preventDefault();
  const config = {
    host: document.getElementById("mqtt-host").value.trim(),
    port: document.getElementById("mqtt-port").value.trim() || "8084",
    path: document.getElementById("mqtt-path").value.trim() || "/mqtt",
    username: document.getElementById("mqtt-username").value.trim(),
    password: document.getElementById("mqtt-password").value,
    commandTopic: document.getElementById("topic-command").value.trim(),
    stateTopic: document.getElementById("topic-state").value.trim()
  };
  enregistrerConfiguration(config);
  connecterMQTT(config);
});

document.getElementById("disconnect-btn").addEventListener("click", () => {
  deconnecterMQTT();
  afficherToast("Application déconnectée de MQTT.");
});

function effacerHistorique() {
  historique = [];
  afficherHistorique();
}

chargerFormulaire();
actualiserAffichage();
afficherHistorique();
mettreAJourConnexion(false, "Renseignez les paramètres MQTT pour commencer.");
