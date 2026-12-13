"""Point the official Android entry at the 0.3.4 offline/draft update.

Revision ID: 127_toolbox_android_034
Revises: 126_toolbox_android_033
"""

import sqlalchemy as sa

from alembic import op

revision = "127_toolbox_android_034"
down_revision = "126_toolbox_android_033"
branch_labels = None
depends_on = None

_OLD_URL = "https://rubbish.argjiemi.cn/assets/android/Rubbish-Android-0.3.3.apk"
_NEW_URL = "https://rubbish.argjiemi.cn/assets/android/Rubbish-Android-0.3.4.apk"
_OLD_CAVEAT = (
    "0.3.3 版，18.8 MiB，适用于 Android 8.0 及以上。"
    "沿用 0.3.1 发布密钥，可直接覆盖升级；注册按钮不再因表单未填完而置灰，缺项会在点击后提示。"
)
_NEW_CAVEAT = (
    "0.3.4 版，18.8 MiB，适用于 Android 8.0 及以上。"
    "沿用 0.3.1 发布密钥，可直接覆盖升级；新增断网横幅、TalkBack 换页播报与冷启动可恢复的论坛草稿。"
)
_OLD_SUMMARY = "用网站账号在手机上读论文、逛论坛、投稿审稿；注册缺项会直接提示，后台未读提醒与四个桌面快捷方式保留。"
_NEW_SUMMARY = "用网站账号在手机上读论文、逛论坛、投稿审稿；断网有提示，论坛草稿可恢复，后台未读提醒与四个桌面快捷方式保留。"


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
