# Connect an AI

The Home is a one-page briefing of your day: today's agenda, tasks and habits; who is waiting on
you (one row per person, with how long they have waited); and the projects in motion, work and
personal. Today and your Annoto projects come from your notes and work with no AI at all. The
rest is written by an AI you already use, as three kinds of items: **asks** (chat and email
threads waiting on you), **tasks** you are actively on (due soon, recently updated, or you were
mentioned) and **projects** (the tracker's projects or epics, or the theme at the start of task
names). The sources are yours to pick: any chat, email account or task tracker your AI has a
connector for. Annoto never talks to them and holds no model key: your AI reads them with its own
connectors and writes into Annoto through an MCP server that Annoto runs on
`127.0.0.1:47821/mcp` while it is open (closing the window keeps it running).

Open **Settings › AI** (or **Connect AI** on the Home) for your token and ready-to-paste configs:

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

## How it works

Settings and tokens live in `ai.json` in Annoto's config folder (owner-only permissions). The
MCP code is in `src-tauri/src/mcp.rs` and `src/lib/mcp/`.
