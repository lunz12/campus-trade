// =====================================================
// 校园闲置交易平台 - 主应用逻辑
// =====================================================

// API 基础路径
const API_BASE = '/api';
let currentUser = null;
let socket = null;
let currentPage = 'home';
let chatSessions = [];
let currentChatSession = null;

// =====================================================
// Toast 通知
// =====================================================

function showToast(message, type = 'info', duration = 3000) {
    const toast = document.getElementById('toast');
    toast.textContent = message;
    toast.className = `toast ${type}`;
    setTimeout(() => toast.classList.add('show'), 10);
    clearTimeout(toast._hideTimer);
    toast._hideTimer = setTimeout(() => toast.classList.remove('show'), duration);
}

// =====================================================
// 加载状态
// =====================================================

function showLoading() {
    document.getElementById('loading').style.display = 'flex';
}

function hideLoading() {
    document.getElementById('loading').style.display = 'none';
}

// =====================================================
// API 请求封装
// =====================================================

async function apiRequest(method, path, body = null) {
    const options = {
        method,
        headers: { 'Content-Type': 'application/json' }
    };

    const token = localStorage.getItem('token');
    if (token) {
        options.headers['Authorization'] = `Bearer ${token}`;
    }

    if (body) {
        options.body = JSON.stringify(body);
    }

    try {
        const response = await fetch(`${API_BASE}${path}`, options);
        const data = await response.json();

        if (!response.ok && !data.success) {
            throw new Error(data.message || '请求失败');
        }

        return data;
    } catch (err) {
        if (err.message.includes('401') || err.message.includes('认证')) {
            // Token 过期，尝试重新登录
            handleAuthError();
        }
        throw err;
    }
}

function handleAuthError() {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    currentUser = null;
    updateNavbar();
    if (!['login', 'register'].includes(currentPage)) {
        navigate('login');
        showToast('登录已过期，请重新登录', 'warning');
    }
}

// =====================================================
// Socket.IO 连接
// =====================================================

function connectSocket() {
    if (socket && socket.connected) return;

    socket = io(window.location.origin, {
        transports: ['websocket', 'polling']
    });

    socket.on('connect', () => {
        console.log('🟢 WebSocket 已连接');
        if (currentUser) {
            socket.emit('user:online', { userId: currentUser.id });
        }
    });

    socket.on('disconnect', () => {
        console.log('🔴 WebSocket 已断开');
    });

    socket.on('chat:message', (message) => {
        handleNewMessage(message);
    });

    socket.on('chat:new_message', (data) => {
        if (currentPage === 'chat') {
            updateChatBadge();
        }
    });

    socket.on('chat:typing', (data) => {
        showTypingIndicator(data.sessionId, data.userId);
    });

    socket.on('chat:stop_typing', (data) => {
        hideTypingIndicator(data.sessionId);
    });

    socket.on('user:status', (data) => {
        updateUserStatus(data.userId, data.online);
    });
}

function disconnectSocket() {
    if (socket) {
        socket.disconnect();
        socket = null;
    }
}

// =====================================================
// 导航系统
// =====================================================

function navigate(page, params = {}) {
    currentPage = page;

    // 更新 URL
    let url = `/${page}`;
    if (params.id) url += `/${params.id}`;
    if (params.query) url += `?search=${encodeURIComponent(params.query)}`;
    window.history.pushState({ page, params }, '', url);

    // 更新导航高亮
    document.querySelectorAll('.nav-item').forEach(item => {
        item.classList.toggle('active', item.dataset.page === page);
    });

    // 渲染页面
    renderPage(page, params);
    return false;
}

// 监听浏览器前进/后退
window.addEventListener('popstate', (e) => {
    const path = window.location.pathname;
    const page = path.split('/')[1] || 'home';
    renderPage(page, {});
});

// =====================================================
// 页面渲染
// =====================================================

function renderPage(page, params = {}) {
    const main = document.getElementById('mainContent');
    showLoading();

    switch (page) {
        case 'home':
        case '':
            renderHome(main);
            break;
        case 'login':
            renderLogin(main);
            break;
        case 'register':
            renderRegister(main);
            break;
        case 'products':
            renderProducts(main, params.query);
            break;
        case 'product':
            renderProductDetail(main, params.id);
            break;
        case 'publish':
            renderPublish(main);
            break;
        case 'chat':
            renderChat(main, params.id);
            break;
        case 'orders':
            renderOrders(main);
            break;
        case 'profile':
            renderProfile(main);
            break;
        case 'favorites':
            renderFavorites(main);
            break;
        default:
            renderHome(main);
    }

    hideLoading();
    closeMobileMenu();
    scrollToTop();
}

// =====================================================
// 页面 1: 首页
// =====================================================

async function renderHome(main) {
    main.innerHTML = `
        <div class="hero-section">
            <h1>🎓 江科校园闲置交易平台</h1>
            <p>安全、便捷的校园二手交易平台，让闲置物品找到新主人</p>
            <div class="hero-search">
                <input type="text" id="heroSearchInput" placeholder="搜索你想买的商品..." onkeydown="if(event.key==='Enter') searchFromHero()">
                <button onclick="searchFromHero()">🔍 搜索</button>
            </div>
        </div>

        <div class="section-title">📂 商品分类</div>
        <div class="category-nav" id="categoryNav"></div>

        <div class="section-title">🔥 热门商品</div>
        <div class="product-grid" id="hotProducts"></div>

        <div class="section-title" style="margin-top: 32px">✨ 最新发布</div>
        <div class="product-grid" id="latestProducts"></div>
    `;

    try {
        // 加载分类
        const catRes = await apiRequest('GET', '/products/categories');
        const catNav = document.getElementById('categoryNav');
        catNav.innerHTML = catRes.data.map(c => `
            <div class="category-item" onclick="navigate('products', {query:'${c.name}'})">
                <span class="cat-icon">${c.icon || '📦'}</span>
                <span class="cat-name">${c.name}</span>
            </div>
        `).join('') + `
            <div class="category-item" onclick="navigate('products')">
                <span class="cat-icon">🔍</span>
                <span class="cat-name">全部</span>
            </div>
        `;

        // 加载热门商品
        const hotRes = await apiRequest('GET', '/products/hot');
        const hotContainer = document.getElementById('hotProducts');
        if (hotRes.data.length === 0) {
            hotContainer.innerHTML = `<div class="empty-state"><div class="empty-state-icon">📦</div><div class="empty-state-text">还没有商品，快来发布第一个吧！</div></div>`;
        } else {
            hotContainer.innerHTML = hotRes.data.map(p => createProductCard(p)).join('');
        }

        // 加载最新商品
        const latestRes = await apiRequest('GET', '/products/recommended');
        const latestContainer = document.getElementById('latestProducts');
        if (latestRes.data.length === 0) {
            latestContainer.innerHTML = `<div class="empty-state"><div class="empty-state-icon">✨</div><div class="empty-state-text">暂无最新商品</div></div>`;
        } else {
            latestContainer.innerHTML = latestRes.data.map(p => createProductCard(p)).join('');
        }

    } catch (err) {
        main.innerHTML += `<div class="empty-state"><div class="empty-state-text">加载失败: ${err.message}</div></div>`;
    }
}

