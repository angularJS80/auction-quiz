import { CheckCircle2, CircleAlert } from "lucide-react";

type StatusAlertsProps = {
  error: string;
  notice: string;
};

export function StatusAlerts({ error, notice }: StatusAlertsProps) {
  return (
    <>
      {error && (
        <div className="alert error" role="alert">
          <CircleAlert size={18} />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="alert success" role="status">
          <CheckCircle2 size={18} />
          <span>{notice}</span>
        </div>
      )}
    </>
  );
}
