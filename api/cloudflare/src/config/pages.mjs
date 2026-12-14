// Server-owned catalogue. Extend it when the frontend gains another public page entry.
// Never import frontend source files into this independently deployable service.
export const pageComponents = new Set([
  'dashboard/index',
  'profile/index',
  'system/user/index',
  'system/role/index',
  'system/menu/index',
  'system/department/index',
  'system/dict/index',
  'system/audit-log/index'
])
export const staticNames = new Set(
  ['Login', 'ForgotPassword', 'Layout', 'Dashboard', 'NotFound', 'RouteFallback', 'Profile'].map(
    (value) => value.toLowerCase()
  )
)
export const staticPaths = ['/', '/login', '/forgot-password', '/dashboard', '/404', '/profile']

// Hide retired pages and their buttons from management without rewriting historical IDs.
// Preserve empty custom folders and any valid pages added alongside the original examples.
export function availableMenus(rows) {
  const retiredPages = new Set(
    rows.filter((row) => row.type === 2 && !pageComponents.has(row.component)).map((row) => row.id)
  )
  const supported = rows.filter(
    (row) => !retiredPages.has(row.id) && !retiredPages.has(row.parent_id)
  )
  const parents = new Set(
    supported.filter((row) => row.deleted_at == null).map((row) => row.parent_id)
  )
  return supported.filter(
    (row) =>
      row.type !== 1 ||
      row.id !== 40 ||
      !['operation', '/system/operation'].includes(row.path) ||
      parents.has(row.id)
  )
}
