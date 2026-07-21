import { useState, useEffect, createContext, useContext, lazy, Suspense, useCallback, useMemo } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import { Company } from '@shared/types'
import { Spin } from 'antd'
import MainLayout from './layouts/MainLayout'

// 路由懒加载：按需加载页面，大幅减少首屏 bundle 体积
const Dashboard = lazy(() => import('./pages/Dashboard'))
const Customers = lazy(() => import('./pages/Customers'))
const Suppliers = lazy(() => import('./pages/Suppliers'))
const Products = lazy(() => import('./pages/Products'))
const Contracts = lazy(() => import('./pages/Contracts'))
const Payments = lazy(() => import('./pages/Payments'))
const Deliveries = lazy(() => import('./pages/Deliveries'))
const Invoices = lazy(() => import('./pages/Invoices'))
const PurchaseContracts = lazy(() => import('./pages/PurchaseContracts'))
const PurchasePayments = lazy(() => import('./pages/PurchasePayments'))
const PurchaseReceipts = lazy(() => import('./pages/PurchaseReceipts'))
const PurchaseInvoices = lazy(() => import('./pages/PurchaseInvoices'))
const PurchaseReports = lazy(() => import('./pages/PurchaseReports'))
const Reports = lazy(() => import('./pages/Reports'))
const Settings = lazy(() => import('./pages/Settings'))

const PageSpinner = () => (
  <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '60vh' }}>
    <Spin size="large" />
  </div>
)

interface CompanyContextValue {
  companies: Company[]
  currentCompany: Company | null
  setCurrentCompanyId: (id: number) => void
  reloadCompanies: () => void
}

const CompanyContext = createContext<CompanyContextValue>({
  companies: [],
  currentCompany: null,
  setCurrentCompanyId: () => {},
  reloadCompanies: () => {}
})

export const useCompany = () => useContext(CompanyContext)

export default function App() {
  const [companies, setCompanies] = useState<Company[]>([])
  const [currentCompanyId, setCurrentCompanyId] = useState<number>(0)

  // 使用 useCallback 稳定 loadCompanies 引用；用函数式 setState 避免闭包捕获过期的 currentCompanyId
  const loadCompanies = useCallback(() => {
    window.api.getCompanies().then((data: Company[]) => {
      setCompanies(data)
      setCurrentCompanyId(prev => (prev === 0 && data.length > 0 ? data[0].id : prev))
    })
  }, [])

  useEffect(() => {
    loadCompanies()
  }, [loadCompanies])

  const currentCompany = useMemo(
    () => companies.find(c => c.id === currentCompanyId) || null,
    [companies, currentCompanyId]
  )

  // useMemo 稳定 Context value，避免 App 每次渲染都创建新对象导致所有 useCompany() 消费者重渲染
  const contextValue = useMemo<CompanyContextValue>(
    () => ({ companies, currentCompany, setCurrentCompanyId, reloadCompanies: loadCompanies }),
    [companies, currentCompany, loadCompanies]
  )

  return (
    <CompanyContext.Provider value={contextValue}>
      <MainLayout>
        <Suspense fallback={<PageSpinner />}>
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/customers" element={<Customers />} />
            <Route path="/suppliers" element={<Suppliers />} />
            <Route path="/products" element={<Products />} />
            <Route path="/contracts" element={<Contracts />} />
            <Route path="/payments" element={<Payments />} />
            <Route path="/deliveries" element={<Deliveries />} />
            <Route path="/invoices" element={<Invoices />} />
            <Route path="/purchase-contracts" element={<PurchaseContracts />} />
            <Route path="/purchase-payments" element={<PurchasePayments />} />
            <Route path="/purchase-receipts" element={<PurchaseReceipts />} />
            <Route path="/purchase-invoices" element={<PurchaseInvoices />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/purchase-reports" element={<PurchaseReports />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </MainLayout>
    </CompanyContext.Provider>
  )
}
