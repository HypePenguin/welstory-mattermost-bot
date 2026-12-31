import { inspectGongjon, multicampus, type GongjonResult } from "../src/gongjon.ts";
import { sourceFor, type Saved } from "../src/uploaded.ts";

// data/index.json can lag behind actual uploads. Read filenames, then verify floor 10.
const treeUrl = "https://api.github.com/repos/datagyu/SSAFY-Seoul-menu/git/trees/master?recursive=1";

export function floor10Calendar(request: typeof fetch = fetch, now = Date.now) {
  let listing: { until: number; dates: string[] } | undefined;
  const previews = new Map<string, { until: number; result: GongjonResult }>();

  async function uploaded(force: boolean) {
    if (!force && listing && listing.until > now()) return listing.dates;
    try {
      const res = await request(treeUrl, { signal: AbortSignal.timeout(4500), redirect: "error" });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.truncated || !Array.isArray(data?.tree)) return;
      const dates: string[] = [];
      for (const file of data.tree) {
        const match = /^data\/(\d{4})-(\d{2})-(\d{2})\.json$/.exec(file.path);
        if (file.type === "blob" && match) dates.push(match.slice(1).join(""));
      }
      listing = { dates, until: now() + 300_000 };
      return dates;
    } catch {
      return;
    }
  }

  return async (today: string, welstoryDates: string[], restaurant: string, force = false,
    saved: Saved = {days: {}, fallback: true}) => {
    const available = !saved.fallback ? [] : restaurant === multicampus ? await uploaded(force) : undefined;
    const upcoming = (available ?? []).filter(date => date >= today).sort();
    const dates = new Set([...welstoryDates, ...upcoming.slice(-31),
      ...Object.keys(saved.days).filter(date => date >= today)]);
    const results = new Map<string, GongjonResult>();
    for (const [key, item] of previews) if (item.until <= now()) previews.delete(key);
    await Promise.all([...dates].map(async date => {
      if (sourceFor(saved, date) !== "web") {
        const menu = saved.days[date];
        results.set(date, restaurant === multicampus && menu && Object.keys(menu).length ? {menu} : {});
        return;
      }
      const key = restaurant + "/" + date;
      const cached = previews.get(key);
      let result = cached?.result;
      if (force || !result) {
        result = await inspectGongjon(date, restaurant, request);
        const minutes = result.failed ? 1 : result.menu ? 15 : 5;
        previews.set(key, { result, until: now() + minutes * 60_000 });
      }
      results.set(date, result);
    }));
    const confirmed = [...dates].filter(date => date >= today && results.get(date)?.menu).sort();
    const incomplete = !available || upcoming.length > 31 ||
      [...results].some(([date, result]) => date >= today && result.failed);
    return { results, status: { confirmed, incomplete, todayFailed: !!results.get(today)?.failed } };
  };
}
