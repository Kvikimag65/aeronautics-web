// public/audio.js

// Объявление и инициализация звуковых объектов
const soundKeystroke = new Audio('/sounds/soft-soft-keystroke.mp3');
const soundAction = new Audio('/sounds/button-click-double-noisy-close-muted.mp3');
const soundRadio = new Audio('/sounds/walkie-talkie-noise.mp3');

// Настройка громкости для каждого звука
soundKeystroke.volume = 0.4; // Клавиатура потише, чтобы не раздражала при долгой печати
soundAction.volume = 0.6;
soundRadio.volume = 0.3;

// Проверка состояния заглушения звуков
function isMuted() {
    return localStorage.getItem('aero_sounds_muted') === 'true';
}
const soundNotify = new Audio('/sounds/notify.mp3');
soundNotify.volume = 0.2; // 0.2 - это очень тихо, самое то для уведомлений

// Функция для воспроизведения звука уведомления
window.playNotifySound = function() {
    if (isMuted()) return;
    soundNotify.currentTime = 0;
    soundNotify.play().catch(()=>{});
}

// 1. Звук печатания на клавиатуре (создаем клоны, чтобы звуки могли накладываться при быстрой печати)
function playKeystroke() { // Воспроизводит звук нажатия клавиши
    if (isMuted()) return;
    let clone = soundKeystroke.cloneNode();
    // Немного меняем громкость каждой клавиши для реалистичности
    clone.volume = 0.2 + (Math.random() * 0.2); 
    clone.play().catch(()=>{});
}

function playActionSound() { // Воспроизводит звук действия (нажатия кнопки)
    if (isMuted()) return;
    soundAction.currentTime = 0;
    soundAction.play().catch(()=>{});
}

function playRadioSound() { // Воспроизводит звук радио
    if (isMuted()) return;
    soundRadio.currentTime = 0;
    soundRadio.play().catch(()=>{});
}

// Переключение состояния звуков (вкл/выкл)
// Сохраняет состояние в localStorage и обновляет кнопку
window.toggleSounds = function() {
    const muted = isMuted();
    localStorage.setItem('aero_sounds_muted', !muted);
    
    if (muted) playActionSound(); // Даем щелчок при включении
    updateMuteButton();
}

// Обновление внешнего вида кнопки "Звук" в зависимости от состояния
function updateMuteButton() {
    const btn = document.getElementById('mute-btn');
    if (!btn) return;

    if (isMuted()) {
        btn.innerHTML = '<i class="fas fa-volume-mute mr-1"></i> Звук: ВЫКЛ';
        btn.classList.add('text-red-500', 'border-red-900', 'bg-red-900', 'bg-opacity-10');
        btn.classList.remove('text-gray-400', 'border-gray-700');
    } else {
        btn.innerHTML = '<i class="fas fa-volume-up mr-1"></i> Звук: ВКЛ';
        btn.classList.remove('text-red-500', 'border-red-900', 'bg-red-900', 'bg-opacity-10');
        btn.classList.add('text-gray-400', 'border-gray-700');
    }
}

// Обработчики событий после загрузки DOM
document.addEventListener("DOMContentLoaded", () => {
    updateMuteButton();

    // Добавление звука действия ко всем кнопкам
    const buttons = document.querySelectorAll('button:not(#mute-btn)');
    buttons.forEach(button => {
        button.addEventListener('click', playActionSound);
    });

    // Добавление звуков к ссылкам (рация для сообщений, действие для остальных)
    const links = document.querySelectorAll('a');
    links.forEach(link => {
        link.addEventListener('click', () => {
            if (link.href.includes('messages.html')) playRadioSound();
            else playActionSound();
        });
    });

    // Добавление звука печати к текстовым полям и текстовым областям
    const inputs = document.querySelectorAll('input, textarea');
    inputs.forEach(input => {
        input.addEventListener('keydown', (e) => {
            // Игнорируем служебные клавиши (Shift, Ctrl, Alt), чтобы не щелкало просто так
            if (e.key !== 'Shift' && e.key !== 'Control' && e.key !== 'Alt') {
                playKeystroke();
            }
        });
    });
});