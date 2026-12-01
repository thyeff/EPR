import { useState, useEffect, useMemo, useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Tabs, Table, Card, Row, Col, Statistic, Space, Input, Select, DatePicker,
  Button, Tag, message, Checkbox, Popover
} from 'antd'
import {
  SearchOutlined, ReloadOutlined, PrinterOutlined, ExportOutlined,
  FileTextOutlined, WalletOutlined, CarOutlined, FileSearchOutlined, ContainerOutlined, SettingOutlined,
  BarChartOutlined, ShopOutlined
} from '@ant-design/icons'
import { useCompany } from '../App'
import { useRowSelection, BatchDeleteBar } from '../components/RowSelection'
import { withSorters } from '../components/tableSort'
import { Purchase, Supplier } from '@shared/types'
import dayjs from 'dayjs'

const { RangePicker } = DatePicker

// 状态映射（采购合同）
const STATUS_MAP: Record<string, { text: string; color: string }> = {
  pending: { text: '待收货', color: 'gold' },
  partial: { text: '部分收货', color: 'blue' },
  completed: { text: '已完成', color: 'green' },
  returned: { text: '已退货', color: 'red' }
}

const fmt = (v: number | undefined | null, digits = 2) =>
  v ? Number(v).toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits }) : '-'

const fmt0 = (v: string | null | undefined) => v || '-'

