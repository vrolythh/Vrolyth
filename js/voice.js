const Voice = (() => {
  let localStream = null, screenStream = null, roomId = null, myUid = null;
  let unsubSig = null, unsubRoom = null, muted = false, sharing = false;
  let heartbeatTimer = null, speakTimer = null, onChange = null, audioCtx = null;
  const peers = new Map();
  const speaking = new Set();
  const analysers = new Map();

  const ice = () => (typeof rtcConfig !== "undefined" ? rtcConfig : { iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
  const col = () => db.collection("callSignals").doc(roomId).collection("signals");
  const roomRef = () => db.collection("callRooms").doc(roomId);

  function emit() { try { onChange && onChange(getState()); } catch (_) {} }

  function getState() {
    const videos = {};
    for (const [id, e] of peers) {
      if (e.videoStream) videos[id] = e.videoStream;
    }
    if (sharing && screenStream) videos[myUid] = screenStream;
    return {
      roomId, myUid, muted, sharing,
      members: currentMembers(),
      speaking: [...speaking],
      videos,
    };
  }

  function currentMembers() {
    const ids = new Set([myUid]);
    for (const id of peers.keys()) ids.add(id);
    if (roomMembers) roomMembers.forEach((m) => ids.add(m));
    return [...ids].filter(Boolean);
  }

  let roomMembers = [];

  async function signal(to, type, payload) {
    if (!roomId || !myUid) return;
    await col().add({
      from: myUid,
      to,
      type,
      payload: payload || null,
      createdAt: firebase.firestore.FieldValue.serverTimestamp(),
    });
  }

  function hang(id) {
    const entry = peers.get(id);
    try { entry?.pc.close(); } catch (_) {}
    peers.delete(id);
    document.getElementById("audio-" + id)?.remove();
    document.getElementById("video-" + id)?.remove();
    analysers.delete(id);
    speaking.delete(id);
    emit();
  }

  async function flushIce(entry) {
    if (!entry?.pc?.remoteDescription) return;
    const pending = entry.pending || [];
    entry.pending = [];
    for (const c of pending) {
      try { await entry.pc.addIceCandidate(new RTCIceCandidate(c)); } catch (_) {}
    }
  }

  function attachIncoming(remote, ev) {
    const stream = ev.streams && ev.streams[0] ? ev.streams[0] : new MediaStream([ev.track]);
    const entry = peers.get(remote);
    if (ev.track.kind === "audio") {
      let audio = document.getElementById("audio-" + remote);
      if (!audio) {
        audio = document.createElement("audio");
        audio.id = "audio-" + remote;
        audio.autoplay = true;
        audio.playsInline = true;
        audio.setAttribute("playsinline", "");
        document.body.appendChild(audio);
      }
      audio.srcObject = stream;
      hookAnalyser(remote, stream);
    }
    if (ev.track.kind === "video") {
      if (entry) entry.videoStream = stream;
      ev.track.onended = () => {
        if (entry) entry.videoStream = null;
        emit();
      };
    }
    emit();
  }

  function hookAnalyser(id, stream) {
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const src = audioCtx.createMediaStreamSource(stream);
      const an = audioCtx.createAnalyser();
      an.fftSize = 512;
      src.connect(an);
      analysers.set(id, an);
    } catch (_) {}
  }

  function startSpeakLoop() {
    stopSpeakLoop();
    const data = new Uint8Array(256);
    speakTimer = setInterval(() => {
      let changed = false;
      for (const [id, an] of analysers) {
        an.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        const on = sum / data.length > 12;
        if (on && !speaking.has(id)) { speaking.add(id); changed = true; }
        if (!on && speaking.has(id)) { speaking.delete(id); changed = true; }
      }
      if (changed) emit();
    }, 120);
  }

  function stopSpeakLoop() {
    if (speakTimer) clearInterval(speakTimer);
    speakTimer = null;
    speaking.clear();
  }

  function pcFor(remote) {
    if (peers.has(remote)) return peers.get(remote);
    if (!localStream) throw new Error("Brak dostępu do mikrofonu.");
    const pc = new RTCPeerConnection(ice());
    const entry = { pc, pending: [], makingOffer: false, ignoreOffer: false, polite: myUid > remote, restarting: false, videoStream: null };
    localStream.getTracks().forEach((t) => pc.addTrack(t, localStream));
    if (sharing && screenStream) {
      screenStream.getVideoTracks().forEach((t) => pc.addTrack(t, screenStream));
    }
    pc.onicecandidate = (e) => { if (e.candidate) signal(remote, "ice", e.candidate.toJSON()); };
    pc.ontrack = (e) => attachIncoming(remote, e);
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed" || pc.connectionState === "disconnected") {
        if (entry.restarting) return;
        entry.restarting = true;
        setTimeout(async () => {
          try {
            if (peers.get(remote)?.pc === pc && (pc.connectionState === "failed" || pc.connectionState === "disconnected")) {
              pc.restartIce();
            }
          } catch (_) {}
          entry.restarting = false;
        }, 800);
      }
    };
    pc.onnegotiationneeded = async () => {
      try {
        entry.makingOffer = true;
        await pc.setLocalDescription();
        await signal(remote, "offer", { sdp: pc.localDescription.sdp, type: pc.localDescription.type });
      } catch (err) {
        console.warn("negotiationneeded", err);
      } finally {
        entry.makingOffer = false;
      }
    };
    peers.set(remote, entry);
    return entry;
  }

  async function onSignal(s) {
    if (!s || s.to !== myUid) return;
    try {
      if (s.type === "leave") { hang(s.from); return; }
      const entry = peers.get(s.from) || pcFor(s.from);
      const pc = entry.pc;
      if (s.type === "offer" || s.type === "answer") {
        const desc = s.payload;
        if (!desc) return;
        const offerCollision = desc.type === "offer" && (entry.makingOffer || pc.signalingState !== "stable");
        entry.ignoreOffer = !entry.polite && offerCollision;
        if (entry.ignoreOffer) return;
        if (offerCollision) {
          try { await Promise.all([pc.setLocalDescription({ type: "rollback" }), pc.setRemoteDescription(new RTCSessionDescription(desc))]); }
          catch { await pc.setRemoteDescription(new RTCSessionDescription(desc)); }
        } else {
          await pc.setRemoteDescription(new RTCSessionDescription(desc));
        }
        await flushIce(entry);
        if (desc.type === "offer") {
          await pc.setLocalDescription();
          await signal(s.from, "answer", { sdp: pc.localDescription.sdp, type: pc.localDescription.type });
        }
      } else if (s.type === "ice") {
        if (!pc.remoteDescription) entry.pending.push(s.payload);
        else { try { await pc.addIceCandidate(new RTCIceCandidate(s.payload)); } catch (_) {} }
      }
    } catch (err) {
      console.warn("Błąd sygnału WebRTC", err);
    }
  }

  function micError(err) {
    const n = err && (err.name || err.code) || "";
    if (n === "NotAllowedError" || n === "PermissionDeniedError") {
      return new Error("Brak dostępu do mikrofonu. Zezwól na mikrofon w przeglądarce.");
    }
    if (n === "NotFoundError") return new Error("Nie znaleziono mikrofonu.");
    if (n === "NotReadableError") return new Error("Mikrofon jest zajęty przez inną aplikację.");
    return err;
  }

  async function heartbeat() {
    if (!roomId || !myUid) return;
    try {
      await roomRef().set({
        members: firebase.firestore.FieldValue.arrayUnion(myUid),
        seen: { [myUid]: Date.now() },
        updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
    } catch (_) {}
  }

  function prune(data) {
    const members = data?.members || [];
    const seen = data?.seen || {};
    const now = Date.now();
    roomMembers = members.filter((id) => {
      const t = seen[id];
      if (id === myUid) return true;
      if (!t) return true;
      return now - Number(t) < 35000;
    });
    for (const id of members) {
      if (id !== myUid && !peers.has(id) && roomMembers.includes(id)) {
        try { pcFor(id); } catch (_) {}
      }
    }
    for (const id of [...peers.keys()]) {
      if (!roomMembers.includes(id)) hang(id);
    }
    emit();
  }

  async function join(room, uid, members) {
    await leave();
    roomId = room;
    myUid = uid;
    muted = false;
    sharing = false;
    roomMembers = (members || []).filter(Boolean);
    try {
      localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    } catch (err) {
      roomId = null; myUid = null;
      throw micError(err);
    }
    hookAnalyser(uid, localStream);
    startSpeakLoop();
    unsubSig = col().where("to", "==", uid).onSnapshot((snap) => {
      snap.docChanges().forEach((c) => { if (c.type === "added") onSignal(c.doc.data()); });
    }, (err) => console.warn("Sygnały rozmowy", err));
    unsubRoom = roomRef().onSnapshot((snap) => { if (snap.exists) prune(snap.data()); });
    for (const other of roomMembers) {
      if (other !== uid) { try { pcFor(other); } catch (_) {} }
    }
    await heartbeat();
    heartbeatTimer = setInterval(heartbeat, 8000);
    emit();
  }

  async function leave() {
    const prevRoom = roomId;
    const prevUid = myUid;
    const others = [...peers.keys()];
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    heartbeatTimer = null;
    stopSpeakLoop();
    stopSharing(true);
    if (prevRoom && prevUid) {
      for (const id of others) { try { await signal(id, "leave", null); } catch (_) {} }
      try {
        await db.collection("callRooms").doc(prevRoom).set({
          members: firebase.firestore.FieldValue.arrayRemove(prevUid),
          updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
        }, { merge: true });
      } catch (_) {}
    }
    others.forEach(hang);
    if (unsubSig) { try { unsubSig(); } catch (_) {} }
    if (unsubRoom) { try { unsubRoom(); } catch (_) {} }
    unsubSig = unsubRoom = null;
    localStream?.getTracks().forEach((t) => t.stop());
    localStream = null;
    analysers.clear();
    roomMembers = [];
    roomId = null;
    myUid = null;
    muted = false;
    if (audioCtx) { try { audioCtx.close(); } catch (_) {} audioCtx = null; }
    emit();
  }

  function toggleMute() {
    muted = !muted;
    localStream?.getAudioTracks().forEach((t) => { t.enabled = !muted; });
    emit();
    return muted;
  }

  function canShare() {
    return typeof navigator !== "undefined"
      && navigator.mediaDevices
      && typeof navigator.mediaDevices.getDisplayMedia === "function";
  }

  async function startSharing() {
    if (!canShare()) throw new Error("Ta przeglądarka nie obsługuje udostępniania ekranu.");
    if (!roomId) throw new Error("Najpierw dołącz do rozmowy.");
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
    screenStream = stream;
    sharing = true;
    const track = stream.getVideoTracks()[0];
    track.onended = () => stopSharing();
    for (const [, entry] of peers) {
      const sender = entry.pc.getSenders().find((s) => s.track && s.track.kind === "video");
      try {
        if (sender) await sender.replaceTrack(track);
        else entry.pc.addTrack(track, stream);
      } catch (err) { console.warn(err); }
    }
    emit();
  }

  async function stopSharing(silent) {
    if (!sharing && !screenStream) return;
    screenStream?.getTracks().forEach((t) => t.stop());
    screenStream = null;
    sharing = false;
    for (const [, entry] of peers) {
      entry.pc.getSenders().forEach((s) => {
        if (s.track && s.track.kind === "video") {
          try { entry.pc.removeTrack(s); } catch (_) {}
        }
      });
    }
    if (!silent) emit();
  }

  function toggleShare() { return sharing ? stopSharing() : startSharing(); }
  function isMuted() { return muted; }
  function isSharing() { return sharing; }
  function currentRoom() { return roomId; }
  function setHandler(fn) { onChange = fn; }

  return { join, leave, toggleMute, isMuted, currentRoom, canShare, startSharing, stopSharing, toggleShare, isSharing, setHandler, getState };
})();
