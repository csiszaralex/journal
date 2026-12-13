import { ChevronRightIcon } from "lucide-react";

export type QaReflection = { position: number; question: string; answer: string };

/**
 * A version's saved AI questions and answers, collapsed under a "Reflections
 * (N)" summary. No hooks, so both the client EntryCard and the server-rendered
 * history page use it; the caller passes the translated label.
 */
export function QaReflections({ pairs, label }: { pairs: QaReflection[]; label: string }) {
  if (pairs.length === 0) return null;
  return (
    <details className="group/qa">
      <summary className="cursor-pointer list-none text-sm text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
        <span className="inline-flex items-center gap-1">
          <ChevronRightIcon className="size-3 transition-transform group-open/qa:rotate-90" />
          {label}
        </span>
      </summary>
      <div className="mt-2 flex flex-col gap-2">
        {pairs.map((qa) => (
          <div key={qa.position} className="rounded-md border border-muted/60 bg-muted/10 p-3">
            <p className="mb-1 text-sm text-muted-foreground">{qa.question}</p>
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground/80">{qa.answer}</p>
          </div>
        ))}
      </div>
    </details>
  );
}
