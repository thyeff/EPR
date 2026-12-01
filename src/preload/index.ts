import { contextBridge, ipcRenderer } from 'electron'

const api = {
  // 窗口控制（自绘标题栏）
  windowControls: {
    minimize: () => ipcRenderer.send('window:minimize'),
    toggleMaximize: () => ipcRenderer.send('window:toggleMaximize'),
    close: () => ipcRenderer.send('window:close'),
    onMaximized: (cb: (v: boolean) => void) => {
      ipcRenderer.on('window:maximized', (_e, v: boolean) => cb(v))
      return () => ipcRenderer.removeAllListeners('window:maximized')
    }
  },

  // 公司
  getCompanies: () => ipcRenderer.invoke('db:getCompanies'),

  // 客户
  getCustomers: (companyId: number) => ipcRenderer.invoke('db:getCustomers', companyId),
  getAllCustomers: () => ipcRenderer.invoke('db:getAllCustomers'),
  addCustomer: (data: any) => ipcRenderer.invoke('db:addCustomer', data),
  updateCustomer: (id: number, data: any) => ipcRenderer.invoke('db:updateCustomer', id, data),
  deleteCustomer: (id: number) => ipcRenderer.invoke('db:deleteCustomer', id),

  // 产品
  getProducts: (companyId: number) => ipcRenderer.invoke('db:getProducts', companyId),
  getAllProducts: () => ipcRenderer.invoke('db:getAllProducts'),
  addProduct: (data: any) => ipcRenderer.invoke('db:addProduct', data),
  updateProduct: (id: number, data: any) => ipcRenderer.invoke('db:updateProduct', id, data),
  deleteProduct: (id: number) => ipcRenderer.invoke('db:deleteProduct', id),

  // 合同
  getContracts: (filter: any) => ipcRenderer.invoke('db:getContracts', filter),
  getContractById: (id: number) => ipcRenderer.invoke('db:getContractById', id),
  addContract: (data: any) => ipcRenderer.invoke('db:addContract', data),
  updateContract: (id: number, data: any) => ipcRenderer.invoke('db:updateContract', id, data),
  deleteContract: (id: number) => ipcRenderer.invoke('db:deleteContract', id),

  // 收款记录
  getPaymentRecords: (contractId: number) => ipcRenderer.invoke('db:getPaymentRecords', contractId),
  getAllPaymentRecords: (filter: any) => ipcRenderer.invoke('db:getAllPaymentRecords', filter),
  addPaymentRecord: (data: any) => ipcRenderer.invoke('db:addPaymentRecord', data),
  updatePaymentRecord: (id: number, data: any) => ipcRenderer.invoke('db:updatePaymentRecord', id, data),
  deletePaymentRecord: (id: number) => ipcRenderer.invoke('db:deletePaymentRecord', id),

  // 发货记录
  getDeliveryRecords: (contractId: number) => ipcRenderer.invoke('db:getDeliveryRecords', contractId),
  getAllDeliveryRecords: (filter: any) => ipcRenderer.invoke('db:getAllDeliveryRecords', filter),
  addDeliveryRecord: (data: any) => ipcRenderer.invoke('db:addDeliveryRecord', data),
  updateDeliveryRecord: (id: number, data: any) => ipcRenderer.invoke('db:updateDeliveryRecord', id, data),
  deleteDeliveryRecord: (id: number) => ipcRenderer.invoke('db:deleteDeliveryRecord', id),
  syncAllContractsDeliveryStatus: () => ipcRenderer.invoke('db:syncAllContractsDeliveryStatus'),

  // 销售发票记录（多批次开票）
  getAllSalesInvoiceRecords: (filter: any) => ipcRenderer.invoke('db:getAllSalesInvoiceRecords', filter),
  getSalesInvoicesByContract: (contractId: number) => ipcRenderer.invoke('db:getSalesInvoicesByContract', contractId),
  addSalesInvoice: (data: any) => ipcRenderer.invoke('db:addSalesInvoice', data),
  updateSalesInvoice: (id: number, data: any) => ipcRenderer.invoke('db:updateSalesInvoice', id, data),
  deleteSalesInvoice: (id: number) => ipcRenderer.invoke('db:deleteSalesInvoice', id),

  // 统计
  getDashboardStats: (companyId?: number) => ipcRenderer.invoke('db:getDashboardStats', companyId),
  getReceivableList: (companyId?: number) => ipcRenderer.invoke('db:getReceivableList', companyId),
  getPaymentSummary: (companyId: number, dateFrom: string, dateTo: string) =>
    ipcRenderer.invoke('db:getPaymentSummary', companyId, dateFrom, dateTo),

  // Excel 导入/导出
  importExcel: (companyId: number) => ipcRenderer.invoke('excel:import', companyId),
  exportExcel: (companyId: number) => ipcRenderer.invoke('excel:export', companyId),
  exportExcelTemplate: () => ipcRenderer.invoke('excel:exportTemplate'),

  // 公司管理
  addCompany: (data: any) => ipcRenderer.invoke('db:addCompany', data),
  updateCompany: (id: number, data: any) => ipcRenderer.invoke('db:updateCompany', id, data),
  deleteCompany: (id: number) => ipcRenderer.invoke('db:deleteCompany', id),

  // 供应商
  getSuppliers: (companyId: number) => ipcRenderer.invoke('db:getSuppliers', companyId),
  addSupplier: (data: any) => ipcRenderer.invoke('db:addSupplier', data),
  updateSupplier: (id: number, data: any) => ipcRenderer.invoke('db:updateSupplier', id, data),
  deleteSupplier: (id: number) => ipcRenderer.invoke('db:deleteSupplier', id),

  // 库存
  getInventory: (companyId: number) => ipcRenderer.invoke('db:getInventory', companyId),
  adjustInventory: (companyId: number, productId: number, quantity: number, unitPrice: number, movementType: string, movementDate: string, operator: string, note: string, barrels?: number, netWeightPerBarrel?: number) =>
    ipcRenderer.invoke('db:adjustInventory', companyId, productId, quantity, unitPrice, movementType, movementDate, operator, note, barrels, netWeightPerBarrel),
  getStockMovements: (companyId: number, filter?: any) => ipcRenderer.invoke('db:getStockMovements', companyId, filter),

  // 采购单
  getPurchases: (companyId: number, filter?: any) => ipcRenderer.invoke('db:getPurchases', companyId, filter),
  getPurchaseById: (id: number) => ipcRenderer.invoke('db:getPurchaseById', id),
  addPurchase: (data: any) => ipcRenderer.invoke('db:addPurchase', data),
  updatePurchase: (id: number, data: any) => ipcRenderer.invoke('db:updatePurchase', id, data),
  purchaseInbound: (id: number, receivedQty: number, arrivalDate: string, qcResult: string, receiver: string) =>
    ipcRenderer.invoke('db:purchaseInbound', id, receivedQty, arrivalDate, qcResult, receiver),
  deletePurchase: (id: number) => ipcRenderer.invoke('db:deletePurchase', id),

  // 采购付款
  getPurchasePayments: (purchaseId: number) => ipcRenderer.invoke('db:getPurchasePayments', purchaseId),
  addPurchasePayment: (data: any) => ipcRenderer.invoke('db:addPurchasePayment', data),
  updatePurchasePayment: (id: number, data: any) => ipcRenderer.invoke('db:updatePurchasePayment', id, data),
  deletePurchasePayment: (id: number) => ipcRenderer.invoke('db:deletePurchasePayment', id),

  // 采购退货
  getPurchaseReturns: (purchaseId: number) => ipcRenderer.invoke('db:getPurchaseReturns', purchaseId),
  addPurchaseReturn: (data: any) => ipcRenderer.invoke('db:addPurchaseReturn', data),
  deletePurchaseReturn: (id: number) => ipcRenderer.invoke('db:deletePurchaseReturn', id),

  // 采购收货记录（多批次）
  getPurchaseReceiptRecords: (purchaseId: number) => ipcRenderer.invoke('db:getPurchaseReceiptRecords', purchaseId),
  addPurchaseReceiptRecord: (data: any) => ipcRenderer.invoke('db:addPurchaseReceiptRecord', data),
  updatePurchaseReceiptRecord: (id: number, data: any) => ipcRenderer.invoke('db:updatePurchaseReceiptRecord', id, data),
  deletePurchaseReceiptRecord: (id: number) => ipcRenderer.invoke('db:deletePurchaseReceiptRecord', id),

  // 采购收票登记（多批次）
  getPurchaseInvoices: (purchaseId: number) => ipcRenderer.invoke('db:getPurchaseInvoices', purchaseId),
  getAllPurchaseInvoices: (filter: any) => ipcRenderer.invoke('db:getAllPurchaseInvoices', filter),
  getAllPurchasePayments: (filter: any) => ipcRenderer.invoke('db:getAllPurchasePayments', filter),
  getAllPurchaseReceiptRecords: (filter: any) => ipcRenderer.invoke('db:getAllPurchaseReceiptRecords', filter),
  addPurchaseInvoice: (data: any) => ipcRenderer.invoke('db:addPurchaseInvoice', data),
  updatePurchaseInvoice: (id: number, data: any) => ipcRenderer.invoke('db:updatePurchaseInvoice', id, data),
  deletePurchaseInvoice: (id: number) => ipcRenderer.invoke('db:deletePurchaseInvoice', id),

  // 采购统计
  getPurchaseStats: (companyId: number) => ipcRenderer.invoke('db:getPurchaseStats', companyId),

  // 数据备份 / 恢复
  backupDatabase: () => ipcRenderer.invoke('db:backup'),
  restoreDatabase: () => ipcRenderer.invoke('db:restore')
}

contextBridge.exposeInMainWorld('api', api)
