# 私房食谱小程序 (Private Cookbook Mini-Program)

个人开发者与几位好友私享的**私房菜数字管家 & 聚餐互动点菜助手**，基于 `uni-app (Vue 3 + Vite + TypeScript)` + `Pinia` + `UnoCSS` + `微信云开发 (CloudBase)` 构建，专为 **Arch Linux** 无官方微信开发者工具环境优化。

## 项目文档
- 产品需求分析文档：[docs/requirements.md](./docs/requirements.md)
- 技术选型与工程架构：[docs/tech-stack.md](./docs/tech-stack.md)

## 快速启动（Arch Linux 本地研发）

```bash
# 1. 安装依赖
pnpm install

# 2. 运行核心领域引擎单元测试 (份量换算 / 文本拆解 / 同义词合并 / 冰箱配菜)
pnpm test

# 3. TypeScript 静态类型检查
pnpm typecheck

# 4. 启动 Chromium H5 本地热更新开发服务器（开启浏览器手机模拟视图调试）
pnpm dev:h5

# 5. 编译微信小程序生产产物 (输出至 dist/build/mp-weixin)
pnpm build:mp-weixin
```

## 真机扫码预览与上传提审（无需打开微信开发者工具）

1. 复制 `.env.example` 为 `.env.local`，填入微信小程序 `VITE_MP_APPID` 与云开发环境 `VITE_CLOUDBASE_ENV_ID`（同步填入 `src/manifest.json` 的 `mp-weixin.appid`）。
2. 将微信公众平台下载的代码上传私钥放入 `.secrets/private.<appid>.key`。
3. 在终端执行：
   ```bash
   pnpm build:mp-weixin
   VITE_MP_APPID=wx你的AppID pnpm mp:preview   # 终端直接打印二维码，手机微信扫码体验
   VITE_MP_APPID=wx你的AppID pnpm mp:upload    # 一键上传体验版/提审版
   ```
