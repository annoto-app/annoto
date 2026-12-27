# Connect an AI

There are two ways to use your own AI with Annoto, and neither needs the other:

- **Fill the Home.** Add an account, and the [Home](home.md) lists who is waiting on you in your chat,
  email and task tracker. This is all most people need.
- **Work in your notes.** Connect an AI app, and it can search, read and write your notes.

Annoto holds no model key and never talks to your chat, email or tracker. The AI does, through your account with it.

## Fill the Home

In the desktop app, open **Settings › Home** and choose **Add an account**:

1. Pick **Claude** or **ChatGPT**. Annoto reads through the free app their makers offer for it (Claude Code
   or Codex) with the plan you already have. If the app is not on this computer, Annoto links to it.
2. If the app is already signed in, choose **Use this account**. To add a different one, choose **Sign in as
   someone else**: your browser opens the provider's own page. Annoto never sees your password. Check which
   account the page shows before you agree, since your browser may be signed in as someone else.

The first reading starts at once and takes a minute or two.

Add as many accounts as you have, from either provider: a work one and a personal one, for example. Each
shows its email address, when it was last read, and a switch for everything connected to it, such as Slack, Gmail or
Linear:

- **Turn a source off** and Annoto stops reading it and takes its rows off the Home.
- **Connect Slack, email, a tracker…** opens the page where your provider lets you connect one more. Then
  choose **Check again**. Connecting is done there, once, for every app that uses your account. Something you connect
  later starts off: nothing is read before you turn it on here.
- **Sign in again** shows when the provider has ended the sign-in, which happens now and then.
- **Add a role** says what the account is for: **Work**, **Personal**, or any word you type. When your accounts have
  different roles, the Home [groups its rows by them](home.md#work-personal-and-other-roles).
- **⋯** has **Read now** and **Remove account**. An account you signed in to from Annoto is also signed out.

**Read them every** sets how often: every hour unless you change it, and only while Annoto's window is open. Each
reading uses a little of your plan with the provider.

Accounts belong to one computer. The rows they bring sync to your
[other devices](sync.md). A mailbox or a workspace that two accounts read, or two computers, is listed once.

### What a reading can do

A reading takes in messages that anyone can send you, so Annoto starts it with very little:

- it can use only the tools of your connectors that read. It cannot send, reply, change or delete;
- what you allowed Claude Code or Codex for your own work does not count: Annoto refuses it by name, your other MCP
  servers included, and leaves your hooks and instructions out;
- it has no access to your files, and cannot run anything;
- it can fill the Home and see what is on it, including the promises found in your notes, but cannot open your notes.

Claude's connectors do not say which of their tools only read, so there Annoto goes by the tool's name and leaves out
any it is not sure of.

### Another AI

**Another AI** takes a command you write, for any command-line tool that accepts a prompt and MCP servers. Ask it
to call `home_get_items`, follow the rules it returns, and call `home_set_items` once per source. Annoto runs it from an
empty folder with these variables:

| Variable | Holds |
| -------- | ----- |
| `ANNOTO_MCP_URL` | Annoto's MCP endpoint |
| `ANNOTO_FEED_TOKEN` | a token that fills the Home and cannot open your notes |
| `ANNOTO_MCP_CONFIG` | the path of a ready JSON config with both |

Such a command is confined only as much as you make it: give it read-only tools. A refresh command you saved in an earlier
version keeps working as an account of this kind; the Claude Code example became a Claude account that reads what the
example read: Slack, Gmail and ClickUp, where they are connected.

## Connect an AI app to your notes

In the desktop app, open **Settings › AI** and choose **Set up**. Annoto runs an MCP server (the standard way an AI
app connects to other apps) on `127.0.0.1:47821/mcp` while it is open; closing the window keeps it running. Paste one of
these into your AI app:

- **Any MCP client**: a plain HTTP server entry
- **Clients that only start local servers** (Claude Desktop, for one): a `mcp-remote` bridge entry
- **Claude Code**: `claude mcp add --scope user --transport http annoto <endpoint> --header "Authorization: Bearer <token>"`

The app can also fill the Home when you ask it to "refresh Annoto's home", for sources that none of your accounts reads.

## Notes your AI writes

With the same connection your AI can search and read your notes and write pages: headings, lists,
to-dos with due dates, checklists, decisions, trackers, link cards, embeds, tables and toggles. It
reads a note's tables and toggles back in the shape it writes them, so it can change one and write it
again. Before it writes, it reads Annoto's writing guide (`get_writing_guide`): conclusion first,
plain sentences, a native block only where it adds a function.

### Search by meaning

`search` finds the notes holding the words your AI looks for. With [Search by meaning](search-by-meaning.md) turned on,
it also finds those that say it in other words or in another language, with the passage that does. Each result says how
it was found (`found_by`: `words` or `meaning`), and `by_meaning` in the reply says whether notes were looked for that
way: when it is `false`, your AI knows to try other words itself. It can ask for the words alone with `by_meaning: false`.

### To-dos, promises and meetings

It can add a to-do to today's daily note (`add_todo`) and change any to-do (`update_task`): done or
not, its due date, and a time on that date, such as 09:30. The desktop app reminds you at that time
([Reminders](daily-and-tasks.md#reminders)). A time with no date goes on today. `list_tasks` gives
each to-do's date and time, so your AI can see what is already set.

It can read the promises Annoto found in your notes and meetings (`list_promises`): what you
promised someone and what someone promised you, with who, when it is due, the words it was found in
and the note it came from. By default it lists the open ones; `status` `closed` or `all` adds the
ones you kept in the last 30 days. Rows you marked [Not relevant](home.md#not-relevant) are left out.

It can read the prep for the day's meetings (`get_meeting_prep`, today or a date): for each one,
its time, the attendees by name, the earlier meetings and notes with them, the open to-dos that
name them and what the last meeting decided ([Prep](calendars.md#prep)). Attendee addresses and
calendar links never reach it.

## Changes by your AI

**Settings › AI** lists what a connected AI wrote in your notes, newest first: the pages it made, rewrote or added
to, the to-dos it added or changed, which AI it was and how long ago. Click one to open the page. **Undo** takes that
one change back and keeps what you typed on the page since. When you edited the very lines the AI wrote, nothing is
undone and Annoto offers the page's [Version history](objects.md#version-history) instead. A page the AI made goes to
the Trash.

While the page is open in front of you, a note at the bottom says so as it happens ("Claude rewrote this page"), with
Undo. If you are in another window, it waits until you are back. A change to any other page only shows in the list.

Before an AI rewrites or adds to a page, Annoto keeps the page as it was in its Version history, whatever you typed a
moment earlier included. The list goes back 30 days, the last 100 changes. It stays on this device and doesn't sync,
so another device doesn't know about it: an image your AI took off a page can be gone by the time you undo, if that
device cleaned up unused images first.
What your AI writes on the Home is not in it: those rows have their own Done and Not relevant.

Annoto also tells your AI which tools only read and which can replace your text, so a client that asks before a
risky step knows when to ask.

## How it works

Settings and tokens live in `ai.json` in Annoto's config folder (owner-only permissions). The
MCP code is in `src-tauri/src/mcp.rs` and `src/lib/mcp/`. Each write is noted, and undone, by
`src/stores/aiChangeActions.ts`: the undo is the same three-way merge that sync uses.
