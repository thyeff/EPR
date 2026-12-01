// 共享类型定义

export interface Company {
  id: number
  name: string
  short_name: string
  note: string
  create_time: string
}

export interface Customer {
  id: number
  company_id: number
  code?: string          // 客户编号（公司内唯一）
  name: string
  contact_person: string
  phone: string
  address: string
  note: string
  create_time: string
}

export interface Product {
  id: number
  company_id: number
  code?: string          // 产品编号（公司内唯一）
  name: string
  spec: string
  unit: string
  default_unit: string   // 'kg' 公斤 | 'barrel' 桶
  unit_price_per_kg: number
  unit_price_per_barrel: number
  note: string
  create_time: string
}

export interface Contract {
  id: number
  company_id: number
  contract_no: string
  contract_date: string
  customer_id: number
  customer_name?: string
  product_id: number
  product_name?: string
  supply_unit: string   // 'kg' 公斤 | 'barrel' 桶
  barrels: number
  net_weight_per_barrel: number
  quantity: number
  unit_price_per_kg: number
  unit_price_per_barrel: number
  product_amount: number
  freight: number
  packaging_fee: number
  discount: number
  other_fee: number
  contract_amount: number
  requested_delivery_date: string
  payment_terms: string
  actual_delivery_date: string
  arrival_date: string
  invoice_date: string
  invoice_number: string
  invoice_amount: number
  payment_due_date: string
  payment_received_date: string
  settlement_method: string
  is_overdue: number
  is_completed: number
  agreed_acceptance_amount: number  // 合同约定收承兑金额
  payment_status: string   // 'unpaid' 未收款 | 'partial' 部分收款 | 'paid' 已收款
  discount_rate: number    // 承兑折现率（如0.01=1%）
  notes: string
  contact_person: string
  phone: string
  create_time: string
  items?: ContractItem[]   // 产品明细行（一个合同可含多个规格）
}

export interface ContractItem {
  id?: number
  contract_id?: number
  product_id: number
  product_name?: string
  spec?: string              // 规格型号
  maker?: string             // 生产厂家
  supply_unit: string        // 'kg' 公斤 | 'barrel' 桶
  barrels: number
  net_weight_per_barrel: number
  quantity: number
  unit_price_per_kg: number
  unit_price_per_barrel: number
  product_amount: number
  note?: string
  sort_order?: number
}

export interface PaymentRecord {
  id: number
  contract_id: number
  contract_no?: string
  customer_name?: string
  payment_date: string
  amount: number
  payment_method: string
  installment_desc: string
  note: string
  batch_no: string          // 批次号: P{合同ID}-{序号}
  status: string            // 'pending' 待确认 | 'received' 已收款
  update_time: string
  create_time: string
}

export interface DeliveryRecord {
  id: number
  contract_id: number
  contract_no?: string
  customer_name?: string
  product_name?: string
  delivery_date: string
  quantity: number
  barrels?: number              // 发货桶数
  net_weight_per_barrel?: number // 每桶净重(公斤)
  requested_delivery_date?: string  // 要求发货日期（从合同同步）
  actual_delivery_date: string
  arrival_date: string
  note: string
  batch_no: string          // 批次号: D{合同ID}-{序号}
  status: string            // 'pending' 待发货 | 'shipped' 已发货 | 'arrived' 已到货
  update_time: string
  create_time: string
}

// ==================== 销售发票记录（多批次开票） ====================
export interface SalesInvoiceRecord {
  id: number
  contract_id: number
  contract_no?: string
  customer_name?: string
  product_name?: string
  invoice_date: string
  invoice_number: string      // 数电票号
  invoice_barrels: number     // 开票桶数
  invoice_net_weight_per_barrel: number // 每桶净重
  invoice_quantity: number   // 开票数量(公斤)
  invoice_amount: number      // 开票金额
  payment_due_date: string    // 应收款到期日
  note: string
  batch_no: string            // 批次号: SI{合同ID}-{序号}
  create_time: string
  update_time?: string
}

export interface DashboardStats {
  totalReceivable: number
  overdueCount: number
  overdueAmount: number
  thisMonthInvoiceAmount: number
  thisMonthReceivedAmount: number
  activeContractCount: number
  recentContracts: Contract[]
  overdueContracts: Contract[]
}

export interface ContractFilter {
  company_id?: number
  customer_id?: number
  product_id?: number
  keyword?: string
  date_from?: string
  date_to?: string
  is_overdue?: number
  is_completed?: number
  status?: string // all, undelivered, delivered_uninvoiced, invoiced_unpaid, completed
}

// ==================== 供应商 ====================
export interface Supplier {
  id: number
  company_id: number
  code?: string          // 供应商编号（公司内唯一）
  name: string
  contact_person: string
  phone: string
  address: string
  bank_account: string
  bank_name: string
  note: string
  create_time: string
}

