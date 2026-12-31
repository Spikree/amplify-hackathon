"use client";

import { Pencil, Plus, Tags, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { addSkill, removeSkill, renameSkill } from "@/lib/team";
import type { Skill, Team } from "@/server/team";
import { PageHeader } from "./PageHeader";
import { ConfirmDialog, Problem, TextField } from "./parts";
import { Names } from "./ShowMore";
import { useSave } from "./useSave";
import { people } from "./words";

export function SkillsTable({ team: { skills, staff } }: { team: Team }) {
  const [open, setOpen] = useState<{ edit?: Skill } | null>(null);
  const [removing, setRemoving] = useState<Skill | null>(null);
  const holders = ({ id }: Skill) =>
    staff.filter((person) => person.staff_skills.some(({ skill_id }) => skill_id === id));
  const addButton = (
    <Button onClick={() => setOpen({})}>
      <Plus /> Add skill
    </Button>
  );

  return (
    <>
      <PageHeader
        title="Skills"
        description="What a shift can need, like Kitchen, Forklift or Keys."
      >
        {skills.length > 0 && addButton}
      </PageHeader>
      {skills.length === 0 ? (
        <Empty className="rounded-xl bg-card shadow-card py-16">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Tags />
            </EmptyMedia>
            <EmptyTitle>No skills yet</EmptyTitle>
            <EmptyDescription>
              Each shift needs one skill, so only people who have it are asked to cover.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>{addButton}</EmptyContent>
        </Empty>
      ) : (
        <div className="overflow-hidden rounded-xl bg-card shadow-card">
          <Table className="table-fixed">
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Skill</TableHead>
                <TableHead className="hidden sm:table-cell sm:w-1/2 lg:w-3/5">Who has it</TableHead>
                <TableHead className="w-28">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {skills.map((skill) => (
                <TableRow key={skill.id}>
                  <TableCell className="py-3 pl-4 break-words whitespace-normal">
                    <p className="font-semibold">{skill.name}</p>
                    <p className="text-muted-foreground sm:hidden">
                      {people(holders(skill).length)}
                    </p>
                  </TableCell>
                  <TableCell className="hidden break-words whitespace-normal text-muted-foreground sm:table-cell">
                    {holders(skill).length ? (
                      <Names
                        names={holders(skill).map(({ display_name }) => display_name)}
                        title={`Who has ${skill.name}`}
                        count={people(holders(skill).length)}
                      />
                    ) : (
                      "Nobody yet"
                    )}
                  </TableCell>
                  <TableCell className="pr-3 text-right">
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Rename ${skill.name}`}
                      onClick={() => setOpen({ edit: skill })}
                    >
                      <Pencil />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove ${skill.name}`}
                      onClick={() => setRemoving(skill)}
                    >
                      <Trash2 />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {open && <SkillDialog skill={open.edit} onClose={() => setOpen(null)} />}
      {removing && (
        <ConfirmDialog
          title={`Remove ${removing.name}?`}
          description="Anyone who has this skill will lose it."
          confirm="Remove"
          change={() => removeSkill(removing.id)}
          onClose={(done) => {
            if (done) toast.success(`${removing.name} removed`);
            setRemoving(null);
          }}
        />
      )}
    </>
  );
}

function SkillDialog({ skill, onClose }: { skill?: Skill; onClose: () => void }) {
  const { busy, problem, save } = useSave();
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form
          className="grid gap-5"
          onSubmit={(event) => {
            event.preventDefault();
            const name = String(new FormData(event.currentTarget).get("skill"));
            save(
              () => (skill ? renameSkill(skill.id, name) : addSkill(name)),
              () => {
                toast.success(skill ? "Skill renamed" : `${name} added`);
                onClose();
              },
            );
          }}
        >
          <DialogHeader>
            <DialogTitle>{skill ? "Rename skill" : "Add skill"}</DialogTitle>
            <DialogDescription>Use a short name your team already uses.</DialogDescription>
          </DialogHeader>
          <TextField
            label="Skill name"
            name="skill"
            required
            maxLength={40}
            defaultValue={skill?.name}
          />
          <Problem>{problem}</Problem>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {skill ? "Rename" : "Add skill"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
