// public/stanley.js
// Цитаты Стэнли для обычного взаимодействия
const normalQuotes = [
    "ЭХ вот бы поспать",
    "ТПС в норме. Скука.",
    "Если долго смотреть в консоль, консоль начинает смотреть на тебя👀.",
    "Я бы помог тебя аннигилировать, но у меня лапки.",
    "Работает — не трогай.",
    "терминал как женщина, такой же непонятный"
];

// Цитаты Стэнли для раздраженного состояния
const annoyedQuotes = [
    "Руки убрал",
    "Слушай, у меня регламент. Хватит тыкать курсором.",
    "Ты работу работать будешь или меня доставать?",
    "Последнее предупреждение."
];

// Переменные состояния Стэнли
let pokeCount = 0; // Счетчик "тычков"
let isAngry = false; // Флаг раздражения
let speechTimeout; // Таймаут для скрытия диалога
let typeInterval; // Интервал для эффекта печатания
let unreadCount = 0; // Счетчик непрочитанных уведомлений
let patienceTimeout; // Таймаут для сброса счетчика "тычков"

// Внедрение HTML-структуры Стэнли в DOM
function injectStanley() {
    const style = document.createElement('style');
    style.innerHTML = `
        @keyframes error-shake {
            0%, 100% { transform: translateX(0); }
            20%, 60% { transform: translateX(-5px) rotate(-2deg); }
            40%, 80% { transform: translateX(5px) rotate(2deg); }
        }
        .stanley-shake { animation: error-shake 0.4s ease-in-out; }
        .stanley-error-box { background: rgba(30, 0, 0, 0.95) !important; border-color: #ff3333 !important; color: #ff6666 !important; box-shadow: 0 0 20px rgba(255, 0, 0, 0.4) !important; }
        .stanley-notify-box { background: rgba(0, 15, 30, 0.95) !important; border-color: #4facfe !important; color: #4facfe !important; box-shadow: 0 0 20px rgba(79, 172, 254, 0.4) !important; }
    `;
    document.head.appendChild(style);

    const stanleyHTML = `
        <div id="stanley-wrapper" class="fixed bottom-2 left-2 md:bottom-6 md:left-6 z-[999] flex items-end gap-2 md:gap-4 pointer-events-none">
            
            <div class="relative cursor-pointer pointer-events-auto group shrink-0" onclick="pokeStanley()" id="stanley-avatar-container">
                <div id="stanley-badge" class="hidden absolute -top-2 -right-2 bg-red-600 text-white text-[10px] font-bold px-2 py-0.5 rounded-full border border-[#111] shadow-lg z-30 transition-all transform scale-0">0</div>
                <div id="stanley-avatar-border" class="w-12 h-12 md:w-16 md:h-16 rounded-full overflow-hidden border-2 border-yellow-900 group-hover:border-[#e1c16e] transition-all duration-300 shadow-2xl bg-black relative z-10">
                    <img src="/stanley.png" alt="Помощник" id="stanley-img" class="w-full h-full object-cover">
                </div>
                <div id="stanley-status" class="absolute bottom-0 right-0 w-4 h-4 bg-green-500 border-2 border-[#121212] rounded-full animate-pulse z-20 transition-colors"></div>
            </div>

            <!-- Облачко с ИМЕННОЙ ТАБЛИЧКОЙ -->
            <div id="stanley-dialogue" class="opacity-0 scale-95 -translate-x-4 transition-all duration-300 origin-bottom-left bg-black bg-opacity-90 border border-[#e1c16e] text-[#e1c16e] p-4 rounded-lg shadow-[0_0_15px_rgba(225,193,110,0.15)] max-w-xl relative font-mono text-xs leading-relaxed pointer-events-auto mb-2 flex-grow mt-4">
                <div id="stanley-nameplate" class="absolute -top-3 left-4 bg-black px-2 text-[10px] font-bold tracking-widest text-[#e1c16e] border border-[#e1c16e] rounded uppercase shadow-md">Стэнли</div>
                <span id="stanley-text"></span><span class="animate-pulse font-bold">_</span>
                <div id="stanley-pointer" class="absolute bottom-4 -left-[9px] w-4 h-4 bg-black border-b border-l border-[#e1c16e] transform rotate-45 transition-colors"></div>
            </div>
        </div>
    `;
    document.body.insertAdjacentHTML('beforeend', stanleyHTML);
}

