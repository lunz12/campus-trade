// ========================================
// 校园闲置交易平台 - 主服务器入口
// ========================================

require('dotenv').config();
const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const path = require('path');
const cors = require('cors');
const session = require('express-session');
const fs = require('fs');

let db = null; // Will be set after database init

const app = express();
const server = http.createServer(app);
const io = socketIo(server, {
    cors: {
        origin: '*',
        methods: ['GET', 'POST']
    }
});

const PORT = process.env.PORT || 3000;

// ========================================
// 中间件配置
// ========================================

app.use(cors({
    origin: '*',
    credentials: true
}));

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Session配置
const sessionMiddleware = session({
    secret: process.env.SESSION_SECRET || 'campus_trade_secret',
    resave: false,
    saveUninitialized: false,
    cookie: {
        maxAge: parseInt(process.env.SESSION_TIMEOUT) || 24 * 60 * 60 * 1000,
        httpOnly: true,
        secure: false
    }
});

app.use(sessionMiddleware);

// 静态文件服务
app.use(express.static(path.join(__dirname, 'public')));

// 确保上传目录存在
const uploadDir = process.env.UPLOAD_DIR || path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
}
app.use('/uploads', express.static(uploadDir));

// ========================================
// DB 中间件 - 确保数据库已就绪
// ========================================

app.use(async (req, res, next) => {
    if (!db) {
        try {
            const dbModule = require('./models/database');
            db = await dbModule;
            console.log('✅ 数据库就绪');
        } catch (err) {
            console.error('❌ 数据库初始化失败:', err);
            return res.status(500).json({ success: false, message: '服务器初始化中，请稍后再试' });
        }
    }
    // 将 db 挂载到 req
    req.db = db;
    next();
});

// ========================================
// 用户认证中间件
// ========================================

const authMiddleware = (req, res, next) => {
    if (req.session && req.session.userId) {
        req.userId = req.session.userId;
        req.username = req.session.username;
        req.nickname = req.session.nickname;
        next();
    } else {
        const token = req.headers.authorization;
        if (token && token.startsWith('Bearer ')) {
            try {
                const jwt = require('jsonwebtoken');
                const decoded = jwt.verify(token.replace('Bearer ', ''), process.env.JWT_SECRET || 'campus_jwt_secret');
                req.userId = decoded.userId;
                req.username = decoded.username;
                req.nickname = decoded.nickname;
                next();
            } catch (err) {
                res.status(401).json({ success: false, message: '认证失败，请重新登录' });
            }
        } else {
            res.status(401).json({ success: false, message: '未登录，请先登录' });
        }
    }
};

// ========================================
// API 路由
// ========================================

// --- 用户认证 ---
const authRoutes = require('./routes/auth')(authMiddleware);
app.use('/api/auth', authRoutes);

// --- 商品模块 ---
const productRoutes = require('./routes/products')(authMiddleware);
app.use('/api/products', productRoutes);

// --- 聊天模块 ---
const chatRoutes = require('./routes/chat')(authMiddleware);
app.use('/api/chat', chatRoutes);

// --- 支付模块 ---
const paymentRoutes = require('./routes/payment')(authMiddleware);
app.use('/api/payment', paymentRoutes);

// --- 通知模块 ---
app.get('/api/notifications', authMiddleware, (req, res) => {
    try {
        const notifications = req.db.prepare(`
            SELECT * FROM notifications 
            WHERE user_id = ? 
            ORDER BY created_at DESC 
            LIMIT 50
        `).all(req.userId);
        res.json({ success: true, data: notifications });
    } catch (err) {
        res.status(500).json({ success: false, message: '获取通知失败' });
    }
});

app.put('/api/notifications/read/:id', authMiddleware, (req, res) => {
    try {
        req.db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?')
            .run(req.params.id, req.userId);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false, message: '标记已读失败' });
    }
});

app.put('/api/notifications/read-all', authMiddleware, (req, res) => {
    try {
        req.db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?')
            .run(req.userId);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false, message: '标记全部已读失败' });
    }
});

app.get('/api/notifications/unread-count', authMiddleware, (req, res) => {
    try {
        const count = req.db.prepare('SELECT COUNT(*) as count FROM notifications WHERE user_id = ? AND is_read = 0')
            .get(req.userId);
        res.json({ success: true, count: count.count });
    } catch (err) {
        res.status(500).json({ success: false, message: '获取未读计数失败' });
    }
});

