import { lunch10, multicampus, type Saved } from "../src/uploaded.ts";

export function floor10Calendar(today: string, welstoryDates: string[], restaurant: string, saved: Saved) {
  const uploaded = restaurant === multicampus
    ? Object.keys(saved.days).filter(date => date >= today).sort()
    : [];
  const confirmed = uploaded.filter(date => lunch10(date, restaurant, saved));
  const dates = [...new Set([...welstoryDates, ...uploaded])].sort();
  return { dates, confirmed };
}
