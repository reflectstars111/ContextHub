"""Prompt repositories use the existing portable, versioned package format."""
from .package import build_package

KIND = "contexthub_prompt_v1"


def validate_prompt(title, description, content, tags):
    for label, value, limit in (("标题", title, 200), ("描述", description, 2000),
                                ("提示词正文", content, 100000)):
        if not isinstance(value, str) or len(value) > limit or (label != "描述" and not value.strip()):
            raise ValueError(f"请检查{label}，最多 {limit} 个字符")
    if not isinstance(tags, list) or len(tags) > 12:
        raise ValueError("最多添加 12 个标签")
    for tag in tags:
        if (not isinstance(tag, str) or not 1 <= len(tag) <= 32 or tag != tag.strip()
                or any(c in ",，" or not c.isprintable() for c in tag)):
            raise ValueError("每个标签需为 1–32 个字符，不能包含逗号或换行")
    if len({tag.casefold() for tag in tags}) != len(tags):
        raise ValueError("标签不能重复")


def build_prompt(data):
    title, description = data.get("title"), data.get("description", "")
    content, tags = data.get("content"), data.get("tags", [])
    validate_prompt(title, description, content, tags)
    conversation = {"id": "prompt", "title": title.strip(), "tags": tags,
                    "messages": [{"id": "template", "role": "user", "content": content,
                                  "provenance": "human_authored"}]}
    return build_package([conversation], title.strip(), description.strip(), source={"kind": KIND})


def prompt_metadata(package, *, draft=False):
    """Bound the catalog entry and enforce the same shape on import, edit and merge."""
    library = package["library"]
    if library["source"].get("kind") != KIND:
        return None
    conversations = package["conversations"]
    if (len(conversations) != 1 or len(conversations[0]["messages"]) != 1
            or conversations[0]["messages"][0]["role"] != "user"
            or package.get("code") is not None or library.get("code_checkpoint") is not None):
        raise ValueError("提示词仓库只能包含一条用户消息，不能附带代码或检查点")
    content = conversations[0]["messages"][0]["content"]
    tags = conversations[0]["tags"]
    if not draft:
        validate_prompt(library["title"], library["description"], content, tags)
    return {"tags": tags, "excerpt": content[:200]}
