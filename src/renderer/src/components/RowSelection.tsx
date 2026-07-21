import { useState, useCallback } from 'react'
import { Button, Space, Popconfirm, message } from 'antd'
import { DeleteOutlined } from '@ant-design/icons'

// 行选中状态管理 hook（基于行点击，不使用左侧勾选列）
export function useRowSelection() {
  const [selectedRowKeys, setSelectedRowKeys] = useState<Array<string | number>>([])

  const toggleRow = useCallback((key: string | number) => {
    setSelectedRowKeys(prev =>
      prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]
    )
  }, [])

  const clearSelection = useCallback(() => setSelectedRowKeys([]), [])
  const isSelected = useCallback((key: string | number) => selectedRowKeys.includes(key), [selectedRowKeys])

  return {
    selectedRowKeys,
    toggleRow,
    clearSelection,
    isSelected,
    hasSelection: selectedRowKeys.length > 0
  }
}

interface BatchDeleteBarProps {
  count: number
  onDelete: () => void | Promise<void>
  onClear: () => void
  loading?: boolean
  entityName?: string
}

// 批量删除工具条（仅当有选中时显示）
export function BatchDeleteBar({ count, onDelete, onClear, loading, entityName = '项' }: BatchDeleteBarProps) {
  if (count === 0) return null
  return (
    <div style={{
      marginBottom: 8, padding: '6px 12px', background: '#e6f4ff',
      border: '1px solid #91caff', borderRadius: 6,
      display: 'flex', justifyContent: 'space-between', alignItems: 'center'
    }}>
      <span style={{ color: '#1677ff', fontSize: 13 }}>
        已选中 <b>{count}</b> {entityName}
      </span>
      <Space>
        <Popconfirm
          title={`确认删除选中的 ${count} ${entityName}？`}
          okText="删除"
          cancelText="取消"
          okButtonProps={{ danger: true }}
          onConfirm={async () => {
            try {
              await onDelete()
              message.success(`已删除 ${count} ${entityName}`)
              onClear()
            } catch (e) {
              message.error('删除失败: ' + (e as Error).message)
            }
          }}
        >
          <Button size="small" danger icon={<DeleteOutlined />} loading={loading}>
            删除选中
          </Button>
        </Popconfirm>
        <Button size="small" onClick={onClear}>取消选择</Button>
      </Space>
    </div>
  )
}
