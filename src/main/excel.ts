import ExcelJS from 'exceljs'
import {
  getCompanies, getCustomers, addCustomer,
  getProducts, addProduct,
  getContracts, addContract, updateContract,
  addPaymentRecord, getAllPaymentRecords
} from './database'
import type { Contract } from '../shared/types'

export interface ImportResult {
  company: string
  imported: number
  skipped: number
  errors: { row: number; error: string }[]
}

// ==================== 通用工具函数 ====================

// 规范化表头文本：去除换行、空格、全角字符、标点，统一小写
function normalizeHeader(text: any): string {
  if (text == null) return ''
  let s = String(text)
    .replace(/[\n\r\t]/g, '')   // 去换行
    .replace(/\s+/g, '')       // 去空格

  // 在移除括号之前，先处理特定组合模式（避免双重替换）
  // "单位（元/公斤）" → "单价公斤"
  s = s.replace(/单位[（(]元[/／]公斤[）)]/g, '单价公斤')
  s = s.replace(/单位[（(]元[/／]桶[）)]/g, '单价桶')
  // "每桶净重（公斤/桶）" → "净重"
  s = s.replace(/每桶净重[（(]公斤[/／]桶[）)]/g, '净重')
  s = s.replace(/每桶净重/g, '净重')
  // "数量(公斤)" → "数量"
  s = s.replace(/数量[（(]公斤[）)]/g, '数量')
  // "已收款(电汇)" → "电汇"，"已收款(承兑)" → "承兑"
  s = s.replace(/已收款[（(]电汇[）)]/g, '电汇')
  s = s.replace(/已收款[（(]承兑[）)]/g, '承兑')

  // 移除剩余括号及内容
  s = s.replace(/[（(][^）)]*[）)]/g, '')
  s = s.replace(/[，,。.、；;：:]/g, '')

  // 同义词统一替换（注意：先替换长词，再替换短词）
  s = s
    .replace(/合同款总额/g, '合同款')
    .replace(/合同签订日期/g, '签订日期')
    .replace(/要求发货日期/g, '要求发货')
    .replace(/需求日期/g, '要求发货')
    .replace(/实际发货日期/g, '实际发货')
    .replace(/到货日期/g, '到货')
    .replace(/开票日期/g, '开票')
    .replace(/应收款日期/g, '应收款日期')
    .replace(/应收日期/g, '应收款日期')
    .replace(/到款日期/g, '收款日期')
    .replace(/收款时间/g, '收款日期')
    .replace(/实际结算方式/g, '结算方式')
    .replace(/是否结束/g, '已结束')
    .replace(/是否逾期/g, '逾期')
    .replace(/完成状态/g, '状态')
    .replace(/已送货数量/g, '已送')
    .replace(/未送货数量/g, '未送')
    .replace(/已收款电汇/g, '电汇')
    .replace(/已收款承兑/g, '承兑')
    .replace(/手机号/g, '电话')
    .replace(/发票号/g, '发票号码')
    .replace(/款总额/g, '款')

  return s.toLowerCase()
}

// 合同字段别名表（规范化后的关键词 → 字段名）
const CONTRACT_FIELD_MAP: Record<string, string> = {
  '合同编号': 'contract_no', '合同号': 'contract_no',
  '签订日期': 'contract_date',
  '单位名称': 'customer_name', '客户': 'customer_name', '客户名称': 'customer_name', '单位': 'customer_name',
  '品名': 'product_name', '产品': 'product_name', '产品名称': 'product_name',
  '桶数': 'barrels', '桶': 'barrels',
  '净重': 'net_weight_per_barrel', '每桶净重': 'net_weight_per_barrel',
  '数量': 'quantity', '重量': 'quantity',
  '单价公斤': 'unit_price_per_kg', '元公斤': 'unit_price_per_kg',
  '单价桶': 'unit_price_per_barrel', '元桶': 'unit_price_per_barrel',
  '产品金额': 'product_amount',
  '运费': 'freight',
  '包装费': 'packaging_fee',
  '优惠': 'discount', '折扣': 'discount',
  '其他': 'other_fee',
  '合同款': 'contract_amount', '总金额': 'contract_amount',
  '要求发货': 'requested_delivery_date', '要求发货日期': 'requested_delivery_date',
  '结算方式': 'payment_terms', '付款方式': 'payment_terms',
  '实际发货': 'actual_delivery_date', '发货日期': 'actual_delivery_date',
  '到货': 'arrival_date',
  '开票': 'invoice_date',
  '发票号码': 'invoice_number', '数电票号': 'invoice_number', '数电票': 'invoice_number',
  '开票金额': 'invoice_amount',
  '应收款日期': 'payment_due_date',
  '收款日期': 'payment_received_date', '到款': 'payment_received_date',
  '逾期': 'is_overdue',
  '已结束': 'is_completed',
  '备注': 'notes', '附注': 'notes',
  '联系人': 'contact_person',
  '电话': 'phone', '手机': 'phone',
  '约定承兑': 'agreed_acceptance_amount', '承兑金额': 'agreed_acceptance_amount',
  '折现率': 'discount_rate',
}

