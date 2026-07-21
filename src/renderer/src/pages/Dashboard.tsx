import { useState, useEffect, useCallback } from 'react'
import { Table, Tag, Button, Row, Col } from 'antd'
import {
  WarningOutlined, DollarOutlined, FileTextOutlined, CheckCircleOutlined,
  ReloadOutlined, ClockCircleOutlined, FundOutlined
} from '@ant-design/icons'
import { useCompany } from '../App'
import dayjs from 'dayjs'

// ---------- Stat Card Component (Monochrome) ----------
interface StatCardProps {
  icon: React.ReactNode
  label: string
  value: string | number
  prefix?: string
  suffix?: string
}

function StatCard({ icon, label, value, prefix, suffix }: StatCardProps) {
  return (
    <div className="stat-card" role="button" tabIndex={0}>
      <div className="stat-card-icon">
        {icon}
      </div>
      <div className="stat-card-label">{label}</div>
      <div className="stat-card-value">
        {prefix && <span style={{ fontSize: 18, fontWeight: 500, color: '#A1A1A6', marginRight: 2 }}>{prefix}</span>}
        {typeof value === 'number' ? value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : value}
        {suffix && <span style={{ fontSize: 16, fontWeight: 500, color: '#A1A1A6', marginLeft: 4 }}>{suffix}</span>}
      </div>
      <div className="stat-card-trend">实时数据</div>
    </div>
  )
}

