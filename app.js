const contentDiv = document.getElementById('app-content');
const homeBtn = document.getElementById('home-btn');
const aboutBtn = document.getElementById('about-btn');
const enablePushBtn = document.getElementById('enable-push');
const disablePushBtn = document.getElementById('disable-push');

let socket = null;
let isOnline = navigator.onLine;

function initSocket() {
    if (!isOnline) return;

    try {
        socket = io(window.location.origin, {
            reconnection: true,
            reconnectionAttempts: 5,
            timeout: 5000
        });

        socket.on('connect', () => {
            console.log('WebSocket connected');
        });

        socket.on('connect_error', (err) => {
            console.log('WebSocket error:', err.message);
            socket = null;
        });

        socket.on('taskAdded', (task) => {
            console.log('New task from another client:', task);
            showToast('New note: ' + task.text);
            if (document.getElementById('notes-list')) {
                loadNotes();
            }
        });
    } catch (err) {
        console.log('WebSocket error:', err);
        socket = null;
    }
}

function showToast(message) {
    const toast = document.createElement('div');
    toast.textContent = message;
    toast.style.cssText = `
        position: fixed;
        bottom: 20px;
        right: 20px;
        background: #1a1a2e;
        color: white;
        padding: 0.75rem 1.25rem;
        border-radius: 8px;
        font-size: 0.9rem;
        z-index: 1000;
        animation: slideIn 0.3s ease;
        box-shadow: 0 2px 10px rgba(0,0,0,0.1);
    `;
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 3000);
}

function setActiveButton(activeId) {
    [homeBtn, aboutBtn].forEach(btn => btn.classList.remove('active'));
    document.getElementById(activeId).classList.add('active');
}

async function loadContent(page) {
    try {
        const response = await fetch(`content/${page}.html`);
        const html = await response.text();
        contentDiv.innerHTML = html;

        if (page === 'home') {
            initNotes();
        }
    } catch (err) {
        console.log('Loading from cache:', page);
        if (page === 'home') {
            contentDiv.innerHTML = `
                <div>
                    <div class="card" style="margin-bottom: 1.5rem;">
                        <h3>New Note</h3>
                        <form id="note-form">
                            <input type="text" id="note-input" placeholder="Write something..." style="margin-bottom: 0.5rem;">
                            <button type="submit" class="button primary" style="width: 100%;">Save Note</button>
                        </form>
                    </div>
                    <div class="card" style="margin-bottom: 1.5rem;">
                        <h3>Reminder</h3>
                        <form id="reminder-form">
                            <input type="text" id="reminder-text" placeholder="What to remind?" style="margin-bottom: 0.5rem;">
                            <input type="datetime-local" id="reminder-time" style="margin-bottom: 0.5rem;">
                            <button type="submit" class="button outline" style="width: 100%;">Set Reminder</button>
                        </form>
                    </div>
                    <div>
                        <h3>All Notes</h3>
                        <ul id="notes-list" style="list-style: none; padding: 0;"></ul>
                    </div>
                </div>
            `;
            initNotes();
        } else if (page === 'about') {
            contentDiv.innerHTML = `
                <div>
                    <p style="color: #666;">Version 2.0.0</p>
                    <div class="card" style="margin-top: 1.5rem;">
                        <h3>Features</h3>
                        <ul style="margin: 0; padding-left: 1.2rem;">
                            <li>Offline mode with Service Worker caching</li>
                            <li>Install as PWA on any device</li>
                            <li>Push notifications</li>
                            <li>Reminders with snooze functionality</li>
                            <li>Real-time updates via WebSocket</li>
                            <li>App Shell architecture</li>
                        </ul>
                    </div>
                    <div class="card" style="margin-top: 1rem;">
                        <h3>Technologies</h3>
                        <ul style="margin: 0; padding-left: 1.2rem;">
                            <li>Service Worker</li>
                            <li>Web App Manifest</li>
                            <li>WebSocket (Socket.IO)</li>
                            <li>Push API</li>
                            <li>LocalStorage</li>
                        </ul>
                    </div>
                </div>
            `;
        }
    }
}

