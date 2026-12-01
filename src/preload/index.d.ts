export interface Api {
  // 窗口控制（自绘标题栏）
  windowControls: {
    minimize: () => void
    toggleMaximize: () => void
    close: () => void
    onMaximized: (cb: (v: boolean) => void) => () => void
  }
  // 公司
  getCompanies: () => Promise<any[]>
  // 客户
  getCustomers: (companyId: number) => Promise<any[]>
  getAllCustomers: () => Promise<any[]>
  addCustomer: (data: any) => Promise<any>
  updateCustomer: (id: number, data: any) => Promise<void>
  deleteCustomer: (id: number) => Promise<{ success: boolean; error?: string }>
  // 产品
  getProducts: (companyId: number) => Promise<any[]>
  getAllProducts: () => Promise<any[]>
  addProduct: (data: any) => Promise<any>
  updateProduct: (id: number, data: any) => Promise<void>
  deleteProduct: (id: number) => Promise<{ success: boolean; error?: string }>
  // 合同
  getContracts: (filter: any) => Promise<any[]>
  getContractById: (id: number) => Promise<any>
  addContract: (data: any) => Promise<any>
  updateContract: (id: number, data: any) => Promise<void>
  deleteContract: (id: number) => Promise<{ success: boolean; error?: string }>
  // 收款记录
  getPaymentRecords: (contractId: number) => Promise<any[]>
  getAllPaymentRecords: (filter: any) => Promise<any[]>
  addPaymentRecord: (data: any) => Promise<any>
  updatePaymentRecord: (id: number, data: any) => Promise<void>
  deletePaymentRecord: (id: number) => Promise<void>
  // 发货记录
  getDeliveryRecords: (contractId: number) => Promise<any[]>
  getAllDeliveryRecords: (filter: any) => Promise<any[]>
  addDeliveryRecord: (data: any) => Promise<any>
  updateDeliveryRecord: (id: number, data: any) => Promise<void>
  deleteDeliveryRecord: (id: number) => Promise<void>
  syncAllContractsDeliveryStatus: () => Promise<void>
  // 销售发票记录（多批次开票）
  getAllSalesInvoiceRecords: (filter: any) => Promise<any[]>
  getSalesInvoicesByContract: (contractId: number) => Promise<any[]>
  addSalesInvoice: (data: any) => Promise<any>
  updateSalesInvoice: (id: number, data: any) => Promise<void>
  deleteSalesInvoice: (id: number) => Promise<void>
  // 统计
  getDashboardStats: (companyId?: number) => Promise<any>
  getReceivableList: (companyId?: number) => Promise<any[]>
  getPaymentSummary: (companyId: number, dateFrom: string, dateTo: string) => Promise<any[]>
  // Excel 导入/导出
  importExcel: (companyId: number) => Promise<any>
  exportExcel: (companyId: number) => Promise<any>
  exportExcelTemplate: () => Promise<any>
  // 公司管理
  addCompany: (data: any) => Promise<any>
  updateCompany: (id: number, data: any) => Promise<void>
  deleteCompany: (id: number) => Promise<{ success: boolean; error?: string }>
  // 供应商
  getSuppliers: (companyId: number) => Promise<any[]>
  addSupplier: (data: any) => Promise<any>
  updateSupplier: (id: number, data: any) => Promise<void>
  deleteSupplier: (id: number) => Promise<{ success: boolean; error?: string }>
  // 库存
  getInventory: (companyId: number) => Promise<any[]>
  adjustInventory: (companyId: number, productId: number, quantity: number, unitPrice: number, movementType: string, movementDate: string, operator: string, note: string) => Promise<{ success: boolean; error?: string }>
  getStockMovements: (companyId: number, filter?: any) => Promise<any[]>
  // 采购单
  getPurchases: (companyId: number, filter?: any) => Promise<any[]>
  getPurchaseById: (id: number) => Promise<any>
  addPurchase: (data: any) => Promise<any>
  updatePurchase: (id: number, data: any) => Promise<void>
  purchaseInbound: (id: number, receivedQty: number, arrivalDate: string, qcResult: string, receiver: string) => Promise<{ success: boolean; error?: string }>
  deletePurchase: (id: number) => Promise<{ success: boolean; error?: string }>
  // 采购付款
  getPurchasePayments: (purchaseId: number) => Promise<any[]>
  addPurchasePayment: (data: any) => Promise<any>
  updatePurchasePayment: (id: number, data: any) => Promise<void>
  deletePurchasePayment: (id: number) => Promise<void>
  // 采购退货
  getPurchaseReturns: (purchaseId: number) => Promise<any[]>
  addPurchaseReturn: (data: any) => Promise<any>
  deletePurchaseReturn: (id: number) => Promise<void>
  // 采购统计
  getPurchaseStats: (companyId: number) => Promise<any>
  // 采购批量查询（报表用）
  getAllPurchasePayments: (filter: any) => Promise<any[]>
  getAllPurchaseReceiptRecords: (filter: any) => Promise<any[]>
  getAllPurchaseInvoices: (filter: any) => Promise<any[]>
  // 数据备份 / 恢复
  backupDatabase: () => Promise<{ canceled?: boolean; success?: boolean; path?: string; error?: string }>
  restoreDatabase: () => Promise<{ canceled?: boolean; success?: boolean; error?: string }>
}

declare global {
  interface Window {
    api: Api
  }
}
