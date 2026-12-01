import { useState, useEffect, useMemo, useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Tabs, Table, Card, Row, Col, Statistic, Space, Input, Select, DatePicker,
  Button, Tag, message, Checkbox, Popover
} from 'antd'
import {
  SearchOutlined, ReloadOutlined, PrinterOutlined, ExportOutlined,
  FileTextOutlined, DollarOutlined, CarOutlined, AuditOutlined, ContainerOutlined, SettingOutlined,
  BarChartOutlined, TeamOutlined
} from '@ant-design/icons'
import { useCompany } from '../App'
import { useRowSelection, BatchDeleteBar } from '../components/RowSelection'
import { withSorters } from '../components/tableSort'
import { Contract, Customer, DeliveryRecord } from '@shared/types'
import dayjs from 'dayjs'

const { RangePicker } = DatePicker

// 合同状态计算
function getContractStatus(r: Contract, hasDelivery: boolean, hasPayment: boolean): { text: string; color: string } {
  if (r.is_completed) return { text: '已完成', color: 'green' }
  if (r.is_overdue) return { text: '逾期', color: 'red' }
  if (!hasDelivery) return { text: '未发货', color: 'orange' }
  if (!r.invoice_date) return { text: '未开票', color: 'blue' }
  if (!hasPayment) return { text: '待收款', color: 'gold' }
  return { text: '进行中', color: 'default' }
}

const fmt = (v: number | undefined | null, digits = 2) =>
  v ? Number(v).toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits }) : '-'

const fmt0 = (v: string | null | undefined) => v || '-'

// 合计数量：保留两位小数并去掉浮点尾差
const fmtNum = (v: number) => Number((v || 0).toFixed(2)).toLocaleString(undefined, { maximumFractionDigits: 2 })

