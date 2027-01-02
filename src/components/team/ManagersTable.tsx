"use client";

import { Copy, UserPlus } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useApp } from "@/components/app/App";
import { Badge } from "@/components/ui/badge";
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tray } from "@/components/Tray";
import type { Invite, TeamManager } from "@/server/team";
import { Face } from "./Face";
import { PageHeader } from "./PageHeader";
import { ConfirmDialog, TextField } from "./parts";
import { useSave } from "./useSave";

const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });

export function ManagersTable({
  managers,
  invites,
  you,
}: {
  managers: TeamManager[];
  invites: Invite[];
  you: string;
}) {
  const { actions, address } = useApp();
  const { busy, problem, save } = useSave();
  const [link, setLink] = useState("");
  const [removing, setRemoving] = useState<TeamManager | null>(null);
  const names = new Map(managers.map(({ user_id, name }) => [user_id, name]));
  const leaving = removing?.user_id === you;
  useEffect(() => {
    if (problem) toast.error(problem);
  }, [problem]);

  return (
    <>
      <PageHeader title="Managers" description="Everyone here can change the team and its rota.">
        <Button
          disabled={busy}
          onClick={() =>
            save(actions.createInvite, ({ token }) => setLink(`${window.location.origin}${address("/join")}#${token}`))
          }
        >
          <UserPlus /> Invite manager
        </Button>
      </PageHeader>
      <Tray>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4 sm:pl-5">Name</TableHead>
              <TableHead className="hidden sm:table-cell">Email</TableHead>
              <TableHead className={managers.length > 1 ? "w-28" : "w-3"}>
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {managers.map((manager) => (
              <TableRow key={manager.user_id}>
                <TableCell className="py-3.5 pl-4 whitespace-normal sm:pl-5">
                  <div className="flex items-center gap-3">
                    <Face name={manager.name} />
                    <div className="min-w-0">
                      <p className="break-words font-semibold">
                        {manager.name}
                        {manager.user_id === you && (
                          <Badge variant="secondary" className="ml-2">
                            You
                          </Badge>
                        )}
                      </p>
                      <p className="wrap-anywhere text-muted-foreground sm:hidden">{manager.email}</p>
                    </div>
                  </div>
                </TableCell>
                <TableCell className="hidden text-muted-foreground sm:table-cell">
                  {manager.email}
                </TableCell>
                <TableCell className="pr-3 text-right">
                  {managers.length > 1 && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setRemoving(manager)}
                      aria-label={manager.user_id === you ? "Leave team" : `Remove ${manager.name}`}
                    >
                      {manager.user_id === you ? "Leave" : "Remove"}
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Tray>
      {invites.length > 0 && (
        <Tray title="Unused invites" className="mt-4">
          <ul className="divide-y">
            {invites.map(({ id, created_by, expires_at }) => (
              <li key={id} className="flex items-center justify-between gap-4 py-3 pr-3 pl-4 sm:pl-5">
                <span>
                  Invite from {names.get(created_by) ?? "a manager"}
                  <span className="block text-sm text-muted-foreground">
                    Works until {day.format(new Date(expires_at))}
                  </span>
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() => save(() => actions.cancelInvite(id), () => toast.success("Invite cancelled"))}
                >
                  Cancel
                </Button>
              </li>
            ))}
          </ul>
        </Tray>
      )}
      <Dialog open={Boolean(link)} onOpenChange={(open) => !open && setLink("")}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Send this link to the new manager</DialogTitle>
            <DialogDescription>
              It works once, for 7 days. We won’t show it again, so copy it now.
            </DialogDescription>
          </DialogHeader>
          <TextField
            label="Invite link"
            readOnly
            value={link}
            onFocus={(event) => event.currentTarget.select()}
          />
          <DialogFooter>
            <Button
              onClick={() =>
                navigator.clipboard.writeText(link).then(
                  () => toast.success("Link copied"),
                  () => toast.error("Couldn’t copy. Select the link and copy it yourself."),
                )
              }
            >
              <Copy /> Copy link
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {removing && (
        <ConfirmDialog
          title={leaving ? "Leave this team?" : `Remove ${removing.name}?`}
          description={
            leaving
              ? "You’ll need a new invite to come back."
              : "They won’t be able to see this team any more."
          }
          confirm={leaving ? "Leave" : "Remove"}
          change={() => actions.removeManager(removing.user_id)}
          onClose={(done) => {
            if (done && !leaving) toast.success(`${removing.name} removed`);
            setRemoving(null);
          }}
        />
      )}
    </>
  );
}
