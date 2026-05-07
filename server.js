require('dotenv').config();
const express = require('express');
const session = require('express-session');
const mysql = require('mysql2/promise');
const crypto = require('crypto');
const path = require('path');
const multer = require('multer');
const fs = require('fs');

// --- 🛡️ НОВЫЕ МОДУЛИ БЕЗОПАСНОСТИ ---
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const xss = require('xss'); // Очиститель от вирусных скриптов

const uploadDir = path.join(__dirname, 'public', 'uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir);

const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, uploadDir),
    filename: (req, file, cb) => {
        const ext = file.originalname.includes('.') ? '.' + file.originalname.split('.').pop() : '';
        const safeName = Date.now() + '-' + Math.round(Math.random() * 1E9) + ext;
        cb(null, safeName);
    }
});
const upload = multer({ storage: storage, limits: { fileSize: 50 * 1024 * 1024 } });

const app = express();
const PORT = process.env.PORT || 8080;

// --- 🛡️ НАСТРОЙКА БРОНИ (HELMET) ---
// Отключаем CSP, чтобы работали 3D-скины и Tailwind из сторонних источников
app.use(helmet({ contentSecurityPolicy: false }));

// --- 🛡️ ЗАЩИТА ОТ СПАМА И DDOS (RATE LIMIT) ---
// Общий лимит для всех API (максимум 300 запросов за 15 минут с одного IP)
const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, 
    max: 300, 
    message: { error: 'Обнаружена подозрительная активность. Доступ к терминалу временно заблокирован.' }
});

// Жесткий лимит для входа (защита от подбора паролей - 10 попыток за 15 минут)
const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    message: { error: 'Слишком много попыток входа. Система безопасности заблокировала ваш IP на 15 минут.' }
});

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.use(session({
    // 🛡️ Секретный ключ теперь берется из .env, а если его нет - используется сложный
    secret: process.env.SESSION_SECRET || 'Aeronautics-Super-Secr3t-Key-9988!',
    resave: false,
    saveUninitialized: false,
    cookie: { secure: false, maxAge: 1000 * 60 * 60 * 24 }
}));

const pool = mysql.createPool({
    host: process.env.DB_HOST || 'mysql-de.lifehosting.pro',
    user: process.env.DB_USER || 'u5352_J6x1dzmLyt',
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME || 's5352_wqee',
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
});

function verifyAuthMePassword(password, dbHashRaw) {
    if (!dbHashRaw || !dbHashRaw.startsWith('$SHA$')) return false;
    const parts = dbHashRaw.split('$');
    if (parts.length !== 4) return false;
    const salt = parts[2];
    const trueHash = parts[3];
    const passHash = crypto.createHash('sha256').update(password).digest('hex');
    const finalHash = crypto.createHash('sha256').update(passHash + salt).digest('hex');
    return finalHash === trueHash;
}

// Применяем лимитаторы
app.use('/api/', apiLimiter);
app.use('/api/login', loginLimiter);

// --- API МАРШРУТЫ ---

app.post('/api/login', async (req, res) => {
    const { username, password } = req.body;
    if (!username || !password) return res.status(400).json({ error: 'Введите никнейм и пароль' });

    try {
        const [rows] = await pool.execute('SELECT id, username, password FROM authme WHERE username = ?', [username]);
        if (rows.length === 0) return res.status(401).json({ error: 'Инженер не найден' });

        const user = rows[0];
        const isValid = verifyAuthMePassword(password, user.password);

        if (isValid) {
            req.session.userId = user.id;
            req.session.username = user.username;
            res.json({ success: true });
        } else {
            res.status(401).json({ error: 'Неверный ключ дешифровки' });
        }
    } catch (err) {
        res.status(500).json({ error: 'Сбой в машинном отделении' });
    }
});

app.post('/api/logout', (req, res) => {
    req.session.destroy();
    res.clearCookie('connect.sid');
    res.json({ success: true });
});

app.get('/api/profile/me', (req, res) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Not logged in' });
    res.json({ username: req.session.username });
});