function searchFromHero() {
    const q = document.getElementById('heroSearchInput').value.trim();
    navigate('products', { query: q });
}

// =====================================================
// 商品卡片
// =====================================================

function createProductCard(p) {
    const img = p.images && p.images[0] 
        ? `<img src="${p.images[0]}" alt="${p.title}" onerror="this.parentElement.innerHTML='📦'">`
        : '📦';
    const timeAgo = getTimeAgo(p.created_at);
    const originalPrice = p.original_price ? `<span class="product-card-original-price">¥${p.original_price}</span>` : '';
    return `
        <div class="product-card" onclick="navigate('product', {id:${p.id}})">
            <div class="product-card-image">${img}</div>
            <div class="product-card-body">
                <div class="product-card-title">${p.title}</div>
                <div>
                    <span class="product-card-price">¥${p.price}</span>
                    ${originalPrice}
                </div>
                <div class="product-card-footer">
                    <span class="product-card-seller">${renderAvatar(p.seller_avatar)} ${p.seller_name}</span>
                    <span class="product-card-time">${timeAgo}</span>
                </div>
            </div>
        </div>
    `;
}

// =====================================================
// 页面 2: 商品列表
// =====================================================

async function renderProducts(main, query = '') {
    main.innerHTML = `
        <div class="page-title">📦 全部商品</div>
        <div class="search-bar">
            <input type="text" id="productSearch" placeholder="搜索商品..." value="${query || ''}" onkeydown="if(event.key==='Enter') doProductSearch()">
            <button class="btn btn-primary" onclick="doProductSearch()">🔍 搜索</button>
        </div>
        <div class="filter-bar" id="filterBar">
            <span class="filter-tag active" data-sort="newest" onclick="setSort(this)">最新</span>
            <span class="filter-tag" data-sort="price_asc" onclick="setSort(this)">价格 ↑</span>
            <span class="filter-tag" data-sort="price_desc" onclick="setSort(this)">价格 ↓</span>
        </div>
        <div class="product-grid" id="productList"></div>
        <div class="pagination" id="pagination"></div>
    `;

    await loadProducts(1, query);
}

let currentSort = 'newest';
let currentPageNum = 1;
let currentQuery = '';

function setSort(el) {
    document.querySelectorAll('.filter-tag').forEach(t => t.classList.remove('active'));
    el.classList.add('active');
    currentSort = el.dataset.sort;
    loadProducts(1, currentQuery);
}

function doProductSearch() {
    currentQuery = document.getElementById('productSearch').value.trim();
    loadProducts(1, currentQuery);
}

async function loadProducts(page, search = '') {
    currentPageNum = page;
    const params = new URLSearchParams({ page, limit: 20, sort: currentSort });
    if (search) params.set('search', search);

    try {
        const res = await apiRequest('GET', `/products?${params}`);
        const container = document.getElementById('productList');
        
        if (res.data.products.length === 0) {
            container.innerHTML = `<div class="empty-state"><div class="empty-state-icon">🔍</div><div class="empty-state-text">没有找到相关商品</div></div>`;
        } else {
            container.innerHTML = res.data.products.map(p => createProductCard(p)).join('');
        }

        // 分页
        const pag = document.getElementById('pagination');
        const { page: currentPage, totalPages } = res.data.pagination;
        let pagHtml = `
            <button class="page-btn" ${currentPage <= 1 ? 'disabled' : ''} onclick="loadProducts(${currentPage - 1}, '${search}')">上一页</button>
        `;
        
        for (let i = Math.max(1, currentPage - 2); i <= Math.min(totalPages, currentPage + 2); i++) {
            pagHtml += `<button class="page-btn ${i === currentPage ? 'active' : ''}" onclick="loadProducts(${i}, '${search}')">${i}</button>`;
        }

        pagHtml += `
            <button class="page-btn" ${currentPage >= totalPages ? 'disabled' : ''} onclick="loadProducts(${currentPage + 1}, '${search}')">下一页</button>
        `;

        pag.innerHTML = pagHtml;

    } catch (err) {
        document.getElementById('productList').innerHTML = `<div class="empty-state"><div class="empty-state-text">加载失败: ${err.message}</div></div>`;
    }
}

// =====================================================
// 页面 3: 商品详情
// =====================================================

async function renderProductDetail(main, id) {
    if (!id) { navigate('products'); return; }

    showLoading();
    try {
        const res = await apiRequest('GET', `/products/${id}`);
        const p = res.data;

        const images = p.images && p.images.length > 0 
            ? p.images.map(img => `<img src="${img}" alt="${p.title}">`).join('')
            : '<span style="font-size:80px">📦</span>';

        const originalPrice = p.original_price ? `<span style="text-decoration:line-through;color:var(--text-light);font-size:16px;margin-left:8px">¥${p.original_price}</span>` : '';
        const isNew = p.is_new ? '<span class="badge">全新</span>' : '';
        
        const similarHtml = p.similarProducts && p.similarProducts.length > 0
            ? `<div class="section-title" style="margin-top:32px">🔗 相似商品</div><div class="product-grid">${p.similarProducts.map(sp => createProductCard(sp)).join('')}</div>`
            : '';

        main.innerHTML = `
            <div class="product-detail">
                <div class="product-detail-images">${images}</div>
                <div class="product-detail-info">
                    <div class="product-detail-title">${p.title} ${isNew}</div>
                    <div class="product-detail-price">¥${p.price} ${originalPrice}</div>
                    
                    <div class="product-detail-meta">
                        <span>📂 ${p.category_name || '未分类'}</span>
                        <span>👁️ ${p.view_count || 0} 次浏览</span>
                        <span>❤️ ${p.favorite_count || 0} 人收藏</span>
                        <span>📅 ${formatDate(p.created_at)}</span>
                        ${p.location ? `<span>📍 ${p.location}</span>` : ''}
                    </div>

                    ${p.description ? `<div class="product-detail-desc">${p.description}</div>` : ''}

                    <div class="product-seller-info">
                        <div class="product-seller-avatar">${renderAvatar(p.seller_avatar)}</div>
                        <div class="product-seller-detail">
                            <div class="product-seller-name">${p.seller_name}</div>
                            <div class="product-seller-campus">${p.seller_campus || '校园用户'} · 信用 ${p.seller_credit || 100}</div>
                        </div>
                    </div>

                    <div class="product-actions">
                        ${currentUser && currentUser.id !== p.user_id ? `
                            <button class="btn btn-primary btn-lg" onclick="startChat(${p.id}, ${p.user_id})" style="flex:1">💬 联系卖家</button>
                            <button class="btn btn-lg btn-round ${p.isFavorited ? 'btn-danger' : 'btn-outline'}" onclick="toggleFavorite(${p.id})" id="favBtn">${p.isFavorited ? '❤️' : '🤍'}</button>
                        ` : currentUser && currentUser.id === p.user_id ? `
                            <button class="btn btn-secondary" onclick="navigate('chat')">💬 查看消息</button>
                            <button class="btn btn-outline" onclick="navigate('products')">📦 返回商品</button>
                        ` : `
                            <button class="btn btn-primary btn-lg" onclick="navigate('login')" style="flex:1">登录后联系卖家</button>
                        `}
                    </div>
                </div>
            </div>
            ${similarHtml}
        `;

    } catch (err) {
        main.innerHTML = `<div class="empty-state"><div class="empty-state-icon">😅</div><div class="empty-state-text">${err.message}</div></div>`;
    }
    hideLoading();
}

