import { app, BrowserWindow, ipcMain, dialog } from 'electron'
import { join } from 'path'
import {
  initDatabase, closeDatabase,
  backupDatabase, restoreDatabase,
  getCompanies, addCompany, updateCompany, deleteCompany,
  getCustomers, getAllCustomers, addCustomer, updateCustomer, deleteCustomer,
  getProducts, getAllProducts, addProduct, updateProduct, deleteProduct,
  getContracts, getContractById, addContract, updateContract, deleteContract,
  getPaymentRecords, getAllPaymentRecords, addPaymentRecord, updatePaymentRecord, deletePaymentRecord,
  getDashboardStats, getReceivableList, getPaymentSummary,
  getSuppliers, addSupplier, updateSupplier, deleteSupplier,
  getInventory, adjustInventory, getStockMovements,
  getPurchases, getPurchaseById, addPurchase, updatePurchase, purchaseInbound, deletePurchase,
  getPurchasePayments, addPurchasePayment, updatePurchasePayment, deletePurchasePayment,
  getPurchaseReturns, addPurchaseReturn, deletePurchaseReturn,
  getPurchaseStats,
  getDeliveryRecords, getAllDeliveryRecords, addDeliveryRecord, updateDeliveryRecord, deleteDeliveryRecord,
  syncAllContractsDeliveryStatus,
  getPurchaseReceiptRecords, addPurchaseReceiptRecord, updatePurchaseReceiptRecord, deletePurchaseReceiptRecord,
  getAllPurchasePayments, getAllPurchaseReceiptRecords, getAllPurchaseInvoices, getPurchaseInvoices,
  addPurchaseInvoice, updatePurchaseInvoice, deletePurchaseInvoice,
  getAllSalesInvoiceRecords, getSalesInvoicesByContract, addSalesInvoice, updateSalesInvoice, deleteSalesInvoice
} from './database'
import { importContractsFromExcel, exportContractsToExcel, importPaymentsFromExcel, generateContractTemplate } from './excel'

// V8 性能优化
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=512')

let mainWindow: BrowserWindow | null = null

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 600,
    title: '化工贸易应收管理系统',
    icon: join(__dirname, '../../build/icon.ico'),
    show: false,
    frame: false,
    transparent: true,
    roundedCorners: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  // 自绘标题栏：窗口控制 + 最大化状态同步
  mainWindow.on('maximize', () => mainWindow?.webContents.send('window:maximized', true))
  mainWindow.on('unmaximize', () => mainWindow?.webContents.send('window:maximized', false))

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(() => {
  initDatabase()
  registerIpcHandlers()
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  closeDatabase()
  if (process.platform !== 'darwin') app.quit()
})

