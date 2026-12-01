import { ReactNode, useMemo, useState, useEffect, useRef } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { Layout, Menu, Select } from 'antd'
import type { MenuProps } from 'antd'
import {
  DashboardOutlined,
  TeamOutlined,
  BoxPlotOutlined,
  FileTextOutlined,
  DollarOutlined,
  ShopOutlined,
  BarChartOutlined,
  SettingOutlined, CarOutlined, AuditOutlined, WalletOutlined,
  FileSearchOutlined,
  AppstoreOutlined,
  ShoppingCartOutlined,
  MinusOutlined,
  BorderOutlined,
  CloseOutlined,
} from '@ant-design/icons'
import { useCompany } from '../App'

const { Header, Sider, Content } = Layout

type MenuItem = Required<MenuProps>['items'][number]

const salesMenuItems: MenuItem[] = [
  { key: '/', icon: <DashboardOutlined />, label: '仪表盘' },
  { type: 'group', label: '销售管理', children: [
    { key: '/contracts', icon: <FileTextOutlined />, label: '合同登记' },
    { key: '/deliveries', icon: <CarOutlined />, label: '发货登记' },
    { key: '/invoices', icon: <AuditOutlined />, label: '开票登记' },
    { key: '/payments', icon: <DollarOutlined />, label: '收款登记' },
    { key: '/reports', icon: <BarChartOutlined />, label: '销售报表' },
  ]},
  { type: 'group', label: '采购管理', children: [
    { key: '/purchase-contracts', icon: <ShoppingCartOutlined />, label: '采购登记' },
    { key: '/purchase-receipts', icon: <CarOutlined />, label: '收货登记' },
    { key: '/purchase-invoices', icon: <FileSearchOutlined />, label: '收票登记' },
    { key: '/purchase-payments', icon: <WalletOutlined />, label: '付款登记' },
    { key: '/purchase-reports', icon: <BarChartOutlined />, label: '采购报表' },
  ]},
  { type: 'group', label: '基础数据', children: [
    { key: '/customers', icon: <TeamOutlined />, label: '客户管理' },
    { key: '/suppliers', icon: <ShopOutlined />, label: '供应商管理' },
    { key: '/products', icon: <BoxPlotOutlined />, label: '产品管理' },
  ]},
]

const bottomMenuItems: MenuItem[] = [
  { key: '/settings', icon: <SettingOutlined />, label: '系统设置' },
]

const titleMap: Record<string, { title: string; subtitle?: string }> = {
  '/': { title: '仪表盘', subtitle: '业务数据概览' },
  '/contracts': { title: '合同登记', subtitle: '销售合同管理' },
  '/payments': { title: '收款登记', subtitle: '销售收款记录' },
  '/deliveries': { title: '发货登记', subtitle: '销售发货管理' },
  '/invoices': { title: '开票登记', subtitle: '销售发票管理' },
  '/reports': { title: '销售报表中心', subtitle: '销售数据分析' },
  '/purchase-contracts': { title: '采购登记', subtitle: '采购合同管理' },
  '/purchase-payments': { title: '付款登记', subtitle: '采购付款记录' },
  '/purchase-receipts': { title: '收货登记', subtitle: '采购收货管理' },
  '/purchase-invoices': { title: '收票登记', subtitle: '采购发票管理' },
  '/purchase-reports': { title: '采购报表中心', subtitle: '采购数据分析' },
  '/customers': { title: '客户管理', subtitle: '客户信息维护' },
  '/suppliers': { title: '供应商管理', subtitle: '供应商信息维护' },
  '/products': { title: '产品管理', subtitle: '产品信息维护' },
  '/settings': { title: '系统设置', subtitle: '参数配置' },
}

