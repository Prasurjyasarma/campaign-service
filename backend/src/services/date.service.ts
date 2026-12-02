import { formatInTimeZone } from 'date-fns-tz';
import { endOfMonth, parseISO } from 'date-fns';
import type { Clock } from '../models/campaign.types.js';
import { systemClock } from '../models/campaign.types.js';

export const BRAND_TIMEZONE = 'America/Chicago';

export function getCurrentMonthInTimezone(
  timezone: string = BRAND_TIMEZONE,
  clock: Clock = systemClock,
): string {
  return formatInTimeZone(clock.now(), timezone, 'yyyy-MM');
}

export function getMonthDateRange(campaignMonth: string): {
  startDate: string;
  endDate: string;
} {
  const startDate = `${campaignMonth}-01`;
  const parsedStart = parseISO(startDate);
  const lastDay = endOfMonth(parsedStart);
  const year = lastDay.getFullYear();
  const month = String(lastDay.getMonth() + 1).padStart(2, '0');
  const day = String(lastDay.getDate()).padStart(2, '0');
  return {
    startDate,
    endDate: `${year}-${month}-${day}`,
  };
}

export function isDateWithinRange(date: string, startDate: string, endDate: string): boolean {
  return date >= startDate && date <= endDate;
}