function registerIpcHandlers(): void {
  // 窗口控制（自绘标题栏）
  ipcMain.on('window:minimize', () => mainWindow?.minimize())
  ipcMain.on('window:toggleMaximize', () => {
    if (mainWindow?.isMaximized()) mainWindow.unmaximize()
    else mainWindow?.maximize()
  })
  ipcMain.on('window:close', () => mainWindow?.close())

  // 公司
  ipcMain.handle('db:getCompanies', () => getCompanies())

  // 客户
  ipcMain.handle('db:getCustomers', (_, companyId: number) => getCustomers(companyId))
  ipcMain.handle('db:getAllCustomers', () => getAllCustomers())
  ipcMain.handle('db:addCustomer', (_, data) => addCustomer(data))
  ipcMain.handle('db:updateCustomer', (_, id: number, data) => updateCustomer(id, data))
  ipcMain.handle('db:deleteCustomer', (_, id: number) => {
    try { deleteCustomer(id); return { success: true } }
    catch (e) { return { success: false, error: (e as Error).message } }
  })

  // 产品
  ipcMain.handle('db:getProducts', (_, companyId: number) => getProducts(companyId))
  ipcMain.handle('db:getAllProducts', () => getAllProducts())
  ipcMain.handle('db:addProduct', (_, data) => addProduct(data))
  ipcMain.handle('db:updateProduct', (_, id: number, data) => updateProduct(id, data))
  ipcMain.handle('db:deleteProduct', (_, id: number) => {
    try { deleteProduct(id); return { success: true } }
    catch (e) { return { success: false, error: (e as Error).message } }
  })

  // 合同
  ipcMain.handle('db:getContracts', (_, filter) => getContracts(filter))
  ipcMain.handle('db:getContractById', (_, id: number) => getContractById(id))
  ipcMain.handle('db:addContract', (_, data) => addContract(data))
  ipcMain.handle('db:updateContract', (_, id: number, data) => updateContract(id, data))
  ipcMain.handle('db:deleteContract', (_, id: number) => {
    try { deleteContract(id); return { success: true } }
    catch (e) { return { success: false, error: (e as Error).message } }
  })

  // 收款记录
  ipcMain.handle('db:getPaymentRecords', (_, contractId: number) => getPaymentRecords(contractId))
  ipcMain.handle('db:getAllPaymentRecords', (_, filter) => getAllPaymentRecords(filter))
  ipcMain.handle('db:addPaymentRecord', (_, data) => addPaymentRecord(data))
  ipcMain.handle('db:updatePaymentRecord', (_, id: number, data) => updatePaymentRecord(id, data))
  ipcMain.handle('db:deletePaymentRecord', (_, id: number) => deletePaymentRecord(id))

  // 发货记录
  ipcMain.handle('db:getDeliveryRecords', (_, contractId: number) => getDeliveryRecords(contractId))
  ipcMain.handle('db:getAllDeliveryRecords', (_, filter) => getAllDeliveryRecords(filter))
  ipcMain.handle('db:addDeliveryRecord', (_, data) => addDeliveryRecord(data))
  ipcMain.handle('db:updateDeliveryRecord', (_, id: number, data) => updateDeliveryRecord(id, data))
  ipcMain.handle('db:deleteDeliveryRecord', (_, id: number) => deleteDeliveryRecord(id))
  ipcMain.handle('db:syncAllContractsDeliveryStatus', () => syncAllContractsDeliveryStatus())

  // 销售发票记录（多批次开票）
  ipcMain.handle('db:getAllSalesInvoiceRecords', (_, filter) => getAllSalesInvoiceRecords(filter))
  ipcMain.handle('db:getSalesInvoicesByContract', (_, contractId: number) => getSalesInvoicesByContract(contractId))
  ipcMain.handle('db:addSalesInvoice', (_, data) => addSalesInvoice(data))
  ipcMain.handle('db:updateSalesInvoice', (_, id: number, data) => updateSalesInvoice(id, data))
  ipcMain.handle('db:deleteSalesInvoice', (_, id: number) => deleteSalesInvoice(id))

  // 统计
  ipcMain.handle('db:getDashboardStats', (_, companyId?: number) => getDashboardStats(companyId))
  ipcMain.handle('db:getReceivableList', (_, companyId?: number) => getReceivableList(companyId))
  ipcMain.handle('db:getPaymentSummary', (_, companyId: number, dateFrom: string, dateTo: string) =>
    getPaymentSummary(companyId, dateFrom, dateTo))

  // Excel 导入（合同 + 收款统计）
  ipcMain.handle('excel:import', async (_, companyId: number) => {
    const res = await dialog.showOpenDialog(mainWindow!, {
      title: '选择 Excel 文件',
      filters: [{ name: 'Excel 文件', extensions: ['xlsx', 'xls'] }],
      properties: ['openFile']
    })
    if (res.canceled || res.filePaths.length === 0) {
      return { canceled: true }
    }
    try {
      // 先导入合同
      const contractResult = await importContractsFromExcel(res.filePaths[0], companyId)
      // 再导入收款统计
      const paymentResult = await importPaymentsFromExcel(res.filePaths[0], companyId)
      return {
        canceled: false,
        result: {
          contracts: contractResult,
          payments: paymentResult
        }
      }
    } catch (e) {
      return { canceled: false, error: (e as Error).message }
    }
  })

  // Excel 导出
  ipcMain.handle('excel:export', async (_, companyId: number) => {
    const companies = getCompanies()
    const company = companies.find(c => c.id === companyId)
    const companyName = company ? company.name : '未命名公司'

    const contracts = getContracts({ company_id: companyId })
    if (contracts.length === 0) {
      return { canceled: false, error: '当前公司没有合同数据可导出' }
    }

    const now = new Date()
    const dateStr = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`
    const defaultName = `${companyName}合同登记${dateStr}.xlsx`

    const res = await dialog.showSaveDialog(mainWindow!, {
      title: '保存 Excel 文件',
      defaultPath: defaultName,
      filters: [{ name: 'Excel 文件', extensions: ['xlsx'] }]
    })
    if (res.canceled || !res.filePath) {
      return { canceled: true }
    }
    try {
      await exportContractsToExcel(contracts, res.filePath, companyName)
      return { canceled: false, path: res.filePath, count: contracts.length }
    } catch (e) {
      return { canceled: false, error: (e as Error).message }
    }
  })

  // Excel 模板导出（生成空白模板，便于用户按格式填写后导入）
  ipcMain.handle('excel:exportTemplate', async () => {
    const res = await dialog.showSaveDialog(mainWindow!, {
      title: '保存合同导入模板',
      defaultPath: '合同登记导入模板.xlsx',
      filters: [{ name: 'Excel 文件', extensions: ['xlsx'] }]
    })
    if (res.canceled || !res.filePath) {
      return { canceled: true }
    }
    try {
      await generateContractTemplate(res.filePath)
      return { canceled: false, path: res.filePath }
    } catch (e) {
      return { canceled: false, error: (e as Error).message }
    }
  })

  // 公司管理
  ipcMain.handle('db:addCompany', (_, data) => addCompany(data))
  ipcMain.handle('db:updateCompany', (_, id: number, data) => updateCompany(id, data))
  ipcMain.handle('db:deleteCompany', (_, id: number) => {
    try { deleteCompany(id); return { success: true } }
    catch (e) { return { success: false, error: (e as Error).message } }
  })

  // 供应商
  ipcMain.handle('db:getSuppliers', (_, companyId: number) => getSuppliers(companyId))
  ipcMain.handle('db:addSupplier', (_, data) => addSupplier(data))
  ipcMain.handle('db:updateSupplier', (_, id: number, data) => updateSupplier(id, data))
  ipcMain.handle('db:deleteSupplier', (_, id: number) => {
    try { deleteSupplier(id); return { success: true } }
    catch (e) { return { success: false, error: (e as Error).message } }
  })

  // 库存
  ipcMain.handle('db:getInventory', (_, companyId: number) => getInventory(companyId))
  ipcMain.handle('db:adjustInventory', (_, companyId, productId, quantity, unitPrice, movementType, movementDate, operator, note, barrels, netWeightPerBarrel) => {
    try { adjustInventory(companyId, productId, quantity, unitPrice, movementType, movementDate, operator, note, barrels, netWeightPerBarrel); return { success: true } }
    catch (e) { return { success: false, error: (e as Error).message } }
  })
  ipcMain.handle('db:getStockMovements', (_, companyId: number, filter?) => getStockMovements(companyId, filter))

  // 采购单
  ipcMain.handle('db:getPurchases', (_, companyId: number, filter?) => getPurchases(companyId, filter))
  ipcMain.handle('db:getPurchaseById', (_, id: number) => getPurchaseById(id))
  ipcMain.handle('db:addPurchase', (_, data) => addPurchase(data))
  ipcMain.handle('db:updatePurchase', (_, id: number, data) => updatePurchase(id, data))
  ipcMain.handle('db:purchaseInbound', (_, id, receivedQty, arrivalDate, qcResult, receiver) => {
    try { purchaseInbound(id, receivedQty, arrivalDate, qcResult, receiver); return { success: true } }
    catch (e) { return { success: false, error: (e as Error).message } }
  })
  ipcMain.handle('db:deletePurchase', (_, id: number) => {
    try { deletePurchase(id); return { success: true } }
    catch (e) { return { success: false, error: (e as Error).message } }
  })

  // 采购付款
  ipcMain.handle('db:getPurchasePayments', (_, purchaseId: number) => getPurchasePayments(purchaseId))
  ipcMain.handle('db:addPurchasePayment', (_, data) => addPurchasePayment(data))
  ipcMain.handle('db:updatePurchasePayment', (_, id: number, data) => updatePurchasePayment(id, data))
  ipcMain.handle('db:deletePurchasePayment', (_, id: number) => deletePurchasePayment(id))

  // 采购退货
  ipcMain.handle('db:getPurchaseReturns', (_, purchaseId: number) => getPurchaseReturns(purchaseId))
  ipcMain.handle('db:addPurchaseReturn', (_, data) => addPurchaseReturn(data))
  ipcMain.handle('db:deletePurchaseReturn', (_, id: number) => deletePurchaseReturn(id))

  // 采购收货记录（多批次）
  ipcMain.handle('db:getPurchaseReceiptRecords', (_, purchaseId: number) => getPurchaseReceiptRecords(purchaseId))
  ipcMain.handle('db:addPurchaseReceiptRecord', (_, data) => addPurchaseReceiptRecord(data))
  ipcMain.handle('db:updatePurchaseReceiptRecord', (_, id: number, data) => updatePurchaseReceiptRecord(id, data))
  ipcMain.handle('db:deletePurchaseReceiptRecord', (_, id: number) => deletePurchaseReceiptRecord(id))

  // 采购收票登记（多批次）
  ipcMain.handle('db:getPurchaseInvoices', (_, purchaseId: number) => getPurchaseInvoices(purchaseId))
  ipcMain.handle('db:getAllPurchaseInvoices', (_, filter) => getAllPurchaseInvoices(filter))
  ipcMain.handle('db:getAllPurchasePayments', (_, filter) => getAllPurchasePayments(filter))
  ipcMain.handle('db:getAllPurchaseReceiptRecords', (_, filter) => getAllPurchaseReceiptRecords(filter))
  ipcMain.handle('db:addPurchaseInvoice', (_, data) => addPurchaseInvoice(data))
  ipcMain.handle('db:updatePurchaseInvoice', (_, id: number, data) => updatePurchaseInvoice(id, data))
  ipcMain.handle('db:deletePurchaseInvoice', (_, id: number) => deletePurchaseInvoice(id))

  // 采购统计
  ipcMain.handle('db:getPurchaseStats', (_, companyId: number) => getPurchaseStats(companyId))

  // 数据备份：将整个数据库导出为 .db 文件
  ipcMain.handle('db:backup', async () => {
    const now = new Date()
    const dateStr = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`
    const defaultName = `化工贸易应收管理系统_备份_${dateStr}.db`
    const res = await dialog.showSaveDialog(mainWindow!, {
      title: '选择备份保存位置',
      defaultPath: defaultName,
      filters: [{ name: '数据库备份文件', extensions: ['db'] }]
    })
    if (res.canceled || !res.filePath) return { canceled: true }
    try {
      backupDatabase(res.filePath)
      return { success: true, path: res.filePath }
    } catch (e) {
      return { success: false, error: (e as Error).message }
    }
  })

  // 数据恢复：从 .db 备份文件还原，成功后重启应用
  ipcMain.handle('db:restore', async () => {
    const res = await dialog.showOpenDialog(mainWindow!, {
      title: '选择备份文件进行恢复',
      filters: [{ name: '数据库备份文件', extensions: ['db'] }],
      properties: ['openFile']
    })
    if (res.canceled || res.filePaths.length === 0) return { canceled: true }
    try {
      restoreDatabase(res.filePaths[0])
      // 恢复成功后重启应用，确保 schema 迁移与缓存刷新
      app.relaunch()
      app.exit(0)
      return { success: true }
    } catch (e) {
      return { success: false, error: (e as Error).message }
    }
  })
}
