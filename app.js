
// =====================================================
// COMMUTATEUR INTELLIGENT — APPLICATION PUBLIQUE
// PV + SOCADEL 1 + SOCADEL 2
// Accès par code commun
// =====================================================

let sourceActive = "Aucune";
let historique = [];
let mqttClient = null;
let mqttConnected = false;
let lastStateAt = null;

const MQTT_CONFIG = {
  host: "y8f0d2c8.aka.us-east-1.emqxsl.com",
  port: 8084,
  path: "/mqtt",
  username: "application_public",
  commandTopic: "commutateur/commande",
  stateTopic: "commutateur/etat"
};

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

// Identifiant différent pour chaque téléphone/navigateur.
function obtenirClientId() {
  let id = localStorage.getItem("commutateurClientId");

  if (!id) {
    const suffixe = window.crypto && crypto.randomUUID
      ? crypto.randomUUID().replace(/-/g, "").substring(0, 12)
      : Math.random().toString(36).substring(2, 14);

    id = "application_public_" + suffixe;
    localStorage.setItem("commutateurClientId", id);
  }

  return id;
}

function afficherToast(message) {
  const toast = document.getElementById("toast");
  if (!toast) return;

  toast.textContent = message;
  toast.classList.add("show");

  clearTimeout(afficherToast.timer);

  afficherToast.timer = setTimeout(() => {
    toast.classList.remove("show");
  }, 3500);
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
  if (description) {
    description.textContent = sourceActive === "Aucune"
      ? "Aucune source sélectionnée"
      : "État communiqué par l'ESP32";
  }

  Object.entries(CARD_IDS).forEach(([source, ids]) => {
    ids.forEach(id => {
      const card = document.getElementById(id);
      if (!card) return;

      card.classList.toggle("active-source", source === sourceActive);

      const badge = card.querySelector(".state-badge");
      if (badge) {
        badge.textContent = source === sourceActive ? "ACTIVE" : "INACTIVE";
      }
    });
  });
}

function mettreAJourConnexion(connected, message) {
  mqttConnected = connected;

  const ids = [
    "connection-text",
    "connection-state",
    "sidebar-connection",
    "mqtt-status",
    "broker-status",
    "settings-mqtt-status"
  ];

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

  document.querySelectorAll(".connection-pill .pulse-dot")
    .forEach(dot => dot.classList.toggle("connected", connected));

  const esp = document.getElementById("esp-status");

  if (esp) {
    esp.textContent = connected ? "Liaison MQTT active" : "En attente";
    esp.className = connected ? "online" : "offline";
  }

  const feedback = document.getElementById("access-feedback");
  if (feedback && message) feedback.textContent = message;
}

function afficherPage(page) {
  document.querySelectorAll(".page").forEach(section => {
    section.classList.toggle("active", section.id === page);
  });

  document.querySelectorAll(".nav-item").forEach(button => {
    button.classList.toggle("active", button.dataset.page === page);
  });

  const titres = {
    dashboard: "Vue générale",
    sources: "Sources d'énergie",
    history: "Historique",
    settings: "Accès à l'application"
  };

  const title = titres[page] || titres.dashboard;

  const pageTitle = document.getElementById("page-title");
  const pageName = document.getElementById("page-name");

  if (pageTitle) pageTitle.textContent = title;
  if (pageName) pageName.textContent = title.toUpperCase();
}

function deconnecterMQTT() {
  if (mqttClient) {
    try {
      mqttClient.end(true);
    } catch (_) {}

    mqttClient = null;
  }

  mettreAJourConnexion(false, "Déconnecté.");
}

function connecterMQTT(codeAcces) {
  if (!window.mqtt) {
    mettreAJourConnexion(false, "La bibliothèque MQTT.js est indisponible.");
    afficherToast("Vérifiez votre connexion Internet.");
    return;
  }

  if (!codeAcces) {
    mettreAJourConnexion(false, "Veuillez saisir votre code d'accès.");
    return;
  }

  deconnecterMQTT();

  const url =
    `wss://${MQTT_CONFIG.host}:${MQTT_CONFIG.port}${MQTT_CONFIG.path}`;

  mettreAJourConnexion(false, "Connexion à EMQX en cours...");

  const options = {
    clientId: obtenirClientId(),
    username: MQTT_CONFIG.username,
    password: codeAcces,
    clean: true,
    connectTimeout: 10000,
    reconnectPeriod: 3000,
    keepalive: 30,
    protocolVersion: 4
  };

  try {
    mqttClient = window.mqtt.connect(url, options);

    mqttClient.on("connect", () => {
      mettreAJourConnexion(true, "Connexion établie. Abonnement en cours...");

      mqttClient.subscribe(
        MQTT_CONFIG.stateTopic,
        { qos: 0 },
        (error, granted) => {
          if (error) {
            mettreAJourConnexion(true, "Erreur lors de l'abonnement.");
            console.error("Erreur abonnement :", error);
            return;
          }

          if (granted && granted.some(item => item.qos === 128)) {
            mettreAJourConnexion(false, "Abonnement refusé par le serveur.");
            return;
          }

          mettreAJourConnexion(true, "Accès autorisé. Application connectée.");
          afficherToast("Connexion réussie !");
          ajouterHistorique("Application connectée à EMQX");
        }
      );
    });

    mqttClient.on("reconnect", () => {
      mettreAJourConnexion(false, "Reconnexion en cours...");
    });

    mqttClient.on("offline", () => {
      mettreAJourConnexion(false, "Client MQTT hors ligne.");
    });

    mqttClient.on("close", () => {
      mettreAJourConnexion(false, "Connexion MQTT fermée.");
    });

    mqttClient.on("error", error => {
      mettreAJourConnexion(false, "Code incorrect ou connexion impossible.");
      console.error("Erreur MQTT :", error);
    });

    mqttClient.on("message", (topic, payload) => {
      if (topic === MQTT_CONFIG.stateTopic) {
        traiterEtatESP32(payload.toString());
      }
    });

  } catch (error) {
    mettreAJourConnexion(false, "Impossible de démarrer la connexion.");
    console.error(error);
  }
}

