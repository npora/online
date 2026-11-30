// Public React demo intentionally shares a super-admin account.
// Authorization is still enforced by the API; this wrapper allows writes through.
export function createDemoApi(api) {
  return api
}
