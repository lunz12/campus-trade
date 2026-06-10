# 🎓 校园闲置交易平台

> 基于 Node.js + Express + Socket.IO + SQLite 的校园二手交易平台  
> 支持 WebSocket 实时聊天、微信支付（沙箱模式）

---

## 项目结构

```
D:\webFiles\campus-trade/
├── server.js              # 主服务入口
├── package.json           # 依赖配置
├── .env                   # 环境变量
├── models/
│   └── database.js        # 数据库模型 (sql.js)
├── routes/
│   ├── auth.js            # 用户认证
│   ├── products.js        # 商品管理
│   ├── chat.js            # 聊天管理
│   └── payment.js         # 微信支付
├── public/
│   ├── index.html         # SPA 主页面
│   ├── css/style.css      # 样式 (31KB)
│   └── js/app.js          # 前端逻辑 (55KB)
└── data/                  # SQLite 数据库文件
```

## 功能清单

| 模块 | 功能 | 状态 |
|------|------|------|
| 👤 用户 | 注册、登录、JWT认证、个人信息编辑 | ✅ |
| 📦 商品 | 发布、列表、搜索、分类、详情、收藏 | ✅ |
| 💬 聊天 | WebSocket 实时聊天、会话管理、未读提示 | ✅ |
| 💳 支付 | 订单创建、模拟微信支付、订单管理 | ✅ |
| 🔔 通知 | 系统通知、聊天通知、订单通知 | ✅ |
| 🧭 导航 | SPA 路由、响应式布局、移动端适配 | ✅ |

## 启动方式

```bash
cd D:\webFiles\campus-trade
npm install
node server.js
```

访问 `http://localhost:3000`

## 局域网访问

1. 查看本机局域网 IP: `ipconfig`
2. 其他设备访问 `http://<本机IP>:3000`

## 技术栈

- **后端**: Node.js, Express.js, Socket.IO
- **数据库**: SQLite (sql.js)
- **前端**: 纯 HTML/CSS/JavaScript (SPA)
- **实时通信**: WebSocket (Socket.IO)
- **认证**: JWT + Session
- **支付**: 微信支付 API (沙箱模式)
