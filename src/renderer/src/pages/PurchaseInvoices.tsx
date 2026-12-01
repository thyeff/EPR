import { useState, useEffect, useCallback } from 'react'
import {
  Table, Button, Modal, Form, Input, InputNumber, DatePicker,
  Space, message, Popconfirm, Row, Col, Statistic, Card, Select
} from 'antd'
import {
  PlusOutlined, EditOutlined, DeleteOutlined, ReloadOutlined,
  SearchOutlined, FileTextOutlined
} from '@ant-design/icons'
import { useCompany } from '../App'
import { Purchase } from '@shared/types'
import { useColumnVisibility, ColumnSettingsButton, type ColGroup } from '../components/ColumnSettings'
import { useRowSelection, BatchDeleteBar } from '../components/RowSelection'
import { withSorters } from '../components/tableSort'
import dayjs from 'dayjs'

const { RangePicker } = DatePicker
const { TextArea } = Input

export default function PurchaseInvoices() {
  const { currentCompany } = useCompany()
  const [data, setData] = useState<any[]>([])
  const [purchases, setPurchases] = useState<Purchase[]>([])
  const [loading, setLoading] = useState(false)
  const [keyword, setKeyword] = useState('')
  const [dateRange, setDateRange] = useState<[dayjs.Dayjs, dayjs.Dayjs] | null>([dayjs().startOf('month'), dayjs().endOf('month')])
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<any>(null)
  const [selectedPurchaseId, setSelectedPurchaseId] = useState<number | undefined>(undefined)
  const [form] = Form.useForm()
  const { selectedRowKeys, toggleRow, clearSelection, isSelected } = useRowSelection()

  const load = useCallback(() => {
    if (!currentCompany) return
    setLoading(true)
    Promise.all([
      window.api.getAllPurchaseInvoices({ company_id: currentCompany.id }),
      window.api.getPurchases(currentCompany.id)
    ]).then(([invoices, pur]) => {
      const map = new Map<number, Purchase>(pur.map((p: Purchase) => [p.id, p]))
      const enriched = (invoices as any[]).map((inv: any) => {
        const p = map.get(inv.purchase_id)
        return {
          ...inv,
          purchase_date: p?.purchase_date || '',
          barrels: p?.barrels || 0,
          net_weight_per_barrel: p?.net_weight_per_barrel || 0,
          quantity: p?.quantity || 0,
          amount: p?.amount || 0
        }
      })
      setData(enriched)
      setPurchases(pur)
      setLoading(false)
    }).catch((e) => {
      console.error('收票登记加载失败:', e)
      message.error('数据加载失败: ' + String(e))
      setLoading(false)
    })
  }, [currentCompany])

  useEffect(() => { load() }, [currentCompany])

  const selectedPurchase = purchases.find(p => p.id === selectedPurchaseId)

  // 客户端筛选
  const filtered = data.filter(r => {
    if (keyword) {
      const k = keyword.toLowerCase()
      const hit = (r.purchase_no || '').toLowerCase().includes(k) ||
        (r.supplier_name || '').toLowerCase().includes(k) ||
        (r.product_name || '').toLowerCase().includes(k) ||
        (r.invoice_number || '').toLowerCase().includes(k)
      if (!hit) return false
    }
    if (dateRange) {
      const d = r.invoice_date || ''
      if (!d || d < dateRange[0].format('YYYY-MM-DD') || d > dateRange[1].format('YYYY-MM-DD')) return false
    }
    return true
  })

  // 统计（与表格同口径，按当前筛选）
  const stats = {
    count: filtered.length,
    totalAmount: filtered.reduce((s, r) => s + (r.invoice_amount || 0), 0),
    thisMonthAmount: filtered.filter(r => r.invoice_date && dayjs(r.invoice_date).format('YYYY-MM') === dayjs().format('YYYY-MM'))
      .reduce((s, r) => s + (r.invoice_amount || 0), 0),
    uninvoicedCount: purchases.filter(p => !data.some(r => r.purchase_id === p.id)).length
  }

  const handleAdd = () => {
    setEditing(null)
    setSelectedPurchaseId(undefined)
    form.resetFields()
    form.setFieldsValue({ invoice_date: dayjs() })
    setModalOpen(true)
  }

  const handleEdit = (r: any) => {
    setEditing(r)
    setSelectedPurchaseId(r.purchase_id)
    form.resetFields()
    form.setFieldsValue({
      invoice_date: r.invoice_date ? dayjs(r.invoice_date) : dayjs(),
      payment_due_date: r.payment_due_date ? dayjs(r.payment_due_date) : null,
      receiver: r.receiver || '',
      invoice_number: r.invoice_number || '',
      invoice_barrels: r.invoice_barrels || 0,
      invoice_net_weight_per_barrel: r.invoice_net_weight_per_barrel || 0,
      invoice_quantity: r.invoice_quantity || 0,
      invoice_amount: r.invoice_amount || 0,
      note: r.note || ''
    })
    setModalOpen(true)
  }

  const handleSubmit = async () => {
    const values = await form.validateFields()
    if (!selectedPurchaseId) {
      message.warning('请选择采购合同')
      return
    }
    const invoiceDate = values.invoice_date ? dayjs(values.invoice_date).format('YYYY-MM-DD') : null
    const paymentDueDate = values.payment_due_date ? dayjs(values.payment_due_date).format('YYYY-MM-DD') : null
    const payload = {
      purchase_id: selectedPurchaseId,
      invoice_date: invoiceDate,
      payment_due_date: paymentDueDate,
      invoice_number: values.invoice_number || '',
      invoice_barrels: values.invoice_barrels || 0,
      invoice_net_weight_per_barrel: values.invoice_net_weight_per_barrel || 0,
      invoice_quantity: values.invoice_quantity || 0,
      invoice_amount: values.invoice_amount || 0,
      receiver: values.receiver || '',
      note: values.note || ''
    }
    if (editing) {
      await window.api.updatePurchaseInvoice(editing.id, payload)
      message.success('修改成功')
    } else {
      await window.api.addPurchaseInvoice(payload)
      message.success('新增成功')
    }
    setModalOpen(false)
    load()
  }

  const handleDelete = async (id: number) => {
    await window.api.deletePurchaseInvoice(id)
    message.success('删除成功')
    load()
  }

  const handleBatchDelete = async () => {
    for (const key of selectedRowKeys) {
      await window.api.deletePurchaseInvoice(Number(key))
    }
    clearSelection()
    load()
  }

  const columns = [
    { title: '序号', key: 'index', width: 50, render: (_: any, __: any, idx: number) => idx + 1 },
    { title: '采购单号', key: 'purchase_no', dataIndex: 'purchase_no', width: 120 },
    { title: '签订日期', key: 'purchase_date', dataIndex: 'purchase_date', width: 100, render: (v: string) => v || '-' },
    { title: '供应商', key: 'supplier_name', dataIndex: 'supplier_name', width: 160 },
    { title: '品名', key: 'product_name', dataIndex: 'product_name', width: 120 },
    { title: '桶数', key: 'barrels', dataIndex: 'barrels', width: 90, align: 'right' as const, render: (v: number) => v || '-' },
    { title: '每桶净重', key: 'net_weight_per_barrel', dataIndex: 'net_weight_per_barrel', width: 110, align: 'right' as const, render: (v: number) => v || '-' },
    { title: '数量(公斤)', key: 'quantity', dataIndex: 'quantity', width: 110, align: 'right' as const, render: (v: number) => v?.toLocaleString(undefined, { minimumFractionDigits: 2 }) },
    { title: '开票日期', key: 'invoice_date', dataIndex: 'invoice_date', width: 100, render: (v: string) => v || '-' },
    { title: '发票号', key: 'invoice_number', dataIndex: 'invoice_number', width: 180, render: (v: string) => v ? <span style={{ color: '#3A6EA5' }}>{v}</span> : '-' },
    { title: '开票桶数', key: 'invoice_barrels', dataIndex: 'invoice_barrels', width: 100, align: 'right' as const, render: (v: number) => v || '-' },
    { title: '每桶净重(公斤/桶)', key: 'invoice_net_weight_per_barrel', dataIndex: 'invoice_net_weight_per_barrel', width: 140, align: 'right' as const, render: (v: number) => v || '-' },
    { title: '开票数量(公斤)', key: 'invoice_quantity', dataIndex: 'invoice_quantity', width: 120, align: 'right' as const, render: (v: number) => v?.toLocaleString(undefined, { minimumFractionDigits: 2 }) },
    { title: '开票金额（元）', key: 'invoice_amount', dataIndex: 'invoice_amount', width: 120, align: 'right' as const, render: (v: number) => v ? <span style={{ color: '#3A6EA5' }}>{v.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span> : '-' },
    { title: '应付款到期日', key: 'payment_due_date', dataIndex: 'payment_due_date', width: 110, render: (v: string) => v || '-' },
    { title: '经办人', key: 'receiver', dataIndex: 'receiver', width: 90, render: (v: string) => v || '-' },
    { title: '备注', key: 'note', dataIndex: 'note', ellipsis: true, render: (v: string) => v || '-' },
    { title: '操作', key: 'action', width: 120, render: (_: any, r: any) => (
      <Space size="small">
        <Button size="small" type="link" icon={<EditOutlined />} onClick={() => handleEdit(r)}>编辑</Button>
        <Popconfirm title="确定删除？" onConfirm={() => handleDelete(r.id)}>
          <Button size="small" type="link" danger icon={<DeleteOutlined />}>删除</Button>
        </Popconfirm>
      </Space>
    ) }
  ]

  const colGroups: ColGroup[] = [
    { group: '基础信息', items: [
      { key: 'purchase_no', label: '采购单号' },
      { key: 'purchase_date', label: '签订日期' },
      { key: 'supplier_name', label: '供应商' },
      { key: 'product_name', label: '品名' },
    ]},
    { group: '采购数量', items: [
      { key: 'barrels', label: '桶数' },
      { key: 'net_weight_per_barrel', label: '每桶净重' },
      { key: 'quantity', label: '数量(公斤)' },
    ]},
    { group: '开票信息', items: [
      { key: 'invoice_date', label: '开票日期' },
      { key: 'invoice_number', label: '发票号' },
      { key: 'invoice_barrels', label: '开票桶数' },
      { key: 'invoice_net_weight_per_barrel', label: '每桶净重(公斤/桶)' },
      { key: 'invoice_quantity', label: '开票数量(公斤)' },
      { key: 'invoice_amount', label: '开票金额' },
    ]},
    { group: '其他', items: [
      { key: 'payment_due_date', label: '应付款到期日' },
      { key: 'receiver', label: '经办人' },
      { key: 'note', label: '备注' },
    ]},
  ]
  const { hiddenCols, toggleCol, showAll, hideAll, reset } = useColumnVisibility([])
  const allColKeys = colGroups.flatMap(g => g.items.map(i => i.key))
  const visibleColumns = withSorters(columns.filter((c: any) => !c.key || !hiddenCols.has(c.key)))

  return (
    <div>
      <Card size="small" style={{ marginBottom: 12 }}>
        <Row gutter={16}>
          <Col span={6}><Statistic title="收票笔数" value={stats.count} prefix={<FileTextOutlined />} /></Col>
          <Col span={6}><Statistic title="开票总额" value={stats.totalAmount} precision={2} prefix="¥" valueStyle={{ color: '#3A6EA5' }} /></Col>
          <Col span={6}><Statistic title="本月开票金额" value={stats.thisMonthAmount} precision={2} prefix="¥" valueStyle={{ color: '#2E8B57' }} /></Col>
          <Col span={6}><Statistic title="未收票合同数" value={stats.uninvoicedCount} valueStyle={{ color: '#C77C1E' }} /></Col>
        </Row>
      </Card>

      <Card size="small">
        <Space style={{ marginBottom: 12 }} wrap>
          <Input prefix={<SearchOutlined />} placeholder="采购单号/供应商/品名/发票号" value={keyword}
            onChange={e => setKeyword(e.target.value)} style={{ width: 280 }} allowClear />
          <RangePicker value={dateRange as any} onChange={(v) => setDateRange(v as any)} />
          <Button type="primary" icon={<PlusOutlined />} onClick={handleAdd}>新增收票</Button>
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
          entityName="条记录"
        />
        <Table
          columns={visibleColumns}
          dataSource={filtered}
          rowKey="id"
          size="small"
          loading={loading}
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
            const total = pageData.reduce((s, r: any) => s + (r.invoice_amount || 0), 0)
            const amountColIndex = visibleColumns.findIndex((c: any) => c.key === 'invoice_amount')
            return (
              <Table.Summary fixed>
                <Table.Summary.Row>
                  {visibleColumns.map((_: any, i: number) => (
                    <Table.Summary.Cell key={i} index={i}>
                      {i === 0 ? '合计' : (i === amountColIndex ? <span style={{ color: '#3A6EA5' }}>¥{total.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span> : null)}
                    </Table.Summary.Cell>
                  ))}
                </Table.Summary.Row>
              </Table.Summary>
            )
          }}
        />
      </Card>

      <Modal
        title={editing ? '编辑收票' : '新增收票'}
        open={modalOpen}
        onOk={handleSubmit}
        onCancel={() => setModalOpen(false)}
        okText="保存"
        cancelText="取消"
        width={640}
      >
        <Form form={form} layout="vertical">
          <Form.Item label="选择采购合同" required>
            <Select
              showSearch
              placeholder="搜索采购单号/供应商/品名"
              value={selectedPurchaseId}
              disabled={!!editing}
              onChange={(v) => {
                setSelectedPurchaseId(v)
                const p = purchases.find(x => x.id === v)
                if (p) {
                  form.setFieldsValue({
                    invoice_barrels: p.barrels || 0,
                    invoice_net_weight_per_barrel: p.net_weight_per_barrel || 0,
                    invoice_quantity: p.quantity || 0,
                    invoice_amount: p.amount || 0
                  })
                }
              }}
              style={{ width: '100%' }}
              optionFilterProp="label"
              options={purchases.map(p => ({
                label: `${p.purchase_no || ''} | ${p.supplier_name || ''} | ${p.product_name || ''}`,
                value: p.id
              }))}
            />
          </Form.Item>
          {selectedPurchase && (
            <div style={{ marginBottom: 16, padding: 12, background: '#fafafa', borderRadius: 4 }}>
              <Space size="large" wrap>
                <span>供应商：<b>{selectedPurchase.supplier_name}</b></span>
                <span>品名：<b>{selectedPurchase.product_name}</b></span>
                <span>合同款：<b>¥{(selectedPurchase.amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</b></span>
                <span>数量：<b>{selectedPurchase.quantity || 0}</b></span>
              </Space>
            </div>
          )}
          <Row gutter={16}>
            <Col span={8}>
              <Form.Item name="invoice_barrels" label="开票桶数">
                <InputNumber style={{ width: '100%' }} precision={2} min={0} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="invoice_net_weight_per_barrel" label="每桶净重(公斤/桶)">
                <InputNumber style={{ width: '100%' }} precision={2} min={0} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="invoice_quantity" label="开票数量(公斤)">
                <InputNumber style={{ width: '100%' }} precision={2} min={0} />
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
              <Form.Item name="payment_due_date" label="应付款到期日">
                <DatePicker style={{ width: '100%' }} />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item name="invoice_number" label="发票号" rules={[{ required: true, message: '请输入发票号' }]}>
                <Input placeholder="如: 26322000005044891036" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="invoice_amount" label="开票金额" rules={[{ required: true, message: '请输入开票金额' }]}>
                <InputNumber style={{ width: '100%' }} precision={2} min={0} />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item name="receiver" label="经办人">
                <Input />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item name="note" label="备注">
            <TextArea rows={3} />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}
