# Covered: product spec

Working title. Read with `ARCHITECTURE.md`. If the two disagree, stop and ask.

## 1. What it is

It is 6am and Sam can't come in. The manager taps "Sam's out". The rota repairs itself on screen with the least disruptive fix that breaks no rules, says why, and lists who to call.

- **User:** whoever runs the rota for any team that works shifts, about 5 to 25 staff. Cafes, shops, salons, warehouses and care homes are all examples.
- **Problem:** finding cover means ringing around while juggling skills, rest and hours in your head.
- **Category:** `#workplace-efficiency`
- **Pitch:** "Break this rota. It fixes itself in front of you."

Finding a replacement is not new; established rota apps do it. What must stand out:

1. **Swap chains:** A covers Sam, B covers A.
2. **Clear reasons**, taken from the solver's own data.
3. **A sandbox anyone can break**, with no login.

## 2. Scope

| Stage | Contents | Target |
|---|---|---|
| **1** | Solver, `/demo`, call panel, event timeline, rota stress test | 2 Jan |
| **2** | Manager login, saved rotas, staff links, permanent log, weak spots on a saved rota, the whole app in the demo | 6 Jan |
| **3** | Cancelled: photo to rota | |
| **4** | Timed tests with real people, polish | 11 Jan |
| **5** | Video, article, submission | 14 Jan |

Stage 3 would have read a photo of a paper rota with Amazon Bedrock. It was cancelled on 1 January, because Bedrock isn't part of Amplify's free plan. Never cut stage 4 or 5.

**Not in version 1:** reading a photo of a rota, building a rota automatically, payroll, holiday allowances and requests, split shifts, under-18 staff, multiple sites, native apps, shift emails to staff, automatic calls or texts.

## 3. Stage 1: solver and demo

### The demo
`/demo` is the whole app with a made-up cafe, so anyone can try everything with no login. It shows the app's own pages, so whatever changes there changes in the demo too.

- **Everything stays in the visitor's browser.** Everyone gets their own copy and can change anything. Changes are still there after a refresh, and in every tab. Nothing is sent to us.
- **"Reset demo"** puts the cafe back to how it was.
- **It starts at 6am on the Monday of the current week,** and its clock stops while the demo is closed, so it never goes out of date.
- **A short tip on each page** says what to try. A closed tip stays closed until the demo is reset.
- **The staff view** is one press away, and any staff link made in the demo opens in the same browser.
- **An invite link** only says what would happen, because nobody else can join.

### Demo data
One fictional cafe with 16 staff. Skills: Keys, Till, Kitchen and Baking. It has 13 past weeks, this week and next week. Phone numbers use the fictional range 07700 900000 to 900999, and emails use example.com.

The data must include:
- a finished week with nothing wrong: this week
- an absence solved by one direct cover: Alex on Monday
- an absence that needs a three-person chain: Sam on Wednesday
- an absence that cannot be covered, with the reason shown: Sam on Tuesday
- one training change that removes at least 3 weak spots in the stress test: one more person with Keys
- an unfinished week with a few things to fix: next week
- times that cover was needed before, for the history

### Screens
- **Week chart:** days down the side, time across the top. People working the same hours share a block, with a name tag each. While a repair is showing, unchanged days fold away. On phones, show one day at a time.
- **Mark someone as out:** choose the person, then the shift, day or week.
- **Repair:** affected shifts turn red, then the new person slides in. Number each change, and say it in words. Respect the reduced-motion setting.
- **Repair panel:** the best option, up to 2 alternatives, ways to ask just one person or swap shifts, reasons, people affected.

### Rules a repair keeps to
1. The person has at least one of the skills the shift needs, and any skill that nobody else on the shift would bring. With one skill, that means everyone on it has it.
2. No overlapping shifts.
3. At least 11 hours between any two of their shifts (a team setting).
4. Within their maximum hours for the week, Monday to Sunday.
5. Not during a time they are unavailable or absent.
6. A shift that has already started cannot be moved.

