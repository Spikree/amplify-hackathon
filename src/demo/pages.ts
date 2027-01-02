/** Every page of the demo, and its name. Each has the same address as the app's own, but under /demo. */
export const pages = {
  "": "Overview",
  rota: "Rota",
  staff: "Staff",
  skills: "Skills",
  managers: "Managers",
  settings: "Settings",
  me: "Your shifts",
  join: "Join a team",
};
export type PageName = keyof typeof pages;

export const titleOf = (page: PageName) => `${pages[page]} | Covered demo`;
