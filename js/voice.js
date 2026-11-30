const Voice = (() => {
  let localStream = null, screenStream = null, roomId = null, myUid = null, sessionId = null, joinTs = 0;
  let unsubSig = null, unsubRoom = null, muted = false, sharing = false;
  let heartbeatTimer = null, speakTimer = null, onChange = null, audioCtx = null;
  const peers = new Map();
  const speaking = new Set();
  const analysers = new Map();
  const signalWork = new Map();

  function isIOS() {
    const ua = navigator.userAgent || "";
    return /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  }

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
    try {
      const id = (sessionId || "s") + "_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 10);
      await col().doc(id).set({
        from: myUid,
        to,
        type,
        payload: payload || null,
        session: sessionId || null,
        ts: Date.now(),
        createdAt: firebase.firestore.FieldValue.serverTimestamp(),
      });
    } catch (err) {
      console.warn("signal write failed", type, to, err && (err.code || err.message || err));
      throw err;
    }
  }

  function hang(id) {
    const entry = peers.get(id);
    try { entry?.pc.close(); } catch (_) {}
    peers.delete(id);
    signalWork.delete(id);
    document.getElementById("audio-" + id)?.remove();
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

  function preferH264(transceiver) {
    try {
      if (!transceiver || !transceiver.setCodecPreferences || !RTCRtpSender.getCapabilities) return;
      const caps = RTCRtpSender.getCapabilities("video");
      if (!caps?.codecs?.length) return;
      const h264 = caps.codecs.filter((c) => /H264/i.test(c.mimeType));
      if (!h264.length) return;
      const rest = caps.codecs.filter((c) => !/H264/i.test(c.mimeType));
      transceiver.setCodecPreferences([...h264, ...rest]);
    } catch (_) {}
  }

  async function applyScreenParams(sender, track) {
    try { if (track) track.contentHint = "detail"; } catch (_) {}
    if (!sender || !sender.getParameters) return;
    try {
      const params = sender.getParameters();
      if (!params.encodings || !params.encodings.length) params.encodings = [{}];
      const ev = params.encodings[0];
      ev.maxBitrate = 2_000_000;
      ev.maxFramerate = 20;
      const settings = track && track.getSettings ? track.getSettings() : {};
      const h = settings.height || 0;
      if (h > 1080) ev.scaleResolutionDownBy = h / 1080;
      else ev.scaleResolutionDownBy = 1;
      params.degradationPreference = "balanced";
      await sender.setParameters(params);
    } catch (err) { console.warn("screen params", err); }
  }

  async function unlockAudio() {
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === "suspended") await audioCtx.resume();
    } catch (_) {}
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
        audio.setAttribute("autoplay", "");
        document.body.appendChild(audio);
      }
      audio.srcObject = stream;
      const play = () => audio.play().catch(() => {});
      play();
      audio.onloadedmetadata = play;
      hookAnalyser(remote, stream);
    }
    if (ev.track.kind === "video") {
      if (entry) entry.videoStream = stream;
      ev.track.onunmute = () => emit();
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

  async function makeOffer(remote) {
    const entry = peers.get(remote);
    if (!entry || entry.makingOffer) return;
    const pc = entry.pc;
    if (pc.signalingState !== "stable") return;
    try {
      entry.makingOffer = true;
      const offer = await pc.createOffer();
      if (pc.signalingState !== "stable") return;
      await pc.setLocalDescription(offer);
      await signal(remote, "offer", { sdp: pc.localDescription.sdp, type: pc.localDescription.type });
    } catch (err) {
      console.warn("makeOffer", err && (err.message || err.code || err));
    } finally {
      entry.makingOffer = false;
    }
  }

  function pcFor(remote) {
    if (peers.has(remote)) return peers.get(remote);
    if (!localStream) throw new Error("Brak dostępu do mikrofonu.");
    const pc = new RTCPeerConnection(ice());
    const entry = {
      pc, pending: [], makingOffer: false, ignoreOffer: false,
      polite: myUid > remote, restarting: false, videoStream: null, videoSender: null,
    };
    pc.onicecandidate = (e) => {
      if (!e.candidate) return;
      const json = e.candidate.toJSON ? e.candidate.toJSON() : { candidate: e.candidate.candidate, sdpMid: e.candidate.sdpMid, sdpMLineIndex: e.candidate.sdpMLineIndex };
      signal(remote, "ice", json).catch((err) => console.warn("ice signal", err && err.message));
    };
    pc.onicecandidateerror = (e) => console.warn("icecandidateerror", e && (e.errorText || e.errorCode || e));
    pc.ontrack = (e) => attachIncoming(remote, e);
    pc.onconnectionstatechange = () => {
      emit();
      if (pc.connectionState === "failed" || pc.connectionState === "disconnected") {
        if (entry.restarting) return;
        entry.restarting = true;
        setTimeout(() => {
          try {
            if (peers.get(remote)?.pc === pc && (pc.connectionState === "failed" || pc.connectionState === "disconnected")) {
              pc.restartIce();
            }
          } catch (_) {}
          entry.restarting = false;
        }, 800);
      }
    };
    pc.onnegotiationneeded = () => { makeOffer(remote); };
    localStream.getTracks().forEach((t) => pc.addTrack(t, localStream));
    try {
      const vt = pc.addTransceiver("video", { direction: "sendrecv" });
      preferH264(vt);
      entry.videoSender = vt.sender;
      if (sharing && screenStream) {
        const tr = screenStream.getVideoTracks()[0];
        if (tr) vt.sender.replaceTrack(tr);
      }
    } catch (err) { console.warn(err); }
    peers.set(remote, entry);
    // Don't rely solely on negotiationneeded — it is not always fired in headless Chrome.
    queueMicrotask(() => { makeOffer(remote); });
    return entry;
  }

  async function onSignal(s) {
    if (!s || s.to !== myUid) return;
    if (sessionId && s.session && s.session !== sessionId) return;
    if (s.ts && joinTs && Number(s.ts) < joinTs - 2000) return;
    if (s.type === "ice" && !s.payload) return;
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

  function enqueueSignal(s) {
    const from = s.from || "_";
    const prev = signalWork.get(from) || Promise.resolve();
    const next = prev.then(() => onSignal(s)).catch((e) => console.warn(e));
    signalWork.set(from, next);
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
      const payload = {
        members: firebase.firestore.FieldValue.arrayUnion(myUid),
        updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
      };
      payload["seen." + myUid] = Date.now();
      if (sessionId) payload.sessionId = sessionId;
      try {
        await roomRef().update(payload);
      } catch (_) {
        await roomRef().set({
          members: [myUid],
          seen: { [myUid]: Date.now() },
          sessionId,
          updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
        }, { merge: true });
      }
    } catch (_) {}
  }

  function prune(data) {
    const members = data?.members || [];
    const seen = data?.seen || {};
    const now = Date.now();
    if (data?.sessionId) sessionId = data.sessionId;
    roomMembers = members.filter((id) => {
      const t = seen[id];
      if (id === myUid) return true;
      const entry = peers.get(id);
      const live = entry && ["connected", "connecting"].includes(entry.pc.connectionState);
      if (live) return true;
      if (!t) return true;
      return now - Number(t) < 45000;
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
    await unlockAudio();
    roomId = room;
    myUid = uid;
    muted = false;
    sharing = false;
    sessionId = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    joinTs = Date.now();
    roomMembers = [];
    try {
      localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    } catch (err) {
      roomId = null; myUid = null; sessionId = null;
      throw micError(err);
    }
    hookAnalyser(uid, localStream);
    startSpeakLoop();
    try {
      const existing = await roomRef().get();
      const data = existing.data() || {};
      const seen = data.seen || {};
      const now = Date.now();
      const liveOthers = (data.members || []).filter((id) => {
        if (id === uid) return false;
        const t = seen[id];
        return !t || now - Number(t) < 45000;
      });
      if (data.sessionId && liveOthers.length) sessionId = data.sessionId;
      // Only connect to people already in the call room — never to a DM
      // participant list (that starts negotiation before the callee joins).
      roomMembers = liveOthers;
      await roomRef().set({
        members: firebase.firestore.FieldValue.arrayUnion(uid),
        seen: { ...(liveOthers.length ? seen : {}), [uid]: now },
        sessionId,
        updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
    } catch (err) {
      console.warn("callRooms", err);
    }
    try {
      const stale = await col().where("to", "==", uid).get();
      const mine = await col().where("from", "==", uid).get();
      const ops = [];
      stale.docs.concat(mine.docs).forEach((d) => {
        const data = d.data() || {};
        if (!data.session || data.session !== sessionId) ops.push(d.ref.delete());
      });
      const chunk = 400;
      for (let i = 0; i < ops.length; i += chunk) {
        await Promise.all(ops.slice(i, i + chunk));
      }
    } catch (err) {
      console.warn("signal cleanup", err && (err.code || err.message));
    }
    let sigReady = false;
    unsubSig = col().where("to", "==", uid).onSnapshot((snap) => {
      const changes = snap.docChanges().filter((c) => c.type === "added");
      if (!sigReady) {
        sigReady = true;
        changes.forEach((c) => {
          const s = { id: c.doc.id, ...c.doc.data() };
          if (s.session && sessionId && s.session === sessionId && (!s.ts || Number(s.ts) >= joinTs - 2000)) {
            enqueueSignal(s);
          }
        });
        return;
      }
      changes.forEach((c) => enqueueSignal({ id: c.doc.id, ...c.doc.data() }));
    }, (err) => console.warn("Sygnały rozmowy", err && (err.code || err.message)));
    unsubRoom = roomRef().onSnapshot((snap) => { if (snap.exists) prune(snap.data()); });
    for (const other of roomMembers) {
      if (other !== uid) { try { pcFor(other); } catch (_) {} }
    }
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
    signalWork.clear();
    roomMembers = [];
    roomId = null;
    myUid = null;
    sessionId = null;
    joinTs = 0;
    muted = false;
    if (audioCtx) { try { /* keep unlocked ctx */ } catch (_) {} }
    emit();
  }

  function toggleMute() {
    muted = !muted;
    localStream?.getAudioTracks().forEach((t) => { t.enabled = !muted; });
    emit();
    return muted;
  }

  function canShare() {
    if (typeof navigator === "undefined") return false;
    if (isIOS()) return false;
    return !!(navigator.mediaDevices && typeof navigator.mediaDevices.getDisplayMedia === "function");
  }

  async function startSharing() {
    if (!canShare()) throw new Error("Ta przeglądarka nie obsługuje udostępniania ekranu.");
    if (!roomId) throw new Error("Najpierw dołącz do rozmowy.");
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
    screenStream = stream;
    sharing = true;
    const track = stream.getVideoTracks()[0];
    try { track.contentHint = "detail"; } catch (_) {}
    track.onended = () => stopSharing();
    for (const [, entry] of peers) {
      try {
        if (entry.videoSender) await entry.videoSender.replaceTrack(track);
        else {
          const sender = entry.pc.getSenders().find((s) => !s.track || s.track.kind === "video");
          if (sender && (!sender.track || sender.track.kind === "video")) {
            await sender.replaceTrack(track);
            entry.videoSender = sender;
          } else entry.pc.addTrack(track, stream);
        }
        await applyScreenParams(entry.videoSender || entry.pc.getSenders().find((s) => s.track === track), track);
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
      try { if (entry.videoSender) await entry.videoSender.replaceTrack(null); } catch (_) {}
    }
    if (!silent) emit();
  }

  function toggleShare() { return sharing ? stopSharing() : startSharing(); }
  function isMuted() { return muted; }
  function isSharing() { return sharing; }
  function currentRoom() { return roomId; }
  function setHandler(fn) { onChange = fn; }

  function getDebug() {
    return {
      roomId, sessionId, myUid, members: roomMembers.slice(),
      localTracks: localStream ? localStream.getTracks().map((tr) => tr.kind + ":" + tr.readyState + ":" + tr.enabled) : [],
      peers: [...peers.entries()].map(([id, e]) => ({
        id,
        signaling: e.pc.signalingState,
        conn: e.pc.connectionState,
        ice: e.pc.iceConnectionState,
        makingOffer: e.makingOffer,
        gathering: e.pc.iceGatheringState,
        hasLocal: !!(e.pc.localDescription && e.pc.localDescription.type),
        hasRemote: !!(e.pc.remoteDescription && e.pc.remoteDescription.type),
        localType: e.pc.localDescription && e.pc.localDescription.type,
        localCand: !!(e.pc.localDescription && e.pc.localDescription.sdp && e.pc.localDescription.sdp.includes("candidate:")),
        remoteCand: !!(e.pc.remoteDescription && e.pc.remoteDescription.sdp && e.pc.remoteDescription.sdp.includes("candidate:")),
      })),
    };
  }

  async function getDiagnostics() {
    const rows = [];
    for (const [id, e] of peers) {
      const row = {
        id,
        connectionState: e.pc.connectionState,
        iceState: e.pc.iceConnectionState,
        signalingState: e.pc.signalingState,
        localType: "?",
        remoteType: "?",
        audioIn: 0,
        audioOut: 0,
        videoIn: 0,
      };
      try {
        const stats = await e.pc.getStats();
        let selected;
        stats.forEach((r) => {
          if (r.type === "candidate-pair" && (r.selected || r.state === "succeeded")) selected = r;
          if (r.type === "inbound-rtp" && r.kind === "audio") row.audioIn = r.bytesReceived || 0;
          if (r.type === "outbound-rtp" && r.kind === "audio") row.audioOut = r.bytesSent || 0;
          if (r.type === "inbound-rtp" && r.kind === "video") row.videoIn = r.bytesReceived || 0;
        });
        if (selected) {
          const local = stats.get(selected.localCandidateId);
          const remote = stats.get(selected.remoteCandidateId);
          if (local) row.localType = local.candidateType || local.type || "?";
          if (remote) row.remoteType = remote.candidateType || remote.type || "?";
        }
      } catch (_) {}
      rows.push(row);
    }
    return rows;
  }

  return {
    join, leave, toggleMute, isMuted, currentRoom, canShare,
    startSharing, stopSharing, toggleShare, isSharing, setHandler, getState,
    unlockAudio, getDiagnostics, getDebug, isIOS,
  };
})();
