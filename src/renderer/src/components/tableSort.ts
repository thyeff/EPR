/**
 * 报表表格统一排序工具
 *
 * 用法：把原来的 `const cols = [ ... ]` 改写成 `const cols = withSorters([ ... ])`
 *
 * 规则（按优先级）：
 *   1. 列已自带 sorter → 原样保留
 *   2. 列有 sortValue(row) → 用它取值排序（用于「计算列」，即只有 render、没有 dataIndex 的列）
 *   3. 列有 dataIndex 字符串 → 直接按该字段排序
 *   4. 都没有 → 该列不可排序（如「序号」「操作」）
 *
 * 排序细节：
 *   - 数字（含 "1,234.56" 这类带千分位的字符串）按数值比大小
 *   - 日期（yyyy-MM-dd / yyyy-MM）与文本按本地化比较，numeric 模式使 "2026-9" 与 "2026-10" 顺序正确
 *   - 空值（空串 / null / undefined / '-'）当作最小值：升序排在最后，降序排在最前
 *     （antd 的 sorter 函数拿不到当前升降序，降序时它会把比较结果取反，空值随之翻到表头）
 */

type AnyColumn = Record<string, any>

/** 取值归一化：空值统一成 null，数字串转成数字 */
const normalize = (v: any): number | string | null => {
  if (v === null || v === undefined || v === '') return null
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v === 'boolean') return v ? 1 : 0
  const s = String(v).trim()
  if (!s || s === '-' || s === '—' || s === '/') return null
  // 去掉千分位逗号和货币符号后再试数值
  const cleaned = s.replace(/,/g, '').replace(/^[¥$￥]/, '')
  const n = Number(cleaned)
  return Number.isFinite(n) && cleaned !== '' ? n : s
}

/** 通用比较器：数字比大小，其余本地化比较；空值恒排最后 */
export const compareValues = (a: any, b: any): number => {
  const x = normalize(a)
  const y = normalize(b)
  if (x === null && y === null) return 0
  if (x === null) return 1
  if (y === null) return -1
  if (typeof x === 'number' && typeof y === 'number') return x - y
  return String(x).localeCompare(String(y), 'zh-Hans-CN', { numeric: true })
}

/**
 * 给一批表格列挂上排序器。
 * 返回新数组，不会修改传入的列对象（原对象保持不变）。
 */
export function withSorters<T = any>(columns: AnyColumn[]): AnyColumn[] {
  return columns.map(col => {
    if (!col) return col
    if (col.sorter) return col

    const explicit = typeof col.sortValue === 'function' ? (col.sortValue as (row: T) => any) : undefined
    const di = col.dataIndex
    const get: ((row: T) => any) | undefined =
      explicit ?? (typeof di === 'string' && di ? (row: T) => (row as any)[di] : undefined)

    if (!get) return col

    // 把自定义的 sortValue 摘掉，避免透传给 antd
    const { sortValue, ...rest } = col
    return {
      ...rest,
      sorter: (a: T, b: T) => compareValues(get(a), get(b))
    }
  })
}

/**
 * 多级排序（可选）：默认 antd 已支持点击多个表头做多列排序，无需额外处理。
 * 这里只导出 showSorterTooltip 的统一配置，让表头悬浮提示更友好。
 */
export const sorterTooltip = { title: '点击表头排序（可叠加多列）' } as const
