/**
 * The exhaustive format switch: one component per AnswerFormat kind.
 * Adding a kind to formats.ts breaks this switch until it is handled here.
 *
 * This is the one place the format/value pairing is checked: a mismatch
 * throws here, so every format component below receives a value already
 * narrowed to its kind and never falls back or casts. The frame and the
 * optional timer are likewise rendered once, here.
 */
"use client";

import type { ReactNode } from "react";
import type { Answer, AnswerFormat, OptionResolver } from "@/engine/formats";
import { FormatFrame, FormatTimer } from "./ui";
import { ChoiceAnswer, ListAnswer, ScaleAnswer } from "./formats/Lists";
import { CombineAnswer, RankAnswer, TableAnswer } from "./formats/Tables";
import { FieldsAnswer, TextAnswer } from "./formats/TextFields";
import { PhotosAnswer, SketchAnswer } from "./formats/Visual";

type AnswerFieldProps = {
  format: AnswerFormat;
  idPrefix: string;
  stepId: string;
  value: Answer;
  onChange: (answer: Answer) => void;
  resolve: OptionResolver;
};

/**
 * Render the control for `format`, holding `value`.
 * @precondition `value.kind === format.kind`.
 * @throws when the pairing precondition is violated; a mismatched pair is a
 *   programming error, never rendered as a fallback control.
 */
export function AnswerField({ format, value, onChange, idPrefix, stepId, resolve }: AnswerFieldProps) {
  const timerSeconds = "timerSeconds" in format ? format.timerSeconds : undefined;
  /** The frame and timer every format renders inside, drawn exactly once. */
  const wrap = (child: ReactNode) => (
    <FormatFrame kind={format.kind} stepId={stepId}>
      {timerSeconds !== undefined && <FormatTimer seconds={timerSeconds} />}
      {child}
    </FormatFrame>
  );
  const shared = { idPrefix, stepId, onChange, resolve };

  switch (format.kind) {
    case "text":
      if (value.kind !== "text") throw new Error(`AnswerField: ${format.kind} format with a ${value.kind} answer.`);
      return wrap(<TextAnswer format={format} value={value} {...shared} />);
    case "fields":
      if (value.kind !== "fields") throw new Error(`AnswerField: ${format.kind} format with a ${value.kind} answer.`);
      return wrap(<FieldsAnswer format={format} value={value} {...shared} />);
    case "list":
      if (value.kind !== "list") throw new Error(`AnswerField: ${format.kind} format with a ${value.kind} answer.`);
      return wrap(<ListAnswer format={format} value={value} {...shared} />);
    case "choice":
      if (value.kind !== "choice") throw new Error(`AnswerField: ${format.kind} format with a ${value.kind} answer.`);
      return wrap(<ChoiceAnswer format={format} value={value} {...shared} />);
    case "scale":
      if (value.kind !== "scale") throw new Error(`AnswerField: ${format.kind} format with a ${value.kind} answer.`);
      return wrap(<ScaleAnswer format={format} value={value} {...shared} />);
    case "table":
      if (value.kind !== "table") throw new Error(`AnswerField: ${format.kind} format with a ${value.kind} answer.`);
      return wrap(<TableAnswer format={format} value={value} {...shared} />);
    case "rank":
      if (value.kind !== "rank") throw new Error(`AnswerField: ${format.kind} format with a ${value.kind} answer.`);
      return wrap(<RankAnswer format={format} value={value} {...shared} />);
    case "combine":
      if (value.kind !== "combine") throw new Error(`AnswerField: ${format.kind} format with a ${value.kind} answer.`);
      return wrap(<CombineAnswer format={format} value={value} {...shared} />);
    case "sketch":
      if (value.kind !== "sketch") throw new Error(`AnswerField: ${format.kind} format with a ${value.kind} answer.`);
      return wrap(<SketchAnswer format={format} value={value} {...shared} />);
    case "photos":
      if (value.kind !== "photos") throw new Error(`AnswerField: ${format.kind} format with a ${value.kind} answer.`);
      return wrap(<PhotosAnswer format={format} value={value} {...shared} />);
    default: {
      const exhaustive: never = format;
      throw new Error(`No answer component for format kind: ${String(exhaustive)}`);
    }
  }
}
