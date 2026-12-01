import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Table, Button, Drawer, Form, Input, InputNumber, Select, DatePicker,
  Space, message, Popconfirm, Tag, Row, Col, Divider, Checkbox, Modal, Dropdown, Popover
} from 'antd'
import {
  PlusOutlined, EditOutlined, DeleteOutlined, SearchOutlined,
  ImportOutlined, ExportOutlined, ReloadOutlined, FileTextOutlined, SettingOutlined, MinusCircleOutlined
} from '@ant-design/icons'
import type { MenuProps } from 'antd'
import { useCompany } from '../App'
import { useRowSelection, BatchDeleteBar } from '../components/RowSelection'
import { withSorters } from '../components/tableSort'
import { Contract, Customer, Product, ContractFilter, PaymentRecord, DeliveryRecord } from '@shared/types'
import dayjs from 'dayjs'

const { TextArea } = Input
const { RangePicker } = DatePicker

export default function Contracts() {
  const { currentCompany } = useCompany()
  const navigate = useNavigate()
  const [data, setData] = useState<Contract[]>([])
  const [customers, setCustomers] = useState<Customer[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [loading, setLoading] = useState(false)
  const [keyword, setKeyword] = useState('')
  const [dateRange, setDateRange] = useState<[dayjs.Dayjs, dayjs.Dayjs] | null>([dayjs().startOf('month'), dayjs().endOf('month')])
  const [statusFilter, setStatusFilter] = useState<string>('uncompleted')
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [editing, setEditing] = useState<Contract | null>(null)
  const [form] = Form.useForm()

  const load = useCallback(() => {
    if (!currentCompany) return
    setLoading(true)
    const filter: ContractFilter = {
      company_id: currentCompany.id,
      keyword: keyword || undefined,
      status: statusFilter !== 'all' ? statusFilter : undefined,
      date_from: dateRange?.[0]?.format('YYYY-MM-DD'),
      date_to: dateRange?.[1]?.format('YYYY-MM-DD')
    }
    window.api.getContracts(filter).then(d => {
      setData(d)
      setLoading(false)
    })
  }, [currentCompany, keyword, dateRange, statusFilter])

  useEffect(() => {
    if (currentCompany) {
      load()
      window.api.getCustomers(currentCompany.id).then(setCustomers)
      window.api.getProducts(currentCompany.id).then(setProducts)
    }
  }, [currentCompany])

  useEffect(() => { load() }, [keyword, dateRange, statusFilter])

  const handleAdd = () => {
    setEditing(null)
    form.resetFields()
    form.setFieldsValue({
      contract_date: dayjs(),
      items: [emptyItem()],
      freight: 0, packaging_fee: 0, discount: 0, other_fee: 0, contract_amount: 0,
      is_overdue: 0, is_completed: 0,
      agreed_acceptance_amount: 0
    })
    setDrawerOpen(true)
  }

  const handleEdit = (record: Contract) => {
    setEditing(record)
    // 要求发货日期：支持"YYYY-MM"月份格式和"YYYY-MM-DD"日期格式
    const reqDate = record.requested_delivery_date
    const reqDayjs = reqDate ? dayjs(reqDate.length > 7 ? reqDate : reqDate + '-01') : null
    const items = (record.items && record.items.length > 0) ? record.items : [{
      product_id: record.product_id, spec: '', maker: '',
      supply_unit: record.supply_unit || 'kg',
      barrels: record.barrels || 0, net_weight_per_barrel: record.net_weight_per_barrel || 0,
      quantity: record.quantity || 0, unit_price_per_kg: record.unit_price_per_kg || 0,
      unit_price_per_barrel: record.unit_price_per_barrel || 0, product_amount: record.product_amount || 0,
      note: ''
    }]
    form.setFieldsValue({
      ...record,
      items,
      contract_date: record.contract_date ? dayjs(record.contract_date) : null,
      requested_delivery_date: reqDayjs,
      actual_delivery_date: record.actual_delivery_date ? dayjs(record.actual_delivery_date) : null,
      arrival_date: record.arrival_date ? dayjs(record.arrival_date) : null,
      invoice_date: record.invoice_date ? dayjs(record.invoice_date) : null,
      payment_due_date: record.payment_due_date ? dayjs(record.payment_due_date) : null,
      payment_received_date: record.payment_received_date ? dayjs(record.payment_received_date) : null,
      is_completed: !!record.is_completed,
      is_overdue: !!record.is_overdue
    })
    setDrawerOpen(true)
    if (record.id) {
      window.api.getSalesInvoicesByContract(record.id).then(records => {
        setDrawerSalesInvoices(records)
      })
    }
  }

  const handleDelete = async (id: number) => {
    const res = await window.api.deleteContract(id)
    if (res.success) { message.success('删除成功'); load() }
    else message.error(res.error)
  }

  const [importLoading, setImportLoading] = useState(false)
  const [importResult, setImportResult] = useState<any>(null)
  const [exportLoading, setExportLoading] = useState(false)
  const { selectedRowKeys, toggleRow, clearSelection, isSelected, hasSelection } = useRowSelection()
  const [batchDeleting, setBatchDeleting] = useState(false)

  const handleImport = async () => {
    if (!currentCompany) return
    setImportLoading(true)
    try {
      const res = await window.api.importExcel(currentCompany.id)
      if (res.canceled) {
        // 用户取消了文件选择
      } else if (res.error) {
        message.error('导入失败：' + res.error)
      } else {
        setImportResult(res.result)
        const c = res.result.contracts
        const p = res.result.payments
        message.success(`导入完成：合同新增 ${c.imported} 条，收款新增 ${p.imported} 条`)
        load()
        window.api.getCustomers(currentCompany.id).then(setCustomers)
        window.api.getProducts(currentCompany.id).then(setProducts)
      }
    } catch (e) {
      message.error('导入异常：' + (e as Error).message)
    } finally {
      setImportLoading(false)
    }
  }

  const handleExport = async () => {
    if (!currentCompany) return
    setExportLoading(true)
    try {
      const res = await window.api.exportExcel(currentCompany.id)
      if (res.canceled) {
        // 用户取消了保存
      } else if (res.error) {
        message.error('导出失败：' + res.error)
      } else {
        message.success(`已导出 ${res.count} 条合同到 ${res.path}`)
      }
    } catch (e) {
      message.error('导出异常：' + (e as Error).message)
    } finally {
      setExportLoading(false)
    }
  }

  const handleExportTemplate = async () => {
    try {
      const res = await window.api.exportExcelTemplate()
      if (res.canceled) {
        // 用户取消
      } else if (res.error) {
        message.error('模板生成失败：' + res.error)
      } else {
        message.success(`已生成导入模板：${res.path}（含表头和示例行，可按格式填写后导入）`)
      }
    } catch (e) {
      message.error('模板生成异常：' + (e as Error).message)
    }
  }

  // 批量删除选中的合同
  const handleBatchDelete = async () => {
    setBatchDeleting(true)
    let success = 0
    let failed = 0
    for (const key of selectedRowKeys) {
      const id = Number(key)
      const res = await window.api.deleteContract(id)
      if (res.success) success++
      else failed++
    }
    setBatchDeleting(false)
    message.success(`批量删除完成：成功 ${success} 条${failed > 0 ? `，失败 ${failed} 条` : ''}`)
    clearSelection()
    load()
  }

  // 明细行默认值
  const emptyItem = () => ({
    product_id: undefined, spec: '', maker: '', supply_unit: 'kg',
    barrels: 0, net_weight_per_barrel: 0, quantity: 0,
    unit_price_per_kg: 0, unit_price_per_barrel: 0, product_amount: 0, note: ''
  })

  // 合同总额 = 明细产品金额合计 + 运费 + 包装费 - 优惠 + 其他
  const recalcTotal = () => {
    const all = form.getFieldsValue()
    const items: any[] = all.items || []
    const productAmount = items.reduce((s, it) => s + Number(it?.product_amount || 0), 0)
    const contractAmount = productAmount + Number(all.freight || 0) + Number(all.packaging_fee || 0)
      - Number(all.discount || 0) + Number(all.other_fee || 0)
    form.setFieldsValue({ contract_amount: Number(contractAmount.toFixed(2)) })
  }

  // 单个明细行的数量/单价/金额联动
  const calcItem = (index: number, changed: any) => {
    const items = form.getFieldValue('items') || []
    const it: any = { ...(items[index] || {}) }
    const barrels = Number(it.barrels || 0)
    const nw = Number(it.net_weight_per_barrel || 0)
    let priceKg = Number(it.unit_price_per_kg || 0)
    let priceBarrel = Number(it.unit_price_per_barrel || 0)
    // 有桶数和净重时数量自动算；按公斤散装（无桶）时保留手填的数量
    const quantity = barrels > 0 && nw > 0 ? barrels * nw : Number(it.quantity || 0)
    const unit = it.supply_unit || 'kg'

    if (changed.unit_price_per_kg !== undefined && nw > 0) {
      priceBarrel = priceKg * nw
      it.unit_price_per_barrel = Number(priceBarrel.toFixed(2))
    } else if (changed.unit_price_per_barrel !== undefined && nw > 0) {
      priceKg = priceBarrel / nw
      it.unit_price_per_kg = Number(priceKg.toFixed(4))
    } else if (changed.net_weight_per_barrel !== undefined && nw > 0 && priceKg > 0) {
      // 改净重时元/桶跟着元/kg走，保持两种单价一致
      priceBarrel = priceKg * nw
      it.unit_price_per_barrel = Number(priceBarrel.toFixed(2))
    }

    const hasPrice = unit === 'barrel' ? (priceBarrel > 0 || priceKg > 0) : priceKg > 0
    if (changed.product_amount !== undefined || (!hasPrice && Number(it.product_amount || 0) > 0)) {
      // 用户填了金额（或单价还没填、金额已填）：按金额反算单价，不覆盖金额
      const amt = Number(it.product_amount || 0)
      if (unit === 'barrel' && barrels > 0) {
        priceBarrel = amt / barrels
        it.unit_price_per_barrel = Number(priceBarrel.toFixed(2))
        if (nw > 0) it.unit_price_per_kg = Number((priceBarrel / nw).toFixed(4))
      } else if (quantity > 0) {
        priceKg = amt / quantity
        it.unit_price_per_kg = Number(priceKg.toFixed(4))
        if (nw > 0) it.unit_price_per_barrel = Number((priceKg * nw).toFixed(2))
      }
    } else {
      it.product_amount = Number((unit === 'barrel' && priceBarrel > 0 ? barrels * priceBarrel : quantity * priceKg).toFixed(2))
    }

    it.quantity = Number(quantity.toFixed(2))
    form.setFieldValue(['items', index], it)
    recalcTotal()
  }

  // 选择产品时自动填充该明细行：规格、供货单位、单价
  const handleItemProductChange = (index: number, productId: number) => {
    const p = products.find(x => x.id === productId)
    if (!p) return
    const items = form.getFieldValue('items') || []
    const it: any = { ...(items[index] || {}) }
    it.supply_unit = p.default_unit || 'kg'
    it.spec = p.spec || ''
    // 净重不自动带出，用户每次手动输入（桶装净重不统一）
    if (p.unit_price_per_kg) {
      it.unit_price_per_kg = p.unit_price_per_kg
      const nw = Number(it.net_weight_per_barrel || 0)
      if (nw > 0) it.unit_price_per_barrel = Number((p.unit_price_per_kg * nw).toFixed(2))
    } else if (p.unit_price_per_barrel) {
      it.unit_price_per_barrel = p.unit_price_per_barrel
      const nw = Number(it.net_weight_per_barrel || 0)
      if (nw > 0) it.unit_price_per_kg = Number((p.unit_price_per_barrel / nw).toFixed(4))
    }
    form.setFieldValue(['items', index], it)
    calcItem(index, {})
  }

  // 选择客户时自动填充：联系人、电话
  const handleCustomerChange = (customerId: number) => {
    const c = customers.find(x => x.id === customerId)
    if (!c) return
    form.setFieldsValue({
      contact_person: c.contact_person || '',
      phone: c.phone || ''
    })
  }

  const handleSubmit = async () => {
    const values = await form.validateFields()
    // 要求发货日期：由发货登记同步，保存为完整日期格式
    values.requested_delivery_date = values.requested_delivery_date
      ? dayjs(values.requested_delivery_date).format('YYYY-MM-DD') : null
    // 其他日期转为完整日期格式
    const dateFields = ['contract_date', 'actual_delivery_date',
      'arrival_date', 'invoice_date', 'payment_due_date', 'payment_received_date']
    dateFields.forEach(f => {
      values[f] = values[f] ? dayjs(values[f]).format('YYYY-MM-DD') : null
    })
    // Checkbox 布尔值转整数 0/1
    values.is_completed = values.is_completed ? 1 : 0
    values.is_overdue = values.is_overdue ? 1 : 0
    values.company_id = currentCompany!.id

    if (editing) {
      await window.api.updateContract(editing.id, values)
      message.success('修改成功')
    } else {
      await window.api.addContract(values)
      message.success('添加成功')
    }
    setDrawerOpen(false)
    load()
  }

  // ==================== 四项快捷登记功能 ====================
  // 登记类型：payment收款 / delivery发货 / invoice开票 / receivable应收款
  const [regModalOpen, setRegModalOpen] = useState(false)
  const [regType, setRegType] = useState<string>('')
  const [regContract, setRegContract] = useState<Contract | null>(null)
  const [regForm] = Form.useForm()
  // 收款记录列表（用于收款登记后展示已收记录）
  const [regPayments, setRegPayments] = useState<PaymentRecord[]>([])
  // 发货记录列表（用于发货登记后展示已发记录）
  const [regDeliveries, setRegDeliveries] = useState<DeliveryRecord[]>([])
  // 销售发票记录列表（用于开票登记后展示已开记录）
  const [regSalesInvoices, setRegSalesInvoices] = useState<any[]>([])
  // 抽屉中的发票记录
  const [drawerSalesInvoices, setDrawerSalesInvoices] = useState<any[]>([])

  // 快速开票
  const [quickInvoiceOpen, setQuickInvoiceOpen] = useState(false)
  const [quickInvoiceContract, setQuickInvoiceContract] = useState<Contract | null>(null)
  const [quickInvoiceForm] = Form.useForm()
  const [quickInvoicedTotal, setQuickInvoicedTotal] = useState(0)

  // 开票默认值：金额、数量、桶数都取「合同 − 已开票」的剩余部分，已开满时为 0，避免多开
  const remainingInvoiceDefaults = (c: Contract, records: any[]) => {
    const sum = (k: string) => records.reduce((s: number, rec: any) => s + (Number(rec[k]) || 0), 0)
    const left = (total: number, used: number, digits: number) => Number(Math.max(0, total - used).toFixed(digits))
    return {
      invoicedTotal: sum('invoice_amount'),
      invoice_amount: left(c.contract_amount || 0, sum('invoice_amount'), 2),
      invoice_barrels: left(c.barrels || 0, sum('invoice_barrels'), 2),
      invoice_net_weight_per_barrel: c.net_weight_per_barrel || 0,
      invoice_quantity: left(c.quantity || 0, sum('invoice_quantity'), 2)
    }
  }

  const handleQuickInvoice = (r: Contract) => {
    setQuickInvoiceContract(r)
    quickInvoiceForm.resetFields()
    window.api.getSalesInvoicesByContract(r.id).then(records => {
      const d = remainingInvoiceDefaults(r, records)
      setQuickInvoicedTotal(d.invoicedTotal)
      quickInvoiceForm.setFieldsValue({
        invoice_date: dayjs(),
        invoice_number: '',
        invoice_amount: d.invoice_amount,
        payment_due_date: r.payment_due_date ? dayjs(r.payment_due_date) : null,
        invoice_barrels: d.invoice_barrels,
        invoice_net_weight_per_barrel: d.invoice_net_weight_per_barrel,
        invoice_quantity: d.invoice_quantity
      })
    })
    setQuickInvoiceOpen(true)
  }

  const handleQuickInvoiceSubmit = async () => {
    const values = await quickInvoiceForm.validateFields()
    await window.api.addSalesInvoice({
      contract_id: quickInvoiceContract!.id,
      invoice_date: values.invoice_date ? dayjs(values.invoice_date).format('YYYY-MM-DD') : null,
      invoice_number: values.invoice_number || '',
      invoice_amount: values.invoice_amount || 0,
      payment_due_date: values.payment_due_date ? dayjs(values.payment_due_date).format('YYYY-MM-DD') : null,
      invoice_barrels: values.invoice_barrels || 0,
      invoice_net_weight_per_barrel: values.invoice_net_weight_per_barrel || 0,
      invoice_quantity: values.invoice_quantity || 0,
      note: ''
    })
    message.success('开票登记成功（支持分批次开票）')
    setQuickInvoiceOpen(false)
    load()
  }

  // 登记菜单项
  const regMenuItems = (r: Contract): MenuProps['items'] => [
    { key: 'payment', label: '收款登记', onClick: () => openReg('payment', r) },
    { key: 'delivery', label: '发货登记', onClick: () => openReg('delivery', r) },
    { key: 'invoice', label: '开票登记', onClick: () => openReg('invoice', r) },
    { key: 'receivable', label: '应收款登记', onClick: () => openReg('receivable', r) }
  ]

  const openReg = (type: string, contract: Contract) => {
    setRegType(type)
    setRegContract(contract)
    regForm.resetFields()
    if (type === 'payment') {
      // 收款登记：加载已有收款记录并计算余额
      window.api.getPaymentRecords(contract.id).then(records => {
        setRegPayments(records)
        const paid = records.filter((p: any) => p.status === 'received').reduce((s, p) => s + (p.amount || 0), 0)
        const balance = (contract.contract_amount || 0) - paid
        regForm.setFieldsValue({
          payment_date: dayjs(),
          amount: balance > 0 ? Number(balance.toFixed(2)) : 0,
          payment_method: '电汇',
          installment_desc: contract.payment_terms || ''
        })
      })
    } else if (type === 'delivery') {
      // 发货登记：默认数量、桶数取「合同 − 已发货（已发货/已到货）」的剩余部分
      window.api.getDeliveryRecords(contract.id).then(records => {
        setRegDeliveries(records)
        const shipped = records.filter(d => d.status === 'shipped' || d.status === 'arrived')
        const remainQty = (contract.quantity || 0) - shipped.reduce((s, d) => s + (d.quantity || 0), 0)
        regForm.setFieldsValue({
          delivery_date: dayjs(),
          requested_delivery_date: contract.requested_delivery_date ? dayjs(contract.requested_delivery_date.length > 7 ? contract.requested_delivery_date : contract.requested_delivery_date + '-01') : null,
          quantity: remainQty > 0 ? Number(remainQty.toFixed(2)) : 0,
          actual_delivery_date: dayjs(),
          arrival_date: null
        })
      })
    } else if (type === 'invoice') {
      window.api.getSalesInvoicesByContract(contract.id).then(records => {
        setRegSalesInvoices(records)
        const d = remainingInvoiceDefaults(contract, records)
        regForm.setFieldsValue({
          invoice_date: dayjs(),
          invoice_amount: d.invoice_amount,
          payment_due_date: contract.payment_due_date ? dayjs(contract.payment_due_date) : null,
          invoice_barrels: d.invoice_barrels,
          invoice_net_weight_per_barrel: d.invoice_net_weight_per_barrel,
          invoice_quantity: d.invoice_quantity
        })
      })
    } else if (type === 'receivable') {
      regForm.setFieldsValue({
        payment_due_date: dayjs().add(30, 'day'),
        settlement_method: contract.settlement_method || '电汇'
      })
    }
    setRegModalOpen(true)
  }

  const handleRegSubmit = async () => {
    const values = await regForm.validateFields()
    if (!regContract) return
    const id = regContract.id

    if (regType === 'payment') {
      // 收款登记：与收款登记页一致，默认按已收款入账，报表和仪表盘才会计入
      await window.api.addPaymentRecord({
        ...values,
        payment_date: values.payment_date ? dayjs(values.payment_date).format('YYYY-MM-DD') : null,
        status: 'received',
        contract_id: id
      })
      message.success('收款登记成功')
    } else if (regType === 'delivery') {
      // 发货登记：状态按日期推断（与发货登记页一致）；桶数按数量 ÷ 每桶净重 换算
      const actual = values.actual_delivery_date ? dayjs(values.actual_delivery_date).format('YYYY-MM-DD') : null
      const arrival = values.arrival_date ? dayjs(values.arrival_date).format('YYYY-MM-DD') : null
      const nw = regContract.net_weight_per_barrel || 0
      await window.api.addDeliveryRecord({
        ...values,
        delivery_date: values.delivery_date ? dayjs(values.delivery_date).format('YYYY-MM-DD') : null,
        requested_delivery_date: values.requested_delivery_date ? dayjs(values.requested_delivery_date).format('YYYY-MM-DD') : null,
        actual_delivery_date: actual,
        arrival_date: arrival,
        status: arrival ? 'arrived' : (actual ? 'shipped' : 'pending'),
        barrels: nw > 0 ? Number((Number(values.quantity || 0) / nw).toFixed(2)) : 0,
        net_weight_per_barrel: nw,
        contract_id: id
      })
      message.success('发货登记成功')
    } else if (regType === 'invoice') {
      await window.api.addSalesInvoice({
        contract_id: id,
        invoice_date: values.invoice_date ? dayjs(values.invoice_date).format('YYYY-MM-DD') : null,
        invoice_number: values.invoice_number || '',
        invoice_amount: values.invoice_amount || 0,
        payment_due_date: values.payment_due_date ? dayjs(values.payment_due_date).format('YYYY-MM-DD') : null,
        invoice_barrels: values.invoice_barrels || 0,
        invoice_net_weight_per_barrel: values.invoice_net_weight_per_barrel || 0,
        invoice_quantity: values.invoice_quantity || 0,
        note: ''
      })
      message.success('开票登记成功（支持分批次开票）')
      const records = await window.api.getSalesInvoicesByContract(id)
      setRegSalesInvoices(records)
      const d = remainingInvoiceDefaults(regContract!, records)
      regForm.setFieldsValue({
        invoice_date: dayjs(),
        invoice_number: '',
        invoice_amount: d.invoice_amount,
        invoice_barrels: d.invoice_barrels,
        invoice_quantity: d.invoice_quantity
      })
      return
    } else if (regType === 'receivable') {
      // 应收款登记：更新应收款日期和结算方式
      await window.api.updateContract(id, {
        payment_due_date: values.payment_due_date ? dayjs(values.payment_due_date).format('YYYY-MM-DD') : null,
        settlement_method: values.settlement_method || ''
      })
      message.success('应收款登记成功')
    }
    setRegModalOpen(false)
    load()
  }

  const regModalTitle = () => {
    const map: Record<string, string> = {
      payment: '收款登记', delivery: '发货登记', invoice: '开票登记', receivable: '应收款登记'
    }
    return `${map[regType] || '登记'} - ${regContract?.contract_no || ''}`
  }

  // 列显示/隐藏控制
  const [hiddenCols, setHiddenCols] = useState<Set<string>>(new Set(['product_amount', 'freight', 'packaging_fee', 'discount', 'other_fee']))
  const toggleCol = (key: string) => {
    setHiddenCols(prev => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  // 列分组定义（用于选择器）
  const colGroups: { group: string; items: { key: string; label: string }[] }[] = [
    { group: '基础信息', items: [
      { key: 'contract_no', label: '合同编号' },
      { key: 'contract_date', label: '签订日期' },
      { key: 'customer_name', label: '单位名称' },
      { key: 'product_name', label: '品名' },
    ]},
    { group: '规格与单价', items: [
      { key: 'barrels', label: '桶数' },
      { key: 'net_weight_per_barrel', label: '净重/桶' },
      { key: 'quantity', label: '数量(kg)' },
      { key: 'unit_price_per_barrel', label: '桶单价' },
      { key: 'unit_price_per_kg', label: '公斤单价' },
      { key: 'product_amount', label: '产品金额' },
    ]},
    { group: '费用明细', items: [
      { key: 'freight', label: '运费' },
      { key: 'packaging_fee', label: '包装费' },
      { key: 'discount', label: '折扣' },
      { key: 'other_fee', label: '其他费' },
      { key: 'contract_amount', label: '合同款' },
    ]},
    { group: '发货信息', items: [
      { key: 'requested_delivery_date', label: '要求发货' },
      { key: 'actual_delivery_date', label: '实际发货' },
      { key: 'arrival_date', label: '到货日期' },
    ]},
    { group: '开票信息', items: [
      { key: 'invoice_date', label: '开票日期' },
      { key: 'invoice_number', label: '数电票号' },
      { key: 'invoice_amount', label: '开票金额' },
      { key: 'payment_due_date', label: '应收款日期' },
    ]},
    { group: '收款信息', items: [
      { key: 'payment_received_date', label: '到款日期' },
      { key: 'agreed_acceptance_amount', label: '约定承兑' },
      { key: 'discount_after', label: '折现后待收' },
    ]},
    { group: '其他', items: [
      { key: 'status', label: '状态' },
      { key: 'notes', label: '备注' },
    ]}
  ]

  const allColumns = [
    { key: 'idx', title: '序号', width: 50, render: (_: any, __: any, idx: number) => idx + 1 },
    { key: 'contract_no', title: '合同编号', dataIndex: 'contract_no', width: 120 },
    { key: 'contract_date', title: '签订日期', dataIndex: 'contract_date', width: 100 },
    { key: 'customer_name', title: '单位名称', dataIndex: 'customer_name', width: 160 },
    { key: 'product_name', title: '品名', dataIndex: 'product_name', width: 120,
      render: (v: string, r: Contract) => (r.items && r.items.length > 1) ? `${v || ''} 等${r.items.length}项` : (v || '-') },
    { key: 'barrels', title: '桶数', dataIndex: 'barrels', width: 70, align: 'right' as const },
    { key: 'net_weight_per_barrel', title: '净重/桶', dataIndex: 'net_weight_per_barrel', width: 90, align: 'right' as const },
    { key: 'quantity', title: '数量(kg)', dataIndex: 'quantity', width: 90, align: 'right' as const, render: (v: number) => v?.toFixed(2) },
    { key: 'unit_price_per_barrel', title: '桶单价', dataIndex: 'unit_price_per_barrel', width: 90, align: 'right' as const,
      render: (v: number) => v ? v.toLocaleString(undefined, { minimumFractionDigits: 2 }) : '-' },
    { key: 'unit_price_per_kg', title: '公斤单价', dataIndex: 'unit_price_per_kg', width: 100, align: 'right' as const,
      render: (v: number) => v ? v.toLocaleString(undefined, { minimumFractionDigits: 4 }) : '-' },
    { key: 'product_amount', title: '产品金额（元）', dataIndex: 'product_amount', width: 110, align: 'right' as const,
      render: (v: number) => v ? v.toLocaleString(undefined, { minimumFractionDigits: 2 }) : '-' },
    { key: 'freight', title: '运费（元）', dataIndex: 'freight', width: 80, align: 'right' as const,
      render: (v: number) => v ? v.toLocaleString(undefined, { minimumFractionDigits: 2 }) : '-' },
    { key: 'packaging_fee', title: '包装费（元）', dataIndex: 'packaging_fee', width: 80, align: 'right' as const,
      render: (v: number) => v ? v.toLocaleString(undefined, { minimumFractionDigits: 2 }) : '-' },
    { key: 'discount', title: '折扣（元）', dataIndex: 'discount', width: 80, align: 'right' as const,
      render: (v: number) => v ? v.toLocaleString(undefined, { minimumFractionDigits: 2 }) : '-' },
    { key: 'other_fee', title: '其他费', dataIndex: 'other_fee', width: 80, align: 'right' as const,
      render: (v: number) => v ? v.toLocaleString(undefined, { minimumFractionDigits: 2 }) : '-' },
    { key: 'contract_amount', title: '合同款（元）', dataIndex: 'contract_amount', width: 120, align: 'right' as const,
      render: (v: number) => v?.toLocaleString(undefined, { minimumFractionDigits: 2 }) },
    { key: 'requested_delivery_date', title: '要求发货', dataIndex: 'requested_delivery_date', width: 100,
      render: (v: string) => v || '-' },
    { key: 'actual_delivery_date', title: '实际发货', dataIndex: 'actual_delivery_date', width: 100,
      render: (v: string) => v || '-' },
    { key: 'arrival_date', title: '到货日期', dataIndex: 'arrival_date', width: 100,
      render: (v: string) => v || '-' },
    { key: 'invoice_date', title: '开票日期', dataIndex: 'invoice_date', width: 100,
      render: (v: string) => v || '-' },
    { key: 'invoice_number', title: '数电票号', dataIndex: 'invoice_number', width: 160,
      render: (v: string) => v || '-' },
    { key: 'invoice_amount', title: '开票金额（元）', dataIndex: 'invoice_amount', width: 110, align: 'right' as const,
      render: (v: number) => v ? v.toLocaleString(undefined, { minimumFractionDigits: 2 }) : '-' },
    { key: 'payment_due_date', title: '应收款日期', dataIndex: 'payment_due_date', width: 100,
      render: (v: string) => v || '-' },
    { key: 'payment_received_date', title: '到款日期', dataIndex: 'payment_received_date', width: 100,
      render: (v: string) => v || '-' },
    { key: 'agreed_acceptance_amount', title: '约定承兑（元）', dataIndex: 'agreed_acceptance_amount', width: 110, align: 'right' as const,
      render: (v: number) => v ? v.toLocaleString(undefined, { minimumFractionDigits: 2 }) : '-' },
    { key: 'discount_after', title: '折现后待收（元）', width: 110, align: 'right' as const,
      render: (_: any, r: Contract) => {
        const v = r.agreed_acceptance_amount || 0
        const rate = r.discount_rate ?? 0.01
        return v > 0 ? <span style={{ color: '#C77C1E' }}>{(v * (1 - rate)).toFixed(2)}</span> : '-'
      } },
    { key: 'status', title: '状态', width: 100,
      render: (_: any, r: Contract) => {
        const tags = []
        if (r.is_overdue) tags.push(<Tag color="red" key="o">逾期</Tag>)
        if (r.is_completed) tags.push(<Tag color="green" key="c">完成</Tag>)
        if (!r.actual_delivery_date) tags.push(<Tag color="orange" key="d">未发货</Tag>)
        else if (!r.invoice_date) tags.push(<Tag color="blue" key="i">未开票</Tag>)
        return tags.length ? tags : <Tag>进行中</Tag>
      } },
    { key: 'notes', title: '备注', dataIndex: 'notes', width: 150, ellipsis: true,
      render: (v: string) => v || '-' },
  ]

  // 根据隐藏设置过滤列（序号、状态、操作始终显示）
  const columns = allColumns.filter(c => !hiddenCols.has(c.key as string))
  const totalColWidth = columns.reduce((s, c) => s + (c.width || 100), 0)

  // 列选择器面板
  const colSelectorContent = (
    <div style={{ width: 320, maxHeight: 400, overflowY: 'auto' }}>
      <div style={{ marginBottom: 8, paddingBottom: 8, borderBottom: '1px solid #f0f0f0', display: 'flex', justifyContent: 'space-between' }}>
        <Space size="small">
          <a onClick={() => setHiddenCols(new Set())}>全选</a>
          <a onClick={() => setHiddenCols(new Set(colGroups.flatMap(g => g.items.map(i => i.key))))}>全不选</a>
        </Space>
        <a onClick={() => setHiddenCols(new Set(['product_amount', 'freight', 'packaging_fee', 'discount', 'other_fee']))}>默认</a>
      </div>
      {colGroups.map(g => (
        <div key={g.group} style={{ marginBottom: 8 }}>
          <div style={{ fontWeight: 600, fontSize: 12, color: '#999', marginBottom: 4 }}>{g.group}</div>
          <Row>
            {g.items.map(item => (
              <Col span={12} key={item.key}>
                <Checkbox checked={!hiddenCols.has(item.key)} onChange={() => toggleCol(item.key)}>{item.label}</Checkbox>
              </Col>
            ))}
          </Row>
        </div>
      ))}
    </div>
  )

  // 操作列始终显示（不参与隐藏）
  const actionColumn = {
    key: 'action', title: '操作', width: 220,
    render: (_: any, r: Contract) => (
      <Space size="small">
        <Button size="small" type="primary" onClick={() => handleQuickInvoice(r)}>快速开票</Button>
        <Dropdown menu={{ items: regMenuItems(r) }} trigger={['click']}>
          <Button size="small" ghost>登记</Button>
        </Dropdown>
        <Button size="small" icon={<EditOutlined />} onClick={() => handleEdit(r)} />
        <Popconfirm title="确定删除？删除后关联的收款记录也会删除" onConfirm={() => handleDelete(r.id)}>
          <Button size="small" danger icon={<DeleteOutlined />} />
        </Popconfirm>
      </Space>
    )
  }

  const columnsWithAction = withSorters([...columns, actionColumn])

  return (
    <div>
      <Space style={{ marginBottom: 16 }} wrap>
        <Input prefix={<SearchOutlined />} placeholder="搜索合同编号/客户/产品" value={keyword}
          onChange={e => setKeyword(e.target.value)} style={{ width: 250 }} allowClear />
        <RangePicker value={dateRange} onChange={(v) => setDateRange(v as any)} />
        <Select value={statusFilter} onChange={setStatusFilter} style={{ width: 150 }}
          options={[
            { label: '全部', value: 'all' },
            { label: '未完成', value: 'uncompleted' },
            { label: '未发货', value: 'undelivered' },
            { label: '已发货未开票', value: 'delivered_uninvoiced' },
            { label: '已开票未收款', value: 'invoiced_unpaid' },
            { label: '已完成', value: 'completed' }
          ]} />
        <Button type="primary" icon={<PlusOutlined />} onClick={handleAdd}>新增合同</Button>
        <Button icon={<FileTextOutlined />} onClick={() => navigate('/reports')}>报表中心</Button>
        <Button icon={<ImportOutlined />} loading={importLoading} onClick={handleImport}>导入Excel</Button>
        <Button icon={<ExportOutlined />} loading={exportLoading} onClick={handleExport}>导出Excel</Button>
        <Button icon={<FileTextOutlined />} onClick={handleExportTemplate}>导出模板</Button>
        <Button icon={<ReloadOutlined />} loading={loading} onClick={load}>刷新</Button>
        <Popover content={colSelectorContent} title="列显示设置" trigger="click" placement="bottomRight">
          <Button icon={<SettingOutlined />}>列设置</Button>
        </Popover>
      </Space>

      <BatchDeleteBar
        count={selectedRowKeys.length}
        onDelete={handleBatchDelete}
        onClear={clearSelection}
        loading={batchDeleting}
        entityName="个合同"
      />

      <Table columns={columnsWithAction as any} dataSource={data} rowKey="id" loading={loading} size="small"
        scroll={{ x: 'max-content' }}
        pagination={{ pageSize: 20, showTotal: (t) => `共 ${t} 条` }}
        rowClassName={(r) => `${r.is_overdue ? 'overdue-row ' : ''}${isSelected(r.id) ? 'row-selected' : ''}`}
        onRow={(r) => ({
          onClick: (e) => {
            // 点击操作按钮/链接时不触发选中
            const target = e.target as HTMLElement
            if (target.closest('button') || target.closest('a') || target.closest('.ant-popover')) return
            toggleRow(r.id)
          }
        })} />

      <Drawer title={editing ? '编辑合同' : '新增合同'} open={drawerOpen} onClose={() => setDrawerOpen(false)}
        width={960} extra={<Space>
          <Button onClick={() => setDrawerOpen(false)}>取消</Button>
          <Button type="primary" onClick={handleSubmit}>保存</Button>
        </Space>}>
        <Form form={form} layout="vertical" onValuesChange={() => recalcTotal()}>
          <Divider orientation="left">基本信息</Divider>
          <Row gutter={16}>
            <Col span={8}>
              <Form.Item name="contract_no" label="合同编号"><Input /></Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="contract_date" label="签订日期"><DatePicker style={{ width: '100%' }} /></Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="customer_id" label="客户" rules={[{ required: true, message: '请选择客户' }]}>
                <Select showSearch optionFilterProp="label"
                  options={customers.map(c => ({ label: c.name, value: c.id }))}
                  onChange={handleCustomerChange} />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={16}>
            <Col span={8}>
              <Form.Item name="contact_person" label="联系人"><Input /></Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="phone" label="电话"><Input /></Form.Item>
            </Col>
          </Row>

          <Divider orientation="left">产品明细</Divider>
          <Form.List name="items">
            {(fields, { add, remove }) => (
              <>
                {fields.map((field, index) => (
                  <div key={field.key} style={{ border: '1px solid #f0f0f0', borderRadius: 6, padding: '12px 12px 0', marginBottom: 12 }}>
                    <Row gutter={12}>
                      <Col span={8}>
                        <Form.Item name={[field.name, 'product_id']} label="产品" rules={[{ required: true, message: '请选择产品' }]}>
                          <Select showSearch optionFilterProp="label"
                            options={products.map(p => ({ label: p.name, value: p.id }))}
                            onChange={(v) => handleItemProductChange(index, v)} />
                        </Form.Item>
                      </Col>
                      <Col span={8}>
                        <Form.Item name={[field.name, 'spec']} label="规格型号"><Input /></Form.Item>
                      </Col>
                      <Col span={8}>
                        <Form.Item name={[field.name, 'maker']} label="生产厂家"><Input /></Form.Item>
                      </Col>
                    </Row>
                    <Row gutter={12}>
                      <Col span={4}>
                        <Form.Item name={[field.name, 'supply_unit']} label="供货单位">
                          <Select options={[
                            { label: '公斤', value: 'kg' },
                            { label: '桶', value: 'barrel' }
                          ]} onChange={() => calcItem(index, {})} />
                        </Form.Item>
                      </Col>
                      <Col span={3}>
                        <Form.Item name={[field.name, 'barrels']} label="桶数"><InputNumber style={{ width: '100%' }} precision={0} onChange={() => calcItem(index, {})} /></Form.Item>
                      </Col>
                      <Col span={3}>
                        <Form.Item name={[field.name, 'net_weight_per_barrel']} label="每桶净重(kg)"><InputNumber style={{ width: '100%' }} precision={2} onChange={(v) => calcItem(index, { net_weight_per_barrel: v })} /></Form.Item>
                      </Col>
                      <Col span={3}>
                        <Form.Item name={[field.name, 'quantity']} label="数量(kg)" tooltip="有桶数和净重时自动计算；散装可直接填写"><InputNumber style={{ width: '100%' }} precision={2} onChange={() => calcItem(index, {})} /></Form.Item>
                      </Col>
                      <Col span={3}>
                        <Form.Item name={[field.name, 'unit_price_per_kg']} label="单价(元/kg)"><InputNumber style={{ width: '100%' }} precision={4} onChange={(v) => calcItem(index, { unit_price_per_kg: v })} /></Form.Item>
                      </Col>
                      <Col span={3}>
                        <Form.Item name={[field.name, 'unit_price_per_barrel']} label="单价(元/桶)"><InputNumber style={{ width: '100%' }} precision={2} onChange={(v) => calcItem(index, { unit_price_per_barrel: v })} /></Form.Item>
                      </Col>
                      <Col span={4}>
                        <Form.Item name={[field.name, 'product_amount']} label="产品金额"><InputNumber style={{ width: '100%' }} precision={2} onChange={(v) => calcItem(index, { product_amount: v })} /></Form.Item>
                      </Col>
                      <Col span={1} style={{ display: 'flex', alignItems: 'center', paddingTop: 26 }}>
                        {fields.length > 1 && (
                          <Button type="text" danger icon={<MinusCircleOutlined />}
                            onClick={() => { remove(field.name); setTimeout(() => recalcTotal(), 0) }} />
                        )}
                      </Col>
                    </Row>
                    <Row gutter={12}>
                      <Col span={24}>
                        <Form.Item name={[field.name, 'note']} label="备注"><Input style={{ width: '100%' }} /></Form.Item>
                      </Col>
                    </Row>
                  </div>
                ))}
                <Button type="dashed" block icon={<PlusOutlined />} onClick={() => add(emptyItem())}>
                  增加产品行
                </Button>
              </>
            )}
          </Form.List>
          <Row gutter={16} style={{ marginTop: 12 }}>
            <Col span={8}>
              <Form.Item name="contract_amount" label="合同款总额"><InputNumber style={{ width: '100%' }} precision={2} disabled /></Form.Item>
            </Col>
            <Col span={16}>
              <div style={{ fontSize: 12, color: '#999', paddingTop: 30 }}>
                提示：在每个产品行输入桶数、净重后，可直接填写"产品金额"自动反算单价，或填写单价自动算金额
              </div>
            </Col>
          </Row>

          <Divider orientation="left">费用明细</Divider>
          <Row gutter={16}>
            <Col span={6}><Form.Item name="freight" label="运费"><InputNumber style={{ width: '100%' }} precision={2} /></Form.Item></Col>
            <Col span={6}><Form.Item name="packaging_fee" label="包装费"><InputNumber style={{ width: '100%' }} precision={2} /></Form.Item></Col>
            <Col span={6}><Form.Item name="discount" label="优惠"><InputNumber style={{ width: '100%' }} precision={2} /></Form.Item></Col>
            <Col span={6}><Form.Item name="other_fee" label="其他"><InputNumber style={{ width: '100%' }} precision={2} /></Form.Item></Col>
          </Row>

          <Divider orientation="left">
            <Space>
              <span>发货信息</span>
              <Button size="small" type="link" onClick={() => { setDrawerOpen(false); navigate('/deliveries') }}>前往发货记录填写</Button>
            </Space>
          </Divider>
          <Row gutter={16}>
            <Col span={8}><Form.Item name="requested_delivery_date" label="要求发货日期" tooltip="由发货登记同步，不可直接修改">
              <DatePicker style={{ width: '100%' }} disabled />
            </Form.Item></Col>
            <Col span={8}><Form.Item name="actual_delivery_date" label="实际发货日期"><DatePicker style={{ width: '100%' }} disabled /></Form.Item></Col>
            <Col span={8}><Form.Item name="arrival_date" label="到货日期"><DatePicker style={{ width: '100%' }} disabled /></Form.Item></Col>
          </Row>

          <Divider orientation="left">
            <Space>
              <span>开票信息（支持分批次开票）</span>
              <Button size="small" type="link" onClick={() => { setDrawerOpen(false); navigate('/invoices') }}>前往开票登记填写</Button>
            </Space>
          </Divider>
          {drawerSalesInvoices.length > 0 ? (
            <div style={{ marginBottom: 8 }}>
              <Table
                dataSource={drawerSalesInvoices}
                rowKey="id"
                size="small"
                pagination={false}
                columns={[
                  { title: '批次', dataIndex: 'batch_no', width: 100, render: (v: string) => <Tag color="purple">{v}</Tag> },
                  { title: '开票日期', dataIndex: 'invoice_date', width: 100 },
                  { title: '票号', dataIndex: 'invoice_number', width: 160, ellipsis: true },
                  { title: '金额（元）', dataIndex: 'invoice_amount', width: 110, align: 'right' as const, render: (v: number) => <span style={{ color: '#3A6EA5' }}>¥{(v||0).toLocaleString(undefined,{minimumFractionDigits:2})}</span> },
                  { title: '到期日', dataIndex: 'payment_due_date', width: 100 }
                ]}
              />
              <div style={{ marginTop: 4, textAlign: 'right', fontSize: 12 }}>
                已开票合计：<b style={{ color: '#3A6EA5' }}>¥{drawerSalesInvoices.reduce((s, r) => s + (r.invoice_amount||0), 0).toLocaleString(undefined,{minimumFractionDigits:2})}</b>
                {' / '}合同总额：¥{(editing?.contract_amount||0).toLocaleString(undefined,{minimumFractionDigits:2})}
              </div>
            </div>
          ) : (
            <div style={{ padding: 12, background: '#fff7e6', borderRadius: 4, marginBottom: 8, fontSize: 12, color: '#A8651A' }}>
              暂无开票记录，请使用"快速开票"或前往开票登记页填写。
            </div>
          )}

          <Divider orientation="left">
            <Space>
              <span>收款信息</span>
              <Button size="small" type="link" onClick={() => { setDrawerOpen(false); navigate('/payments') }}>前往收款记录填写</Button>
            </Space>
          </Divider>
          <Row gutter={16}>
            <Col span={8}><Form.Item name="payment_due_date" label="应收款日期"><DatePicker style={{ width: '100%' }} disabled /></Form.Item></Col>
            <Col span={8}><Form.Item name="payment_received_date" label="到款日期"><DatePicker style={{ width: '100%' }} disabled /></Form.Item></Col>
            <Col span={8}><Form.Item name="settlement_method" label="结算方式"><Input placeholder="如: 电汇/承兑" disabled /></Form.Item></Col>
          </Row>
          <Form.Item name="payment_terms" label="付款方式（如: 预付30%, 发货款65%, 质保5%）">
            <TextArea rows={2} />
          </Form.Item>

          <Divider orientation="left">状态</Divider>
          <Row gutter={16}>
            <Col span={6}>
              <Form.Item name="is_overdue" label="逾期" valuePropName="checked"
                tooltip="系统自动判断：应收款日期已过、未完结且未收清即为逾期">
                <Checkbox disabled>逾期（自动）</Checkbox>
              </Form.Item>
            </Col>
            <Col span={6}>
              <Form.Item name="is_completed" label="完结" valuePropName="checked">
                <Checkbox>标记为已完结</Checkbox>
              </Form.Item>
            </Col>
            <Col span={6}>
              <Form.Item name="agreed_acceptance_amount" label="合同约定收承兑">
                <InputNumber style={{ width: '100%' }} precision={2} min={0} />
              </Form.Item>
            </Col>
            <Col span={6}>
              <Form.Item label="折现1%后待收">
                <Form.Item shouldUpdate noStyle>
                  {() => {
                    const v = form.getFieldValue('agreed_acceptance_amount') || 0
                    return <span style={{ fontWeight: 600 }}>¥ {(v * 0.99).toFixed(2)}</span>
                  }}
                </Form.Item>
              </Form.Item>
            </Col>
          </Row>

          <Divider orientation="left">备注</Divider>
          <Form.Item name="notes" label="备注"><TextArea rows={3} /></Form.Item>
        </Form>
      </Drawer>

      <Modal title="导入结果" open={!!importResult} onCancel={() => setImportResult(null)}
        onOk={() => setImportResult(null)} okText="确定" width={560}>
        {importResult && (
          <div>
            <p>公司：{importResult.contracts?.company || importResult.payments?.company || '未知'}</p>
            <p>合同导入：新增 <b style={{ color: '#2E8B57' }}>{importResult.contracts?.imported || 0}</b> 条，
              跳过 <b style={{ color: '#B8860B' }}>{importResult.contracts?.skipped || 0}</b> 条</p>
            <p>收款导入：新增 <b style={{ color: '#2E8B57' }}>{importResult.payments?.imported || 0}</b> 条，
              跳过 <b style={{ color: '#B8860B' }}>{importResult.payments?.skipped || 0}</b> 条</p>
            {(() => {
              const allErrors = [
                ...(importResult.contracts?.errors || []).map((e: any) => ({ ...e, type: '合同' })),
                ...(importResult.payments?.errors || []).map((e: any) => ({ ...e, type: '收款' }))
              ]
              if (allErrors.length > 0) {
                return (
                  <>
                    <p style={{ color: '#C9483B' }}>错误 {allErrors.length} 条：</p>
                    <div style={{ maxHeight: 200, overflow: 'auto', background: '#fafafa', padding: 8 }}>
                      {allErrors.map((e: any, i: number) => (
                        <div key={i} style={{ color: '#C9483B', fontSize: 12 }}>
                          [{e.type}] 第 {e.row} 行：{e.error}
                        </div>
                      ))}
                    </div>
                  </>
                )
              }
              return null
            })()}
          </div>
        )}
      </Modal>

      {/* 快捷登记 Modal */}
      <Modal title={regModalTitle()} open={regModalOpen}
        onOk={handleRegSubmit} onCancel={() => setRegModalOpen(false)}
        okText="保存登记" cancelText="取消" width={500}>
        {regContract && (
          <div style={{ marginBottom: 16, padding: 12, background: '#fafafa', borderRadius: 4 }}>
            <Space size="large">
              <span>客户：<b>{regContract.customer_name}</b></span>
              <span>产品：<b>{regContract.product_name}</b></span>
              <span>合同款：<b>¥{(regContract.contract_amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</b></span>
            </Space>
          </div>
        )}
        <Form form={regForm} layout="vertical">
          {regType === 'payment' && (
            <>
              {regPayments.length > 0 && (
                <div style={{ marginBottom: 12 }}>
                  <p style={{ marginBottom: 4, color: '#666' }}>已收记录：</p>
                  {regPayments.map(p => (
                    <div key={p.id} style={{ fontSize: 12, color: '#999' }}>
                      {p.payment_date} | ¥{(p.amount || 0).toFixed(2)} | {p.payment_method} | {p.installment_desc || '-'}
                    </div>
                  ))}
                </div>
              )}
              <Row gutter={16}>
                <Col span={12}>
                  <Form.Item name="payment_date" label="收款日期" rules={[{ required: true }]}>
                    <DatePicker style={{ width: '100%' }} />
                  </Form.Item>
                </Col>
                <Col span={12}>
                  <Form.Item name="amount" label="应收款金额" rules={[{ required: true }]}>
                    <InputNumber style={{ width: '100%' }} precision={2} min={0} />
                  </Form.Item>
                </Col>
              </Row>
              <Row gutter={16}>
                <Col span={12}>
                  <Form.Item name="payment_method" label="收款方式">
                    <Select options={[{ label: '电汇', value: '电汇' }, { label: '承兑', value: '承兑' }]} />
                  </Form.Item>
                </Col>
                <Col span={12}>
                  <Form.Item name="installment_desc" label="期次说明">
                    <Input placeholder="如: 预付30%" />
                  </Form.Item>
                </Col>
              </Row>
              <Form.Item name="note" label="备注"><Input /></Form.Item>
            </>
          )}
          {regType === 'delivery' && (
            <>
              {regDeliveries.length > 0 && (
                <div style={{ marginBottom: 12 }}>
                  <p style={{ marginBottom: 4, color: '#666' }}>已发记录：</p>
                  {regDeliveries.map(d => (
                    <div key={d.id} style={{ fontSize: 12, color: '#999' }}>
                      {d.delivery_date} | 数量: {(d.quantity || 0).toFixed(2)}kg | 要求发货: {d.requested_delivery_date || '-'} | 发货: {d.actual_delivery_date || '-'} | 到货: {d.arrival_date || '-'}
                    </div>
                  ))}
                </div>
              )}
              <Row gutter={16}>
                <Col span={12}>
                  <Form.Item name="delivery_date" label="登记日期" rules={[{ required: true }]}>
                    <DatePicker style={{ width: '100%' }} />
                  </Form.Item>
                </Col>
                <Col span={12}>
                  <Form.Item name="requested_delivery_date" label="要求发货日期">
                    <DatePicker style={{ width: '100%' }} />
                  </Form.Item>
                </Col>
              </Row>
              <Row gutter={16}>
                <Col span={12}>
                  <Form.Item name="quantity" label="发货数量(kg)" rules={[{ required: true }]}>
                    <InputNumber style={{ width: '100%' }} precision={2} min={0} />
                  </Form.Item>
                </Col>
                <Col span={12}>
                  <Form.Item name="actual_delivery_date" label="实际发货日期" rules={[{ required: true }]}>
                    <DatePicker style={{ width: '100%' }} />
                  </Form.Item>
                </Col>
              </Row>
              <Form.Item name="arrival_date" label="到货日期">
                <DatePicker style={{ width: '100%' }} />
              </Form.Item>
              <Form.Item name="note" label="备注"><Input /></Form.Item>
            </>
          )}
          {regType === 'invoice' && (
            <>
              {regSalesInvoices.length > 0 && (
                <div style={{ marginBottom: 12, padding: 8, background: '#f6ffed', borderRadius: 4, fontSize: 12 }}>
                  <div style={{ marginBottom: 4, fontWeight: 'bold', color: '#2E8B57' }}>已开票记录 ({regSalesInvoices.length}批)：</div>
                  {regSalesInvoices.map((inv, i) => (
                    <div key={inv.id} style={{ marginLeft: 8 }}>
                      第{i+1}批：{inv.invoice_date} | ¥{(inv.invoice_amount||0).toLocaleString(undefined,{minimumFractionDigits:2})} | {inv.invoice_number || '无票号'}
                    </div>
                  ))}
                  <div style={{ marginTop: 4, fontWeight: 'bold' }}>
                    已开票合计：¥{regSalesInvoices.reduce((s, r) => s + (r.invoice_amount||0), 0).toLocaleString(undefined,{minimumFractionDigits:2})}
                    {' / '}合同总额：¥{(regContract?.contract_amount||0).toLocaleString(undefined,{minimumFractionDigits:2})}
                    {' / '}剩余未开：<span style={{ color: '#C77C1E' }}>¥{Math.max(0, (regContract?.contract_amount||0) - regSalesInvoices.reduce((s, r) => s + (r.invoice_amount||0), 0)).toLocaleString(undefined,{minimumFractionDigits:2})}</span>
                  </div>
                </div>
              )}
              <Row gutter={16}>
                <Col span={8}>
                  <Form.Item name="invoice_barrels" label="开票桶数">
                    <InputNumber style={{ width: '100%' }} precision={2} min={0} />
                  </Form.Item>
                </Col>
                <Col span={8}>
                  <Form.Item name="invoice_net_weight_per_barrel" label="每桶净重(kg)">
                    <InputNumber style={{ width: '100%' }} precision={2} min={0} />
                  </Form.Item>
                </Col>
                <Col span={8}>
                  <Form.Item name="invoice_quantity" label="开票数量(kg)">
                    <InputNumber style={{ width: '100%' }} precision={2} min={0} />
                  </Form.Item>
                </Col>
              </Row>
              <Row gutter={16}>
                <Col span={12}>
                  <Form.Item name="invoice_date" label="开票日期" rules={[{ required: true }]}>
                    <DatePicker style={{ width: '100%' }} />
                  </Form.Item>
                </Col>
                <Col span={12}>
                  <Form.Item name="payment_due_date" label="应收款到期日">
                    <DatePicker style={{ width: '100%' }} />
                  </Form.Item>
                </Col>
              </Row>
              <Form.Item name="invoice_number" label="数电票号" rules={[{ required: true, message: '请输入数电票号' }]}>
                <Input placeholder="如: 26322000005044891036" />
              </Form.Item>
              <Form.Item name="invoice_amount" label="开票金额" rules={[{ required: true }]}>
                <InputNumber style={{ width: '100%' }} precision={2} min={0} />
              </Form.Item>
            </>
          )}
          {regType === 'receivable' && (
            <Row gutter={16}>
              <Col span={12}>
                <Form.Item name="payment_due_date" label="应收款日期" rules={[{ required: true }]}>
                  <DatePicker style={{ width: '100%' }} />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item name="settlement_method" label="结算方式">
                  <Select options={[
                    { label: '电汇', value: '电汇' },
                    { label: '承兑', value: '承兑' },
                    { label: '电汇+承兑', value: '电汇+承兑' }
                  ]} />
                </Form.Item>
              </Col>
            </Row>
          )}
        </Form>
      </Modal>

      {/* 快速开票 Modal */}
      <Modal title="快速开票（支持分批次）" open={quickInvoiceOpen}
        onOk={handleQuickInvoiceSubmit} onCancel={() => setQuickInvoiceOpen(false)}
        okText="保存" cancelText="取消" width={560}>
        {quickInvoiceContract && (
          <div style={{ marginBottom: 16, padding: 12, background: '#fafafa', borderRadius: 4 }}>
            <Space size="large" wrap>
              <span>客户：<b>{quickInvoiceContract.customer_name}</b></span>
              <span>品名：<b>{quickInvoiceContract.product_name}</b></span>
              <span>合同款：<b>¥{(quickInvoiceContract.contract_amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</b></span>
            </Space>
            {quickInvoicedTotal > 0 && (
              <div style={{ marginTop: 8, fontSize: 12, color: '#666' }}>
                已开票：<span style={{ color: '#3A6EA5' }}>¥{quickInvoicedTotal.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                {'  '}剩余未开：<span style={{ color: '#C77C1E' }}>¥{Math.max(0, (quickInvoiceContract.contract_amount || 0) - quickInvoicedTotal).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
              </div>
            )}
          </div>
        )}
        <Form form={quickInvoiceForm} layout="vertical">
          <Row gutter={16}>
            <Col span={8}>
              <Form.Item name="invoice_barrels" label="开票桶数">
                <InputNumber style={{ width: '100%' }} precision={2} min={0} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="invoice_net_weight_per_barrel" label="每桶净重(kg)">
                <InputNumber style={{ width: '100%' }} precision={2} min={0} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="invoice_quantity" label="开票数量(kg)">
                <InputNumber style={{ width: '100%' }} precision={2} min={0} />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item name="invoice_date" label="开票日期" rules={[{ required: true }]}>
                <DatePicker style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="payment_due_date" label="应收款到期日">
                <DatePicker style={{ width: '100%' }} />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item name="invoice_amount" label="开票金额" rules={[{ required: true }]}>
                <InputNumber style={{ width: '100%' }} precision={2} min={0} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="invoice_number" label="数电票号" rules={[{ required: true, message: '请输入数电票号' }]}>
                <Input placeholder="如: 26322000005044891036" />
              </Form.Item>
            </Col>
          </Row>
        </Form>
      </Modal>
    </div>
  )
}
