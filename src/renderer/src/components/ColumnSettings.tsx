import { useState } from 'react'
import { Popover, Button, Checkbox, Row, Col, Space } from 'antd'
import { SettingOutlined } from '@ant-design/icons'

// 列分组定义
export interface ColGroup {
  group: string
  items: { key: string; label: string }[]
}

// 列显示/隐藏 hook
export function useColumnVisibility(defaultHidden: string[] = []) {
  const [hiddenCols, setHiddenCols] = useState<Set<string>>(new Set(defaultHidden))

  const toggleCol = (key: string) => {
    setHiddenCols(prev => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const showAll = () => setHiddenCols(new Set())
  const hideAll = (allKeys: string[]) => setHiddenCols(new Set(allKeys))
  const reset = (defaults: string[]) => setHiddenCols(new Set(defaults))

  return { hiddenCols, toggleCol, showAll, hideAll, reset, setHiddenCols }
}

interface ColumnSettingsButtonProps {
  colGroups: ColGroup[]
  hiddenCols: Set<string>
  onToggle: (key: string) => void
  onShowAll: () => void
  onHideAll: () => void
  onReset: () => void
  size?: 'small' | 'middle'
}

// 列设置按钮 + 弹出面板
export function ColumnSettingsButton({
  colGroups,
  hiddenCols,
  onToggle,
  onShowAll,
  onHideAll,
  onReset,
  size = 'small'
}: ColumnSettingsButtonProps) {
  const allKeys = colGroups.flatMap(g => g.items.map(i => i.key))
  const content = (
    <div style={{ width: 320, maxHeight: 400, overflowY: 'auto' }}>
      <div style={{ marginBottom: 8, paddingBottom: 8, borderBottom: '1px solid #f0f0f0', display: 'flex', justifyContent: 'space-between' }}>
        <Space size="small">
          <a onClick={onShowAll}>全选</a>
          <a onClick={() => onHideAll()}>全不选</a>
        </Space>
        <a onClick={onReset}>默认</a>
      </div>
      {colGroups.map(g => (
        <div key={g.group} style={{ marginBottom: 8 }}>
          <div style={{ fontWeight: 600, fontSize: 12, color: '#999', marginBottom: 4 }}>{g.group}</div>
          <Row>
            {g.items.map(item => (
              <Col span={12} key={item.key}>
                <Checkbox checked={!hiddenCols.has(item.key)} onChange={() => onToggle(item.key)}>{item.label}</Checkbox>
              </Col>
            ))}
          </Row>
        </div>
      ))}
    </div>
  )
  return (
    <Popover content={content} title="列显示设置" trigger="click" placement="bottomRight">
      <Button size={size} icon={<SettingOutlined />}>列设置</Button>
    </Popover>
  )
}