app.get('/api/profile', async (req, res) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Нет доступа' });
    try {
        const query = `
            SELECT a.username, a.custom_rank, a.paid_rank, a.reputation, a.discord, a.github, a.telegram, a.tiktok, s.blocks_broken, s.playtime 
            FROM authme a LEFT JOIN player_stats s ON a.username = s.username WHERE a.id = ? LIMIT 1
        `;
        const [rows] = await pool.execute(query, [req.session.userId]);
        if (rows.length === 0) return res.status(404).json({ error: 'Профиль не найден' });
        const u = rows[0];
        const totalSec = u.playtime || 0;
        res.json({
            username: u.username, custom_rank: u.custom_rank, paid_rank: u.paid_rank,
            reputation: u.reputation || 0, blocks_broken: u.blocks_broken || 0,
            playtime: `${Math.floor(totalSec / 3600)} ч ${Math.floor((totalSec % 3600) / 60)} м`,
            discord: u.discord,
            github: u.github,
            telegram: u.telegram,
            tiktok: u.tiktok
        });
    } catch (err) { res.status(500).json({ error: 'Ошибка сервера' }); }
});
// Сохранение социальных сетей
app.post('/api/profile/socials', async (req, res) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Авторизуйтесь' });
    const { discord, github, telegram, tiktok } = req.body;
    
    try {
        await pool.execute(
            'UPDATE authme SET discord = ?, github = ?, telegram = ?, tiktok = ? WHERE id = ?',
            [discord || null, github || null, telegram || null, tiktok || null, req.session.userId]
        );
        res.json({ success: true });
    } catch (err) { 
        res.status(500).json({ error: 'Ошибка сохранения контактов' }); 
    }
});

app.get('/api/news', async (req, res) => {
    try {
        const [news] = await pool.execute('SELECT * FROM news ORDER BY id DESC');
        res.json(news);
    } catch (err) { res.status(500).json({ error: 'Сбой загрузки' }); }
});

app.get('/api/search', async (req, res) => {
    const { query } = req.query;
    if (!query || query.length < 2) return res.json([]);
    try {
        const [rows] = await pool.execute('SELECT username, custom_rank FROM authme WHERE username LIKE ? LIMIT 5', [`%${query}%`]);
        res.json(rows);
    } catch (err) { res.status(500).json({ error: 'Ошибка поиска' }); }
});

app.get('/api/comments/:username', async (req, res) => {
    try {
        const query = `
            SELECT c.comment_text, c.created_at, a.username as author 
            FROM profile_comments c JOIN authme a ON c.author_id = a.id
            JOIN authme p ON c.profile_id = p.id WHERE p.username = ? ORDER BY c.created_at DESC
        `;
        const [rows] = await pool.execute(query, [req.params.username]);
        res.json(rows);
    } catch (err) { res.status(500).json({ error: 'Ошибка загрузки записей' }); }
});

app.post('/api/comments', async (req, res) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Авторизуйтесь' });
    const { targetUsername, text } = req.body;
    
    // ОЧИСТКА ОТ XSS
    const safeText = xss(text);

    try {
        const [users] = await pool.execute('SELECT id FROM authme WHERE username = ?', [targetUsername]);
        if (users.length === 0) return res.status(404).json({ error: 'Цель не найдена' });
        await pool.execute('INSERT INTO profile_comments (profile_id, author_id, comment_text) VALUES (?, ?, ?)',
            [users[0].id, req.session.userId, safeText]);
        res.json({ success: true });
    } catch (err) { res.status(500).json({ error: 'Ошибка записи в журнал' }); }
});

app.get('/api/user/:username', async (req, res) => {
    try {
        const query = `
            SELECT a.username, a.custom_rank, a.paid_rank, a.reputation, a.discord, a.github, a.telegram, a.tiktok, s.blocks_broken, s.playtime 
            FROM authme a LEFT JOIN player_stats s ON a.username = s.username WHERE a.username = ? LIMIT 1
        `;
        const [rows] = await pool.execute(query, [req.params.username]);
        if (rows.length === 0) return res.status(404).json({ error: 'Игрок не найден' });
        const u = rows[0];
        const totalSec = u.playtime || 0;
        res.json({
            username: u.username, custom_rank: u.custom_rank, paid_rank: u.paid_rank,
            reputation: u.reputation || 0, blocks_broken: u.blocks_broken || 0,
            playtime: `${Math.floor(totalSec / 3600)} ч ${Math.floor((totalSec % 3600) / 60)} м`,
            discord: u.discord,
            github: u.github,
            telegram: u.telegram,
            tiktok: u.tiktok
        });
    } catch (err) { res.status(500).json({ error: 'Ошибка сервера' }); }
});

