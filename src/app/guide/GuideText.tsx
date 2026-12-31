import { guideTextParts } from "@/modules/guide";

export function GuideText({ text }: { text: string }) {
  return (
    <>
      {guideTextParts(text).map((part, index) =>
        part.strong ? (
          <strong key={index} className="font-black text-[var(--ink)]">
            {part.text}
          </strong>
        ) : (
          <span key={index}>{part.text}</span>
        ),
      )}
    </>
  );
}
