// ========================================
// 校园闲置交易平台 - 商品路由
// ========================================

const express = require('express');
const jwt = require('jsonwebtoken');

module.exports = function(authMiddleware) {
    const router = express.Router();

    const optionalAuth = (req, res, next) => {
        if (req.session && req.session.userId) {
            req.userId = req.session.userId;
        } else {
            const token = req.headers.authorization;
            if (token && token.startsWith('Bearer ')) {
                try {
                    const decoded = jwt.verify(token.replace('Bearer ', ''), process.env.JWT_SECRET || 'campus_jwt_secret');
                    req.userId = decoded.userId;
                } catch (err) { req.userId = null; }
            } else { req.userId = null; }
        }
        next();
    };

    // ========================================
    // GET /api/products - 获取商品列表
    // ========================================
    router.get('/', optionalAuth, (req, res) => {
        try {
            const db = req.db;
            const { category, search, minPrice, maxPrice, sort = 'newest', page = 1, limit = 20 } = req.query;

            let sql = `
                SELECT p.*, u.nickname as seller_name, u.avatar as seller_avatar,
                       u.campus as seller_campus, c.name as category_name, c.icon as category_icon
                FROM products p
                JOIN users u ON p.user_id = u.id
                LEFT JOIN categories c ON p.category_id = c.id
                WHERE p.status = 'active'
            `;
            const params = [];

            if (category) { sql += ' AND p.category_id = ?'; params.push(category); }
            if (search) { sql += ' AND (p.title LIKE ? OR p.description LIKE ?)'; params.push(`%${search}%`, `%${search}%`); }
            if (minPrice) { sql += ' AND p.price >= ?'; params.push(minPrice); }
            if (maxPrice) { sql += ' AND p.price <= ?'; params.push(maxPrice); }

            switch (sort) {
                case 'price_asc': sql += ' ORDER BY p.price ASC'; break;
                case 'price_desc': sql += ' ORDER BY p.price DESC'; break;
                default: sql += ' ORDER BY p.created_at DESC';
            }

            const offset = (parseInt(page) - 1) * parseInt(limit);
            sql += ' LIMIT ? OFFSET ?';
            params.push(parseInt(limit), offset);

            const products = db.prepare(sql).all(...params);

            let countSql = 'SELECT COUNT(*) as total FROM products p WHERE p.status = \'active\'';
            const countParams = [];
            if (category) { countSql += ' AND p.category_id = ?'; countParams.push(category); }
            if (search) { countSql += ' AND (p.title LIKE ? OR p.description LIKE ?)'; countParams.push(`%${search}%`, `%${search}%`); }
            if (minPrice) { countSql += ' AND p.price >= ?'; countParams.push(minPrice); }
            if (maxPrice) { countSql += ' AND p.price <= ?'; countParams.push(maxPrice); }

            const { total } = db.prepare(countSql).get(...countParams);

            const productList = products.map(p => {
                let images = [];
                try { images = JSON.parse(p.images); } catch(e) { images = []; }
                let isFavorited = false;
                if (req.userId) {
                    const fav = db.prepare('SELECT id FROM favorites WHERE user_id = ? AND product_id = ?')
                        .get(req.userId, p.id);
                    isFavorited = !!fav;
                }
                return { ...p, images, isFavorited };
            });

            res.json({
                success: true,
                data: {
                    products: productList,
                    pagination: {
                        page: parseInt(page), limit: parseInt(limit),
                        total, totalPages: Math.ceil(total / parseInt(limit))
                    }
                }
            });

        } catch (err) {
            console.error('❌ 获取商品列表失败:', err);
            res.status(500).json({ success: false, message: '获取商品列表失败' });
        }
    });

    // ========================================
    // GET /api/products/hot - 热门商品
    // ========================================
    router.get('/hot', (req, res) => {
        try {
            const db = req.db;
            const products = db.prepare(`
                SELECT p.*, u.nickname as seller_name, u.avatar as seller_avatar, c.name as category_name
                FROM products p JOIN users u ON p.user_id = u.id
                LEFT JOIN categories c ON p.category_id = c.id
                WHERE p.status = 'active'
                ORDER BY p.view_count DESC, p.favorite_count DESC LIMIT 8
            `).all();

            res.json({ success: true, data: products.map(p => {
                let images = []; try { images = JSON.parse(p.images); } catch(e) {}
                return { ...p, images };
            })});
        } catch (err) {
            res.status(500).json({ success: false, message: '获取热门商品失败' });
        }
    });

    // ========================================
    // GET /api/products/recommended - 推荐商品
    // ========================================
    router.get('/recommended', (req, res) => {
        try {
            const db = req.db;
            const products = db.prepare(`
                SELECT p.*, u.nickname as seller_name, u.avatar as seller_avatar, c.name as category_name
                FROM products p JOIN users u ON p.user_id = u.id
                LEFT JOIN categories c ON p.category_id = c.id
                WHERE p.status = 'active'
                ORDER BY p.created_at DESC LIMIT 8
            `).all();

            res.json({ success: true, data: products.map(p => {
                let images = []; try { images = JSON.parse(p.images); } catch(e) {}
                return { ...p, images };
            })});
        } catch (err) {
            res.status(500).json({ success: false, message: '获取推荐商品失败' });
        }
    });

    // ========================================
    // GET /api/products/categories - 获取商品分类
    // ========================================
    router.get('/categories', (req, res) => {
        try {
            const db = req.db;
            const categories = db.prepare(`
                SELECT c.*, COUNT(p.id) as product_count
                FROM categories c LEFT JOIN products p ON p.category_id = c.id AND p.status = 'active'
                GROUP BY c.id ORDER BY c.sort_order ASC
            `).all();
            res.json({ success: true, data: categories });
        } catch (err) {
            res.status(500).json({ success: false, message: '获取分类失败' });
        }
    });

    // ========================================
    // GET /api/products/my - 获取我的商品
    // ========================================
    router.get('/my', authMiddleware, (req, res) => {
        try {
            const db = req.db;
            const { status, page = 1, limit = 20 } = req.query;
            let sql = `SELECT p.*, c.name as category_name FROM products p
                       LEFT JOIN categories c ON p.category_id = c.id WHERE p.user_id = ?`;
            const params = [req.userId];
            if (status) { sql += ' AND p.status = ?'; params.push(status); }
            sql += ' ORDER BY p.created_at DESC LIMIT ? OFFSET ?';
            params.push(parseInt(limit), (parseInt(page) - 1) * parseInt(limit));

            const products = db.prepare(sql).all(...params);
            res.json({ success: true, data: products.map(p => {
                let images = []; try { images = JSON.parse(p.images); } catch(e) {}
                return { ...p, images };
            })});
        } catch (err) {
            res.status(500).json({ success: false, message: '获取我的商品失败' });
        }
    });

    // ========================================
    // GET /api/products/:id - 获取商品详情
    // ========================================
    router.get('/:id', optionalAuth, (req, res) => {
        try {
            const db = req.db;
            const product = db.prepare(`
                SELECT p.*, u.nickname as seller_name, u.avatar as seller_avatar,
                       u.student_id as seller_student_id, u.campus as seller_campus,
                       u.college as seller_college, u.credit_score as seller_credit,
                       c.name as category_name, c.icon as category_icon
                FROM products p JOIN users u ON p.user_id = u.id
                LEFT JOIN categories c ON p.category_id = c.id
                WHERE p.id = ?
            `).get(req.params.id);

            if (!product) {
                return res.status(404).json({ success: false, message: '商品不存在' });
            }

            db.prepare('UPDATE products SET view_count = view_count + 1 WHERE id = ?').run(req.params.id);
            db.save();

            let images = []; try { images = JSON.parse(product.images); } catch(e) {}

            let isFavorited = false;
            if (req.userId) {
                const fav = db.prepare('SELECT id FROM favorites WHERE user_id = ? AND product_id = ?')
                    .get(req.userId, req.params.id);
                isFavorited = !!fav;
            }

            const similarProducts = db.prepare(`
                SELECT p.*, u.nickname as seller_name
                FROM products p JOIN users u ON p.user_id = u.id
                WHERE p.category_id = ? AND p.id != ? AND p.status = 'active'
                ORDER BY p.created_at DESC LIMIT 6
            `).all(product.category_id, req.params.id);

            res.json({
                success: true,
                data: { ...product, images, isFavorited, similarProducts: similarProducts.map(s => {
                    let simg = []; try { simg = JSON.parse(s.images); } catch(e) {}
                    return { ...s, images: simg };
                })}
            });

        } catch (err) {
            console.error('❌ 获取商品详情失败:', err);
            res.status(500).json({ success: false, message: '获取商品详情失败' });
        }
    });

    // ========================================
    // POST /api/products - 发布商品
    // ========================================
    router.post('/', authMiddleware, (req, res) => {
        try {
            const db = req.db;
            const { title, description, price, originalPrice, categoryId, images,
                    isNew, contactPhone, contactQq, contactWechat, location } = req.body;

            if (!title || !price) {
                return res.status(400).json({ success: false, message: '标题和价格不能为空' });
            }
            if (title.length > 100) {
                return res.status(400).json({ success: false, message: '标题不能超过100个字符' });
            }
            if (price < 0 || price > 99999) {
                return res.status(400).json({ success: false, message: '价格范围不合法' });
            }

            db.prepare(`
                INSERT INTO products (user_id, title, description, price, original_price, category_id,
                    images, is_new, contact_phone, contact_qq, contact_wechat, location)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `).run(req.userId, title, description || '', price, originalPrice || null,
                categoryId || null, JSON.stringify(images || []), isNew ? 1 : 0,
                contactPhone || null, contactQq || null, contactWechat || null, location || null);

            const productId = db.getLastInsertRowid();
            db.save();

            res.json({ success: true, message: '发布成功', data: { id: productId } });

        } catch (err) {
            console.error('❌ 发布商品失败:', err);
            res.status(500).json({ success: false, message: '发布商品失败' });
        }
    });

    // ========================================
    // PUT /api/products/:id - 更新商品
    // ========================================
    router.put('/:id', authMiddleware, (req, res) => {
        try {
            const db = req.db;
            const product = db.prepare('SELECT * FROM products WHERE id = ? AND user_id = ?')
                .get(req.params.id, req.userId);
            if (!product) {
                return res.status(404).json({ success: false, message: '商品不存在或无权限修改' });
            }

            const { title, description, price, originalPrice, categoryId, images,
                    isNew, contactPhone, contactQq, contactWechat, location, status } = req.body;

            db.prepare(`
                UPDATE products SET title=COALESCE(?,title), description=COALESCE(?,description),
                    price=COALESCE(?,price), original_price=COALESCE(?,original_price),
                    category_id=COALESCE(?,category_id), images=COALESCE(?,images),
                    is_new=COALESCE(?,is_new), contact_phone=COALESCE(?,contact_phone),
                    contact_qq=COALESCE(?,contact_qq), contact_wechat=COALESCE(?,contact_wechat),
                    location=COALESCE(?,location), status=COALESCE(?,status), updated_at=CURRENT_TIMESTAMP
                WHERE id=?
            `).run(title, description, price, originalPrice, categoryId,
                images ? JSON.stringify(images) : null,
                isNew !== undefined ? (isNew ? 1 : 0) : null,
                contactPhone, contactQq, contactWechat, location, status, req.params.id);

            db.save();
            res.json({ success: true, message: '更新成功' });

        } catch (err) {
            res.status(500).json({ success: false, message: '更新商品失败' });
        }
    });

    // ========================================
    // DELETE /api/products/:id - 删除商品
    // ========================================
    router.delete('/:id', authMiddleware, (req, res) => {
        try {
            const db = req.db;
            const product = db.prepare('SELECT * FROM products WHERE id = ? AND user_id = ?')
                .get(req.params.id, req.userId);
            if (!product) {
                return res.status(404).json({ success: false, message: '商品不存在或无权限删除' });
            }
            db.prepare('UPDATE products SET status = ? WHERE id = ?').run('deleted', req.params.id);
            db.save();
            res.json({ success: true, message: '删除成功' });
        } catch (err) {
            res.status(500).json({ success: false, message: '删除商品失败' });
        }
    });

    // ========================================
    // POST /api/products/:id/favorite - 收藏/取消收藏
    // ========================================
    router.post('/:id/favorite', authMiddleware, (req, res) => {
        try {
            const db = req.db;
            const productId = req.params.id;
            const existing = db.prepare('SELECT id FROM favorites WHERE user_id = ? AND product_id = ?')
                .get(req.userId, productId);

            if (existing) {
                db.prepare('DELETE FROM favorites WHERE user_id = ? AND product_id = ?').run(req.userId, productId);
                db.prepare('UPDATE products SET favorite_count = MAX(0, favorite_count - 1) WHERE id = ?').run(productId);
                db.save();
                res.json({ success: true, favorited: false, message: '已取消收藏' });
            } else {
                db.prepare('INSERT INTO favorites (user_id, product_id) VALUES (?, ?)').run(req.userId, productId);
                db.prepare('UPDATE products SET favorite_count = favorite_count + 1 WHERE id = ?').run(productId);
                db.save();
                res.json({ success: true, favorited: true, message: '已收藏' });
            }
        } catch (err) {
            res.status(500).json({ success: false, message: '操作失败' });
        }
    });

    // ========================================
    // GET /api/products/favorites/list - 我的收藏列表
    // ========================================
    router.get('/favorites/list', authMiddleware, (req, res) => {
        try {
            const db = req.db;
            const products = db.prepare(`
                SELECT p.*, u.nickname as seller_name, u.avatar as seller_avatar, f.created_at as favorited_at
                FROM favorites f JOIN products p ON f.product_id = p.id
                JOIN users u ON p.user_id = u.id
                WHERE f.user_id = ? ORDER BY f.created_at DESC
            `).all(req.userId);

            res.json({ success: true, data: products.map(p => {
                let images = []; try { images = JSON.parse(p.images); } catch(e) {}
                return { ...p, images, isFavorited: true };
            })});
        } catch (err) {
            res.status(500).json({ success: false, message: '获取收藏列表失败' });
        }
    });

    return router;
};