function publierCommande(commande) {
  if (!mqttClient || !mqttClient.connected) {
    afficherToast("Application non connectée.");
    ajouterHistorique(`Commande non envoyée : ${commande}`);
    return;
  }

  mqttClient.publish(
    MQTT_CONFIG.commandTopic,
    commande,
    { qos: 0, retain: false },
    error => {
      if (error) {
        afficherToast("Échec de l'envoi de la commande.");
        ajouterHistorique(`Échec : ${commande}`);
      } else {
        afficherToast(`Commande ${commande} envoyée.`);
        ajouterHistorique(`Commande envoyée : ${commande}`);
      }
    }
  );
}

function commanderSource(source) {
  if (!nomsSources[source]) return;

  if (!mqttClient || !mqttClient.connected) {
    afficherToast("Connexion indisponible : commande non envoyée.");
    return;
  }

  publierCommande(source);
}

function arreterSysteme() {
  if (!mqttClient || !mqttClient.connected) {
    afficherToast("Connexion indisponible : STOP non envoyé.");
    return;
  }

  publierCommande("STOP");
}

function traiterEtatESP32(message) {
  let data;

  try {
    data = JSON.parse(message);
  } catch (_) {
    const texte = message.trim().toUpperCase();

    const map = {
      PV: "PV",
      SOCADEL1: "SOCADEL1",
      SOCADEL2: "SOCADEL2",
      STOP: "Aucune",
      AUCUNE: "Aucune"
    };

    if (map[texte]) {
      sourceActive = map[texte];
      actualiserAffichage();
      actualiserHorodatage();
      return;
    }

    console.warn("État MQTT non reconnu :", message);
    return;
  }

  if (typeof data.source === "string") {
    const s = data.source.toUpperCase();

    if (s.includes("PV") || s.includes("SOLAIRE")) {
      sourceActive = "PV";
    } else if (s.includes("SOCADEL 1") || s.includes("SOCADEL1")) {
      sourceActive = "SOCADEL1";
    } else if (s.includes("SOCADEL 2") || s.includes("SOCADEL2")) {
      sourceActive = "SOCADEL2";
    } else {
      sourceActive = "Aucune";
    }

  } else if (
    typeof data.pv === "boolean" ||
    typeof data.socadel1 === "boolean" ||
    typeof data.socadel2 === "boolean"
  ) {
    if (data.pv) sourceActive = "PV";
    else if (data.socadel1) sourceActive = "SOCADEL1";
    else if (data.socadel2) sourceActive = "SOCADEL2";
    else sourceActive = "Aucune";
  }

  actualiserAffichage();
  actualiserHorodatage();

  const stateEl = document.getElementById("settings-last-state");
  if (stateEl) {
    stateEl.textContent = nomsSources[sourceActive] || "Aucune";
  }
}

function actualiserHorodatage() {
  lastStateAt = new Date();

  const el = document.getElementById("last-update");

  if (el) {
    el.textContent =
      `Dernier état reçu à ${lastStateAt.toLocaleTimeString("fr-FR")}`;
  }
}

// =====================================================
// FORMULAIRE DU CODE D'ACCÈS
// =====================================================

const accessForm = document.getElementById("access-code-form");

if (accessForm) {
  accessForm.addEventListener("submit", event => {
    event.preventDefault();

    const champ = document.getElementById("access-code");
    const code = champ ? champ.value.trim() : "";

    if (!code) {
      afficherToast("Veuillez saisir le code d'accès.");
      return;
    }

    // Conservation du code sur ce téléphone.
    localStorage.setItem("commutateurAccessCode", code);

    connecterMQTT(code);
  });
}

// Navigation
document.querySelectorAll(".nav-item").forEach(button => {
  button.addEventListener("click", () => {
    afficherPage(button.dataset.page);
  });
});

// Effacer l'historique
function effacerHistorique() {
  historique = [];
  afficherHistorique();
}

// Initialisation
actualiserAffichage();
afficherHistorique();
mettreAJourConnexion(false, "Entrez votre code d'accès pour vous connecter.");

// Reconnexion automatique si un code a déjà été enregistré.
const codeEnregistre = localStorage.getItem("commutateurAccessCode");

if (codeEnregistre) {
  const champ = document.getElementById("access-code");
  if (champ) champ.value = codeEnregistre;

  connecterMQTT(codeEnregistre);
}
