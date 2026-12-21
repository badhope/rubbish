"""Update the official Android download to 0.3.6 (reader stability fix)."""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "162_toolbox_android_036"
down_revision = "161_practice_brand"
branch_labels = None
depends_on = None

_OLD_URL = "https://rubbish.argjiemi.cn/assets/android/Rubbish-Android-0.3.5.apk"
_NEW_URL = "https://rubbish.argjiemi.cn/assets/android/Rubbish-Android-0.3.6.apk"
_OLD_CAVEAT = (
    "0.3.5 版，18.9 MiB，适用于 Android 8.0 及以上。"
    "0.3.1 起可以直接覆盖升级。使用旧签名版本的用户请先保存本机草稿，再卸载旧版并安装新版。"
)
_NEW_CAVEAT = (
    "0.3.6 版，18.8 MiB，适用于 Android 8.0 及以上。"
    "0.3.1 起可以直接覆盖升级。使用旧签名版本的用户请先保存本机草稿，再卸载旧版并安装新版。"
)
_OLD_SUMMARY = "用网站账号在手机上读论文、逛论坛、投稿审稿。在「我的」选择展示勋章，或关闭获得经验时的气泡提示。"
_NEW_SUMMARY = "用网站账号在手机上读论文、逛论坛、投稿审稿。正文阅读更稳定，保留经验气泡、勋章展示、后台提醒与桌面快捷方式。"


def upgrade() -> None:
    op.get_bind().execute(
        sa.text(
            """
            UPDATE toolbox_items
            SET url = :new_url, caveat = :new_caveat, summary = :new_summary
            WHERE slug = 'rubbish-android' AND url = :old_url
            """
        ),
        {
            "old_url": _OLD_URL,
            "new_url": _NEW_URL,
            "new_caveat": _NEW_CAVEAT,
            "new_summary": _NEW_SUMMARY,
        },
    )


def downgrade() -> None:
    op.get_bind().execute(
        sa.text(
            """
            UPDATE toolbox_items
            SET url = :old_url, caveat = :old_caveat, summary = :old_summary
            WHERE slug = 'rubbish-android' AND url = :new_url
            """
        ),
        {
            "new_url": _NEW_URL,
            "old_url": _OLD_URL,
            "old_caveat": _OLD_CAVEAT,
            "old_summary": _OLD_SUMMARY,
        },
    )
