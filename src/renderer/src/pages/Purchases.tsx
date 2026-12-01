import { useState, useEffect } from 'react'
import {
  Table, Button, Modal, Drawer, Form, Input, InputNumber, Select, DatePicker,
  Space, message, Popconfirm, Tag, Row, Col, Card, Statistic, Tabs, Divider, Descriptions, Checkbox
} from 'antd'
import {
  PlusOutlined, EditOutlined, DeleteOutlined, SearchOutlined,
  ImportOutlined, EyeOutlined, ReloadOutlined, ArrowUpOutlined, ArrowDownOutlined, MinusCircleOutlined
} from '@ant-design/icons'
import { useCompany } from '../App'
import { Purchase, PurchasePayment, PurchaseReturn, Supplier, Product, Inventory as InventoryType, StockMovement, PurchaseReceiptRecord } from '@shared/types'
import dayjs from 'dayjs'
import { useColumnVisibility, ColumnSettingsButton, type ColGroup } from '../components/ColumnSettings'
import { useRowSelection, BatchDeleteBar } from '../components/RowSelection'

const { TextArea } = Input
const { RangePicker } = DatePicker

// 状态映射
const STATUS_MAP: Record<string, { text: string; color: string }> = {
  pending: { text: '待入库', color: 'gold' },
  partial: { text: '部分入库', color: 'blue' },
  completed: { text: '已入库', color: 'green' },
  returned: { text: '已退货', color: 'red' }
}

// 质检结果映射
const QC_MAP: Record<string, { text: string; color: string }> = {
  pending: { text: '待检', color: 'orange' },
  pass: { text: '合格', color: 'green' },
  fail: { text: '不合格', color: 'red' }
}

// 关联类型映射
const refTypeMap: Record<string, string> = { purchase: '采购', sale: '销售', manual: '手动' }

