// Market filter pills. One market: no pills at all, just that market's content. Two or more: "All" first, then one pill per
// chosen market, in the order the person chose them.
export function marketPills<T extends string>(chosen: readonly T[]): ('all' | T)[] {
  return chosen.length <= 1 ? [] : ['all', ...chosen];
}

// Lessons for the person's level come first, then the levels below it (easier). Levels above are not shown.
// levelOrder lists level ids from easiest to hardest. Returns the sort rank, or null when the lesson should not be shown.
export function lessonRank(levelOrder: readonly string[], ownLevel: string | null | undefined, lessonLevel: string | null | undefined): number | null {
  if (!ownLevel || !lessonLevel) return ownLevel ? 1000 : 0;
  const own = levelOrder.indexOf(ownLevel);
  const lesson = levelOrder.indexOf(lessonLevel);
  if (own < 0 || lesson < 0) return 1000;
  if (lesson > own) return null;
  return own - lesson;
}
