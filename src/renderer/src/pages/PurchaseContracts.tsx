import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Table, Button, Drawer, Form, Input, InputNumber, Select, DatePicker,
  Space, message, Popconfirm, Tag, Row, Col, Card, Statistic, Divider
} from 'antd'
import {
  PlusOutlined, EditOutlined, DeleteOutlined, SearchOutlined, ReloadOutlined, MinusCircleOutlined,
  FileTextOutlined
} from '@ant-design/icons'
import { useCompany } from '../App'
import { Purchase, Supplier, Product } from '@shared/types'
import { useColumnVisibility, ColumnSettingsButton, type ColGroup } from '../components/ColumnSettings'
import { useRowSelection, BatchDeleteBar } from '../components/RowSelection'
import { withSorters } from '../components/tableSort'
import dayjs from 'dayjs'

const { TextArea } = Input
const { RangePicker } = DatePicker

// 状态映射
const STATUS_MAP: Record<string, { text: string; color: string }> = {
  pending: { text: '待入库', color: 'gold' },
  partial: { text: '部分入库', color: 'blue' },
  completed: { text: '已入库', color: 'green' },
  returned: { text: '已退货', color: 'red' }
}

export default function PurchaseContracts() {
  const { currentCompany } = useCompany()
  const navigate = useNavigate()
  const [data, setData] = useState<Purchase[]>([])
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [loading, setLoading] = useState(false)
  const [keyword, setKeyword] = useState('')
  const [statusFilter, setStatusFilter] = useState<string>('all')
  const [completedFilter, setCompletedFilter] = useState<string>('uncompleted')
  const [dateRange, setDateRange] = useState<[dayjs.Dayjs, dayjs.Dayjs] | null>([dayjs().startOf('month'), dayjs().endOf('month')])
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<Purchase | null>(null)
  const [form] = Form.useForm()
  const { selectedRowKeys, toggleRow, clearSelection, isSelected } = useRowSelection()

  const load = async () => {
    if (!currentCompany) return
    setLoading(true)
    try {
      const d = await window.api.getPurchases(currentCompany.id)
      setData(d)
    } catch (e) {
      console.error('采购登记加载失败:', e)
      message.error('数据加载失败: ' + String(e))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (currentCompany) {
      load()
      window.api.getSuppliers(currentCompany.id).then(setSuppliers)
      window.api.getProducts(currentCompany.id).then(setProducts)
    }
  }, [currentCompany])

  // 客户端筛选
  const filtered = data.filter(p => {
    if (statusFilter !== 'all' && p.status !== statusFilter) return false
    if (completedFilter !== 'all') {
      const completed = p.is_completed === 1
      if (completedFilter === 'completed' && !completed) return false
      if (completedFilter === 'uncompleted' && completed) return false
    }
    if (dateRange) {
      if (!p.purchase_date) return false
      const dj = dayjs(p.purchase_date)
      if (dj.isBefore(dateRange[0], 'day') || dj.isAfter(dateRange[1], 'day')) return false
    }
    if (keyword) {
      const k = keyword.toLowerCase()
      // 任一字段命中即可（原为 !A||!B||!C，导致必须三个字段同时包含关键字才显示）
      const hit = (p.purchase_no || '').toLowerCase().includes(k) ||
        (p.supplier_name || '').toLowerCase().includes(k) ||
        (p.product_name || '').toLowerCase().includes(k)
      if (!hit) return false
    }
    return true
  })

  // 统计与表格同口径（按当前筛选）
  const totalCount = filtered.length
  const totalAmount = filtered.reduce((s, p) => s + (p.amount || 0), 0)
  const completedCount = filtered.filter(p => p.is_completed === 1).length
  const inProgressCount = totalCount - completedCount

  // 自动计算：明细行数量/单价/金额，合同款总额 = 明细产品金额合计 + 进口税费
  const emptyItem = () => ({
    product_id: undefined, supply_unit: 'kg', barrels: 0, net_weight_per_barrel: 0,
    quantity: 0, unit_price: 0, unit_price_per_barrel: 0, product_amount: 0
  })

  const calcItem = (index: number, changed: any) => {
    const items = form.getFieldValue('items') || []
    const it: any = { ...(items[index] || {}) }
    const barrels = Number(it.barrels || 0)
    const nw = Number(it.net_weight_per_barrel || 0)
    // 供应单位以表头为准，整张采购单统一
    const unit = form.getFieldValue('supply_unit') || 'kg'
    it.supply_unit = unit
    // 有桶数和净重时数量自动算；没有时保留手填的数量
    if ((changed.barrels !== undefined || changed.net_weight_per_barrel !== undefined) && barrels > 0 && nw > 0) {
      it.quantity = Number((barrels * nw).toFixed(2))
    }
    if (changed.unit_price !== undefined && nw > 0) {
      it.unit_price_per_barrel = Number((Number(changed.unit_price || 0) * nw).toFixed(2))
    } else if (changed.unit_price_per_barrel !== undefined && nw > 0) {
      it.unit_price = Number((Number(changed.unit_price_per_barrel || 0) / nw).toFixed(4))
    } else if (changed.net_weight_per_barrel !== undefined && nw > 0 && Number(it.unit_price || 0) > 0) {
      it.unit_price_per_barrel = Number((Number(it.unit_price) * nw).toFixed(2))
    }
    const qty = Number(it.quantity || 0)
    const pk = Number(it.unit_price || 0)
    const pb = Number(it.unit_price_per_barrel || 0)
    const hasPrice = pk > 0 || pb > 0
    if (changed.product_amount !== undefined || (!hasPrice && Number(it.product_amount || 0) > 0)) {
      // 用户填了金额（或单价还没填、金额已填）：反算单价，不覆盖金额
      const amt = Number(it.product_amount || 0)
      if (qty > 0) {
        it.unit_price = Number((amt / qty).toFixed(4))
        if (nw > 0) it.unit_price_per_barrel = Number((amt / qty * nw).toFixed(2))
      }
    } else {
      // 桶模式优先用元/桶；没有元/桶时退回按公斤算，避免金额被算成 0
      it.product_amount = Number((unit === 'barrel' && pb > 0 ? barrels * pb : qty * pk).toFixed(2))
    }
    form.setFieldValue(['items', index], it)
    calcFields({})
  }

  const calcFields = (changed: any) => {
    if (changed.amount !== undefined && Object.keys(changed).length === 1) return
    const all = form.getFieldsValue()
    const items: any[] = all.items || []
    const productAmount = items.reduce((s, it) => s + Number(it?.product_amount || 0), 0)
    const amount = productAmount + Number(all.import_tariff || 0)
      + Number(all.import_consumption_tax || 0) + Number(all.import_vat || 0)
    form.setFieldsValue({ amount: Number(amount.toFixed(2)) })
  }

  const handleAdd = () => {
    setEditing(null)
    form.resetFields()
    form.setFieldsValue({
      purchase_date: dayjs(),
      supply_unit: 'kg',
      items: [emptyItem()],
      import_tariff: 0, import_consumption_tax: 0, import_vat: 0, amount: 0,
      is_completed: 0
    })
    setModalOpen(true)
  }

  const handleEdit = (record: Purchase) => {
    setEditing(record)
    // 需求日期为 YYYY-MM 月份格式
    const reqDate = record.requested_date
    const items = (record.items && record.items.length > 0) ? record.items : [{
      product_id: record.product_id, supply_unit: record.supply_unit || 'kg',
      barrels: record.barrels || 0, net_weight_per_barrel: record.net_weight_per_barrel || 0,
      quantity: record.quantity || 0, unit_price: record.unit_price || 0,
      unit_price_per_barrel: record.unit_price_per_barrel || 0,
      product_amount: record.product_amount || 0
    }]
    form.setFieldsValue({
      ...record,
      items,
      purchase_date: record.purchase_date ? dayjs(record.purchase_date) : null,
      requested_date: reqDate ? dayjs(reqDate) : null
    })
    setModalOpen(true)
  }

  const handleDelete = async (id: number) => {
    const res = await window.api.deletePurchase(id)
    if (res.success) { message.success('删除成功'); load() }
    else message.error(res.error)
  }

  const handleBatchDelete = async () => {
    for (const key of selectedRowKeys) {
      const res = await window.api.deletePurchase(Number(key))
      if (!res.success) throw new Error(res.error)
    }
    clearSelection()
    load()
  }

  // 选择供应商 → 带出联系人、手机号
  const handleSupplierChange = (supplierId: number) => {
    const s = suppliers.find(x => x.id === supplierId)
    if (!s) return
    form.setFieldsValue({
      contact_person: s.contact_person || '',
      contact_phone: s.phone || ''
    })
  }

  // 选择产品 → 带出单价（供应单位以表头为准）
  const handleProductChange = (productId: number, index = 0) => {
    const p = products.find(x => x.id === productId)
    if (!p) return
    const items = form.getFieldValue('items') || []
    const it: any = { ...(items[index] || {}) }
    it.product_id = productId
    it.unit_price = p.unit_price_per_kg || 0
    it.unit_price_per_barrel = p.unit_price_per_barrel || 0
    // 第一行选产品时，表头供应单位跟随该产品默认单位
    if (index === 0 && p.default_unit) form.setFieldValue('supply_unit', p.default_unit)
    form.setFieldValue(['items', index], it)
    calcItem(index, {})
  }

  const handleSubmit = async () => {
    let values: any
    try {
      values = await form.validateFields()
    } catch {
      return // 校验未通过，antd 已在对应字段上给出提示
    }
    // 日期格式转换
    values.purchase_date = values.purchase_date ? dayjs(values.purchase_date).format('YYYY-MM-DD') : null
    // 需求日期保存为 YYYY-MM
    values.requested_date = values.requested_date ? dayjs(values.requested_date).format('YYYY-MM') : null
    values.company_id = currentCompany!.id
    // 明细汇总回写采购单头，入库/报表仍按整单读取；供应单位统一用表头
    const unit = values.supply_unit || 'kg'
    const items: any[] = (values.items || []).map((it: any) => ({ ...it, supply_unit: unit }))
    values.items = items
    const productAmount = items.reduce((s, it) => s + Number(it?.product_amount || 0), 0)
    const quantity = items.reduce((s, it) => s + Number(it?.quantity || 0), 0)
    values.product_id = items[0]?.product_id || null
    values.supply_unit = unit
    values.barrels = items.reduce((s, it) => s + Number(it?.barrels || 0), 0)
    values.quantity = quantity
    values.unit_price = quantity > 0 ? productAmount / quantity : 0
    values.product_amount = productAmount
    values.amount = productAmount + Number(values.import_tariff || 0)
      + Number(values.import_consumption_tax || 0) + Number(values.import_vat || 0)

    try {
      if (editing) {
        await window.api.updatePurchase(editing.id, values)
        message.success('修改成功')
      } else {
        await window.api.addPurchase(values)
        message.success('添加成功')
      }
    } catch (e) {
      // 原来这里不捕获异常，保存失败时界面毫无反馈，只会一直转圈
      console.error('采购合同保存失败:', e)
      message.error('保存失败: ' + String(e))
      return
    }
    setModalOpen(false)
    load()
  }

  const columns = [
    { title: '序号', key: 'index', width: 50,
      render: (_: any, __: any, idx: number) => idx + 1 },
    { title: '采购单号', dataIndex: 'purchase_no', key: 'purchase_no', width: 120 },
    { title: '签订日期', dataIndex: 'purchase_date', key: 'purchase_date', width: 100 },
    { title: '供应商', dataIndex: 'supplier_name', key: 'supplier_name', width: 160 },
    { title: '品名', dataIndex: 'product_name', key: 'product_name', width: 120 },
    { title: '桶数', dataIndex: 'barrels', key: 'barrels', width: 70, align: 'right' as const,
      render: (v: number) => v || '-' },
    { title: '每桶净重(公斤/桶)', dataIndex: 'net_weight_per_barrel', key: 'net_weight_per_barrel', width: 130, align: 'right' as const,
      render: (v: number) => v || '-' },
    { title: '数量(公斤)', dataIndex: 'quantity', key: 'quantity', width: 100, align: 'right' as const,
      render: (v: number) => v?.toFixed(2) },
    { title: '单价(元/公斤)', dataIndex: 'unit_price', key: 'unit_price', width: 110, align: 'right' as const,
      render: (v: number) => v ? v.toLocaleString(undefined, { minimumFractionDigits: 4 }) : '-' },
    { title: '单价(元/桶)', dataIndex: 'unit_price_per_barrel', key: 'unit_price_per_barrel', width: 110, align: 'right' as const,
      render: (v: number) => v ? v.toLocaleString(undefined, { minimumFractionDigits: 2 }) : '-' },
    { title: '产品金额（元）', dataIndex: 'product_amount', key: 'product_amount', width: 120, align: 'right' as const,
      render: (v: number) => v ? v.toLocaleString(undefined, { minimumFractionDigits: 2 }) : '-' },
    { title: '进口关税', dataIndex: 'import_tariff', key: 'import_tariff', width: 100, align: 'right' as const,
      render: (v: number) => v ? v.toLocaleString(undefined, { minimumFractionDigits: 2 }) : '-' },
    { title: '进口消费税', dataIndex: 'import_consumption_tax', key: 'import_consumption_tax', width: 110, align: 'right' as const,
      render: (v: number) => v ? v.toLocaleString(undefined, { minimumFractionDigits: 2 }) : '-' },
    { title: '进口增值税', dataIndex: 'import_vat', key: 'import_vat', width: 110, align: 'right' as const,
      render: (v: number) => v ? v.toLocaleString(undefined, { minimumFractionDigits: 2 }) : '-' },
    { title: '合同款总额（元）', dataIndex: 'amount', key: 'amount', width: 130, align: 'right' as const,
      render: (v: number) => v ? v.toLocaleString(undefined, { minimumFractionDigits: 2 }) : '-' },
    { title: '需求日期', dataIndex: 'requested_date', key: 'requested_date', width: 100,
      render: (v: string) => v || '-' },
    { title: '结算方式', dataIndex: 'settlement_method', key: 'settlement_method', width: 100,
      render: (v: string) => v || '-' },
    { title: '是否结束', dataIndex: 'is_completed', key: 'is_completed', width: 90,
      render: (v: number) => v === 1 ? <Tag color="green">已结束</Tag> : <Tag color="blue">未结束</Tag> },
    { title: '联系人', dataIndex: 'contact_person', key: 'contact_person', width: 100,
      render: (v: string) => v || '-' },
    { title: '手机号', dataIndex: 'contact_phone', key: 'contact_phone', width: 120,
      render: (v: string) => v || '-' },
    { title: '备注', dataIndex: 'note', key: 'note', width: 150, ellipsis: true,
      render: (v: string) => v || '-' },
    {
      title: '操作', key: 'action', width: 130,
      render: (_: any, r: Purchase) => (
        <Space size="small">
          <Button size="small" type="link" icon={<EditOutlined />} onClick={() => handleEdit(r)}>编辑</Button>
          <Popconfirm title="确定删除？" onConfirm={() => handleDelete(r.id)}>
            <Button size="small" type="link" danger icon={<DeleteOutlined />}>删除</Button>
          </Popconfirm>
        </Space>
      )
    }
  ]

  const colGroups: ColGroup[] = [
    { group: '基础信息', items: [
      { key: 'purchase_no', label: '采购单号' },
      { key: 'purchase_date', label: '签订日期' },
      { key: 'supplier_name', label: '供应商' },
      { key: 'product_name', label: '品名' },
      { key: 'requested_date', label: '需求日期' },
      { key: 'settlement_method', label: '结算方式' },
      { key: 'is_completed', label: '是否结束' },
      { key: 'contact_person', label: '联系人' },
      { key: 'contact_phone', label: '手机号' },
      { key: 'note', label: '备注' }
    ]},
    { group: '数量规格', items: [
      { key: 'barrels', label: '桶数' },
      { key: 'net_weight_per_barrel', label: '每桶净重(公斤/桶)' },
      { key: 'quantity', label: '数量(公斤)' }
    ]},
    { group: '价格金额', items: [
      { key: 'unit_price', label: '单价(元/公斤)' },
      { key: 'unit_price_per_barrel', label: '单价(元/桶)' },
      { key: 'product_amount', label: '产品金额' },
      { key: 'import_tariff', label: '进口关税' },
      { key: 'import_consumption_tax', label: '进口消费税' },
      { key: 'import_vat', label: '进口增值税' },
      { key: 'amount', label: '合同款总额' }
    ]}
  ]
  const { hiddenCols, toggleCol, showAll, hideAll, reset } = useColumnVisibility([])
  const allColKeys = colGroups.flatMap(g => g.items.map(i => i.key))
  const visibleColumns = withSorters(columns.filter((c: any) => !c.key || !hiddenCols.has(c.key)))

  return (
    <div>
      {/* 统计卡片 */}
      <Row gutter={16} style={{ marginBottom: 16 }}>
        <Col span={6}>
          <Card size="small"><Statistic title="采购合同总数" value={totalCount} /></Card>
        </Col>
        <Col span={6}>
          <Card size="small"><Statistic title="合同款总额" value={totalAmount} precision={2} prefix="¥"
            valueStyle={{ color: '#3A6EA5' }} /></Card>
        </Col>
        <Col span={6}>
          <Card size="small"><Statistic title="已完成数" value={completedCount}
            valueStyle={{ color: '#2E8B57' }} /></Card>
        </Col>
        <Col span={6}>
          <Card size="small"><Statistic title="进行中数" value={inProgressCount}
            valueStyle={{ color: '#C77C1E' }} /></Card>
        </Col>
      </Row>

      {/* 筛选区 */}
      <Space style={{ marginBottom: 16 }} wrap>
        <Input prefix={<SearchOutlined />} placeholder="搜索采购单号/供应商/品名" value={keyword}
          onChange={e => setKeyword(e.target.value)} style={{ width: 260 }} allowClear />
        <Select value={statusFilter} onChange={setStatusFilter} style={{ width: 130 }}
          options={[
            { label: '全部状态', value: 'all' },
            { label: '待入库', value: 'pending' },
            { label: '部分入库', value: 'partial' },
            { label: '已入库', value: 'completed' },
            { label: '已退货', value: 'returned' }
          ]} />
        <Select value={completedFilter} onChange={setCompletedFilter} style={{ width: 120 }}
          options={[
            { label: '全部', value: 'all' },
            { label: '已结束', value: 'completed' },
            { label: '未结束', value: 'uncompleted' }
          ]} />
        <RangePicker value={dateRange as any} onChange={(v) => setDateRange(v as any)} />
        <Button type="primary" icon={<PlusOutlined />} onClick={handleAdd}>新增采购合同</Button>
        <Button icon={<FileTextOutlined />} onClick={() => navigate('/purchase-reports')}>报表中心</Button>
        <Button icon={<ReloadOutlined />} loading={loading} onClick={load}>刷新</Button>
      </Space>

      <div style={{ marginBottom: 8, textAlign: 'right' }}>
        <ColumnSettingsButton
          colGroups={colGroups}
          hiddenCols={hiddenCols}
          onToggle={toggleCol}
          onShowAll={showAll}
          onHideAll={() => hideAll(allColKeys)}
          onReset={() => reset([])}
        />
      </div>
      <BatchDeleteBar
        count={selectedRowKeys.length}
        onDelete={handleBatchDelete}
        onClear={clearSelection}
        entityName="条记录"
      />
      <Table columns={visibleColumns as any} dataSource={filtered} rowKey="id" loading={loading} size="small"
        rowClassName={(r) => isSelected(r.id) ? 'row-selected' : ''}
        onRow={(r) => ({
          onClick: (e) => {
            const target = e.target as HTMLElement
            if (target.closest('button') || target.closest('a') || target.closest('.ant-popover')) return
            toggleRow(r.id)
          }
        })}
        scroll={{ x: 'max-content' }}
        pagination={{ pageSize: 20, showTotal: (t) => `共 ${t} 条` }} />

      {/* 新增/编辑抽屉 */}
      <Drawer title={editing ? '编辑采购合同' : '新增采购合同'} open={modalOpen}
        onClose={() => setModalOpen(false)} width={1080} destroyOnClose
        footer={<Space><Button onClick={() => setModalOpen(false)}>取消</Button><Button type="primary" onClick={handleSubmit}>保存</Button></Space>}>
        <Form form={form} layout="vertical" onValuesChange={calcFields}>
          <Row gutter={16}>
            <Col span={8}>
              <Form.Item name="purchase_no" label="采购单号" rules={[{ required: true, message: '请输入采购单号' }]}>
                <Input />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="purchase_date" label="签订日期" rules={[{ required: true, message: '请选择签订日期' }]}>
                <DatePicker style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="requested_date" label="需求日期">
                <DatePicker picker="month" style={{ width: '100%' }} format="YYYY-MM" />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item name="supplier_id" label="供应商"
                rules={[{ required: true, message: suppliers.length === 0
                  ? '当前公司还没有供应商，请先到「供应商管理」新增'
                  : '请选择供应商' }]}>
                <Select showSearch optionFilterProp="label" placeholder="选择供应商"
                  notFoundContent={suppliers.length === 0
                    ? <span style={{ fontSize: 12 }}>暂无供应商，请先到「供应商管理」新增</span>
                    : undefined}
                  options={suppliers.map(s => ({ label: s.name, value: s.id }))}
                  onChange={handleSupplierChange} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="supply_unit" label="供应单位" tooltip="整张采购单统一按此单位计价">
                <Select options={[
                  { label: '公斤', value: 'kg' },
                  { label: '桶', value: 'barrel' }
                ]} onChange={() => (form.getFieldValue('items') || []).forEach((_: any, i: number) => calcItem(i, {}))} />
              </Form.Item>
            </Col>
          </Row>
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
                      <Form.Item name={[field.name, 'barrels']} label={index === 0 ? '桶数' : ''}>
                        <InputNumber style={{ width: '100%' }} min={0} precision={2} onChange={() => calcItem(index, { barrels: 1 })} />
                      </Form.Item>
                    </Col>
                    <Col span={3}>
                      <Form.Item name={[field.name, 'net_weight_per_barrel']} label={index === 0 ? '每桶净重' : ''}>
                        <InputNumber style={{ width: '100%' }} min={0} precision={3} onChange={() => calcItem(index, { net_weight_per_barrel: 1 })} />
                      </Form.Item>
                    </Col>
                    <Col span={3}>
                      <Form.Item name={[field.name, 'quantity']} label={index === 0 ? '数量(公斤)' : ''}>
                        <InputNumber style={{ width: '100%' }} min={0} precision={2} onChange={() => calcItem(index, {})} />
                      </Form.Item>
                    </Col>
                    <Col span={4}>
                      <Form.Item name={[field.name, 'unit_price']} label={index === 0 ? '单价(元/公斤)' : ''}>
                        <InputNumber style={{ width: '100%' }} min={0} precision={4} onChange={(v) => calcItem(index, { unit_price: v })} />
                      </Form.Item>
                    </Col>
                    <Col span={3}>
                      <Form.Item name={[field.name, 'unit_price_per_barrel']} label={index === 0 ? '单价(元/桶)' : ''}>
                        <InputNumber style={{ width: '100%' }} min={0} precision={2} onChange={(v) => calcItem(index, { unit_price_per_barrel: v })} />
                      </Form.Item>
                    </Col>
                    <Col span={4}>
                      <Form.Item name={[field.name, 'product_amount']} label={index === 0 ? '产品金额' : ''}>
                        <InputNumber style={{ width: '100%' }} min={0} precision={2} onChange={(v) => calcItem(index, { product_amount: v })} />
                      </Form.Item>
                    </Col>
                    <Col span={1}>
                      {fields.length > 1 && (
                        <Button type="text" danger icon={<MinusCircleOutlined />} style={{ marginBottom: 24 }}
                          onClick={() => { remove(field.name); setTimeout(() => calcFields({}), 0) }} />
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
          <Row gutter={16}>
            <Col span={6}>
              <Form.Item name="import_tariff" label="进口关税">
                <InputNumber style={{ width: '100%' }} min={0} precision={2} />
              </Form.Item>
            </Col>
            <Col span={6}>
              <Form.Item name="import_consumption_tax" label="进口消费税">
                <InputNumber style={{ width: '100%' }} min={0} precision={2} />
              </Form.Item>
            </Col>
            <Col span={6}>
              <Form.Item name="import_vat" label="进口增值税">
                <InputNumber style={{ width: '100%' }} min={0} precision={2} />
              </Form.Item>
            </Col>
            <Col span={6}>
              <Form.Item name="amount" label="合同款总额" tooltip="自动计算：产品金额合计 + 进口关税 + 消费税 + 增值税">
                <InputNumber style={{ width: '100%' }} min={0} precision={2} disabled />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={16}>
            <Col span={8}>
              <Form.Item name="settlement_method" label="结算方式">
                <Input placeholder="如: 电汇/承兑" />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="contact_person" label="联系人">
                <Input />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="contact_phone" label="手机号">
                <Input />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={16}>
            <Col span={8}>
              <Form.Item name="is_completed" label="是否结束">
                <Select options={[
                  { label: '未结束', value: 0 },
                  { label: '已结束', value: 1 }
                ]} />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item name="note" label="备注">
            <TextArea rows={3} />
          </Form.Item>
        </Form>
      </Drawer>
    </div>
  )
}
