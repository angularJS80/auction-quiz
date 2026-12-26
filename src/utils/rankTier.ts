export type RankTierRule = {
  key?: string;
  label?: string;
  minPoints?: number;
  maxPoints?: number | null;
};

export type RankSnapshot = {
  totalPoints?: number;
  position?: number | null;
  tier?: { label?: string; key?: string };
};

export type ResolvedRankTier = {
  tierIndex: number;
  levelNumber: number;
  tierKey: string;
  tierLabel: string;
  tierTitle: string;
  totalPoints: number;
  pct: number;
  isMax: boolean;
  label: string;
  title: string;
  nextTierLabel: string | null;
  nextTierTitle: string | null;
  remainingPoints: number;
};

export type TierUpEventData = {
  previousTierLabel: string;
  previousTierTitle: string;
  newLevelNumber: number;
  newTierKey: string;
  newTierLabel: string;
  newTierTitle: string;
  totalPoints: number;
  nextTierLabel: string | null;
  nextTierPct: number;
  nextTierRemaining: number;
  isMax: boolean;
};

export function stripLevelPrefix(label: string): string {
  return label.replace(/^Lv\.?\s*\d+\s*/i, "").trim() || label;
}

export function extractLevelNumber(key: string | undefined, fallbackIndex: number): number {
  const match = String(key || "").match(/\d+/);
  return match ? Math.max(1, Number(match[0])) : fallbackIndex + 1;
}

export function normalizeRankTiers(rankRules?: Record<string, unknown> | null): RankTierRule[] {
  const rawTiers = (rankRules as { tiers?: unknown[] } | null)?.tiers;
  if (!Array.isArray(rawTiers) || rawTiers.length === 0) return [];
  return (rawTiers as RankTierRule[])
    .filter((item) => item && typeof item === "object")
    .slice()
    .sort((a, b) => Number(a.minPoints ?? 0) - Number(b.minPoints ?? 0));
}

export function resolveRankTierState(
  rankMe?: RankSnapshot | null,
  rankRules?: Record<string, unknown> | null,
): ResolvedRankTier | null {
  const tiers = normalizeRankTiers(rankRules);
  if (tiers.length === 0) return null;

  const points = Math.max(0, Number(rankMe?.totalPoints ?? 0));
  const keyStr = String(rankMe?.tier?.key || "").toLowerCase();
  const keyIndex = keyStr
    ? tiers.findIndex((tier) => String(tier.key || "").toLowerCase() === keyStr)
    : -1;

  let pointsIndex = 0;
  for (let i = 0; i < tiers.length; i += 1) {
    if (points >= Number(tiers[i].minPoints ?? 0)) {
      pointsIndex = i;
    }
  }

  const tierIndex = rankMe?.totalPoints !== undefined && rankMe?.totalPoints !== null
    ? pointsIndex
    : Math.max(0, keyIndex);

  const currentTier = tiers[tierIndex];
  const nextTier = tiers[tierIndex + 1];
  const tierKey = String(currentTier?.key || rankMe?.tier?.key || `lv${tierIndex + 1}`);
  const levelNumber = extractLevelNumber(tierKey, tierIndex);
  const tierLabel = String(
    (pointsIndex > keyIndex ? currentTier?.label : rankMe?.tier?.label) ||
      currentTier?.label ||
      tierKey,
  );
  const tierTitle = stripLevelPrefix(tierLabel);
  const formattedPoints = points.toLocaleString("ko-KR");

  if (!nextTier) {
    return {
      tierIndex,
      levelNumber,
      tierKey,
      tierLabel,
      tierTitle,
      totalPoints: points,
      pct: 100,
      isMax: true,
      label: "MAX",
      title: `${tierLabel} · ${formattedPoints}P · 최고 레벨 달성`,
      nextTierLabel: null,
      nextTierTitle: null,
      remainingPoints: 0,
    };
  }

  const floor = Number(currentTier.minPoints ?? 0);
  const target = Number(
    nextTier.minPoints ?? (currentTier.maxPoints != null ? Number(currentTier.maxPoints) + 1 : points),
  );
  const span = Math.max(1, target - floor);
  const earned = Math.max(0, points - floor);
  const pct = earned >= span ? 100 : Math.max(0, Math.min(99, Math.floor((earned / span) * 100)));
  const remainingPoints = Math.max(0, target - points);
  const nextTierLabel = String(nextTier.label || nextTier.key || `Lv${tierIndex + 2}`);

  return {
    tierIndex,
    levelNumber,
    tierKey,
    tierLabel,
    tierTitle,
    totalPoints: points,
    pct,
    isMax: false,
    label: `${pct}%`,
    title: `${tierLabel} · ${formattedPoints}P · 다음 레벨까지 ${remainingPoints.toLocaleString("ko-KR")}P (${pct}%)`,
    nextTierLabel,
    nextTierTitle: stripLevelPrefix(nextTierLabel),
    remainingPoints,
  };
}
