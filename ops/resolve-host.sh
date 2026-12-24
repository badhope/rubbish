#!/usr/bin/env bash
# shellcheck shell=bash
# 解析发布/运维脚本的 SSH 目标：优先 HOST，其次 RUBBISH_RELEASE_HOST，
# 再读取本机私有配置文件 ~/.config/rubbish-release.env 或 /etc/rubbish-release.env。
# 公开仓不保存生产主机地址与账号；本地配置示例：
#   HOST=user@host
if [ -z "${HOST:-}" ] && [ -n "${RUBBISH_RELEASE_HOST:-}" ]; then
  HOST="$RUBBISH_RELEASE_HOST"
fi
if [ -z "${HOST:-}" ]; then
  for _rubbish_env in "${RUBBISH_RELEASE_ENV:-}" "$HOME/.config/rubbish-release.env" "/etc/rubbish-release.env"; do
    if [ -n "$_rubbish_env" ] && [ -f "$_rubbish_env" ]; then
      # shellcheck disable=SC1090
      . "$_rubbish_env"
      break
    fi
  done
  unset _rubbish_env
fi
if [ -z "${HOST:-}" ]; then
  echo "HOST_NOT_SET：请设置 HOST=user@host，或写入 ~/.config/rubbish-release.env" >&2
  exit 1
fi