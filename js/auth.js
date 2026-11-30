const Auth = (() => {
  let currentUserDoc = null;

  async function claimUsername(uid, username, extra = {}) {
    const uname = username.trim();
    if (!usernameOk(uname)) throw new Error("Nick: 3–20 znaków, litery, cyfry lub _");
    const key = uname.toLowerCase();
    const ref = db.collection("usernames").doc(key);
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (snap.exists && snap.data().uid !== uid) throw new Error("Ta nazwa jest już zajęta");
      const userRef = db.collection("users").doc(uid);
      const userSnap = await tx.get(userRef);
      const prev = userSnap.exists ? userSnap.data()?.usernameLower : null;
      if (prev && prev !== key) {
        const oldRef = db.collection("usernames").doc(prev);
        const oldSnap = await tx.get(oldRef);
        if (oldSnap.exists && oldSnap.data().uid === uid) tx.delete(oldRef);
      }
      tx.set(ref, { uid, username: uname });
      tx.set(userRef, {
        username: uname,
        usernameLower: key,
        updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
        ...extra,
      }, { merge: true });
    });
  }

  async function ensureUserDoc(fbUser) {
    const ref = db.collection("users").doc(fbUser.uid);
    const snap = await ref.get();
    if (!snap.exists) {
      await ref.set({
        email: fbUser.email || "",
        username: null,
        pfp: null,
        banner: null,
        bio: "",
        serverIds: [],
        hasPassword: fbUser.providerData.some((p) => p.providerId === "password"),
        providers: fbUser.providerData.map((p) => p.providerId),
        googleEmail: fbUser.providerData.find((p) => p.providerId === "google.com")?.email || null,
        isAdmin: false,
        createdAt: firebase.firestore.FieldValue.serverTimestamp(),
      });
    }
    return (await ref.get()).data();
  }

  async function registerEmail(username, email, password) {
    if (password.length < 8) throw new Error("Hasło musi mieć min. 8 znaków");
    if (!usernameOk(username)) throw new Error("Nick: 3–20 znaków, litery, cyfry lub _");
    const taken = await db.collection("usernames").doc(username.trim().toLowerCase()).get();
    if (taken.exists) throw new Error("Ta nazwa jest już zajęta");
    const cred = await auth.createUserWithEmailAndPassword(email, password);
    await ensureUserDoc(cred.user);
    await claimUsername(cred.user.uid, username, { email, hasPassword: true, providers: ["password"] });
  }

  async function loginEmail(email, password) {
    await auth.signInWithEmailAndPassword(email, password);
  }

  async function loginGoogle() {
    const provider = new firebase.auth.GoogleAuthProvider();
    await auth.signInWithPopup(provider);
  }

  async function setPassword(newPassword) {
    if (newPassword.length < 8) throw new Error("Hasło min. 8 znaków");
    await auth.currentUser.updatePassword(newPassword);
    await db.collection("users").doc(auth.currentUser.uid).set({ hasPassword: true }, { merge: true });
  }

  async function linkGoogle() {
    const result = await auth.currentUser.linkWithPopup(new firebase.auth.GoogleAuthProvider());
    await db.collection("users").doc(auth.currentUser.uid).set({
      providers: result.user.providerData.map((p) => p.providerId),
      googleEmail: result.user.providerData.find((p) => p.providerId === "google.com")?.email || null,
    }, { merge: true });
  }

  async function refreshProfile() {
    const user = auth.currentUser;
    if (!user) { currentUserDoc = null; return null; }
    const snap = await db.collection("users").doc(user.uid).get();
    currentUserDoc = snap.exists ? { id: user.uid, ...snap.data() } : null;
    return currentUserDoc;
  }

  function profile() { return currentUserDoc; }

  return { registerEmail, loginEmail, loginGoogle, claimUsername, ensureUserDoc, setPassword, linkGoogle, refreshProfile, profile };
})();
