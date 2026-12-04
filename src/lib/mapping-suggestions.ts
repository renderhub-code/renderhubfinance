export interface MappingSuggestion {
  id: string;
  account_id: string | null;
  suggested_account_id: string | null;
}
/** Only unclassified mappings with a currently active, same-company account can be accepted. */
export function pendingSuggestions<T extends MappingSuggestion>(rows: T[], activeAccountIds: Set<string>): T[] {
  return rows.filter((row) => !row.account_id && row.suggested_account_id !== null && activeAccountIds.has(row.suggested_account_id));
}