export interface StoredIssue {
  key: string;
  status: "open" | "resolved" | "ignored" | string;
}

export interface ContinuityState {
  mode: "warning" | "proactive";
  issues: StoredIssue[];
  dismissed: string[];
}

export const emptyContinuity = (): ContinuityState => ({
  mode: "warning",
  issues: [],
  dismissed: [],
});
