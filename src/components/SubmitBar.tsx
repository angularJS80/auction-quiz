import { LoaderCircle } from "lucide-react";

type SubmitBarProps = {
  answeredCount: number;
  totalCount: number;
  submitting: boolean;
  onSubmit: () => void;
};

export function SubmitBar({
  answeredCount,
  totalCount,
  submitting,
  onSubmit,
}: SubmitBarProps) {
  const remaining = Math.max(0, totalCount - answeredCount);
  return (
    <footer className="submit-bar">
      <p><strong>{answeredCount}</strong> / {totalCount}문항 응답{remaining > 0 ? ` (${remaining}문항 미선택)` : ""}</p>
      <button type="button" onClick={onSubmit} disabled={submitting}>
        {submitting ? <LoaderCircle className="spin" size={18} /> : null}
        답안 제출
      </button>
    </footer>
  );
}