// Эффект печатания текста в диалоге Стэнли
function typeWriterEffect(element, htmlString, speed, callback) {
    clearInterval(typeInterval);
    element.innerHTML = "";
    let i = 0;
    let isTag = false;
    let currentHTML = "";

    typeInterval = setInterval(() => {
        if (i >= htmlString.length) {
            clearInterval(typeInterval);
            if (callback) callback();
            return;
        }

        let char = htmlString.charAt(i);
        currentHTML += char;
        element.innerHTML = currentHTML;

        if (char === '<') isTag = true;
        if (char === '>') isTag = false;
        i++;

        while (isTag && i < htmlString.length) {
            char = htmlString.charAt(i);
            currentHTML += char;
            element.innerHTML = currentHTML;
            if (char === '>') isTag = false;
            i++;
        }
    }, 25);
}

// Функция, заставляющая Стэнли "говорить"
function stanleySay(text, duration = 6000, type = 'normal') {
    const dialogue = document.getElementById('stanley-dialogue');
    const textEl = document.getElementById('stanley-text');
    const border = document.getElementById('stanley-avatar-border');
    const status = document.getElementById('stanley-status');
    const pointer = document.getElementById('stanley-pointer');
    const nameplate = document.getElementById('stanley-nameplate');

    clearTimeout(speechTimeout);
    dialogue.classList.remove('stanley-error-box', 'stanley-notify-box');
    
    if (type === 'error') {
        dialogue.classList.add('stanley-error-box');
        pointer.style.borderColor = '#ff3333'; pointer.style.background = 'rgba(30, 0, 0, 0.95)';
        border.style.borderColor = '#ff3333'; nameplate.style.borderColor = '#ff3333'; nameplate.style.color = '#ff3333';
        status.classList.replace('bg-green-500', 'bg-red-600'); status.classList.replace('animate-pulse', 'animate-ping');
        document.getElementById('stanley-avatar-container').classList.add('stanley-shake');
        if(typeof playActionSound === 'function') playActionSound(); 
    } else if (type === 'notify') {
        dialogue.classList.add('stanley-notify-box');
        pointer.style.borderColor = '#4facfe'; pointer.style.background = 'rgba(0, 15, 30, 0.95)';
        border.style.borderColor = '#4facfe'; nameplate.style.borderColor = '#4facfe'; nameplate.style.color = '#4facfe';
        status.classList.replace('bg-red-600', 'bg-blue-500'); status.classList.replace('bg-green-500', 'bg-blue-500');
        status.classList.replace('animate-pulse', 'animate-bounce'); 
        if(typeof playNotifySound === 'function') playNotifySound(); 
    } else {
        pointer.style.borderColor = '#e1c16e'; pointer.style.background = 'black';
        border.style.borderColor = ''; nameplate.style.borderColor = '#e1c16e'; nameplate.style.color = '#e1c16e';
        status.className = "absolute bottom-0 right-0 w-4 h-4 bg-green-500 border-2 border-[#121212] rounded-full animate-pulse z-20 transition-colors";
        if(typeof playKeystroke === 'function') playKeystroke(); 
    }

    dialogue.classList.remove('opacity-0', 'scale-95', '-translate-x-4');
    dialogue.classList.add('opacity-100', 'scale-100', 'translate-x-0');

    typeWriterEffect(textEl, text, 25, () => {
        if (duration > 0) {
            speechTimeout = setTimeout(() => {
                dialogue.classList.remove('opacity-100', 'scale-100', 'translate-x-0');
                dialogue.classList.add('opacity-0', 'scale-95', '-translate-x-4');
                
                if (isAngry) {
                    setTimeout(() => { isAngry = false; pokeCount = 0; stanleySay('', 0, 'normal'); }, 1000);
                } else if (type === 'notify') {
                    setTimeout(() => stanleySay('', 0, 'normal'), 500); 
                }
            }, duration);
        }
    });
}

