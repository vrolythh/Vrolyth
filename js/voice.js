const Voice = (() => {
  let localStream = null, roomId = null, myUid = null, unsub = null, muted = false;
  const peers = new Map();
  const ice = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }] };
  const col = () => db.collection("callSignals").doc(roomId).collection("signals");

  async function signal(to, type, payload) {
    await col().add({ from: myUid, to, type, payload, createdAt: firebase.firestore.FieldValue.serverTimestamp() });
  }

  function hang(id) {
    peers.get(id)?.pc.close();
    peers.delete(id);
    document.getElementById("audio-" + id)?.remove();
  }

  function pcFor(remote) {
    const pc = new RTCPeerConnection(ice);
    localStream.getTracks().forEach((t) => pc.addTrack(t, localStream));
    pc.onicecandidate = (e) => { if (e.candidate) signal(remote, "ice", e.candidate.toJSON()); };
    pc.ontrack = (e) => {
      let audio = document.getElementById("audio-" + remote);
      if (!audio) {
        audio = document.createElement("audio");
        audio.id = "audio-" + remote;
        audio.autoplay = true;
        document.body.appendChild(audio);
      }
      audio.srcObject = e.streams[0];
    };
    peers.set(remote, { pc });
    return pc;
  }

  async function offer(remote) {
    if (remote === myUid || peers.has(remote)) return;
    const pc = pcFor(remote);
    const o = await pc.createOffer();
    await pc.setLocalDescription(o);
    await signal(remote, "offer", { sdp: o.sdp, type: o.type });
  }

  async function onSignal(s) {
    if (!s || s.to !== myUid) return;
    if (s.type === "offer") {
      const pc = peers.get(s.from)?.pc || pcFor(s.from);
      await pc.setRemoteDescription(new RTCSessionDescription(s.payload));
      const a = await pc.createAnswer();
      await pc.setLocalDescription(a);
      await signal(s.from, "answer", { sdp: a.sdp, type: a.type });
    } else if (s.type === "answer" && peers.get(s.from)) {
      await peers.get(s.from).pc.setRemoteDescription(new RTCSessionDescription(s.payload));
    } else if (s.type === "ice" && peers.get(s.from)) {
      try { await peers.get(s.from).pc.addIceCandidate(new RTCIceCandidate(s.payload)); } catch (_) {}
    } else if (s.type === "leave") hang(s.from);
  }

  async function join(room, uid, members) {
    await leave();
    roomId = room; myUid = uid;
    localStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    unsub = col().where("to", "==", uid).onSnapshot((snap) => {
      snap.docChanges().forEach((c) => { if (c.type === "added") onSignal(c.doc.data()); });
    });
    for (const other of members) if (other !== uid && uid < other) await offer(other);
    await db.collection("callRooms").doc(room).set({
      members: firebase.firestore.FieldValue.arrayUnion(uid),
      updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });
  }

  async function leave() {
    if (roomId && myUid) {
      try {
        await db.collection("callRooms").doc(roomId).set({ members: firebase.firestore.FieldValue.arrayRemove(myUid) }, { merge: true });
      } catch (_) {}
    }
    [...peers.keys()].forEach(hang);
    if (unsub) unsub();
    unsub = null;
    localStream?.getTracks().forEach((t) => t.stop());
    localStream = null;
    roomId = null;
  }

  function toggleMute() {
    muted = !muted;
    localStream?.getAudioTracks().forEach((t) => { t.enabled = !muted; });
    return muted;
  }

  return { join, leave, toggleMute };
})();
