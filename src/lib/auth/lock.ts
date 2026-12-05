/**
 * Runs `task` while holding a lock shared by every tab of this origin: two tabs
 * refreshing one token would make the OP revoke the whole grant.
 */
export function withRefreshLock<T>(task: () => Promise<T>): Promise<T> {
  if (typeof navigator === 'undefined' || !navigator.locks) return task()
  return navigator.locks.request('lc-oidc-refresh', task) as Promise<T>
}
