UPDATE sys_user
SET is_super_admin = 0,
    updated_at = CAST(strftime('%s','now') AS INTEGER) * 1000
WHERE username = 'admin' AND deleted_at IS NULL;

DELETE FROM sys_user_role
WHERE user_id = (
  SELECT id FROM sys_user WHERE username = 'admin' AND deleted_at IS NULL
);

INSERT OR IGNORE INTO sys_user_role(user_id, role_id)
SELECT u.id, r.id
FROM sys_user u CROSS JOIN sys_role r
WHERE u.username = 'admin' AND u.deleted_at IS NULL
  AND r.code = 'react-demo-reader' AND r.deleted_at IS NULL;