export default function PurchaseReports() {
  const { currentCompany } = useCompany()
  const [searchParams] = useSearchParams()
  const initialTab = searchParams.get('tab') || 'summary'
  const [purchases, setPurchases] = useState<Purchase[]>([])
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [allPayments, setAllPayments] = useState<any[]>([])
  const [allReceipts, setAllReceipts] = useState<any[]>([])
  const [allInvoices, setAllInvoices] = useState<any[]>([])
  const [loading, setLoading] = useState(false)
  const [activeTab, setActiveTab] = useState(initialTab)

  const [keyword, setKeyword] = useState('')
  // 时点筛选：为空表示显示全部数据；选某天后按该日期及之前的数据计算状态
  const [asOfDate, setAsOfDate] = useState<dayjs.Dayjs | null>(null)
  const asOf = asOfDate ? asOfDate.format('YYYY-MM-DD') : ''
  // 时间段筛选：用于其余页签，默认为空（全部）
  const [dateRange, setDateRange] = useState<[dayjs.Dayjs, dayjs.Dayjs] | null>(null)
  // 按页签决定用哪种筛选
  const POINT_TABS = ['pendingReceipt', 'unreceivedUninvoiced', 'unreceivedInvoiced', 'receivedUninvoiced', 'payable']
  const RANGE_TABS = ['summary', 'thisMonthInvoiced', 'paymentStat', 'productStats', 'supplierStats']
  const isPointTab = POINT_TABS.includes(activeTab)
  const effectiveAsOf = isPointTab ? asOf : ''
  const effectiveRange = RANGE_TABS.includes(activeTab) ? dateRange : null
  const [supplierId, setSupplierId] = useState<number | undefined>(undefined)

  const load = async () => {
    if (!currentCompany) return
    setLoading(true)
    try {
      const [p, pays, recs, invs, sups] = await Promise.all([
        window.api.getPurchases(currentCompany.id),
        window.api.getAllPurchasePayments({ company_id: currentCompany.id }),
        window.api.getAllPurchaseReceiptRecords({ company_id: currentCompany.id }),
        window.api.getAllPurchaseInvoices({ company_id: currentCompany.id }),
        window.api.getSuppliers(currentCompany.id)
      ])
      setPurchases(p)
      setAllPayments(pays)
      setAllReceipts(recs)
      setAllInvoices(invs)
      setSuppliers(sups)
    } catch (e) {
      console.error('采购报表加载失败:', e)
      message.error('数据加载失败: ' + String(e))
    }
    setLoading(false)
  }

  useEffect(() => { load() }, [currentCompany])

  const { selectedRowKeys, toggleRow, clearSelection, isSelected } = useRowSelection()

  const handleBatchDeletePurchases = async () => {
    let success = 0, failed = 0
    for (const key of selectedRowKeys) {
      const res = await window.api.deletePurchase(Number(key))
      if (res.success) success++
      else failed++
    }
    message.success(`批量删除完成：成功 ${success} 条${failed > 0 ? `，失败 ${failed} 条` : ''}`)
    clearSelection()
    load()
  }

  const handleBatchDeletePurchasePayments = async () => {
    for (const key of selectedRowKeys) {
      await window.api.deletePurchasePayment(Number(key))
    }
    clearSelection()
    load()
  }

  useEffect(() => {
    const tab = searchParams.get('tab')
    if (tab && tab !== activeTab) setActiveTab(tab)
  }, [searchParams])

  // 通用筛选
  const baseFiltered = useMemo(() => {
    return purchases.filter(p => {
      if (supplierId && p.supplier_id !== supplierId) return false
      // 时点筛选：该日期之后才签订的采购单不应出现在当时的状态里
      if (effectiveAsOf && p.purchase_date && p.purchase_date > effectiveAsOf) return false
      if (effectiveRange) {
        const cd = p.purchase_date || ''
        if (cd && (cd < effectiveRange[0].format('YYYY-MM-DD') || cd > effectiveRange[1].format('YYYY-MM-DD'))) return false
      }
      if (keyword) {
        const k = keyword.toLowerCase()
        return (p.purchase_no || '').toLowerCase().includes(k) ||
          (p.supplier_name || '').toLowerCase().includes(k) ||
          (p.product_name || '').toLowerCase().includes(k)
      }
      return true
    })
  }, [purchases, keyword, effectiveRange, effectiveAsOf, supplierId])

  // 时点判断：未选日期时全部计入；选了日期只计入该日及之前的记录
  const asOfOk = (date?: string | null) => !effectiveAsOf || (!!date && date <= effectiveAsOf)

  // 已收货合同ID集合（只算已确认的收货批次，与采购单状态口径一致）
  const receivedContractIds = useMemo(() => new Set(allReceipts.filter((r: any) => r.status === 'confirmed' && asOfOk(r.receipt_date || r.created_at)).map((r: any) => r.purchase_id)), [allReceipts, effectiveAsOf])
  // 已付款合同ID集合
  const paidContractIds = useMemo(() => new Set(allPayments.filter((p: any) => asOfOk(p.payment_date)).map((p: any) => p.purchase_id)), [allPayments, effectiveAsOf])

  const receiptTotalByContract = useMemo(() => {
    const map: Record<number, number> = {}
    allReceipts.filter((r: any) => r.status === 'confirmed' && asOfOk(r.receipt_date || r.created_at))
      .forEach((r: any) => { map[r.purchase_id] = (map[r.purchase_id] || 0) + Number(r.received_quantity || 0) })
    return map
  }, [allReceipts, effectiveAsOf])

  // 【新增】收货日期：关联「收货登记」——取该采购单已登记收货记录中最晚的一条收货日期
  // （与同表「已收(kg)」取数口径一致，同源 allReceipts，收货登记后此处即时更新）
  const receiptDateByContract = useMemo(() => {
    const map: Record<number, string> = {}
    allReceipts.filter((r: any) => asOfOk(r.receipt_date || r.created_at)).forEach((r: any) => {
      const d = r.receipt_date || ''
      if (!d) return
      if (!map[r.purchase_id] || d > map[r.purchase_id]) map[r.purchase_id] = d
    })
    return map
  }, [allReceipts, effectiveAsOf])

  const paymentTotalByContract = useMemo(() => {
    const map: Record<number, number> = {}
    allPayments.filter((p: any) => asOfOk(p.payment_date)).forEach((p: any) => { map[p.purchase_id] = (map[p.purchase_id] || 0) + (p.amount || 0) })
    return map
  }, [allPayments, effectiveAsOf])

  // 收票合同ID集合
  const invoicedContractIds = useMemo(() => new Set(allInvoices.filter((inv: any) => asOfOk(inv.invoice_date)).map((inv: any) => inv.purchase_id)), [allInvoices, effectiveAsOf])

  const purchaseMap = useMemo(() => {
    const m: Record<number, Purchase> = {}
    purchases.forEach(p => { m[p.id] = p })
    return m
  }, [purchases])

  // ========== Tab 1: 采购合同总表 ==========
  const summaryData = baseFiltered
  const summaryStats = {
    total: summaryData.length,
    amount: summaryData.reduce((s, p) => s + (p.amount || 0), 0),
    paid: summaryData.reduce((s, p) => s + (paymentTotalByContract[p.id] || 0), 0),
    received: summaryData.filter(p => receivedContractIds.has(p.id)).length
  }

  const summaryColumns = withSorters([
    { key: 'idx', title: '序号', width: 50, render: (_: any, __: any, i: number) => i + 1 },
    { key: 'purchase_no', title: '采购单号', dataIndex: 'purchase_no', width: 120 },
    { key: 'purchase_date', title: '签订日期', dataIndex: 'purchase_date', width: 100 },
    { key: 'supplier_name', title: '供应商', dataIndex: 'supplier_name', width: 160 },
    { key: 'product_name', title: '品名', dataIndex: 'product_name', width: 120 },
    { key: 'barrels', title: '桶数', dataIndex: 'barrels', width: 70, align: 'right' as const },
    { key: 'net_weight_per_barrel', title: '净重/桶', dataIndex: 'net_weight_per_barrel', width: 90, align: 'right' as const },
    { key: 'quantity', title: '数量(kg)', dataIndex: 'quantity', width: 90, align: 'right' as const, render: (v: number) => v?.toFixed(2) },
    { key: 'unit_price', title: '单价(元/kg)', dataIndex: 'unit_price', width: 100, align: 'right' as const, render: (v: number) => v ? v.toLocaleString(undefined, { minimumFractionDigits: 4 }) : '-' },
    { key: 'unit_price_per_barrel', title: '单价(元/桶)', dataIndex: 'unit_price_per_barrel', width: 110, align: 'right' as const, render: (v: number) => fmt(v) },
    { key: 'product_amount', title: '产品金额（元）', dataIndex: 'product_amount', width: 110, align: 'right' as const, render: (v: number) => fmt(v) },
    { key: 'import_tariff', title: '进口关税', dataIndex: 'import_tariff', width: 100, align: 'right' as const, render: (v: number) => fmt(v) },
    { key: 'import_consumption_tax', title: '进口消费税', dataIndex: 'import_consumption_tax', width: 110, align: 'right' as const, render: (v: number) => fmt(v) },
    { key: 'import_vat', title: '进口增值税', dataIndex: 'import_vat', width: 110, align: 'right' as const, render: (v: number) => fmt(v) },
    { key: 'amount', title: '合同款总额（元）', dataIndex: 'amount', width: 130, align: 'right' as const, render: (v: number) => fmt(v) },
    { key: 'paid', title: '已付款（元）', width: 110, align: 'right' as const, sortValue: (r: Purchase) => paymentTotalByContract[r.id] || 0, render: (_: any, r: Purchase) => fmt(paymentTotalByContract[r.id] || 0) },
    { key: 'unpaid', title: '未付款（元）', width: 110, align: 'right' as const, sortValue: (r: Purchase) => Math.max(0, (r.amount || 0) - (paymentTotalByContract[r.id] || 0)), render: (_: any, r: Purchase) => {
      const v = (r.amount || 0) - (paymentTotalByContract[r.id] || 0)
      return v > 0 ? <span style={{ color: '#C77C1E' }}>{fmt(v)}</span> : '-'
    } },
    { key: 'received_qty', title: '已收(kg)', width: 100, align: 'right' as const, sortValue: (r: Purchase) => receiptTotalByContract[r.id] || 0, render: (_: any, r: Purchase) => fmt(receiptTotalByContract[r.id] || 0) },
    { key: 'unreceived_qty', title: '未收(kg)', width: 100, align: 'right' as const, sortValue: (r: Purchase) => Math.max(0, (r.quantity || 0) - (receiptTotalByContract[r.id] || 0)), render: (_: any, r: Purchase) => {
      const v = (r.quantity || 0) - (receiptTotalByContract[r.id] || 0)
      return v > 0 ? fmt(v) : '-'
    } },
    { key: 'requested_date', title: '需求日期', dataIndex: 'requested_date', width: 100, render: fmt0 },
    { key: 'receipt_date', title: '收货日期', width: 100, sortValue: (r: Purchase) => receiptDateByContract[r.id] || '', render: (_: any, r: Purchase) => fmt0(receiptDateByContract[r.id]) },
    { key: 'invoice_date', title: '收票日期', width: 100, sortValue: (r: Purchase) => { const inv = allInvoices.filter((i: any) => i.purchase_id === r.id); return inv.length ? inv[inv.length - 1].invoice_date || '' : '' }, render: (_: any, r: Purchase) => {
      const inv = allInvoices.filter((i: any) => i.purchase_id === r.id)
      return inv.length ? inv[inv.length - 1].invoice_date || '-' : '-'
    } },
    { key: 'invoice_number', title: '发票号', width: 160, sortValue: (r: Purchase) => { const inv = allInvoices.filter((i: any) => i.purchase_id === r.id); return inv.length ? inv[inv.length - 1].invoice_number || '' : '' }, render: (_: any, r: Purchase) => {
      const inv = allInvoices.filter((i: any) => i.purchase_id === r.id)
      return inv.length ? inv[inv.length - 1].invoice_number || '-' : '-'
    } },
    { key: 'invoice_amount', title: '收票金额（元）', width: 110, align: 'right' as const, sortValue: (r: Purchase) => allInvoices.filter((i: any) => i.purchase_id === r.id).reduce((s: number, i: any) => s + (i.invoice_amount || 0), 0), render: (_: any, r: Purchase) => {
      const amt = allInvoices.filter((i: any) => i.purchase_id === r.id).reduce((s: number, i: any) => s + (i.invoice_amount || 0), 0)
      return amt > 0 ? fmt(amt) : '-'
    } },
    { key: 'settlement_method', title: '结算方式', dataIndex: 'settlement_method', width: 100, render: fmt0 },
    { key: 'status', title: '状态', width: 90, sortValue: (r: Purchase) => (STATUS_MAP[r.status] || {}).text || r.status || '', render: (_: any, r: Purchase) => {
      const s = STATUS_MAP[r.status] || { text: r.status || '-', color: 'default' }
      return <Tag color={s.color}>{s.text}</Tag>
    } },
    { key: 'note', title: '备注', dataIndex: 'note', width: 150, ellipsis: true, render: fmt0 }
  ])

  // 列显示控制
  const [summaryHiddenCols, setSummaryHiddenCols] = useState<Set<string>>(new Set(['unit_price', 'unit_price_per_barrel', 'product_amount', 'import_tariff', 'import_consumption_tax', 'import_vat']))
  const summaryColGroups: { group: string; items: { key: string; label: string }[] }[] = [
    { group: '基础信息', items: [
      { key: 'purchase_no', label: '采购单号' }, { key: 'purchase_date', label: '签订日期' },
      { key: 'supplier_name', label: '供应商' }, { key: 'product_name', label: '品名' },
    ]},
    { group: '规格与单价', items: [
      { key: 'barrels', label: '桶数' }, { key: 'net_weight_per_barrel', label: '净重/桶' },
      { key: 'quantity', label: '数量(kg)' }, { key: 'unit_price', label: '单价(元/kg)' },
      { key: 'unit_price_per_barrel', label: '单价(元/桶)' }, { key: 'product_amount', label: '产品金额' },
    ]},
    { group: '税费明细', items: [
      { key: 'import_tariff', label: '进口关税' }, { key: 'import_consumption_tax', label: '进口消费税' },
      { key: 'import_vat', label: '进口增值税' }, { key: 'amount', label: '合同款总额' },
    ]},
    { group: '收付统计', items: [
      { key: 'paid', label: '已付款' }, { key: 'unpaid', label: '未付款' },
      { key: 'received_qty', label: '已收(kg)' }, { key: 'unreceived_qty', label: '未收(kg)' },
    ]},
    { group: '收货信息', items: [
      { key: 'requested_date', label: '需求日期' }, { key: 'receipt_date', label: '收货日期' },
    ]},
    { group: '收票信息', items: [
      { key: 'invoice_date', label: '收票日期' }, { key: 'invoice_number', label: '发票号' },
      { key: 'invoice_amount', label: '收票金额' }, { key: 'settlement_method', label: '结算方式' },
    ]},
    { group: '其他', items: [{ key: 'note', label: '备注' }] }
  ]
  const visibleSummaryColumns = summaryColumns.filter(c => !summaryHiddenCols.has(c.key as string))
  const summaryColWidth = visibleSummaryColumns.reduce((s, c) => s + (c.width || 100), 0) + 90
  const summaryColSelector = (
    <div style={{ width: 320, maxHeight: 400, overflowY: 'auto' }}>
      <div style={{ marginBottom: 8, paddingBottom: 8, borderBottom: '1px solid #f0f0f0', display: 'flex', justifyContent: 'space-between' }}>
        <Space size="small">
          <a onClick={() => setSummaryHiddenCols(new Set())}>全选</a>
          <a onClick={() => setSummaryHiddenCols(new Set(summaryColGroups.flatMap(g => g.items.map(i => i.key))))}>全不选</a>
        </Space>
        <a onClick={() => setSummaryHiddenCols(new Set(['unit_price', 'unit_price_per_barrel', 'product_amount', 'import_tariff', 'import_consumption_tax', 'import_vat']))}>默认</a>
      </div>
      {summaryColGroups.map(g => (
        <div key={g.group} style={{ marginBottom: 8 }}>
          <div style={{ fontWeight: 600, fontSize: 12, color: '#999', marginBottom: 4 }}>{g.group}</div>
          <Row>
            {g.items.map(item => (
              <Col span={12} key={item.key}>
                <Checkbox checked={!summaryHiddenCols.has(item.key)}
                  onChange={() => setSummaryHiddenCols(prev => {
                    const next = new Set(prev)
                    if (next.has(item.key)) next.delete(item.key)
                    else next.add(item.key)
                    return next
                  })}>{item.label}</Checkbox>
              </Col>
            ))}
          </Row>
        </div>
      ))}
    </div>
  )

  // ========== Tab 2: 付款统计 ==========
  const paymentStatData = useMemo(() => {
    let list = allPayments
    if (dateRange) {
      list = list.filter((p: any) => {
        const d = p.payment_date || ''
        return d >= dateRange[0].format('YYYY-MM-DD') && d <= dateRange[1].format('YYYY-MM-DD')
      })
    }
    if (keyword) {
      const k = keyword.toLowerCase()
      list = list.filter((p: any) =>
        (p.purchase_no || '').toLowerCase().includes(k) ||
        (p.supplier_name || '').toLowerCase().includes(k) ||
        (p.product_name || '').toLowerCase().includes(k)
      )
    }
    if (supplierId) {
      const ids = purchases.filter(pu => pu.supplier_id === supplierId).map(pu => pu.id)
      list = list.filter((p: any) => ids.includes(p.purchase_id))
    }
    return list
  }, [allPayments, keyword, dateRange, supplierId, purchases])

  const paymentStatColumns = withSorters([
    { title: '序号', width: 50, render: (_: any, __: any, i: number) => i + 1 },
    { title: '签订日期', width: 100, sortValue: (r: any) => purchaseMap[r.purchase_id]?.purchase_date || '', render: (_: any, r: any) => {
      const pu = purchaseMap[r.purchase_id]
      return fmt0(pu?.purchase_date)
    } },
    { title: '供应商', width: 160, sortValue: (r: any) => r.supplier_name || '', render: (_: any, r: any) => r.supplier_name || '-' },
    { title: '品名', width: 120, sortValue: (r: any) => r.product_name || '', render: (_: any, r: any) => r.product_name || '-' },
    { title: '已付款(电汇)（元）', width: 120, align: 'right' as const, sortValue: (r: any) => (r.payment_method === '电汇' ? r.amount || 0 : 0), render: (_: any, r: any) =>
      r.payment_method === '电汇' ? fmt(r.amount) : '-' },
    { title: '已付款(承兑)（元）', width: 120, align: 'right' as const, sortValue: (r: any) => (r.payment_method === '承兑' ? r.amount || 0 : 0), render: (_: any, r: any) =>
      r.payment_method === '承兑' ? fmt(r.amount) : '-' },
    { title: '付款时间', dataIndex: 'payment_date', width: 100, render: fmt0 },
    { title: '备注', dataIndex: 'note', width: 200, ellipsis: true, render: fmt0 }
  ])

  // ========== Tab 3: 未收未开票（按合同数量-已收数量 计算未收部分金额）==========
  const unreceivedUninvoicedData = useMemo(() => {
    return baseFiltered.filter(p => {
      const receivedQty = receiptTotalByContract[p.id] || 0
      const contractQty = p.quantity || 0
      const unreceivedQty = Math.max(0, contractQty - receivedQty)
      if (unreceivedQty <= 0.001) return false
      const invoicedAmt = allInvoices.filter((i: any) => i.purchase_id === p.id).reduce((s: number, i: any) => s + (i.invoice_amount || 0), 0)
      const contractAmt = p.amount || 0
      if (invoicedAmt >= contractAmt - 0.01) return false
      return true
    }).map(p => {
      const receivedQty = receiptTotalByContract[p.id] || 0
      const contractQty = p.quantity || 0
      const unreceivedQty = Math.max(0, contractQty - receivedQty)
      const contractAmt = p.amount || 0
      const unitPrice = contractQty > 0 ? contractAmt / contractQty : 0
      const unreceivedAmount = unreceivedQty * unitPrice
      const receivedRatio = contractQty > 0 ? receivedQty / contractQty : 0
      const receivedBarrels = Math.round((p.barrels || 0) * receivedRatio * 100) / 100
      const unreceivedBarrels = Math.max(0, (p.barrels || 0) - receivedBarrels)
      return { ...p, unreceived_qty: unreceivedQty, unreceived_amount: unreceivedAmount, unreceived_barrels: unreceivedBarrels }
    })
  }, [baseFiltered, receiptTotalByContract, allInvoices])

  // ========== Tab 4: 已收未开票（已收货但未收票部分的金额）==========
  const receivedUninvoicedData = useMemo(() => {
    return baseFiltered.filter(p => {
      const receivedQty = receiptTotalByContract[p.id] || 0
      if (receivedQty <= 0.001) return false
      const invoicedAmt = allInvoices.filter((i: any) => i.purchase_id === p.id).reduce((s: number, i: any) => s + (i.invoice_amount || 0), 0)
      const contractAmt = p.amount || 0
      const contractQty = p.quantity || 0
      const unitPrice = contractQty > 0 ? contractAmt / contractQty : 0
      const receivedAmount = receivedQty * unitPrice
      const uninvoicedAmount = Math.max(0, receivedAmount - invoicedAmt)
      return uninvoicedAmount > 0.01
    }).map(p => {
      const receivedQty = receiptTotalByContract[p.id] || 0
      const contractAmt = p.amount || 0
      const contractQty = p.quantity || 0
      const unitPrice = contractQty > 0 ? contractAmt / contractQty : 0
      const receivedAmount = receivedQty * unitPrice
      const invoicedAmt = allInvoices.filter((i: any) => i.purchase_id === p.id).reduce((s: number, i: any) => s + (i.invoice_amount || 0), 0)
      const uninvoicedAmount = Math.max(0, receivedAmount - invoicedAmt)
      const receivedRatio = contractQty > 0 ? receivedQty / contractQty : 0
      const receivedBarrels = Math.round((p.barrels || 0) * receivedRatio * 100) / 100
      return { ...p, received_amount: receivedAmount, uninvoiced_amount: uninvoicedAmount, received_barrels: receivedBarrels, received_qty: receivedQty }
    })
  }, [baseFiltered, receiptTotalByContract, allInvoices])
  // ========== Tab 5: 本月已收票 ==========
  const thisMonthInvoicedData = useMemo(() => {
    const now = dayjs()
    return baseFiltered.filter(p => {
      const inv = allInvoices.filter((i: any) => i.purchase_id === p.id)
      return inv.some((i: any) => i.invoice_date && dayjs(i.invoice_date).isSame(now, 'month'))
    })
  }, [baseFiltered, allInvoices])

  const baseCols = withSorters([
    { title: '序号', width: 50, render: (_: any, __: any, i: number) => i + 1 },
    { title: '签订日期', dataIndex: 'purchase_date', width: 100 },
    { title: '供应商', dataIndex: 'supplier_name', width: 160 },
    { title: '品名', dataIndex: 'product_name', width: 120 },
    { title: '桶数', dataIndex: 'barrels', width: 70, align: 'right' as const },
    { title: '净重/桶', dataIndex: 'net_weight_per_barrel', width: 90, align: 'right' as const },
    { title: '数量(kg)', dataIndex: 'quantity', width: 90, align: 'right' as const, render: (v: number) => v?.toFixed(2) }
  ])

  // ========== Tab 6: 应付账款明细 ==========
  const payableData = useMemo(() => {
    return baseFiltered.filter(p => {
      const paid = paymentTotalByContract[p.id] || 0
      return (p.amount || 0) - paid > 0.01
    })
  }, [baseFiltered, paymentTotalByContract])

  // 计算采购合同的四类金额拆分（按已收货数量比例）
  // 前四列均为应付款（扣除已付款后的余额），按抵扣顺序依次扣减
  // 抵扣顺序：已收货已收票 → 未收货已收票 → 已收货未收票 → 未收货未收票
  // unreceivedPaid 为已付款中对应未收货部分的金额（预付款）
  const getPayableBreakdown = useCallback((r: Purchase) => {
    const receivedQty = receiptTotalByContract[r.id] || 0
    const contractQty = r.quantity || 0
    const contractAmt = r.amount || 0
    const unitPrice = contractQty > 0 ? contractAmt / contractQty : 0
    const receivedAmount = receivedQty * unitPrice
    const unreceivedAmount = contractAmt - receivedAmount
    const invoicedAmt = allInvoices.filter((i: any) => i.purchase_id === r.id).reduce((s: number, i: any) => s + (i.invoice_amount || 0), 0)
    const paid = paymentTotalByContract[r.id] || 0

    const receivedInvoicedTotal = Math.min(receivedAmount, invoicedAmt)
    const unreceivedInvoicedTotal = Math.max(0, invoicedAmt - receivedAmount)
    const receivedUninvoicedTotal = Math.max(0, receivedAmount - invoicedAmt)
    const unreceivedUninvoicedTotal = Math.max(0, unreceivedAmount - unreceivedInvoicedTotal)

    let remaining = paid

    const paidAgainstRI = Math.min(remaining, receivedInvoicedTotal)
    remaining -= paidAgainstRI
    const receivedInvoiced = receivedInvoicedTotal - paidAgainstRI

    const paidAgainstUI = Math.min(remaining, unreceivedInvoicedTotal)
    remaining -= paidAgainstUI
    const unreceivedInvoiced = unreceivedInvoicedTotal - paidAgainstUI

    const paidAgainstRU = Math.min(remaining, receivedUninvoicedTotal)
    remaining -= paidAgainstRU
    const receivedUninvoiced = receivedUninvoicedTotal - paidAgainstRU

    const paidAgainstUU = Math.min(remaining, unreceivedUninvoicedTotal)
    remaining -= paidAgainstUU
    const unreceivedUninvoiced = unreceivedUninvoicedTotal - paidAgainstUU

    const unreceivedPaid = paidAgainstUI + paidAgainstUU

    return { receivedInvoiced, receivedUninvoiced, unreceivedInvoiced, unreceivedUninvoiced, unreceivedPaid }
  }, [receiptTotalByContract, allInvoices, paymentTotalByContract])

  const payableColumns = withSorters([
    ...baseCols,
    { title: '已收货已收票（元）', width: 120, align: 'right' as const, sortValue: (r: Purchase) => getPayableBreakdown(r).receivedInvoiced, render: (_: any, r: Purchase) => {
      const v = getPayableBreakdown(r).receivedInvoiced
      return v > 0.01 ? fmt(v) : '-'
    } },
    { title: '已收货未收票（元）', width: 120, align: 'right' as const, sortValue: (r: Purchase) => getPayableBreakdown(r).receivedUninvoiced, render: (_: any, r: Purchase) => {
      const v = getPayableBreakdown(r).receivedUninvoiced
      return v > 0.01 ? fmt(v) : '-'
    } },
    { title: '未收货已收票（元）', width: 120, align: 'right' as const, sortValue: (r: Purchase) => getPayableBreakdown(r).unreceivedInvoiced, render: (_: any, r: Purchase) => {
      const v = getPayableBreakdown(r).unreceivedInvoiced
      return v > 0.01 ? fmt(v) : '-'
    } },
    { title: '未收货未收票（元）', width: 120, align: 'right' as const, sortValue: (r: Purchase) => getPayableBreakdown(r).unreceivedUninvoiced, render: (_: any, r: Purchase) => {
      const v = getPayableBreakdown(r).unreceivedUninvoiced
      return v > 0.01 ? fmt(v) : '-'
    } },
    { title: '未收货已付款（元）', width: 120, align: 'right' as const, sortValue: (r: Purchase) => getPayableBreakdown(r).unreceivedPaid, render: (_: any, r: Purchase) => {
      const v = getPayableBreakdown(r).unreceivedPaid
      return v > 0.01 ? <span style={{ color: '#B23A2E' }}>{fmt(v)}</span> : '-'
    } },
    { title: '结算方式', dataIndex: 'settlement_method', width: 110, render: fmt0 }
  ])

  // 一张收票对应整张采购单；多产品采购单按各明细金额占比拆到各产品
  const splitPurchaseInvoice = (inv: any, pu: Purchase) => {
    const items = pu.items || []
    if (items.length <= 1) {
      return [{ name: pu.product_name || '未命名', amount: inv.invoice_amount || 0, quantity: inv.invoice_quantity || 0, barrels: inv.invoice_barrels || 0 }]
    }
    const total = items.reduce((s, it) => s + (it.product_amount || 0), 0)
    return items.map(it => {
      const ratio = total > 0 ? (it.product_amount || 0) / total : 1 / items.length
      return {
        name: it.product_name || pu.product_name || '未命名',
        amount: (inv.invoice_amount || 0) * ratio,
        quantity: (inv.invoice_quantity || 0) * ratio,
        barrels: (inv.invoice_barrels || 0) * ratio
      }
    })
  }

  // ========== 新增Tab：待收货 ==========
  const pendingReceiptData = useMemo(() => {
    return baseFiltered.filter(p => {
      const receivedQty = receiptTotalByContract[p.id] || 0
      const contractQty = p.quantity || 0
      const pendingQty = Math.max(0, contractQty - receivedQty)
      return pendingQty > 0.1
    }).map(p => {
      const receivedQty = receiptTotalByContract[p.id] || 0
      const contractQty = p.quantity || 0
      const pendingQty = Math.max(0, contractQty - receivedQty)
      const contractAmt = p.amount || 0
      const unitPrice = contractQty > 0 ? contractAmt / contractQty : 0
      const pendingAmount = pendingQty * unitPrice
      const receivedRatio = contractQty > 0 ? receivedQty / contractQty : 0
      const receivedBarrels = Math.round((p.barrels || 0) * receivedRatio * 100) / 100
      const pendingBarrels = Math.max(0, (p.barrels || 0) - receivedBarrels)
      return { ...p, pending_qty: pendingQty, pending_amount: pendingAmount, pending_barrels: pendingBarrels }
    })
  }, [baseFiltered, receiptTotalByContract])

  // ========== 新增Tab：未收货已开票 ==========
  const unreceivedInvoicedData = useMemo(() => {
    return baseFiltered.filter(p => {
      const receivedQty = receiptTotalByContract[p.id] || 0
      if (receivedQty > 0.001) return false
      const invoicedAmt = allInvoices.filter((i: any) => i.purchase_id === p.id && asOfOk(i.invoice_date)).reduce((s: number, i: any) => s + (i.invoice_amount || 0), 0)
      return invoicedAmt > 0.01
    }).map(p => {
      const invoicedAmt = allInvoices.filter((i: any) => i.purchase_id === p.id && asOfOk(i.invoice_date)).reduce((s: number, i: any) => s + (i.invoice_amount || 0), 0)
      const contractAmt = p.amount || 0
      const contractQty = p.quantity || 0
      const unitPrice = contractQty > 0 ? contractAmt / contractQty : 0
      const invoicedQty = unitPrice > 0 ? invoicedAmt / unitPrice : 0
      const invoicedBarrels = contractQty > 0 ? Math.round((p.barrels || 0) * invoicedQty / contractQty * 100) / 100 : 0
      return { ...p, unreceivedInvoiced_amount: invoicedAmt, unreceivedInvoiced_qty: invoicedQty, unreceivedInvoiced_barrels: invoicedBarrels }
    })
  }, [baseFiltered, receiptTotalByContract, allInvoices, effectiveAsOf])

  // ========== Tab 7: 按产品统计（基于收票） ==========
  const productStatsData = useMemo(() => {
    const map: Record<string, { barrels: number; quantity: number; invoiceAmount: number; count: number }> = {}
    allInvoices.forEach((inv: any) => {
      const pu = purchaseMap[inv.purchase_id]
      if (!pu) return
      splitPurchaseInvoice(inv, pu).forEach(part => {
        if (!map[part.name]) map[part.name] = { barrels: 0, quantity: 0, invoiceAmount: 0, count: 0 }
        map[part.name].barrels += part.barrels
        map[part.name].quantity += part.quantity
        map[part.name].invoiceAmount += part.amount
        map[part.name].count++
      })
    })
    return Object.entries(map).map(([name, v], i) => ({
      key: i + 1, seq: i + 1, product_name: name,
      invoice_count: v.count,
      barrels: v.barrels,
      quantity: v.quantity,
      invoice_amount: v.invoiceAmount
    }))
  }, [allInvoices, purchaseMap])

  // ========== Tab 8: 按供应商统计（基于收票） ==========
  const supplierStatsData = useMemo(() => {
    const map: Record<string, Record<string, { barrels: number; quantity: number; invoiceAmount: number; count: number }>> = {}
    allInvoices.forEach((inv: any) => {
      const pu = purchaseMap[inv.purchase_id]
      if (!pu) return
      const supp = pu.supplier_name || '未命名'
      if (!map[supp]) map[supp] = {}
      splitPurchaseInvoice(inv, pu).forEach(part => {
        if (!map[supp][part.name]) map[supp][part.name] = { barrels: 0, quantity: 0, invoiceAmount: 0, count: 0 }
        map[supp][part.name].barrels += part.barrels
        map[supp][part.name].quantity += part.quantity
        map[supp][part.name].invoiceAmount += part.amount
        map[supp][part.name].count++
      })
    })
    const rows: any[] = []
    let idx = 1
    Object.entries(map).forEach(([supp, prods]) => {
      Object.entries(prods).forEach(([prod, v]) => {
        rows.push({
          key: idx, seq: idx++, supplier_name: supp, product_name: prod,
          invoice_count: v.count,
          barrels: v.barrels,
          quantity: v.quantity,
          invoice_amount: v.invoiceAmount
        })
      })
    })
    return rows
  }, [allInvoices, purchaseMap])

  // ========== 打印 ==========
  const tabTitleMap: Record<string, string> = {
    summary: '采购合同总表',
    paymentStat: '付款统计',
    pendingReceipt: '待收货',
    unreceivedUninvoiced: '未收货未开票',
    unreceivedInvoiced: '未收货已开票',
    receivedUninvoiced: '已收货未开票',
    thisMonthInvoiced: '本月已收票',
    payable: '应付账款明细',
    productStats: '产品采购',
    supplierStats: '供应商产品采购统计'
  }

  const getCurrentData = (): any[] => {
    const map: Record<string, any[]> = {
      summary: summaryData,
      paymentStat: paymentStatData,
      pendingReceipt: pendingReceiptData,
      unreceivedUninvoiced: unreceivedUninvoicedData,
      unreceivedInvoiced: unreceivedInvoicedData,
      receivedUninvoiced: receivedUninvoicedData,
      thisMonthInvoiced: thisMonthInvoicedData,
      payable: payableData,
      productStats: productStatsData,
      supplierStats: supplierStatsData
    }
    return map[activeTab] || []
  }

  const handlePrint = () => {
    const title = tabTitleMap[activeTab] || '报表'
    const data = getCurrentData()
    const now = dayjs().format('YYYY-MM-DD HH:mm')
    const printWindow = window.open('', '_blank')
    if (!printWindow) return

    let headers: string[] = []
    let rows: string[][] = []
    if (activeTab === 'summary') {
      headers = ['采购单号', '签订日期', '供应商', '品名', '桶数', '净重/桶', '数量(kg)', '合同款总额', '已付款', '未付款', '已收(kg)', '未收(kg)', '收票日期', '发票号', '收票金额', '结算方式', '备注']
      rows = data.map((r: any) => {
        const inv = allInvoices.filter((i: any) => i.purchase_id === r.id)
        const invAmt = inv.reduce((s: number, i: any) => s + (i.invoice_amount || 0), 0)
        const lastInv = inv.length ? inv[inv.length - 1] : null
        return [
          r.purchase_no || '', r.purchase_date || '', r.supplier_name || '', r.product_name || '',
          r.barrels ?? '', r.net_weight_per_barrel ?? '', (r.quantity || 0).toFixed(2),
          (r.amount || 0).toFixed(2), (paymentTotalByContract[r.id] || 0).toFixed(2),
          ((r.amount || 0) - (paymentTotalByContract[r.id] || 0)).toFixed(2),
          (receiptTotalByContract[r.id] || 0).toFixed(2), ((r.quantity || 0) - (receiptTotalByContract[r.id] || 0)).toFixed(2),
          lastInv?.invoice_date || '', lastInv?.invoice_number || '', invAmt > 0 ? invAmt.toFixed(2) : '',
          r.settlement_method || '', r.note || ''
        ]
      })
    } else if (activeTab === 'paymentStat') {
      headers = ['签订日期', '供应商', '品名', '已付款(电汇)', '已付款(承兑)', '付款时间', '备注']
      rows = data.map((r: any) => {
        const pu = purchaseMap[r.purchase_id]
        return [
          pu?.purchase_date || '', r.supplier_name || '', r.product_name || '',
          r.payment_method === '电汇' ? (r.amount || 0).toFixed(2) : '',
          r.payment_method === '承兑' ? (r.amount || 0).toFixed(2) : '',
          r.payment_date || '', r.note || ''
        ]
      })
    } else if (activeTab === 'payable') {
      headers = ['签订日期', '供应商', '品名', '桶数', '净重/桶', '数量(kg)', '已收货已收票（元）', '已收货未收票（元）', '未收货已收票（元）', '未收货未收票（元）', '未收货已付款', '结算方式']
      rows = data.map((r: any) => {
        const b = getPayableBreakdown(r)
        return [
          r.purchase_date || '', r.supplier_name || '', r.product_name || '',
          r.barrels ?? '', r.net_weight_per_barrel ?? '', (r.quantity || 0).toFixed(2),
          b.receivedInvoiced > 0.01 ? b.receivedInvoiced.toFixed(2) : '',
          b.receivedUninvoiced > 0.01 ? b.receivedUninvoiced.toFixed(2) : '',
          b.unreceivedInvoiced > 0.01 ? b.unreceivedInvoiced.toFixed(2) : '',
          b.unreceivedUninvoiced > 0.01 ? b.unreceivedUninvoiced.toFixed(2) : '',
          b.unreceivedPaid > 0.01 ? b.unreceivedPaid.toFixed(2) : '',
          r.settlement_method || ''
        ]
      })
    } else {
      const showInvoice = activeTab === 'thisMonthInvoiced'
      headers = showInvoice
        ? ['签订日期', '供应商', '品名', '桶数', '净重/桶', '数量(kg)', '收票日期', '收票金额', '备注']
        : ['签订日期', '供应商', '品名', '桶数', '净重/桶', '数量(kg)', '金额', '备注']
      rows = data.map((r: any) => {
        const base = [
          r.purchase_date || '', r.supplier_name || '', r.product_name || '',
          r.barrels ?? '', r.net_weight_per_barrel ?? '', (r.quantity || 0).toFixed(2)
        ]
        if (showInvoice) {
          const inv = allInvoices.filter((i: any) => i.purchase_id === r.id)
          const lastInv = inv.length ? inv[inv.length - 1] : null
          return [...base, lastInv?.invoice_date || '', lastInv ? (lastInv.invoice_amount || 0).toFixed(2) : '', r.note || '']
        }
        return [...base, (r.amount || 0).toFixed(2), r.note || '']
      })
    }

    const html = `<html><head><title>${title}</title>
      <style>body{font-family:'Microsoft YaHei',sans-serif;padding:20px}h2{text-align:center}.meta{text-align:right;color:#999;margin-bottom:16px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #ddd;padding:6px 8px;font-size:12px;text-align:left}th{background:#fafafa}</style>
      </head><body><h2>${title}</h2>
      <div class="meta">公司：${currentCompany?.name || ''} | 打印时间：${now} | 共 ${data.length} 条</div>
      <table><thead><tr>${headers.map(h => `<th>${h}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>
      </body></html>`
    printWindow.document.write(html)
    printWindow.document.close()
    printWindow.print()
  }

  const handleExport = () => {
    const data = getCurrentData()
    if (data.length === 0) { message.warning('没有数据可导出'); return }
    const fileName = `${tabTitleMap[activeTab] || '报表'}_${dayjs().format('YYYYMMDD')}.csv`

    let csvHeaders: string[] = []
    let csvRows: string[][] = []

    if (activeTab === 'summary') {
      csvHeaders = ['采购单号', '签订日期', '供应商', '品名', '桶数', '净重/桶', '数量(kg)', '合同款总额', '已付款', '未付款', '已收(kg)', '未收(kg)', '收票日期', '发票号', '收票金额', '结算方式', '备注']
      csvRows = data.map((r: any) => {
        const inv = allInvoices.filter((i: any) => i.purchase_id === r.id)
        const invAmt = inv.reduce((s: number, i: any) => s + (i.invoice_amount || 0), 0)
        const lastInv = inv.length ? inv[inv.length - 1] : null
        return [
          r.purchase_no || '', r.purchase_date || '', r.supplier_name || '', r.product_name || '',
          r.barrels ?? '', r.net_weight_per_barrel ?? '', (r.quantity || 0).toFixed(2),
          (r.amount || 0).toFixed(2), (paymentTotalByContract[r.id] || 0).toFixed(2),
          ((r.amount || 0) - (paymentTotalByContract[r.id] || 0)).toFixed(2),
          (receiptTotalByContract[r.id] || 0).toFixed(2), ((r.quantity || 0) - (receiptTotalByContract[r.id] || 0)).toFixed(2),
          lastInv?.invoice_date || '', lastInv?.invoice_number || '', invAmt > 0 ? invAmt.toFixed(2) : '',
          r.settlement_method || '', r.note || ''
        ]
      })
    } else if (activeTab === 'paymentStat') {
      csvHeaders = ['签订日期', '供应商', '品名', '已付款(电汇)', '已付款(承兑)', '付款时间', '备注']
      csvRows = data.map((r: any) => {
        const pu = purchaseMap[r.purchase_id]
        return [
          pu?.purchase_date || '', r.supplier_name || '', r.product_name || '',
          r.payment_method === '电汇' ? (r.amount || 0).toFixed(2) : '',
          r.payment_method === '承兑' ? (r.amount || 0).toFixed(2) : '',
          r.payment_date || '', r.note || ''
        ]
      })
    } else if (activeTab === 'payable') {
      csvHeaders = ['签订日期', '供应商', '品名', '桶数', '净重/桶', '数量(kg)', '已收货已收票（元）', '已收货未收票（元）', '未收货已收票（元）', '未收货未收票（元）', '未收货已付款', '结算方式']
      csvRows = data.map((r: any) => {
        const b = getPayableBreakdown(r)
        return [
          r.purchase_date || '', r.supplier_name || '', r.product_name || '',
          r.barrels ?? '', r.net_weight_per_barrel ?? '', (r.quantity || 0).toFixed(2),
          b.receivedInvoiced > 0.01 ? b.receivedInvoiced.toFixed(2) : '',
          b.receivedUninvoiced > 0.01 ? b.receivedUninvoiced.toFixed(2) : '',
          b.unreceivedInvoiced > 0.01 ? b.unreceivedInvoiced.toFixed(2) : '',
          b.unreceivedUninvoiced > 0.01 ? b.unreceivedUninvoiced.toFixed(2) : '',
          b.unreceivedPaid > 0.01 ? b.unreceivedPaid.toFixed(2) : '',
          r.settlement_method || ''
        ]
      })
    } else {
      const showInvoice = activeTab === 'thisMonthInvoiced'
      csvHeaders = showInvoice
        ? ['签订日期', '供应商', '品名', '桶数', '净重/桶', '数量(kg)', '收票日期', '收票金额', '备注']
        : ['签订日期', '供应商', '品名', '桶数', '净重/桶', '数量(kg)', '金额', '备注']
      csvRows = data.map((r: any) => {
        const base = [
          r.purchase_date || '', r.supplier_name || '', r.product_name || '',
          r.barrels ?? '', r.net_weight_per_barrel ?? '', (r.quantity || 0).toFixed(2)
        ]
        if (showInvoice) {
          const inv = allInvoices.filter((i: any) => i.purchase_id === r.id)
          const lastInv = inv.length ? inv[inv.length - 1] : null
          return [...base, lastInv?.invoice_date || '', lastInv ? (lastInv.invoice_amount || 0).toFixed(2) : '', r.note || '']
        }
        return [...base, (r.amount || 0).toFixed(2), r.note || '']
      })
    }

    const csv = '\uFEFF' + [csvHeaders, ...csvRows].map(r => r.map(c => `"${c}"`).join(',')).join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = fileName
    a.click()
    URL.revokeObjectURL(url)
    message.success(`已导出 ${data.length} 条数据`)
  }

  const FilterBar = () => (
    <Card size="small" style={{ marginBottom: 16 }}>
      <Space wrap>
        <Input prefix={<SearchOutlined />} placeholder="搜索采购单号/供应商/品名"
          value={keyword} onChange={e => setKeyword(e.target.value)}
          style={{ width: 280 }} allowClear />
        {isPointTab ? (
          <DatePicker value={asOfDate} onChange={(v) => setAsOfDate(v as any)}
            placeholder="统计日期（默认全部）" allowClear style={{ width: 200 }} />
        ) : (
          <RangePicker value={dateRange} onChange={(v) => setDateRange(v as any)} />
        )}
        <Select value={supplierId} onChange={(v) => setSupplierId(v)}
          style={{ width: 160 }} allowClear placeholder="选择供应商"
          showSearch optionFilterProp="label"
          options={suppliers.map(s => ({ label: s.name, value: s.id }))} />
        <Button icon={<ReloadOutlined />} loading={loading} onClick={load}>刷新</Button>
        <Button icon={<PrinterOutlined />} onClick={handlePrint}>打印</Button>
        <Button icon={<ExportOutlined />} onClick={handleExport}>导出CSV</Button>
      </Space>
    </Card>
  )

  const StatCards = ({ stats }: { stats: { title: string; value: number; prefix?: string; color?: string }[] }) => (
    <Row gutter={12} style={{ marginBottom: 16 }}>
      {stats.map((s, i) => (
        <Col span={Math.floor(24 / stats.length)} key={i}>
          <Card size="small"><Statistic title={s.title} value={s.value}
            precision={s.prefix === '¥' ? 2 : 0} prefix={s.prefix}
            valueStyle={{ color: s.color }} /></Card>
        </Col>
      ))}
    </Row>
  )

  const amountColumns = (label: string, field: string, barrelsField?: string, quantityField?: string) => withSorters([
    { title: '序号', width: 50, render: (_: any, __: any, i: number) => i + 1 },
    { title: '签订日期', dataIndex: 'purchase_date', width: 100 },
    { title: '供应商', dataIndex: 'supplier_name', width: 160 },
    { title: '品名', dataIndex: 'product_name', width: 120 },
    { title: '桶数', width: 70, align: 'right' as const, sortValue: (r: any) => (barrelsField ? r[barrelsField] : r.barrels) ?? 0, render: (_: any, r: any) => barrelsField ? r[barrelsField] ?? '-' : r.barrels ?? '-' },
    { title: '净重/桶', dataIndex: 'net_weight_per_barrel', width: 90, align: 'right' as const },
    { title: '数量(kg)', width: 90, align: 'right' as const, sortValue: (r: any) => quantityField ? (r[quantityField] || 0) : (r.quantity || 0), render: (_: any, r: any) => quantityField ? (r[quantityField] || 0).toFixed(2) : (r.quantity || 0).toFixed(2) },
    { title: label, width: 120, align: 'right' as const, sortValue: (r: any) => r[field] || 0, render: (_: any, r: any) => fmt(r[field]) },
    { title: '备注', dataIndex: 'note', width: 200, ellipsis: true, render: fmt0 }
  ])

  const allTabItems = [
    {
      key: 'summary',
      label: <span><ContainerOutlined /> 采购合同总表</span>,
      children: (
        <>
          <StatCards stats={[
            { title: '合同总数', value: summaryStats.total, color: '#3A6EA5' },
            { title: '合同总金额', value: summaryStats.amount, prefix: '¥', color: '#3A6EA5' },
            { title: '已付款总额', value: summaryStats.paid, prefix: '¥', color: '#2E8B57' },
            { title: '已收货数', value: summaryStats.received, color: '#6B5B95' }
          ]} />
          <div style={{ marginBottom: 8, textAlign: 'right' }}>
            <Popover content={summaryColSelector} title="列显示设置" trigger="click" placement="bottomRight">
              <Button size="small" icon={<SettingOutlined />}>列设置</Button>
            </Popover>
          </div>
          <BatchDeleteBar
            count={selectedRowKeys.length}
            onDelete={handleBatchDeletePurchases}
            onClear={clearSelection}
            entityName="个采购单"
          />
          <Table columns={visibleSummaryColumns as any} dataSource={summaryData} rowKey="id"
            size="small" loading={loading}
            scroll={{ x: 'max-content' }}
            pagination={{ pageSize: 15, showTotal: (t) => `共 ${t} 条` }}
            rowClassName={(r) => isSelected(r.id) ? 'row-selected' : ''}
            onRow={(r) => ({
              onClick: (e) => {
                const target = e.target as HTMLElement
                if (target.closest('button') || target.closest('a') || target.closest('.ant-popover')) return
                toggleRow(r.id)
              }
            })}
            summary={() => {
              const tm: Record<string, number> = {
                barrels: summaryData.reduce((s, c) => s + (c.barrels || 0), 0),
                quantity: summaryData.reduce((s, c) => s + (c.quantity || 0), 0),
                product_amount: summaryData.reduce((s, c) => s + (c.product_amount || 0), 0),
                import_tariff: summaryData.reduce((s, c) => s + (c.import_tariff || 0), 0),
                import_consumption_tax: summaryData.reduce((s, c) => s + (c.import_consumption_tax || 0), 0),
                import_vat: summaryData.reduce((s, c) => s + (c.import_vat || 0), 0),
                amount: summaryData.reduce((s, c) => s + (c.amount || 0), 0),
                paid: summaryData.reduce((s, c) => s + (paymentTotalByContract[c.id] || 0), 0),
                unpaid: summaryData.reduce((s, c) => s + Math.max(0, (c.amount || 0) - (paymentTotalByContract[c.id] || 0)), 0),
                received_qty: summaryData.reduce((s, c) => s + (receiptTotalByContract[c.id] || 0), 0),
                unreceived_qty: summaryData.reduce((s, c) => s + Math.max(0, (c.quantity || 0) - (receiptTotalByContract[c.id] || 0)), 0),
                invoice_amount: summaryData.reduce((s, c) => s + allInvoices.filter((i: any) => i.purchase_id === c.id).reduce((s2: number, i: any) => s2 + (i.invoice_amount || 0), 0), 0),
              }
              return (
                <Table.Summary fixed>
                  <Table.Summary.Row>
                    {visibleSummaryColumns.map((col: any, i: number) => {
                      if (i === 0) return <Table.Summary.Cell index={i} key={col.key}><strong>合计</strong></Table.Summary.Cell>
                      const v = tm[col.key as string]
                      return <Table.Summary.Cell index={i} key={col.key} align="right">{v ? fmt(v) : ''}</Table.Summary.Cell>
                    })}
                  </Table.Summary.Row>
                </Table.Summary>
              )
            }} />
        </>
      )
    },
    {
      key: 'paymentStat',
      label: <span><WalletOutlined /> 付款统计</span>,
      children: (
        <>
          <StatCards stats={[
            { title: '付款笔数', value: paymentStatData.length, color: '#3A6EA5' },
            { title: '付款总额', value: paymentStatData.reduce((s, p) => s + (p.amount || 0), 0), prefix: '¥', color: '#2E8B57' },
            { title: '电汇金额', value: paymentStatData.filter((p: any) => p.payment_method === '电汇').reduce((s: number, p: any) => s + (p.amount || 0), 0), prefix: '¥', color: '#3A6EA5' },
            { title: '承兑金额', value: paymentStatData.filter((p: any) => p.payment_method === '承兑').reduce((s: number, p: any) => s + (p.amount || 0), 0), prefix: '¥', color: '#6B5B95' }
          ]} />
          <BatchDeleteBar
            count={selectedRowKeys.length}
            onDelete={handleBatchDeletePurchasePayments}
            onClear={clearSelection}
            entityName="条付款"
          />
          <Table columns={paymentStatColumns} dataSource={paymentStatData} rowKey="id"
            size="small" loading={loading}
            scroll={{ x: 'max-content' }}
            pagination={{ pageSize: 15, showTotal: (t) => `共 ${t} 条` }}
            rowClassName={(r) => isSelected(r.id) ? 'row-selected' : ''}
            onRow={(r) => ({
              onClick: (e) => {
                const target = e.target as HTMLElement
                if (target.closest('button') || target.closest('a') || target.closest('.ant-popover')) return
                toggleRow(r.id)
              }
            })}
            summary={() => (
              <Table.Summary fixed>
                <Table.Summary.Row>
                  <Table.Summary.Cell index={0} />
                  <Table.Summary.Cell index={1} />
                  <Table.Summary.Cell index={2} />
                  <Table.Summary.Cell index={3} />
                  <Table.Summary.Cell index={4} align="right"><strong>{fmt(paymentStatData.filter((p: any) => p.payment_method === '电汇').reduce((s: number, p: any) => s + (p.amount || 0), 0))}</strong></Table.Summary.Cell>
                  <Table.Summary.Cell index={5} align="right"><strong>{fmt(paymentStatData.filter((p: any) => p.payment_method === '承兑').reduce((s: number, p: any) => s + (p.amount || 0), 0))}</strong></Table.Summary.Cell>
                  <Table.Summary.Cell index={6} />
                  <Table.Summary.Cell index={7} />
                </Table.Summary.Row>
              </Table.Summary>
            )} />
        </>
      )
    },
    {
      key: 'unreceivedUninvoiced',
      label: <span><CarOutlined /> 未收货未开票</span>,
      children: (
        <>
          <StatCards stats={[
            { title: '未收货未开票数', value: unreceivedUninvoicedData.length, color: '#C77C1E' },
            { title: '总金额', value: unreceivedUninvoicedData.reduce((s, c) => s + (c.unreceived_amount || 0), 0), prefix: '¥', color: '#C77C1E' }
          ]} />
          <Table columns={amountColumns('未收货未收票金额', 'unreceived_amount', 'unreceived_barrels', 'unreceived_qty')} dataSource={unreceivedUninvoicedData} rowKey="id"
            size="small" loading={loading}
            scroll={{ x: 'max-content' }}
            pagination={{ pageSize: 15, showTotal: (t) => `共 ${t} 条` }}
            summary={() => (
              <Table.Summary fixed>
                <Table.Summary.Row>
                  <Table.Summary.Cell index={0} />
                  <Table.Summary.Cell index={1} />
                  <Table.Summary.Cell index={2} />
                  <Table.Summary.Cell index={3} />
                  <Table.Summary.Cell index={4} align="right"><strong>{unreceivedUninvoicedData.reduce((s, c) => s + (c.unreceived_barrels || 0), 0)}</strong></Table.Summary.Cell>
                  <Table.Summary.Cell index={5} />
                  <Table.Summary.Cell index={6} align="right"><strong>{fmt(unreceivedUninvoicedData.reduce((s, c) => s + (c.unreceived_qty || 0), 0))}</strong></Table.Summary.Cell>
                  <Table.Summary.Cell index={7} align="right"><strong>{fmt(unreceivedUninvoicedData.reduce((s, c) => s + (c.unreceived_amount || 0), 0))}</strong></Table.Summary.Cell>
                  <Table.Summary.Cell index={8} />
                </Table.Summary.Row>
              </Table.Summary>
            )} />
        </>
      )
    },
    {
      key: 'receivedUninvoiced',
      label: <span><FileSearchOutlined /> 已收货未开票</span>,
      children: (
        <>
          <StatCards stats={[
            { title: '已收货未开票数', value: receivedUninvoicedData.length, color: '#3A6EA5' },
            { title: '总金额', value: receivedUninvoicedData.reduce((s, c) => s + (c.uninvoiced_amount || 0), 0), prefix: '¥', color: '#3A6EA5' },
            { title: '已收货(kg)', value: receivedUninvoicedData.reduce((s, c) => s + (c.received_qty || 0), 0), color: '#2E8B57' }
          ]} />
          <Table columns={amountColumns('已收货未收票金额', 'uninvoiced_amount', 'received_barrels', 'received_qty')} dataSource={receivedUninvoicedData} rowKey="id"
            size="small" loading={loading}
            scroll={{ x: 'max-content' }}
            pagination={{ pageSize: 15, showTotal: (t) => `共 ${t} 条` }}
            summary={() => (
              <Table.Summary fixed>
                <Table.Summary.Row>
                  <Table.Summary.Cell index={0} />
                  <Table.Summary.Cell index={1} />
                  <Table.Summary.Cell index={2} />
                  <Table.Summary.Cell index={3} />
                  <Table.Summary.Cell index={4} align="right"><strong>{receivedUninvoicedData.reduce((s, c) => s + (c.received_barrels || 0), 0)}</strong></Table.Summary.Cell>
                  <Table.Summary.Cell index={5} />
                  <Table.Summary.Cell index={6} align="right"><strong>{fmt(receivedUninvoicedData.reduce((s, c) => s + (c.received_qty || 0), 0))}</strong></Table.Summary.Cell>
                  <Table.Summary.Cell index={7} align="right"><strong>{fmt(receivedUninvoicedData.reduce((s, c) => s + (c.uninvoiced_amount || 0), 0))}</strong></Table.Summary.Cell>
                  <Table.Summary.Cell index={8} />
                </Table.Summary.Row>
              </Table.Summary>
            )} />
        </>
      )
    },
    {
      key: 'thisMonthInvoiced',
      label: <span><FileTextOutlined /> 本月已收票</span>,
      children: (
        <>
          <StatCards stats={[
            { title: '本月收票数', value: thisMonthInvoicedData.length, color: '#2E8B57' },
            { title: '收票总金额', value: thisMonthInvoicedData.reduce((s, c) => {
              const amt = allInvoices.filter((i: any) => i.purchase_id === c.id).reduce((s2: number, i: any) => s2 + (i.invoice_amount || 0), 0)
              return s + amt
            }, 0), prefix: '¥', color: '#2E8B57' },
            { title: '合同总金额', value: thisMonthInvoicedData.reduce((s, c) => s + (c.amount || 0), 0), prefix: '¥', color: '#3A6EA5' },
            { title: '已付款数', value: thisMonthInvoicedData.filter(c => paidContractIds.has(c.id)).length, color: '#6B5B95' }
          ]} />
          <Table columns={withSorters([...baseCols,
            { title: '收票日期', width: 100, sortValue: (r: Purchase) => { const inv = allInvoices.filter((i: any) => i.purchase_id === r.id); return inv.length ? inv[inv.length - 1].invoice_date || '' : '' }, render: (_: any, r: Purchase) => {
              const inv = allInvoices.filter((i: any) => i.purchase_id === r.id)
              return inv.length ? inv[inv.length - 1].invoice_date || '-' : '-'
            } },
            { title: '发票号', width: 160, sortValue: (r: Purchase) => { const inv = allInvoices.filter((i: any) => i.purchase_id === r.id); return inv.length ? inv[inv.length - 1].invoice_number || '' : '' }, render: (_: any, r: Purchase) => {
              const inv = allInvoices.filter((i: any) => i.purchase_id === r.id)
              return inv.length ? inv[inv.length - 1].invoice_number || '-' : '-'
            } },
            { title: '收票金额（元）', width: 110, align: 'right' as const, sortValue: (r: Purchase) => allInvoices.filter((i: any) => i.purchase_id === r.id).reduce((s: number, i: any) => s + (i.invoice_amount || 0), 0), render: (_: any, r: Purchase) => {
              const amt = allInvoices.filter((i: any) => i.purchase_id === r.id).reduce((s: number, i: any) => s + (i.invoice_amount || 0), 0)
              return fmt(amt)
            } },
            { title: '备注', dataIndex: 'note', width: 200, ellipsis: true, render: fmt0 }
          ])} dataSource={thisMonthInvoicedData} rowKey="id" size="small" loading={loading}
            scroll={{ x: 'max-content' }}
            pagination={{ pageSize: 15, showTotal: (t) => `共 ${t} 条` }}
            summary={() => (
              <Table.Summary fixed>
                <Table.Summary.Row>
                  <Table.Summary.Cell index={0} />
                  <Table.Summary.Cell index={1} />
                  <Table.Summary.Cell index={2} />
                  <Table.Summary.Cell index={3} />
                  <Table.Summary.Cell index={4} align="right"><strong>{thisMonthInvoicedData.reduce((s, c) => s + (c.barrels || 0), 0)}</strong></Table.Summary.Cell>
                  <Table.Summary.Cell index={5} />
                  <Table.Summary.Cell index={6} align="right"><strong>{fmt(thisMonthInvoicedData.reduce((s, c) => s + (c.quantity || 0), 0))}</strong></Table.Summary.Cell>
                  <Table.Summary.Cell index={7} />
                  <Table.Summary.Cell index={8} />
                  <Table.Summary.Cell index={9} align="right"><strong>{fmt(thisMonthInvoicedData.reduce((s, c) => s + allInvoices.filter((i: any) => i.purchase_id === c.id).reduce((s2: number, i: any) => s2 + (i.invoice_amount || 0), 0), 0))}</strong></Table.Summary.Cell>
                  <Table.Summary.Cell index={10} />
                </Table.Summary.Row>
              </Table.Summary>
            )} />
        </>
      )
    },
    {
      key: 'payable',
      label: <span><FileSearchOutlined /> 应付账款</span>,
      children: (
        <>
          <StatCards stats={[
            { title: '应付合同数', value: payableData.length, color: '#3A6EA5' },
            { title: '已收货应付', value: payableData.filter(c => receivedContractIds.has(c.id)).reduce((s, c) => s + Math.max(0, (c.amount || 0) - (paymentTotalByContract[c.id] || 0)), 0), prefix: '¥', color: '#3A6EA5' }
          ]} />
          <Table columns={payableColumns} dataSource={payableData} rowKey="id"
            size="small" loading={loading}
            scroll={{ x: 'max-content' }}
            pagination={{ pageSize: 15, showTotal: (t) => `共 ${t} 条` }}
            summary={() => {
              const totals = payableData.reduce((acc, c) => {
                const b = getPayableBreakdown(c)
                acc.ri += b.receivedInvoiced
                acc.ru += b.receivedUninvoiced
                acc.ui += b.unreceivedInvoiced
                acc.uu += b.unreceivedUninvoiced
                acc.up += b.unreceivedPaid
                return acc
              }, { ri: 0, ru: 0, ui: 0, uu: 0, up: 0 })
              return (
                <Table.Summary fixed>
                  <Table.Summary.Row>
                    <Table.Summary.Cell index={0} />
                    <Table.Summary.Cell index={1} />
                    <Table.Summary.Cell index={2} />
                    <Table.Summary.Cell index={3} />
                    <Table.Summary.Cell index={4} align="right"><strong>{payableData.reduce((s, c) => s + (c.barrels || 0), 0)}</strong></Table.Summary.Cell>
                    <Table.Summary.Cell index={5} />
                    <Table.Summary.Cell index={6} align="right"><strong>{fmt(payableData.reduce((s, c) => s + (c.quantity || 0), 0))}</strong></Table.Summary.Cell>
                    <Table.Summary.Cell index={7} align="right"><strong>{fmt(totals.ri)}</strong></Table.Summary.Cell>
                    <Table.Summary.Cell index={8} align="right"><strong>{fmt(totals.ru)}</strong></Table.Summary.Cell>
                    <Table.Summary.Cell index={9} align="right"><strong>{fmt(totals.ui)}</strong></Table.Summary.Cell>
                    <Table.Summary.Cell index={10} align="right"><strong>{fmt(totals.uu)}</strong></Table.Summary.Cell>
                    <Table.Summary.Cell index={11} align="right"><strong>{fmt(totals.up)}</strong></Table.Summary.Cell>
                    <Table.Summary.Cell index={12} />
                  </Table.Summary.Row>
                </Table.Summary>
              )
            }} />
        </>
      )
    },
    {
      key: 'pendingReceipt',
      label: <span><CarOutlined /> 待收货</span>,
      children: (
        <>
          <StatCards stats={[
            { title: '待收货合同数', value: pendingReceiptData.length, color: '#C77C1E' },
            { title: '待收货数量(kg)', value: pendingReceiptData.reduce((s, c) => s + (c.pending_qty || 0), 0), color: '#C77C1E' },
            { title: '总金额', value: pendingReceiptData.reduce((s, c) => s + (c.pending_amount || 0), 0), prefix: '¥', color: '#C77C1E' }
          ]} />
          <Table columns={amountColumns('待收货金额', 'pending_amount', 'pending_barrels', 'pending_qty')} dataSource={pendingReceiptData} rowKey="id"
            size="small" loading={loading}
            scroll={{ x: 'max-content' }}
            pagination={{ pageSize: 15, showTotal: (t) => `共 ${t} 条` }}
            summary={() => (
              <Table.Summary fixed>
                <Table.Summary.Row>
                  <Table.Summary.Cell index={0} />
                  <Table.Summary.Cell index={1} />
                  <Table.Summary.Cell index={2} />
                  <Table.Summary.Cell index={3} />
                  <Table.Summary.Cell index={4} align="right"><strong>{fmt(pendingReceiptData.reduce((s, c) => s + (c.pending_barrels || 0), 0))}</strong></Table.Summary.Cell>
                  <Table.Summary.Cell index={5} />
                  <Table.Summary.Cell index={6} align="right"><strong>{fmt(pendingReceiptData.reduce((s, c) => s + (c.pending_qty || 0), 0))}</strong></Table.Summary.Cell>
                  <Table.Summary.Cell index={7} align="right"><strong>{fmt(pendingReceiptData.reduce((s, c) => s + (c.pending_amount || 0), 0))}</strong></Table.Summary.Cell>
                  <Table.Summary.Cell index={8} />
                </Table.Summary.Row>
              </Table.Summary>
            )} />
        </>
      )
    },
    {
      key: 'unreceivedInvoiced',
      label: <span><FileTextOutlined /> 未收货已开票</span>,
      children: (
        <>
          <StatCards stats={[
            { title: '未收货已开票合同数', value: unreceivedInvoicedData.length, color: '#6B5B95' },
            { title: '总金额', value: unreceivedInvoicedData.reduce((s, c) => s + (c.unreceivedInvoiced_amount || 0), 0), prefix: '¥', color: '#6B5B95' },
            { title: '已开票数量(kg)', value: unreceivedInvoicedData.reduce((s, c) => s + (c.unreceivedInvoiced_qty || 0), 0), color: '#3A6EA5' }
          ]} />
          <Table columns={amountColumns('未收货已开票金额', 'unreceivedInvoiced_amount', 'unreceivedInvoiced_barrels', 'unreceivedInvoiced_qty')} dataSource={unreceivedInvoicedData} rowKey="id"
            size="small" loading={loading}
            scroll={{ x: 'max-content' }}
            pagination={{ pageSize: 15, showTotal: (t) => `共 ${t} 条` }}
            summary={() => (
              <Table.Summary fixed>
                <Table.Summary.Row>
                  <Table.Summary.Cell index={0} />
                  <Table.Summary.Cell index={1} />
                  <Table.Summary.Cell index={2} />
                  <Table.Summary.Cell index={3} />
                  <Table.Summary.Cell index={4} align="right"><strong>{fmt(unreceivedInvoicedData.reduce((s, c) => s + (c.unreceivedInvoiced_barrels || 0), 0))}</strong></Table.Summary.Cell>
                  <Table.Summary.Cell index={5} />
                  <Table.Summary.Cell index={6} align="right"><strong>{fmt(unreceivedInvoicedData.reduce((s, c) => s + (c.unreceivedInvoiced_qty || 0), 0))}</strong></Table.Summary.Cell>
                  <Table.Summary.Cell index={7} align="right"><strong>{fmt(unreceivedInvoicedData.reduce((s, c) => s + (c.unreceivedInvoiced_amount || 0), 0))}</strong></Table.Summary.Cell>
                  <Table.Summary.Cell index={8} />
                </Table.Summary.Row>
              </Table.Summary>
            )} />
        </>
      )
    },
    {
      key: 'productStats',
      label: <span><BarChartOutlined /> 产品采购</span>,
      children: (
        <>
          <StatCards stats={[
            { title: '产品种类', value: productStatsData.length, color: '#3A6EA5' },
            { title: '收票总额', value: productStatsData.reduce((s, r) => s + r.invoice_amount, 0), prefix: '¥', color: '#6B5B95' },
            { title: '总桶数', value: productStatsData.reduce((s, r) => s + r.barrels, 0), color: '#2E8B57' },
            { title: '总数量(kg)', value: productStatsData.reduce((s, r) => s + r.quantity, 0), color: '#C77C1E' }
          ]} />
          <Table
            columns={withSorters([
              { title: '序号', dataIndex: 'seq', width: 60 },
              { title: '产品名称', dataIndex: 'product_name', width: 180 },
              { title: '桶数', dataIndex: 'barrels', width: 100, align: 'right' as const, render: (v: number) => v || '-' },
              { title: '数量(kg)', dataIndex: 'quantity', width: 120, align: 'right' as const, render: (v: number) => v?.toFixed(2) },
              { title: '收票金额（元）', dataIndex: 'invoice_amount', width: 140, align: 'right' as const, render: (v: number) => `¥${(v || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}` }
            ])}
            dataSource={productStatsData} rowKey="key" size="small" loading={loading}
            pagination={{ pageSize: 15, showTotal: (t) => `共 ${t} 条` }}
            summary={() => {
              const barrels = productStatsData.reduce((s, r: any) => s + (r.barrels || 0), 0)
              const qty = productStatsData.reduce((s, r: any) => s + (r.quantity || 0), 0)
              const inv = productStatsData.reduce((s, r: any) => s + (r.invoice_amount || 0), 0)
              return (
                <Table.Summary fixed>
                  <Table.Summary.Row>
                    <Table.Summary.Cell index={0}>合计</Table.Summary.Cell>
                    <Table.Summary.Cell index={1} />
                    <Table.Summary.Cell index={2} align="right">{barrels}</Table.Summary.Cell>
                    <Table.Summary.Cell index={3} align="right">{qty.toFixed(2)}</Table.Summary.Cell>
                    <Table.Summary.Cell index={4} align="right">¥{inv.toLocaleString(undefined, { minimumFractionDigits: 2 })}</Table.Summary.Cell>
                  </Table.Summary.Row>
                </Table.Summary>
              )
            }}
          />
        </>
      )
    },
    {
      key: 'supplierStats',
      label: <span><ShopOutlined /> 供应商产品采购统计</span>,
      children: (
        <>
          <StatCards stats={[
            { title: '供应商数', value: new Set(supplierStatsData.map(r => r.supplier_name)).size, color: '#3A6EA5' },
            { title: '收票项目数', value: supplierStatsData.length, color: '#2E8B57' },
            { title: '收票总额', value: supplierStatsData.reduce((s, r) => s + r.invoice_amount, 0), prefix: '¥', color: '#6B5B95' },
            { title: '总桶数', value: supplierStatsData.reduce((s, r) => s + r.barrels, 0), color: '#C77C1E' }
          ]} />
          <Table
            columns={withSorters([
              { title: '序号', dataIndex: 'seq', width: 60 },
              { title: '供应商名称', dataIndex: 'supplier_name', width: 200 },
              { title: '产品项目', dataIndex: 'product_name', width: 180 },
              { title: '桶数', dataIndex: 'barrels', width: 100, align: 'right' as const, render: (v: number) => v || '-' },
              { title: '数量(kg)', dataIndex: 'quantity', width: 120, align: 'right' as const, render: (v: number) => v?.toFixed(2) },
              { title: '收票金额（元）', dataIndex: 'invoice_amount', width: 140, align: 'right' as const, render: (v: number) => `¥${(v || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}` }
            ])}
            dataSource={supplierStatsData} rowKey="key" size="small" loading={loading}
            pagination={{ pageSize: 15, showTotal: (t) => `共 ${t} 条` }}
            summary={() => {
              const barrels = supplierStatsData.reduce((s, r: any) => s + (r.barrels || 0), 0)
              const qty = supplierStatsData.reduce((s, r: any) => s + (r.quantity || 0), 0)
              const inv = supplierStatsData.reduce((s, r: any) => s + (r.invoice_amount || 0), 0)
              return (
                <Table.Summary fixed>
                  <Table.Summary.Row>
                    <Table.Summary.Cell index={0}>合计</Table.Summary.Cell>
                    <Table.Summary.Cell index={1} />
                    <Table.Summary.Cell index={2} />
                    <Table.Summary.Cell index={3} align="right">{barrels}</Table.Summary.Cell>
                    <Table.Summary.Cell index={4} align="right">{qty.toFixed(2)}</Table.Summary.Cell>
                    <Table.Summary.Cell index={5} align="right">¥{inv.toLocaleString(undefined, { minimumFractionDigits: 2 })}</Table.Summary.Cell>
                  </Table.Summary.Row>
                </Table.Summary>
              )
            }}
          />
        </>
      )
    }
  ]

  const tabOrder = [
    'summary', 'paymentStat', 'unreceivedUninvoiced', 'unreceivedInvoiced',
    'pendingReceipt', 'receivedUninvoiced', 'thisMonthInvoiced', 'payable',
    'productStats', 'supplierStats'
  ]

  return (
    <div>
      {FilterBar()}
      <Tabs
        activeKey={activeTab}
        onChange={(k) => { setActiveTab(k); clearSelection() }}
        size="small"
        type="line"
        items={[...allTabItems].sort((a, b) => tabOrder.indexOf(a.key) - tabOrder.indexOf(b.key))}
      />
    </div>
  )
}