// === ДРУЗЬЯ ===
app.post('/api/friends/request', async (req, res) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Авторизуйтесь' });
    const { targetUsername } = req.body;
    try {
        const [users] = await pool.execute('SELECT id FROM authme WHERE username = ?', [targetUsername]);
        if (users.length === 0) return res.status(404).json({ error: 'Инженер не найден' });
        const targetId = users[0].id;
        if (req.session.userId === targetId) return res.status(400).json({ error: 'Нельзя добавить самого себя' });
        const [existing] = await pool.execute('SELECT * FROM friends WHERE (user_one_id = ? AND user_two_id = ?) OR (user_one_id = ? AND user_two_id = ?)', [req.session.userId, targetId, targetId, req.session.userId]);
        if (existing.length > 0) {
            const rel = existing[0];
            if (rel.status === 'accepted') return res.status(400).json({ error: 'Вы уже друзья' });
            if (rel.user_one_id === targetId) {
                await pool.execute('UPDATE friends SET status = "accepted" WHERE id = ?', [rel.id]);
                return res.json({ success: true, status: 'accepted' });
            } else return res.status(400).json({ error: 'Заявка уже отправлена' });
        }
        await pool.execute('INSERT INTO friends (user_one_id, user_two_id, status) VALUES (?, ?, "pending")', [req.session.userId, targetId]);
        res.json({ success: true, status: 'pending' });
    } catch (err) { res.status(500).json({ error: 'Сбой системы связи' }); }
});

app.get('/api/friends/status/:username', async (req, res) => {
    if (!req.session.userId) return res.json({ status: 'none' });
    try {
        const [users] = await pool.execute('SELECT id FROM authme WHERE username = ?', [req.params.username]);
        if (users.length === 0) return res.json({ status: 'none' });
        const [existing] = await pool.execute('SELECT * FROM friends WHERE (user_one_id = ? AND user_two_id = ?) OR (user_one_id = ? AND user_two_id = ?)', [req.session.userId, users[0].id, users[0].id, req.session.userId]);
        if (existing.length === 0) return res.json({ status: 'none' });
        const rel = existing[0];
        if (rel.status === 'accepted') return res.json({ status: 'friends' });
        if (rel.user_one_id === req.session.userId) return res.json({ status: 'sent_request' });
        return res.json({ status: 'received_request' });
    } catch (err) { res.status(500).json({ error: 'Ошибка БД' }); }
});

app.get('/api/friends/list', async (req, res) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Нет доступа' });
    try {
        const query = `
            SELECT a.username, a.custom_rank FROM friends f
            JOIN authme a ON (f.user_one_id = a.id OR f.user_two_id = a.id)
            WHERE (f.user_one_id = ? OR f.user_two_id = ?) AND a.id != ? AND f.status = 'accepted'
        `;
        const [rows] = await pool.execute(query, [req.session.userId, req.session.userId, req.session.userId]);
        res.json(rows);
    } catch (err) { res.status(500).json({ error: 'Ошибка загрузки контактов' }); }
});

// === СООБЩЕНИЯ ===
// Получение последнего входящего сообщения для сканера уведомлений
app.get('/api/messages/latest', async (req, res) => {
    if (!req.session.userId) return res.json(null);
    try {
        const query = `
            SELECT m.id, a.username as sender_name 
            FROM direct_messages m
            JOIN authme a ON m.sender_id = a.id
            WHERE m.receiver_id = ? 
            ORDER BY m.created_at DESC LIMIT 1
        `;
        const [rows] = await pool.execute(query, [req.session.userId]);
        
        if (rows.length > 0) {
            res.json(rows[0]);
        } else {
            res.json(null);
        }
    } catch (err) { 
        res.status(500).json({ error: 'Ошибка БД' }); 
    }
});

