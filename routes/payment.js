// ========================================
// 校园闲置交易平台 - 支付模块
// ========================================

const express = require('express');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');

module.exports = function(authMiddleware) {
    const router = express.Router();

    const WECHAT_CONFIG = {
        appId: process.env.WECHAT_APP_ID || 'wx_test_app_id',
        mchId: process.env.WECHAT_MCH_ID || 'test_mch_id',
        apiKey: process.env.WECHAT_API_KEY || 'test_api_key',
        notifyUrl: process.env.WECHAT_NOTIFY_URL || 'http://localhost:3000/api/payment/notify',
        sandbox: true
    };

    function generateOrderNo() {
        const d = new Date();
        const y = d.getFullYear(), m = String(d.getMonth()+1).padStart(2,'0'), dd = String(d.getDate()).padStart(2,'0');
        const h = String(d.getHours()).padStart(2,'0'), mi = String(d.getMinutes()).padStart(2,'0'), s = String(d.getSeconds()).padStart(2,'0');
        const r = Math.random().toString(36).substring(2, 8).toUpperCase();
        return `CT${y}${m}${dd}${h}${mi}${s}${r}`;
    }

    function generatePaymentNo() {
        return `PAY${Date.now()}${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
    }

    function wechatSign(params, apiKey) {
        const keys = Object.keys(params).sort();
        const str = keys.map(k => `${k}=${params[k]}`).join('&') + `&key=${apiKey}`;
        return crypto.createHash('md5').update(str, 'utf8').digest('hex').toUpperCase();
    }

    function mockWechatPay(orderNo, amount, description) {
        const prepayId = `wx${Date.now()}${Math.random().toString(36).substring(2, 10)}`;
        const timestamp = Math.floor(Date.now() / 1000).toString();
        const nonceStr = Math.random().toString(36).substring(2, 16);
        const packages = `prepay_id=${prepayId}`;
        
        const paySign = wechatSign({
            appId: WECHAT_CONFIG.appId, timeStamp: timestamp,
            nonceStr, package: packages, signType: 'MD5'
        }, WECHAT_CONFIG.apiKey);

        return {
            prepayId,
            payParams: {
                appId: WECHAT_CONFIG.appId, timeStamp: timestamp,
                nonceStr, package: packages, signType: 'MD5', paySign
            }
        };
    }

    // ========================================
    // POST /api/payment/create - 创建订单并发起支付
    // ========================================
    router.post('/create', authMiddleware, async (req, res) => {
        try {
            const db = req.db;
            const { productId } = req.body;
            const buyerId = req.userId;

            const product = db.prepare('SELECT * FROM products WHERE id = ? AND status = ?').get(productId, 'active');
            if (!product) {
                return res.status(404).json({ success: false, message: '商品不存在或已下架' });
            }
            if (product.user_id === buyerId) {
                return res.status(400).json({ success: false, message: '不能购买自己的商品' });
            }

            const existingOrder = db.prepare(`
                SELECT id FROM orders WHERE product_id = ? AND buyer_id = ? AND status NOT IN ('cancelled','completed','refunded')
            `).get(productId, buyerId);
            if (existingOrder) {
                return res.status(400).json({ success: false, message: '已有未完成的订单' });
            }

            const orderNo = generateOrderNo();
            db.prepare(`INSERT INTO orders (order_no, product_id, buyer_id, seller_id, total_amount) VALUES (?, ?, ?, ?, ?)`)
                .run(orderNo, productId, buyerId, product.user_id, product.price);
            const orderId = db.getLastInsertRowid();

            const paymentNo = generatePaymentNo();
            db.prepare(`INSERT INTO payments (order_id, payment_no, amount, payment_method, status) VALUES (?, ?, ?, 'wechat', 'pending')`)
                .run(orderId, paymentNo, product.price);

            const paymentResult = mockWechatPay(orderNo, product.price, `校园闲置-${product.title}`);

            db.prepare('UPDATE payments SET prepay_id = ? WHERE payment_no = ?').run(paymentResult.prepayId, paymentNo);
            db.save();

            res.json({
                success: true, message: '订单创建成功',
                data: {
                    orderId, orderNo, totalAmount: product.price,
                    payParams: paymentResult.payParams, sandbox: WECHAT_CONFIG.sandbox
                }
            });

        } catch (err) {
            console.error('❌ 创建订单失败:', err);
            res.status(500).json({ success: false, message: '创建订单失败' });
        }
    });

    // ========================================
    // POST /api/payment/simulate - 模拟支付成功
    // ========================================
    router.post('/simulate', authMiddleware, (req, res) => {
        try {
            const db = req.db;
            const { orderNo } = req.body;
            const order = db.prepare('SELECT * FROM orders WHERE order_no = ?').get(orderNo);
            
            if (!order) return res.status(404).json({ success: false, message: '订单不存在' });
            if (order.status !== 'pending_payment') {
                return res.status(400).json({ success: false, message: '订单状态不允许支付' });
            }

            const tradeNo = `wx_trade_${Date.now()}`;
            const now = new Date().toISOString();

            db.prepare(`UPDATE orders SET status='paid', payment_method='wechat', payment_no=?, paid_at=? WHERE id=?`)
                .run(tradeNo, now, order.id);
            db.prepare(`UPDATE payments SET status='success', trade_no=?, paid_at=? WHERE order_id=?`)
                .run(tradeNo, now, order.id);
            db.prepare('UPDATE products SET status=? WHERE id=?').run('sold', order.product_id);
            db.save();

            res.json({ success: true, message: '支付成功（模拟）', data: { orderNo, tradeNo, paidAt: now } });

        } catch (err) {
            console.error('❌ 模拟支付失败:', err);
            res.status(500).json({ success: false, message: '支付失败' });
        }
    });

    // ========================================
    // GET /api/payment/orders - 获取我的订单
    // ========================================
    router.get('/orders', authMiddleware, (req, res) => {
        try {
            const db = req.db;
            const userId = req.userId;
            const { status, role, page = 1, limit = 20 } = req.query;

            let sql = `
                SELECT o.*, p.title as product_title, p.price as product_price, p.images as product_images,
                       buyer.nickname as buyer_name, buyer.avatar as buyer_avatar,
                       seller.nickname as seller_name, seller.avatar as seller_avatar
                FROM orders o JOIN products p ON o.product_id = p.id
                JOIN users buyer ON o.buyer_id = buyer.id
                JOIN users seller ON o.seller_id = seller.id WHERE
            `;
            
            const params = [];
            if (role === 'buy') { sql += ' o.buyer_id = ?'; params.push(userId); }
            else if (role === 'sell') { sql += ' o.seller_id = ?'; params.push(userId); }
            else { sql += ' (o.buyer_id = ? OR o.seller_id = ?)'; params.push(userId, userId); }

            if (status) { sql += ' AND o.status = ?'; params.push(status); }
            sql += ' ORDER BY o.created_at DESC LIMIT ? OFFSET ?';
            params.push(parseInt(limit), (parseInt(page) - 1) * parseInt(limit));

            const orders = db.prepare(sql).all(...params);
            const orderList = orders.map(o => {
                let productImage = '';
                try { const images = JSON.parse(o.product_images); productImage = images[0] || ''; } catch(e) {}
                return { ...o, productImage, isBuyer: o.buyer_id === userId };
            });

            res.json({ success: true, data: orderList });

        } catch (err) {
            console.error('❌ 获取订单列表失败:', err);
            res.status(500).json({ success: false, message: '获取订单列表失败' });
        }
    });

    // ========================================
    // GET /api/payment/orders/:id - 订单详情
    // ========================================
    router.get('/orders/:id', authMiddleware, (req, res) => {
        try {
            const db = req.db;
            const userId = req.userId;
            const order = db.prepare(`
                SELECT o.*, p.title as product_title, p.description as product_desc,
                       p.price as product_price, p.images as product_images, p.status as product_status,
                       buyer.id as buyer_id, buyer.nickname as buyer_name, buyer.avatar as buyer_avatar,
                       seller.id as seller_id, seller.nickname as seller_name, seller.avatar as seller_avatar
                FROM orders o JOIN products p ON o.product_id = p.id
                JOIN users buyer ON o.buyer_id = buyer.id
                JOIN users seller ON o.seller_id = seller.id
                WHERE o.id = ? AND (o.buyer_id = ? OR o.seller_id = ?)
            `).get(req.params.id, userId, userId);

            if (!order) return res.status(404).json({ success: false, message: '订单不存在' });

            let productImages = [];
            try { productImages = JSON.parse(order.product_images); } catch(e) {}

            const payment = db.prepare('SELECT * FROM payments WHERE order_id = ?').get(order.id);
            res.json({ success: true, data: { ...order, productImages, payment } });

        } catch (err) {
            res.status(500).json({ success: false, message: '获取订单详情失败' });
        }
    });

    // ========================================
    // PUT /api/payment/orders/:id/status - 更新订单状态
    // ========================================
    router.put('/orders/:id/status', authMiddleware, (req, res) => {
        try {
            const db = req.db;
            const { status } = req.body;
            const userId = req.userId;
            const orderId = req.params.id;

            const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
            if (!order) return res.status(404).json({ success: false, message: '订单不存在' });

            const transitions = {
                'paid': { allowed: ['shipped'], actor: 'seller' },
                'shipped': { allowed: ['completed'], actor: 'buyer' },
                'pending_payment': { allowed: ['cancelled'], actor: 'buyer' }
            };

            const transition = transitions[order.status];
            if (!transition || !transition.allowed.includes(status)) {
                return res.status(400).json({ success: false, message: '不允许的状态变更' });
            }
            if ((transition.actor === 'seller' && order.seller_id !== userId) ||
                (transition.actor === 'buyer' && order.buyer_id !== userId)) {
                return res.status(403).json({ success: false, message: '无权限操作' });
            }

            const now = new Date().toISOString();
            db.prepare(`UPDATE orders SET status=?, completed_at=COALESCE(?, completed_at), updated_at=? WHERE id=?`)
                .run(status, status === 'completed' ? now : null, now, orderId);
            db.save();

            res.json({ success: true, message: '状态更新成功' });

        } catch (err) {
            console.error('❌ 更新订单状态失败:', err);
            res.status(500).json({ success: false, message: '更新订单状态失败' });
        }
    });

    // ========================================
    // POST /api/payment/notify - 微信支付回调
    // ========================================
    router.post('/notify', (req, res) => {
        try {
            console.log('📩 支付回调通知:', JSON.stringify(req.body));
            res.json({ return_code: 'SUCCESS', return_msg: 'OK' });
        } catch (err) {
            res.json({ return_code: 'FAIL', return_msg: '处理失败' });
        }
    });

    // ========================================
    // GET /api/payment/config - 支付配置
    // ========================================
    router.get('/config', (req, res) => {
        res.json({ success: true, data: { sandbox: WECHAT_CONFIG.sandbox, appId: WECHAT_CONFIG.appId } });
    });

    return router;
};
