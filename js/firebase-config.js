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

/* ICE / TURN — edit here if you add your own TURN server. */
const rtcConfig = {
  iceServers: [
    { urls: ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"] },
    {
      urls: [
        "turn:openrelay.metered.ca:80",
        "turn:openrelay.metered.ca:443",
        "turns:openrelay.metered.ca:443",
        "turn:openrelay.metered.ca:443?transport=tcp",
      ],
      username: "openrelayproject",
      credential: "openrelayproject",
    },
  ],
};
