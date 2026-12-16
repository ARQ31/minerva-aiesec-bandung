"use client";

// Onboarding journey UI: progress hook, quiz widget and journey widget.
import { useEffect, useState } from "react";
import { Check, ArrowCounterClockwise, X, ArrowRight } from "@phosphor-icons/react";
import { BrandKitDeckSlider } from "./brandkit-slider.jsx";
import { MODULES } from "../lib/onboarding";
import {
  PROGRESS_EVENT,
  loadProgress,
  saveProgress,
  recordQuizResult,
} from "../lib/progress-store";

// Current progress from localStorage, live-updated when a quiz is finished.
export function useProgress() {
  const [progress, setProgress] = useState({ version: 1, modules: {} });
  useEffect(() => {
    setProgress(loadProgress(window.localStorage));
    const onChange = (e) => setProgress(e.detail);
    const onStorage = (e) => {
      if (e.key === null || e.key?.startsWith("minerva_progress")) setProgress(loadProgress(window.localStorage));
    };
    window.addEventListener(PROGRESS_EVENT, onChange);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(PROGRESS_EVENT, onChange);
      window.removeEventListener("storage", onStorage);
    };
  }, []);
  return progress;
}

const STATUS_LABEL = { done: "Done", in_progress: "In progress", not_started: "Not started" };

export function JourneySummary({ progress, onStartQuiz, compact = false }) {
  const done = MODULES.filter((m) => progress.modules[m.id]?.status === "done").length;
  const percent = Math.round((done / MODULES.length) * 100);
  return (
    <div className={`journey ${compact ? "journey-compact" : ""}`}>
      <div className="journey-bar-row">
        <span className="journey-count">
          {done}/{MODULES.length} modules
        </span>
        <div className="journey-bar" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
          <div className="journey-bar-fill" style={{ width: `${percent}%` }} />
        </div>
      </div>
      <ol className="journey-list">
        {MODULES.map((m, i) => {
          const entry = progress.modules[m.id];
          const status = entry?.status || "not_started";
          return (
            <li key={m.id} className={`journey-item journey-${status}`}>
              <span className="journey-dot" aria-hidden="true">
                {status === "done" ? <Check size={12} weight="bold" /> : i + 1}
              </span>
              <span className="journey-text">
                <span className="journey-title">{m.title}</span>
                {!compact && (
                  <span className="journey-meta">
                    {STATUS_LABEL[status]}
                    {entry?.bestScore != null ? ` · best score ${entry.bestScore}/${entry.total}` : ""}
                  </span>
                )}
              </span>
              {onStartQuiz && (
                <button type="button" className="journey-quiz-btn" onClick={() => onStartQuiz(m)}>
                  {status === "done" ? "Retry" : "Quiz"}
                </button>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export function OnboardingJourneyWidget({ onAsk }) {
  const progress = useProgress();
  const done = MODULES.filter((m) => progress.modules[m.id]?.status === "done").length;
  const percent = Math.round((done / MODULES.length) * 100);
  return (
    <div className="gen-widget-card">
      <div className="gen-widget-header">
        <div className="gen-widget-title-group">
          <h4 className="gen-widget-title">Brand Onboarding Progress</h4>
          <p className="gen-widget-subtitle">Saved in this browser. Pass the quiz to complete each module.</p>
        </div>
        <span className="journey-percent-pill">{percent}% COMPLETE</span>
      </div>
      <JourneySummary
        progress={progress}
        onStartQuiz={onAsk ? (m) => onAsk(`Start onboarding quiz for ${m.title}`) : undefined}
      />
    </div>
  );
}

export function QuizWidget({ data }) {
  const questions = data?.questions || [];
  const mod = data?.module;
  const passScore = data?.passScore ?? 2;
  const [picked, setPicked] = useState({}); // question index -> choice index
  const [activeQuestionIdx, setActiveQuestionIdx] = useState(0);
  const [saved, setSaved] = useState(false);

  const answered = Object.keys(picked).length;
  const finished = questions.length > 0 && answered === questions.length;
  const score = questions.reduce((n, q, i) => n + (picked[i] === q.answer ? 1 : 0), 0);
  const passed = score >= passScore;

  useEffect(() => {
    if (!finished || saved || !mod) return;
    const storage = window.localStorage;
    saveProgress(storage, recordQuizResult(loadProgress(storage), mod.id, score, questions.length));
    setSaved(true);
  }, [finished, saved, mod, score, questions.length]);

  if (!mod || questions.length === 0) return null;

  const retry = () => {
    setPicked({});
    setActiveQuestionIdx(0);
    setSaved(false);
  };

  return (
    <div className="gen-widget-card quiz-widget">
      <div className="gen-widget-header">
        <div className="gen-widget-title-group">
          <h4 className="gen-widget-title">{mod.title}</h4>
          <p className="gen-widget-subtitle">
            Guideline quiz · {questions.length} questions · pass with at least {passScore} correct
          </p>
        </div>
      </div>

      <BrandKitDeckSlider
        className="chat-deck-slider quiz-deck-slider"
        ariaLabel={`${mod.title} quiz questions`}
        hideTabs
        showDots
        dotsAriaLabel="Quiz questions navigation"
        activeIndex={activeQuestionIdx}
        onSlideChange={setActiveQuestionIdx}
        prevLabel="Previous question"
        nextLabel="Next question"
        barLeft={
          <span className="quiz-counter-pill">
            {answered}/{questions.length} answered
          </span>
        }
        slides={questions.map((q, i) => {
          const choice = picked[i];
          const done = choice !== undefined;
          const dotTone = !done ? undefined : choice === q.answer ? "correct" : "wrong";
          const hasNext = i < questions.length - 1;
          return {
            id: `q-${i}`,
            label: `Question ${i + 1}`,
            dotTone,
            render: () => (
              <div className="quiz-question">
                <p className="quiz-q">{q.q}</p>
                <div className="quiz-choices">
                  {q.choices.map((c, ci) => {
                    let state = "";
                    if (done && ci === q.answer) state = "quiz-choice-correct";
                    else if (done && ci === choice) state = "quiz-choice-wrong";
                    return (
                      <button
                        key={ci}
                        type="button"
                        className={`quiz-choice ${state}`}
                        disabled={done}
                        onClick={() => setPicked((p) => ({ ...p, [i]: ci }))}
                      >
                        {done && ci === q.answer && <Check size={13} weight="bold" aria-hidden="true" />}
                        {done && ci === choice && ci !== q.answer && <X size={13} weight="bold" aria-hidden="true" />}
                        <span>{c}</span>
                      </button>
                    );
                  })}
                </div>
                {done && <p className="quiz-explain">{q.explanation}</p>}
                {done && hasNext && (
                  <div className="quiz-next-row">
                    <button
                      type="button"
                      className="draft-copy"
                      onClick={() => setActiveQuestionIdx(i + 1)}
                    >
                      Next question <ArrowRight size={13} weight="bold" aria-hidden="true" />
                    </button>
                  </div>
                )}
              </div>
            ),
          };
        })}
      />

      {finished && (
        <div className={`quiz-result ${passed ? "quiz-result-pass" : "quiz-result-fail"}`} role="status">
          <span>
            Your score: <strong>{score}/{questions.length}</strong>.{" "}
            {passed ? "Passed. This module is marked complete." : "Not passed yet. Please try again."}
          </span>
          <button type="button" className="quiz-retry" onClick={retry}>
            <ArrowCounterClockwise size={13} weight="bold" aria-hidden="true" /> Retry
          </button>
        </div>
      )}
    </div>
  );
}
