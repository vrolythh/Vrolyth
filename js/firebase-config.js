const firebaseConfig = {
  apiKey: "AIzaSyCOKf7zOleVT3VFFKqW3thexuFenN-spac",
  authDomain: "vrolyth.firebaseapp.com",
  projectId: "vrolyth",
  messagingSenderId: "1051663925565",
  appId: "1:1051663925565:web:4968708a90efb615d84554",
};

firebase.initializeApp(firebaseConfig);
const auth = firebase.auth();
const db = firebase.firestore();

if (typeof location !== "undefined" && new URLSearchParams(location.search).get("emu") === "1") {
  auth.useEmulator("http://127.0.0.1:9099", { disableWarnings: true });
  db.useEmulator("127.0.0.1", 8080);
  window.auth = auth;
  window.db = db;
}

/* ICE / TURN
 * Static openrelayproject credentials are retired and no longer work.
 * Paste your free Metered TURN URL here, or save it as localStorage 'vrolyth-turn-url':
 *   https://YOURAPP.metered.live/api/v1/turn/credentials?apiKey=YOUR_KEY
 * Until then, Google/Cloudflare STUN is used (works on many LANs, not all NATs).
 */
const TURN_API_URL = (typeof localStorage !== "undefined" && localStorage.getItem("vrolyth-turn-url")) || "";

const rtcConfig = {
  iceServers: [
    { urls: ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"] },
  ],
  iceCandidatePoolSize: 8,
};

(async () => {
  const url = TURN_API_URL;
  if (!url) return;
  try {
    const servers = await (await fetch(url)).json();
    if (Array.isArray(servers) && servers.length) rtcConfig.iceServers = servers;
  } catch (err) {
    console.warn("Nie udało się pobrać serwerów TURN", err);
  }
})();
