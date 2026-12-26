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

export type LeaderboardUser = {
  position: number;
  userKey: string;
  displayName?: string;
  provider?: string | null;
  isAnonymous?: boolean;
  totalPoints?: number;
  tier?: {
    key?: string;
    label?: string;
  };
  currentStreak?: number;
  longestStreak?: number;
  totalAnswered?: number;
  totalCorrect?: number;
  accuracyRate?: number;
  adModeEnabled?: boolean;
  effectiveAdModeEnabled?: boolean;
};

export type LeaderboardResponse = {
  ok: boolean;
  leaderboard?: LeaderboardUser[];
  error?: string;
};
