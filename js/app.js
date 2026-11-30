(() => {
  const state = {
    view: "home",
    serverId: null,
    channelId: null,
    dmId: null,
    servers: [],
    channels: [],
    members: [],
    friends: [],
    requests: [],
    dms: [],
    tts: false,
    unsubMsg: null,
    unsubCh: null,
    cache: {},
  };

  const show = (id) => ["boot", "auth-screen", "username-gate", "app"].forEach((x) => {
    const el = document.getElementById(x);
    if (el) el.classList.toggle("hidden", x !== id);
  });

  function closeNav() {
    $("#app")?.classList.remove("drawer-open");
    const bd = $("#nav-backdrop");
    if (bd) bd.hidden = true;
  }

  function openNav() {
    $("#app")?.classList.add("drawer-open");
    const bd = $("#nav-backdrop");
    if (bd) bd.hidden = false;
  }

  function closeMembers() {
    $("#app")?.classList.remove("members-open");
    $("#members-panel")?.classList.add("hidden");
    const bd = $("#members-backdrop");
    if (bd) bd.hidden = true;
  }

  function openMembersPanel() {
    $("#members-panel")?.classList.remove("hidden");
    $("#app")?.classList.add("members-open");
    const bd = $("#members-backdrop");
    if (bd && window.matchMedia("(max-width: 900px)").matches) bd.hidden = false;
  }

  function setChatOpen(open) {
    $("#app")?.classList.toggle("chat-open", !!open);
    $("#btn-back")?.classList.toggle("hidden", !open);
    if (open) closeNav();
  }

  function setMembersVisible(on) {
    $("#app")?.classList.toggle("has-members", !!on);
    $("#btn-members")?.classList.toggle("hidden", !on);
    if (!on) closeMembers();
    else if (!window.matchMedia("(max-width: 900px)").matches) {
      $("#members-panel")?.classList.remove("hidden");
    } else {
      $("#members-panel")?.classList.add("hidden");
    }
  }

  async function getProfile(uid) {
    if (!uid) return null;
    if (state.cache[uid]) return state.cache[uid];
    try {
      const snap = await db.collection("users").doc(uid).get();
      if (!snap.exists) {
        state.cache[uid] = { id: uid, username: "Użytkownik" };
        return state.cache[uid];
      }
      state.cache[uid] = { id: uid, ...snap.data() };
      return state.cache[uid];
    } catch (e) {
      console.warn(e);
      return { id: uid, username: "Użytkownik" };
    }
  }

  function renderUserBar() {
    const p = Auth.profile();
    const el = $("#user-bar");
    if (!el) return;
    el.innerHTML = `<img src="${escapeHtml(avatarUrl(p))}" alt=""/>
      <div class="meta"><div>${escapeHtml(p?.username || "")}</div>
      <div class="muted" style="font-size:.75rem">${escapeHtml(p?.email || "")}</div></div>
      <button type="button" class="icon-btn" id="btn-logout" title="Wyloguj" aria-label="Wyloguj">${svgIcon("logout")}</button>`;
    $("#btn-logout").onclick = () => auth.signOut();
  }

  function renderRail() {
    const list = $("#server-list");
    if (!list) return;
    list.innerHTML = state.servers.map((s) =>
      `<button type="button" class="server-btn ${state.serverId === s.id ? "active" : ""}" data-sid="${s.id}" title="${escapeHtml(s.name)}">${escapeHtml((s.name || "?").charAt(0).toUpperCase())}</button>`
    ).join("");
    $$("[data-sid]").forEach((b) => (b.onclick = () => openServer(b.dataset.sid)));
    $("#btn-home")?.classList.toggle("active", !state.serverId);
  }

  async function renderDmList() {
    const box = $("#dm-list");
    if (!box) return;
    const me = auth.currentUser?.uid;
    if (!me) return;
    const rows = await Promise.all(state.dms.map(async (d) => {
      const other = (d.members || []).find((x) => x !== me);
      const p = await getProfile(other);
      return `<button type="button" class="nav-item ${state.dmId === d.id ? "active" : ""}" data-dm="${d.id}"><img src="${escapeHtml(avatarUrl(p))}" alt=""/><span>${escapeHtml(p?.username || "Rozmowa")}</span></button>`;
    }));
    box.innerHTML = rows.join("") || `<div class="empty" style="padding:1rem">Brak prywatnych rozmów</div>`;
    $$("[data-dm]").forEach((b) => (b.onclick = () => openDm(b.dataset.dm)));
  }

  function sideHome() {
    $("#side-title").textContent = "Dom";
    $("#side-body").innerHTML = `
      <button class="nav-item" id="nav-friends">${svgIcon("users")}<span>Znajomi</span></button>
      <button class="nav-item" id="nav-join">${svgIcon("door")}<span>Dołącz kodem</span></button>
      ${Auth.profile()?.isAdmin ? `<button class="nav-item" id="nav-admin">${svgIcon("shield")}<span>Administracja</span></button>` : ""}
      <div class="nav-section">Wiadomości prywatne</div>
      <div id="dm-list"></div>`;
    $("#nav-friends").onclick = openFriends;
    $("#nav-join").onclick = () => {
      openModal("Dołącz do serwera", `<label>Kod zaproszenia<input id="join-code" placeholder="np. ABC123" spellcheck="false"/></label><button class="btn primary" id="do-join">Dołącz</button>`);
      $("#do-join").onclick = async () => {
        const code = $("#join-code").value.trim().toUpperCase();
        closeModal();
        await joinByCode(code);
      };
    };
    if ($("#nav-admin")) $("#nav-admin").onclick = openAdmin;
    renderDmList();
  }

  function setHead(title, sub, actions = "") {
    $("#channel-title").textContent = title;
    $("#channel-sub").textContent = sub || "";
    $("#main-actions").innerHTML = actions;
  }

  function emptyState(title, text) {
    return `<div class="empty"><div class="empty-icon">${svgIcon("message", 26)}</div><strong>${escapeHtml(title)}</strong><span>${escapeHtml(text)}</span></div>`;
  }

  function stopMsg() {
    if (state.unsubMsg) { try { state.unsubMsg(); } catch (_) {} state.unsubMsg = null; }
  }

  function stopCh() {
    if (state.unsubCh) { try { state.unsubCh(); } catch (_) {} state.unsubCh = null; }
  }

  function paintMsgs(docs) {
    const me = auth.currentUser?.uid;
    const box = $("#messages");
    if (!box) return;
    if (!docs.length) {
      box.innerHTML = emptyState("Brak wiadomości", "Napisz pierwszą.");
      return;
    }
    let html = "";
    let prev = null;
    let lastDay = "";
    docs.forEach((m) => {
      const day = dayKey(m.createdAt);
      if (day && day !== lastDay) {
        html += `<div class="day-sep">${escapeHtml(dayLabel(m.createdAt))}</div>`;
        lastDay = day;
        prev = null;
      }
      const grouped = !!(prev && prev.authorId === m.authorId && tsMs(m.createdAt) - tsMs(prev.createdAt) < 5 * 60 * 1000);
      const a = state.cache[m.authorId];
      const mine = m.authorId === me;
      html += `<article class="msg ${mine ? "me" : ""} ${grouped ? "grouped" : ""}" data-mid="${escapeHtml(m.id)}">
        <div class="msg-meta"><img src="${escapeHtml(avatarUrl(a))}" alt=""/><strong>${escapeHtml(a?.username || "…")}</strong><span>${escapeHtml(timeFmt(m.createdAt))}</span></div>
        <div class="msg-body">${escapeHtml(m.text || "")}</div>
        <button type="button" class="icon-btn btn-tts" data-mid="${escapeHtml(m.id)}" title="Czytaj" aria-label="Czytaj">${svgIcon("speaker", 14)}</button>
      </article>`;
      prev = m;
    });
    box.innerHTML = html;
    const byId = Object.fromEntries(docs.map((d) => [d.id, d]));
    $$(".btn-tts", box).forEach((b) => {
      b.onclick = () => { const m = byId[b.dataset.mid]; if (m?.text) speak(m.text); };
    });
    box.scrollTop = box.scrollHeight;
  }

  function listen(q) {
    stopMsg();
    state.unsubMsg = q.onSnapshot(async (snap) => {
      const docs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      await Promise.all([...new Set(docs.map((d) => d.authorId).filter(Boolean))].map(getProfile));
      paintMsgs(docs);
    }, (err) => {
      console.error(err);
      toast(friendlyError(err, "Nie udało się wczytać wiadomości."));
    });
  }

  function sideServer(server) {
    if (!server) return;
    $("#side-title").textContent = server.name;
    const item = (c) => `<button class="nav-item ${state.channelId === c.id ? "active" : ""}" data-ch="${c.id}">${c.type === "voice" ? svgIcon("headset") : svgIcon("hash")}<span>${escapeHtml(c.name || "")}</span></button>`;
    $("#side-body").innerHTML = `<div class="nav-section">Kanały</div>${state.channels.map(item).join("") || `<div class="muted" style="padding:.6rem">Brak kanałów</div>`}
      <button class="nav-item" id="btn-invite">${svgIcon("copy")}<span>Kopiuj zaproszenie</span></button>
      <button class="nav-item" id="btn-new-ch">${svgIcon("plus")}<span>Nowy kanał</span></button>`;
    $$("[data-ch]").forEach((b) => (b.onclick = () => openChannel(b.dataset.ch)));
    $("#btn-invite").onclick = async () => {
      try {
        if (server.ownerId === auth.currentUser.uid && server.inviteCode) {
          await db.collection("invites").doc(server.inviteCode).set({ serverId: server.id }, { merge: true });
        }
      } catch (_) {}
      const link = `${location.origin}${location.pathname}?invite=${encodeURIComponent(server.inviteCode || "")}`;
      try { await navigator.clipboard.writeText(link); toast("Skopiowano zaproszenie"); }
      catch { toast(server.inviteCode || "Brak kodu"); }
    };
    $("#btn-new-ch").onclick = () => {
      openModal("Nowy kanał", `<label>Nazwa<input id="ch-name" maxlength="40"/></label>
        <label>Typ<select id="ch-type"><option value="text">Tekstowy</option><option value="voice">Głosowy</option></select></label>
        <button class="btn primary" id="do-ch">Utwórz</button>`);
      $("#do-ch").onclick = async () => {
        const name = $("#ch-name").value.trim() || "nowy";
        try {
          await db.collection("servers").doc(server.id).collection("channels").add({ name, type: $("#ch-type").value });
          closeModal();
        } catch (e) { toast(friendlyError(e, "Nie udało się utworzyć kanału.")); }
      };
    };
  }

  async function openChannel(id) {
    state.view = "server";
    state.channelId = id;
    state.dmId = null;
    const ch = state.channels.find((c) => c.id === id);
    const server = state.servers.find((s) => s.id === state.serverId);
    const voice = ch?.type === "voice";
    $("#composer").hidden = voice;
    $("#messages").classList.toggle("hidden", voice);
    $("#voice-panel").classList.toggle("hidden", !voice);
    setMembersVisible(true);
    setChatOpen(true);
    setHead((voice ? "" : "# ") + (ch?.name || ""), server?.name || "", voice ? `<button class="btn primary" id="btn-join-voice">${svgIcon("headset")} Dołącz</button>` : "");
    sideServer(server);
    renderRail();
    if (!voice) {
      listen(db.collection("messages").where("channelId", "==", id).orderBy("createdAt", "asc").limit(200));
    } else {
      stopMsg();
      $("#voice-grid").innerHTML = emptyState("Kanał głosowy", "Dołącz, aby rozmawiać.");
      $("#btn-join-voice").onclick = async () => {
        try {
          const room = `voice_${id}`;
          const snap = await db.collection("callRooms").doc(room).get();
          await Voice.join(room, auth.currentUser.uid, snap.data()?.members || []);
          $("#voice-panel").classList.remove("hidden");
          renderVoiceGrid([auth.currentUser.uid, ...(snap.data()?.members || [])]);
          toast("Dołączono do rozmowy");
        } catch (e) { toast(friendlyError(e, "Nie udało się dołączyć do rozmowy.")); }
      };
    }
  }

  async function renderVoiceGrid(uids) {
    const unique = [...new Set(uids.filter(Boolean))];
    await Promise.all(unique.map(getProfile));
    $("#voice-grid").innerHTML = unique.map((id) => {
      const p = state.cache[id] || Auth.profile();
      return `<div class="voice-tile"><img src="${escapeHtml(avatarUrl(p))}" alt=""/><div class="name">${escapeHtml(p?.username || "Użytkownik")}</div></div>`;
    }).join("");
  }

  async function openServer(id) {
    state.view = "server";
    state.serverId = id;
    state.dmId = null;
    const server = state.servers.find((s) => s.id === id);
    if (!server) return;
    stopCh();
    closeMembers();
    state.unsubCh = db.collection("servers").doc(id).collection("channels").onSnapshot((snap) => {
      const current = state.servers.find((s) => s.id === id);
      if (state.serverId !== id || !current) return;
      state.channels = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      if (state.channelId && state.channels.some((c) => c.id === state.channelId)) sideServer(current);
      else if (!state.channelId && state.channels[0] && !window.matchMedia("(max-width: 900px)").matches) openChannel(state.channels[0].id);
      else sideServer(current);
    }, (err) => toast(friendlyError(err, "Nie udało się wczytać kanałów.")));
    try {
      const mem = await db.collection("servers").doc(id).collection("members").get();
      state.members = mem.docs.map((d) => ({ id: d.id, ...d.data() }));
      await Promise.all(state.members.map((m) => getProfile(m.id)));
      $("#members-list").innerHTML = state.members.map((m) => {
        const p = state.cache[m.id];
        return `<div class="member-row"><img src="${escapeHtml(avatarUrl(p))}" alt=""/><span>${escapeHtml(p?.username || m.id)}</span><span class="role">${escapeHtml(m.role || "")}</span></div>`;
      }).join("") || `<div class="muted" style="padding:.6rem">Brak członków</div>`;
    } catch (e) {
      console.warn(e);
    }
    renderRail();
    sideServer(server);
    setMembersVisible(false);
    if (window.matchMedia("(max-width: 900px)").matches) {
      state.channelId = null;
      stopMsg();
      $("#composer").hidden = true;
      setChatOpen(false);
      closeNav();
    } else if (state.channels[0]) {
      openChannel(state.channels[0].id);
    }
  }

  async function openDm(id) {
    state.view = "dm";
    state.dmId = id;
    state.serverId = null;
    state.channelId = null;
    stopCh();
    $("#composer").hidden = false;
    $("#messages").classList.remove("hidden");
    $("#voice-panel").classList.add("hidden");
    setMembersVisible(false);
    setChatOpen(true);
    const dm = state.dms.find((d) => d.id === id);
    if (!dm) return;
    const other = (dm.members || []).find((x) => x !== auth.currentUser.uid);
    const p = await getProfile(other);
    setHead(p?.username || "Rozmowa", "Wiadomość prywatna", `<button class="btn" id="btn-call">${svgIcon("phone")} Zadzwoń</button>`);
    sideHome();
    renderRail();
    $("#btn-call").onclick = async () => {
      try {
        await Voice.join("dm_" + id, auth.currentUser.uid, dm.members);
        $("#voice-panel").classList.remove("hidden");
        await renderVoiceGrid(dm.members);
        toast("Rozmowa głosowa");
      } catch (e) { toast(friendlyError(e, "Nie udało się rozpocząć rozmowy.")); }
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
    state.view = "friends";
    state.serverId = null;
    state.channelId = null;
    state.dmId = null;
    stopMsg();
    stopCh();
    $("#composer").hidden = true;
    $("#voice-panel").classList.add("hidden");
    $("#messages").classList.remove("hidden");
    setMembersVisible(false);
    setChatOpen(true);
    try { await loadFriends(); } catch (e) { toast(friendlyError(e, "Nie udało się wczytać znajomych.")); }
    sideHome();
    renderRail();
    setHead("Znajomi", "Zaproszenia i rozmowy");
    const me = auth.currentUser.uid;
    $("#messages").innerHTML = `<div class="friends-wrap">
      <div class="auth-card"><label>Dodaj znajomego<input id="friend-username" placeholder="Nick" spellcheck="false"/></label><button class="btn primary" id="btn-add-friend">Wyślij zaproszenie</button></div>
      <div class="auth-card" id="req-box"></div>
      <div class="auth-card" id="fr-box"></div>
    </div>`;
    const incoming = state.requests.filter((r) => r.to === me);
    $("#req-box").innerHTML = `<h3>Oczekujące</h3>` + (incoming.map((r) =>
      `<div class="list-row"><span>${escapeHtml(r.fromUsername || "")}</span><span class="actions"><button class="btn primary" data-acc="${r.id}">Akceptuj</button><button class="btn" data-rej="${r.id}">Odrzuć</button></span></div>`
    ).join("") || `<div class="muted">Brak zaproszeń</div>`);
    $("#fr-box").innerHTML = `<h3>Znajomi</h3>` + (state.friends.map((f) => {
      const other = (f.members || []).find((x) => x !== me);
      return `<div class="list-row"><span>${escapeHtml(f.names?.[other] || other)}</span><button class="btn" data-msg="${other}">Napisz</button></div>`;
    }).join("") || `<div class="muted">Nie masz jeszcze znajomych</div>`);
    $("#btn-add-friend").onclick = async () => {
      const name = $("#friend-username").value.trim();
      if (!name) return;
      try {
        const u = await db.collection("usernames").doc(name.toLowerCase()).get();
        if (!u.exists) return toast("Nie ma takiego nicku");
        const to = u.data().uid;
        if (to === me) return toast("To Twoje konto");
        if (state.friends.some((f) => (f.members || []).includes(to))) return toast("Już jesteście znajomymi");
        await db.collection("friendRequests").add({
          from: me,
          fromUsername: Auth.profile().username,
          to,
          status: "pending",
          createdAt: firebase.firestore.FieldValue.serverTimestamp(),
        });
        toast("Zaproszenie wysłane");
        $("#friend-username").value = "";
      } catch (e) { toast(friendlyError(e, "Nie udało się wysłać zaproszenia.")); }
    };
    $$("[data-acc]").forEach((b) => (b.onclick = async () => {
      try {
        const snap = await db.collection("friendRequests").doc(b.dataset.acc).get();
        const r = snap.data();
        const members = [r.from, r.to].sort();
        const other = members.find((x) => x !== me);
        const op = await getProfile(other);
        await db.collection("friendships").doc(members.join("_")).set({
          members,
          names: { [me]: Auth.profile().username, [other]: op?.username || "" },
        });
        await snap.ref.update({ status: "accepted" });
        openFriends();
      } catch (e) { toast(friendlyError(e, "Nie udało się zaakceptować.")); }
    }));
    $$("[data-rej]").forEach((b) => (b.onclick = async () => {
      try {
        await db.collection("friendRequests").doc(b.dataset.rej).update({ status: "rejected" });
        openFriends();
      } catch (e) { toast(friendlyError(e, "Nie udało się odrzucić.")); }
    }));
    $$("[data-msg]").forEach((b) => (b.onclick = () => startDm(b.dataset.msg)));
  }

  async function startDm(other) {
    const members = [auth.currentUser.uid, other].sort();
    const id = "dm_" + members.join("_");
    try {
      await db.collection("dms").doc(id).set({ members, updatedAt: firebase.firestore.FieldValue.serverTimestamp() }, { merge: true });
      await loadDms();
      openDm(id);
    } catch (e) { toast(friendlyError(e, "Nie udało się otworzyć rozmowy.")); }
  }

  async function rememberServer(serverId) {
    const me = auth.currentUser.uid;
    try {
      await db.collection("users").doc(me).set({
        serverIds: firebase.firestore.FieldValue.arrayUnion(serverId),
      }, { merge: true });
      if (Auth.profile()) {
        const ids = new Set(Auth.profile().serverIds || []);
        ids.add(serverId);
        Auth.profile().serverIds = [...ids];
      }
    } catch (_) {}
  }

  async function joinByCode(code) {
    if (!code) return toast("Podaj kod zaproszenia");
    try {
      let serverId = null;
      try {
        const inv = await db.collection("invites").doc(code).get();
        if (inv.exists) serverId = inv.data().serverId;
      } catch (_) {}
      if (!serverId) {
        const q = await db.collection("servers").where("inviteCode", "==", code).limit(1).get();
        if (q.empty) return toast("Nieprawidłowy kod");
        serverId = q.docs[0].id;
      }
      const ref = db.collection("servers").doc(serverId);
      const doc = await ref.get();
      if (!doc.exists) return toast("Nieprawidłowy kod");
      await ref.collection("members").doc(auth.currentUser.uid).set({
        role: "member",
        uid: auth.currentUser.uid,
        joinedAt: firebase.firestore.FieldValue.serverTimestamp(),
      });
      await rememberServer(serverId);
      await loadServers();
      openServer(serverId);
    } catch (e) { toast(friendlyError(e, "Nie udało się dołączyć.")); }
  }

  function createServer() {
    openModal("Nowy serwer", `<label>Nazwa<input id="srv-name" placeholder="Nazwa serwera" maxlength="40"/></label>
      <label style="display:flex;align-items:center;gap:.5rem;flex-direction:row"><input type="checkbox" id="srv-private" style="width:auto"/> Prywatny</label>
      <button class="btn primary" id="do-srv">Utwórz</button>`);
    $("#do-srv").onclick = async () => {
      const name = $("#srv-name").value.trim();
      if (!name) return;
      try {
        const ref = db.collection("servers").doc();
        const code = inviteCode();
        const me = auth.currentUser.uid;
        await ref.set({
          name,
          isPrivate: $("#srv-private").checked,
          ownerId: me,
          inviteCode: code,
          createdAt: firebase.firestore.FieldValue.serverTimestamp(),
        });
        await ref.collection("members").doc(me).set({ role: "owner", uid: me, joinedAt: firebase.firestore.FieldValue.serverTimestamp() });
        await ref.collection("channels").add({ name: "ogólny", type: "text" });
        await ref.collection("channels").add({ name: "rozmowa", type: "voice" });
        try { await db.collection("invites").doc(code).set({ serverId: ref.id }); } catch (_) {}
        await rememberServer(ref.id);
        closeModal();
        await loadServers();
        openServer(ref.id);
      } catch (e) { toast(friendlyError(e, "Nie udało się utworzyć serwera.")); }
    };
  }

  async function sendMessage(e) {
    e?.preventDefault();
    const input = $("#message-input");
    const text = input.value.trim();
    if (!text) return;
    if (text.length > 4000) return toast("Wiadomość jest za długa.");
    const payload = {
      text,
      authorId: auth.currentUser.uid,
      createdAt: firebase.firestore.FieldValue.serverTimestamp(),
    };
    if (state.channelId && state.view === "server") {
      payload.channelId = state.channelId;
      payload.serverId = state.serverId;
    } else if (state.dmId) payload.dmId = state.dmId;
    else return;
    try {
      await db.collection("messages").add(payload);
      input.value = "";
      input.style.height = "auto";
      if (state.tts) speak(text);
    } catch (err) {
      toast(friendlyError(err, "Nie udało się wysłać wiadomości."));
    }
  }

  function openSettings() {
    const p = Auth.profile() || {};
    openModal("Ustawienia", `
      <div class="profile-banner" id="set-banner-preview"></div>
      <div class="profile-row"><img id="set-pfp-preview" src="${escapeHtml(avatarUrl(p))}" alt=""/><div><strong>${escapeHtml(p.username || "")}</strong><div class="muted">${escapeHtml(p.email || "")}</div></div></div>
      <label>O sobie<textarea id="set-bio" maxlength="160">${escapeHtml(p.bio || "")}</textarea></label>
      <label>Zdjęcie profilowe<input type="file" id="set-pfp" accept="image/jpeg,image/png,image/webp,image/gif"/></label>
      <label>Banner<input type="file" id="set-banner" accept="image/jpeg,image/png,image/webp,image/gif"/></label>
      <button class="btn primary" id="save-profile">Zapisz profil</button>
      ${p.hasPassword ? `<p class="muted">Hasło jest ustawione.</p>` : `<label>Nowe hasło<input type="password" id="set-pass" placeholder="Min. 8 znaków" minlength="8"/></label><button class="btn" id="btn-set-pass">Ustaw hasło</button>`}
      ${(p.providers || []).includes("google.com") ? `<p class="muted">Konto Google jest połączone.</p>` : `<button class="btn" id="btn-link-google">Połącz konto Google</button>`}`);
    const ban = $("#set-banner-preview");
    if (p.banner) ban.style.backgroundImage = `url("${String(p.banner).replace(/"/g, "")}")`;
    $("#set-pfp").onchange = () => {
      const f = $("#set-pfp").files[0];
      if (f) $("#set-pfp-preview").src = URL.createObjectURL(f);
    };
    $("#set-banner").onchange = () => {
      const f = $("#set-banner").files[0];
      if (f) ban.style.backgroundImage = `url("${URL.createObjectURL(f)}")`;
    };
    $("#save-profile").onclick = async () => {
      const btn = $("#save-profile");
      btn.disabled = true;
      try {
        const updates = { bio: $("#set-bio").value.slice(0, 160) };
        if ($("#set-pfp").files[0]) updates.pfp = await uploadUserImage(auth.currentUser.uid, "pfp", $("#set-pfp").files[0]);
        if ($("#set-banner").files[0]) updates.banner = await uploadUserImage(auth.currentUser.uid, "banner", $("#set-banner").files[0]);
        await db.collection("users").doc(auth.currentUser.uid).set(updates, { merge: true });
        await Auth.refreshProfile();
        state.cache[auth.currentUser.uid] = Auth.profile();
        renderUserBar();
        closeModal();
        toast("Profil zapisany");
      } catch (e) {
        toast(friendlyError(e, "Nie udało się zapisać profilu."));
        btn.disabled = false;
      }
    };
    if ($("#btn-set-pass")) $("#btn-set-pass").onclick = async () => {
      try { await Auth.setPassword($("#set-pass").value); toast("Hasło ustawione"); closeModal(); }
      catch (e) { toast(friendlyError(e, "Nie udało się ustawić hasła.")); }
    };
    if ($("#btn-link-google")) $("#btn-link-google").onclick = async () => {
      try { await Auth.linkGoogle(); toast("Połączono konto Google"); closeModal(); }
      catch (e) { toast(friendlyError(e, "Nie udało się połączyć konta Google.")); }
    };
  }

  async function openAdmin() {
    if (!Auth.profile()?.isAdmin) return toast("Brak uprawnień");
    state.view = "admin";
    state.serverId = null;
    state.channelId = null;
    state.dmId = null;
    setMembersVisible(false);
    setChatOpen(true);
    setHead("Administracja", "Użytkownicy");
    $("#composer").hidden = true;
    stopMsg();
    stopCh();
    try {
      const snap = await db.collection("users").limit(80).get();
      $("#messages").innerHTML = `<div class="admin-wrap auth-card">` + snap.docs.map((d) => {
        const u = d.data();
        return `<div class="list-row"><span>${escapeHtml(u.username || d.id)}</span><span class="actions">
          <button class="btn danger" data-pfp="${d.id}">Usuń zdjęcie</button>
          <button class="btn danger" data-ban="${d.id}">Usuń banner</button>
          <button class="btn" data-adm="${d.id}">Nadaj admina</button></span></div>`;
      }).join("") + `</div>`;
      $$("[data-pfp]").forEach((b) => (b.onclick = async () => {
        try { await db.collection("users").doc(b.dataset.pfp).set({ pfp: null }, { merge: true }); toast("Zdjęcie usunięte"); }
        catch (e) { toast(friendlyError(e)); }
      }));
      $$("[data-ban]").forEach((b) => (b.onclick = async () => {
        try { await db.collection("users").doc(b.dataset.ban).set({ banner: null }, { merge: true }); toast("Banner usunięty"); }
        catch (e) { toast(friendlyError(e)); }
      }));
      $$("[data-adm]").forEach((b) => (b.onclick = async () => {
        try { await db.collection("users").doc(b.dataset.adm).set({ isAdmin: true }, { merge: true }); toast("Nadano uprawnienia"); }
        catch (e) { toast(friendlyError(e)); }
      }));
    } catch (e) { toast(friendlyError(e, "Nie udało się wczytać użytkowników.")); }
  }

  async function loadServers() {
    const me = auth.currentUser.uid;
    const ids = new Set(Auth.profile()?.serverIds || []);
    try {
      const cg = await db.collectionGroup("members").where("uid", "==", me).get();
      cg.docs.forEach((d) => {
        const parent = d.ref.parent.parent;
        if (parent) ids.add(parent.id);
      });
    } catch (e) { console.warn(e); }
    const servers = [];
    await Promise.all([...ids].map(async (id) => {
      try {
        const doc = await db.collection("servers").doc(id).get();
        if (doc.exists) servers.push({ id: doc.id, ...doc.data() });
      } catch (_) {}
    }));
    servers.sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""), "pl"));
    state.servers = servers;
    renderRail();
  }

  async function loadDms() {
    const snap = await db.collection("dms").where("members", "array-contains", auth.currentUser.uid).get();
    state.dms = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  }

  async function teardown() {
    stopMsg();
    stopCh();
    closeModal();
    closeNav();
    closeMembers();
    try { await Voice.leave(); } catch (_) {}
    state.view = "home";
    state.serverId = null;
    state.channelId = null;
    state.dmId = null;
    state.servers = [];
    state.channels = [];
    state.members = [];
    state.friends = [];
    state.requests = [];
    state.dms = [];
    state.cache = {};
  }

  function goHome() {
    state.view = "home";
    state.serverId = null;
    state.channelId = null;
    state.dmId = null;
    stopMsg();
    stopCh();
    $("#composer").hidden = true;
    $("#voice-panel").classList.add("hidden");
    $("#messages").classList.remove("hidden");
    setMembersVisible(false);
    setChatOpen(false);
    closeNav();
    sideHome();
    setHead("Dom", "Znajomi i wiadomości prywatne");
    $("#messages").innerHTML = emptyState("Witaj", "Wybierz rozmowę albo serwer.");
    renderRail();
  }

  function goBack() {
    if (state.serverId) {
      state.channelId = null;
      stopMsg();
      $("#composer").hidden = true;
      $("#voice-panel").classList.add("hidden");
      $("#messages").classList.remove("hidden");
      setMembersVisible(false);
      setChatOpen(false);
      closeNav();
      const server = state.servers.find((s) => s.id === state.serverId);
      sideServer(server);
      renderRail();
      return;
    }
    goHome();
  }

  async function enterApp() {
    await Auth.refreshProfile();
    if (!Auth.profile()?.username) { show("username-gate"); return; }
    show("app");
    bindStaticIcons();
    renderUserBar();
    try { await Promise.all([loadServers(), loadDms()]); }
    catch (e) { console.warn(e); }
    goHome();
    const inv = new URLSearchParams(location.search).get("invite");
    if (inv) await joinByCode(inv.toUpperCase());
  }

  function autosize(el) {
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 160) + "px";
  }

  $$(".tab").forEach((t) => (t.onclick = () => {
    $$(".tab").forEach((x) => {
      x.classList.remove("active");
      x.setAttribute("aria-selected", "false");
    });
    t.classList.add("active");
    t.setAttribute("aria-selected", "true");
    $("#form-login").classList.toggle("hidden", t.dataset.tab !== "login");
    $("#form-register").classList.toggle("hidden", t.dataset.tab !== "register");
    $("#login-error").textContent = "";
    $("#reg-error").textContent = "";
  }));

  $("#form-login").onsubmit = async (e) => {
    e.preventDefault();
    $("#login-error").textContent = "";
    try { await Auth.loginEmail($("#login-email").value.trim(), $("#login-password").value); }
    catch (err) { $("#login-error").textContent = friendlyError(err, "Nie udało się zalogować."); }
  };
  $("#form-register").onsubmit = async (e) => {
    e.preventDefault();
    $("#reg-error").textContent = "";
    try { await Auth.registerEmail($("#reg-username").value.trim(), $("#reg-email").value.trim(), $("#reg-password").value); }
    catch (err) { $("#reg-error").textContent = friendlyError(err, "Nie udało się utworzyć konta."); }
  };
  $("#btn-google").onclick = async () => {
    try { await Auth.loginGoogle(); }
    catch (e) { toast(friendlyError(e, "Nie udało się zalogować przez Google.")); }
  };
  $("#btn-save-username").onclick = async () => {
    try {
      await Auth.claimUsername(auth.currentUser.uid, $("#gate-username").value.trim(), { email: auth.currentUser.email || "" });
      await enterApp();
    } catch (e) { $("#gate-error").textContent = friendlyError(e); }
  };
  $("#btn-add-server").onclick = createServer;
  $("#btn-home").onclick = goHome;
  $("#btn-settings").onclick = openSettings;
  $("#btn-theme").onclick = () => setTheme(document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark");
  $("#composer").onsubmit = sendMessage;
  $("#message-input").addEventListener("input", (e) => autosize(e.target));
  $("#message-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      $("#composer").requestSubmit();
    }
  });
  $("#btn-tts-toggle").onclick = () => {
    state.tts = !state.tts;
    $("#btn-tts-toggle").classList.toggle("on", state.tts);
  };
  $("#btn-mute").onclick = () => {
    const m = Voice.toggleMute();
    $("#btn-mute").innerHTML = `${svgIcon(m ? "micOff" : "mic")} ${m ? "Włącz mikrofon" : "Wycisz"}`;
  };
  $("#btn-leave-call").onclick = async () => {
    await Voice.leave();
    $("#voice-panel").classList.add("hidden");
  };
  $("#modal-close").onclick = closeModal;
  $("#modal-root").addEventListener("click", (e) => { if (e.target.id === "modal-root") closeModal(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") { closeModal(); closeNav(); closeMembers(); } });
  $("#btn-nav").onclick = () => {
    if ($("#app").classList.contains("drawer-open")) closeNav();
    else openNav();
  };
  $("#btn-back").onclick = goBack;
  $("#btn-members").onclick = () => {
    if ($("#app").classList.contains("members-open") || !$("#members-panel").classList.contains("hidden")) {
      if (window.matchMedia("(max-width: 900px)").matches) closeMembers();
      else closeMembers();
    } else openMembersPanel();
  };
  $("#btn-members-close") && ($("#btn-members-close").onclick = closeMembers);
  $("#nav-backdrop").onclick = closeNav;
  $("#members-backdrop").onclick = closeMembers;

  initTheme();
  bindStaticIcons();

  auth.onAuthStateChanged(async (user) => {
    if (!user) {
      await teardown();
      show("auth-screen");
      return;
    }
    try {
      await Auth.ensureUserDoc(user);
      await Auth.refreshProfile();
      if (!Auth.profile()?.username) show("username-gate");
      else await enterApp();
    } catch (e) {
      console.error(e);
      toast(friendlyError(e, "Nie udało się połączyć z bazą. Sprawdź reguły Firestore."));
      show("auth-screen");
    }
  });
})();