// =====================================================
// 页面 4: 发布商品
// =====================================================

function renderPublish(main) {
    if (!currentUser) {
        showToast('请先登录', 'warning');
        navigate('login');
        return;
    }

    main.innerHTML = `
        <div class="form-container" style="max-width:700px">
            <div class="form-title">📤 发布闲置物品</div>

            <div class="form-group">
                <label class="form-label">商品标题 *</label>
                <input type="text" class="form-input" id="pubTitle" placeholder="输入商品名称" maxlength="100">
            </div>

            <div class="form-group">
                <label class="form-label">商品描述</label>
                <textarea class="form-textarea" id="pubDesc" placeholder="描述你的商品，包括成色、使用时间、购买渠道等" rows="4"></textarea>
            </div>

            <div class="form-group">
                <label class="form-label">商品分类</label>
                <select class="form-select" id="pubCategory"></select>
            </div>

            <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px">
                <div class="form-group">
                    <label class="form-label">价格 (¥) *</label>
                    <input type="number" class="form-input" id="pubPrice" placeholder="0.00" min="0" step="0.01">
                </div>
                <div class="form-group">
                    <label class="form-label">原价 (¥)</label>
                    <input type="number" class="form-input" id="pubOriginal" placeholder="0.00" min="0" step="0.01">
                </div>
            </div>

            <div class="form-group">
                <label class="form-label">交易地点</label>
                <input type="text" class="form-input" id="pubLocation" placeholder="如：第三食堂、图书馆">
            </div>

            <div class="form-group">
                <label class="form-label">联系方式</label>
                <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px">
                    <input type="text" class="form-input" id="pubPhone" placeholder="手机" value="${currentUser.phone || ''}">
                    <input type="text" class="form-input" id="pubQQ" placeholder="QQ">
                    <input type="text" class="form-input" id="pubWechat" placeholder="微信">
                </div>
            </div>

            <div class="form-group">
                <label class="form-label">商品图片</label>
                <div class="image-upload-area" onclick="document.getElementById('pubImageInput').click()" id="uploadArea">
                    <div class="image-upload-icon">📷</div>
                    <div class="image-upload-text">点击上传图片（最多4张，支持jpg/png/gif）</div>
                </div>
                <input type="file" id="pubImageInput" accept="image/*" multiple style="display:none" onchange="handleImageUpload(event)">
                <div class="image-preview-grid" id="imagePreviewGrid"></div>
            </div>

            <div class="form-group">
                <label class="form-checkbox">
                    <input type="checkbox" id="pubIsNew"> 全新未拆封
                </label>
            </div>

            <button class="btn btn-primary btn-block btn-lg" onclick="publishProduct()">立即发布</button>
        </div>
    `;

    // 加载分类
    apiRequest('GET', '/products/categories').then(res => {
        const sel = document.getElementById('pubCategory');
        sel.innerHTML = '<option value="">请选择分类</option>' + 
            res.data.map(c => `<option value="${c.id}">${c.icon || '📦'} ${c.name}</option>`).join('');
    }).catch(() => {});
}

let uploadedImages = []; // 存储服务器返回的图片URL

async function handleImageUpload(event) {
    const files = event.target.files;
    if (uploadedImages.length + files.length > 4) {
        showToast('最多上传4张图片', 'warning');
        return;
    }

    for (const file of Array.from(files)) {
        try {
            const token = localStorage.getItem('token');
            if (!token) { showToast('请先登录', 'warning'); return; }

            const formData = new FormData();
            formData.append('file', file);

            const resp = await fetch('/api/upload', {
                method: 'POST',
                headers: { 'Authorization': 'Bearer ' + token },
                body: formData
            });
            const data = await resp.json();
            if (!resp.ok || !data.success) {
                showToast('上传失败: ' + (data.message || '服务器错误'), 'error');
                return;
            }
            uploadedImages.push(data.data.url);
        } catch (err) {
            showToast('上传失败: ' + err.message, 'error');
            return;
        }
    }
    renderImagePreviews();
}

function renderImagePreviews() {
    const grid = document.getElementById('imagePreviewGrid');
    grid.innerHTML = uploadedImages.map((url, i) => `
        <div class="image-preview-item">
            <img src="${url}">
            <button class="image-preview-remove" onclick="removeImage(${i})">✕</button>
        </div>
    `).join('');
}

function removeImage(index) {
    uploadedImages.splice(index, 1);
    renderImagePreviews();
}

async function publishProduct() {
    const title = document.getElementById('pubTitle').value.trim();
    const price = parseFloat(document.getElementById('pubPrice').value);

    if (!title) { showToast('请填写商品标题', 'error'); return; }
    if (!price || price <= 0) { showToast('请填写正确的价格', 'error'); return; }

    try {
        showLoading();
        const res = await apiRequest('POST', '/products', {
            title,
            description: document.getElementById('pubDesc').value.trim(),
            price,
            originalPrice: parseFloat(document.getElementById('pubOriginal').value) || null,
            categoryId: parseInt(document.getElementById('pubCategory').value) || null,
            images: uploadedImages,
            isNew: document.getElementById('pubIsNew').checked,
            contactPhone: document.getElementById('pubPhone').value.trim() || null,
            contactQq: document.getElementById('pubQQ').value.trim() || null,
            contactWechat: document.getElementById('pubWechat').value.trim() || null,
            location: document.getElementById('pubLocation').value.trim() || null
        });

        showToast('发布成功！🎉', 'success');
        uploadedImages = [];
        navigate('product', { id: res.data.id });

    } catch (err) {
        showToast(err.message, 'error');
    }
    hideLoading();
}

// =====================================================
// 页面 5: 登录
// =====================================================

function renderLogin(main) {
    main.innerHTML = `
        <div class="form-container">
            <div class="form-title">👋 登录</div>
            <div class="form-group">
                <label class="form-label">用户名 / 邮箱</label>
                <input type="text" class="form-input" id="loginUsername" placeholder="输入用户名或邮箱" onkeydown="if(event.key==='Enter') handleLogin()">
            </div>
            <div class="form-group">
                <label class="form-label">密码</label>
                <input type="password" class="form-input" id="loginPassword" placeholder="输入密码" onkeydown="if(event.key==='Enter') handleLogin()">
            </div>
            <button class="btn btn-primary btn-block btn-lg" onclick="handleLogin()">登录</button>
            <div class="form-footer">
                还没有账号？<a href="#" onclick="return navigate('register')">立即注册</a>
            </div>
        </div>
    `;
}