export default function Reports() {
  const { currentCompany } = useCompany()
  const [searchParams] = useSearchParams()
  const initialTab = searchParams.get('tab') || 'summary'
  const [contracts, setContracts] = useState<Contract[]>([])
  const [customers, setCustomers] = useState<Customer[]>([])
  const [allPayments, setAllPayments] = useState<any[]>([])
  const [allDeliveries, setAllDeliveries] = useState<DeliveryRecord[]>([])
  const [allSalesInvoices, setAllSalesInvoices] = useState<any[]>([])
  const [loading, setLoading] = useState(false)
  const [activeTab, setActiveTab] = useState(initialTab)

  const [keyword, setKeyword] = useState('')
  // 时点筛选：为空表示显示全部数据；选某天后按该日期及之前的数据计算状态
  const [asOfDate, setAsOfDate] = useState<dayjs.Dayjs | null>(null)
  const asOf = asOfDate ? asOfDate.format('YYYY-MM-DD') : ''
  // 时间段筛选：用于其余页签，默认为空（全部）
  const [dateRange, setDateRange] = useState<[dayjs.Dayjs, dayjs.Dayjs] | null>(null)
  // 按页签决定用哪种筛选
  const POINT_TABS = ['pendingDelivery', 'undeliveredUninvoiced', 'undeliveredInvoiced', 'deliveredUninvoiced', 'receivable']
  const RANGE_TABS = ['summary', 'thisMonthInvoiced', 'paymentStat', 'productStats', 'customerStats']
  const isPointTab = POINT_TABS.includes(activeTab)
  const effectiveAsOf = isPointTab ? asOf : ''
  const effectiveRange = RANGE_TABS.includes(activeTab) ? dateRange : null
  const [customerId, setCustomerId] = useState<number | undefined>(undefined)

  const load = () => {
    if (!currentCompany) return
    setLoading(true)
    Promise.all([
      window.api.getContracts({ company_id: currentCompany.id }),
      window.api.getCustomers(currentCompany.id),
      window.api.getAllPaymentRecords({ company_id: currentCompany.id }),
      window.api.getAllDeliveryRecords({ company_id: currentCompany.id }),
      window.api.getAllSalesInvoiceRecords({ company_id: currentCompany.id })
    ]).then(([c, cu, p, d, inv]) => {
      setContracts(c)
      setCustomers(cu)
      setAllPayments(p)
      setAllDeliveries(d)
      setAllSalesInvoices(inv)
      setLoading(false)
    })
  }

  useEffect(() => { load() }, [currentCompany])

  const { selectedRowKeys, toggleRow, clearSelection, isSelected } = useRowSelection()

  const handleBatchDeleteContracts = async () => {
    let success = 0, failed = 0
    for (const key of selectedRowKeys) {
      const res = await window.api.deleteContract(Number(key))
      if (res.success) success++
      else failed++
    }
    message.success(`批量删除完成：成功 ${success} 条${failed > 0 ? `，失败 ${failed} 条` : ''}`)
    clearSelection()
    load()
  }

  const handleBatchDeletePayments = async () => {
    for (const key of selectedRowKeys) {
      await window.api.deletePaymentRecord(Number(key))
    }
    clearSelection()
    load()
  }

  // URL参数变化时切换Tab
  useEffect(() => {
    const tab = searchParams.get('tab')
    if (tab && tab !== activeTab) {
      setActiveTab(tab)
    }
  }, [searchParams])

  // 通用筛选
  const baseFiltered = useMemo(() => {
    return contracts.filter(c => {
      if (customerId && c.customer_id !== customerId) return false
      // 时点筛选：该日期之后才签订的合同不应出现在当时的状态里
      if (effectiveAsOf && c.contract_date && c.contract_date > effectiveAsOf) return false
      if (effectiveRange) {
        const cd = c.contract_date || ''
        if (cd && (cd < effectiveRange[0].format('YYYY-MM-DD') || cd > effectiveRange[1].format('YYYY-MM-DD'))) return false
      }
      if (keyword) {
        const k = keyword.toLowerCase()
        return (c.contract_no || '').toLowerCase().includes(k) ||
          (c.customer_name || '').toLowerCase().includes(k) ||
          (c.product_name || '').toLowerCase().includes(k) ||
          (c.invoice_number || '').toLowerCase().includes(k)
      }
      return true
    })
  }, [contracts, keyword, effectiveRange, effectiveAsOf, customerId])

  // 时点判断：未选日期时全部计入；选了日期只计入该日及之前的记录
  const asOfOk = (date?: string | null) => !effectiveAsOf || (!!date && date <= effectiveAsOf)

  const deliveredContractIds = useMemo(() => new Set(allDeliveries.filter(d => (d.status === 'shipped' || d.status === 'arrived') && asOfOk(d.actual_delivery_date || d.delivery_date)).map(d => d.contract_id)), [allDeliveries, effectiveAsOf])
  const paidContractIds = useMemo(() => new Set(allPayments.filter(p => p.status === 'received' && asOfOk(p.payment_date)).map(p => p.contract_id)), [allPayments, effectiveAsOf])
  const invoicedContractIds = useMemo(() => new Set(allSalesInvoices.filter(i => asOfOk(i.invoice_date)).map(i => i.contract_id)), [allSalesInvoices, effectiveAsOf])

  const deliveryTotalByContract = useMemo(() => {
    const map: Record<number, number> = {}
    allDeliveries.filter(d => (d.status === 'shipped' || d.status === 'arrived') && asOfOk(d.actual_delivery_date || d.delivery_date))
      .forEach(d => { map[d.contract_id] = (map[d.contract_id] || 0) + (d.quantity || 0) })
    return map
  }, [allDeliveries, effectiveAsOf])

  const paymentTotalByContract = useMemo(() => {
    const map: Record<number, number> = {}
    allPayments.forEach(p => {
      if (p.status === 'received' && asOfOk(p.payment_date)) map[p.contract_id] = (map[p.contract_id] || 0) + (p.amount || 0)
    })
    return map
  }, [allPayments, effectiveAsOf])

  // 销售发票按合同累计
  const invoiceTotalByContract = useMemo(() => {
    const map: Record<number, { amount: number; barrels: number; quantity: number }> = {}
    allSalesInvoices.filter(inv => asOfOk(inv.invoice_date)).forEach(inv => {
      if (!map[inv.contract_id]) map[inv.contract_id] = { amount: 0, barrels: 0, quantity: 0 }
      map[inv.contract_id].amount += inv.invoice_amount || 0
      map[inv.contract_id].barrels += inv.invoice_barrels || 0
      map[inv.contract_id].quantity += inv.invoice_quantity || 0
    })
    return map
  }, [allSalesInvoices, effectiveAsOf])

  // 计算合同的四类金额拆分（按已发货数量比例）
  // 前四列均为应收款（扣除已收款后的余额），按抵扣顺序依次扣减
  // 抵扣顺序：已发货已开票 → 未发货已开票 → 已发货未开票 → 未发货未开票
  // undeliveredPaid 为已收款中对应未发货部分的金额（预收款）
  const getReceivableBreakdown = useCallback((r: any) => {
    const deliveredQty = r._deliveredQty ?? (deliveryTotalByContract[r.id] || 0)
    const contractQty = r.quantity || 0
    const contractAmt = r.contract_amount || 0
    const unitPrice = contractQty > 0 ? contractAmt / contractQty : 0
    const deliveredAmount = deliveredQty * unitPrice
    const undeliveredAmount = contractAmt - deliveredAmount
    const invoicedAmt = r._invoicedAmt ?? (invoiceTotalByContract[r.id]?.amount || 0)
    const paid = r._paid ?? (paymentTotalByContract[r.id] || 0)

    // 各分类总金额
    const deliveredInvoicedTotal = Math.min(deliveredAmount, invoicedAmt)
    const undeliveredInvoicedTotal = Math.max(0, invoicedAmt - deliveredAmount)
    const deliveredUninvoicedTotal = Math.max(0, deliveredAmount - invoicedAmt)
    const undeliveredUninvoicedTotal = Math.max(0, undeliveredAmount - undeliveredInvoicedTotal)

    // 按顺序抵扣已收款，计算各分类的应收款余额
    let remaining = paid

    const paidAgainstDI = Math.min(remaining, deliveredInvoicedTotal)
    remaining -= paidAgainstDI
    const deliveredInvoiced = deliveredInvoicedTotal - paidAgainstDI

    const paidAgainstUI = Math.min(remaining, undeliveredInvoicedTotal)
    remaining -= paidAgainstUI
    const undeliveredInvoiced = undeliveredInvoicedTotal - paidAgainstUI

    const paidAgainstDU = Math.min(remaining, deliveredUninvoicedTotal)
    remaining -= paidAgainstDU
    const deliveredUninvoiced = deliveredUninvoicedTotal - paidAgainstDU

    const paidAgainstUU = Math.min(remaining, undeliveredUninvoicedTotal)
    remaining -= paidAgainstUU
    const undeliveredUninvoiced = undeliveredUninvoicedTotal - paidAgainstUU

    // 未发货已收款 = 已收款中抵扣未发货部分的金额
    const undeliveredPaid = paidAgainstUI + paidAgainstUU

    return { deliveredInvoiced, deliveredUninvoiced, undeliveredInvoiced, undeliveredUninvoiced, undeliveredPaid }
  }, [deliveryTotalByContract, invoiceTotalByContract, paymentTotalByContract])

  // 合同编号映射（给收款统计用）
  const contractMap = useMemo(() => {
    const m: Record<number, Contract> = {}
    contracts.forEach(c => { m[c.id] = c })
    return m
  }, [contracts])

  // 报表按产品明细展开后，一个合同可能占多行；计数时按合同去重
  const countContracts = (rows: any[]) => new Set(rows.map(r => r.id)).size

  // 一张发票对应整张合同；多产品合同按各明细金额占比拆到各产品，单产品合同原样返回
  const splitInvoiceByItems = (inv: any, c?: Contract) => {
    const items = c?.items || []
    if (items.length <= 1) {
      return [{ name: c?.product_name || '未命名', amount: inv.invoice_amount || 0, quantity: inv.invoice_quantity || 0, barrels: inv.invoice_barrels || 0 }]
    }
    const total = items.reduce((s, it) => s + (it.product_amount || 0), 0)
    return items.map(it => {
      const ratio = total > 0 ? (it.product_amount || 0) / total : 1 / items.length
      return {
        name: it.product_name || c?.product_name || '未命名',
        amount: (inv.invoice_amount || 0) * ratio,
        quantity: (inv.invoice_quantity || 0) * ratio,
        barrels: (inv.invoice_barrels || 0) * ratio
      }
    })
  }

  // 合同按产品明细展开（一个产品一行），已发货/开票/收款按行占比分摊
  const contractRows = useMemo(() => {
    return baseFiltered.flatMap((c: Contract) => {
      const items = (c.items && c.items.length > 0) ? c.items : null
      const delivered = deliveryTotalByContract[c.id] || 0
      const invQty = invoiceTotalByContract[c.id]?.quantity || 0
      const invAmt = invoiceTotalByContract[c.id]?.amount || 0
      const invBarrels = invoiceTotalByContract[c.id]?.barrels || 0
      const paid = paymentTotalByContract[c.id] || 0
      if (!items) {
        return [{
          ...c, rowKey: String(c.id),
          _deliveredQty: delivered, _invoicedQty: invQty, _invoicedAmt: invAmt,
          _invoicedBarrels: invBarrels, _paid: paid
        } as any]
      }
      const itemAmountSum = items.reduce((s, it) => s + (it.product_amount || 0), 0)
      const feeTotal = (c.contract_amount || 0) - itemAmountSum
      return items.map((it, idx) => {
        const rowQty = it.quantity || 0
        const rowBarrels = it.barrels || 0
        const rowAmt = (it.product_amount || 0) + (idx === 0 ? feeTotal : 0)
        const rq = (c.quantity || 0) > 0 ? rowQty / c.quantity : 0
        const rb = (c.barrels || 0) > 0 ? rowBarrels / c.barrels : 0
        const ra = (c.contract_amount || 0) > 0 ? rowAmt / c.contract_amount : 0
        return {
          ...c,
          rowKey: `${c.id}-${it.id ?? idx}`,
          product_name: it.product_name || c.product_name,
          supply_unit: it.supply_unit || c.supply_unit,
          barrels: rowBarrels,
          net_weight_per_barrel: it.net_weight_per_barrel || 0,
          quantity: rowQty,
          unit_price_per_kg: it.unit_price_per_kg || 0,
          unit_price_per_barrel: it.unit_price_per_barrel || 0,
          product_amount: it.product_amount || 0,
          contract_amount: rowAmt,
          // 合同级费用挂到第一行，避免展开后合计重复
          freight: idx === 0 ? (c.freight || 0) : 0,
          packaging_fee: idx === 0 ? (c.packaging_fee || 0) : 0,
          discount: idx === 0 ? (c.discount || 0) : 0,
          other_fee: idx === 0 ? (c.other_fee || 0) : 0,
          agreed_acceptance_amount: idx === 0 ? (c.agreed_acceptance_amount || 0) : 0,
          _deliveredQty: delivered * rq,
          _invoicedQty: invQty * rq,
          _invoicedAmt: invAmt * ra,
          _invoicedBarrels: invBarrels * rb,
          _paid: paid * ra
        } as any
      })
    })
  }, [baseFiltered, deliveryTotalByContract, invoiceTotalByContract, paymentTotalByContract])

  // ========== Tab 1: 合同总表 ==========
  const summaryData = contractRows
  const summaryStats = {
    total: new Set(summaryData.map((c: any) => c.id)).size,
    amount: summaryData.reduce((s, c: any) => s + (c.contract_amount || 0), 0),
    paid: summaryData.reduce((s, c: any) => s + (c._paid || 0), 0),
    delivered: countContracts(summaryData.filter((c: any) => (c._deliveredQty || 0) > 0))
  }

  const summaryColumns = withSorters([
    { key: 'idx', title: '序号', width: 50, render: (_: any, __: any, i: number) => i + 1 },
    { key: 'contract_no', title: '合同编号', dataIndex: 'contract_no', width: 120 },
    { key: 'contract_date', title: '签订日期', dataIndex: 'contract_date', width: 100 },
    { key: 'customer_name', title: '单位名称', dataIndex: 'customer_name', width: 160 },
    { key: 'product_name', title: '品名', dataIndex: 'product_name', width: 120 },
    { key: 'barrels', title: '桶数', dataIndex: 'barrels', width: 70, align: 'right' as const },
    { key: 'net_weight_per_barrel', title: '净重/桶', dataIndex: 'net_weight_per_barrel', width: 90, align: 'right' as const },
    { key: 'quantity', title: '数量(kg)', dataIndex: 'quantity', width: 90, align: 'right' as const, render: (v: number) => v?.toFixed(2) },
    { key: 'unit_price_per_barrel', title: '桶单价', dataIndex: 'unit_price_per_barrel', width: 90, align: 'right' as const, render: (v: number) => fmt(v) },
    { key: 'unit_price_per_kg', title: '公斤单价', dataIndex: 'unit_price_per_kg', width: 100, align: 'right' as const, render: (v: number) => v ? v.toLocaleString(undefined, { minimumFractionDigits: 4 }) : '-' },
    { key: 'product_amount', title: '产品金额（元）', dataIndex: 'product_amount', width: 110, align: 'right' as const, render: (v: number) => fmt(v) },
    { key: 'freight', title: '运费（元）', dataIndex: 'freight', width: 80, align: 'right' as const, render: (v: number) => fmt(v) },
    { key: 'packaging_fee', title: '包装费（元）', dataIndex: 'packaging_fee', width: 80, align: 'right' as const, render: (v: number) => fmt(v) },
    { key: 'discount', title: '折扣（元）', dataIndex: 'discount', width: 80, align: 'right' as const, render: (v: number) => fmt(v) },
    { key: 'other_fee', title: '其他费', dataIndex: 'other_fee', width: 80, align: 'right' as const, render: (v: number) => fmt(v) },
    { key: 'contract_amount', title: '合同款（元）', dataIndex: 'contract_amount', width: 120, align: 'right' as const, render: (v: number) => fmt(v) },
    { key: 'paid', title: '已收款（元）', width: 110, align: 'right' as const, sortValue: (r: any) => r._paid || 0, render: (_: any, r: any) => fmt(r._paid || 0) },
    { key: 'unpaid', title: '未收款（元）', width: 110, align: 'right' as const, sortValue: (r: any) => Math.max(0, (r.contract_amount || 0) - (r._paid || 0)), render: (_: any, r: any) => {
      const v = (r.contract_amount || 0) - (r._paid || 0)
      return v > 0 ? <span style={{ color: '#C77C1E' }}>{fmt(v)}</span> : '-'
    } },
    { key: 'delivered_qty', title: '已送(kg)', width: 100, align: 'right' as const, sortValue: (r: any) => r._deliveredQty || 0, render: (_: any, r: any) => fmt(r._deliveredQty || 0) },
    { key: 'undelivered_qty', title: '未送(kg)', width: 100, align: 'right' as const, sortValue: (r: any) => Math.max(0, (r.quantity || 0) - (r._deliveredQty || 0)), render: (_: any, r: any) => {
      const v = (r.quantity || 0) - (r._deliveredQty || 0)
      return v > 0 ? fmt(v) : '-'
    } },
    { key: 'requested_delivery_date', title: '要求发货', dataIndex: 'requested_delivery_date', width: 100, render: fmt0 },
    { key: 'actual_delivery_date', title: '实际发货', dataIndex: 'actual_delivery_date', width: 100, render: fmt0 },
    { key: 'arrival_date', title: '到货日期', dataIndex: 'arrival_date', width: 100, render: fmt0 },
    { key: 'invoice_date', title: '开票日期', dataIndex: 'invoice_date', width: 100, render: fmt0 },
    { key: 'invoice_number', title: '数电票号', dataIndex: 'invoice_number', width: 160, render: fmt0 },
    { key: 'invoice_amount', title: '开票金额（元）', width: 110, align: 'right' as const, sortValue: (r: any) => r._invoicedAmt || 0, render: (_: any, r: any) => fmt(r._invoicedAmt || 0) },
    { key: 'payment_due_date', title: '应收款日期', dataIndex: 'payment_due_date', width: 100, render: fmt0 },
    { key: 'payment_received_date', title: '到款日期', dataIndex: 'payment_received_date', width: 100, render: fmt0 },
    { key: 'agreed_acceptance_amount', title: '约定承兑（元）', dataIndex: 'agreed_acceptance_amount', width: 110, align: 'right' as const, render: (v: number) => fmt(v) },
    { key: 'discount_after', title: '折现后待收（元）', width: 110, align: 'right' as const, sortValue: (r: Contract) => (r.agreed_acceptance_amount || 0) * (1 - (r.discount_rate ?? 0.01)), render: (_: any, r: Contract) => {
      const v = r.agreed_acceptance_amount || 0
      const rate = r.discount_rate ?? 0.01
      return v > 0 ? <span style={{ color: '#C77C1E' }}>{(v * (1 - rate)).toFixed(2)}</span> : '-'
    } },
    { key: 'status', title: '状态', width: 90, sortValue: (r: Contract) => getContractStatus(r, deliveredContractIds.has(r.id), paidContractIds.has(r.id)).text, render: (_: any, r: Contract) => {
      const s = getContractStatus(r, deliveredContractIds.has(r.id), paidContractIds.has(r.id))
      return <Tag color={s.color}>{s.text}</Tag>
    } },
    { key: 'notes', title: '备注', dataIndex: 'notes', width: 150, ellipsis: true, render: fmt0 }
  ])

  // 合同总表列显示/隐藏控制
  const [summaryHiddenCols, setSummaryHiddenCols] = useState<Set<string>>(new Set(['unit_price_per_barrel', 'unit_price_per_kg', 'product_amount', 'freight', 'packaging_fee', 'discount', 'other_fee', 'agreed_acceptance_amount', 'discount_after']))
  const summaryColGroups: { group: string; items: { key: string; label: string }[] }[] = [
    { group: '基础信息', items: [
      { key: 'contract_no', label: '合同编号' }, { key: 'contract_date', label: '签订日期' },
      { key: 'customer_name', label: '单位名称' }, { key: 'product_name', label: '品名' },
    ]},
    { group: '规格与单价', items: [
      { key: 'barrels', label: '桶数' }, { key: 'net_weight_per_barrel', label: '净重/桶' },
      { key: 'quantity', label: '数量(kg)' }, { key: 'unit_price_per_barrel', label: '桶单价' },
      { key: 'unit_price_per_kg', label: '公斤单价' }, { key: 'product_amount', label: '产品金额' },
    ]},
    { group: '费用明细', items: [
      { key: 'freight', label: '运费' }, { key: 'packaging_fee', label: '包装费' },
      { key: 'discount', label: '折扣' }, { key: 'other_fee', label: '其他费' },
      { key: 'contract_amount', label: '合同款' },
    ]},
    { group: '收发统计', items: [
      { key: 'paid', label: '已收款' }, { key: 'unpaid', label: '未收款' },
      { key: 'delivered_qty', label: '已送(kg)' }, { key: 'undelivered_qty', label: '未送(kg)' },
    ]},
    { group: '发货信息', items: [
      { key: 'requested_delivery_date', label: '要求发货' }, { key: 'actual_delivery_date', label: '实际发货' },
      { key: 'arrival_date', label: '到货日期' },
    ]},
    { group: '开票信息', items: [
      { key: 'invoice_date', label: '开票日期' }, { key: 'invoice_number', label: '数电票号' },
      { key: 'invoice_amount', label: '开票金额' }, { key: 'payment_due_date', label: '应收款日期' },
    ]},
    { group: '收款信息', items: [
      { key: 'payment_received_date', label: '到款日期' }, { key: 'agreed_acceptance_amount', label: '约定承兑' },
      { key: 'discount_after', label: '折现后待收' },
    ]},
    { group: '其他', items: [{ key: 'notes', label: '备注' }] }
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
        <a onClick={() => setSummaryHiddenCols(new Set(['unit_price_per_barrel', 'unit_price_per_kg', 'product_amount', 'freight', 'packaging_fee', 'discount', 'other_fee', 'agreed_acceptance_amount', 'discount_after']))}>默认</a>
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

  // ========== Tab 2: 收款统计 ==========
  const paymentStatData = useMemo(() => {
    let list = allPayments.filter(p => p.status === 'received').map(p => {
      const c = contractMap[p.contract_id]
      return { ...p, contract: c }
    })
    if (effectiveRange) {
      list = list.filter(p => {
        const d = p.payment_date || ''
        return d >= effectiveRange[0].format('YYYY-MM-DD') && d <= effectiveRange[1].format('YYYY-MM-DD')
      })
    }
    if (keyword) {
      const k = keyword.toLowerCase()
      list = list.filter(p =>
        (p.contract_no || '').toLowerCase().includes(k) ||
        (p.contract?.customer_name || '').toLowerCase().includes(k) ||
        (p.contract?.product_name || '').toLowerCase().includes(k)
      )
    }
    if (customerId) {
      list = list.filter(p => p.contract?.customer_id === customerId)
    }
    return list
  }, [allPayments, keyword, effectiveRange, customerId, contractMap])

  const paymentStatColumns = withSorters([
    { title: '序号', width: 50, render: (_: any, __: any, i: number) => i + 1 },
    { title: '签订日期', width: 100, sortValue: (r: any) => r.contract?.contract_date || '', render: (_: any, r: any) => fmt0(r.contract?.contract_date) },
    { title: '单位名称', width: 160, sortValue: (r: any) => r.contract?.customer_name || '', render: (_: any, r: any) => fmt0(r.contract?.customer_name) },
    { title: '品名', width: 120, sortValue: (r: any) => r.contract?.product_name || '', render: (_: any, r: any) => fmt0(r.contract?.product_name) },
    { title: '桶数', width: 70, align: 'right' as const, sortValue: (r: any) => r.contract?.barrels || 0, render: (_: any, r: any) => r.contract?.barrels ?? '-' },
    { title: '净重/桶', width: 90, align: 'right' as const, sortValue: (r: any) => r.contract?.net_weight_per_barrel || 0, render: (_: any, r: any) => r.contract?.net_weight_per_barrel ?? '-' },
    { title: '数量(kg)', width: 90, align: 'right' as const, sortValue: (r: any) => r.contract?.quantity || 0, render: (_: any, r: any) => r.contract?.quantity?.toFixed(2) ?? '-' },
    { title: '已收款(电汇)（元）', width: 120, align: 'right' as const, sortValue: (r: any) => (r.payment_method === '电汇' ? r.amount || 0 : 0), render: (_: any, r: any) =>
      r.payment_method === '电汇' ? fmt(r.amount) : '-' },
    { title: '已收款(承兑)（元）', width: 120, align: 'right' as const, sortValue: (r: any) => (r.payment_method === '承兑' ? r.amount || 0 : 0), render: (_: any, r: any) =>
      r.payment_method === '承兑' ? fmt(r.amount) : '-' },
    { title: '收款时间', dataIndex: 'payment_date', width: 100, render: fmt0 },
    { title: '备注', dataIndex: 'note', width: 200, ellipsis: true, render: fmt0 }
  ])

  // 按发货登记、开票记录拆分合同剩余量
  // 待发货 = 合同 - 已发货；未送已开 = 已开票 - 已发货；未送未开 = 待发货 - 未送已开
  const getUndeliveredSplit = useCallback((c: any) => {
    const round2 = (v: number) => Math.round(v * 100) / 100
    const contractQty = c.quantity || 0
    const contractAmt = c.contract_amount || 0
    const contractBarrels = c.barrels || 0
    // 展开口的产品行用分摊值；未展开的合同直接用合同汇总值
    const deliveredQty = c._deliveredQty ?? (deliveryTotalByContract[c.id] || 0)
    const invoicedQtyRaw = c._invoicedQty ?? (invoiceTotalByContract[c.id]?.quantity || 0)
    const invoicedAmt = round2(c._invoicedAmt ?? (invoiceTotalByContract[c.id]?.amount || 0))
    const unitPrice = contractQty > 0 ? contractAmt / contractQty : 0
    // 历史迁移的发票记录数量取的是合同全量，与开票金额不符；数量按金额反推，保证量额一致
    const invoicedQty = unitPrice > 0 && invoicedAmt > 0 ? invoicedAmt / unitPrice : invoicedQtyRaw
    const invoicedBarrels = contractQty > 0 ? contractBarrels * invoicedQty / contractQty : 0
    const deliveredAmount = deliveredQty * unitPrice
    const deliveredBarrels = contractQty > 0 ? contractBarrels * deliveredQty / contractQty : 0

    const undeliveredInvoicedQty = Math.max(0, invoicedQty - deliveredQty)
    const undeliveredInvoicedAmount = round2(Math.max(0, invoicedAmt - deliveredAmount))
    const undeliveredInvoicedBarrels = round2(Math.max(0, invoicedBarrels - deliveredBarrels))

    const pendingQty = Math.max(0, contractQty - deliveredQty)
    const pendingAmount = round2(Math.max(0, contractAmt - deliveredAmount))
    const pendingBarrels = round2(Math.max(0, contractBarrels - deliveredBarrels))

    const undeliveredUninvoicedQty = Math.max(0, pendingQty - undeliveredInvoicedQty)
    const undeliveredUninvoicedAmount = round2(Math.max(0, pendingAmount - undeliveredInvoicedAmount))
    const undeliveredUninvoicedBarrels = round2(Math.max(0, pendingBarrels - undeliveredInvoicedBarrels))

    return {
      undeliveredUninvoicedQty, undeliveredUninvoicedAmount, undeliveredUninvoicedBarrels,
      undeliveredInvoicedQty, undeliveredInvoicedAmount, undeliveredInvoicedBarrels,
      pendingQty, pendingAmount, pendingBarrels
    }
  }, [deliveryTotalByContract, invoiceTotalByContract])

  // ========== Tab 3: 未送未开票（既未发货也未开票）==========
  const undeliveredUninvoicedData = useMemo(() => {
    return contractRows.map((c: any) => {
      const s = getUndeliveredSplit(c)
      return {
        ...c,
        undelivered_qty: s.undeliveredUninvoicedQty,
        undelivered_amount: s.undeliveredUninvoicedAmount,
        undelivered_barrels: s.undeliveredUninvoicedBarrels
      }
    }).filter(r => r.undelivered_qty > 0.1 || r.undelivered_amount > 1)
  }, [contractRows, getUndeliveredSplit])

  // ========== Tab 4: 未送货已开票（已开票但还没发货）==========
  const undeliveredInvoicedData = useMemo(() => {
    return contractRows.map((c: any) => {
      const s = getUndeliveredSplit(c)
      return {
        ...c,
        undelivered_invoiced_qty: s.undeliveredInvoicedQty,
        undelivered_invoiced_amount: s.undeliveredInvoicedAmount,
        undelivered_invoiced_barrels: s.undeliveredInvoicedBarrels
      }
    }).filter(r => r.undelivered_invoiced_qty > 0.1 || r.undelivered_invoiced_amount > 1)
  }, [contractRows, getUndeliveredSplit])

  // ========== Tab 5: 待发货（按发货登记：合同数量 - 已发货数量）==========
  const pendingDeliveryData = useMemo(() => {
    return contractRows.map((c: any) => {
      const s = getUndeliveredSplit(c)
      return {
        ...c,
        pending_qty: s.pendingQty,
        pending_amount: s.pendingAmount,
        pending_barrels: s.pendingBarrels
      }
    }).filter(r => r.pending_qty > 0.1 || r.pending_amount > 1)
  }, [contractRows, getUndeliveredSplit])

  // ========== Tab 4: 已送未开票（已送货但未开票部分；数量、桶数、金额都只算未开票那部分）==========
  const deliveredUninvoicedData = useMemo(() => {
    return contractRows.map((c: any) => {
      const deliveredQty = c._deliveredQty ?? (deliveryTotalByContract[c.id] || 0)
      const contractQty = c.quantity || 0
      const unitPrice = contractQty > 0 ? (c.contract_amount || 0) / contractQty : 0
      const invoicedAmt = c._invoicedAmt ?? (invoiceTotalByContract[c.id]?.amount || 0)
      // 开票数量按金额反推，与其他页签口径一致
      const invoicedQty = unitPrice > 0 ? invoicedAmt / unitPrice : 0
      const qty = Math.max(0, deliveredQty - invoicedQty)
      const amount = Math.round(Math.max(0, deliveredQty * unitPrice - invoicedAmt) * 100) / 100
      const barrels = contractQty > 0 ? Math.round((c.barrels || 0) * qty / contractQty * 100) / 100 : 0
      return { ...c, uninvoiced_amount: amount, delivered_barrels: barrels, delivered_qty: qty }
    }).filter((r: any) => r.delivered_qty > 0.1 || r.uninvoiced_amount > 1)
  }, [contractRows, deliveryTotalByContract, invoiceTotalByContract])

  // ========== Tab 5: 已开票（逐张发票显示，基于sales_invoice_records，按时间段筛选）==========
  const thisMonthInvoicedData = useMemo(() => {
    return allSalesInvoices.filter(inv => {
      if (!inv.invoice_date) return false
      const c = contractMap[inv.contract_id]
      if (!c) return false
      if (keyword) {
        const k = keyword.toLowerCase()
        if (!((c.contract_no || '').toLowerCase().includes(k) ||
          (c.customer_name || '').toLowerCase().includes(k) ||
          (c.product_name || '').toLowerCase().includes(k) ||
          (inv.invoice_number || '').toLowerCase().includes(k))) return false
      }
      if (customerId && c.customer_id !== customerId) return false
      if (effectiveRange) {
        const d = inv.invoice_date || ''
        if (d && (d < effectiveRange[0].format('YYYY-MM-DD') || d > effectiveRange[1].format('YYYY-MM-DD'))) return false
      }
      return true
    }).map(inv => {
      const c = contractMap[inv.contract_id]
      return {
        ...inv,
        id: inv.id,
        contract_id: inv.contract_id,
        contract_no: c?.contract_no || '',
        customer_name: c?.customer_name || '',
        product_name: c?.product_name || '',
        contract_date: c?.contract_date || '',
        barrels: inv.invoice_barrels || 0,
        net_weight_per_barrel: inv.invoice_net_weight_per_barrel || 0,
        quantity: inv.invoice_quantity || 0,
        contract_amount: c?.contract_amount || 0,
        notes: inv.note || ''
      }
    })
  }, [allSalesInvoices, contractMap, keyword, effectiveRange, customerId])

  // 通用基础列（不含合同编号，按用户Excel习惯）
  const baseCols = withSorters([
    { title: '序号', width: 50, render: (_: any, __: any, i: number) => i + 1 },
    { title: '签订日期', dataIndex: 'contract_date', width: 100 },
    { title: '单位名称', dataIndex: 'customer_name', width: 160 },
    { title: '品名', dataIndex: 'product_name', width: 120 },
    { title: '桶数', dataIndex: 'barrels', width: 70, align: 'right' as const },
    { title: '净重/桶', dataIndex: 'net_weight_per_barrel', width: 90, align: 'right' as const },
    { title: '数量(kg)', dataIndex: 'quantity', width: 90, align: 'right' as const, render: (v: number) => v?.toFixed(2) }
  ])

  // ========== Tab 7: 应收账款明细 ==========
  const receivableData = useMemo(() => {
    return contractRows.filter((c: any) => {
      const paid = c._paid ?? (paymentTotalByContract[c.id] || 0)
      return (c.contract_amount || 0) - paid > 1
    })
  }, [contractRows, paymentTotalByContract])

  // ========== Tab 8: 按产品统计（基于开票记录逐张聚合）==========
  const productStatsData = useMemo(() => {
    const filteredInvoices = allSalesInvoices.filter(inv => {
      const c = contractMap[inv.contract_id]
      if (!c) return false
      if (keyword) {
        const k = keyword.toLowerCase()
        if (!((c.product_name || '').toLowerCase().includes(k) ||
          (inv.invoice_number || '').toLowerCase().includes(k))) return false
      }
      if (customerId && c.customer_id !== customerId) return false
      if (effectiveRange) {
        const d = inv.invoice_date || ''
        if (d && (d < effectiveRange[0].format('YYYY-MM-DD') || d > effectiveRange[1].format('YYYY-MM-DD'))) return false
      }
      return true
    })
    const map: Record<string, { barrels: number; quantity: number; invoiceAmount: number; count: number }> = {}
    filteredInvoices.forEach(inv => {
      const c = contractMap[inv.contract_id]
      splitInvoiceByItems(inv, c).forEach(part => {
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
  }, [allSalesInvoices, contractMap, keyword, effectiveRange, customerId])

  // ========== Tab 9: 按客户产品统计（基于开票记录逐张聚合）==========
  const customerStatsData = useMemo(() => {
    const filteredInvoices = allSalesInvoices.filter(inv => {
      const c = contractMap[inv.contract_id]
      if (!c) return false
      if (keyword) {
        const k = keyword.toLowerCase()
        if (!((c.customer_name || '').toLowerCase().includes(k) ||
          (c.product_name || '').toLowerCase().includes(k) ||
          (inv.invoice_number || '').toLowerCase().includes(k))) return false
      }
      if (customerId && c.customer_id !== customerId) return false
      if (effectiveRange) {
        const d = inv.invoice_date || ''
        if (d && (d < effectiveRange[0].format('YYYY-MM-DD') || d > effectiveRange[1].format('YYYY-MM-DD'))) return false
      }
      return true
    })
    const map: Record<string, Record<string, { barrels: number; quantity: number; invoiceAmount: number; count: number }>> = {}
    filteredInvoices.forEach(inv => {
      const c = contractMap[inv.contract_id]
      const cust = c?.customer_name || '未命名'
      if (!map[cust]) map[cust] = {}
      splitInvoiceByItems(inv, c).forEach(part => {
        if (!map[cust][part.name]) map[cust][part.name] = { barrels: 0, quantity: 0, invoiceAmount: 0, count: 0 }
        map[cust][part.name].barrels += part.barrels
        map[cust][part.name].quantity += part.quantity
        map[cust][part.name].invoiceAmount += part.amount
        map[cust][part.name].count++
      })
    })
    const rows: any[] = []
    let idx = 1
    Object.entries(map).forEach(([cust, prods]) => {
      Object.entries(prods).forEach(([prod, v]) => {
        rows.push({
          key: idx, seq: idx++, customer_name: cust, product_name: prod,
          invoice_count: v.count,
          barrels: v.barrels,
          quantity: v.quantity,
          invoice_amount: v.invoiceAmount
        })
      })
    })
    return rows
  }, [allSalesInvoices, contractMap, keyword, effectiveRange, customerId])

  const receivableColumns = withSorters([
    ...baseCols,
    { title: '已发货已开票（元）', width: 120, align: 'right' as const, sortValue: (r: Contract) => getReceivableBreakdown(r).deliveredInvoiced, render: (_: any, r: Contract) => {
      const v = getReceivableBreakdown(r).deliveredInvoiced
      return v > 0.01 ? fmt(v) : '-'
    } },
    { title: '已发货未开票（元）', width: 120, align: 'right' as const, sortValue: (r: Contract) => getReceivableBreakdown(r).deliveredUninvoiced, render: (_: any, r: Contract) => {
      const v = getReceivableBreakdown(r).deliveredUninvoiced
      return v > 0.01 ? fmt(v) : '-'
    } },
    { title: '未发货已开票（元）', width: 120, align: 'right' as const, sortValue: (r: Contract) => getReceivableBreakdown(r).undeliveredInvoiced, render: (_: any, r: Contract) => {
      const v = getReceivableBreakdown(r).undeliveredInvoiced
      return v > 0.01 ? fmt(v) : '-'
    } },
    { title: '未发货未开票（元）', width: 120, align: 'right' as const, sortValue: (r: Contract) => getReceivableBreakdown(r).undeliveredUninvoiced, render: (_: any, r: Contract) => {
      const v = getReceivableBreakdown(r).undeliveredUninvoiced
      return v > 0.01 ? fmt(v) : '-'
    } },
    { title: '未发货已收款（元）', width: 120, align: 'right' as const, sortValue: (r: Contract) => getReceivableBreakdown(r).undeliveredPaid, render: (_: any, r: Contract) => {
      const v = getReceivableBreakdown(r).undeliveredPaid
      return v > 0.01 ? fmt(v) : '-'
    } },
    { title: '应收款到期日', dataIndex: 'payment_due_date', width: 110, render: fmt0 }
  ])

  // ========== 打印 ==========
  const tabTitleMap: Record<string, string> = {
    summary: '合同总表',
    paymentStat: '收款统计',
    undeliveredUninvoiced: '未送未开票',
    undeliveredInvoiced: '未送货已开票',
    pendingDelivery: '待发货',
    deliveredUninvoiced: '已送未开票',
    thisMonthInvoiced: '已开票',
    receivable: '应收账款明细',
    productStats: '产品销售统计',
    customerStats: '客户产品销售统计'
  }

  const amountFieldMap: Record<string, string> = {
    undeliveredUninvoiced: 'undelivered_amount',
    deliveredUninvoiced: 'uninvoiced_amount',
    undeliveredInvoiced: 'undelivered_invoiced_amount',
    pendingDelivery: 'pending_amount'
  }
  // 导出/打印用页面上显示的桶数、数量字段，而不是合同全量
  const qtyFieldMap: Record<string, [string, string]> = {
    undeliveredUninvoiced: ['undelivered_barrels', 'undelivered_qty'],
    deliveredUninvoiced: ['delivered_barrels', 'delivered_qty'],
    undeliveredInvoiced: ['undelivered_invoiced_barrels', 'undelivered_invoiced_qty'],
    pendingDelivery: ['pending_barrels', 'pending_qty']
  }
  const esc = (v: any) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

  const getCurrentData = (): any[] => {
    const map: Record<string, any[]> = {
      summary: summaryData,
      paymentStat: paymentStatData,
      undeliveredUninvoiced: undeliveredUninvoicedData,
      undeliveredInvoiced: undeliveredInvoicedData,
      pendingDelivery: pendingDeliveryData,
      deliveredUninvoiced: deliveredUninvoicedData,
      thisMonthInvoiced: thisMonthInvoicedData,
      receivable: receivableData,
      productStats: productStatsData,
      customerStats: customerStatsData
    }
    return map[activeTab] || []
  }

  const handlePrint = () => {
    const title = tabTitleMap[activeTab] || '报表'
    const data = getCurrentData()
    const now = dayjs().format('YYYY-MM-DD HH:mm')
    const printWindow = window.open('', '_blank')
    if (!printWindow) return

    // 根据tab构造不同的列
    let headers: string[] = []
    let rows: string[][] = []
    if (activeTab === 'summary') {
      headers = ['合同编号', '签订日期', '单位名称', '品名', '桶数', '净重/桶', '数量(kg)', '合同款', '已收款', '未收款', '已送(kg)', '未送(kg)', '开票日期', '数电票号', '开票金额', '应收款日期', '到款日期', '备注']
      rows = data.map((r: any) => [
        r.contract_no || '', r.contract_date || '', r.customer_name || '', r.product_name || '',
        r.barrels ?? '', r.net_weight_per_barrel ?? '', (r.quantity || 0).toFixed(2),
        (r.contract_amount || 0).toFixed(2), (r._paid || 0).toFixed(2),
        Math.max(0, (r.contract_amount || 0) - (r._paid || 0)).toFixed(2),
        (r._deliveredQty || 0).toFixed(2), Math.max(0, (r.quantity || 0) - (r._deliveredQty || 0)).toFixed(2),
        r.invoice_date || '', r.invoice_number || '', (r._invoicedAmt || 0).toFixed(2),
        r.payment_due_date || '', r.payment_received_date || '', r.notes || ''
      ])
    } else if (activeTab === 'paymentStat') {
      headers = ['签订日期', '单位名称', '品名', '桶数', '净重/桶', '数量(kg)', '已收款(电汇)', '已收款(承兑)', '收款时间', '备注']
      rows = data.map((r: any) => [
        r.contract?.contract_date || '', r.contract?.customer_name || '', r.contract?.product_name || '',
        r.contract?.barrels ?? '', r.contract?.net_weight_per_barrel ?? '', (r.contract?.quantity || 0).toFixed(2),
        r.payment_method === '电汇' ? (r.amount || 0).toFixed(2) : '',
        r.payment_method === '承兑' ? (r.amount || 0).toFixed(2) : '',
        r.payment_date || '', r.note || ''
      ])
    } else if (activeTab === 'receivable') {
      headers = ['签订日期', '单位名称', '品名', '桶数', '净重/桶', '数量(kg)', '已发货已开票（元）', '已发货未开票（元）', '未发货已开票（元）', '未发货未开票（元）', '未发货已收款', '应收款到期日']
      rows = data.map((r: any) => {
        const b = getReceivableBreakdown(r)
        return [
          r.contract_date || '', r.customer_name || '', r.product_name || '',
          r.barrels ?? '', r.net_weight_per_barrel ?? '', (r.quantity || 0).toFixed(2),
          b.deliveredInvoiced > 0.01 ? b.deliveredInvoiced.toFixed(2) : '',
          b.deliveredUninvoiced > 0.01 ? b.deliveredUninvoiced.toFixed(2) : '',
          b.undeliveredInvoiced > 0.01 ? b.undeliveredInvoiced.toFixed(2) : '',
          b.undeliveredUninvoiced > 0.01 ? b.undeliveredUninvoiced.toFixed(2) : '',
          b.undeliveredPaid > 0.01 ? b.undeliveredPaid.toFixed(2) : '',
          r.payment_due_date || ''
        ]
      })
    } else if (activeTab === 'thisMonthInvoiced') {
      headers = ['签订日期', '单位名称', '品名', '开票桶数', '每桶净重', '开票数量(kg)', '开票日期', '数电票号', '开票金额', '批次号', '备注']
      rows = data.map((r: any) => [
        r.contract_date || '', r.customer_name || '', r.product_name || '',
        r.invoice_barrels ?? '', r.invoice_net_weight_per_barrel ?? '', (r.invoice_quantity || 0).toFixed(2),
        r.invoice_date || '', r.invoice_number || '', (r.invoice_amount || 0).toFixed(2),
        r.batch_no || '', r.notes || ''
      ])
    } else if (activeTab === 'productStats') {
      headers = ['序号', '产品名称', '桶数', '数量(kg)', '开票金额']
      rows = data.map((r: any) => [
        String(r.seq), r.product_name || '', String(r.barrels || 0),
        (r.quantity || 0).toFixed(2), (r.invoice_amount || 0).toFixed(2)
      ])
    } else if (activeTab === 'customerStats') {
      headers = ['序号', '客户名称', '产品项目', '桶数', '数量(kg)', '开票金额']
      rows = data.map((r: any) => [
        String(r.seq), r.customer_name || '', r.product_name || '',
        String(r.barrels || 0), (r.quantity || 0).toFixed(2), (r.invoice_amount || 0).toFixed(2)
      ])
    } else {
      // 未送未开票 / 已送未开票 / 未送货已开票 / 待发货
      const amountLabel = tabTitleMap[activeTab] + '金额'
      const amountField = amountFieldMap[activeTab]
      const [bf, qf] = qtyFieldMap[activeTab] || ['barrels', 'quantity']
      headers = ['签订日期', '单位名称', '品名', '桶数', '净重/桶', '数量(kg)', amountLabel, '备注']
      rows = data.map((r: any) => [
        r.contract_date || '', r.customer_name || '', r.product_name || '',
        Number(r[bf] || 0).toFixed(2), r.net_weight_per_barrel ?? '', Number(r[qf] || 0).toFixed(2),
        (r[amountField] || 0).toFixed(2), r.notes || ''
      ])
    }

    const html = `<html><head><title>${title}</title>
      <style>body{font-family:'Microsoft YaHei',sans-serif;padding:20px}h2{text-align:center}.meta{text-align:right;color:#999;margin-bottom:16px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #ddd;padding:6px 8px;font-size:12px;text-align:left}th{background:#fafafa}</style>
      </head><body><h2>${esc(title)}</h2>
      <div class="meta">公司：${esc(currentCompany?.name || '')} | 打印时间：${now} | 共 ${data.length} 条</div>
      <table><thead><tr>${headers.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>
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
      csvHeaders = ['合同编号', '签订日期', '单位名称', '品名', '桶数', '净重/桶', '数量(kg)', '合同款', '已收款', '未收款', '已送(kg)', '未送(kg)', '开票日期', '数电票号', '开票金额', '应收款日期', '到款日期', '备注']
      csvRows = data.map((r: any) => [
        r.contract_no || '', r.contract_date || '', r.customer_name || '', r.product_name || '',
        r.barrels ?? '', r.net_weight_per_barrel ?? '', (r.quantity || 0).toFixed(2),
        (r.contract_amount || 0).toFixed(2), (r._paid || 0).toFixed(2),
        Math.max(0, (r.contract_amount || 0) - (r._paid || 0)).toFixed(2),
        (r._deliveredQty || 0).toFixed(2), Math.max(0, (r.quantity || 0) - (r._deliveredQty || 0)).toFixed(2),
        r.invoice_date || '', r.invoice_number || '', (r._invoicedAmt || 0).toFixed(2),
        r.payment_due_date || '', r.payment_received_date || '', r.notes || ''
      ])
    } else if (activeTab === 'paymentStat') {
      csvHeaders = ['签订日期', '单位名称', '品名', '桶数', '净重/桶', '数量(kg)', '已收款(电汇)', '已收款(承兑)', '收款时间', '备注']
      csvRows = data.map((r: any) => [
        r.contract?.contract_date || '', r.contract?.customer_name || '', r.contract?.product_name || '',
        r.contract?.barrels ?? '', r.contract?.net_weight_per_barrel ?? '', (r.contract?.quantity || 0).toFixed(2),
        r.payment_method === '电汇' ? (r.amount || 0).toFixed(2) : '',
        r.payment_method === '承兑' ? (r.amount || 0).toFixed(2) : '',
        r.payment_date || '', r.note || ''
      ])
    } else if (activeTab === 'receivable') {
      csvHeaders = ['签订日期', '单位名称', '品名', '桶数', '净重/桶', '数量(kg)', '已发货已开票', '已发货未开票', '未发货已开票', '未发货未开票', '未发货已收款', '应收款到期日']
      csvRows = data.map((r: any) => {
        const b = getReceivableBreakdown(r)
        return [
          r.contract_date || '', r.customer_name || '', r.product_name || '',
          r.barrels ?? '', r.net_weight_per_barrel ?? '', (r.quantity || 0).toFixed(2),
          b.deliveredInvoiced > 0.01 ? b.deliveredInvoiced.toFixed(2) : '',
          b.deliveredUninvoiced > 0.01 ? b.deliveredUninvoiced.toFixed(2) : '',
          b.undeliveredInvoiced > 0.01 ? b.undeliveredInvoiced.toFixed(2) : '',
          b.undeliveredUninvoiced > 0.01 ? b.undeliveredUninvoiced.toFixed(2) : '',
          b.undeliveredPaid > 0.01 ? b.undeliveredPaid.toFixed(2) : '',
          r.payment_due_date || ''
        ]
      })
    } else if (activeTab === 'thisMonthInvoiced') {
      csvHeaders = ['签订日期', '单位名称', '品名', '开票桶数', '每桶净重', '开票数量(kg)', '开票日期', '数电票号', '开票金额', '批次号', '备注']
      csvRows = data.map((r: any) => [
        r.contract_date || '', r.customer_name || '', r.product_name || '',
        r.invoice_barrels ?? '', r.invoice_net_weight_per_barrel ?? '', (r.invoice_quantity || 0).toFixed(2),
        r.invoice_date || '', r.invoice_number || '', (r.invoice_amount || 0).toFixed(2),
        r.batch_no || '', r.notes || ''
      ])
    } else if (activeTab === 'productStats') {
      csvHeaders = ['序号', '产品名称', '桶数', '数量(kg)', '开票金额']
      csvRows = data.map((r: any) => [
        String(r.seq), r.product_name || '', String(r.barrels || 0),
        (r.quantity || 0).toFixed(2), (r.invoice_amount || 0).toFixed(2)
      ])
    } else if (activeTab === 'customerStats') {
      csvHeaders = ['序号', '客户名称', '产品项目', '桶数', '数量(kg)', '开票金额']
      csvRows = data.map((r: any) => [
        String(r.seq), r.customer_name || '', r.product_name || '',
        String(r.barrels || 0), (r.quantity || 0).toFixed(2), (r.invoice_amount || 0).toFixed(2)
      ])
    } else {
      // 未送未开票 / 已送未开票 / 未送货已开票 / 待发货
      const amountField = amountFieldMap[activeTab]
      const [bf, qf] = qtyFieldMap[activeTab] || ['barrels', 'quantity']
      csvHeaders = ['签订日期', '单位名称', '品名', '桶数', '净重/桶', '数量(kg)', '金额', '备注']
      csvRows = data.map((r: any) => [
        r.contract_date || '', r.customer_name || '', r.product_name || '',
        Number(r[bf] || 0).toFixed(2), r.net_weight_per_barrel ?? '', Number(r[qf] || 0).toFixed(2),
        (r[amountField] || 0).toFixed(2), r.notes || ''
      ])
    }

    const csv = '\uFEFF' + [csvHeaders, ...csvRows].map(r => r.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n')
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
        <Input prefix={<SearchOutlined />} placeholder="搜索合同编号/客户/产品/发票号"
          value={keyword} onChange={e => setKeyword(e.target.value)}
          style={{ width: 280 }} allowClear />
        {isPointTab ? (
          <DatePicker value={asOfDate} onChange={(v) => setAsOfDate(v as any)}
            placeholder="统计日期（默认全部）" allowClear style={{ width: 200 }} />
        ) : (
          <RangePicker value={dateRange} onChange={(v) => setDateRange(v as any)} />
        )}
        <Select value={customerId} onChange={(v) => setCustomerId(v)}
          style={{ width: 160 }} allowClear placeholder="选择客户"
          showSearch optionFilterProp="label"
          options={customers.map(c => ({ label: c.name, value: c.id }))} />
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

  // 未送未开票/已送未开票通用列
  const amountColumns = (label: string, field: string, barrelsField?: string, quantityField?: string) => withSorters([
    { title: '序号', width: 50, render: (_: any, __: any, i: number) => i + 1 },
    { title: '签订日期', dataIndex: 'contract_date', width: 100 },
    { title: '单位名称', dataIndex: 'customer_name', width: 160 },
    { title: '品名', dataIndex: 'product_name', width: 120 },
    { title: '桶数', width: 70, align: 'right' as const, sortValue: (r: any) => (barrelsField ? r[barrelsField] : r.barrels) ?? 0, render: (_: any, r: any) => barrelsField ? r[barrelsField] ?? '-' : r.barrels ?? '-' },
    { title: '净重/桶', dataIndex: 'net_weight_per_barrel', width: 90, align: 'right' as const },
    { title: '数量(kg)', width: 90, align: 'right' as const, sortValue: (r: any) => quantityField ? (r[quantityField] || 0) : (r.quantity || 0), render: (_: any, r: any) => quantityField ? (r[quantityField] || 0).toFixed(2) : (r.quantity || 0).toFixed(2) },
    { title: label, width: 120, align: 'right' as const, sortValue: (r: any) => r[field] || 0, render: (_: any, r: any) => fmt(r[field]) },
    { title: '备注', dataIndex: 'notes', width: 200, ellipsis: true, render: fmt0 }
  ])

  const allTabItems = [
    {
            key: 'summary',
            label: <span><ContainerOutlined /> 合同总表</span>,
            children: (
              <>
                <StatCards stats={[
                  { title: '合同总数', value: summaryStats.total, color: '#3A6EA5' },
                  { title: '合同总金额', value: summaryStats.amount, prefix: '¥', color: '#3A6EA5' },
                  { title: '已收款总额', value: summaryStats.paid, prefix: '¥', color: '#2E8B57' },
                  { title: '已发货数', value: summaryStats.delivered, color: '#6B5B95' }
                ]} />
                <div style={{ marginBottom: 8, textAlign: 'right' }}>
                  <Popover content={summaryColSelector} title="列显示设置" trigger="click" placement="bottomRight">
                    <Button size="small" icon={<SettingOutlined />}>列设置</Button>
                  </Popover>
                </div>
                <BatchDeleteBar
                  count={selectedRowKeys.length}
                  onDelete={handleBatchDeleteContracts}
                  onClear={clearSelection}
                  entityName="个合同"
                />
                <Table columns={visibleSummaryColumns as any} dataSource={summaryData} rowKey={(r: any) => r.rowKey || String(r.id)}
                  size="small" loading={loading}
                  scroll={{ x: 'max-content' }}
                  pagination={{ pageSize: 15, showTotal: (t) => `共 ${t} 条` }}
                  rowClassName={(r) => `${r.is_overdue ? 'overdue-row ' : ''}${isSelected(r.id) ? 'row-selected' : ''}`}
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
                      freight: summaryData.reduce((s, c) => s + (c.freight || 0), 0),
                      packaging_fee: summaryData.reduce((s, c) => s + (c.packaging_fee || 0), 0),
                      discount: summaryData.reduce((s, c) => s + (c.discount || 0), 0),
                      other_fee: summaryData.reduce((s, c) => s + (c.other_fee || 0), 0),
                      contract_amount: summaryData.reduce((s, c) => s + (c.contract_amount || 0), 0),
                      paid: summaryData.reduce((s, c: any) => s + (c._paid || 0), 0),
                      unpaid: summaryData.reduce((s, c: any) => s + Math.max(0, (c.contract_amount || 0) - (c._paid || 0)), 0),
                      delivered_qty: summaryData.reduce((s, c: any) => s + (c._deliveredQty || 0), 0),
                      undelivered_qty: summaryData.reduce((s, c: any) => s + Math.max(0, (c.quantity || 0) - (c._deliveredQty || 0)), 0),
                      invoice_amount: summaryData.reduce((s, c: any) => s + (c._invoicedAmt || 0), 0),
                      agreed_acceptance_amount: summaryData.reduce((s, c) => s + (c.agreed_acceptance_amount || 0), 0),
                      discount_after: summaryData.reduce((s, c) => { const v = c.agreed_acceptance_amount || 0; const r = c.discount_rate ?? 0.01; return s + (v > 0 ? v * (1 - r) : 0) }, 0),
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
            label: <span><DollarOutlined /> 收款统计</span>,
            children: (
              <>
                <StatCards stats={[
                  { title: '收款笔数', value: paymentStatData.length, color: '#3A6EA5' },
                  { title: '收款总额', value: paymentStatData.reduce((s, p) => s + (p.amount || 0), 0), prefix: '¥', color: '#2E8B57' },
                  { title: '电汇金额', value: paymentStatData.filter(p => p.payment_method === '电汇').reduce((s, p) => s + (p.amount || 0), 0), prefix: '¥', color: '#3A6EA5' },
                  { title: '承兑金额', value: paymentStatData.filter(p => p.payment_method === '承兑').reduce((s, p) => s + (p.amount || 0), 0), prefix: '¥', color: '#6B5B95' }
                ]} />
                <BatchDeleteBar
                  count={selectedRowKeys.length}
                  onDelete={handleBatchDeletePayments}
                  onClear={clearSelection}
                  entityName="条收款"
                />
                <Table columns={paymentStatColumns} dataSource={paymentStatData} rowKey={(r: any) => r.rowKey || String(r.id)}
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
                        <Table.Summary.Cell index={4} />
                        <Table.Summary.Cell index={5} />
                        <Table.Summary.Cell index={6} />
                        <Table.Summary.Cell index={7} align="right"><strong>{fmt(paymentStatData.filter(p => p.payment_method === '电汇').reduce((s, p) => s + (p.amount || 0), 0))}</strong></Table.Summary.Cell>
                        <Table.Summary.Cell index={8} align="right"><strong>{fmt(paymentStatData.filter(p => p.payment_method === '承兑').reduce((s, p) => s + (p.amount || 0), 0))}</strong></Table.Summary.Cell>
                        <Table.Summary.Cell index={9} />
                        <Table.Summary.Cell index={10} />
                      </Table.Summary.Row>
                    </Table.Summary>
                  )} />
              </>
            )
          },
          {
            key: 'undeliveredUninvoiced',
            label: <span><CarOutlined /> 未送未开票</span>,
            children: (
              <>
                <StatCards stats={[
                  { title: '未送未开票数', value: countContracts(undeliveredUninvoicedData), color: '#C77C1E' },
                  { title: '总金额', value: undeliveredUninvoicedData.reduce((s, c) => s + (c.undelivered_amount || 0), 0), prefix: '¥', color: '#C77C1E' },
                  { title: '逾期数', value: countContracts(undeliveredUninvoicedData.filter(c => c.is_overdue)), color: '#C9483B' },
                  { title: '逾期金额', value: undeliveredUninvoicedData.filter(c => c.is_overdue).reduce((s, c) => s + (c.undelivered_amount || 0), 0), prefix: '¥', color: '#C9483B' }
                ]} />
                <Table columns={amountColumns('未送未开票金额', 'undelivered_amount', 'undelivered_barrels', 'undelivered_qty')} dataSource={undeliveredUninvoicedData} rowKey={(r: any) => r.rowKey || String(r.id)}
                  size="small" loading={loading}
                  scroll={{ x: 'max-content' }}
                  pagination={{ pageSize: 15, showTotal: (t) => `共 ${t} 条` }}
                  rowClassName={(r) => r.is_overdue ? 'overdue-row' : ''}
                  summary={() => (
                    <Table.Summary fixed>
                      <Table.Summary.Row>
                        <Table.Summary.Cell index={0} />
                        <Table.Summary.Cell index={1} />
                        <Table.Summary.Cell index={2} />
                        <Table.Summary.Cell index={3} />
                        <Table.Summary.Cell index={4} align="right"><strong>{fmtNum(undeliveredUninvoicedData.reduce((s, c) => s + (c.undelivered_barrels || 0), 0))}</strong></Table.Summary.Cell>
                        <Table.Summary.Cell index={5} />
                        <Table.Summary.Cell index={6} align="right"><strong>{fmt(undeliveredUninvoicedData.reduce((s, c) => s + (c.undelivered_qty || 0), 0))}</strong></Table.Summary.Cell>
                        <Table.Summary.Cell index={7} align="right"><strong>{fmt(undeliveredUninvoicedData.reduce((s, c) => s + (c.undelivered_amount || 0), 0))}</strong></Table.Summary.Cell>
                        <Table.Summary.Cell index={8} />
                      </Table.Summary.Row>
                    </Table.Summary>
                  )} />
              </>
            )
          },
          {
            key: 'undeliveredInvoiced',
            label: <span><FileTextOutlined /> 未送货已开票</span>,
            children: (
              <>
                <StatCards stats={[
                  { title: '未送货已开票合同数', value: countContracts(undeliveredInvoicedData), color: '#6B5B95' },
                  { title: '总金额', value: undeliveredInvoicedData.reduce((s, c) => s + (c.undelivered_invoiced_amount || 0), 0), prefix: '¥', color: '#6B5B95' },
                  { title: '已开票数量(kg)', value: undeliveredInvoicedData.reduce((s, c) => s + (c.undelivered_invoiced_qty || 0), 0), color: '#3A6EA5' },
                  { title: '逾期数', value: countContracts(undeliveredInvoicedData.filter(c => c.is_overdue)), color: '#C9483B' }
                ]} />
                <Table columns={amountColumns('未送货已开票金额', 'undelivered_invoiced_amount', 'undelivered_invoiced_barrels', 'undelivered_invoiced_qty')} dataSource={undeliveredInvoicedData} rowKey={(r: any) => r.rowKey || String(r.id)}
                  size="small" loading={loading}
                  scroll={{ x: 'max-content' }}
                  pagination={{ pageSize: 15, showTotal: (t) => `共 ${t} 条` }}
                  rowClassName={(r) => r.is_overdue ? 'overdue-row' : ''}
                  summary={() => (
                    <Table.Summary fixed>
                      <Table.Summary.Row>
                        <Table.Summary.Cell index={0} />
                        <Table.Summary.Cell index={1} />
                        <Table.Summary.Cell index={2} />
                        <Table.Summary.Cell index={3} />
                        <Table.Summary.Cell index={4} align="right"><strong>{fmtNum(undeliveredInvoicedData.reduce((s, c) => s + (c.undelivered_invoiced_barrels || 0), 0))}</strong></Table.Summary.Cell>
                        <Table.Summary.Cell index={5} />
                        <Table.Summary.Cell index={6} align="right"><strong>{fmt(undeliveredInvoicedData.reduce((s, c) => s + (c.undelivered_invoiced_qty || 0), 0))}</strong></Table.Summary.Cell>
                        <Table.Summary.Cell index={7} align="right"><strong>{fmt(undeliveredInvoicedData.reduce((s, c) => s + (c.undelivered_invoiced_amount || 0), 0))}</strong></Table.Summary.Cell>
                        <Table.Summary.Cell index={8} />
                      </Table.Summary.Row>
                    </Table.Summary>
                  )} />
              </>
            )
          },
          {
            key: 'pendingDelivery',
            label: <span><CarOutlined /> 待发货</span>,
            children: (
              <>
                <StatCards stats={[
                  { title: '待发货合同数', value: countContracts(pendingDeliveryData), color: '#C77C1E' },
                  { title: '待发货数量(KG)', value: pendingDeliveryData.reduce((s, c) => s + (c.pending_qty || 0), 0), color: '#C77C1E' },
                  { title: '总金额', value: pendingDeliveryData.reduce((s, c) => s + (c.pending_amount || 0), 0), prefix: '¥', color: '#C77C1E' },
                  { title: '逾期数', value: countContracts(pendingDeliveryData.filter(c => c.is_overdue)), color: '#C9483B' }
                ]} />
                <Table columns={amountColumns('待发货金额', 'pending_amount', 'pending_barrels', 'pending_qty')} dataSource={pendingDeliveryData} rowKey={(r: any) => r.rowKey || String(r.id)}
                  size="small" loading={loading}
                  scroll={{ x: 'max-content' }}
                  pagination={{ pageSize: 15, showTotal: (t) => `共 ${t} 条` }}
                  rowClassName={(r) => r.is_overdue ? 'overdue-row' : ''}
                  summary={() => (
                    <Table.Summary fixed>
                      <Table.Summary.Row>
                        <Table.Summary.Cell index={0} />
                        <Table.Summary.Cell index={1} />
                        <Table.Summary.Cell index={2} />
                        <Table.Summary.Cell index={3} />
                        <Table.Summary.Cell index={4} align="right"><strong>{fmtNum(pendingDeliveryData.reduce((s, c) => s + (c.pending_barrels || 0), 0))}</strong></Table.Summary.Cell>
                        <Table.Summary.Cell index={5} />
                        <Table.Summary.Cell index={6} align="right"><strong>{fmt(pendingDeliveryData.reduce((s, c) => s + (c.pending_qty || 0), 0))}</strong></Table.Summary.Cell>
                        <Table.Summary.Cell index={7} align="right"><strong>{fmt(pendingDeliveryData.reduce((s, c) => s + (c.pending_amount || 0), 0))}</strong></Table.Summary.Cell>
                        <Table.Summary.Cell index={8} />
                      </Table.Summary.Row>
                    </Table.Summary>
                  )} />
              </>
            )
          },
          {
            key: 'deliveredUninvoiced',
            label: <span><AuditOutlined /> 已送未开票</span>,
            children: (
              <>
                <StatCards stats={[
                  { title: '已送未开票数', value: countContracts(deliveredUninvoicedData), color: '#3A6EA5' },
                  { title: '总金额', value: deliveredUninvoicedData.reduce((s, c) => s + (c.uninvoiced_amount || 0), 0), prefix: '¥', color: '#3A6EA5' },
                  { title: '已送(kg)', value: deliveredUninvoicedData.reduce((s, c) => s + (c.delivered_qty || 0), 0), color: '#2E8B57' },
                  { title: '逾期数', value: countContracts(deliveredUninvoicedData.filter(c => c.is_overdue)), color: '#C9483B' }
                ]} />
                <Table columns={amountColumns('已送未开票金额', 'uninvoiced_amount', 'delivered_barrels', 'delivered_qty')} dataSource={deliveredUninvoicedData} rowKey={(r: any) => r.rowKey || String(r.id)}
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
                        <Table.Summary.Cell index={4} align="right"><strong>{fmtNum(deliveredUninvoicedData.reduce((s, c) => s + (c.delivered_barrels || 0), 0))}</strong></Table.Summary.Cell>
                        <Table.Summary.Cell index={5} />
                        <Table.Summary.Cell index={6} align="right"><strong>{fmt(deliveredUninvoicedData.reduce((s, c) => s + (c.delivered_qty || 0), 0))}</strong></Table.Summary.Cell>
                        <Table.Summary.Cell index={7} align="right"><strong>{fmt(deliveredUninvoicedData.reduce((s, c) => s + (c.uninvoiced_amount || 0), 0))}</strong></Table.Summary.Cell>
                        <Table.Summary.Cell index={8} />
                      </Table.Summary.Row>
                    </Table.Summary>
                  )} />
              </>
            )
          },
          {
            key: 'thisMonthInvoiced',
            label: <span><FileTextOutlined /> 已开票</span>,
            children: (
              <>
                <StatCards stats={[
                  { title: '开票份数', value: thisMonthInvoicedData.length, color: '#2E8B57' },
                  { title: '开票总金额', value: thisMonthInvoicedData.reduce((s, c) => s + (c.invoice_amount || 0), 0), prefix: '¥', color: '#2E8B57' },
                  { title: '开票桶数', value: thisMonthInvoicedData.reduce((s, c) => s + (c.invoice_barrels || 0), 0), color: '#3A6EA5' },
                  { title: '开票数量(kg)', value: thisMonthInvoicedData.reduce((s, c) => s + (c.invoice_quantity || 0), 0), color: '#C77C1E' }
                ]} />
                <Table columns={withSorters([...baseCols,
                  { title: '开票日期', dataIndex: 'invoice_date', width: 100 },
                  { title: '数电票号', dataIndex: 'invoice_number', width: 180 },
                  { title: '开票金额（元）', dataIndex: 'invoice_amount', width: 120, align: 'right' as const, render: (v: number) => fmt(v) },
                  { title: '批次号', dataIndex: 'batch_no', width: 100, render: (v: string) => <Tag color="purple">{v}</Tag> },
                  { title: '备注', dataIndex: 'notes', width: 160, ellipsis: true, render: fmt0 }
                ])} dataSource={thisMonthInvoicedData} rowKey={(r: any) => r.rowKey || String(r.id)} size="small" loading={loading}
                  scroll={{ x: 'max-content' }}
                  pagination={{ pageSize: 15, showTotal: (t) => `共 ${t} 条` }}
                  summary={() => (
                    <Table.Summary fixed>
                      <Table.Summary.Row>
                        <Table.Summary.Cell index={0} />
                        <Table.Summary.Cell index={1} />
                        <Table.Summary.Cell index={2} />
                        <Table.Summary.Cell index={3} />
                        <Table.Summary.Cell index={4} align="right"><strong>{fmtNum(thisMonthInvoicedData.reduce((s, c) => s + (c.barrels || 0), 0))}</strong></Table.Summary.Cell>
                        <Table.Summary.Cell index={5} />
                        <Table.Summary.Cell index={6} align="right"><strong>{fmt(thisMonthInvoicedData.reduce((s, c) => s + (c.quantity || 0), 0))}</strong></Table.Summary.Cell>
                        <Table.Summary.Cell index={7} />
                        <Table.Summary.Cell index={8} />
                        <Table.Summary.Cell index={9} align="right"><strong>{fmt(thisMonthInvoicedData.reduce((s, c) => s + (c.invoice_amount || 0), 0))}</strong></Table.Summary.Cell>
                        <Table.Summary.Cell index={10} />
                        <Table.Summary.Cell index={11} />
                      </Table.Summary.Row>
                    </Table.Summary>
                  )} />
              </>
            )
          },
          {
            key: 'receivable',
            label: <span><AuditOutlined /> 应收账款</span>,
            children: (
              <>
                <StatCards stats={[
                  { title: '应收合同数', value: countContracts(receivableData), color: '#3A6EA5' },
                  { title: '已发货应收', value: receivableData.reduce((s, c: any) => {
                    // 用明细行分摊后的发货量和收款，多产品合同才不会重复计算
                    const deliveredQty = c._deliveredQty ?? 0
                    const contractQty = c.quantity || 0
                    const unitPrice = contractQty > 0 ? (c.contract_amount || 0) / contractQty : 0
                    const deliveredAmount = deliveredQty * unitPrice
                    const paid = c._paid ?? 0
                    const paidToDelivery = Math.min(paid, deliveredAmount)
                    return s + Math.max(0, deliveredAmount - paidToDelivery)
                  }, 0), prefix: '¥', color: '#3A6EA5' },
                  { title: '逾期数', value: countContracts(receivableData.filter(c => c.is_overdue)), color: '#C9483B' }
                ]} />
                <Table columns={receivableColumns} dataSource={receivableData} rowKey={(r: any) => r.rowKey || String(r.id)}
                  size="small" loading={loading}
                  scroll={{ x: 'max-content' }}
                  pagination={{ pageSize: 15, showTotal: (t) => `共 ${t} 条` }}
                  rowClassName={(r) => r.is_overdue ? 'overdue-row' : ''}
                  summary={() => {
                    const totals = receivableData.reduce((acc, c) => {
                      const b = getReceivableBreakdown(c)
                      acc.di += b.deliveredInvoiced
                      acc.du += b.deliveredUninvoiced
                      acc.ui += b.undeliveredInvoiced
                      acc.uu += b.undeliveredUninvoiced
                      acc.up += b.undeliveredPaid
                      return acc
                    }, { di: 0, du: 0, ui: 0, uu: 0, up: 0 })
                    return (
                      <Table.Summary fixed>
                        <Table.Summary.Row>
                          <Table.Summary.Cell index={0} />
                          <Table.Summary.Cell index={1} />
                          <Table.Summary.Cell index={2} />
                          <Table.Summary.Cell index={3} />
                          <Table.Summary.Cell index={4} align="right"><strong>{fmtNum(receivableData.reduce((s, c) => s + (c.barrels || 0), 0))}</strong></Table.Summary.Cell>
                          <Table.Summary.Cell index={5} />
                          <Table.Summary.Cell index={6} align="right"><strong>{fmt(receivableData.reduce((s, c) => s + (c.quantity || 0), 0))}</strong></Table.Summary.Cell>
                          <Table.Summary.Cell index={7} align="right"><strong>{fmt(totals.di)}</strong></Table.Summary.Cell>
                          <Table.Summary.Cell index={8} align="right"><strong>{fmt(totals.du)}</strong></Table.Summary.Cell>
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
            key: 'productStats',
            label: <span><BarChartOutlined /> 产品销售统计</span>,
            children: (
              <>
                <StatCards stats={[
                  { title: '产品种类', value: productStatsData.length, color: '#3A6EA5' },
                  { title: '开票总额', value: productStatsData.reduce((s, r) => s + r.invoice_amount, 0), prefix: '¥', color: '#6B5B95' },
                  { title: '总桶数', value: productStatsData.reduce((s, r) => s + r.barrels, 0), color: '#2E8B57' },
                  { title: '总数量(kg)', value: productStatsData.reduce((s, r) => s + r.quantity, 0), color: '#C77C1E' }
                ]} />
                <Table
                  columns={withSorters([
                    { title: '序号', dataIndex: 'seq', width: 60 },
                    { title: '产品名称', dataIndex: 'product_name', width: 180 },
                    { title: '桶数', dataIndex: 'barrels', width: 100, align: 'right' as const, render: (v: number) => v || '-' },
                    { title: '数量(kg)', dataIndex: 'quantity', width: 120, align: 'right' as const, render: (v: number) => v?.toFixed(2) },
                    { title: '开票金额（元）', dataIndex: 'invoice_amount', width: 140, align: 'right' as const, render: (v: number) => `¥${(v || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}` }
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
            key: 'customerStats',
            label: <span><TeamOutlined /> 客户产品销售统计</span>,
            children: (
              <>
                <StatCards stats={[
                  { title: '客户数', value: new Set(customerStatsData.map(r => r.customer_name)).size, color: '#3A6EA5' },
                  { title: '开票项目数', value: customerStatsData.length, color: '#2E8B57' },
                  { title: '开票总额', value: customerStatsData.reduce((s, r) => s + r.invoice_amount, 0), prefix: '¥', color: '#6B5B95' },
                  { title: '总桶数', value: customerStatsData.reduce((s, r) => s + r.barrels, 0), color: '#C77C1E' }
                ]} />
                <Table
                  columns={withSorters([
                    { title: '序号', dataIndex: 'seq', width: 60 },
                    { title: '客户名称', dataIndex: 'customer_name', width: 200 },
                    { title: '产品项目', dataIndex: 'product_name', width: 180 },
                    { title: '桶数', dataIndex: 'barrels', width: 100, align: 'right' as const, render: (v: number) => v || '-' },
                    { title: '数量(kg)', dataIndex: 'quantity', width: 120, align: 'right' as const, render: (v: number) => v?.toFixed(2) },
                    { title: '开票金额（元）', dataIndex: 'invoice_amount', width: 140, align: 'right' as const, render: (v: number) => `¥${(v || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}` }
                  ])}
                  dataSource={customerStatsData} rowKey="key" size="small" loading={loading}
                  pagination={{ pageSize: 15, showTotal: (t) => `共 ${t} 条` }}
                  summary={() => {
                    const barrels = customerStatsData.reduce((s, r: any) => s + (r.barrels || 0), 0)
                    const qty = customerStatsData.reduce((s, r: any) => s + (r.quantity || 0), 0)
                    const inv = customerStatsData.reduce((s, r: any) => s + (r.invoice_amount || 0), 0)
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

  // 合同总表、待发货置顶，其余保持原顺序
  const tabOrder = ['summary', 'pendingDelivery', 'undeliveredUninvoiced', 'undeliveredInvoiced', 'deliveredUninvoiced', 'thisMonthInvoiced', 'paymentStat', 'receivable', 'productStats', 'customerStats']
  const orderedTabItems = [...allTabItems].sort((a, b) => tabOrder.indexOf(a.key) - tabOrder.indexOf(b.key))

  return (
    <div>
      {FilterBar()}
      <Tabs
        activeKey={activeTab}
        onChange={(k) => { setActiveTab(k); clearSelection() }}
        size="small"
        type="line"
        items={orderedTabItems}
      />
    </div>
  )
}
