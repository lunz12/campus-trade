// ========================================
// 校园闲置交易平台 - 数据库模型 (sql.js)
// ========================================

const initSqlJs = require('sql.js');
const path = require('path');
const fs = require('fs');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const DB_PATH = process.env.DB_PATH || path.join(PROJECT_ROOT, 'data', 'campus_trade.db');
const dbDir = path.dirname(DB_PATH);
if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
}

let db = null;
let SQL = null;

function wrapAsync(fn) {
    return function(...args) {
        try {
            const stmt = fn(...args);
            return stmt;
        } catch (e) {
            console.error('Database error:', e);
            throw e;
        }
    };
}

// 同步风格的数据库封装
class DatabaseWrapper {
    constructor(sqlDb) {
        this.db = sqlDb;
    }

    exec(sql) {
        wrapAsync(() => this.db.exec(sql))();
    }

    prepare(sql) {
        try {
            const stmt = this.db.prepare(sql);
            return new StatementWrapper(stmt);
        } catch (e) {
            console.error('Prepare error:', sql, e.message);
            throw e;
        }
    }

    close() {
        this.db.close();
    }

    save() {
        const data = this.db.export();
        const buffer = Buffer.from(data);
        fs.writeFileSync(DB_PATH, buffer);
    }

    getLastInsertRowid() {
        const result = this.db.exec("SELECT last_insert_rowid() as id");
        return result && result[0] && result[0].values ? result[0].values[0][0] : 0;
    }
}

class StatementWrapper {
    constructor(stmt) {
        this.stmt = stmt;
    }

    // Helper: convert undefined params to null (sql.js cannot bind undefined)
    _sanitize(params) {
        return params.map(p => p === undefined ? null : p);
    }

    run(...params) {
        try {
            this.stmt.reset();
            this.stmt.bind(this._sanitize(params));
            this.stmt.step();
        } catch (e) {
            console.error('Statement run error:', e.message, params);
            throw e;
        }
    }

    get(...params) {
        try {
            this.stmt.reset();
            this.stmt.bind(this._sanitize(params));
            if (this.stmt.step()) {
                const columns = this.stmt.getColumnNames();
                const values = this.stmt.get();
                const obj = {};
                columns.forEach((col, i) => { obj[col] = values[i]; });
                return obj;
            }
            return undefined;
        } catch (e) {
            console.error('Statement get error:', e.message);
            return undefined;
        }
    }

    all(...params) {
        try {
            this.stmt.reset();
            this.stmt.bind(this._sanitize(params));
            const results = [];
            const columns = this.stmt.getColumnNames();
            while (this.stmt.step()) {
                const values = this.stmt.get();
                const obj = {};
                columns.forEach((col, i) => { obj[col] = values[i]; });
                results.push(obj);
            }
            return results;
        } catch (e) {
            console.error('Statement all error:', e.message);
            return [];
        }
    }
}

// 重新导出函数
function getLastInsertRowid() {
    const result = db.db.exec("SELECT last_insert_rowid() as id");
    return result && result[0] && result[0].values ? result[0].values[0][0] : 0;
}

// ========================================
// 初始化数据库表
// ========================================

