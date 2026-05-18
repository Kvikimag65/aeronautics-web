// Загрузка переменных окружения из файла .env
require('dotenv').config();
const express = require('express');
const session = require('express-session');
const mysql = require('mysql2/promise');
const crypto = require('crypto');
const path = require('path');
const multer = require('multer');
const fs = require('fs');

// Модули безопасности
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const xss = require('xss'); // Модуль для очистки от XSS-атак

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

// Настройка Helmet для защиты HTTP-заголовков. CSP отключен для совместимости с внешними ресурсами.
app.use(helmet({ contentSecurityPolicy: false }));

// Настройка Rate Limit для защиты от спама и DDoS.
const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 300,
    message: { error: 'Обнаружена подозрительная активность. Доступ к терминалу временно заблокирован.' }
});

const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    message: { error: 'Слишком много попыток входа. Система безопасности заблокировала ваш IP на 15 минут.' }
});

// Парсинг JSON-тела запросов
app.use(express.json());
// ПРАВКА 1: Учим сервер понимать данные из HTML-форм (URL-encoded)
app.use(express.urlencoded({ extended: true }));
// Отдача статических файлов со скрытием .html
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

// Настройка сессий
app.use(session({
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

// Функция для верификации паролей AuthMe (использует SHA256 с солью)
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

// Применение лимитов к API-маршрутам
app.use('/api/', apiLimiter);
app.use('/api/login', loginLimiter);

// API-маршрут для входа пользователя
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

// API-маршрут для выхода пользователя
app.post('/api/logout', (req, res) => {
    req.session.destroy();
    res.clearCookie('connect.sid');
    res.json({ success: true });
});

// API-маршрут для получения информации о текущем залогиненном пользователе
app.get('/api/profile/me', (req, res) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Not logged in' });
    res.json({ username: req.session.username });
});

app.get('/api/profile', async (req, res) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Нет доступа' });
    try {
        const query = `
            SELECT a.username, a.custom_rank, a.paid_rank, a.reputation, a.balance, a.discord, a.github, a.telegram, a.tiktok, s.blocks_broken, s.playtime 
            FROM authme a LEFT JOIN player_stats s ON a.username = s.username WHERE a.id = ? LIMIT 1
        `;
        const [rows] = await pool.execute(query, [req.session.userId]);
        if (rows.length === 0) return res.status(404).json({ error: 'Профиль не найден' });
        const u = rows[0];
        const totalSec = u.playtime || 0;
        res.json({
            username: u.username, custom_rank: u.custom_rank, paid_rank: u.paid_rank,
            reputation: u.reputation || 0, balance: u.balance || 0, blocks_broken: u.blocks_broken || 0,
            playtime: `${Math.floor(totalSec / 3600)} ч ${Math.floor((totalSec % 3600) / 60)} м`,
            discord: u.discord,
            github: u.github,
            telegram: u.telegram,
            tiktok: u.tiktok
        });
    } catch (err) { res.status(500).json({ error: 'Ошибка сервера' }); }
});

// API-маршрут для сохранения ссылок на социальные сети пользователя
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

// API-маршрут для получения новостей
app.get('/api/news', async (req, res) => {
    try {
        const [news] = await pool.execute('SELECT * FROM news ORDER BY id DESC');
        res.json(news);
    } catch (err) { res.status(500).json({ error: 'Сбой загрузки' }); }
});

// API-маршрут для поиска пользователей по никнейму
app.get('/api/search', async (req, res) => {
    const { query } = req.query;
    if (!query || query.length < 2) return res.json([]);
    try {
        const [rows] = await pool.execute('SELECT username, custom_rank FROM authme WHERE username LIKE ? LIMIT 5', [`%${query}%`]);
        res.json(rows);
    } catch (err) { res.status(500).json({ error: 'Ошибка поиска' }); }
});

app.get('/api/user/:username', async (req, res) => {
    try {
        const query = `
            SELECT a.username, a.custom_rank, a.paid_rank, a.reputation, a.balance, a.discord, a.github, a.telegram, a.tiktok, s.blocks_broken, s.playtime 
            FROM authme a LEFT JOIN player_stats s ON a.username = s.username WHERE a.username = ? LIMIT 1
        `;
        const [rows] = await pool.execute(query, [req.params.username]);
        if (rows.length === 0) return res.status(404).json({ error: 'Игрок не найден' });
        const u = rows[0];
        const totalSec = u.playtime || 0;
        res.json({
            username: u.username, custom_rank: u.custom_rank, paid_rank: u.paid_rank,
            reputation: u.reputation || 0, balance: u.balance || 0, blocks_broken: u.blocks_broken || 0,
            playtime: `${Math.floor(totalSec / 3600)} ч ${Math.floor((totalSec % 3600) / 60)} м`,
            discord: u.discord,
            github: u.github,
            telegram: u.telegram,
            tiktok: u.tiktok
        });
    } catch (err) { res.status(500).json({ error: 'Ошибка сервера' }); }
});
// API-маршрут для добавления комментария к профилю пользователя
app.post('/api/comments', async (req, res) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Авторизуйтесь' });
    const { targetUsername, text } = req.body;
    const safeText = xss(text);

    try {
        const [users] = await pool.execute('SELECT id FROM authme WHERE username = ?', [targetUsername]);
        if (users.length === 0) return res.status(404).json({ error: 'Цель не найдена' });
        await pool.execute('INSERT INTO profile_comments (profile_id, author_id, comment_text) VALUES (?, ?, ?)',
            [users[0].id, req.session.userId, safeText]);
        res.json({ success: true });
    } catch (err) { res.status(500).json({ error: 'Ошибка записи в журнал' }); }
});

