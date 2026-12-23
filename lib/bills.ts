/** Small shared rules about recurring bills, used by the Bills screen and the
 *  dashboard so they agree about what "done for this month" means. */

/** True when a spend has already been logged from this bill in the given month. */
export function loggedThisMonth(lastLoggedOn: string | null, when: Date): boolean {
  if (!lastLoggedOn) return false;
  const key = `${when.getFullYear()}-${String(when.getMonth() + 1).padStart(2, "0")}`;
  return lastLoggedOn.slice(0, 7) === key;
}

/** 1 → "1st", 2 → "2nd", 23 → "23rd". */
export function ordinalDay(n: number): string {
  const rem100 = n % 100;
  if (rem100 >= 11 && rem100 <= 13) return `${n}th`;
  const rem10 = n % 10;
  const suffix = rem10 === 1 ? "st" : rem10 === 2 ? "nd" : rem10 === 3 ? "rd" : "th";
  return `${n}${suffix}`;
}

/** Bills that are due by today and have not been confirmed this month. */
export function billsNeedingAttention<T extends { due_day: number; last_logged_on: string | null; active: boolean }>(
  bills: T[],
  when: Date,
): T[] {
  const dayOfMonth = when.getDate();
  return bills.filter(
    (b) => b.active && !loggedThisMonth(b.last_logged_on, when) && b.due_day <= dayOfMonth,
  );
}
