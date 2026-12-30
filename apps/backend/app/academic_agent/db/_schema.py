"""SI6 学术助手 SQLite 表结构：只保留对话、记忆、附件、用户与设置。"""

from __future__ import annotations

SCHEMA = """
CREATE TABLE IF NOT EXISTS settings (
    user_id INTEGER NOT NULL DEFAULT 0,
    key   TEXT NOT NULL,
    value TEXT NOT NULL,
    PRIMARY KEY (user_id, key)
);
CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    display_name  TEXT NOT NULL DEFAULT '',
    role          TEXT NOT NULL DEFAULT 'user',
    disabled      INTEGER NOT NULL DEFAULT 0,
    last_login    TEXT NOT NULL DEFAULT '',
    created_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);
CREATE TABLE IF NOT EXISTS runs (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id          INTEGER NOT NULL DEFAULT 0,
    thread_id        TEXT NOT NULL,
    question         TEXT NOT NULL,
    answer           TEXT NOT NULL,
    level            TEXT NOT NULL DEFAULT '',
    flags_json       TEXT NOT NULL DEFAULT '[]',
    created_at       TEXT NOT NULL,
    route            TEXT NOT NULL DEFAULT '',
    llm              TEXT NOT NULL DEFAULT '',
    route_reason     TEXT NOT NULL DEFAULT '',
    tools            TEXT NOT NULL DEFAULT '',
    actions          TEXT NOT NULL DEFAULT '[]',
    attachments_json TEXT NOT NULL DEFAULT '[]',
    tokens_in        INTEGER NOT NULL DEFAULT 0,
    tokens_out       INTEGER NOT NULL DEFAULT 0,
    sources_json     TEXT NOT NULL DEFAULT '[]',
    steps_json       TEXT NOT NULL DEFAULT '[]',
    feedback_rating  INTEGER NOT NULL DEFAULT 0,
    feedback_reason  TEXT NOT NULL DEFAULT '',
    feedback_at      TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_runs_user_thread ON runs(user_id, thread_id, id);
CREATE TABLE IF NOT EXISTS sessions (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL DEFAULT 0,
    thread_id  TEXT NOT NULL,
    title      TEXT NOT NULL DEFAULT '新会话',
    pinned     INTEGER NOT NULL DEFAULT 0,
    archived   INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (user_id, thread_id)
);
CREATE TABLE IF NOT EXISTS user_memory (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL DEFAULT 0,
    content    TEXT NOT NULL,
    kind       TEXT NOT NULL DEFAULT 'fact',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    last_used  TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_memory_user ON user_memory(user_id, updated_at DESC);
CREATE TABLE IF NOT EXISTS reflections (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER NOT NULL DEFAULT 0,
    tool        TEXT NOT NULL,
    args_json   TEXT NOT NULL DEFAULT '{}',
    error       TEXT NOT NULL DEFAULT '',
    lesson      TEXT NOT NULL DEFAULT '',
    created_at  TEXT NOT NULL,
    resolved_at TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS attachments (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL DEFAULT 0,
    filename   TEXT NOT NULL,
    kind       TEXT NOT NULL DEFAULT 'text',
    size       INTEGER NOT NULL DEFAULT 0,
    content    TEXT NOT NULL DEFAULT '',
    mime       TEXT NOT NULL DEFAULT '',
    data       TEXT NOT NULL DEFAULT '',
    indexed    INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_attachments_user ON attachments(user_id, created_at DESC);
CREATE TABLE IF NOT EXISTS audit_logs (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER NOT NULL DEFAULT 0,
    ts          TEXT NOT NULL,
    action      TEXT NOT NULL,
    method      TEXT NOT NULL,
    path        TEXT NOT NULL,
    status      INTEGER NOT NULL,
    actor       TEXT NOT NULL DEFAULT '',
    detail      TEXT NOT NULL DEFAULT '',
    duration_ms INTEGER NOT NULL DEFAULT 0,
    prev_hash   TEXT NOT NULL DEFAULT '',
    entry_hash  TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_audit_ts ON audit_logs(ts DESC);
CREATE TABLE IF NOT EXISTS pending_actions (
    user_id    INTEGER NOT NULL DEFAULT 0,
    token      TEXT NOT NULL,
    tool_name  TEXT NOT NULL,
    args       TEXT NOT NULL,
    summary    TEXT NOT NULL,
    lang       TEXT NOT NULL DEFAULT 'zh',
    status     TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    PRIMARY KEY (user_id, token)
);
CREATE TABLE IF NOT EXISTS conversation_summary (
    user_id    INTEGER NOT NULL DEFAULT 0,
    thread_id  TEXT NOT NULL,
    summary    TEXT NOT NULL,
    source     TEXT NOT NULL DEFAULT 'llm',
    covered_to INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (user_id, thread_id)
);
CREATE TABLE IF NOT EXISTS conversation_shares (
    token      TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL DEFAULT 0,
    thread_id  TEXT NOT NULL,
    title      TEXT NOT NULL DEFAULT '',
    runs_json  TEXT NOT NULL DEFAULT '[]',
    expires_at TEXT NOT NULL,
    revoked_at TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_conversation_shares_user ON conversation_shares(user_id, created_at DESC);
CREATE TABLE IF NOT EXISTS chat_projects (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id          INTEGER NOT NULL,
    name             TEXT NOT NULL,
    instructions     TEXT NOT NULL DEFAULT '',
    attachments_json TEXT NOT NULL DEFAULT '[]',
    memories_json    TEXT NOT NULL DEFAULT '[]',
    created_at       TEXT NOT NULL,
    updated_at       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chat_projects_user ON chat_projects(user_id, updated_at);
CREATE TABLE IF NOT EXISTS thread_projects (
    user_id          INTEGER NOT NULL,
    thread_id        TEXT NOT NULL,
    project_id       INTEGER,
    instructions     TEXT NOT NULL DEFAULT '',
    attachments_json TEXT NOT NULL DEFAULT '[]',
    memories_json    TEXT NOT NULL DEFAULT '[]',
    updated_at       TEXT NOT NULL,
    PRIMARY KEY (user_id, thread_id)
);
CREATE TABLE IF NOT EXISTS vault_keys (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    key_name   TEXT UNIQUE NOT NULL,
    enc_key    TEXT NOT NULL,
    kdf_salt   TEXT NOT NULL,
    kdf_iters  INTEGER NOT NULL,
    created_at TEXT NOT NULL
);
"""

DEFAULT_SETTINGS: dict[str, str] = {
    "ai_enabled": "on",
    "ai_base_url": "",
    "ai_api_key": "",
    "ai_model": "",
    "knowledge_enabled": "on",
    "agent_reflect": "on",
    "agent_tool_turns": "10",
    "agent_context_tokens": "16000",
    "custom_system_prompt": "",
    "enabled_models": "",
}
