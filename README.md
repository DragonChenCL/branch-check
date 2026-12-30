# branch-check — BranchRehearsal 核心库（MoonBit）

互动短剧分支一致性检查工具。HTML demo 只是演示层，核心逻辑在本仓库用
MoonBit 实现，可独立编译、测试、复用。

演示：https://bc.dcqrr.top/ （仓库内 `index.html` / `demo-c.html`）

## 它查什么

- **因果断裂（CausalBreak）**：某条路径到达需要道具的节点时，路径上从未
  获得该道具。例如《雾港回声》B 路径没拿黄铜钥匙就开塔门。
- **不可达节点（Unreachable）**：从起点沿分支走不到的节点。
- **死路（DeadEnd）**：非结局节点却没有出边。
- **未知节点（UnknownNode）**：边指向不存在的节点。

健康分：100 起扣，因果断裂 -20，其余问题 -10，下限 0。

## 示例：《雾港回声》

6 节点、2 条路径。A 路径登灯塔拿黄铜钥匙，B 路径走小巷直达塔门。

```
$ moon run cmd/main
== Fog Harbor Echo (before fix) ==
health=80 reachable=6/6 issues=1
- [CausalBreak] tower-door: path reaches "Tower Door" without item "brass-key" | fix: grant "brass-key" on every path to "Tower Door", or drop the gate

== Fog Harbor Echo (after fix) ==
health=100 reachable=6/6 issues=0
```

修复方式：让小巷也产出黄铜钥匙（或去掉塔门门槛），复检健康分 80 → 100。

## 用法

```moonbit
let report = @lib.check(@lib.fog_harbor_echo())
println(@lib.render_report(report))
```

自定义剧本：构造 `Graph { start_id, nodes, edges }`，节点字段
`id / title / gives / requires / is_ending`，边字段 `from_id / to_id / label`，
调用 `check(graph)` 得到 `Report { issues, health, reachable_count, node_count }`，
每条 `Issue` 带 `detail` 与修复建议 `fix`。

## 开发

```bash
# 安装 MoonBit 工具链
curl -fsSL https://cli.moonbitlang.com/install/unix.sh | bash

moon check        # 类型检查
moon test         # 6 个测试：因果断裂、修复、不可达、死路、未知节点、评分下限
moon run cmd/main # 运行雾港回声示例
```

## 结构

- `branch_check.mbt` — 核心库（数据结构、路径道具追踪、检查、评分、示例）
- `branch_check_wbtest.mbt` — 测试
- `cmd/main/main.mbt` — CLI 示例
- `index.html` / `demo-c.html` — 可视化演示（演示层，非核心逻辑）
- `proposal.pdf` — 项目方案（申报材料）

## 验收记录

- 2026-12-30：`moon check` 通过（0 警告 0 错误），`moon test` 6/6 通过，
  `moon run cmd/main` 输出健康分 80 → 修复后 100。工具链 moon
  0.1.20261218 / moonc v1.0.0-rc3。
