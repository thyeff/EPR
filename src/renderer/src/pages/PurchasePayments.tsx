import { useState, useEffect, useCallback } from 'react'
import {
  Table, Button, Modal, Form, Input, InputNumber, Select, DatePicker,
  Space, message, Popconfirm, Tag, Row, Col, Statistic, Card
} from 'antd'
import { PlusOutlined, EditOutlined, DeleteOutlined, ReloadOutlined, SearchOutlined } from '@ant-design/icons'
import { useCompany } from '../App'
import { Purchase, PurchasePayment } from '@shared/types'
import dayjs from 'dayjs'
import { useColumnVisibility, ColumnSettingsButton, type ColGroup } from '../components/ColumnSettings'
import { useRowSelection, BatchDeleteBar } from '../components/RowSelection'
import { withSorters } from '../components/tableSort'

const { RangePicker } = DatePicker

export default function PurchasePayments() {
  const { currentCompany } = useCompany()
  const [data, setData] = useState<any[]>([])
  const [purchases, setPurchases] = useState<Purchase[]>([])
  const [loading, setLoading] = useState(false)
  const [keyword, setKeyword] = useState('')
  const [methodFilter, setMethodFilter] = useState<string>('')
  const [dateRange, setDateRange] = useState<[dayjs.Dayjs, dayjs.Dayjs] | null>([dayjs().startOf('month'), dayjs().endOf('month')])
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<PurchasePayment | null>(null)
  const [form] = Form.useForm()
  const { selectedRowKeys, toggleRow, clearSelection, isSelected } = useRowSelection()

  // 加载所有采购合同及其付款记录，合并为平铺列表
  const load = useCallback(async () => {
    if (!currentCompany) return
    setLoading(true)
    try {
      const [list, pays] = await Promise.all([
        window.api.getPurchases(currentCompany.id),
        window.api.getAllPurchasePayments({ company_id: currentCompany.id })
      ])
      setPurchases(list)
      const map = new Map<number, Purchase>(list.map((p: Purchase) => [p.id, p]))
      const rows: any[] = (pays as any[]).map((pay: any) => {
        const p = map.get(pay.purchase_id)
        return {
          ...pay,
          purchase_no: p?.purchase_no || '',
          purchase_date: p?.purchase_date || '',
          supplier_name: p?.supplier_name || '',
          product_name: p?.product_name || '',
          barrels: p?.barrels || 0,
          net_weight_per_barrel: p?.net_weight_per_barrel || 0,
          quantity: p?.quantity || 0,
          contract_amount: p?.amount || 0
        }
      })
      rows.sort((a, b) => (b.payment_date || '').localeCompare(a.payment_date || ''))
      setData(rows)
    } catch (e) {
      console.error('付款登记加载失败:', e)
      message.error('数据加载失败: ' + String(e))
    }
    setLoading(false)
  }, [currentCompany])

  useEffect(() => {
    if (currentCompany) load()
  }, [currentCompany])

  // 客户端筛选
  const filtered = data.filter(r => {
    if (methodFilter && r.payment_method !== methodFilter) return false
    if (dateRange) {
      const d = r.payment_date ? dayjs(r.payment_date) : null
      if (!d) return false
      if (dateRange[0] && d.isBefore(dateRange[0], 'day')) return false
      if (dateRange[1] && d.isAfter(dateRange[1], 'day')) return false
    }
    if (keyword) {
      const k = keyword.toLowerCase()
      const hit = (r.purchase_no || '').toLowerCase().includes(k) ||
        (r.supplier_name || '').toLowerCase().includes(k) ||
        (r.product_name || '').toLowerCase().includes(k)
      if (!hit) return false
    }
    return true
  })

  // 统计卡片（按筛选后数据汇总）
  const totalCount = filtered.length
  const totalAmount = filtered.reduce((s, r) => s + (r.amount || 0), 0)
  const wireAmount = filtered.filter(r => r.payment_method === '电汇').reduce((s, r) => s + (r.amount || 0), 0)
  const acceptanceAmount = filtered.filter(r => r.payment_method === '承兑').reduce((s, r) => s + (r.amount || 0), 0)

  const handleAdd = () => {
    setEditing(null)
    form.resetFields()
    form.setFieldsValue({ payment_date: dayjs(), payment_method: '电汇' })
    setModalOpen(true)
  }

  const handleEdit = (record: any) => {
    setEditing(record)
    form.setFieldsValue({
      purchase_id: record.purchase_id,
      payment_date: record.payment_date ? dayjs(record.payment_date) : null,
      payment_method: record.payment_method,
      amount: record.amount,
      installment_desc: record.installment_desc,
      note: record.note
    })
    setModalOpen(true)
  }

  const handleDelete = async (id: number) => {
    await window.api.deletePurchasePayment(id)
    message.success('删除成功')
    load()
  }

  const handleBatchDelete = async () => {
    for (const key of selectedRowKeys) {
      await window.api.deletePurchasePayment(Number(key))
    }
    clearSelection()
    load()
  }

  const handleSubmit = async () => {
    const values = await form.validateFields()
    values.payment_date = values.payment_date ? dayjs(values.payment_date).format('YYYY-MM-DD') : null
    if (editing) {
      await window.api.updatePurchasePayment(editing.id, values)
      message.success('修改成功')
    } else {
      await window.api.addPurchasePayment(values)
      message.success('添加成功')
    }
    setModalOpen(false)
    load()
  }

  const columns = [
    { title: '序号', key: 'index', width: 60,
      render: (_: any, __: any, index: number) => index + 1 },
    { title: '采购单号', dataIndex: 'purchase_no', key: 'purchase_no', width: 120 },
    { title: '签订日期', dataIndex: 'purchase_date', key: 'purchase_date', width: 100 },
    { title: '供应商', dataIndex: 'supplier_name', key: 'supplier_name', width: 150 },
    { title: '品名', dataIndex: 'product_name', key: 'product_name', width: 120 },
    { title: '桶数', dataIndex: 'barrels', key: 'barrels', width: 90, align: 'right' as const,
      render: (v: number) => v ? v.toLocaleString() : '-' },
    { title: '每桶净重', dataIndex: 'net_weight_per_barrel', key: 'net_weight_per_barrel', width: 100, align: 'right' as const,
      render: (v: number) => v ? v.toFixed(2) : '-' },
    { title: '数量(公斤)', dataIndex: 'quantity', key: 'quantity', width: 110, align: 'right' as const,
      render: (v: number) => (v || 0).toLocaleString(undefined, { minimumFractionDigits: 2 }) },
    { title: '付款日期', dataIndex: 'payment_date', key: 'payment_date', width: 110 },
    { title: '付款金额（元）', dataIndex: 'amount', key: 'amount', width: 120, align: 'right' as const,
      render: (v: number) => v?.toLocaleString(undefined, { minimumFractionDigits: 2 }) },
    { title: '付款方式', dataIndex: 'payment_method', key: 'payment_method', width: 100,
      render: (v: string) => v === '电汇' ? <Tag color="blue">电汇</Tag> : <Tag color="purple">承兑</Tag> },
    { title: '期次说明', dataIndex: 'installment_desc', key: 'installment_desc', ellipsis: true, width: 150 },
    { title: '备注', dataIndex: 'note', key: 'note', ellipsis: true, width: 150 },
    {
      title: '操作', key: 'action', width: 110,
      render: (_: any, r: any) => (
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
      { key: 'purchase_no', label: '采购单号' },
      { key: 'purchase_date', label: '签订日期' },
      { key: 'supplier_name', label: '供应商' },
      { key: 'product_name', label: '品名' }
    ]},
    { group: '规格数量', items: [
      { key: 'barrels', label: '桶数' },
      { key: 'net_weight_per_barrel', label: '每桶净重' },
      { key: 'quantity', label: '数量(公斤)' }
    ]},
    { group: '付款详情', items: [
      { key: 'payment_date', label: '付款日期' },
      { key: 'amount', label: '付款金额' },
      { key: 'payment_method', label: '付款方式' },
      { key: 'installment_desc', label: '期次说明' },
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
          <Card size="small"><Statistic title="付款笔数" value={totalCount} /></Card>
        </Col>
        <Col span={6}>
          <Card size="small"><Statistic title="付款总额" value={totalAmount} precision={2} prefix="¥" /></Card>
        </Col>
        <Col span={6}>
          <Card size="small"><Statistic title="电汇金额" value={wireAmount} precision={2} prefix="¥" valueStyle={{ color: '#3A6EA5' }} /></Card>
        </Col>
        <Col span={6}>
          <Card size="small"><Statistic title="承兑金额" value={acceptanceAmount} precision={2} prefix="¥" valueStyle={{ color: '#6B5B95' }} /></Card>
        </Col>
      </Row>

      <Space style={{ marginBottom: 16 }} wrap>
        <Input prefix={<SearchOutlined />} placeholder="采购单号/供应商/品名" value={keyword}
          onChange={e => setKeyword(e.target.value)} style={{ width: 250 }} allowClear />
        <Select value={methodFilter || '全部'} onChange={(v) => setMethodFilter(v === '全部' ? '' : v)} style={{ width: 120 }}
          options={[{ label: '全部', value: '全部' }, { label: '电汇', value: '电汇' }, { label: '承兑', value: '承兑' }]} />
        <RangePicker value={dateRange} onChange={(v) => setDateRange(v as any)} />
        <Button type="primary" icon={<PlusOutlined />} onClick={handleAdd}>新增付款</Button>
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
          const total = pageData.reduce((s, r: any) => s + (r.amount || 0), 0)
          const amountColIndex = visibleColumns.findIndex((c: any) => c.key === 'amount')
          const labelColIndex = visibleColumns.length > 1 ? 1 : 0
          return (
            <Table.Summary fixed>
              <Table.Summary.Row>
                {visibleColumns.map((_: any, i: number) => (
                  <Table.Summary.Cell key={i} index={i}>
                    {i === labelColIndex ? '合计' : (i === amountColIndex ? `¥${total.toLocaleString(undefined, { minimumFractionDigits: 2 })}` : null)}
                  </Table.Summary.Cell>
                ))}
              </Table.Summary.Row>
            </Table.Summary>
          )
        }} />

      <Modal title={editing ? '编辑付款记录' : '新增付款记录'} open={modalOpen} onOk={handleSubmit}
        onCancel={() => setModalOpen(false)} width={560} okText="保存" cancelText="取消">
        <Form form={form} layout="vertical">
          <Form.Item name="purchase_id" label="选择采购合同" rules={[{ required: true, message: '请选择采购合同' }]}>
            <Select showSearch placeholder="选择采购合同"
              filterOption={(input, option) => {
                const p = purchases.find(x => x.id === option?.value)
                if (!p) return false
                const k = input.toLowerCase()
                return (p.purchase_no || '').toLowerCase().includes(k) ||
                  (p.supplier_name || '').toLowerCase().includes(k) ||
                  (p.product_name || '').toLowerCase().includes(k)
              }}
              options={purchases.map(p => ({
                label: `${p.purchase_no || '无编号'} - ${p.supplier_name || ''} - ${p.product_name || ''}`,
                value: p.id
              }))} />
          </Form.Item>
          <Form.Item shouldUpdate noStyle>
            {() => {
              const pid = form.getFieldValue('purchase_id')
              const p = purchases.find(x => x.id === pid)
              if (!p) return null
              return (
                <div style={{ background: '#fafafa', padding: 8, marginBottom: 16, borderRadius: 4 }}>
                  <Row gutter={16}>
                    <Col span={8}>
                      <span style={{ color: '#666' }}>供应商：</span>{p.supplier_name}
                    </Col>
                    <Col span={8}>
                      <span style={{ color: '#666' }}>品名：</span>{p.product_name}
                    </Col>
                    <Col span={8}>
                      <span style={{ color: '#666' }}>合同款：</span>¥{p.amount?.toFixed(2)}
                    </Col>
                  </Row>
                </div>
              )
            }}
          </Form.Item>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item name="payment_date" label="付款日期" rules={[{ required: true, message: '请选择付款日期' }]}>
                <DatePicker style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="payment_method" label="付款方式" rules={[{ required: true }]}>
                <Select options={[{ label: '电汇', value: '电汇' }, { label: '承兑', value: '承兑' }]} />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item name="amount" label="付款金额" rules={[{ required: true, message: '请输入付款金额' }]}>
            <InputNumber style={{ width: '100%' }} precision={2} min={0} />
          </Form.Item>
          <Form.Item name="installment_desc" label="期次说明" tooltip="如: 预付30% / 发货款65% / 质保5%">
            <Input placeholder="如: 预付30%" />
          </Form.Item>
          <Form.Item name="note" label="备注"><Input.TextArea rows={2} /></Form.Item>
        </Form>
      </Modal>
    </div>
  )
}