// API-маршрут для получения публичной информации о профиле другого пользователя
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

// API-маршрут для отправки запроса на добавление в друзья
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

// API-маршрут для проверки статуса дружбы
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

// API-маршрут для получения списка друзей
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

// API-маршрут для уведомлений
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

// --- ДОСКА ПОЧЕТА (Топ инженеров) ---
app.get('/api/leaderboard', async (req, res) => {
    try {
        const query = `
            SELECT a.username, a.reputation, s.playtime 
            FROM authme a 
            LEFT JOIN player_stats s ON a.username = s.username 
            ORDER BY s.playtime DESC 
            LIMIT 5
        `;
        const [rows] = await pool.execute(query);

        const leaderboard = rows.map(u => ({
            username: u.username,
            reputation: u.reputation || 0,
            hours: Math.floor((u.playtime || 0) / 3600)
        }));

        res.json(leaderboard);
    } catch (err) {
        res.status(500).json({ error: 'Ошибка базы данных' });
    }
});

// API-маршрут для отправки личного сообщения
app.post('/api/messages/send', upload.single('file'), async (req, res) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Авторизуйтесь' });
    const { receiverUsername, text } = req.body;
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

// ==========================================
// ЕЖЕНЕДЕЛЬНЫЕ КВОТЫ (ЗАДАНИЯ)
// ==========================================
app.post('/api/quota/claim', async (req, res) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Авторизуйтесь' });
    try {
        const [users] = await pool.execute('SELECT username, weekly_quota_claimed FROM authme WHERE id = ?', [req.session.userId]);
        if (users.length === 0) return res.status(404).json({ error: 'Инженер не найден' });

        // 1. Проверяем, не брал ли он квоту
        if (users[0].weekly_quota_claimed) {
            return res.status(400).json({ error: 'Квота на этой неделе уже получена!' });
        }

        // 2. Проверяем статистику (выполнил ли он условие: 1 час в игре)
        const [stats] = await pool.execute('SELECT playtime FROM player_stats WHERE username = ?', [users[0].username]);
        if (stats.length === 0 || stats[0].playtime < 3600) {
            return res.status(400).json({ error: 'Условие не выполнено: Отработайте минимум 1 час в Цеху!' });
        }

        // 3. Выдаем награду и ставим галочку
        await pool.execute('UPDATE authme SET balance = balance + 500, weekly_quota_claimed = TRUE WHERE id = ?', [req.session.userId]);
        res.json({ success: true });
    } catch (err) { res.status(500).json({ error: 'Сбой выдачи квоты' }); }
});