async function handleLogin() {
    const username = document.getElementById('loginUsername').value.trim();
    const password = document.getElementById('loginPassword').value.trim();

    if (!username || !password) {
        showToast('请填写用户名和密码', 'error');
        return;
    }

    try {
        showLoading();
        const res = await apiRequest('POST', '/auth/login', { username, password });
        localStorage.setItem('token', res.data.token);
        localStorage.setItem('user', JSON.stringify(res.data.user));
        currentUser = res.data.user;
        updateNavbar();
        connectSocket();
        showToast('登录成功！🎉', 'success');
        navigate('home');
    } catch (err) {
        showToast(err.message, 'error');
    }
    hideLoading();
}

// =====================================================
// 页面 6: 注册
// =====================================================

function renderRegister(main) {
    main.innerHTML = `
        <div class="form-container">
            <div class="form-title">📝 注册</div>
            
            <!-- 头像上传 -->
            <div class="form-group" style="text-align:center">
                <label class="form-label">头像</label>
                <div style="display:flex;flex-direction:column;align-items:center;gap:8px">
                    <div id="regAvatarPreview" style="width:80px;height:80px;border-radius:50%;background:var(--bg);border:2px solid var(--border);display:flex;align-items:center;justify-content:center;font-size:36px;overflow:hidden;cursor:pointer" onclick="document.getElementById('regAvatarInput').click()">
                        <span id="regAvatarPlaceholder">👤</span>
                        <img id="regAvatarImg" style="display:none;width:100%;height:100%;object-fit:cover">
                    </div>
                    <input type="file" id="regAvatarInput" accept="image/*" style="display:none" onchange="handleRegAvatar(event)">
                    <button class="btn btn-sm btn-secondary" type="button" onclick="document.getElementById('regAvatarInput').click()">上传头像</button>
                    <span id="regAvatarName" style="font-size:12px;color:var(--text-secondary)"></span>
                </div>
            </div>

            <div class="form-group">
                <label class="form-label">用户名 *</label>
                <input type="text" class="form-input" id="regUsername" placeholder="3-20位字母数字组合" maxlength="20">
            </div>
            <div class="form-group">
                <label class="form-label">密码 *</label>
                <input type="password" class="form-input" id="regPassword" placeholder="至少6位" onkeyup="checkPasswordMatch()">
            </div>
            <div class="form-group">
                <label class="form-label">确认密码 *</label>
                <input type="password" class="form-input" id="regPassword2" placeholder="再次输入密码" onkeyup="checkPasswordMatch()">
                <div class="form-error" id="passwordError"></div>
            </div>
            <div class="form-group">
                <label class="form-label">昵称</label>
                <input type="text" class="form-input" id="regNickname" placeholder="你的显示名称">
            </div>
            <div class="form-group">
                <label class="form-label">邮箱</label>
                <input type="email" class="form-input" id="regEmail" placeholder="example@campus.edu.cn">
            </div>
            <div class="form-group">
                <label class="form-label">手机号</label>
                <input type="tel" class="form-input" id="regPhone" placeholder="手机号码">
            </div>
            <div class="form-group">
                <label class="form-label">学号</label>
                <input type="text" class="form-input" id="regStudentId" placeholder="学号">
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
                <div class="form-group">
                    <label class="form-label">校区</label>
                    <input type="text" class="form-input" id="regCampus" placeholder="如：大学城校区">
                </div>
                <div class="form-group">
                    <label class="form-label">学院</label>
                    <input type="text" class="form-input" id="regCollege" placeholder="如：计算机学院">
                </div>
            </div>
            <button class="btn btn-primary btn-block btn-lg" onclick="handleRegister()">注册</button>
            <div class="form-footer">
                已有账号？<a href="#" onclick="return navigate('login')">去登录</a>
            </div>
        </div>
    `;
}

let regAvatarUrl = ''; // 注册时上传的头像URL

async function handleRegAvatar(event) {
    const file = event.target.files[0];
    if (!file) return;

    // 本地预览
    const reader = new FileReader();
    reader.onload = (e) => {
        const preview = document.getElementById('regAvatarImg');
        const placeholder = document.getElementById('regAvatarPlaceholder');
        preview.src = e.target.result;
        preview.style.display = 'block';
        placeholder.style.display = 'none';
        document.getElementById('regAvatarName').textContent = file.name;
    };
    reader.readAsDataURL(file);

    // 上传到服务器
    await uploadRegAvatar(file);
}

async function uploadRegAvatar(file) {
    try {
        const formData = new FormData();
        formData.append('file', file);

        const resp = await fetch('/api/upload/public', {
            method: 'POST',
            body: formData
        });
        const data = await resp.json();
        if (data.success) {
            regAvatarUrl = data.data.url;
            showToast('头像上传成功', 'success');
        } else {
            showToast('头像上传失败: ' + data.message, 'error');
        }
    } catch (err) {
        showToast('头像上传失败', 'error');
    }
}

function checkPasswordMatch() {
    const p1 = document.getElementById('regPassword').value;
    const p2 = document.getElementById('regPassword2').value;
    const error = document.getElementById('passwordError');
    if (p2 && p1 !== p2) {
        error.textContent = '两次密码不一致';
    } else {
        error.textContent = '';
    }
}

async function handleRegister() {
    const username = document.getElementById('regUsername').value.trim();
    const password = document.getElementById('regPassword').value.trim();
    const password2 = document.getElementById('regPassword2').value.trim();

    if (!username || !password) {
        showToast('请填写用户名和密码', 'error');
        return;
    }
    if (password.length < 6) {
        showToast('密码至少6位', 'error');
        return;
    }
    if (password !== password2) {
        showToast('两次密码不一致', 'error');
        return;
    }

    try {
        showLoading();
        await apiRequest('POST', '/auth/register', {
            username,
            password,
            nickname: document.getElementById('regNickname').value.trim() || null,
            email: document.getElementById('regEmail').value.trim() || null,
            phone: document.getElementById('regPhone').value.trim() || null,
            studentId: document.getElementById('regStudentId').value.trim() || null,
            campus: document.getElementById('regCampus').value.trim() || null,
            college: document.getElementById('regCollege').value.trim() || null,
            avatar: regAvatarUrl || null
        });

        showToast('注册成功！请登录 🎉', 'success');
        navigate('login');
    } catch (err) {
        showToast(err.message, 'error');
    }
    hideLoading();
}

// =====================================================
// 页面 7: 聊天
// =====================================================

