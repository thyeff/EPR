import { useState, useEffect, useCallback, useMemo } from 'react'
import {
  Table, Button, Modal, Form, Input, InputNumber, DatePicker,
  Space, message, Tag, Row, Col, Statistic, Card, Input as AntInput,
  Select, Popconfirm
} from 'antd'
import {
  EditOutlined, ReloadOutlined, SearchOutlined, FileTextOutlined, PlusOutlined, DeleteOutlined
} from '@ant-design/icons'
import { useCompany } from '../App'
import { Contract } from '@shared/types'
import { useColumnVisibility, ColumnSettingsButton, type ColGroup } from '../components/ColumnSettings'
import { useRowSelection, BatchDeleteBar } from '../components/RowSelection'
import { withSorters } from '../components/tableSort'
import dayjs from 'dayjs'

const { RangePicker } = DatePicker

interface SalesInvoiceRecord {
  id: number
  contract_id: number
  contract_no?: string
  customer_name?: string
  product_name?: string
  invoice_date: string
  invoice_number: string
  invoice_barrels: number
  invoice_net_weight_per_barrel: number
  invoice_quantity: number
  invoice_amount: number
  payment_due_date: string
  note: string
  batch_no: string
  create_time: string
  update_time?: string
}

export default function Invoices() {
  const { currentCompany } = useCompany()
  const [data, setData] = useState<SalesInvoiceRecord[]>([])
  const [contracts, setContracts] = useState<Contract[]>([])
  const [loading, setLoading] = useState(false)
  const [keyword, setKeyword] = useState('')
  const [statusFilter, setStatusFilter] = useState<string>('all')
  const [dateRange, setDateRange] = useState<[dayjs.Dayjs, dayjs.Dayjs] | null>([dayjs().startOf('month'), dayjs().endOf('month')])
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<SalesInvoiceRecord | null>(null)
  const [form] = Form.useForm()
  const { selectedRowKeys, toggleRow, clearSelection, isSelected } = useRowSelection()
  const [selectedContractId, setSelectedContractId] = useState<number | undefined>(undefined)

  const load = useCallback(() => {
    if (!currentCompany) return
    setLoading(true)
    Promise.all([
      window.api.getAllSalesInvoiceRecords({ company_id: currentCompany.id }),
      window.api.getContracts({ company_id: currentCompany.id })
    ]).then(([d, c]) => {
      setData(d)
      setContracts(c)
      setLoading(false)
    })
  }, [currentCompany])

  useEffect(() => { load() }, [currentCompany])

  const filtered = data.filter(r => {
    const contract = contracts.find(c => c.id === r.contract_id)
    if (statusFilter === 'overdue') {
      if (!r.payment_due_date) return false
      if (contract?.payment_received_date) return false
      return dayjs(r.payment_due_date).isBefore(dayjs(), 'day')
    }
    if (dateRange) {
      const d = r.invoice_date || ''
      if (d && (d < dateRange[0].format('YYYY-MM-DD') || d > dateRange[1].format('YYYY-MM-DD'))) return false
    }
    if (keyword) {
      const k = keyword.toLowerCase()
      return (r.contract_no || '').toLowerCase().includes(k) ||
        (r.customer_name || '').toLowerCase().includes(k) ||
        (r.product_name || '').toLowerCase().includes(k) ||
        (r.invoice_number || '').toLowerCase().includes(k) ||
        (r.batch_no || '').toLowerCase().includes(k)
    }
    return true
  })

  const stats = {
    total: filtered.length,
    totalAmount: filtered.reduce((s, r) => s + (r.invoice_amount || 0), 0),
    thisMonthAmount: filtered.filter(r => {
      if (!r.invoice_date) return false
      return dayjs(r.invoice_date).format('YYYY-MM') === dayjs().format('YYYY-MM')
    }).reduce((s, r) => s + (r.invoice_amount || 0), 0),
    overdueCount: filtered.filter(r => r.payment_due_date && dayjs(r.payment_due_date).isBefore(dayjs(), 'day')).length
  }

  const getInvoiceStatus = (r: SalesInvoiceRecord) => {
    const c = contracts.find(x => x.id === r.contract_id)
    if (c?.payment_received_date) return <Tag color="green">已收款</Tag>
    if (r.payment_due_date && dayjs(r.payment_due_date).isBefore(dayjs(), 'day')) return <Tag color="red">逾期</Tag>
    return <Tag color="blue">已开票</Tag>
  }

  const handleAdd = () => {
    setEditing(null)
    setSelectedContractId(undefined)
    form.resetFields()
    form.setFieldsValue({
      invoice_date: dayjs(),
      invoice_barrels: 0,
      invoice_net_weight_per_barrel: 0,
      invoice_quantity: 0,
      invoice_amount: 0,
      payment_due_date: null
    })
    setModalOpen(true)
  }

  const handleEdit = (r: SalesInvoiceRecord) => {
    setEditing(r)
    setSelectedContractId(r.contract_id)
    form.resetFields()
    form.setFieldsValue({
      contract_id: r.contract_id,
      invoice_date: r.invoice_date ? dayjs(r.invoice_date) : null,
      invoice_number: r.invoice_number || '',
      invoice_barrels: r.invoice_barrels || 0,
      invoice_net_weight_per_barrel: r.invoice_net_weight_per_barrel || 0,
      invoice_quantity: r.invoice_quantity || 0,
      invoice_amount: r.invoice_amount || 0,
      payment_due_date: r.payment_due_date ? dayjs(r.payment_due_date) : null,
      note: r.note || ''
    })
    setModalOpen(true)
  }

  const handleSubmit = async () => {
    const values = await form.validateFields()
    const cid = editing ? editing.contract_id : selectedContractId
    if (!cid) {
      message.warning('请先选择合同')
      return
    }
    const payload = {
      contract_id: cid,
      invoice_date: values.invoice_date ? dayjs(values.invoice_date).format('YYYY-MM-DD') : null,
      invoice_number: values.invoice_number || '',
      invoice_barrels: values.invoice_barrels || 0,
      invoice_net_weight_per_barrel: values.invoice_net_weight_per_barrel || 0,
      invoice_quantity: values.invoice_quantity || 0,
      invoice_amount: values.invoice_amount || 0,
      payment_due_date: values.payment_due_date ? dayjs(values.payment_due_date).format('YYYY-MM-DD') : null,
      note: values.note || ''
    }
    if (editing) {
      await window.api.updateSalesInvoice(editing.id, payload)
      message.success('修改成功')
    } else {
      await window.api.addSalesInvoice(payload)
      message.success('开票登记成功')
    }
    setModalOpen(false)
    load()
  }

  const handleDelete = async (id: number) => {
    await window.api.deleteSalesInvoice(id)
    message.success('删除成功')
    clearSelection()
    load()
  }

  const handleBatchDelete = async () => {
    let success = 0, failed = 0
    for (const key of selectedRowKeys) {
      try {
        await window.api.deleteSalesInvoice(Number(key))
        success++
      } catch {
        failed++
      }
    }
    message.success(`批量删除完成：成功 ${success} 条${failed > 0 ? `，失败 ${failed} 条` : ''}`)
    clearSelection()
    load()
  }

  const selectedContract = useMemo(() => contracts.find(c => c.id === selectedContractId), [contracts, selectedContractId])

  const columns = [
    { key: 'index', title: '序号', width: 50, render: (_: any, __: any, idx: number) => idx + 1 },
    { title: '批次号', dataIndex: 'batch_no', key: 'batch_no', width: 110, render: (v: string) => <Tag color="purple">{v}</Tag> },
    { title: '合同编号', dataIndex: 'contract_no', key: 'contract_no', width: 120 },
    { title: '单位名称', dataIndex: 'customer_name', key: 'customer_name', width: 160 },
    { title: '品名', dataIndex: 'product_name', key: 'product_name', width: 120 },
    { title: '开票日期', dataIndex: 'invoice_date', key: 'invoice_date', width: 100 },
    { title: '开票数量(桶)', dataIndex: 'invoice_barrels', key: 'invoice_barrels', width: 100, align: 'right' as const,
      render: (v: number) => v || '-' },
    { title: '每桶净重(公斤)', dataIndex: 'invoice_net_weight_per_barrel', key: 'invoice_net_weight_per_barrel', width: 120, align: 'right' as const,
      render: (v: number) => v || '-' },
    { title: '开票数量(公斤)', dataIndex: 'invoice_quantity', key: 'invoice_quantity', width: 120, align: 'right' as const,
      render: (v: number) => v?.toFixed(2) },
    { title: '开票金额（元）', dataIndex: 'invoice_amount', key: 'invoice_amount', width: 120, align: 'right' as const,
      render: (v: number) => v ? <span style={{ color: '#3A6EA5' }}>{v.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span> : '-' },
    { title: '发票号', dataIndex: 'invoice_number', key: 'invoice_number', width: 180,
      render: (v: string) => v || '-' },
    { title: '应收款到期日', dataIndex: 'payment_due_date', key: 'payment_due_date', width: 110,
      render: (v: string) => {
        if (!v) return '-'
        const overdue = dayjs(v).isBefore(dayjs(), 'day')
        return overdue ? <Tag color="red">{v}</Tag> : v
      } },
    { key: 'status_col', title: '状态', width: 90, render: (_: any, r: SalesInvoiceRecord) => getInvoiceStatus(r) },
    { key: 'action', title: '操作', width: 120,
      render: (_: any, r: SalesInvoiceRecord) => (
        <Space size="small">
          <Button size="small" type="primary" icon={<EditOutlined />} onClick={() => handleEdit(r)}>编辑</Button>
          <Popconfirm title="确定删除此开票记录？" onConfirm={() => handleDelete(r.id)} okText="删除" cancelText="取消" okButtonProps={{ danger: true }}>
            <Button size="small" danger icon={<DeleteOutlined />}>删除</Button>
          </Popconfirm>
        </Space>
      ) }
  ]

  const colGroups: ColGroup[] = [
    { group: '基础信息', items: [
      { key: 'batch_no', label: '批次号' },
      { key: 'contract_no', label: '合同编号' },
      { key: 'customer_name', label: '单位名称' },
      { key: 'product_name', label: '品名' },
    ]},
    { group: '开票信息', items: [
      { key: 'invoice_date', label: '开票日期' },
      { key: 'invoice_barrels', label: '开票数量(桶)' },
      { key: 'invoice_net_weight_per_barrel', label: '每桶净重(公斤)' },
      { key: 'invoice_quantity', label: '开票数量(公斤)' },
      { key: 'invoice_amount', label: '开票金额' },
      { key: 'invoice_number', label: '发票号' },
    ]},
    { group: '收款信息', items: [
      { key: 'payment_due_date', label: '应收款到期日' },
    ]},
  ]
  const { hiddenCols, toggleCol, showAll, hideAll, reset } = useColumnVisibility([])
  const allColKeys = colGroups.flatMap(g => g.items.map(i => i.key))
  const visibleColumns = withSorters(columns.filter((c: any) => !c.key || !hiddenCols.has(c.key)))

  return (
    <div>
      <Card size="small" style={{ marginBottom: 12 }}>
        <Row gutter={16}>
          <Col span={6}><Statistic title="开票记录数" value={stats.total} prefix={<FileTextOutlined />} /></Col>
          <Col span={6}><Statistic title="开票总金额" value={stats.totalAmount} precision={2} prefix="¥" valueStyle={{ color: '#3A6EA5' }} /></Col>
          <Col span={6}><Statistic title="本月开票金额" value={stats.thisMonthAmount} precision={2} prefix="¥" valueStyle={{ color: '#2E8B57' }} /></Col>
          <Col span={6}><Statistic title="逾期记录" value={stats.overdueCount} valueStyle={{ color: '#C9483B' }} /></Col>
        </Row>
      </Card>

      <Card size="small">
        <Space style={{ marginBottom: 12 }} wrap>
          <AntInput.Search
            placeholder="合同编号/单位/品名/票号/批次号"
            value={keyword}
            onChange={e => setKeyword(e.target.value)}
            style={{ width: 280 }}
            allowClear
          />
          <Select value={statusFilter} onChange={setStatusFilter} style={{ width: 120 }}>
            <Select.Option value="all">全部</Select.Option>
            <Select.Option value="overdue">逾期未收</Select.Option>
          </Select>
          <RangePicker value={dateRange} onChange={(v) => setDateRange(v as any)} />
          <Button type="primary" icon={<PlusOutlined />} onClick={handleAdd}>新增开票</Button>
          <Button icon={<ReloadOutlined />} onClick={load}>刷新</Button>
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
          entityName="条开票记录"
        />

        <Table
          columns={visibleColumns}
          dataSource={filtered}
          rowKey="id"
          size="small"
          loading={loading}
          scroll={{ x: 'max-content' }}
          pagination={{ pageSize: 15, showTotal: (t) => `共 ${t} 条` }}
          rowClassName={(r) => isSelected(r.id) ? 'row-selected' : ''}
          onRow={(r) => ({
            onClick: (e) => {
              const target = e.target as HTMLElement
              if (target.closest('button') || target.closest('a') || target.closest('.ant-popover') || target.closest('.ant-popconfirm')) return
              toggleRow(r.id)
            }
          })}
        />
      </Card>

      <Modal
        title={editing ? `编辑开票记录 - ${editing.batch_no}` : '新增开票登记'}
        open={modalOpen}
        onOk={handleSubmit}
        onCancel={() => setModalOpen(false)}
        okText="保存"
        cancelText="取消"
        width={640}
      >
        <Form form={form} layout="vertical">
          {!editing && (
            <Form.Item name="contract_id" label="选择合同" rules={[{ required: true, message: '请选择合同' }]}>
              <Select
                showSearch
                placeholder="搜索合同编号/客户/品名"
                value={selectedContractId}
                onChange={(v) => {
                  setSelectedContractId(v)
                  const c = contracts.find(x => x.id === v)
                  if (c) {
                    // 默认取剩余未开部分（金额、数量、桶数），已开满时为 0
                    const mine = data.filter(r => r.contract_id === v)
                    const sum = (k: 'invoice_amount' | 'invoice_quantity' | 'invoice_barrels') => mine.reduce((s, r) => s + (r[k] || 0), 0)
                    const left = (total: number, used: number) => Number(Math.max(0, total - used).toFixed(2))
                    form.setFieldsValue({
                      invoice_barrels: left(c.barrels || 0, sum('invoice_barrels')),
                      invoice_net_weight_per_barrel: c.net_weight_per_barrel || 0,
                      invoice_quantity: left(c.quantity || 0, sum('invoice_quantity')),
                      invoice_amount: left(c.contract_amount || 0, sum('invoice_amount'))
                    })
                  }
                }}
                style={{ width: '100%' }}
                optionFilterProp="label"
                options={contracts.map(c => {
                  const invoicedTotal = data.filter(r => r.contract_id === c.id).reduce((s, r) => s + (r.invoice_amount || 0), 0)
                  const remaining = (c.contract_amount || 0) - invoicedTotal
                  return {
                    label: `${c.contract_no || '无编号'} | ${c.customer_name || ''} | ${c.product_name || ''} | 合同额¥${(c.contract_amount||0).toFixed(0)} | 已开¥${invoicedTotal.toFixed(0)} | 剩余¥${remaining.toFixed(0)}`,
                    value: c.id
                  }
                })}
              />
            </Form.Item>
          )}
          {selectedContract && (
            <div style={{ marginBottom: 16, padding: 12, background: '#fafafa', borderRadius: 4 }}>
              <Space size="large" wrap>
                <span>客户：<b>{selectedContract.customer_name}</b></span>
                <span>品名：<b>{selectedContract.product_name}</b></span>
                <span>合同款：<b>¥{(selectedContract.contract_amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</b></span>
              </Space>
              {!editing && (() => {
                const invoicedTotal = data.filter(r => r.contract_id === selectedContract.id).reduce((s, r) => s + (r.invoice_amount || 0), 0)
                const remaining = (selectedContract.contract_amount || 0) - invoicedTotal
                return (
                  <div style={{ marginTop: 8, fontSize: 12, color: '#666' }}>
                    已开票金额：<span style={{ color: '#3A6EA5' }}>¥{invoicedTotal.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                    {'  '}剩余未开：<span style={{ color: remaining > 0 ? '#C77C1E' : '#2E8B57' }}>¥{remaining.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                  </div>
                )
              })()}
            </div>
          )}
          <Row gutter={16}>
            <Col span={8}>
              <Form.Item name="invoice_barrels" label="开票数量(桶)">
                <InputNumber style={{ width: '100%' }} precision={2} min={0} placeholder="桶数" />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="invoice_net_weight_per_barrel" label="每桶净重(公斤/桶)">
                <InputNumber style={{ width: '100%' }} precision={2} min={0} placeholder="公斤/桶" />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="invoice_quantity" label="开票数量(公斤)">
                <InputNumber style={{ width: '100%' }} precision={2} min={0} placeholder="公斤" />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item name="invoice_date" label="开票日期" rules={[{ required: true, message: '请选择开票日期' }]}>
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
          <Form.Item name="invoice_amount" label="开票金额" rules={[{ required: true, message: '请输入开票金额' }]}>
            <InputNumber style={{ width: '100%' }} precision={2} min={0} />
          </Form.Item>
          <Form.Item name="note" label="备注">
            <Input.TextArea rows={2} placeholder="备注信息（可选）" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}
