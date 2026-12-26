import { useEffect, useRef, useState, type ReactElement } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { Button } from '../ui/Button';
import { useNav } from '../../stores/NavContext';
import { useWorkspaceStoreApi } from '../../stores/WorkspaceContext';
import { createReminderScheduler, type ReminderScheduler } from '../../lib/reminders/scheduler';
import type { Reminder, ReminderNote } from '../../lib/reminders/schedule';
import {
  askAboutRemindersLater, markRemindersIntroduced, remindersOn, setRemindersOn, useHomeNudgeAt, useHomeNudgeOn, useRemindersAskFrom,
  useRemindersIntroduced, useRemindersOn,
} from '../../lib/reminders/prefs';
import { HOME_NUDGE, homeNudges } from '../../lib/reminders/homeNudge';
import { useOptionalFeedStore } from '../../stores/FeedContext';
import { todayIso } from '../../lib/date/day';
import { revealTodo } from '../../lib/editor/revealTodo';

/** src-tauri/src/reminders.rs: what the person did with a notification. */
const ACTION_EVENT = 'reminders://action';
const SNOOZE_MINUTES: Record<string, number> = { 'snooze-10': 10, 'snooze-60': 60 };

interface ReminderAction {
  action: string;
  taskId: string | null;
  objectId: string | null;
}

function notify(note: ReminderNote): void {
  invoke('reminders_notify', { ...note }).catch((e: unknown) => console.warn('Annoto could not show a reminder.', e));
}

/**
 * Reminders (desktop app): a notification at each open to-do's time, from the tasks index, and the Home's morning
 * nudge, from the feed (lib/reminders/homeNudge). A click opens the note at the to-do, the Home for the nudge, or
 * Tasks for a summary; Snooze reminds again later. Shows the first-use explanation.
 */
export function Reminders(): ReactElement | null {
  const store = useWorkspaceStoreApi();
  const { openTarget } = useNav();
  const feed = useOptionalFeedStore();
  const nudgeOn = useHomeNudgeOn();
  const nudgeAt = useHomeNudgeAt();
  const on = useRemindersOn();
  const introduced = useRemindersIntroduced();
  const askFrom = useRemindersAskFrom();
  const [next, setNext] = useState<Reminder | null>(null);
  // Desktop app only; it starts nothing until it gets the tasks.
  const [scheduler] = useState<ReminderScheduler | null>(() =>
    isTauri() ? createReminderScheduler({ notify, storage: localStorage, enabled: remindersOn(), onNext: setNext }) : null);

  // The morning nudge follows the Home's rows; turned off, it is simply not there. Before the tasks: the first
  // setTasks tells what came due while Annoto was closed, a missed nudge included.
  useEffect(() => {
    if (!scheduler || !feed) return;
    const set = (items: Parameters<typeof homeNudges>[0]) => scheduler.setExtra(nudgeOn ? homeNudges(items, todayIso(), nudgeAt) : []);
    set(feed.getState().items);
    return feed.subscribe((state, prev) => {
      if (state.items !== prev.items) set(state.items);
    });
  }, [scheduler, feed, nudgeOn, nudgeAt]);

  useEffect(() => {
    if (!scheduler) return;
    scheduler.setTasks(store.getState().tasks);
    const unsubscribe = store.subscribe((state, prev) => {
      if (state.tasks !== prev.tasks) scheduler.setTasks(state.tasks);
    });
    return () => {
      unsubscribe();
      scheduler.stop();
    };
  }, [store, scheduler]);

  useEffect(() => scheduler?.setEnabled(on), [scheduler, on]);

  useEffect(() => {
    if (!scheduler) return;
    const off = listen<ReminderAction>(ACTION_EVENT, ({ payload }) => {
      const { action, taskId, objectId } = payload;
      if (taskId && SNOOZE_MINUTES[action]) scheduler.snooze(taskId, SNOOZE_MINUTES[action]);
      else if (action === 'tap' && taskId === HOME_NUDGE) openTarget({ kind: 'home' });
      else if (action === 'tap' && taskId && objectId) {
        openTarget({ kind: 'object', objectId });
        revealTodo(objectId, taskId);
      } else if (action === 'tap') openTarget({ kind: 'tasks' });
    });
    return () => void off.then((stop) => stop());
  }, [scheduler, openTarget]);

  if (!scheduler || !on || introduced || askFrom > todayIso() || !next) return null;
  return <RemindersIntro next={next} />;
}

/** What takes Esc for itself while it is open. */
const OPEN_OVER_IT = '[role="dialog"]:not(.reminders-intro), [role="alertdialog"], [role="menu"], [role="listbox"]';

/** Esc puts the card away when it is not meant for anything else: no dialog or menu open, no other control in use. */
function useEscape(card: { current: HTMLElement | null }, onEscape: () => void): void {
  const run = useRef(onEscape);
  useEffect(() => { run.current = onEscape; });
  useEffect(() => {
    let taken = false;
    // Asked before anyone hears the key: a menu that closes on it is gone by the time it gets here.
    // Settings › Keyboard listening for a shortcut has no dialog, only its mark on the page.
    const before = (e: KeyboardEvent) => {
      if (e.key === 'Escape') taken = document.querySelector(OPEN_OVER_IT) !== null || Boolean(document.documentElement.dataset.keyCapture);
    };
    const onKey = (e: KeyboardEvent) => {
      const idle = e.target === document.body || (e.target instanceof Node && card.current?.contains(e.target));
      if (e.key === 'Escape' && idle && !taken && !e.defaultPrevented) run.current();
    };
    window.addEventListener('keydown', before, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', before, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [card]);
}

/** The first time a to-do has a time: what will happen, and a notification now, so the computer can ask for leave. */
export function RemindersIntro({ next }: { next: Reminder }): ReactElement {
  const allow = (): void => {
    notify({ id: 1, title: 'Reminders are on', body: `Annoto will remind you of “${next.text}” at ${next.due}.` });
    markRemindersIntroduced();
  };
  const later = (): void => askAboutRemindersLater(todayIso());
  const card = useRef<HTMLDivElement>(null);
  useEscape(card, later);
  const turnOff = (): void => {
    setRemindersOn(false);
    markRemindersIntroduced();
  };
  return (
    <div ref={card} className="reminders-intro" role="dialog" aria-labelledby="reminders-intro-title" aria-describedby="reminders-intro-about">
      <p id="reminders-intro-title" className="reminders-intro__title">{next.taskId === HOME_NUDGE ? 'Get a nudge on the days that need you' : "Get a reminder at a to-do's time"}</p>
      <p id="reminders-intro-about" className="reminders-intro__about">
        {next.taskId === HOME_NUDGE
          ? <>Annoto will send a notification at {next.due} about what needs you that day (“{next.text}”), and for every to-do with a time.</>
          : <>Annoto will send a notification for “{next.text}” at {next.due}, and for every to-do with a time.</>}
        {' '}If this computer asks, allow notifications from Annoto.
      </p>
      <div className="reminders-intro__actions">
        <Button variant="ghost" size="sm" onClick={turnOff}>Turn off</Button>
        <Button variant="ghost" size="sm" onClick={later}>Not now</Button>
        <Button variant="primary" size="sm" onClick={allow}>Allow notifications</Button>
      </div>
    </div>
  );
}
