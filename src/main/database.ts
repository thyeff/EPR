import Database from 'better-sqlite3'
import { app } from 'electron'
import { join } from 'path'
import { existsSync, mkdirSync, copyFileSync, renameSync, unlinkSync } from 'fs'
import type {
  Company, Customer, Product, Contract, PaymentRecord, ContractFilter,
  Supplier, Inventory, StockMovement, Purchase, PurchasePayment, PurchaseReturn,
  DeliveryRecord, PurchaseReceiptRecord
} from '../shared/types'

let db: Database.Database
let dataDir: string
let dbPath: string

// 数据库版本号，每次 schema 变更递增
const DB_VERSION = 16

export function initDatabase(): void {
  // 便携版检测：electron-builder 的便携版启动器会注入 PORTABLE_EXECUTABLE_DIR（= 便携 exe 所在目录）
  //
  // 注意：绝不要再用「exe 同级存在 portable.tag 标记文件」来判定便携模式。
  // 该标记由 afterPack 钩子写进 appOutDir，而 nsis / portable 两个目标共用同一个 win-unpacked，
  // 标记会被一并打进【安装包】，导致安装版也被判成便携版、把数据库放进安装目录，
  // 用户重装（或卸载重装）时整个 data 目录被清空 —— 2026-09-22 已发生过一次数据全丢事故。
  const portableDir = process.env.PORTABLE_EXECUTABLE_DIR
  if (portableDir) {
    // 便携版：数据存在便携 exe 同级的 data 目录，跟随便携包一起移动
    dataDir = join(portableDir, 'data')
  } else {
    // 安装版：数据存在系统 userData 目录（%APPDATA%\<app>），与安装目录解耦，重装/升级都不丢
    dataDir = join(app.getPath('userData'), 'data')
  }

  if (!existsSync(dataDir)) {
    mkdirSync(dataDir, { recursive: true })
  }
  dbPath = join(dataDir, 'data.db')
  db = new Database(dbPath)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')

  createTables()

  // 版本号管理与自动迁移
  db.exec(`CREATE TABLE IF NOT EXISTS db_meta (key TEXT PRIMARY KEY, value TEXT)`)
  const row = db.prepare('SELECT value FROM db_meta WHERE key = ?').get('version') as { value: string } | undefined
  const oldVersion = row ? parseInt(row.value, 10) : 0

  if (oldVersion < DB_VERSION) {
    // 迁移前自动备份
    const backupPath = join(dataDir, `data.db.v${oldVersion}.bak`)
    try {
      if (oldVersion > 0) copyFileSync(dbPath, backupPath)
    } catch (e) {
      console.error('备份失败:', e)
    }
    // 执行迁移：迁移与版本号写入放在同一事务，中途失败整体回滚，下次启动可安全重跑
    db.transaction(() => {
      runMigrations(oldVersion)
      db.prepare('INSERT OR REPLACE INTO db_meta (key, value) VALUES (?, ?)').run('version', String(DB_VERSION))
    })()
    console.log(`数据库已从 v${oldVersion} 升级到 v${DB_VERSION}`)
  }

  // 确保 code 列存在后创建唯一索引（兼容旧库迁移流程）
  ensureCodeIndexes()

  seedDefaultData()

  // 启动时同步所有合同的发货/到货日期（修复历史数据）
  syncAllContractsDeliveryStatus()
  syncAllContractsPaymentStatus()
}

// 确保 customers/products/suppliers 的 code 唯一索引存在（迁移完成后再创建，避免旧库无 code 列时报错）
function ensureCodeIndexes(): void {
  const tables = ['customers', 'products', 'suppliers']
  for (const t of tables) {
    const cols = db.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]
    if (cols.map(c => c.name).includes('code')) {
      db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_${t}_code ON ${t}(company_id, code) WHERE code IS NOT NULL`)
    }
  }
}

// 按版本号执行增量迁移
function runMigrations(fromVersion: number): void {
  // v1: 初始版本（无操作，表已通过 createTables 创建）
  // v2: 添加 contracts.agreed_acceptance_amount
  if (fromVersion < 2) {
    const cols = db.prepare("PRAGMA table_info(contracts)").all() as { name: string }[]
    if (!cols.map(c => c.name).includes('agreed_acceptance_amount')) {
      db.exec('ALTER TABLE contracts ADD COLUMN agreed_acceptance_amount REAL DEFAULT 0')
    }
  }
  // v3: 添加 products.default_unit + purchases 发票/付款字段
  if (fromVersion < 3) {
    const productCols = db.prepare("PRAGMA table_info(products)").all() as { name: string }[]
    if (!productCols.map(c => c.name).includes('default_unit')) {
      db.exec("ALTER TABLE products ADD COLUMN default_unit TEXT DEFAULT 'kg'")
    }
    const purchaseCols = db.prepare("PRAGMA table_info(purchases)").all() as { name: string }[]
    const purchaseColNames = purchaseCols.map(c => c.name)
    const newPurchaseCols = [
      'invoice_received', 'invoice_no', 'invoice_amount', 'invoice_date', 'payment_method'
    ]
    for (const col of newPurchaseCols) {
      if (!purchaseColNames.includes(col)) {
        const type = (col === 'invoice_received' || col === 'invoice_amount') ? 'REAL' : 'TEXT'
        const def = (col === 'invoice_received') ? '0' : (col === 'invoice_amount' ? '0' : "''")
        db.exec(`ALTER TABLE purchases ADD COLUMN ${col} ${type} DEFAULT ${def}`)
      }
    }
  }
  // v4: 添加 contracts.supply_unit + purchases.supply_unit/barrels/net_weight_per_barrel 字段
  if (fromVersion < 4) {
    const contractCols = db.prepare("PRAGMA table_info(contracts)").all() as { name: string }[]
    if (!contractCols.map(c => c.name).includes('supply_unit')) {
      db.exec("ALTER TABLE contracts ADD COLUMN supply_unit TEXT DEFAULT 'kg'")
    }
    const purchaseCols = db.prepare("PRAGMA table_info(purchases)").all() as { name: string }[]
    const purchaseColNames = purchaseCols.map(c => c.name)
    if (!purchaseColNames.includes('supply_unit')) {
      db.exec("ALTER TABLE purchases ADD COLUMN supply_unit TEXT DEFAULT 'kg'")
    }
    if (!purchaseColNames.includes('barrels')) {
      db.exec('ALTER TABLE purchases ADD COLUMN barrels REAL DEFAULT 0')
    }
    if (!purchaseColNames.includes('net_weight_per_barrel')) {
      db.exec('ALTER TABLE purchases ADD COLUMN net_weight_per_barrel REAL DEFAULT 0')
    }
  }
  // v5: 添加 delivery_records 发货记录表
  if (fromVersion < 5) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS delivery_records (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        contract_id INTEGER NOT NULL,
        delivery_date TEXT,
        quantity REAL,
        actual_delivery_date TEXT,
        arrival_date TEXT,
        note TEXT,
        create_time TEXT DEFAULT (datetime('now', 'localtime')),
        FOREIGN KEY (contract_id) REFERENCES contracts(id)
      );
      CREATE INDEX IF NOT EXISTS idx_delivery_contract ON delivery_records(contract_id);
    `)
    // 若已有合同有 actual_delivery_date，迁移为第一批发货记录
    const contractsWithDelivery = db.prepare("SELECT id, actual_delivery_date, arrival_date, quantity FROM contracts WHERE actual_delivery_date IS NOT NULL AND actual_delivery_date != ''").all() as Contract[]
    const insertDel = db.prepare('INSERT INTO delivery_records (contract_id, delivery_date, quantity, actual_delivery_date, arrival_date) VALUES (?, ?, ?, ?, ?)')
    for (const c of contractsWithDelivery) {
      insertDel.run(c.id, c.actual_delivery_date, c.quantity || 0, c.actual_delivery_date, c.arrival_date || '')
    }
  }
  // v6: 多批次支持 - payment_records/delivery_records 加 batch_no/status；contracts 加 payment_status；新增 purchase_receipt_records
  if (fromVersion < 6) {
    const payCols = db.prepare("PRAGMA table_info(payment_records)").all() as { name: string }[]
    const payColNames = payCols.map(c => c.name)
    if (!payColNames.includes('batch_no')) {
      db.exec("ALTER TABLE payment_records ADD COLUMN batch_no TEXT DEFAULT ''")
    }
    if (!payColNames.includes('status')) {
      db.exec("ALTER TABLE payment_records ADD COLUMN status TEXT DEFAULT 'pending'")
    }
    if (!payColNames.includes('update_time')) {
      db.exec("ALTER TABLE payment_records ADD COLUMN update_time TEXT")
    }

    const delCols = db.prepare("PRAGMA table_info(delivery_records)").all() as { name: string }[]
    const delColNames = delCols.map(c => c.name)
    if (!delColNames.includes('batch_no')) {
      db.exec("ALTER TABLE delivery_records ADD COLUMN batch_no TEXT DEFAULT ''")
    }
    if (!delColNames.includes('status')) {
      db.exec("ALTER TABLE delivery_records ADD COLUMN status TEXT DEFAULT 'pending'")
    }
    if (!delColNames.includes('update_time')) {
      db.exec("ALTER TABLE delivery_records ADD COLUMN update_time TEXT")
    }

    const contractCols6 = db.prepare("PRAGMA table_info(contracts)").all() as { name: string }[]
    if (!contractCols6.map(c => c.name).includes('payment_status')) {
      db.exec("ALTER TABLE contracts ADD COLUMN payment_status TEXT DEFAULT 'unpaid'")
    }

    db.exec(`
      CREATE TABLE IF NOT EXISTS purchase_receipt_records (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        purchase_id INTEGER NOT NULL,
        receipt_date TEXT,
        received_quantity REAL,
        qc_result TEXT DEFAULT 'pending',
        receiver TEXT,
        batch_no TEXT,
        status TEXT DEFAULT 'pending',
        note TEXT,
        create_time TEXT DEFAULT (datetime('now', 'localtime')),
        update_time TEXT,
        FOREIGN KEY (purchase_id) REFERENCES purchases(id)
      );
      CREATE INDEX IF NOT EXISTS idx_purchase_receipts_purchase ON purchase_receipt_records(purchase_id);
    `)
  }
  // v7: 合同表增加 discount_rate 折现率字段（承兑折现，默认1%）
  if (fromVersion < 7) {
    const c7 = db.prepare("PRAGMA table_info(contracts)").all() as { name: string }[]
    if (!c7.map(c => c.name).includes('discount_rate')) {
      db.exec('ALTER TABLE contracts ADD COLUMN discount_rate REAL DEFAULT 0.01')
    }
  }
  // v8: 发货记录增加 barrels/net_weight_per_barrel 字段；库存表增加 barrels 字段，支持桶/公斤双单位
  if (fromVersion < 8) {
    const d8 = db.prepare("PRAGMA table_info(delivery_records)").all() as { name: string }[]
    const d8Names = d8.map(c => c.name)
    if (!d8Names.includes('barrels')) {
      db.exec('ALTER TABLE delivery_records ADD COLUMN barrels REAL DEFAULT 0')
    }
    if (!d8Names.includes('net_weight_per_barrel')) {
      db.exec('ALTER TABLE delivery_records ADD COLUMN net_weight_per_barrel REAL DEFAULT 0')
    }
    const inv8 = db.prepare("PRAGMA table_info(inventory)").all() as { name: string }[]
    const inv8Names = inv8.map(c => c.name)
    if (!inv8Names.includes('barrels')) {
      db.exec('ALTER TABLE inventory ADD COLUMN barrels REAL DEFAULT 0')
    }
    const sm8 = db.prepare("PRAGMA table_info(stock_movements)").all() as { name: string }[]
    const sm8Names = sm8.map(c => c.name)
    if (!sm8Names.includes('barrels')) {
      db.exec('ALTER TABLE stock_movements ADD COLUMN barrels REAL DEFAULT 0')
    }
    if (!sm8Names.includes('net_weight_per_barrel')) {
      db.exec('ALTER TABLE stock_movements ADD COLUMN net_weight_per_barrel REAL DEFAULT 0')
    }
  }
  // v9: 采购流程拆分——purchases 新增进口税费/联系人字段，新建 purchase_invoices 收票表
  if (fromVersion < 9) {
    const p9 = db.prepare("PRAGMA table_info(purchases)").all() as { name: string }[]
    const p9Names = p9.map(c => c.name)
    const p9Add: [string, string][] = [
      ['product_amount', 'REAL DEFAULT 0'],          // 产品金额(不含税)
      ['import_tariff', 'REAL DEFAULT 0'],           // 进口关税
      ['import_consumption_tax', 'REAL DEFAULT 0'],  // 进口消费税
      ['import_vat', 'REAL DEFAULT 0'],              // 进口增值税
      ['unit_price_per_barrel', 'REAL DEFAULT 0'],   // 单价(元/桶)
      ['requested_date', 'TEXT'],                    // 需求日期
      ['settlement_method', 'TEXT'],                 // 结算方式
      ['is_completed', 'INTEGER DEFAULT 0'],         // 是否结束
      ['contact_person', 'TEXT'],                    // 联系人
      ['contact_phone', 'TEXT']                      // 手机号
    ]
    p9Add.forEach(([col, def]) => {
      if (!p9Names.includes(col)) db.exec(`ALTER TABLE purchases ADD COLUMN ${col} ${def}`)
    })
    // 收票登记表（一个采购合同可多次收票）
    db.exec(`
      CREATE TABLE IF NOT EXISTS purchase_invoices (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        purchase_id INTEGER NOT NULL,
        invoice_date TEXT,
        invoice_number TEXT,
        invoice_barrels REAL DEFAULT 0,
        invoice_quantity REAL DEFAULT 0,
        invoice_amount REAL DEFAULT 0,
        receiver TEXT,
        note TEXT,
        batch_no TEXT DEFAULT '',
        create_time TEXT DEFAULT (datetime('now', 'localtime')),
        update_time TEXT,
        FOREIGN KEY (purchase_id) REFERENCES purchases(id)
      );
      CREATE INDEX IF NOT EXISTS idx_purchase_invoices_purchase ON purchase_invoices(purchase_id);
    `)
  }

  // v10: purchase_invoices 表新增开票净重、应收款到期日字段（与销售开票登记对齐）
  if (fromVersion < 10) {
    const pi10 = db.prepare("PRAGMA table_info(purchase_invoices)").all() as { name: string }[]
    const pi10Names = pi10.map(c => c.name)
    if (!pi10Names.includes('invoice_net_weight_per_barrel')) {
      db.exec('ALTER TABLE purchase_invoices ADD COLUMN invoice_net_weight_per_barrel REAL DEFAULT 0')
    }
    if (!pi10Names.includes('payment_due_date')) {
      db.exec('ALTER TABLE purchase_invoices ADD COLUMN payment_due_date TEXT')
    }
  }

  // v11: purchase_receipt_records 增加桶数/净重字段（与发货登记双单位对齐）
  if (fromVersion < 11) {
    const pr10 = db.prepare("PRAGMA table_info(purchase_receipt_records)").all() as { name: string }[]
    const pr10Names = pr10.map(c => c.name)
    if (!pr10Names.includes('received_barrels')) {
      db.exec('ALTER TABLE purchase_receipt_records ADD COLUMN received_barrels REAL DEFAULT 0')
    }
    if (!pr10Names.includes('net_weight_per_barrel')) {
      db.exec('ALTER TABLE purchase_receipt_records ADD COLUMN net_weight_per_barrel REAL DEFAULT 0')
    }
  }

  // v12: customers/suppliers/products 添加 code 字段（编号，唯一不重复）
  if (fromVersion < 12) {
    const c12 = db.prepare("PRAGMA table_info(customers)").all() as { name: string }[]
    if (!c12.map(c => c.name).includes('code')) {
      db.exec('ALTER TABLE customers ADD COLUMN code TEXT')
    }
    const s12 = db.prepare("PRAGMA table_info(suppliers)").all() as { name: string }[]
    if (!s12.map(c => c.name).includes('code')) {
      db.exec('ALTER TABLE suppliers ADD COLUMN code TEXT')
    }
    const p12 = db.prepare("PRAGMA table_info(products)").all() as { name: string }[]
    if (!p12.map(c => c.name).includes('code')) {
      db.exec('ALTER TABLE products ADD COLUMN code TEXT')
    }
    // 创建唯一索引（允许 NULL，但非 NULL 值在公司内唯一）
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_customers_code ON customers(company_id, code) WHERE code IS NOT NULL')
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_suppliers_code ON suppliers(company_id, code) WHERE code IS NOT NULL')
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_products_code ON products(company_id, code) WHERE code IS NOT NULL')
  }
  // v13: delivery_records 添加 requested_delivery_date 字段（从合同同步）
  if (fromVersion < 13) {
    const delCols = db.prepare("PRAGMA table_info(delivery_records)").all() as { name: string }[]
    if (!delCols.map(c => c.name).includes('requested_delivery_date')) {
      db.exec('ALTER TABLE delivery_records ADD COLUMN requested_delivery_date TEXT')
    }
  }

  // v14: 新建 sales_invoice_records 表（销售多批次开票），并迁移已有合同开票数据
  if (fromVersion < 14) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS sales_invoice_records (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        contract_id INTEGER NOT NULL,
        invoice_date TEXT,
        invoice_number TEXT,
        invoice_barrels REAL DEFAULT 0,
        invoice_net_weight_per_barrel REAL DEFAULT 0,
        invoice_quantity REAL DEFAULT 0,
        invoice_amount REAL DEFAULT 0,
        payment_due_date TEXT,
        note TEXT,
        batch_no TEXT DEFAULT '',
        create_time TEXT DEFAULT (datetime('now', 'localtime')),
        update_time TEXT,
        FOREIGN KEY (contract_id) REFERENCES contracts(id)
      )
    `)
    db.exec('CREATE INDEX IF NOT EXISTS idx_sales_invoices_contract ON sales_invoice_records(contract_id)')

    // 迁移已有合同的开票数据到 sales_invoice_records
    const oldInvoices = db.prepare("SELECT id, invoice_date, invoice_number, invoice_amount, payment_due_date, barrels, net_weight_per_barrel, quantity FROM contracts WHERE invoice_date IS NOT NULL AND invoice_date != ''").all() as any[]
    if (oldInvoices.length > 0) {
      const insertStmt = db.prepare(`INSERT INTO sales_invoice_records (contract_id, invoice_date, invoice_number, invoice_barrels, invoice_net_weight_per_barrel, invoice_quantity, invoice_amount, payment_due_date, note, batch_no, create_time)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'))`)
      const batchInsert = db.transaction(() => {
        for (const inv of oldInvoices) {
          const seqRow = db.prepare('SELECT COUNT(*) as c FROM sales_invoice_records WHERE contract_id = ?').get(inv.id) as { c: number }
          const batchNo = `SI${inv.id}-${seqRow.c + 1}`
          insertStmt.run(inv.id, inv.invoice_date, inv.invoice_number || '', inv.barrels || 0, inv.net_weight_per_barrel || 0, inv.quantity || 0, inv.invoice_amount || 0, inv.payment_due_date || null, '', batchNo)
        }
      })
      batchInsert()
    }
  }

  // v15: 合同产品明细表（一个合同可含多个规格）
  if (fromVersion < 15) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS contract_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        contract_id INTEGER NOT NULL,
        product_id INTEGER,
        spec TEXT DEFAULT '',
        maker TEXT DEFAULT '',
        supply_unit TEXT DEFAULT 'kg',
        barrels REAL DEFAULT 0,
        net_weight_per_barrel REAL DEFAULT 0,
        quantity REAL DEFAULT 0,
        unit_price_per_kg REAL DEFAULT 0,
        unit_price_per_barrel REAL DEFAULT 0,
        product_amount REAL DEFAULT 0,
        note TEXT DEFAULT '',
        sort_order INTEGER DEFAULT 0,
        FOREIGN KEY (contract_id) REFERENCES contracts(id)
      )
    `)
    db.exec('CREATE INDEX IF NOT EXISTS idx_contract_items_contract ON contract_items(contract_id)')
    // 已有合同补一条明细，保证明细与合同头一致
    db.exec(`
      INSERT INTO contract_items (contract_id, product_id, spec, supply_unit, barrels, net_weight_per_barrel, quantity, unit_price_per_kg, unit_price_per_barrel, product_amount, sort_order)
      SELECT c.id, c.product_id, COALESCE(p.spec, ''), COALESCE(c.supply_unit, 'kg'),
             COALESCE(c.barrels, 0), COALESCE(c.net_weight_per_barrel, 0), COALESCE(c.quantity, 0),
             COALESCE(c.unit_price_per_kg, 0), COALESCE(c.unit_price_per_barrel, 0), COALESCE(c.product_amount, 0), 0
      FROM contracts c
      LEFT JOIN products p ON c.product_id = p.id
      WHERE NOT EXISTS (SELECT 1 FROM contract_items ci WHERE ci.contract_id = c.id)
    `)
  }

  // v16: 采购单明细表（一张采购单可含多个产品）
  if (fromVersion < 16) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS purchase_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        purchase_id INTEGER NOT NULL,
        product_id INTEGER,
        supply_unit TEXT DEFAULT 'kg',
        barrels REAL DEFAULT 0,
        net_weight_per_barrel REAL DEFAULT 0,
        quantity REAL DEFAULT 0,
        unit_price REAL DEFAULT 0,
        unit_price_per_barrel REAL DEFAULT 0,
        product_amount REAL DEFAULT 0,
        note TEXT DEFAULT '',
        sort_order INTEGER DEFAULT 0,
        FOREIGN KEY (purchase_id) REFERENCES purchases(id)
      )
    `)
    db.exec('CREATE INDEX IF NOT EXISTS idx_purchase_items_purchase ON purchase_items(purchase_id)')
    db.exec(`
      INSERT INTO purchase_items (purchase_id, product_id, supply_unit, barrels, net_weight_per_barrel, quantity, unit_price, unit_price_per_barrel, product_amount, sort_order)
      SELECT pu.id, pu.product_id, COALESCE(pu.supply_unit, 'kg'),
             COALESCE(pu.barrels, 0), COALESCE(pu.net_weight_per_barrel, 0), COALESCE(pu.quantity, 0),
             COALESCE(pu.unit_price, 0), COALESCE(pu.unit_price_per_barrel, 0), COALESCE(pu.product_amount, 0), 0
      FROM purchases pu
      WHERE NOT EXISTS (SELECT 1 FROM purchase_items pi WHERE pi.purchase_id = pu.id)
    `)
  }

}

