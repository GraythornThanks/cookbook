# 微信小程序编译、上传与正式上线全流程指南

> 适用环境：**Arch Linux（或任意无官方微信开发者工具的桌面环境）** + `uni-app` + `miniprogram-ci` + `腾讯云 CloudBase (PostgreSQL + HTTP 网关)`

---

## 一、 日常改完代码后的上线发版流程（最常用 · 5 步搞定）

每次在本地完成功能修改或样式调整后，按以下顺序即可发布到微信小程序线上：

```mermaid
flowchart LR
    A["1. 本地检查与测试"] --> B["2. 部署云函数(按需)"]
    B --> C["3. 升级版本号并编译"]
    C --> D["4. 终端一键上传代码包"]
    D --> E["5. 微信后台设为体验版 / 提交审核发布"]
```

### 第 1 步：运行静态类型检查与单元测试
确保核心换算、忌口碰撞与权限隔离逻辑无误：
```bash
pnpm typecheck && pnpm test
```

### 第 2 步：（仅修改过 `cloudfunctions/` 时执行）同步部署云函数
若本次改动仅涉及前端 `src/` 页面，可跳过本步；若修改了 `cloudfunctions/kitchen-sync/`：
```bash
# 首次或登录态过期时先执行一次扫码登录：pnpm cf:login
pnpm exec tcb fn deploy kitchen-sync -e cookbook-d6gsehp09c929ba9c --install-dependency true --force
```

### 第 3 步：递增版本号
打开 `package.json` 与 `src/manifest.json`，将版本号递增（例如 `0.2.1` ➔ `0.2.2`，`versionCode` `201` ➔ `202`），方便在微信后台区分不同构建批次。

### 第 4 步：编译微信小程序包并上传
```bash
# 1. 编译生成生产级小程序包（输出至 dist/build/mp-weixin）
pnpm build:mp-weixin

# 2.（可选）在终端生成真机预览二维码，自己先用手机微信扫一下验收
pnpm mp:preview
# 若希望输出高清二维码图片文件：
node scripts/mp-preview.mjs --qr-out ./dist/preview-qr.jpg

# 3. 一键上传代码包至微信公众平台「版本管理 -> 开发版本」
pnpm mp:upload
```
> 上传成功后，终端会输出主包（`__APP__`）与各分包（`/pages-recipe/`、`/pages-event/`）的体积报告（注意微信小程序单包上限为 `2MB`，当前整包约 `400KB`）。

