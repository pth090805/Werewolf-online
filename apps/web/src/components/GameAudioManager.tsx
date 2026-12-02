import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Settings2, Volume2, VolumeX } from "lucide-react";
import type { GamePhase, RoomSnapshot } from "@werewolf/shared";
import { PhaseTransition, type PhaseAnnouncement } from "./PhaseTransition";

type AudioCue = "night" | "day" | "wolf" | "death" | "phase" | "vote";

interface AudioContextValue {
  playCue: (cue: AudioCue) => void;
  newlyDeadPlayerIds: string[];
  preferences: AudioPreferences;
  audioError: string | null;
  onEnableAudio: (enabled: boolean) => void;
  onToggleMusic: (enabled: boolean) => void;
  onToggleEffects: (enabled: boolean) => void;
  onVolumeChange: (volume: number) => void;
}

interface AudioPreferences {
  enabled: boolean;
  musicEnabled: boolean;
  effectsEnabled: boolean;
  volume: number;
}

interface GameAudioManagerProps {
  room: RoomSnapshot | null;
  playerId: string | null;
  children: ReactNode;
}

const AudioContext = createContext<AudioContextValue | null>(null);
const DEFAULT_PREFERENCES: AudioPreferences = {
  enabled: false,
  musicEnabled: true,
  effectsEnabled: true,
  volume: 0.36
};

function playTone(
  context: AudioContext,
  frequency: number,
  duration: number,
  volume: number,
  type: OscillatorType = "sine",
  endFrequency?: number,
  delay = 0
) {
  const startAt = context.currentTime + delay;
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, startAt);
  if (endFrequency) oscillator.frequency.exponentialRampToValueAtTime(endFrequency, startAt + duration);
  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.exponentialRampToValueAtTime(Math.max(volume, 0.0002), startAt + 0.035);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start(startAt);
  oscillator.stop(startAt + duration + 0.025);
}

function playWind(context: AudioContext, volume: number) {
  const sampleCount = Math.floor(context.sampleRate * 1.15);
  const buffer = context.createBuffer(1, sampleCount, context.sampleRate);
  const channel = buffer.getChannelData(0);
  for (let index = 0; index < sampleCount; index += 1) channel[index] = Math.random() * 2 - 1;

  const source = context.createBufferSource();
  const filter = context.createBiquadFilter();
  const gain = context.createGain();
  source.buffer = buffer;
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(520, context.currentTime);
  gain.gain.setValueAtTime(0.0001, context.currentTime);
  gain.gain.linearRampToValueAtTime(volume, context.currentTime + 0.2);
  gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 1.1);
  source.connect(filter);
  filter.connect(gain);
  gain.connect(context.destination);
  source.start();
  source.stop(context.currentTime + 1.15);
}

function startAmbient(context: AudioContext, phase: GamePhase, volume: number) {
  const sampleCount = context.sampleRate * 2;
  const buffer = context.createBuffer(1, sampleCount, context.sampleRate);
  const channel = buffer.getChannelData(0);
  for (let index = 0; index < sampleCount; index += 1) channel[index] = (Math.random() * 2 - 1) * 0.45;

  const source = context.createBufferSource();
  const filter = context.createBiquadFilter();
  const gain = context.createGain();
  const drone = context.createOscillator();
  const droneGain = context.createGain();
  const now = context.currentTime;
  source.buffer = buffer;
  source.loop = true;
  filter.type = "lowpass";
  filter.frequency.value = phase === "night" ? 420 : 250;
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(volume * 0.12, now + 1.5);
  drone.type = "sine";
  drone.frequency.value = phase === "night" ? 68 : 82;
  droneGain.gain.setValueAtTime(volume * 0.035, now);
  source.connect(filter);
  filter.connect(gain);
  gain.connect(context.destination);
  drone.connect(droneGain);
  droneGain.connect(context.destination);
  source.start();
  drone.start();

  return () => {
    const stopAt = context.currentTime + 0.08;
    gain.gain.cancelScheduledValues(context.currentTime);
    gain.gain.setTargetAtTime(0.0001, context.currentTime, 0.025);
    droneGain.gain.setTargetAtTime(0.0001, context.currentTime, 0.025);
    source.stop(stopAt);
    drone.stop(stopAt);
  };
}

