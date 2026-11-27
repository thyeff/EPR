# 采购模块对齐销售系统 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让五个采购页面采用与销售对应页面一致的布局和操作方式，同时保持采购字段、数据接口和业务计算不变。

**Architecture:** 采用逐页对齐方案，在现有页面文件内复用销售页面已经验证的布局模式。保留采购数据计算和 `window.api` 调用，只调整页面容器、工具栏、统计卡片、表格操作和表单承载方式。

**Tech Stack:** React 18、TypeScript、Ant Design 5、Electron Vite、dayjs。

---

### Task 1: 对齐采购合同登记页

**Files:**
- Modify: `src/renderer/src/pages/PurchaseContracts.tsx`
- Reference: `src/renderer/src/pages/Contracts.tsx`

- [ ] **Step 1: 保留采购字段和现有多产品计算**

继续使用 `items` Form.List、`calcItem`、`calcFields`、`handleSubmit` 和现有采购 API。采购供应商、需求日期、进口税费、结算方式、完结状态字段不改名。

- [ ] **Step 2: 对齐页面工具栏和表格操作**

将采购页顶部整理为销售合同页同样的搜索、日期范围、状态筛选、新增、报表中心、刷新和列设置区域，保留采购专属筛选。表格继续使用 `withSorters`、`useColumnVisibility`、`useRowSelection` 和合计行。

- [ ] **Step 3: 将编辑容器调整为销售合同页的抽屉布局**

把当前采购合同 `Modal` 替换为与 `Contracts.tsx` 相同的 `Drawer` 承载方式，保留现有采购表单内容和保存/取消动作。完成后检查多产品行新增、删除和金额联动。

- [ ] **Step 4: 运行构建验证**

Run: `npm run build`

Expected: Electron Vite build succeeds without TypeScript errors.

### Task 2: 对齐收货登记页

**Files:**
- Modify: `src/renderer/src/pages/PurchaseReceipts.tsx`
- Reference: `src/renderer/src/pages/Deliveries.tsx`

- [ ] **Step 1: 对齐统计卡片和筛选区**

按销售发货页的顺序排列采购收货统计卡片、关键词、供应商、状态、日期筛选、新增和刷新操作。保留收货状态、质检结果和供应商筛选。

- [ ] **Step 2: 对齐表格列设置、批量操作和汇总行**

继续使用采购收货 API 和现有表格列，确保行选择、批量删除、列隐藏和合计行位置与销售发货页一致。

- [ ] **Step 3: 对齐收货登记表单承载方式**

使用销售发货页相同的表单布局和校验反馈方式，保留采购合同关联、收货数量、质检结果、经办人和备注字段。

- [ ] **Step 4: 运行构建验证**

Run: `npm run build`

Expected: build succeeds.

### Task 3: 对齐收票和付款登记页

**Files:**
- Modify: `src/renderer/src/pages/PurchaseInvoices.tsx`
- Modify: `src/renderer/src/pages/PurchasePayments.tsx`
- Reference: `src/renderer/src/pages/Invoices.tsx`, `src/renderer/src/pages/Payments.tsx`

- [ ] **Step 1: 对齐收票页统计与操作区**

保留采购收票统计字段和接口，将统计卡片、搜索、日期范围、筛选、新增、刷新、列设置和批量操作排列为销售开票页的结构。

- [ ] **Step 2: 对齐付款页统计与操作区**

保留付款方式、付款状态、供应商和采购合同筛选，将统计卡片、筛选工具栏、表格合计和付款表单布局对齐销售收款页。

- [ ] **Step 3: 检查表单字段映射**

确认收票页仍写入 `purchase_id`、发票号、收票金额和应付款到期日，付款页仍写入 `purchase_id`、付款日期、付款方式、金额、期次说明和备注。

- [ ] **Step 4: 运行构建验证**

Run: `npm run build`

Expected: build succeeds.

### Task 4: 对齐采购报表中心

**Files:**
- Modify: `src/renderer/src/pages/PurchaseReports.tsx`
- Reference: `src/renderer/src/pages/Reports.tsx`

- [ ] **Step 1: 统一报表筛选区**

将关键词、时点日期、日期范围和供应商筛选固定在与销售报表相同的位置，继续按标签决定时点筛选或时间段筛选。

- [ ] **Step 2: 统一标签内容和统计卡片布局**

保留采购标签和采购金额拆分，统一每个标签的统计卡片、表格、合计行、列设置和批量删除区域。标签切换后只显示当前标签对应的数据集。

- [ ] **Step 3: 保持导出和打印口径**

继续使用采购现有导出字段、文件名和打印标题，确保“收货”“收票”“付款”“应付”字段不替换为销售字段。

- [ ] **Step 4: 运行构建验证**

Run: `npm run build`

Expected: build succeeds.

### Task 5: 端到端界面验证

**Files:**
- Verify: `src/renderer/src/pages/PurchaseContracts.tsx`
- Verify: `src/renderer/src/pages/PurchaseReceipts.tsx`
- Verify: `src/renderer/src/pages/PurchaseInvoices.tsx`
- Verify: `src/renderer/src/pages/PurchasePayments.tsx`
- Verify: `src/renderer/src/pages/PurchaseReports.tsx`

- [ ] **Step 1: 启动开发界面**

Run: `npm run dev`

- [ ] **Step 2: 验证五个采购入口**

依次打开采购登记、收货登记、收票登记、付款登记和采购报表中心，确认页面可加载，统计卡片不遮挡，筛选控件可操作，新增/编辑容器可打开和关闭。

- [ ] **Step 3: 验证关键业务路径**

在采购合同表单中新增一条产品行并删除一条产品行，确认金额重新计算。切换采购报表标签并调整日期筛选，确认统计卡片和表格数据随筛选变化。

- [ ] **Step 4: 汇总工作区差异**

Run: `git status --short`

Expected: only the five purchase page files and the plan/spec documents contain task-related changes. Existing unrelated user changes remain untouched.
