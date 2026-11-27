# 私房食谱小程序 (Private Cookbook Mini-Program)

个人厨房主理人专属的**私房菜数字管家 & 微信群聚餐点菜助手**，基于 `uni-app (Vue 3 + Vite + TypeScript)` + `Pinia` + `UnoCSS` + `腾讯云 CloudBase (PostgreSQL + 云函数 HTTP 网关)` 构建，专为 **Arch Linux**（无官方微信开发者工具）研发与终端一键上线工作流打造。

## 项目文档索引
- 产品需求分析文档：[docs/requirements.md](./docs/requirements.md)
- 技术选型与工程架构：[docs/tech-stack.md](./docs/tech-stack.md)
- **微信小程序编译、上传与正式上线全流程手册**：[docs/deploy-guide.md](./docs/deploy-guide.md)

## 本地研发常用命令

```bash
# 1. 安装依赖
pnpm install

# 2. 运行核心领域引擎单元测试 (份量换算 / 文本拆解 / 同义词合并 / 忌口碰撞 / 权限隔离)
pnpm test

# 3. TypeScript 静态类型检查
pnpm typecheck

# 4. 启动本地 H5 热更新预览服务 (http://localhost:5173/)
pnpm dev:h5

# 5. 编译微信小程序生产产物 (输出至 dist/build/mp-weixin)
pnpm build:mp-weixin
```

## 终端一键预览、部署与发版

1. 复制 `.env.example` 为 `.env.local`，填入 `VITE_MP_APPID`、`VITE_CLOUDBASE_ENV_ID` 与 `VITE_CLOUDBASE_HTTP_URL`。
2. 将微信公众平台下载的代码上传私钥放入 `.secrets/private.<appid>.key`。
3. 执行发布命令（完整提审、备案与排错说明详见 [docs/deploy-guide.md](./docs/deploy-guide.md)）：
   ```bash
   pnpm cf:deploy              # 按需更新部署 CloudBase 云函数
   pnpm build:mp-weixin        # 编译小程序生产包
   pnpm mp:preview             # 终端生成真机扫码预览二维码
   pnpm mp:upload              # 一键上传至微信公众平台版本管理
   ```
