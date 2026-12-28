# LendLoop

> Borrow what you need. Lend what you don’t.

A neighborhood tool-lending board. Neighbors list tools, ask to borrow them for a few days, and get emails and overdue reminders sent by n8n.

Built with Next.js (App Router), Clerk, Convex, n8n and TypeScript. I worked with Claude to build this.

## Run it locally

You need Node 22+, Docker, and a free [Clerk](https://clerk.com) account. Convex and n8n run on your machine. Emails are caught by a local inbox, so nothing is really sent.

**1. Install and start Convex**

```bash
npm install
npx convex dev
```

Choose to run locally without an account. The first run stops and asks for `CLERK_JWT_ISSUER_DOMAIN`, which is the next step. n8n can only reach Convex, and Convex can only reach n8n, when both run on your machine or both are online.

**2. Connect Clerk**

1. Create a Clerk application and activate its [Convex integration](https://dashboard.clerk.com/apps/setup/convex). Copy the Frontend API URL it shows.
2. In Clerk, open **Sessions → Customize session token** and add the claims below, next to what the integration put there. Emails need them.

   ```json
   {
     "email": "{{user.primary_email_address}}",
     "email_verified": "{{user.email_verified}}",
     "given_name": "{{user.first_name}}"
   }
   ```

3. Copy the names from `.env.example` into `.env.local`, which Convex already created, and fill in the two Clerk keys.
4. Tell Convex who issues the tokens:

   ```bash
   npx convex env set CLERK_JWT_ISSUER_DOMAIN https://your-app.clerk.accounts.dev
   ```

**3. Start n8n**

```bash
cp n8n/.env.example n8n/.env     # fill in three values from `openssl rand -hex 32`
npx convex env set CONVEX_TO_N8N_SECRET <same value as in n8n/.env>
npx convex env set N8N_TO_CONVEX_SECRET <same value as in n8n/.env>
npx convex env set N8N_WEBHOOK_URL http://127.0.0.1:5678/webhook/lendloop-events
docker compose -f n8n/docker-compose.yml up -d
```

A one-off setup container loads the credentials and publishes the workflows. There is nothing to click in n8n.

**4. Start the app** (keep `npx convex dev` running in another terminal)

```bash
npm run dev
```

| What | Where |
| --- | --- |
| App | http://localhost:3000 |
| Emails | http://localhost:8025 |
| n8n editor (asks you to create a local owner account) | http://localhost:5678 |

### Try it

1. Sign in as two different people, for example in two browsers. List a tool as one and request it as the other.
2. Approve the request. Both emails appear in the inbox, and the loan shows "Approval email sent just now".
3. Make that loan overdue with `npx convex run demo:makeOverdue`. Open **LendLoop overdue reminders** in n8n and run it. Run it twice: the second run sends nothing.
4. Make someone an admin with `npx convex run users:setRole '{"email":"you@example.com","role":"admin"}'`.

### Checks

```bash
npm test
npm run typecheck
npm run build
```

## Environment variables

| Variable | Where it lives | What it is for |
| --- | --- | --- |
| `NEXT_PUBLIC_CONVEX_URL` | `.env.local` | Written by `npx convex dev` |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | `.env.local` | Clerk, public by design |
| `CLERK_SECRET_KEY` | `.env.local` | Clerk, server only |
| `NEXT_PUBLIC_CLERK_SIGN_IN_FALLBACK_REDIRECT_URL`, `..._SIGN_UP_...` | `.env.local` | Page to open after sign-in |
| `CLERK_JWT_ISSUER_DOMAIN` | Convex | The only token issuer Convex trusts |
| `N8N_WEBHOOK_URL` | Convex | Where events are sent |
| `CONVEX_TO_N8N_SECRET` | Convex and n8n | Signs events to n8n |
| `N8N_TO_CONVEX_SECRET` | Convex and n8n | Signs requests to Convex |
| `N8N_ENCRYPTION_KEY` | n8n | Encrypts n8n's stored credentials |

## Architecture

```mermaid
flowchart LR
  Browser -- "Clerk token" --> Convex
  Convex -- "signed event" --> Notify["n8n: request notification"]
  Schedule["Daily at 09:00 UTC"] --> Overdue["n8n: overdue reminders"]
  Overdue -- "signed fetch, claim, report" --> Convex
  Notify -- "signed claim, report" --> Convex
  Notify --> Email
  Overdue --> Email
  Notify -. "on failure" .-> Errors["n8n: automation errors"]
  Overdue -. "on failure" .-> Errors
```

| Path | Contents |
| --- | --- |
| `convex/tools.ts`, `loans.ts`, `users.ts` | Public functions. Each one starts with its access check |
| `convex/automation.ts` | Outbox, delivery, claims, reminders, retries |
| `convex/http.ts` | The three signed endpoints n8n calls |
| `convex/lib/` | Access checks, signatures, dates, availability |
| `n8n/workflows/` | Four exported workflows |
| `app/`, `components/` | The interface |
| `tests/` | Access rules, loan rules and automation |

### How a notification travels

1. A mutation changes the loan and, **in the same transaction**, writes a row to `automationEvents`. If the change fails, there is no stray notification.
2. Convex signs the event and posts it to n8n. If n8n doesn't accept it, Convex retries four times over about 36 minutes, then marks it failed.
3. n8n checks the signature, answers `202`, and **claims** the event in Convex. Only one run can win a claim.
4. n8n sends the email and reports `sent`. The loan shows it straight away.

Reminders work the same way, except that n8n starts them. Their key is `loan + "overdue" + date`, so a borrower gets at most one reminder per loan per day.

### What happens when something breaks

| Failure | Result |
| --- | --- |
| n8n is down | Convex retries, then an admin sees the failure and can press "Try again" |
| Convex is briefly down | n8n retries each call |
| n8n stops after claiming an event | The claim expires after 10 minutes and Convex sends the event again |
| Convex sends the same event twice | The second claim is refused, so there is no second email |
| One reminder can't be sent | The others still go out, that one is marked failed, and the run fails |
| Any run fails | The error workflow emails the operator |

One gap can't be closed completely: if the email goes out but every attempt to report it fails, the event is sent again. I chose a rare duplicate over a silent miss.

## Security decisions

- **Rules live in Convex, not the interface.** Hidden buttons and `proxy.ts` are conveniences. Every public function checks the caller itself, and the tests call them directly as the wrong person.
- **Identity comes from the verified token.** No function accepts a user id to say who is calling.
- **Nobody can promote themselves.** `role` is never read from the client or the token. `users:setRole` is internal, so only someone with deployment access can run it.
- **Loan ids can't be probed.** If a loan isn't yours, you get the same "not found" as for one that doesn't exist.
- **Admins get only the powers in the brief.** They can remove listings, view loans, set Trusted Lender and retry failed notifications. They can't edit someone's listing or approve a loan for them.
- **Only the lender can mark a loan returned**, because they are the one who has the tool back.
- **Each direction has its own secret**, so a leak on one side doesn't allow forging the other.
- **Signatures are HMAC-SHA256** and cover a timestamp that expires after five minutes. Requests to Convex also sign the method and path. Both sides compare in constant time.
- **Workflow files contain no secrets**, only the names of n8n credentials.
- **Local ports listen on `127.0.0.1` only.**

## Data minimization

- The public page gets a name and a category. Convex doesn't send ids, owners or descriptions to signed-out visitors.
- Only a first name and an email address are stored per person. Neighbors and admins see first names. No function returns an email address to the browser.
- An event to n8n holds the recipient's first name and email, the tool name, the dates and the event type. It doesn't name the other neighbor, because the app shows that after sign-in.
- n8n doesn't store successful runs. Failed runs, which can contain an email address, are deleted after a week. Alerts to the operator leave out the event data.
- Delivery errors in Convex record a reason, never the payload.

## What I would change for production

- **Hosting:** Convex Cloud, and n8n behind HTTPS with Postgres, queue mode and external task runners. Restrict who can open the editor.
- **Email:** a real provider with a verified domain, bounce handling and an unsubscribe choice for reminders.
- **Abuse:** rate limits on listing and requesting, a way to report a listing, and neighborhood membership. Today every signed-in person sees every tool.
- **Secrets:** a secret manager, plus a key id in the signature header so secrets can rotate without downtime.
- **Accounts:** a Clerk webhook so deleting an account also deletes the person's data here.
- **Records:** an audit log of admin actions, and a retention period for old loans.
- **Monitoring:** Sentry, and an alert when events stay unsent. Errors now go by email, which doesn't help if email is what broke.
- **Scale:** lists stop at 200 items. I would add pagination and search.
- **Time zones:** "overdue" is decided in UTC. I would store a time zone per neighborhood.
- **Tests:** browser tests of the main flow, and a CI run of the n8n workflows.