async function renderChat(main, sessionId = null) {
    if (!currentUser) {
        showToast('请先登录', 'warning');
        navigate('login');
        return;
    }

    main.innerHTML = `
        <div class="chat-layout">
            <div class="chat-sidebar">
                <div class="chat-sidebar-header">💬 消息</div>
                <div class="chat-session-list" id="chatSessionList">
                    <div class="empty-state"><div class="empty-state-icon">💬</div><div class="empty-state-text">加载中...</div></div>
                </div>
            </div>
            <div class="chat-main" id="chatMainArea">
                <div class="chat-empty" id="chatEmpty">
                    <div class="chat-empty-icon">💬</div>
                    <div>选择一个会话开始聊天</div>
                </div>
            </div>
        </div>
    `;

    await loadChatSessions();

    if (sessionId) {
        openChatSession(parseInt(sessionId));
    }
}

async function loadChatSessions() {
    try {
        const res = await apiRequest('GET', '/chat/sessions');
        chatSessions = res.data;
        const list = document.getElementById('chatSessionList');

        if (chatSessions.length === 0) {
            list.innerHTML = `<div class="empty-state"><div class="empty-state-icon">💬</div><div class="empty-state-text">暂无消息<br>去商品页面联系卖家吧！</div></div>`;
        } else {
            list.innerHTML = chatSessions.map(s => createSessionItem(s)).join('');
        }
    } catch (err) {
        document.getElementById('chatSessionList').innerHTML = `<div class="empty-state">加载失败</div>`;
    }
}

function createSessionItem(s) {
    const time = s.lastMessageTime ? getTimeAgo(s.lastMessageTime) : '';
    const unread = s.unreadCount > 0 ? `<div class="chat-session-unread">${s.unreadCount}</div>` : '';
    const preview = s.lastMessage || '暂无消息';
    return `
        <div class="chat-session-item ${currentChatSession?.id === s.id ? 'active' : ''}" onclick="openChatSession(${s.id})">
            <div class="chat-session-avatar">${renderAvatar(s.otherUser.avatar)}</div>
            <div class="chat-session-info">
                <div class="chat-session-name">${s.otherUser.nickname}</div>
                <div class="chat-session-preview">${preview.substring(0, 40)}</div>
            </div>
            <div class="chat-session-meta">
                <div class="chat-session-time">${time}</div>
                ${unread}
            </div>
        </div>
    `;
}

async function openChatSession(sessionId) {
    currentChatSession = chatSessions.find(s => s.id === sessionId);
    if (!currentChatSession) {
        try {
            // 可能还没有加载，直接获取
            const res = await apiRequest('GET', `/chat/sessions`);
            chatSessions = res.data;
            currentChatSession = chatSessions.find(s => s.id === sessionId);
        } catch (err) {
            showToast('会话加载失败', 'error');
            return;
        }
    }

    if (!currentChatSession) {
        showToast('会话不存在', 'error');
        return;
    }

    const mainArea = document.getElementById('chatMainArea');
    mainArea.innerHTML = `
        <div class="chat-main-header">
            <span>💬 ${currentChatSession.otherUser.nickname} - ${currentChatSession.productTitle}</span>
            <button class="btn btn-sm btn-outline" onclick="navigate('product', {id:${currentChatSession.productId}})">查看商品</button>
        </div>
        <div class="chat-messages" id="chatMessages"></div>
        <div id="typingIndicator" class="chat-typing" style="display:none"></div>
        <div class="chat-input-area">
            <input type="text" class="chat-input" id="chatInput" placeholder="输入消息..." onkeydown="if(event.key==='Enter') sendMessage()">
            <button class="chat-send-btn" onclick="sendMessage()">➤</button>
        </div>
    `;

    // 加入socket房间
    if (socket) {
        socket.emit('chat:join', { sessionId });
    }

    // 加载消息
    await loadChatMessages(sessionId);

    // 监听输入
    const input = document.getElementById('chatInput');
    let typingTimer;
    input.addEventListener('input', () => {
        if (socket) {
            socket.emit('chat:typing', { sessionId, userId: currentUser.id });
            clearTimeout(typingTimer);
            typingTimer = setTimeout(() => {
                socket.emit('chat:stop_typing', { sessionId, userId: currentUser.id });
            }, 2000);
        }
    });

    // 更新会话列表高亮
    document.querySelectorAll('.chat-session-item').forEach(el => {
        el.classList.toggle('active', parseInt(el.dataset?.sessionId) === sessionId);
    });
}

async function loadChatMessages(sessionId) {
    try {
        const res = await apiRequest('GET', `/chat/sessions/${sessionId}/messages`);
        const container = document.getElementById('chatMessages');
        
        if (res.data.length === 0) {
            container.innerHTML = `<div class="empty-state" style="padding:40px"><div class="empty-state-text">开始你们的第一次对话吧！</div></div>`;
        } else {
            container.innerHTML = res.data.map(m => createMessageHtml(m)).join('');
        }

        // 滚动到底部
        setTimeout(() => {
            container.scrollTop = container.scrollHeight;
        }, 100);

        // 标记已读
        if (socket) {
            socket.emit('chat:read', { sessionId });
        }

        // 刷新未读计数
        updateChatBadge();

    } catch (err) {
        showToast('加载消息失败', 'error');
    }
}

function createMessageHtml(m) {
    const isSent = m.sender_id === currentUser.id;
    return `
        <div class="chat-message ${isSent ? 'sent' : 'received'}">
            <div class="chat-message-avatar">${renderAvatar(m.sender_avatar)}</div>
            <div>
                <div class="chat-message-content">${escapeHtml(m.content)}</div>
                <div class="chat-message-time">${getTimeAgo(m.created_at)}</div>
            </div>
        </div>
    `;
}

function sendMessage() {
    const input = document.getElementById('chatInput');
    const content = input.value.trim();
    if (!content || !currentChatSession || !socket) return;

    const receiverId = currentChatSession.otherUser.id;

    socket.emit('chat:send', {
        sessionId: currentChatSession.id,
        receiverId,
        content,
        messageType: 'text'
    });

    input.value = '';
}

function handleNewMessage(message) {
    if (currentPage === 'chat' && currentChatSession && message.session_id === currentChatSession.id) {
        const container = document.getElementById('chatMessages');
        // 移除空状态
        const empty = container.querySelector('.empty-state');
        if (empty) container.innerHTML = '';
        
        container.innerHTML += createMessageHtml(message);
        container.scrollTop = container.scrollHeight;

        // 标记已读
        if (socket) {
            socket.emit('chat:read', { sessionId: currentChatSession.id });
        }
    }

    // 刷新会话列表和未读计数
    loadChatSessions();
    updateChatBadge();
}

function showTypingIndicator(sessionId, userId) {
    if (currentChatSession && currentChatSession.id === sessionId) {
        const el = document.getElementById('typingIndicator');
        if (el) {
            el.textContent = '对方正在输入...';
            el.style.display = 'block';
        }
    }
}

function hideTypingIndicator(sessionId) {
    if (currentChatSession && currentChatSession.id === sessionId) {
        const el = document.getElementById('typingIndicator');
        if (el) el.style.display = 'none';
    }
}

