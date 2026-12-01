import { ArrowRight, KeyRound, Users, X } from "lucide-react";
import { useState } from "react";

interface RoomEntryProps {
  initialMode: "create" | "join";
  connected: boolean;
  error: string | null;
  onClose: () => void;
  onCreate: (payload: { name: string; capacity: number; playerName: string }) => Promise<boolean>;
  onJoin: (payload: { code: string; playerName: string }) => Promise<boolean>;
}

export function RoomEntry({
  initialMode,
  connected,
  error,
  onClose,
  onCreate,
  onJoin
}: RoomEntryProps) {
  const [mode, setMode] = useState(initialMode);
  const [playerName, setPlayerName] = useState("");
  const [roomName, setRoomName] = useState("Đêm hội đồng nghiệp");
  const [code, setCode] = useState("");
  const [capacity, setCapacity] = useState(8);
  const [submitting, setSubmitting] = useState(false);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitting(true);
    try {
      if (mode === "create") {
        await onCreate({ name: roomName, capacity, playerName });
      } else {
        await onJoin({ code, playerName });
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="entry-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className="entry-dialog" role="dialog" aria-modal="true" aria-labelledby="entry-title">
        <button className="entry-close" type="button" aria-label="Đóng" onClick={onClose}><X size={18} /></button>
        <p className="section-kicker">ĐÊM NAY BẮT ĐẦU TỪ ĐÂY</p>
        <h2 id="entry-title">{mode === "create" ? "Tạo một căn phòng" : "Trở lại ngôi làng"}</h2>
        <p className="entry-description">
          {mode === "create" ? "Mời đồng nghiệp bằng mã phòng sau khi tạo." : "Nhập mã phòng bạn được chia sẻ."}
        </p>
        <div className="entry-tabs" role="tablist" aria-label="Chọn thao tác">
          <button type="button" role="tab" aria-selected={mode === "create"} onClick={() => setMode("create")}>
            <Users size={15} /> Tạo phòng
          </button>
          <button type="button" role="tab" aria-selected={mode === "join"} onClick={() => setMode("join")}>
            <KeyRound size={15} /> Tham gia
          </button>
        </div>
        <form className="entry-form" onSubmit={submit}>
          <label>
            Tên hiển thị
            <input
              autoFocus
              autoComplete="nickname"
              maxLength={20}
              minLength={2}
              placeholder="Ví dụ: Minh"
              required
              value={playerName}
              onChange={(event) => setPlayerName(event.target.value)}
            />
          </label>
          {mode === "create" ? (
            <>
              <label>
                Tên phòng
                <input
                  maxLength={32}
                  minLength={2}
                  required
                  value={roomName}
                  onChange={(event) => setRoomName(event.target.value)}
                />
              </label>
              <label>
                Số người tối đa
                <select value={capacity} onChange={(event) => setCapacity(Number(event.target.value))}>
                  {Array.from({ length: 7 }, (_, index) => index + 6).map((number) => (
                    <option key={number} value={number}>{number} người</option>
                  ))}
                </select>
              </label>
            </>
          ) : (
            <label>
              Mã phòng
              <input
                autoCapitalize="characters"
                maxLength={6}
                minLength={5}
                placeholder="VD: A7K2M9"
                required
                value={code}
                onChange={(event) => setCode(event.target.value.toUpperCase())}
              />
            </label>
          )}
          {error && <p className="form-error" role="alert">{error}</p>}
          {!connected && <p className="form-error" role="status">Đang kết nối máy chủ, vui lòng đợi một chút.</p>}
          <button className="button button-primary entry-submit" disabled={!connected || submitting} type="submit">
            {submitting ? "Đang vào phòng..." : mode === "create" ? "Tạo phòng" : "Tham gia phòng"}
            {!submitting && <ArrowRight size={16} />}
          </button>
        </form>
        <p className="entry-footnote">Mã phòng chỉ hoạt động khi người tạo đang trực tuyến.</p>
      </section>
    </div>
  );
}
