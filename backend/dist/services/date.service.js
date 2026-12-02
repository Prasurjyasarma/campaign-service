import { formatInTimeZone } from 'date-fns-tz';
import { endOfMonth, parseISO } from 'date-fns';
import { systemClock } from '../models/campaign.types.js';
export const BRAND_TIMEZONE = 'America/Chicago';
export function getCurrentMonthInTimezone(timezone = BRAND_TIMEZONE, clock = systemClock) {
    return formatInTimeZone(clock.now(), timezone, 'yyyy-MM');
}
export function getMonthDateRange(campaignMonth) {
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
export function isDateWithinRange(date, startDate, endDate) {
    return date >= startDate && date <= endDate;
}