// 收款字段别名表
const PAYMENT_FIELD_MAP: Record<string, string> = {
  '签订日期': 'contract_date', '合同日期': 'contract_date',
  '单位名称': 'customer_name', '客户': 'customer_name',
  '品名': 'product_name', '产品': 'product_name',
  '桶数': 'barrels',
  '净重': 'net_weight_per_barrel', '每桶净重': 'net_weight_per_barrel',
  '数量': 'quantity',
  '电汇': 'amount_wire', '已收款电汇': 'amount_wire',
  '承兑': 'amount_acceptance', '已收款承兑': 'amount_acceptance',
  '收款日期': 'payment_date', '到款': 'payment_date', '收款时间': 'payment_date',
  '备注': 'note',
}

// 扫描工作表前几行，找到表头行（匹配最多字段的行）
function findHeaderRow(sheet: ExcelJS.Worksheet, fieldMap: Record<string, string>): { row: number; colMap: Record<string, number> } {
  let bestRow = 0
  let bestCount = 0
  let bestMap: Record<string, number> = {}

  for (let r = 1; r <= Math.min(sheet.rowCount, 10); r++) {
    const row = sheet.getRow(r)
    const colMap: Record<string, number> = {}
    let matchCount = 0

    for (let c = 1; c <= Math.min(row.cellCount, 40); c++) {
      const cellVal = row.getCell(c).value
      const norm = normalizeHeader(cellVal)
      if (norm && fieldMap[norm]) {
        const field = fieldMap[norm]
        if (!colMap[field]) {
          colMap[field] = c
          matchCount++
        }
      }
    }

    if (matchCount > bestCount) {
      bestCount = matchCount
      bestRow = r
      bestMap = colMap
    }
  }

  return { row: bestRow, colMap: bestMap }
}

// 按名称关键词查找工作表
function findSheetByName(workbook: ExcelJS.Workbook, keywords: string[]): ExcelJS.Worksheet | null {
  for (const ws of workbook.worksheets) {
    const name = ws.name.toLowerCase()
    for (const kw of keywords) {
      if (name.includes(kw.toLowerCase())) return ws
    }
  }
  return null
}

