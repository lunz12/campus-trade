// ========================================
// 校园闲置交易平台 - 聊天路由
// ========================================

const express = require('express');
const jwt = require('jsonwebtoken');

module.exports = function(authMiddleware) {
    const router = express.Router();

    // ========================================
    // POST /api/chat/session - 创建或获取聊天会话
    // ========================================
    router.post('/session', authMiddleware, (req, res) => {
        try {
            const db = req.db;
            const { productId, sellerId } = req.body;
            const buyerId = req.userId;

            if (buyerId === sellerId) {
                return res.status(400).json({ success: false, message: '不能和自己聊天' });
            }

            let session = db.prepare(`
                SELECT * FROM chat_sessions WHERE product_id = ? AND buyer_id = ? AND seller_id = ?
            `).get(productId, buyerId, sellerId);

            if (!session) {
                db.prepare(`INSERT INTO chat_sessions (product_id, buyer_id, seller_id) VALUES (?, ?, ?)`)
                    .run(productId, buyerId, sellerId);
                const sessionId = db.getLastInsertRowid();

                const product = db.prepare('SELECT title FROM products WHERE id = ?').get(productId);
                const buyer = db.prepare('SELECT nickname FROM users WHERE id = ?').get(buyerId);

                db.prepare(`INSERT INTO notifications (user_id, type, title, content, related_type, related_id)
                    VALUES (?, 'chat', '新的聊天', ?, 'session', ?)`)
                    .run(sellerId, `${buyer.nickname} 对你的商品「${product.title}」感兴趣`, sessionId);

                db.save();
                session = db.prepare('SELECT * FROM chat_sessions WHERE id = ?').get(sessionId);
            }

            const product = db.prepare('SELECT title, price, images FROM products WHERE id = ?').get(productId);
            let productImage = '';
            if (product && product.images) {
                try { const images = JSON.parse(product.images); productImage = images[0] || ''; } catch(e) {}
            }

            const buyer = db.prepare('SELECT id, nickname, avatar FROM users WHERE id = ?').get(buyerId);
            const seller = db.prepare('SELECT id, nickname, avatar FROM users WHERE id = ?').get(sellerId);

            res.json({
                success: true,
                data: {
                    session,
                    product: product ? { title: product.title, price: product.price, image: productImage } : null,
                    buyer, seller
                }
            });

        } catch (err) {
            console.error('❌ 创建聊天会话失败:', err);
            res.status(500).json({ success: false, message: '创建聊天会话失败' });
        }
    });

    // ========================================
    // GET /api/chat/sessions - 获取我的聊天会话列表
    // ========================================
    router.get('/sessions', authMiddleware, (req, res) => {
        try {
            const db = req.db;
            const userId = req.userId;

            const sessions = db.prepare(`
                SELECT cs.*, p.title as product_title, p.price as product_price,
                       p.images as product_images, p.status as product_status,
                       buyer.id as buyer_id, buyer.nickname as buyer_name, buyer.avatar as buyer_avatar,
                       seller.id as seller_id, seller.nickname as seller_name, seller.avatar as seller_avatar
                FROM chat_sessions cs
                JOIN products p ON cs.product_id = p.id
                JOIN users buyer ON cs.buyer_id = buyer.id
                JOIN users seller ON cs.seller_id = seller.id
                WHERE cs.buyer_id = ? OR cs.seller_id = ?
                ORDER BY cs.updated_at DESC
            `).all(userId, userId);

            const sessionList = sessions.map(s => {
                let productImage = '';
                try { const images = JSON.parse(s.product_images); productImage = images[0] || ''; } catch(e) {}
                const isBuyer = s.buyer_id === userId;
                return {
                    id: s.id, productId: s.product_id, productTitle: s.product_title,
                    productPrice: s.product_price, productImage, productStatus: s.product_status,
                    otherUser: {
                        id: isBuyer ? s.seller_id : s.buyer_id,
                        nickname: isBuyer ? s.seller_name : s.buyer_name,
                        avatar: isBuyer ? s.seller_avatar : s.buyer_avatar
                    },
                    lastMessage: s.last_message, lastMessageTime: s.last_message_time,
                    unreadCount: isBuyer ? s.unread_count_buyer : s.unread_count_seller,
                    createdAt: s.created_at
                };
            });

            res.json({ success: true, data: sessionList });

        } catch (err) {
            console.error('❌ 获取聊天会话列表失败:', err);
            res.status(500).json({ success: false, message: '获取聊天会话列表失败' });
        }
    });

    // ========================================
    // GET /api/chat/sessions/:id/messages - 获取聊天消息
    // ========================================
    router.get('/sessions/:id/messages', authMiddleware, (req, res) => {
        try {
            const db = req.db;
            const sessionId = req.params.id;
            const userId = req.userId;

            const session = db.prepare(`SELECT * FROM chat_sessions WHERE id = ? AND (buyer_id = ? OR seller_id = ?)`)
                .get(sessionId, userId, userId);

            if (!session) {
                return res.status(403).json({ success: false, message: '无权限查看此聊天' });
            }

            const { page = 1, limit = 50 } = req.query;
            const offset = (parseInt(page) - 1) * parseInt(limit);

            const messages = db.prepare(`
                SELECT cm.*, u.nickname as sender_name, u.avatar as sender_avatar
                FROM chat_messages cm JOIN users u ON cm.sender_id = u.id
                WHERE cm.session_id = ?
                ORDER BY cm.created_at ASC LIMIT ? OFFSET ?
            `).all(sessionId, parseInt(limit), offset);

            // 标记已读
            db.prepare(`UPDATE chat_messages SET is_read = 1 WHERE session_id = ? AND receiver_id = ? AND is_read = 0`)
                .run(sessionId, userId);

            if (session.buyer_id === userId) {
                db.prepare('UPDATE chat_sessions SET unread_count_buyer = 0 WHERE id = ?').run(sessionId);
            } else {
                db.prepare('UPDATE chat_sessions SET unread_count_seller = 0 WHERE id = ?').run(sessionId);
            }
            db.save();

            res.json({ success: true, data: messages });

        } catch (err) {
            console.error('❌ 获取聊天消息失败:', err);
            res.status(500).json({ success: false, message: '获取聊天消息失败' });
        }
    });

    // ========================================
    // GET /api/chat/unread-count - 未读消息数
    // ========================================
    router.get('/unread-count', authMiddleware, (req, res) => {
        try {
            const db = req.db;
            const userId = req.userId;
            const result = db.prepare(`
                SELECT COALESCE(SUM(CASE WHEN buyer_id = ? THEN unread_count_buyer ELSE 0 END), 0) +
                       COALESCE(SUM(CASE WHEN seller_id = ? THEN unread_count_seller ELSE 0 END), 0) as total_unread
                FROM chat_sessions WHERE buyer_id = ? OR seller_id = ?
            `).get(userId, userId, userId, userId);

            res.json({ success: true, count: result.total_unread });

        } catch (err) {
            res.status(500).json({ success: false, message: '获取未读消息数失败' });
        }
    });

    return router;
};