function updateUserStatus(userId, online) {
    // 更新在线状态 UI
}

async function updateChatBadge() {
    try {
        const res = await apiRequest('GET', '/chat/unread-count');
        const badge = document.getElementById('chatBadge');
        if (res.count > 0) {
            badge.textContent = res.count > 99 ? '99+' : res.count;
            badge.style.display = 'inline';
        } else {
            badge.style.display = 'none';
        }
    } catch (err) {}
}

// =====================================================
// 页面 8: 订单
// =====================================================

async function renderOrders(main) {
    if (!currentUser) { navigate('login'); return; }

    main.innerHTML = `
        <div class="page-title">📋 我的订单</div>
        <div class="filter-bar">
            <span class="filter-tag active" onclick="switchOrderTab(this, 'all')">全部</span>
            <span class="filter-tag" onclick="switchOrderTab(this, 'pending_payment')">待付款</span>
            <span class="filter-tag" onclick="switchOrderTab(this, 'paid')">待发货</span>
            <span class="filter-tag" onclick="switchOrderTab(this, 'shipped')">待收货</span>
            <span class="filter-tag" onclick="switchOrderTab(this, 'completed')">已完成</span>
        </div>
        <div id="orderList">
            <div class="empty-state"><div class="empty-state-icon">📋</div><div class="empty-state-text">加载中...</div></div>
        </div>
    `;

    await loadOrders('all');
}

let currentOrderTab = 'all';

function switchOrderTab(el, status) {
    document.querySelectorAll('#mainContent .filter-tag').forEach(t => t.classList.remove('active'));
    el.classList.add('active');
    currentOrderTab = status;
    loadOrders(status);
}

async function loadOrders(status) {
    const params = new URLSearchParams({ limit: 50 });
    if (status !== 'all') params.set('status', status);

    try {
        const res = await apiRequest('GET', `/payment/orders?${params}`);
        const container = document.getElementById('orderList');

        if (res.data.length === 0) {
            container.innerHTML = `<div class="empty-state"><div class="empty-state-icon">📋</div><div class="empty-state-text">暂无订单</div></div>`;
            return;
        }

        container.innerHTML = res.data.map(o => createOrderCard(o)).join('');

    } catch (err) {
        document.getElementById('orderList').innerHTML = `<div class="empty-state">加载失败</div>`;
    }
}

function createOrderCard(o) {
    const statusMap = {
        'pending_payment': '待付款',
        'paid': '待发货',
        'shipped': '待收货',
        'completed': '已完成',
        'cancelled': '已取消',
        'refunded': '已退款'
    };

    const img = o.productImage ? `<img src="${o.productImage}" alt="">` : '📦';
    const role = o.isBuyer ? '买家' : '卖家';
    const otherName = o.isBuyer ? o.seller_name : o.buyer_name;

    let actionHtml = '';
    if (o.isBuyer && o.status === 'shipped') {
        actionHtml = `<button class="btn btn-success btn-sm" onclick="confirmOrder(${o.id})">确认收货</button>`;
    } else if (o.isBuyer && o.status === 'pending_payment') {
        actionHtml = `
            <button class="btn btn-primary btn-sm" onclick="payOrder('${o.order_no}', ${o.total_amount})">去支付</button>
            <button class="btn btn-secondary btn-sm" onclick="cancelOrder(${o.id})">取消</button>
        `;
    } else if (!o.isBuyer && o.status === 'paid') {
        actionHtml = `<button class="btn btn-primary btn-sm" onclick="shipOrder(${o.id})">确认发货</button>`;
    }

    return `
        <div class="order-card">
            <div class="order-header">
                <span class="order-no">订单号: ${o.order_no}</span>
                <span class="order-status ${o.status}">${statusMap[o.status] || o.status}</span>
            </div>
            <div class="order-body">
                <div class="order-product-image">${img}</div>
                <div class="order-product-info">
                    <div class="order-product-title">${o.product_title}</div>
                    <div class="order-product-price">${role}：${otherName}</div>
                    <div class="order-amount">¥${o.total_amount}</div>
                </div>
            </div>
            <div class="order-actions">${actionHtml}</div>
        </div>
    `;
}

async function payOrder(orderNo, amount) {
    showModal(`
        <div class="modal-title">💳 支付确认</div>
        <div class="payment-demo">
            <p style="font-weight:600;font-size:18px">支付金额：¥${amount}</p>
            <p style="color:var(--text-secondary);font-size:14px;margin-top:8px">当前为沙箱模式，点击下方按钮模拟支付</p>
        </div>
        <button class="btn btn-success btn-block btn-lg" onclick="simulatePayment('${orderNo}')">💰 模拟支付成功</button>
        <button class="btn btn-secondary btn-block" onclick="closeModal()" style="margin-top:8px">取消支付</button>
    `);
}

async function simulatePayment(orderNo) {
    try {
        showLoading();
        await apiRequest('POST', '/payment/simulate', { orderNo });
        closeModal();
        showToast('支付成功！🎉', 'success');
        loadOrders(currentOrderTab);
    } catch (err) {
        showToast(err.message, 'error');
    }
    hideLoading();
}

async function confirmOrder(orderId) {
    if (!confirm('确认收货？收货后交易完成。')) return;
    try {
        await apiRequest('PUT', `/payment/orders/${orderId}/status`, { status: 'completed' });
        showToast('已确认收货', 'success');
        loadOrders(currentOrderTab);
    } catch (err) {
        showToast(err.message, 'error');
    }
}

async function cancelOrder(orderId) {
    if (!confirm('确定取消订单？')) return;
    try {
        await apiRequest('PUT', `/payment/orders/${orderId}/status`, { status: 'cancelled' });
        showToast('订单已取消', 'info');
        loadOrders(currentOrderTab);
    } catch (err) {
        showToast(err.message, 'error');
    }
}

async function shipOrder(orderId) {
    try {
        await apiRequest('PUT', `/payment/orders/${orderId}/status`, { status: 'shipped' });
        showToast('已标记发货', 'success');
        loadOrders(currentOrderTab);
    } catch (err) {
        showToast(err.message, 'error');
    }
}

// =====================================================
// 页面 9: 个人中心
// =====================================================

