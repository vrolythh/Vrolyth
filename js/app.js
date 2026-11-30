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
    paintIds: [],
    paintKey: null,
    liveMsgs: [],
    unsubInvite: null,
    unsubDmCall: null,
    dmAutoLeave: null,
    incomingInvite: null,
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

  function callRoomId(kind, id) {
    return kind === "dm" ? `voice_dm_${id}` : `voice_${id}`;
  }

  function ringMs() { return Number(window.__DM_RING_MS) > 0 ? Number(window.__DM_RING_MS) : 30000; }
  function callTimeoutMs() { return Number(window.__DM_CALL_TIMEOUT_MS) > 0 ? Number(window.__DM_CALL_TIMEOUT_MS) : 180000; }

  function unlockMedia() {
    if (unlockMedia.done) return;
    unlockMedia.done = true;
    try { Voice.unlockAudio && Voice.unlockAudio(); } catch (_) {}
    const a = $("#ring-audio");
    if (!a) return;
    const prev = a.volume;
    a.volume = 0;
    const p = a.play();
    if (p && p.then) p.then(() => { a.pause(); a.currentTime = 0; a.volume = prev || 1; }).catch(() => { a.volume = prev || 1; });
  }

  function stopRingtone() {
    clearTimeout(stopRingtone._t);
    const a = $("#ring-audio");
    if (!a) return;
    try { a.pause(); a.currentTime = 0; } catch (_) {}
  }

  function startRingtone(ms) {
    stopRingtone();
    const a = $("#ring-audio");
    if (a) {
      a.loop = true;
      a.volume = 1;
      const play = a.play();
      if (play && play.catch) play.catch(() => {});
    }
    stopRingtone._t = setTimeout(() => { stopRingtone(); hideIncomingBanner(true); }, ms);
  }

  function hideIncomingBanner(timeoutOnly) {
    const el = $("#incoming-call");
    if (el) el.classList.add("hidden");
    if (!timeoutOnly) stopRingtone();
    if (!timeoutOnly) state.incomingInvite = null;
  }

  function showIncomingBanner(inv) {
    state.incomingInvite = inv;
    const el = $("#incoming-call");
    if (!el) return;
    $("#incoming-name").textContent = inv.fromName || "Ktoś";
    el.classList.remove("hidden");
    const left = Math.max(0, (inv.ringingUntil || Date.now()) - Date.now());
    startRingtone(left || ringMs());
  }

  async function joinVoiceCall(room) {
    unlockMedia();
    const snap = await db.collection("callRooms").doc(room).get();
    await Voice.join(room, auth.currentUser.uid, snap.data()?.members || []);
    $("#voice-panel").classList.remove("hidden");
    bindVoiceControls();
    renderVoiceFromState(Voice.getState());
  }

  async function startDmCall(dm) {
    const me = auth.currentUser.uid;
    const other = (dm.members || []).find((x) => x !== me);
    const room = callRoomId("dm", dm.id);
    const now = Date.now();
    await db.collection("callRooms").doc(room).set({
      kind: "dm",
      dmId: dm.id,
      startedBy: me,
      startedAt: now,
      ringingUntil: now + ringMs(),
      members: firebase.firestore.FieldValue.arrayUnion(me),
      seen: { [me]: now },
      updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });
    if (other) {
      try {
        await db.collection("callInvites").doc(other).set({
          from: me,
          fromName: Auth.profile()?.username || "",
          dmId: dm.id,
          room,
          startedAt: now,
          ringingUntil: now + ringMs(),
        });
      } catch (e) { console.warn(e); }
    }
    await joinVoiceCall(room);
    clearTimeout(state.dmAutoLeave);
    state.dmAutoLeave = setTimeout(async () => {
      if (Voice.currentRoom() !== room) return;
      const st = Voice.getState() || {};
      const others = (st.members || []).filter((id) => id !== me);
      if (!others.length) {
        await hangupDmCall(dm, room);
        toast("Nikt nie dołączył. Zakończono rozmowę.");
      }
    }, callTimeoutMs());
  }

  async function hangupDmCall(dm, room) {
    const me = auth.currentUser.uid;
    clearTimeout(state.dmAutoLeave);
    state.dmAutoLeave = null;
    stopRingtone();
    hideIncomingBanner();
    try { await Voice.leave(); } catch (_) {}
    $("#voice-panel")?.classList.add("hidden");
    $("#share-stage")?.classList.add("hidden");
    const rid = room || (dm && callRoomId("dm", dm.id));
    const other = dm && (dm.members || []).find((x) => x !== me);
    try {
      if (other) await db.collection("callInvites").doc(other).delete();
    } catch (_) {}
    try { await db.collection("callInvites").doc(me).delete(); } catch (_) {}
    if (rid) {
      try {
        const snap = await db.collection("callRooms").doc(rid).get();
        const left = (snap.data()?.members || []).filter((x) => x !== me);
        if (!left.length) await db.collection("callRooms").doc(rid).delete();
      } catch (_) {}
    }
  }

  async function acceptIncoming() {
    const inv = state.incomingInvite;
    hideIncomingBanner();
    stopRingtone();
    if (!inv) return;
    try { await db.collection("callInvites").doc(auth.currentUser.uid).delete(); } catch (_) {}
    if (inv.dmId && state.dmId !== inv.dmId) {
      try { await openDm(inv.dmId); } catch (_) {}
    }
    try {
      await joinVoiceCall(inv.room);
      toast("Dołączono do rozmowy");
    } catch (e) { toast(firestoreError(e, "Nie udało się dołączyć do rozmowy.")); }
  }

  async function declineIncoming() {
    const inv = state.incomingInvite;
    hideIncomingBanner();
    stopRingtone();
    try { await db.collection("callInvites").doc(auth.currentUser.uid).delete(); } catch (_) {}
    void inv;
  }

  function startInviteListener() {
    if (state.unsubInvite) { try { state.unsubInvite(); } catch (_) {} }
    const me = auth.currentUser?.uid;
    if (!me) return;
    state.unsubInvite = db.collection("callInvites").doc(me).onSnapshot((snap) => {
      if (!snap.exists) { hideIncomingBanner(); stopRingtone(); return; }
      const inv = { id: snap.id, ...snap.data() };
      if (Voice.currentRoom() && Voice.currentRoom() === inv.room) return;
      const until = Number(inv.ringingUntil) || (Number(inv.startedAt) + ringMs());
      if (Date.now() > until) { hideIncomingBanner(); stopRingtone(); return; }
      showIncomingBanner({ ...inv, ringingUntil: until });
    }, (err) => console.warn(err));
  }

  function listenDmCallPresence(dmId) {
    if (state.unsubDmCall) { try { state.unsubDmCall(); } catch (_) {} state.unsubDmCall = null; }
    const room = callRoomId("dm", dmId);
    const bar = $("#dm-call-bar");
    state.unsubDmCall = db.collection("callRooms").doc(room).onSnapshot((snap) => {
      const data = snap.exists ? snap.data() : null;
      const me = auth.currentUser?.uid;
      const members = data?.members || [];
      const others = members.filter((id) => id !== me);
      const inThis = Voice.currentRoom() === room;
      if (!bar) return;
      if (others.length && !inThis) {
        bar.classList.remove("hidden");
        bar.innerHTML = `<span class="call-dot"></span> <strong>W rozmowie</strong><span class="muted">Dołącz do rozmowy głosowej.</span><button type="button" class="btn primary" id="btn-join-active-call">Dołącz</button>`;
        const b = $("#btn-join-active-call");
        if (b) b.onclick = async () => {
          try { await joinVoiceCall(room); toast("Dołączono do rozmowy"); }
          catch (e) { toast(firestoreError(e, "Nie udało się dołączyć.")); }
        };
      } else if (inThis && others.length) {
        bar.classList.remove("hidden");
        bar.innerHTML = `<span class="call-dot"></span> <strong>W rozmowie</strong>`;
      } else if (inThis && !others.length) {
        bar.classList.remove("hidden");
        bar.innerHTML = `<span class="call-dot"></span> <strong>Dzwonienie…</strong><span class="muted">Oczekiwanie na drugą osobę.</span>`;
      } else {
        bar.classList.add("hidden");
        bar.innerHTML = "";
      }
    }, (err) => console.warn(err));
  }

  function stopDmCallPresence() {
    if (state.unsubDmCall) { try { state.unsubDmCall(); } catch (_) {} state.unsubDmCall = null; }
    $("#dm-call-bar")?.classList.add("hidden");
  }

  async function getProfile(uid, force = false) {
    if (!uid) return null;
    if (!force && state.cache[uid]) return state.cache[uid];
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
    el.innerHTML = `<button type="button" class="user-chip" id="btn-self-profile" title="Twój profil">
        <img src="${escapeHtml(avatarUrl(p))}" alt=""/>
        <div class="meta"><div>${escapeHtml(p?.username || "")}</div></div>
      </button>
      <button type="button" class="icon-btn" id="btn-logout" title="Wyloguj" aria-label="Wyloguj">${svgIcon("logout")}</button>`;
    $("#btn-self-profile").onclick = () => openProfile(auth.currentUser?.uid, true);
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

  function resetPaint() {
    state.paintIds = [];
    state.paintKey = null;
    state.liveMsgs = [];
  }

  function bindMessageClicks() {
    const box = $("#messages");
    if (!box || box._bound) return;
    box._bound = true;
    box.addEventListener("click", (e) => {
      const tts = e.target.closest(".btn-tts");
      if (tts) {
        const m = (state.liveMsgs || []).find((x) => x.id === tts.dataset.mid);
        if (m?.text) speak(m.text);
        return;
      }
      const prof = e.target.closest("[data-profile]");
      if (prof) openProfile(prof.dataset.profile);
    });
  }

  function msgArticle(m, grouped) {
    const me = auth.currentUser?.uid;
    const a = state.cache[m.authorId];
    const mine = m.authorId === me;
    const pending = m.pending ? " pending" : "";
    return `<article class="msg ${mine ? "me" : ""} ${grouped ? "grouped" : ""}${pending}" data-mid="${escapeHtml(m.id)}">
        <div class="msg-meta">
          <button type="button" class="avatar-btn" data-profile="${escapeHtml(m.authorId || "")}">
            <img src="${escapeHtml(avatarUrl(a))}" alt=""/>
          </button>
          <strong data-profile="${escapeHtml(m.authorId || "")}">${escapeHtml(a?.username || "…")}</strong>
          <span>${escapeHtml(timeFmt(m.createdAt))}</span>
        </div>
        <div class="msg-body">${escapeHtml(m.text || "")}</div>
        <button type="button" class="icon-btn btn-tts" data-mid="${escapeHtml(m.id)}" title="Czytaj" aria-label="Czytaj">${svgIcon("speaker", 14)}</button>
      </article>`;
  }

  function paintMsgs(docs, key) {
    const box = $("#messages");
    if (!box) return;
    bindMessageClicks();
    state.liveMsgs = docs;
    if (!docs.length) {
      box.innerHTML = emptyState("Brak wiadomości", "Napisz pierwszą.");
      state.paintIds = [];
      state.paintKey = key;
      return;
    }
    const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 96;
    const newIds = docs.map((d) => d.id);
    const prev = state.paintIds || [];
    const samePrefix = state.paintKey === key && prev.length && newIds.length >= prev.length
      && prev.every((id, i) => newIds[i] === id)
      && box.querySelector(".msg") && !box.querySelector(".empty");

    if (samePrefix && newIds.length === prev.length) {
      return;
    }

    if (samePrefix) {
      const added = docs.slice(prev.length);
      let last = docs[prev.length - 1];
      let lastDay = dayKey(last?.createdAt);
      added.forEach((m) => {
        const day = dayKey(m.createdAt);
        if (day && day !== lastDay) {
          box.insertAdjacentHTML("beforeend", `<div class="day-sep">${escapeHtml(dayLabel(m.createdAt))}</div>`);
          lastDay = day;
          last = null;
        }
        const grouped = !!(last && last.authorId === m.authorId && tsMs(m.createdAt) - tsMs(last.createdAt) < 5 * 60 * 1000);
        box.insertAdjacentHTML("beforeend", msgArticle(m, grouped));
        last = m;
      });
    } else {
      let html = "";
      let prevMsg = null;
      let lastDay = "";
      const cap = docs.length > 250 ? docs.slice(-200) : docs;
      cap.forEach((m) => {
        const day = dayKey(m.createdAt);
        if (day && day !== lastDay) {
          html += `<div class="day-sep">${escapeHtml(dayLabel(m.createdAt))}</div>`;
          lastDay = day;
          prevMsg = null;
        }
        const grouped = !!(prevMsg && prevMsg.authorId === m.authorId && tsMs(m.createdAt) - tsMs(prevMsg.createdAt) < 5 * 60 * 1000);
        html += msgArticle(m, grouped);
        prevMsg = m;
      });
      box.innerHTML = html;
    }
    state.paintIds = newIds;
    state.paintKey = key;
    if (atBottom || samePrefix || !prev.length) box.scrollTop = box.scrollHeight;
  }

  function mergeLocal(docs, key) {
    const locals = (state.pendingMsgs || []).filter((m) => m.paintKey === key);
    if (!locals.length) return docs;
    const texts = new Set(docs.filter((d) => d.authorId === auth.currentUser?.uid).map((d) => d.text));
    state.pendingMsgs = (state.pendingMsgs || []).filter((m) => m.paintKey !== key || !texts.has(m.text));
    const still = (state.pendingMsgs || []).filter((m) => m.paintKey === key);
    return docs.concat(still);
  }

  function listenMessages(field, id) {
    stopMsg();
    resetPaint();
    state.pendingMsgs = (state.pendingMsgs || []).filter((m) => m.paintKey === field + ":" + id);
    const key = field + ":" + id;
    const apply = async (snap) => {
      const docs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      docs.sort((a, b) => tsMs(a.createdAt) - tsMs(b.createdAt) || String(a.id).localeCompare(String(b.id)));
      const trimmed = docs.length > 200 ? docs.slice(-200) : docs;
      await Promise.all([...new Set(trimmed.map((d) => d.authorId).filter(Boolean))].map((u) => getProfile(u)));
      paintMsgs(mergeLocal(trimmed, key), key);
    };
    const onErr = (err) => {
      console.error(err);
      toast(firestoreError(err, "Nie udało się wczytać wiadomości."));
    };
    // Single-field query (auto-indexed). No orderBy, so no composite index is required.
    const q = db.collection("messages").where(field, "==", id).limit(300);
    state.unsubMsg = q.onSnapshot(apply, onErr);
  }

  function sideServer(server) {
    if (!server) return;
    const me = auth.currentUser?.uid;
    const owner = server.ownerId === me;
    $("#side-title").textContent = server.name;
    const item = (c) => `<div class="chan-row">
        <button class="nav-item ${state.channelId === c.id ? "active" : ""}" data-ch="${c.id}">${c.type === "voice" ? svgIcon("headset") : svgIcon("hash")}<span>${escapeHtml(c.name || "")}</span></button>
        ${owner ? `<button type="button" class="icon-btn tiny" data-chedit="${c.id}" title="Kanał">${svgIcon("edit")}</button>` : ""}
      </div>`;
    $("#side-body").innerHTML = `<div class="nav-section">Kanały</div>${state.channels.map(item).join("") || `<div class="muted" style="padding:.6rem">Brak kanałów</div>`}
      <div class="nav-section">Serwer</div>
      <button class="nav-item" id="btn-invite">${svgIcon("copy")}<span>Kopiuj zaproszenie</span></button>
      ${owner ? `<button class="nav-item" id="btn-new-ch">${svgIcon("plus")}<span>Nowy kanał</span></button>
      <button class="nav-item" id="btn-rename-srv">${svgIcon("edit")}<span>Zmień nazwę</span></button>
      <button class="nav-item danger-item" id="btn-del-srv">${svgIcon("trash")}<span>Usuń serwer</span></button>` : ""}
      <button class="nav-item danger-item" id="btn-leave-srv">${svgIcon("logout")}<span>Opuść serwer</span></button>`;
    $$("[data-ch]").forEach((b) => (b.onclick = () => openChannel(b.dataset.ch)));
    $$("[data-chedit]").forEach((b) => (b.onclick = (ev) => { ev.stopPropagation(); editChannel(server, b.dataset.chedit); }));
    $("#btn-invite").onclick = async () => {
      try {
        if (owner && server.inviteCode) {
          await db.collection("invites").doc(server.inviteCode).set({ serverId: server.id }, { merge: true });
        }
      } catch (_) {}
      const link = `${location.origin}${location.pathname}?invite=${encodeURIComponent(server.inviteCode || "")}`;
      try { await navigator.clipboard.writeText(link); toast("Skopiowano zaproszenie"); }
      catch { toast(server.inviteCode || "Brak kodu"); }
    };
    const newCh = $("#btn-new-ch");
    if (newCh) newCh.onclick = () => {
      openModal("Nowy kanał", `<label>Nazwa<input id="ch-name" maxlength="40"/></label>
        <label>Typ<select id="ch-type"><option value="text">Tekstowy</option><option value="voice">Głosowy</option></select></label>
        <button class="btn primary" id="do-ch">Utwórz</button>`);
      $("#do-ch").onclick = async () => {
        const name = $("#ch-name").value.trim() || "nowy";
        try {
          await db.collection("servers").doc(server.id).collection("channels").add({ name, type: $("#ch-type").value });
          closeModal();
        } catch (e) { toast(firestoreError(e, "Nie udało się utworzyć kanału.")); }
      };
    };
    const rn = $("#btn-rename-srv");
    if (rn) rn.onclick = () => renameServer(server);
    const ds = $("#btn-del-srv");
    if (ds) ds.onclick = () => confirmDeleteServer(server);
    $("#btn-leave-srv").onclick = () => leaveServer(server);
  }

  function editChannel(server, channelId) {
    const ch = state.channels.find((c) => c.id === channelId);
    if (!ch) return;
    openModal("Kanał", `<label>Nazwa<input id="ch-ren" maxlength="40" value="${escapeHtml(ch.name || "")}"/></label>
      <div class="btn-row">
        <button class="btn primary" id="do-ch-ren">Zapisz</button>
        <button class="btn danger" id="do-ch-del">Usuń kanał</button>
      </div>`);
    $("#do-ch-ren").onclick = async () => {
      const name = $("#ch-ren").value.trim();
      if (!name) return;
      try {
        await db.collection("servers").doc(server.id).collection("channels").doc(channelId).update({ name });
        closeModal();
        toast("Zapisano nazwę kanału");
      } catch (e) { toast(firestoreError(e, "Nie udało się zmienić nazwy kanału.")); }
    };
    $("#do-ch-del").onclick = async () => {
      if (!confirm("Usunąć kanał „" + (ch.name || "") + "”?")) return;
      try {
        await db.collection("servers").doc(server.id).collection("channels").doc(channelId).delete();
        if (state.channelId === channelId) { state.channelId = null; stopMsg(); $("#composer").hidden = true; }
        closeModal();
        toast("Usunięto kanał");
      } catch (e) { toast(firestoreError(e, "Nie udało się usunąć kanału.")); }
    };
  }

  function renameServer(server) {
    openModal("Nazwa serwera", `<label>Nazwa<input id="srv-ren" maxlength="40" value="${escapeHtml(server.name || "")}"/></label>
      <button class="btn primary" id="do-srv-ren">Zapisz</button>`);
    $("#do-srv-ren").onclick = async () => {
      const name = $("#srv-ren").value.trim();
      if (!name) return;
      try {
        await db.collection("servers").doc(server.id).update({ name });
        const s = state.servers.find((x) => x.id === server.id);
        if (s) s.name = name;
        renderRail();
        sideServer(s || { ...server, name });
        closeModal();
        toast("Zapisano nazwę");
      } catch (e) { toast(firestoreError(e, "Nie udało się zmienić nazwy.")); }
    };
  }

  async function deleteQueryInBatches(query) {
    for (let i = 0; i < 25; i++) {
      const snap = await query.limit(200).get();
      if (snap.empty) return;
      const batch = db.batch();
      snap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
      if (snap.size < 200) return;
    }
  }

  async function deleteServer(server) {
    const ref = db.collection("servers").doc(server.id);
    try {
      const [chs, mems] = await Promise.all([
        ref.collection("channels").get(),
        ref.collection("members").get(),
      ]);
      for (const d of chs.docs) { try { await d.ref.delete(); } catch (_) {} }
      try { await deleteQueryInBatches(db.collection("messages").where("serverId", "==", server.id)); } catch (e) { console.warn(e); }
      if (server.inviteCode) { try { await db.collection("invites").doc(server.inviteCode).delete(); } catch (_) {} }
      for (const d of mems.docs) {
        try {
          await db.collection("users").doc(d.id).set({ serverIds: firebase.firestore.FieldValue.arrayRemove(server.id) }, { merge: true });
        } catch (_) {}
        try { await d.ref.delete(); } catch (_) {}
      }
      await ref.delete();
      state.servers = state.servers.filter((s) => s.id !== server.id);
      if (Auth.profile()?.serverIds) {
        Auth.profile().serverIds = Auth.profile().serverIds.filter((id) => id !== server.id);
      }
      toast("Serwer usunięty");
      goHome();
      renderRail();
    } catch (e) {
      toast(firestoreError(e, "Nie udało się usunąć serwera."));
    }
  }

  function confirmDeleteServer(server) {
    openModal("Usuń serwer", `<p>Na pewno usunąć <strong>${escapeHtml(server.name || "")}</strong>? Tej operacji nie można cofnąć.</p>
      <div class="btn-row"><button class="btn danger" id="do-del-srv">Usuń</button><button class="btn" id="cancel-del">Anuluj</button></div>`);
    $("#do-del-srv").onclick = async () => { closeModal(); await deleteServer(server); };
    $("#cancel-del").onclick = closeModal;
  }

  async function leaveServer(server) {
    const me = auth.currentUser.uid;
    const others = (state.members || []).filter((m) => m.id !== me);
    if (server.ownerId === me) {
      if (!others.length) {
        openModal("Opuść serwer", `<p>Jesteś jedynym członkiem. Opuśczenie serwera usunie go.</p>
          <div class="btn-row"><button class="btn danger" id="do-leave-del">Usuń i wyjdź</button><button class="btn" id="cancel-leave">Anuluj</button></div>`);
        $("#do-leave-del").onclick = async () => { closeModal(); await deleteServer(server); };
        $("#cancel-leave").onclick = closeModal;
        return;
      }
      const opts = others.map((m) => {
        const p = state.cache[m.id];
        return `<option value="${escapeHtml(m.id)}">${escapeHtml(p?.username || m.id)}</option>`;
      }).join("");
      openModal("Przekaż serwer", `<p>Najpierw wskaż nowego właściciela, potem możesz wyjść.</p>
        <label>Nowy właściciel<select id="xfer-uid">${opts}</select></label>
        <div class="btn-row"><button class="btn primary" id="do-xfer">Przekaż i wyjdź</button><button class="btn" id="cancel-xfer">Anuluj</button></div>`);
      $("#do-xfer").onclick = async () => {
        const nid = $("#xfer-uid").value;
        try {
          const ref = db.collection("servers").doc(server.id);
          await ref.update({ ownerId: nid });
          await ref.collection("members").doc(nid).set({ role: "owner" }, { merge: true });
          await finishLeave(server);
          closeModal();
        } catch (e) { toast(firestoreError(e, "Nie udało się przekazać serwera.")); }
      };
      $("#cancel-xfer").onclick = closeModal;
      return;
    }
    openModal("Opuść serwer", `<p>Opuścić <strong>${escapeHtml(server.name || "")}</strong>?</p>
      <div class="btn-row"><button class="btn danger" id="do-leave">Opuść</button><button class="btn" id="cancel-leave">Anuluj</button></div>`);
    $("#do-leave").onclick = async () => { closeModal(); await finishLeave(server); };
    $("#cancel-leave").onclick = closeModal;
  }

  async function finishLeave(server) {
    const me = auth.currentUser.uid;
    try {
      await db.collection("servers").doc(server.id).collection("members").doc(me).delete();
      await db.collection("users").doc(me).set({ serverIds: firebase.firestore.FieldValue.arrayRemove(server.id) }, { merge: true });
      if (Auth.profile()?.serverIds) {
        Auth.profile().serverIds = Auth.profile().serverIds.filter((id) => id !== server.id);
      }
      state.servers = state.servers.filter((s) => s.id !== server.id);
      toast("Opuszczono serwer");
      goHome();
      renderRail();
    } catch (e) { toast(firestoreError(e, "Nie udało się opuścić serwera.")); }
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
      listenMessages("channelId", id);
    } else {
      stopMsg();
      $("#voice-grid").innerHTML = emptyState("Kanał głosowy", "Dołącz, aby rozmawiać.");
      $("#btn-join-voice").onclick = async () => {
        try {
          await joinVoiceCall(callRoomId("server", id));
          toast("Dołączono do rozmowy");
        } catch (e) { toast(firestoreError(e, "Nie udało się dołączyć do rozmowy.")); }
      };
    }
  }

  async function renderVoiceFromState(vs) {
    vs = vs || (Voice.getState && Voice.getState()) || {};
    const unique = [...new Set((vs.members || []).filter(Boolean))];
    await Promise.all(unique.map(getProfile));
    const speaking = new Set(vs.speaking || []);
    const videos = vs.videos || {};
    const grid = $("#voice-grid");
    if (!grid) return;
    const existing = new Set();
    unique.forEach((id) => {
      existing.add(id);
      let tile = grid.querySelector(`.voice-tile[data-uid="${CSS.escape(id)}"]`);
      const p = state.cache[id] || (id === auth.currentUser?.uid ? Auth.profile() : null);
      const name = `${p?.username || "Użytkownik"}${id === auth.currentUser?.uid ? " (ty)" : ""}`;
      if (!tile) {
        tile = document.createElement("div");
        tile.className = "voice-tile";
        tile.dataset.uid = id;
        tile.innerHTML = `<img class="voice-avatar" alt=""/><video class="voice-video hidden" playsinline autoplay muted></video><div class="name"></div>`;
        const empty = grid.querySelector(".empty");
        if (empty) empty.remove();
        grid.appendChild(tile);
      }
      tile.classList.toggle("speaking", speaking.has(id));
      const img = tile.querySelector(".voice-avatar");
      const vid = tile.querySelector("video");
      const label = tile.querySelector(".name");
      if (label) label.textContent = name;
      if (img && img.src !== avatarUrl(p)) img.src = avatarUrl(p);
      if (videos[id]) {
        img?.classList.add("hidden");
        vid.classList.remove("hidden");
        vid.setAttribute("playsinline", "");
        vid.setAttribute("autoplay", "");
        vid.muted = true;
        vid.playsInline = true;
        if (vid.srcObject !== videos[id]) vid.srcObject = videos[id];
        vid.play?.().catch(() => {});
        vid.onclick = () => openShareStage(videos[id]);
      } else {
        vid.classList.add("hidden");
        if (vid.srcObject) vid.srcObject = null;
        img?.classList.remove("hidden");
      }
    });
    [...grid.querySelectorAll(".voice-tile")].forEach((tile) => {
      if (!existing.has(tile.dataset.uid)) tile.remove();
    });
    if (!unique.length && !grid.querySelector(".empty")) {
      grid.innerHTML = emptyState("Kanał głosowy", "Dołącz, aby rozmawiać.");
    }
    const shareBtn = $("#btn-share");
    if (shareBtn) {
      const ok = Voice.canShare();
      shareBtn.classList.toggle("hidden", !ok);
      shareBtn.innerHTML = `${svgIcon(vs.sharing ? "screenOff" : "screen")} ${vs.sharing ? "Zatrzymaj udostępnianie" : "Udostępnij ekran"}`;
    }
    const muteBtn = $("#btn-mute");
    if (muteBtn) muteBtn.innerHTML = `${svgIcon(vs.muted ? "micOff" : "mic")} ${vs.muted ? "Włącz mikrofon" : "Wycisz"}`;
    renderCallDiag();
  }

  function bindVoiceControls() {
    Voice.setHandler((vs) => renderVoiceFromState(vs));
    const share = $("#btn-share");
    if (share && !share._bound) {
      share._bound = true;
      share.onclick = async () => {
        try { await Voice.toggleShare(); }
        catch (e) { toast(friendlyError(e, "Nie udało się udostępnić ekranu.")); }
      };
    }
    const diagBtn = $("#btn-call-diag");
    if (diagBtn && !diagBtn._bound) {
      diagBtn._bound = true;
      diagBtn.onclick = () => $("#call-diag")?.classList.toggle("hidden");
    }
  }

  async function renderCallDiag() {
    const box = $("#call-diag");
    if (!box || box.classList.contains("hidden") || !Voice.getDiagnostics) return;
    try {
      const rows = await Voice.getDiagnostics();
      box.innerHTML = rows.length ? rows.map((r) =>
        `<div class="diag-row"><strong>${escapeHtml(r.id.slice(0, 8))}</strong> ${escapeHtml(r.connectionState)} · ICE ${escapeHtml(r.iceState)} · ${escapeHtml(r.localType)}→${escapeHtml(r.remoteType)} · audio ↓${r.audioIn} ↑${r.audioOut} · video ↓${r.videoIn}</div>`
      ).join("") : `<div class="muted">Brak połączeń</div>`;
    } catch (_) {}
  }


  function openShareStage(stream) {
    const stage = $("#share-stage");
    const video = $("#share-video");
    if (!stage || !video || !stream) return;
    video.srcObject = stream;
    stage.classList.remove("hidden");
    try { stage.requestFullscreen?.(); } catch (_) {}
  }


  async function openServer(id) {
    state.view = "server";
    state.serverId = id;
    state.dmId = null;
    stopDmCallPresence();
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
        return `<button type="button" class="member-row" data-profile="${escapeHtml(m.id)}"><img src="${escapeHtml(avatarUrl(p))}" alt=""/><span>${escapeHtml(p?.username || m.id)}</span><span class="role">${escapeHtml(m.role || "")}</span></button>`;
      }).join("") || `<div class="muted" style="padding:.6rem">Brak członków</div>`;
      $$("#members-list [data-profile]").forEach((b) => (b.onclick = () => openProfile(b.dataset.profile)));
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
    listenDmCallPresence(id);
    $("#btn-call").onclick = async () => {
      try {
        await startDmCall(dm);
        toast("Dzwonienie…");
      } catch (e) { toast(firestoreError(e, "Nie udało się rozpocząć rozmowy.")); }
    };
    listenMessages("dmId", id);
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
    stopDmCallPresence();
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
    const btn = $(".btn-send") || $("#composer button[type=submit]");
    const text = input.value.trim();
    if (!text) return;
    if (text.length > 4000) return toast("Wiadomość jest za długa.");
    if (!state.channelId && !state.dmId) return toast("Wybierz rozmowę, aby wysłać wiadomość.");
    const payload = {
      text,
      authorId: auth.currentUser.uid,
      createdAt: firebase.firestore.FieldValue.serverTimestamp(),
    };
    const key = state.dmId ? "dmId:" + state.dmId : "channelId:" + state.channelId;
    if (state.channelId && state.view === "server") {
      payload.channelId = state.channelId;
      payload.serverId = state.serverId;
    } else if (state.dmId) payload.dmId = state.dmId;
    else return;
    const temp = { id: "local_" + Date.now(), text, authorId: payload.authorId, createdAt: new Date(), pending: true, paintKey: key };
    state.pendingMsgs = (state.pendingMsgs || []).concat(temp);
    const current = mergeLocal(state.liveMsgs || [], key);
    paintMsgs(current, key);
    input.value = "";
    input.style.height = "auto";
    if (btn) btn.disabled = true;
    try {
      await db.collection("messages").add(payload);
      if (state.tts) speak(text);
    } catch (err) {
      state.pendingMsgs = (state.pendingMsgs || []).filter((m) => m.id !== temp.id);
      paintMsgs(mergeLocal(state.liveMsgs || [], key), key);
      input.value = text;
      toast(firestoreError(err, "Nie udało się wysłać wiadomości."));
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function openSettings(tab) {
    if (typeof tab !== "string") tab = "profile";
    const p = Auth.profile() || {};
    const theme = document.documentElement.getAttribute("data-theme") || "dark";
    openModal("Ustawienia", `
      <div class="set-tabs" role="tablist">
        <button type="button" class="set-tab ${tab !== "account" && tab !== "appearance" ? "active" : ""}" data-settab="profile">Profil</button>
        <button type="button" class="set-tab ${tab === "account" ? "active" : ""}" data-settab="account">Konto</button>
        <button type="button" class="set-tab ${tab === "appearance" ? "active" : ""}" data-settab="appearance">Wygląd</button>
      </div>
      <div class="set-panel" data-setpanel="profile">
        <div class="profile-banner set-upload" id="set-banner-preview" title="Zmień banner">
          <span class="set-upload-hint">${svgIcon("image")} Banner</span>
        </div>
        <div class="profile-row">
          <button type="button" class="set-avatar-btn" id="set-pfp-btn" title="Zmień zdjęcie">
            <img id="set-pfp-preview" src="${escapeHtml(avatarUrl(p))}" alt=""/>
          </button>
          <div><strong>${escapeHtml(p.username || "")}</strong></div>
        </div>
        <label>O sobie<textarea id="set-bio" maxlength="160">${escapeHtml(p.bio || "")}</textarea></label>
        <div class="hint" id="bio-count">0/160</div>
        <input type="file" id="set-pfp" class="hidden" accept="image/jpeg,image/png,image/webp,image/gif"/>
        <input type="file" id="set-banner" class="hidden" accept="image/jpeg,image/png,image/webp,image/gif"/>
        <button class="btn primary" id="save-profile">Zapisz profil</button>
      </div>
      <div class="set-panel hidden" data-setpanel="account">
        ${p.hasPassword ? `<p class="muted">Hasło jest ustawione.</p>` : `<label>Nowe hasło<input type="password" id="set-pass" placeholder="Min. 8 znaków" minlength="8"/></label><button class="btn" id="btn-set-pass">Ustaw hasło</button>`}
        ${(p.providers || []).includes("google.com") ? `<p class="muted">Konto Google jest połączone.</p>` : `<button class="btn" id="btn-link-google">Połącz konto Google</button>`}
      </div>
      <div class="set-panel hidden" data-setpanel="appearance">
        <p class="muted">Motyw interfejsu</p>
        <div class="theme-picks">
          <button type="button" class="btn ${theme === "dark" ? "primary" : ""}" id="pick-dark">${svgIcon("moon")} Ciemny</button>
          <button type="button" class="btn ${theme === "light" ? "primary" : ""}" id="pick-light">${svgIcon("sun")} Jasny</button>
        </div>
      </div>`);
    const showTab = (name) => {
      $$(".set-tab").forEach((b) => b.classList.toggle("active", b.dataset.settab === name));
      $$(".set-panel").forEach((p) => p.classList.toggle("hidden", p.dataset.setpanel !== name));
    };
    $$(".set-tab").forEach((b) => (b.onclick = () => showTab(b.dataset.settab)));
    if (tab) showTab(tab);
    const ban = $("#set-banner-preview");
    if (p.banner) ban.style.backgroundImage = `url("${String(p.banner).replace(/"/g, "")}")`;
    const count = () => { const n = ($("#set-bio").value || "").length; $("#bio-count").textContent = n + "/160"; };
    count();
    $("#set-bio").addEventListener("input", count);
    $("#set-pfp-btn").onclick = () => $("#set-pfp").click();
    ban.onclick = () => $("#set-banner").click();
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
      btn.textContent = "Zapisywanie…";
      try {
        const updates = { bio: $("#set-bio").value.slice(0, 160) };
        if ($("#set-pfp").files[0]) updates.pfp = await uploadUserImage(auth.currentUser.uid, "pfp", $("#set-pfp").files[0]);
        if ($("#set-banner").files[0]) updates.banner = await uploadUserImage(auth.currentUser.uid, "banner", $("#set-banner").files[0]);
        await db.collection("users").doc(auth.currentUser.uid).set(updates, { merge: true });
        await Auth.refreshProfile();
        state.cache[auth.currentUser.uid] = Auth.profile();
        renderUserBar();
        btn.textContent = "Zapisano";
        setTimeout(() => closeModal(), 500);
        toast("Profil zapisany");
      } catch (e) {
        toast(firestoreError(e, "Nie udało się zapisać profilu."));
        btn.disabled = false;
        btn.textContent = "Zapisz profil";
      }
    };
    if ($("#btn-set-pass")) $("#btn-set-pass").onclick = async () => {
      try { await Auth.setPassword($("#set-pass").value); toast("Hasło ustawione"); closeModal(); }
      catch (e) { toast(firestoreError(e, "Nie udało się ustawić hasła.")); }
    };
    if ($("#btn-link-google")) $("#btn-link-google").onclick = async () => {
      try { await Auth.linkGoogle(); toast("Połączono konto Google"); closeModal(); }
      catch (e) { toast(friendlyError(e, "Nie udało się połączyć konta Google.")); }
    };
    $("#pick-dark") && ($("#pick-dark").onclick = () => { setTheme("dark"); openSettings("appearance"); });
    $("#pick-light") && ($("#pick-light").onclick = () => { setTheme("light"); openSettings("appearance"); });
  }

  async function openProfile(uid, isSelf) {
    if (!uid) return;
    const p = await getProfile(uid, true);
    if (!p) return toast("Nie znaleziono profilu.");
    const mine = uid === auth.currentUser?.uid || isSelf;
    openModal(p.username || "Profil", `
      <div class="profile-banner" id="prof-banner"></div>
      <div class="profile-row">
        <img src="${escapeHtml(avatarUrl(p))}" alt=""/>
        <div><strong>${escapeHtml(p.username || "Użytkownik")}</strong></div>
      </div>
      <p class="bio-text">${p.bio ? escapeHtml(p.bio) : "<span class='muted'>Brak opisu</span>"}</p>
      ${mine ? `<button class="btn" id="prof-edit">Edytuj profil</button>` : `<button class="btn primary" id="prof-dm">${svgIcon("message")} Wyślij wiadomość</button>`}
    `);
    const ban = $("#prof-banner");
    if (p.banner) ban.style.backgroundImage = `url("${String(p.banner).replace(/"/g, "")}")`;
    if ($("#prof-edit")) $("#prof-edit").onclick = () => openSettings("profile");
    if ($("#prof-dm")) $("#prof-dm").onclick = async () => { closeModal(); await startDm(uid); };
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
    stopDmCallPresence();
    if (state.unsubInvite) { try { state.unsubInvite(); } catch (_) {} state.unsubInvite = null; }
    clearTimeout(state.dmAutoLeave);
    stopRingtone();
    hideIncomingBanner();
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
    stopDmCallPresence();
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
    startInviteListener();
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
    const room = Voice.currentRoom();
    const dm = state.dms.find((d) => callRoomId("dm", d.id) === room);
    if (dm) await hangupDmCall(dm, room);
    else {
      try { await Voice.leave(); } catch (_) {}
      $("#voice-panel").classList.add("hidden");
      $("#share-stage")?.classList.add("hidden");
    }
  };
  $("#btn-accept-call") && ($("#btn-accept-call").onclick = acceptIncoming);
  $("#btn-decline-call") && ($("#btn-decline-call").onclick = declineIncoming);
  document.addEventListener("pointerdown", unlockMedia, { once: false, passive: true });
  document.addEventListener("keydown", unlockMedia, { once: false });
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
  Voice.setHandler((vs) => { if (Voice.currentRoom()) renderVoiceFromState(vs); });
  const shareClose = $("#btn-share-close");
  if (shareClose) shareClose.onclick = () => {
    $("#share-stage")?.classList.add("hidden");
    try { document.exitFullscreen?.(); } catch (_) {}
  };
  $("#share-stage")?.addEventListener("click", (e) => {
    if (e.target.id === "share-stage") { $("#share-stage").classList.add("hidden"); try { document.exitFullscreen?.(); } catch (_) {} }
  });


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

  if (typeof location !== "undefined" && new URLSearchParams(location.search).get("emu") === "1") {
    window.__vrolythTest = { callRoomId, startDmCall, joinVoiceCall, hangupDmCall, acceptIncoming, declineIncoming, startDm };
  }
})();