export default function MainLayout({ children }: { children: ReactNode }) {
  const navigate = useNavigate()
  const location = useLocation()
  const { companies, currentCompany, setCurrentCompanyId } = useCompany()
  const selectedKey = '/' + (location.pathname.split('/').filter(Boolean)[0] || '')
  const currentTitle = titleMap[selectedKey] || { title: '化工贸易应收管理系统', subtitle: '' }
  const shellRef = useRef<HTMLDivElement>(null)
  const [maximized, setMaximized] = useState(false)

  useEffect(() => {
    const off = window.api?.windowControls?.onMaximized?.((v) => setMaximized(v))
    return () => { if (off) off() }
  }, [])
  useEffect(() => {
    shellRef.current?.classList.toggle('app-window-maximized', maximized)
  }, [maximized])

  const companyOptions = useMemo(
    () => companies.map(c => ({ label: c.name, value: c.id })),
    [companies]
  )
  return (
    <div className="app-window-shell" ref={shellRef}>
      {/* 自绘标题栏（无边框窗口）：只保留拖拽区和窗口按钮，品牌放在侧栏，避免重复 */}
      <div className="app-titlebar">
        <div className="app-titlebar-center drag-region">
          <span className="app-titlebar-subtitle">化工贸易应收管理系统</span>
        </div>
        <div className="app-titlebar-right">
          <div className="window-controls">
            <button className="win-ctrl-btn" title="最小化" onClick={() => window.api.windowControls.minimize()}>
              <MinusOutlined style={{ fontSize: 13 }} />
            </button>
            <button className="win-ctrl-btn" title={maximized ? '还原' : '最大化'} onClick={() => window.api.windowControls.toggleMaximize()}>
              <BorderOutlined style={{ fontSize: 12 }} />
            </button>
            <button className="win-ctrl-btn win-ctrl-close" title="关闭" onClick={() => window.api.windowControls.close()}>
              <CloseOutlined style={{ fontSize: 13 }} />
            </button>
          </div>
        </div>
      </div>
      <Layout className="app-inner-layout" style={{ height: 'calc(100vh - 38px)' }}>
        <Sider
          width={232}
          theme="light"
          className="app-sider"
          style={{
            overflow: 'hidden',
            height: '100%',
            position: 'relative',
            left: 0,
            top: 0,
            zIndex: 10,
            display: 'flex',
            flexDirection: 'column'
          }}
        >
          <div className="sidebar-brand">
            <div className="sidebar-brand-logo">
              <AppstoreOutlined style={{ fontSize: 16 }} />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="sidebar-brand-text">EPR 管理系统</div>
              <div className="sidebar-brand-sub">化工贸易版</div>
            </div>
          </div>
          <div style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden', paddingBottom: 8 }}>
            <Menu
              mode="inline"
              selectedKeys={[selectedKey]}
              items={salesMenuItems}
              onClick={({ key }) => navigate(key)}
              style={{ borderRight: 'none', background: 'transparent' }}
            />
          </div>
          <div style={{ borderTop: '1px solid rgba(0,0,0,0.05)', paddingTop: 4 }}>
            <Menu
              mode="inline"
              selectedKeys={[selectedKey]}
              items={bottomMenuItems}
              onClick={({ key }) => navigate(key)}
              style={{ borderRight: 'none', background: 'transparent' }}
            />
            <div style={{
              padding: '8px 18px 14px',
              fontSize: 11,
              color: '#AEAEB2',
              textAlign: 'center',
              fontWeight: 500
            }}>
              v3.0.0
            </div>
          </div>
        </Sider>
        <Layout style={{ minHeight: '100%' }}>
          <Header
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '0 28px',
              height: 56,
              lineHeight: '56px',
              background: '#fff',
              borderBottom: '1px solid #f0f0f0'
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', lineHeight: 1.3 }}>
              <span className="page-title" style={{ fontSize: 17 }}>{currentTitle.title}</span>
              {currentTitle.subtitle && (
                <span style={{ fontSize: 12, color: '#8E8E93', fontWeight: 500 }}>{currentTitle.subtitle}</span>
              )}
            </div>
            <div className="header-right">
              <Select
                value={currentCompany?.id}
                onChange={setCurrentCompanyId}
                style={{ width: 200 }}
                options={companyOptions}
                placeholder="选择公司"
              />
            </div>
          </Header>
          <Content
            style={{
              padding: '24px 28px',
              overflow: 'auto',
              height: 'calc(100% - 56px)'
            }}
          >
            {children}
          </Content>
        </Layout>
      </Layout>
    </div>
  )
}