function createTables(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS companies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      short_name TEXT,
      note TEXT,
      create_time TEXT DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL,
      code TEXT,
      name TEXT NOT NULL,
      contact_person TEXT,
      phone TEXT,
      address TEXT,
      note TEXT,
      create_time TEXT DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (company_id) REFERENCES companies(id)
    );

    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL,
      code TEXT,
      name TEXT NOT NULL,
      spec TEXT,
      unit TEXT DEFAULT '桶',
      default_unit TEXT DEFAULT 'kg',
      unit_price_per_kg REAL,
      unit_price_per_barrel REAL,
      note TEXT,
      create_time TEXT DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (company_id) REFERENCES companies(id)
    );

    CREATE TABLE IF NOT EXISTS contracts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL,
      contract_no TEXT,
      contract_date TEXT,
      customer_id INTEGER,
      product_id INTEGER,
      supply_unit TEXT DEFAULT 'kg',
      barrels REAL,
      net_weight_per_barrel REAL,
      quantity REAL,
      unit_price_per_kg REAL,
      unit_price_per_barrel REAL,
      product_amount REAL,
      freight REAL DEFAULT 0,
      packaging_fee REAL DEFAULT 0,
      discount REAL DEFAULT 0,
      other_fee REAL DEFAULT 0,
      contract_amount REAL,
      requested_delivery_date TEXT,
      payment_terms TEXT,
      actual_delivery_date TEXT,
      arrival_date TEXT,
      invoice_date TEXT,
      invoice_number TEXT,
      invoice_amount REAL,
      payment_due_date TEXT,
      payment_received_date TEXT,
      settlement_method TEXT,
      is_overdue INTEGER DEFAULT 0,
      is_completed INTEGER DEFAULT 0,
      agreed_acceptance_amount REAL DEFAULT 0,
      payment_status TEXT DEFAULT 'unpaid',
      discount_rate REAL DEFAULT 0.01,
      notes TEXT,
      contact_person TEXT,
      phone TEXT,
      create_time TEXT DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (company_id) REFERENCES companies(id),
      FOREIGN KEY (customer_id) REFERENCES customers(id),
      FOREIGN KEY (product_id) REFERENCES products(id)
    );

    CREATE TABLE IF NOT EXISTS contract_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      contract_id INTEGER NOT NULL,
      product_id INTEGER,
      spec TEXT DEFAULT '',
      maker TEXT DEFAULT '',
      supply_unit TEXT DEFAULT 'kg',
      barrels REAL DEFAULT 0,
      net_weight_per_barrel REAL DEFAULT 0,
      quantity REAL DEFAULT 0,
      unit_price_per_kg REAL DEFAULT 0,
      unit_price_per_barrel REAL DEFAULT 0,
      product_amount REAL DEFAULT 0,
      note TEXT DEFAULT '',
      sort_order INTEGER DEFAULT 0,
      FOREIGN KEY (contract_id) REFERENCES contracts(id)
    );

    CREATE TABLE IF NOT EXISTS payment_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      contract_id INTEGER NOT NULL,
      payment_date TEXT,
      amount REAL,
      payment_method TEXT,
      installment_desc TEXT,
      note TEXT,
      batch_no TEXT DEFAULT '',
      status TEXT DEFAULT 'pending',
      update_time TEXT,
      create_time TEXT DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (contract_id) REFERENCES contracts(id)
    );

    CREATE TABLE IF NOT EXISTS delivery_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      contract_id INTEGER NOT NULL,
      delivery_date TEXT,
      quantity REAL,
      actual_delivery_date TEXT,
      arrival_date TEXT,
      note TEXT,
      batch_no TEXT DEFAULT '',
      status TEXT DEFAULT 'pending',
      barrels REAL DEFAULT 0,
      net_weight_per_barrel REAL DEFAULT 0,
      requested_delivery_date TEXT,
      update_time TEXT,
      create_time TEXT DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (contract_id) REFERENCES contracts(id)
    );

    CREATE INDEX IF NOT EXISTS idx_contracts_company ON contracts(company_id);
    CREATE INDEX IF NOT EXISTS idx_contracts_customer ON contracts(customer_id);
    CREATE INDEX IF NOT EXISTS idx_contracts_date ON contracts(contract_date);
    CREATE INDEX IF NOT EXISTS idx_customers_company ON customers(company_id);
    CREATE INDEX IF NOT EXISTS idx_products_company ON products(company_id);
    CREATE INDEX IF NOT EXISTS idx_payments_contract ON payment_records(contract_id);
    CREATE INDEX IF NOT EXISTS idx_delivery_contract ON delivery_records(contract_id);

    CREATE TABLE IF NOT EXISTS suppliers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL,
      code TEXT,
      name TEXT NOT NULL,
      contact_person TEXT,
      phone TEXT,
      address TEXT,
      bank_account TEXT,
      bank_name TEXT,
      note TEXT,
      create_time TEXT DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (company_id) REFERENCES companies(id)
    );

    CREATE TABLE IF NOT EXISTS inventory (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      current_quantity REAL DEFAULT 0,
      current_amount REAL DEFAULT 0,
      unit_cost REAL DEFAULT 0,
      barrels REAL DEFAULT 0,
      update_time TEXT,
      create_time TEXT DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (company_id) REFERENCES companies(id),
      FOREIGN KEY (product_id) REFERENCES products(id),
      UNIQUE (company_id, product_id)
    );

    CREATE TABLE IF NOT EXISTS stock_movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      movement_type TEXT,
      quantity REAL,
      unit_price REAL,
      amount REAL,
      movement_date TEXT,
      ref_type TEXT,
      ref_id INTEGER,
      ref_no TEXT,
      operator TEXT,
      note TEXT,
      barrels REAL DEFAULT 0,
      net_weight_per_barrel REAL DEFAULT 0,
      create_time TEXT DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (company_id) REFERENCES companies(id),
      FOREIGN KEY (product_id) REFERENCES products(id)
    );

    CREATE TABLE IF NOT EXISTS purchases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL,
      purchase_no TEXT,
      purchase_date TEXT,
      supplier_id INTEGER,
      product_id INTEGER,
      supply_unit TEXT DEFAULT 'kg',
      barrels REAL DEFAULT 0,
      net_weight_per_barrel REAL DEFAULT 0,
      quantity REAL,
      unit_price REAL,
      unit_price_per_barrel REAL DEFAULT 0,
      amount REAL,
      product_amount REAL DEFAULT 0,
      import_tariff REAL DEFAULT 0,
      import_consumption_tax REAL DEFAULT 0,
      import_vat REAL DEFAULT 0,
      expected_arrival_date TEXT,
      requested_date TEXT,
      actual_arrival_date TEXT,
      received_quantity REAL DEFAULT 0,
      qc_result TEXT DEFAULT 'pending',
      receiver TEXT,
      status TEXT DEFAULT 'pending',
      settlement_method TEXT,
      is_completed INTEGER DEFAULT 0,
      contact_person TEXT,
      contact_phone TEXT,
      invoice_received INTEGER DEFAULT 0,
      invoice_no TEXT,
      invoice_amount REAL DEFAULT 0,
      invoice_date TEXT,
      payment_method TEXT,
      note TEXT,
      create_time TEXT DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (company_id) REFERENCES companies(id),
      FOREIGN KEY (supplier_id) REFERENCES suppliers(id),
      FOREIGN KEY (product_id) REFERENCES products(id)
    );

    CREATE TABLE IF NOT EXISTS purchase_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      purchase_id INTEGER NOT NULL,
      product_id INTEGER,
      supply_unit TEXT DEFAULT 'kg',
      barrels REAL DEFAULT 0,
      net_weight_per_barrel REAL DEFAULT 0,
      quantity REAL DEFAULT 0,
      unit_price REAL DEFAULT 0,
      unit_price_per_barrel REAL DEFAULT 0,
      product_amount REAL DEFAULT 0,
      note TEXT DEFAULT '',
      sort_order INTEGER DEFAULT 0,
      FOREIGN KEY (purchase_id) REFERENCES purchases(id)
    );

    CREATE TABLE IF NOT EXISTS purchase_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      purchase_id INTEGER NOT NULL,
      payment_date TEXT,
      amount REAL,
      payment_method TEXT,
      installment_desc TEXT,
      note TEXT,
      create_time TEXT DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (purchase_id) REFERENCES purchases(id)
    );

    CREATE TABLE IF NOT EXISTS purchase_returns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      purchase_id INTEGER NOT NULL,
      return_date TEXT,
      quantity REAL,
      amount REAL,
      reason TEXT,
      note TEXT,
      create_time TEXT DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (purchase_id) REFERENCES purchases(id)
    );

    CREATE TABLE IF NOT EXISTS purchase_receipt_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      purchase_id INTEGER NOT NULL,
      receipt_date TEXT,
      received_quantity REAL,
      received_barrels REAL DEFAULT 0,
      net_weight_per_barrel REAL DEFAULT 0,
      qc_result TEXT DEFAULT 'pending',
      receiver TEXT,
      batch_no TEXT,
      status TEXT DEFAULT 'pending',
      note TEXT,
      create_time TEXT DEFAULT (datetime('now', 'localtime')),
      update_time TEXT,
      FOREIGN KEY (purchase_id) REFERENCES purchases(id)
    );

    CREATE TABLE IF NOT EXISTS purchase_invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      purchase_id INTEGER NOT NULL,
      invoice_date TEXT,
      invoice_number TEXT,
      invoice_barrels REAL DEFAULT 0,
      invoice_quantity REAL DEFAULT 0,
      invoice_amount REAL DEFAULT 0,
      receiver TEXT,
      note TEXT,
      batch_no TEXT DEFAULT '',
      create_time TEXT DEFAULT (datetime('now', 'localtime')),
      update_time TEXT,
      FOREIGN KEY (purchase_id) REFERENCES purchases(id)
    );

    CREATE INDEX IF NOT EXISTS idx_suppliers_company ON suppliers(company_id);
    CREATE INDEX IF NOT EXISTS idx_inventory_company ON inventory(company_id);
    CREATE INDEX IF NOT EXISTS idx_movements_company ON stock_movements(company_id);
    CREATE INDEX IF NOT EXISTS idx_movements_product ON stock_movements(product_id);
    CREATE INDEX IF NOT EXISTS idx_purchases_company ON purchases(company_id);
    CREATE INDEX IF NOT EXISTS idx_purchase_payments_purchase ON purchase_payments(purchase_id);
    CREATE INDEX IF NOT EXISTS idx_purchase_returns_purchase ON purchase_returns(purchase_id);
    CREATE INDEX IF NOT EXISTS idx_purchase_receipts_purchase ON purchase_receipt_records(purchase_id);
    CREATE INDEX IF NOT EXISTS idx_purchase_invoices_purchase ON purchase_invoices(purchase_id);

    CREATE TABLE IF NOT EXISTS sales_invoice_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      contract_id INTEGER NOT NULL,
      invoice_date TEXT,
      invoice_number TEXT,
      invoice_barrels REAL DEFAULT 0,
      invoice_net_weight_per_barrel REAL DEFAULT 0,
      invoice_quantity REAL DEFAULT 0,
      invoice_amount REAL DEFAULT 0,
      payment_due_date TEXT,
      note TEXT,
      batch_no TEXT DEFAULT '',
      create_time TEXT DEFAULT (datetime('now', 'localtime')),
      update_time TEXT,
      FOREIGN KEY (contract_id) REFERENCES contracts(id)
    );
    CREATE INDEX IF NOT EXISTS idx_sales_invoices_contract ON sales_invoice_records(contract_id);
  `)
}

function seedDefaultData(): void {
  const count = db.prepare('SELECT COUNT(*) as c FROM companies').get() as { c: number }
  if (count.c === 0) {
    const insert = db.prepare('INSERT INTO companies (name, short_name, note) VALUES (?, ?, ?)')
    insert.run('苏州红海化工有限公司', '红海', '')
    insert.run('苏州道生贸易有限公司', '道生', '')
    insert.run('隆丰诚贸易有限公司', '隆丰诚', '')
  }
}

// ==================== 公司 ====================
export function getCompanies(): Company[] {
  return db.prepare('SELECT * FROM companies ORDER BY id').all() as Company[]
}

export function addCompany(data: { name: string; short_name?: string; note?: string }): Company {
  const info = db.prepare('INSERT INTO companies (name, short_name, note) VALUES (?, ?, ?)')
    .run(data.name, data.short_name || '', data.note || '')
  return db.prepare('SELECT * FROM companies WHERE id = ?').get(info.lastInsertRowid) as Company
}

export function updateCompany(id: number, data: Partial<Company>): void {
  const fields = ['name', 'short_name', 'note'].filter(f => (data as any)[f] !== undefined)
  if (fields.length === 0) return
  const sets = fields.map(f => `${f} = @${f}`).join(', ')
  const params: any = { id }
  fields.forEach(f => { params[f] = (data as any)[f] })
  db.prepare(`UPDATE companies SET ${sets} WHERE id = @id`).run(params)
}

export function deleteCompany(id: number): void {
  // 级联删除公司及其所有业务数据
  const tx = db.transaction(() => {
    const contractIds = (db.prepare('SELECT id FROM contracts WHERE company_id = ?').all(id) as { id: number }[]).map(r => r.id)
    if (contractIds.length > 0) {
      db.prepare(`DELETE FROM payment_records WHERE contract_id IN (${contractIds.join(',')})`).run()
      db.prepare(`DELETE FROM delivery_records WHERE contract_id IN (${contractIds.join(',')})`).run()
    }
    const purchaseIds = (db.prepare('SELECT id FROM purchases WHERE company_id = ?').all(id) as { id: number }[]).map(r => r.id)
    if (purchaseIds.length > 0) {
      db.prepare(`DELETE FROM purchase_invoices WHERE purchase_id IN (${purchaseIds.join(',')})`).run()
      db.prepare(`DELETE FROM purchase_payments WHERE purchase_id IN (${purchaseIds.join(',')})`).run()
      db.prepare(`DELETE FROM purchase_returns WHERE purchase_id IN (${purchaseIds.join(',')})`).run()
      db.prepare(`DELETE FROM purchase_receipt_records WHERE purchase_id IN (${purchaseIds.join(',')})`).run()
    }
    db.prepare('DELETE FROM stock_movements WHERE company_id = ?').run(id)
    db.prepare('DELETE FROM inventory WHERE company_id = ?').run(id)
    db.prepare('DELETE FROM purchases WHERE company_id = ?').run(id)
    db.prepare('DELETE FROM suppliers WHERE company_id = ?').run(id)
    db.prepare('DELETE FROM contracts WHERE company_id = ?').run(id)
    db.prepare('DELETE FROM products WHERE company_id = ?').run(id)
    db.prepare('DELETE FROM customers WHERE company_id = ?').run(id)
    db.prepare('DELETE FROM companies WHERE id = ?').run(id)
  })
  tx()
}

// ==================== 客户 ====================
export function getCustomers(companyId: number): Customer[] {
  return db.prepare('SELECT * FROM customers WHERE company_id = ? ORDER BY name').all(companyId) as Customer[]
}

export function getAllCustomers(): Customer[] {
  return db.prepare('SELECT * FROM customers ORDER BY name').all() as Customer[]
}

export function addCustomer(data: Omit<Customer, 'id' | 'create_time'>): Customer {
  // 名称查重（公司内）
  const dupName = db.prepare('SELECT id FROM customers WHERE company_id = ? AND name = ?').get(data.company_id, data.name)
  if (dupName) throw new Error('客户名称已存在，不能重复')
  // 编号查重（公司内）
  if (data.code) {
    const dupCode = db.prepare('SELECT id FROM customers WHERE company_id = ? AND code = ?').get(data.company_id, data.code)
    if (dupCode) throw new Error('客户编号已存在，不能重复')
  }
  const stmt = db.prepare(`INSERT INTO customers (company_id, code, name, contact_person, phone, address, note)
    VALUES (@company_id, @code, @name, @contact_person, @phone, @address, @note)`)
  const info = stmt.run(data)
  return db.prepare('SELECT * FROM customers WHERE id = ?').get(info.lastInsertRowid) as Customer
}

export function updateCustomer(id: number, data: Partial<Customer>): void {
  // 查重（排除自身）
  if (data.name) {
    const cur = db.prepare('SELECT company_id FROM customers WHERE id = ?').get(id) as { company_id: number }
    const dupName = db.prepare('SELECT id FROM customers WHERE company_id = ? AND name = ? AND id != ?').get(cur.company_id, data.name, id)
    if (dupName) throw new Error('客户名称已存在，不能重复')
  }
  if (data.code) {
    const cur = db.prepare('SELECT company_id FROM customers WHERE id = ?').get(id) as { company_id: number }
    const dupCode = db.prepare('SELECT id FROM customers WHERE company_id = ? AND code = ? AND id != ?').get(cur.company_id, data.code, id)
    if (dupCode) throw new Error('客户编号已存在，不能重复')
  }
  const fields = ['code', 'name', 'contact_person', 'phone', 'address', 'note'].filter(f => (data as any)[f] !== undefined)
  if (fields.length === 0) return
  const sets = fields.map(f => `${f} = @${f}`).join(', ')
  const params: any = { id }
  fields.forEach(f => { params[f] = (data as any)[f] })
  db.prepare(`UPDATE customers SET ${sets} WHERE id = @id`).run(params)
}

export function deleteCustomer(id: number): void {
  const contracts = db.prepare('SELECT COUNT(*) as c FROM contracts WHERE customer_id = ?').get(id) as { c: number }
  if (contracts.c > 0) {
    throw new Error('该客户已有合同记录，无法删除')
  }
  db.prepare('DELETE FROM customers WHERE id = ?').run(id)
}

// ==================== 产品 ====================
export function getProducts(companyId: number): Product[] {
  return db.prepare('SELECT * FROM products WHERE company_id = ? ORDER BY name').all(companyId) as Product[]
}

export function getAllProducts(): Product[] {
  return db.prepare('SELECT * FROM products ORDER BY name').all() as Product[]
}

export function addProduct(data: Omit<Product, 'id' | 'create_time'>): Product {
  const dupName = db.prepare('SELECT id FROM products WHERE company_id = ? AND name = ?').get(data.company_id, data.name)
  if (dupName) throw new Error('产品名称已存在，不能重复')
  if (data.code) {
    const dupCode = db.prepare('SELECT id FROM products WHERE company_id = ? AND code = ?').get(data.company_id, data.code)
    if (dupCode) throw new Error('产品编号已存在，不能重复')
  }
  const stmt = db.prepare(`INSERT INTO products (company_id, code, name, spec, unit, default_unit, unit_price_per_kg, unit_price_per_barrel, note)
    VALUES (@company_id, @code, @name, @spec, @unit, @default_unit, @unit_price_per_kg, @unit_price_per_barrel, @note)`)
  const info = stmt.run(data)
  return db.prepare('SELECT * FROM products WHERE id = ?').get(info.lastInsertRowid) as Product
}

export function updateProduct(id: number, data: Partial<Product>): void {
  if (data.name) {
    const cur = db.prepare('SELECT company_id FROM products WHERE id = ?').get(id) as { company_id: number }
    const dupName = db.prepare('SELECT id FROM products WHERE company_id = ? AND name = ? AND id != ?').get(cur.company_id, data.name, id)
    if (dupName) throw new Error('产品名称已存在，不能重复')
  }
  if (data.code) {
    const cur = db.prepare('SELECT company_id FROM products WHERE id = ?').get(id) as { company_id: number }
    const dupCode = db.prepare('SELECT id FROM products WHERE company_id = ? AND code = ? AND id != ?').get(cur.company_id, data.code, id)
    if (dupCode) throw new Error('产品编号已存在，不能重复')
  }
  const fields = ['code', 'name', 'spec', 'unit', 'default_unit', 'unit_price_per_kg', 'unit_price_per_barrel', 'note'].filter(f => (data as any)[f] !== undefined)
  if (fields.length === 0) return
  const sets = fields.map(f => `${f} = @${f}`).join(', ')
  const params: any = { id }
  fields.forEach(f => { params[f] = (data as any)[f] })
  db.prepare(`UPDATE products SET ${sets} WHERE id = @id`).run(params)
}

export function deleteProduct(id: number): void {
  const contracts = db.prepare('SELECT COUNT(*) as c FROM contracts WHERE product_id = ?').get(id) as { c: number }
  if (contracts.c > 0) {
    throw new Error('该产品已有合同记录，无法删除')
  }
  db.prepare('DELETE FROM products WHERE id = ?').run(id)
}

// ==================== 合同 ====================
// 给合同附加产品明细
function attachItems(list: Contract[]): Contract[] {
  if (list.length === 0) return list
  const ids = list.map(c => c.id)
  const placeholders = ids.map(() => '?').join(',')
  const items = db.prepare(`SELECT ci.*, p.name as product_name
    FROM contract_items ci LEFT JOIN products p ON ci.product_id = p.id
    WHERE ci.contract_id IN (${placeholders}) ORDER BY ci.sort_order, ci.id`).all(...ids) as any[]
  const map = new Map<number, any[]>()
  items.forEach(it => {
    if (!map.has(it.contract_id)) map.set(it.contract_id, [])
    map.get(it.contract_id)!.push(it)
  })
  list.forEach(c => { c.items = map.get(c.id) || [] })
  return list
}

// 保存明细并把汇总值写回合同头，保证下游（发货/开票/报表）仍按合同级读取
function saveContractItems(contractId: number, items: any[]): void {
  db.prepare('DELETE FROM contract_items WHERE contract_id = ?').run(contractId)
  if (!items || items.length === 0) return
  const stmt = db.prepare(`INSERT INTO contract_items
    (contract_id, product_id, spec, maker, supply_unit, barrels, net_weight_per_barrel, quantity, unit_price_per_kg, unit_price_per_barrel, product_amount, note, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
  items.forEach((it, i) => {
    stmt.run(contractId, it.product_id || null, it.spec || '', it.maker || '', it.supply_unit || 'kg',
      Number(it.barrels) || 0, Number(it.net_weight_per_barrel) || 0, Number(it.quantity) || 0,
      Number(it.unit_price_per_kg) || 0, Number(it.unit_price_per_barrel) || 0, Number(it.product_amount) || 0,
      it.note || '', i)
  })

  const agg = db.prepare(`SELECT COUNT(*) as cnt,
      COALESCE(SUM(barrels),0) as barrels,
      COALESCE(SUM(quantity),0) as quantity,
      COALESCE(SUM(product_amount),0) as product_amount
    FROM contract_items WHERE contract_id = ?`).get(contractId) as any
  const head = db.prepare('SELECT product_id, supply_unit, freight, packaging_fee, discount, other_fee FROM contracts WHERE id = ?').get(contractId) as any
  const first = db.prepare('SELECT product_id, supply_unit FROM contract_items WHERE contract_id = ? ORDER BY sort_order, id LIMIT 1').get(contractId) as any
  if (!head || !first) return
  const productAmount = Number(agg.product_amount) || 0
  const quantity = Number(agg.quantity) || 0
  const barrels = Number(agg.barrels) || 0
  const contractAmount = productAmount + (Number(head.freight) || 0) + (Number(head.packaging_fee) || 0)
    - (Number(head.discount) || 0) + (Number(head.other_fee) || 0)
  db.prepare(`UPDATE contracts SET product_id = ?, supply_unit = ?, barrels = ?, quantity = ?,
      net_weight_per_barrel = ?, unit_price_per_kg = ?, unit_price_per_barrel = ?,
      product_amount = ?, contract_amount = ? WHERE id = ?`).run(
    first.product_id, first.supply_unit || 'kg', barrels, quantity,
    barrels > 0 ? quantity / barrels : 0,
    quantity > 0 ? productAmount / quantity : 0,
    barrels > 0 ? productAmount / barrels : 0,
    productAmount, contractAmount, contractId)
}