// 将单元格值转为日期字符串
function toDateString(val: any): string {
  if (val == null || val === '') return ''
  if (val instanceof Date) {
    const y = val.getFullYear()
    const m = String(val.getMonth() + 1).padStart(2, '0')
    const d = String(val.getDate()).padStart(2, '0')
    return `${y}-${m}-${d}`
  }
  if (typeof val === 'number') {
    const date = new Date(Date.UTC(1899, 11, 30) + val * 86400000)
    return toDateString(date)
  }
  let s = String(val).trim()
  // 处理 "2025.08" 这种月份格式
  if (/^\d{4}[.\-/]\d{1,2}$/.test(s)) {
    return s.replace(/[.\-/]/, '-')
  }
  // 处理 "2025/7/28" 这种格式
  s = s.replace(/\//g, '-')
  return s
}

function toNumber(val: any): number | null {
  if (val == null || val === '') return null
  if (typeof val === 'number') return val
  // 去除货币符号、千分位逗号
  const s = String(val).replace(/[¥￥,，\s]/g, '')
  const n = Number(s)
  return isNaN(n) ? null : n
}

function toBool(val: any): number {
  if (val == null || val === '') return 0
  const s = String(val).trim().toUpperCase()
  return (s === 'Y' || s === '是' || s === 'YES' || s === '1' || s === '√') ? 1 : 0
}

// 从行中按列映射取值
function getCell(row: ExcelJS.Row, colMap: Record<string, number>, field: string): any {
  const col = colMap[field]
  if (!col) return undefined
  return row.getCell(col).value
}

// 查找或创建客户
function resolveCustomerId(companyId: number, name: string): number | null {
  if (!name || !name.trim()) return null
  const trimmed = name.trim()
  const customers = getCustomers(companyId)
  const existing = customers.find(c => c.name === trimmed)
  if (existing) return existing.id
  const created = addCustomer({
    company_id: companyId, name: trimmed,
    contact_person: '', phone: '', address: '', note: ''
  })
  return created.id
}

// 查找或创建产品
function resolveProductId(companyId: number, name: string): number | null {
  if (!name || !name.trim()) return null
  const trimmed = name.trim()
  const products = getProducts(companyId)
  const existing = products.find(p => p.name === trimmed)
  if (existing) return existing.id
  const created = addProduct({
    company_id: companyId, name: trimmed,
    spec: '', unit: '桶',
    unit_price_per_kg: null, unit_price_per_barrel: null, note: ''
  })
  return created.id
}

// ==================== 合同导入 ====================

export async function importContractsFromExcel(
  filePath: string,
  companyId: number
): Promise<ImportResult> {
  const result: ImportResult = { company: '', imported: 0, skipped: 0, errors: [] }

  const companies = getCompanies()
  const company = companies.find(c => c.id === companyId)
  result.company = company ? company.name : ''

  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.readFile(filePath)

  const existingContracts = getContracts({ company_id: companyId })
  const existingNos = new Set(
    existingContracts.map(c => c.contract_no).filter(n => n && n.trim())
  )

  // 查找所有可能的合同 Sheet（合同登记、合同总表 等）
  const sheetKeywords = ['合同登记', '合同总表', '合同']
  const contractSheets = workbook.worksheets.filter(ws => {
    const name = ws.name.toLowerCase()
    return sheetKeywords.some(kw => name.includes(kw.toLowerCase())) &&
           !name.includes('收款') && !name.includes('发货') && !name.includes('开票')
  })

  if (contractSheets.length === 0) {
    result.errors.push({ row: 0, error: '未找到合同相关 Sheet（名称应包含"合同"）' })
    return result
  }

  for (const sheet of contractSheets) {
    // 自动检测表头行和列位置
    const { row: headerRow, colMap } = findHeaderRow(sheet, CONTRACT_FIELD_MAP)

    if (headerRow === 0 || Object.keys(colMap).length < 3) {
      continue // 跳过无法识别的 Sheet
    }

    for (let r = headerRow + 1; r <= sheet.rowCount; r++) {
      const row = sheet.getRow(r)
      try {
        const contractNo = getCell(row, colMap, 'contract_no')
        const contractNoStr = contractNo ? String(contractNo).trim() : ''
        const customerName = getCell(row, colMap, 'customer_name')
        const customerNameStr = customerName ? String(customerName).trim() : ''
        const productName = getCell(row, colMap, 'product_name')
        const productNameStr = productName ? String(productName).trim() : ''

        // 空行跳过
        if (!contractNoStr && !customerNameStr && !productNameStr) continue
        // 小计行跳过
        const seq = getCell(row, colMap, 'contract_no') || row.getCell(1).value
        if (seq && String(seq).includes('小计')) continue

        // 查重
        if (contractNoStr && existingNos.has(contractNoStr)) {
          result.skipped++
          continue
        }

        const customerId = resolveCustomerId(companyId, customerNameStr)
        const productId = resolveProductId(companyId, productNameStr)

        const contractData: any = {
          company_id: companyId,
          contract_no: contractNoStr,
          contract_date: toDateString(getCell(row, colMap, 'contract_date')),
          customer_id: customerId,
          product_id: productId,
          barrels: toNumber(getCell(row, colMap, 'barrels')),
          net_weight_per_barrel: toNumber(getCell(row, colMap, 'net_weight_per_barrel')),
          quantity: toNumber(getCell(row, colMap, 'quantity')),
          unit_price_per_kg: toNumber(getCell(row, colMap, 'unit_price_per_kg')),
          unit_price_per_barrel: toNumber(getCell(row, colMap, 'unit_price_per_barrel')),
          product_amount: toNumber(getCell(row, colMap, 'product_amount')),
          freight: toNumber(getCell(row, colMap, 'freight')) ?? 0,
          packaging_fee: toNumber(getCell(row, colMap, 'packaging_fee')) ?? 0,
          discount: toNumber(getCell(row, colMap, 'discount')) ?? 0,
          other_fee: toNumber(getCell(row, colMap, 'other_fee')) ?? 0,
          contract_amount: toNumber(getCell(row, colMap, 'contract_amount')),
          requested_delivery_date: toDateString(getCell(row, colMap, 'requested_delivery_date')),
          payment_terms: getCell(row, colMap, 'payment_terms') ? String(getCell(row, colMap, 'payment_terms')).trim() : '',
          actual_delivery_date: toDateString(getCell(row, colMap, 'actual_delivery_date')),
          arrival_date: toDateString(getCell(row, colMap, 'arrival_date')),
          invoice_date: toDateString(getCell(row, colMap, 'invoice_date')),
          invoice_number: getCell(row, colMap, 'invoice_number') ? String(getCell(row, colMap, 'invoice_number')).trim() : '',
          invoice_amount: toNumber(getCell(row, colMap, 'invoice_amount')),
          payment_due_date: toDateString(getCell(row, colMap, 'payment_due_date')),
          payment_received_date: toDateString(getCell(row, colMap, 'payment_received_date')),
          is_overdue: toBool(getCell(row, colMap, 'is_overdue')),
          is_completed: toBool(getCell(row, colMap, 'is_completed')),
          notes: getCell(row, colMap, 'notes') ? String(getCell(row, colMap, 'notes')).trim() : '',
          contact_person: getCell(row, colMap, 'contact_person') ? String(getCell(row, colMap, 'contact_person')).trim() : '',
          phone: getCell(row, colMap, 'phone') ? String(getCell(row, colMap, 'phone')).trim() : '',
          agreed_acceptance_amount: toNumber(getCell(row, colMap, 'agreed_acceptance_amount')) ?? 0,
        }

        // 至少要有合同款或数量才算有效数据
        if (!contractData.contract_amount && !contractData.quantity && !contractData.product_amount) {
          result.skipped++
          continue
        }

        addContract(contractData)
        if (contractNoStr) existingNos.add(contractNoStr)
        result.imported++
      } catch (e) {
        result.errors.push({ row: r, error: (e as Error).message })
      }
    }
  }

  // 从"未送未开票"Sheet 读取"合同约定收承兑"
  const acceptanceSheet = findSheetByName(workbook, ['未送未开票', '未送未开'])
  if (acceptanceSheet) {
    const { row: headerRow, colMap } = findHeaderRow(acceptanceSheet, {
      ...CONTRACT_FIELD_MAP,
      '未送未开票金额': 'amount', '金额': 'amount',
      '合同约定收承兑': 'agreed_acceptance_amount', '承兑': 'agreed_acceptance_amount',
    })
    if (headerRow > 0) {
      const updatedContracts = getContracts({ company_id: companyId })
      for (let r = headerRow + 1; r <= acceptanceSheet.rowCount; r++) {
        const row = acceptanceSheet.getRow(r)
        const customerName = getCell(row, colMap, 'customer_name')
        const productName = getCell(row, colMap, 'product_name')
        if (!customerName && !productName) continue

        const agreedAcceptance = toNumber(getCell(row, colMap, 'agreed_acceptance_amount'))
        if (agreedAcceptance == null || agreedAcceptance === 0) continue

        const customerStr = customerName ? String(customerName).trim() : ''
        const productStr = productName ? String(productName).trim() : ''
        const matched = updatedContracts.filter(c =>
          c.customer_name === customerStr && c.product_name === productStr
        )
        if (matched.length > 0) {
          const contract = matched.sort((a, b) =>
            (b.create_time || '').localeCompare(a.create_time || '')
          )[0]
          updateContract(contract.id, { agreed_acceptance_amount: agreedAcceptance } as any)
        }
      }
    }
  }

  return result
}

// ==================== 收款导入 ====================

export async function importPaymentsFromExcel(
  filePath: string,
  companyId: number
): Promise<ImportResult> {
  const result: ImportResult = { company: '', imported: 0, skipped: 0, errors: [] }

  const companies = getCompanies()
  const company = companies.find(c => c.id === companyId)
  result.company = company ? company.name : ''

  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.readFile(filePath)

  // 查找收款 Sheet
  const sheet = findSheetByName(workbook, ['收款统计', '收款登记', '收款'])
  if (!sheet) {
    result.errors.push({ row: 0, error: '未找到收款相关 Sheet（名称应包含"收款"）' })
    return result
  }

  const { row: headerRow, colMap } = findHeaderRow(sheet, PAYMENT_FIELD_MAP)
  if (headerRow === 0) {
    result.errors.push({ row: 0, error: '无法识别收款 Sheet 的表头行' })
    return result
  }

  const contracts = getContracts({ company_id: companyId })
  const existingPayments = getAllPaymentRecords({ company_id: companyId })
  const existingKeys = new Set(
    existingPayments.map(p =>
      `${p.contract_id}|${p.payment_date}|${p.amount}|${p.payment_method}`
    )
  )

  for (let r = headerRow + 1; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r)
    try {
      const customerName = getCell(row, colMap, 'customer_name')
      const productName = getCell(row, colMap, 'product_name')
      const customerStr = customerName ? String(customerName).trim() : ''
      const productStr = productName ? String(productName).trim() : ''

      if (!customerStr && !productStr) continue

      // 跳过小计行
      const seq = row.getCell(1).value
      if (seq && String(seq).includes('小计')) continue

      const amountWire = toNumber(getCell(row, colMap, 'amount_wire'))
      const amountAccept = toNumber(getCell(row, colMap, 'amount_acceptance'))
      const totalAmount = (amountWire ?? 0) + (amountAccept ?? 0)

      if (totalAmount === 0) {
        result.skipped++
        continue
      }

      // 匹配合同
      const matched = contracts.filter(c =>
        c.customer_name === customerStr && c.product_name === productStr
      )
      if (matched.length === 0) {
        result.errors.push({
          row: r,
          error: `未找到匹配合同：${customerStr} - ${productStr}`
        })
        continue
      }
      const contract = matched.sort((a, b) =>
        (b.create_time || '').localeCompare(a.create_time || '')
      )[0]

      const paymentDate = toDateString(getCell(row, colMap, 'payment_date'))
      const note = getCell(row, colMap, 'note')
      const noteStr = note ? String(note).trim() : ''

      let added = 0
      if (amountWire && amountWire > 0) {
        const key = `${contract.id}|${paymentDate}|${amountWire}|电汇`
        if (!existingKeys.has(key)) {
          addPaymentRecord({
            contract_id: contract.id,
            payment_date: paymentDate,
            amount: amountWire,
            payment_method: '电汇',
            installment_desc: '',
            note: noteStr
          } as any)
          existingKeys.add(key)
          added++
        }
      }
      if (amountAccept && amountAccept > 0) {
        const key = `${contract.id}|${paymentDate}|${amountAccept}|承兑`
        if (!existingKeys.has(key)) {
          addPaymentRecord({
            contract_id: contract.id,
            payment_date: paymentDate,
            amount: amountAccept,
            payment_method: '承兑',
            installment_desc: '',
            note: noteStr
          } as any)
          existingKeys.add(key)
          added++
        }
      }
      if (added > 0) {
        result.imported += added
      } else {
        result.skipped++
      }
    } catch (e) {
      result.errors.push({ row: r, error: (e as Error).message })
    }
  }

  return result
}