// === КОНТРАКТЫ (СМАРТ-СИСТЕМА И ЭСКРОУ) ===

app.get('/api/contracts', async (req, res) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Авторизуйтесь' });
    try {
        const [contracts] = await pool.execute("SELECT * FROM contracts ORDER BY FIELD(status, 'open', 'in_progress', 'review', 'completed'), created_at DESC");
        res.json(contracts);
    } catch (err) { res.status(500).json({ error: 'Ошибка чтения доски' }); }
});

// СОЗДАНИЕ: Списание шекелей
app.post('/api/contracts/create', async (req, res) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Авторизуйтесь' });

    const safeTitle = xss(req.body.title);
    const safeDesc = xss(req.body.description);
    const safeReward = req.body.reward ? xss(req.body.reward) : 'Уважение Цеха';
    const price = parseInt(req.body.price) || 0;
    const deadlineHours = parseInt(req.body.deadline_hours) || 24;

    try {
        const [users] = await pool.execute('SELECT username, balance, reputation FROM authme WHERE id = ?', [req.session.userId]);
        if (users.length === 0) return res.status(404).json({ error: 'Инженер не найден' });

        // Проверяем и списываем шекели
        if (users[0].balance < price) return res.status(400).json({ error: 'Недостаточно шекелей на счете!' });

        await pool.execute('UPDATE authme SET balance = balance - ? WHERE id = ?', [price, req.session.userId]);
        await pool.execute('INSERT INTO contracts (title, description, reward, price, deadline_hours, creator_name) VALUES (?, ?, ?, ?, ?, ?)',
            [safeTitle, safeDesc, safeReward, price, deadlineHours, users[0].username]);

        res.json({ success: true });
    } catch (err) {
        console.error("ОШИБКА СОЗДАНИЯ КОНТРАКТА:", err);
        res.status(500).json({ error: 'Сбой публикации контракта' });
    }
});

// ВЗЯТЬ В РАБОТУ: Запуск таймера
app.put('/api/contracts/:id/take', async (req, res) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Авторизуйтесь' });
    try {
        const [users] = await pool.execute('SELECT username FROM authme WHERE id = ?', [req.session.userId]);
        await pool.execute('UPDATE contracts SET status = "in_progress", assignee_name = ?, accepted_at = CURRENT_TIMESTAMP WHERE id = ? AND status = "open"', [users[0].username, req.params.id]);
        res.json({ success: true });
    } catch (err) { res.status(500).json({ error: 'Сбой принятия контракта' }); }
});

// СДАТЬ НА ПРОВЕРКУ (Фиксируем время, чтобы таймер остановился)
app.put('/api/contracts/:id/review', async (req, res) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Авторизуйтесь' });
    try {
        const [users] = await pool.execute('SELECT username FROM authme WHERE id = ?', [req.session.userId]);
        // Записываем CURRENT_TIMESTAMP в reviewed_at
        await pool.execute('UPDATE contracts SET status = "review", reviewed_at = CURRENT_TIMESTAMP WHERE id = ? AND assignee_name = ? AND status = "in_progress"', [req.params.id, users[0].username]);
        res.json({ success: true });
    } catch (err) {
        console.error("ОШИБКА ОТПРАВКИ НА ПРОВЕРКУ:", err);
        res.status(500).json({ error: 'Сбой отправки на проверку' });
    }
});

