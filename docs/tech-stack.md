# 私房食谱小程序技术选型与工程架构文档

> 关联需求文档：[requirements.md](file:///home/Graythorn/workplace/cookbook/docs/requirements.md)

## 1. 选型背景与环境约束

### 1.1 业务与运维约束
- **小程序主体与用户规模**：微信小程序**个人开发者主体**，核心用户仅主理人本人与少数好友（`< 20` 人），数据规模轻量（几十至数百道私房菜谱）。
- **成本与运维目标**：追求**免自建服务器运维、免独立域名采购、免个人 ICP 管局备案**；前期依托云开发免费环境/成长计划 0 元起步，正式版长期运行采用最低档基础套餐（`19.9 元/月` 封顶）。
- **内容生产特征**：主理人自行录入与持续改良私房菜谱，需要兼顾**桌面端键盘高效录入**与**手机端厨房跟做/好友微信点菜**。

### 1.2 本机开发环境基线
经实测，当前主力开发机环境特征如下：
- **操作系统**：原生 **Arch Linux** (`x86_64`, Rolling Release，非 WSL)
- **运行时与包管理**：`Node.js v26.13.1`、`pnpm 12.22.0`、`bun 1.4.5`、`TypeScript 6.0.3`
- **本地工具链**：`code` (VS Code)、`nvim`、`chromium`、`firefox`、`git`；**未安装官方微信开发者工具**（腾讯官方未提供原生 Linux 版）

---

## 2. 技术栈选型总览

| 技术层级 | 选定方案 | 版本 / 核心包建议 | 选型核心理由 |
| :--- | :--- | :--- | :--- |
| **跨端应用框架** | **uni-app (Vite CLI 版)** | `Vue 3.5+` + `@dcloudio/vite-plugin-uni` | 同时编译**微信小程序 (`mp-weixin`)** 与 **浏览器网页 (`h5`)**；Arch Linux 下 95% 开发时间直接用 Chromium 热更新调试 |
| **编程语言** | **TypeScript** | `TypeScript 5.x / 6.x` | 为菜谱结构、食材换算、清单聚合与云函数入参提供端到端静态类型保障 |
| **包管理与构建** | **pnpm + Vite** | `pnpm 12+` + `Vite` | 纯 ESM 轻量编译链，完美兼容滚动发行版前沿 `Node.js v26`，安装与热更新极快 |
| **状态管理** | **Pinia** | `pinia` + 自定义 `uni.storage` 持久化插件 | Composition API 风格简洁；支撑菜谱编辑草稿防丢、离线买菜清单勾选缓存 |
| **UI 与样式方案** | **UnoCSS (小程序预设) + 轻量自研业务组件** | `unocss` + `unocss-applet`（可选配 `wot-design-uni`） | 自动规避微信小程序不支持的 CSS 通配选择器，按需生成极小体积样式，方便定制厨房大字跟做卡片 |
| **后端与云服务** | **微信小程序云开发 (CloudBase)** | 云数据库 + 云存储 + 云函数 (Node.js) | 免服务器、免域名备案、天然免鉴权识别微信 `openid`、内置 `watch` 实时同步买菜勾选与内容安全接口 |
| **桌面 H5 桥接** | **本地存储适配器 / `@cloudbase/js-sdk`** | `IndexedDB / localStorage` + JSON 导入导出 | 支持 Chromium 离线零配置秒开调试，且支持在桌面浏览器敲键盘录完私房菜一键同步/导入小程序云端 |
| **测试框架** | **Vitest** | `vitest` | 针对份量缩放、文本粘贴拆解、同义词归一与买菜清单合并等核心纯函数在终端毫秒级回归验证 |
| **小程序发布 CI** | **miniprogram-ci + CloudBase CLI** | `miniprogram-ci`、`@cloudbase/cli` | 在 Arch Linux 终端一条命令生成手机微信预览二维码、上传体验版/提审版并部署云函数 |

---

## 3. 系统分层架构与双端适配设计

为彻底解除 Linux 开发环境对“微信开发者工具”和“云端网络”的强耦合，前端采用**「纯函数领域内核 + 平台/数据源双适配器」**分层架构：

```mermaid
flowchart TB
    subgraph UI["视图与交互层 (Vue 3 Pages & Components)"]
        P1["私房菜本与编辑器"]
        P2["沉浸式常亮跟做页"]
        P3["好友饭局与日常计划"]
        P4["智能买菜清单与虚拟冰箱"]
    end

    subgraph Store["状态管理层 (Pinia Stores)"]
        S1["useAuthStore (三态角色权限)"]
        S2["useRecipeStore (菜谱与草稿)"]
        S3["useMealStore (饭局与排餐)"]
        S4["useKitchenStore (清单与冰箱库存)"]
    end

    subgraph Core["纯 TypeScript 领域引擎 (src/core · 零平台依赖 · Vitest 100% 可测)"]
        C1["recipeParser (备忘录文本正则拆解)"]
        C2["portionScaler (人数份量等比换算与取整)"]
        C3["ingredientNormalizer (300+常见食材同义词与分区字典)"]
        C4["shoppingAggregator (跨菜谱食材合并与常备料抵扣)"]
        C5["fridgeMatcher (库存齐备度与临期优先排序)"]
    end

    subgraph Adapter["跨端能力与数据源适配层 (src/adapters)"]
        A1["DeviceAdapter (屏幕常亮 / 震动 / 剪贴板 / 分享)"]
        A2["RepositoryAdapter (统一 CRUD 与实时订阅接口)"]
    end

    subgraph Runtime["双端运行目标"]
        R1["微信小程序端 (wx.cloud 云数据库 + wx.* 原生 API)"]
        R2["Arch Linux Chromium H5 端 (Local IndexedDB / CloudBase Web SDK + Web WakeLock API)"]
    end

    UI --> Store
    Store --> Core
    Store --> Adapter
    Adapter --> R1
    Adapter --> R2
```

### 关键跨端能力映射表 (`DeviceAdapter`)

| 厨房核心能力 | 微信小程序端实现 (`#ifdef MP-WEIXIN`) | Chromium H5 端实现 (`#ifdef H5`) |
| :--- | :--- | :--- |
| **跟做防息屏常亮** | `wx.setKeepScreenOn({ keepScreenOn: true })` | `navigator.wakeLock?.request('screen')` |
| **计时器到点震动** | `wx.vibrateLong()` | `navigator.vibrate?.([400, 200, 400])` |
| **菜谱文本粘贴与导出** | `uni.getClipboardData` / `uni.setClipboardData` | `navigator.clipboard.readText` / 文件下载 `.json` |
| **数据读写通道** | `wx.cloud.database()` / `wx.cloud.callFunction()` | 开发态默认走本地存储种子库，支持切换 `@cloudbase/js-sdk` |

---

## 4. 工程目录与小程序分包规划

微信小程序严格限制**主包体积 `≤ 2MB`**。因此从项目初始化起即按「高频 Tab 主包 + 独立重交互分包」组织目录：

```text
cookbook/
├── docs/                          # 项目文档
│   ├── requirements.md            # 产品需求分析文档 (PRD)
│   └── tech-stack.md              # 技术选型与工程架构文档 (本文档)
├── cloudfunctions/                # 微信云开发云函数目录
│   ├── auth-space/                # 身份识别(主理人/好友口令核销/访客态)
│   └── content-Guard/             # 封装 msgSecCheck / mediaCheckAsync 安全校验
├── scripts/                       # Arch Linux 命令行辅助脚本
│   ├── mp-preview.mjs             # 调用 miniprogram-ci 在终端打印真机预览二维码
│   └── mp-upload.mjs              # 一键上传小程序体验版/提审版并输出体积报告
├── src/
│   ├── core/                      # 【核心】零平台依赖的纯 TS 领域引擎与食材字典
│   │   ├── dict/ingredients.ts    # 常见食材同义词、默认保鲜期与商超分区静态字典
│   │   ├── parser.ts              # 备忘录菜谱文本智能解析器
│   │   ├── scaler.ts              # 动态份量换算器
│   │   ├── aggregator.ts          # 买菜清单合并器
│   │   └── matcher.ts             # 冰箱库存菜谱匹配器
│   ├── adapters/                  # 跨端设备 API 与数据源(CloudBase / Local)适配器
│   ├── stores/                    # Pinia 状态仓库
│   ├── components/                # 通用轻量组件 (RecipeCard, FloatingTimer 等)
│   ├── pages/                     # 【主包】仅放底部 4 个高频一级 Tab 页 (< 1MB)
│   │   ├── recipes/index.vue      # Tab 1: 私房菜本首页
│   │   ├── events/index.vue       # Tab 2: 点菜与饭局
│   │   ├── kitchen/index.vue      # Tab 3: 买菜清单与冰箱
│   │   └── manage/index.vue       # Tab 4: 厨房管理
│   ├── pages-recipe/              # 【分包 A】菜谱详情、沉浸常亮跟做页、新建/粘贴编辑器
│   ├── pages-event/               # 【分包 B】好友聚餐点菜详情、周计划排期、海报生成
│   ├── static/                    # 极简 TabBar 图标 (大图统一走云存储 CDN 或 SVG 内联)
│   ├── App.vue
│   ├── main.ts
│   ├── manifest.json              # uni-app 应用与微信小程序 AppID 配置
│   └── pages.json                 # 路由、TabBar 与 subPackages 分包配置
├── tests/                         # Vitest 核心引擎单元测试
├── package.json
├── pnpm-lock.yaml
├── tsconfig.json
└── vite.config.ts
```

> [!IMPORTANT]
> **主包瘦身铁律**：禁止在 `src/static/` 中存放大尺寸菜谱示例图片或自定义字体包！内置的 6 道提审示例菜配图统一托管在云存储 CDN（或使用轻量 SVG/渐变占位卡片），确保主包编译产物稳定控制在 `500KB ~ 900KB`，实现微信冷启动秒开。

---

## 5. Arch Linux 本机开发、调试与上线全流程

无需在 Arch Linux 上折腾卡顿的 Wine/移植版模拟器，标准研发闭环如下：

```mermaid
flowchart LR
    Step1["1. 编码与单测 (VS Code / Neovim + Vitest)"] --> Step2["2. 界面实时联调 (pnpm dev:h5 + Chromium 手机模式)"]
    Step2 --> Step3["3. 编译小程序包 (pnpm build:mp-weixin)"]
    Step3 --> Step4["4. 终端扫码真机预览 (pnpm mp:preview 手机微信扫码)"]
    Step4 --> Step5["5. 一键发版提审 (pnpm mp:upload + 微信公众平台提交)"]
```

### 一次性云环境与密钥配置准备（仅首次需要）
1. **获取 AppID 与代码上传密钥**：
   - 登录 [微信公众平台](https://mp.weixin.qq.com/) 注册个人小程序，获取 `AppID`。
   - 在「开发管理 ➔ 开发设置 ➔ 小程序代码上传」生成 `private.wx****.key` 私钥文件（放入本地 `.secrets/` 并加入 `.gitignore`），开启 IP 白名单（或临时关闭白名单限制），即可解锁 Arch Linux 终端 `miniprogram-ci` 扫码预览与上传能力。
2. **开通微信云开发环境**：
   - 仅首次开通环境时，可通过 [腾讯云开发 CloudBase 控制台](https://console.cloud.tencent.com/tcb)（或临时使用一次 AUR `wechat-devtools-bin` 点击开通）拿到环境 ID `env-xxxx`。
   - 后续数据库集合创建、安全规则配置与云函数部署，均可通过 `@cloudbase/cli` (`tcb fn deploy`) 在 Arch Linux 终端完成。

---

## 6. 关键架构决策记录 (ADR)

### ADR-01：选用 `uni-app (Vue 3 + Vite)` 而非微信原生或 `Taro`
- **背景**：开发机为 Arch Linux + 前沿 `Node.js v26`，无官方微信开发者工具，且主理人需自行录入一批私房菜谱。
- **决策**：采用 Vite 驱动的 `uni-app` + `Vue 3` + `pnpm`。
- **收益**：① 摆脱对微信开发者工具的日常依赖，Chromium H5 热更新极快；② 纯 ESM 构建链避开 `Taro` 部分底层 Rust/SWC 插件在 `Node v26` 下的二进制兼容风险；③ 附赠桌面网页端，方便在电脑浏览器用键盘和剪贴板快速批量录入私房菜。

### ADR-02：选用微信小程序云开发 (`CloudBase`) 而非自建服务器或第三方云
- **背景**：个人主体小程序，用户仅本人和几个朋友（`< 20` 人），希望免除域名购买、ICP 备案与微信合法域名折腾。
- **决策**：使用微信原生云开发（文档数据库 + 云存储 + 云函数）。
- **收益**：免除耗时 1~2 周的个人域名 ICP 备案与 HTTPS 证书维护；免配置 `request` 合法域名白名单；天然通过 `wxContext.OPENID` 完成防伪造身份鉴权，直接调用 `msgSecCheck` 满足提审要求，且自带 `db.watch()` 实现好友买菜实时同步勾选。
- **计费规划与账单安全护栏**：
  1. **前期 0 元策略**：开发期或仅使用微信「体验版」（上限 15 名体验成员）不点正式发布时，免费环境无需续费；正式上线前优先报名微信后台「AI 应用及线上工具小程序成长计划」领取 **6 个月免费个人版环境**（否则普通免费环境在正式发布 15 天后到期）。
  2. **长期封顶护栏**：免费期满转入个人基础套餐（`19.9 元/月`，含 40,000 资源点/月，远超 20 人日常消耗），并在控制台**保持关闭「超限按量付费」**，从机制上杜绝任何异常刷量导致的超额账单。

### ADR-03：将食材字典、换算、解析与合并抽离为纯 TS 内核 (`src/core/`)
- **背景**：份量缩放、备忘录文本拆解、同义词合并（西红柿=番茄）和冰箱齐备度计算是本产品的灵魂逻辑，若散落在 Vue 组件或云函数中极难维护与测试。
- **决策**：所有核心计算逻辑零平台 API 依赖，统一收口在 `src/core/` 并配套 `Vitest` 单测；300+ 高频家常食材同义词字典以轻量静态模块内置。
- **收益**：毫秒级本地运算无需网络往返，H5 与小程序双端行为 100% 一致，修改规则时 `pnpm test` 1 秒即可验证不出错。
