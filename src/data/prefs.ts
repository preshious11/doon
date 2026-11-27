// What the signed-in person chose and when they joined. Their record counts only signals published after joinedAt,
// in the markets they trade.
export const prefs: { platformSlugs: string[]; levelLabel: string; levelId: string; joinedAt: string; markets: string[] } = {
  platformSlugs: [],
  levelLabel: '',
  levelId: '',
  joinedAt: '',
  markets: [],
};