export function getContracts(filter: ContractFilter): Contract[] {
  let sql = `SELECT c.*, cu.name as customer_name, p.name as product_name
    FROM contracts c
    LEFT JOIN customers cu ON c.customer_id = cu.id
    LEFT JOIN products p ON c.product_id = p.id
    WHERE 1=1`
  const params: any = {}

  if (filter.company_id) {
    sql += ' AND c.company_id = @company_id'
    params.company_id = filter.company_id
  }
  if (filter.customer_id) {
    sql += ' AND c.customer_id = @customer_id'
    params.customer_id = filter.customer_id
  }
  if (filter.product_id) {
    sql += ' AND c.product_id = @product_id'
    params.product_id = filter.product_id
  }
  if (filter.keyword) {
    sql += ' AND (c.contract_no LIKE @keyword OR cu.name LIKE @keyword OR p.name LIKE @keyword OR c.invoice_number LIKE @keyword)'
    params.keyword = `%${filter.keyword}%`
  }
  if (filter.date_from) {
    sql += ' AND c.contract_date >= @date_from'
    params.date_from = filter.date_from
  }
  if (filter.date_to) {
    sql += ' AND c.contract_date <= @date_to'
    params.date_to = filter.date_to
  }
  if (filter.is_overdue !== undefined) {
    sql += ' AND c.is_overdue = @is_overdue'
    params.is_overdue = filter.is_overdue
  }
  if (filter.is_completed !== undefined) {
    sql += ' AND c.is_completed = @is_completed'
    params.is_completed = filter.is_completed
  }
  if (filter.status === 'undelivered') {
    sql += " AND (c.actual_delivery_date IS NULL OR c.actual_delivery_date = '')"
  } else if (filter.status === 'delivered_uninvoiced') {
    sql += " AND (c.actual_delivery_date IS NOT NULL AND c.actual_delivery_date != '')"
    sql += " AND NOT EXISTS (SELECT 1 FROM sales_invoice_records sir WHERE sir.contract_id = c.id)"
  } else if (filter.status === 'invoiced_unpaid') {
    sql += " AND EXISTS (SELECT 1 FROM sales_invoice_records sir WHERE sir.contract_id = c.id)"
    sql += " AND (c.payment_received_date IS NULL OR c.payment_received_date = '')"
  } else if (filter.status === 'completed') {
    sql += ' AND c.is_completed = 1'
  } else if (filter.status === 'uncompleted') {
    sql += ' AND c.is_completed = 0'
  }

  sql += ' ORDER BY c.contract_date DESC, c.id DESC'
  const list = db.prepare(sql).all(params) as Contract[]
  // 用批次开票记录覆盖冗余字段，避免历史数据中 contract 表字段与 records 不一致
  if (list.length > 0) {
    const ids = list.map(c => c.id)
    const placeholders = ids.map(() => '?').join(',')
    const aggs: any[] = db.prepare(`SELECT contract_id, COUNT(*) as cnt,
      COALESCE(SUM(invoice_amount),0) as total_amt,
      MIN(CASE WHEN invoice_date IS NOT NULL AND invoice_date != '' THEN invoice_date END) as first_date
    FROM sales_invoice_records WHERE contract_id IN (${placeholders}) GROUP BY contract_id`).all(...ids)
    const aggsMap = new Map(aggs.map(a => [a.contract_id, a]))
    const noMap: any[] = db.prepare(`SELECT sr.contract_id, sr.invoice_number
      FROM sales_invoice_records sr
      INNER JOIN (
        SELECT contract_id, MIN(invoice_date) as md FROM sales_invoice_records
        WHERE contract_id IN (${placeholders}) AND invoice_date IS NOT NULL AND invoice_date != ''
        GROUP BY contract_id
      ) x ON sr.contract_id = x.contract_id AND sr.invoice_date = x.md
      WHERE sr.contract_id IN (${placeholders})`).all(...ids, ...ids)
    const noMapByContract = new Map(noMap.map(n => [n.contract_id, n.invoice_number]))
    list.forEach(c => {
      const agg = aggsMap.get(c.id)
      if (agg && agg.cnt > 0) {
        if (!c.invoice_date) c.invoice_date = agg.first_date
        if (!c.invoice_amount) c.invoice_amount = agg.total_amt
      }
      if (!c.invoice_number && noMapByContract.has(c.id)) {
        c.invoice_number = noMapByContract.get(c.id)
      }
    })
  }
  return attachItems(list)
}

