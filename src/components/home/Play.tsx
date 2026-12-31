"use client";

import { useEffect, useRef, type ComponentProps } from "react";

/**
 * Holds the moving pictures inside it still until they scroll into view, then plays them once.
 * The movement itself is CSS (motion.css), so without JavaScript they simply show how they end.
 */
export function Play({
  again = false,
  everyVisit = false,
  ...props
}: ComponentProps<"div"> & {
  /** Plays them again each time a mouse moves onto them. Not for touch, where scrolling would do it. */
  again?: boolean;
  /** Waits until half of it shows, and plays each time someone scrolls back to it. */
  everyVisit?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = box.current!;
    const moves = element.getAnimations({ subtree: true });
    const play = () => moves.forEach((move) => move.play());
    const playAgain = ({ pointerType }: PointerEvent) => {
      const finished = moves.every(({ playState }) => playState === "finished");
      if (pointerType === "mouse" && finished) play();
    };

    const rewind = () => {
      for (const move of moves) {
        move.pause();
        move.currentTime = 0;
      }
    };

    rewind();
    // Starts once the top is a fifth of the way up the screen, however tall the picture is.
    const once = new IntersectionObserver(
      ([{ isIntersecting }]) => {
        if (!isIntersecting) return;
        once.disconnect();
        play();
      },
      { rootMargin: "0px 0px -20% 0px" },
    );
    const eachTime = new IntersectionObserver(
      (changes) => {
        const { isIntersecting, intersectionRatio } = changes.at(-1)!;
        if (!isIntersecting) rewind();
        else if (intersectionRatio >= 0.5) play();
      },
      { threshold: [0, 0.5] },
    );
    const watcher = everyVisit ? eachTime : once;
    watcher.observe(element);
    if (again) element.addEventListener("pointerenter", playAgain);
    return () => {
      watcher.disconnect();
      element.removeEventListener("pointerenter", playAgain);
    };
  }, [again, everyVisit]);

  return <div ref={box} {...props} />;
}
