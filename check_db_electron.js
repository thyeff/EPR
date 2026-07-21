// Electron 数据库检查脚本
const { app } = require('electron')
const Database = require('better-sqlite3')

app.whenReady().then(() => {
  const dbPath = 'C:\\Users\\13706\\Desktop\\化工贸易应收管理系统_备份_20260716.db'
  console.log('检查数据库:', dbPath)

  let db
  try {
    db = new Database(dbPath, { readonly: true })
  } catch (e) {
    console.error('无法打开数据库:', e.message)
    app.quit()
    return
  }

  console.log('\n=== contracts 表结构 ===')
  const cols = db.prepare("PRAGMA table_info(contracts)").all()
  cols.forEach(c => console.log(`  ${c.cid}: ${c.name} (${c.type})`))

  console.log('\n=== contracts 数据 (全部) ===')
  const contracts = db.prepare('SELECT * FROM contracts').all()
  contracts.forEach((c, i) => {
    console.log(`\n--- 合同 ${i+1} (id=${c.id}) ---`)
    console.log(`  contract_no: "${c.contract_no}"`)
    console.log(`  contract_date: "${c.contract_date}"`)
    console.log(`  actual_delivery_date: "${c.actual_delivery_date}"`)
    console.log(`  arrival_date: "${c.arrival_date}"`)
    console.log(`  invoice_date: "${c.invoice_date}"`)
    console.log(`  invoice_number: "${c.invoice_number}"`)
    console.log(`  invoice_amount: ${c.invoice_amount}`)
    console.log(`  payment_due_date: "${c.payment_due_date}"`)
    console.log(`  payment_received_date: "${c.payment_received_date}"`)
    console.log(`  payment_status: "${c.payment_status}"`)
    console.log(`  is_completed: ${c.is_completed}`)
    console.log(`  is_overdue: ${c.is_overdue}`)
    console.log(`  notes: "${c.notes}"`)
  })

  console.log('\n=== payment_records 数据 (全部) ===')
  const payments = db.prepare('SELECT * FROM payment_records').all()
  payments.forEach((p, i) => {
    console.log(`\n--- 收款 ${i+1} (id=${p.id}) ---`)
    console.log(`  contract_id: ${p.contract_id}`)
    console.log(`  payment_date: "${p.payment_date}"`)
    console.log(`  amount: ${p.amount}`)
    console.log(`  payment_method: "${p.payment_method}"`)
    console.log(`  installment_desc: "${p.installment_desc}"`)
    console.log(`  note: "${p.note}"`)
    console.log(`  batch_no: "${p.batch_no}"`)
    console.log(`  status: "${p.status}"`)
    console.log(`  update_time: "${p.update_time}"`)
    console.log(`  create_time: "${p.create_time}"`)
  })

  console.log('\n=== delivery_records 数据 (全部) ===')
  const deliveries = db.prepare('SELECT * FROM delivery_records').all()
  deliveries.forEach((d, i) => {
    console.log(`\n--- 发货 ${i+1} (id=${d.id}) ---`)
    console.log(`  contract_id: ${d.contract_id}`)
    console.log(`  delivery_date: "${d.delivery_date}"`)
    console.log(`  actual_delivery_date: "${d.actual_delivery_date}"`)
    console.log(`  arrival_date: "${d.arrival_date}"`)
    console.log(`  quantity: ${d.quantity}`)
    console.log(`  barrels: ${d.barrels}`)
    console.log(`  status: "${d.status}"`)
    console.log(`  note: "${d.note}"`)
  })

  console.log('\n=== 统计 ===')
  console.log('合同数:', db.prepare('SELECT COUNT(*) as c FROM contracts').get().c)
  console.log('收款数:', db.prepare('SELECT COUNT(*) as c FROM payment_records').get().c)
  console.log('发货数:', db.prepare('SELECT COUNT(*) as c FROM delivery_records').get().c)

  console.log('\n=== user_version ===')
  console.log('user_version:', db.pragma('user_version'))

  db.close()
  console.log('\n检查完成')
  app.quit()
})
