"use client";

import { Link2, Pencil, PhoneCall, Plus, Search, Trash2, Users } from "lucide-react";
import { type MouseEvent, useState } from "react";
import { toast } from "sonner";
import { useApp } from "@/components/app/App";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tray } from "@/components/Tray";
import type { Person, Team } from "@/server/team";
import { Face } from "./Face";
import { PageHeader } from "./PageHeader";
import { ConfirmDialog } from "./parts";
import { PersonSheet } from "./PersonSheet";
import { nameRows, Names, ShowMore } from "./ShowMore";
import { StaffLink } from "./StaffLink";
import { absenceWords, awayWords } from "./TimeAway";
import { asHours } from "./words";

export function StaffTable({ team }: { team: Team }) {
  const { actions } = useApp();
  const [search, setSearch] = useState("");
  const [skill, setSkill] = useState("");
  const [open, setOpen] = useState<{ editId?: string } | null>(null);
  const [removing, setRemoving] = useState<Person | null>(null);
  const [linking, setLinking] = useState<string>();
  const forLink = team.staff.find(({ id }) => id === linking);
  /** `left` is how far the menu sits from the name, to open where the row was tapped. */
  const [menu, setMenu] = useState<{ id: string; open: boolean; left?: number } | null>(null);

  const names = new Map(team.skills.map(({ id, name }) => [id, name]));
  const wanted = search.trim().toLowerCase();
  const shown = team.staff.filter(
    (person) =>
      (!skill || person.staff_skills.some(({ skill_id }) => skill_id === skill)) &&
      [person.display_name, person.phone, person.email].some((text) =>
        text?.toLowerCase().includes(wanted),
      ),
  );

  /** Tapping anywhere on a row opens its menu, except on its own buttons or to select text. */
  function openMenu(event: MouseEvent<HTMLElement>, id: string) {
    const row = event.currentTarget;
    const target = event.target as HTMLElement;
    const name = row.querySelector("[aria-haspopup=menu]")!;
    const button = target.closest("button");
    // Taps inside a pop-up opened from the row arrive here too, but aren't on the row.
    if (!row.contains(target) || (button && button !== name) || getSelection()?.toString()) return;
    // A screen reader's press has no place on the screen.
    const left = event.detail ? event.clientX - name.getBoundingClientRect().left : 0;
    setMenu({ id, open: true, left });
  }

  const addButton = (
    <Button onClick={() => setOpen({})}>
      <Plus /> Add person
    </Button>
  );

  return (
    <>
      <PageHeader title="Staff" description="The people on your rota. They don’t need an account.">
        {team.staff.length > 0 && addButton}
      </PageHeader>
      {team.staff.length === 0 ? (
        <Empty className="rounded-3xl bg-muted">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Users />
            </EmptyMedia>
            <EmptyTitle>No staff yet</EmptyTitle>
            <EmptyDescription>
              Add the people you put on shifts, with the skills each of them has.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>{addButton}</EmptyContent>
        </Empty>
      ) : (
        <>
          <div className="flex flex-wrap gap-2 pb-4">
            <div className="relative min-w-48 flex-1 sm:max-w-sm">
              <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="search"
                aria-label="Search staff"
                placeholder="Search staff"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                className="rounded-full border-transparent bg-muted pl-11"
              />
            </div>
            <NativeSelect
              aria-label="Filter by skill"
              className="max-w-60 truncate rounded-full border-transparent bg-muted font-semibold"
              value={skill}
              onChange={(event) => setSkill(event.target.value)}
            >
              <NativeSelectOption value="">All skills</NativeSelectOption>
              {team.skills.map(({ id, name }) => (
                <NativeSelectOption key={id} value={id}>
                  {name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
          <Tray>
            {/* Fixed columns, so one long name can’t push the others off the side. */}
            <Table className="table-fixed">
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4 sm:pl-5">Name</TableHead>
                  <TableHead className="hidden lg:table-cell">Skills</TableHead>
                  <TableHead className="hidden w-64 xl:table-cell">Contact</TableHead>
                  <TableHead className="hidden w-32 pr-5 text-right sm:table-cell">Weekly limit</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((person) => {
                  const skills = person.staff_skills
                    .flatMap(({ skill_id }) => names.get(skill_id) ?? [])
                    .sort();
                  const popup = {
                    title: `${person.display_name}: skills`,
                    count: `${skills.length} skills`,
                  };
                  return (
                    <TableRow
                      key={person.id}
                      className="cursor-pointer"
                      onClick={(event) => openMenu(event, person.id)}
                    >
                      <TableCell className="py-3.5 pl-4 whitespace-normal sm:pl-5">
                        <div className="flex items-center gap-3">
                          <Face name={person.display_name} />
                          <div className="min-w-0">
                            <DropdownMenu
                              open={menu?.id === person.id && menu.open}
                              onOpenChange={(open) =>
                                setMenu(open ? { id: person.id, open } : menu && { ...menu, open })
                              }
                            >
                              {/* A button, so the menu works with a keyboard or screen reader too. */}
                              <DropdownMenuTrigger
                                aria-label={`Actions for ${person.display_name}`}
                                // Taps are left to the row, so scrolling from here opens nothing.
                                onPointerDown={(event) => event.preventDefault()}
                                className="block max-w-full cursor-pointer rounded-sm text-left font-semibold break-words"
                              >
                                {person.display_name}
                              </DropdownMenuTrigger>
                              <DropdownMenuContent
                                align="start"
                                alignOffset={menu?.left}
                                // Without this, it can't open away from the name.
                                sticky="always"
                              >
                                <DropdownMenuItem onSelect={() => setOpen({ editId: person.id })}>
                                  <Pencil /> Edit
                                </DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => setLinking(person.id)}>
                                  <Link2 /> Staff link
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  variant="destructive"
                                  onSelect={() => setRemoving(person)}
                                >
                                  <Trash2 /> Remove
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                            {person.staff_windows[0] && (
                              <p className="text-sm">
                                Away {awayWords(person.staff_windows[0].during, team.timezone)}
                              </p>
                            )}
                            {person.absences[0] && (
                              <p className="text-sm">
                                Out {absenceWords(person.absences[0].during, team.timezone)}
                              </p>
                            )}
                            <p className="break-words text-muted-foreground lg:hidden">
                              {skills.length ? <Names names={skills} {...popup} /> : "No skills yet"}
                            </p>
                            <p className="break-words text-muted-foreground xl:hidden">
                              {person.phone ?? person.email}
                            </p>
                            {person.contact_agreed_at && (
                              <div className="pt-1 xl:hidden">
                                <CanAsk />
                              </div>
                            )}
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="hidden whitespace-normal lg:table-cell">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <ShowMore
                            most={8}
                            list={nameRows(skills)}
                            className="pl-1 text-sm"
                            {...popup}
                          >
                            {skills.map((name) => (
                              <Badge key={name} variant="secondary" className="max-w-full shrink">
                                <span className="truncate">{name}</span>
                              </Badge>
                            ))}
                          </ShowMore>
                          {!skills.length && (
                            <span className="text-muted-foreground">No skills yet</span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="hidden xl:table-cell">
                        <p>{person.phone}</p>
                        <p className="truncate text-muted-foreground">{person.email}</p>
                        {person.contact_agreed_at && (
                          <div className="pt-1">
                            <CanAsk />
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="hidden pr-5 text-right sm:table-cell">
                        {asHours(person.max_week_minutes)} hrs
                      </TableCell>
                    </TableRow>
                  );
                })}
                {!shown.length && (
                  <TableRow>
                    <TableCell colSpan={4} className="h-24 text-center text-muted-foreground">
                      Nobody matches. Try another name or skill.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </Tray>
        </>
      )}
      {open && (
        <PersonSheet
          person={team.staff.find(({ id }) => id === open.editId)}
          team={team}
          onClose={() => setOpen(null)}
        />
      )}
      {forLink && <StaffLink person={forLink} team={team} onClose={() => setLinking(undefined)} />}
      {removing && (
        <ConfirmDialog
          title={`Remove ${removing.display_name}?`}
          description="This clears their name and contact details for good."
          confirm="Remove"
          change={() => actions.removePerson(removing.id)}
          onClose={(done) => {
            if (done) toast.success(`${removing.display_name} removed`);
            setRemoving(null);
          }}
        />
      )}
    </>
  );
}

/** They've agreed to be contacted about covering shifts. */
const CanAsk = () => (
  <Badge variant="outline" className="border-shift-green text-shift-green">
    <PhoneCall /> OK to ask
  </Badge>
);
