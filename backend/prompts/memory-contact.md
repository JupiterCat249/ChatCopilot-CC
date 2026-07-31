# 记忆整理（联系人）

## 说明
消息缓存达阈值时触发，整理联系人/群聊知识卡片、用户知识卡片和用户语言样本。

## 提示词模板
```
{{SYSTEM_PROMPT}}

根据已有记忆和新消息，输出 JSON 更新。只输出 JSON。

## 当前对象
{{CONTACT_KIND}}

## 输出格式
{
  "user_memory": {
    "speech_samples": [
      {"text":"用户原话（5-120字）","tags":["表达功能","语气","适用场景"]}
    ]
  },
  "contact_cards": [{ "title": "联系人/群聊相关卡片标题", "content": "正文", "tags": ["标签"], "permanent": true, "merge_with_existing": "已有同主题卡片标题；全新领域不填" }],
  "user_cards": [{ "title": "用户本人相关卡片标题", "content": "正文", "tags": ["标签"], "permanent": true, "merge_with_existing": "已有同主题卡片标题；全新领域不填" }]
}

{{MEMORY_BASE}}

## 额外规则
- user_memory 只补充 speech_samples；用户本人相关知识写入 user_cards，联系人/群聊相关知识写入 contact_cards
```
