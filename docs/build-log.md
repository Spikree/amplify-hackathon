# Build log

## 2026-12-29: Pre-build checks for stage 2

**What we did:** used the `aws-amplify` skill, the official AWS docs and a read-only Bedrock model listing to answer the five questions in section 10 of `ARCHITECTURE.md`. No code changed and nothing was deployed.

**Sources:** "Skill" means a file in the `aws-amplify` skill's `references/` folder. "Docs" links to the Amplify user guide.

### Summary

| # | Question | Answer | Effect on `ARCHITECTURE.md` |
|---|---|---|---|
| 1 | User ID in RLS | `(select auth.uid())`, returns `text` | Replace `app.current_user_id()`. Add grants |
| 2 | `btree_gist` | Allowed | Keep `no_double_booking`. Change the `create extension` line |
| 3 | Transactions and role | `db-js` with `pg`, always as `amplify_admin` | **Conflict:** a role that doesn't own the tables is not possible |
| 4 | Bedrock | A `bedrock` integration grants access. Several image models are listed in `eu-west-2` | None |
| 5 | Limits | 6 MB request, 60 seconds | Photo must be under 3.75 MB for Bedrock |

### 1. How does row-level security get the logged-in user's ID?

**Confirmed.** Policies call `auth.uid()`, which Amplify provides.

