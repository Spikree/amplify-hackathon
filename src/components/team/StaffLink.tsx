import { Copy, ExternalLink, Share2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { useApp } from "@/components/app/App";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { dayAt, dayWords } from "@/rota/time";
import type { Person, Team } from "@/server/team";
import { Problem, TextField } from "./parts";
import { useSave } from "./useSave";

/** Makes, replaces or turns off the private link that shows someone their own shifts. */
export function StaffLink({ person, team, onClose }: { person: Person; team: Team; onClose: () => void }) {
  const { actions, address, isDemo } = useApp();
  const { busy, problem, save } = useSave();
  const [link, setLink] = useState("");
  const name = person.display_name;
  const madeAt = person.link_made_at;
  const make = () =>
    save(
      () => actions.makeStaffLink(person.id),
      // The secret goes after a #, which browsers never send to a server.
      ({ token }) => setLink(`${window.location.origin}${address("/me")}#${token}`),
    );

  const copy = () =>
    navigator.clipboard.writeText(link).then(
      () => toast.success("Link copied"),
      () => toast.error("Couldn’t copy. Select the link and copy it yourself."),
    );
  const share = { title: `Your shifts at ${team.name}`, url: link };
  // Mostly phones. It opens their own list of apps, so the link doesn't go through us.
  const canShare = !isDemo && Boolean(link) && Boolean(navigator.canShare?.(share));

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="pr-10 wrap-anywhere">{link ? `Send this link to ${name}` : `${name}’s link`}</DialogTitle>
          <DialogDescription>
            {link
              ? isDemo
                ? "You’d send this to them, and it would open on their phone. The demo’s links only work in this browser, so open it yourself."
                : "We won’t show it again, so send it now. Only send it to them: anyone who has it can see their shifts."
              : madeAt
                ? `They’ve had one since ${dayWords(dayAt(Date.parse(madeAt), team.timezone))}. We can’t show it again. If it’s lost, a new one replaces it, and the old one stops working.`
                : "It shows them their own shifts on their phone, with no account. They can’t change anything, or see anyone else’s shifts or number."}
          </DialogDescription>
        </DialogHeader>
        {link && (
          <TextField label="Private link" readOnly value={link} onFocus={(event) => event.currentTarget.select()} />
        )}
        <Problem>{problem}</Problem>
        <DialogFooter>
          {link ? (
            <>
              {isDemo && (
                <Button asChild variant="secondary">
                  <a href={link} target="_blank">
                    <ExternalLink /> Open link
                  </a>
                </Button>
              )}
              {canShare && (
                <Button
                  variant="secondary"
                  // Closing the list of apps without picking one isn't a problem.
                  onClick={() => navigator.share(share).catch(() => {})}
                >
                  <Share2 /> Share
                </Button>
              )}
              <Button onClick={copy}>
                <Copy /> Copy link
              </Button>
            </>
          ) : (
            <>
              {madeAt && (
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() =>
                    save(
                      () => actions.turnOffStaffLink(person.id),
                      () => {
                        toast.success(`${name}’s link is off`);
                        onClose();
                      },
                    )
                  }
                >
                  Turn off
                </Button>
              )}
              <Button disabled={busy} onClick={make}>
                {madeAt ? "Replace link" : "Make link"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
