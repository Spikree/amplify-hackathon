# Running and deploying Covered

## On your own computer

You need Docker running, Node, and the AWS CLI.

```bash
npm install
aws amplifygen3 local run
```

That starts a database, logins and a fake inbox in Docker, applies anything new in `migrations/`, then starts the site. Open the address it prints. No AWS account is used, and it costs nothing.

- **Use this instead of `npm run dev`.** With `npm run dev` the pages open, but logging in can't work, because the site isn't told where the backend is. Only one of the two can run at a time.
- **Emails** never leave your computer. Read them at http://localhost:8025.
- **Look at the data** at http://localhost:54323.
- **Stop it** with `aws amplifygen3 local stop`, which keeps your data. `local reset` and `local destroy` wipe it.

### Tests

```bash
npm test                 # rules and solver, needs nothing else
npm run test:backend     # database and login, needs the local backend
npm run build && npx playwright test
```

The tests run their own copy of the site next to yours, so you can leave the app open. Without a backend, the browser tests for logins and teams are skipped.

**If browser tests stop with "browser has been closed" on a Mac:** macOS closes a hidden Chrome after 30 seconds if Chrome isn't allowed to run in the background. Either switch Google Chrome on in System Settings, under General, Login Items & Extensions, Background App Activity, or run the tests in six shorter parts: `npx playwright test --shard=1/6`, then `2/6`, up to `6/6`.

## To preview

Preview is a real website on the internet, with its own database.

**1. Check first**

```bash
npm run lint && npm test && npm run test:backend && npm run build
npm audit
git status
```

`deploy` uploads the folder as it is, including changes you haven't committed, so `git status` should be clean.

`npm audit` lists three high warnings that are really one: a phone number login problem in `better-auth` ([advisory](https://github.com/advisories/GHSA-q747-mqgr-4gh7)). Covered doesn't use phone login. Amplify's own library asks for the old version, so the fix has to come from an Amplify update. Anything else in that list needs looking at.

**2. Deploy**

```bash
aws amplifygen3 deploy
```

- **The first deploy after adding `backend` to `amplify.jsonc` creates a real database and login service in AWS.** It can sit at `Queued` for up to an hour while that happens.
- It applies `migrations/` before it builds the site. If the build then fails, the database has still changed.
- Warnings called `no_api_grant` are expected. They list tables the data API can't read, which is what we want until a page needs one.

**3. Check it worked**

```bash
aws amplifygen3 app get --app amplify-hackathon
aws amplifygen3 migration list --env preview
aws amplifygen3 backend info -e preview
```

- The backend's status should be `READY`, and every migration should be applied.
- The last command prints the backend's address. Adding `/health` to it should answer 200.
- On the site, sign up with a real email address, confirm it, log in, log out and reset the password. Made-up addresses, such as ones at `example.com`, are never sent anything.

## To production

Production needs its own clear yes from the owner, after preview has been checked.

```bash
aws amplifygen3 deploy -e production
```

- It starts with an empty database and no accounts. Nothing is copied from preview.
- Rolling the site back doesn't roll the database back. Fix a bad migration with a new one.
- The free plan has no restore to an earlier time. Before a risky migration, take a copy with `aws amplifygen3 db dump --env production --output-file <file>`. It holds real people's details, so keep it outside this folder and delete it afterwards.

## Changing the database

1. `aws amplifygen3 local migration create --description "what it does"`
2. Write the SQL, then `aws amplifygen3 local migration apply`.
3. Update the TypeScript types: `aws amplifygen3 local gen-types --output-file src/server/database.types.ts`. Never edit that file by hand.
4. Run `npm run test:backend`, then deploy to preview.

Never edit a migration that has been applied anywhere. Write another one.

## Free plan limits

| Limit | What happens |
|---|---|
| 5 vCPU-hours a month, shared by builds and the server | The server and new builds stop until next month |
| 100 database hours a month | The backend pauses until the 1st of next month |
| 5 minutes without visitors | The database sleeps, and the next visit takes a few seconds longer |
| 7 days without use | The backend pauses until you run `aws amplifygen3 backend resume` |
| 1 confirm or reset email a minute per address | Extra ones are skipped without an error |
| 100 login emails a day | No more until the next day |

Open the site at least once a week while the competition is being judged. `app get` shows how many database hours have been used.

## Known gaps

- An expired or used email link opens Amplify's own "Sign-in failed" page, not one of ours. It tells people to ask for a new link. Changing that needs our own email server.
- Someone using many internet addresses can still guess passwords slowly, or use up the 100 login emails a day. Stopping that needs Amplify's paid firewall.

## If git is ever connected

Today only the command line deploys. If the repo is connected to Amplify later, keep deploys from forks' pull requests off, because the repo is public.
