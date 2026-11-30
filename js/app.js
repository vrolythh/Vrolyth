(() => {
  const state = { view: "home", serverId: null, channelId: null, dmId: null, servers: [], channels: [], members: [], friends: [], requests: [], dms: [], tts: false, unsubMsg: null, unsubCh: null, cache: {} };

  const show = (id) => ["boot", "auth-screen", "username-gate", "app"].forEach((x) => document.getElementById(x).classList.toggle("hidden", x !== id));

  async function getProfile(uid) {
    if (state.cache[uid]) return state.cache[uid];
    const snap = await db.collection("users").doc(uid).get();
    if (!snap.exists) return null;
    state.cache[uid] = { id: uid, ...snap.data() };
    return state.cache[uid];
  }

  function renderUserBar() {
    const p = Auth.profile();
    $("#user-bar").innerHTML = `<img src="${escapeHtml(avatarUrl(p))}" alt=""/><div style="flex:1;min-width:0"><div>${escapeHtml(p?.username || "")}</div><div class="muted" style="font-size:.75rem">${escapeHtml(p?.email || "")}</div></div><button type="button" class="icon-btn" id="btn-logout">⏻</button>`;
    $("#btn-logout").onclick = () => auth.signOut();
  }

  function renderRail() {
    $("#server-list").innerHTML = state.servers.map((s) => `<button type="button" class="server-btn ${state.serverId === s.id ? "active" : ""}" data-sid="${s.id}">${escapeHtml(s.name.charAt(0).toUpperCase())}</button>`).join("");
    $$("[data-sid]").forEach((b) => (b.onclick = () => openServer(b.dataset.sid)));
    $("#btn-home").classList.toggle("active", !state.serverId);
  }

  async function renderDmList() {
    const box = $("#dm-list");
    if (!box) return;
    const me = auth.currentUser.uid;
    const rows = await Promise.all(state.dms.map(async (d) => {
      const other = d.members.find((x) => x !== me);
      const p = await getProfile(other);
      return `<button type="button" class="nav-item ${state.dmId === d.id ? "active" : ""}" data-dm="${d.id}"><img src="${escapeHtml(avatarUrl(p))}" alt=""/>${escapeHtml(p?.username || "dm")}</button>`;
    }));
    box.innerHTML = rows.join("") || `<div class="empty">Brak DM</div>`;
    $$("[data-dm]").forEach((b) => (b.onclick = () => openDm(b.dataset.dm)));
  }

  function sideHome() {
    $("#side-title").textContent = "Dom";
    $("#side-body").innerHTML = `
      <button class="nav-item" id="nav-friends">Znajomi</button>
      <button class="nav-item" id="nav-join">Dołącz kodem</button>
      ${Auth.profile()?.isAdmin ? `<button class="nav-item" id="nav-admin">Admin</button>` : ""}
      <div class="nav-section">Prywatne</div><div id="dm-list"></div>`;
    $("#nav-friends").onclick = openFriends;
    $("#nav-join").onclick = () => {
      openModal("Dołącz", `<input id="join-code" placeholder="KOD"/><button class="btn primary" id="do-join">Dołącz</button>`);
      $("#do-join").onclick = async () => { await joinByCode($("#join-code").value.trim().toUpperCase()); closeModal(); };
    };
    if ($("#nav-admin")) $("#nav-admin").onclick = openAdmin;
    renderDmList();
  }

  function setHead(title, sub, actions = "") {
    $("#channel-title").textContent = title;
    $("#channel-sub").textContent = sub;
    $("#main-actions").innerHTML = actions;
  }

  function stopMsg() { if (state.unsubMsg) { state.unsubMsg(); state.unsubMsg = null; } }

  function paintMsgs(docs) {
    const me = auth.currentUser.uid;
    $("#messages").innerHTML = docs.map((m) => {
      const a = state.cache[m.authorId];
      return `<article class="msg ${m.authorId === me ? "me" : ""}"><div class="msg-meta"><img src="${escapeHtml(avatarUrl(a))}"/><strong>${escapeHtml(a?.username || "…")}</strong><span>${escapeHtml(timeFmt(m.createdAt))}</span></div><div>${escapeHtml(m.text)}</div><button type="button" class="icon-btn" data-tts="${escapeHtml(m.text)}">TTS</button></article>`;
    }).join("");
    $$("[data-tts]").forEach((b) => (b.onclick = () => speak(b.dataset.tts)));
    $("#messages").scrollTop = $("#messages").scrollHeight;
  }

  function listen(q) {
    stopMsg();
    state.unsubMsg = q.onSnapshot(async (snap) => {
      const docs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      await Promise.all([...new Set(docs.map((d) => d.authorId))].map(getProfile));
      paintMsgs(docs);
    });
  }

  async function openChannel(id) {
    state.channelId = id;
    const ch = state.channels.find((c) => c.id === id);
    const server = state.servers.find((s) => s.id === state.serverId);
    const voice = ch?.type === "voice";
    $("#composer").hidden = voice;
    $("#messages").classList.toggle("hidden", voice);
    $("#voice-panel").classList.toggle("hidden", !voice);
    $("#members-panel").classList.remove("hidden");
    setHead((voice ? "Głos · " : "# ") + (ch?.name || ""), server?.name || "", voice ? `<button class="btn primary" id="btn-join-voice">Dołącz</button>` : "");
    sideServer(server);
    if (!voice) {
      listen(db.collection("messages").where("channelId", "==", id).orderBy("createdAt", "asc").limit(200));
    } else {
      stopMsg();
      $("#btn-join-voice").onclick = async () => {
        const room = `voice_${id}`;
        const snap = await db.collection("callRooms").doc(room).get();
        await Voice.join(room, auth.currentUser.uid, snap.data()?.members || []);
        toast("W kanale głosowym");
      };
    }
  }

  function sideServer(server) {
    $("#side-title").textContent = server.name;
    const item = (c) => `<button class="nav-item ${state.channelId === c.id ? "active" : ""}" data-ch="${c.id}">${c.type === "voice" ? "Głos" : "#"} ${escapeHtml(c.name)}</button>`;
    $("#side-body").innerHTML = `<div class="nav-section">Kanały</div>${state.channels.map(item).join("")}<button class="nav-item" id="btn-invite">Kopiuj zaproszenie</button><button class="nav-item" id="btn-new-ch">+ Kanał</button>`;
    $$("[data-ch]").forEach((b) => (b.onclick = () => openChannel(b.dataset.ch)));
    $("#btn-invite").onclick = async () => {
      const link = `${location.origin}${location.pathname}?invite=${server.inviteCode}`;
      try { await navigator.clipboard.writeText(link); toast("Skopiowano " + server.inviteCode); }
      catch { toast(server.inviteCode); }
    };
    $("#btn-new-ch").onclick = () => {
      openModal("Kanał", `<input id="ch-name"/><select id="ch-type"><option value="text">tekst</option><option value="voice">głos</option></select><button class="btn primary" id="do-ch">Utwórz</button>`);
      $("#do-ch").onclick = async () => {
        await db.collection("servers").doc(server.id).collection("channels").add({ name: $("#ch-name").value.trim() || "nowy", type: $("#ch-type").value });
        closeModal();
      };
    };
  }

  async function openServer(id) {
    state.view = "server"; state.serverId = id; state.dmId = null;
    const server = state.servers.find((s) => s.id === id);
    if (state.unsubCh) state.unsubCh();
    state.unsubCh = db.collection("servers").doc(id).collection("channels").onSnapshot((snap) => {
      state.channels = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      if (!state.channelId && state.channels[0]) openChannel(state.channels[0].id);
      else sideServer(server);
    });
    const mem = await db.collection("servers").doc(id).collection("members").get();
    state.members = mem.docs.map((d) => ({ id: d.id, ...d.data() }));
    await Promise.all(state.members.map((m) => getProfile(m.id)));
    $("#members-list").innerHTML = state.members.map((m) => {
      const p = state.cache[m.id];
      return `<div class="nav-item">${escapeHtml(p?.username || m.id)} <span class="muted">${escapeHtml(m.role || "")}</span></div>`;
    }).join("");
    renderRail();
  }

  async function openDm(id) {
    state.view = "dm"; state.dmId = id; state.serverId = null; state.channelId = null;
    $("#composer").hidden = false;
    $("#messages").classList.remove("hidden");
    $("#voice-panel").classList.add("hidden");
    $("#members-panel").classList.add("hidden");
    const dm = state.dms.find((d) => d.id === id);
    const other = dm.members.find((x) => x !== auth.currentUser.uid);
    const p = await getProfile(other);
    setHead(p?.username || "DM", "Wiadomość prywatna", `<button class="btn" id="btn-call">Połącz</button>`);
    sideHome();
    $("#btn-call").onclick = async () => {
      await Voice.join("dm_" + id, auth.currentUser.uid, dm.members);
      $("#voice-panel").classList.remove("hidden");
      toast("Rozmowa prywatna");
    };
    listen(db.collection("messages").where("dmId", "==", id).orderBy("createdAt", "asc").limit(200));
  }

  async function loadFriends() {
    const me = auth.currentUser.uid;
    const fr = await db.collection("friendships").where("members", "array-contains", me).get();
    state.friends = fr.docs.map((d) => ({ id: d.id, ...d.data() }));
    const req = await db.collection("friendRequests").where("to", "==", me).where("status", "==", "pending").get();
    state.requests = req.docs.map((d) => ({ id: d.id, ...d.data() }));
  }

  async function openFriends() {
    state.view = "friends"; state.serverId = null; state.channelId = null; state.dmId = null;
    stopMsg();
    $("#composer").hidden = true;
    $("#voice-panel").classList.add("hidden");
    $("#messages").classList.remove("hidden");
    $("#members-panel").classList.add("hidden");
    await loadFriends();
    sideHome();
    setHead("Znajomi", "Zaproszenia i DM");
    const me = auth.currentUser.uid;
    $("#messages").innerHTML = `<div class="stack" style="max-width:520px">
      <div class="auth-card"><input id="friend-username" placeholder="Nick"/><button class="btn primary" id="btn-add-friend">Zaproś</button></div>
      <div class="auth-card" id="req-box"></div>
      <div class="auth-card" id="fr-box"></div>
    </div>`;
    const incoming = state.requests.filter((r) => r.to === me);
    $("#req-box").innerHTML = `<h3>Oczekujące</h3>` + (incoming.map((r) => `<div class="list-row"><span>${escapeHtml(r.fromUsername || "")}</span><button class="btn primary" data-acc="${r.id}">OK</button></div>`).join("") || `<div class="muted">Brak</div>`);
    $("#fr-box").innerHTML = `<h3>Znajomi</h3>` + (state.friends.map((f) => {
      const other = f.members.find((x) => x !== me);
      return `<div class="list-row"><span>${escapeHtml(f.names?.[other] || other)}</span><button class="btn" data-msg="${other}">Napisz</button></div>`;
    }).join("") || `<div class="muted">Pusto</div>`);
    $("#btn-add-friend").onclick = async () => {
      const name = $("#friend-username").value.trim();
      const u = await db.collection("usernames").doc(name.toLowerCase()).get();
      if (!u.exists) return toast("Nie ma takiego nicku");
      await db.collection("friendRequests").add({ from: me, fromUsername: Auth.profile().username, to: u.data().uid, status: "pending", createdAt: firebase.firestore.FieldValue.serverTimestamp() });
      toast("Wysłane");
    };
    $$("[data-acc]").forEach((b) => (b.onclick = async () => {
      const snap = await db.collection("friendRequests").doc(b.dataset.acc).get();
      const r = snap.data();
      const members = [r.from, r.to].sort();
      const other = members.find((x) => x !== me);
      const op = await getProfile(other);
      await db.collection("friendships").doc(members.join("_")).set({ members, names: { [me]: Auth.profile().username, [other]: op?.username || "" } });
      await snap.ref.update({ status: "accepted" });
      openFriends();
    }));
    $$("[data-msg]").forEach((b) => (b.onclick = () => startDm(b.dataset.msg)));
    renderRail();
  }

  async function startDm(other) {
    const members = [auth.currentUser.uid, other].sort();
    const id = "dm_" + members.join("_");
    await db.collection("dms").doc(id).set({ members, updatedAt: firebase.firestore.FieldValue.serverTimestamp() }, { merge: true });
    await loadDms();
    openDm(id);
  }

  async function joinByCode(code) {
    const q = await db.collection("servers").where("inviteCode", "==", code).limit(1).get();
    if (q.empty) return toast("Zły kod");
    const doc = q.docs[0];
    await doc.ref.collection("members").doc(auth.currentUser.uid).set({ role: "member", joinedAt: firebase.firestore.FieldValue.serverTimestamp() });
    await loadServers();
    openServer(doc.id);
  }

  function createServer() {
    openModal("Nowy serwer", `<input id="srv-name" placeholder="Nazwa"/><label><input type="checkbox" id="srv-private"/> Prywatny</label><button class="btn primary" id="do-srv">Utwórz</button>`);
    $("#do-srv").onclick = async () => {
      const name = $("#srv-name").value.trim();
      if (!name) return;
      const ref = db.collection("servers").doc();
      const code = inviteCode();
      await ref.set({ name, isPrivate: $("#srv-private").checked, ownerId: auth.currentUser.uid, inviteCode: code, createdAt: firebase.firestore.FieldValue.serverTimestamp() });
      await ref.collection("members").doc(auth.currentUser.uid).set({ role: "owner" });
      await ref.collection("channels").add({ name: "ogolny", type: "text" });
      await ref.collection("channels").add({ name: "rozmowa", type: "voice" });
      closeModal();
      await loadServers();
      openServer(ref.id);
    };
  }

  async function sendMessage(e) {
    e?.preventDefault();
    const text = $("#message-input").value.trim();
    if (!text) return;
    const payload = { text, authorId: auth.currentUser.uid, createdAt: firebase.firestore.FieldValue.serverTimestamp() };
    if (state.channelId && state.view === "server") { payload.channelId = state.channelId; payload.serverId = state.serverId; }
    else if (state.dmId) payload.dmId = state.dmId;
    else return;
    await db.collection("messages").add(payload);
    $("#message-input").value = "";
    if (state.tts) speak(text);
  }

  function openSettings() {
    const p = Auth.profile();
    openModal("Ustawienia", `
      <div class="profile-banner" style="${p.banner ? `background-image:url(${p.banner})` : ""}"></div>
      <div class="profile-row"><img src="${escapeHtml(avatarUrl(p))}"/><div><strong>${escapeHtml(p.username || "")}</strong><div class="muted">${escapeHtml(p.email || "")}</div></div></div>
      <label>Bio<textarea id="set-bio">${escapeHtml(p.bio || "")}</textarea></label>
      <label>PFP<input type="file" id="set-pfp" accept="image/*"/></label>
      <label>Banner<input type="file" id="set-banner" accept="image/*"/></label>
      <button class="btn primary" id="save-profile">Zapisz profil</button>
      ${p.hasPassword ? `<p class="muted">Hasło jest ustawione.</p>` : `<input type="password" id="set-pass" placeholder="Nowe hasło, min 8"/><button class="btn" id="btn-set-pass">Ustaw hasło</button>`}
      ${(p.providers || []).includes("google.com") ? `<p class="muted">Google podpięte.</p>` : `<button class="btn" id="btn-link-google">Połącz Google</button>`}`);
    $("#save-profile").onclick = async () => {
      const updates = { bio: $("#set-bio").value.slice(0, 160) };
      if ($("#set-pfp").files[0]) updates.pfp = await uploadUserImage(auth.currentUser.uid, "pfp", $("#set-pfp").files[0]);
      if ($("#set-banner").files[0]) updates.banner = await uploadUserImage(auth.currentUser.uid, "banner", $("#set-banner").files[0]);
      await db.collection("users").doc(auth.currentUser.uid).set(updates, { merge: true });
      await Auth.refreshProfile();
      state.cache[auth.currentUser.uid] = Auth.profile();
      renderUserBar();
      closeModal();
      toast("Zapisane");
    };
    $("#btn-set-pass") && ($("#btn-set-pass").onclick = async () => { await Auth.setPassword($("#set-pass").value); toast("Hasło ustawione"); closeModal(); });
    $("#btn-link-google") && ($("#btn-link-google").onclick = async () => { await Auth.linkGoogle(); toast("Google połączone"); closeModal(); });
  }

  async function openAdmin() {
    if (!Auth.profile()?.isAdmin) return toast("Brak uprawnień");
    const snap = await db.collection("users").limit(80).get();
    setHead("Admin", "Użytkownicy");
    $("#composer").hidden = true;
    stopMsg();
    $("#messages").innerHTML = snap.docs.map((d) => {
      const u = d.data();
      return `<div class="list-row"><span>${escapeHtml(u.username || d.id)}</span><span>
        <button class="btn danger" data-pfp="${d.id}">Usuń PFP</button>
        <button class="btn danger" data-ban="${d.id}">Usuń banner</button>
        <button class="btn" data-adm="${d.id}">Admin</button></span></div>`;
    }).join("");
    $$("[data-pfp]").forEach((b) => (b.onclick = async () => { await db.collection("users").doc(b.dataset.pfp).set({ pfp: null }, { merge: true }); toast("PFP usunięte"); }));
    $$("[data-ban]").forEach((b) => (b.onclick = async () => { await db.collection("users").doc(b.dataset.ban).set({ banner: null }, { merge: true }); toast("Banner usunięty"); }));
    $$("[data-adm]").forEach((b) => (b.onclick = async () => { await db.collection("users").doc(b.dataset.adm).set({ isAdmin: true }, { merge: true }); toast("Admin nadany"); }));
  }

  async function loadServers() {
    const me = auth.currentUser.uid;
    const all = await db.collection("servers").get();
    const mine = [];
    for (const doc of all.docs) {
      const mem = await doc.ref.collection("members").doc(me).get();
      if (mem.exists) mine.push({ id: doc.id, ...doc.data() });
    }
    state.servers = mine;
    renderRail();
  }

  async function loadDms() {
    const snap = await db.collection("dms").where("members", "array-contains", auth.currentUser.uid).get();
    state.dms = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  }

  async function enterApp() {
    await Auth.refreshProfile();
    if (!Auth.profile()?.username) { show("username-gate"); return; }
    show("app");
    renderUserBar();
    await Promise.all([loadServers(), loadDms()]);
    sideHome();
    setHead("Vrolyth", "Wybierz serwer albo znajomych");
    $("#messages").innerHTML = `<div class="empty">Jesteś w środku. Firebase musi mieć włączone Auth, Firestore i reguły.</div>`;
    $("#composer").hidden = true;
    const inv = new URLSearchParams(location.search).get("invite");
    if (inv) await joinByCode(inv.toUpperCase());
  }

  $$(".tab").forEach((t) => (t.onclick = () => {
    $$(".tab").forEach((x) => x.classList.remove("active"));
    t.classList.add("active");
    $("#form-login").classList.toggle("hidden", t.dataset.tab !== "login");
    $("#form-register").classList.toggle("hidden", t.dataset.tab !== "register");
  }));
  $("#form-login").onsubmit = async (e) => {
    e.preventDefault();
    try { await Auth.loginEmail($("#login-email").value.trim(), $("#login-password").value); }
    catch (err) { $("#login-error").textContent = err.message; }
  };
  $("#form-register").onsubmit = async (e) => {
    e.preventDefault();
    try { await Auth.registerEmail($("#reg-username").value.trim(), $("#reg-email").value.trim(), $("#reg-password").value); }
    catch (err) { $("#reg-error").textContent = err.message; }
  };
  $("#btn-google").onclick = async () => { try { await Auth.loginGoogle(); } catch (e) { toast(e.message); } };
  $("#btn-save-username").onclick = async () => {
    try {
      await Auth.claimUsername(auth.currentUser.uid, $("#gate-username").value.trim(), { email: auth.currentUser.email || "" });
      await enterApp();
    } catch (e) { $("#gate-error").textContent = e.message; }
  };
  $("#btn-add-server").onclick = createServer;
  $("#btn-home").onclick = () => { state.serverId = null; state.channelId = null; stopMsg(); $("#composer").hidden = true; $("#voice-panel").classList.add("hidden"); $("#members-panel").classList.add("hidden"); sideHome(); setHead("Dom", "Znajomi i DM"); renderRail(); };
  $("#btn-settings").onclick = openSettings;
  $("#btn-theme").onclick = () => setTheme(document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark");
  $("#composer").onsubmit = sendMessage;
  $("#btn-tts-toggle").onclick = () => { state.tts = !state.tts; $("#btn-tts-toggle").classList.toggle("on", state.tts); };
  $("#btn-mute").onclick = () => { const m = Voice.toggleMute(); $("#btn-mute").textContent = m ? "Włącz" : "Mikrofon"; };
  $("#btn-leave-call").onclick = async () => { await Voice.leave(); $("#voice-panel").classList.add("hidden"); };
  $("#modal-close").onclick = closeModal;

  initTheme();
  auth.onAuthStateChanged(async (user) => {
    if (!user) { show("auth-screen"); return; }
    try {
      await Auth.ensureUserDoc(user);
      await Auth.refreshProfile();
      if (!Auth.profile()?.username) show("username-gate");
      else await enterApp();
    } catch (e) {
      console.error(e);
      toast("Firestore odrzuciło zapytanie. Wklej reguły i włącz bazę.");
      show("auth-screen");
    }
  });
})();
