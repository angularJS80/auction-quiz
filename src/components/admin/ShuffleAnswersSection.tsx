import { useState, type FormEvent } from "react";
import { apiRequest } from "../../api";

type ShuffleAnswersSectionProps = {
  accessToken: string;
  onMessage: (message: string) => void;
  onAfterRun: () => Promise<void>;
};

export function ShuffleAnswersSection({
  accessToken,
  onMessage,
  onAfterRun,
}: ShuffleAnswersSectionProps) {
  const [onlyZero, setOnlyZero] = useState(true);
  const [excludeZero, setExcludeZero] = useState(true);
  const [maxNo, setMaxNo] = useState("");
  const [busy, setBusy] = useState(false);

  async function runShuffle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body: Record<string, boolean | number> = {
      onlyAnswerZero: onlyZero,
      excludeZero,
    };
    if (maxNo.trim()) {
      const parsed = Number(maxNo);
      if (!Number.isInteger(parsed) || parsed < 1) {
        onMessage("최대 문항 번호는 1 이상의 정수로 입력해 주세요.");
        return;
      }
      body.maxNo = parsed;
    }
    setBusy(true);
    try {
      const data = await apiRequest<{ updatedCount?: number }>("/api/admin/questions/shuffle-answers", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify(body),
      });
      onMessage(`정답 섞기 완료: ${data.updatedCount ?? 0}개 문항을 재배치했습니다.`);
      await onAfterRun();
    } catch (caught) {
      onMessage(caught instanceof Error ? caught.message : "정답 섞기에 실패했습니다.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="admin-ai-form" onSubmit={runShuffle}>
      <h3>정답 섞기</h3>
      <label className="admin-checkbox-row">
        <input type="checkbox" checked={onlyZero} onChange={(event) => setOnlyZero(event.target.checked)} />
        <span>정답 1번 문항만 대상</span>
      </label>
      <label className="admin-checkbox-row">
        <input type="checkbox" checked={excludeZero} onChange={(event) => setExcludeZero(event.target.checked)} />
        <span>정답 1번 제외</span>
      </label>
      <label>
        최대 문항 번호
        <input type="number" min={1} value={maxNo} onChange={(event) => setMaxNo(event.target.value)} />
      </label>
      <button type="submit" className="auth-submit" disabled={busy}>
        {busy ? "실행 중..." : "정답 번호 섞기 실행"}
      </button>
    </form>
  );
}
