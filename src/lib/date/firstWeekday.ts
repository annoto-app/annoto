import { localFlag } from '../localFlag';
import type { FirstWeekday } from './day';

// Settings › General › Weeks start on: one choice for the Calendar, the date picker and the Weekly review, kept on this
// device. Monday until chosen: the week numbers the Home and the Daily note show count from a Monday.
const sundayFirst = localFlag('annoto.weekStartsSunday', false);

export const firstWeekday = (): FirstWeekday => (sundayFirst.get() ? 0 : 1);
export const setFirstWeekday = (day: FirstWeekday): void => sundayFirst.set(day === 0);
export const useFirstWeekday = (): FirstWeekday => (sundayFirst.use() ? 0 : 1);
