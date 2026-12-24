import { useState, type FormEvent } from "react";
import { apiRequest } from "../api";
import type { QuizQuestion } from "../types";

type CreateQuestionViewProps = {
  userKey: string;
  accessToken?: string;
  onCreated?: (question?: QuizQuestion) => void;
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
      const data = await apiRequest<{ question?: QuizQuestion; total?: number }>("/api/questions", {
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
      onCreated?.(data.question);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "문제 등록에 실패했습니다.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="create-question-page">
      <div className="page-head-card">
        <h2>✏️ 누구나 문제 등록</h2>
        <p className="page-head-sub">
          경매·임대차 공부를 하며 정리한 문제를 등록하면 <strong>누구나 문제</strong>로 저장되어 함께 풀 수 있습니다.
        </p>
      </div>
      <form className="create-form-card" onSubmit={submit}>
        <div className="admin-inline-fields">
          <label>
            난이도
            <select value={level} onChange={(event) => setLevel(event.target.value)}>
              <option value="하">하</option>
              <option value="중">중</option>
              <option value="상">상</option>
            </select>
          </label>
          <label>
            주제 (필수)
            <input
              value={topic}
              onChange={(event) => setTopic(event.target.value)}
              placeholder="예: 주택임대차 · 확정일자"
              required
            />
          </label>
        </div>
        <label>
          문제 내용 (필수)
          <textarea
            rows={3}
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder="실제 경매·임대차 상황과 질문을 입력해 주세요."
            required
          />
        </label>
        <fieldset className="option-fieldset">
          <legend>보기 입력 및 정답 선택 (최소 2개 이상)</legend>
          <div className="option-editor-list">
            {options.map((option, index) => (
              <label className="create-option-row" key={index}>
                <input
                  type="radio"
                  name="createAnswer"
                  checked={answer === index}
                  onChange={() => setAnswer(index)}
                />
                <input
                  type="text"
                  value={option}
                  onChange={(event) => setOptions((current) => current.map((value, optionIndex) => optionIndex === index ? event.target.value : value))}
                  placeholder={`보기 ${index + 1}${index < 2 ? " (필수)" : " (선택)"}`}
                  required={index < 2}
                />
              </label>
            ))}
          </div>
        </fieldset>
        <label>
          정답 해설 (선택)
          <textarea
            rows={3}
            value={explain}
            onChange={(event) => setExplain(event.target.value)}
            placeholder="왜 해당 보기가 정답인지 간단한 해설을 남겨 주세요."
          />
        </label>
        <label>
          학습하기 정보 (선택)
          <textarea
            rows={2}
            value={studyInfo}
            onChange={(event) => setStudyInfo(event.target.value)}
            placeholder="학습 카드 뒷면에 표시될 핵심 법리·판례 가이드"
          />
        </label>
        {error && <p className="form-feedback is-err">{error}</p>}
        {message && <p className="form-feedback is-ok">{message}</p>}
        <button type="submit" className="btn-primary submit-full-btn" disabled={submitting}>
          {submitting ? "등록 중..." : "누구나 문제 등록하기"}
        </button>
      </form>
    </section>
  );
}
