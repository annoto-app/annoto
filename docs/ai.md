# Connect an AI

The Home is a one-page briefing of your day: today's agenda, tasks and habits; who is waiting on
you (one row per person, with how long they have waited); and the projects in motion, work and
personal. Today and your Annoto projects come from your notes and work with no AI at all. The
rest is written by an AI you already use, as four kinds of items: **asks** (chat and email
threads waiting on you), **owed** (threads where you wait on someone: a reply, a file, a decision),
**tasks** you are actively on (due soon, recently updated, or you were mentioned) and **projects**
(the tracker's projects or epics, or the theme at the start of task names). The sources are yours to pick: any chat, email account or task tracker your AI has a
connector for. Annoto never talks to them and holds no model key: your AI reads them with its own
connectors and writes into Annoto through an MCP server that Annoto runs on
`127.0.0.1:47821/mcp` while it is open (closing the window keeps it running).

Open **Settings › AI** (or **Connect an AI** on the Home). It has three numbered steps, and each says where it
stands: a check once it is done, a warning when something needs you.

1. **Add Annoto to your AI.** Your token and ready-to-paste configs. Once an AI has written the Home, the step
   says which client and when, and folds the configs away (**Connect another** opens them again).
2. **Choose your sources.** Turn on your AI's connectors; once it has written, the step lists the sources it read.
3. **Refresh on its own** (optional). A refresh command and how its last run went.

The configs in step 1:

- **Any MCP client** — a plain HTTP server entry
- **Clients that only start local servers** (Claude Desktop, for one) — a `mcp-remote` bridge entry
- **Claude Code** — `claude mcp add --scope user --transport http annoto <endpoint> --header "Authorization: Bearer <token>"`

Then ask your AI to "refresh Annoto's home". For automatic refreshes, set a **refresh command**
(any AI command-line tool that takes a prompt and MCP servers; the panel has a Claude Code example)
and an interval: Annoto runs it while its window is shown, at most every N minutes (default 60),
and on ↻. A run reads every source and takes minutes of your AI quota, so a list nobody is
looking at is not refreshed. The Claude Code example runs on
Sonnet with the other connectors' tools loaded on demand (`--tools "ToolSearch"`), and it is
confined because it reads text other people wrote: no file or shell tools, no prompting
(`--permission-mode dontAsk`), only Annoto's feed
tools — through a separate `annoto_feed` server with a feed-only token (`$ANNOTO_MCP_CONFIG`) — and
the read-only tools listed in its `--allowedTools`, run from an empty folder. It lists Slack, Gmail
and ClickUp as a starting point: swap in the read-only tools of the connectors you use. A command you write yourself is
confined only as much as you make it.

## Notes your AI writes

With the same connection your AI can search and read your notes and write pages: headings, lists,
to-dos with due dates, checklists, decisions, trackers, link cards, embeds, tables and toggles. It
reads a note's tables and toggles back in the shape it writes them, so it can change one and write it
again. Before it writes, it reads Annoto's writing guide (`get_writing_guide`): conclusion first,
plain sentences, a native block only where it adds a function.

It can add a to-do to today's daily note (`add_todo`) and change any to-do (`update_task`): done or
not, its due date, a time on that date, such as 09:30, and how long it takes from then, in minutes
(`duration`). The desktop app reminds you at that time ([Reminders](daily-and-tasks.md#reminders)).
A time with no date goes on today. `list_tasks` gives each to-do's date, time and duration (30
minutes when a to-do with a time has none of its own), so your AI can see what is already set.

With a date, a time and a duration a to-do is a block on your day, so your AI can plan it: ask it to
fit today's open to-dos around your meetings, and it moves each one to a free time with `update_task`.
A duration needs a time: a to-do without one gets an error until the same call gives it a time.
Taking the time off (`time: null`) takes the duration with it.

It can read the promises Annoto found in your notes and meetings (`list_promises`): what you
promised someone and what someone promised you, with who, when it is due, the words it was found in
and the note it came from. By default it lists the open ones; `status` `closed` or `all` adds the
ones you kept in the last 30 days. Rows you marked [Not relevant](home.md#not-relevant) are left out.

It can read the prep for the day's meetings (`get_meeting_prep`, today or a date): for each one,
its time, the attendees by name, the earlier meetings and notes with them, the open to-dos that
name them and what the last meeting decided ([Prep](calendars.md#prep)). Attendee addresses and
calendar links never reach it.

## How it works

Settings and tokens live in `ai.json` in Annoto's config folder (owner-only permissions). The
MCP code is in `src-tauri/src/mcp.rs` and `src/lib/mcp/`.