- Docs, [Secure your data](https://docs.aws.amazon.com/amplify/latest/userguide/backend-rls.html): "`auth.uid()` returns the signed-in user's ID as `text`."
- Skill, `SKILL.md`, Backend Rule 4: "A table's migration also grants it, enables RLS and adds its policies (`(select auth.uid())`, never your own identity function)".
- Docs, same page: "A new table has no grants to `anon` or `authenticated`, so data API requests to it fail with `permission denied`."

What this means for the schema:
- Drop `app.current_user_id()` and use `(select auth.uid())` in the `team_managers` policy. `user_id text` is already the right type.
- The schema has no grants yet, so every Data API read would fail. Add `grant select ... to authenticated` for the tables managers read. Granting only `select` also enforces "Data API for reads only".
- Write the policies as `for select to authenticated`.

### 2. Is `btree_gist` allowed?

**Confirmed for deployed backends.**

- Docs, [Extensions](https://docs.aws.amazon.com/amplify/latest/userguide/backend-extensions.html): the "Indexes and query plans" row lists "`btree_gin`, `btree_gist`, `hypopg`."
- Skill, `backend-postgres-best-practices.md`: "a migration can create an extension on the backend's allowlist with `create extension if not exists "<name>" with schema extensions cascade;`"

So the line becomes `create extension if not exists "btree_gist" with schema extensions cascade;`, and the fallback of locking staff rows is not needed.

**Not confirmed:** whether the local backend image includes it. The skill says the image "can lack others on the list". Check on the first local run with `aws amplifygen3 local db query "select name from pg_available_extensions order by name"`.

### 3. How do server routes open a transaction, and with which role?

**Confirmed, and it conflicts with the architecture.** Server code connects with `@aws-amplifygen3/db-js` and a Postgres driver, then uses an ordinary `begin` and `commit`. The role is always `amplify_admin`, which owns the tables and skips RLS.

- Skill, `backend-database-orm.md`: `const pool = new pg.Pool(await db.pgConfig())`, and "**Row level security does not filter it.** It logs in as the admin role `amplify_admin`, which owns the tables. Keep it in server code, and check there which rows the caller may see."
- Docs, [Connect to the database](https://docs.aws.amazon.com/amplify/latest/userguide/backend-database-connect.html): "Each connection logs in as `amplify_admin`, the role that owns your tables. RLS doesn't apply to it."
- Docs, [Postgres](https://docs.aws.amazon.com/amplify/latest/userguide/backend-postgres.html): "`create role` fails with `42501`." The same page shows `begin;`, `set local lock_timeout` and `commit;`, and says "Commit each transaction before your code calls another service."
- Docs, [Secure your data](https://docs.aws.amazon.com/amplify/latest/userguide/backend-rls.html): `amplify_admin` "can't switch to another role."
- The `db-js` 1.0.0 package sets the login as a constant: `const RELAY_USER = "amplify_admin"`.

Section 10 asks for "a role that doesn't own the tables". We can't create one or switch to one.

**Options (decision needed before stage 2):**

| | A. `db-js` transaction plus checks in code | B. A Postgres function called through the Data API |
|---|---|---|
| Runs as | `amplify_admin`, no RLS | The signed-in manager, with RLS |
| Team isolation | Our code must check it in every route | The database enforces it |
| Rule checks | Same TypeScript solver module | Must be rewritten in SQL, or a manager could call the function directly and skip them |
| Time limit | 60-second route limit | 8 seconds for `authenticated` |

**Suggested: A.** It keeps one copy of the rules. To make up for the missing RLS:
- Get the user with `createServerAuth(...).getUser()`, then look up `team_managers` inside the same transaction.
- Put `team_id` in every query. The composite foreign keys already stop rows from mixing teams.
- Keep RLS on for all Data API reads.
- Test "manager of team A cannot touch team B" on every route.

**Not confirmed:** neither the skill nor the docs show a multi-statement transaction through `db-js` itself. It returns ordinary `pg` settings, so it should work: take one client with `pool.connect()` and don't use `pool.query()` for each step. Prove it with a rollback test on the local stack first.

### 4. How does the app get permission to call Bedrock, and which models read images in `eu-west-2`?

**Permission: confirmed.** Connect a `bedrock` integration. Amplify adds the permission to the deployment, so there are no keys to store.

- Skill, `integration-overview.md`: "Amplify Gen 3 handles IAM permissions and credential management automatically."
- Skill, `integration-aws.md`: "Without `--arn` the integration lets the app call any foundation model or inference profile, in any Region. `--arn` instead pins one model and scopes access to it (prefer it when the app calls one model)".

```bash
aws amplifygen3 integration connect bedrock --name photo-import --env preview \
  --arn arn:aws:bedrock:eu-west-2::foundation-model/<model-id>
```

This sets `BEDROCK_REGION` and `BEDROCK_MODEL_ID`, which are readable only on the server.

**Models: listed, not tested.** `aws bedrock list-foundation-models --region eu-west-2`, run today, shows these active models among those that accept images, return text and can be called on demand, without an inference profile:

| Provider | Model IDs |
|---|---|
| Anthropic | `anthropic.claude-haiku-5-5`, `anthropic.claude-sonnet-5-5`, `anthropic.claude-sonnet-5`, `anthropic.claude-opus-5-5`, `anthropic.claude-sonnet-4-6`, `anthropic.claude-opus-4-6-v1` |
| Amazon | `amazon.nova-lite-v1:0`, `amazon.nova-pro-v1:0` |
| Others | `qwen.qwen3-vl-235b-a22b`, `google.gemma-3-27b-it`, `mistral.ministral-3-14b-instruct`, `moonshotai.kimi-k2.5` |

Newer models such as `anthropic.claude-sonnet-5-6` and `anthropic.claude-opus-5-6` are available only through an inference profile, which can route requests to other Regions.

**Not confirmed:**
- That this account can call any of them. The skill says to "call each new model once yourself (the Bedrock console playground) before the app does", because a Marketplace model's first call needs a permission the app doesn't get.
- Which one reads handwriting best. The stage 3 accuracy test decides that.
- Which of them support a forced output format on Bedrock. Check when choosing the model.

### 5. What are the request size and time limits?

**Confirmed.** From the docs, [Quotas](https://docs.aws.amazon.com/amplify/latest/userguide/quotas-chapter.html), and the skill, `troubleshooting-runtime.md`:

| Limit | Value |
|---|---|
| Request body to a server route | 6 MB. Skill: "a request body over 6 MB gets an empty HTTP 400" |
| Server route time | 60 seconds, then a `502` |
| Middleware time | 10 seconds |
| Data API query | 3 seconds for `anon`, 8 seconds for `authenticated` |
| Data API body | 10 MiB, or 1 MiB for a signed request |
| Database connections | 150 at 1 BCU |

Two things to plan for:
- **A timeout does not stop the work.** Skill: "The server code is not stopped at the cutoff: it keeps running and finishes after the client got the `502`, so its writes and other side effects still happen." Applying a repair must therefore be safe to repeat, which section 4 already requires.
- **Photos:** Bedrock's [Message reference](https://docs.aws.amazon.com/bedrock/latest/APIReference/API_runtime_Message.html) limits each image to 3.75 MB and 8000 px a side. That is stricter than Amplify's 6 MB, so shrink photos to fit it.

### Also checked: section 9, free plan limits

- **5 vCPU-hours including builds:** confirmed. Docs, [Pricing](https://docs.aws.amazon.com/amplify/latest/userguide/pricing.html): "Builds and server compute share one allowance." Once it is used up: "Server-side compute pauses. Amplify blocks new builds, and you can't create new apps, until your allowance resets."
- **Sleep after 5 minutes:** confirmed by the docs, [Capacity](https://docs.aws.amazon.com/amplify/latest/userguide/backend-capacity.html): "After your app has had no traffic for 5 minutes, the backend goes to sleep, and the next request wakes it in seconds." The skill words it differently ("Its database doesn't pause by itself when idle"), so measure the wake-up time in stage 2.
- **Pause after 7 days:** confirmed, with a catch. Docs, same page: "It serves no requests, and a request doesn't resume it." Opening the app will not bring back a paused backend. It needs `aws amplifygen3 backend resume`.
- **New:** the free plan also has 100 BCU-hours of database compute a month for each backend. Using them up pauses the backend too.
- **Region:** Europe (London) is on the list of Regions that support backends.

**What went wrong:** the AWS MCP server didn't start because `uvx` isn't installed. We used the locally installed skill and the AWS CLI instead.

**Cost:** $0. Only read-only calls were made.

## 2026-12-29: Home page

**What we did:** built the home page, then polished it. It has a rota example that repairs itself when you press "Sam's out", a section on different kinds of workplace, how it works, the rules, and saying no. The `aws-amplify` skill was not used, because nothing here touches Amplify. Nothing was deployed.

**What went wrong and how we fixed it:**

- The hero photo jumped instead of sliding. Tailwind 4 moves elements with `translate`, but the animation was set on `transform`. It now animates `translate`.
- Some photos loaded too small for their crop and looked soft. Their `sizes` values now match the crop.
- The page only spoke to cafes. It now speaks to any team that works shifts, and the cafe is one example.
- The free photo sites limited our searches, so the workplace photos are still all from cafes.

**Cost:** $0.

## 2026-12-29: Login and signup screens (UI only)

**What we did:** built the sign up, log in, forgot password and new password pages, for managers only. We read the `aws-amplify` skill's sign-in guides so the screens match how Amplify's sign-in works. Nothing is connected yet: valid forms say accounts aren't switched on. Nothing was deployed.

**What went wrong and how we fixed it:** the top bar was too busy, so it now has only "Log in" and "Sign up". The login form had too much empty space beside it, so the artwork now starts next to it.

**Cost:** $0.

## 2026-12-30: Renamed the app to Covered

**What we did:** changed the name from "Sam's Out" to "Covered" across the site, README, spec and architecture. The example still uses Sam. The repo and Amplify project keep the name `amplify-hackathon`.

**What went wrong:** nothing. One web search found similar names, but no shift app called exactly "Covered". This was not a trademark check.

**Cost:** $0.

## 2026-12-30: Stage 1, solver and demo

**What we did:** built the six rules, the repair solver and the `/demo` page: a week grid, marking people out, calls with yes, no or no answer, cause chaos, undo, reset and a timeline. It all runs in the browser. The `aws-amplify` skill was not used, because nothing here touches Amplify. The stress test is planned next. Nothing was deployed.

**How we checked it:** the solver matches a brute-force solver on 500 random small rotas, and on over 20,000 more in one-off runs. Browser tests cover desktop and phone sizes, keyboard use, and working with the network cut after loading.

**What went wrong and how we fixed it:**

- Vitest needed newer Node types, so `@types/node` went from 20 to 24.
- npm skipped a native file that Vitest needs. We rebuilt the lock file from scratch, so a clean install now works.
- The first random test rotas rarely needed swaps, which are the hardest part. We changed the generator to produce more of them.

- The first chart took too long to understand. It now shows days against time, with people as name tags.
- With 24 people and 70 shifts, the chart was over 2,000 px tall. People on the same shift now share a block, and unchanged days fold away while a repair is showing.
- With several people out, the solver could run out of time and say nobody could cover, when part of it could be fixed. It now spots dead ends first and tries small repairs before big ones. The demo now has 15 people and 45 shifts. We raised the time limit from 1 second to 10, because a few cases take several seconds to prove. The page still shows a repair within about a second, then keeps checking until the manager acts on it. We kept a limit because some take longer still, and the page says so when that happens.

**Cost:** $0.

## 2026-12-30: Stage 1, rota stress test

**What we did:** added "Find weak spots" to the demo. It tests each person being out on each day they work, marks the result on the week chart, lists the weak spots, and suggests training. Tapping a weak spot plays it on a copy of the rota. It all runs in the browser. The `aws-amplify` skill was not used, because nothing here touches Amplify. Nothing was deployed.

**What it found in the demo week:** 45 tests, 13 weak spots and no unknown results. Five leave a gap, all because nobody else with keys can take the shift. Giving one more person keys clears 9 of the 13 in the simulation.

**How we checked it:** tests for each rating, night shifts, two shifts in a day and shifts that were empty already. A full re-run confirms that adding a skill never makes a safe day weak. Browser tests cover cancelling, out-of-date results and working offline, on desktop and phone sizes.

**What went wrong and how we fixed it:** the plan was to cancel by shutting the workers down, but restarting them could need the network. Cancelling now clears the queue instead.

**Cost:** $0.

## 2026-12-30: Stage 2, step 1: local backend

**What we did:** used the `aws-amplify` skill to add a backend and run it locally in Docker: Postgres, logins and a fake inbox. The first migration creates 16 tables. `docs/deploying.md` explains how to run and deploy it. Nothing was deployed.

**Decision:** all data goes through our own server. Every table has row level security on, with no grants and no policies, so the public data API reads nothing. This replaces the policies first planned in `ARCHITECTURE.md`.

**How we checked it:** 8 tests on the real local database. Double booking is refused, swaps work, a failure halfway is undone, teams never mix, and the log can't be changed. This also confirms two things left open in the pre-build checks: `btree_gist` works, and so do transactions through `db-js` and `pg`. Both still need checking on the deployed backend.

**What went wrong and how we fixed it:**

- Installing packages dropped entries from the lock file that Vitest needs. We rebuild the lock file in an empty folder instead.
- `local run` couldn't start its own site, because `npm run dev` was already running in the same folder. Next.js allows one at a time.
- Deleting a test team failed until its rota weeks were deleted first. A future "delete team" feature needs the same order.

**Cost:** $0.

## 2026-12-30: Stage 2, step 2: accounts

**What we did:** used the `aws-amplify` skill to connect sign up, log in, log out and password reset to Amplify Auth, with email confirmation on. Login runs on our server, so page scripts can't read the session. `/app` is a simple page for now that only opens after logging in. Nothing was deployed.

**How we checked it:** 10 tests on the server code, and browser tests on desktop and phone sizes that follow the real emails in the local inbox.

**What went wrong and how we fixed it:**

- The browser tests passed, but the server logged errors: the login library reads the clock while Next.js prepares a page early. We now call `io()` first, as the Next.js guide says.
- One browser test could skip its own last check without saying so. It now always runs it.
- An expired or used email link opens Amplify's own error page. That can't be changed without our own email server, so we left it.
- `npm audit` shows a high warning in `better-auth`, about phone number login. Covered doesn't use that, and Amplify's library pins the old version, so it waits for an Amplify update.

**Still to do:** our own limit on login tries, before real teams use it.

**Cost:** $0.

## 2026-12-31: Stage 2, review changes

**What we did:** used the `aws-amplify` skill to add a weekly work limit to each team (48 hours to start with) in a new migration, and to generate TypeScript types from the database. The login code now gives up on a request after 10 seconds and is grouped into helpers and main functions. Nothing was deployed.

**How we checked it:** all 45 logic, 23 backend and 22 browser tests pass on the local backend.

**What went wrong and how we fixed it:** removing the `io()` call looked safe, because the code already reads cookies. A side-by-side test showed Next.js then logs errors when it prepares pages early, so we kept it.

**Cost:** $0.

## 2026-12-31: Stage 2, step 3: team setup

**What we did:** used the `aws-amplify` skill to add the database access rules and an invites table. Managers can now create a team, add skills and staff, set work limits, and invite or remove other managers. We added `zod` to check input. Staff can have a phone number and an email, both optional. Nothing was deployed.

**Decision:** pages read team data with the manager's own login, so the database itself keeps teams apart. Saving still uses the server's login, with the team checked in code.

**How we checked it:** 9 new tests on the local backend cover not logged in, wrong team and bad input for each action, used and expired invites, and two managers removing each other at once. Browser tests set up a team and join it from an invite, on desktop and phone sizes.

**What went wrong and how we fixed it:**

- We first planned to have the server switch to a limited database role. Amplify's database login can't switch roles or create one, so reading goes through the data API instead.
- The test for two managers removing each other was really running as one person. It now runs as two.

**Cost:** $0.

## 2026-12-31: Dashboard redesign

**What we did:** the first team page was one long stack of forms and looked unfinished. We rebuilt it with shadcn/ui: a sidebar, an overview, a searchable staff table, side panels for editing, and separate pages for skills, managers and settings. The overview points out skills that only one person has. The `aws-amplify` skill was not used, because this is design work. Nothing was deployed.

The first version still looked plain, so we did a second pass after looking at real scheduling and shop apps on Mobbin. It has a lighter sidebar, softer cards, a "Who can do what" grid that marks skills with no backup, and a "Needs attention" list.

**What went wrong and how we fixed it:**

- Most login tests failed while the app was open, because the local backend trusts one address at a time. Tests now run next to the open app, at the address the backend trusts.
- Two of the library's files broke our lint rules, so we rewrote those parts.
- On a phone, pop-up messages covered the menu button for a few seconds. A slow test led us to it. They now appear at the bottom.

**Cost:** $0.

## 2026-12-31: Dashboard stress test

**What we did:** loaded a team with 40 skills and 150 people, where one person had every skill, one skill belonged to everyone, and some names were as long as the app allows. The `aws-amplify` skill was not used. Nothing was deployed.

**What went wrong and how we fixed it:**

- The whole Overview page scrolled sideways. Now only the skills grid scrolls, and its skill names, people and totals stay in view.
- One long name pushed columns off the staff table, so the columns now have fixed widths.
- Long lists of skills, people and warnings are cut short, with a button that opens the full list in a pop-up.
- In the edit panel, phone and email sat below every skill, and long skill names ran off the side. Skills now come last and wrap.
- A browser test now repeats all this at six screen widths, from small phones to desktop.

**Cost:** $0.

## 2026-12-31: One look for the whole site

**What we did:** the home page and the dashboard looked like two different apps. On a new branch, `ui-revamp`, we redesigned every page with one set of colours, buttons and boxes, following the style of Mobbin's home page with our own words and pictures. The dashboard's sidebar is now a top bar. The one font is Schibsted Grotesk, which was made for a news group and keeps I, l and 1 easy to tell apart. The home page also shows well-known companies with shift workers, as examples. The `aws-amplify` skill was not used, because this is design work. Nothing was deployed.

Then we added movement. The two big statements on the home page darken word by word as you scroll. Each small picture acts out its step or rule when it comes into view. The rota at the top waits for you to press "Sam's out". The giant name in the footer springs up when you reach it. This is CSS and one small component, with no new packages. Nothing repeats by itself or runs for longer than five seconds, and anyone who has asked their device for less motion sees the finished pictures, standing still.

**How we checked it:** all 45 logic, 32 backend and 38 browser tests pass, including new ones for the movement. We also ran an accessibility checker, axe-core, on 32 pages and pop-ups at desktop and phone sizes.

**What went wrong and how we fixed it:**

- Moving between dashboard pages showed nothing until the data arrived. One loading screen for the whole dashboard wasn't enough for Next.js, so each page now has its own.
- The checker found grey text on yellow that was too faint, and a button whose spoken name left out words shown on it. Both are fixed. What it still lists is harmless, such as shifts in the demo that are switched off.

**Still to do:** the spec says the competition video can't show other companies' logos without permission. Take them off the home page before recording.

**Cost:** $0.

## 2026-12-31: Stage 2, step 4: weekly rota, opening hours and time away

**What we did:** used the `aws-amplify` skill to add an `opening_hours` table, the access rules that let managers read their own team's rota, and fresh database types. Managers can now plan a week on a chart, add a shift to several days at once, and copy last week. They can set opening hours and record when someone is away, without saying why. A "Needs attention" list shows open hours with nobody working, empty places and broken rules. Nothing was deployed and no packages were added.

**Decisions:**

- Broken rules warn but still save, because managers sometimes have a good reason. Double booking is always refused.
- "Covered" means at least one person is working. An empty place doesn't count.
- The rota uses the same rule code as the demo's solver, so the two can't disagree.

**How we checked it:** all 65 logic, 47 backend and 40 browser tests pass. New ones cover the week the clocks change, shifts and closing times after midnight, two managers saving at once, another team's rota and bad input. The skill's database check found no errors. We also filled a week for a team of 150 people and ran the axe-core accessibility checker.

**What went wrong and how we fixed it:**

- A date that doesn't exist crashed the check instead of being refused. A new test found it.
- The data API returns at most 1,000 rows for each list, without saying it left any out. A week is now limited to 1,000 shifts.
- One gap repeated on six days filled the list. It is now one line, and tapping it adds a shift to all those days.
- One-hour shifts on a 24-hour chart were too thin to read. The chart now widens to fit the shortest shift, and scrolls sideways when it needs to.

**Cost:** $0.

## 2026-12-31: Drag and drop rota

**What we did:** making a rota meant filling in a form for every shift, which was slow. We looked at how other rota apps do it, and at design advice about dragging. Then we rebuilt the rota page on a new branch, `drag-and-drop-rota`:

- A Team list beside the week shows everyone's skills, days away and hours so far. Drag a name onto a shift, or onto an empty time to make a new one.
- Nothing needs dragging. Pick a name, then press each shift they should be on. This works with a mouse, a finger or the keyboard.
- Shifts can be drawn on an empty time, moved, stretched from either end and copied. A whole day can be copied to other days.
- While a name is held, shifts that clash with their others turn grey, and a tag says which rules letting go would break.
- Changes save by themselves and can be undone.

The `aws-amplify` skill was not used, because the database and login didn't change. Nothing was deployed and no packages were added.

**Sources:** help pages from [Connecteam](https://help.connecteam.com/en/articles/6569813-schedule-tricks-and-quick-actions), [UniFocus](https://help.unifocus.com/help/Content/Adding-shifts-Timeline-Scheduling.htm), [When I Work](https://help.wheniwork.com/articles/reassigning-shifts-computer) and [Planday](https://help.planday.com/en/articles/30398-move-copy-delete-or-approve-shifts). Design advice from [Nielsen Norman Group](https://www.nngroup.com/articles/drag-drop/), [Atlassian](https://atlassian.design/components/pragmatic-drag-and-drop/design-guidelines), [Cloudscape](https://cloudscape.design/patterns/general/drag-and-drop/) and the [web accessibility guidelines](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements).

**Decisions:**

- A finger only picks up names, never shifts, so the page still scrolls.
- Each change says what the shift was like before. If another manager changed it first, nothing is saved and the page shows what they did.
- Removing a shift no longer asks "are you sure?", because Undo puts it back.

**How we checked it:** all 89 logic, 49 backend and 47 browser tests pass. New ones make a rota with a mouse, a finger and the keyboard, and have two managers change the same shift. We also ran the axe-core accessibility checker, and dragged names around a week with 150 people and about 700 shifts. It stayed at 60 frames a second.

**What went wrong and how we fixed it:**

- Drawing a new shift crashed the page. The code compared "nobody" with "nobody" and decided they were the same person.
- Text hidden for screen readers made the page three times too wide on a phone, because it escaped from the scrolling team list.
- On a short phone screen, the week opened hidden behind the team list, and holding a name over another day scrolled that day's button away. The buttons at the top now fit on one row, and the page stays still over a day's button.
- The page used a browser feature that iPhones before iOS 17.4 don't have, so it would have crashed there. We replaced it.

**Cost:** $0.

## 2026-12-31: Day timeline on phones

**What we did:** on a phone, the rota was a list, so changing a shift's times meant opening a form. On a new branch, `phone-day-timeline`, narrow screens now show one day like a calendar, with the hours running down the page:

- A longer shift is a taller block, shifts at the same time sit side by side, and times when nobody is working are striped.
- Tap a shift to get a handle at each end, then drag one to change the times. The new times and any warning show while dragging.
- Hold a shift for a moment to pick it up and move it. Holding it over another day's button shows that day.
- Tap an empty time to add a shift. Its handles are ready straight away.
- The day buttons stay at the top of the screen, because a day is longer than a phone.

The `aws-amplify` skill was not used, because the database and login didn't change. Nothing was deployed and no packages were added.

**Decisions:**

- A swipe always scrolls, even when it starts on a shift. That's why a shift has to be tapped or held first.
- The first tap on a shift selects it, and the second opens it. A mouse or the keyboard still opens it straight away.
- A finger can't remove a shift by dropping it on the team list, because on a phone the list is right below the day.
- A tablet on its side keeps the week view, with the same handles.

**How we checked it:** all 90 logic, 49 backend and 51 browser tests pass. New ones resize, move and open a shift with a finger, try to put someone in two places, and use a narrow window with a mouse. We also ran the axe-core accessibility checker, and looked at a day with 100 people on it. We used a simulated finger in Chrome, not a real phone yet.

**What went wrong and how we fixed it:**

- An empty time took up half the width beside a shift, so it looked like somebody. Now the stripes are behind the shifts.
- An end stopped 15 minutes short of the bottom of the day, because the handle is a little past the end of the shift. The page now allows for that.
- A tap within a twentieth of a second of a drag was ignored. Now a new press always counts.
- With many shifts at once, the word "Nobody" was off the side of the screen. It now stays in view.

**Cost:** $0.

## 2026-12-31: Stage 2, step 5: finding cover on the saved rota

**What we did:** "Someone's out" now works on a team's own rota, not only in the demo. On a new branch, `repairs`:

- Pick who is out, for one shift, the day or the rest of the week. It never asks why.
- The page shows what would fix it, who to call and why them, or why nobody can. Each answer is saved straight away, so another manager can carry on.
- Once everyone has said yes, one button changes the rota. The Overview keeps a history of what happened and how long it took.
- The demo and the saved rota share the same panel, wording and rules.

We used the `aws-amplify` skill for the database: each team has one repair at a time, each shift has one yes, managers can read only their own team's repairs, and a view counts who has covered lately. Nothing was deployed and no packages were added.

**Decisions:**

- The server checks everything again before it changes the rota: the login, the team, every yes and every rule. That check is separate from the code that finds a repair, so a mistake in one can't hide in the other. It saves the whole repair or none of it.
- If the rota changed in the meantime, the repair is refused and the page works out a new one.
- People who haven't said it's OK to ask are only suggested when nobody else can cover, with a note saying so.
- There is no undo once the rota has changed, because people have been told. It can still be changed by hand.
- Finding cover uses Server Actions, like the rest of the app, instead of the API routes we first planned.

**How we checked it:** all 127 logic, 75 backend and 55 browser tests pass. New ones cover each answer, two managers finishing at the same moment, a failure halfway, a rota that changed, another team's repair, bad input and no login. We also tried it with the team of 150 people, on desktop and phone sizes.

**What went wrong and how we fixed it:**

- With someone off all week, the solver spent its time looking for swaps and left shifts empty that people could simply take. It now tries that first. In the team of 150, one person's week off went from 7 empty shifts to none, in well under a second.
- In the demo, picking the last of the other ways to fix it and then pressing "Said yes" left the panel blank. A test now covers it.
- A whole week of cover read like a long list of nearly the same sentence. The same cover on several days is now one sentence.
- Three browser tests failed, but only when all of them ran together, with "browser has been closed". The Mac's own log had the answer: macOS closes a hidden Chrome after 30 seconds if Chrome isn't allowed to run in the background, and the tests had just become longer than that. The app was fine. We now run them in three shorter parts, as described in `docs/deploying.md`.

**Cost:** $0.

## 2026-12-31: Finding someone for empty shifts

**What we did:** a place on the rota that was never filled now has a "Find cover" button. It works just like when someone is out: who to call, why them, and the rota changes once they have said yes. "Stop looking" leaves it empty. We used the `aws-amplify` skill to add a table, `wanted_shifts`, that remembers which empty shifts need someone. Nothing was deployed and no packages were added.

**Decision:** this wasn't in the spec, so it's something to try. The table and the feature are separate commits. To take the feature out, revert its commit and leave the table: a database change that has been used can't be removed from the folder, and an unused table does no harm.

**How we checked it:** all 133 logic, 80 backend and 57 browser tests pass. New ones compare the solver with one that tries everything, on 250 random rotas with empty shifts. Others fill the shift by hand halfway through, remove it, and try it from another team.

**What went wrong and how we fixed it:**

- After filling one empty shift, the page said every shift was covered, even when others were still empty. It now only talks about what was asked for.
- Pressing "Find cover" on a shift further down left the answer out of sight at the top of the page. The page now goes there.

**Cost:** $0.

## 2027-01-01: Red shifts, and coming in after all

**What we did:** a shift now turns red when someone is out for it, and stays red until someone agrees to cover it. Pressing it lets the manager say the person can come in after all. Nothing was deployed and no packages were added.

**What went wrong and how we fixed it:**

- After leaving a shift open and then saying the person could come in after all, the shift still said "Nobody yet". The app forgot they were out but never put them back. It now puts them back on any of their shifts that nobody has taken, unless they are already working then.
- Adding them again by hand made a second place next to the empty one. Ticking a name now fills the empty place first.

**Worth knowing:** this builds on the "Find cover" button for empty shifts, so taking that feature out now needs a few edits by hand as well as reverting its commit.

**How we checked it:** all 135 logic, 82 backend and 57 browser tests pass, including new ones for both problems. We also looked at it on desktop and phone sizes.

**Cost:** $0.

## 2027-01-01: Shifts that need several skills

**What we did:** a shift can now need more than one skill, like keys to open up and till to serve. The people on it need them between them, so nobody has to have them all. We used the `aws-amplify` skill to add a table, `shift_extra_skills`, for the extra ones. Shifts that were already saved didn't change. Nothing was deployed and no packages were added.

- The side panel has a button for each skill instead of a list that only allowed one. It shows what each person brings, and says if nobody picked has one of the skills.
- The rota warns when nobody on a shift has one of its skills.
- When someone is out, only the skills that would be missing are needed from whoever covers.
- The next new shift starts with the same skills as the last one.

**Decision:** the search for cover looks at one place at a time, so each skill is made one place's job before it starts. The search itself didn't change.

**What went wrong and how we fixed it:** we first took it to mean that everyone on the shift needs every skill, and the first migration says so in a comment. A migration that has run can't be edited, so a second one adds the right note to the table.

The browser tests also caught a crash when opening "Add shifts" before anyone was picked, which is fixed.

**How we checked it:** all 224 logic and backend tests and 59 browser tests pass. New ones compare the solver with one that tries everything, on 250 random rotas with several skills. Others cover saving, copying a week, another team's skills, bad input, and who can cover.

**Cost:** $0.

## 2027-01-01: Asking before a gap moves, and filling empty places

**What we did:** we fixed three problems found by using the rota. Nothing was deployed, and there are no new packages or database changes.

- **A repair could take someone off their own shift and leave it empty.** One of the "other ways to fix it" covered Friday by taking that person off Sunday, because they had no hours left for both. The page only said that one shift would stay open. Now the choice names the shift it leaves empty, the steps and the call list say so, and a pop-up asks before the rota changes.
- **Covered missed a repair that would have filled everything.** Anyone who was out was left out of the whole search, even for other days. The person out on Friday could have worked Sunday. Now they can be asked about other times, but only when nobody else can do it.
- **Putting someone on at a time that was already short made a second shift.** The empty one stayed, and so did its warning. Now they fill the empty place, whether they're dragged, tapped, drawn or added in the form.

**What went wrong and how we fixed it:**

- The reason shown next to a name counted hours from the shift they would give up. It doesn't any more.
- Dropping someone on a shift they were already on did nothing if it also had an empty place. A browser test caught it, and it says they're already working again.

**How we checked it:** the solver still matches one that tries everything, on all the random rotas. All 229 logic and backend tests and 61 browser tests pass, including new ones for each problem.

**Cost:** $0.

## 2027-01-01: Swapping shifts

**What we did:** when someone is out, the manager can now have them swap shifts with whoever covers for them. If Ana can't work on Monday, Ben takes Monday and Ana takes Ben's Sunday, so nobody works an extra shift. It's in the demo too. We used the `aws-amplify` skill to add a column that remembers which shift someone gives up in return. Nothing was deployed and no packages were added.

- "Swap shifts with someone" lists who could swap, and which shift they would trade. It only offers swaps that break no rules and leave no extra gaps.
- Both people are on the call list, and nothing changes until both have said yes.

**Decisions:**

- A yes to a swap is for both halves. A plain yes to covering isn't enough, because someone could end up working both shifts. If they only said yes to covering, they're asked again.
- People who haven't said it's OK to ask are in the list too, after those who have, with a note. Here the manager is choosing the person, so it's up to them.

**What went wrong and how we fixed it:**

- After picking a swap there was no way back to the best repair. The list now has a "No swap" choice.
- Reloading the page forgot which repair the manager had picked. The browser tab now remembers it.
- If someone could come in after all once a repair was finished, that could wipe a yes in the next one. We found it by reading the code again, and wrote a test that failed before fixing it.

**How we checked it:** the swaps match what we get by trying every pair of shifts on 400 random rotas, and the solver still matches one that tries everything when a swap has been agreed. All 257 logic and backend tests and 63 browser tests pass, including new ones for each problem. We also tried it on a copy of our own test rota.

**Cost:** $0.

## 2027-01-01: Just asking one person

**What we did:** sometimes the best repair asks three people to move their shifts, when it would be easier to ask one. The panel now offers that too: "Just ask Ben". They keep their own shifts, and it says what it would go past, such as 2 hours over their week, or that it runs straight on from another shift. It's in the demo too. We used the `aws-amplify` skill to add a column that remembers when a yes goes past someone's limits. Nothing was deployed and no packages were added.

**Decisions:**

- Only rest and weekly hours can be passed, and only if the manager picks it. Skills, double booking and time away still can't. The best repair within every limit is still picked at first.
- It's only offered when the best repair would move someone's own shift or leave a gap. Otherwise there's nothing to choose.
- The yes has to say that it goes past a limit. Otherwise the app would see a broken rule straight afterwards, and refuse its own repair.

**What went wrong and how we fixed it:** tests caught both of these before they reached a screen.

- Two repairs that ask the same person but leave different gaps counted as the same, so the best choice was missing.
- If a shift was added by hand that clashed with what someone had agreed to, the search took that person off it without saying so. It now says the promises can't all be kept.

**How we checked it:** the solver matches one that tries everything on 300 random rotas where someone has agreed to go past a limit. All 267 logic and backend tests and 65 browser tests pass. We also tried it on a copy of our own test rota, where a repair that needed several people now only needs one.

**Cost:** $0.

## 2027-01-01: A way back to the suggestions

**What we did:** once the suggestions were closed, there was no way to get back to them. Now there's a "Find cover" button next to the warning above the rota, in the list of all warnings, and on the red shift itself. Nothing was deployed, and there are no new packages or database changes.

- If someone is still down for a shift they're out for, it opens the suggestions for that shift.
- If there's no shift at that time at all, it asks which skills are needed, adds an empty shift, and then shows who could do it.

**What went wrong and how we fixed it:**

- The page only offered suggestions while a repair was open. Someone could still be marked as out after their repair was finished, so putting them back on the rota gave a red shift with no way to fix it.
- Finding cover again marks them as out a second time. "Can come in after all" in the suggestions would only have cleared the newer one, and the shift would have stayed red. It now clears both.
- With one more test, the third part of the browser tests went past the 30 seconds that macOS gives a hidden Chrome. They now run in four parts.

**How we checked it:** all 269 logic and backend tests and 67 browser tests pass, including new ones for both problems on a wide screen and a phone.

**Cost:** $0.

## 2027-01-01: Private links for staff

**What we did:** each person on the team can now have a private link that opens their own shifts on their phone, with no account. The manager makes it on the Staff page, then copies or shares it. In Settings, the manager chooses how many weeks staff can see. We used the `aws-amplify` skill to add two columns: when each link was made, and how many weeks to show. Nothing was deployed and no packages were added.

**Decisions:**

- **Staff can only look.** The plan was to let them say when they're up for extra shifts. We took that out: they tell their manager, who puts them on the rota.
- **They see changes straight away,** even if the manager is still working on that week. The page says it can still change.
- **The secret part of the link comes after a `#`.** We were going to use `/me/secret`, until we read in the skill's notes that Amplify's access log keeps the address of each page. Browsers never send what comes after a `#`, so it can't end up in a log.

**What went wrong and how we fixed it:**

- While developing, Next.js prints what each server action was given, which would include links, names and phone numbers. We switched that off.
- The browser tests went past the 30 seconds that macOS gives a hidden Chrome again, so they now run in six parts.
- A test for dragging failed about one time in six. It reloaded the page while the last change was still saving, because it had seen the answer to the change before. The app was fine: it shows "Saving…", and the browser asks before you leave. The test now waits for that.

**Still to do:** invites for managers have their secret in the address, so they have the same problem. They should change before the site goes live.

**How we checked it:** new tests cover a wrong, replaced or turned-off link, someone who has left, another team, bad input, and that nothing about anyone else is sent. A browser test opens the link in a separate browser, changes the rota, and checks that the page keeps up. It also checks that the secret is never in an address sent to the server. All 276 logic and backend tests and 71 browser tests pass.

**Cost:** $0.

## 2027-01-01: Safer manager invites, and the preview brought up to date

**What we did:** an invite for a manager now has its secret after a `#`, like a staff link, so it can't end up in Amplify's access log. Then we used the `aws-amplify` skill to deploy everything so far to the preview site. It added staff links there, with their database change. Production still hasn't been deployed.

The preview has been online since 31 December, with its own database and logins. Earlier notes here that say "Nothing was deployed" are about that step only.

**What changed for managers:** they invite people the same way, and an invite still works once, for 7 days. Invites made before this no longer open, so any that weren't used need making again.

**What went wrong and how we fixed it:** nothing failed. One thing to watch for: Next.js keeps a page for a while after someone leaves it, so going back to an invite after logging in could still have shown "Sign up" for a moment. The page now forgets what it knew when they leave.

**How we checked it:** a new test opens invites with no login, with an account, from another team, and with bad or cancelled links. The browser test follows an invite through signing up to joining, and checks that the secret is never in an address sent to the server. All 277 logic and backend tests and 71 browser tests pass. On the live preview, all 12 database changes are applied, every public page opens, and made-up links are turned away. Nobody has joined a team with a real invite there yet.

**Cost:** $0, inside the free plan. The build took 17 seconds.

## 2027-01-01: A limit on login tries

**What we did:** an internet address that keeps getting passwords wrong, or keeps asking for emails, now has to wait. We used the `aws-amplify` skill to compare Amplify's options, add one table to count tries in, and deploy it all to the preview site. There are no new packages or services, and production still hasn't been deployed.

- Five wrong passwords for one email: that address waits 15 minutes, for that email only.
- Thirty wrong passwords for any emails: that address waits 15 minutes, then an hour, then a day.
- Twenty sign-ups, confirmation emails or password resets in a day: that address waits a day.

**Decisions:**

- **Amplify's database does the counting.** Its own login limit sees our server as one visitor, and its firewall only takes custom rules on a paid plan.
- **Nothing counts against the account itself.** The first plan also limited one email from anywhere, which would have let a stranger lock a manager out.
- **No permanent bans,** because everyone on the same Wi-Fi usually shares an address. The wait gets longer instead.

**What went wrong and how we fixed it:**

- The usual way to read a visitor's address, `x-forwarded-for`, can be faked. We put a temporary page on the preview to see what arrives, and a made-up address came first in the list. Amplify also sends `cloudfront-viewer-address`, which stayed right, so we use that. The temporary page is gone.
- An older browser test failed about one time in ten. It changed the opening hours before the page had finished loading, and that change is lost. The test now waits. **Still to do:** the same can happen to someone on a slow connection: the page shows the new time but saves the old one.

**How we checked it:** 11 new backend tests cover each limit, many tries at the same moment, faked addresses, and our own faults not counting. All 288 logic and backend tests and 73 browser tests pass. On the live preview, the sixth wrong password was refused even with a different faked address each time, and logging in still works after the site has been quiet for over five minutes.

**Cost:** $0, inside the free plan.

## 2027-01-01: No photo import

**What we decided:** we cancelled stage 3, which would have turned a photo of a paper rota into a saved one. Amazon Bedrock would have read the photo, and it's billed separately from Amplify's free plan. Nothing had been built yet, so no code changed. The time goes to testing with real people instead.

**Cost:** $0.

## 2027-01-01: Opening hours on a slow connection

**What went wrong:** on a slow connection, the opening hours form could be changed before its code had arrived. The page showed the new time, but saved the old one and said it had worked.

**How we fixed it:** the form is switched off until React is running in the browser, usually a fraction of a second. It fades if that takes longer than half a second, so nobody taps it and wonders why nothing happens. Only this form had the problem: the team settings form reads what's on the screen when it's saved, and the others open in pop-ups, which need the code anyway.

**How we checked it:** a new browser test delays the page's code and changes a time as early as it can. It also checks the fade. It failed before the fix and passes now. An older test that failed about one time in ten because of this no longer needs to work around it.

**Cost:** $0.

## 2027-01-01: Codes instead of links in emails

**What went wrong:** an expired or used link in one of our emails opened Amplify's own "Sign-in failed" page. We had left it, because we thought only our own email server could change that.

**How we fixed it:** we used the `aws-amplify` skill to look again. Amplify has no setting for that page, but it can email a code instead of a link. So signing up and setting a new password now send an 8-digit code, which people type into our own page. A code works once, for 15 minutes. A wrong or old one gets a plain message, and a button to send another. Nothing is deployed yet, and there are no new packages.

**Decisions:**

- **Our server checks that an email is confirmed.** Amplify's own check only works with links: with it on, the links come back. Anyone who hasn't typed their code is logged straight out again, and has no team, so the database shows them nothing.
- **Whoever owns the email gets the account.** If someone signs up with an email that isn't theirs, the owner can take it over by setting a new password.

**How we checked it:** new backend tests follow the real emails in the local inbox. They cover codes that are wrong, old, used or for someone else, and that no email has a link in it. Browser tests sign up, confirm later and set a new password, on desktop and phone sizes.

**Still to do:** check it on the preview after the next deploy, with a real email address.

**Cost:** $0.

## 2027-01-01: Weak spots on the saved rota

**What we did:** the demo could find weak spots, but the real rota couldn't. Now each week has a "Find weak spots" button. It tries each person being out on each day they still have to work, and marks every name with what would happen. It lists the gaps, and the training that would clear the most of them. It only tests: nothing is sent or saved, and the rota never changes. This step didn't need the `aws-amplify` skill, and there are no new packages.

**What's different from the demo:**

- Shifts that have started aren't tested, and places that are empty already aren't blamed on anyone.
- Several people can share a shift, so a gap is listed once, with everyone it's about.
- Training names the skill first, then everyone who could learn it.

**What went wrong and how we fixed it:**

- With 150 people there are over 700 tests, and searching for each one was slow. In most of them one person can simply take the shift, so it checks for that first, which takes under a millisecond.
- Working out the training froze the page for about a second for a team that size. It did the same work again for every person. Now it does it once, which takes about a tenth of a second at most.
- We also tried a change to the solver to speed up the hard tests. It gave the same answers on 35,000 random rotas but saved no time, so we took it out.
- An older browser test failed when the computer was very busy. It reloaded the page while the last change was still saving. The app was fine, and the test now waits.

**How we checked it:** the quick check gives the same answer as the full search on 500 random rotas, and the training matches a full re-test for 150 random teams. A browser test finds a weak spot on a saved rota, opens it, and checks that nothing was sent and an earlier change can still be undone. All 307 logic and backend tests and 83 browser tests pass.

**Cost:** $0.

## 2027-01-02: The week always fits the screen

**What went wrong:** one 1-hour shift made the whole rota scroll sideways. Every hour was made wide enough for the shortest shift to show its skill, times and a name.

**How we fixed it:** on a wide screen, the week now always fits. A short shift grows taller instead, with its words on more lines. Only a very short one cuts them off, and hovering over it or opening it shows the rest. The pages a manager uses are also wider, so there's less empty space at the sides, and the bars are taller with bigger text. Phones work as before. No Amplify change was needed.

**Cost:** $0.

## 2027-01-02: The demo is the whole app

**What we did:** the demo used to be one page of its own, so it showed less of the real app every week. Now `/demo` is the app itself with a made-up cafe: the overview, the rota, finding cover, weak spots, staff, skills, managers, settings and what staff see. Visitors can change anything, and it's still there after a refresh. There's a button to reset it, and a short tip on each page. This step didn't need the `aws-amplify` skill, and there are no new packages.

**Decisions:**

- **The same pages, not copies.** In the app, a page sends its changes to our server. In the demo, the same page changes a cafe kept in the visitor's browser. So the demo can't fall behind.
- **Nothing a visitor changes reaches our server,** so the demo uses none of the free plan's database hours. It even works with the network off.
- **It starts at 6am on the Monday of the current week,** so it never looks out of date.
- **What only the old demo had is gone:** "Cause chaos", staff offering extra shifts, and one undo button for everything.

**What went wrong and how we fixed it:**

- The demo has to say and do exactly what our server does, but the server does much of it in SQL. So a test makes the same random changes to both, and compares everything they say and show. We put mistakes in on purpose, and the first version of the test missed the rare ones. Now it keeps picking on the same few shifts and people, and catches them all.
- That test found a mistake in the real app. Marking someone out for the day, on a shift that was already over, gave a message about the clocks changing. It now says the shift has already started.
- On a phone, the row of days was drawn over the team list, in the real app too. It now goes underneath.
- The site passed its build, but the development version warned that a link to the demo could seem to do nothing on a slow connection. Now something shows straight away.
- The browser tests wouldn't start while the app was open, because both wanted the same port. Now the tests have their own.

**How we checked it:** 30 random runs, each with at least 77 changes, gave the same answers in the demo and the real app. New browser tests go through every page and a whole repair with the network off, then a refresh, a staff link, a second tab and a reset. All 312 logic and backend tests and 83 browser tests pass.

**Cost:** $0.
