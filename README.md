# 云借还 · 物资借还登记系统（Cloudflare Pages + D1 全栈版）

专为高校社团、学院、工作室及日常物资仓库打造的**云端扫码借还登记系统**。基于 **Cloudflare Pages + Pages Functions (Hono) + Cloudflare D1 (SQLite)** 构建，零服务器运维、免费额度极高，手机微信扫码即可自助借还，数据云端实时同步。

## 核心功能一览

### 1. 移动端扫码自助端（借用人无需登录）
- **三种扫码入口**：
  - `/borrow`：仓库通用借物登记码，支持搜索、分类筛选、**购物车式多物品一次批量借出**
  - `/item/<资产编号>`：单品资产码，贴在物品箱/设备上，扫码直接定位并预选该物品
  - `/return`：自助归还与进度查询码，凭手机号或借出单号一键申请归还、续借或查看审批进度
- **极速填表体验**：保留并优化原有全部业务字段（借出单位、借用人、班级/部门、联系电话、使用途径、日期与备注），支持快捷标签点选与本机常用信息自动填充，二次扫码 3 秒完成提交。
- **电子借出凭单**：提交后自动生成唯一单号与凭单二维码，方便截图留存或现场核验。

### 2. 管理员云端工作台（`/admin`）
- **运营总览仪表盘**：实时库存指标、近 14 天借还趋势图、分类在库率、逾期/临期预警（支持一键复制微信催还文案）、待审批与待验收快捷处理队列。
- **物资资产管理**：自动生成资产编号（`AST-001`）、库存/借出/预占/损毁维护数量动态核算、启用/停用归档、单品历史追溯。
- **借还台账与灵活流程**：
  - 后台可一键切换「**极速免审**」或「**审批流（预占库存）**」模式
  - 支持「**自助归还需管理员核验入库**」或「**自助即时归还**」
  - 支持**部分归还**、验收状态登记（完好/轻微磨损/损坏/遗失，并可同步计入损毁数）、延期续借、管理员代录借出
  - 一键导出 Excel 兼容 CSV 台账
- **二维码与物料中心**：内置离线高清 QR 渲染，一键下载 **900×1160 高清海报 PNG**，以及 **A4 单品资产标签贴纸墙批量排版打印**。
- **旧版数据无缝迁移**：后台「系统设置 → 备份与旧版迁移」自动兼容导入旧版离线 `借物登记.html` 导出的 JSON 备份文件。

---

## 本地运行预览

```bash
npm install
npm run dev
```

启动后访问：
- 扫码借还前台：`http://127.0.0.1:8788`
- 管理员后台：`http://127.0.0.1:8788/admin`（首次访问直接设置管理员密码，可一键预置 6 种示例物资）

---

## 部署到 Cloudflare Pages（两种方式任选）

> 数据库表结构已内置幂等自动初始化逻辑，绑定好名为 `DB` 的 D1 数据库后首次访问即自动建表，无需手动执行 SQL！

### 方式一：连接 GitHub 自动部署（推荐，最省心）

1. 将本仓库推送到你的 GitHub 仓库。
2. 登录 [Cloudflare Dashboard](https://dash.cloudflare.com/)：
   - 左侧进入 **Storage & Databases → D1 SQL Database** → 点击 **Create** 创建一个数据库（如 `borrow-cloud-db`）。
3. 左侧进入 **Workers & Pages → Create → Pages → Connect to Git**：
   - 选择你的仓库
   - **Build command（构建命令）**：`npm run build`
   - **Build output directory（输出目录）**：`dist`
   - 点击 **Save and Deploy** 完成首次部署。
4. 进入刚创建的 Pages 项目 → **Settings（设置）→ Bindings（绑定）**：
   - 点击 **Add → D1 database**
   - **Variable name（变量名）** 填写：`DB`（必须大写 `DB`）
   - **D1 database** 选择刚才创建的 `borrow-cloud-db`
   - 保存后在 **Deployments** 中点一次 **Retry deployment** 生效。
5. 访问 `https://你的域名/admin` 完成首次管理员密码初始化，即可在「二维码中心」下载海报投入使用！

### 方式二：本地 Wrangler CLI 一键部署

```bash
# 1. 登录 Cloudflare 账号（会弹出浏览器授权）
npx wrangler login

# 2. 创建线上 D1 数据库（记住输出的 database_id）
npx wrangler d1 create borrow-cloud-db

# 3. 打开 wrangler.toml，取消 [[d1_databases]] 注释并填入上一步的 database_id

# 4. 可选：应用数据库迁移（不执行也会在首次请求自动建表）
npm run db:migrate:remote

# 5. 构建并直接部署到 Cloudflare Pages
npm run deploy
```

> 可选环境变量：如需通过 Cloudflare 控制台托管管理员密码，可在 Pages 项目「Settings → Variables and Secrets」中添加 Secret `ADMIN_PASSWORD`。未设置时，直接通过 `/admin` 首次向导将加密后的密码存入 D1 数据库。