async function renderProfile(main) {
    if (!currentUser) { navigate('login'); return; }

    try {
        const res = await apiRequest('GET', '/auth/me');
        const u = res.data;

        main.innerHTML = `
            <div class="profile-header">
                <div class="profile-avatar">${renderAvatar(u.avatar)}</div>
                <div class="profile-name">${u.nickname || u.username}</div>
                <div class="profile-campus">${u.campus || ''} ${u.college ? '· ' + u.college : ''}</div>
                <div class="profile-stats">
                    <div class="profile-stat">
                        <div class="profile-stat-value">${u.productCount || 0}</div>
                        <div class="profile-stat-label">发布商品</div>
                    </div>
                    <div class="profile-stat">
                        <div class="profile-stat-value">${u.orderCount || 0}</div>
                        <div class="profile-stat-label">交易订单</div>
                    </div>
                    <div class="profile-stat">
                        <div class="profile-stat-value">${u.credit_score || 100}</div>
                        <div class="profile-stat-label">信用分</div>
                    </div>
                </div>
                <button class="btn btn-outline btn-sm" onclick="toggleProfileEdit()">✏️ 编辑资料</button>
            </div>

            <div id="profileEditForm" style="display:none">
                <div class="form-container profile-form">
                    <div class="form-title">编辑资料</div>
                    
                    <!-- 头像修改 -->
                    <div class="form-group" style="text-align:center">
                        <label class="form-label">修改头像</label>
                        <div style="display:flex;flex-direction:column;align-items:center;gap:8px">
                            <div style="width:80px;height:80px;border-radius:50%;background:var(--bg);border:2px solid var(--border);display:flex;align-items:center;justify-content:center;overflow:hidden;cursor:pointer" onclick="document.getElementById('editAvatarInput').click()">
                                <img id="editAvatarPreview" src="${(u.avatar && u.avatar.startsWith('/uploads/')) ? u.avatar : ''}" style="width:100%;height:100%;object-fit:cover" onerror="this.style.display='none'">
                                <span id="editAvatarFallback" style="font-size:36px;${(u.avatar && u.avatar.startsWith('/uploads/')) ? 'display:none' : ''}">👤</span>
                            </div>
                            <input type="file" id="editAvatarInput" accept="image/*" style="display:none" onchange="handleEditAvatar(event)">
                            <button class="btn btn-sm btn-secondary" type="button" onclick="document.getElementById('editAvatarInput').click()">更换头像</button>
                        </div>
                    </div>

                    <div class="form-group">
                        <label class="form-label">昵称</label>
                        <input type="text" class="form-input" id="editNickname" value="${u.nickname || ''}">
                    </div>
                    <div class="form-group">
                        <label class="form-label">邮箱</label>
                        <input type="email" class="form-input" id="editEmail" value="${u.email || ''}">
                    </div>
                    <div class="form-group">
                        <label class="form-label">手机号</label>
                        <input type="tel" class="form-input" id="editPhone" value="${u.phone || ''}">
                    </div>
                    <div class="form-group">
                        <label class="form-label">校区</label>
                        <input type="text" class="form-input" id="editCampus" value="${u.campus || ''}">
                    </div>
                    <div class="form-group">
                        <label class="form-label">学院</label>
                        <input type="text" class="form-input" id="editCollege" value="${u.college || ''}">
                    </div>
                    <div class="form-group">
                        <label class="form-label">年级</label>
                        <input type="text" class="form-input" id="editGrade" value="${u.grade || ''}">
                    </div>

                    <button class="btn btn-primary btn-block" onclick="saveProfile()">保存修改</button>
                    <button class="btn btn-secondary btn-block" onclick="toggleProfileEdit()" style="margin-top:8px">取消</button>
                </div>
            </div>

            <div class="section-title" style="margin-top:32px">📦 我发布的商品</div>
            <div id="myProducts"></div>
        `;

        // 加载我的商品
        const prodRes = await apiRequest('GET', '/products/my');
        const prodContainer = document.getElementById('myProducts');
        if (prodRes.data.length === 0) {
            prodContainer.innerHTML = `<div class="empty-state"><div class="empty-state-text">还没有发布商品</div></div>`;
        } else {
            prodContainer.innerHTML = `<div class="product-grid">${prodRes.data.map(p => createProductCard(p)).join('')}</div>`;
        }

    } catch (err) {
        main.innerHTML = `<div class="empty-state">加载失败</div>`;
    }
}

let editAvatarFile = null;

function handleEditAvatar(event) {
    const file = event.target.files[0];
    if (!file) return;
    editAvatarFile = file;

    // 本地预览
    const reader = new FileReader();
    reader.onload = (e) => {
        const img = document.getElementById('editAvatarPreview');
        img.src = e.target.result;
        img.style.display = 'block';
        document.getElementById('editAvatarFallback').style.display = 'none';
    };
    reader.readAsDataURL(file);

    showToast('已选择新头像，点击「保存修改」上传', 'info', 2000);
}

function toggleProfileEdit() {
    const form = document.getElementById('profileEditForm');
    form.style.display = form.style.display === 'none' ? 'block' : 'none';
}

async function saveProfile() {
    try {
        showLoading();
        
        let avatarUrl = null;
        
        // 如果有新选的头像文件，先上传
        if (editAvatarFile) {
            const formData = new FormData();
            formData.append('file', editAvatarFile);
            const token = localStorage.getItem('token');
            
            const resp = await fetch('/api/upload', {
                method: 'POST',
                headers: { 'Authorization': 'Bearer ' + token },
                body: formData
            });
            const data = await resp.json();
            
            if (!resp.ok || !data.success) {
                throw new Error(data.message || '头像上传失败');
            }
            avatarUrl = data.data.url;
            editAvatarFile = null; // 清除已上传的文件引用
        }
        
        await apiRequest('PUT', '/auth/profile', {
            nickname: document.getElementById('editNickname').value.trim() || null,
            email: document.getElementById('editEmail').value.trim() || null,
            phone: document.getElementById('editPhone').value.trim() || null,
            avatar: avatarUrl,
            campus: document.getElementById('editCampus').value.trim() || null,
            college: document.getElementById('editCollege').value.trim() || null,
            grade: document.getElementById('editGrade').value.trim() || null
        });
        
        // 更新当前用户的头像缓存
        if (avatarUrl) {
            currentUser.avatar = avatarUrl;
            localStorage.setItem('user', JSON.stringify(currentUser));
            updateNavbar();
        }
        showToast('✅ 保存成功！', 'success');
        hideLoading();
        navigate('profile');
    } catch (err) {
        hideLoading();
        showToast('保存失败: ' + err.message, 'error');
    }
}

// =====================================================
// 页面 10: 我的收藏
// =====================================================

async function renderFavorites(main) {
    if (!currentUser) { navigate('login'); return; }

    main.innerHTML = `
        <div class="page-title">❤️ 我的收藏</div>
        <div class="product-grid" id="favoriteList">
            <div class="empty-state"><div class="empty-state-icon">❤️</div><div class="empty-state-text">加载中...</div></div>
        </div>
    `;

    try {
        const res = await apiRequest('GET', '/products/favorites/list');
        const container = document.getElementById('favoriteList');
        
        if (res.data.length === 0) {
            container.innerHTML = `<div class="empty-state"><div class="empty-state-icon">🤍</div><div class="empty-state-text">还没有收藏任何商品<br>去逛逛吧！</div></div>`;
        } else {
            container.innerHTML = res.data.map(p => createProductCard(p)).join('');
        }

    } catch (err) {
        document.getElementById('favoriteList').innerHTML = `<div class="empty-state">加载失败</div>`;
    }
}

// =====================================================
// 聊天 / 收藏操作
// =====================================================