// --- 系统状态 ---
app.get('/api/status', (req, res) => {
    res.json({
        success: true,
        data: {
            name: '校园闲置交易平台',
            version: '1.0.0',
            status: 'running',
            uptime: process.uptime(),
            serverTime: new Date().toISOString(),
            campusNetwork: true
        }
    });
});

// --- 上传文件 ---
const multer = require('multer');
const { v4: uuidv4 } = require('uuid');

const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, uploadDir);
    },
    filename: (req, file, cb) => {
        const ext = path.extname(file.originalname);
        cb(null, `${uuidv4()}${ext}`);
    }
});

const upload = multer({
    storage,
    limits: { fileSize: parseInt(process.env.MAX_FILE_SIZE) || 5 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        const allowedTypes = /jpeg|jpg|png|gif|webp/;
        const extname = allowedTypes.test(path.extname(file.originalname).toLowerCase());
        const mimetype = allowedTypes.test(file.mimetype);
        if (extname && mimetype) {
            cb(null, true);
        } else {
            cb(new Error('只允许上传图片文件 (jpg, png, gif, webp)'));
        }
    }
});

// 上传接口（需登录）
app.post('/api/upload', authMiddleware, upload.single('file'), (req, res) => {
    if (!req.file) {
        return res.status(400).json({ success: false, message: '请选择文件' });
    }
    res.json({
        success: true,
        data: {
            url: `/uploads/${req.file.filename}`,
            filename: req.file.filename,
            size: req.file.size
        }
    });
});

// 公开上传接口（无需登录，仅用于注册时上传头像）
app.post('/api/upload/public', upload.single('file'), (req, res) => {
    if (!req.file) {
        return res.status(400).json({ success: false, message: '请选择文件' });
    }
    const allowed = /jpeg|jpg|png|gif|webp/;
    const ext = path.extname(req.file.originalname).toLowerCase();
    if (!allowed.test(ext)) {
        return res.status(400).json({ success: false, message: '仅支持 jpg/png/gif/webp 格式' });
    }
    res.json({
        success: true,
        data: {
            url: `/uploads/${req.file.filename}`,
            filename: req.file.filename,
            size: req.file.size
        }
    });
});

// ========================================
// Socket.IO - 实时聊天
// ========================================

const onlineUsers = new Map();

io.use((socket, next) => {
    sessionMiddleware(socket.request, {}, next);
});

