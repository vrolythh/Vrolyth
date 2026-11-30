const firebaseConfig = {
  apiKey: "AIzaSyCOKf7zOleVT3VFFKqW3thexuFenN-spac",
  authDomain: "vrolyth.firebaseapp.com",
  projectId: "vrolyth",
  storageBucket: "vrolyth.firebasestorage.app",
  messagingSenderId: "1051663925565",
  appId: "1:1051663925565:web:4968708a90efb615d84554",
};

firebase.initializeApp(firebaseConfig);
const auth = firebase.auth();
const db = firebase.firestore();
const storage = firebase.storage();