// ПРИНЯТЬ РАБОТУ (Успех): Выплата шекелей и репутации
app.put('/api/contracts/:id/approve', async (req, res) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Авторизуйтесь' });
    const rating = parseInt(req.body.rating) || 5;

    try {
        const [users] = await pool.execute('SELECT username FROM authme WHERE id = ?', [req.session.userId]);
        const creatorName = users[0].username;

        const [contracts] = await pool.execute('SELECT * FROM contracts WHERE id = ? AND creator_name = ? AND status = "review"', [req.params.id, creatorName]);
        if (contracts.length === 0) return res.status(403).json({ error: 'Нет прав или неверный статус' });

        const contract = contracts[0];
        const assignee = contract.assignee_name;

        const [executors] = await pool.execute('SELECT reputation, penalty_step FROM authme WHERE username = ?', [assignee]);
        if (executors.length === 0) return res.status(404).json({ error: 'Исполнитель не найден' });

        let currentRep = executors[0].reputation || 0;
        let currentPenalty = executors[0].penalty_step || 5;

        // Безопасный расчет дедлайна
        let isLate = false;
        if (contract.accepted_at) {
            // Берем время сдачи. Если его нет (старый контракт) - берем текущее время
            const endTime = contract.reviewed_at ? new Date(contract.reviewed_at).getTime() : Date.now();
            const hoursTaken = (endTime - new Date(contract.accepted_at).getTime()) / (1000 * 60 * 60);
            isLate = hoursTaken > (contract.deadline_hours || 24);
        }

        if (isLate) currentRep = Math.max(-50, currentRep - 5); // Штраф за просрочку

        const newRep = Math.min(50, currentRep + rating);
        const newPenalty = Math.max(5, currentPenalty - 5); // Снижаем шаг штрафа

        // Встроенная математика бонусов корпорации
        let bonusMulti = 0;
        if (newRep >= 50) bonusMulti = 0.15;
        else if (newRep >= 40) bonusMulti = 0.12;
        else if (newRep >= 30) bonusMulti = 0.10;
        else if (newRep >= 20) bonusMulti = 0.05;
        else if (newRep >= 10) bonusMulti = 0.02;
        else if (newRep <= -50) bonusMulti = -0.20;
        else if (newRep <= -40) bonusMulti = -0.15;
        else if (newRep <= -30) bonusMulti = -0.12;
        else if (newRep <= -20) bonusMulti = -0.10;
        else if (newRep <= -5) bonusMulti = -0.02;

        const payout = Math.floor((contract.price || 0) * (1 + bonusMulti));

        await pool.execute('UPDATE contracts SET status = "completed", rating = ? WHERE id = ?', [rating, contract.id]);
        await pool.execute('UPDATE authme SET reputation = ?, penalty_step = ?, balance = balance + ? WHERE username = ?', [newRep, newPenalty, payout, assignee]);

        res.json({ success: true, isLate });
    } catch (err) {
        console.error("ОШИБКА ПРИЕМКИ КОНТРАКТА:", err);
        res.status(500).json({ error: 'Сбой принятия контракта' });
    }
});

// ОТКЛОНИТЬ РАБОТУ (Брак / Обман): Штраф и возврат средств
app.put('/api/contracts/:id/reject', async (req, res) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Авторизуйтесь' });
    try {
        const [users] = await pool.execute('SELECT username FROM authme WHERE id = ?', [req.session.userId]);
        const creatorName = users[0].username;

        const [contracts] = await pool.execute('SELECT * FROM contracts WHERE id = ? AND creator_name = ? AND status = "review"', [req.params.id, creatorName]);
        if (contracts.length === 0) return res.status(403).json({ error: 'Нет прав' });

        const contract = contracts[0];
        const assignee = contract.assignee_name;

        const [executors] = await pool.execute('SELECT reputation, penalty_step FROM authme WHERE username = ?', [assignee]);
        let currentRep = executors[0] ? (executors[0].reputation || 0) : 0;
        let currentPenalty = executors[0] ? (executors[0].penalty_step || 5) : 5;

        // Жесткий штраф в геометрической прогрессии
        const newRep = Math.max(-50, currentRep - currentPenalty);
        const newPenalty = Math.min(20, currentPenalty + 5);

        // Возвращаем контракт в открытые, возвращаем шекели заказчику
        await pool.execute('UPDATE contracts SET status = "open", assignee_name = NULL, accepted_at = NULL WHERE id = ?', [contract.id]);
        await pool.execute('UPDATE authme SET reputation = ?, penalty_step = ? WHERE username = ?', [newRep, newPenalty, assignee]);
        await pool.execute('UPDATE authme SET balance = balance + ? WHERE username = ?', [contract.price || 0, creatorName]);

        res.json({ success: true });
    } catch (err) {
        console.error("ОШИБКА ОТКЛОНЕНИЯ КОНТРАКТА:", err);
        res.status(500).json({ error: 'Сбой отклонения контракта' });
    }
});

