import { useState, useEffect, useCallback } from 'react'
import {
  Table, Button, Modal, Form, Input, InputNumber, Select, DatePicker,
  Space, message, Popconfirm, Tag, Row, Col, Statistic, Card, Input as AntInput
} from 'antd'
import { PlusOutlined, EditOutlined, DeleteOutlined, ReloadOutlined, SearchOutlined } from '@ant-design/icons'
import { useCompany } from '../App'
import { PaymentRecord, Contract } from '@shared/types'
import dayjs from 'dayjs'
import { useColumnVisibility, ColumnSettingsButton, type ColGroup } from '../components/ColumnSettings'
import { useRowSelection, BatchDeleteBar } from '../components/RowSelection'
import { withSorters } from '../components/tableSort'

const { RangePicker } = DatePicker

// 收款状态映射
const PAY_STATUS_MAP: Record<string, { text: string; color: string }> = {
  pending: { text: '待确认', color: 'orange' },
  received: { text: '已收款', color: 'green' }
}

export default function Payments() {
  const { currentCompany } = useCompany()
  const [data, setData] = useState<any[]>([])
  const [contracts, setContracts] = useState<Contract[]>([])
  const [loading, setLoading] = useState(false)
  const [dateRange, setDateRange] = useState<[dayjs.Dayjs, dayjs.Dayjs] | null>([dayjs().startOf('month'), dayjs().endOf('month')])
  const [methodFilter, setMethodFilter] = useState<string>('')
  const [statusFilter, setStatusFilter] = useState<string>('')
  const [batchNo, setBatchNo] = useState('')
  const [keyword, setKeyword] = useState('')
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<PaymentRecord | null>(null)
  const [form] = Form.useForm()
  const { selectedRowKeys, toggleRow, clearSelection, isSelected } = useRowSelection()
  // 合同已收款记录（用于计算余额）
  const [contractPayments, setContractPayments] = useState<Record<number, number>>({})

  // 选择合同时自动填充建议金额（合同款 - 已收款，仅累计已收款状态的金额）
  const handleContractChange = async (contractId: number) => {
    const c = contracts.find(x => x.id === contractId)
    if (!c) return
    const payments = await window.api.getPaymentRecords(contractId)
    const paid = payments.filter((p: PaymentRecord) => p.status === 'received')
      .reduce((s: number, p: PaymentRecord) => s + (p.amount || 0), 0)
    const balance = (c.contract_amount || 0) - paid
    form.setFieldsValue({
      amount: balance > 0 ? Number(balance.toFixed(2)) : 0,
      installment_desc: c.payment_terms || '',
      status: 'received'
    })
    setContractPayments({ ...contractPayments, [contractId]: paid })
  }

  const load = useCallback(() => {
    if (!currentCompany) return
    setLoading(true)
    window.api.getAllPaymentRecords({
      company_id: currentCompany.id,
      date_from: dateRange?.[0]?.format('YYYY-MM-DD'),
      date_to: dateRange?.[1]?.format('YYYY-MM-DD'),
      payment_method: methodFilter || undefined,
      status: statusFilter || undefined,
      batch_no: batchNo || undefined
    }).then(d => {
      setData(d)
      setLoading(false)
    })
  }, [currentCompany, dateRange, methodFilter, statusFilter, batchNo])

  useEffect(() => {
    if (currentCompany) {
      load()
      window.api.getContracts({ company_id: currentCompany.id }).then(setContracts)
    }
  }, [currentCompany])

  useEffect(() => { load() }, [dateRange, methodFilter, statusFilter, batchNo])

  const handleAdd = () => {
    setEditing(null)
    form.resetFields()
    form.setFieldsValue({ payment_date: dayjs(), payment_method: '电汇', status: 'received' })
    setModalOpen(true)
  }

  const handleEdit = (record: PaymentRecord) => {
    setEditing(record)
    form.setFieldsValue({
      ...record,
      payment_date: record.payment_date ? dayjs(record.payment_date) : null
    })
    setModalOpen(true)
  }

  const handleDelete = async (id: number) => {
    await window.api.deletePaymentRecord(id)
    message.success('删除成功')
    load()
  }

  const handleBatchDelete = async () => {
    for (const key of selectedRowKeys) {
      await window.api.deletePaymentRecord(Number(key))
    }
    clearSelection()
    load()
  }

  const handleSubmit = async () => {
    const values = await form.validateFields()
    values.payment_date = values.payment_date ? dayjs(values.payment_date).format('YYYY-MM-DD') : null
    if (editing) {
      await window.api.updatePaymentRecord(editing.id, values)
      message.success('修改成功')
    } else {
      await window.api.addPaymentRecord(values)
      message.success('添加成功')
    }
    setModalOpen(false)
    load()
  }

  const columns = [
    { title: '批次号', key: 'batch_no', dataIndex: 'batch_no', width: 110,
      render: (v: string) => v ? <Tag color="cyan">{v}</Tag> : '-' },
    { title: '收款日期', key: 'payment_date', dataIndex: 'payment_date', width: 100 },
    { title: '合同编号', key: 'contract_no', dataIndex: 'contract_no', width: 120 },
    { title: '客户', key: 'customer_name', dataIndex: 'customer_name', width: 160 },
    {
      title: '收款方式', key: 'payment_method', dataIndex: 'payment_method', width: 100,
      render: (v: string) => v === '电汇' ? <Tag color="blue">电汇</Tag> : <Tag color="purple">承兑</Tag>
    },
    { title: '金额（元）', key: 'amount', dataIndex: 'amount', width: 120, align: 'right' as const,
      render: (v: number) => v?.toLocaleString(undefined, { minimumFractionDigits: 2 }) },
    {
      title: '状态', key: 'status', dataIndex: 'status', width: 90,
      render: (v: string) => {
        const s = PAY_STATUS_MAP[v] || PAY_STATUS_MAP.pending
        return <Tag color={s.color}>{s.text}</Tag>
      }
    },
    { title: '期次说明', key: 'installment_desc', dataIndex: 'installment_desc', ellipsis: true, width: 180 },
    { title: '更新时间', key: 'update_time', dataIndex: 'update_time', width: 140,
      render: (v: string) => v ? dayjs(v).format('YYYY-MM-DD HH:mm') : '-' },
    { title: '备注', key: 'note', dataIndex: 'note', ellipsis: true, width: 150 },
    {
      title: '操作', key: 'action', width: 100,
      render: (_: any, r: PaymentRecord) => (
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
      { key: 'payment_date', label: '收款日期' },
      { key: 'contract_no', label: '合同编号' },
      { key: 'customer_name', label: '客户' }
    ]},
    { group: '收款详情', items: [
      { key: 'payment_method', label: '收款方式' },
      { key: 'amount', label: '金额' },
      { key: 'status', label: '状态' },
      { key: 'installment_desc', label: '期次说明' }
    ]},
    { group: '其他', items: [
      { key: 'update_time', label: '更新时间' },
      { key: 'note', label: '备注' }
    ]}
  ]
  const { hiddenCols, toggleCol, showAll, hideAll, reset } = useColumnVisibility([])
  const allColKeys = colGroups.flatMap(g => g.items.map(i => i.key))
  const visibleColumns = withSorters(columns.filter((c: any) => !c.key || !hiddenCols.has(c.key)))

  const filtered = data.filter((r: any) => {
    if (!keyword) return true
    const k = keyword.toLowerCase()
    return (r.batch_no || '').toLowerCase().includes(k) ||
      (r.contract_no || '').toLowerCase().includes(k) ||
      (r.customer_name || '').toLowerCase().includes(k) ||
      (r.installment_desc || '').toLowerCase().includes(k)
  })

  const summary = {
    total: filtered.filter((r: any) => r.status === 'received').reduce((s: number, r: any) => s + (r.amount || 0), 0),
    wire: filtered.filter((r: any) => r.status === 'received' && r.payment_method === '电汇').reduce((s: number, r: any) => s + (r.amount || 0), 0),
    acceptance: filtered.filter((r: any) => r.status === 'received' && r.payment_method === '承兑').reduce((s: number, r: any) => s + (r.amount || 0), 0),
    received: filtered.filter((r: any) => r.status === 'received').reduce((s: number, r: any) => s + (r.amount || 0), 0)
  }

  return (
    <div>
      <Row gutter={16} style={{ marginBottom: 16 }}>
        <Col span={6}>
          <Card size="small"><Statistic title="收款总额" value={summary.total} precision={2} prefix="¥" /></Card>
        </Col>
        <Col span={6}>
          <Card size="small"><Statistic title="已收款" value={summary.received} precision={2} prefix="¥" valueStyle={{ color: '#52c41a' }} /></Card>
        </Col>
        <Col span={6}>
          <Card size="small"><Statistic title="电汇" value={summary.wire} precision={2} prefix="¥" valueStyle={{ color: '#1677ff' }} /></Card>
        </Col>
        <Col span={6}>
          <Card size="small"><Statistic title="承兑" value={summary.acceptance} precision={2} prefix="¥" valueStyle={{ color: '#722ed1' }} /></Card>
        </Col>
      </Row>

      <Space style={{ marginBottom: 16 }} wrap>
        <RangePicker value={dateRange} onChange={(v) => setDateRange(v as any)} />
        <Select value={methodFilter || undefined} onChange={(v) => setMethodFilter(v || '')} style={{ width: 120 }}
          allowClear placeholder="收款方式"
          options={[{ label: '电汇', value: '电汇' }, { label: '承兑', value: '承兑' }]} />
        <Select value={statusFilter || undefined} onChange={(v) => setStatusFilter(v || '')} style={{ width: 120 }}
          allowClear placeholder="收款状态"
          options={[{ label: '待确认', value: 'pending' }, { label: '已收款', value: 'received' }]} />
        <AntInput prefix={<SearchOutlined />} placeholder="合同编号/客户/批次号/期次说明" value={keyword}
          onChange={e => setKeyword(e.target.value)} style={{ width: 250 }} allowClear />
        <AntInput placeholder="批次号" value={batchNo} onChange={e => setBatchNo(e.target.value)} style={{ width: 140 }} allowClear />
        <Button type="primary" icon={<PlusOutlined />} onClick={handleAdd}>新增收款</Button>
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

      <Modal title={editing ? '编辑收款记录' : '新增收款记录'} open={modalOpen} onOk={handleSubmit}
        onCancel={() => setModalOpen(false)} width={520}>
        <Form form={form} layout="vertical">
          <Form.Item name="contract_id" label="关联合同" rules={[{ required: true, message: '请选择合同' }]}>
            <Select showSearch optionFilterProp="label" placeholder="选择合同"
              options={contracts.map(c => ({
                label: `${c.contract_no || '无编号'} - ${c.customer_name || ''} (${c.contract_date || ''})`,
                value: c.id
              }))}
              onChange={handleContractChange} />
          </Form.Item>
          <Form.Item shouldUpdate noStyle>
            {() => {
              const cid = form.getFieldValue('contract_id')
              const c = contracts.find(x => x.id === cid)
              if (!c) return null
              const paid = contractPayments[cid] || 0
              const balance = (c.contract_amount || 0) - paid
              return (
                <div style={{ background: '#fafafa', padding: 8, marginBottom: 16, borderRadius: 4 }}>
                  <Row gutter={16}>
                    <Col span={8}>
                      <span style={{ color: '#666' }}>客户：</span>{c.customer_name}
                    </Col>
                    <Col span={8}>
                      <span style={{ color: '#666' }}>合同款：</span>¥{c.contract_amount?.toFixed(2)}
                    </Col>
                    <Col span={8}>
                      <span style={{ color: '#666' }}>未收款：</span>
                      <span style={{ color: balance > 0 ? '#ff4d4f' : '#52c41a', fontWeight: 600 }}>
                        ¥{balance.toFixed(2)}
                      </span>
                    </Col>
                  </Row>
                </div>
              )
            }}
          </Form.Item>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item name="payment_date" label="收款日期" rules={[{ required: true }]}>
                <DatePicker style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="payment_method" label="收款方式" rules={[{ required: true }]}>
                <Select options={[{ label: '电汇', value: '电汇' }, { label: '承兑', value: '承兑' }]} />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item name="amount" label="应收款金额" rules={[{ required: true, message: '请输入金额' }]}>
                <InputNumber style={{ width: '100%' }} precision={2} min={0} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="status" label="状态" rules={[{ required: true }]}>
                <Select options={[
                  { label: '待确认', value: 'pending' },
                  { label: '已收款', value: 'received' }
                ]} />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item name="installment_desc" label="期次说明" tooltip="如: 预付30% / 发货款65% / 质保5%">
            <Input placeholder="如: 预付30%" />
          </Form.Item>
          <Form.Item name="note" label="备注"><Input.TextArea rows={2} /></Form.Item>
        </Form>
      </Modal>
    </div>
  )
}