async function startChat(productId, sellerId) {
    if (!currentUser) { showToast('请先登录', 'warning'); navigate('login'); return; }
    
    try {
        showLoading();
        const res = await apiRequest('POST', '/chat/session', { productId, sellerId });
        hideLoading();
        navigate('chat', { id: res.data.session.id });
    } catch (err) {
        hideLoading();
        showToast(err.message, 'error');
    }
}

async function toggleFavorite(productId) {
    if (!currentUser) { showToast('请先登录', 'warning'); navigate('login'); return; }

    try {
        const res = await apiRequest('POST', `/products/${productId}/favorite`);
        const btn = document.getElementById('favBtn');
        if (btn) {
            btn.innerHTML = res.favorited ? '❤️' : '🤍';
            btn.className = res.favorited ? 'btn btn-lg btn-round btn-danger' : 'btn btn-lg btn-round btn-outline';
        }
        showToast(res.message, res.favorited ? 'success' : 'info');
    } catch (err) {
        showToast(err.message, 'error');
    }
}

// =====================================================
// 模态框
// =====================================================

function showModal(html) {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.onclick = (e) => { if (e.target === overlay) closeModal(); };
    overlay.id = 'modalOverlay';
    overlay.innerHTML = `<div class="modal-content">${html}</div>`;
    document.body.appendChild(overlay);
}

function closeModal() {
    const modal = document.getElementById('modalOverlay');
    if (modal) modal.remove();
}

// =====================================================
// 导航栏更新
// =====================================================

function updateNavbar() {
    const navUser = document.getElementById('navUser');
    const loginBtn = document.getElementById('loginBtn');
    const registerBtn = document.getElementById('registerBtn');
    const usernameEl = document.getElementById('navUsername');
    const avatarSm = document.getElementById('userAvatarSmall');

    if (currentUser) {
        navUser.style.display = 'block';
        loginBtn.style.display = 'none';
        registerBtn.style.display = 'none';
        usernameEl.textContent = currentUser.nickname || currentUser.username;
        avatarSm.innerHTML = renderAvatar(currentUser.avatar);
    } else {
        navUser.style.display = 'none';
        loginBtn.style.display = 'inline-block';
        registerBtn.style.display = 'inline-block';
    }
}

// 用户下拉菜单
document.addEventListener('click', (e) => {
    const dropdown = document.getElementById('userDropdown');
    const trigger = document.getElementById('userMenuTrigger');
    if (trigger && trigger.contains(e.target)) {
        dropdown.classList.toggle('show');
    } else if (dropdown) {
        dropdown.classList.remove('show');
    }
});

function handleLogout() {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    currentUser = null;
    disconnectSocket();
    updateNavbar();
    showToast('已退出登录', 'info');
    navigate('home');
    return false;
}

// =====================================================
// 工具函数
// =====================================================

function getTimeAgo(dateStr) {
    if (!dateStr) return '';
    const now = new Date();
    const date = new Date(dateStr);
    const diff = Math.floor((now - date) / 1000);

    if (diff < 60) return '刚刚';
    if (diff < 3600) return `${Math.floor(diff / 60)}分钟前`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}小时前`;
    if (diff < 604800) return `${Math.floor(diff / 86400)}天前`;
    return date.toLocaleDateString('zh-CN');
}

function formatDate(dateStr) {
    if (!dateStr) return '';
    const d = new Date(dateStr);
    return d.toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' });
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}
function renderAvatar(url) {
    // 默认头像路径不显示图片，用 emoji 代替
    if (url && url.startsWith('/uploads/')) {
        return '<img src="' + url + '" alt="头像" class="avatar-img" onerror="this.style.display=\'none\'">';
    }
    return '👤';
}

function renderAvatarSrc(url) {
    if (url && url.startsWith('/')) {
        return url;
    }
    return '';
}


function scrollToTop() {
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function toggleMobileMenu() {
    document.getElementById('navMenu').classList.toggle('open');
}

function closeMobileMenu() {
    const menu = document.getElementById('navMenu');
    if (menu.classList.contains('open')) menu.classList.remove('open');
}

function showHelp() {
    showModal(`
        <div class="modal-title">📖 帮助中心</div>
        <div style="line-height:1.8">
            <p><strong>1. 如何发布商品？</strong><br>登录后点击导航栏「发布」按钮，填写商品信息后提交即可。</p>
            <p><strong>2. 如何联系卖家？</strong><br>在商品详情页点击「联系卖家」按钮，即可通过内置聊天与卖家沟通。</p>
            <p><strong>3. 如何支付？</strong><br>在我的订单中点击「去支付」，当前支持微信支付和模拟支付。</p>
            <p><strong>4. 交易安全提示</strong><br>建议在校内公共场合当面交易，核实商品后再付款。</p>
        </div>
        <button class="btn btn-primary btn-block" onclick="closeModal()" style="margin-top:16px">知道了</button>
    `);
}

function showAbout() {
    showModal(`
        <div class="modal-title">🎓 关于我们</div>
        <div style="line-height:1.8;text-align:center">
            <p style="font-size:48px;margin-bottom:16px">🎓</p>
            <p>校园闲置交易平台 v1.0.0</p>
            <p>专注于校园二手物品交易</p>
            <p style="color:var(--text-secondary);margin-top:16px">支持微信支付 · WebSocket 实时聊天</p>
            <p style="color:var(--text-secondary)">本平台仅供学习交流使用</p>
        </div>
        <button class="btn btn-primary btn-block" onclick="closeModal()" style="margin-top:16px">关闭</button>
    `);
}

// =====================================================
// 初始化
// =====================================================

let initStarted = false;

async function initApp() {
    if (initStarted) return;
    initStarted = true;

    // 检查登录状态
    const token = localStorage.getItem('token');
    const savedUser = localStorage.getItem('user');
    
    if (token && savedUser) {
        try {
            currentUser = JSON.parse(savedUser);
            updateNavbar();
            connectSocket();
        } catch (e) {
            localStorage.removeItem('token');
            localStorage.removeItem('user');
        }
    } else {
        updateNavbar();
    }

    // 解析当前 URL
    const path = window.location.pathname;
    const page = path.split('/')[1] || 'home';
    const params = {};

    // 如果是 /products/:id 或 /chat/:id 类型
    if (page === 'product' || page === 'chat') {
        const id = path.split('/')[2];
        if (id) params.id = parseInt(id);
    }

    // 获取搜索参数
    const searchParams = new URLSearchParams(window.location.search);
    if (searchParams.get('search')) params.query = searchParams.get('search');

    navigate(page, params);

    // 滚动监听 - 显示返回顶部按钮
    window.addEventListener('scroll', () => {
        const btn = document.getElementById('backToTop');
        if (btn) {
            btn.classList.toggle('show', window.scrollY > 300);
        }
    });
}

// DOM 加载完成后初始化
document.addEventListener('DOMContentLoaded', initApp);

// 如果 DOM 已经加载完毕
if (document.readyState === 'complete' || document.readyState === 'interactive') {
    initApp();
}