// ==========================================
// БОРТОВОЙ ЖУРНАЛ (ВОССТАНОВЛЕНИЕ КОММЕНТАРИЕВ)
// ==========================================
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
    const safeText = text ? xss(text) : ''; // Защита от хакеров
    try {
        const [users] = await pool.execute('SELECT id FROM authme WHERE username = ?', [targetUsername]);
        if (users.length === 0) return res.status(404).json({ error: 'Цель не найдена' });
        await pool.execute('INSERT INTO profile_comments (profile_id, author_id, comment_text) VALUES (?, ?, ?)',
            [users[0].id, req.session.userId, safeText]);
        res.json({ success: true });
    } catch (err) { res.status(500).json({ error: 'Ошибка записи в журнал' }); }
});

// ==========================================
// СКЛАД И РЫНОК (ТОРГОВАЯ ПЛОЩАДКА)
// ==========================================
app.get('/api/market', async (req, res) => {
    try {
        const [items] = await pool.execute('SELECT * FROM market_items ORDER BY created_at DESC');
        res.json(items);
    } catch (err) { res.status(500).json({ error: 'Сбой загрузки товаров' }); }
});

// ==========================================
// СЕКРЕТНЫЙ ТЕРМИНАЛ (АДМИН-ПАНЕЛЬ)
// ==========================================

// 1. Промежуточный слой (Middleware) - Абсолютная защита
const requireAdmin = async (req, res, next) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Авторизуйтесь' });
    try {
        const [users] = await pool.execute('SELECT is_admin FROM authme WHERE id = ?', [req.session.userId]);
        // Если игрока нет или is_admin равен 0 (false) - рубим соединение!
        if (users.length === 0 || !users[0].is_admin) {
            return res.status(403).json({ error: 'НЕСАНКЦИОНИРОВАННЫЙ ДОСТУП' });
        }
        next(); // Пропускаем дальше, если это Админ
    } catch (err) { res.status(500).json({ error: 'Сбой БД' }); }
};

// 2. Шлюз проверки (Пускать ли на страницу?)
app.get('/api/admin/check', requireAdmin, (req, res) => {
    res.json({ success: true });
});

// 3. Получить досье на всех инженеров
app.get('/api/admin/users', requireAdmin, async (req, res) => {
    try {
        const [users] = await pool.execute('SELECT id, username, balance, reputation, custom_rank, is_admin FROM authme ORDER BY id DESC');
        res.json(users);
    } catch (err) { res.status(500).json({ error: 'Ошибка БД' }); }
});

// 4. Инструмент Бога (Изменить данные любого игрока)
app.post('/api/admin/users/update', requireAdmin, async (req, res) => {
    const { username, balance, reputation, custom_rank } = req.body;
    try {
        await pool.execute(
            'UPDATE authme SET balance = ?, reputation = ?, custom_rank = ? WHERE username = ?',
            [parseInt(balance) || 0, parseInt(reputation) || 0, custom_rank || null, username]
        );
        res.json({ success: true });
    } catch (err) { res.status(500).json({ error: 'Ошибка обновления' }); }
});
// ==========================================
// ДЕПАРТАМЕНТ ЭКОНОМИКИ (НАЛОГИ И ПЕНСИИ)
// ==========================================