function AudioSettings({
  preferences,
  audioError,
  onEnableAudio,
  onToggleMusic,
  onToggleEffects,
  onVolumeChange
}: {
  preferences: AudioPreferences;
  audioError: string | null;
  onEnableAudio: (enabled: boolean) => void;
  onToggleMusic: (enabled: boolean) => void;
  onToggleEffects: (enabled: boolean) => void;
  onVolumeChange: (volume: number) => void;
}) {
  return (
    <details className="game-audio-settings">
      <summary aria-label="Cài đặt âm thanh"><Settings2 size={16} /><span>Âm thanh</span></summary>
      <div className="game-audio-menu">
        <label className="game-audio-toggle">
          {preferences.enabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
          <span>Bật âm thanh</span>
          <input type="checkbox" checked={preferences.enabled} onChange={(event) => onEnableAudio(event.target.checked)} />
        </label>
        <label className="game-audio-toggle">
          <span>Nhạc nền</span>
          <input type="checkbox" checked={preferences.musicEnabled} onChange={(event) => onToggleMusic(event.target.checked)} />
        </label>
        <label className="game-audio-toggle">
          <span>Hiệu ứng</span>
          <input type="checkbox" checked={preferences.effectsEnabled} onChange={(event) => onToggleEffects(event.target.checked)} />
        </label>
        <label className="game-audio-volume">
          <span>Âm lượng</span>
          <input
            type="range"
            min="0"
            max="1"
            step="0.05"
            value={preferences.volume}
            onChange={(event) => onVolumeChange(Number(event.target.value))}
          />
        </label>
        {audioError && <p className="game-audio-error" role="status">{audioError}</p>}
      </div>
    </details>
  );
}

export function useGameAudio(): AudioContextValue {
  return useContext(AudioContext) ?? {
    playCue: () => undefined,
    newlyDeadPlayerIds: [],
    preferences: DEFAULT_PREFERENCES,
    audioError: null,
    onEnableAudio: () => undefined,
    onToggleMusic: () => undefined,
    onToggleEffects: () => undefined,
    onVolumeChange: () => undefined
  };
}

export function GameAudioControls() {
  const audio = useGameAudio();
  return (
    <AudioSettings
      preferences={audio.preferences}
      audioError={audio.audioError}
      onEnableAudio={audio.onEnableAudio}
      onToggleMusic={audio.onToggleMusic}
      onToggleEffects={audio.onToggleEffects}
      onVolumeChange={audio.onVolumeChange}
    />
  );
}

export function GameAudioManager({ room, playerId, children }: GameAudioManagerProps) {
  const [preferences, setPreferences] = useState(DEFAULT_PREFERENCES);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [phaseAnnouncement, setPhaseAnnouncement] = useState<PhaseAnnouncement | null>(null);
  const [deathAnnouncement, setDeathAnnouncement] = useState<PhaseAnnouncement | null>(null);
  const [newlyDeadPlayerIds, setNewlyDeadPlayerIds] = useState<string[]>([]);
  const audioContextRef = useRef<AudioContext | null>(null);
  const preferencesRef = useRef(preferences);
  const previousRoomRef = useRef<{ code: string; phase: GamePhase; alivePlayerIds: string[] } | null>(null);
  const announcementTimerRef = useRef<number | null>(null);
  const deathTimerRef = useRef<number | null>(null);

  useEffect(() => {
    preferencesRef.current = preferences;
  }, [preferences]);

  const playCue = useCallback((cue: AudioCue) => {
    const currentPreferences = preferencesRef.current;
    const context = audioContextRef.current;
    if (!currentPreferences.enabled || !currentPreferences.effectsEnabled || !context || currentPreferences.volume === 0) return;
    const volume = currentPreferences.volume * 0.16;
    if (cue === "night") {
      playWind(context, volume);
      playTone(context, 180, 0.75, volume * 0.65, "sine", 110, 0.12);
    } else if (cue === "day") {
      playTone(context, 620, 0.22, volume, "sine", undefined, 0.05);
      playTone(context, 820, 0.25, volume * 0.8, "sine", undefined, 0.28);
      playTone(context, 1020, 0.3, volume * 0.55, "sine", undefined, 0.56);
    } else if (cue === "wolf") {
      playTone(context, 115, 1.05, volume * 1.3, "sawtooth", 55);
      playTone(context, 62, 0.7, volume, "sine", 47, 0.1);
    } else if (cue === "death") {
      playTone(context, 175, 0.75, volume, "triangle", 58);
      playTone(context, 84, 0.9, volume * 0.8, "sine", 43, 0.14);
    } else if (cue === "phase") {
      playTone(context, 660, 0.38, volume * 0.8, "sine", 500);
      playTone(context, 510, 0.5, volume * 0.65, "sine", undefined, 0.12);
    } else if (cue === "vote") {
      playTone(context, 780, 0.3, volume, "triangle", 630);
      playTone(context, 960, 0.35, volume * 0.65, "sine", undefined, 0.08);
    }
  }, []);

  useEffect(() => {
    if (!room) {
      previousRoomRef.current = null;
      return;
    }
    const alivePlayerIds = room.players.filter((player) => player.alive).map((player) => player.id);
    const previous = previousRoomRef.current;
    previousRoomRef.current = { code: room.code, phase: room.phase, alivePlayerIds };
    if (!previous || previous.code !== room.code) return;

    if (previous.phase !== room.phase) {
      const phaseEvent: PhaseAnnouncement | null =
        room.phase === "night" || room.phase === "day" || room.phase === "vote" || room.phase === "hunter"
          ? { id: `${room.code}-${room.day}-${room.phase}-${Date.now()}`, kind: room.phase }
          : null;
      if (announcementTimerRef.current !== null) window.clearTimeout(announcementTimerRef.current);
      setPhaseAnnouncement(phaseEvent);
      if (phaseEvent) {
        announcementTimerRef.current = window.setTimeout(() => setPhaseAnnouncement(null), 2800);
        playCue(room.phase === "night" ? "night" : room.phase === "day" ? "day" : "phase");
        if (room.phase === "night" && room.ownRole === "wolf" && room.players.find((player) => player.id === playerId)?.alive) {
          playCue("wolf");
        }
      }
    }

    const currentAlive = new Set(alivePlayerIds);
    const newlyDead = previous.alivePlayerIds.filter((id) => !currentAlive.has(id));
    if (newlyDead.length) {
      const names = newlyDead.map((id) => room.players.find((player) => player.id === id)?.name ?? "Người chơi");
      if (deathTimerRef.current !== null) window.clearTimeout(deathTimerRef.current);
      setNewlyDeadPlayerIds(newlyDead);
      setDeathAnnouncement({ id: `${room.code}-death-${Date.now()}`, kind: "death", names });
      deathTimerRef.current = window.setTimeout(() => {
        setNewlyDeadPlayerIds([]);
        setDeathAnnouncement(null);
      }, 3000);
      playCue("death");
    }
  }, [room, playerId, playCue]);

  useEffect(() => {
    if (!preferences.enabled || !preferences.musicEnabled || preferences.volume === 0 || !room || !["night", "day"].includes(room.phase)) return;
    const context = audioContextRef.current;
    if (!context) return;
    const stopAmbient = startAmbient(context, room.phase, preferences.volume);
    return stopAmbient;
  }, [preferences.enabled, preferences.musicEnabled, preferences.volume, room?.phase]);

  useEffect(() => () => {
    if (announcementTimerRef.current !== null) window.clearTimeout(announcementTimerRef.current);
    if (deathTimerRef.current !== null) window.clearTimeout(deathTimerRef.current);
    const context = audioContextRef.current;
    if (context && context.state !== "closed") void context.close();
  }, []);

  const enableAudio = async (enabled: boolean) => {
    if (!enabled) {
      setPreferences((current) => ({ ...current, enabled: false }));
      return;
    }
    const AudioContextConstructor = window.AudioContext;
    if (!AudioContextConstructor) {
      setAudioError("Trình duyệt này không hỗ trợ phát âm thanh.");
      return;
    }
    const context = audioContextRef.current ?? new AudioContextConstructor();
    audioContextRef.current = context;
    try {
      await context.resume();
      setAudioError(null);
      setPreferences((current) => ({ ...current, enabled: true }));
    } catch {
      setAudioError("Chưa thể bật âm thanh. Hãy thử lại sau khi cho phép trình duyệt phát âm thanh.");
    }
  };

  const livingPlayer = room?.players.find((player) => player.id === playerId);
  const contextValue: AudioContextValue = {
    playCue,
    newlyDeadPlayerIds,
    preferences,
    audioError,
    onEnableAudio: (enabled) => void enableAudio(enabled),
    onToggleMusic: (musicEnabled) => setPreferences((current) => ({ ...current, musicEnabled })),
    onToggleEffects: (effectsEnabled) => setPreferences((current) => ({ ...current, effectsEnabled })),
    onVolumeChange: (volume) => setPreferences((current) => ({ ...current, volume }))
  };

  return (
    <AudioContext.Provider value={contextValue}>
      {children}
      {room && livingPlayer && (
        <PhaseTransition
          phase={room.phase}
          ownRole={room.ownRole}
          playerAlive={livingPlayer.alive}
          ownActionComplete={room.ownActionComplete}
          ownWitchActionAvailable={!!(room.ownWitchState?.healAvailable || room.ownWitchState?.poisonAvailable)}
          ownCupidActionAvailable={room.ownCupidActionAvailable}
          announcements={[phaseAnnouncement, deathAnnouncement].filter((announcement): announcement is PhaseAnnouncement => announcement !== null)}
        />
      )}
    </AudioContext.Provider>
  );
}