app.post('/api/messages/send', upload.single('file'), async (req, res) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Авторизуйтесь' });
    const { receiverUsername, text } = req.body;
    
    // 🛡️ ОЧИСТКА ОТ XSS
    const safeText = text ? xss(text) : '';

    try {
        const [users] = await pool.execute('SELECT id FROM authme WHERE username = ?', [receiverUsername]);
        if (users.length === 0) return res.status(404).json({ error: 'Адресат не найден' });
        let fileUrl = null, fileType = null;
        if (req.file) {
            fileUrl = '/uploads/' + req.file.filename;
            if (req.file.mimetype.startsWith('image/')) fileType = 'image';
            else if (req.file.mimetype.startsWith('audio/')) fileType = 'audio';
            else if (req.file.mimetype.startsWith('video/')) fileType = 'video';
            else fileType = 'file';
        }
        await pool.execute('INSERT INTO direct_messages (sender_id, receiver_id, message_text, file_url, file_type) VALUES (?, ?, ?, ?, ?)',
            [req.session.userId, users[0].id, safeText, fileUrl, fileType]);
        res.json({ success: true });
    } catch (err) { res.status(500).json({ error: 'Ошибка отправки сигнала' }); }
});

app.get('/api/messages/history/:username', async (req, res) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Нет доступа' });
    try {
        const [users] = await pool.execute('SELECT id FROM authme WHERE username = ?', [req.params.username]);
        if (users.length === 0) return res.status(404).json({ error: 'Игрок не найден' });
        const query = `
            SELECT m.*, s.username as sender_name FROM direct_messages m
            JOIN authme s ON m.sender_id = s.id
            WHERE (sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?) ORDER BY created_at ASC
        `;
        const [rows] = await pool.execute(query, [req.session.userId, users[0].id, users[0].id, req.session.userId]);
        res.json(rows);
    } catch (err) { res.status(500).json({ error: 'Ошибка загрузки архива' }); }
});

app.delete('/api/messages/:id', async (req, res) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Доступ закрыт' });
    try {
        await pool.execute('DELETE FROM direct_messages WHERE id = ? AND sender_id = ?', [req.params.id, req.session.userId]);
        res.json({ success: true });
    } catch (err) { res.status(500).json({ error: 'Сбой БД' }); }
});

app.put('/api/messages/:id', async (req, res) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Доступ закрыт' });
    // 🛡️ ОЧИСТКА ОТ XSS
    const safeText = req.body.newText ? xss(req.body.newText) : '';
    try {
        await pool.execute('UPDATE direct_messages SET message_text = ? WHERE id = ? AND sender_id = ?', 
            [safeText + ' (изменено)', req.params.id, req.session.userId]);
        res.json({ success: true });
    } catch (err) { res.status(500).json({ error: 'Сбой БД' }); }
});

app.post('/api/messages/sticker', async (req, res) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Авторизуйтесь' });
    try {
        const [users] = await pool.execute('SELECT id FROM authme WHERE username = ?', [req.body.receiverUsername]);
        if (users.length === 0) return res.status(404).json({ error: 'Адресат не найден' });
        await pool.execute('INSERT INTO direct_messages (sender_id, receiver_id, message_text, file_url, file_type) VALUES (?, ?, "", ?, "sticker")',
            [req.session.userId, users[0].id, `/stickers/${req.body.stickerName}`]);
        res.json({ success: true });
    } catch (err) { res.status(500).json({ error: 'Сбой отправки' }); }
});

// === ГРУППЫ ===
app.post('/api/groups/create', async (req, res) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Авторизуйтесь' });
    const name = req.body.name ? xss(req.body.name) : '';
    if (!name) return res.status(400).json({ error: 'Имя группы не может быть пустым' });
    try {
        const [result] = await pool.execute('INSERT INTO chat_groups (name, owner_id) VALUES (?, ?)', [name, req.session.userId]);
        await pool.execute('INSERT INTO group_members (group_id, user_id) VALUES (?, ?)', [result.insertId, req.session.userId]);
        res.json({ success: true, groupId: result.insertId });
    } catch (err) { res.status(500).json({ error: 'Ошибка создания радиоузла' }); }
});

app.get('/api/groups/list', async (req, res) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Авторизуйтесь' });
    try {
        const [groups] = await pool.execute('SELECT cg.id, cg.name, cg.owner_id FROM chat_groups cg JOIN group_members gm ON cg.id = gm.group_id WHERE gm.user_id = ?', [req.session.userId]);
        res.json(groups);
    } catch (err) { res.status(500).json({ error: 'Ошибка загрузки узлов' }); }
});

