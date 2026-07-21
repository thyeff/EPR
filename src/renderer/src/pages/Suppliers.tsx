import { useState, useEffect } from 'react'
import { Table, Button, Modal, Form, Input, Space, message, Popconfirm } from 'antd'
import { PlusOutlined, EditOutlined, DeleteOutlined, SearchOutlined, ReloadOutlined } from '@ant-design/icons'
import { useCompany } from '../App'
import { Supplier } from '@shared/types'
import { useRowSelection, BatchDeleteBar } from '../components/RowSelection'

export default function Suppliers() {
  const { currentCompany } = useCompany()
  const [data, setData] = useState<Supplier[]>([])
  const [loading, setLoading] = useState(false)
  const [keyword, setKeyword] = useState('')
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<Supplier | null>(null)
  const [form] = Form.useForm()
  const { selectedRowKeys, toggleRow, clearSelection, isSelected } = useRowSelection()

  const load = () => {
    if (!currentCompany) return
    setLoading(true)
    window.api.getSuppliers(currentCompany.id).then(d => {
      setData(d)
      setLoading(false)
    })
  }

  useEffect(load, [currentCompany])

  const filtered = keyword ? data.filter(d => (d.code || '').includes(keyword) || d.name.includes(keyword) || (d.contact_person || '').includes(keyword)) : data

  const handleAdd = () => {
    setEditing(null)
    form.resetFields()
    // 自动建议下一个编号：GYS001, GYS002...
    const maxNum = data.reduce((max, s) => {
      const m = (s.code || '').match(/^GYS0*(\d+)$/i)
      return m ? Math.max(max, parseInt(m[1], 10)) : max
    }, 0)
    form.setFieldsValue({ code: `GYS${String(maxNum + 1).padStart(3, '0')}` })
    setModalOpen(true)
  }

  const handleEdit = (record: Supplier) => {
    setEditing(record)
    form.setFieldsValue(record)
    setModalOpen(true)
  }

  const handleDelete = async (id: number) => {
    const res = await window.api.deleteSupplier(id)
    if (res.success) { message.success('删除成功'); load() }
    else message.error(res.error)
  }

  const handleSubmit = async () => {
    const values = await form.validateFields()
    try {
      if (editing) {
        await window.api.updateSupplier(editing.id, values)
        message.success('修改成功')
      } else {
        await window.api.addSupplier({ ...values, company_id: currentCompany!.id })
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
      const res = await window.api.deleteSupplier(Number(key))
      if (res.success) success++
      else failed++
    }
    message.success(`批量删除完成：成功 ${success} 条${failed > 0 ? `，失败 ${failed} 条` : ''}`)
    clearSelection()
    load()
  }

  const columns = [
    { title: '编号', dataIndex: 'code', width: 100 },
    { title: '供应商名称', dataIndex: 'name', width: 200 },
    { title: '联系人', dataIndex: 'contact_person', width: 100 },
    { title: '电话', dataIndex: 'phone', width: 120 },
    { title: '地址', dataIndex: 'address', ellipsis: true },
    { title: '开户银行', dataIndex: 'bank_name', width: 140 },
    { title: '银行账号', dataIndex: 'bank_account', width: 180 },
    { title: '备注', dataIndex: 'note', ellipsis: true, width: 200 },
    {
      title: '操作', key: 'action', width: 120,
      render: (_: any, r: Supplier) => (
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
        <Input prefix={<SearchOutlined />} placeholder="搜索编号/供应商名称/联系人" value={keyword}
          onChange={e => setKeyword(e.target.value)} style={{ width: 280 }} allowClear />
        <Button type="primary" icon={<PlusOutlined />} onClick={handleAdd}>新增供应商</Button>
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
      <Modal title={editing ? '编辑供应商' : '新增供应商'} open={modalOpen} onOk={handleSubmit}
        onCancel={() => setModalOpen(false)} width={500}>
        <Form form={form} layout="vertical">
          <Form.Item name="code" label="供应商编号">
            <Input placeholder="如 GYS001（留空则不设编号）" />
          </Form.Item>
          <Form.Item name="name" label="供应商名称" rules={[{ required: true, message: '请输入供应商名称' }]}>
            <Input />
          </Form.Item>
          <Form.Item name="contact_person" label="联系人"><Input /></Form.Item>
          <Form.Item name="phone" label="电话"><Input /></Form.Item>
          <Form.Item name="address" label="地址"><Input /></Form.Item>
          <Form.Item name="bank_name" label="开户银行"><Input /></Form.Item>
          <Form.Item name="bank_account" label="银行账号"><Input /></Form.Item>
          <Form.Item name="note" label="备注"><Input.TextArea rows={2} /></Form.Item>
        </Form>
      </Modal>
    </div>
  )
}
