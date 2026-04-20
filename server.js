const express = require('express');
const https = require('https');
const fs = require('fs');
const socketIo = require('socket.io');
const webpush = require('web-push');
const bodyParser = require('body-parser');
const cors = require('cors');
const path = require('path');

// VAPID-ключи (сгенерируйте свои через: npx web-push generate-vapid-keys)
const vapidKeys = {
    publicKey: 'BDuwvPgz8WSztsbCbseMXKTTtcfFbxEU5pi1JsnY7yHgwNaRg5qywY6TB6Af7tQqyTWs_vxuASEHRXYqBUvZK_I',
    privateKey: 'uSQNBnivOhEWnVDMSsFC0zud7YOOayq_1zQ4dqlRpAQ'
};

webpush.setVapidDetails(
    'mailto:your-email@example.com',
    vapidKeys.publicKey,
    vapidKeys.privateKey
);

const app = express();
app.use(cors());
app.use(bodyParser.json());
app.use(express.static(path.join(__dirname, './')));

// Хранилище push-подписок
let subscriptions = [];
const reminders = new Map();

// ПУТИ К СЕРТИФИКАТАМ - проверяем разные варианты
const certPaths = [
    path.join(__dirname, 'certs', 'localhost.pem'),
    path.join(__dirname, 'certs', 'localhost+1.pem'),
    path.join(__dirname, 'certs', 'localhost+2.pem'),
    path.join(__dirname, 'certs', 'localhost+3.pem')
];

const keyPaths = [
    path.join(__dirname, 'certs', 'localhost-key.pem'),
    path.join(__dirname, 'certs', 'localhost+1-key.pem'),
    path.join(__dirname, 'certs', 'localhost+2-key.pem'),
    path.join(__dirname, 'certs', 'localhost+3-key.pem')
];

let certPath = null;
let keyPath = null;

// Ищем существующие сертификаты
for (let i = 0; i < certPaths.length; i++) {
    if (fs.existsSync(certPaths[i]) && fs.existsSync(keyPaths[i])) {
        certPath = certPaths[i];
        keyPath = keyPaths[i];
        break;
    }
}

// Проверяем наличие сертификатов
let sslOptions = null;

if (certPath && keyPath) {
    try {
        sslOptions = {
            key: fs.readFileSync(keyPath),
            cert: fs.readFileSync(certPath)
        };
        console.log('✅ SSL сертификаты найдены:');
        console.log(`   📁 Сертификат: ${path.basename(certPath)}`);
        console.log(`   📁 Ключ: ${path.basename(keyPath)}`);
    } catch (err) {
        console.error('❌ Ошибка чтения сертификатов:', err.message);
    }
} else {
    console.error('❌ SSL сертификаты не найдены!');
    console.log('\n📢 Чтобы создать сертификаты, выполните:');
    console.log('   1. mkcert -install');
    console.log('   2. cd certs');
    console.log('   3. mkcert localhost 127.0.0.1 ::1');
    console.log('   4. cd ..');
    console.log('\n⚠️ Сервер будет запущен на HTTP (без HTTPS)\n');
}

// Создаем HTTPS сервер только если есть сертификаты
let server;
if (sslOptions) {
    server = https.createServer(sslOptions, app);
    console.log('🔒 Запуск в режиме HTTPS');
} else {
    const http = require('http');
    server = http.createServer(app);
    console.log('🌐 Запуск в режиме HTTP (без шифрования)');
}

const io = socketIo(server, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"]
    }
});

// WebSocket обработка
io.on('connection', (socket) => {
    console.log('✅ Клиент подключён:', socket.id);

    socket.on('newTask', (task) => {
        console.log('📝 Новая задача:', task);
        io.emit('taskAdded', task);

        const payload = JSON.stringify({
            title: 'Новая задача',
            body: task.text,
            reminderId: null
        });

        subscriptions.forEach(sub => {
            webpush.sendNotification(sub, payload).catch(err => {
                console.error('Push error:', err);
                if (err.statusCode === 410) {
                    subscriptions = subscriptions.filter(s => s.endpoint !== sub.endpoint);
                }
            });
        });
    });

    socket.on('newReminder', (reminder) => {
        const { id, text, reminderTime } = reminder;
        const delay = reminderTime - Date.now();
        if (delay <= 0) return;

        console.log(`⏰ Запланировано напоминание для "${text}" через ${Math.floor(delay / 1000)} сек`);

        const timeoutId = setTimeout(() => {
            const payload = JSON.stringify({
                title: '🔔 Напоминание',
                body: text,
                reminderId: id
            });

            subscriptions.forEach(sub => {
                webpush.sendNotification(sub, payload).catch(err => console.error('Push error:', err));
            });
            reminders.delete(id);
        }, delay);

        reminders.set(id, { timeoutId, text, reminderTime });
    });

    socket.on('disconnect', () => {
        console.log('❌ Клиент отключён:', socket.id);
    });
});

// Push-подписки
app.post('/subscribe', (req, res) => {
    subscriptions.push(req.body);
    console.log('📢 Новая подписка. Всего:', subscriptions.length);
    res.status(201).json({ message: 'Подписка сохранена' });
});

app.post('/unsubscribe', (req, res) => {
    const { endpoint } = req.body;
    subscriptions = subscriptions.filter(sub => sub.endpoint !== endpoint);
    console.log('🔕 Подписка удалена. Всего:', subscriptions.length);
    res.status(200).json({ message: 'Подписка удалена' });
});

// Откладывание напоминания
app.post('/snooze', (req, res) => {
    const reminderId = parseInt(req.query.reminderId, 10);
    if (!reminderId || !reminders.has(reminderId)) {
        return res.status(400).json({ error: 'Reminder not found' });
    }

    const reminder = reminders.get(reminderId);
    clearTimeout(reminder.timeoutId);

    const newDelay = 5 * 60 * 1000;
    const newTimeoutId = setTimeout(() => {
        const payload = JSON.stringify({
            title: '⏰ Напоминание отложено',
            body: reminder.text,
            reminderId: reminderId
        });

        subscriptions.forEach(sub => {
            webpush.sendNotification(sub, payload).catch(err => console.error('Push error:', err));
        });
        reminders.delete(reminderId);
    }, newDelay);

    reminders.set(reminderId, {
        timeoutId: newTimeoutId,
        text: reminder.text,
        reminderTime: Date.now() + newDelay
    });

    console.log(`⏰ Напоминание "${reminder.text}" отложено на 5 минут`);
    res.status(200).json({ message: 'Reminder snoozed for 5 minutes' });
});

const PORT = 3000;
server.listen(PORT, () => {
    const protocol = sslOptions ? 'https' : 'http';
    console.log(`\n🚀 Сервер запущен на ${protocol}://localhost:${PORT}`);
    console.log(`📱 Откройте в браузере: ${protocol}://localhost:${PORT}`);
    if (protocol === 'http') {
        console.log('\n⚠️ ВНИМАНИЕ: Сервер работает на HTTP!');
        console.log('   Для работы Service Worker и Push-уведомлений нужно HTTPS.');
        console.log('   Выполните инструкцию выше для создания сертификатов.\n');
    } else {
        console.log('🔒 HTTPS работает! Service Worker и Push будут доступны.\n');
    }
});