homeBtn.addEventListener('click', () => {
    setActiveButton('home-btn');
    loadContent('home');
});

aboutBtn.addEventListener('click', () => {
    setActiveButton('about-btn');
    loadContent('about');
});

function loadNotes() {
    const notes = JSON.parse(localStorage.getItem('notes') || '[]');
    const list = document.getElementById('notes-list');

    if (!list) return;

    if (notes.length === 0) {
        list.innerHTML = '<li style="padding: 1rem; text-align: center; color: #888; background: #f5f5f5; border-radius: 8px;">No notes yet. Create your first note.</li>';
        return;
    }

    list.innerHTML = notes.map(note => {
        let reminderInfo = '';
        if (note.reminder) {
            const date = new Date(note.reminder);
            reminderInfo = `<div style="font-size: 0.8rem; color: #888; margin-top: 0.25rem;">Reminder: ${date.toLocaleString()}</div>`;
        }
        return `
            <li style="margin-bottom: 0.75rem; padding: 1rem; background: #f8f9fa; border-radius: 8px; display: flex; justify-content: space-between; align-items: flex-start;">
                <div style="flex: 1;">
                    <div style="font-weight: 500;">${escapeHtml(note.text)}</div>
                    ${reminderInfo}
                    <div style="font-size: 0.7rem; color: #aaa; margin-top: 0.25rem;">Created: ${new Date(note.createdAt || note.datetime).toLocaleString()}</div>
                </div>
                <button class="button error delete-note" data-id="${note.id}" style="margin-left: 1rem; padding: 0.3rem 0.8rem; font-size: 0.8rem;">Delete</button>
            </li>
        `;
    }).join('');

    document.querySelectorAll('.delete-note').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const id = parseInt(btn.dataset.id, 10);
            deleteNote(id);
        });
    });
}

function deleteNote(id) {
    const notes = JSON.parse(localStorage.getItem('notes') || '[]');
    const noteToDelete = notes.find(note => note.id === id);
    const updatedNotes = notes.filter(note => note.id !== id);
    localStorage.setItem('notes', JSON.stringify(updatedNotes));
    loadNotes();

    if (socket && isOnline && noteToDelete && noteToDelete.reminder) {
        socket.emit('cancelReminder', { id: id });
    }
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function addNote(text, reminderTime = null) {
    const notes = JSON.parse(localStorage.getItem('notes') || '[]');
    const newNote = {
        id: Date.now(),
        text: text,
        reminder: reminderTime,
        datetime: new Date().toLocaleString(),
        createdAt: new Date().toISOString()
    };
    notes.push(newNote);
    localStorage.setItem('notes', JSON.stringify(notes));
    loadNotes();

    if (socket && isOnline) {
        socket.emit('newTask', { id: newNote.id, text: text });

        if (reminderTime) {
            socket.emit('newReminder', {
                id: newNote.id,
                text: text,
                reminderTime: reminderTime
            });
        }
    } else {
        console.log('Offline mode: note saved locally');
        showToast('Note saved offline');
    }
}

function initNotes() {
    const form = document.getElementById('note-form');
    const input = document.getElementById('note-input');
    const reminderForm = document.getElementById('reminder-form');
    const reminderText = document.getElementById('reminder-text');
    const reminderTime = document.getElementById('reminder-time');

    if (form && input) {
        const newForm = form.cloneNode(true);
        form.parentNode.replaceChild(newForm, form);

        const newInput = document.getElementById('note-input');
        const newFormElement = document.getElementById('note-form');

        if (newFormElement && newInput) {
            newFormElement.addEventListener('submit', (e) => {
                e.preventDefault();
                const text = newInput.value.trim();
                if (text) {
                    addNote(text);
                    newInput.value = '';
                }
            });
        }
    }

    if (reminderForm && reminderText && reminderTime) {
        const newReminderForm = reminderForm.cloneNode(true);
        reminderForm.parentNode.replaceChild(newReminderForm, reminderForm);

        const newReminderText = document.getElementById('reminder-text');
        const newReminderTime = document.getElementById('reminder-time');
        const newReminderFormElement = document.getElementById('reminder-form');

        if (newReminderFormElement && newReminderText && newReminderTime) {
            newReminderFormElement.addEventListener('submit', (e) => {
                e.preventDefault();
                const text = newReminderText.value.trim();
                const time = newReminderTime.value;

                if (text && time) {
                    const reminderTimestamp = new Date(time).getTime();
                    if (reminderTimestamp > Date.now()) {
                        addNote(text, reminderTimestamp);
                        newReminderText.value = '';
                        newReminderTime.value = '';
                    } else {
                        alert('Reminder time must be in the future');
                    }
                } else {
                    alert('Please fill in both text and reminder time');
                }
            });
        }
    }

    loadNotes();
}

function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - base64String.length % 4) % 4);
    const base64 = (base64String + padding).replace(/\-/g, '+').replace(/_/g, '/');
    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; ++i) {
        outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
}

