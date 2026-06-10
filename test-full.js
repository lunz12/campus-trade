// =====================================================
// 校园闲置交易平台 - 全功能测试脚本 (v3)
// =====================================================

const http = require('http');
const fs = require('fs');
const pathMod = require('path');

const BASE_URL = 'http://localhost:3000';
const ts = String(Date.now()).slice(-8);
const PASSWORD = 'test123456';

// Two test users
const SELLER = { username: 'seller_' + ts, password: PASSWORD, nickname: '卖家小美' };
const BUYER = { username: 'buyer_' + ts, password: PASSWORD, nickname: '买家小明' };

let sellerId = null;
let buyerId = null;
let sellerToken = null;
let buyerToken = null;
let avatarUrl = null;
let productId = null;
let categoryId = null;
let sessionId = null;
let orderNo = null;
let orderId = null;

let passed = 0;
let failed = 0;
let testIndex = 1;

function log(msg) { console.log(`[${new Date().toISOString()}] ${msg}`); }

function pass(name, detail = '') { passed++; console.log(`  ✅ Test #${testIndex++}: ${name} ${detail}`); }

function fail(name, err) {
    failed++;
    const msg = err && err.message ? err.message : (err ? String(err) : '');
    console.log(`  ❌ Test #${testIndex++}: ${name} — FAILED: ${msg}`);
}

function parseJSON(body) { try { return JSON.parse(body); } catch(e) { return null; } }

function apiRequest(method, apiPath, body = null, authToken = null) {
    return new Promise((resolve, reject) => {
        const url = new URL(apiPath, BASE_URL);
        const options = { method, hostname: url.hostname, port: url.port, path: url.pathname + url.search, headers: {} };
        if (body !== null) options.headers['Content-Type'] = 'application/json';
        if (authToken) options.headers['Authorization'] = 'Bearer ' + authToken;
        const req = http.request(options, (res) => {
            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', () => resolve({ status: res.statusCode, body: data }));
        });
        req.on('error', reject);
        if (body !== null) req.write(JSON.stringify(body));
        req.end();
    });
}

function uploadFile(apiPath, filePath, authToken = null) {
    return new Promise((resolve, reject) => {
        const boundary = '----Boundary' + Math.random().toString(36).substring(2);
        const url = new URL(apiPath, BASE_URL);
        const fileContent = fs.readFileSync(filePath);
        const fileName = filePath.split('\\').pop().split('/').pop();
        const header = '--' + boundary + '\r\nContent-Disposition: form-data; name="file"; filename="' + fileName + '"\r\nContent-Type: image/png\r\n\r\n';
        const footer = '\r\n--' + boundary + '--\r\n';
        const bodyBuffer = Buffer.concat([Buffer.from(header, 'utf8'), fileContent, Buffer.from(footer, 'utf8')]);
        const options = {
            method: 'POST', hostname: url.hostname, port: url.port, path: url.pathname,
            headers: { 'Content-Type': 'multipart/form-data; boundary=' + boundary, 'Content-Length': bodyBuffer.length }
        };
        if (authToken) options.headers['Authorization'] = 'Bearer ' + authToken;
        const req = http.request(options, (res) => {
            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', () => resolve({ status: res.statusCode, body: data }));
        });
        req.on('error', reject);
        req.write(bodyBuffer);
        req.end();
    });
}

async function registerUser(username, nickname) {
    const resp = await apiRequest('POST', '/api/auth/register', {
        username, password: PASSWORD, nickname,
        email: username + '@campus.edu.cn', phone: '1380000' + ts,
        campus: '大学城校区', college: '计算机学院',
        avatar: avatarUrl // share same avatar
    });
    const d = parseJSON(resp.body);
    if (resp.status === 200 && d && d.success) return d.data.userId;
    throw new Error(d ? d.message : 'HTTP ' + resp.status);
}

async function loginUser(username) {
    const resp = await apiRequest('POST', '/api/auth/login', { username, password: PASSWORD });
    const d = parseJSON(resp.body);
    if (resp.status === 200 && d && d.success) return { token: d.data.token, user: d.data.user };
    throw new Error(d ? d.message : 'HTTP ' + resp.status);
}