// ==================== 库存 ====================
export interface Inventory {
  id: number
  company_id: number
  product_id: number
  product_name?: string
  current_quantity: number   // 当前库存数量(公斤)
  current_amount: number     // 当前库存金额(元)
  unit_cost: number           // 加权平均单位成本(元/公斤)
  barrels?: number            // 当前桶数
  update_time: string
  create_time: string
}

// ==================== 入出库流水 ====================
export interface StockMovement {
  id: number
  company_id: number
  product_id: number
  product_name?: string
  movement_type: string      // 'inbound' 入库 | 'outbound' 出库
  quantity: number           // 数量(公斤)
  unit_price: number         // 单价
  amount: number             // 金额 = 数量 * 单价
  movement_date: string      // 日期
  ref_type: string           // 关联类型: 'purchase' 采购入库 | 'sale' 销售出库 | 'manual' 手动
  ref_id: number             // 关联ID(采购单ID或合同ID)
  ref_no: string             // 关联单号
  operator: string           // 经办人
  note: string
  barrels?: number            // 桶数
  net_weight_per_barrel?: number  // 每桶净重(公斤)
  create_time: string
}

// ==================== 采购单 ====================
export interface Purchase {
  id: number
  company_id: number
  purchase_no: string        // 采购单号
  purchase_date: string      // 采购日期
  supplier_id: number
  supplier_name?: string
  product_id: number
  product_name?: string
  supply_unit: string         // 'kg' 公斤 | 'barrel' 桶
  barrels: number             // 桶数
  net_weight_per_barrel: number  // 每桶净重
  quantity: number            // 采购数量(公斤)
  unit_price: number          // 单价(元/公斤)
  unit_price_per_barrel?: number  // 单价(元/桶)
  amount: number              // 采购金额(含税总额)
  product_amount?: number     // 产品金额(不含税)
  import_tariff?: number      // 进口关税
  import_consumption_tax?: number  // 进口消费税
  import_vat?: number         // 进口增值税
  expected_arrival_date: string  // 预计到货日期
  requested_date?: string     // 需求日期
  // 入库验收
  actual_arrival_date: string // 实际入库日期
  received_quantity: number  // 实收数量
  qc_result: string          // 质检结果: 'pending' 待检 | 'pass' 合格 | 'fail' 不合格
  receiver: string            // 入库经办人
  status: string              // 'pending' 待入库 | 'partial' 部分入库 | 'completed' 已入库 | 'returned' 已退货
  settlement_method?: string  // 结算方式
  is_completed?: number       // 是否结束 0/1
  contact_person?: string     // 联系人
  contact_phone?: string     // 手机号
  // 发票信息
  invoice_received: number    // 是否收到发票 0/1
  invoice_no: string          // 发票号码(冗余,最新)
  invoice_amount: number      // 发票金额(累计)
  invoice_date: string        // 发票日期(冗余,最新)
  payment_method: string      // 付款方式（电汇/承兑）
  note: string
  create_time: string
  items?: PurchaseItem[]      // 采购明细行（一张采购单可含多个产品）
}

export interface PurchaseItem {
  id?: number
  purchase_id?: number
  product_id: number
  product_name?: string
  supply_unit: string
  barrels: number
  net_weight_per_barrel: number
  quantity: number
  unit_price: number
  unit_price_per_barrel?: number
  product_amount: number
  note?: string
  sort_order?: number
}

// ==================== 采购收票登记 ====================
export interface PurchaseInvoice {
  id: number
  purchase_id: number
  purchase_no?: string
  supplier_name?: string
  product_name?: string
  invoice_date: string
  invoice_number: string      // 发票号
  invoice_barrels: number     // 开票桶数
  invoice_quantity: number   // 开票数量(公斤)
  invoice_amount: number      // 开票金额
  receiver: string            // 经办人
  note: string
  batch_no: string
  create_time: string
  update_time?: string
}

// ==================== 采购付款记录 ====================
export interface PurchasePayment {
  id: number
  purchase_id: number
  purchase_no?: string
  payment_date: string
  amount: number
  payment_method: string    // 电汇/承兑
  installment_desc: string   // 期次说明: 预付30%/发货款65%/质保5%
  note: string
  create_time: string
}

// ==================== 采购退货 ====================
export interface PurchaseReturn {
  id: number
  purchase_id: number
  purchase_no?: string
  return_date: string
  quantity: number           // 退货数量
  amount: number             // 退货金额
  reason: string             // 退货原因
  note: string
  create_time: string
}

// ==================== 采购收货记录（多批次） ====================
export interface PurchaseReceiptRecord {
  id: number
  purchase_id: number
  purchase_no?: string
  receipt_date: string
  received_quantity: number
  received_barrels?: number        // 收货桶数
  net_weight_per_barrel?: number   // 每桶净重(公斤)
  qc_result: string          // 'pending' 待检 | 'pass' 合格 | 'fail' 不合格
  receiver: string
  batch_no: string           // 批次号: R{采购ID}-{序号}
  status: string             // 'pending' 待确认 | 'confirmed' 已确认
  note: string
  update_time: string
  create_time: string
}
