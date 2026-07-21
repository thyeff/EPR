import { useState, useEffect } from 'react'
import { Table, Button, Modal, Form, Input, InputNumber, Select, Space, message, Popconfirm } from 'antd'
import { PlusOutlined, EditOutlined, DeleteOutlined, SearchOutlined, ReloadOutlined } from '@ant-design/icons'
import { useCompany } from '../App'
import { Product } from '@shared/types'
import { useRowSelection, BatchDeleteBar } from '../components/RowSelection'

export default function Products() {
  const { currentCompany } = useCompany()
  const [data, setData] = useState<Product[]>([])
  const [loading, setLoading] = useState(false)
  const [keyword, setKeyword] = useState('')
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<Product | null>(null)
  const [form] = Form.useForm()
  const { selectedRowKeys, toggleRow, clearSelection, isSelected } = useRowSelection()

  const load = () => {
    if (!currentCompany) return
    setLoading(true)
    window.api.getProducts(currentCompany.id).then(d => {
      setData(d)
      setLoading(false)
    })
  }

  useEffect(load, [currentCompany])

  const filtered = keyword ? data.filter(d => (d.code || '').includes(keyword) || d.name.includes(keyword) || (d.spec || '').includes(keyword)) : data

  const handleAdd = () => {
    setEditing(null)
    form.resetFields()
    // 自动建议下一个编号：CP001, CP002...
    const maxNum = data.reduce((max, p) => {
      const m = (p.code || '').match(/^CP0*(\d+)$/i)
      return m ? Math.max(max, parseInt(m[1], 10)) : max
    }, 0)
    form.setFieldsValue({ unit: '桶', default_unit: 'kg', code: `CP${String(maxNum + 1).padStart(3, '0')}` })
    setModalOpen(true)
  }

  const handleEdit = (record: Product) => {
    setEditing(record)
    form.setFieldsValue(record)
    setModalOpen(true)
  }

  const handleDelete = async (id: number) => {
    const res = await window.api.deleteProduct(id)
    if (res.success) { message.success('删除成功'); load() }
    else message.error(res.error)
  }

  const handleSubmit = async () => {
    const values = await form.validateFields()
    try {
      if (editing) {
        await window.api.updateProduct(editing.id, values)
        message.success('修改成功')
      } else {
        await window.api.addProduct({ ...values, company_id: currentCompany!.id })
        message.success('添加成功')
      }
      setModalOpen(false)
      load()
    } catch (e: any) {
      const msg = e?.message || (e?.error ?? '操作失败')
      message.error(msg)
    }
  }

  const handleBatchDelete = async () => {
    let success = 0, failed = 0
    for (const key of selectedRowKeys) {
      const res = await window.api.deleteProduct(Number(key))
      if (res.success) success++
      else failed++
    }
    message.success(`批量删除完成：成功 ${success} 条${failed > 0 ? `，失败 ${failed} 条` : ''}`)
    clearSelection()
    load()
  }

  const columns = [
    { title: '编号', dataIndex: 'code', width: 100 },
    { title: '产品名称', dataIndex: 'name', width: 180 },
    { title: '规格(净重kg/桶)', dataIndex: 'spec', width: 130 },
    { title: '单位', dataIndex: 'unit', width: 60 },
    { title: '默认单位', dataIndex: 'default_unit', width: 90,
      render: (v: string) => v === 'barrel' ? '桶' : '公斤' },
    { title: '单价(元/kg)', dataIndex: 'unit_price_per_kg', width: 110, render: (v: number) => v?.toFixed(2) },
    { title: '单价(元/桶)', dataIndex: 'unit_price_per_barrel', width: 110, render: (v: number) => v?.toFixed(2) },
    { title: '备注', dataIndex: 'note', ellipsis: true },
    {
      title: '操作', key: 'action', width: 120,
      render: (_: any, r: Product) => (
        <Space>
          <Button size="small" icon={<EditOutlined />} onClick={() => handleEdit(r)} />
          <Popconfirm title="确定删除？" onConfirm={() => handleDelete(r.id)}>
            <Button size="small" danger icon={<DeleteOutlined />} />
          </Popconfirm>
        </Space>
      )
    }
  ]

  return (
    <div>
      <Space style={{ marginBottom: 16 }}>
        <Input prefix={<SearchOutlined />} placeholder="搜索编号/产品名称/规格" value={keyword}
          onChange={e => setKeyword(e.target.value)} style={{ width: 280 }} allowClear />
        <Button type="primary" icon={<PlusOutlined />} onClick={handleAdd}>新增产品</Button>
        <Button icon={<ReloadOutlined />} loading={loading} onClick={load}>刷新</Button>
      </Space>
      <BatchDeleteBar
        count={selectedRowKeys.length}
        onDelete={handleBatchDelete}
        onClear={clearSelection}
        entityName="条记录"
      />
      <Table columns={columns} dataSource={filtered} rowKey="id" loading={loading} size="small"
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
      <Modal title={editing ? '编辑产品' : '新增产品'} open={modalOpen} onOk={handleSubmit}
        onCancel={() => setModalOpen(false)} width={500}>
        <Form form={form} layout="vertical">
          <Form.Item name="code" label="产品编号">
            <Input placeholder="如 CP001（留空则不设编号）" />
          </Form.Item>
          <Form.Item name="name" label="产品名称" rules={[{ required: true, message: '请输入产品名称' }]}>
            <Input placeholder="如 Dowtherm A" />
          </Form.Item>
          <Form.Item name="spec" label="规格 (净重 kg/桶)">
            <InputNumber style={{ width: '100%' }} placeholder="如 215.46" />
          </Form.Item>
          <Form.Item name="unit" label="单位" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="default_unit" label="默认供货单位" rules={[{ required: true }]}>
            <Select options={[
              { label: '公斤', value: 'kg' },
              { label: '桶', value: 'barrel' }
            ]} />
          </Form.Item>
          <Form.Item name="unit_price_per_kg" label="单价 (元/kg)">
            <InputNumber style={{ width: '100%' }} precision={2} />
          </Form.Item>
          <Form.Item name="unit_price_per_barrel" label="单价 (元/桶)">
            <InputNumber style={{ width: '100%' }} precision={2} />
          </Form.Item>
          <Form.Item name="note" label="备注"><Input.TextArea rows={2} /></Form.Item>
        </Form>
      </Modal>
    </div>
  )
}