Rest and weekly hours (3 and 4) can be passed in one case: the manager picks that person, the page says what it goes past, and they say yes to it. See "Just asking one person". The others can never be broken.

These are product rules, not legal advice. Say so in the app.

### How repairs are ranked
Compare in this order. Move to the next line only on a tie.

1. Fewest uncovered shifts
2. Fewest shifts given to a **last resort**: someone who didn't answer, who hasn't said it's OK to ask them about cover, or who is out for another shift
3. Fewest people whose shifts change, not counting whoever is out, unless they take another shift
4. Fewest of those people who did not volunteer
5. Lowest total of recent covers (last 28 days) among people gaining a shift
6. Least total time moved
7. Staff ID, so the same input always gives the same answer

Only say "least disruptive" when the solver finished its search. If it hit the time limit, say "best found so far".

### Volunteers
No page lets staff offer to work extra shifts. They tell their manager, who puts them on the rota.

The solver can still prefer someone who is up for extra shifts, if their window contains the whole shift. Nothing uses that now.

### Calling people
Each repair lists who to call, soonest shift first, with a `tel:` link and three outcomes:

| Outcome | What happens |
|---|---|
| **Said yes** | That change is locked in |
| **Said no** | They are left out for this incident, and the solver runs again |
| **No answer** | Try the next option, but keep them as a backup |

- After a "no", keep the changes people already agreed to if a repair still exists. If not, ask the manager before dropping one.
- A "no" doesn't undo that person's earlier yes to another shift.
- A yes given before the shift starts still counts after it has started.
- **The rota changes only when everyone in the repair has said yes.**
- A "no" never affects future ranking.

### Just asking one person
Sometimes the best repair needs several people to change shifts, or nobody can cover within the limits. It's often easier to ask one person who keeps their own shifts.

- Up to 3 choices are offered, only when the best repair would move someone's own shift or leave a gap.
- Each says what it goes past: how far over their weekly hours, how little rest, or which of their shifts it runs straight on from.
- People who are OK to ask come first. Then those who wouldn't be back too soon after a shift, then whoever goes least over their hours.
- With several shifts to cover it can take more than one person, but nobody's own shifts change.
- The best repair that keeps to every limit is still picked at first. Going past one is always the manager's choice.

### Swapping shifts
Whoever is out might be able to work at another time. So the manager can have them swap with the person who covers for them: that person takes the shift, and whoever is out takes one of theirs in return, in the same week. Nobody works an extra shift.

- Up to 5 swaps are offered, next to the other repairs. They break no rules, and leave no more gaps than the best repair.
- Everyone who could swap is listed once before anyone is listed twice. Whoever the best repair would ask comes first. People who haven't said it's OK to ask come after those who have, with a note.
- Both people have to say yes. Saying yes to a swap never means working both shifts.
- Someone who only said yes to covering is asked again before it becomes a swap.

### Timeline
Every action is recorded with its time, plus **time to cover**: from marking someone as out to the repair being applied. Never record why someone is off.

### Rota stress test
Finds where the rota would struggle before anyone is off. Build it only after the solver passes its tests.

**What it tests:** for each person and each day they work, pretend they are out for that day and solve it. An overnight shift belongs to the day it starts. Only shifts that haven't started are tested. The real rota never changes.

| Rating | Meaning |
|---|---|
| **Safe** | Every shift is covered and one person changes |
| **Fragile** | Every shift is covered, but two or more people change |
| **Breaks** | At least one shift stays uncovered |
| **Unknown** | The solver hit its time limit |

The absent person is not counted. A **weak spot** is a fragile or breaks result. Unknown results are counted separately, never as safe or weak.

**What it shows:**
- **Heatmap** on the week chart. Each name has a symbol as well as a colour.
- **Weak spot list**, breaks first. Tapping one shows that failure and its repair on a copy of the rota.
- **Training suggestions:** how many weak spots one more person with a skill would clear, and who could learn it. The most useful comes first. Leave out changes that help nothing.
- **Progress and cancel.** The screen stays usable during a run. If the rota changes, it tests again.

