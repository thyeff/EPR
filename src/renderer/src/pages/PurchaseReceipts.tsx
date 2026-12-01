import { useState, useEffect, useCallback } from 'react'
import {
  Table, Button, Modal, Form, Input, InputNumber, Select, DatePicker,
  Space, message, Popconfirm, Tag, Row, Col, Statistic, Card, Tooltip
} from 'antd'
import { PlusOutlined, EditOutlined, DeleteOutlined, ReloadOutlined, SearchOutlined } from '@ant-design/icons'
import { useCompany } from '../App'
import { Purchase, PurchaseReceiptRecord } from '@shared/types'
import { useColumnVisibility, ColumnSettingsButton, type ColGroup } from '../components/ColumnSettings'
import { useRowSelection, BatchDeleteBar } from '../components/RowSelection'
import { withSorters } from '../components/tableSort'
import dayjs from 'dayjs'

const { RangePicker } = DatePicker
const { TextArea } = Input

// 质检结果映射
const QC_MAP: Record<string, { text: string; color: string }> = {
  pending: { text: '待检', color: 'orange' },
  pass: { text: '合格', color: 'green' },
  fail: { text: '不合格', color: 'red' }
}

// 收货状态映射
const STATUS_MAP: Record<string, { text: string; color: string }> = {
  pending: { text: '待确认', color: 'orange' },
  confirmed: { text: '已确认', color: 'green' }
}

// 平铺后的收货记录：收货记录 + 采购合同信息
type ReceiptRow = PurchaseReceiptRecord & {
  supplier_name?: string
  product_name?: string
  purchase_quantity?: number
  purchase_date?: string
}