function initializeDatabase() {
    db.exec(`
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT UNIQUE NOT NULL,
            password TEXT NOT NULL,
            nickname TEXT,
            email TEXT,
            phone TEXT,
            avatar TEXT DEFAULT '/images/default-avatar.png',
            student_id TEXT,
            campus TEXT,
            college TEXT,
            grade TEXT,
            credit_score INTEGER DEFAULT 100,
            is_admin INTEGER DEFAULT 0,
            status TEXT DEFAULT 'active',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
    `);

    db.exec(`
        CREATE TABLE IF NOT EXISTS categories (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            icon TEXT,
            sort_order INTEGER DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
    `);

    db.exec(`
        CREATE TABLE IF NOT EXISTS products (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            title TEXT NOT NULL,
            description TEXT,
            price REAL NOT NULL,
            original_price REAL,
            category_id INTEGER,
            images TEXT DEFAULT '[]',
            status TEXT DEFAULT 'active',
            is_new INTEGER DEFAULT 0,
            contact_phone TEXT,
            contact_qq TEXT,
            contact_wechat TEXT,
            location TEXT,
            view_count INTEGER DEFAULT 0,
            favorite_count INTEGER DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id),
            FOREIGN KEY (category_id) REFERENCES categories(id)
        )
    `);

    db.exec(`
        CREATE TABLE IF NOT EXISTS favorites (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            product_id INTEGER NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id),
            FOREIGN KEY (product_id) REFERENCES products(id),
            UNIQUE(user_id, product_id)
        )
    `);

    db.exec(`
        CREATE TABLE IF NOT EXISTS chat_sessions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            product_id INTEGER,
            buyer_id INTEGER NOT NULL,
            seller_id INTEGER NOT NULL,
            last_message TEXT,
            last_message_time DATETIME,
            unread_count_buyer INTEGER DEFAULT 0,
            unread_count_seller INTEGER DEFAULT 0,
            status TEXT DEFAULT 'active',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (product_id) REFERENCES products(id),
            FOREIGN KEY (buyer_id) REFERENCES users(id),
            FOREIGN KEY (seller_id) REFERENCES users(id)
        )
    `);

    db.exec(`
        CREATE TABLE IF NOT EXISTS chat_messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            session_id INTEGER NOT NULL,
            sender_id INTEGER NOT NULL,
            receiver_id INTEGER NOT NULL,
            content TEXT,
            message_type TEXT DEFAULT 'text',
            file_url TEXT,
            is_read INTEGER DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (session_id) REFERENCES chat_sessions(id),
            FOREIGN KEY (sender_id) REFERENCES users(id),
            FOREIGN KEY (receiver_id) REFERENCES users(id)
        )
    `);

    db.exec(`
        CREATE TABLE IF NOT EXISTS orders (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            order_no TEXT UNIQUE NOT NULL,
            product_id INTEGER NOT NULL,
            buyer_id INTEGER NOT NULL,
            seller_id INTEGER NOT NULL,
            total_amount REAL NOT NULL,
            status TEXT DEFAULT 'pending_payment',
            payment_method TEXT,
            payment_no TEXT,
            paid_at DATETIME,
            shipping_address TEXT,
            receiver_name TEXT,
            receiver_phone TEXT,
            remark TEXT,
            completed_at DATETIME,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (product_id) REFERENCES products(id),
            FOREIGN KEY (buyer_id) REFERENCES users(id),
            FOREIGN KEY (seller_id) REFERENCES users(id)
        )
    `);

    db.exec(`
        CREATE TABLE IF NOT EXISTS payments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            order_id INTEGER NOT NULL,
            payment_no TEXT UNIQUE NOT NULL,
            amount REAL NOT NULL,
            payment_method TEXT NOT NULL,
            status TEXT DEFAULT 'pending',
            trade_no TEXT,
            prepay_id TEXT,
            callback_data TEXT,
            paid_at DATETIME,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (order_id) REFERENCES orders(id)
        )
    `);

    db.exec(`
        CREATE TABLE IF NOT EXISTS reviews (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            order_id INTEGER NOT NULL,
            from_user_id INTEGER NOT NULL,
            to_user_id INTEGER NOT NULL,
            rating INTEGER NOT NULL CHECK(rating >= 1 AND rating <= 5),
            content TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (order_id) REFERENCES orders(id),
            FOREIGN KEY (from_user_id) REFERENCES users(id),
            FOREIGN KEY (to_user_id) REFERENCES users(id)
        )
    `);

    db.exec(`
        CREATE TABLE IF NOT EXISTS notifications (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            type TEXT NOT NULL,
            title TEXT,
            content TEXT,
            related_type TEXT,
            related_id INTEGER,
            is_read INTEGER DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id)
        )
    `);

    // 初始化分类数据
    const categoryCount = db.prepare('SELECT COUNT(*) as count FROM categories').get();
    if (!categoryCount || categoryCount.count === 0) {
        const insertCategory = db.prepare('INSERT INTO categories (name, icon, sort_order) VALUES (?, ?, ?)');
        const categories = [
            ['教材教辅', '📚', 1],
            ['电子产品', '📱', 2],
            ['生活用品', '🛋', 3],
            ['服饰鞋包', '👔', 4],
            ['体育用品', '⚽', 5],
            ['美妆护肤', '💄', 6],
            ['校园服务', '🔧', 7],
            ['其他', '📦', 8]
        ];
        for (const item of categories) {
            insertCategory.run(...item);
        }
    }

    // 创建索引
    const createIndexIfNotExists = (indexName, sql) => {
        try {
            db.exec(sql);
        } catch (e) {
            // 索引可能已存在
        }
    };

    createIndexIfNotExists('idx_products_user_id', 'CREATE INDEX IF NOT EXISTS idx_products_user_id ON products(user_id)');
    createIndexIfNotExists('idx_products_category', 'CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id)');
    createIndexIfNotExists('idx_products_status', 'CREATE INDEX IF NOT EXISTS idx_products_status ON products(status)');
    createIndexIfNotExists('idx_products_created', 'CREATE INDEX IF NOT EXISTS idx_products_created ON products(created_at)');
    createIndexIfNotExists('idx_chat_sessions_buyer', 'CREATE INDEX IF NOT EXISTS idx_chat_sessions_buyer ON chat_sessions(buyer_id)');
    createIndexIfNotExists('idx_chat_sessions_seller', 'CREATE INDEX IF NOT EXISTS idx_chat_sessions_seller ON chat_sessions(seller_id)');
    createIndexIfNotExists('idx_notifications_user', 'CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id)');

    db.save();
    console.log('✅ 数据库初始化完成');
}

// 初始化数据库
async function loadDatabase() {
    try {
        SQL = await initSqlJs();
        
        let dbBuffer = null;
        if (fs.existsSync(DB_PATH)) {
            dbBuffer = fs.readFileSync(DB_PATH);
        }
        
        const sqlDb = dbBuffer 
            ? new SQL.Database(dbBuffer) 
            : new SQL.Database();
        
        db = new DatabaseWrapper(sqlDb);
        initializeDatabase();
        
        return db;
    } catch (err) {
        console.error('❌ 数据库加载失败:', err);
        process.exit(1);
    }
}

// 自动保存数据库（每30秒）
let saveTimer = null;
function startAutoSave() {
    if (saveTimer) clearInterval(saveTimer);
    saveTimer = setInterval(() => {
        try {
            if (db && db.db) {
                db.save();
            }
        } catch (e) {
            console.error('Auto-save error:', e);
        }
    }, 30000);
}

// 加载并导出
const databasePromise = loadDatabase().then(() => {
    startAutoSave();
    return db;
});

// 导出数据库实例（同步获取，但需要等待初始化完成）
module.exports = databasePromise;
// 也导出一个方法让server.js可以等待初始化完成
module.exports.getDb = () => databasePromise;