const VAPID_PUBLIC_KEY = 'BDuwvPgz8WSztsbCbseMXKTTtcfFbxEU5pi1JsnY7yHgwNaRg5qywY6TB6Af7tQqyTWs_vxuASEHRXYqBUvZK_I';

async function subscribeToPush() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
        console.log('Push not supported');
        return false;
    }

    try {
        const registration = await navigator.serviceWorker.ready;
        const subscription = await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
        });

        if (isOnline) {
            await fetch('/subscribe', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(subscription)
            });
        }

        console.log('Push subscription sent');
        return true;
    } catch (err) {
        console.error('Push subscription error:', err);
        return false;
    }
}

async function unsubscribeFromPush() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;

    try {
        const registration = await navigator.serviceWorker.ready;
        const subscription = await registration.pushManager.getSubscription();

        if (subscription) {
            if (isOnline) {
                await fetch('/unsubscribe', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ endpoint: subscription.endpoint })
                });
            }
            await subscription.unsubscribe();
            console.log('Unsubscribed');
        }
    } catch (err) {
        console.error('Unsubscribe error:', err);
    }
}

if ('serviceWorker' in navigator) {
    window.addEventListener('load', async () => {
        try {
            const registration = await navigator.serviceWorker.register('/sw.js');
            console.log('ServiceWorker registered:', registration.scope);

            const subscription = await registration.pushManager.getSubscription();

            if (enablePushBtn && disablePushBtn) {
                if (subscription) {
                    enablePushBtn.style.display = 'none';
                    disablePushBtn.style.display = 'inline-block';
                }

                enablePushBtn.addEventListener('click', async () => {
                    if (Notification.permission === 'denied') {
                        alert('Notifications are blocked. Please enable them in browser settings.');
                        return;
                    }

                    if (Notification.permission === 'default') {
                        const permission = await Notification.requestPermission();
                        if (permission !== 'granted') {
                            alert('Notification permission is required.');
                            return;
                        }
                    }

                    const success = await subscribeToPush();
                    if (success) {
                        enablePushBtn.style.display = 'none';
                        disablePushBtn.style.display = 'inline-block';
                    }
                });

                disablePushBtn.addEventListener('click', async () => {
                    await unsubscribeFromPush();
                    disablePushBtn.style.display = 'none';
                    enablePushBtn.style.display = 'inline-block';
                });
            }
        } catch (err) {
            console.log('SW registration failed:', err);
        }
    });
}

window.addEventListener('online', () => {
    isOnline = true;
    console.log('Network connected');
    showToast('Network connected');
    initSocket();
});

window.addEventListener('offline', () => {
    isOnline = false;
    if (socket) {
        socket.disconnect();
        socket = null;
    }
    console.log('Network disconnected - offline mode');
    showToast('No connection, working offline');
});

const style = document.createElement('style');
style.textContent = `
    @keyframes slideIn {
        from {
            transform: translateX(100%);
            opacity: 0;
        }
        to {
            transform: translateX(0);
            opacity: 1;
        }
    }
`;
document.head.appendChild(style);

initSocket();
loadContent('home');