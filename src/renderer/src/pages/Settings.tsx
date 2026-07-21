import { useState, useEffect } from 'react'
import { Table, Button, Modal, Form, Input, Space, message, Popconfirm, Typography, Card, Alert } from 'antd'
import { PlusOutlined, EditOutlined, DeleteOutlined, DatabaseOutlined, CloudUploadOutlined, CloudDownloadOutlined } from '@ant-design/icons'
import { useCompany } from '../App'
import { Company } from '@shared/types'

export default function Settings() {
  const { reloadCompanies } = useCompany()
  const [data, setData] = useState<Company[]>([])
  const [loading, setLoading] = useState(false)
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<Company | null>(null)
  const [form] = Form.useForm()
  const [backupLoading, setBackupLoading] = useState(false)
  const [restoreLoading, setRestoreLoading] = useState(false)

  const load = () => {
    setLoading(true)
    window.api.getCompanies().then((d: Company[]) => {
      setData(d)
      setLoading(false)
    })
  }

  useEffect(load, [])

  const handleAdd = () => {
    setEditing(null)
    form.resetFields()
    setModalOpen(true)
  }

  const handleEdit = (record: Company) => {
    setEditing(record)
    form.setFieldsValue(record)
    setModalOpen(true)
  }

  const handleDelete = async (id: number) => {
    const res = await window.api.deleteCompany(id)
    if (res.success) {
      message.success('删除成功')
      reloadCompanies()
      load()
    } else {
      message.error(res.error)
    }
  }

  const handleSubmit = async () => {
    const values = await form.validateFields()
    if (editing) {
      await window.api.updateCompany(editing.id, values)
      message.success('修改成功')
    } else {
      await window.api.addCompany(values)
      message.success('添加成功')
    }
    setModalOpen(false)
    // 同步全局公司列表并刷新本地列表
    reloadCompanies()
    load()
  }

  const handleBackup = async () => {
    setBackupLoading(true)
    try {
      const res = await window.api.backupDatabase()
      if (res.canceled) { setBackupLoading(false); return }
      if (res.success) {
        message.success(`备份成功，已保存到：${res.path}`)
      } else {
        message.error(res.error || '备份失败')
      }
    } catch (e) {
      message.error('备份失败：' + (e as Error).message)
    }
    setBackupLoading(false)
  }

  const handleRestore = async () => {
    setRestoreLoading(true)
    try {
      const res = await window.api.restoreDatabase()
      if (res.canceled) { setRestoreLoading(false); return }
      if (res.success) {
        message.success('恢复成功，应用将自动重启')
      } else {
        message.error(res.error || '恢复失败')
      }
    } catch (e) {
      message.error('恢复失败：' + (e as Error).message)
    }
    setRestoreLoading(false)
  }

  const columns = [
    { title: '公司名称', dataIndex: 'name', width: 200 },
    { title: '简称', dataIndex: 'short_name', width: 120 },
    { title: '备注', dataIndex: 'note', ellipsis: true },
    { title: '创建时间', dataIndex: 'create_time', width: 180 },
    {
      title: '操作', key: 'action', width: 120,
      render: (_: any, r: Company) => (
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
      <Typography.Title level={4}>公司管理</Typography.Title>
      <Space style={{ marginBottom: 16 }}>
        <Button type="primary" icon={<PlusOutlined />} onClick={handleAdd}>新增公司</Button>
      </Space>
      <Table columns={columns} dataSource={data} rowKey="id" loading={loading} size="small"
        scroll={{ x: 'max-content' }}
        pagination={{ pageSize: 20, showTotal: (t) => `共 ${t} 条` }} />

      <Card
        title={<span><DatabaseOutlined /> 数据备份与恢复</span>}
        style={{ marginTop: 24 }}
        size="small"
      >
        <Alert
          type="info"
          showIcon
          message="一键备份所有数据（公司、客户、产品、合同、收付款、发货、采购、库存等全部资料）"
          description="更新版本前建议先备份。恢复操作会覆盖当前所有数据，恢复后应用将自动重启。"
          style={{ marginBottom: 16 }}
        />
        <Space>
          <Button
            type="primary"
            icon={<CloudDownloadOutlined />}
            loading={backupLoading}
            onClick={handleBackup}
          >
            一键备份
          </Button>
          <Popconfirm
            title="恢复将覆盖当前所有数据"
            description="确定要从备份文件恢复吗？恢复后应用将自动重启。"
            okText="确定恢复"
            cancelText="取消"
            okButtonProps={{ danger: true }}
            onConfirm={handleRestore}
          >
            <Button
              danger
              icon={<CloudUploadOutlined />}
              loading={restoreLoading}
            >
              恢复数据
            </Button>
          </Popconfirm>
        </Space>
      </Card>

      <Modal title={editing ? '编辑公司' : '新增公司'} open={modalOpen} onOk={handleSubmit}
        onCancel={() => setModalOpen(false)} width={500}>
        <Form form={form} layout="vertical">
          <Form.Item name="name" label="公司名称" rules={[{ required: true, message: '请输入公司名称' }]}>
            <Input />
          </Form.Item>
          <Form.Item name="short_name" label="简称"><Input /></Form.Item>
          <Form.Item name="note" label="备注"><Input.TextArea rows={2} /></Form.Item>
        </Form>
      </Modal>
    </div>
  )
}
