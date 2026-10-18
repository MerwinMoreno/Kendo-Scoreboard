# Claude Code Prompt: Kendo Scoreboard MVP

Paste everything below the line into Claude Code, run from an empty project folder.

---

## Role and goal

You are building the MVP of **Kendo Scoreboard**, a tournament and live-scoring web app for kendo events. It will run at a national tournament with **4 courts** and **hundreds of participants**, on a **local network with no internet**. Reliability during live matches matters more than features or polish.

Before writing code, read this whole brief, then produce a short plan (architecture, folder layout, milestones) and wait for my approval. After approval, work milestone by milestone. At the end of each milestone, run the tests, summarize what works, and stop for my review before starting the next one.

## Tech stack (use this unless you find a strong reason not to, and tell me if so)

- **Monorepo** with npm workspaces: `server/`, `web/`, `shared/`
- **Backend:** Node.js + TypeScript, Fastify, Socket.IO
- **Database:** SQLite via better-sqlite3, WAL mode, Drizzle ORM with migrations
- **Frontend:** React + TypeScript + Vite + Tailwind, served as static files by the Fastify server in production
- **Shared package:** types, event definitions, and the pure scoring/bracket logic, imported by both server and web
- **Validation:** zod schemas for all API inputs and socket events
- **Tests:** Vitest. The scoring engine and bracket logic need thorough unit tests.
- **PDF export:** Puppeteer, rendering server-side HTML templates to PDF (one PDF per division)
- No Docker, Postgres, or Redis. The host runs this on a single laptop.

## Deployment model

One host laptop runs the server. Operators and displays are browser pages opened on other devices over the LAN:

- `/admin` : tournament setup, players, divisions, brackets, scheduling, history, PDF export
- `/court/:courtNumber/operator` : operator screen for that court
- `/court/:courtNumber/display` : client-facing scoreboard for that court

The server should print its LAN URL(s) on startup so staff can open them on other devices.

## Domain rules (configurable per division, with these defaults)

- Two sides: **Red (aka)** and **White (shiro)**.
- A match is won by the first side to **2 points (ippon)**, or by having more points when time expires.
- Point techniques: **men, kote, do, tsuki**. Store the technique with every point.
- **Hansoku (foul):** tracked per side. Every **2nd hansoku** gives the opponent **1 point** automatically (record it as a derived event so it can be undone correctly).
- Default match time: **5 minutes**, configurable per division and adjustable by the operator during the match.
- If time expires with tied points (including 0-0), the operator can start **encho (overtime)**: a separate timer (configurable, default sudden death with no limit), where the first point wins. The operator may also manually declare a winner (e.g. by decision) with a reason recorded.
- Player and team terms: for the MVP, **individual matches only**, but design the match model so that **team matches with multiple bouts (senpo, jiho, chuken, fukusho, taisho) can be added later without a rewrite**. Don't build team features now.

## Core architecture requirements

1. **Event sourcing for matches.** Every action is an immutable event row (`point_scored`, `hansoku_given`, `timer_started`, `timer_stopped`, `time_adjusted`, `encho_started`, `winner_declared`, `event_undone`, and so on) with match id, court id, timestamp, and payload. Current match state is derived by replaying events through a **pure reducer in `shared/`**. Undo appends an `event_undone` event rather than deleting rows. This gives us history, audit, and safe undo.
2. **Server-authoritative timer.** The server stores the timer's state (running flag, started-at timestamp, remaining-ms at start). Clients render the countdown locally from the server's timestamp plus a clock-offset estimate, so devices stay in sync and a browser refresh never loses time. Never rely on a client's `setInterval` as the source of truth.
3. **Real-time sync.** Socket.IO with one room per court. Operators send commands; the server validates, persists the event, updates state, and broadcasts the new state to the court's room (and a lightweight update to the admin room). On connect or reconnect, every client automatically receives the full current state.
4. **Persistence on every event.** Write to SQLite before broadcasting. Add a periodic backup (copy the DB file every few minutes to a configurable backup folder, keeping the last N copies).
5. **Single source of truth.** The server owns all state. Clients hold none that isn't derived from the server.

