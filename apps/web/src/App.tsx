import { useState } from "react";
import {
  ArrowDown,
  ArrowRight,
  Check,
  ChevronDown,
  CircleHelp,
  Compass,
  Moon,
  Radio,
  Shield,
  Sparkles,
  Sun,
  Users,
  WandSparkles,
  type LucideIcon
} from "lucide-react";
import { useRealtime } from "./hooks/useRealtime";
import { useRoomGame } from "./hooks/useRoomGame";
import { RoomEntry } from "./components/RoomEntry";
import { CharacterCollection } from "./components/CharacterCollection";
import { RoomScreen } from "./components/RoomScreen";
import { useTheme } from "./hooks/useTheme";

const highlights = [
  {
    icon: Users,
    title: "Cả đội cùng chơi",
    description: "Tụ họp đồng nghiệp ở bất cứ đâu, chỉ cần một đường link."
  },
  {
    icon: Shield,
    title: "Vai trò bí mật",
    description: "Thông tin riêng tư chỉ được gửi đến đúng người chơi."
  },
  {
    icon: Radio,
    title: "Đồng bộ tức thì",
    description: "Mọi lá phiếu, lời nói và diễn biến theo thời gian thực."
  }
];

const steps = [
  { number: "01", title: "Tụ họp", body: "Tạo phòng riêng và mời đồng nghiệp bằng mã phòng." },
  { number: "02", title: "Nhận vai", body: "Mỗi người nhận một vai trò bí mật, được chia ngẫu nhiên." },
  { number: "03", title: "Tìm Sói", body: "Thảo luận, dùng kỹ năng và tìm ra ai đang nói dối." }
];

function StatusIndicator({ status }: { status: "connecting" | "online" | "offline" }) {
  const labels = {
    connecting: "Đang kết nối",
    online: "Máy chủ trực tuyến",
    offline: "Máy chủ ngoại tuyến"
  };

  return (
    <span className={`service-status service-status--${status}`} role="status">
      <span className="status-dot" />
      {labels[status]}
    </span>
  );
}

function BrandMark() {
  return (
    <a className="brand" href="#top" aria-label="Werewolf Online — trang chủ">
      <span className="brand-mark">
        <Moon size={19} strokeWidth={1.8} />
      </span>
      <span className="brand-name">
        WEREWOLF<span>ONLINE</span>
      </span>
    </a>
  );
}

function FeatureCard({
  icon: Icon,
  title,
  description
}: {
  icon: LucideIcon;
  title: string;
  description: string;
}) {
  return (
    <article className="feature-card">
      <div className="feature-icon">
        <Icon size={20} strokeWidth={1.7} />
      </div>
      <h3>{title}</h3>
      <p>{description}</p>
    </article>
  );
}

