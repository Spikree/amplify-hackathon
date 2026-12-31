export const asHours = (minutes: number) => Math.round(minutes / 0.6) / 100;

export const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => [...word][0]?.toUpperCase())
    .join("");

export const people = (count: number) => (count === 1 ? "1 person" : `${count} people`);
