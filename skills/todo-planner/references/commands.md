# 待办命令协议

命令的参数均为一个 JSON 对象。成功 `ok:true`，写入有 rev 和 results。出错非零退出，不要报告已写入。

- `context` 未完成任务、清单、标签、profile、rev、now。`list` 含已完成、放弃和垃圾桶；两者可按 search、tag、projectId 过滤。`get` 用 `{"id":"任务ID"}`。已有 dueDate 是本机时间对应的 Unix 毫秒。
- `apply` 一次提交 `{"rev":12,"actions":[{"op":"project.add","name":"课程","ref":"p"},{"op":"add","ref":"a","projectId":"$p","title":"完成第1章练习","content":"做完10道题并标记错因","due":"2027-01-02T19:00","minutes":40,"priority":2,"tags":["数学"],"remind":[10]},{"op":"add","parentId":"$a","title":"闭卷复述公式"}]}`。日期仅为格式例子。1–100 条，按顺序引用本批先前新增对象，或用已有真实 ID。整批成功或整批取消。
- 单条操作也可直接以 op 为命令，参数去掉 op。`add` 必填 title，`update` 必填 id 且只提供改动项。可选字段 title、content、minutes（1–1440）、priority（3 紧急重要、2 重要不紧急、1 紧急不重要、0 均否）、tags 字符串数组、projectId、parentId（一级子任务）、pinned 布尔、due（本地 YYYY-MM-DD 或 YYYY-MM-DDTHH:mm，null 清除）、remind（提前分钟数组，[] 清除）、repeat（如 {"freq":"WEEKLY","byDay":[1,3]}，周日为0；可用 DAILY/WEEKDAY/WEEKLY/MONTHLY/YEARLY，interval 为正整数，null 清除）。改期附 reason 原话。
- `done` 完成、`reopen` 重新打开、`abandon` 放弃、`delete` 移入垃圾桶、`restore` 恢复，均传 id。`feedback` 传 id 和 reason 只记录反馈。仅在明确要求时删除。
- `project.add`、`tag.add` 传 name 和可选 color（#RRGGBB）。`project.update` 传 id 和 name/color/closed；`project.delete` 传 id（清单内任务一同移入垃圾桶）。`tag.rename` 传 name 和 newName，`tag.delete` 传 name。
- `history` 传 {"days":30} 查看该时段的 events（from、to、source、reason）、focus、reviews 和当前 profile。`review` 单独提交 {"rev":12,"summary":"依据和变化","profile":"完整个人规划偏好"}，不得放进 actions；历史保留最近5000条变动和100次复盘。
- `reset` 仅在用户明确要求清空/初始化案例数据时使用，传 `{"confirm":true}`；会清空任务、非收集箱清单、标签、番茄记录、过滤器和规划历史，只保留收集箱与应用设置。
