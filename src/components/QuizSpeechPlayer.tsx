import { useEffect, useState } from "react";
import { LoaderCircle, Mic, MicOff, Volume2, VolumeX, Square } from "lucide-react";
import type { QuizQuestion } from "../types";

type QuizSpeechPlayerProps = {
  question?: QuizQuestion;
  questionNumber?: number;
  onVoiceAnswer?: (optionIndex: number) => void;
};

export function QuizSpeechPlayer({
  question,
  questionNumber = 1,
  onVoiceAnswer,
}: QuizSpeechPlayerProps) {
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [speechSupported, setSpeechSupported] = useState(true);
  const [isListening, setIsListening] = useState(false);
  const [speechError, setSpeechError] = useState("");
  const [transcript, setTranscript] = useState("");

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

  function getKoreanVoice(): SpeechSynthesisVoice | null {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return null;
    const voices = window.speechSynthesis.getVoices();
    if (!voices || voices.length === 0) return null;
    const koVoices = voices.filter((v) => v.lang && v.lang.toLowerCase().includes("ko"));
    if (koVoices.length === 0) return null;
    const preferred = koVoices.find(
      (v) =>
        v.name.toLowerCase().includes("natural") ||
        v.name.toLowerCase().includes("google") ||
        v.name.toLowerCase().includes("heami") ||
        v.name.toLowerCase().includes("yuna")
    );
    return preferred || koVoices[0];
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
      utterance.rate = 0.95; // Slightly slower rate for natural reading
      utterance.pitch = 1.0;

      const voice = getKoreanVoice();
      if (voice) {
        utterance.voice = voice;
      }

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
      // If listening, stop listening first
      if (isListening) {
        setIsListening(false);
      }
      startSpeech();
    }
  }

  function startSpeechRecognition() {
    if (typeof window === "undefined") return;
    const SpeechRecognitionAPI =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRecognitionAPI) {
      setSpeechError("현재 브라우저에서 음성 인식(SpeechRecognition)을 지원하지 않습니다.");
      return;
    }

    // Required: If TTS is speaking, cancel first before starting recognition
    if (isSpeaking) {
      stopSpeech();
    }

    setSpeechError("");
    setTranscript("");

    try {
      const recognition = new SpeechRecognitionAPI();
      recognition.lang = "ko-KR";
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        setIsListening(true);
      };

      recognition.onresult = (event: any) => {
        let currentInterim = "";
        let finalResult = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const res = event.results[i];
          if (res.isFinal) {
            finalResult += res[0].transcript;
          } else {
            currentInterim += res[0].transcript;
          }
        }
        const text = finalResult || currentInterim;
        setTranscript(text);

        if (finalResult && question && Array.isArray(question.options)) {
          const trimmed = finalResult.trim();
          let matchedIdx = -1;
          if (/1|첫째|일번|1번|원/.test(trimmed)) matchedIdx = 0;
          else if (/2|둘째|이번|2번|투/.test(trimmed)) matchedIdx = 1;
          else if (/3|셋째|삼번|3번|쓰리/.test(trimmed)) matchedIdx = 2;
          else if (/4|넷째|사번|4번|포/.test(trimmed)) matchedIdx = 3;
          else if (/5|다섯째|오번|5번|파이브/.test(trimmed)) matchedIdx = 4;
          else {
            const found = question.options.findIndex((opt) =>
              trimmed.toLowerCase().includes(opt.toLowerCase().slice(0, 4))
            );
            if (found >= 0) matchedIdx = found;
          }

          if (matchedIdx >= 0 && onVoiceAnswer) {
            onVoiceAnswer(matchedIdx);
          }
        }
      };

      recognition.onerror = (event: any) => {
        setIsListening(false);
        if (event.error === "not-allowed" || event.error === "service-not-allowed") {
          setSpeechError("마이크 권한이 거부되었거나 차단되었습니다. 브라우저 설정에서 마이크 권한을 허용해 주세요.");
        } else if (event.error === "no-speech") {
          setSpeechError("음성이 감지되지 않았습니다. 다시 시도해 주세요.");
        } else {
          setSpeechError(`음성 인식 오류 (${event.error})`);
        }
      };

      recognition.onend = () => {
        setIsListening(false);
      };

      recognition.start();
    } catch (caught) {
      setIsListening(false);
      setSpeechError(caught instanceof Error ? caught.message : "음성 인식을 시작하지 못했습니다.");
    }
  }

  return (
    <div className="quiz-speech-player-wrap">
      <div className="quiz-speech-buttons-row">
        {speechSupported ? (
          <button
            type="button"
            className={`quiz-speech-btn${isSpeaking ? " is-speaking" : ""}`}
            onClick={toggleSpeech}
            aria-label={isSpeaking ? "문제 음성 재생 중지" : "문제 음성으로 듣기"}
            title={isSpeaking ? "음성 중지" : "한국어 자연스러운 목소리로 문제 듣기"}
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
        ) : (
          <button
            type="button"
            className="quiz-speech-btn is-unsupported"
            disabled
            title="현재 브라우저에서 음성 읽기(SpeechSynthesis)를 지원하지 않습니다."
          >
            <VolumeX size={13} aria-hidden="true" />
            <span>음성 미지원</span>
          </button>
        )}

        <button
          type="button"
          className={`quiz-speech-btn is-mic${isListening ? " is-listening" : ""}`}
          onClick={startSpeechRecognition}
          aria-label="말로 답변하기 마이크"
          title="말로 답변하기 (예: '1번')"
        >
          <Mic size={13} className={isListening ? "pulse-mic" : ""} aria-hidden="true" />
          <span>{isListening ? "듣는 중..." : "말로 답변"}</span>
        </button>
      </div>

      {isSpeaking && (
        <span className="speech-status-badge" role="status" aria-live="polite">
          <span className="speech-pulse-dot" aria-hidden="true" />
          <span>읽어주는 중... (한국어 자연스러운 톤)</span>
        </span>
      )}

      {isListening && (
        <span className="speech-status-badge is-listening" role="status" aria-live="polite">
          <span className="speech-pulse-dot is-mic-dot" aria-hidden="true" />
          <span>{transcript ? `인식 중: "${transcript}"` : "듣는 중... (답변을 말씀하세요)"}</span>
        </span>
      )}

      {speechError && (
        <p className="form-feedback is-err quiz-speech-error">{speechError}</p>
      )}
    </div>
  );
}