**Wording:**
- A weak spot is a gap in the rota, never a person's fault. Say "Keys on Tuesday, 2pm to 9pm, has no backup", not "Priya is a weak spot".
- Training suggestions say "in this simulation". They are not a promise, or a judgement of anyone.

### Stage 1 is done when
- [ ] A stranger can open `/demo` on a phone, break the rota and understand the fix without help
- [ ] Every case in the demo data works
- [ ] The solver matches a brute-force solver on 500 random small rotas
- [ ] The demo makes no network calls after the page loads
- [ ] A typical repair (15 staff, 3 absent) takes under 300 ms on a mid-range phone. This is a target; measure it
- [ ] It works by keyboard, and colour is never the only signal
- [ ] The stress test rates every person and day worked in the demo week, with no unknown results
- [ ] One suggested training change removes at least 3 weak spots in the demo
- [ ] The stress test can be cancelled, and the page responds to taps while it runs

## 4. Stage 2: real use

- A manager signs up, confirms their email with a code we send them, creates a team, and adds staff, skills and shifts.
- A team can have several equal managers. They invite each other with a link that works once, for 7 days. A team always keeps at least one. Each person can run one team for now.
- Managers see only their own team, and only managers see phone numbers and emails.
- Managers can note that someone agreed to be contacted about cover. Phone numbers and emails can be saved either way.
- **Weekly rota:** the manager drags names from a team list onto the week, or picks a name and then the shifts. Shifts can be drawn on an empty time, moved, stretched and copied. A shift can be added to several days at once, a day can be copied to others, and last week can be copied. Past weeks can be read but not changed.
- **On narrow screens** the rota shows one day, with time running down the page like a calendar. Tapping a shift gives each end a handle to drag, and tapping it again opens it. Holding a shift picks it up, to move to another time or day. A swipe always scrolls.
- **Nothing needs dragging.** Everything on the rota can also be done with clicks, taps or the keyboard.
- **Changes to the rota save by themselves and can be undone.** Copying last week is the exception: it only works on an empty week, and can't be undone.
- **A shift can need several skills.** The people on it need them between them, so nobody has to have them all. The rota warns if nobody on a shift has one of its skills. If someone is out, whoever covers has to bring the skills that would be missing. If nobody on the shift had a skill to begin with, that doesn't stop a repair.
- **Adding someone fills an empty place first.** If a place is empty at that time and they have a skill for it, they take it, and it isn't another shift.
- **Opening hours** are set for each day: open, open 24 hours or closed. Closing can be after midnight.
- **Always covered** means at least one person is working at every moment the team is open. An empty place doesn't count.
- **The rota warns but still saves** when a rule in section 3 is broken, a place is empty or an open hour has nobody. The manager may have a good reason, and half-finished rotas are normal. Double booking is the exception: it is never saved.
- **Time away:** the manager records someone's first and last day away. Covered never asks why. The rota warns if they are down to work, and repairs never pick them.
- **Finding cover:** "Someone's out" is on the Overview, the rota and each shift. The manager picks the person, then one shift, that day or the rest of the week.
- **Every step is saved as it happens,** so the page can be closed, or another manager can carry on. A team has one repair at a time, and anyone else who is out joins it.
- **People who haven't said it's OK to ask** are only suggested when nobody else can cover, and the call list says so.
- **Someone who is out can still cover at another time.** They're only suggested when nobody else can, and the call list says they're out.
- **Nobody comes off their own shift without the manager agreeing.** If a repair would leave that shift empty, the choice says so, and changing the rota asks first.
- **If nobody can cover a shift,** it says why. The manager can leave it as an empty place on the rota.
- **Finding weak spots on the saved rota** uses the stress test from section 3. Each name on the week shows what would happen without that person, and pressing it shows the fix. It only tests: nothing is saved, and the rota never changes.
- **Each gap is listed once,** with everyone it's about, because several people can share a shift. Places that are empty already aren't tested, and the page says how many there are.
- **Training on a saved rota** names the skill, then everyone who could learn it. It counts the weak spots that one more person with that skill would clear.
- **Empty shifts:** "Find cover" on a place that was never filled works the same way, in the same repair as anyone who is out. "Stop looking" leaves it empty.
- **There's always a way to find cover.** The line above the rota has a "Find cover" button whenever the problem is a shift nobody can work, or a time with no shift at all. For a time with no shift, the manager checks which skills it needs first. The same button is in the list of everything that needs attention, and on the red or empty shift itself.
- **A shift turns red when someone is out for it,** and stays red until someone agrees to cover it. If it was left empty, it stays red with a note saying who is out.
- **If someone can come in after all,** press the red shift, or use the repair or the Staff page. They go back on any of their shifts that nobody has taken. The repair is called off if nobody else is out.
- **Once the rota has changed,** shifts that someone else has taken can only be changed back by hand, because people have been told.
- **History:** the Overview shows the last 200 times cover was needed, what happened, and how long it took. The full list can be narrowed to the past 24 hours, week, 2 weeks or 90 days, by when the manager started looking for cover. It never says why someone was off.
- **Removing someone** empties their upcoming shifts. The time zone can't change once there are shifts or time away.
- **Staff link:** each person can have a private link to a page with their own shifts, with no account. They can't change anything there, or see anyone else's name, shifts or number. If they can't make a shift or want more, they talk to their manager.
- **How far ahead a staff link shows** is the manager's choice in Settings, from this week only to the next 12 weeks. It starts as this week and next week.
- **Staff see changes straight away.** There's no separate step to share a week, so the page says the rota can still change. An open page looks for changes every minute, and when they come back to it.
- **The manager can replace a staff link or turn it off** at any time, and the old one stops working. It's only shown once, because only a scrambled copy is kept.
- A repair made from an old version of the rota is refused, and the solver runs again.
- The log is permanent and cannot be edited in the app.

