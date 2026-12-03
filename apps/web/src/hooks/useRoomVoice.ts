import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  ClientToServerEvents,
  RoomSnapshot,
  ServerToClientEvents,
  VoiceMicrophoneState,
  VoiceParticipantState,
  VoiceSignalPayload
} from "@werewolf/shared";
import type { Socket } from "socket.io-client";

type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;
type PeerStatus = "connecting" | "connected" | "reconnecting" | "disconnected" | "error";
type RemotePeer = {
  status: PeerStatus;
  stream: MediaStream | null;
};
type PeerConnectionRecord = {
  connection: RTCPeerConnection;
  audioSender: RTCRtpSender;
  pendingCandidates: RTCIceCandidateInit[];
};
type IncomingSignal = VoiceSignalPayload & { fromPlayerId: string };

const ICE_SERVERS: RTCIceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun.cloudflare.com:3478" }
];
const SPEECH_START_RMS = 0.008;
const SPEECH_END_RMS = 0.005;

function isPermissionFailure(error: unknown): boolean {
  return error instanceof DOMException &&
    (error.name === "NotAllowedError" || error.name === "SecurityError");
}

function getPeerStatus(state: RTCPeerConnectionState): PeerStatus {
  if (state === "connected") return "connected";
  if (state === "disconnected") return "reconnecting";
  if (state === "failed") return "error";
  if (state === "closed") return "disconnected";
  return "connecting";
}

