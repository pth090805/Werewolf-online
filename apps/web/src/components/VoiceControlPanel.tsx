import { useState } from "react";
import {
  AlertCircle,
  ChevronDown,
  ChevronUp,
  LoaderCircle,
  Mic,
  MicOff,
  Radio,
  Signal,
  Volume2,
  VolumeX
} from "lucide-react";
import type { PlayerView } from "@werewolf/shared";
import type { useRoomVoice } from "../hooks/useRoomVoice";

type VoiceControls = ReturnType<typeof useRoomVoice>;

const connectionLabels = {
  connecting: "Đang kết nối",
  connected: "Đã kết nối",
  reconnecting: "Đang kết nối lại",
  disconnected: "Mất kết nối",
  error: "Lỗi kết nối"
} as const;

export function VoiceControlPanel({
  players,
  playerId,
  connected,
  voice
}: {
  players: PlayerView[];
  playerId: string;
  connected: boolean;
  voice: VoiceControls;
}) {
  const [expanded, setExpanded] = useState(false);
  const remotePlayers = players.filter((player) => player.id !== playerId);
  const microphoneOn = voice.microphoneState === "on";

  const toggleSpeaker = () => {
    const enabled = !voice.speakerEnabled;
    voice.setSpeakerEnabled(enabled);
    if (enabled) void voice.resumePlayback();
  };

  const getPeerStatus = (id: string) => {
    if (!players.find((player) => player.id === id)?.online) return "disconnected";
    return voice.peerStates[id]?.status ?? "connecting";
  };

  return (
    <section className={`voice-control-panel${expanded ? " is-expanded" : ""}`} aria-label="Điều khiển giọng nói">
      {remotePlayers.map((player) => (
        <audio
          key={player.id}
          autoPlay
          playsInline
          ref={(element) => voice.registerAudioElement(player.id, element)}
          aria-hidden="true"
        />
      ))}
      <div className="voice-control-main">
        <div className="voice-control-brand">
          <Radio size={16} />
          <span>VOICE</span>
          <span className={`voice-server-indicator${connected ? " is-online" : ""}`} title={connected ? "Đã kết nối máy chủ" : "Mất kết nối máy chủ"} />
        </div>
        <button
          className={`voice-control-button${microphoneOn ? " is-active" : ""}${voice.microphoneState === "blocked" || voice.microphoneState === "error" ? " has-error" : ""}`}
          type="button"
          disabled={!connected}
          aria-label={microphoneOn ? "Tắt micro" :
            voice.microphoneState === "blocked" ? "Micro bị chặn quyền truy cập, thử bật lại" :
              voice.microphoneState === "error" ? "Micro gặp lỗi, thử bật lại" : "Bật micro"}
          title={microphoneOn ? "Tắt micro của bạn" : "Bật micro (trình duyệt sẽ yêu cầu quyền truy cập)"}
          onClick={() => void voice.setMicrophoneEnabled(!microphoneOn)}
        >
          {microphoneOn ? <Mic size={17} /> : <MicOff size={17} />}
          <span>{microphoneOn ? (voice.talking ? "Bạn đang nói" : "Micro bật") :
            voice.microphoneState === "blocked" ? "Micro bị chặn" :
              voice.microphoneState === "error" ? "Lỗi micro" : "Micro tắt"}</span>
        </button>
        <button
          className={`voice-control-button${voice.speakerEnabled ? " is-active" : ""}`}
          type="button"
          aria-label={voice.speakerEnabled ? "Tắt loa" : "Bật loa"}
          title={voice.speakerEnabled ? "Tắt tiếng mọi người khác trên thiết bị này" : "Bật tiếng người chơi khác"}
          onClick={toggleSpeaker}
        >
          {voice.speakerEnabled ? <Volume2 size={17} /> : <VolumeX size={17} />}
          <span>{voice.speakerEnabled ? "Loa bật" : "Loa tắt"}</span>
        </button>
        <button
          className="voice-expand-button"
          type="button"
          aria-expanded={expanded}
          aria-label={expanded ? "Thu gọn danh sách voice" : "Mở âm lượng và trạng thái người chơi"}
          title={expanded ? "Thu gọn" : "Mở âm lượng và trạng thái từng người chơi"}
          onClick={() => setExpanded((value) => !value)}
        >
          <span>{remotePlayers.length} người</span>
          {expanded ? <ChevronDown size={17} /> : <ChevronUp size={17} />}
        </button>
      </div>

      {voice.voiceError && !expanded && <p className="voice-error-inline" role="status">{voice.voiceError}</p>}
      {voice.playbackBlocked && (
        <button className="voice-playback-notice" type="button" onClick={() => void voice.resumePlayback()}>
          Nhấn để bật âm thanh người chơi khác
        </button>
      )}
      {expanded && (
        <div className="voice-player-list">
          <div className="voice-list-heading">
            <strong>Người chơi</strong>
            <span>Âm lượng riêng</span>
          </div>
          {remotePlayers.map((player) => {
            const status = getPeerStatus(player.id);
            const voiceState = voice.participantStates[player.id];
            const microphone = voiceState?.microphone ?? "off";
            const isSpeaking = voiceState?.speaking === true && microphone === "on";
            const errorStatus = microphone === "blocked" || microphone === "error" || status === "error";
            const microphoneLabel = microphone === "blocked" ? "Micro bị chặn" :
              microphone === "error" ? "Lỗi micro" :
                microphone === "on" ? "Micro bật" : "Micro tắt";
            return (
              <div className={`voice-player-row${isSpeaking ? " is-speaking" : ""}`} key={player.id}>
                <span className={`voice-player-avatar${isSpeaking ? " is-speaking" : ""}`}>{player.avatar}</span>
                <div className="voice-player-info">
                  <strong>{player.name}</strong>
                  <span className={`voice-player-status is-${errorStatus ? "error" : status}`}>
                    {status === "connecting" || status === "reconnecting"
                      ? <LoaderCircle size={12} className="voice-status-spinner" />
                      : errorStatus ? <AlertCircle size={12} /> : <Signal size={12} />}
                    {isSpeaking ? "Đang nói" : `${connectionLabels[status]} · ${microphoneLabel}`}
                  </span>
                </div>
                <label className="voice-player-volume">
                  <span>{voice.volumes[player.id] ?? 100}%</span>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    step="1"
                    value={voice.volumes[player.id] ?? 100}
                    aria-label={`Âm lượng của ${player.name}`}
                    title={`Điều chỉnh riêng âm lượng của ${player.name}`}
                    onChange={(event) => voice.setPlayerVolume(player.id, Number(event.currentTarget.value))}
                  />
                </label>
              </div>
            );
          })}
          {remotePlayers.length === 0 && <p className="voice-empty">Chưa có người chơi khác trong phòng.</p>}
          {voice.voiceError && <p className="voice-error" role="status">{voice.voiceError}</p>}
        </div>
      )}
    </section>
  );
}
