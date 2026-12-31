import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { initials } from "./words";

const colours = [
  "bg-[#dce8f5] text-[#1d4f82]",
  "bg-[#d9efe7] text-[#0f5a46]",
  "bg-[#fcedc0] text-[#6b4e00]",
  "bg-[#fbe2d0] text-[#80380f]",
  "bg-[#e6e2f3] text-[#4a3d80]",
];

/** Someone's initials. A name always gets the same colour, so people are easy to spot. */
export function Face({ name, small }: { name: string; small?: boolean }) {
  const total = [...name].reduce((sum, letter) => sum + letter.codePointAt(0)!, 0);
  return (
    <Avatar className={small ? "size-8" : "size-10"} aria-hidden>
      <AvatarFallback className={`text-sm font-semibold ${colours[total % colours.length]}`}>
        {initials(name)}
      </AvatarFallback>
    </Avatar>
  );
}