### Stage 2 is done when
- [ ] A manager of team A cannot read or change anything in team B (automated test)
- [ ] Applying the same repair twice changes the rota once
- [ ] Two managers applying different repairs at once cannot corrupt the rota
- [ ] A failure halfway through a chain leaves the rota unchanged

## 5. Stage 3: cancelled

See section 2.

## 6. Stage 4: proof

Give at least 5 people the same broken rota twice: once on paper, once in the app. Use two rotas of similar difficulty and switch the order for half of them.

Record the time taken, rules broken and people disturbed. Report the real numbers and the group size, even if they are disappointing.

## 7. Submission checklist

Deadline: 15 Jan 2027, 11:59pm Pacific, which is **07:59 on Saturday 16 Jan in the UK**. Aim for 14 Jan. Check the official rules again before submitting.

- [ ] Live public URL. Keep it up until winners are announced (week of 22 Feb)
- [ ] Open the app and its backend at least weekly, because the free backend pauses after 7 days unused
- [ ] Public GitHub repo with an open-source licence and a README others can follow
- [ ] Proof the Amplify skill was installed **and used**: screenshots, commits, `docs/build-log.md`
- [ ] Video under 3 minutes, competition name said aloud, description starts with `#AWSAmplifyCompetition`, no third-party logos or music without permission
- [ ] Article of 500+ words: problem, build, "aha" moment, a useful tip, lessons, running cost, links
- [ ] `#workplace-efficiency` tag
- [ ] AWS account ID and secrets removed from every screenshot and commit

### Video outline
| Time | Shot |
|---|---|
| 0:00 | 6am, the phone rings: Sam can't come in. The paper rota is on the wall |
| 0:20 | The same week in Covered, built by dragging people onto shifts |
| 0:40 | Tap "Sam's out". The rota repairs itself |
| 1:05 | Someone says no. It repairs again |
| 1:25 | "Find weak spots": it tries each person being out, before it happens |
| 1:45 | Results from the timed test |
| 2:05 | How it works, in one diagram |
| 2:30 | What I learned, and the link |