export function getContractById(id: number): Contract | undefined {
  const c = db.prepare(`SELECT c.*, cu.name as customer_name, p.name as product_name
    FROM contracts c
    LEFT JOIN customers cu ON c.customer_id = cu.id
    LEFT JOIN products p ON c.product_id = p.id
    WHERE c.id = ?`).get(id) as Contract | undefined
  if (c) attachItems([c])
  return c
}

export function addContract(data: Omit<Contract, 'id' | 'create_time' | 'customer_name' | 'product_name'>): Contract {
  const cols = [
    'company_id', 'contract_no', 'contract_date', 'customer_id', 'product_id',
    'supply_unit',
    'barrels', 'net_weight_per_barrel', 'quantity',
    'unit_price_per_kg', 'unit_price_per_barrel', 'product_amount',
    'freight', 'packaging_fee', 'discount', 'other_fee', 'contract_amount',
    'requested_delivery_date', 'payment_terms',
    'actual_delivery_date', 'arrival_date',
    'invoice_date', 'invoice_number', 'invoice_amount',
    'payment_due_date', 'payment_received_date', 'settlement_method',
    'is_overdue', 'is_completed', 'agreed_acceptance_amount',
    'payment_status', 'discount_rate',
    'notes', 'contact_person', 'phone'
  ]
  const placeholders = cols.map(c => `@${c}`).join(', ')
  const params: any = {}
  cols.forEach(c => { params[c] = (data as any)[c] ?? null })
  // 合同头与明细同一事务，避免明细写入失败留下半截数据
  const newId = db.transaction(() => {
    const info = db.prepare(`INSERT INTO contracts (${cols.join(', ')}) VALUES (${placeholders})`).run(params)
    const id = info.lastInsertRowid as number
    if (Array.isArray((data as any).items) && (data as any).items.length > 0) {
      saveContractItems(id, (data as any).items)
    }
    return id
  })()
  return getContractById(newId)!
}

export function updateContract(id: number, data: Partial<Contract>): void {
  const allCols = [
    'contract_no', 'contract_date', 'customer_id', 'product_id',
    'supply_unit',
    'barrels', 'net_weight_per_barrel', 'quantity',
    'unit_price_per_kg', 'unit_price_per_barrel', 'product_amount',
    'freight', 'packaging_fee', 'discount', 'other_fee', 'contract_amount',
    'requested_delivery_date', 'payment_terms',
    'invoice_date', 'invoice_number', 'invoice_amount',
    'payment_due_date', 'settlement_method',
    'is_overdue', 'is_completed', 'agreed_acceptance_amount',
    'discount_rate',
    'notes', 'contact_person', 'phone'
  ]
  // 受保护字段：
  // - actual_delivery_date / arrival_date: 由发货登记维护
  // - payment_received_date / payment_status: 由收款登记维护
  // - invoice_date / invoice_number / invoice_amount: 由 sales_invoice_records 多批次开票同步
  const protectedFields = new Set([
    'actual_delivery_date', 'arrival_date', 'payment_received_date', 'payment_status',
    'invoice_date', 'invoice_number', 'invoice_amount'
  ])
  const fields = allCols.filter(f => (data as any)[f] !== undefined && !protectedFields.has(f))
  const hasItems = Array.isArray((data as any).items)
  db.transaction(() => {
    if (fields.length > 0) {
      const sets = fields.map(f => `${f} = @${f}`).join(', ')
      const params: any = { id }
      fields.forEach(f => { params[f] = (data as any)[f] })
      db.prepare(`UPDATE contracts SET ${sets} WHERE id = @id`).run(params)
    }
    if (hasItems) saveContractItems(id, (data as any).items)
    // 重新同步开票汇总；其内部会一并重算收款状态与逾期
    syncContractInvoice(id)
  })()
}

export function deleteContract(id: number): void {
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM payment_records WHERE contract_id = ?').run(id)
    db.prepare('DELETE FROM delivery_records WHERE contract_id = ?').run(id)
    db.prepare('DELETE FROM sales_invoice_records WHERE contract_id = ?').run(id)
    db.prepare('DELETE FROM contract_items WHERE contract_id = ?').run(id)
    db.prepare('DELETE FROM contracts WHERE id = ?').run(id)
  })
  tx()
}

// ==================== 收款记录 ====================
export function getPaymentRecords(contractId: number): PaymentRecord[] {
  return db.prepare(`SELECT pr.*, c.contract_no, cu.name as customer_name
    FROM payment_records pr
    LEFT JOIN contracts c ON pr.contract_id = c.id
    LEFT JOIN customers cu ON c.customer_id = cu.id
    WHERE pr.contract_id = ?
    ORDER BY pr.payment_date DESC`).all(contractId) as PaymentRecord[]
}

export function getAllPaymentRecords(filter: { company_id?: number; date_from?: string; date_to?: string; payment_method?: string; status?: string; batch_no?: string }): PaymentRecord[] {
  let sql = `SELECT pr.*, c.contract_no, cu.name as customer_name
    FROM payment_records pr
    LEFT JOIN contracts c ON pr.contract_id = c.id
    LEFT JOIN customers cu ON c.customer_id = cu.id
    WHERE 1=1`
  const params: any = {}
  if (filter.company_id) {
    sql += ' AND c.company_id = @company_id'
    params.company_id = filter.company_id
  }
  if (filter.date_from) {
    sql += ' AND pr.payment_date >= @date_from'
    params.date_from = filter.date_from
  }
  if (filter.date_to) {
    sql += ' AND pr.payment_date <= @date_to'
    params.date_to = filter.date_to
  }
  if (filter.payment_method) {
    sql += ' AND pr.payment_method = @payment_method'
    params.payment_method = filter.payment_method
  }
  if (filter.status) {
    sql += ' AND pr.status = @status'
    params.status = filter.status
  }
  if (filter.batch_no) {
    sql += ' AND pr.batch_no LIKE @batch_no'
    params.batch_no = `%${filter.batch_no}%`
  }
  sql += ' ORDER BY pr.payment_date DESC, pr.create_time DESC'
  return db.prepare(sql).all(params) as PaymentRecord[]
}

