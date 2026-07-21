// afterPack 钩子：便携版在输出目录创建 portable.tag 标记文件
// 用于应用启动时检测运行模式，决定数据库存储位置
const fs = require('fs')
const path = require('path')

module.exports = function (context) {
  // 仅对 portable 目标创建标记文件
  if (context.targets.some(t => t.name === 'portable')) {
    const tagPath = path.join(context.appOutDir, 'portable.tag')
    fs.writeFileSync(tagPath, 'portable', 'utf-8')
    console.log('已创建便携版标记文件:', tagPath)
  }
}