export default function Dashboard() {
  const { currentCompany } = useCompany()
  const [stats, setStats] = useState<any>(null)
  const [loading, setLoading] = useState(false)

  // useCallback 稳定 load 引用，避免每次渲染创建新函数；依赖 currentCompany，切换公司时重新加载
  const load = useCallback(() => {
    if (!currentCompany) return
    setLoading(true)
    window.api.getDashboardStats(currentCompany.id).then(data => {
      setStats(data)
      setLoading(false)
    })
  }, [currentCompany])

  useEffect(() => {
    load()
  }, [load])

  const recentCols = [
    {
      title: '合同编号', dataIndex: 'contract_no', width: 130,
      render: (v: string) => <span style={{ fontWeight: 600 }}>{v}</span>
    },
    { title: '签订日期', dataIndex: 'contract_date', width: 110 },
    { title: '客户', dataIndex: 'customer_name', width: 160, ellipsis: true },
    { title: '产品', dataIndex: 'product_name', width: 120, ellipsis: true },
    { title: '数量(kg)', dataIndex: 'quantity', width: 100, align: 'right' as const,
      render: (v: number) => v?.toFixed(2) },
    { title: '合同款（元）', dataIndex: 'contract_amount', width: 130, align: 'right' as const,
      render: (v: number) => <span style={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>¥{v?.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span> },
    {
      title: '状态', width: 100,
      render: (_: any, r: any) => r.is_completed
        ? <Tag color="success"><CheckCircleOutlined /> 已完成</Tag>
        : <Tag color="processing"><ClockCircleOutlined /> 进行中</Tag>
    }
  ]

  const overdueCols = [
    {
      title: '合同编号', dataIndex: 'contract_no', width: 130,
      render: (v: string) => <span style={{ fontWeight: 600 }}>{v}</span>
    },
    { title: '客户', dataIndex: 'customer_name', width: 180, ellipsis: true },
    { title: '应收日期', dataIndex: 'payment_due_date', width: 150,
      render: (v: string) => {
        if (!v) return '-'
        const days = dayjs().diff(dayjs(v), 'day')
        return <span style={{ fontWeight: days > 0 ? 600 : 400 }}>{v}{days > 0 ? ` (逾期${days}天)` : ''}</span>
      }
    },
    { title: '合同款（元）', dataIndex: 'contract_amount', width: 130, align: 'right' as const,
      render: (v: number) => <span style={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>¥{v?.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span> },
    { title: '已收', dataIndex: 'paid_amount', width: 120, align: 'right' as const,
      render: (v: number) => <span style={{ color: '#2C2C2E', fontVariantNumeric: 'tabular-nums' }}>¥{(v || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span> },
    { title: '未收', width: 120, align: 'right' as const,
      render: (_: any, r: any) => {
        const v = (r.contract_amount || 0) - (r.paid_amount || 0)
        return v > 0
          ? <span style={{ color: '#fa8c16', fontVariantNumeric: 'tabular-nums' }}>¥{v.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
          : <span style={{ color: '#2C2C2E', fontVariantNumeric: 'tabular-nums' }}>¥0.00</span>
      }
    }
  ]

  if (!stats) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '60vh', flexDirection: 'column', gap: 16 }}>
        <div style={{ width: 40, height: 40, border: '3px solid #f0f0f0', borderTopColor: '#1D1D1F', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      </div>
    )
  }

  const today = dayjs().format('YYYY年M月D日')
  const weekday = ['日', '一', '二', '三', '四', '五', '六'][dayjs().day()]

  return (
    <div>
      {/* Welcome Header */}
      <div className="page-header" style={{ marginBottom: 28 }}>
        <h2>你好{currentCompany ? `，${currentCompany.name}` : ''}</h2>
        <p>今天是 {today}，星期{weekday}。以下是您的业务概览。</p>
      </div>

      {/* Refresh button */}
      <div style={{ marginBottom: 20 }}>
        <Button icon={<ReloadOutlined />} loading={loading} onClick={load}>
          刷新数据
        </Button>
      </div>

      {/* Stat Cards */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(5, 1fr)',
        gap: 16,
        marginBottom: 28,
      }} className="stat-grid">
        <div style={{ '--i': 0 } as React.CSSProperties}><StatCard
          icon={<DollarOutlined />}
          label="应收总额"
          value={stats.totalReceivable ?? 0}
          prefix="¥"
        /></div>
        <div style={{ '--i': 1 } as React.CSSProperties}><StatCard
          icon={<WarningOutlined />}
          label="逾期数量"
          value={stats.overdueCount ?? 0}
          suffix="笔"
        /></div>
        <div style={{ '--i': 2 } as React.CSSProperties}><StatCard
          icon={<FundOutlined />}
          label="逾期金额"
          value={stats.overdueAmount ?? 0}
          prefix="¥"
        /></div>
        <div style={{ '--i': 3 } as React.CSSProperties}><StatCard
          icon={<FileTextOutlined />}
          label="本月开票"
          value={stats.thisMonthInvoiceAmount ?? 0}
          prefix="¥"
        /></div>
        <div style={{ '--i': 4 } as React.CSSProperties}><StatCard
          icon={<CheckCircleOutlined />}
          label="本月收款"
          value={stats.thisMonthReceivedAmount ?? 0}
          prefix="¥"
        /></div>
      </div>

      <style>{`
        @media (max-width: 1400px) {
          .stat-grid { grid-template-columns: repeat(3, 1fr) !important; }
        }
        @media (max-width: 900px) {
          .stat-grid { grid-template-columns: repeat(2, 1fr) !important; }
        }
        @media (max-width: 600px) {
          .stat-grid { grid-template-columns: 1fr !important; }
        }
        .overdue-row { background: rgba(0,0,0,0.02) !important; }
        .overdue-row:hover > td { background: rgba(0,0,0,0.04) !important; }
        @keyframes spin { to { transform: rotate(360deg); } }
      `}</style>

      {/* Tables */}
      <Row gutter={[16, 16]}>
        <Col xs={24} lg={14}>
          <div className="section-card">
            <div className="section-card-header">
              <div className="section-card-title">
                <FileTextOutlined />
                最近合同
              </div>
              <Button type="link" onClick={() => { window.location.hash = '#/contracts' }} style={{ padding: 0, height: 'auto' }}>
                查看全部 →
              </Button>
            </div>
            <div className="section-card-body">
              <Table
                columns={recentCols}
                dataSource={stats.recentContracts}
                rowKey="id"
                size="middle"
                pagination={false}
                loading={loading}
                scroll={stats.recentContracts?.length ? { x: 'max-content', y: 360 } : undefined}
              />
            </div>
          </div>
        </Col>
        <Col xs={24} lg={10}>
          <div className="section-card">
            <div className="section-card-header">
              <div className="section-card-title">
                <WarningOutlined />
                逾期合同
                {stats.overdueContracts?.length > 0 && (
                  <Tag style={{ marginLeft: 4, borderRadius: 4, background: '#1D1D1F', color: '#fff', border: 'none' }}>
                    {stats.overdueContracts.length}
                  </Tag>
                )}
              </div>
            </div>
            <div className="section-card-body">
              <Table
                columns={overdueCols}
                dataSource={stats.overdueContracts}
                rowKey="id"
                size="middle"
                pagination={false}
                loading={loading}
                scroll={stats.overdueContracts?.length ? { x: 'max-content', y: 360 } : undefined}
                rowClassName={() => 'overdue-row'}
              />
            </div>
          </div>
        </Col>
      </Row>
    </div>
  )
}