app.post('/api/groups/add', async (req, res) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Авторизуйтесь' });
    try {
        const [users] = await pool.execute('SELECT id FROM authme WHERE username = ?', [req.body.username]);
        if (users.length === 0) return res.status(404).json({ error: 'Инженер не найден' });
        await pool.execute('INSERT IGNORE INTO group_members (group_id, user_id) VALUES (?, ?)', [req.body.groupId, users[0].id]);
        res.json({ success: true });
    } catch (err) { res.status(500).json({ error: 'Ошибка вербовки' }); }
});

app.post('/api/groups/send', upload.single('file'), async (req, res) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Авторизуйтесь' });
    // 🛡️ ОЧИСТКА ОТ XSS
    const safeText = req.body.text ? xss(req.body.text) : '';
    let fileUrl = null, fileType = null;
    if (req.file) {
        fileUrl = '/uploads/' + req.file.filename;
        if (req.file.mimetype.startsWith('image/')) fileType = 'image';
        else if (req.file.mimetype.startsWith('audio/')) fileType = 'audio';
        else if (req.file.mimetype.startsWith('video/')) fileType = 'video';
        else fileType = 'file';
    } else if (req.body.stickerName) {
        fileUrl = '/stickers/' + req.body.stickerName; fileType = 'sticker';
    }
    try {
        await pool.execute('INSERT INTO group_messages (group_id, sender_id, message_text, file_url, file_type) VALUES (?, ?, ?, ?, ?)',
            [req.body.groupId, req.session.userId, safeText, fileUrl, fileType]);
        res.json({ success: true });
    } catch (err) { res.status(500).json({ error: 'Сбой передачи сигнала' }); }
});

app.get('/api/groups/history/:groupId', async (req, res) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Авторизуйтесь' });
    try {
        const [messages] = await pool.execute('SELECT gm.*, a.username as sender_name FROM group_messages gm JOIN authme a ON gm.sender_id = a.id WHERE gm.group_id = ? ORDER BY gm.created_at ASC', [req.params.groupId]);
        res.json(messages);
    } catch (err) { res.status(500).json({ error: 'Сбой чтения архива' }); }
});

// === КОНТРАКТЫ ===
app.get('/api/contracts', async (req, res) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Авторизуйтесь' });
    try {
        const [contracts] = await pool.execute("SELECT * FROM contracts ORDER BY FIELD(status, 'open', 'in_progress', 'completed'), created_at DESC");
        res.json(contracts);
    } catch (err) { res.status(500).json({ error: 'Ошибка чтения доски' }); }
});

app.post('/api/contracts/create', async (req, res) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Авторизуйтесь' });
    // 🛡️ ОЧИСТКА ОТ XSS
    const safeTitle = xss(req.body.title);
    const safeDesc = xss(req.body.description);
    const safeReward = req.body.reward ? xss(req.body.reward) : 'Уважение Цеха';

    try {
        const [users] = await pool.execute('SELECT username FROM authme WHERE id = ?', [req.session.userId]);
        if (users.length === 0) return res.status(404).json({ error: 'Инженер не найден' });
        await pool.execute('INSERT INTO contracts (title, description, reward, creator_name) VALUES (?, ?, ?, ?)',
            [safeTitle, safeDesc, safeReward, users[0].username]);
        res.json({ success: true });
    } catch (err) { res.status(500).json({ error: 'Сбой публикации контракта' }); }
});

app.put('/api/contracts/:id/take', async (req, res) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Авторизуйтесь' });
    try {
        const [users] = await pool.execute('SELECT username FROM authme WHERE id = ?', [req.session.userId]);
        await pool.execute('UPDATE contracts SET status = "in_progress", assignee_name = ? WHERE id = ? AND status = "open"', [users[0].username, req.params.id]);
        res.json({ success: true });
    } catch (err) { res.status(500).json({ error: 'Сбой принятия контракта' }); }
});

app.put('/api/contracts/:id/complete', async (req, res) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Авторизуйтесь' });
    try {
        const [users] = await pool.execute('SELECT username FROM authme WHERE id = ?', [req.session.userId]);
        await pool.execute('UPDATE contracts SET status = "completed" WHERE id = ? AND (assignee_name = ? OR creator_name = ?)', [req.params.id, users[0].username, users[0].username]);
        res.json({ success: true });
    } catch (err) { res.status(500).json({ error: 'Сбой закрытия контракта' }); }
});

app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Aeronautics] Бронированный инженерный пульт запущен на порту ${PORT} (0.0.0.0)`);
});