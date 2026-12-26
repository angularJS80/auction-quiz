export type QuizQuestion = {
  id: string;
  no: number;
  category?: string;
  categoryLabel?: string;
  source?: string;
  level?: string;
  topic?: string;
  q: string;
  options: string[];
  answer?: number;
  explain?: string;
  studyInfo?: string;
  favoriteCount?: number;
  isComment?: boolean;
  isSubmitted?: boolean;
  selectedOption?: string;
  selectedOptionIndex?: number | null;
  submittedAt?: string;
  submissionIsCorrect?: boolean;
};

export type QuestionsResponse = {
  ok: boolean;
  dataSource?: string;
  total?: number;
  serverUpdatedAt?: string;
  questions?: QuizQuestion[];
  error?: string;
};

export type QuizSolveMode = "normal" | "retry" | "review";

export type RankTierNextInfo = {
  key?: string;
  label?: string;
  minPoints?: number;
  pointsNeeded?: number;
};

export type RankTierInfo = {
  key?: string;
  label?: string;
  minPoints?: number;
  maxPoints?: number | null;
  progressPercent?: number;
  nextTier?: RankTierNextInfo | null;
};

export type RankTodaySummary = {
  date?: string;
  answeredCount?: number;
  correctCount?: number;
  goalCount?: number;
  goalCompleted?: boolean;
  basePoints?: number;
  bonusPoints?: number;
  reviewCount?: number;
  reviewPoints?: number;
  maxDailyReviewRewardCount?: number;
};

export type LeaderboardUser = {
  position: number;
  userKey: string;
  displayName?: string;
  provider?: string | null;
  isAnonymous?: boolean;
  totalPoints?: number;
  tier?: RankTierInfo;
  currentStreak?: number;
  longestStreak?: number;
  totalAnswered?: number;
  totalCorrect?: number;
  accuracyRate?: number;
  today?: RankTodaySummary;
  adModeEnabled?: boolean;
  effectiveAdModeEnabled?: boolean;
};

export type LeaderboardResponse = {
  ok: boolean;
  leaderboard?: LeaderboardUser[];
  error?: string;
};