io.on('connection', (socket) => {
    console.log('🟢 用户连接:', socket.id);

    socket.on('user:online', (data) => {
        const userId = data.userId;
        if (userId) {
            onlineUsers.set(userId, socket.id);
            socket.userId = userId;
            socket.join(`user:${userId}`);
            io.emit('user:status', { userId, online: true });
            console.log(`👤 用户 ${userId} 在线`);
        }
    });

    socket.on('chat:join', (data) => {
        const { sessionId } = data;
        if (sessionId) {
            socket.join(`session:${sessionId}`);
        }
    });

    socket.on('chat:leave', (data) => {
        const { sessionId } = data;
        if (sessionId) {
            socket.leave(`session:${sessionId}`);
        }
    });

    socket.on('chat:send', async (data) => {
        try {
            const { sessionId, receiverId, content, messageType = 'text' } = data;
            const senderId = socket.userId;

            if (!senderId) {
                socket.emit('error', { message: '未登录' });
                return;
            }

            // 等待数据库就绪
            const dbModule = require('./models/database');
            const dbi = await dbModule;

            // 保存消息到数据库
            dbi.prepare(`
                INSERT INTO chat_messages (session_id, sender_id, receiver_id, content, message_type)
                VALUES (?, ?, ?, ?, ?)
            `).run(sessionId, senderId, receiverId, content, messageType);

            const messageId = dbi.getLastInsertRowid();

            // 重新查询获取完整的消息
            const messages = dbi.prepare(`
                SELECT cm.*, u.nickname as sender_name, u.avatar as sender_avatar
                FROM chat_messages cm
                JOIN users u ON cm.sender_id = u.id
                WHERE cm.id = ?
            `).all(messageId);

            const message = messages && messages[0] ? messages[0] : {
                id: messageId,
                session_id: sessionId,
                sender_id: senderId,
                receiver_id: receiverId,
                content: content,
                message_type: messageType,
                is_read: 0,
                created_at: new Date().toISOString()
            };

            // 更新会话
            dbi.prepare(`
                UPDATE chat_sessions 
                SET last_message = ?, last_message_time = datetime('now', 'localtime'),
                    updated_at = datetime('now', 'localtime')
                WHERE id = ?
            `).run(content, sessionId);

            const session = dbi.prepare('SELECT * FROM chat_sessions WHERE id = ?').get(sessionId);
            if (session) {
                if (session.buyer_id === senderId) {
                    dbi.prepare('UPDATE chat_sessions SET unread_count_seller = unread_count_seller + 1 WHERE id = ?').run(sessionId);
                } else {
                    dbi.prepare('UPDATE chat_sessions SET unread_count_buyer = unread_count_buyer + 1 WHERE id = ?').run(sessionId);
                }
            }

            dbi.save();

            // 发送消息给聊天室
            io.to(`session:${sessionId}`).emit('chat:message', message);
            io.to(`user:${receiverId}`).emit('chat:new_message', { message, sessionId });

        } catch (err) {
            console.error('❌ 发送消息失败:', err);
            socket.emit('error', { message: '发送消息失败' });
        }
    });

    socket.on('chat:read', async (data) => {
        const { sessionId } = data;
        const userId = socket.userId;
        if (sessionId && userId) {
            try {
                const dbModule = require('./models/database');
                const dbi = await dbModule;
                
                dbi.prepare(`
                    UPDATE chat_messages SET is_read = 1 
                    WHERE session_id = ? AND receiver_id = ? AND is_read = 0
                `).run(sessionId, userId);

                const session = dbi.prepare('SELECT * FROM chat_sessions WHERE id = ?').get(sessionId);
                if (session) {
                    if (session.buyer_id === userId) {
                        dbi.prepare('UPDATE chat_sessions SET unread_count_buyer = 0 WHERE id = ?').run(sessionId);
                    } else if (session.seller_id === userId) {
                        dbi.prepare('UPDATE chat_sessions SET unread_count_seller = 0 WHERE id = ?').run(sessionId);
                    }
                }
                dbi.save();
            } catch (e) {}
        }
    });

    socket.on('chat:typing', (data) => {
        const { sessionId, userId } = data;
        socket.to(`session:${sessionId}`).emit('chat:typing', { sessionId, userId });
    });

    socket.on('chat:stop_typing', (data) => {
        const { sessionId, userId } = data;
        socket.to(`session:${sessionId}`).emit('chat:stop_typing', { sessionId, userId });
    });

    socket.on('users:online_list', () => {
        const onlineList = Array.from(onlineUsers.keys()).map(id => parseInt(id));
        socket.emit('users:online_list', onlineList);
    });

    socket.on('disconnect', () => {
        const userId = socket.userId;
        if (userId) {
            onlineUsers.delete(userId);
            io.emit('user:status', { userId, online: false });
        }
    });
});

// ========================================
// 前端页面路由（SPA支持）
// ========================================

const spaPages = ['/', '/login', '/register', '/products', '/publish', '/chat', '/orders', '/profile', '/favorites'];
const spaPatterns = [/^\/products\/\d+$/, /^\/chat\/\d+$/];

app.get('*', (req, res, next) => {
    const pathname = req.path;
    if (spaPages.includes(pathname) || spaPatterns.some(p => p.test(pathname))) {
        res.sendFile(path.join(__dirname, 'public', 'index.html'));
    } else if (!pathname.startsWith('/api/') && !pathname.startsWith('/uploads/') && !pathname.startsWith('/socket.io/')) {
        // 404 for non-api routes - send SPA
        res.sendFile(path.join(__dirname, 'public', 'index.html'));
    } else {
        next();
    }
});

// ========================================
// 错误处理
// ========================================

app.use((err, req, res, next) => {
    console.error('❌ 服务器错误:', err);
    if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
            return res.status(400).json({ success: false, message: '文件大小不能超过5MB' });
        }
        return res.status(400).json({ success: false, message: err.message });
    }
    res.status(500).json({ success: false, message: '服务器内部错误' });
});

// ========================================
// 启动服务器
// ========================================

server.listen(PORT, '0.0.0.0', () => {
    console.log('========================================');
    console.log('  🌟 校园闲置交易平台 v1.0.0');
    console.log('========================================');
    console.log(`  📍 服务器地址: http://localhost:${PORT}`);
    console.log(`  🌐 局域网访问: http://<本机IP>:${PORT}`);
    console.log(`  💬 WebSocket: ws://localhost:${PORT}`);
    console.log('========================================');
    console.log('  按 Ctrl+C 停止服务器');
    console.log('========================================');
});
