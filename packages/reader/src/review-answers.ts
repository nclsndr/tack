import { createContext } from "react";

/** A reader's answer to one question: the option values picked, and a free comment. */
export type QuestionAnswer = {
  readonly selected: readonly string[];
  readonly comment: string;
  /** The label of each pick when it was picked. */
  readonly labels?: Readonly<Record<string, string>>;
};

/** The answer to a question the reader has not touched. */
export const noAnswer: QuestionAnswer = { selected: [], comment: "" };

/** Where the questions of a page keep their answers while the reader writes them. */
export type QuestionAnswers = {
  /** Set while the answers cannot change: drafts are loading, could not load, or are being sent. */
  readonly disabled: boolean;
  readonly answer: (question: string) => QuestionAnswer;
  readonly setAnswer: (question: string, answer: QuestionAnswer) => void;
};

/** The answers of the page's review; without one, each question keeps its own. */
export const ReviewAnswers = createContext<QuestionAnswers | undefined>(undefined);