async function processEconomyCycle() {
    console.log('[ЭКОНОМИКА] Инициализация финансового цикла...');
    const connection = await pool.getConnection();
    try {
        await connection.beginTransaction();

        // 1. СБОР НАЛОГОВ (5% со всех балансов, где больше 100 шекелей)
        // Защищаем бедных инженеров (у кого < 100 ¤ налог не берем)
        await connection.execute('UPDATE authme SET balance = balance - FLOOR(balance * 0.05) WHERE balance > 100');

        // 2. ВЫПЛАТА ПЕНСИЙ И ЗАРПЛАТ
        // Формула: 50 базовых шекелей + (Репутация * 2). 
        // Пример: Игрок с репутацией 50 получит 150 ¤. Бракодел с репутацией -30 получит 0 ¤.
        const [users] = await connection.execute('SELECT id, username, reputation FROM authme');
        for (let u of users) {
            let rep = u.reputation || 0;
            let pension = 50 + (rep * 2);
            if (pension < 0) pension = 0; // Не забираем деньги, если пенсия в минусе

            if (pension > 0) {
                await connection.execute('UPDATE authme SET balance = balance + ? WHERE id = ?', [pension, u.id]);
            }
        }

        // СБРОС ЕЖЕНЕДЕЛЬНЫХ КВОТ (Чтобы игроки могли взять задание заново)
        await connection.execute('UPDATE authme SET weekly_quota_claimed = FALSE');

        await connection.commit();
        console.log('[ЭКОНОМИКА] УСПЕХ: Налоги собраны, пенсии выплачены.');
        return true;
    } catch (err) {
        await connection.rollback();
        console.error('[ЭКОНОМИКА] КРИТИЧЕСКИЙ СБОЙ:', err);
        return false;
    } finally {
        connection.release();
    }
}

// Запускаем автоматический цикл каждые 4 часа 40 минут (280 минут * 60 сек * 1000 мс)
setInterval(processEconomyCycle, 280 * 60 * 1000);

// Ручной шлюз для Главного Инженера (Кнопка в Админке)
app.post('/api/admin/economy/trigger', requireAdmin, async (req, res) => {
    const success = await processEconomyCycle();
    if (success) res.json({ success: true });
    else res.status(500).json({ error: 'Сбой финансового цикла' });
});

