export const API_BASE = "https://auction-quiz-api.unbone80.workers.dev";

export async function apiRequest<T>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, init);
  const data = await response.json() as T & { ok?: boolean; error?: string; message?: string };
  if (!response.ok || data.ok === false) {
    throw new Error(data.error || data.message || `HTTP ${response.status}`);
  }
  return data;
}
