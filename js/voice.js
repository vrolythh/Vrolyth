const Voice = (() => {
  let localStream = null, roomId = null, myUid = null, unsub = null, muted = false;
  const peers = new Map();
  const ice = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }] };
  const col = () => db.collection("callSignals").doc(roomId).collection("signals");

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
  }

  async function flushIce(entry) {
    if (!entry?.pc?.remoteDescription) return;
    const pending = entry.pending || [];
    entry.pending = [];
    for (const c of pending) {
      try { await entry.pc.addIceCandidate(new RTCIceCandidate(c)); } catch (_) {}
    }
  }

  function pcFor(remote) {
    if (!localStream) throw new Error("Brak dostępu do mikrofonu.");
    const pc = new RTCPeerConnection(ice);
    localStream.getTracks().forEach((t) => pc.addTrack(t, localStream));
    pc.onicecandidate = (e) => { if (e.candidate) signal(remote, "ice", e.candidate.toJSON()); };
    pc.onconnectionstatechange = () => {
      if (["failed", "closed", "disconnected"].includes(pc.connectionState)) {
        if (pc.connectionState === "failed" || pc.connectionState === "closed") hang(remote);
      }
    };
    pc.ontrack = (e) => {
      let audio = document.getElementById("audio-" + remote);
      if (!audio) {
        audio = document.createElement("audio");
        audio.id = "audio-" + remote;
        audio.autoplay = true;
        audio.playsInline = true;
        audio.setAttribute("playsinline", "");
        document.body.appendChild(audio);
      }
      audio.srcObject = e.streams[0] || new MediaStream(e.track ? [e.track] : []);
    };
    const entry = { pc, pending: [] };
    peers.set(remote, entry);
    return entry;
  }

  async function offer(remote) {
    if (remote === myUid || peers.has(remote)) return;
    const entry = pcFor(remote);
    const o = await entry.pc.createOffer();
    await entry.pc.setLocalDescription(o);
    await signal(remote, "offer", { sdp: o.sdp, type: o.type });
  }

  async function onSignal(s) {
    if (!s || s.to !== myUid) return;
    try {
      if (s.type === "offer") {
        const entry = peers.get(s.from) || pcFor(s.from);
        await entry.pc.setRemoteDescription(new RTCSessionDescription(s.payload));
        await flushIce(entry);
        const a = await entry.pc.createAnswer();
        await entry.pc.setLocalDescription(a);
        await signal(s.from, "answer", { sdp: a.sdp, type: a.type });
      } else if (s.type === "answer" && peers.get(s.from)) {
        const entry = peers.get(s.from);
        await entry.pc.setRemoteDescription(new RTCSessionDescription(s.payload));
        await flushIce(entry);
      } else if (s.type === "ice") {
        const entry = peers.get(s.from);
        if (!entry) return;
        if (!entry.pc.remoteDescription) entry.pending.push(s.payload);
        else {
          try { await entry.pc.addIceCandidate(new RTCIceCandidate(s.payload)); } catch (_) {}
        }
      } else if (s.type === "leave") hang(s.from);
    } catch (err) {
      console.warn("Błąd sygnału WebRTC", err);
    }
  }

  async function join(room, uid, members) {
    await leave();
    roomId = room;
    myUid = uid;
    muted = false;
    localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    unsub = col().where("to", "==", uid).onSnapshot((snap) => {
      snap.docChanges().forEach((c) => { if (c.type === "added") onSignal(c.doc.data()); });
    }, (err) => console.warn("Sygnały rozmowy", err));
    for (const other of members || []) {
      if (other !== uid && uid < other) await offer(other);
    }
    await db.collection("callRooms").doc(room).set({
      members: firebase.firestore.FieldValue.arrayUnion(uid),
      updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });
  }

  async function leave() {
    const prevRoom = roomId;
    const prevUid = myUid;
    const others = [...peers.keys()];
    if (prevRoom && prevUid) {
      for (const id of others) {
        try { await signal(id, "leave", null); } catch (_) {}
      }
      try {
        await db.collection("callRooms").doc(prevRoom).set({
          members: firebase.firestore.FieldValue.arrayRemove(prevUid),
          updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
        }, { merge: true });
      } catch (_) {}
    }
    others.forEach(hang);
    if (unsub) { try { unsub(); } catch (_) {} }
    unsub = null;
    localStream?.getTracks().forEach((t) => t.stop());
    localStream = null;
    roomId = null;
    myUid = null;
    muted = false;
  }

  function toggleMute() {
    muted = !muted;
    localStream?.getAudioTracks().forEach((t) => { t.enabled = !muted; });
    return muted;
  }

  function isMuted() { return muted; }
  function currentRoom() { return roomId; }

  return { join, leave, toggleMute, isMuted, currentRoom };
})();