export default function Purchases() {
  const { currentCompany } = useCompany()

  // 采购单状态
  const [data, setData] = useState<Purchase[]>([])
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [loading, setLoading] = useState(false)
  const [keyword, setKeyword] = useState('')
  const [statusFilter, setStatusFilter] = useState<string>('all')
  const [stats, setStats] = useState({ totalPurchaseAmount: 0, totalPaidAmount: 0, unpaidAmount: 0, pendingPurchaseCount: 0 })
  const { selectedRowKeys, toggleRow, clearSelection, isSelected } = useRowSelection()

  // 新增/编辑采购单
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [editing, setEditing] = useState<Purchase | null>(null)
  const [form] = Form.useForm()
  const formItems = Form.useWatch('items', form) as any[] | undefined
  const totalProductAmount = (formItems || []).reduce((s, it) => s + Number(it?.product_amount || 0), 0)

  // 入库
  const [inboundOpen, setInboundOpen] = useState(false)
  const [inboundPurchase, setInboundPurchase] = useState<Purchase | null>(null)
  const [inboundForm] = Form.useForm()

  // 详情
  const [detailOpen, setDetailOpen] = useState(false)
  const [detailPurchase, setDetailPurchase] = useState<Purchase | null>(null)
  const [payments, setPayments] = useState<PurchasePayment[]>([])
  const [returns, setReturns] = useState<PurchaseReturn[]>([])
  const [receiptRecords, setReceiptRecords] = useState<PurchaseReceiptRecord[]>([])
  const [activeTab, setActiveTab] = useState('payments')

  // 付款/退货 Modal
  const [paymentModalOpen, setPaymentModalOpen] = useState(false)
  const [paymentForm] = Form.useForm()
  const [returnModalOpen, setReturnModalOpen] = useState(false)
  const [returnForm] = Form.useForm()

  // 收货批次 Modal
  const [receiptModalOpen, setReceiptModalOpen] = useState(false)
  const [receiptForm] = Form.useForm()

  // 售票登记 Modal
  const [invoiceModalOpen, setInvoiceModalOpen] = useState(false)
  const [invoicePurchase, setInvoicePurchase] = useState<Purchase | null>(null)
  const [invoiceForm] = Form.useForm()

  // 库存状态
  const [inventory, setInventory] = useState<InventoryType[]>([])
  const [movements, setMovements] = useState<StockMovement[]>([])
  const [movementLoading, setMovementLoading] = useState(false)
  const [modalOpen, setModalOpen] = useState(false)
  const [movementType, setMovementType] = useState<'inbound' | 'outbound'>('inbound')
  const [adjustForm] = Form.useForm()

  // 全局付款/收货数据（用于独立 Tab 展示）
  const [allPayments, setAllPayments] = useState<any[]>([])
  const [allReceipts, setAllReceipts] = useState<PurchaseReceiptRecord[]>([])
  const [payKeyword, setPayKeyword] = useState('')
  const [receiptKeyword, setReceiptKeyword] = useState('')

  // 流水筛选条件
  const [filterProduct, setFilterProduct] = useState<number | undefined>()
  const [filterType, setFilterType] = useState<string>('all')
  const [filterDateRange, setFilterDateRange] = useState<[dayjs.Dayjs, dayjs.Dayjs] | null>([dayjs().startOf('month'), dayjs().endOf('month')])

  // 加载采购单与统计
  const loadPurchases = () => {
    if (!currentCompany) return
    setLoading(true)
    window.api.getPurchases(currentCompany.id).then(d => {
      setData(d)
      setLoading(false)
    })
    window.api.getPurchaseStats(currentCompany.id).then(setStats)
  }

  // 加载供应商与产品
  const loadSuppliersAndProducts = () => {
    if (!currentCompany) return
    window.api.getSuppliers(currentCompany.id).then(setSuppliers)
    window.api.getProducts(currentCompany.id).then(setProducts)
  }

  // 加载库存
  const loadInventory = () => {
    if (!currentCompany) return
    window.api.getInventory(currentCompany.id).then((data: InventoryType[]) => {
      setInventory(data)
    })
  }

  // 加载全部付款记录和收货批次（用于独立 Tab）
  const loadAllPaymentsAndReceipts = async () => {
    if (!currentCompany) return
    const purchases = await window.api.getPurchases(currentCompany.id)
    const payList: any[] = []
    const recList: PurchaseReceiptRecord[] = []
    for (const p of purchases) {
      const pays = await window.api.getPurchasePayments(p.id)
      pays.forEach((pay: any) => payList.push({ ...pay, purchase_no: p.purchase_no, supplier_name: p.supplier_name, product_name: p.product_name }))
      const recs = await window.api.getPurchaseReceiptRecords(p.id)
      recs.forEach((r: any) => recList.push({ ...r, purchase_no: p.purchase_no, supplier_name: p.supplier_name, product_name: p.product_name }))
    }
    setAllPayments(payList)
    setAllReceipts(recList)
  }

  // 加载入出库流水
  const loadMovements = () => {
    if (!currentCompany) return
    setMovementLoading(true)
    const filter: any = {}
    if (filterProduct) filter.product_id = filterProduct
    if (filterType !== 'all') filter.movement_type = filterType
    if (filterDateRange) {
      filter.date_from = filterDateRange[0].format('YYYY-MM-DD')
      filter.date_to = filterDateRange[1].format('YYYY-MM-DD')
    }
    window.api.getStockMovements(currentCompany.id, filter).then((data: StockMovement[]) => {
      setMovements(data)
      setMovementLoading(false)
    })
  }

  useEffect(() => {
    loadPurchases()
    loadSuppliersAndProducts()
    loadInventory()
    loadAllPaymentsAndReceipts()
  }, [currentCompany])

  useEffect(() => {
    loadMovements()
  }, [currentCompany, filterProduct, filterType, filterDateRange])

  // 统计：库存总值、总量
  const totalInventoryAmount = inventory.reduce((sum, item) => sum + (item.current_amount || 0), 0)
  const totalInventoryQuantity = inventory.reduce((sum, item) => sum + (item.current_quantity || 0), 0)

  // 客户端筛选采购单
  const filtered = data.filter(p => {
    if (statusFilter !== 'all' && p.status !== statusFilter) return false
    if (keyword) {
      const k = keyword.toLowerCase()
      return (p.purchase_no || '').toLowerCase().includes(k) ||
        (p.supplier_name || '').toLowerCase().includes(k) ||
        (p.product_name || '').toLowerCase().includes(k)
    }
    return true
  })

  // 新增/编辑
  const emptyItem = () => ({
    product_id: undefined, supply_unit: 'kg', barrels: 0, net_weight_per_barrel: 0,
    quantity: 0, unit_price: 0, product_amount: 0
  })

  // 明细行联动：桶模式自动算公斤数，金额 = 桶数×单价 或 数量×单价
  const calcItem = (index: number, opt: { quantityChanged?: boolean } = {}) => {
    const items = form.getFieldValue('items') || []
    const it: any = { ...(items[index] || {}) }
    const barrels = Number(it.barrels || 0)
    const nw = Number(it.net_weight_per_barrel || 0)
    const price = Number(it.unit_price || 0)
    const unit = it.supply_unit || 'kg'
    if (unit === 'barrel' && !opt.quantityChanged) it.quantity = Number((barrels * nw).toFixed(2))
    it.product_amount = Number((unit === 'barrel' ? barrels * price : Number(it.quantity || 0) * price).toFixed(2))
    form.setFieldValue(['items', index], it)
  }

  const handleAdd = () => {
    setEditing(null)
    form.resetFields()
    form.setFieldsValue({ purchase_date: dayjs(), expected_arrival_date: dayjs(), items: [emptyItem()] })
    setDrawerOpen(true)
  }

  const handleEdit = (record: Purchase) => {
    setEditing(record)
    const items = (record.items && record.items.length > 0) ? record.items : [{
      product_id: record.product_id, supply_unit: record.supply_unit || 'kg',
      barrels: record.barrels || 0, net_weight_per_barrel: record.net_weight_per_barrel || 0,
      quantity: record.quantity || 0, unit_price: record.unit_price || 0,
      product_amount: record.product_amount || (record.quantity || 0) * (record.unit_price || 0)
    }]
    form.setFieldsValue({
      ...record,
      items,
      purchase_date: record.purchase_date ? dayjs(record.purchase_date) : null,
      expected_arrival_date: record.expected_arrival_date ? dayjs(record.expected_arrival_date) : null,
      invoice_date: record.invoice_date ? dayjs(record.invoice_date) : null
    })
    setDrawerOpen(true)
  }

  // 选择产品时，按产品默认单位带出对应单价
  const handleProductChange = (productId: number, index = 0) => {
    const product = products.find(p => p.id === productId)
    if (!product) return
    const items = form.getFieldValue('items') || []
    const it: any = { ...(items[index] || {}) }
    it.product_id = productId
    it.supply_unit = product.default_unit || 'kg'
    it.unit_price = it.supply_unit === 'barrel' ? (product.unit_price_per_barrel || 0) : (product.unit_price_per_kg || 0)
    form.setFieldValue(['items', index], it)
    calcItem(index, {})
  }

  const handleDelete = async (id: number) => {
    const res = await window.api.deletePurchase(id)
    if (res.success) { message.success('删除成功'); loadPurchases() }
    else message.error(res.error)
  }

  const handleSubmit = async () => {
    const values = await form.validateFields()
    // 明细汇总回写采购单头，入库/报表仍按整单读取
    const items: any[] = values.items || []
    const productAmount = items.reduce((s, it) => s + Number(it?.product_amount || 0), 0)
    const quantity = items.reduce((s, it) => s + Number(it?.quantity || 0), 0)
    values.product_id = items[0]?.product_id || null
    values.supply_unit = items[0]?.supply_unit || 'kg'
    values.barrels = items.reduce((s, it) => s + Number(it?.barrels || 0), 0)
    values.quantity = quantity
    values.unit_price = quantity > 0 ? productAmount / quantity : 0
    values.product_amount = productAmount
    values.amount = productAmount + Number(values.import_tariff || 0) + Number(values.import_consumption_tax || 0) + Number(values.import_vat || 0)
    // 日期转换
    values.purchase_date = values.purchase_date ? dayjs(values.purchase_date).format('YYYY-MM-DD') : null
    values.expected_arrival_date = values.expected_arrival_date ? dayjs(values.expected_arrival_date).format('YYYY-MM-DD') : null
    values.invoice_date = values.invoice_date ? dayjs(values.invoice_date).format('YYYY-MM-DD') : null
    // 收票状态：Checkbox 勾选为 1，未勾选为 0
    values.invoice_received = values.invoice_received ? 1 : 0
    values.company_id = currentCompany!.id

    if (editing) {
      await window.api.updatePurchase(editing.id, values)
      message.success('修改成功')
    } else {
      await window.api.addPurchase(values)
      message.success('添加成功')
    }
    setDrawerOpen(false)
    loadPurchases()
  }

  // 入库
  const handleInbound = (record: Purchase) => {
    setInboundPurchase(record)
    inboundForm.resetFields()
    inboundForm.setFieldsValue({
      received_qty: record.quantity,
      arrival_date: dayjs(),
      qc_result: 'pass',
      receiver: ''
    })
    setInboundOpen(true)
  }

  const handleInboundSubmit = async () => {
    const values = await inboundForm.validateFields()
    const arrivalDate = dayjs(values.arrival_date).format('YYYY-MM-DD')
    const res = await window.api.purchaseInbound(
      inboundPurchase!.id,
      values.received_qty,
      arrivalDate,
      values.qc_result,
      values.receiver
    )
    if (res.success) {
      message.success('入库成功')
      setInboundOpen(false)
      loadPurchases()
      loadInventory()
    } else {
      message.error(res.error)
    }
  }

  // 详情：加载付款与退货记录
  const handleDetail = (record: Purchase) => {
    setDetailPurchase(record)
    setDetailOpen(true)
    setActiveTab('payments')
    window.api.getPurchasePayments(record.id).then(setPayments)
    window.api.getPurchaseReturns(record.id).then(setReturns)
    window.api.getPurchaseReceiptRecords(record.id).then(setReceiptRecords)
  }

  const reloadDetail = () => {
    if (detailPurchase) {
      window.api.getPurchasePayments(detailPurchase.id).then(setPayments)
      window.api.getPurchaseReturns(detailPurchase.id).then(setReturns)
      window.api.getPurchaseReceiptRecords(detailPurchase.id).then(setReceiptRecords)
    }
  }

  // 收货批次记录
  const handleAddReceipt = () => {
    receiptForm.resetFields()
    receiptForm.setFieldsValue({
      receipt_date: dayjs(),
      received_quantity: detailPurchase?.quantity || 0,
      qc_result: 'pass',
      status: 'confirmed'
    })
    setReceiptModalOpen(true)
  }

  const handleReceiptSubmit = async () => {
    const values = await receiptForm.validateFields()
    values.receipt_date = values.receipt_date ? dayjs(values.receipt_date).format('YYYY-MM-DD') : null
    values.purchase_id = detailPurchase!.id
    await window.api.addPurchaseReceiptRecord(values)
    message.success('收货批次添加成功')
    setReceiptModalOpen(false)
    reloadDetail()
    loadPurchases()
  }

  const handleDeleteReceipt = async (id: number) => {
    await window.api.deletePurchaseReceiptRecord(id)
    message.success('删除成功')
    reloadDetail()
    loadPurchases()
  }

  // 付款记录
  const handleAddPayment = () => {
    paymentForm.resetFields()
    paymentForm.setFieldsValue({ payment_date: dayjs(), payment_method: '电汇' })
    setPaymentModalOpen(true)
  }

  const handlePaymentSubmit = async () => {
    const values = await paymentForm.validateFields()
    values.payment_date = values.payment_date ? dayjs(values.payment_date).format('YYYY-MM-DD') : null
    values.purchase_id = detailPurchase!.id
    await window.api.addPurchasePayment(values)
    message.success('添加成功')
    setPaymentModalOpen(false)
    reloadDetail()
    loadPurchases()
  }

  const handleDeletePayment = async (id: number) => {
    await window.api.deletePurchasePayment(id)
    message.success('删除成功')
    reloadDetail()
    loadPurchases()
  }

  // 退货记录
  const handleAddReturn = () => {
    returnForm.resetFields()
    returnForm.setFieldsValue({ return_date: dayjs() })
    setReturnModalOpen(true)
  }

  const handleReturnSubmit = async () => {
    const values = await returnForm.validateFields()
    values.return_date = values.return_date ? dayjs(values.return_date).format('YYYY-MM-DD') : null
    values.purchase_id = detailPurchase!.id
    await window.api.addPurchaseReturn(values)
    message.success('添加成功')
    setReturnModalOpen(false)
    reloadDetail()
    loadPurchases()
  }

  const handleDeleteReturn = async (id: number) => {
    await window.api.deletePurchaseReturn(id)
    message.success('删除成功')
    reloadDetail()
    loadPurchases()
  }

  // 售票登记：快速登记采购发票收取信息
  const handleInvoiceReg = (record: Purchase) => {
    setInvoicePurchase(record)
    invoiceForm.resetFields()
    invoiceForm.setFieldsValue({
      invoice_received: record.invoice_received === 1,
      invoice_no: record.invoice_no || '',
      invoice_amount: record.invoice_amount || record.amount || 0,
      invoice_date: record.invoice_date ? dayjs(record.invoice_date) : dayjs(),
      payment_method: record.payment_method || '电汇'
    })
    setInvoiceModalOpen(true)
  }

  const handleInvoiceSubmit = async () => {
    const values = await invoiceForm.validateFields()
    if (!invoicePurchase) return
    await window.api.updatePurchase(invoicePurchase.id, {
      invoice_received: values.invoice_received ? 1 : 0,
      invoice_no: values.invoice_no || '',
      invoice_amount: values.invoice_amount || 0,
      invoice_date: values.invoice_date ? dayjs(values.invoice_date).format('YYYY-MM-DD') : null,
      payment_method: values.payment_method || ''
    })
    message.success('售票登记成功')
    setInvoiceModalOpen(false)
    loadPurchases()
  }

  // 批量删除
  const handleBatchDelete = async () => {
    let success = 0, failed = 0
    for (const key of selectedRowKeys) {
      const res = await window.api.deletePurchase(Number(key))
      if (res.success) success++
      else failed++
    }
    message.success(`批量删除完成：成功 ${success} 条${failed > 0 ? `，失败 ${failed} 条` : ''}`)
    clearSelection()
    loadPurchases()
  }

  // 手动入出库 Modal
  const handleOpenModal = (type: 'inbound' | 'outbound', productId?: number) => {
    setMovementType(type)
    adjustForm.resetFields()
    adjustForm.setFieldsValue({ product_id: productId, movement_date: dayjs() })
    setModalOpen(true)
  }

  const handleAdjustSubmit = async () => {
    const values = await adjustForm.validateFields()
    const res = await window.api.adjustInventory(
      currentCompany!.id,
      values.product_id,
      values.quantity,
      values.unit_price,
      movementType,
      values.movement_date.format('YYYY-MM-DD'),
      values.operator || '',
      values.note || '',
      values.barrels || 0,
      values.net_weight_per_barrel || 0
    )
    if (res.success) {
      message.success(movementType === 'inbound' ? '入库成功' : '出库成功')
      setModalOpen(false)
      loadInventory()
      loadMovements()
    } else {
      message.error(res.error)
    }
  }

  // 采购单表格列
  const purchaseColumns = [
    { title: '采购单号', dataIndex: 'purchase_no', key: 'purchase_no', width: 120 },
    { title: '采购日期', dataIndex: 'purchase_date', key: 'purchase_date', width: 100 },
    { title: '供应商', dataIndex: 'supplier_name', key: 'supplier_name', width: 160 },
    { title: '产品', dataIndex: 'product_name', key: 'product_name', width: 120 },
    { title: '数量', dataIndex: 'quantity', key: 'quantity', width: 90, align: 'right' as const },
    { title: '单位', dataIndex: 'supply_unit', key: 'supply_unit', width: 70,
      render: (v: string) => v === 'barrel' ? '桶' : '公斤' },
    { title: '单价', dataIndex: 'unit_price', key: 'unit_price', width: 100, align: 'right' as const,
      render: (v: number) => v?.toFixed(2) },
    { title: '金额（元）', dataIndex: 'amount', key: 'amount', width: 120, align: 'right' as const,
      render: (v: number) => v?.toLocaleString(undefined, { minimumFractionDigits: 2 }) },
    { title: '预计到货', dataIndex: 'expected_arrival_date', key: 'expected_arrival_date', width: 100 },
    {
      title: '状态', key: 'status', width: 90,
      render: (_: any, r: Purchase) => {
        const s = STATUS_MAP[r.status]
        return s ? <Tag color={s.color}>{s.text}</Tag> : r.status
      }
    },
    {
      title: '收票状态', dataIndex: 'invoice_received', key: 'invoice_received', width: 90,
      render: (v: number) => v === 1 ? <Tag color="green">已收票</Tag> : <Tag color="red">未收票</Tag>
    },
    {
      title: '付款方式', dataIndex: 'payment_method', key: 'payment_method', width: 90,
      render: (v: string) => {
        if (!v) return '-'
        const color = v === '电汇' ? 'blue' : 'purple'
        return <Tag color={color}>{v}</Tag>
      }
    },
    { title: '实收数量', dataIndex: 'received_quantity', key: 'received_quantity', width: 90, align: 'right' as const,
      render: (v: number) => v ?? 0 },
    {
      title: '操作', key: 'action', width: 250,
      render: (_: any, r: Purchase) => (
        <Space size="small">
          {(r.status === 'pending' || r.status === 'partial') && (
            <Button size="small" type="link" icon={<ImportOutlined />} onClick={() => handleInbound(r)}>入库</Button>
          )}
          <Button size="small" type="link" onClick={() => handleInvoiceReg(r)}>售票</Button>
          <Button size="small" type="link" icon={<EyeOutlined />} onClick={() => handleDetail(r)}>详情</Button>
          {r.status === 'pending' && (
            <Button size="small" type="link" icon={<EditOutlined />} onClick={() => handleEdit(r)}>编辑</Button>
          )}
          {r.status === 'pending' && (
            <Popconfirm title="确定删除？" onConfirm={() => handleDelete(r.id)}>
              <Button size="small" type="link" danger icon={<DeleteOutlined />}>删除</Button>
            </Popconfirm>
          )}
        </Space>
      )
    }
  ]

  // 采购单列显示设置
  const purchaseColGroups: ColGroup[] = [
    { group: '基础信息', items: [
      { key: 'purchase_no', label: '采购单号' },
      { key: 'purchase_date', label: '采购日期' },
      { key: 'supplier_name', label: '供应商' },
      { key: 'product_name', label: '产品' }
    ]},
    { group: '数量金额', items: [
      { key: 'quantity', label: '数量' },
      { key: 'supply_unit', label: '单位' },
      { key: 'unit_price', label: '单价' },
      { key: 'amount', label: '金额' }
    ]},
    { group: '入库与到货', items: [
      { key: 'expected_arrival_date', label: '预计到货' },
      { key: 'received_quantity', label: '实收数量' }
    ]},
    { group: '发票付款', items: [
      { key: 'invoice_received', label: '收票状态' },
      { key: 'payment_method', label: '付款方式' }
    ]}
  ]
  const { hiddenCols: purchaseHiddenCols, toggleCol: purchaseToggleCol, showAll: purchaseShowAll, hideAll: purchaseHideAll, reset: purchaseReset } = useColumnVisibility([])
  const purchaseAllColKeys = purchaseColGroups.flatMap(g => g.items.map(i => i.key))
  const visiblePurchaseColumns = purchaseColumns.filter((c: any) => !c.key || !purchaseHiddenCols.has(c.key))

  // 库存清单列
  const inventoryColumns = [
    { title: '产品名称', dataIndex: 'product_name', width: 180 },
    { title: '桶数', dataIndex: 'barrels', width: 100, align: 'right' as const,
      render: (v: number) => v ? v.toLocaleString(undefined, { minimumFractionDigits: 2 }) : '-' },
    { title: '当前数量(kg)', dataIndex: 'current_quantity', width: 120, align: 'right' as const,
      render: (v: number) => (v || 0).toFixed(2) },
    { title: '单位成本(元/公斤)', dataIndex: 'unit_cost', width: 140, render: (v: number) => (v || 0).toFixed(2) },
    {
      title: '库存金额（元）', dataIndex: 'current_amount', width: 150,
      render: (v: number) => `¥${(v || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    },
    { title: '更新时间', dataIndex: 'update_time', width: 160 },
    {
      title: '操作', width: 160,
      render: (_: any, r: InventoryType) => (
        <Space>
          <Button size="small" type="primary" icon={<ArrowUpOutlined />}
            onClick={() => handleOpenModal('inbound', r.product_id)}>入库</Button>
          <Button size="small" danger icon={<ArrowDownOutlined />}
            onClick={() => handleOpenModal('outbound', r.product_id)}>出库</Button>
        </Space>
      )
    }
  ]

  // 流水列
  const movementColumns = [
    { title: '日期', dataIndex: 'movement_date', width: 100 },
    { title: '产品名称', dataIndex: 'product_name', width: 150 },
    {
      title: '类型', dataIndex: 'movement_type', width: 80,
      render: (v: string) => v === 'inbound' ? <Tag color="blue">入库</Tag> : <Tag color="red">出库</Tag>
    },
    // 库存统一按公斤存储，流水显示的就是公斤
    { title: '数量(公斤)', dataIndex: 'quantity', width: 100, render: (v: number) => (v || 0).toFixed(2) },
    { title: '单价', dataIndex: 'unit_price', width: 100, render: (v: number) => (v || 0).toFixed(2) },
    { title: '金额（元）', dataIndex: 'amount', width: 120, render: (v: number) => `¥${(v || 0).toLocaleString()}` },
    { title: '关联类型', dataIndex: 'ref_type', width: 100, render: (v: string) => refTypeMap[v] || v || '-' },
    { title: '关联单号', dataIndex: 'ref_no', width: 120 },
    { title: '经办人', dataIndex: 'operator', width: 100 },
    { title: '备注', dataIndex: 'note', ellipsis: true }
  ]

  // Tab 配置
  const tabItems = [
    {
      key: 'purchases',
      label: '采购单',
      children: (
        <>
          <Space style={{ marginBottom: 16 }} wrap>
            <Select value={statusFilter} onChange={setStatusFilter} style={{ width: 150 }}
              options={[
                { label: '全部', value: 'all' },
                { label: '待入库', value: 'pending' },
                { label: '部分入库', value: 'partial' },
                { label: '已入库', value: 'completed' },
                { label: '已退货', value: 'returned' }
              ]} />
            <Input prefix={<SearchOutlined />} placeholder="搜索采购单号/供应商/产品" value={keyword}
              onChange={e => setKeyword(e.target.value)} style={{ width: 250 }} allowClear />
            <Button type="primary" icon={<PlusOutlined />} onClick={handleAdd}>新增采购单</Button>
            <Button icon={<ReloadOutlined />} loading={loading} onClick={loadPurchases}>刷新</Button>
          </Space>
          <BatchDeleteBar
            count={selectedRowKeys.length}
            onDelete={handleBatchDelete}
            onClear={clearSelection}
            entityName="个采购单"
          />
          <div style={{ marginBottom: 8, textAlign: 'right' }}>
            <ColumnSettingsButton
              colGroups={purchaseColGroups}
              hiddenCols={purchaseHiddenCols}
              onToggle={purchaseToggleCol}
              onShowAll={purchaseShowAll}
              onHideAll={() => purchaseHideAll(purchaseAllColKeys)}
              onReset={() => purchaseReset([])}
            />
          </div>
          <Table columns={visiblePurchaseColumns} dataSource={filtered} rowKey="id" loading={loading} size="small"
            scroll={{ x: 'max-content' }}
            pagination={{ pageSize: 20, showTotal: (t) => `共 ${t} 条` }}
            rowClassName={(r) => isSelected(r.id) ? 'row-selected' : ''}
            onRow={(r) => ({
              onClick: (e) => {
                const target = e.target as HTMLElement
                if (target.closest('button') || target.closest('a') || target.closest('.ant-popover')) return
                toggleRow(r.id)
              }
            })}
          />
        </>
      )
    },
    {
      key: 'inventory',
      label: '库存清单',
      children: (
        <>
          <Space style={{ marginBottom: 16 }}>
            <Button type="primary" icon={<PlusOutlined />} onClick={() => handleOpenModal('inbound')}>手动入库</Button>
            <Button icon={<ReloadOutlined />} loading={loading} onClick={() => { loadInventory(); loadMovements() }}>刷新</Button>
          </Space>
          <Table columns={inventoryColumns} dataSource={inventory} rowKey="id" loading={loading} size="small"
            scroll={{ x: 'max-content' }}
            pagination={{ pageSize: 20, showTotal: (t) => `共 ${t} 条` }} />
        </>
      )
    },
    {
      key: 'movements',
      label: '入出库流水',
      children: (
        <>
          <Space style={{ marginBottom: 16 }} wrap>
            <Select style={{ width: 200 }} placeholder="选择产品" allowClear
              value={filterProduct} onChange={setFilterProduct}
              options={products.map(p => ({ label: p.name, value: p.id }))} />
            <Select style={{ width: 120 }} value={filterType} onChange={setFilterType}
              options={[
                { label: '全部', value: 'all' },
                { label: '入库', value: 'inbound' },
                { label: '出库', value: 'outbound' }
              ]} />
            <RangePicker value={filterDateRange as any} onChange={(v) => setFilterDateRange(v as any)} />
            <Button icon={<SearchOutlined />} onClick={loadMovements}>查询</Button>
          </Space>
          <Table columns={movementColumns} dataSource={movements} rowKey="id" loading={movementLoading} size="small"
            scroll={{ x: 'max-content' }}
            pagination={{ pageSize: 20, showTotal: (t) => `共 ${t} 条` }} />
        </>
      )
    },
    {
      key: 'invoiceStats',
      label: '开票统计',
      children: (
        <Table
          size="small"
          dataSource={(() => {
            // 按产品名称汇总：数量(桶)、数量(公斤)、金额(含税)
            const map: Record<string, { barrels: number; quantity: number; amount: number }> = {}
            data.forEach(p => {
              const name = p.product_name || '未命名'
              if (!map[name]) map[name] = { barrels: 0, quantity: 0, amount: 0 }
              map[name].barrels += (p.barrels || 0)
              map[name].quantity += (p.quantity || 0)
              map[name].amount += (p.amount || 0)
            })
            return Object.entries(map).map(([name, v], i) => ({
              key: i + 1, seq: i + 1, product_name: name,
              barrels: v.barrels, quantity: v.quantity, amount: v.amount
            }))
          })()}
          columns={[
            { title: '序号', dataIndex: 'seq', width: 60 },
            { title: '产品名称', dataIndex: 'product_name', width: 200 },
            { title: '数量(桶)', dataIndex: 'barrels', width: 120, align: 'right' as const,
              render: (v: number) => v || '-' },
            { title: '数量(公斤)', dataIndex: 'quantity', width: 140, align: 'right' as const,
              render: (v: number) => v?.toFixed(2) },
            { title: '金额(含税)（元）', dataIndex: 'amount', width: 150, align: 'right' as const,
              render: (v: number) => <span style={{ color: '#3A6EA5', fontWeight: 600 }}>¥{(v || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span> }
          ]}
          pagination={false}
          summary={(pageData) => {
            const totalBarrels = pageData.reduce((s, r: any) => s + (r.barrels || 0), 0)
            const totalQty = pageData.reduce((s, r: any) => s + (r.quantity || 0), 0)
            const totalAmt = pageData.reduce((s, r: any) => s + (r.amount || 0), 0)
            return (
              <Table.Summary fixed>
                <Table.Summary.Row>
                  <Table.Summary.Cell index={0}>合计</Table.Summary.Cell>
                  <Table.Summary.Cell index={1} />
                  <Table.Summary.Cell index={2} align="right">{totalBarrels}</Table.Summary.Cell>
                  <Table.Summary.Cell index={3} align="right">{totalQty.toFixed(2)}</Table.Summary.Cell>
                  <Table.Summary.Cell index={4} align="right">
                    <span style={{ color: '#3A6EA5', fontWeight: 600 }}>¥{totalAmt.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                  </Table.Summary.Cell>
                </Table.Summary.Row>
              </Table.Summary>
            )
          }}
        />
      )
    }
  ]

  return (
    <div>
      {/* 顶部统计卡片 */}
      <Row gutter={16} style={{ marginBottom: 16 }}>
        <Col span={4}>
          <Card size="small"><Statistic title="采购总额" value={stats.totalPurchaseAmount} precision={2} prefix="¥" /></Card>
        </Col>
        <Col span={4}>
          <Card size="small"><Statistic title="已付金额" value={stats.totalPaidAmount} precision={2} prefix="¥" valueStyle={{ color: '#2E8B57' }} /></Card>
        </Col>
        <Col span={4}>
          <Card size="small"><Statistic title="未付金额" value={stats.unpaidAmount} precision={2} prefix="¥" valueStyle={{ color: '#C9483B' }} /></Card>
        </Col>
        <Col span={4}>
          <Card size="small"><Statistic title="待入库数" value={stats.pendingPurchaseCount} /></Card>
        </Col>
        <Col span={4}>
          <Card size="small"><Statistic title="库存总值" value={totalInventoryAmount} precision={2} prefix="¥" valueStyle={{ color: '#3A6EA5' }} /></Card>
        </Col>
        <Col span={4}>
          <Card size="small"><Statistic title="库存总量" value={totalInventoryQuantity} precision={2} suffix="公斤" valueStyle={{ color: '#6B5B95' }} /></Card>
        </Col>
      </Row>

      {/* Tab 页 */}
      <Tabs defaultActiveKey="purchases" items={tabItems} />

      {/* 新增/编辑采购单 Drawer */}
      <Drawer title={editing ? '编辑采购单' : '新增采购单'} open={drawerOpen} onClose={() => setDrawerOpen(false)}
        width={1000} extra={<Space>
          <Button onClick={() => setDrawerOpen(false)}>取消</Button>
          <Button type="primary" onClick={handleSubmit}>保存</Button>
        </Space>}>
        <Form form={form} layout="vertical">
          <Form.Item name="purchase_no" label="采购单号" rules={[{ required: true, message: '请输入采购单号' }]}>
            <Input />
          </Form.Item>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item name="purchase_date" label="采购日期" rules={[{ required: true, message: '请选择采购日期' }]}>
                <DatePicker style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="expected_arrival_date" label="预计到货日期">
                <DatePicker style={{ width: '100%' }} />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item name="supplier_id" label="供应商" rules={[{ required: true, message: '请选择供应商' }]}>
            <Select showSearch optionFilterProp="label" placeholder="选择供应商"
              options={suppliers.map(s => ({ label: s.name, value: s.id }))} />
          </Form.Item>
          <Divider orientation="left">采购明细</Divider>
          <Form.List name="items">
            {(fields, { add, remove }) => (
              <>
                {fields.map((field, index) => (
                  <Row gutter={8} key={field.key} align="bottom" style={{ marginBottom: 4 }}>
                    <Col span={4}>
                      <Form.Item name={[field.name, 'product_id']} label={index === 0 ? '产品' : ''}
                        rules={[{ required: true, message: '请选择产品' }]}>
                        <Select showSearch optionFilterProp="label" placeholder="选择产品"
                          options={products.map(p => ({ label: p.name, value: p.id }))}
                          onChange={(v) => handleProductChange(v, index)} />
                      </Form.Item>
                    </Col>
                    <Col span={2}>
                      <Form.Item name={[field.name, 'supply_unit']} label={index === 0 ? '单位' : ''}>
                        <Select options={[{ label: '公斤', value: 'kg' }, { label: '桶', value: 'barrel' }]}
                          onChange={() => calcItem(index, {})} />
                      </Form.Item>
                    </Col>
                    <Col span={2}>
                      <Form.Item name={[field.name, 'barrels']} label={index === 0 ? '桶数' : ''}>
                        <InputNumber style={{ width: '100%' }} min={0} precision={2} onChange={() => calcItem(index, {})} />
                      </Form.Item>
                    </Col>
                    <Col span={2}>
                      <Form.Item name={[field.name, 'net_weight_per_barrel']} label={index === 0 ? '净重/桶' : ''}>
                        <InputNumber style={{ width: '100%' }} min={0} precision={2} placeholder="手动输入" onChange={() => calcItem(index, {})} />
                      </Form.Item>
                    </Col>
                    <Col span={3}>
                      <Form.Item name={[field.name, 'quantity']} label={index === 0 ? '数量(kg)' : ''}>
                        <InputNumber style={{ width: '100%' }} min={0} precision={2} onChange={() => calcItem(index, { quantityChanged: true })} />
                      </Form.Item>
                    </Col>
                    <Col span={3}>
                      <Form.Item name={[field.name, 'unit_price']} label={index === 0 ? '单价(元/kg)' : ''}>
                        <InputNumber style={{ width: '100%' }} min={0} precision={2} onChange={() => calcItem(index, {})} />
                      </Form.Item>
                    </Col>
                    <Col span={3}>
                      <Form.Item name={[field.name, 'product_amount']} label={index === 0 ? '产品金额' : ''}>
                        <InputNumber style={{ width: '100%' }} min={0} precision={2} />
                      </Form.Item>
                    </Col>
                    <Col span={1}>
                      {fields.length > 1 && (
                        <Button type="text" danger icon={<MinusCircleOutlined />} style={{ marginBottom: 24 }}
                          onClick={() => remove(field.name)} />
                      )}
                    </Col>
                  </Row>
                ))}
                <Button type="dashed" block icon={<PlusOutlined />} onClick={() => add(emptyItem())}>
                  增加产品行
                </Button>
              </>
            )}
          </Form.List>
          <Row gutter={16} style={{ marginTop: 8 }}>
            <Col span={8}>
              <Form.Item label="产品金额合计">
                <Input value={`¥ ${totalProductAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}`} disabled />
              </Form.Item>
            </Col>
          </Row>
          <Divider orientation="left">发票与付款</Divider>
          <Row gutter={16}>
            <Col span={6}>
              <Form.Item name="invoice_received" label="是否收到发票">
                <Checkbox value={1}>已收票</Checkbox>
              </Form.Item>
            </Col>
            <Col span={6}>
              <Form.Item name="invoice_no" label="发票号码"><Input /></Form.Item>
            </Col>
            <Col span={6}>
              <Form.Item name="invoice_amount" label="发票金额"><InputNumber style={{ width: '100%' }} precision={2} /></Form.Item>
            </Col>
            <Col span={6}>
              <Form.Item name="invoice_date" label="发票日期"><DatePicker style={{ width: '100%' }} /></Form.Item>
            </Col>
          </Row>
          <Row gutter={16}>
            <Col span={6}>
              <Form.Item name="payment_method" label="付款方式">
                <Select options={[{label:'电汇',value:'电汇'},{label:'承兑',value:'承兑'}]} />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item name="note" label="备注"><TextArea rows={3} /></Form.Item>
        </Form>
      </Drawer>

      {/* 入库 Modal */}
      <Modal title="采购入库" open={inboundOpen} onOk={handleInboundSubmit}
        onCancel={() => setInboundOpen(false)} width={500} okText="确认入库" cancelText="取消">
        {inboundPurchase && (
          <>
            <Descriptions size="small" column={1} style={{ marginBottom: 8 }}>
              <Descriptions.Item label="采购单号">{inboundPurchase.purchase_no}</Descriptions.Item>
              <Descriptions.Item label="供应商">{inboundPurchase.supplier_name}</Descriptions.Item>
              <Descriptions.Item label="产品">{inboundPurchase.product_name}</Descriptions.Item>
              <Descriptions.Item label="采购数量">{inboundPurchase.quantity}</Descriptions.Item>
            </Descriptions>
            <Divider style={{ margin: '12px 0' }} />
          </>
        )}
        <Form form={inboundForm} layout="vertical">
          <Form.Item name="received_qty" label="实收数量" rules={[{ required: true, message: '请输入实收数量' }]}>
            <InputNumber style={{ width: '100%' }} min={0} precision={2} />
          </Form.Item>
          <Form.Item name="arrival_date" label="入库日期" rules={[{ required: true, message: '请选择入库日期' }]}>
            <DatePicker style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="qc_result" label="质检结果" rules={[{ required: true }]}>
            <Select options={[
              { label: '合格', value: 'pass' },
              { label: '不合格', value: 'fail' },
              { label: '待检', value: 'pending' }
            ]} />
          </Form.Item>
          <Form.Item name="receiver" label="经办人"><Input /></Form.Item>
        </Form>
      </Modal>

      {/* 详情 Drawer */}
      <Drawer title="采购单详情" open={detailOpen} onClose={() => setDetailOpen(false)} width={800}>
        {detailPurchase && (
          <>
            <Descriptions size="small" column={2} bordered>
              <Descriptions.Item label="采购单号">{detailPurchase.purchase_no}</Descriptions.Item>
              <Descriptions.Item label="采购日期">{detailPurchase.purchase_date}</Descriptions.Item>
              <Descriptions.Item label="供应商">{detailPurchase.supplier_name}</Descriptions.Item>
              <Descriptions.Item label="产品">{detailPurchase.product_name}</Descriptions.Item>
              <Descriptions.Item label="数量">{detailPurchase.quantity}</Descriptions.Item>
              <Descriptions.Item label="单价">{detailPurchase.unit_price?.toFixed(2)}</Descriptions.Item>
              <Descriptions.Item label="金额" span={2}>
                {detailPurchase.amount?.toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </Descriptions.Item>
              <Descriptions.Item label="预计到货">{detailPurchase.expected_arrival_date || '-'}</Descriptions.Item>
              <Descriptions.Item label="实际到货">{detailPurchase.actual_arrival_date || '-'}</Descriptions.Item>
              <Descriptions.Item label="实收数量">{detailPurchase.received_quantity ?? 0}</Descriptions.Item>
              <Descriptions.Item label="经办人">{detailPurchase.receiver || '-'}</Descriptions.Item>
              <Descriptions.Item label="质检结果">
                {(() => { const q = QC_MAP[detailPurchase.qc_result]; return q ? <Tag color={q.color}>{q.text}</Tag> : '-' })()}
              </Descriptions.Item>
              <Descriptions.Item label="状态">
                {(() => { const s = STATUS_MAP[detailPurchase.status]; return s ? <Tag color={s.color}>{s.text}</Tag> : detailPurchase.status })()}
              </Descriptions.Item>
              <Descriptions.Item label="是否收票">
                {detailPurchase.invoice_received === 1 ? <Tag color="green">已收票</Tag> : <Tag color="red">未收票</Tag>}
              </Descriptions.Item>
              <Descriptions.Item label="发票号码">{detailPurchase.invoice_no || '-'}</Descriptions.Item>
              <Descriptions.Item label="发票金额">{detailPurchase.invoice_amount != null ? detailPurchase.invoice_amount.toFixed(2) : '-'}</Descriptions.Item>
              <Descriptions.Item label="发票日期">{detailPurchase.invoice_date || '-'}</Descriptions.Item>
              <Descriptions.Item label="付款方式">
                {detailPurchase.payment_method
                  ? <Tag color={detailPurchase.payment_method === '电汇' ? 'blue' : 'purple'}>{detailPurchase.payment_method}</Tag>
                  : '-'}
              </Descriptions.Item>
              <Descriptions.Item label="备注" span={2}>{detailPurchase.note || '-'}</Descriptions.Item>
            </Descriptions>

            <Tabs activeKey={activeTab} onChange={setActiveTab} style={{ marginTop: 16 }}
              items={[
                {
                  key: 'payments',
                  label: '付款记录',
                  children: (
                    <>
                      <Button type="primary" size="small" icon={<PlusOutlined />} onClick={handleAddPayment} style={{ marginBottom: 16 }}>新增付款</Button>
                      <Table size="small" dataSource={payments} rowKey="id" pagination={false}
                        columns={[
                          { title: '日期', dataIndex: 'payment_date', width: 110 },
                          { title: '金额（元）', dataIndex: 'amount', width: 120, align: 'right' as const,
                            render: (v: number) => v?.toLocaleString(undefined, { minimumFractionDigits: 2 }) },
                          { title: '方式', dataIndex: 'payment_method', width: 80 },
                          { title: '期次说明', dataIndex: 'installment_desc', ellipsis: true },
                          { title: '备注', dataIndex: 'note', ellipsis: true },
                          {
                            title: '操作', width: 80,
                            render: (_: any, r: PurchasePayment) => (
                              <Popconfirm title="确定删除？" onConfirm={() => handleDeletePayment(r.id)}>
                                <Button size="small" danger icon={<DeleteOutlined />} />
                              </Popconfirm>
                            )
                          }
                        ]} />
                    </>
                  )
                },
                {
                  key: 'returns',
                  label: '退货记录',
                  children: (
                    <>
                      <Button type="primary" size="small" icon={<PlusOutlined />} onClick={handleAddReturn} style={{ marginBottom: 16 }}>新增退货</Button>
                      <Table size="small" dataSource={returns} rowKey="id" pagination={false}
                        columns={[
                          { title: '日期', dataIndex: 'return_date', width: 110 },
                          { title: '数量', dataIndex: 'quantity', width: 90, align: 'right' as const },
                          { title: '金额（元）', dataIndex: 'amount', width: 120, align: 'right' as const,
                            render: (v: number) => v?.toLocaleString(undefined, { minimumFractionDigits: 2 }) },
                          { title: '原因', dataIndex: 'reason', ellipsis: true },
                          { title: '备注', dataIndex: 'note', ellipsis: true },
                          {
                            title: '操作', width: 80,
                            render: (_: any, r: PurchaseReturn) => (
                              <Popconfirm title="确定删除？" onConfirm={() => handleDeleteReturn(r.id)}>
                                <Button size="small" danger icon={<DeleteOutlined />} />
                              </Popconfirm>
                            )
                          }
                        ]} />
                    </>
                  )
                },
                {
                  key: 'receipts',
                  label: '收货批次',
                  children: (
                    <>
                      <Button type="primary" size="small" icon={<PlusOutlined />} onClick={handleAddReceipt} style={{ marginBottom: 16 }}>新增收货批次</Button>
                      <Table size="small" dataSource={receiptRecords} rowKey="id" pagination={false}
                        columns={[
                          { title: '批次号', dataIndex: 'batch_no', width: 110,
                            render: (v: string) => v ? <Tag color="cyan">{v}</Tag> : '-' },
                          { title: '收货日期', dataIndex: 'receipt_date', width: 100 },
                          { title: '收货数量', dataIndex: 'received_quantity', width: 100, align: 'right' as const,
                            render: (v: number) => v?.toLocaleString(undefined, { minimumFractionDigits: 2 }) },
                          { title: '质检', dataIndex: 'qc_result', width: 80,
                            render: (v: string) => { const q = QC_MAP[v]; return q ? <Tag color={q.color}>{q.text}</Tag> : '-' } },
                          { title: '经办人', dataIndex: 'receiver', width: 90 },
                          { title: '状态', dataIndex: 'status', width: 90,
                            render: (v: string) => v === 'confirmed' ? <Tag color="green">已确认</Tag> : <Tag color="orange">待确认</Tag> },
                          { title: '备注', dataIndex: 'note', ellipsis: true },
                          {
                            title: '操作', width: 80,
                            render: (_: any, r: PurchaseReceiptRecord) => (
                              <Popconfirm title="确定删除？" onConfirm={() => handleDeleteReceipt(r.id)}>
                                <Button size="small" danger icon={<DeleteOutlined />} />
                              </Popconfirm>
                            )
                          }
                        ]} />
                    </>
                  )
                },
                {
                  key: 'inbound',
                  label: '入库汇总',
                  children: (
                    <Descriptions size="small" column={1} bordered>
                      <Descriptions.Item label="实际入库日期">{detailPurchase.actual_arrival_date || '-'}</Descriptions.Item>
                      <Descriptions.Item label="累计实收数量">{detailPurchase.received_quantity ?? 0}</Descriptions.Item>
                      <Descriptions.Item label="质检结果">
                        {(() => { const q = QC_MAP[detailPurchase.qc_result]; return q ? <Tag color={q.color}>{q.text}</Tag> : '-' })()}
                      </Descriptions.Item>
                      <Descriptions.Item label="经办人">{detailPurchase.receiver || '-'}</Descriptions.Item>
                    </Descriptions>
                  )
                }
              ]} />
          </>
        )}
      </Drawer>

      {/* 新增付款 Modal */}
      <Modal title="新增付款记录" open={paymentModalOpen} onOk={handlePaymentSubmit}
        onCancel={() => setPaymentModalOpen(false)} width={500} okText="保存" cancelText="取消">
        <Form form={paymentForm} layout="vertical">
          <Form.Item name="payment_date" label="付款日期" rules={[{ required: true, message: '请选择付款日期' }]}>
            <DatePicker style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="amount" label="金额" rules={[{ required: true, message: '请输入金额' }]}>
            <InputNumber style={{ width: '100%' }} precision={2} min={0} />
          </Form.Item>
          <Form.Item name="payment_method" label="付款方式" rules={[{ required: true }]}>
            <Select options={[{ label: '电汇', value: '电汇' }, { label: '承兑', value: '承兑' }]} />
          </Form.Item>
          <Form.Item name="installment_desc" label="期次说明"><Input placeholder="如: 预付30%" /></Form.Item>
          <Form.Item name="note" label="备注"><TextArea rows={2} /></Form.Item>
        </Form>
      </Modal>

      {/* 新增退货 Modal */}
      <Modal title="新增退货记录" open={returnModalOpen} onOk={handleReturnSubmit}
        onCancel={() => setReturnModalOpen(false)} width={500} okText="保存" cancelText="取消">
        <Form form={returnForm} layout="vertical">
          <Form.Item name="return_date" label="退货日期" rules={[{ required: true, message: '请选择退货日期' }]}>
            <DatePicker style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="quantity" label="数量" rules={[{ required: true, message: '请输入数量' }]}>
            <InputNumber style={{ width: '100%' }} precision={2} min={0} />
          </Form.Item>
          <Form.Item name="amount" label="金额" rules={[{ required: true, message: '请输入金额' }]}>
            <InputNumber style={{ width: '100%' }} precision={2} min={0} />
          </Form.Item>
          <Form.Item name="reason" label="退货原因"><Input /></Form.Item>
          <Form.Item name="note" label="备注"><TextArea rows={2} /></Form.Item>
        </Form>
      </Modal>

      {/* 收货批次 Modal */}
      <Modal title="新增收货批次" open={receiptModalOpen} onOk={handleReceiptSubmit}
        onCancel={() => setReceiptModalOpen(false)} width={520} okText="保存" cancelText="取消">
        <Form form={receiptForm} layout="vertical">
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item name="receipt_date" label="收货日期" rules={[{ required: true }]}>
                <DatePicker style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="received_quantity" label="收货数量(kg)" rules={[{ required: true }]}>
                <InputNumber style={{ width: '100%' }} precision={2} min={0} />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item name="qc_result" label="质检结果" rules={[{ required: true }]}>
                <Select options={[
                  { label: '合格', value: 'pass' },
                  { label: '不合格', value: 'fail' },
                  { label: '待检', value: 'pending' }
                ]} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="receiver" label="经办人"><Input /></Form.Item>
            </Col>
          </Row>
          <Form.Item name="status" label="状态" rules={[{ required: true }]}>
            <Select options={[
              { label: '待确认', value: 'pending' },
              { label: '已确认', value: 'confirmed' }
            ]} />
          </Form.Item>
          <Form.Item name="note" label="备注"><TextArea rows={2} /></Form.Item>
        </Form>
      </Modal>

      {/* 售票登记 Modal */}
      <Modal title={`售票登记 - ${invoicePurchase?.purchase_no || ''}`} open={invoiceModalOpen}
        onOk={handleInvoiceSubmit} onCancel={() => setInvoiceModalOpen(false)}
        okText="保存" cancelText="取消" width={480}>
        {invoicePurchase && (
          <div style={{ marginBottom: 16, padding: 12, background: '#fafafa', borderRadius: 4 }}>
            <Space size="large">
              <span>供应商：<b>{invoicePurchase.supplier_name}</b></span>
              <span>产品：<b>{invoicePurchase.product_name}</b></span>
              <span>金额：<b>¥{(invoicePurchase.amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</b></span>
            </Space>
          </div>
        )}
        <Form form={invoiceForm} layout="vertical">
          <Form.Item name="invoice_received" valuePropName="checked">
            <Checkbox>已收到发票</Checkbox>
          </Form.Item>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item name="invoice_no" label="发票号码">
                <Input />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="invoice_date" label="发票日期">
                <DatePicker style={{ width: '100%' }} />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item name="invoice_amount" label="发票金额">
                <InputNumber style={{ width: '100%' }} precision={2} min={0} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="payment_method" label="付款方式">
                <Select options={[
                  { label: '电汇', value: '电汇' },
                  { label: '承兑', value: '承兑' },
                  { label: '电汇+承兑', value: '电汇+承兑' }
                ]} />
              </Form.Item>
            </Col>
          </Row>
        </Form>
      </Modal>

      {/* 批量删除 Modal 已移除，改用 BatchDeleteBar */}

      {/* 手动入出库 Modal */}
      <Modal title={movementType === 'inbound' ? '手动入库' : '手动出库'} open={modalOpen} onOk={handleAdjustSubmit}
        onCancel={() => setModalOpen(false)} width={500} okText="保存" cancelText="取消">
        <Form form={adjustForm} layout="vertical">
          <Form.Item name="product_id" label="产品" rules={[{ required: true, message: '请选择产品' }]}>
            <Select placeholder="请选择产品" showSearch optionFilterProp="label"
              options={products.map(p => ({ label: p.name, value: p.id }))} />
          </Form.Item>
          <Row gutter={16}>
            <Col span={8}>
              <Form.Item name="barrels" label="桶数">
                <InputNumber style={{ width: '100%' }} min={0} precision={2} placeholder="桶" />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="net_weight_per_barrel" label="净重(公斤/桶)">
                <InputNumber style={{ width: '100%' }} min={0} precision={2} placeholder="公斤/桶" />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="quantity" label="数量(公斤)" rules={[{ required: true, message: '请输入数量' }]}>
                <InputNumber style={{ width: '100%' }} min={0.01} precision={2} placeholder="公斤" />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item name="unit_price" label="单价(元/公斤)" rules={[{ required: true, message: '请输入单价' }]}>
            <InputNumber style={{ width: '100%' }} min={0.01} precision={2} placeholder="请输入单价" />
          </Form.Item>
          <Form.Item name="movement_date" label="日期" rules={[{ required: true, message: '请选择日期' }]}>
            <DatePicker style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="operator" label="经办人">
            <Input placeholder="请输入经办人" />
          </Form.Item>
          <Form.Item name="note" label="备注">
            <Input.TextArea rows={2} placeholder="备注信息" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}
