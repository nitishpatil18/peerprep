const LEVEL_ORDER = ["student", "intern", "junior", "mid", "senior"];

function jaccard(a, b) {
  const sa = new Set(a || []);
  const sb = new Set(b || []);
  if (sa.size === 0 && sb.size === 0) return 0;
  let inter = 0;
  for (const x of sa) if (sb.has(x)) inter++;
  const union = sa.size + sb.size - inter;
  return union === 0 ? 0 : inter / union;
}

function levelScore(a, b) {
  const ia = LEVEL_ORDER.indexOf(a);
  const ib = LEVEL_ORDER.indexOf(b);
  if (ia < 0 || ib < 0) return 0.5;
  const dist = Math.abs(ia - ib);
  return Math.max(0, 1 - dist / 2);
}

function roleScore(a, b) {
  if (a === b) return 1;
  const adjacent = new Set([
    ["sde", "backend"].sort().join(":"),
    ["sde", "fullstack"].sort().join(":"),
    ["sde", "frontend"].sort().join(":"),
    ["backend", "fullstack"].sort().join(":"),
    ["frontend", "fullstack"].sort().join(":"),
    ["mle", "ds"].sort().join(":"),
    ["mle", "backend"].sort().join(":"),
  ]);
  const key = [a, b].sort().join(":");
  return adjacent.has(key) ? 0.6 : 0.2;
}

const WEEKDAYS = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/**
 * Day of week (0 = Sunday) and minute of day for `now` in the user's own time
 * zone. Availability slots are saved as the user's local hours, so they must be
 * compared with the user's local time, not the server's (Render runs in UTC).
 * An unknown time zone falls back to the server clock.
 */
export function localDayMinute(now, timeZone) {
  if (timeZone) {
    try {
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone,
        weekday: "short",
        hour: "numeric",
        minute: "numeric",
        hourCycle: "h23",
      }).formatToParts(now);
      const get = (type) => parts.find((p) => p.type === type)?.value;
      return {
        day: WEEKDAYS[get("weekday")],
        minute: Number(get("hour")) * 60 + Number(get("minute")),
      };
    } catch {
      // invalid time zone name, use the server clock below
    }
  }
  return { day: now.getDay(), minute: now.getHours() * 60 + now.getMinutes() };
}

function availabilityNow(profile, now) {
  const { day, minute } = localDayMinute(now, profile.timezone);
  return (profile.availability || []).some(
    (s) => s.dayOfWeek === day && minute >= s.startMinute && minute < s.endMinute
  );
}

export function scoreMatch(a, b, now = new Date()) {
  const topicSim = jaccard(a.topics, b.topics);
  const skillSim = jaccard(a.skills, b.skills);
  const langSim = jaccard(a.preferredLanguages, b.preferredLanguages);
  const levelSim = levelScore(a.experienceLevel, b.experienceLevel);
  const roleSim = roleScore(a.targetRole, b.targetRole);
  const bothAvailNow = availabilityNow(a, now) && availabilityNow(b, now) ? 1 : 0.7;

  const score =
    0.30 * topicSim +
    0.20 * levelSim +
    0.15 * langSim +
    0.15 * roleSim +
    0.10 * skillSim +
    0.10 * bothAvailNow;

  return {
    score,
    breakdown: {
      topicSim,
      skillSim,
      langSim,
      levelSim,
      roleSim,
      bothAvailNow,
    },
  };
}

export const MATCH_THRESHOLD = 0.4;