export default function PurchaseReceipts() {
  const { currentCompany } = useCompany()
  const [data, setData] = useState<ReceiptRow[]>([])
  const [purchases, setPurchases] = useState<Purchase[]>([])
  const [loading, setLoading] = useState(false)
  const [keyword, setKeyword] = useState('')
  const [batchNo, setBatchNo] = useState('')
  const [statusFilter, setStatusFilter] = useState<string>('all')
  const [dateRange, setDateRange] = useState<[dayjs.Dayjs, dayjs.Dayjs] | null>([dayjs().startOf('month'), dayjs().endOf('month')])
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<ReceiptRow | null>(null)
  const [form] = Form.useForm()
  const { selectedRowKeys, toggleRow, clearSelection, isSelected } = useRowSelection()
  const selectedPurchaseId = Form.useWatch('purchase_id', form)

  // 自动计算：桶模式自动换算公斤数（与发货登记一致）
  const formBarrels = Form.useWatch('received_barrels', form)
  const formNetWeight = Form.useWatch('net_weight_per_barrel', form)
  const calcQuantity = Number(formBarrels || 0) * Number(formNetWeight || 0)

  // 选采购合同时自动带出桶数/净重（与发货登记 handleContractChange 一致）
  const handlePurchaseChange = (purchaseId: number) => {
    const p = purchases.find(x => x.id === purchaseId)
    if (!p) return
    window.api.getPurchaseReceiptRecords(purchaseId).then((records: PurchaseReceiptRecord[]) => {
      const receivedQty = records.filter(r => r.status === 'confirmed')
        .reduce((s, r) => s + (r.received_quantity || 0), 0)
      const remain = (p.quantity || 0) - receivedQty
      form.setFieldsValue({
        received_quantity: remain > 0 ? Number(remain.toFixed(2)) : 0,
        received_barrels: (p.net_weight_per_barrel || 0) > 0 ? Number((Math.max(0, remain) / p.net_weight_per_barrel).toFixed(2)) : 0,
        net_weight_per_barrel: p.net_weight_per_barrel || 0
      })
    })
  }

  // 加载：用批量API取所有收货记录，再用Map合并采购合同信息
  const load = useCallback(async () => {
    if (!currentCompany) return
    setLoading(true)
    try {
      const [ps, recs] = await Promise.all([
        window.api.getPurchases(currentCompany.id),
        window.api.getAllPurchaseReceiptRecords({ company_id: currentCompany.id })
      ])
      setPurchases(ps)
      const map = new Map<number, Purchase>(ps.map((p: Purchase) => [p.id, p]))
      const list: ReceiptRow[] = (recs as any[]).map((r: any) => {
        const p = map.get(r.purchase_id)
        return {
          ...r,
          purchase_no: p?.purchase_no || '',
          supplier_name: p?.supplier_name || '',
          product_name: p?.product_name || '',
          purchase_quantity: p?.quantity || 0,
          purchase_date: p?.purchase_date || ''
        }
      })
      list.sort((a, b) => (b.receipt_date || '').localeCompare(a.receipt_date || ''))
      setData(list)
    } catch (e) {
      console.error('收货登记加载失败:', e)
      message.error('数据加载失败: ' + String(e))
    }
    setLoading(false)
  }, [currentCompany])

  useEffect(() => { load() }, [currentCompany])

  // 客户端筛选
  const filtered = data.filter(r => {
    if (statusFilter !== 'all' && r.status !== statusFilter) return false
    if (batchNo && !(r.batch_no || '').toLowerCase().includes(batchNo.toLowerCase())) return false
    if (dateRange) {
      if (!r.receipt_date) return false
      const d = dayjs(r.receipt_date)
      if (d.isBefore(dateRange[0], 'day') || d.isAfter(dateRange[1], 'day')) return false
    }
    if (keyword) {
      const k = keyword.toLowerCase()
      return (r.purchase_no || '').toLowerCase().includes(k) ||
        (r.supplier_name || '').toLowerCase().includes(k) ||
        (r.product_name || '').toLowerCase().includes(k)
    }
    return true
  })

  // 统计卡片：与表格同口径（按当前筛选）
  const batchCount = filtered.length
  const totalQty = filtered.reduce((s, r) => s + Number(r.received_quantity || 0), 0)
  const totalBarrels = filtered.reduce((s, r) => s + Number(r.received_barrels || 0), 0)
  const passCount = filtered.filter(r => r.qc_result === 'pass').length
  const pendingCount = filtered.filter(r => r.status === 'pending').length

  const handleAdd = () => {
    setEditing(null)
    form.resetFields()
    form.setFieldsValue({ receipt_date: dayjs(), qc_result: 'pending', status: 'pending' })
    setModalOpen(true)
  }

  const handleEdit = (record: ReceiptRow) => {
    setEditing(record)
    form.setFieldsValue({
      ...record,
      receipt_date: record.receipt_date ? dayjs(record.receipt_date) : null
    })
    setModalOpen(true)
  }

  const handleDelete = async (id: number) => {
    await window.api.deletePurchaseReceiptRecord(id)
    message.success('删除成功')
    load()
  }

  const handleBatchDelete = async () => {
    for (const key of selectedRowKeys) {
      await window.api.deletePurchaseReceiptRecord(Number(key))
    }
    clearSelection()
    load()
  }

  const handleSubmit = async () => {
    const values = await form.validateFields()
    values.receipt_date = values.receipt_date ? dayjs(values.receipt_date).format('YYYY-MM-DD') : null
    if (editing) {
      await window.api.updatePurchaseReceiptRecord(editing.id, {
        receipt_date: values.receipt_date,
        received_quantity: values.received_quantity,
        received_barrels: values.received_barrels,
        net_weight_per_barrel: values.net_weight_per_barrel,
        qc_result: values.qc_result,
        receiver: values.receiver,
        status: values.status,
        note: values.note
      })
      message.success('修改成功')
    } else {
      await window.api.addPurchaseReceiptRecord(values)
      message.success('添加成功')
    }
    setModalOpen(false)
    load()
  }

  // 当前选中的采购合同（用于显示信息）
  const selectedPurchase = purchases.find(p => p.id === selectedPurchaseId)

  const columns = [
    { title: '批次号', dataIndex: 'batch_no', key: 'batch_no', width: 110,
      render: (v: string) => v ? <Tag color="cyan">{v}</Tag> : '-' },
    { title: '登记日期', dataIndex: 'receipt_date', key: 'receipt_date', width: 100 },
    { title: '采购单号', dataIndex: 'purchase_no', key: 'purchase_no', width: 130 },
    { title: '供应商', dataIndex: 'supplier_name', key: 'supplier_name', width: 160 },
    { title: '品名', dataIndex: 'product_name', key: 'product_name', width: 120 },
    { title: '收货桶数', dataIndex: 'received_barrels', key: 'received_barrels', width: 90, align: 'right' as const,
      render: (v: number) => v ? v.toLocaleString(undefined, { minimumFractionDigits: 2 }) : '-' },
    { title: '净重(公斤/桶)', dataIndex: 'net_weight_per_barrel', key: 'net_weight_per_barrel', width: 110, align: 'right' as const,
      render: (v: number) => v ? v.toLocaleString(undefined, { minimumFractionDigits: 2 }) : '-' },
    { title: '收货数量(kg)', dataIndex: 'received_quantity', key: 'received_quantity', width: 120, align: 'right' as const,
      render: (v: number) => v?.toLocaleString(undefined, { minimumFractionDigits: 2 }) },
    { title: '质检', dataIndex: 'qc_result', key: 'qc_result', width: 80,
      render: (v: string) => { const q = QC_MAP[v]; return q ? <Tag color={q.color}>{q.text}</Tag> : '-' } },
    { title: '经办人', dataIndex: 'receiver', key: 'receiver', width: 90 },
    { title: '状态', dataIndex: 'status', key: 'status', width: 90,
      render: (v: string) => { const s = STATUS_MAP[v]; return s ? <Tag color={s.color}>{s.text}</Tag> : '-' } },
    { title: '备注', dataIndex: 'note', key: 'note', ellipsis: true, width: 150 },
    {
      title: '操作', key: 'action', width: 100,
      render: (_: any, r: ReceiptRow) => (
        <Space>
          <Button size="small" icon={<EditOutlined />} onClick={() => handleEdit(r)} />
          <Popconfirm title="确定删除？" onConfirm={() => handleDelete(r.id)}>
            <Button size="small" danger icon={<DeleteOutlined />} />
          </Popconfirm>
        </Space>
      )
    }
  ]

  // 列显示设置分组
  const colGroups: ColGroup[] = [
    { group: '基础信息', items: [
      { key: 'batch_no', label: '批次号' },
      { key: 'receipt_date', label: '登记日期' },
      { key: 'purchase_no', label: '采购单号' },
      { key: 'supplier_name', label: '供应商' },
      { key: 'product_name', label: '品名' }
    ]},
    { group: '数量信息', items: [
      { key: 'received_barrels', label: '收货桶数' },
      { key: 'net_weight_per_barrel', label: '净重(公斤/桶)' },
      { key: 'received_quantity', label: '收货数量(kg)' }
    ]},
    { group: '状态信息', items: [
      { key: 'qc_result', label: '质检' },
      { key: 'receiver', label: '经办人' },
      { key: 'status', label: '状态' },
      { key: 'note', label: '备注' }
    ]}
  ]
  const { hiddenCols, toggleCol, showAll, hideAll, reset } = useColumnVisibility([])
  const allColKeys = colGroups.flatMap(g => g.items.map(i => i.key))
  const visibleColumns = withSorters(columns.filter((c: any) => !c.key || !hiddenCols.has(c.key)))

  return (
    <div>
      <Row gutter={16} style={{ marginBottom: 16 }}>
        <Col span={6}>
          <Card size="small"><Statistic title="收货批次" value={batchCount} /></Card>
        </Col>
        <Col span={6}>
          <Card size="small"><Statistic title="收货总量(公斤)" value={totalQty} precision={2} valueStyle={{ color: '#3A6EA5' }} /></Card>
        </Col>
        <Col span={6}>
          <Card size="small"><Statistic title="收货总量(桶)" value={totalBarrels} precision={2} valueStyle={{ color: '#3A6EA5' }} /></Card>
        </Col>
        <Col span={6}>
          <Card size="small"><Statistic title="待确认数" value={pendingCount} valueStyle={{ color: '#C77C1E' }} /></Card>
        </Col>
      </Row>

      <Space style={{ marginBottom: 16 }} wrap>
        <RangePicker value={dateRange} onChange={(v) => setDateRange(v as any)} />
        <Select value={statusFilter} onChange={setStatusFilter} style={{ width: 120 }}
          options={[
            { label: '全部', value: 'all' },
            { label: '待确认', value: 'pending' },
            { label: '已确认', value: 'confirmed' }
          ]} />
        <Input prefix={<SearchOutlined />} placeholder="采购单号/供应商/品名/批次号" value={keyword}
          onChange={e => setKeyword(e.target.value)} style={{ width: 260 }} allowClear />
        <Input placeholder="批次号" value={batchNo} onChange={e => setBatchNo(e.target.value)} style={{ width: 140 }} allowClear />
        <Button type="primary" icon={<PlusOutlined />} onClick={handleAdd}>新增收货</Button>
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
      <Table columns={visibleColumns} dataSource={filtered} rowKey="id" loading={loading} size="small"
        rowClassName={(r) => isSelected(r.id) ? 'row-selected' : ''}
        onRow={(r) => ({
          onClick: (e) => {
            const target = e.target as HTMLElement
            if (target.closest('button') || target.closest('a') || target.closest('.ant-popover')) return
            toggleRow(r.id)
          }
        })}
        scroll={{ x: 'max-content' }}
        pagination={{ pageSize: 20, showTotal: (t) => `共 ${t} 条` }}
        summary={(pageData) => {
          const totalBarrels = pageData.reduce((s, r: any) => s + (r.received_barrels || 0), 0)
          const totalQty = pageData.reduce((s, r: any) => s + (r.received_quantity || 0), 0)
          const barrelsColIndex = visibleColumns.findIndex((c: any) => c.key === 'received_barrels')
          const qtyColIndex = visibleColumns.findIndex((c: any) => c.key === 'received_quantity')
          return (
            <Table.Summary fixed>
              <Table.Summary.Row>
                {visibleColumns.map((_: any, i: number) => (
                  <Table.Summary.Cell key={i} index={i}>
                    {i === 0 ? '合计' :
                     i === barrelsColIndex ? <span style={{ textAlign: 'right', display: 'block' }}>{totalBarrels.toFixed(2)}</span> :
                     i === qtyColIndex ? <span style={{ textAlign: 'right', display: 'block' }}>{totalQty.toFixed(2)}</span> : null}
                  </Table.Summary.Cell>
                ))}
              </Table.Summary.Row>
            </Table.Summary>
          )
        }} />

      <Modal title={editing ? '编辑收货记录' : '新增收货记录'} open={modalOpen} onOk={handleSubmit}
        onCancel={() => setModalOpen(false)} width={700} okText="保存" cancelText="取消">
        <Form form={form} layout="vertical">
          <Form.Item name="purchase_id" label="关联采购合同" rules={[{ required: true, message: '请选择采购合同' }]}>
            <Select showSearch optionFilterProp="label" placeholder="选择采购合同" disabled={!!editing}
              onChange={handlePurchaseChange}
              options={purchases.map(p => ({
                label: `${p.purchase_no || '未编号'} | ${p.supplier_name || '-'}`,
                value: p.id
              }))} />
          </Form.Item>
          {selectedPurchase && (
            <div style={{ marginBottom: 16, padding: 12, background: '#fafafa', borderRadius: 4 }}>
              <Space size="large" wrap>
                <span>供应商：<b>{selectedPurchase.supplier_name}</b></span>
                <span>品名：<b>{selectedPurchase.product_name}</b></span>
                <span>合同桶数：<b>{selectedPurchase.barrels}</b></span>
                <span>合同数量：<b>{selectedPurchase.quantity} 公斤</b></span>
              </Space>
            </div>
          )}
          {/* 桶/公斤双单位（与发货登记一致） */}
          <Row gutter={16}>
            <Col span={8}>
              <Form.Item name="received_barrels" label="收货桶数">
                <InputNumber style={{ width: '100%' }} precision={2} min={0} placeholder="桶"
                  onChange={(v) => {
                    const nw = form.getFieldValue('net_weight_per_barrel')
                    if (nw) form.setFieldValue('received_quantity', Number((Number(v || 0) * Number(nw)).toFixed(2)))
                  }} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="net_weight_per_barrel" label="净重(公斤/桶)">
                <InputNumber style={{ width: '100%' }} precision={2} min={0} placeholder="公斤/桶"
                  onChange={(v) => {
                    const b = form.getFieldValue('received_barrels')
                    if (b) form.setFieldValue('received_quantity', Number((Number(b) * Number(v || 0)).toFixed(2)))
                  }} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="received_quantity" label="收货数量(kg)" rules={[{ required: true, message: '请输入收货数量' }]}>
                <InputNumber style={{ width: '100%' }} precision={2} min={0} />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item name="receipt_date" label="收货日期" rules={[{ required: true, message: '请选择收货日期' }]}>
                <DatePicker style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="receiver" label="经办人"><Input /></Form.Item>
            </Col>
          </Row>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item name="qc_result" label="质检结果" rules={[{ required: true }]}>
                <Select options={[
                  { label: '待检', value: 'pending' },
                  { label: '合格', value: 'pass' },
                  { label: '不合格', value: 'fail' }
                ]} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="status" label="状态" rules={[{ required: true }]}>
                <Select options={[
                  { label: '待确认', value: 'pending' },
                  { label: '已确认', value: 'confirmed' }
                ]} />
              </Form.Item>
            </Col>
          </Row>
          <Tooltip title="质检合格且已确认的收货记录会自动更新库存">
            <Form.Item name="note" label="备注"><TextArea rows={3} /></Form.Item>
          </Tooltip>
        </Form>
      </Modal>
    </div>
  )
}
