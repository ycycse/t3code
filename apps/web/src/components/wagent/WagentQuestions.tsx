import {
  wagentQuestionResponse,
  type WagentAnswers,
  type WagentDetail,
  wagentIsCodex,
  type WagentUserInput,
} from "@t3tools/contracts";
import { MessageCircleQuestion } from "lucide-react";
import { useState } from "react";
import { useGT } from "gt-react";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";
import type { Respond } from "./WagentApprovals";

type Answer = { selected: readonly string[]; text: string };
export function WagentQuestions({
  item,
  detail,
  disabled,
  onRespond,
}: {
  item: WagentUserInput;
  detail: WagentDetail;
  disabled: boolean;
  onRespond: Respond;
}) {
  const gt = useGT();
  const [submitted, setSubmitted] = useState(false);
  const locked = disabled || submitted;
  // Local to this exact set of questions. Never reuse the composer's draft or persist answers.
  const [answers, setAnswers] = useState<Answer[]>(() =>
    item.questions.map(() => ({ selected: [], text: "" })),
  );
  const values = answers.map(({ selected, text }) =>
    text.trim() ? [...selected, text] : selected,
  );
  const matchesOption =
    !wagentIsCodex(detail) &&
    answers.some(
      ({ text }, i) => text && item.questions[i]?.options?.some((o) => o.label === text),
    );
  const ready = !matchesOption && wagentQuestionResponse(detail, item, values) !== null;
  const submit = async (reply: WagentAnswers) => {
    if (!locked && (await onRespond({ kind: "respond", approval: item, answers: reply })))
      setSubmitted(true);
  };
  return (
    <section className="space-y-3 rounded-xl border bg-card p-3 text-sm select-text [overflow-wrap:anywhere]">
      <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <MessageCircleQuestion className="size-4 shrink-0" />
        {item.title || gt`Question`}
        {item.threadId !== detail.wagentNativeSessionId && <span>· {item.threadId}</span>}
      </div>
      {item.description && (
        <p className="whitespace-pre-wrap text-muted-foreground">{item.description}</p>
      )}
      {item.questions.map((question, index) => {
        const { selected, text } = answers[index]!;
        const update = (answer: Answer) => setAnswers((current) => current.with(index, answer));
        const options = question.options ?? [];
        const field = {
          "aria-label": question.question,
          value: text,
          disabled: locked,
          placeholder: options.length ? gt`Other answer` : gt`Your answer`,
          onChange: (event: React.ChangeEvent<HTMLTextAreaElement | HTMLInputElement>) =>
            update({ selected: question.multiSelect ? selected : [], text: event.target.value }),
        };
        return (
          <fieldset key={question.id} className="min-w-0 space-y-2">
            <legend className="mb-1.5 w-full font-medium whitespace-pre-wrap">
              {question.header && (
                <span className="me-2 text-xs text-muted-foreground">{question.header}</span>
              )}
              {question.question}
            </legend>
            {options.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {options.map((option) => {
                  const chosen = selected.includes(option.label);
                  return (
                    <Button
                      type="button"
                      size="sm-multiline"
                      key={option.label}
                      className="max-w-full items-start text-left"
                      variant={chosen ? "default" : "outline"}
                      aria-pressed={chosen}
                      disabled={locked}
                      onClick={() => {
                        const next = chosen
                          ? selected.filter((x) => x !== option.label)
                          : question.multiSelect
                            ? [...selected, option.label]
                            : [option.label];
                        update({ selected: next, text: question.multiSelect ? text : "" });
                      }}
                    >
                      <span className="min-w-0 wrap-anywhere">
                        {option.label}
                        {option.description && (
                          <span className="mt-0.5 block text-xs font-normal opacity-80">
                            {option.description}
                          </span>
                        )}
                      </span>
                    </Button>
                  );
                })}
              </div>
            )}
            {(!options.length || question.isOther) &&
              (question.isSecret ? (
                <Input {...field} type="password" autoComplete="off" />
              ) : (
                <Textarea {...field} size="sm" rows={2} />
              ))}
          </fieldset>
        );
      })}
      {matchesOption && (
        <p
          className="text-xs text-muted-foreground"
          role="status"
        >{gt`Select the matching option or enter a different answer.`}</p>
      )}
      <div className="flex justify-end gap-2">
        {wagentQuestionResponse(detail, item, "skip") && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={locked || answers.some((a) => a.selected.length || a.text)}
            onClick={() => void submit("skip")}
          >{gt`Skip questions`}</Button>
        )}
        <Button
          type="button"
          size="sm"
          disabled={locked || !ready}
          onClick={() => void submit(values)}
        >{gt`Submit answers`}</Button>
      </div>
    </section>
  );
}