export function useRoomVoice(
  socket: GameSocket | null,
  room: RoomSnapshot | null,
  playerId: string | null,
  connected: boolean
) {
  const [microphoneState, setMicrophoneState] = useState<VoiceMicrophoneState>("off");
  const [speakerEnabled, setSpeakerEnabled] = useState(true);
  const [talking, setTalking] = useState(false);
  const [peerStates, setPeerStates] = useState<Record<string, RemotePeer>>({});
  const [participantStates, setParticipantStates] = useState<Record<string, VoiceParticipantState>>({});
  const [volumes, setVolumes] = useState<Record<string, number>>({});
  const [playbackBlocked, setPlaybackBlocked] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const peerConnections = useRef(new Map<string, PeerConnectionRecord>());
  const localStream = useRef<MediaStream | null>(null);
  const audioContext = useRef<AudioContext | null>(null);
  const analyser = useRef<AnalyserNode | null>(null);
  const meterTimer = useRef<number | null>(null);
  const talkingRef = useRef(false);
  const audioElements = useRef(new Map<string, HTMLAudioElement>());
  const activeRoomCode = useRef<string | null>(null);
  const knownRemotePlayerIds = useRef(new Set<string>());
  const remotePlayersKey = useMemo(
    () => room?.players.filter((player) => player.id !== playerId && player.online).map((player) => player.id).sort().join(",") ?? "",
    [room?.players, playerId]
  );

  const publishState = useCallback((microphone: VoiceMicrophoneState, speaking: boolean) => {
    if (!socket?.connected) return;
    socket.timeout(4000).emit("voice:state", { microphone, speaking }, (error, result) => {
      if (error || !result.ok) setVoiceError(result && !result.ok ? result.error : "Không gửi được trạng thái micro.");
    });
  }, [socket]);

  const updatePeer = useCallback((id: string, update: Partial<RemotePeer>) => {
    setPeerStates((current) => ({
      ...current,
      [id]: { status: current[id]?.status ?? "connecting", stream: current[id]?.stream ?? null, ...update }
    }));
  }, []);

  const sendSignal = useCallback((targetPlayerId: string, signal: Omit<VoiceSignalPayload, "targetPlayerId">) => {
    if (!socket?.connected) return;
    socket.timeout(5000).emit("voice:signal", { targetPlayerId, ...signal } as VoiceSignalPayload, (error, result) => {
      if (error || !result.ok) {
        updatePeer(targetPlayerId, { status: "error" });
        setVoiceError(result && !result.ok ? result.error : "Không gửi được tín hiệu voice.");
      }
    });
  }, [socket, updatePeer]);

  const createPeer = useCallback((remotePlayerId: string): PeerConnectionRecord => {
    const existing = peerConnections.current.get(remotePlayerId);
    if (existing) return existing;
    const connection = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    const transceiver = connection.addTransceiver("audio", { direction: "sendrecv" });
    const record = {
      connection,
      audioSender: transceiver.sender,
      pendingCandidates: []
    };
    peerConnections.current.set(remotePlayerId, record);
    updatePeer(remotePlayerId, { status: "connecting" });

    connection.onicecandidate = (event) => {
      if (event.candidate) {
        sendSignal(remotePlayerId, {
          candidate: {
            candidate: event.candidate.candidate,
            sdpMid: event.candidate.sdpMid,
            sdpMLineIndex: event.candidate.sdpMLineIndex,
            usernameFragment: event.candidate.usernameFragment
          }
        });
      }
    };
    connection.ontrack = (event) => {
      const stream = event.streams[0] ?? new MediaStream([event.track]);
      updatePeer(remotePlayerId, { stream });
    };
    connection.onconnectionstatechange = () => {
      updatePeer(remotePlayerId, { status: getPeerStatus(connection.connectionState) });
    };

    const localAudioTrack = localStream.current?.getAudioTracks()[0] ?? null;
    if (localAudioTrack) {
      void transceiver.sender.replaceTrack(localAudioTrack).catch(() => {
        updatePeer(remotePlayerId, { status: "error" });
        setVoiceError("Không thể gửi âm thanh đến người chơi này.");
      });
    }
    return record;
  }, [sendSignal, updatePeer]);

  const flushCandidates = useCallback(async (record: PeerConnectionRecord) => {
    if (!record.connection.remoteDescription) return;
    const candidates = record.pendingCandidates.splice(0);
    for (const candidate of candidates) await record.connection.addIceCandidate(candidate);
  }, []);

  useEffect(() => {
    if (!socket) return;
    const onVoiceState = (state: VoiceParticipantState) => {
      setParticipantStates((current) => ({ ...current, [state.playerId]: state }));
    };
    const onVoiceSignal = (signal: IncomingSignal) => {
      if (signal.targetPlayerId !== playerId || !knownRemotePlayerIds.current.has(signal.fromPlayerId)) return;
      const record = createPeer(signal.fromPlayerId);
      void (async () => {
        try {
          if (signal.description) {
            await record.connection.setRemoteDescription(signal.description);
            await flushCandidates(record);
            if (signal.description.type === "offer") {
              const answer = await record.connection.createAnswer();
              await record.connection.setLocalDescription(answer);
              sendSignal(signal.fromPlayerId, {
                description: { type: "answer", sdp: answer.sdp ?? "" }
              });
            }
          } else if (signal.candidate) {
            if (record.connection.remoteDescription) {
              await record.connection.addIceCandidate(signal.candidate);
            } else {
              record.pendingCandidates.push(signal.candidate);
            }
          }
        } catch {
          updatePeer(signal.fromPlayerId, { status: "error" });
          setVoiceError("Không thể thiết lập kết nối voice với người chơi này.");
        }
      })();
    };
    socket.on("voice:state", onVoiceState);
    socket.on("voice:signal", onVoiceSignal);
    return () => {
      socket.off("voice:state", onVoiceState);
      socket.off("voice:signal", onVoiceSignal);
    };
  }, [socket, playerId, createPeer, flushCandidates, sendSignal, updatePeer]);

  useEffect(() => {
    if (!room) {
      setParticipantStates({});
      return;
    }
    setParticipantStates((current) => {
      const next = Object.fromEntries(room.voiceParticipants.map((state) => [state.playerId, state]));
      for (const [id, state] of Object.entries(current)) {
        if (!next[id] && room.players.some((player) => player.id === id)) next[id] = state;
      }
      return next;
    });
  }, [room?.code, room?.voiceParticipants, room?.players]);

  useEffect(() => {
    if (activeRoomCode.current !== (room?.code ?? null)) {
      for (const record of peerConnections.current.values()) record.connection.close();
      peerConnections.current.clear();
      setPeerStates({});
      activeRoomCode.current = room?.code ?? null;
    }
    const roomPlayerIds = new Set(remotePlayersKey ? remotePlayersKey.split(",") : []);
    knownRemotePlayerIds.current = roomPlayerIds;
    if (!connected || !socket || !playerId || !room) {
      for (const record of peerConnections.current.values()) record.connection.close();
      peerConnections.current.clear();
      setPeerStates({});
      return;
    }

    for (const [remoteId, record] of peerConnections.current) {
      if (!roomPlayerIds.has(remoteId)) {
        record.connection.close();
        peerConnections.current.delete(remoteId);
        setPeerStates((current) => {
          const next = { ...current };
          delete next[remoteId];
          return next;
        });
      }
    }

    for (const remoteId of roomPlayerIds) {
      if (peerConnections.current.has(remoteId)) continue;
      const record = createPeer(remoteId);
      if (playerId.localeCompare(remoteId) < 0) {
        void (async () => {
          try {
            const offer = await record.connection.createOffer();
            await record.connection.setLocalDescription(offer);
            sendSignal(remoteId, { description: { type: "offer", sdp: offer.sdp ?? "" } });
          } catch {
            updatePeer(remoteId, { status: "error" });
            setVoiceError("Không thể khởi động kết nối voice.");
          }
        })();
      }
    }
  }, [connected, socket, playerId, room?.code, remotePlayersKey, createPeer, sendSignal, updatePeer]);

  const stopMeter = useCallback(() => {
    if (meterTimer.current !== null) window.clearInterval(meterTimer.current);
    meterTimer.current = null;
    if (audioContext.current) void audioContext.current.close();
    audioContext.current = null;
    analyser.current = null;
    talkingRef.current = false;
    setTalking(false);
  }, []);

  const startMeter = useCallback((stream: MediaStream) => {
    stopMeter();
    const context = new AudioContext();
    const meter = context.createAnalyser();
    meter.fftSize = 512;
    context.createMediaStreamSource(stream).connect(meter);
    void context.resume();
    audioContext.current = context;
    analyser.current = meter;
    const samples = new Float32Array(meter.fftSize);
    let activeSamples = 0;
    let quietSamples = 0;
    meterTimer.current = window.setInterval(() => {
      if (!analyser.current) return;
      analyser.current.getFloatTimeDomainData(samples);
      const rms = Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length);
      if (!talkingRef.current && rms > SPEECH_START_RMS) {
        activeSamples += 1;
        quietSamples = 0;
        if (activeSamples >= 2) {
          talkingRef.current = true;
          setTalking(true);
          publishState("on", true);
        }
      } else if (talkingRef.current && rms < SPEECH_END_RMS) {
        quietSamples += 1;
        activeSamples = 0;
        if (quietSamples >= 3) {
          talkingRef.current = false;
          setTalking(false);
          publishState("on", false);
        }
      } else {
        activeSamples = 0;
        quietSamples = 0;
      }
    }, 100);
  }, [publishState, stopMeter]);

  useEffect(() => {
    if (connected) {
      if (room) publishState("off", false);
      return;
    }
    for (const track of localStream.current?.getAudioTracks() ?? []) track.enabled = false;
    stopMeter();
    setMicrophoneState("off");
  }, [connected, room?.code, publishState, stopMeter]);

  useEffect(() => {
    if (room) return;
    localStream.current?.getTracks().forEach((track) => {
      track.onended = null;
      track.stop();
    });
    localStream.current = null;
    stopMeter();
    setMicrophoneState("off");
  }, [room?.code, stopMeter]);

  const resumePlayback = useCallback(async () => {
    const elements = [...audioElements.current.values()].filter((element) => element.srcObject !== null);
    const outcomes = await Promise.allSettled(elements.map((element) => element.play()));
    setPlaybackBlocked(outcomes.some((outcome) => outcome.status === "rejected"));
  }, []);

  const setMicrophoneEnabled = useCallback(async (enabled: boolean) => {
    setVoiceError(null);
    if (!enabled) {
      for (const track of localStream.current?.getAudioTracks() ?? []) track.enabled = false;
      stopMeter();
      setMicrophoneState("off");
      publishState("off", false);
      return;
    }
    if (speakerEnabled) void resumePlayback();
    if (microphoneState === "on" && localStream.current) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      setMicrophoneState("error");
      setVoiceError("Trình duyệt không hỗ trợ truy cập micro. Hãy dùng HTTPS hoặc localhost.");
      publishState("error", false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false
      });
      localStream.current?.getTracks().forEach((track) => track.stop());
      localStream.current = stream;
      const track = stream.getAudioTracks()[0];
      if (!track) throw new Error("Không tìm thấy micro trong luồng media.");
      track.enabled = true;
      for (const record of peerConnections.current.values()) await record.audioSender.replaceTrack(track);
      track.onended = () => {
        setMicrophoneState("error");
        setVoiceError("Micro đã ngắt kết nối.");
        stopMeter();
        publishState("error", false);
      };
      setMicrophoneState("on");
      publishState("on", false);
      startMeter(stream);
    } catch (error) {
      localStream.current?.getTracks().forEach((track) => {
        track.enabled = false;
        track.stop();
      });
      localStream.current = null;
      for (const record of peerConnections.current.values()) {
        void record.audioSender.replaceTrack(null);
      }
      stopMeter();
      const state = isPermissionFailure(error) ? "blocked" : "error";
      setMicrophoneState(state);
      setVoiceError(
        state === "blocked"
          ? "Trình duyệt đã chặn quyền truy cập micro. Hãy cho phép micro trong cài đặt trang."
          : error instanceof Error ? error.message : "Không thể bật micro."
      );
      publishState(state, false);
    }
  }, [microphoneState, publishState, resumePlayback, speakerEnabled, startMeter, stopMeter]);

  const setPlayerVolume = useCallback((remotePlayerId: string, volume: number) => {
    setVolumes((current) => ({ ...current, [remotePlayerId]: Math.max(0, Math.min(100, volume)) }));
  }, []);

  const registerAudioElement = useCallback((remotePlayerId: string, element: HTMLAudioElement | null) => {
    if (element) audioElements.current.set(remotePlayerId, element);
    else audioElements.current.delete(remotePlayerId);
  }, []);

  useEffect(() => {
    for (const [id, element] of audioElements.current) {
      const peer = peerStates[id];
      if (peer?.stream && element.srcObject !== peer.stream) element.srcObject = peer.stream;
      else if (!peer?.stream && element.srcObject) {
        element.pause();
        element.srcObject = null;
      }
      element.muted = !speakerEnabled || volumes[id] === 0;
      element.volume = (volumes[id] ?? 100) / 100;
      if (speakerEnabled && peer?.stream) {
        void element.play().catch(() => setPlaybackBlocked(true));
      } else {
        element.pause();
      }
    }
  }, [peerStates, speakerEnabled, volumes]);

  useEffect(() => () => {
    stopMeter();
    for (const record of peerConnections.current.values()) record.connection.close();
    peerConnections.current.clear();
    localStream.current?.getTracks().forEach((track) => track.stop());
  }, [stopMeter]);

  return {
    microphoneState,
    setMicrophoneEnabled,
    speakerEnabled,
    setSpeakerEnabled,
    talking,
    peerStates,
    participantStates,
    volumes,
    setPlayerVolume,
    registerAudioElement,
    playbackBlocked,
    resumePlayback,
    voiceError
  };
}