// ==================== 导出 ====================

// 导出合同数据到 Excel
export async function exportContractsToExcel(
  contracts: Contract[],
  filePath: string,
  companyName: string
): Promise<void> {
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet('合同登记', {
    views: [{ state: 'frozen', ySplit: 3 }]
  })

  const headers = [
    '序号', '合同编号', '合同签订\n日期', '单位名称', '品名', '桶数',
    '每桶净重\n（公斤/桶）', '数量\n(公斤）', '单位（元/公斤）', '单位（元/桶）',
    '产品金额', '运费', '包装费', '优惠', '其他', '合同款',
    '要求发货日期', '结算方式', '实际发货日期', '到货日期',
    '开票日期', '发票号码', '开票金额', '应收款日期', '到款日期',
    '实际\n结算方式', '是否逾期', '是否结束', '备注', '', '联系人', '电话'
  ]

  sheet.getCell('A1').value = ` ${companyName}`
  sheet.getCell('A1').font = { bold: true, size: 14 }
  sheet.getCell('A2').value = '合同情况登记-财务'
  sheet.getCell('A2').font = { bold: true, size: 12 }

  for (let i = 0; i < headers.length; i++) {
    const cell = sheet.getCell(3, i + 1)
    cell.value = headers[i]
    cell.font = { bold: true }
    cell.alignment = { horizontal: 'center', vertical: 'center', wrapText: true }
    cell.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } }
  }
  sheet.getRow(3).height = 30

  contracts.forEach((c, idx) => {
    const rowNum = idx + 4
    const rowData: any[] = [
      idx + 1, c.contract_no, c.contract_date,
      c.customer_name || '', c.product_name || '',
      c.barrels, c.net_weight_per_barrel, c.quantity,
      c.unit_price_per_kg, c.unit_price_per_barrel,
      c.product_amount, c.freight, c.packaging_fee,
      c.discount, c.other_fee, c.contract_amount,
      c.requested_delivery_date, c.payment_terms,
      c.actual_delivery_date, c.arrival_date,
      c.invoice_date, c.invoice_number, c.invoice_amount,
      c.payment_due_date, c.payment_received_date,
      c.settlement_method,
      c.is_overdue ? 'Y' : '', c.is_completed ? 'Y' : '',
      c.notes, '', c.contact_person, c.phone
    ]
    for (let col = 0; col < rowData.length; col++) {
      const cell = sheet.getCell(rowNum, col + 1)
      cell.value = rowData[col]
      cell.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } }
      cell.alignment = { vertical: 'center', wrapText: true }
    }
  })

  for (let col = 1; col <= headers.length; col++) {
    let maxLen = headers[col - 1] ? headers[col - 1].length : 8
    for (let row = 4; row <= contracts.length + 3; row++) {
      const val = sheet.getCell(row, col).value
      const len = val ? String(val).length : 0
      if (len > maxLen) maxLen = len
    }
    sheet.getColumn(col).width = Math.min(maxLen + 4, 40)
  }

  await workbook.xlsx.writeFile(filePath)
}

