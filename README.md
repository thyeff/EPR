# 化工贸易应收管理系统

化工贸易场景的应收/应付管理桌面软件，覆盖合同、发货、开票、回款、库存与经营报表。

Electron + React + Ant Design + SQLite，数据本地存储。

## 功能模块

**销售**

- 客户与产品维护
- 合同登记（支持多产品明细、分批发货）
- 发货、开票、回款登记
- 销售报表：合同总表、待发货、未发未开票、未发已开票、已发未开票、本月已开票、回款统计、应收明细、产品销售统计、客户产品统计

**采购**

- 供应商维护
- 采购合同、收货、收票、付款登记
- 采购报表：采购合同总表、待收货、未收货未开票、未收货已开票、已收货未开票、本月已收票、付款统计、应付明细、产品采购统计、供应商产品统计

**其他**

- 库存与出入库流水
- 首页看板
- 报表打印与 Excel 导出

## 目录结构

```
src/
├── main/          Electron 主进程
│   ├── database.ts    SQLite 建表、迁移与全部数据访问
│   ├── excel.ts       Excel 导入导出
│   └── index.ts       窗口创建、IPC 注册
├── preload/       预加载脚本，向渲染层暴露 window.api
├── renderer/      React 界面
│   └── src/
│       ├── pages/     各功能页面
│       ├── components/ 列设置、行选择、表格排序
│       └── layouts/   主框架
└── shared/        主进程与渲染层共用的类型定义
build/             打包资源（图标、NSIS 安装脚本）
docs/              设计与实施文档
```

## 开发

需要 Node.js 18+。

安装依赖：

```bash
npm install
```

启动开发模式（热更新）：

```bash
npm run dev
```

## 打包

构建 Windows 安装版与便携版：

```bash
npm run build:win
```

只打安装版：

```bash
npm run build:win:nsis
```

只打便携版：

```bash
npm run build:win:portable
```

产物输出到 `release/`，安装包文件名格式为 `化工贸易应收管理系统-<版本>-x64.exe`。

`better-sqlite3` 是原生模块，切换 Electron 版本后需要重新编译：

```bash
npm run rebuild
```

## 数据存储

- 开发模式：项目目录下的 `data/`
- 安装版：`%APPDATA%\mini-erp\data\data.db`
- 便携版：可执行文件同级的 `data/`

安装目录与数据目录解耦，卸载或升级不会删除数据。数据库升级前会自动备份为 `data.db.v<旧版本>.bak`。

## 版本约定

提交信息遵循 [Conventional Commits](https://www.conventionalcommits.org/)：

| 前缀 | 用途 |
|---|---|
| `feat` | 新功能 |
| `fix` | 缺陷修复 |
| `docs` | 文档 |
| `refactor` | 重构（不改变行为） |
| `chore` | 构建、依赖、配置 |
| `perf` | 性能优化 |

分支模型：

| 分支 | 用途 |
|---|---|
| `main` | 稳定版本，随时可打包发布 |
| `develop` | 日常开发集成 |
| `feature/*` | 单个功能开发，完成后合入 `develop` |
| `vX.Y.Z` | 发行标签 |

版本号遵循语义化版本：不兼容改动升主版本，新增功能升次版本，修复升修订号。