// 同步合同收款状态：累计已确认收款与合同款比较，并自动计算逾期
function localToday(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function syncContractPaymentStatus(contractId: number): void {
  const contract = db.prepare('SELECT contract_amount, payment_due_date, is_completed FROM contracts WHERE id = ?').get(contractId) as { contract_amount: number; payment_due_date: string; is_completed: number } | undefined
  if (!contract) return
  const sumRow = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM payment_records WHERE contract_id = ? AND status = 'received'").get(contractId) as { total: number }
  const receivedTotal = sumRow.total
  const lastRow = db.prepare("SELECT payment_date FROM payment_records WHERE contract_id = ? AND status = 'received' ORDER BY payment_date DESC, create_time DESC LIMIT 1").get(contractId) as { payment_date: string } | undefined
  let paymentStatus: string
  if (receivedTotal <= 0) {
    paymentStatus = 'unpaid'
  } else if (receivedTotal >= (contract.contract_amount || 0)) {
    paymentStatus = 'paid'
  } else {
    paymentStatus = 'partial'
  }
  // 自动计算逾期：未完结 + 应收款日期早于今天 + 未付清（按本地日期，避免北京时间 0-8 点算成前一天）
  const today = localToday()
  const shouldOverdue = contract.is_completed !== 1
    && contract.payment_due_date
    && contract.payment_due_date < today
    && paymentStatus !== 'paid'
  db.prepare('UPDATE contracts SET payment_status = ?, payment_received_date = ?, is_overdue = ? WHERE id = ?')
    .run(paymentStatus, lastRow?.payment_date || '', shouldOverdue ? 1 : 0, contractId)
}

export function addPaymentRecord(data: Omit<PaymentRecord, 'id' | 'create_time' | 'contract_no' | 'customer_name'>): PaymentRecord {
  const tx = db.transaction(() => {
    // 自动生成批次号：P{合同ID}-{序号}
    const seqRow = db.prepare('SELECT COUNT(*) as c FROM payment_records WHERE contract_id = ?').get(data.contract_id) as { c: number }
    const batchNo = `P${data.contract_id}-${seqRow.c + 1}`
    const status = data.status || 'pending'
    const stmt = db.prepare(`INSERT INTO payment_records (contract_id, payment_date, amount, payment_method, installment_desc, note, batch_no, status, update_time)
      VALUES (@contract_id, @payment_date, @amount, @payment_method, @installment_desc, @note, @batch_no, @status, datetime('now', 'localtime'))`)
    const params = { ...data, batch_no: batchNo, status }
    const info = stmt.run(params)
    syncContractPaymentStatus(data.contract_id)
    return db.prepare('SELECT * FROM payment_records WHERE id = ?').get(info.lastInsertRowid) as PaymentRecord
  })
  return tx()
}

export function updatePaymentRecord(id: number, data: Partial<PaymentRecord>): void {
  const tx = db.transaction(() => {
    const fields = ['payment_date', 'amount', 'payment_method', 'installment_desc', 'note', 'status'].filter(f => (data as any)[f] !== undefined)
    if (fields.length === 0) return
    fields.push('update_time')
    const sets = fields.map(f => f === 'update_time' ? "update_time = datetime('now', 'localtime')" : `${f} = @${f}`).join(', ')
    const params: any = { id }
    fields.forEach(f => { if (f !== 'update_time') params[f] = (data as any)[f] })
    db.prepare(`UPDATE payment_records SET ${sets} WHERE id = @id`).run(params)
    const record = db.prepare('SELECT contract_id FROM payment_records WHERE id = ?').get(id) as { contract_id: number } | undefined
    if (record) syncContractPaymentStatus(record.contract_id)
  })
  tx()
}

export function deletePaymentRecord(id: number): void {
  const tx = db.transaction(() => {
    const record = db.prepare('SELECT contract_id FROM payment_records WHERE id = ?').get(id) as { contract_id: number } | undefined
    db.prepare('DELETE FROM payment_records WHERE id = ?').run(id)
    if (record) syncContractPaymentStatus(record.contract_id)
  })
  tx()
}

// ==================== 发货记录 ====================
export function getDeliveryRecords(contractId: number): DeliveryRecord[] {
  return db.prepare(`SELECT dr.*, c.contract_no, cu.name as customer_name
    FROM delivery_records dr
    LEFT JOIN contracts c ON dr.contract_id = c.id
    LEFT JOIN customers cu ON c.customer_id = cu.id
    WHERE dr.contract_id = ?
    ORDER BY dr.delivery_date DESC`).all(contractId) as DeliveryRecord[]
}

export function getAllDeliveryRecords(filter: { company_id?: number; date_from?: string; date_to?: string; status?: string; batch_no?: string }): DeliveryRecord[] {
  let sql = `SELECT dr.*, c.contract_no, cu.name as customer_name, p.name as product_name
    FROM delivery_records dr
    LEFT JOIN contracts c ON dr.contract_id = c.id
    LEFT JOIN customers cu ON c.customer_id = cu.id
    LEFT JOIN products p ON c.product_id = p.id
    WHERE 1=1`
  const params: any = {}
  if (filter.company_id) {
    sql += ' AND c.company_id = @company_id'
    params.company_id = filter.company_id
  }
  if (filter.date_from) {
    sql += ' AND dr.delivery_date >= @date_from'
    params.date_from = filter.date_from
  }
  if (filter.date_to) {
    sql += ' AND dr.delivery_date <= @date_to'
    params.date_to = filter.date_to
  }
  if (filter.status) {
    sql += ' AND dr.status = @status'
    params.status = filter.status
  }
  if (filter.batch_no) {
    sql += ' AND dr.batch_no LIKE @batch_no'
    params.batch_no = `%${filter.batch_no}%`
  }
  sql += ' ORDER BY dr.delivery_date DESC, dr.create_time DESC'
  return db.prepare(sql).all(params) as DeliveryRecord[]
}

// 同步合同发货状态：累计已发货数量与合同数量比较
function syncContractDeliveryStatus(contractId: number): void {
  // 发货日期=第一批发货时间（升序取最早），到货日期=最后一批到货时间（降序取最晚）
  const firstDel = db.prepare("SELECT actual_delivery_date FROM delivery_records WHERE contract_id = ? AND actual_delivery_date != '' ORDER BY actual_delivery_date ASC, create_time ASC LIMIT 1").get(contractId) as { actual_delivery_date: string } | undefined
  const lastArrival = db.prepare("SELECT arrival_date FROM delivery_records WHERE contract_id = ? AND arrival_date != '' ORDER BY arrival_date DESC, create_time DESC LIMIT 1").get(contractId) as { arrival_date: string } | undefined
  const hasRecords = firstDel || lastArrival
  if (hasRecords) {
    db.prepare('UPDATE contracts SET actual_delivery_date = ?, arrival_date = ? WHERE id = ?')
      .run(firstDel?.actual_delivery_date || '', lastArrival?.arrival_date || '', contractId)
  } else {
    db.prepare("UPDATE contracts SET actual_delivery_date = '', arrival_date = '' WHERE id = ?").run(contractId)
  }
}

// 批量同步所有合同的发货/到货日期（修复历史数据）
export function syncAllContractsDeliveryStatus(): void {
  const contractIds = db.prepare('SELECT DISTINCT contract_id FROM delivery_records').all() as { contract_id: number }[]
  for (const { contract_id } of contractIds) {
    syncContractDeliveryStatus(contract_id)
  }
}

// 启动时重算全部合同的收款状态与逾期（到期日跨过后无人编辑也能显示逾期）
function syncAllContractsPaymentStatus(): void {
  const ids = db.prepare('SELECT id FROM contracts').all() as { id: number }[]
  db.transaction(() => { ids.forEach(({ id }) => syncContractPaymentStatus(id)) })()
}

export function addDeliveryRecord(data: Omit<DeliveryRecord, 'id' | 'create_time' | 'contract_no' | 'customer_name'>): DeliveryRecord {
  const tx = db.transaction(() => {
    // 自动生成批次号：D{合同ID}-{序号}
    const seqRow = db.prepare('SELECT COUNT(*) as c FROM delivery_records WHERE contract_id = ?').get(data.contract_id) as { c: number }
    const batchNo = `D${data.contract_id}-${seqRow.c + 1}`
    const status = data.status || 'pending'
    const stmt = db.prepare(`INSERT INTO delivery_records (contract_id, delivery_date, quantity, actual_delivery_date, arrival_date, note, batch_no, status, barrels, net_weight_per_barrel, requested_delivery_date, update_time)
      VALUES (@contract_id, @delivery_date, @quantity, @actual_delivery_date, @arrival_date, @note, @batch_no, @status, @barrels, @net_weight_per_barrel, @requested_delivery_date, datetime('now', 'localtime'))`)
    const params = { ...data, batch_no: batchNo, status, barrels: data.barrels || 0, net_weight_per_barrel: data.net_weight_per_barrel || 0, requested_delivery_date: data.requested_delivery_date || null }
    const info = stmt.run(params)
    syncContractDeliveryStatus(data.contract_id)
    // 同步要求发货日期到合同
    if (data.requested_delivery_date) {
      db.prepare('UPDATE contracts SET requested_delivery_date = ? WHERE id = ?').run(data.requested_delivery_date, data.contract_id)
    }
    return db.prepare('SELECT * FROM delivery_records WHERE id = ?').get(info.lastInsertRowid) as DeliveryRecord
  })
  return tx()
}

export function updateDeliveryRecord(id: number, data: Partial<DeliveryRecord>): void {
  const tx = db.transaction(() => {
    const fields = ['delivery_date', 'quantity', 'actual_delivery_date', 'arrival_date', 'note', 'status', 'barrels', 'net_weight_per_barrel', 'requested_delivery_date'].filter(f => (data as any)[f] !== undefined)
    if (fields.length === 0) return
    fields.push('update_time')
    const sets = fields.map(f => f === 'update_time' ? "update_time = datetime('now', 'localtime')" : `${f} = @${f}`).join(', ')
    const params: any = { id }
    fields.forEach(f => { if (f !== 'update_time') params[f] = (data as any)[f] })
    db.prepare(`UPDATE delivery_records SET ${sets} WHERE id = @id`).run(params)
    const record = db.prepare('SELECT contract_id FROM delivery_records WHERE id = ?').get(id) as { contract_id: number } | undefined
    if (record) {
      syncContractDeliveryStatus(record.contract_id)
      // 同步要求发货日期到合同
      if (data.requested_delivery_date !== undefined) {
        db.prepare('UPDATE contracts SET requested_delivery_date = ? WHERE id = ?').run(data.requested_delivery_date || null, record.contract_id)
      }
    }
  })
  tx()
}

export function deleteDeliveryRecord(id: number): void {
  const tx = db.transaction(() => {
    const record = db.prepare('SELECT contract_id FROM delivery_records WHERE id = ?').get(id) as { contract_id: number } | undefined
    db.prepare('DELETE FROM delivery_records WHERE id = ?').run(id)
    if (record) syncContractDeliveryStatus(record.contract_id)
  })
  tx()
}

// ==================== 销售发票记录（多批次开票） ====================

// 获取所有销售发票记录（带合同/客户/产品信息）
export function getAllSalesInvoiceRecords(filter: any): any[] {
  let sql = `SELECT sir.*, c.contract_no, cu.name as customer_name, p.name as product_name
    FROM sales_invoice_records sir
    LEFT JOIN contracts c ON sir.contract_id = c.id
    LEFT JOIN customers cu ON c.customer_id = cu.id
    LEFT JOIN products p ON c.product_id = p.id
    WHERE c.company_id = ?`
  const params: any[] = [filter.company_id]
  if (filter.date_from) {
    sql += ' AND sir.invoice_date >= ?'
    params.push(filter.date_from)
  }
  if (filter.date_to) {
    sql += ' AND sir.invoice_date <= ?'
    params.push(filter.date_to)
  }
  if (filter.keyword) {
    sql += ' AND (c.contract_no LIKE ? OR cu.name LIKE ? OR p.name LIKE ? OR sir.invoice_number LIKE ?)'
    const kw = `%${filter.keyword}%`
    params.push(kw, kw, kw, kw)
  }
  sql += ' ORDER BY sir.invoice_date DESC, sir.create_time DESC'
  return db.prepare(sql).all(...params)
}

// 获取某个合同的所有发票记录
export function getSalesInvoicesByContract(contractId: number): any[] {
  return db.prepare(`SELECT sir.*, c.contract_no, cu.name as customer_name, p.name as product_name
    FROM sales_invoice_records sir
    LEFT JOIN contracts c ON sir.contract_id = c.id
    LEFT JOIN customers cu ON c.customer_id = cu.id
    LEFT JOIN products p ON c.product_id = p.id
    WHERE sir.contract_id = ?
    ORDER BY sir.invoice_date DESC, sir.create_time DESC`).all(contractId)
}

export function addSalesInvoice(data: any): any {
  const tx = db.transaction(() => {
    const seqRow = db.prepare('SELECT COUNT(*) as c FROM sales_invoice_records WHERE contract_id = ?').get(data.contract_id) as { c: number }
    const batchNo = `SI${data.contract_id}-${seqRow.c + 1}`
    const info = db.prepare(`INSERT INTO sales_invoice_records (contract_id, invoice_date, invoice_number, invoice_barrels, invoice_net_weight_per_barrel, invoice_quantity, invoice_amount, payment_due_date, note, batch_no, update_time)
      VALUES (@contract_id, @invoice_date, @invoice_number, @invoice_barrels, @invoice_net_weight_per_barrel, @invoice_quantity, @invoice_amount, @payment_due_date, @note, @batch_no, datetime('now', 'localtime'))`).run({
      ...data,
      invoice_barrels: data.invoice_barrels || 0,
      invoice_net_weight_per_barrel: data.invoice_net_weight_per_barrel || 0,
      invoice_quantity: data.invoice_quantity || 0,
      invoice_amount: data.invoice_amount || 0,
      payment_due_date: data.payment_due_date || null,
      batch_no: batchNo
    })
    syncContractInvoice(data.contract_id)
    return db.prepare('SELECT * FROM sales_invoice_records WHERE id = ?').get(info.lastInsertRowid)
  })
  return tx()
}

export function updateSalesInvoice(id: number, data: any): void {
  const tx = db.transaction(() => {
    const fields = ['invoice_date', 'invoice_number', 'invoice_barrels', 'invoice_net_weight_per_barrel', 'invoice_quantity', 'invoice_amount', 'payment_due_date', 'note'].filter(f => (data as any)[f] !== undefined)
    if (fields.length === 0) return
    fields.push('update_time')
    const sets = fields.map(f => f === 'update_time' ? "update_time = datetime('now', 'localtime')" : `${f} = @${f}`).join(', ')
    const params: any = { id }
    fields.forEach(f => { if (f !== 'update_time') params[f] = (data as any)[f] })
    db.prepare(`UPDATE sales_invoice_records SET ${sets} WHERE id = @id`).run(params)
    const record = db.prepare('SELECT contract_id FROM sales_invoice_records WHERE id = ?').get(id) as { contract_id: number } | undefined
    if (record) syncContractInvoice(record.contract_id)
  })
  tx()
}

export function deleteSalesInvoice(id: number): void {
  const tx = db.transaction(() => {
    const record = db.prepare('SELECT contract_id FROM sales_invoice_records WHERE id = ?').get(id) as { contract_id: number } | undefined
    db.prepare('DELETE FROM sales_invoice_records WHERE id = ?').run(id)
    if (record) syncContractInvoice(record.contract_id)
  })
  tx()
}

// 同步合同累计开票信息
function syncContractInvoice(contractId: number): void {
  const row = db.prepare('SELECT COUNT(*) as cnt, COALESCE(SUM(invoice_amount),0) as total FROM sales_invoice_records WHERE contract_id = ?').get(contractId) as { cnt: number, total: number }
  const firstInvoice = db.prepare('SELECT invoice_date, invoice_number, payment_due_date FROM sales_invoice_records WHERE contract_id = ? ORDER BY invoice_date ASC LIMIT 1').get(contractId) as any
  const hasInvoice = row.cnt > 0
  db.prepare('UPDATE contracts SET invoice_date = ?, invoice_number = ?, invoice_amount = ? WHERE id = ?')
    .run(hasInvoice ? firstInvoice.invoice_date : '', hasInvoice ? firstInvoice.invoice_number : '', row.total, contractId)
  // 发票带了应收款日期才覆盖；没有时保留「应收款登记」手填的日期
  if (hasInvoice && firstInvoice.payment_due_date) {
    db.prepare('UPDATE contracts SET payment_due_date = ? WHERE id = ?').run(firstInvoice.payment_due_date, contractId)
  }
  // 应收款日期可能变化，逾期需要重算
  syncContractPaymentStatus(contractId)
}

// ==================== 仪表盘统计 ====================
export function getDashboardStats(companyId?: number): any {
  // 用只读 transaction 包裹多次查询，减少 better-sqlite3 每条语句隐式事务的开销，
  // 让主进程尽快释放，避免选择公司时阻塞渲染进程的 IPC 请求
  return db.transaction(() => {
    const cid = Number(companyId) || 0
    const cFilter = cid ? `WHERE c.company_id = ${cid}` : ''
    const cFilter2 = cid ? `WHERE company_id = ${cid}` : ''

    // 应收总额：未完成合同的（合同金额 - 已收款），超收的合同不计负数
    const receivable = db.prepare(`SELECT COALESCE(SUM(MAX(0, c.contract_amount - COALESCE(pr.paid, 0))), 0) as total
      FROM contracts c
      LEFT JOIN (SELECT contract_id, SUM(amount) as paid FROM payment_records WHERE status = 'received' GROUP BY contract_id) pr ON c.id = pr.contract_id
      ${cFilter} ${cFilter ? 'AND' : 'WHERE'} c.is_completed = 0`).get() as { total: number }

    // 逾期数量和金额（扣除已收款）
    const overdue = db.prepare(`SELECT COUNT(*) as count, COALESCE(SUM(MAX(0, c.contract_amount - COALESCE(pr.paid, 0))), 0) as amount
      FROM contracts c
      LEFT JOIN (SELECT contract_id, SUM(amount) as paid FROM payment_records WHERE status = 'received' GROUP BY contract_id) pr ON c.id = pr.contract_id
      ${cFilter} ${cFilter ? 'AND' : 'WHERE'} c.is_overdue = 1`).get() as { count: number; amount: number }

    const now = new Date()
    const monthStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`
    const monthEnd = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-31`
    const invoiced = db.prepare(`SELECT COALESCE(SUM(sir.invoice_amount), 0) as total
      FROM sales_invoice_records sir
      LEFT JOIN contracts c ON sir.contract_id = c.id
      ${cFilter ? 'WHERE c.company_id = ' + cid + ' AND' : 'WHERE'} sir.invoice_date >= ? AND sir.invoice_date <= ?`).get(monthStart, monthEnd) as { total: number }

    // 本月收款金额（仅已确认收款）
    const received = db.prepare(`SELECT COALESCE(SUM(pr.amount), 0) as total
      FROM payment_records pr
      LEFT JOIN contracts c ON pr.contract_id = c.id
      ${cFilter ? 'WHERE c.company_id = ' + cid + ' AND' : 'WHERE'} pr.status = 'received' AND pr.payment_date >= ? AND pr.payment_date <= ?`).get(monthStart, monthEnd) as { total: number }

    const activeCount = db.prepare(`SELECT COUNT(*) as c FROM contracts ${cFilter2} ${cFilter2 ? 'AND' : 'WHERE'} is_completed = 0`).get() as { c: number }

    const recentSql = `SELECT c.*, cu.name as customer_name, p.name as product_name
      FROM contracts c
      LEFT JOIN customers cu ON c.customer_id = cu.id
      LEFT JOIN products p ON c.product_id = p.id
      ${cFilter}
      ORDER BY c.create_time DESC LIMIT 10`
    const recent = db.prepare(recentSql).all() as Contract[]

    // 逾期合同（关联 payment_records 计算实际已收款）
    const overdueSql = `SELECT c.*, cu.name as customer_name, p.name as product_name,
      COALESCE(pr.paid_amount, 0) as paid_amount
      FROM contracts c
      LEFT JOIN customers cu ON c.customer_id = cu.id
      LEFT JOIN products p ON c.product_id = p.id
      LEFT JOIN (SELECT contract_id, SUM(amount) as paid_amount FROM payment_records WHERE status = 'received' GROUP BY contract_id) pr ON c.id = pr.contract_id
      ${cFilter ? 'WHERE c.company_id = ' + cid + ' AND' : 'WHERE'} c.is_overdue = 1
      ORDER BY c.contract_date DESC LIMIT 10`
    const overdueContracts = db.prepare(overdueSql).all() as Contract[]

    return {
      totalReceivable: receivable.total,
      overdueCount: overdue.count,
      overdueAmount: overdue.amount,
      thisMonthInvoiceAmount: invoiced.total,
      thisMonthReceivedAmount: received.total,
      activeContractCount: activeCount.c,
      recentContracts: recent,
      overdueContracts
    }
  })()
}

// ==================== 报表统计 ====================
export function getReceivableList(companyId?: number): Contract[] {
  const sql = `SELECT c.*, cu.name as customer_name, p.name as product_name
    FROM contracts c
    LEFT JOIN customers cu ON c.customer_id = cu.id
    LEFT JOIN products p ON c.product_id = p.id
    ${companyId ? 'WHERE c.company_id = ' + companyId : ''}
    ORDER BY c.is_overdue DESC, c.payment_due_date ASC`
  return db.prepare(sql).all() as Contract[]
}

export function getPaymentSummary(companyId: number, dateFrom: string, dateTo: string): any[] {
  const sql = `SELECT pr.payment_date, pr.amount, pr.payment_method, pr.installment_desc,
    c.contract_no, cu.name as customer_name, p.name as product_name
    FROM payment_records pr
    LEFT JOIN contracts c ON pr.contract_id = c.id
    LEFT JOIN customers cu ON c.customer_id = cu.id
    LEFT JOIN products p ON c.product_id = p.id
    WHERE c.company_id = ? AND pr.payment_date >= ? AND pr.payment_date <= ?
    ORDER BY pr.payment_date DESC`
  return db.prepare(sql).all(companyId, dateFrom, dateTo)
}

export function closeDatabase(): void {
  if (db) db.close()
}

// ==================== 数据备份 / 恢复 ====================
export function backupDatabase(targetPath: string): void {
  // 将 WAL 日志合并进主库，确保备份完整
  db.pragma('wal_checkpoint(TRUNCATE)')
  // 使用 SQLite backup API 生成完整备份文件
  db.backup(targetPath)
}

export function restoreDatabase(sourcePath: string): void {
  // 关闭当前连接
  closeDatabase()
  // 删除 WAL/SHM 临时文件，避免与新库冲突
  const walPath = dbPath + '-wal'
  const shmPath = dbPath + '-shm'
  if (existsSync(walPath)) unlinkSync(walPath)
  if (existsSync(shmPath)) unlinkSync(shmPath)
  // 用备份文件覆盖当前数据库
  copyFileSync(sourcePath, dbPath)
  // 重新打开连接
  db = new Database(dbPath)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
}

// ==================== 供应商 ====================
export function getSuppliers(companyId: number): Supplier[] {
  return db.prepare('SELECT * FROM suppliers WHERE company_id = ? ORDER BY name').all(companyId) as Supplier[]
}

export function addSupplier(data: Omit<Supplier, 'id' | 'create_time'>): Supplier {
  const dupName = db.prepare('SELECT id FROM suppliers WHERE company_id = ? AND name = ?').get(data.company_id, data.name)
  if (dupName) throw new Error('供应商名称已存在，不能重复')
  if (data.code) {
    const dupCode = db.prepare('SELECT id FROM suppliers WHERE company_id = ? AND code = ?').get(data.company_id, data.code)
    if (dupCode) throw new Error('供应商编号已存在，不能重复')
  }
  const info = db.prepare(`INSERT INTO suppliers (company_id, code, name, contact_person, phone, address, bank_account, bank_name, note)
    VALUES (@company_id, @code, @name, @contact_person, @phone, @address, @bank_account, @bank_name, @note)`).run(data)
  return db.prepare('SELECT * FROM suppliers WHERE id = ?').get(info.lastInsertRowid) as Supplier
}

export function updateSupplier(id: number, data: Partial<Supplier>): void {
  if (data.name) {
    const cur = db.prepare('SELECT company_id FROM suppliers WHERE id = ?').get(id) as { company_id: number }
    const dupName = db.prepare('SELECT id FROM suppliers WHERE company_id = ? AND name = ? AND id != ?').get(cur.company_id, data.name, id)
    if (dupName) throw new Error('供应商名称已存在，不能重复')
  }
  if (data.code) {
    const cur = db.prepare('SELECT company_id FROM suppliers WHERE id = ?').get(id) as { company_id: number }
    const dupCode = db.prepare('SELECT id FROM suppliers WHERE company_id = ? AND code = ? AND id != ?').get(cur.company_id, data.code, id)
    if (dupCode) throw new Error('供应商编号已存在，不能重复')
  }
  const fields = ['code', 'name', 'contact_person', 'phone', 'address', 'bank_account', 'bank_name', 'note'].filter(f => (data as any)[f] !== undefined)
  if (fields.length === 0) return
  const sets = fields.map(f => `${f} = @${f}`).join(', ')
  const params: any = { id }
  fields.forEach(f => { params[f] = (data as any)[f] })
  db.prepare(`UPDATE suppliers SET ${sets} WHERE id = @id`).run(params)
}

export function deleteSupplier(id: number): void {
  const purchases = db.prepare('SELECT COUNT(*) as c FROM purchases WHERE supplier_id = ?').get(id) as { c: number }
  if (purchases.c > 0) {
    throw new Error('该供应商已有采购记录，无法删除')
  }
  db.prepare('DELETE FROM suppliers WHERE id = ?').run(id)
}

// ==================== 库存 ====================
export function getInventory(companyId: number): Inventory[] {
  return db.prepare(`SELECT i.*, p.name as product_name
    FROM inventory i
    LEFT JOIN products p ON i.product_id = p.id
    WHERE i.company_id = ?
    ORDER BY p.name`).all(companyId) as Inventory[]
}

// 更新库存（入库/出库时调用）
// movement_type: 'inbound' 入库 / 'outbound' 出库
// 使用加权平均法计算单位成本
function updateInventory(companyId: number, productId: number, quantity: number, unitPrice: number, movementType: string, barrels: number = 0): void {
  const existing = db.prepare('SELECT * FROM inventory WHERE company_id = ? AND product_id = ?').get(companyId, productId) as Inventory | undefined
  if (movementType === 'inbound') {
    if (existing) {
      // 加权平均: 新单位成本 = (原金额 + 入库金额) / (原数量 + 入库数量)
      const newQty = existing.current_quantity + quantity
      const newAmt = existing.current_amount + quantity * unitPrice
      const newCost = newQty > 0 ? newAmt / newQty : unitPrice
      const newBarrels = (existing.barrels || 0) + barrels
      db.prepare('UPDATE inventory SET current_quantity = ?, current_amount = ?, unit_cost = ?, barrels = ?, update_time = datetime(\'now\', \'localtime\') WHERE id = ?')
        .run(newQty, newAmt, newCost, newBarrels, existing.id)
    } else {
      db.prepare('INSERT INTO inventory (company_id, product_id, current_quantity, current_amount, unit_cost, barrels, update_time) VALUES (?, ?, ?, ?, ?, ?, datetime(\'now\', \'localtime\'))')
        .run(companyId, productId, quantity, quantity * unitPrice, unitPrice, barrels)
    }
  } else {
    // 出库：按当前单位成本减少金额
    if (!existing || existing.current_quantity < quantity) {
      throw new Error('库存不足，无法出库')
    }
    const newQty = existing.current_quantity - quantity
    const newAmt = newQty * existing.unit_cost
    const newBarrels = Math.max(0, (existing.barrels || 0) - barrels)
    db.prepare('UPDATE inventory SET current_quantity = ?, current_amount = ?, barrels = ?, update_time = datetime(\'now\', \'localtime\') WHERE id = ?')
      .run(newQty, newAmt, newBarrels, existing.id)
  }
}

// 手动调整库存
export function adjustInventory(companyId: number, productId: number, quantity: number, unitPrice: number, movementType: string, movementDate: string, operator: string, note: string, barrels: number = 0, netWeightPerBarrel: number = 0): void {
  const tx = db.transaction(() => {
    updateInventory(companyId, productId, quantity, unitPrice, movementType, barrels)
    db.prepare(`INSERT INTO stock_movements (company_id, product_id, movement_type, quantity, unit_price, amount, movement_date, ref_type, ref_id, ref_no, operator, note, barrels, net_weight_per_barrel)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'manual', 0, '', ?, ?, ?, ?)`)
      .run(companyId, productId, movementType, quantity, unitPrice, quantity * unitPrice, movementDate, operator, note, barrels, netWeightPerBarrel)
  })
  tx()
}

// ==================== 入出库流水 ====================
export function getStockMovements(companyId: number, filter?: { product_id?: number; movement_type?: string; date_from?: string; date_to?: string }): StockMovement[] {
  let sql = `SELECT sm.*, p.name as product_name
    FROM stock_movements sm
    LEFT JOIN products p ON sm.product_id = p.id
    WHERE sm.company_id = ?`
  const params: any[] = [companyId]
  if (filter?.product_id) { sql += ' AND sm.product_id = ?'; params.push(filter.product_id) }
  if (filter?.movement_type) { sql += ' AND sm.movement_type = ?'; params.push(filter.movement_type) }
  if (filter?.date_from) { sql += ' AND sm.movement_date >= ?'; params.push(filter.date_from) }
  if (filter?.date_to) { sql += ' AND sm.movement_date <= ?'; params.push(filter.date_to) }
  sql += ' ORDER BY sm.movement_date DESC, sm.id DESC'
  return db.prepare(sql).all(...params) as StockMovement[]
}

// ==================== 采购单 ====================
// 给采购单附加明细
function attachPurchaseItems(list: Purchase[]): Purchase[] {
  if (list.length === 0) return list
  const ids = list.map(p => p.id)
  const placeholders = ids.map(() => '?').join(',')
  const items = db.prepare(`SELECT pi.*, p.name as product_name
    FROM purchase_items pi LEFT JOIN products p ON pi.product_id = p.id
    WHERE pi.purchase_id IN (${placeholders}) ORDER BY pi.sort_order, pi.id`).all(...ids) as any[]
  const map = new Map<number, any[]>()
  items.forEach(it => {
    if (!map.has(it.purchase_id)) map.set(it.purchase_id, [])
    map.get(it.purchase_id)!.push(it)
  })
  list.forEach(p => { p.items = map.get(p.id) || [] })
  return list
}

// 保存采购明细并把汇总值写回采购单头，保证入库/报表仍按采购单读取
function savePurchaseItems(purchaseId: number, items: any[]): void {
  db.prepare('DELETE FROM purchase_items WHERE purchase_id = ?').run(purchaseId)
  if (!items || items.length === 0) return
  const stmt = db.prepare(`INSERT INTO purchase_items
    (purchase_id, product_id, supply_unit, barrels, net_weight_per_barrel, quantity, unit_price, unit_price_per_barrel, product_amount, note, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
  items.forEach((it, i) => {
    stmt.run(purchaseId, it.product_id || null, it.supply_unit || 'kg',
      Number(it.barrels) || 0, Number(it.net_weight_per_barrel) || 0, Number(it.quantity) || 0,
      Number(it.unit_price) || 0, Number(it.unit_price_per_barrel) || 0, Number(it.product_amount) || 0,
      it.note || '', i)
  })
  const agg = db.prepare(`SELECT COALESCE(SUM(barrels),0) as barrels,
      COALESCE(SUM(quantity),0) as quantity, COALESCE(SUM(product_amount),0) as product_amount
    FROM purchase_items WHERE purchase_id = ?`).get(purchaseId) as any
  const first = db.prepare('SELECT product_id, supply_unit FROM purchase_items WHERE purchase_id = ? ORDER BY sort_order, id LIMIT 1').get(purchaseId) as any
  const head = db.prepare('SELECT import_tariff, import_consumption_tax, import_vat FROM purchases WHERE id = ?').get(purchaseId) as any
  if (!first || !head) return
  const productAmount = Number(agg.product_amount) || 0
  const quantity = Number(agg.quantity) || 0
  const barrels = Number(agg.barrels) || 0
  const tax = (Number(head.import_tariff) || 0) + (Number(head.import_consumption_tax) || 0) + (Number(head.import_vat) || 0)
  db.prepare(`UPDATE purchases SET product_id = ?, supply_unit = ?, barrels = ?, quantity = ?,
      net_weight_per_barrel = ?, unit_price = ?, unit_price_per_barrel = ?, product_amount = ?, amount = ? WHERE id = ?`).run(
    first.product_id, first.supply_unit || 'kg', barrels, quantity,
    barrels > 0 ? quantity / barrels : 0,
    quantity > 0 ? productAmount / quantity : 0,
    barrels > 0 ? productAmount / barrels : 0,
    productAmount, productAmount + tax, purchaseId)
}

export function getPurchases(companyId: number, filter?: { status?: string; keyword?: string }): Purchase[] {
  let sql = `SELECT pu.*, s.name as supplier_name, p.name as product_name
    FROM purchases pu
    LEFT JOIN suppliers s ON pu.supplier_id = s.id
    LEFT JOIN products p ON pu.product_id = p.id
    WHERE pu.company_id = ?`
  const params: any[] = [companyId]
  if (filter?.status) { sql += ' AND pu.status = ?'; params.push(filter.status) }
  if (filter?.keyword) {
    sql += ' AND (pu.purchase_no LIKE ? OR s.name LIKE ? OR p.name LIKE ?)'
    const kw = `%${filter.keyword}%`
    params.push(kw, kw, kw)
  }
  sql += ' ORDER BY pu.purchase_date DESC, pu.id DESC'
  const list = db.prepare(sql).all(...params) as Purchase[]
  // 用收票批次记录覆盖冗余字段，防止历史数据不一致
  if (list.length > 0) {
    const ids = list.map(p => p.id)
    const placeholders = ids.map(() => '?').join(',')
    const aggs: any[] = db.prepare(`SELECT purchase_id, COUNT(*) as cnt,
      COALESCE(SUM(invoice_amount),0) as total_amt,
      MIN(CASE WHEN invoice_date IS NOT NULL AND invoice_date != '' THEN invoice_date END) as first_date
    FROM purchase_invoices WHERE purchase_id IN (${placeholders}) GROUP BY purchase_id`).all(...ids)
    const aggsMap = new Map(aggs.map(a => [a.purchase_id, a]))
    const noMap: any[] = db.prepare(`SELECT sr.purchase_id, sr.invoice_number
      FROM purchase_invoices sr
      INNER JOIN (
        SELECT purchase_id, MIN(invoice_date) as md FROM purchase_invoices
        WHERE purchase_id IN (${placeholders}) AND invoice_date IS NOT NULL AND invoice_date != ''
        GROUP BY purchase_id
      ) x ON sr.purchase_id = x.purchase_id AND sr.invoice_date = x.md
      WHERE sr.purchase_id IN (${placeholders})`).all(...ids, ...ids)
    const noMapByPurchase = new Map(noMap.map(n => [n.purchase_id, n.invoice_number]))
    list.forEach(p => {
      const agg = aggsMap.get(p.id)
      if (agg && agg.cnt > 0) {
        if (!p.invoice_date) p.invoice_date = agg.first_date
        if (!p.invoice_amount) p.invoice_amount = agg.total_amt
        if (!p.invoice_received) p.invoice_received = 1
      }
      if (!p.invoice_no && noMapByPurchase.has(p.id)) {
        p.invoice_no = noMapByPurchase.get(p.id)
      }
    })
  }
  return attachPurchaseItems(list)
}

export function getPurchaseById(id: number): Purchase | undefined {
  const p = db.prepare(`SELECT pu.*, s.name as supplier_name, p.name as product_name
    FROM purchases pu
    LEFT JOIN suppliers s ON pu.supplier_id = s.id
    LEFT JOIN products p ON pu.product_id = p.id
    WHERE pu.id = ?`).get(id) as Purchase | undefined
  if (p) attachPurchaseItems([p])
  return p
}

export function addPurchase(data: any): Purchase {
  const cols = ['company_id', 'purchase_no', 'purchase_date', 'supplier_id', 'product_id',
    'supply_unit', 'barrels', 'net_weight_per_barrel',
    'quantity', 'unit_price', 'unit_price_per_barrel', 'amount', 'product_amount',
    'import_tariff', 'import_consumption_tax', 'import_vat',
    'expected_arrival_date', 'requested_date',
    'invoice_received', 'invoice_no', 'invoice_amount', 'invoice_date', 'payment_method',
    'settlement_method', 'is_completed', 'contact_person', 'contact_phone',
    'note']
  const placeholders = cols.map(c => `@${c}`).join(', ')
  const params: any = {}
  cols.forEach(c => { params[c] = (data as any)[c] ?? null })
  const newId = db.transaction(() => {
    const info = db.prepare(`INSERT INTO purchases (${cols.join(', ')}) VALUES (${placeholders})`).run(params)
    const id = info.lastInsertRowid as number
    if (Array.isArray(data.items) && data.items.length > 0) savePurchaseItems(id, data.items)
    return id
  })()
  return getPurchaseById(newId)!
}

export function updatePurchase(id: number, data: Partial<Purchase>): void {
  const allCols = ['purchase_no', 'purchase_date', 'supplier_id', 'product_id',
    'supply_unit', 'barrels', 'net_weight_per_barrel',
    'quantity', 'unit_price', 'unit_price_per_barrel', 'amount', 'product_amount',
    'import_tariff', 'import_consumption_tax', 'import_vat',
    'expected_arrival_date', 'requested_date', 'actual_arrival_date',
    'received_quantity', 'qc_result', 'receiver', 'status',
    'invoice_received', 'invoice_no', 'invoice_amount', 'invoice_date', 'payment_method',
    'settlement_method', 'is_completed', 'contact_person', 'contact_phone',
    'note']
  // 受保护字段：由入库/收票单据同步维护，禁止合同编辑页面覆盖
  const protectedFields = new Set([
    'actual_arrival_date', 'received_quantity', 'qc_result', 'receiver', 'status',
    'invoice_received', 'invoice_no', 'invoice_amount', 'invoice_date'
  ])
  const fields = allCols.filter(f => (data as any)[f] !== undefined && !protectedFields.has(f))
  const hasItems = Array.isArray((data as any).items)
  db.transaction(() => {
    if (fields.length > 0) {
      const sets = fields.map(f => `${f} = @${f}`).join(', ')
      const params: any = { id }
      fields.forEach(f => { params[f] = (data as any)[f] })
      db.prepare(`UPDATE purchases SET ${sets} WHERE id = @id`).run(params)
    }
    if (hasItems) savePurchaseItems(id, (data as any).items)
    // 保存后重新同步入库状态与收票汇总
    syncPurchaseInvoice(id)
    syncPurchaseReceipt(id)
  })()
}

// 采购入库：更新采购单状态 + 写入库存 + 记录流水
export function purchaseInbound(id: number, receivedQty: number, arrivalDate: string, qcResult: string, receiver: string): void {
  const purchase = getPurchaseById(id)
  if (!purchase) throw new Error('采购单不存在')
  if (purchase.status === 'completed') throw new Error('该采购单已入库')
  const tx = db.transaction(() => {
    // 更新采购单
    const newStatus = receivedQty >= purchase.quantity ? 'completed' : 'partial'
    db.prepare(`UPDATE purchases SET received_quantity = ?, actual_arrival_date = ?, qc_result = ?, receiver = ?, status = ? WHERE id = ?`)
      .run(receivedQty, arrivalDate, qcResult, receiver, newStatus, id)
    // 更新库存
    updateInventory(purchase.company_id, purchase.product_id, receivedQty, purchase.unit_price, 'inbound')
    // 记录流水
    db.prepare(`INSERT INTO stock_movements (company_id, product_id, movement_type, quantity, unit_price, amount, movement_date, ref_type, ref_id, ref_no, operator, note)
      VALUES (?, ?, 'inbound', ?, ?, ?, ?, 'purchase', ?, ?, ?, '采购入库')`)
      .run(purchase.company_id, purchase.product_id, receivedQty, purchase.unit_price, receivedQty * purchase.unit_price, arrivalDate, id, purchase.purchase_no, receiver)
  })
  tx()
}

// 删除采购单：与销售 deleteContract 行为一致——不做状态限制，连同全部子单据级联删除
export function deletePurchase(id: number): void {
  const tx = db.transaction(() => {
    // 所有子表都要清理，否则外键约束会阻止删除
    db.prepare('DELETE FROM purchase_receipt_records WHERE purchase_id = ?').run(id)
    db.prepare('DELETE FROM purchase_invoices WHERE purchase_id = ?').run(id)
    db.prepare('DELETE FROM purchase_payments WHERE purchase_id = ?').run(id)
    db.prepare('DELETE FROM purchase_returns WHERE purchase_id = ?').run(id)
    db.prepare('DELETE FROM purchase_receipt_records WHERE purchase_id = ?').run(id)
    db.prepare('DELETE FROM purchase_items WHERE purchase_id = ?').run(id)
    db.prepare('DELETE FROM purchases WHERE id = ?').run(id)
  })
  tx()
}

// ==================== 采购付款 ====================
export function getPurchasePayments(purchaseId: number): PurchasePayment[] {
  return db.prepare(`SELECT pp.*, pu.purchase_no
    FROM purchase_payments pp
    LEFT JOIN purchases pu ON pp.purchase_id = pu.id
    WHERE pp.purchase_id = ?
    ORDER BY pp.payment_date DESC`).all(purchaseId) as PurchasePayment[]
}

export function addPurchasePayment(data: any): PurchasePayment {
  const info = db.prepare(`INSERT INTO purchase_payments (purchase_id, payment_date, amount, payment_method, installment_desc, note)
    VALUES (@purchase_id, @payment_date, @amount, @payment_method, @installment_desc, @note)`).run(data)
  return db.prepare('SELECT * FROM purchase_payments WHERE id = ?').get(info.lastInsertRowid) as PurchasePayment
}

export function updatePurchasePayment(id: number, data: any): void {
  const fields = ['purchase_id', 'payment_date', 'amount', 'payment_method', 'installment_desc', 'note'].filter(f => data[f] !== undefined)
  if (fields.length === 0) return
  const sets = fields.map(f => `${f} = @${f}`).join(', ')
  const params: any = { id }
  fields.forEach(f => { params[f] = data[f] })
  db.prepare(`UPDATE purchase_payments SET ${sets} WHERE id = @id`).run(params)
}

export function deletePurchasePayment(id: number): void {
  db.prepare('DELETE FROM purchase_payments WHERE id = ?').run(id)
}

// ==================== 采购退货 ====================
export function getPurchaseReturns(purchaseId: number): PurchaseReturn[] {
  return db.prepare(`SELECT pr.*, pu.purchase_no
    FROM purchase_returns pr
    LEFT JOIN purchases pu ON pr.purchase_id = pu.id
    WHERE pr.purchase_id = ?
    ORDER BY pr.return_date DESC`).all(purchaseId) as PurchaseReturn[]
}

export function addPurchaseReturn(data: any): PurchaseReturn {
  const info = db.prepare(`INSERT INTO purchase_returns (purchase_id, return_date, quantity, amount, reason, note)
    VALUES (@purchase_id, @return_date, @quantity, @amount, @reason, @note)`).run(data)
  // 退货时减少库存
  const purchase = db.prepare('SELECT * FROM purchases WHERE id = ?').get(data.purchase_id) as Purchase
  if (purchase) {
    updateInventory(purchase.company_id, purchase.product_id, data.quantity, purchase.unit_price, 'outbound')
    db.prepare(`INSERT INTO stock_movements (company_id, product_id, movement_type, quantity, unit_price, amount, movement_date, ref_type, ref_id, ref_no, operator, note)
      VALUES (?, ?, 'outbound', ?, ?, ?, ?, 'purchase_return', ?, '', '', '采购退货')`)
      .run(purchase.company_id, purchase.product_id, data.quantity, purchase.unit_price, data.amount, data.return_date, data.purchase_id)
  }
  return db.prepare('SELECT * FROM purchase_returns WHERE id = ?').get(info.lastInsertRowid) as PurchaseReturn
}

export function deletePurchaseReturn(id: number): void {
  // 退货删除时需加回库存
  const ret = db.prepare('SELECT * FROM purchase_returns WHERE id = ?').get(id) as PurchaseReturn
  if (ret) {
    const purchase = db.prepare('SELECT * FROM purchases WHERE id = ?').get(ret.purchase_id) as Purchase
    if (purchase) {
      updateInventory(purchase.company_id, purchase.product_id, ret.quantity, purchase.unit_price, 'inbound')
    }
  }
  db.prepare('DELETE FROM purchase_returns WHERE id = ?').run(id)
}

// ==================== 采购收货记录（多批次） ====================
export function getPurchaseReceiptRecords(purchaseId: number): PurchaseReceiptRecord[] {
  return db.prepare(`SELECT prr.*, p.purchase_no
    FROM purchase_receipt_records prr
    LEFT JOIN purchases p ON prr.purchase_id = p.id
    WHERE prr.purchase_id = ?
    ORDER BY prr.receipt_date DESC, prr.create_time DESC`).all(purchaseId) as PurchaseReceiptRecord[]
}

export function addPurchaseReceiptRecord(data: Omit<PurchaseReceiptRecord, 'id' | 'create_time' | 'purchase_no'>): PurchaseReceiptRecord {
  const tx = db.transaction(() => {
    // 自动生成批次号：R{采购ID}-{序号}
    const seqRow = db.prepare('SELECT COUNT(*) as c FROM purchase_receipt_records WHERE purchase_id = ?').get(data.purchase_id) as { c: number }
    const batchNo = `R${data.purchase_id}-${seqRow.c + 1}`
    const status = data.status || 'pending'
    const stmt = db.prepare(`INSERT INTO purchase_receipt_records (purchase_id, receipt_date, received_quantity, received_barrels, net_weight_per_barrel, qc_result, receiver, batch_no, status, note, update_time)
      VALUES (@purchase_id, @receipt_date, @received_quantity, @received_barrels, @net_weight_per_barrel, @qc_result, @receiver, @batch_no, @status, @note, datetime('now', 'localtime'))`)
    const params = { ...data, batch_no: batchNo, status, received_barrels: data.received_barrels || 0, net_weight_per_barrel: data.net_weight_per_barrel || 0 }
    const info = stmt.run(params)
    // 同步采购单累计收货数量与状态
    syncPurchaseReceipt(data.purchase_id)
    return db.prepare('SELECT * FROM purchase_receipt_records WHERE id = ?').get(info.lastInsertRowid) as PurchaseReceiptRecord
  })
  return tx()
}

export function updatePurchaseReceiptRecord(id: number, data: Partial<PurchaseReceiptRecord>): void {
  const tx = db.transaction(() => {
    const fields = ['receipt_date', 'received_quantity', 'received_barrels', 'net_weight_per_barrel', 'qc_result', 'receiver', 'status', 'note'].filter(f => (data as any)[f] !== undefined)
    if (fields.length === 0) return
    fields.push('update_time')
    const sets = fields.map(f => f === 'update_time' ? "update_time = datetime('now', 'localtime')" : `${f} = @${f}`).join(', ')
    const params: any = { id }
    fields.forEach(f => { if (f !== 'update_time') params[f] = (data as any)[f] })
    db.prepare(`UPDATE purchase_receipt_records SET ${sets} WHERE id = @id`).run(params)
    const record = db.prepare('SELECT purchase_id FROM purchase_receipt_records WHERE id = ?').get(id) as { purchase_id: number } | undefined
    if (record) syncPurchaseReceipt(record.purchase_id)
  })
  tx()
}

export function deletePurchaseReceiptRecord(id: number): void {
  const tx = db.transaction(() => {
    const record = db.prepare('SELECT purchase_id FROM purchase_receipt_records WHERE id = ?').get(id) as { purchase_id: number } | undefined
    db.prepare('DELETE FROM purchase_receipt_records WHERE id = ?').run(id)
    if (record) syncPurchaseReceipt(record.purchase_id)
  })
  tx()
}

// ==================== 采购收票登记（多批次） ====================
export function getPurchaseInvoices(purchaseId: number): any[] {
  return db.prepare(`SELECT pi.*, p.purchase_no
    FROM purchase_invoices pi
    LEFT JOIN purchases p ON pi.purchase_id = p.id
    WHERE pi.purchase_id = ?
    ORDER BY pi.invoice_date DESC, pi.create_time DESC`).all(purchaseId)
}

export function getAllPurchaseInvoices(filter: any): any[] {
  let sql = `SELECT pi.*, p.purchase_no, s.name as supplier_name, pr.name as product_name
    FROM purchase_invoices pi
    LEFT JOIN purchases p ON pi.purchase_id = p.id
    LEFT JOIN suppliers s ON p.supplier_id = s.id
    LEFT JOIN products pr ON p.product_id = pr.id
    WHERE p.company_id = ?`
  const params: any[] = [filter.company_id]
  if (filter.keyword) {
    sql += ` AND (p.purchase_no LIKE ? OR s.name LIKE ? OR pr.name LIKE ? OR pi.invoice_number LIKE ?)`
    const k = `%${filter.keyword}%`
    params.push(k, k, k, k)
  }
  sql += ` ORDER BY pi.invoice_date DESC, pi.create_time DESC`
  return db.prepare(sql).all(...params)
}

// 批量查询：所有采购付款记录（消除 N+1 查询）
export function getAllPurchasePayments(filter: any): any[] {
  let sql = `SELECT pp.*, pu.purchase_no, s.name as supplier_name, pr.name as product_name
    FROM purchase_payments pp
    LEFT JOIN purchases pu ON pp.purchase_id = pu.id
    LEFT JOIN suppliers s ON pu.supplier_id = s.id
    LEFT JOIN products pr ON pu.product_id = pr.id
    WHERE pu.company_id = ?`
  const params: any[] = [filter.company_id]
  if (filter.date_from) {
    sql += ` AND pp.payment_date >= ?`
    params.push(filter.date_from)
  }
  if (filter.date_to) {
    sql += ` AND pp.payment_date <= ?`
    params.push(filter.date_to)
  }
  sql += ` ORDER BY pp.payment_date DESC`
  return db.prepare(sql).all(...params)
}

// 批量查询：所有采购收货记录（消除 N+1 查询）
export function getAllPurchaseReceiptRecords(filter: any): any[] {
  let sql = `SELECT prr.*, pu.purchase_no, s.name as supplier_name, pr.name as product_name
    FROM purchase_receipt_records prr
    LEFT JOIN purchases pu ON prr.purchase_id = pu.id
    LEFT JOIN suppliers s ON pu.supplier_id = s.id
    LEFT JOIN products pr ON pu.product_id = pr.id
    WHERE pu.company_id = ?`
  const params: any[] = [filter.company_id]
  if (filter.date_from) {
    sql += ` AND prr.receipt_date >= ?`
    params.push(filter.date_from)
  }
  if (filter.date_to) {
    sql += ` AND prr.receipt_date <= ?`
    params.push(filter.date_to)
  }
  sql += ` ORDER BY prr.receipt_date DESC`
  return db.prepare(sql).all(...params)
}

export function addPurchaseInvoice(data: any): any {
  const tx = db.transaction(() => {
    const seqRow = db.prepare('SELECT COUNT(*) as c FROM purchase_invoices WHERE purchase_id = ?').get(data.purchase_id) as { c: number }
    const batchNo = `PI${data.purchase_id}-${seqRow.c + 1}`
    const info = db.prepare(`INSERT INTO purchase_invoices (purchase_id, invoice_date, invoice_number, invoice_barrels, invoice_net_weight_per_barrel, invoice_quantity, invoice_amount, payment_due_date, receiver, note, batch_no, update_time)
      VALUES (@purchase_id, @invoice_date, @invoice_number, @invoice_barrels, @invoice_net_weight_per_barrel, @invoice_quantity, @invoice_amount, @payment_due_date, @receiver, @note, @batch_no, datetime('now', 'localtime'))`).run({
      ...data,
      invoice_barrels: data.invoice_barrels || 0,
      invoice_net_weight_per_barrel: data.invoice_net_weight_per_barrel || 0,
      invoice_quantity: data.invoice_quantity || 0,
      invoice_amount: data.invoice_amount || 0,
      payment_due_date: data.payment_due_date || null,
      batch_no: batchNo
    })
    syncPurchaseInvoice(data.purchase_id)
    return db.prepare('SELECT * FROM purchase_invoices WHERE id = ?').get(info.lastInsertRowid)
  })
  return tx()
}

export function updatePurchaseInvoice(id: number, data: any): void {
  const tx = db.transaction(() => {
    const fields = ['invoice_date', 'invoice_number', 'invoice_barrels', 'invoice_net_weight_per_barrel', 'invoice_quantity', 'invoice_amount', 'payment_due_date', 'receiver', 'note'].filter(f => (data as any)[f] !== undefined)
    if (fields.length === 0) return
    fields.push('update_time')
    const sets = fields.map(f => f === 'update_time' ? "update_time = datetime('now', 'localtime')" : `${f} = @${f}`).join(', ')
    const params: any = { id }
    fields.forEach(f => { if (f !== 'update_time') params[f] = (data as any)[f] })
    db.prepare(`UPDATE purchase_invoices SET ${sets} WHERE id = @id`).run(params)
    const record = db.prepare('SELECT purchase_id FROM purchase_invoices WHERE id = ?').get(id) as { purchase_id: number } | undefined
    if (record) syncPurchaseInvoice(record.purchase_id)
  })
  tx()
}

export function deletePurchaseInvoice(id: number): void {
  const tx = db.transaction(() => {
    const record = db.prepare('SELECT purchase_id FROM purchase_invoices WHERE id = ?').get(id) as { purchase_id: number } | undefined
    db.prepare('DELETE FROM purchase_invoices WHERE id = ?').run(id)
    if (record) syncPurchaseInvoice(record.purchase_id)
  })
  tx()
}

// 同步采购单累计开票信息
function syncPurchaseInvoice(purchaseId: number): void {
  const row = db.prepare('SELECT COUNT(*) as cnt, COALESCE(SUM(invoice_amount),0) as total FROM purchase_invoices WHERE purchase_id = ?').get(purchaseId) as { cnt: number, total: number }
  const first = db.prepare('SELECT invoice_date, invoice_number FROM purchase_invoices WHERE purchase_id = ? ORDER BY invoice_date ASC, id ASC LIMIT 1').get(purchaseId) as any
  const invoiceReceived = row.cnt > 0 ? 1 : 0
  db.prepare('UPDATE purchases SET invoice_received = ?, invoice_amount = ?, invoice_date = ?, invoice_no = ? WHERE id = ?')
    .run(invoiceReceived, row.total, first ? first.invoice_date : null, first ? first.invoice_number : null, purchaseId)
}

// 同步采购单累计收货数量与状态
function syncPurchaseReceipt(purchaseId: number): void {
  const purchase = db.prepare('SELECT quantity FROM purchases WHERE id = ?').get(purchaseId) as { quantity: number } | undefined
  if (!purchase) return
  // 累计所有已确认收货的数量
  const sumRow = db.prepare("SELECT COALESCE(SUM(received_quantity), 0) as total FROM purchase_receipt_records WHERE purchase_id = ? AND status = 'confirmed'").get(purchaseId) as { total: number }
  const receivedQty = sumRow.total
  // 取最新收货日期
  const lastRow = db.prepare("SELECT receipt_date FROM purchase_receipt_records WHERE purchase_id = ? AND status = 'confirmed' ORDER BY receipt_date DESC, create_time DESC LIMIT 1").get(purchaseId) as { receipt_date: string } | undefined
  let status: string
  if (receivedQty <= 0) {
    status = 'pending'
  } else if (receivedQty >= (purchase.quantity || 0)) {
    status = 'completed'
  } else {
    status = 'partial'
  }
  db.prepare('UPDATE purchases SET received_quantity = ?, actual_arrival_date = ?, status = ? WHERE id = ?')
    .run(receivedQty, lastRow?.receipt_date || '', status, purchaseId)
}

// ==================== 采购统计 ====================
export function getPurchaseStats(companyId: number): any {
  const totalAmount = db.prepare(`SELECT COALESCE(SUM(amount), 0) as total FROM purchases WHERE company_id = ?`).get(companyId) as { total: number }
  const paidAmount = db.prepare(`SELECT COALESCE(SUM(pp.amount), 0) as total
    FROM purchase_payments pp
    LEFT JOIN purchases pu ON pp.purchase_id = pu.id
    WHERE pu.company_id = ?`).get(companyId) as { total: number }
  const pendingCount = db.prepare(`SELECT COUNT(*) as c FROM purchases WHERE company_id = ? AND status = 'pending'`).get(companyId) as { c: number }
  const inventoryValue = db.prepare(`SELECT COALESCE(SUM(current_amount), 0) as total FROM inventory WHERE company_id = ?`).get(companyId) as { total: number }
  return {
    totalPurchaseAmount: totalAmount.total,
    totalPaidAmount: paidAmount.total,
    unpaidAmount: totalAmount.total - paidAmount.total,
    pendingPurchaseCount: pendingCount.c,
    inventoryValue: inventoryValue.total
  }
}
