import { useEffect, useState } from "react";
import { LoaderCircle, Volume2, VolumeX, Square } from "lucide-react";
import type { QuizQuestion } from "../types";

type QuizSpeechPlayerProps = {
  question?: QuizQuestion;
  questionNumber?: number;
};

export function QuizSpeechPlayer({ question, questionNumber = 1 }: QuizSpeechPlayerProps) {
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [speechSupported, setSpeechSupported] = useState(true);

  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      setSpeechSupported(false);
    }
  }, []);

  // Stop speech whenever question changes or unmounts
  useEffect(() => {
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {}
      }
    };
  }, [question?.id]);

  function stopSpeech() {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.cancel();
    } catch {}
    setIsSpeaking(false);
  }

  function startSpeech() {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      setSpeechSupported(false);
      return;
    }
    if (!question) return;

    try {
      // Required: call window.speechSynthesis.cancel() before starting to prevent overlapping speech
      window.speechSynthesis.cancel();

      const parts: string[] = [];
      if (questionNumber) {
        parts.push(`문제 ${questionNumber}번.`);
      }
      if (question.topic) {
        parts.push(`주제: ${question.topic}.`);
      }
      if (question.q) {
        parts.push(question.q);
      }
      if (Array.isArray(question.options) && question.options.length > 0) {
        parts.push("보기를 읽어드립니다.");
        question.options.forEach((opt, idx) => {
          parts.push(`${idx + 1}번, ${opt}.`);
        });
      }

      const textToRead = parts.join(" ");
      const utterance = new SpeechSynthesisUtterance(textToRead);
      utterance.lang = "ko-KR";
      utterance.rate = 1.0;
      utterance.pitch = 1.0;

      utterance.onstart = () => {
        setIsSpeaking(true);
      };

      utterance.onend = () => {
        setIsSpeaking(false);
      };

      utterance.onerror = () => {
        setIsSpeaking(false);
      };

      window.speechSynthesis.speak(utterance);
    } catch {
      setIsSpeaking(false);
    }
  }

  function toggleSpeech() {
    if (isSpeaking) {
      stopSpeech();
    } else {
      startSpeech();
    }
  }

  if (!speechSupported) {
    return (
      <button
        type="button"
        className="quiz-speech-btn is-unsupported"
        disabled
        title="현재 브라우저에서 음성 읽기(SpeechSynthesis)를 지원하지 않습니다."
      >
        <VolumeX size={13} aria-hidden="true" />
        <span>음성 미지원</span>
      </button>
    );
  }

  return (
    <div className="quiz-speech-player-wrap">
      <button
        type="button"
        className={`quiz-speech-btn${isSpeaking ? " is-speaking" : ""}`}
        onClick={toggleSpeech}
        aria-label={isSpeaking ? "문제 음성 재생 중지" : "문제 음성으로 듣기"}
        title={isSpeaking ? "음성 중지" : "문제 및 보기 음성으로 듣기"}
      >
        {isSpeaking ? (
          <>
            <span className="speech-wave-icon" aria-hidden="true">
              <span className="wave-bar" />
              <span className="wave-bar" />
              <span className="wave-bar" />
            </span>
            <span>중지</span>
          </>
        ) : (
          <>
            <Volume2 size={13} aria-hidden="true" />
            <span>문제 듣기</span>
          </>
        )}
      </button>

      {isSpeaking && (
        <span className="speech-status-badge" role="status" aria-live="polite">
          <span className="speech-pulse-dot" aria-hidden="true" />
          <span>읽어주는 중...</span>
        </span>
      )}
    </div>
  );
}
