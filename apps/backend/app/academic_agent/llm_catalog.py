"""模型目录：设置页展示的精选清单与默认点亮项（纯数据，无外部依赖）。

内置国内常用且可直连的 OpenAI 兼容端点预设（DeepSeek / 通义千问）。
"""

from __future__ import annotations


def model_catalog() -> list[dict[str, str]]:
    """返回模型目录（国内常用 OpenAI 兼容端点预设）。"""
    return [
        {
            "id": "deepseek-chat",
            "name": "DeepSeek Chat",
            "provider": "DeepSeek",
            "base": "https://api.deepseek.com/v1",
            "model": "deepseek-chat",
        },
        {
            "id": "deepseek-reasoner",
            "name": "DeepSeek Reasoner（深度思考）",
            "provider": "DeepSeek",
            "base": "https://api.deepseek.com/v1",
            "model": "deepseek-reasoner",
        },
        {
            "id": "qwen-plus",
            "name": "通义千问 Plus",
            "provider": "通义",
            "base": "https://dashscope.aliyuncs.com/compatible-mode/v1",
            "model": "qwen-plus",
        },
        {
            "id": "qwen-max",
            "name": "通义千问 Max",
            "provider": "通义",
            "base": "https://dashscope.aliyuncs.com/compatible-mode/v1",
            "model": "qwen-max",
        },
    ]


def default_enabled_models() -> list[str]:
    """默认模型清单。"""
    return ["deepseek-chat", "deepseek-reasoner", "qwen-plus", "qwen-max"]


# LiteLLM 的 provider/model 前缀映射（通义/豆包/聚合端点走 openai 兼容通道）
_PROVIDER_PREFIX: dict[str, str] = {
    "openai": "openai",
    "deepseek": "deepseek",
    "anthropic": "anthropic",
    "gemini": "gemini",
    "qwen": "openai",  # 通义千问 OpenAI 兼容 → 用 openai provider + 自定义 base_url
    "doubao": "openai",  # 豆包 OpenAI 兼容 → 用 openai provider + 自定义 base_url
}
