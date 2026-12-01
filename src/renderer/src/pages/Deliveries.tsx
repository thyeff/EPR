import { useState, useEffect, useCallback } from 'react'
import {
  Table, Button, Modal, Form, Input, InputNumber, Select, DatePicker,
  Space, message, Popconfirm, Tag, Row, Col, Statistic, Card, Tooltip
} from 'antd'
import { PlusOutlined, EditOutlined, DeleteOutlined, ReloadOutlined, SearchOutlined } from '@ant-design/icons'
import { useCompany } from '../App'
import { DeliveryRecord, Contract } from '@shared/types'
import dayjs from 'dayjs'
import { useColumnVisibility, ColumnSettingsButton, type ColGroup } from '../components/ColumnSettings'
import { useRowSelection, BatchDeleteBar } from '../components/RowSelection'
import { withSorters } from '../components/tableSort'

const { RangePicker } = DatePicker

// 发货状态映射
const STATUS_MAP: Record<string, { text: string; color: string }> = {
  pending: { text: '待发货', color: 'orange' },
  shipped: { text: '已发货', color: 'blue' },
  arrived: { text: '已到货', color: 'green' }
}

export default function Deliveries() {
  const { currentCompany } = useCompany()
  const [data, setData] = useState<DeliveryRecord[]>([])
  const [contracts, setContracts] = useState<Contract[]>([])
  const [loading, setLoading] = useState(false)
  const [dateRange, setDateRange] = useState<[dayjs.Dayjs, dayjs.Dayjs] | null>([dayjs().startOf('month'), dayjs().endOf('month')])
  const [statusFilter, setStatusFilter] = useState<string>('')
  const [batchNo, setBatchNo] = useState('')
  const [keyword, setKeyword] = useState('')
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<DeliveryRecord | null>(null)
  const [form] = Form.useForm()
  const { selectedRowKeys, toggleRow, clearSelection, isSelected } = useRowSelection()

  // 选合同时自动带出合同数量作为建议发货数量，并同步要求发货日期
  const handleContractChange = (contractId: number) => {
    const c = contracts.find(x => x.id === contractId)
    if (!c) return
    // 查询已发货记录计算剩余
    window.api.getDeliveryRecords(contractId).then((records: DeliveryRecord[]) => {
      const shipped = records.filter(r => r.status === 'shipped' || r.status === 'arrived')
      const remain = (c.quantity || 0) - shipped.reduce((s, r) => s + (r.quantity || 0), 0)
      const remainBarrels = (c.barrels || 0) - shipped.reduce((s, r) => s + (r.barrels || 0), 0)
      form.setFieldsValue({
        quantity: remain > 0 ? Number(remain.toFixed(2)) : 0,
        barrels: remainBarrels > 0 ? Number(remainBarrels.toFixed(2)) : 0,
        net_weight_per_barrel: c.net_weight_per_barrel || 0,
        requested_delivery_date: c.requested_delivery_date ? dayjs(c.requested_delivery_date) : null
      })
    })
  }

  const load = useCallback(() => {
    if (!currentCompany) return
    setLoading(true)
    window.api.getAllDeliveryRecords({
      company_id: currentCompany.id,
      date_from: dateRange?.[0]?.format('YYYY-MM-DD'),
      date_to: dateRange?.[1]?.format('YYYY-MM-DD'),
      status: statusFilter || undefined,
      batch_no: batchNo || undefined
    }).then((d: DeliveryRecord[]) => {
      setData(d)
      setLoading(false)
    })
  }, [currentCompany, dateRange, statusFilter, batchNo])

  useEffect(() => {
    if (currentCompany) {
      load()
      window.api.getContracts({ company_id: currentCompany.id }).then(setContracts)
    }
  }, [currentCompany])

  useEffect(() => { load() }, [dateRange, statusFilter, batchNo])

  const handleAdd = () => {
    setEditing(null)
    form.resetFields()
    form.setFieldsValue({ delivery_date: dayjs(), status: 'pending' })
    setModalOpen(true)
  }

  const handleEdit = (record: DeliveryRecord) => {
    setEditing(record)
    form.setFieldsValue({
      ...record,
      delivery_date: record.delivery_date ? dayjs(record.delivery_date) : null,
      requested_delivery_date: record.requested_delivery_date ? dayjs(record.requested_delivery_date) : null,
      actual_delivery_date: record.actual_delivery_date ? dayjs(record.actual_delivery_date) : null,
      arrival_date: record.arrival_date ? dayjs(record.arrival_date) : null
    })
    setModalOpen(true)
  }

  const handleDelete = async (id: number) => {
    await window.api.deleteDeliveryRecord(id)
    message.success('删除成功')
    load()
  }

  const handleBatchDelete = async () => {
    for (const key of selectedRowKeys) {
      await window.api.deleteDeliveryRecord(Number(key))
    }
    clearSelection()
    load()
  }

  const handleSubmit = async () => {
    const values = await form.validateFields()
    values.delivery_date = values.delivery_date ? dayjs(values.delivery_date).format('YYYY-MM-DD') : null
    values.requested_delivery_date = values.requested_delivery_date ? dayjs(values.requested_delivery_date).format('YYYY-MM-DD') : null
    values.actual_delivery_date = values.actual_delivery_date ? dayjs(values.actual_delivery_date).format('YYYY-MM-DD') : null
    values.arrival_date = values.arrival_date ? dayjs(values.arrival_date).format('YYYY-MM-DD') : null
    // 状态联动：仅在用户未手动选择状态时自动推断
    if (!values.status || values.status === 'pending') {
      if (values.arrival_date) {
        values.status = 'arrived'
      } else if (values.actual_delivery_date) {
        values.status = 'shipped'
      }
    }
    if (editing) {
      await window.api.updateDeliveryRecord(editing.id, values)
      message.success('修改成功')
    } else {
      await window.api.addDeliveryRecord(values)
      message.success('添加成功')
    }
    setModalOpen(false)
    load()
  }

  const columns = [
    { title: '批次号', dataIndex: 'batch_no', key: 'batch_no', width: 110,
      render: (v: string) => v ? <Tag color="cyan">{v}</Tag> : '-' },
    { title: '登记日期', dataIndex: 'delivery_date', key: 'delivery_date', width: 100 },
    { title: '合同编号', dataIndex: 'contract_no', key: 'contract_no', width: 120 },
    { title: '客户', dataIndex: 'customer_name', key: 'customer_name', width: 160 },
    { title: '产品', dataIndex: 'product_name', key: 'product_name', width: 120 },
    { title: '发货桶数', dataIndex: 'barrels', key: 'barrels', width: 90, align: 'right' as const,
      render: (v: number) => v ? v.toLocaleString(undefined, { minimumFractionDigits: 2 }) : '-' },
    { title: '净重(公斤/桶)', dataIndex: 'net_weight_per_barrel', key: 'net_weight_per_barrel', width: 110, align: 'right' as const,
      render: (v: number) => v ? v.toLocaleString(undefined, { minimumFractionDigits: 2 }) : '-' },
    { title: '发货数量(kg)', dataIndex: 'quantity', key: 'quantity', width: 120, align: 'right' as const,
      render: (v: number) => v?.toLocaleString(undefined, { minimumFractionDigits: 2 }) },
    { title: '要求发货', dataIndex: 'requested_delivery_date', key: 'requested_delivery_date', width: 100 },
    { title: '实际发货', dataIndex: 'actual_delivery_date', key: 'actual_delivery_date', width: 100 },
    { title: '到货日期', dataIndex: 'arrival_date', key: 'arrival_date', width: 100 },
    {
      title: '状态', dataIndex: 'status', key: 'status', width: 90,
      render: (v: string) => {
        const s = STATUS_MAP[v] || STATUS_MAP.pending
        return <Tag color={s.color}>{s.text}</Tag>
      }
    },
    { title: '更新时间', dataIndex: 'update_time', key: 'update_time', width: 140,
      render: (v: string) => v ? dayjs(v).format('YYYY-MM-DD HH:mm') : '-' },
    { title: '备注', dataIndex: 'note', key: 'note', ellipsis: true, width: 150 },
    {
      key: 'action',
      title: '操作', width: 100,
      render: (_: any, r: DeliveryRecord) => (
        <Space>
          <Button size="small" icon={<EditOutlined />} onClick={() => handleEdit(r)} />
          <Popconfirm title="确定删除？" onConfirm={() => handleDelete(r.id)}>
            <Button size="small" danger icon={<DeleteOutlined />} />
          </Popconfirm>
        </Space>
      )
    }
  ]

  const colGroups: ColGroup[] = [
    { group: '基础信息', items: [
      { key: 'batch_no', label: '批次号' },
      { key: 'delivery_date', label: '登记日期' },
      { key: 'contract_no', label: '合同编号' },
      { key: 'customer_name', label: '客户' },
      { key: 'product_name', label: '产品' }
    ]},
    { group: '数量规格', items: [
      { key: 'barrels', label: '发货桶数' },
      { key: 'net_weight_per_barrel', label: '净重(公斤/桶)' },
      { key: 'quantity', label: '发货数量(kg)' }
    ]},
    { group: '日期状态', items: [
      { key: 'requested_delivery_date', label: '要求发货' },
      { key: 'actual_delivery_date', label: '实际发货' },
      { key: 'arrival_date', label: '到货日期' },
      { key: 'status', label: '状态' }
    ]},
    { group: '其他', items: [
      { key: 'update_time', label: '更新时间' },
      { key: 'note', label: '备注' }
    ]}
  ]
  const { hiddenCols, toggleCol, showAll, hideAll, reset } = useColumnVisibility([])
  const allColKeys = colGroups.flatMap(g => g.items.map(i => i.key))
  const visibleColumns = withSorters(columns.filter((c: any) => !c.key || !hiddenCols.has(c.key)))

  const filtered = data.filter(r => {
    if (!keyword) return true
    const k = keyword.toLowerCase()
    return (r.batch_no || '').toLowerCase().includes(k) ||
      (r.contract_no || '').toLowerCase().includes(k) ||
      (r.customer_name || '').toLowerCase().includes(k) ||
      (r.product_name || '').toLowerCase().includes(k)
  })

  const summary = {
    total: filtered.reduce((s, r) => s + (r.quantity || 0), 0),
    shipped: filtered.filter(r => r.status === 'shipped').reduce((s, r) => s + (r.quantity || 0), 0),
    arrived: filtered.filter(r => r.status === 'arrived').reduce((s, r) => s + (r.quantity || 0), 0),
    pending: filtered.filter(r => r.status === 'pending').reduce((s, r) => s + (r.quantity || 0), 0)
  }

  return (
    <div>
      <Row gutter={16} style={{ marginBottom: 16 }}>
        <Col span={6}>
          <Card size="small"><Statistic title="发货总量(kg)" value={summary.total} precision={2} /></Card>
        </Col>
        <Col span={6}>
          <Card size="small"><Statistic title="待发货(kg)" value={summary.pending} precision={2} valueStyle={{ color: '#C77C1E' }} /></Card>
        </Col>
        <Col span={6}>
          <Card size="small"><Statistic title="已发货(kg)" value={summary.shipped} precision={2} valueStyle={{ color: '#3A6EA5' }} /></Card>
        </Col>
        <Col span={6}>
          <Card size="small"><Statistic title="已到货(kg)" value={summary.arrived} precision={2} valueStyle={{ color: '#2E8B57' }} /></Card>
        </Col>
      </Row>

      <Space style={{ marginBottom: 16 }} wrap>
        <RangePicker value={dateRange} onChange={(v) => setDateRange(v as any)} />
        <Select value={statusFilter || undefined} onChange={(v) => setStatusFilter(v || '')} style={{ width: 120 }}
          allowClear placeholder="发货状态"
          options={[
            { label: '待发货', value: 'pending' },
            { label: '已发货', value: 'shipped' },
            { label: '已到货', value: 'arrived' }
          ]} />
        <Input prefix={<SearchOutlined />} placeholder="合同编号/客户/品名/批次号" value={keyword}
          onChange={e => setKeyword(e.target.value)} style={{ width: 240 }} allowClear />
        <Input placeholder="批次号" value={batchNo} onChange={e => setBatchNo(e.target.value)} style={{ width: 140 }} allowClear />
        <Button type="primary" icon={<PlusOutlined />} onClick={handleAdd}>新增发货</Button>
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
        scroll={{ x: 'max-content' }}
        pagination={{ pageSize: 20, showTotal: (t) => `共 ${t} 条` }}
        rowClassName={(r) => isSelected(r.id) ? 'row-selected' : ''}
        onRow={(r) => ({
          onClick: (e) => {
            const target = e.target as HTMLElement
            if (target.closest('button') || target.closest('a') || target.closest('.ant-popover')) return
            toggleRow(r.id)
          }
        })} />

      <Modal title={editing ? '编辑发货记录' : '新增发货记录'} open={modalOpen} onOk={handleSubmit}
        onCancel={() => setModalOpen(false)} width={600}>
        <Form form={form} layout="vertical">
          <Form.Item name="contract_id" label="关联合同" rules={[{ required: true, message: '请选择合同' }]}>
            <Select showSearch optionFilterProp="label" placeholder="选择合同"
              onChange={handleContractChange}
              options={contracts.map(c => ({
                label: `${c.contract_no || '未编号'} | ${c.customer_name || '-'}`,
                value: c.id
              }))} />
          </Form.Item>
          <Row gutter={16}>
            <Col span={8}>
              <Form.Item name="barrels" label="发货桶数">
                <InputNumber style={{ width: '100%' }} precision={2} min={0} placeholder="桶" />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="net_weight_per_barrel" label="净重(公斤/桶)">
                <InputNumber style={{ width: '100%' }} precision={2} min={0} placeholder="公斤/桶" />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="quantity" label="发货数量(kg)" rules={[{ required: true }]}>
                <InputNumber style={{ width: '100%' }} precision={2} min={0} />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={16}>
            <Col span={8}>
              <Form.Item name="delivery_date" label="登记日期" rules={[{ required: true }]}>
                <DatePicker style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="requested_delivery_date" label="要求发货日期" tooltip="保存后会同步到合同">
                <DatePicker style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="actual_delivery_date" label="实际发货日期">
                <DatePicker style={{ width: '100%' }} />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item name="arrival_date" label="到货日期">
                <DatePicker style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="status" label="状态">
                <Select options={[
                  { label: '待发货', value: 'pending' },
                  { label: '已发货', value: 'shipped' },
                  { label: '已到货', value: 'arrived' }
                ]} />
              </Form.Item>
            </Col>
          </Row>
          <Tooltip title="要求发货日期保存后会同步到合同；状态会根据日期自动联动：填到货日期=已到货；填发货日期=已发货；都不填=待发货">
            <Form.Item name="note" label="备注"><Input /></Form.Item>
          </Tooltip>
        </Form>
      </Modal>
    </div>
  )
}
