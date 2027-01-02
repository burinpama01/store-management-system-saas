"use client";

import { type CSSProperties, useState } from "react";
import { GlassPanel } from "./MarketingShell";
import { WorkflowDemo3D } from "./WorkflowDemo3D";
import { landingPlanLabel, type LandingFeatureGate } from "./landing-new-features";

export type LandingWorkflowStep = {
  title: string;
  detail: string;
  bullets: string[];
  /** ด่านแพ็กเกจจริงของหัวข้อนี้ — ไม่ใส่ = ทุกแพ็กเกจ */
  requires?: LandingFeatureGate;
};

type LandingWorkflowProps = {
  steps: LandingWorkflowStep[];
};

export function LandingWorkflow({ steps }: LandingWorkflowProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const activeStep = steps[activeIndex] ?? steps[0];
  const activePlan = landingPlanLabel(activeStep.requires);
  const progress = steps.length > 1 ? `${(activeIndex / (steps.length - 1)) * 100}%` : "0%";

  return (
    <>
      <div
        className="reference-step-line"
        aria-label="workflow StoreOS"
        style={{ "--workflow-progress": progress } as CSSProperties}
      >
        {steps.map((step, index) => (
          <button
            key={step.title}
            type="button"
            className={index === activeIndex ? "is-active" : ""}
            aria-pressed={index === activeIndex}
            onClick={() => setActiveIndex(index)}
          >
            <span>{index + 1}</span>
            <strong>{step.title}</strong>
          </button>
        ))}
      </div>

      <GlassPanel className="reference-feature-panel" aria-live="polite" data-step={activeIndex + 1}>
        <div key={activeStep.title} className="reference-feature-copy">
          <span className="reference-number">{activeIndex + 1}</span>
          <h3>{activeStep.title}</h3>
          {activePlan && <span className="play-news-plan">{activePlan}</span>}
          <p>{activeStep.detail}</p>
          <ul>
            {activeStep.bullets.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <small>ฟีเจอร์ที่ใช้งานได้ขึ้นอยู่กับแพ็กเกจ สิทธิ์ และการตั้งค่าของร้าน</small>
        </div>
        <div className="reference-feature-visual">
          <WorkflowDemo3D key={activeIndex} step={activeIndex} />
        </div>
      </GlassPanel>

      <div className="reference-mini-grid">
        {steps.slice(1).map((step, index) => {
          const stepIndex = index + 1;
          const plan = landingPlanLabel(step.requires);

          return (
            <button
              key={step.title}
              type="button"
              className={`marketing-glass reference-mini-card${stepIndex === activeIndex ? " is-active" : ""}`}
              aria-pressed={stepIndex === activeIndex}
              onClick={() => setActiveIndex(stepIndex)}
            >
              <span>{stepIndex + 1}</span>
              <strong>{step.title}</strong>
              <p>{step.detail}</p>
              {plan && <em className="play-news-plan">{plan}</em>}
            </button>
          );
        })}
      </div>
    </>
  );
}