// =====================================================
// Main
// =====================================================
async function runTests() {
    console.log('\n' + '='.repeat(60));
    console.log('  校园闲置交易平台 - 全功能测试');
    console.log('  ' + new Date().toLocaleString('zh-CN'));
    console.log('='.repeat(60) + '\n');

    log('卖家: ' + SELLER.username + ' | 买家: ' + BUYER.username);

    // Create test avatar
    log('\n📁 创建测试头像...');
    const avatarFile = pathMod.join(__dirname, 'uploads', 'test_avatar_' + ts + '.png');
    const minimalPNG = Buffer.from([
        0x89,0x50,0x4E,0x47,0x0D,0x0A,0x1A,0x0A,0x00,0x00,0x00,0x0D,0x49,0x48,0x44,0x52,
        0x00,0x00,0x00,0x01,0x00,0x00,0x00,0x01,0x08,0x02,0x00,0x00,0x00,0x90,0x77,0x53,
        0xDE,0x00,0x00,0x00,0x0C,0x49,0x44,0x41,0x54,0x08,0xD7,0x63,0x60,0x60,0x00,0x00,
        0x00,0x04,0x00,0x01,0x27,0x35,0x27,0xBA,0x00,0x00,0x00,0x00,0x49,0x45,0x4E,0x44,0xAE,0x42,0x60,0x82
    ]);
    fs.writeFileSync(avatarFile, minimalPNG);
    log('  ✓ 头像文件已创建 (' + avatarFile + ')');

    try {
        // ============ 1. Upload avatar (public) ============
        log('\n📤 Test 1: 上传头像 (公开接口)');
        const upResp = await uploadFile('/api/upload/public', avatarFile);
        const upData = parseJSON(upResp.body);
        if (upResp.status === 200 && upData && upData.success) {
            avatarUrl = upData.data.url;
            pass('上传头像成功', 'avatar=' + avatarUrl);
        } else {
            fail('上传头像', upData ? upData.message : 'HTTP ' + upResp.status);
        }

        // ============ 2. Register seller (with avatar) ============
        log('\n📝 Test 2: 注册卖家 (含avatar=' + avatarUrl + ')');
        try {
            sellerId = await registerUser(SELLER.username, SELLER.nickname);
            pass('注册卖家成功', 'userId=' + sellerId);
        } catch (e) { fail('注册卖家', e); }

        // ============ 3. Register buyer ============
        log('\n📝 Test 3: 注册买家');
        try {
            buyerId = await registerUser(BUYER.username, BUYER.nickname);
            pass('注册买家成功', 'userId=' + buyerId);
        } catch (e) { fail('注册买家', e); }

        // ============ 4. Login as seller (check avatar) ============
        log('\n🔐 Test 4: 卖家登录 (检查avatar)');
        try {
            const result = await loginUser(SELLER.username);
            sellerToken = result.token;
            const user = result.user;
            pass('卖家登录成功', 'token获取成功');
            if (user && user.avatar) pass('登录返回avatar字段', 'avatar=' + user.avatar);
            else fail('登录返回avatar字段', '缺失');
            if (user && user.nickname === SELLER.nickname) pass('nickname正确', user.nickname);
            else fail('nickname', '期望=' + SELLER.nickname + ', 实际=' + (user ? user.nickname : '无'));
        } catch (e) { fail('卖家登录', e); }

        // ============ 5. GET /api/auth/me ============
        log('\n👤 Test 5: 获取用户信息 GET /api/auth/me');
        try {
            const resp = await apiRequest('GET', '/api/auth/me', null, sellerToken);
            const d = parseJSON(resp.body);
            if (resp.status === 200 && d && d.success) {
                pass('获取用户信息成功', 'username=' + d.data.username);
                if (d.data.avatar) pass('me返回avatar', d.data.avatar);
                else fail('me返回avatar', '为空');
            } else { fail('获取用户信息', d ? d.message : 'HTTP ' + resp.status); }
        } catch (e) { fail('获取用户信息', e); }

        // ============ 6. Update profile (with new avatar) ============
        log('\n✏️ Test 6: PUT更新个人信息');
        try {
            const upResp2 = await uploadFile('/api/upload', avatarFile, sellerToken);
            const upData2 = parseJSON(upResp2.body);
            let newAvatarUrl = null;
            if (upResp2.status === 200 && upData2 && upData2.success) {
                newAvatarUrl = upData2.data.url;
                pass('上传新头像(带auth)', 'newAvatar=' + newAvatarUrl);
            }
            const resp = await apiRequest('PUT', '/api/auth/profile', {
                nickname: SELLER.nickname + '_upd',
                campus: '新校区', college: '更新学院', avatar: newAvatarUrl
            }, sellerToken);
            const d = parseJSON(resp.body);
            if (resp.status === 200 && d && d.success) pass('更新个人信息成功');
            else fail('更新个人信息', d ? d.message : 'HTTP ' + resp.status);
        } catch (e) { fail('更新个人信息', e); }

        // ============ 7. Get categories ============
        log('\n📂 Test 7: 获取商品分类');
        try {
            const resp = await apiRequest('GET', '/api/products/categories');
            const d = parseJSON(resp.body);
            if (resp.status === 200 && d && d.success) {
                categoryId = d.data[0].id;
                pass('获取分类成功', categoryId ? 'catId=' + categoryId : 'ok');
            } else { fail('获取分类', d ? d.message : 'HTTP ' + resp.status); }
        } catch (e) { fail('获取分类', e); }

        // ============ 8. Publish product (as seller) ============
        log('\n📦 Test 8: 发布商品');
        try {
            const resp = await apiRequest('POST', '/api/products', {
                title: '测试商品_' + ts, description: '自动化测试发布',
                price: 99.99, originalPrice: 199.99,
                categoryId: categoryId || null,
                images: avatarUrl ? [avatarUrl] : [], isNew: true,
                contactPhone: '13800138000', location: '测试校区'
            }, sellerToken);
            const d = parseJSON(resp.body);
            if (resp.status === 200 && d && d.success) {
                productId = d.data.id;
                pass('发布商品成功', 'productId=' + productId);
            } else { fail('发布商品', d ? d.message : 'HTTP ' + resp.status); }
        } catch (e) { fail('发布商品', e); }

        // ============ 9. Get product list ============
        log('\n🔍 Test 9: 获取商品列表');
        try {
            const resp = await apiRequest('GET', '/api/products?limit=10');
            const d = parseJSON(resp.body);
            if (resp.status === 200 && d && d.success) {
                pass('获取商品列表成功', '共' + d.data.pagination.total + '个商品');
                if (d.data.products.length > 0) pass('商品列表非空');
            } else { fail('获取商品列表', d ? d.message : 'HTTP ' + resp.status); }

            // Also get product detail
            const resp2 = await apiRequest('GET', '/api/products/' + productId);
            const d2 = parseJSON(resp2.body);
            if (resp2.status === 200 && d2 && d2.success) pass('获取商品详情成功', d2.data.title);
            else fail('获取商品详情', d2 ? d2.message : 'HTTP ' + resp2.status);
        } catch (e) { fail('获取商品列表/详情', e); }

        // ============ 10. Login as buyer (for chat & order) ============
        log('\n🔐 Test 10: 买家登录');
        try {
            const result = await loginUser(BUYER.username);
            buyerToken = result.token;
            pass('买家登录成功', 'token获取成功');
        } catch (e) { fail('买家登录', e); }

        // ============ 11. Create chat session (buyer→seller) ============
        log('\n💬 Test 11: 创建聊天会话');
        try {
            const resp = await apiRequest('POST', '/api/chat/session', {
                productId, sellerId
            }, buyerToken);
            const d = parseJSON(resp.body);
            if (resp.status === 200 && d && d.success) {
                sessionId = d.data.session.id;
                pass('创建聊天会话成功', 'sessionId=' + sessionId);
            } else { fail('创建聊天会话', d ? d.message : 'HTTP ' + resp.status); }
        } catch (e) { fail('创建聊天会话', e); }

        // ============ 12. View sessions ============
        log('\n💬 Test 12: 查看会话列表');
        try {
            const resp = await apiRequest('GET', '/api/chat/sessions', null, buyerToken);
            const d = parseJSON(resp.body);
            if (resp.status === 200 && d && d.success) {
                pass('获取会话列表成功', '共' + d.data.length + '个会话');
                if (d.data.some(s => s.id === sessionId)) pass('新会话在列表中');
                else fail('新会话在列表中', '未找到');
            } else { fail('获取会话列表', d ? d.message : 'HTTP ' + resp.status); }
        } catch (e) { fail('获取会话列表', e); }

        // ============ 13. Create order (buyer buys seller's product) ============
        log('\n📋 Test 13: 创建订单');
        try {
            const resp = await apiRequest('POST', '/api/payment/create', {
                productId
            }, buyerToken);
            const d = parseJSON(resp.body);
            if (resp.status === 200 && d && d.success) {
                orderNo = d.data.orderNo;
                orderId = d.data.orderId;
                pass('创建订单成功', 'orderNo=' + orderNo);
            } else { fail('创建订单', d ? d.message : 'HTTP ' + resp.status); }
        } catch (e) { fail('创建订单', e); }

        // ============ 14. Simulate payment ============
        log('\n💰 Test 14: 模拟支付');
        try {
            const resp = await apiRequest('POST', '/api/payment/simulate', {
                orderNo
            }, buyerToken);
            const d = parseJSON(resp.body);
            if (resp.status === 200 && d && d.success) pass('模拟支付成功', 'orderNo=' + orderNo);
            else fail('模拟支付', d ? d.message : 'HTTP ' + resp.status);
        } catch (e) { fail('模拟支付', e); }

        // ============ 15. View orders ============
        log('\n📋 Test 15: 查看订单');
        try {
            const resp = await apiRequest('GET', '/api/payment/orders?limit=10', null, buyerToken);
            const d = parseJSON(resp.body);
            if (resp.status === 200 && d && d.success) {
                pass('查看订单列表成功', '共' + d.data.length + '个订单');
                if (d.data.some(o => o.order_no === orderNo)) pass('新订单在列表中');
                else fail('新订单在列表中', '未找到');
            } else { fail('查看订单', d ? d.message : 'HTTP ' + resp.status); }
        } catch (e) { fail('查看订单', e); }

    } catch (e) {
        log('❌ 测试意外终止: ' + e.message);
    } finally {
        try { fs.unlinkSync(avatarFile); } catch(e) {}
    }

    // Summary
    const total = passed + failed;
    console.log('\n' + '='.repeat(60));
    console.log('  测试汇总');
    console.log('='.repeat(60));
    console.log('  总计: ' + total + ' 项测试');
    console.log('  ✅ 通过: ' + passed);
    console.log('  ❌ 失败: ' + failed);
    if (failed === 0) console.log('\n  🎉 全部测试通过！');
    else console.log('\n  ⚠️  部分测试失败，请检查日志');
    console.log('='.repeat(60) + '\n');

    process.exit(failed > 0 ? 1 : 0);
}

runTests();
