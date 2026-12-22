import { useState, type FormEvent } from "react";
import { createClient } from "@supabase/supabase-js";
import { apiRequest } from "../../api";

type AdminAutoSubmitSectionProps = {
  onMessage: (message: string) => void;
};

export function AdminAutoSubmitSection({ onMessage }: AdminAutoSubmitSectionProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [startDayInput, setStartDayInput] = useState("1");
  const [endDayInput, setEndDayInput] = useState("1");
  const [category, setCategory] = useState("essential");
  const [mode, setMode] = useState("mix_80");
  const [running, setRunning] = useState(false);
  const [log, setLog] = useState("");
  const [progress, setProgress] = useState(0);

  async function runAutoSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
    const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
    if (!supabaseUrl || !supabaseAnonKey) {
      onMessage("Supabase 설정이 필요합니다.");
      return;
    }
    const startDay = Number(startDayInput);
    const endDay = Number(endDayInput);
    if (!Number.isInteger(startDay) || !Number.isInteger(endDay) || startDay < 1 || endDay > 365 || startDay > endDay) {
      onMessage("자동 제출 일차 범위가 올바르지 않습니다.");
      return;
    }

    const targetClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    setRunning(true);
    setProgress(0);
    setLog("대상 사용자 인증 중...");
    try {
      const { data: authData, error: authError } = await targetClient.auth.signInWithPassword({
        email,
        password,
      });
      if (authError) throw authError;
      const targetSession = authData.session;
      if (!targetSession) throw new Error("대상 사용자 세션을 받지 못했습니다.");
      const targetUserKey = `sb_${targetSession.user.id}`;

      const days = endDay - startDay + 1;
      const logs: string[] = [`토큰 발급 완료 (${targetSession.user.email || targetUserKey})`];
      for (let day = startDay; day <= endDay; day += 1) {
        const params = new URLSearchParams({
          category,
          day: String(day),
          limit: "5",
          matchRank: "true",
        });
        try {
          const questionData = await apiRequest<{
            questions?: Array<{ id: string; options?: string[]; answer?: number; isSubmitted?: boolean }>;
          }>(`/api/db/questions?${params}`, {
            headers: { Authorization: `Bearer ${targetSession.access_token}` },
          });
          const pending = (questionData.questions ?? []).filter((question) => !question.isSubmitted);
          if (!pending.length) {
            logs.push(`Day ${day}: 제출 완료 또는 조회된 문항 없음`);
          } else {
            const answers = pending.map((question) => {
              const options = Array.isArray(question.options) ? question.options : [];
              const correctIndex = typeof question.answer === "number" && question.answer >= 0 && question.answer < options.length
                ? question.answer
                : 0;
              let chosenIndex = correctIndex;
              if (mode === "all_wrong" && options.length > 1) chosenIndex = (correctIndex + 1) % options.length;
              if (mode === "random" && options.length) chosenIndex = Math.floor(Math.random() * options.length);
              if (mode === "mix_80" && options.length > 1 && Math.random() >= 0.8) chosenIndex = (correctIndex + 1) % options.length;
              return {
                questionId: String(question.id),
                selectedIndex: chosenIndex,
                selectedOption: String(options[chosenIndex] ?? chosenIndex),
              };
            });
            await apiRequest<{ ok?: boolean }>("/api/grade", {
              method: "POST",
              headers: { "Content-Type": "application/json", Authorization: `Bearer ${targetSession.access_token}` },
              body: JSON.stringify({
                userKey: targetUserKey,
                day,
                category,
                source: "web",
                answers,
              }),
            });
            logs.push(`Day ${day}: ${answers.length}문항 제출`);
          }
        } catch (caught) {
          logs.push(`Day ${day}: 실패 (${caught instanceof Error ? caught.message : "오류"})`);
        }
        setProgress(Math.round(((day - startDay + 1) / days) * 100));
        setLog(logs.join("\n"));
      }
      setLog(`${logs.join("\n")}\n처리 완료`);
    } catch (caught) {
      setLog(caught instanceof Error ? caught.message : "자동 제출에 실패했습니다.");
    } finally {
      setRunning(false);
    }
  }

  return (
    <form className="admin-ai-form" onSubmit={runAutoSubmit}>
      <h3>관리자 자동 제출</h3>
      <label>대상 이메일<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></label>
      <label>대상 비밀번호<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} required /></label>
      <div className="admin-inline-fields">
        <label>시작 일차<input type="number" min={1} max={365} value={startDayInput} onChange={(event) => setStartDayInput(event.target.value)} /></label>
        <label>종료 일차<input type="number" min={1} max={365} value={endDayInput} onChange={(event) => setEndDayInput(event.target.value)} /></label>
      </div>
      <label>
        분류
        <select value={category} onChange={(event) => setCategory(event.target.value)}>
          <option value="essential">필수</option>
          <option value="anyone">누구나</option>
        </select>
      </label>
      <label>
        응답 방식
        <select value={mode} onChange={(event) => setMode(event.target.value)}>
          <option value="mix_80">약 80% 정답 혼합</option>
          <option value="all_correct">모두 정답</option>
          <option value="random">무작위</option>
          <option value="all_wrong">모두 오답</option>
        </select>
      </label>
      <button type="submit" className="auth-submit" disabled={running}>
        {running ? "실행 중..." : "자동 제출 실행"}
      </button>
      <div className="admin-progress"><span style={{ width: `${progress}%` }} /></div>
      {log && <pre className="admin-auto-log">{log}</pre>}
    </form>
  );
}