### 第 5 步：在微信公众平台切换「体验版」或「正式上线」
登录 [微信公众平台 (mp.weixin.qq.com)](https://mp.weixin.qq.com/) ➔ 左侧菜单 **管理 ➔ 版本管理**：

1. **方式 A：快速开启「体验版」（无需等待审核，立即可用）**
   - 在底部 **「开发版本」** 找到刚刚上传的最新版本号，点击右侧下拉箭头选择 **「选为体验版」**。
   - 若有新朋友需要点击群卡片点菜（在正式版上线前），在左侧 **管理 ➔ 成员管理 ➔ 体验成员** 添加好友微信号即可（个人主体上限 15 人）。
2. **方式 B：发布「正式线上版」（全微信群友免加白名单，点开卡片直接点菜）**
   - 在 **「开发版本」** 右侧点击 **「提交审核」**：
     - 功能页面保持默认，**无需填写测试账号密码**（未登录的微信审核员打开小程序会自动进入 `guest` 访客模式，完整浏览内置的 8 道精选公开家常菜与常亮计时跟做功能）。
     - 版本描述简要填写本次更新内容（如：`个人备忘食谱整理与家庭备菜清单工具优化`）。
   - **重要最后一步（手动发布）**：微信官方审核通过后（通常几小时至 1 个工作日，微信公众平台助手会发手机通知），**不会自动上线**——需再次进入 **版本管理 ➔ 审核版本**，点击 **「提交发布」** 按钮，几分钟内全网正式生效！

---

## 二、 首次上线前必做的一次性平台合规配置清单

如果你是新注册的小程序账号，第一次点击「提交审核 / 发布正式版」前，请确认微信公众平台已完成以下 4 项基础设置：

| 检查项 | 操作路径（mp.weixin.qq.com） | 配置要点 |
| :--- | :--- | :--- |
| **1. 基本资料与类目** | **设置 ➔ 基本设置** | 上传正方形 PNG 头像（仓库内置 `docs/assets/mp-avatar.png`）；服务类目推荐选择个人主体免资质的 **《工具 - 备忘录》** 或 **《生活服务 - 生活助手》**。 |
| **2. 服务器合法域名** | **开发管理 ➔ 开发设置 ➔ 服务器域名** | 在 **`request合法域名`** 中填入 CloudBase HTTP 网关根域名（如 `https://cookbook-d6gsehp09c929ba9c.service.tcloudbase.com`）。 |
| **3. 小程序 ICP 备案** | **首页顶部横幅 / 设置 ➔ 小程序备案** | 中国大陆新规要求首次发正式版前必须完成备案（个人主体免费）：按指引在手机端上传身份证、人脸核身，并在收到工信部核验短信 24 小时内前往工信部网站填入短信验证码。 |
| **4. 用户隐私保护指引** | **设置 ➔ 基本设置 ➔ 用户隐私保护指引** | 提审时若提示完善隐私协议，勾选声明使用了 **「收集你选中的照片或视频信息（用于自主上传菜谱成品配图）」** 与 **「剪切板（用于导出备份及复制采购清单）」** 保存即可。 |

---

## 三、 换新电脑 / 从零恢复本地上传与云端环境指南

克隆本仓库到一台新机器后，由于敏感密钥（`.env.local` 与 `.secrets/*.key`）已被 `.gitignore` 安全排除，只需恢复以下两处本地文件即可继续研发与发版：

### 1. 恢复 `.env.local`
复制 `.env.example` 为 `.env.local` 并填入实际值：
```ini
VITE_MP_APPID=wx你的小程序AppID
VITE_CLOUDBASE_ENV_ID=你的CloudBase环境ID
VITE_CLOUDBASE_HTTP_URL=https://你的CloudBase环境ID.service.tcloudbase.com/kitchen-sync
```

### 2. 恢复上传私钥 `.secrets/private.<appid>.key`
在微信公众平台 **开发管理 ➔ 开发设置 ➔ 小程序代码上传** 重新生成或拷入私钥文件至：
```text
.secrets/private.<你的AppID>.key
```
> 若你开启了「代码上传 IP 白名单」，换网络后需同步更新本机公网 IP（或保持关闭 IP 白名单开关）。

### 3.（仅迁移至全新 CloudBase 环境时）初始化云数据库与网关
若未来更换了全新的腾讯云 CloudBase（PostgreSQL 模式）环境：
```bash
# 1. 登录腾讯云 CLI
pnpm cf:login

# 2. 创建单表 JSONB 存储表
pnpm exec tcb db execute -e <新环境ID> --sql "CREATE TABLE IF NOT EXISTS public.kitchen_kv (key text PRIMARY KEY, payload jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());"

# 3. 部署云函数并自动开启 /kitchen-sync HTTP 网关路由
pnpm exec tcb fn deploy kitchen-sync -e <新环境ID> --path /kitchen-sync --install-dependency true --force
```

---

## 四、 常见问题速查 (FAQ)

1. **`pnpm mp:upload` 报错 `ip white list`（`errCode: -1, errMsg: ... invalid ip`）？**
   - 你的家用/办公宽带公网 IP 发生了变动。去微信公众平台「开发管理 ➔ 开发设置 ➔ 小程序代码上传」，更新 IP 白名单或直接关闭「上传 IP 白名单」开关即可。
2. **我自己换了新手机打开小程序，看到的是访客态怎么办？**
   - 打开小程序底部 **「厨房管理」** Tab，输入你在电脑端（或旧手机）设置的 **「主理人登录口令」** 点击登录，新手机即永久绑定为主理人并与云端实时互通。
3. **之前发过群的点菜链接不想再让别人继续点菜怎么办？**
   - 你有两种方式：① 在「点菜饭局」页点击 **`截单`**（群友仍可看已点桌单但无法再加减菜）；② 在「分享群点菜」弹窗底部点击 **`重置口令`**，旧群分享卡片将立即彻底失效。
4. **如何确保腾讯云 CloudBase 绝不产生意外高额账单？**
   - 在腾讯云 CloudBase 控制台「环境设置 / 计费管理」中，保持 **关闭「超限按量付费」**，费用将严格封顶在免费体验版或基础月套餐额度内。
