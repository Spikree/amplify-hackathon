import { Fragment, type CSSProperties } from "react";

/** A big statement that starts grey and darkens word by word as it scrolls up the screen. */
export function Statement({ title, text }: { title: string; text: string }) {
  const titleWords = title.split(" ");
  const textWords = text.split(" ");
  const total = titleWords.length + textWords.length;
  return (
    <div className="scroll-darken max-w-[46rem] text-title text-pretty">
      <h2>
        <Words words={titleWords} before={0} total={total} />
      </h2>
      <p className="pt-6 max-sm:pt-9">
        <Words words={textWords} before={titleWords.length} total={total} />
      </p>
    </div>
  );
}

const Words = ({ words, before, total }: { words: string[]; before: number; total: number }) =>
  words.map((word, index) => (
    <Fragment key={index}>
      <span style={{ "--word": (before + index) / total } as CSSProperties}>{word}</span>{" "}
    </Fragment>
  ));