export default function App() {
  const { status, latency, checking, checkMessage, checkConnection } = useRealtime();
  const game = useRoomGame();
  const { theme, toggleTheme } = useTheme();
  const [entryMode, setEntryMode] = useState<"create" | "join" | null>(null);

  const createRoom = async (payload: { name: string; capacity: number; playerName: string }) => {
    const created = await game.createRoom(payload);
    if (created) setEntryMode(null);
    return created;
  };

  const joinRoom = async (payload: { code: string; playerName: string }) => {
    const joined = await game.joinRoom(payload);
    if (joined) setEntryMode(null);
    return joined;
  };

  if (game.room) return <RoomScreen game={game} theme={theme} onToggleTheme={toggleTheme} />;

  return (
    <main id="top">
      <header className="site-header">
        <div className="nav-shell">
          <BrandMark />
          <nav className="desktop-nav" aria-label="Điều hướng chính">
            <a href="#trai-nghiem">Trải nghiệm</a>
            <a href="#character-collection">Nhân vật</a>
            <a href="#cach-choi">Cách chơi</a>
          </nav>
          <div className="header-actions">
            <button
              className="theme-toggle"
              type="button"
              onClick={toggleTheme}
              aria-label={theme === "dark" ? "Chuyển sang giao diện sáng" : "Chuyển sang giao diện tối"}
            >
              {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
              <span>{theme === "dark" ? "Giao diện sáng" : "Giao diện tối"}</span>
            </button>
            <StatusIndicator status={status} />
            <button className="nav-cta" type="button" onClick={() => setEntryMode("join")}>
              Nhập mã phòng <ArrowRight size={15} />
            </button>
          </div>
        </div>
      </header>

      {game.error && !entryMode && <p className="home-alert" role="status">{game.error}</p>}

      <section className="hero-section">
        <div className="hero-grain" />
        <div className="hero-orbit hero-orbit--one" />
        <div className="hero-orbit hero-orbit--two" />
        <div className="hero-content">
          <div className="eyebrow">
            <Sparkles size={13} />
            <span>MA SÓI ONLINE · COMPANY EDITION</span>
          </div>
          <h1>
            Đêm nay,
            <br />
            <span>ai đang nói dối?</span>
          </h1>
          <p className="hero-copy">
            Một ngôi làng. Những bí mật. Và có thể là đồng nghiệp của bạn.
            <br className="desktop-break" /> Tập hợp mọi người cho một ván Ma Sói ngay trên trình duyệt.
          </p>
          <div className="hero-actions">
            <button className="button button-primary" type="button" onClick={() => setEntryMode("create")}>
              Tạo phòng mới <ArrowRight size={17} />
            </button>
            <button className="button button-quiet" type="button" onClick={() => setEntryMode("join")}>
              Tham gia phòng <ArrowRight size={16} />
            </button>
            <a className="button button-quiet" href="#trai-nghiem">
              Tìm hiểu thêm <ArrowDown size={16} />
            </a>
            <a className="button button-quiet" href="#character-collection">
              Bộ sưu tập role <ArrowRight size={16} />
            </a>
          </div>
          <div className="hero-proof">
            <div className="avatar-stack" aria-hidden="true">
              <span>H</span>
              <span>M</span>
              <span>A</span>
              <span>+</span>
            </div>
            <p>
              <strong>Được tạo cho những cuộc vui</strong>
              <span>Không cần cài ứng dụng</span>
            </p>
          </div>
        </div>

        <div className="moon-scene" aria-hidden="true">
          <div className="moon-halo" />
          <div className="moon-disc" />
          <div className="moon-shadow" />
          <div className="pine-line pine-line--back">
            <i /><i /><i /><i /><i /><i /><i /><i />
          </div>
          <div className="village">
            <div className="house house--one"><span /></div>
            <div className="house house--two"><span /></div>
            <div className="house house--three"><span /></div>
            <div className="house house--four"><span /></div>
          </div>
          <div className="pine-line pine-line--front">
            <i /><i /><i /><i /><i /><i /><i /><i /><i /><i />
          </div>
          <div className="hill hill--back" />
          <div className="hill hill--front" />
          <div className="scene-caption">
            <span>TRĂNG LÊN</span>
            <span className="caption-rule" />
            <span>01:37 AM</span>
          </div>
        </div>
        <div className="hero-bottom-note">
          <span className="note-line" />
          <span>MỘT VÁN CHƠI KHÔNG AI QUÊN</span>
        </div>
      </section>

      <section className="experience-section section-shell" id="trai-nghiem">
        <div className="section-heading">
          <div>
            <p className="section-kicker">ĐÊM THUỘC VỀ BẠN</p>
            <h2>Một ngôi làng.<br /><span>Vô vàn câu chuyện.</span></h2>
          </div>
          <p className="section-intro">
            Tạm gác công việc lại. Cùng đồng đội suy luận, đánh lạc hướng
            và xem ai giữ được bí mật đến phút cuối.
          </p>
        </div>
        <div className="feature-grid">
          {highlights.map((feature) => <FeatureCard key={feature.title} {...feature} />)}
        </div>
      </section>

      <CharacterCollection />

      <section className="how-section" id="cach-choi">
        <div className="section-shell how-layout">
          <div className="how-heading">
            <p className="section-kicker">LUẬT CHƠI RẤT ĐƠN GIẢN</p>
            <h2>Ba bước.<br /><span>Một đêm dài.</span></h2>
            <p>
              Không cần tải gì cả. Mở trình duyệt, mời đồng nghiệp,
              rồi để những lời buộc tội bắt đầu.
            </p>
            <a className="text-link" href="#realtime">
              Kiểm tra kết nối của bạn <ArrowRight size={16} />
            </a>
          </div>
          <div className="steps-list">
            {steps.map((step, index) => (
              <article className="step-card" key={step.number}>
                <span className="step-number">{step.number}</span>
                <div>
                  <h3>{step.title}</h3>
                  <p>{step.body}</p>
                </div>
                {index < steps.length - 1 && <span className="step-connector" />}
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="realtime-section" id="realtime">
        <div className="realtime-card">
          <div className="realtime-icon"><WandSparkles size={20} /></div>
          <div className="realtime-copy">
            <p className="section-kicker">SẴN SÀNG CHO ĐÊM NAY?</p>
            <h2>Kết nối đang <span>thức.</span></h2>
            <p>Máy chủ realtime giúp mọi người cùng ở trong một câu chuyện.</p>
            {checkMessage && (
              <p className="check-message" role="status">
                {checkMessage}{latency !== null ? ` Độ trễ ${latency} ms.` : ""}
              </p>
            )}
          </div>
          <button
            className="button button-outline"
            type="button"
            onClick={checkConnection}
            disabled={checking || status !== "online"}
          >
            {checking ? "Đang kiểm tra..." : "Kiểm tra realtime"}
            {checking ? <span className="button-spinner" /> : <Check size={16} />}
          </button>
        </div>
      </section>

      <footer className="site-footer">
        <div className="footer-inner">
          <BrandMark />
          <span className="footer-note">Được tạo cho đồng nghiệp. Và những bí mật.</span>
          <a className="footer-help" href="#cach-choi"><CircleHelp size={15} /> Luật chơi <ChevronDown size={13} /></a>
          <span className="footer-copy">© 2026 WEREWOLF ONLINE</span>
        </div>
      </footer>

      <span className="sr-only"><Compass /> Trò chơi Ma Sói trên trình duyệt</span>
      {entryMode && (
        <RoomEntry
          initialMode={entryMode}
          connected={game.connected}
          error={game.error}
          onClose={() => setEntryMode(null)}
          onCreate={createRoom}
          onJoin={joinRoom}
        />
      )}
    </main>
  );
}
