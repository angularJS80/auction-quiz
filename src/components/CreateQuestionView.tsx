import { useState, type FormEvent } from "react";
import { apiRequest } from "../api";

type CreateQuestionViewProps = {
  userKey: string;
  accessToken?: string;
  onCreated?: () => void;
};

export function CreateQuestionView({
  userKey,
  accessToken,
  onCreated,
}: CreateQuestionViewProps) {
  const [level, setLevel] = useState("중");
  const [topic, setTopic] = useState("");
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", "", "", ""]);
  const [answer, setAnswer] = useState(0);
  const [explain, setExplain] = useState("");
  const [studyInfo, setStudyInfo] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setMessage("");
    setError("");
    if (!topic.trim() || !question.trim()) {
      setError("주제와 문제 내용을 입력해 주세요.");
      return;
    }

    const filteredOptions: string[] = [];
    let mappedAnswer = -1;
    options.forEach((option, index) => {
      const value = option.trim();
      if (!value) return;
      if (index === answer) mappedAnswer = filteredOptions.length;
      filteredOptions.push(value);
    });
    if (filteredOptions.length < 2) {
      setError("보기는 최소 2개 이상 입력해야 합니다.");
      return;
    }
    if (mappedAnswer < 0) {
      setError("정답으로 선택한 보기의 내용을 입력해 주세요.");
      return;
    }

    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        userKey,
        level,
        topic: topic.trim(),
        q: question.trim(),
        options: filteredOptions,
        answer: mappedAnswer,
        explain: explain.trim(),
      };
      if (studyInfo.trim()) payload.studyInfo = studyInfo.trim();
      const data = await apiRequest<{ question?: { no?: number }; total?: number }>("/api/questions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify(payload),
      });
      setMessage(`누구나 문제(#${data.question?.no ?? ""})가 등록되었습니다! (전체 ${data.total ?? ""}문항)`);
      setTopic("");
      setQuestion("");
      setOptions(["", "", "", ""]);
      setAnswer(0);
      setExplain("");
      setStudyInfo("");
      onCreated?.();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "문제 등록에 실패했습니다.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="create-question-page">
      <h2>누구나 문제 등록</h2>
      <form onSubmit={submit}>
        <label>
          난이도
          <select value={level} onChange={(event) => setLevel(event.target.value)}>
            <option value="하">하</option>
            <option value="중">중</option>
            <option value="상">상</option>
          </select>
        </label>
        <label>
          주제
          <input value={topic} onChange={(event) => setTopic(event.target.value)} required />
        </label>
        <label>
          문제 내용
          <textarea value={question} onChange={(event) => setQuestion(event.target.value)} required />
        </label>
        <fieldset>
          <legend>보기 및 정답</legend>
          {options.map((option, index) => (
            <label className="create-option-row" key={index}>
              <input type="radio" name="createAnswer" checked={answer === index} onChange={() => setAnswer(index)} />
              <input value={option} onChange={(event) => setOptions((current) => current.map((value, optionIndex) => optionIndex === index ? event.target.value : value))} placeholder={`보기 ${index + 1}${index < 2 ? " (필수)" : " (선택)"}`} required={index < 2} />
            </label>
          ))}
        </fieldset>
        <label>
          정답 해설
          <textarea value={explain} onChange={(event) => setExplain(event.target.value)} />
        </label>
        <label>
          학습하기 정보
          <textarea value={studyInfo} onChange={(event) => setStudyInfo(event.target.value)} />
        </label>
        {error && <p className="admin-error">{error}</p>}
        {message && <p>{message}</p>}
        <button type="submit" disabled={submitting}>{submitting ? "등록 중..." : "누구나 문제 등록하기"}</button>
      </form>
    </section>
  );
}
