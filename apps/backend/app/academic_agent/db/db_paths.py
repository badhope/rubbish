"""数据库路径解析：数据目录与库文件位置。

嵌入模式下由宿主设置 ``RUBBISH_ACADEMIC_DATA_DIR`` 指向 Rubbish 存储目录下的
``academic-agent`` 子目录；独立运行时默认落在 ``backend/data``。
"""

from __future__ import annotations

from pathlib import Path

from ..compat_env import getenv
from ..logging_utils import get_logger


def data_dir() -> Path:
    """运行期数据目录，可用 ``RUBBISH_ACADEMIC_DATA_DIR`` 覆盖。"""
    raw = getenv("RUBBISH_ACADEMIC_DATA_DIR").strip()
    if raw:
        path = Path(raw).expanduser()
        if not path.is_absolute():
            path = (Path.cwd() / path).resolve()
        from ..pathguard import assert_not_protected

        assert_not_protected(path, operation="把数据目录指向")
    else:
        path = Path(__file__).resolve().parent.parent.parent / "data"
    path.mkdir(parents=True, exist_ok=True)
    return path


def _resolve_db_path() -> Path:
    """解析数据库路径：``RUBBISH_ACADEMIC_DB_PATH`` 优先，否则使用数据目录。"""
    raw = getenv("RUBBISH_ACADEMIC_DB_PATH").strip()
    if not raw:
        return data_dir() / "academic.db"
    path = Path(raw).expanduser()
    if not path.is_absolute():
        path = (Path.cwd() / path).resolve()
    from ..pathguard import assert_not_protected

    assert_not_protected(path, operation="把数据库放到")
    path.parent.mkdir(parents=True, exist_ok=True)
    return path


DB_PATH = _resolve_db_path()
