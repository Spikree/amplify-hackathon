"use client";

/** Most likely the database is asleep or out of reach, so trying again is the way forward. */
export default function ErrorPage({ retry }: { error: Error; retry: () => void }) {
  return (
    <div className="max-w-[40rem] pt-10">
      <h1 className="font-display text-[clamp(2rem,9vw,2.75rem)] leading-[1.05]">
        We can’t open your rota
      </h1>
      <p className="pt-3 text-xl">The server isn’t answering. Nothing has been lost.</p>
      <button
        type="button"
        onClick={() => retry()}
        className="mt-6 min-h-14 cursor-pointer rounded-lg bg-apron px-7 text-lg font-bold text-white transition-colors hover:bg-apron-lift"
      >
        Try again
      </button>
    </div>
  );
}
