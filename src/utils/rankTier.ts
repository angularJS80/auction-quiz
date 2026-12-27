import type { HitMissStats, RankTierInfo, RankTodaySummary } from "../types";

export type RankTierRule = {
  key?: string;
  label?: string;
  minPoints?: number;
  maxPoints?: number | null;
};

export type RankSnapshot = {
  totalPoints?: number;
  position?: number | null;
  tier?: RankTierInfo;
  today?: RankTodaySummary;
  hitMiss?: HitMissStats | null;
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
  earnedPoints?: number;
  nextTierLabel: string | null;
  nextTierPct: number;
  nextTierRemaining: number;
  isMax: boolean;
};

export type PointGainEventData = {
  id: number;
  delta: number;
  totalPoints: number;
  reason: string;
  tag?: string;
};

export function stripLevelPrefix(label: string): string {
  return label.replace(/^Lv\.?\s*\d+\s*/i, "").trim() || label;
}

export function extractLevelNumber(key: string | undefined, fallbackIndex: number): number {
  const match = String(key || "").match(/\d+/);
  return match ? Math.max(1, Number(match[0])) : fallbackIndex + 1;
}

export function getTierToneIndex(levelNumber: number): number {
  if (levelNumber <= 3) return 1;
  if (levelNumber <= 6) return 2;
  if (levelNumber <= 10) return 3;
  if (levelNumber <= 15) return 4;
  if (levelNumber <= 20) return 5;
  return 6;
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
  const points = Math.max(0, Number(rankMe?.totalPoints ?? 0));
  const formattedPoints = points.toLocaleString("ko-KR");

  if (tiers.length === 0) {
    const serverTier = rankMe?.tier;
    if (!serverTier || (!serverTier.key && !serverTier.label)) return null;
    const tierKey = String(serverTier.key || "lv1");
    const levelNumber = extractLevelNumber(tierKey, 0);
    const tierLabel = String(serverTier.label || tierKey);
    const tierTitle = stripLevelPrefix(tierLabel);
    const isMax = serverTier.nextTier === null && serverTier.maxPoints === null;
    if (isMax) {
      return {
        tierIndex: levelNumber - 1,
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
    const nextTierLabel = serverTier.nextTier?.label
      ? String(serverTier.nextTier.label)
      : serverTier.nextTier?.key
        ? String(serverTier.nextTier.key)
        : null;
    const remainingPoints = Math.max(
      0,
      Number(
        serverTier.nextTier?.pointsNeeded ??
          (typeof serverTier.nextTier?.minPoints === "number" ? serverTier.nextTier.minPoints - points : 0),
      ),
    );
    const rawPct = typeof serverTier.progressPercent === "number"
      ? Math.max(0, Math.min(99, Math.floor(serverTier.progressPercent)))
      : 0;
    return {
      tierIndex: levelNumber - 1,
      levelNumber,
      tierKey,
      tierLabel,
      tierTitle,
      totalPoints: points,
      pct: rawPct,
      isMax: false,
      label: `${rawPct}%`,
      title: nextTierLabel
        ? `${tierLabel} · ${formattedPoints}P · 다음 레벨까지 ${remainingPoints.toLocaleString("ko-KR")}P (${rawPct}%)`
        : `${tierLabel} · ${formattedPoints}P`,
      nextTierLabel,
      nextTierTitle: nextTierLabel ? stripLevelPrefix(nextTierLabel) : null,
      remainingPoints,
    };
  }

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