// Функция для отображения уведомлений от Стэнли
window.stanleyNotify = function(message) {
    unreadCount++;
    const badge = document.getElementById('stanley-badge');
    badge.innerText = unreadCount;
    badge.classList.remove('hidden', 'scale-0'); badge.classList.add('scale-100');
    const alertText = `<div class="font-bold mb-1"><i class="fas fa-bell mr-1"></i> ВХОДЯЩИЙ СИГНАЛ</div><div class="text-gray-300">${message}</div>`;
    stanleySay(alertText, 8000, 'notify');
};

// Обработчик "тычков" по Стэнли
function pokeStanley() {
    if (isAngry) return;
    if (unreadCount > 0) {
        unreadCount = 0;
        const badge = document.getElementById('stanley-badge');
        badge.classList.remove('scale-100'); badge.classList.add('scale-0');
        setTimeout(() => badge.classList.add('hidden'), 300);
        stanleySay("Журнал уведомлений очищен. Что-то еще?", 4000);
        return;
    }
    // Увеличение счетчика тычков
    pokeCount++;
    document.getElementById('stanley-avatar-container').classList.remove('stanley-shake');
    void document.getElementById('stanley-avatar-container').offsetWidth; 

    // --- МОДУЛЬ ТЕРПЕНИЯ ---
    // Если его не трогать 15 секунд, он "забывает" обиды и счетчик кликов обнуляется
    clearTimeout(patienceTimeout);
    patienceTimeout = setTimeout(() => {
        pokeCount = 0;
    }, 15000);

    if (pokeCount <= 3) {
        stanleySay(normalQuotes[Math.floor(Math.random() * normalQuotes.length)], 5000);
    } else if (pokeCount <= 7) {
        stanleySay(annoyedQuotes[pokeCount - 4], 4000);
        document.getElementById('stanley-avatar-container').classList.add('stanley-shake');
    } else {
        isAngry = true;
        stanleySay("[CRITICAL ERROR] ОБНАРУЖЕНА УГРОЗА СПАМА. БЛОКИРОВКА... Да ладно, я шучу. Но больше не кликай.", 8000, 'error');
    }
}

// Приветствие пользователя при загрузке страницы
async function greetUser() {
    try {
        const res = await fetch('/api/profile/me');
        if (res.ok) {
            const data = await res.json();
            setTimeout(() => { stanleySay(`Доступ разрешен. С возвращением, ${data.username}.`, 7000); }, 1500);
        } else {
            setTimeout(() => { stanleySay("Терминал заблокирован. Пожалуйста, пройдите авторизацию.", 7000); }, 1500);
        }
    } catch (e) {
        setTimeout(() => stanleySay("Связь с сервером потеряна. Работаем автономно.", 6000, 'error'), 1000);
    }
}

// Запуск сканера для проверки новых сообщений
async function startStanleyScanner() {
    setInterval(async () => {
        try {
            const res = await fetch('/api/messages/latest');
            if (!res.ok) return;
            const data = await res.json();
            if (data && data.id) {
                const lastKnownId = localStorage.getItem('stanley_last_msg_id');
                if (lastKnownId !== String(data.id)) {
                    localStorage.setItem('stanley_last_msg_id', data.id);
                    if (lastKnownId !== null) window.stanleyNotify(`Новая шифровка от: ${data.sender_name}. Проверьте Пейджер.`);
                }
            }
        } catch (e) {}
    }, 10000); 
}

// Инициализация Стэнли при загрузке DOM
document.addEventListener("DOMContentLoaded", () => {
    injectStanley();
    greetUser();
    startStanleyScanner();
});