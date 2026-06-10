// ========================================
// 校园闲置交易平台 - 用户认证路由
// ========================================

const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

module.exports = function(authMiddleware) {
    const router = express.Router();

    // ========================================
    // POST /api/auth/register - 用户注册
    // ========================================
    router.post('/register', (req, res) => {
        try {
            const db = req.db;
            const { username, password, nickname, email, phone, studentId, campus, college, grade, avatar } = req.body;

            if (!username || !password) {
                return res.status(400).json({ success: false, message: '用户名和密码不能为空' });
            }
            if (username.length < 3 || username.length > 20) {
                return res.status(400).json({ success: false, message: '用户名长度应在3-20位之间' });
            }
            if (password.length < 6) {
                return res.status(400).json({ success: false, message: '密码长度不能少于6位' });
            }

            const existingUser = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
            if (existingUser) {
                return res.status(400).json({ success: false, message: '用户名已存在' });
            }

            if (email) {
                const existingEmail = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
                if (existingEmail) {
                    return res.status(400).json({ success: false, message: '邮箱已被注册' });
                }
            }

            const salt = bcrypt.genSaltSync(10);
            const hashedPassword = bcrypt.hashSync(password, salt);

            db.prepare(`
                INSERT INTO users (username, password, nickname, email, phone, student_id, campus, college, grade, avatar)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `).run(
                username, hashedPassword, nickname || username, email || null,
                phone || null, studentId || null, campus || null, college || null, grade || null,
                avatar || '/images/default-avatar.png'
            );

            const userId = db.getLastInsertRowid();

            db.prepare(`
                INSERT INTO notifications (user_id, type, title, content)
                VALUES (?, 'system', '欢迎加入校园闲置交易平台', '欢迎加入！在这里你可以安全便捷地交易闲置物品。')
            `).run(userId);
            
            db.save();

            res.json({ success: true, message: '注册成功', data: { userId } });

        } catch (err) {
            console.error('❌ 注册失败:', err);
            res.status(500).json({ success: false, message: '注册失败，请稍后重试' });
        }
    });

    // ========================================
    // POST /api/auth/login - 用户登录
    // ========================================
    router.post('/login', (req, res) => {
        try {
            const db = req.db;
            const { username, password } = req.body;

            if (!username || !password) {
                return res.status(400).json({ success: false, message: '请输入用户名和密码' });
            }

            const user = db.prepare('SELECT * FROM users WHERE username = ? OR email = ?').get(username, username);

            if (!user) {
                return res.status(401).json({ success: false, message: '用户名或密码错误' });
            }

            if (user.status !== 'active') {
                return res.status(403).json({ success: false, message: '账号已被禁用' });
            }

            if (!bcrypt.compareSync(password, user.password)) {
                return res.status(401).json({ success: false, message: '用户名或密码错误' });
            }

            req.session.userId = user.id;
            req.session.username = user.username;
            req.session.nickname = user.nickname;

            const token = jwt.sign(
                { userId: user.id, username: user.username, nickname: user.nickname },
                process.env.JWT_SECRET || 'campus_jwt_secret',
                { expiresIn: '7d' }
            );

            db.prepare('UPDATE users SET updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(user.id);
            db.save();

            res.json({
                success: true,
                message: '登录成功',
                data: {
                    token,
                    user: {
                        id: user.id, username: user.username, nickname: user.nickname,
                        email: user.email, phone: user.phone, avatar: user.avatar,
                        studentId: user.student_id, campus: user.campus,
                        college: user.college, grade: user.grade,
                        creditScore: user.credit_score, isAdmin: user.is_admin
                    }
                }
            });

        } catch (err) {
            console.error('❌ 登录失败:', err);
            res.status(500).json({ success: false, message: '登录失败，请稍后重试' });
        }
    });

    // ========================================
    // GET /api/auth/me - 获取当前用户信息
    // ========================================
    router.get('/me', authMiddleware, (req, res) => {
        try {
            const db = req.db;
            const user = db.prepare(`
                SELECT id, username, nickname, email, phone, avatar, student_id, campus, 
                       college, grade, credit_score, is_admin, created_at
                FROM users WHERE id = ?
            `).get(req.userId);

            if (!user) {
                return res.status(404).json({ success: false, message: '用户不存在' });
            }

            const productCount = db.prepare('SELECT COUNT(*) as count FROM products WHERE user_id = ? AND status = ?')
                .get(req.userId, 'active');
            const orderCount = db.prepare('SELECT COUNT(*) as count FROM orders WHERE buyer_id = ? OR seller_id = ?')
                .get(req.userId, req.userId);

            res.json({
                success: true,
                data: { ...user, productCount: productCount.count, orderCount: orderCount.count }
            });

        } catch (err) {
            res.status(500).json({ success: false, message: '获取用户信息失败' });
        }
    });

    // ========================================
    // PUT /api/auth/profile - 更新个人信息
    // ========================================
    router.put('/profile', authMiddleware, (req, res) => {
        try {
            const db = req.db;
            const { nickname, email, phone, avatar, studentId, campus, college, grade } = req.body;

            db.prepare(`
                UPDATE users SET 
                    nickname = COALESCE(?, nickname), email = COALESCE(?, email),
                    phone = COALESCE(?, phone), avatar = COALESCE(?, avatar),
                    student_id = COALESCE(?, student_id), campus = COALESCE(?, campus),
                    college = COALESCE(?, college), grade = COALESCE(?, grade),
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `).run(nickname, email, phone, avatar, studentId, campus, college, grade, req.userId);
            
            db.save();

            res.json({ success: true, message: '更新成功' });

        } catch (err) {
            res.status(500).json({ success: false, message: '更新失败' });
        }
    });

    // ========================================
    // PUT /api/auth/password - 修改密码
    // ========================================
    router.put('/password', authMiddleware, (req, res) => {
        try {
            const db = req.db;
            const { oldPassword, newPassword } = req.body;

            if (!oldPassword || !newPassword) {
                return res.status(400).json({ success: false, message: '请填写旧密码和新密码' });
            }
            if (newPassword.length < 6) {
                return res.status(400).json({ success: false, message: '新密码长度不能少于6位' });
            }

            const user = db.prepare('SELECT password FROM users WHERE id = ?').get(req.userId);
            if (!bcrypt.compareSync(oldPassword, user.password)) {
                return res.status(400).json({ success: false, message: '旧密码错误' });
            }

            const salt = bcrypt.genSaltSync(10);
            db.prepare('UPDATE users SET password = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
                .run(bcrypt.hashSync(newPassword, salt), req.userId);
            db.save();

            res.json({ success: true, message: '密码修改成功' });

        } catch (err) {
            res.status(500).json({ success: false, message: '修改密码失败' });
        }
    });

    // ========================================
    // POST /api/auth/logout - 退出登录
    // ========================================
    router.post('/logout', (req, res) => {
        req.session.destroy();
        res.json({ success: true, message: '已退出登录' });
    });

    // ========================================
    // GET /api/auth/users/:id - 获取用户公开信息
    // ========================================
    router.get('/users/:id', (req, res) => {
        try {
            const db = req.db;
            const user = db.prepare(`
                SELECT id, username, nickname, avatar, student_id, campus, college, grade, 
                       credit_score, created_at
                FROM users WHERE id = ?
            `).get(req.params.id);

            if (!user) {
                return res.status(404).json({ success: false, message: '用户不存在' });
            }

            const activeProducts = db.prepare('SELECT COUNT(*) as count FROM products WHERE user_id = ? AND status = ?')
                .get(req.params.id, 'active');

            res.json({ success: true, data: { ...user, activeProducts: activeProducts.count } });

        } catch (err) {
            res.status(500).json({ success: false, message: '获取用户信息失败' });
        }
    });

    return router;
};
