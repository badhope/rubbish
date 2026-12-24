/**
 * 内容台最终裁决权：与后端 `require_chief_editor` 保持同一套角色口径。
 *
 * 普通 editor / section_editor / board_editor 可以初审、指派互评、催审，
 * 但不能做最终通过/修改/不通过；界面必须隐藏决定入口，避免点击后才 403。
 */
export const CHIEF_EDITOR_ROLES = ['chief_editor', 'deputy_editor', 'editor_in_chief'] as const
export const EDITOR_ROLES = ['editor', 'section_editor', 'board_editor', ...CHIEF_EDITOR_ROLES]
export const REVIEWER_ROLES = ['reviewer', 'senior_reviewer', ...EDITOR_ROLES]

export function canFinalDecision(
  isAdmin: boolean | undefined,
  roles: string[] | undefined,
): boolean {
  return Boolean(isAdmin) || (roles ?? []).some((role) =>
    (CHIEF_EDITOR_ROLES as readonly string[]).includes(role),
  )
}

/** 是否具备编辑部/管理员的内容介入权限（含初审编辑与主编档位）。 */
export function isEditorRole(
  isAdmin: boolean | undefined,
  roles: string[] | undefined,
): boolean {
  return Boolean(isAdmin) || (roles ?? []).some((role) =>
    (EDITOR_ROLES as readonly string[]).includes(role),
  )
}