// ==================== 模板生成 ====================

// 生成合同登记 Excel 模板（含表头和示例行，便于用户按格式填写后导入）
export async function generateContractTemplate(filePath: string): Promise<void> {
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet('合同登记', {
    views: [{ state: 'frozen', ySplit: 1 }]
  })

  // 模板表头——与导入字段映射一致，自动识别兼容
  const headers = [
    '合同编号', '合同签订日期', '单位名称', '品名', '桶数',
    '每桶净重（公斤/桶）', '数量(公斤)', '单价(元/公斤)', '单价(元/桶)',
    '产品金额', '运费', '包装费', '优惠', '其他费用', '合同款总额',
    '要求发货日期', '结算方式', '实际发货日期', '到货日期',
    '开票日期', '数电票号', '开票金额', '应收款到期日', '到款日期',
    '实际结算方式', '是否逾期', '是否结束', '备注', '联系人', '电话'
  ]

  for (let i = 0; i < headers.length; i++) {
    const cell = sheet.getCell(1, i + 1)
    cell.value = headers[i]
    cell.font = { bold: true }
    cell.alignment = { horizontal: 'center', vertical: 'center', wrapText: true }
    cell.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } }
  }
  sheet.getRow(1).height = 30

  // 示例行（提示用户格式）
  const sample: any[] = [
    'HT202607001', '2026-07-01', '示例客户', '示例产品', 10,
    215.5, 2155, 25.0, 5387.5,
    53875, 0, 0, 0, 0, 53875,
    '2026-08', '月结30天', '', '',
    '', '', 0, '', '',
    '', '否', '否', '示例备注', '张三', '13800000000'
  ]
  for (let i = 0; i < sample.length; i++) {
    const cell = sheet.getCell(2, i + 1)
    cell.value = sample[i]
    cell.alignment = { horizontal: 'center' }
    cell.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } }
  }

  // 自动列宽
  for (let col = 1; col <= headers.length; col++) {
    const headerLen = headers[col - 1] ? headers[col - 1].length : 10
    sheet.getColumn(col).width = Math.min(headerLen * 2 + 4, 30)
  }

  await workbook.xlsx.writeFile(filePath)
}