## Data model (starting point; refine in your plan)

`tournaments`, `courts`, `divisions` (with rules config: match time, points to win, encho settings), `players` (name, dojo, optional rank, optional notes), `division_entries` (player in division, seed), `brackets` / `bracket_rounds`, `matches` (division, round, slot, red player, white player, court, queue position, status: scheduled | on_deck | in_progress | completed, winner, result type), `match_events` (the event log above), `backups` log.

Add indexes on `division_id`, `court_id`, `status`, and `match_id`.

## MVP features (build exactly these, and nothing from "Out of scope")

### Admin

- Create a tournament and configure the number of courts (default 4)
- Register players manually and by **CSV import** (columns: name, dojo, and optionally division), with duplicate detection and a preview before commit
- Create divisions with their rules
- Generate a **single-elimination bracket** per division with byes and random or manual seeding
- Assign matches to courts and order each court's queue (drag-and-drop or simple move up/down is fine)
- Winners advance automatically to the next round
- Manually edit a match (swap players, correct a result), and log the edit as an event
- Match history view per tournament and per player
- **PDF export** of each division's bracket and results

### Operator screen (per court)

- Shows that court's queue and lets the operator load the next match
- Set match time; timer controls: start, stop, adjust +/- seconds
- Large score buttons for Red and White: men, kote, do, tsuki, and hansoku
- Auto-point on every second hansoku
- Undo last action (repeatable)
- End match with winner confirmation; start encho when tied at time expiry
- Clear connection-status indicator (connected / reconnecting)
- Designed for tablets: large touch targets, no hover-only interactions

### Display screen (per court)

- Match name or number, Red and White sides clearly color-coded, player names (with dojo if space allows), large timer, point symbols per side (e.g. M, K, D, T), hansoku marks, and encho indicator
- Fullscreen friendly, high contrast, text scales to any resolution (use viewport units), no scrollbars, no cursor
- Idle state when no match is loaded (shows court number and "next match" if queued)
- Connection indicator that is subtle but visible if the link drops, and the display keeps showing the last known state

### Out of scope for the MVP (do NOT build)

Team matches, pool or round-robin formats, auto-assigning matches to courts, schedule estimates, operator locking, public spectator pages, desktop wrapper or installer, authentication beyond an optional shared admin PIN, buzzer audio.

## Milestones (stop for review after each)

1. **Foundation:** monorepo, shared types, DB schema and migrations, the event reducer with full unit tests (scoring, hansoku to point, undo, encho, timer math).
2. **One court end to end:** Fastify and Socket.IO server, one operator screen and one display screen working live, with reconnect resync.
3. **Four courts with queues:** admin can create courts, matches, and queues; operators load matches from their queue.
4. **Players, divisions, brackets:** manual and CSV registration, bracket generation with byes, automatic advancement, match edit.
5. **History and PDF export:** match history views and per-division PDFs.
6. **Hardening:** backup job, error handling, a seed script that generates a fake 64-player tournament, a **load and chaos test script** (simulate 4 courts of operators and displays, drop and restore connections mid-match, kill and restart the server mid-match and verify state recovers), and a `README` with setup, run, and venue-day instructions.

## Quality bar

- TypeScript strict mode, ESLint and Prettier configured
- No state-changing logic in React components. Logic lives in `shared/` or the server and is unit tested.
- Every socket command is validated, and invalid commands return a clear error rather than crashing
- Keep dependencies minimal, and tell me before adding a major one
- Commit after each logical step with clear messages
- At the end of every milestone, give me: what was built, how to run and test it, what you verified, and anything you're unsure about

## First step

Don't write code yet. Reply with: (1) your proposed folder structure, (2) the final data model, (3) the list of socket events and REST endpoints, (4) any risks or questions about the brief, and (5) how you'll test Milestone 1. Then wait for my go-ahead.
