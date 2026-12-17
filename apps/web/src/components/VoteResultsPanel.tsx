import { Check, Crown, Minus, Vote } from "lucide-react";
import type { VoteResult } from "@werewolf/shared";

export function VoteResultsPanel({ result }: { result: VoteResult }) {
  const eliminated = result.totals.find((entry) => entry.playerId === result.eliminatedPlayerId);

  return (
    <section className="vote-results-panel" aria-labelledby={`vote-results-day-${result.day}`}>
      <header className="vote-results-heading">
        <div>
          <p className="section-kicker">KẾT QUẢ BIỂU QUYẾT · NGÀY {result.day}</p>
          <h2 id={`vote-results-day-${result.day}`}>Tổng kết phiếu</h2>
        </div>
        <span className="vote-results-complete"><Check size={14} /> ĐÃ KHÓA</span>
      </header>

      <div className="vote-result-outcome" role="status">
        {eliminated ? (
          <>
            <span className="vote-result-avatar">{eliminated.avatar}</span>
            <span><small>NGƯỜI BỊ TREO CỔ</small><strong>{eliminated.name}</strong></span>
          </>
        ) : (
          <>
            <span className="vote-outcome-icon"><Minus size={20} /></span>
            <span>
              <small>KẾT QUẢ</small>
              <strong>{result.tied ? "Hòa phiếu — không ai bị treo cổ" : "Không có ai bị treo cổ"}</strong>
              <small>Không có người chơi nào đạt đủ số phiếu để bị loại.</small>
            </span>
          </>
        )}
      </div>

      <ol className="vote-results-list" aria-label="Số phiếu từng người chơi">
        {result.totals.map((entry, index) => {
          const isLeading = result.highestVotes > 0 && entry.votes === result.highestVotes;
          const isEliminated = entry.playerId === result.eliminatedPlayerId;
          const barWidth = result.highestVotes ? (entry.votes / result.highestVotes) * 100 : 0;
          return (
            <li
              className={`vote-result-row ${isLeading ? "is-leading" : ""} ${isEliminated ? "is-eliminated" : ""}`}
              key={entry.playerId}
            >
              <span className="vote-result-rank">{String(index + 1).padStart(2, "0")}</span>
              <span className="vote-result-avatar">{entry.avatar}</span>
              <span className="vote-result-player">
                <strong>{entry.name}</strong>
                <span className="vote-result-bar"><i style={{ width: `${barWidth}%` }} /></span>
              </span>
              <span className="vote-result-count">{isLeading && <Crown size={14} />}<strong>{entry.votes}</strong><small>phiếu</small></span>
            </li>
          );
        })}
      </ol>

      <footer className="vote-results-footer">
        <div><span><strong>{result.requiredVotes}</strong> phiếu cần để treo cổ</span></div>
        <div><span><strong>{result.eligibleVoterCount}</strong> người có quyền biểu quyết</span></div>
        <div><Vote size={15} /><span><strong>{result.noVotes.length}</strong> chưa bỏ phiếu</span></div>
        <div><span className="abstain-result-mark">—</span><span><strong>{result.abstained.length}</strong> bỏ phiếu trắng</span></div>
      </footer>
      {(result.noVotes.length > 0 || result.abstained.length > 0) && (
        <div className="vote-results-nonvoters">
          {result.noVotes.length > 0 && (
            <p><strong>Chưa bỏ phiếu:</strong> {result.noVotes.map((player) => `${player.avatar} ${player.name}`).join(" · ")}</p>
          )}
          {result.abstained.length > 0 && (
            <p><strong>Bỏ phiếu trắng:</strong> {result.abstained.map((player) => `${player.avatar} ${player.name}`).join(" · ")}</p>
          )}
        </div>
      )}
      <p className="vote-results-time">Biểu quyết kết thúc lúc {new Date(result.resolvedAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}</p>
    </section>
  );
}