// Запуск сервера Express
app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Aeronautics] Бронированный инженерный пульт запущен на порту ${PORT} (0.0.0.0)`);
});
// --- ЭНДПОИНТЫ ДЛЯ ИГРОВОГО ТЕРМИНАЛА ---
// ==========================================
// ПУБЛИКАЦИЯ И ПОКУПКА ТОВАРОВ
// ==========================================

// 1. Публикация нового товара на Складе
app.post('/api/market/publish', upload.single('file'), async (req, res) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Авторизуйтесь' });
    if (!req.file) return res.status(400).json({ error: 'Файл чертежа не прикреплен' });

    const { title, description, price, category } = req.body;
    const safeTitle = xss(title);
    const safeDesc = xss(description);
    const itemPrice = parseInt(price) || 0;
    const safeCategory = category || 'other';
    const fileUrl = '/uploads/' + req.file.filename;

    try {
        const [users] = await pool.execute('SELECT username FROM authme WHERE id = ?', [req.session.userId]);
        if (users.length === 0) return res.status(404).json({ error: 'Инженер не найден' });

        await pool.execute(
            'INSERT INTO market_items (seller_name, title, description, price, file_url, category) VALUES (?, ?, ?, ?, ?, ?)',
            [users[0].username, safeTitle, safeDesc, itemPrice, fileUrl, safeCategory]
        );
        res.json({ success: true });
    } catch (err) { res.status(500).json({ error: 'Ошибка публикации товара' }); }
});

// 2. Покупка (скачивание) товара с безопасной транзакцией
app.post('/api/market/buy/:id', async (req, res) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Авторизуйтесь' });

    // Открываем защищенную транзакцию (чтобы не было дюпа шекелей при сбоях)
    const connection = await pool.getConnection();
    try {
        await connection.beginTransaction();

        // Получаем информацию о товаре
        const [items] = await connection.execute('SELECT * FROM market_items WHERE id = ?', [req.params.id]);
        if (items.length === 0) throw new Error('Чертеж не найден');
        const item = items[0];

        // Получаем кошелек покупателя
        const [buyers] = await connection.execute('SELECT username, balance FROM authme WHERE id = ?', [req.session.userId]);
        const buyer = buyers[0];

        // Логика оплаты
        if (item.price > 0) {
            if (buyer.username === item.seller_name) throw new Error('Это ваш собственный товар');
            if (buyer.balance < item.price) throw new Error('Недостаточно шекелей на балансе');

            // Списываем шекели у покупателя
            await connection.execute('UPDATE authme SET balance = balance - ? WHERE id = ?', [item.price, req.session.userId]);

            // Начисляем шекели продавцу (минус 5% налог Корпорации)
            const tax = Math.floor(item.price * 0.05);
            const sellerIncome = item.price - tax;
            await connection.execute('UPDATE authme SET balance = balance + ? WHERE username = ?', [sellerIncome, item.seller_name]);
        }

        // Увеличиваем счетчик скачиваний
        await connection.execute('UPDATE market_items SET downloads = downloads + 1 WHERE id = ?', [item.id]);

        // Успех! Сохраняем переводы и отдаем файл
        await connection.commit();
        res.json({ success: true, file_url: item.file_url });
    } catch (err) {
        await connection.rollback(); // Если ошибка - возвращаем деньги
        res.status(400).json({ error: err.message || 'Сбой торговой операции' });
    } finally {
        connection.release();
    }
});

// ==========================================
// 1. Получение последних 5 сообщений для конкретного пользователя (без сессии)
app.get('/api/ingame/messages/:username', async (req, res) => {
    const targetUser = req.params.username;
    try {
        // Берем последние 5 сообщений, где пользователь отправитель или получатель
        const [msgs] = await pool.execute(
            'SELECT sender_name, message_text, created_at FROM messages WHERE receiver_name = ? OR sender_name = ? ORDER BY created_at DESC LIMIT 5',
            [targetUser, targetUser]
        );
        res.json(msgs.reverse()); // Возвращаем в хронологическом порядке
    } catch (err) {
        res.status(500).json({ error: 'Ошибка базы данных' });
    }
});

// 2. Отправка сообщения из игры (упрощенная)
app.post('/api/ingame/send', express.json(), async (req, res) => {
    const { sender, receiver, text } = req.body;
    if (!sender || !receiver || !text) return res.status(400).json({ error: 'Данные не полны' });

    try {
        await pool.execute(
            'INSERT INTO messages (sender_name, receiver_name, message_text) VALUES (?, ?, ?)',
            [sender, receiver, text]
        );
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: 'Ошибка отправки' });
    }
});

async function checkAuth() {
    try {
        const res = await fetch('/api/profile/me');
        const authSection = document.getElementById('auth-section');
        const mobileAuthSection = document.getElementById('mobile-auth-section'); // Ловим мобильный блок

        if (res.ok) {
            const user = await res.json();

            const loggedInHtml = `
                        <div class="flex items-center gap-3">
                            <span class="text-[10px] text-gray-500 uppercase font-bold hidden md:inline">Позывной:</span>
                            <a href="profile.html" class="crt-text font-bold text-xs uppercase hover:underline flex items-center gap-2">
                                <img src="https://mc-heads.net/avatar/${user.username}/24" class="w-6 h-6 rounded border border-yellow-700" alt="avatar">
                                ${user.username}
                            </a>
                            <button onclick="logout()" class="text-gray-600 hover:text-red-500 transition-colors ml-2"><i class="fas fa-sign-out-alt"></i></button>
                        </div>
                    `;

            if (authSection) authSection.innerHTML = loggedInHtml;
            if (mobileAuthSection) mobileAuthSection.innerHTML = loggedInHtml;

            // Если мы на главной (есть typeTitle)
            if (typeof typeTitle === 'function') typeTitle(`С ВОЗВРАЩЕНИЕМ, ${user.username.toUpperCase()}!`, "Доступ к защищенным системам Цеха открыт.");
        } else {
            const loggedOutHtml = `<a href="login.html" class="btn-terminal px-4 py-2 rounded text-xs text-center w-full block">ВХОД</a>`;
            if (authSection) authSection.innerHTML = loggedOutHtml;
            if (mobileAuthSection) mobileAuthSection.innerHTML = loggedOutHtml;

            // Если мы на главной
            if (typeof typeTitle === 'function') typeTitle("ДОБРО ПОЖАЛОВАТЬ В ЦЕХ", "Индустриальный сервер для настоящих инженеров.");
        }
    } catch (e) { }
}